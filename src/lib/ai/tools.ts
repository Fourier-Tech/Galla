import { Types } from "mongoose";
import { Order } from "@/lib/db/models/order.model";
import { Expense } from "@/lib/db/models/expense.model";
import { Product } from "@/lib/db/models/product.model";
import { ProductUnit } from "@/lib/db/models/product-unit.model";
import { Customer } from "@/lib/db/models/customer.model";
import { CustomerReplacement } from "@/lib/db/models/customer-replacement.model";
import { Service } from "@/lib/db/models/service.model";
import { PackageTemplate } from "@/lib/db/models/package-template.model";
import { Supplier } from "@/lib/db/models/supplier.model";
import { PurchaseOrder } from "@/lib/db/models/purchase-order.model";
import { WhatsappCampaign } from "@/lib/db/models/whatsapp-campaign.model";
import { AnalyticsRollup } from "@/lib/db/models/analytics-rollup.model";
import Tenant, { type ITenantModuleAccess } from "@/lib/db/models/tenant.model";
import { AcademyBatch } from "@/lib/db/models/academy-batch.model";
import { AcademyEnrollment } from "@/lib/db/models/academy-enrollment.model";
import { AcademyExpense } from "@/lib/db/models/academy-expense.model";
import { AcademyCourse } from "@/lib/db/models/academy-course.model";
import { AcademyTutor } from "@/lib/db/models/academy-tutor.model";
import { AcademyStudent } from "@/lib/db/models/academy-student.model";
import { formatMinutesTo12h, getBatchSlotForWeekday } from "@/lib/academy/schedule";
import { getISTDateKey } from "@/lib/utils";

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const IST_WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

export type DateRangePreset = "today" | "yesterday" | "7d" | "month" | "last_month" | "all";

function parseIstYmdStartUtc(ymd: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd.trim());
  if (!m) return null;
  const utc = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 0, 0, 0, 0);
  return new Date(utc - IST_OFFSET_MS);
}

/** Resolves UTC Date bounds for IST (+05:30) ranges or custom YYYY-MM-DD dates. */
export function getISTBounds(
  range: DateRangePreset = "today",
  now = new Date(),
  fromDate?: string,
  toDate?: string,
): { start: Date; end: Date; label: string } {
  const istNow = new Date(now.getTime() + IST_OFFSET_MS);
  const y = istNow.getUTCFullYear();
  const m = istNow.getUTCMonth();
  const d = istNow.getUTCDate();
  const todayStartUtc = new Date(Date.UTC(y, m, d, 0, 0, 0, 0) - IST_OFFSET_MS);
  const todayEndUtc = new Date(todayStartUtc.getTime() + DAY_MS - 1);

  if (fromDate || toDate) {
    const customStart = (fromDate ? parseIstYmdStartUtc(fromDate) : null) ?? todayStartUtc;
    const customEndBase = (toDate ? parseIstYmdStartUtc(toDate) : null) ?? customStart;
    const customEnd = new Date(customEndBase.getTime() + DAY_MS - 1);
    return {
      start: customStart,
      end: customEnd >= customStart ? customEnd : new Date(customStart.getTime() + DAY_MS - 1),
      label: `${getISTDateKey(customStart)} to ${getISTDateKey(customEnd)} (IST)`,
    };
  }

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
  if (range === "last_month") {
    const firstThisMonth = Date.UTC(y, m, 1, 0, 0, 0, 0) - IST_OFFSET_MS;
    const firstLastMonth = Date.UTC(y, m - 1, 1, 0, 0, 0, 0) - IST_OFFSET_MS;
    return {
      start: new Date(firstLastMonth),
      end: new Date(firstThisMonth - 1),
      label: "Last Month (IST)",
    };
  }
  if (range === "all") {
    return { start: new Date(0), end: todayEndUtc, label: "All Time" };
  }
  return { start: todayStartUtc, end: todayEndUtc, label: "Today (IST)" };
}

