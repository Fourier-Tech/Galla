import { NextResponse } from "next/server";
import { z } from "zod";
import { connectToDatabase } from "@/lib/db/mongodb";
import { Product } from "@/lib/db/models/product.model";
import { ProductUnit } from "@/lib/db/models/product-unit.model";
import { DashboardProduct, DashboardOpenUnit } from "@/types/dashboard";
import { requireRoleSession } from "@/lib/auth/role-session";
import { escapeRegex, resolveProductStock } from "@/lib/utils";

const productsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  category: z.string().trim().max(80).default("all"),
  search: z.string().trim().max(120).default(""),
  showInactive: z.enum(["true", "false"]).optional(),
  lowStockOnly: z.enum(["true", "false"]).optional(),
  sortBy: z.enum(["name", "price", "sellStock", "stock", "createdAt"]).default("name"),
  sortOrder: z.enum(["asc", "desc"]).default("asc"),
});

export async function GET(request: Request) {
  try {
    const guard = await requireRoleSession();
    if (!guard.ok) {
      return NextResponse.json(
        { success: false, error: guard.error },
        { status: guard.status }
      );
    }

    await connectToDatabase();
    const tenantId = guard.tenantObjectId;

    const { searchParams } = new URL(request.url);
    const parsedQuery = productsQuerySchema.safeParse({
      page: searchParams.get("page") ?? undefined,
      pageSize: searchParams.get("pageSize") ?? undefined,
      category: searchParams.get("category") ?? undefined,
      search: searchParams.get("search") ?? undefined,
      showInactive: searchParams.get("showInactive") ?? undefined,
      lowStockOnly: searchParams.get("lowStockOnly") ?? undefined,
      sortBy: searchParams.get("sortBy") ?? undefined,
      sortOrder: searchParams.get("sortOrder") ?? undefined,
    });
    if (!parsedQuery.success) {
      return NextResponse.json(
        { success: false, error: parsedQuery.error.issues[0]?.message || "Invalid query parameters" },
        { status: 400 }
      );
    }

    const { page, pageSize, category, search, sortBy } = parsedQuery.data;
    const showInactive = parsedQuery.data.showInactive === "true";
    const lowStockOnly = parsedQuery.data.lowStockOnly === "true";
    const sortOrder = parsedQuery.data.sortOrder === "desc" ? -1 : 1;

    // Base query scoped to tenant
    const query: Record<string, unknown> = { tenantId };

    // Active status filter
    if (!showInactive) {
      query.isActive = { $ne: false };
    }

    // Category filter
    if (category && category !== "all") {
      query.category = category;
    }

    // Low stock filter
    if (lowStockOnly) {
      query.$expr = {
        $lte: [
          { $ifNull: ["$stock", { $ifNull: ["$sellStock", 0] }] },
          { $ifNull: ["$lowStockThreshold", 2] },
        ],
      };
    }

    // Search filter (name, category, description)
    if (search) {
      const regex = new RegExp(escapeRegex(search), "i");
      query.$or = [
        { name: regex },
        { category: regex },
        { description: regex },
      ];
    }

    // Sort definition
    const sortObj: Record<string, 1 | -1> = {};
    if (sortBy === "price") {
      sortObj.expectedSellPrice = sortOrder;
    } else if (sortBy === "sellStock" || sortBy === "stock") {
      sortObj.stock = sortOrder;
    } else if (sortBy === "createdAt") {
      sortObj.createdAt = sortOrder;
    } else {
      sortObj.name = sortOrder;
    }

    // Fetch products, category aggregations, and open units in parallel
    const [rawProducts, rawCategories, inactiveCount, rawOpenUnits] = await Promise.all([
      Product.find(query).sort(sortObj).lean(),
      Product.aggregate([
        {
          $match: {
            tenantId,
            ...(showInactive ? {} : { isActive: { $ne: false } }),
          },
        },
        {
          $group: {
            _id: "$category",
            count: { $sum: 1 },
          },
        },
        { $sort: { _id: 1 } },
      ]),
      Product.countDocuments({ tenantId, isActive: false }),
      ProductUnit.find({ tenantId, status: "open" }).sort({ unitNumber: 1 }).lean(),
    ]);

    const openUnitsByProductId = new Map<string, DashboardOpenUnit[]>();
    for (const u of (rawOpenUnits || [])) {
      const pId = u.productId.toString();
      if (!openUnitsByProductId.has(pId)) {
        openUnitsByProductId.set(pId, []);
      }
      openUnitsByProductId.get(pId)!.push({
        id: u._id.toString(),
        unitNumber: u.unitNumber,
        openedAt: u.openedAt ? new Date(u.openedAt).toISOString() : new Date().toISOString(),
        purchaseCost: typeof u.purchaseCost === "number" ? u.purchaseCost : 0,
        customerCount: typeof u.customerCount === "number" ? u.customerCount : 0,
      });
    }

    const products: DashboardProduct[] = rawProducts.map((p) => {
      const pIdStr = p._id.toString();
      const openUnits = openUnitsByProductId.get(pIdStr) || [];
      const { stock: stockVal } = resolveProductStock(p);
      const inUseVal = openUnits.length;

      return {
        id: pIdStr,
        name: p.name,
        category: p.category || "General Supplies",
        stock: stockVal,
        inUse: inUseVal,
        sell: stockVal,
        use: inUseVal,
        openUnits,
        defectiveStock: p.defectiveStock || 0,
        price: p.expectedSellPrice,
        purchaseCost: p.purchaseCost,
        lowStockThreshold: p.lowStockThreshold,
        description: p.description,
        barcode: p.barcode,
        hsnCode: p.hsnCode || undefined,
        expiryDate: p.expiryDate ? new Date(p.expiryDate).toISOString() : undefined,
        expiryNotifiedAt: p.expiryNotifiedAt ? new Date(p.expiryNotifiedAt).toISOString() : undefined,
        isActive: p.isActive !== false,
      };
    });

    // ponytail: In-memory low-stock sort and slicing assumes salon catalog <= 5,000 SKUs. Upgrade path: MongoDB $facet aggregation pipeline with computed $lte if catalog reaches enterprise scale.
    // By default, sort low stock products to the top
    if (sortBy === "name") {
      products.sort((a, b) => {
        const aInactive = a.isActive === false;
        const bInactive = b.isActive === false;
        if (aInactive && !bInactive) return 1;
        if (!aInactive && bInactive) return -1;

        const aLow = !aInactive && a.sell <= (a.lowStockThreshold ?? 2);
        const bLow = !bInactive && b.sell <= (b.lowStockThreshold ?? 2);

        if (aLow && !bLow) return -1;
        if (!aLow && bLow) return 1;

        if (aLow && bLow) {
          if (a.sell !== b.sell) return (a.sell ?? 0) - (b.sell ?? 0);
          return (a.name || "").localeCompare(b.name || "", undefined, { sensitivity: "base" });
        }

        return (a.name || "").localeCompare(b.name || "", undefined, { sensitivity: "base" });
      });
    }

    const overallTotal = rawCategories.reduce((acc: number, c: { count: number }) => acc + (c.count || 0), 0);
    const categoryCounts: Record<string, number> = {
      all: overallTotal,
    };
    rawCategories.forEach((c: { _id: string; count: number }) => {
      if (c._id) {
        categoryCounts[c._id] = c.count;
      }
    });

    const totalCount = products.length;
    const paginatedProducts = products.slice((page - 1) * pageSize, page * pageSize);

    return NextResponse.json(
      {
        success: true,
        products: paginatedProducts,
        totalCount,
        page,
        pageSize,
        totalPages: Math.max(1, Math.ceil(totalCount / pageSize)),
        categoryCounts,
        inactiveCount,
      },
      {
        headers: {
          "Cache-Control": "private, no-cache, no-store, must-revalidate",
        },
      }
    );
  } catch (error) {
    console.error("GET /api/products error:", error);
    return NextResponse.json(
      { success: false, error: "Failed to fetch products" },
      { status: 500 }
    );
  }
}
