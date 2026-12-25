import { Types } from "mongoose";
import { Order } from "@/lib/db/models/order.model";
import { Expense } from "@/lib/db/models/expense.model";
import { Product } from "@/lib/db/models/product.model";
import { ProductUnit } from "@/lib/db/models/product-unit.model";
import { AnalyticsRollup } from "@/lib/db/models/analytics-rollup.model";
import { AcademyBatch } from "@/lib/db/models/academy-batch.model";
import { AcademyEnrollment } from "@/lib/db/models/academy-enrollment.model";
import { AcademyExpense } from "@/lib/db/models/academy-expense.model";
import { getISTDateKey } from "@/lib/utils";
import type { ITenantModuleAccess } from "@/lib/db/models/tenant.model";

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export type CounterRange = "today" | "yesterday" | "7d" | "month";

/** Returns UTC Date bounds corresponding to IST (+05:30) calendar ranges. */
export function getISTBounds(range: CounterRange, now = new Date()): {
  start: Date;
  end: Date;
  label: string;
} {
  const istNow = new Date(now.getTime() + IST_OFFSET_MS);
  const y = istNow.getUTCFullYear();
  const m = istNow.getUTCMonth();
  const d = istNow.getUTCDate();
  const todayStartUtc = new Date(Date.UTC(y, m, d, 0, 0, 0, 0) - IST_OFFSET_MS);
  const todayEndUtc = new Date(todayStartUtc.getTime() + DAY_MS - 1);

  if (range === "yesterday") {
    return {
      start: new Date(todayStartUtc.getTime() - DAY_MS),
      end: new Date(todayStartUtc.getTime() - 1),
      label: "Yesterday (IST)",
    };
  }
  if (range === "7d") {
    return {
      start: new Date(todayStartUtc.getTime() - 6 * DAY_MS),
      end: todayEndUtc,
      label: "Last 7 Days (IST)",
    };
  }
  if (range === "month") {
    return {
      start: new Date(Date.UTC(y, m, 1, 0, 0, 0, 0) - IST_OFFSET_MS),
      end: todayEndUtc,
      label: "This Month (IST)",
    };
  }
  return { start: todayStartUtc, end: todayEndUtc, label: "Today (IST)" };
}

