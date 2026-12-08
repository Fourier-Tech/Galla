import { after } from "next/server";
import { Types } from "mongoose";
import { AnalyticsRollup, AnalyticsPeriodType, IAnalyticsRollup } from "@/lib/db/models/analytics-rollup.model";

const ACTIVE_ROLLUP_MAX_AGE_MS = 15 * 60 * 1000;

function isRollupFresh(doc: any, maxAgeMs: number = ACTIVE_ROLLUP_MAX_AGE_MS): boolean {
  if (!doc?.updatedAt) return false;
  const age = Date.now() - new Date(doc.updatedAt).getTime();
  return age >= 0 && age <= maxAgeMs;
}
import { Order } from "@/lib/db/models/order.model";
import { Expense } from "@/lib/db/models/expense.model";
import { Customer } from "@/lib/db/models/customer.model";
import { PurchaseOrder } from "@/lib/db/models/purchase-order.model";

// Calculate TTL expiration date based on tiered retention requirements:
// Daily: 2 months (60 days)
// Weekly: 6 months (180 days)
// Monthly: 2 years (730 days)
// Yearly: permanent (null)
export function getRollupExpirationDate(periodType: AnalyticsPeriodType, referenceDate: Date = new Date()): Date | null {
  const msInDay = 24 * 60 * 60 * 1000;
  if (periodType === "daily") {
    return new Date(referenceDate.getTime() + 60 * msInDay);
  }
  if (periodType === "weekly") {
    return new Date(referenceDate.getTime() + 180 * msInDay);
  }
  if (periodType === "monthly") {
    return new Date(referenceDate.getTime() + 730 * msInDay);
  }
  // Yearly: permanent
  return null;
}

