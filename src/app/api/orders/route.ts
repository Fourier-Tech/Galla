import { NextResponse } from "next/server";
import { z } from "zod";
import { connectToDatabase } from "@/lib/db/mongodb";
import { Order } from "@/lib/db/models/order.model";
import { DashboardOrder, DashboardPaymentMode, DashboardRefundMode } from "@/types/dashboard";
import { requireRoleSession } from "@/lib/auth/role-session";
import { formatOrderTime, checkIsToday, checkIsLast24Hours, resolveOrderLineItems, formatNoteDisplay, canOrderBeModified24h, computeOrderTodayPaid, serializeClearedDues, escapeRegex } from "@/lib/utils";

const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;
const ordersQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  status: z.string().trim().max(40).default("all"),
  search: z.string().trim().max(120).default(""),
  startDate: z.string().regex(isoDateRegex).or(z.literal("")).default(""),
  endDate: z.string().regex(isoDateRegex).or(z.literal("")).default(""),
  sortOrder: z.enum(["newest", "oldest"]).optional(),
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
    const parsedQuery = ordersQuerySchema.safeParse({
      page: searchParams.get("page") ?? undefined,
      pageSize: searchParams.get("pageSize") ?? undefined,
      status: searchParams.get("status") ?? undefined,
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

    const { page, pageSize, status, search, startDate, endDate } = parsedQuery.data;
    const sortOrder = parsedQuery.data.sortOrder === "oldest" ? "oldest" : "newest";

    const baseConditions: Record<string, unknown>[] = [
      { tenantId },
      { isDeleted: { $ne: true } },
    ];

    // Date range filter: matches creation OR activity date (completion, payment settlement, refund, or updates)
    if (startDate || endDate) {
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
      baseConditions.push({
        $or: [
          { orderDate: dateFilter },
          { createdAt: dateFilter },
          { completedAt: dateFilter },
          { "payments.recordedAt": dateFilter },
          { "refundDetails.refundedAt": dateFilter },
        ],
      });
    }

    // Search filter (orderNumber, customer name, phone, status, or refund reason)
    if (search) {
      const regex = new RegExp(escapeRegex(search), "i");
      baseConditions.push({
        $or: [
          { orderNumber: regex },
          { "customerSnapshot.name": regex },
          { "customerSnapshot.phone": regex },
          { status: regex },
          { "refundDetails.refundReason": regex },
        ],
      });
    }

    const baseQuery =
      baseConditions.length === 1 ? baseConditions[0] : { $and: baseConditions };

    // Apply status filter on top of date/search base conditions for the paginated list
    const conditions: Record<string, unknown>[] = [...baseConditions];
    if (status && status !== "all") {
      if (status === "advance_paid") {
        conditions.push({ status: "advance_paid" });
      } else if (status === "replacement") {
        conditions.push({
          status: { $in: ["replacement", "replacement_pending", "replacement_completed"] },
        });
      } else {
        conditions.push({ status });
      }
    }

    const query = conditions.length === 1 ? conditions[0] : { $and: conditions };
    const replacementQuery = {
      $and: [
        ...baseConditions,
        { status: { $in: ["replacement", "replacement_pending", "replacement_completed"] } },
      ],
    };

    const sortDirection = sortOrder === "oldest" ? 1 : -1;
    const sortQuery: Record<string, 1 | -1> =
      status === "advance_paid" && !searchParams.get("sortOrder")
        ? { scheduledFor: 1, createdAt: -1 }
        : status === "created" && !searchParams.get("sortOrder")
        ? { scheduledFor: -1, createdAt: -1 }
        : { updatedAt: sortDirection, createdAt: sortDirection };

    const [totalCount, rawOrders, statusAgg, overallTotal, replacementCount] = await Promise.all([
      Order.countDocuments(query),
      Order.find(query)
        .sort(sortQuery)
        .skip((page - 1) * pageSize)
        .limit(pageSize)
        .lean(),
      Order.aggregate([
        { $match: baseQuery },
        { $group: { _id: "$status", count: { $sum: 1 } } },
      ]),
      Order.countDocuments(baseQuery),
      Order.countDocuments(replacementQuery),
    ]);

    const statusCounts: Record<string, number> = {
      all: overallTotal,
      created: 0,
      advance_paid: 0,
      fulfilled: 0,
      completed: 0,
      cancelled_refunded: 0,
      cancelled_converted: 0,
      replacement: replacementCount,
    };
    statusAgg.forEach((item: { _id: string; count: number }) => {
      const key = item._id === "paid_full" ? "completed" : item._id;
      if (key && statusCounts[key] !== undefined) {
        statusCounts[key] += item.count;
      }
    });

    const orders: DashboardOrder[] = rawOrders.map((o) => {
      const hasTodayPayment = Boolean(
        o.payments && Array.isArray(o.payments) && o.payments.some((p: any) => p.recordedAt && checkIsToday(p.recordedAt))
      );
      const hasLast24hPayment = Boolean(
        o.payments && Array.isArray(o.payments) && o.payments.some((p: any) => p.recordedAt && checkIsLast24Hours(p.recordedAt))
      );
      const hasTodayRefund = Boolean(o.refundDetails?.refundedAt && checkIsToday(o.refundDetails.refundedAt));
      const hasLast24hRefund = Boolean(o.refundDetails?.refundedAt && checkIsLast24Hours(o.refundDetails.refundedAt));
      const hasTodayReturn = Boolean(o.returns && Array.isArray(o.returns) && o.returns.some((r: any) => r.returnedAt && checkIsToday(r.returnedAt)));
      const hasLast24hReturn = Boolean(o.returns && Array.isArray(o.returns) && o.returns.some((r: any) => r.returnedAt && checkIsLast24Hours(r.returnedAt)));
      const effectiveOrderDate = o.orderDate || o.createdAt;
      const isToday = checkIsToday(effectiveOrderDate) || Boolean(o.completedAt && checkIsToday(o.completedAt)) || hasTodayPayment || hasTodayRefund || hasTodayReturn;
      const isLast24Hours = checkIsLast24Hours(o.createdAt) || Boolean(o.completedAt && checkIsLast24Hours(o.completedAt)) || hasLast24hPayment || hasLast24hRefund || hasLast24hReturn;

      const todayPaid = computeOrderTodayPaid(o);

      const latestPaymentDate = (o.payments && Array.isArray(o.payments) && o.payments.length > 0)
        ? o.payments[o.payments.length - 1]?.recordedAt
        : null;
      const refundedDate = o.refundDetails?.refundedAt || null;
      const returnedDate = (o.returns && Array.isArray(o.returns) && o.returns.length > 0)
        ? o.returns[o.returns.length - 1]?.returnedAt
        : null;
      const candidateTimestamps = [
        o.createdAt ? new Date(o.createdAt).getTime() : 0,
        o.completedAt ? new Date(o.completedAt).getTime() : 0,
        latestPaymentDate ? new Date(latestPaymentDate).getTime() : 0,
        refundedDate ? new Date(refundedDate).getTime() : 0,
        returnedDate ? new Date(returnedDate).getTime() : 0,
      ].filter(Boolean);

      const latestActivityDate = candidateTimestamps.length > 0
        ? new Date(Math.max(...candidateTimestamps))
        : (o.createdAt ? new Date(o.createdAt) : new Date());

      const createdTime = o.createdAt ? new Date(o.createdAt).getTime() : 0;
      const latestTime = latestActivityDate.getTime();
      const hasMultiplePayments = o.payments && o.payments.length > 1;
      const isMeaningfullyUpdated = 
        (createdTime > 0 && latestTime - createdTime > 5000) ||
        hasMultiplePayments ||
        Boolean(o.refundDetails?.refundedAt) ||
        (o.lineItems && o.lineItems.some((li: any) => (li.returnedQuantity && li.returnedQuantity > 0) || (li.replacedQuantity && li.replacedQuantity > 0)));
        
      const lastUpdatedTime = isMeaningfullyUpdated ? formatOrderTime(new Date(latestTime)) : undefined;

      return {
        id: o.orderNumber,
        customer: o.customerSnapshot?.name || "Walk-in Customer",
        customerPhone: o.customerSnapshot?.phone || undefined,
        type:
          o.orderType === "service_booking"
            ? "Service booking"
            : o.orderType === "package_sale"
            ? "Package sale"
            : "Product sale",
        itemsSummary: o.lineItems && Array.isArray(o.lineItems) ? o.lineItems.map((li: any) => li.name).filter(Boolean).join(", ") : undefined,
        amount: typeof o.totalAmount === "number" && !isNaN(o.totalAmount) ? o.totalAmount : 0,
        paid: typeof o.amountPaid === "number" && !isNaN(o.amountPaid) ? o.amountPaid : 0,
        todayPaid,
        status: o.status,
        time: formatOrderTime(effectiveOrderDate),
        lastUpdatedTime,
        isToday,
        isLast24Hours,
        canEditOrDelete: canOrderBeModified24h(o).allowed,
        isDeleted: Boolean(o.isDeleted),
        clearedDues: serializeClearedDues((o as any).clearedDues),
        createdAt: o.createdAt ? new Date(o.createdAt).toISOString() : undefined,
        orderDate: effectiveOrderDate ? new Date(effectiveOrderDate).toISOString() : undefined,
        completedAt: o.completedAt ? new Date(o.completedAt).toISOString() : undefined,
        refundedAt: o.refundDetails?.refundedAt ? new Date(o.refundDetails.refundedAt).toISOString() : undefined,
        latestActivityAt: latestActivityDate ? new Date(latestActivityDate).toISOString() : undefined,
        scheduledFor: o.scheduledFor ? new Date(o.scheduledFor).toISOString() : undefined,
        scheduledTime: o.scheduledTime || undefined,
        refundAmount: o.refundDetails?.refundAmount,
        refundReason: o.refundDetails?.refundReason,
        paymentMode: (o.paymentMode || o.payments?.[o.payments.length - 1]?.mode || o.payments?.[0]?.mode) as DashboardPaymentMode | undefined,
        refundMode: o.refundDetails?.refundMode as DashboardRefundMode | undefined,
        advanceAmount: (() => {
          if (o.status === "advance_paid") return o.amountPaid;
          if (o.status === "cancelled_refunded") {
            const collected = (o.amountPaid || 0) + (o.refundDetails?.refundAmount || 0);
            if (collected > 0 && collected < o.totalAmount) return collected;
            if (o.payments && o.payments.length > 0 && o.payments[0].amount < o.totalAmount) {
              return o.payments[0].amount;
            }
          }
          if (o.status === "completed" && o.payments && o.payments.length > 1) {
            if (o.payments[0].amount < o.totalAmount) {
              return o.payments[0].amount;
            }
          }
          return undefined;
        })(),
        advancePaymentMode: (() => {
          if (o.status === "completed" && o.payments && o.payments.length > 1 && o.payments[0].amount < o.totalAmount) {
            return o.payments[0].mode as DashboardPaymentMode;
          }
          if (o.status === "cancelled_refunded" && o.payments && o.payments.length > 0) {
            return o.payments[0].mode as DashboardPaymentMode;
          }
          if (o.status === "advance_paid") {
            return (o.payments?.[0]?.mode || o.paymentMode) as DashboardPaymentMode;
          }
          return undefined;
        })(),
        subtotal: typeof o.subtotal === "number" ? o.subtotal : (typeof o.totalAmount === "number" ? o.totalAmount : 0),
        discountType: o.discountType,
        discountValue: o.discountValue,
        discountAmount: o.discountAmount,
        notes: o.notes ? formatNoteDisplay(o.notes) : undefined,
        recordedBy: o.recordedBy || undefined,
        payments: o.payments && Array.isArray(o.payments) ? o.payments.map((p: any) => ({
          amount: p.amount,
          mode: p.mode,
          recordedAt: p.recordedAt ? new Date(p.recordedAt).toISOString() : new Date().toISOString(),
          recordedBy: p.recordedBy,
          type: p.type || undefined,
          notes: p.notes ? formatNoteDisplay(p.notes) : undefined,
        })) : undefined,
        lineItems: resolveOrderLineItems(o.lineItems, o.returns),
        returns: o.returns && Array.isArray(o.returns) ? o.returns.map((r: any) => ({
          returnNumber: r.returnNumber,
          lineItemId: r.lineItemId ? r.lineItemId.toString() : undefined,
          lineItemIndex: r.lineItemIndex,
          productId: r.productId ? r.productId.toString() : undefined,
          productName: r.productName,
          quantity: r.quantity,
          unitPrice: r.unitPrice,
          refundAmount: r.refundAmount,
          dueDeduction: typeof r.dueDeduction === "number" ? r.dueDeduction : (r.refundMode === "reduce_due" ? r.refundAmount || 0 : 0),
          cashRefund: typeof r.cashRefund === "number" ? r.cashRefund : (r.refundMode !== "reduce_due" && r.customerResolution === "refund" ? r.refundAmount || 0 : 0),
          returnCondition: r.returnCondition,
          customerResolution: r.customerResolution,
          refundMode: r.refundMode,
          supplierClaim:
            r.supplierClaim &&
            (r.supplierClaim.poId ||
              r.supplierClaim.purchaseOrderNumber ||
              r.supplierClaim.supplierName)
              ? {
                  poId: r.supplierClaim.poId
                    ? r.supplierClaim.poId.toString()
                    : undefined,
                  purchaseOrderNumber:
                    r.supplierClaim.purchaseOrderNumber || undefined,
                  supplierName: r.supplierClaim.supplierName || undefined,
                  refundMode: r.supplierClaim.refundMode || undefined,
                }
              : undefined,
          customerReplacementId: r.customerReplacementId ? r.customerReplacementId.toString() : undefined,
          expectedPickupDate: r.expectedPickupDate ? new Date(r.expectedPickupDate).toISOString() : undefined,
          restockLocation: r.restockLocation,
          isSameDayReturn: r.isSameDayReturn,
          notes: r.notes,
          recordedBy: r.recordedBy,
          returnedAt: r.returnedAt ? new Date(r.returnedAt).toISOString() : new Date().toISOString(),
        })) : undefined,
      };
    });

    // In-memory sort by latest activity when viewing newest first so orders updated today are top
    if (!sortOrder || sortOrder === "newest") {
      orders.sort((a, b) => {
        const timeA = a.latestActivityAt ? new Date(a.latestActivityAt).getTime() : (a.createdAt ? new Date(a.createdAt).getTime() : 0);
        const timeB = b.latestActivityAt ? new Date(b.latestActivityAt).getTime() : (b.createdAt ? new Date(b.createdAt).getTime() : 0);
        if (Math.abs(timeB - timeA) < 5000) {
          if (a.id && b.id) {
            return b.id.localeCompare(a.id, undefined, { numeric: true });
          }
        }
        return timeB - timeA;
      });
    }

    return NextResponse.json(
      {
        success: true,
        orders,
        totalCount,
        page,
        totalPages: Math.ceil(totalCount / pageSize),
        statusCounts,
      },
      {
        headers: {
          "Cache-Control": "private, no-cache, no-store, must-revalidate",
        },
      }
    );
  } catch (error) {
    console.error("[API] GET /api/orders error:", error);
    return NextResponse.json(
      { success: false, error: "Failed to fetch orders" },
      { status: 500 }
    );
  }
}