export function escapeRegexLiteral(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function fullDisplayName(name?: string | null, fallback = "Client"): string {
  const clean = (name || "").replace(/\s+/g, " ").trim();
  return clean || fallback;
}

function toObjectId(tenantId: string | Types.ObjectId): Types.ObjectId {
  return typeof tenantId === "string" ? new Types.ObjectId(tenantId) : tenantId;
}

export function getTodayISTWeekday(now = new Date()): string {
  const ist = new Date(now.getTime() + IST_OFFSET_MS);
  return IST_WEEKDAYS[ist.getUTCDay()];
}

/* ---------------- 1. COUNTER, ORDERS & STAFF ---------------- */
export async function queryCounterAndOrdersTool(
  tenantId: string,
  args: {
    range?: DateRangePreset;
    fromDate?: string;
    toDate?: string;
    orderNumber?: string;
    staffName?: string;
  } = {},
) {
  const tid = toObjectId(tenantId);

  if (args.orderNumber?.trim()) {
    const cleanNum = args.orderNumber.trim().replace(/^#/, "");
    const order = await Order.findOne({
      tenantId: tid,
      isDeleted: { $ne: true },
      orderNumber: { $regex: escapeRegexLiteral(cleanNum), $options: "i" },
    })
      .select(
        "orderNumber customerSnapshot orderType status lineItems subtotal discountAmount totalAmount amountPaid amountPending paymentMode scheduledFor scheduledTime createdAt completedAt",
      )
      .lean();

    if (!order) {
      return { found: false, message: `No order matching "${args.orderNumber}".` };
    }
    return {
      found: true,
      order: {
        orderNumber: order.orderNumber,
        client: fullDisplayName(order.customerSnapshot?.name),
        type: order.orderType,
        status: order.status,
        totalInr: order.totalAmount,
        paidInr: order.amountPaid,
        pendingInr: order.amountPending,
        discountInr: order.discountAmount,
        paymentMode: order.paymentMode,
        scheduledDateIST: getISTDateKey(order.scheduledFor),
        scheduledTime: order.scheduledTime || null,
        createdIST: getISTDateKey(order.createdAt),
        completedIST: getISTDateKey(order.completedAt),
        items: (order.lineItems || []).map((li) => ({
          name: li.name,
          type: li.itemType,
          qty: li.quantity,
          priceInr: li.finalPrice,
          staff: li.staffName || null,
        })),
      },
    };
  }

  const range: DateRangePreset =
    args.range && ["today", "yesterday", "7d", "month", "last_month", "all"].includes(args.range)
      ? args.range
      : "today";
  const { start, end, label } = getISTBounds(range, new Date(), args.fromDate, args.toDate);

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
      .select(
        "orderNumber status customerSnapshot totalAmount amountPending payments refundDetails lineItems createdAt",
      )
      .sort({ createdAt: -1 })
      .lean(),
    Expense.find({
      tenantId: tid,
      expenseDate: { $gte: start, $lte: end },
      category: { $ne: "stock_transfer_internal" },
    })
      .select("amount paymentMode")
      .lean(),
  ]);

  let cashCollected = 0;
  let upiCollected = 0;
  let cardCollected = 0;
  let refundsTotal = 0;
  let cashRefunds = 0;
  let createdOrdersCount = 0;
  let completedOrdersCount = 0;
  const staffTotals = new Map<string, { items: number; revenueInr: number }>();
  const staffFilter = args.staffName?.trim().toLowerCase();

  for (const o of orders) {
    const createdInRange = o.createdAt >= start && o.createdAt <= end;
    if (createdInRange) {
      createdOrdersCount += 1;
      if (o.status === "completed") completedOrdersCount += 1;

      if (o.status !== "cancelled_refunded" && o.status !== "cancelled_converted") {
        for (const li of o.lineItems || []) {
          if (li.staffName) {
            const k = li.staffName.trim();
            if (!staffFilter || k.toLowerCase().includes(staffFilter)) {
              const cur = staffTotals.get(k) || { items: 0, revenueInr: 0 };
              cur.items += li.quantity || 1;
              cur.revenueInr += li.finalPrice || 0;
              staffTotals.set(k, cur);
            }
          }
          for (const comp of li.packageDetails?.components || []) {
            if (comp.staffName) {
              const k = comp.staffName.trim();
              if (!staffFilter || k.toLowerCase().includes(staffFilter)) {
                const cur = staffTotals.get(k) || { items: 0, revenueInr: 0 };
                cur.items += 1;
                cur.revenueInr += comp.componentPrice || 0;
                staffTotals.set(k, cur);
              }
            }
          }
        }
      }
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
      const amt = o.refundDetails?.refundAmount || 0;
      refundsTotal += amt;
      if (o.refundDetails?.refundMode === "cash") cashRefunds += amt;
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

  const staffBilling = [...staffTotals.entries()]
    .sort((a, b) => b[1].revenueInr - a[1].revenueInr)
    .slice(0, 10)
    .map(([staff, s]) => ({ staff, servicesDone: s.items, billedInr: Math.round(s.revenueInr) }));

  const recentOrders = orders
    .filter((o) => o.createdAt >= start && o.createdAt <= end)
    .slice(0, 10)
    .map((o) => ({
      orderNumber: o.orderNumber,
      client: fullDisplayName(o.customerSnapshot?.name),
      status: o.status,
      totalInr: o.totalAmount,
      pendingInr: o.amountPending ?? 0,
      dateIST: getISTDateKey(o.createdAt),
    }));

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
    ...(staffFilter || staffBilling.length > 0 ? { staffBilling } : {}),
    ...(recentOrders.length > 0 ? { recentOrders } : {}),
  };
}

/* ---------------- 2. ADVANCE BOOKINGS (OVERDUE + UPCOMING), DUES & REPLACEMENTS ---------------- */
export async function queryBookingsAndDuesTool(
  tenantId: string,
  args: {
    section?: "all" | "advance_overdue" | "advance_upcoming" | "dues" | "replacements";
    daysAhead?: number;
  } = {},
) {
  const tid = toObjectId(tenantId);
  const section =
    args.section &&
    ["all", "advance_overdue", "advance_upcoming", "dues", "replacements"].includes(args.section)
      ? args.section
      : "all";
  const days = Math.min(30, Math.max(1, Number(args.daysAhead) || 14));
  const { start } = getISTBounds("today");
  const todayKey = getISTDateKey(new Date()) || "";
  const end = new Date(start.getTime() + days * DAY_MS - 1);

  const includeBookings =
    section === "all" || section === "advance_overdue" || section === "advance_upcoming";
  const includeDues = section === "all" || section === "dues";
  const includeReplacements = section === "all" || section === "replacements";

  const [rawBookings, pendingOrders, replacements] = await Promise.all([
    includeBookings
      ? Order.find({
          tenantId: tid,
          isDeleted: { $ne: true },
          status: { $in: ["advance_paid", "created", "replacement", "replacement_pending"] },
          scheduledFor: { $lte: end, $ne: null },
        })
          .select("orderNumber customerSnapshot status scheduledFor scheduledTime totalAmount amountPaid amountPending lineItems")
          .sort({ scheduledFor: 1 })
          .limit(30)
          .lean()
      : Promise.resolve([]),
    includeDues
      ? Order.find({
          tenantId: tid,
          isDeleted: { $ne: true },
          status: { $nin: ["cancelled_refunded", "cancelled_converted"] },
          amountPending: { $gt: 0 },
        })
          .select("orderNumber customerSnapshot amountPending totalAmount status createdAt")
          .sort({ amountPending: -1, createdAt: -1 })
          .limit(25)
          .lean()
      : Promise.resolve([]),
    includeReplacements
      ? CustomerReplacement.find({
          tenantId: tid,
          status: { $in: ["pending_dealer", "arrived_call_client"] },
        })
          .select("orderNumber customerName productName pendingQuantity expectedDate status")
          .sort({ expectedDate: 1 })
          .limit(12)
          .lean()
      : Promise.resolve([]),
  ]);

  const mappedBookings = rawBookings
    .filter((b) => {
      // Exclude plain debt orders without an actual advance or scheduled booking date
      if (b.status === "created" && !b.scheduledFor) return false;
      return true;
    })
    .map((b) => {
      const dateIST = getISTDateKey(b.scheduledFor) || "";
      return {
        orderNumber: b.orderNumber,
        client: fullDisplayName(b.customerSnapshot?.name),
        status: b.status,
        dateIST,
        time: b.scheduledTime || "Not set",
        isOverdue: Boolean(dateIST && dateIST < todayKey),
        services: (b.lineItems || []).map((li) => li.name).slice(0, 3),
        totalInr: b.totalAmount,
        paidInr: b.amountPaid,
        pendingInr: b.amountPending,
      };
    });

  const overdueBookings = mappedBookings.filter((b) => b.isOverdue).slice(0, 12);
  const upcomingBookings = mappedBookings.filter((b) => !b.isOverdue).slice(0, 12);
  const totalPendingDuesInr = pendingOrders.reduce((s, o) => s + (o.amountPending || 0), 0);

  return {
    todayIST: todayKey,
    ...(includeBookings
      ? {
          overdueBookingsCount: overdueBookings.length,
          upcomingBookingsCount: upcomingBookings.length,
          overdueBookings,
          upcomingBookings,
        }
      : {}),
    ...(includeDues
      ? {
          pendingDuesCount: pendingOrders.length,
          totalPendingDuesInr,
          topDues: pendingOrders.slice(0, 10).map((o) => ({
            orderNumber: o.orderNumber,
            client: fullDisplayName(o.customerSnapshot?.name),
            pendingInr: o.amountPending,
            totalInr: o.totalAmount,
            dateIST: getISTDateKey(o.createdAt),
          })),
        }
      : {}),
    ...(includeReplacements
      ? {
          pendingReplacementsCount: replacements.length,
          replacements: replacements.map((r) => ({
            orderNumber: r.orderNumber,
            client: fullDisplayName(r.customerName),
            product: r.productName,
            pendingQty: r.pendingQuantity,
            expectedDateIST: getISTDateKey(r.expectedDate),
            status: r.status,
          })),
        }
      : {}),
  };
}

/* ---------------- 3. INVENTORY, EXPIRY, SUPPLIERS & POs ---------------- */
export async function queryInventoryAndSuppliersTool(
  tenantId: string,
  args: {
    section?: "overview" | "list" | "low" | "in_use" | "expiring" | "suppliers" | "purchase_orders";
    search?: string;
  } = {},
) {
  const tid = toObjectId(tenantId);
  const section =
    args.section &&
    ["overview", "list", "low", "in_use", "expiring", "suppliers", "purchase_orders"].includes(
      args.section,
    )
      ? args.section
      : "overview";
  const search = args.search?.trim();

  if (section === "suppliers") {
    const query: Record<string, unknown> = { tenantId: tid, isActive: true };
    if (search) query.name = { $regex: escapeRegexLiteral(search), $options: "i" };
    const suppliers = await Supplier.find(query)
      .select("name companyName totalPurchases totalPaid totalPending totalCredit")
      .sort({ totalPending: -1, name: 1 })
      .limit(15)
      .lean();
    return {
      suppliersCount: suppliers.length,
      totalPayableInr: suppliers.reduce((s, x) => s + (x.totalPending || 0), 0),
      suppliers: suppliers.map((s) => ({
        name: s.name,
        company: s.companyName || null,
        totalPurchasesInr: s.totalPurchases ?? 0,
        paidInr: s.totalPaid ?? 0,
        pendingPayableInr: s.totalPending ?? 0,
        creditInr: s.totalCredit ?? 0,
      })),
    };
  }

  if (section === "purchase_orders") {
    const pos = await PurchaseOrder.find({ tenantId: tid })
      .select("purchaseOrderNumber supplierSnapshot totalAmount amountPaid amountPending paymentStatus settlementMode invoiceDate expectedDeliveryDate")
      .sort({ invoiceDate: -1 })
      .limit(15)
      .lean();
    return {
      recentCount: pos.length,
      totalUnpaidPoInr: pos.reduce((s, p) => s + (p.amountPending || 0), 0),
      purchaseOrders: pos.map((p) => ({
        poNumber: p.purchaseOrderNumber,
        supplier: p.supplierSnapshot?.name || "Supplier",
        totalInr: p.totalAmount,
        paidInr: p.amountPaid,
        pendingInr: p.amountPending,
        paymentStatus: p.paymentStatus,
        settlementMode: p.settlementMode || "completed",
        invoiceDateIST: getISTDateKey(p.invoiceDate),
        expectedDeliveryIST: getISTDateKey(p.expectedDeliveryDate),
      })),
    };
  }

  const productQuery: Record<string, unknown> = { tenantId: tid, isActive: true };
  if (search) productQuery.name = { $regex: escapeRegexLiteral(search), $options: "i" };

  const [products, openUnits] = await Promise.all([
    Product.find(productQuery)
      .select("name category stock inUseUnitsCount defectiveStock lowStockThreshold expectedSellPrice purchaseCost expiryDate")
      .sort({ stock: 1, name: 1 })
      .lean(),
    ProductUnit.countDocuments({ tenantId: tid, status: "open" }),
  ]);

  const now = new Date();
  const in30Days = new Date(now.getTime() + 30 * DAY_MS);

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

  const expiringProducts = products
    .filter((p) => p.expiryDate && new Date(p.expiryDate) <= in30Days)
    .sort((a, b) => new Date(a.expiryDate!).getTime() - new Date(b.expiryDate!).getTime())
    .slice(0, 12)
    .map((p) => ({
      name: p.name,
      sealedStock: p.stock ?? 0,
      expiryIST: getISTDateKey(p.expiryDate),
      alreadyExpired: new Date(p.expiryDate!) < now,
    }));

  const productList = !search && (section === "overview" || section === "list")
    ? products.slice(0, 25).map((p) => ({
        name: p.name,
        category: p.category,
        sealedStock: p.stock ?? 0,
        inUseUnits: p.inUseUnitsCount ?? 0,
        sellPriceInr: p.expectedSellPrice ?? 0,
      }))
    : undefined;

  return {
    section,
    totalActiveProducts: products.length,
    outOfStockCount: products.filter((p) => (p.stock ?? 0) === 0).length,
    lowStockCount: products.filter((p) => (p.stock ?? 0) <= (p.lowStockThreshold ?? 5)).length,
    totalOpenInUseUnits: openUnits,
    expiringSoonCount: expiringProducts.length,
    ...(productList ? { productsShowing: productList.length, products: productList } : {}),
    ...(search
      ? {
          searchResults: products.slice(0, 10).map((p) => ({
            name: p.name,
            category: p.category,
            sealedStock: p.stock ?? 0,
            inUseUnits: p.inUseUnitsCount ?? 0,
            defectiveStock: p.defectiveStock ?? 0,
            costPriceInr: p.purchaseCost ?? 0,
            sellPriceInr: p.expectedSellPrice ?? 0,
            expiryIST: getISTDateKey(p.expiryDate),
          })),
        }
      : {}),
    ...(section === "overview" || section === "low" ? { lowStockItems } : {}),
    ...(section === "in_use" ? { inUseProducts } : {}),
    ...(section === "expiring" ? { expiringProducts } : {}),
  };
}

/* ---------------- 4. EXPENSES ---------------- */
export async function queryExpensesTool(
  tenantId: string,
  args: { range?: DateRangePreset; fromDate?: string; toDate?: string; category?: string } = {},
) {
  const tid = toObjectId(tenantId);
  const range: DateRangePreset =
    args.range && ["today", "yesterday", "7d", "month", "last_month", "all"].includes(args.range)
      ? args.range
      : "month";
  const { start, end, label } = getISTBounds(range, new Date(), args.fromDate, args.toDate);

  const query: Record<string, unknown> = {
    tenantId: tid,
    expenseDate: { $gte: start, $lte: end },
  };
  if (args.category?.trim()) {
    query.category = args.category.trim().toLowerCase();
  } else {
    query.category = { $ne: "stock_transfer_internal" };
  }

  const expenses = await Expense.find(query)
    .select("title category amount paymentMode expenseDate recipient")
    .sort({ expenseDate: -1 })
    .lean();

  const byCategory = new Map<string, number>();
  let totalInr = 0;
  for (const e of expenses) {
    totalInr += e.amount || 0;
    byCategory.set(e.category, (byCategory.get(e.category) || 0) + (e.amount || 0));
  }

  return {
    period: label,
    count: expenses.length,
    totalInr,
    byCategory: [...byCategory.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([category, amountInr]) => ({ category, amountInr })),
    recentExpenses: expenses.slice(0, 12).map((e) => ({
      title: e.title,
      category: e.category,
      amountInr: e.amount,
      mode: e.paymentMode,
      dateIST: getISTDateKey(e.expenseDate),
    })),
  };
}

/* ---------------- 5. SERVICES, PACKAGES & CUSTOMERS ---------------- */
export async function queryServicesAndCustomersTool(
  tenantId: string,
  args: {
    section?: "services" | "packages" | "customers";
    filter?: "top" | "favorites" | "recent" | "dues";
    search?: string;
  } = {},
) {
  const tid = toObjectId(tenantId);
  const section =
    args.section === "services" || args.section === "packages" ? args.section : "customers";
  const search = args.search?.trim();

  if (section === "services") {
    const q: Record<string, unknown> = { tenantId: tid, isActive: true };
    if (search) q.name = { $regex: escapeRegexLiteral(search), $options: "i" };
    const services = await Service.find(q)
      .select("name category price")
      .sort({ category: 1, name: 1 })
      .limit(20)
      .lean();
    return {
      count: services.length,
      services: services.map((s) => ({
        name: s.name,
        category: s.category,
        priceInr: s.price,
      })),
    };
  }

  if (section === "packages") {
    const q: Record<string, unknown> = { tenantId: tid, isActive: true };
    if (search) q.name = { $regex: escapeRegexLiteral(search), $options: "i" };
    const pkgs = await PackageTemplate.find(q)
      .select("name pricingType packagePrice services products")
      .sort({ name: 1 })
      .limit(15)
      .lean();
    return {
      count: pkgs.length,
      packages: pkgs.map((p) => ({
        name: p.name,
        priceInr: p.packagePrice,
        pricingType: p.pricingType,
        services: (p.services || []).map((s) => s.name),
        products: (p.products || []).map((pr) => `${pr.name} x${pr.quantity}`),
      })),
    };
  }

  const filterMode =
    args.filter === "favorites" || args.filter === "recent" || args.filter === "dues"
      ? args.filter
      : "top";
  const query: Record<string, unknown> = { tenantId: tid, isActive: true };
  if (filterMode === "favorites") query.isFavorite = true;
  if (filterMode === "dues") query["stats.outstandingBalance"] = { $gt: 0 };
  if (search) query.name = { $regex: escapeRegexLiteral(search), $options: "i" };

  const sortSpec: Record<string, 1 | -1> =
    filterMode === "recent"
      ? { "stats.lastVisitAt": -1, updatedAt: -1 }
      : filterMode === "dues"
        ? { "stats.outstandingBalance": -1 }
        : { "stats.totalSpend": -1, "stats.totalVisits": -1 };

  const [totalCustomers, favoriteCount, customers] = await Promise.all([
    Customer.countDocuments({ tenantId: tid, isActive: true }),
    Customer.countDocuments({ tenantId: tid, isActive: true, isFavorite: true }),
    Customer.find(query).select("name stats isFavorite").sort(sortSpec).limit(15).lean(),
  ]);

  return {
    filterApplied: filterMode,
    totalCustomers,
    favoriteCount,
    customers: customers.map((c) => ({
      name: c.name,
      visits: c.stats?.totalVisits ?? 0,
      totalSpendInr: c.stats?.totalSpend ?? 0,
      outstandingInr: c.stats?.outstandingBalance ?? 0,
      isFavorite: Boolean(c.isFavorite),
      lastVisitIST: getISTDateKey(c.stats?.lastVisitAt),
    })),
  };
}

/* ---------------- 6. ANALYTICS, WHATSAPP CAMPAIGNS & ACCOUNT PLAN ---------------- */
export async function queryAnalyticsAndAccountTool(
  tenantId: string,
  args: { section?: "pnl" | "campaigns" | "account"; range?: "7d" | "month" | "last_month" } = {},
) {
  const tid = toObjectId(tenantId);
  const section =
    args.section === "campaigns" || args.section === "account" ? args.section : "pnl";

  if (section === "account") {
    const tenant = await Tenant.findById(tid)
      .select("tenantCode name status planType planKey planExpiresAt enabledModules gstin stateCode address whatsappConfig.enabled")
      .lean();
    if (!tenant) return { error: "Account not found." };
    return {
      salonName: tenant.name,
      code: tenant.tenantCode || null,
      status: tenant.status,
      planType: tenant.planType,
      planKey: tenant.planKey || "trial",
      planExpiresIST: getISTDateKey(tenant.planExpiresAt),
      modules: tenant.enabledModules,
      whatsappBroadcastConnected: Boolean(tenant.whatsappConfig?.enabled),
      gstin: tenant.gstin || null,
      stateCode: tenant.stateCode || null,
    };
  }

  if (section === "campaigns") {
    const campaigns = await WhatsappCampaign.find({ tenantId: tid })
      .select("campaignType festivalGreeting templateType targetCount sentCount failedCount status createdAt")
      .sort({ createdAt: -1 })
      .limit(10)
      .lean();
    return {
      campaignsCount: campaigns.length,
      campaigns: campaigns.map((c) => ({
        type: c.campaignType,
        greeting: c.festivalGreeting || null,
        templateType: c.templateType,
        target: c.targetCount,
        sent: c.sentCount,
        failed: c.failedCount,
        status: c.status,
        dateIST: getISTDateKey(c.createdAt),
      })),
    };
  }

  const range: DateRangePreset =
    args.range === "7d" || args.range === "last_month" ? args.range : "month";
  const { start, end, label } = getISTBounds(range);
  const refDate = range === "last_month" ? start : new Date();
  const monthKey = (getISTDateKey(refDate) || "").slice(0, 7);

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

  return {
    period: label,
    completedOrdersCount: completedOrders.length,
    completedRevenueInr: completedRev,
    topServicesOrProducts: [...itemTotals.entries()]
      .sort((a, b) => b[1].revenue - a[1].revenue)
      .slice(0, 6)
      .map(([name, s]) => ({ name, qty: s.qty, revenueInr: s.revenue })),
    ...(monthlyRollup?.metrics
      ? {
          monthRollup: {
            periodKey: monthKey,
            revenueInr: monthlyRollup.metrics.revenue?.total ?? 0,
            expensesInr: monthlyRollup.metrics.expenses?.total ?? 0,
            netProfitInr: monthlyRollup.metrics.netProfit ?? 0,
            footfall: monthlyRollup.metrics.footfall ?? 0,
            averageTicketInr: Math.round(monthlyRollup.metrics.averageTicketValue ?? 0),
          },
        }
      : {}),
  };
}

/* ---------------- 7. FULL ACADEMY WORKSPACE QUERY ---------------- */
export async function queryAcademyTool(
  tenantId: string,
  args: {
    section?: "overview" | "schedule_today" | "batches" | "students" | "courses" | "tutors" | "expenses";
    range?: DateRangePreset;
    search?: string;
  } = {},
) {
  const tid = toObjectId(tenantId);
  const section =
    args.section &&
    ["overview", "schedule_today", "batches", "students", "courses", "tutors", "expenses"].includes(
      args.section,
    )
      ? args.section
      : "overview";
  const range: DateRangePreset =
    args.range && ["today", "yesterday", "7d", "month", "last_month", "all"].includes(args.range)
      ? args.range
      : "month";
  const { start, end, label } = getISTBounds(range);
  const search = args.search?.trim();

  if (section === "courses") {
    const q: Record<string, unknown> = { tenantId: tid, isActive: true };
    if (search) q.name = { $regex: escapeRegexLiteral(search), $options: "i" };
    const courses = await AcademyCourse.find(q)
      .select("name category durationValue durationUnit totalSessions courseFee defaultTutorName")
      .sort({ name: 1 })
      .limit(15)
      .lean();
    return {
      count: courses.length,
      courses: courses.map((c) => ({
        name: c.name,
        category: c.category,
        duration: `${c.durationValue} ${c.durationUnit}`,
        sessions: c.totalSessions ?? null,
        feeInr: c.courseFee,
        defaultTutor: c.defaultTutorName || null,
      })),
    };
  }

  if (section === "tutors") {
    const q: Record<string, unknown> = { tenantId: tid, isActive: true };
    if (search) q.name = { $regex: escapeRegexLiteral(search), $options: "i" };
    const tutors = await AcademyTutor.find(q)
      .select("name specialization payType payRate")
      .sort({ name: 1 })
      .limit(15)
      .lean();
    return {
      count: tutors.length,
      tutors: tutors.map((t) => ({
        name: t.name,
        specialization: t.specialization || null,
        payType: t.payType,
        payRate: t.payRate,
      })),
    };
  }

  if (section === "students") {
    const eq: Record<string, unknown> = { tenantId: tid };
    if (search) eq.studentName = { $regex: escapeRegexLiteral(search), $options: "i" };
    const [totalStudents, enrollments] = await Promise.all([
      AcademyStudent.countDocuments({ tenantId: tid, isActive: true }),
      AcademyEnrollment.find(eq)
        .select("enrollmentNumber studentName batchName courseName netFee amountPaid amountPending status attendedClasses totalClasses certificateIssued")
        .sort({ enrolledAt: -1 })
        .limit(15)
        .lean(),
    ]);
    return {
      totalStudents,
      enrollments: enrollments.map((e) => ({
        enrollmentNumber: e.enrollmentNumber,
        student: e.studentName,
        course: e.courseName,
        batch: e.batchName,
        status: e.status,
        netFeeInr: e.netFee,
        paidInr: e.amountPaid,
        pendingInr: e.amountPending,
        attendance: `${e.attendedClasses}/${e.totalClasses}`,
        certificateIssued: e.certificateIssued,
      })),
    };
  }

  if (section === "schedule_today") {
    const todayKey = getISTDateKey(new Date()) || "";
    const weekday = getTodayISTWeekday();
    const batches = await AcademyBatch.find({
      tenantId: tid,
      status: { $in: ["upcoming", "ongoing"] },
    })
      .select("name courseName tutorName startDate endDate daysOfWeek startTime endTime startMinutes endMinutes daySchedules dateOverrides attendanceRecords")
      .lean();

    const todaysClasses = batches
      .filter((b) => {
        const sKey = getISTDateKey(b.startDate) || "";
        const eKey = getISTDateKey(b.endDate) || "";
        if (todayKey < sKey || todayKey > eKey) return false;
        const ov = b.dateOverrides?.find((o) => o.dateYmd === todayKey);
        if (ov) return true;
        return (b.daysOfWeek || []).some((d) => d.toLowerCase() === weekday.toLowerCase());
      })
      .map((b) => {
        const ov = b.dateOverrides?.find((o) => o.dateYmd === todayKey);
        const slot = getBatchSlotForWeekday(b, weekday);
        const att = b.attendanceRecords?.find((a) => a.dateYmd === todayKey);
        return {
          batch: b.name,
          course: b.courseName,
          tutor: b.tutorName,
          statusToday: ov ? ov.type : "scheduled",
          reason: ov?.reason || null,
          time:
            ov?.type === "holiday"
              ? "Holiday"
              : ov?.type === "rescheduled" && ov.startMinutes !== undefined && ov.endMinutes !== undefined
                ? `${formatMinutesTo12h(ov.startMinutes)} - ${formatMinutesTo12h(ov.endMinutes)}`
                : `${formatMinutesTo12h(slot.startMinutes)} - ${formatMinutesTo12h(slot.endMinutes)}`,
          presentCount: att ? att.presentEnrollmentIds.length : null,
        };
      });

    return { todayIST: todayKey, weekday, classesCount: todaysClasses.length, todaysClasses };
  }

  if (section === "expenses") {
    const expenses = await AcademyExpense.find({
      tenantId: tid,
      isDeleted: { $ne: true },
      expenseDate: { $gte: start, $lte: end },
    })
      .select("category amount description paymentMode tutorName batchName expenseDate")
      .sort({ expenseDate: -1 })
      .lean();
    const byCategory = new Map<string, number>();
    let totalInr = 0;
    for (const e of expenses) {
      totalInr += e.amount || 0;
      byCategory.set(e.category, (byCategory.get(e.category) || 0) + (e.amount || 0));
    }
    return {
      period: label,
      count: expenses.length,
      totalInr,
      byCategory: [...byCategory.entries()]
        .sort((a, b) => b[1] - a[1])
        .map(([category, amountInr]) => ({ category, amountInr })),
      recentExpenses: expenses.slice(0, 10).map((e) => ({
        description: e.description,
        category: e.category,
        amountInr: e.amount,
        tutor: e.tutorName || null,
        dateIST: getISTDateKey(e.expenseDate),
      })),
    };
  }

  // "overview" or "batches"
  const [batches, enrollments, expenses] = await Promise.all([
    AcademyBatch.find({ tenantId: tid, status: { $in: ["upcoming", "ongoing"] } })
      .select("name courseName tutorName maxSeats status startDate endDate")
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

  let feesInRange = 0;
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
      if (topDues.length < 10) {
        topDues.push({
          student: fullDisplayName(en.studentName, "Student"),
          course: en.courseName,
          pendingInr: en.amountPending,
        });
      }
    }
    for (const p of en.payments || []) {
      const recAt = p.recordedAt ? new Date(p.recordedAt) : null;
      if (recAt && recAt >= start && recAt <= end) {
        feesInRange += p.type === "refund" ? -(p.amount || 0) : p.amount || 0;
      }
    }
  }

  const expensesInRange = expenses.reduce((s, e) => s + (e.amount || 0), 0);

  return {
    period: label,
    activeEnrollments,
    feesCollectedInPeriodInr: feesInRange,
    academyExpensesInPeriodInr: expensesInRange,
    netAcademySurplusInr: feesInRange - expensesInRange,
    pendingTuitionDuesInr: pendingTuitionInr,
    topStudentDues: topDues,
    activeBatches: batches.map((b) => {
      const enrolled = activePerBatch.get(b._id.toString()) || 0;
      return {
        batch: b.name,
        course: b.courseName,
        tutor: b.tutorName,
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
          name: "query_counter_and_orders",
          description:
            "Get counter cash/UPI/card collections, expenses, net galla, look up an order #, or check staff-wise billing for any date/range.",
          parameters: {
            type: "object",
            properties: {
              range: { type: "string", enum: ["today", "yesterday", "7d", "month", "last_month", "all"] },
              fromDate: { type: "string" },
              toDate: { type: "string" },
              orderNumber: { type: "string" },
              staffName: { type: "string" },
            },
          },
        },
      },
      {
        type: "function",
        function: {
          name: "query_bookings_and_dues",
          description:
            "Get overdue past advance bookings, upcoming advance bookings, pending customer order dues, and pending replacements.",
          parameters: {
            type: "object",
            properties: {
              section: {
                type: "string",
                enum: ["all", "advance_overdue", "advance_upcoming", "dues", "replacements"],
              },
              daysAhead: { type: "number" },
            },
          },
        },
      },
      {
        type: "function",
        function: {
          name: "query_inventory_and_suppliers",
          description:
            "Check inventory (list products with stock quantities, low stock, in-use units, expiring items, product search), supplier dues, or purchase orders.",
          parameters: {
            type: "object",
            properties: {
              section: {
                type: "string",
                enum: ["overview", "list", "low", "in_use", "expiring", "suppliers", "purchase_orders"],
              },
              search: { type: "string" },
            },
          },
        },
      },
      {
        type: "function",
        function: {
          name: "query_expenses",
          description: "Get shop expenses grouped by category (salary, rent, refreshments, etc.) and recent items.",
          parameters: {
            type: "object",
            properties: {
              range: { type: "string", enum: ["today", "yesterday", "7d", "month", "last_month", "all"] },
              fromDate: { type: "string" },
              toDate: { type: "string" },
              category: { type: "string" },
            },
          },
        },
      },
      {
        type: "function",
        function: {
          name: "query_services_and_customers",
          description: "List or search salon services, package templates, or customers (top, favorites, recent, dues).",
          parameters: {
            type: "object",
            properties: {
              section: { type: "string", enum: ["services", "packages", "customers"] },
              filter: { type: "string", enum: ["top", "favorites", "recent", "dues"] },
              search: { type: "string" },
            },
          },
        },
      },
    );

    handlers.query_counter_and_orders = (tid, a) =>
      queryCounterAndOrdersTool(
        tid,
        a as { range?: DateRangePreset; fromDate?: string; toDate?: string; orderNumber?: string; staffName?: string },
      );
    handlers.query_bookings_and_dues = (tid, a) =>
      queryBookingsAndDuesTool(
        tid,
        a as {
          section?: "all" | "advance_overdue" | "advance_upcoming" | "dues" | "replacements";
          daysAhead?: number;
        },
      );
    handlers.query_inventory_and_suppliers = (tid, a) =>
      queryInventoryAndSuppliersTool(
        tid,
        a as {
          section?: "overview" | "list" | "low" | "in_use" | "expiring" | "suppliers" | "purchase_orders";
          search?: string;
        },
      );
    handlers.query_expenses = (tid, a) =>
      queryExpensesTool(
        tid,
        a as { range?: DateRangePreset; fromDate?: string; toDate?: string; category?: string },
      );
    handlers.query_services_and_customers = (tid, a) =>
      queryServicesAndCustomersTool(
        tid,
        a as {
          section?: "services" | "packages" | "customers";
          filter?: "top" | "favorites" | "recent" | "dues";
          search?: string;
        },
      );
  }

  // Account info & analytics apply to any active workspace
  schemas.push({
    type: "function",
    function: {
      name: "query_analytics_and_account",
      description:
        "Get P&L trends and top items, WhatsApp broadcast campaign stats, or salon plan/expiry & GST details.",
      parameters: {
        type: "object",
        properties: {
          section: { type: "string", enum: ["pnl", "campaigns", "account"] },
          range: { type: "string", enum: ["7d", "month", "last_month"] },
        },
      },
    },
  });
  handlers.query_analytics_and_account = (tid, a) =>
    queryAnalyticsAndAccountTool(
      tid,
      a as { section?: "pnl" | "campaigns" | "account"; range?: "7d" | "month" | "last_month" },
    );

  if (modules.academy) {
    schemas.push({
      type: "function",
      function: {
        name: "query_academy",
        description:
          "Query Galla Academy: fees/overview, today's batch schedule & attendance, batches, students, courses, tutors, or expenses.",
        parameters: {
          type: "object",
          properties: {
            section: {
              type: "string",
              enum: ["overview", "schedule_today", "batches", "students", "courses", "tutors", "expenses"],
            },
            range: { type: "string", enum: ["today", "yesterday", "7d", "month", "last_month", "all"] },
            search: { type: "string" },
          },
        },
      },
    });
    handlers.query_academy = (tid, a) =>
      queryAcademyTool(
        tid,
        a as {
          section?: "overview" | "schedule_today" | "batches" | "students" | "courses" | "tutors" | "expenses";
          range?: DateRangePreset;
          search?: string;
        },
      );
  }

  return { schemas, handlers };
}