// Generate Period Key (IST timezone)
export function getPeriodKey(date: Date, periodType: AnalyticsPeriodType): {
  periodKey: string;
  startDate: Date;
  endDate: Date;
} {
  const istOffsetMs = 5.5 * 60 * 60 * 1000;
  const istDate = new Date(date.getTime() + istOffsetMs);
  const year = istDate.getUTCFullYear();
  const month = istDate.getUTCMonth();
  const day = istDate.getUTCDate();

  if (periodType === "daily") {
    const periodKey = `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    const startUtc = Date.UTC(year, month, day) - istOffsetMs;
    const endUtc = startUtc + 24 * 60 * 60 * 1000 - 1;
    return {
      periodKey,
      startDate: new Date(startUtc),
      endDate: new Date(endUtc),
    };
  }

  if (periodType === "monthly") {
    const periodKey = `${year}-${String(month + 1).padStart(2, "0")}`;
    const startUtc = Date.UTC(year, month, 1) - istOffsetMs;
    const nextMonthYear = month === 11 ? year + 1 : year;
    const nextMonth = month === 11 ? 0 : month + 1;
    const endUtc = Date.UTC(nextMonthYear, nextMonth, 1) - istOffsetMs - 1;
    return {
      periodKey,
      startDate: new Date(startUtc),
      endDate: new Date(endUtc),
    };
  }

  if (periodType === "yearly") {
    const periodKey = `${year}`;
    const startUtc = Date.UTC(year, 0, 1) - istOffsetMs;
    const endUtc = Date.UTC(year + 1, 0, 1) - istOffsetMs - 1;
    return {
      periodKey,
      startDate: new Date(startUtc),
      endDate: new Date(endUtc),
    };
  }

  // Weekly (ISO week)
  const d = new Date(Date.UTC(year, month, day));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  const periodKey = `${year}-W${String(weekNo).padStart(2, "0")}`;

  // Start Monday, End Sunday
  const startDay = new Date(istDate);
  const diffToMonday = (istDate.getUTCDay() + 6) % 7;
  startDay.setUTCDate(istDate.getUTCDate() - diffToMonday);
  const startUtc = Date.UTC(startDay.getUTCFullYear(), startDay.getUTCMonth(), startDay.getUTCDate()) - istOffsetMs;
  const endUtc = startUtc + 7 * 24 * 60 * 60 * 1000 - 1;

  return {
    periodKey,
    startDate: new Date(startUtc),
    endDate: new Date(endUtc),
  };
}

/**
 * Order statuses that never generate standalone sales revenue.
 * Cancelled/refunded orders ("cancelled_refunded") are evaluated by net same-day cash retained
 * vs. cross-day refund expenses so prior purchase-day revenue stays intact.
 */
export const NON_REVENUE_ORDER_STATUSES = [
  "cancelled_converted",
  "replacement_pending",
  "replacement",
  "replacement_completed",
];

/**
 * Matches orders whose effective business date (orderDate ?? createdAt) falls within [startDate, endDate].
 */
export function buildEffectiveOrderDateMatch(startDate: Date, endDate: Date) {
  return {
    $or: [
      { orderDate: { $gte: startDate, $lte: endDate } },
      { orderDate: null, createdAt: { $gte: startDate, $lte: endDate } },
    ],
  };
}

/**
 * Builds MongoDB $addFields pipeline stages computing effectiveDate, purchaseDayKey (IST),
 * periodPaid (positive payments in window), sameDayRefundDeduction (refunds on the same IST
 * calendar day as purchaseDayKey within window), netPaid, and isSameDayFullyRefunded.
 */
export function buildPeriodOrderIncomeStages(startDate: Date, endDate: Date) {
  const istDayOf = (dateExpr: unknown) => ({
    $dateToString: {
      format: "%Y-%m-%d",
      date: dateExpr,
      timezone: "+05:30",
    },
  });

  return [
    {
      $addFields: {
        effectiveDate: { $ifNull: ["$orderDate", "$createdAt"] },
        purchaseDayKey: istDayOf({ $ifNull: ["$orderDate", "$createdAt"] }),
        periodPaid: {
          $cond: [
            {
              $and: [
                { $isArray: "$payments" },
                { $gt: [{ $size: "$payments" }, 0] },
              ],
            },
            {
              $reduce: {
                input: "$payments",
                initialValue: 0,
                in: {
                  $add: [
                    "$$value",
                    {
                      $cond: [
                        {
                          $and: [
                            { $gte: ["$$this.recordedAt", startDate] },
                            { $lte: ["$$this.recordedAt", endDate] },
                            { $gt: ["$$this.amount", 0] },
                            { $ne: ["$$this.type", "refund"] },
                            {
                              $not: [
                                {
                                  $regexMatch: {
                                    input: { $ifNull: ["$$this.notes", ""] },
                                    regex: "^Cleared via Order\\b",
                                    options: "i",
                                  },
                                },
                              ],
                            },
                          ],
                        },
                        "$$this.amount",
                        0,
                      ],
                    },
                  ],
                },
              },
            },
            {
              $cond: [
                {
                  $and: [
                    { $gte: [{ $ifNull: ["$orderDate", "$createdAt"] }, startDate] },
                    { $lte: [{ $ifNull: ["$orderDate", "$createdAt"] }, endDate] },
                  ],
                },
                { $ifNull: ["$amountPaid", 0] },
                0,
              ],
            },
          ],
        },
        refundPaymentEntries: {
          $filter: {
            input: { $ifNull: ["$payments", []] },
            as: "p",
            cond: {
              $and: [
                { $eq: ["$$p.type", "refund"] },
                { $lt: ["$$p.amount", 0] },
              ],
            },
          },
        },
      },
    },
    {
      $addFields: {
        sameDayRefundDeduction: {
          $cond: [
            { $gt: [{ $size: "$refundPaymentEntries" }, 0] },
            {
              $reduce: {
                input: "$refundPaymentEntries",
                initialValue: 0,
                in: {
                  $add: [
                    "$$value",
                    {
                      $cond: [
                        {
                          $and: [
                            { $ne: ["$$this.recordedAt", null] },
                            { $gte: ["$$this.recordedAt", startDate] },
                            { $lte: ["$$this.recordedAt", endDate] },
                            { $eq: [istDayOf("$$this.recordedAt"), "$purchaseDayKey"] },
                          ],
                        },
                        { $abs: "$$this.amount" },
                        0,
                      ],
                    },
                  ],
                },
              },
            },
            {
              $cond: [
                {
                  $and: [
                    { $eq: ["$status", "cancelled_refunded"] },
                    { $ne: ["$refundDetails.refundedAt", null] },
                    { $gte: ["$refundDetails.refundedAt", startDate] },
                    { $lte: ["$refundDetails.refundedAt", endDate] },
                    { $eq: [istDayOf("$refundDetails.refundedAt"), "$purchaseDayKey"] },
                  ],
                },
                { $ifNull: ["$refundDetails.refundAmount", { $ifNull: ["$amountPaid", 0] }] },
                {
                  $reduce: {
                    input: { $ifNull: ["$returns", []] },
                    initialValue: 0,
                    in: {
                      $add: [
                        "$$value",
                        {
                          $cond: [
                            {
                              $and: [
                                { $ne: ["$$this.returnedAt", null] },
                                { $gte: ["$$this.returnedAt", startDate] },
                                { $lte: ["$$this.returnedAt", endDate] },
                                {
                                  $or: [
                                    { $eq: ["$$this.isSameDayReturn", true] },
                                    { $eq: [istDayOf("$$this.returnedAt"), "$purchaseDayKey"] },
                                  ],
                                },
                              ],
                            },
                            {
                              $cond: [
                                { $gt: ["$$this.cashRefund", 0] },
                                "$$this.cashRefund",
                                {
                                  $cond: [
                                    {
                                      $and: [
                                        { $eq: ["$$this.customerResolution", "refund"] },
                                        { $ne: ["$$this.refundMode", "reduce_due"] },
                                      ],
                                    },
                                    { $ifNull: ["$$this.refundAmount", 0] },
                                    0,
                                  ],
                                },
                              ],
                            },
                            0,
                          ],
                        },
                      ],
                    },
                  },
                },
              ],
            },
          ],
        },
      },
    },
    {
      $addFields: {
        netPaid: {
          $max: [0, { $subtract: ["$periodPaid", "$sameDayRefundDeduction"] }],
        },
        isSameDayFullyRefunded: {
          $and: [
            { $eq: ["$status", "cancelled_refunded"] },
            { $gt: ["$sameDayRefundDeduction", 0] },
            { $lte: [{ $subtract: ["$periodPaid", "$sameDayRefundDeduction"] }, 0] },
          ],
        },
      },
    },
  ];
}

// Compute & Upsert Rollup for a specific time window
export async function syncRollupForPeriod(
  tenantId: Types.ObjectId,
  periodType: AnalyticsPeriodType,
  date: Date
): Promise<IAnalyticsRollup | null> {
  const { periodKey, startDate, endDate } = getPeriodKey(date, periodType);

  const [ordersSummary, expensesSummary, internalExpense, duesSummary, newCustomersCount, supplierRefundsSummary] =
    await Promise.all([
      // 1. Order metrics: Use $facet so lineItems unwinding never multiplies total amountPaid
      Order.aggregate([
        {
          $match: {
            tenantId,
            isDeleted: { $ne: true },
            $or: [
              { orderDate: { $gte: startDate, $lte: endDate } },
              { orderDate: null, createdAt: { $gte: startDate, $lte: endDate } },
              { "payments.recordedAt": { $gte: startDate, $lte: endDate } },
            ],
            status: { $nin: NON_REVENUE_ORDER_STATUSES },
          },
        },
        ...buildPeriodOrderIncomeStages(startDate, endDate),
        {
          $facet: {
            orderLevel: [
              {
                $group: {
                  _id: null,
                  totalRevenue: { $sum: "$netPaid" },
                  totalOrders: {
                    $sum: {
                      $cond: [
                        {
                          $and: [
                            { $gte: ["$effectiveDate", startDate] },
                            { $lte: ["$effectiveDate", endDate] },
                            { $ne: ["$isSameDayFullyRefunded", true] },
                          ],
                        },
                        1,
                        0,
                      ],
                    },
                  },
                  completedOrders: {
                    $sum: {
                      $cond: [
                        {
                          $and: [
                            { $gte: ["$effectiveDate", startDate] },
                            { $lte: ["$effectiveDate", endDate] },
                            { $ne: ["$isSameDayFullyRefunded", true] },
                            {
                              $or: [
                                { $eq: ["$status", "completed"] },
                                {
                                  $and: [
                                    { $eq: ["$status", "cancelled_refunded"] },
                                    { $eq: ["$sameDayRefundDeduction", 0] },
                                  ],
                                },
                              ],
                            },
                          ],
                        },
                        1,
                        0,
                      ],
                    },
                  },
                  advancePayment: {
                    $sum: {
                      $cond: [
                        {
                          $and: [
                            { $eq: ["$status", "advance_paid"] },
                            { $gte: ["$effectiveDate", startDate] },
                            { $lte: ["$effectiveDate", endDate] },
                          ],
                        },
                        "$netPaid",
                        0,
                      ],
                    },
                  },
                  cash: {
                    $sum: { $cond: [{ $eq: ["$paymentMode", "cash"] }, "$netPaid", 0] },
                  },
                  upi: {
                    $sum: { $cond: [{ $eq: ["$paymentMode", "upi"] }, "$netPaid", 0] },
                  },
                  card: {
                    $sum: { $cond: [{ $eq: ["$paymentMode", "card"] }, "$netPaid", 0] },
                  },
                  split: {
                    $sum: { $cond: [{ $eq: ["$paymentMode", "split"] }, "$netPaid", 0] },
                  },
                },
              },
            ],
            lineItemLevel: [
              {
                $match: {
                  $expr: {
                    $and: [
                      { $gte: ["$effectiveDate", startDate] },
                      { $lte: ["$effectiveDate", endDate] },
                      { $ne: ["$isSameDayFullyRefunded", true] },
                    ],
                  },
                },
              },
              {
                $addFields: {
                  retentionFactor: {
                    $cond: [
                      {
                        $and: [
                          { $gt: ["$sameDayRefundDeduction", 0] },
                          { $gt: ["$periodPaid", 0] },
                        ],
                      },
                      { $divide: ["$netPaid", "$periodPaid"] },
                      1,
                    ],
                  },
                },
              },
              { $unwind: { path: "$lineItems", includeArrayIndex: "lineItemIdx" } },
              {
                $addFields: {
                  sameDayReturnedQty: {
                    $reduce: {
                      input: { $ifNull: ["$returns", []] },
                      initialValue: 0,
                      in: {
                        $add: [
                          "$$value",
                          {
                            $cond: [
                              {
                                $and: [
                                  {
                                    $or: [
                                      { $eq: ["$$this.lineItemIndex", "$lineItemIdx"] },
                                      {
                                        $and: [
                                          { $ne: ["$$this.productId", null] },
                                          { $eq: ["$$this.productId", "$lineItems.itemId"] },
                                        ],
                                      },
                                    ],
                                  },
                                  {
                                    $or: [
                                      { $eq: ["$$this.isSameDayReturn", true] },
                                      {
                                        $and: [
                                          { $ne: ["$$this.returnedAt", null] },
                                          {
                                            $eq: [
                                              {
                                                $dateToString: {
                                                  format: "%Y-%m-%d",
                                                  date: "$$this.returnedAt",
                                                  timezone: "+05:30",
                                                },
                                              },
                                              "$purchaseDayKey",
                                            ],
                                          },
                                        ],
                                      },
                                    ],
                                  },
                                ],
                              },
                              { $ifNull: ["$$this.quantity", 0] },
                              0,
                            ],
                          },
                        ],
                      },
                    },
                  },
                },
              },
              {
                $group: {
                  _id: "$lineItems.itemType",
                  amount: {
                    $sum: {
                      $round: [
                        {
                          $multiply: [
                            { $ifNull: ["$lineItems.unitPrice", 0] },
                            {
                              $max: [
                                0,
                                {
                                  $subtract: [
                                    { $ifNull: ["$lineItems.quantity", 1] },
                                    {
                                      $add: [
                                        "$sameDayReturnedQty",
                                        { $ifNull: ["$lineItems.replacedQuantity", 0] },
                                      ],
                                    },
                                  ],
                                },
                              ],
                            },
                            "$retentionFactor",
                          ],
                        },
                        0,
                      ],
                    },
                  },
                },
              },
            ],
          },
        },
      ]),

      // 2. Expenses Summary
      Expense.aggregate([
        {
          $match: {
            tenantId,
            expenseDate: { $gte: startDate, $lte: endDate },
            // ponytail: Same-day customer refunds directly reduce totalRevenue at source; isSameDay: true expenses are excluded from totalExpense to avoid double deduction. Upgrade path: configurable tenant policy if gross accrual accounting is requested.
            isSameDay: { $ne: true },
          },
        },
        {
          $group: {
            _id: null,
            totalExpense: { $sum: "$amount" },
            inventoryPurchases: {
              $sum: {
                $cond: [{ $in: ["$category", ["inventory_purchase", "inventory"]] }, "$amount", 0],
              },
            },
            salary: {
              $sum: { $cond: [{ $eq: ["$category", "salary"] }, "$amount", 0] },
            },
            rent: {
              $sum: { $cond: [{ $eq: ["$category", "rent"] }, "$amount", 0] },
            },
            refunds: {
              $sum: { $cond: [{ $eq: ["$category", "refund"] }, "$amount", 0] },
            },
            dayToDay: {
              $sum: {
                $cond: [
                  {
                    $in: [
                      "$category",
                      [
                        "refreshments",
                        "utilities",
                        "maintenance",
                        "marketing",
                        "other",
                        "stock_transfer_internal",
                      ],
                    ],
                  },
                  "$amount",
                  0,
                ],
              },
            },
          },
        },
      ]),

      // 3. Internal Consumables
      Expense.aggregate([
        {
          $match: {
            tenantId,
            expenseDate: { $gte: startDate, $lte: endDate },
            $or: [
              { category: "stock_transfer_internal" },
              { paymentMode: "internal_transfer" },
            ],
          },
        },
        {
          $group: {
            _id: null,
            totalCost: { $sum: "$amount" },
          },
        },
      ]),

      // 4. Uncollected Dues in Window
      Order.aggregate([
        {
          $match: {
            tenantId,
            isDeleted: { $ne: true },
            ...buildEffectiveOrderDateMatch(startDate, endDate),
            amountPending: { $gt: 0 },
            status: { $nin: ["cancelled_refunded", "cancelled_converted", "completed"] },
          },
        },
        {
          $group: {
            _id: null,
            uncollectedDues: { $sum: "$amountPending" },
          },
        },
      ]),

      // 5. Client Retention (Unique clients served in window)
      Order.aggregate([
        {
          $match: {
            tenantId,
            isDeleted: { $ne: true },
            ...buildEffectiveOrderDateMatch(startDate, endDate),
            status: { $nin: NON_REVENUE_ORDER_STATUSES },
          },
        },
        ...buildPeriodOrderIncomeStages(startDate, endDate),
        {
          $match: {
            isSameDayFullyRefunded: { $ne: true },
          },
        },
        {
          $facet: {
            registeredClients: [
              { $match: { customerId: { $ne: null } } },
              {
                $group: {
                  _id: "$customerId",
                  firstOrderInWindow: { $min: { $ifNull: ["$orderDate", "$createdAt"] } },
                },
              },
              // ponytail: Checks for prior completed orders before window startDate via a single limit(1) lookup. Upgrade path: indexed customer.firstOrderAt field if order history exceeds millions.
              {
                $lookup: {
                  from: "orders",
                  let: { cId: "$_id" },
                  pipeline: [
                    {
                      $match: {
                        $expr: {
                          $and: [
                            { $eq: ["$tenantId", tenantId] },
                            { $eq: ["$customerId", "$$cId"] },
                            { $ne: ["$isDeleted", true] },
                            { $lt: [{ $ifNull: ["$orderDate", "$createdAt"] }, startDate] },
                            {
                              $not: {
                                $in: [
                                  "$status",
                                  NON_REVENUE_ORDER_STATUSES,
                                ],
                              },
                            },
                          ],
                        },
                      },
                    },
                    { $limit: 1 },
                  ],
                  as: "priorOrders",
                },
              },
              {
                $project: {
                  customerId: "$_id",
                  hasPriorOrders: { $gt: [{ $size: "$priorOrders" }, 0] },
                },
              },
            ],
            guestOrders: [
              { $match: { customerId: null } },
              { $count: "count" },
            ],
          },
        },
      ]),

      // 6. Supplier Returns / Refunds Received
      PurchaseOrder.aggregate([
        {
          $match: {
            tenantId,
            "payments.recordedAt": { $gte: startDate, $lte: endDate },
          },
        },
        { $unwind: "$payments" },
        {
          $match: {
            "payments.recordedAt": { $gte: startDate, $lte: endDate },
            "payments.type": "refund",
            "payments.amount": { $lt: 0 },
            "payments.paymentMode": { $ne: "reduce_due" },
          },
        },
        {
          $group: {
            _id: null,
            totalSupplierRefunds: { $sum: { $abs: "$payments.amount" } },
            cash: {
              $sum: { $cond: [{ $eq: ["$payments.paymentMode", "cash"] }, { $abs: "$payments.amount" }, 0] },
            },
            upi: {
              $sum: { $cond: [{ $eq: ["$payments.paymentMode", "upi"] }, { $abs: "$payments.amount" }, 0] },
            },
            card: {
              $sum: { $cond: [{ $eq: ["$payments.paymentMode", "card"] }, { $abs: "$payments.amount" }, 0] },
            },
          },
        },
      ]),
    ]);

  const ordMeta = ordersSummary[0]?.orderLevel?.[0] || {};
  const lineItemsList = ordersSummary[0]?.lineItemLevel || [];
  const exp = expensesSummary[0] || {};
  const suppRefund = (supplierRefundsSummary as any)?.[0] || {};
  const totalSuppRefund = suppRefund.totalSupplierRefunds || 0;

  let serviceRev = 0;
  let productRev = totalSuppRefund;
  let packageRev = 0;

  for (const item of lineItemsList) {
    if (item._id === "service") serviceRev = item.amount || 0;
    else if (item._id === "product") productRev += item.amount || 0;
    else if (item._id === "package") packageRev = item.amount || 0;
  }

  const totalRev = (ordMeta.totalRevenue || 0) + totalSuppRefund;
  const totalExp = exp.totalExpense || 0;
  const netProfit = totalRev - totalExp;
  const totalOrders = ordMeta.totalOrders || 0;
  const completedOrders = ordMeta.completedOrders || 0;
  const clientRetentionFacet = (newCustomersCount as any)?.[0] || {};
  const registeredList = clientRetentionFacet.registeredClients || [];
  const guestCount = clientRetentionFacet.guestOrders?.[0]?.count || 0;

  let retReturningCount = 0;
  let retNewCount = guestCount;

  for (const c of registeredList) {
    if (c.hasPriorOrders) {
      retReturningCount++;
    } else {
      retNewCount++;
    }
  }

  const atv = completedOrders > 0 ? Math.round(totalRev / completedOrders) : 0;

  const expiresAt = getRollupExpirationDate(periodType, endDate);

  const rollup = await AnalyticsRollup.findOneAndUpdate(
    { tenantId, periodType, periodKey },
    {
      $set: {
        startDate,
        endDate,
        metrics: {
          revenue: {
            total: totalRev,
            product: productRev,
            service: serviceRev,
            package: packageRev,
          },
          expenses: {
            total: totalExp,
            inventoryPurchases: exp.inventoryPurchases || 0,
            internalStockConsumables: internalExpense[0]?.totalCost || 0,
            salary: exp.salary || 0,
            rent: exp.rent || 0,
            dayToDay: exp.dayToDay || 0,
            refunds: exp.refunds || 0,
          },
          netProfit,
          totalOrders,
          completedOrders,
          advancePayment: ordMeta.advancePayment || 0,
          footfall: totalOrders,
          averageTicketValue: atv,
          uncollectedDues: duesSummary[0]?.uncollectedDues || 0,
          newCustomersCount: retNewCount,
          returningCustomersCount: retReturningCount,
          paymentModes: {
            cash: (ordMeta.cash || 0) + (suppRefund.cash || 0),
            upi: (ordMeta.upi || 0) + (suppRefund.upi || 0),
            card: (ordMeta.card || 0) + (suppRefund.card || 0),
            split: ordMeta.split || 0,
          },
        },
        expiresAt,
      },
    },
    { upsert: true, returnDocument: "after" }
  );

  return rollup;
}

// Ensure a single monthly or yearly rollup exists, reusing fresh write-through rollups
export async function ensurePeriodRollup(
  tenantId: Types.ObjectId,
  periodType: "monthly" | "yearly",
  date: Date
): Promise<IAnalyticsRollup[]> {
  const { periodKey } = getPeriodKey(date, periodType);
  const currentKey = getPeriodKey(new Date(), periodType).periodKey;
  const existing = await AnalyticsRollup.findOne({
    tenantId,
    periodType,
    periodKey,
  }).lean();

  if (existing && (periodKey !== currentKey || isRollupFresh(existing))) {
    return [existing as unknown as IAnalyticsRollup];
  }

  const synced = await syncRollupForPeriod(tenantId, periodType, date);
  if (!synced) return [];
  return [synced.toObject ? (synced.toObject() as IAnalyticsRollup) : synced];
}

// Ensure all daily rollups in a given date range exist and are populated
// Uses write-through invalidated rollups for today and backfills missing historical days
export async function ensureDailyRollupsForRange(
  tenantId: Types.ObjectId,
  startDate: Date,
  endDate: Date
): Promise<IAnalyticsRollup[]> {
  const targetKeys: { periodKey: string; date: Date }[] = [];
  const now = new Date();
  const todayKey = getPeriodKey(now, "daily").periodKey;

  // Generate day-by-day cursor from startDate to endDate
  const dateCursor = new Date(startDate.getTime());
  while (dateCursor.getTime() <= endDate.getTime()) {
    const { periodKey } = getPeriodKey(dateCursor, "daily");
    if (!targetKeys.some((k) => k.periodKey === periodKey)) {
      targetKeys.push({ periodKey, date: new Date(dateCursor.getTime()) });
    }
    dateCursor.setTime(dateCursor.getTime() + 24 * 60 * 60 * 1000);
  }

  // Ensure endDate's key is included
  const endKeyInfo = getPeriodKey(endDate, "daily");
  if (!targetKeys.some((k) => k.periodKey === endKeyInfo.periodKey)) {
    targetKeys.push({ periodKey: endKeyInfo.periodKey, date: new Date(endDate.getTime()) });
  }

  // 1. Find existing rollups in DB (single fast indexed query)
  const existingDocs = await AnalyticsRollup.find({
    tenantId,
    periodType: "daily",
    periodKey: { $in: targetKeys.map((k) => k.periodKey) },
  }).lean();

  const existingMap = new Map<string, any>();
  for (const doc of existingDocs) {
    existingMap.set(doc.periodKey, doc);
  }

  // 2. Separate missing historical keys vs today's key (so missing today doesn't scan 30 days)
  const historicalMissingKeys = targetKeys.filter(
    (k) => k.periodKey !== todayKey && !existingMap.has(k.periodKey)
  );
  const includesToday = targetKeys.some((k) => k.periodKey === todayKey);
  const todayExisting = existingMap.get(todayKey);
  const needsTodaySync = includesToday && (!todayExisting || !isRollupFresh(todayExisting));

  const historicalPromise = (async () => {
    if (historicalMissingKeys.length === 0) return;
    const [activeOrderDays, activeExpenseDays, activeSupplierRefundDays] = await Promise.all([
      Order.aggregate([
        {
          $match: {
            tenantId,
            isDeleted: { $ne: true },
            $or: [
              { orderDate: { $gte: startDate, $lte: endDate } },
              { orderDate: null, createdAt: { $gte: startDate, $lte: endDate } },
              { "payments.recordedAt": { $gte: startDate, $lte: endDate } },
              { "refundDetails.refundedAt": { $gte: startDate, $lte: endDate } },
            ],
          },
        },
        {
          $project: {
            dates: {
              $concatArrays: [
                [{ $ifNull: ["$orderDate", "$createdAt"] }],
                {
                  $map: {
                    input: { $ifNull: ["$payments", []] },
                    as: "p",
                    in: "$$p.recordedAt",
                  },
                },
                [{ $ifNull: ["$refundDetails.refundedAt", null] }],
              ],
            },
          },
        },
        { $unwind: "$dates" },
        {
          $match: {
            dates: { $gte: startDate, $lte: endDate },
          },
        },
        {
          $group: {
            _id: {
              $dateToString: {
                format: "%Y-%m-%d",
                date: "$dates",
                timezone: "+05:30",
              },
            },
          },
        },
      ]),
      Expense.aggregate([
        {
          $match: {
            tenantId,
            expenseDate: { $gte: startDate, $lte: endDate },
          },
        },
        {
          $group: {
            _id: {
              $dateToString: {
                format: "%Y-%m-%d",
                date: "$expenseDate",
                timezone: "+05:30",
              },
            },
          },
        },
      ]),
      PurchaseOrder.aggregate([
        {
          $match: {
            tenantId,
            "payments.recordedAt": { $gte: startDate, $lte: endDate },
            "payments.type": "refund",
            "payments.amount": { $lt: 0 },
            "payments.paymentMode": { $ne: "reduce_due" },
          },
        },
        { $unwind: "$payments" },
        {
          $match: {
            "payments.recordedAt": { $gte: startDate, $lte: endDate },
            "payments.type": "refund",
            "payments.amount": { $lt: 0 },
            "payments.paymentMode": { $ne: "reduce_due" },
          },
        },
        {
          $group: {
            _id: {
              $dateToString: {
                format: "%Y-%m-%d",
                date: "$payments.recordedAt",
                timezone: "+05:30",
              },
            },
          },
        },
      ]),
    ]);

    const activeDateSet = new Set<string>();
    activeOrderDays.forEach((d: any) => {
      if (d._id) activeDateSet.add(d._id);
    });
    activeExpenseDays.forEach((d: any) => {
      if (d._id) activeDateSet.add(d._id);
    });
    activeSupplierRefundDays.forEach((d: any) => {
      if (d._id) activeDateSet.add(d._id);
    });

    const toSync = historicalMissingKeys.filter((k) => activeDateSet.has(k.periodKey));
    if (toSync.length > 0) {
      const batchSize = 10;
      for (let i = 0; i < toSync.length; i += batchSize) {
        const batch = toSync.slice(i, i + batchSize);
        const syncedDocs = await Promise.all(
          batch.map((item) => syncRollupForPeriod(tenantId, "daily", item.date))
        );
        for (const doc of syncedDocs) {
          if (doc) existingMap.set(doc.periodKey, doc.toObject ? doc.toObject() : doc);
        }
      }
    }
  })();

  const todayPromise = (async () => {
    if (!needsTodaySync) return;
    const todayDoc = await syncRollupForPeriod(tenantId, "daily", now);
    if (todayDoc) {
      existingMap.set(todayKey, todayDoc.toObject ? todayDoc.toObject() : todayDoc);
    }
  })();

  await Promise.all([historicalPromise, todayPromise]);

  // 3. Assemble complete chronological list of rollups
  // For inactive days without data, synthesize clean zero-rollups in memory without hitting the DB
  const result: IAnalyticsRollup[] = targetKeys.map((k) => {
    if (existingMap.has(k.periodKey)) {
      return existingMap.get(k.periodKey);
    }
    const { startDate: sDate, endDate: eDate } = getPeriodKey(k.date, "daily");
    return {
      tenantId,
      periodType: "daily",
      periodKey: k.periodKey,
      startDate: sDate,
      endDate: eDate,
      metrics: {
        revenue: { total: 0, product: 0, service: 0, package: 0 },
        expenses: {
          total: 0,
          inventoryPurchases: 0,
          internalStockConsumables: 0,
          salary: 0,
          rent: 0,
          dayToDay: 0,
          refunds: 0,
        },
        netProfit: 0,
        totalOrders: 0,
        completedOrders: 0,
        advancePayment: 0,
        footfall: 0,
        averageTicketValue: 0,
        uncollectedDues: 0,
        newCustomersCount: 0,
        returningCustomersCount: 0,
        paymentModes: { cash: 0, upi: 0, card: 0, split: 0 },
      },
    } as unknown as IAnalyticsRollup;
  });

  return result;
}

// Fast O(1) read of today's saved rollup in MongoDB; syncs once if missing or expired
export async function getOrSyncTodayRollup(
  tenantId: Types.ObjectId
): Promise<IAnalyticsRollup | null> {
  const now = new Date();
  const { periodKey } = getPeriodKey(now, "daily");

  let rollup = await AnalyticsRollup.findOne({
    tenantId,
    periodType: "daily",
    periodKey,
  }).lean();

  if (!rollup || !isRollupFresh(rollup)) {
    const synced = await syncRollupForPeriod(tenantId, "daily", now);
    if (synced) {
      rollup = synced.toObject ? synced.toObject() : (synced as any);
    }
  }

  return rollup as unknown as IAnalyticsRollup | null;
}

// Live write-through trigger: invalidates today & affected cached rollups synchronously in <5ms,
// then warms today's rollup in the background via after() so transactions return immediately.
export async function triggerLiveRollupSync(
  tenantId: Types.ObjectId,
  affectedDates?: Array<Date | string | null | undefined>
): Promise<void> {
  try {
    const now = new Date();
    const todayDailyKey = getPeriodKey(now, "daily").periodKey;

    const invalidationFilters: Array<{ periodType: AnalyticsPeriodType; periodKey: string }> = [
      { periodType: "daily", periodKey: todayDailyKey },
    ];
    const seen = new Set<string>([`daily:${todayDailyKey}`]);

    for (const rawDate of [now, ...(affectedDates || [])]) {
      if (!rawDate) continue;
      const d = typeof rawDate === "string" ? new Date(rawDate) : rawDate;
      if (isNaN(d.getTime())) continue;

      const dKey = getPeriodKey(d, "daily").periodKey;
      const mKey = getPeriodKey(d, "monthly").periodKey;
      const yKey = getPeriodKey(d, "yearly").periodKey;

      if (!seen.has(`daily:${dKey}`)) {
        seen.add(`daily:${dKey}`);
        invalidationFilters.push({ periodType: "daily", periodKey: dKey });
      }
      if (!seen.has(`monthly:${mKey}`)) {
        seen.add(`monthly:${mKey}`);
        invalidationFilters.push({ periodType: "monthly", periodKey: mKey });
      }
      if (!seen.has(`yearly:${yKey}`)) {
        seen.add(`yearly:${yKey}`);
        invalidationFilters.push({ periodType: "yearly", periodKey: yKey });
      }
    }

    await AnalyticsRollup.deleteMany({
      tenantId,
      $or: invalidationFilters,
    });

    try {
      after(async () => {
        try {
          await syncRollupForPeriod(tenantId, "daily", new Date());
        } catch (bgErr) {
          console.error("[LiveRollupSync Background Error]:", bgErr);
        }
      });
    } catch {
      syncRollupForPeriod(tenantId, "daily", new Date()).catch((bgErr) =>
        console.error("[LiveRollupSync Async Fallback Error]:", bgErr)
      );
    }
  } catch (err) {
    console.error("[LiveRollupSync Error]:", err);
  }
}

