import { NextResponse } from "next/server";
import { z } from "zod";
import { connectToDatabase } from "@/lib/db/mongodb";
import { Expense } from "@/lib/db/models/expense.model";
import { DashboardExpense } from "@/types/dashboard";
import { requireRoleSession } from "@/lib/auth/role-session";
import { formatOrderTime, checkIsToday, escapeRegex, getTodayISTBounds } from "@/lib/utils";

const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;
const expensesQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  category: z.string().trim().max(60).default("all"),
  search: z.string().trim().max(120).default(""),
  startDate: z.string().regex(isoDateRegex).or(z.literal("")).default(""),
  endDate: z.string().regex(isoDateRegex).or(z.literal("")).default(""),
  sortOrder: z.enum(["newest", "oldest"]).optional(),
});

function mapExpenseCategory(
  cat: string,
  title?: string
): "Inventory purchase" | "Day-to-day" | "Salary" | "Rent" | "Refund" {
  if (cat === "refund" || (cat === "other" && title?.toLowerCase().includes("refund"))) {
    return "Refund";
  }
  if (cat === "inventory_purchase" || cat === "inventory") {
    return "Inventory purchase";
  }
  if (cat === "salary") return "Salary";
  if (cat === "rent") return "Rent";
  return "Day-to-day";
}

function getMongoCategoryFilter(categoryParam: string) {
  switch (categoryParam) {
    case "Inventory purchase":
      return { $in: ["inventory_purchase", "inventory"] };
    case "Salary":
      return "salary";
    case "Rent":
      return "rent";
    case "Refund":
      return "refund";
    case "Day-to-day":
      return {
        $in: [
          "refreshments",
          "utilities",
          "maintenance",
          "marketing",
          "other",
          "stock_transfer_internal",
        ],
      };
    default:
      return null;
  }
}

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
    const parsedQuery = expensesQuerySchema.safeParse({
      page: searchParams.get("page") ?? undefined,
      pageSize: searchParams.get("pageSize") ?? undefined,
      category: searchParams.get("category") ?? undefined,
      search: searchParams.get("search") ?? undefined,
      startDate: searchParams.get("startDate") ?? undefined,
      endDate: searchParams.get("endDate") ?? undefined,
      sortOrder: searchParams.get("sortOrder") ?? undefined,
    });
    if (!parsedQuery.success) {
      return NextResponse.json(
        { success: false, error: parsedQuery.error.issues[0]?.message || "Invalid query parameters" },
        { status: 400 }
      );
    }

    const { page, pageSize, category, search, startDate, endDate } = parsedQuery.data;
    const sortOrder = parsedQuery.data.sortOrder === "oldest" ? "oldest" : "newest";

    const baseConditions: Record<string, unknown>[] = [{ tenantId }];

    // Privacy invariant: Staff can ONLY view Today's expenses (ignore historical date range)
    if (guard.role === "staff") {
      const { start, end } = getTodayISTBounds();
      baseConditions.push({ expenseDate: { $gte: start, $lte: end } });
    } else if (startDate || endDate) {
      const dateFilter: { $gte?: Date; $lte?: Date } = {};
      if (startDate && endDate) {
        const from = startDate <= endDate ? startDate : endDate;
        const to = startDate <= endDate ? endDate : startDate;
        dateFilter.$gte = new Date(`${from}T00:00:00.000+05:30`);
        dateFilter.$lte = new Date(`${to}T23:59:59.999+05:30`);
      } else if (startDate) {
        dateFilter.$gte = new Date(`${startDate}T00:00:00.000+05:30`);
      } else if (endDate) {
        dateFilter.$lte = new Date(`${endDate}T23:59:59.999+05:30`);
      }
      baseConditions.push({ expenseDate: dateFilter });
    }

    // Search filter (expenseNumber, title, recipient, notes, or exact amount)
    if (search) {
      const regex = new RegExp(escapeRegex(search), "i");
      const searchConditions: Record<string, unknown>[] = [
        { expenseNumber: regex },
        { title: regex },
        { recipient: regex },
        { notes: regex },
      ];
      const parsedNum = Number(search);
      if (!isNaN(parsedNum)) {
        searchConditions.push({ amount: parsedNum });
      }
      baseConditions.push({ $or: searchConditions });
    }

    const baseQuery =
      baseConditions.length === 1 ? baseConditions[0] : { $and: baseConditions };

    // Apply category filter on top of date + search base conditions
    const mongoCat =
      category && category !== "all" ? getMongoCategoryFilter(category) : null;
    const query = mongoCat
      ? { $and: [...baseConditions, { category: mongoCat }] }
      : baseQuery;

    const sortDirection = sortOrder === "oldest" ? 1 : -1;

    // Parallel queries: paginated expenses, filtered count, category counts (scoped to date + search), and filtered amount sum
    const [totalCount, rawExpenses, rawCategoryAgg, totalFilteredCategories, sumAgg] =
      await Promise.all([
        Expense.countDocuments(query),
        Expense.find(query)
          .sort({ expenseDate: sortDirection, createdAt: sortDirection })
          .skip((page - 1) * pageSize)
          .limit(pageSize)
          .lean(),
        Expense.aggregate([
          { $match: baseQuery },
          { $group: { _id: "$category", count: { $sum: 1 } } },
        ]),
        Expense.countDocuments(baseQuery),
        Expense.aggregate([
          { $match: query },
          { $group: { _id: null, total: { $sum: "$amount" } } },
        ]),
      ]);

    // Map category counts to UI categories
    const categoryCounts: Record<string, number> = {
      all: totalFilteredCategories,
      "Day-to-day": 0,
      "Inventory purchase": 0,
      Salary: 0,
      Rent: 0,
      Refund: 0,
    };

    rawCategoryAgg.forEach((item: { _id: string; count: number }) => {
      const uiCat = mapExpenseCategory(item._id);
      if (categoryCounts[uiCat] !== undefined) {
        categoryCounts[uiCat] += item.count;
      }
    });

    const totalFilteredAmount = sumAgg[0]?.total ?? 0;

    const expenses: DashboardExpense[] = rawExpenses.map((e) => ({
      id: e._id.toString(),
      expenseNumber: e.expenseNumber,
      desc: e.title,
      amount: e.amount,
      category: mapExpenseCategory(e.category, e.title),
      time: formatOrderTime(e.expenseDate || e.createdAt),
      isToday: checkIsToday(e.expenseDate || e.createdAt),
      isSameDay: Boolean(e.isSameDay),
      notes: e.notes || undefined,
      createdAt: (e.expenseDate || e.createdAt)
        ? new Date(e.expenseDate || e.createdAt).toISOString()
        : undefined,
      paymentMode: e.paymentMode || undefined,
      recipient: e.recipient || undefined,
      recordedBy: e.recordedBy || undefined,
      linkedPurchaseOrderId: e.linkedPurchaseOrderId?.toString() || undefined,
      linkedOrderId: e.linkedOrderId?.toString() || undefined,
    }));

    return NextResponse.json(
      {
        success: true,
        expenses,
        totalCount,
        page,
        totalPages: Math.ceil(totalCount / pageSize),
        categoryCounts,
        totalFilteredAmount,
      },
      {
        headers: {
          "Cache-Control": "private, no-cache, no-store, must-revalidate",
        },
      }
    );
  } catch (error) {
    console.error("[API] GET /api/expenses error:", error);
    return NextResponse.json(
      { success: false, error: "Failed to fetch expenses" },
      { status: 500 }
    );
  }
}