export function escapeRegexLiteral(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function firstNameOnly(name?: string | null): string {
  const clean = (name || "Client").trim().split(/\s+/)[0];
  return clean || "Client";
}

function toObjectId(tenantId: string | Types.ObjectId): Types.ObjectId {
  return typeof tenantId === "string" ? new Types.ObjectId(tenantId) : tenantId;
}

export async function getCounterSummaryTool(
  tenantId: string,
  args: { range?: CounterRange } = {},
) {
  const range: CounterRange =
    args.range === "yesterday" || args.range === "7d" || args.range === "month"
      ? args.range
      : "today";
  const { start, end, label } = getISTBounds(range);
  const tid = toObjectId(tenantId);

  const [orders, expenses] = await Promise.all([
    Order.find({
      tenantId: tid,
      isDeleted: { $ne: true },
      $or: [
        { "payments.recordedAt": { $gte: start, $lte: end } },
        { "refundDetails.refundedAt": { $gte: start, $lte: end } },
        { createdAt: { $gte: start, $lte: end } },
      ],
    })
      .select("status totalAmount amountPending payments refundDetails createdAt")
      .lean(),
    Expense.find({
      tenantId: tid,
      expenseDate: { $gte: start, $lte: end },
      category: { $ne: "stock_transfer_internal" },
    })
      .select("amount paymentMode category")
      .lean(),
  ]);

  let cashCollected = 0;
  let upiCollected = 0;
  let cardCollected = 0;
  let refundsTotal = 0;
  let cashRefunds = 0;
  let createdOrdersCount = 0;
  let completedOrdersCount = 0;

  for (const o of orders) {
    if (o.createdAt >= start && o.createdAt <= end) {
      createdOrdersCount += 1;
      if (o.status === "completed") completedOrdersCount += 1;
    }
    for (const p of o.payments || []) {
      const recAt = p.recordedAt ? new Date(p.recordedAt) : null;
      if (!recAt || recAt < start || recAt > end) continue;
      if (p.mode === "cash") cashCollected += p.amount || 0;
      else if (p.mode === "upi") upiCollected += p.amount || 0;
      else if (p.mode === "card") cardCollected += p.amount || 0;
    }
    const refAt = o.refundDetails?.refundedAt ? new Date(o.refundDetails.refundedAt) : null;
    if (refAt && refAt >= start && refAt <= end) {
      const refAmt = o.refundDetails?.refundAmount || 0;
      refundsTotal += refAmt;
      if (o.refundDetails?.refundMode === "cash") cashRefunds += refAmt;
    }
  }

  let cashExpense = 0;
  let otherExpense = 0;
  for (const e of expenses) {
    if (e.paymentMode === "cash") cashExpense += e.amount || 0;
    else otherExpense += e.amount || 0;
  }

  const grossCollected = cashCollected + upiCollected + cardCollected;
  const totalExpenses = cashExpense + otherExpense;

  return {
    period: label,
    totalOrdersCreated: createdOrdersCount,
    completedOrdersCreated: completedOrdersCount,
    collectionsInr: {
      cash: cashCollected,
      upi: upiCollected,
      card: cardCollected,
      grossTotal: grossCollected,
    },
    refundsInr: refundsTotal,
    expensesInr: {
      cash: cashExpense,
      digitalOrBank: otherExpense,
      total: totalExpenses,
    },
    netCounterCashInr: cashCollected - cashRefunds - cashExpense,
    netCollectionsAfterExpensesInr: grossCollected - refundsTotal - totalExpenses,
  };
}

export async function getStockSummaryTool(
  tenantId: string,
  args: { filter?: "low" | "in_use" | "all"; search?: string } = {},
) {
  const tid = toObjectId(tenantId);
  const filterMode = args.filter === "in_use" || args.filter === "all" ? args.filter : "low";
  const search = args.search?.trim();

  const query: Record<string, unknown> = { tenantId: tid, isActive: true };
  if (search) {
    query.name = { $regex: escapeRegexLiteral(search), $options: "i" };
  }

  const [products, openUnits] = await Promise.all([
    Product.find(query)
      .select("name category stock inUseUnitsCount defectiveStock lowStockThreshold expectedSellPrice")
      .sort({ stock: 1, name: 1 })
      .lean(),
    ProductUnit.find({ tenantId: tid, status: "open" })
      .select("productId unitNumber customerCount openedAt")
      .lean(),
  ]);

  const lowStockItems = products
    .filter((p) => (p.stock ?? 0) <= (p.lowStockThreshold ?? 5))
    .slice(0, 15)
    .map((p) => ({
      name: p.name,
      category: p.category,
      sealedStock: p.stock ?? 0,
      inUseUnits: p.inUseUnitsCount ?? 0,
      threshold: p.lowStockThreshold ?? 5,
    }));

  const inUseProducts = products
    .filter((p) => (p.inUseUnitsCount ?? 0) > 0)
    .slice(0, 15)
    .map((p) => ({
      name: p.name,
      inUseUnits: p.inUseUnitsCount ?? 0,
      sealedStock: p.stock ?? 0,
    }));

  const matchedProducts = search
    ? products.slice(0, 10).map((p) => ({
        name: p.name,
        category: p.category,
        sealedStock: p.stock ?? 0,
        inUseUnits: p.inUseUnitsCount ?? 0,
        defectiveStock: p.defectiveStock ?? 0,
        sellPriceInr: p.expectedSellPrice ?? 0,
      }))
    : undefined;

  return {
    filterApplied: filterMode,
    totalActiveProducts: products.length,
    outOfStockCount: products.filter((p) => (p.stock ?? 0) === 0).length,
    lowStockCount: products.filter((p) => (p.stock ?? 0) <= (p.lowStockThreshold ?? 5)).length,
    totalOpenInUseUnits: openUnits.length,
    ...(matchedProducts ? { searchResults: matchedProducts } : {}),
    ...(filterMode === "low" || filterMode === "all" ? { lowStockItems } : {}),
    ...(filterMode === "in_use" || filterMode === "all" ? { inUseProducts } : {}),
  };
}

export async function getAdvanceBookingsTool(
  tenantId: string,
  args: { daysAhead?: number } = {},
) {
  const days = Math.min(30, Math.max(1, Number(args.daysAhead) || 7));
  const { start } = getISTBounds("today");
  const end = new Date(start.getTime() + days * DAY_MS - 1);

  const bookings = await Order.find({
    tenantId: toObjectId(tenantId),
    isDeleted: { $ne: true },
    status: { $in: ["created", "advance_paid"] },
    scheduledFor: { $gte: start, $lte: end },
  })
    .select("orderNumber customerSnapshot scheduledFor scheduledTime totalAmount amountPaid amountPending lineItems")
    .sort({ scheduledFor: 1 })
    .limit(15)
    .lean();

  return {
    windowDays: days,
    count: bookings.length,
    bookings: bookings.map((b) => ({
      orderNumber: b.orderNumber,
      client: firstNameOnly(b.customerSnapshot?.name),
      dateIST: getISTDateKey(b.scheduledFor),
      time: b.scheduledTime || "Not set",
      services: (b.lineItems || []).map((li) => li.name).slice(0, 3),
      totalInr: b.totalAmount,
      paidInr: b.amountPaid,
      pendingInr: b.amountPending,
    })),
  };
}

export async function getPendingDuesTool(tenantId: string) {
  const pendingOrders = await Order.find({
    tenantId: toObjectId(tenantId),
    isDeleted: { $ne: true },
    status: { $nin: ["cancelled_refunded", "cancelled_converted"] },
    amountPending: { $gt: 0 },
  })
    .select("orderNumber customerSnapshot amountPending totalAmount status createdAt")
    .sort({ amountPending: -1, createdAt: -1 })
    .limit(25)
    .lean();

  const totalPendingInr = pendingOrders.reduce((s, o) => s + (o.amountPending || 0), 0);

  return {
    pendingOrdersCount: pendingOrders.length,
    totalPendingInr,
    topDues: pendingOrders.slice(0, 12).map((o) => ({
      orderNumber: o.orderNumber,
      client: firstNameOnly(o.customerSnapshot?.name),
      pendingInr: o.amountPending,
      totalInr: o.totalAmount,
      status: o.status,
      dateIST: getISTDateKey(o.createdAt),
    })),
  };
}

export async function getAnalyticsSummaryTool(
  tenantId: string,
  args: { range?: "7d" | "month" } = {},
) {
  const tid = toObjectId(tenantId);
  const { start, end, label } = getISTBounds(args.range === "7d" ? "7d" : "month");
  const todayKey = getISTDateKey(new Date()) || "";
  const monthKey = todayKey.slice(0, 7);

  const [monthlyRollup, completedOrders] = await Promise.all([
    AnalyticsRollup.findOne({ tenantId: tid, periodType: "monthly", periodKey: monthKey }).lean(),
    Order.find({
      tenantId: tid,
      isDeleted: { $ne: true },
      status: "completed",
      completedAt: { $gte: start, $lte: end },
    })
      .select("totalAmount lineItems")
      .lean(),
  ]);

  const itemTotals = new Map<string, { qty: number; revenue: number }>();
  let completedRev = 0;
  for (const o of completedOrders) {
    completedRev += o.totalAmount || 0;
    for (const li of o.lineItems || []) {
      const prev = itemTotals.get(li.name) || { qty: 0, revenue: 0 };
      prev.qty += li.quantity || 1;
      prev.revenue += li.finalPrice || 0;
      itemTotals.set(li.name, prev);
    }
  }

  const topItems = [...itemTotals.entries()]
    .sort((a, b) => b[1].revenue - a[1].revenue)
    .slice(0, 5)
    .map(([name, s]) => ({ name, qty: s.qty, revenueInr: s.revenue }));

  return {
    period: label,
    completedOrdersCount: completedOrders.length,
    completedRevenueInr: completedRev,
    topServicesOrProducts: topItems,
    ...(monthlyRollup?.metrics
      ? {
          monthRollup: {
            revenueInr: monthlyRollup.metrics.revenue?.total ?? 0,
            expensesInr: monthlyRollup.metrics.expenses?.total ?? 0,
            netProfitInr: monthlyRollup.metrics.netProfit ?? 0,
            averageTicketInr: Math.round(monthlyRollup.metrics.averageTicketValue ?? 0),
          },
        }
      : {}),
  };
}

export async function getAcademySummaryTool(tenantId: string) {
  const tid = toObjectId(tenantId);
  const { start, end } = getISTBounds("month");

  const [batches, enrollments, expenses] = await Promise.all([
    AcademyBatch.find({ tenantId: tid, status: { $in: ["upcoming", "ongoing"] } })
      .select("name courseName maxSeats status startDate")
      .lean(),
    AcademyEnrollment.find({ tenantId: tid })
      .select("studentName batchId courseName status amountPending payments")
      .lean(),
    AcademyExpense.find({
      tenantId: tid,
      isDeleted: { $ne: true },
      expenseDate: { $gte: start, $lte: end },
    })
      .select("amount")
      .lean(),
  ]);

  let feesThisMonth = 0;
  let pendingTuitionInr = 0;
  let activeEnrollments = 0;
  const activePerBatch = new Map<string, number>();
  const topDues: { student: string; course: string; pendingInr: number }[] = [];

  for (const en of enrollments) {
    if (en.status === "active") {
      activeEnrollments += 1;
      const bid = en.batchId?.toString();
      if (bid) activePerBatch.set(bid, (activePerBatch.get(bid) || 0) + 1);
    }
    if ((en.amountPending || 0) > 0 && en.status !== "dropped") {
      pendingTuitionInr += en.amountPending;
      if (topDues.length < 8) {
        topDues.push({
          student: firstNameOnly(en.studentName),
          course: en.courseName,
          pendingInr: en.amountPending,
        });
      }
    }
    for (const p of en.payments || []) {
      const recAt = p.recordedAt ? new Date(p.recordedAt) : null;
      if (recAt && recAt >= start && recAt <= end) {
        feesThisMonth += p.type === "refund" ? -(p.amount || 0) : p.amount || 0;
      }
    }
  }

  const academyExpensesThisMonth = expenses.reduce((s, e) => s + (e.amount || 0), 0);

  return {
    activeEnrollments,
    feesCollectedThisMonthInr: feesThisMonth,
    academyExpensesThisMonthInr: academyExpensesThisMonth,
    pendingTuitionDuesInr: pendingTuitionInr,
    topStudentDues: topDues,
    activeBatches: batches.map((b) => {
      const enrolled = activePerBatch.get(b._id.toString()) || 0;
      return {
        batch: b.name,
        course: b.courseName,
        status: b.status,
        enrolled,
        maxSeats: b.maxSeats ?? null,
        seatsLeft: b.maxSeats ? Math.max(0, b.maxSeats - enrolled) : null,
      };
    }),
  };
}

export interface OpenAiToolSchema {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export function getAllowedAiTools(modules: ITenantModuleAccess): {
  schemas: OpenAiToolSchema[];
  handlers: Record<string, (tenantId: string, args: Record<string, unknown>) => Promise<unknown>>;
} {
  const schemas: OpenAiToolSchema[] = [];
  const handlers: Record<string, (tenantId: string, args: Record<string, unknown>) => Promise<unknown>> = {};

  if (modules.shop) {
    schemas.push(
      {
        type: "function",
        function: {
          name: "get_counter_summary",
          description:
            "Get salon counter (galla) collections broken down by Cash/UPI/Card, expenses, refunds, and net cash for today, yesterday, 7d, or this month.",
          parameters: {
            type: "object",
            properties: {
              range: { type: "string", enum: ["today", "yesterday", "7d", "month"] },
            },
          },
        },
      },
      {
        type: "function",
        function: {
          name: "get_stock_summary",
          description: "Check product inventory: low-stock items, sealed stock count, in-use opened units, or search a product by name.",
          parameters: {
            type: "object",
            properties: {
              filter: { type: "string", enum: ["low", "in_use", "all"] },
              search: { type: "string" },
            },
          },
        },
      },
      {
        type: "function",
        function: {
          name: "get_advance_bookings",
          description: "Get upcoming scheduled salon appointments and advance orders for the next N days (1-30).",
          parameters: {
            type: "object",
            properties: {
              daysAhead: { type: "number" },
            },
          },
        },
      },
      {
        type: "function",
        function: {
          name: "get_pending_dues",
          description: "Get total unpaid customer order dues and top pending customer balances.",
          parameters: { type: "object", properties: {} },
        },
      },
      {
        type: "function",
        function: {
          name: "get_analytics_summary",
          description: "Get completed revenue, top-selling services/products, and monthly P&L metrics.",
          parameters: {
            type: "object",
            properties: {
              range: { type: "string", enum: ["7d", "month"] },
            },
          },
        },
      },
    );

    handlers.get_counter_summary = (tid, a) =>
      getCounterSummaryTool(tid, a as { range?: CounterRange });
    handlers.get_stock_summary = (tid, a) =>
      getStockSummaryTool(tid, a as { filter?: "low" | "in_use" | "all"; search?: string });
    handlers.get_advance_bookings = (tid, a) =>
      getAdvanceBookingsTool(tid, a as { daysAhead?: number });
    handlers.get_pending_dues = (tid) => getPendingDuesTool(tid);
    handlers.get_analytics_summary = (tid, a) =>
      getAnalyticsSummaryTool(tid, a as { range?: "7d" | "month" });
  }

  if (modules.academy) {
    schemas.push({
      type: "function",
      function: {
        name: "get_academy_summary",
        description: "Get academy active enrollments, fees collected this month, pending student tuition dues, and open batch seats.",
        parameters: { type: "object", properties: {} },
      },
    });
    handlers.get_academy_summary = (tid) => getAcademySummaryTool(tid);
  }

  return { schemas, handlers };
}
