import { NextResponse } from "next/server";
import { Types } from "mongoose";
import { z } from "zod";
import { requireRoleSession } from "@/lib/auth/role-session";
import { connectToDatabase } from "@/lib/db/mongodb";
import { Order } from "@/lib/db/models/order.model";
import { Product } from "@/lib/db/models/product.model";
import { Customer } from "@/lib/db/models/customer.model";
import { Supplier } from "@/lib/db/models/supplier.model";
import { PurchaseOrder } from "@/lib/db/models/purchase-order.model";
import { Expense } from "@/lib/db/models/expense.model";
import {
  ensureDailyRollupsForRange,
  ensurePeriodRollup,
  buildEffectiveOrderDateMatch,
  NON_REVENUE_ORDER_STATUSES,
  buildPeriodOrderIncomeStages,
} from "@/lib/analytics/rollup-service";
import { resolveProductStock } from "@/lib/utils";
import {
  AnalyticsRangePreset,
  AnalyticsResponseData,
  MainAnalyticsData,
  PerformanceAnalyticsData,
  TrafficAnalyticsData,
  WeekdayAnalyticsData,
  ConsumptionDetailsData,
  InternalConsumptionMovementItem,
  MonthlyRangePreset,
  TrafficRangePreset,
  WeekdayRangePreset,
  MetricDelta,
  TenderSplitItem,
} from "@/types/analytics";

const MONTH_NAMES = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

function formatISTDateLabel(d: Date): string {
  const ist = new Date(d.getTime() + IST_OFFSET_MS);
  return `${MONTH_NAMES[ist.getUTCMonth()]} ${ist.getUTCDate()}`;
}

// Helper: Calculate percentage change and trend
function calculateMetricDelta(current: number, previous: number): MetricDelta {
  if (previous === 0) {
    return {
      current,
      previous,
      deltaPercent: current > 0 ? 100 : 0,
      trend: current >= previous ? "up" : "neutral",
    };
  }
  const delta = Math.round(((current - previous) / Math.abs(previous)) * 1000) / 10;
  return {
    current,
    previous,
    deltaPercent: delta,
    trend: delta > 0 ? "up" : delta < 0 ? "down" : "neutral",
  };
}

// Helper: Resolve date windows in Indian Standard Time (UTC+05:30) for Main Filter
function resolveDateWindows(
  range: AnalyticsRangePreset,
  customStart?: string | null,
  customEnd?: string | null,
  customYear?: number | null,
  customMonth?: number | null
) {
  const now = new Date();
  const istNow = new Date(now.getTime() + IST_OFFSET_MS);
  const currentYear = istNow.getUTCFullYear();
  const currentMonth = istNow.getUTCMonth(); // 0-indexed
  const currentDate = istNow.getUTCDate();
  const startOfTodayUtc = Date.UTC(currentYear, currentMonth, currentDate) - IST_OFFSET_MS;
  const endOfTodayUtc = startOfTodayUtc + 24 * 60 * 60 * 1000 - 1;

  let startDate: Date;
  let endDate: Date = now;
  let previousStartDate: Date;
  let previousEndDate: Date;

  if (range === "today") {
    startDate = new Date(startOfTodayUtc);
    endDate = now;

    previousStartDate = new Date(startDate.getTime() - 24 * 60 * 60 * 1000);
    previousEndDate = new Date(startDate.getTime() - 1);
  } else if (range === "7d") {
    startDate = new Date(startOfTodayUtc - 6 * 24 * 60 * 60 * 1000);
    endDate = now;

    const windowDurationMs = endDate.getTime() - startDate.getTime();
    previousStartDate = new Date(startDate.getTime() - windowDurationMs);
    previousEndDate = new Date(startDate.getTime() - 1);
  } else if (range === "this_month") {
    startDate = new Date(Date.UTC(currentYear, currentMonth, 1) - IST_OFFSET_MS);
    endDate = now;

    const prevMonthYear = currentMonth === 0 ? currentYear - 1 : currentYear;
    const prevMonth = currentMonth === 0 ? 11 : currentMonth - 1;
    previousStartDate = new Date(Date.UTC(prevMonthYear, prevMonth, 1) - IST_OFFSET_MS);
    const windowDurationMs = endDate.getTime() - startDate.getTime();
    previousEndDate = new Date(previousStartDate.getTime() + windowDurationMs);
  } else if (range === "select_month") {
    // Allow any month within the past 2 years (up to current month/year)
    const minTotalMonths = (currentYear - 2) * 12 + currentMonth;
    const maxTotalMonths = currentYear * 12 + currentMonth;
    const requestedY = customYear || currentYear;
    const requestedM = (customMonth || currentMonth + 1) - 1;
    const clampedTotalMonths = Math.max(
      minTotalMonths,
      Math.min(maxTotalMonths, requestedY * 12 + requestedM)
    );
    const y = Math.floor(clampedTotalMonths / 12);
    const m = clampedTotalMonths % 12;

    startDate = new Date(Date.UTC(y, m, 1) - IST_OFFSET_MS);
    const nextMonthUtc =
      Date.UTC(m === 11 ? y + 1 : y, (m + 1) % 12, 1) - IST_OFFSET_MS;
    endDate =
      y === currentYear && m === currentMonth ? now : new Date(nextMonthUtc - 1);

    const prevTotalMonths = clampedTotalMonths - 1;
    const prevY = Math.floor(prevTotalMonths / 12);
    const prevM = prevTotalMonths % 12;
    previousStartDate = new Date(Date.UTC(prevY, prevM, 1) - IST_OFFSET_MS);
    previousEndDate =
      y === currentYear && m === currentMonth
        ? new Date(previousStartDate.getTime() + (endDate.getTime() - startDate.getTime()))
        : new Date(startDate.getTime() - 1);
  } else if (range === "yearly") {
    const y = Math.min(currentYear, customYear || currentYear);
    startDate = new Date(Date.UTC(y, 0, 1) - IST_OFFSET_MS);
    endDate =
      y === currentYear
        ? now
        : new Date(Date.UTC(y, 11, 31, 23, 59, 59, 999) - IST_OFFSET_MS);

    previousStartDate = new Date(Date.UTC(y - 1, 0, 1) - IST_OFFSET_MS);
    previousEndDate =
      y === currentYear
        ? new Date(previousStartDate.getTime() + (endDate.getTime() - startDate.getTime()))
        : new Date(Date.UTC(y - 1, 11, 31, 23, 59, 59, 999) - IST_OFFSET_MS);
  } else if (range === "custom" && customStart && customEnd) {
    // Custom range is strictly capped to the last 60 days (matching 60-day daily rollup retention)
    const min60DaysStartUtc = startOfTodayUtc - 59 * 24 * 60 * 60 * 1000;
    const [sYear, sMonth, sDate] = customStart.split("-").map(Number);
    const [eYear, eMonth, eDate] = customEnd.split("-").map(Number);

    if (sYear && sMonth && sDate && eYear && eMonth && eDate) {
      const parsedStartUtc = Date.UTC(sYear, sMonth - 1, sDate) - IST_OFFSET_MS;
      const parsedEndUtc = Date.UTC(eYear, eMonth - 1, eDate, 23, 59, 59, 999) - IST_OFFSET_MS;
      const clampedEndUtc = Math.max(
        min60DaysStartUtc + 24 * 60 * 60 * 1000 - 1,
        Math.min(endOfTodayUtc, parsedEndUtc)
      );
      const clampedStartUtc = Math.max(
        min60DaysStartUtc,
        Math.min(clampedEndUtc, parsedStartUtc)
      );
      startDate = new Date(clampedStartUtc);
      endDate = new Date(clampedEndUtc);
    } else {
      startDate = new Date(startOfTodayUtc - 29 * 24 * 60 * 60 * 1000);
      endDate = now;
    }

    const windowDurationMs = Math.max(
      24 * 60 * 60 * 1000,
      endDate.getTime() - startDate.getTime()
    );
    previousStartDate = new Date(startDate.getTime() - windowDurationMs);
    previousEndDate = new Date(startDate.getTime() - 1);
  } else {
    // Default: "30d"
    startDate = new Date(startOfTodayUtc - 29 * 24 * 60 * 60 * 1000);
    endDate = now;

    const windowDurationMs = endDate.getTime() - startDate.getTime();
    previousStartDate = new Date(startDate.getTime() - windowDurationMs);
    previousEndDate = new Date(startDate.getTime() - 1);
  }

  return { startDate, endDate, previousStartDate, previousEndDate };
}

// Helper: Resolve Monthly Windows
function resolveMonthlyWindows(
  monthlyRange: MonthlyRangePreset,
  customYear?: number | null,
  customMonth?: number | null
): { startDate: Date; endDate: Date; label: string } {
  const now = new Date();
  const istNow = new Date(now.getTime() + IST_OFFSET_MS);
  const currentYear = istNow.getUTCFullYear();
  const currentMonth = istNow.getUTCMonth(); // 0-indexed

  if (monthlyRange === "30d") {
    const startOfTodayUtc =
      Date.UTC(currentYear, currentMonth, istNow.getUTCDate()) - IST_OFFSET_MS;
    const startDate = new Date(startOfTodayUtc - 29 * 24 * 60 * 60 * 1000);
    return { startDate, endDate: now, label: "Last 30 Days" };
  }

  if (monthlyRange === "custom_month" && customYear && customMonth) {
    const y = customYear;
    const m = customMonth - 1; // 0-indexed
    const startDate = new Date(Date.UTC(y, m, 1) - IST_OFFSET_MS);
    const nextMonthUtc =
      Date.UTC(m === 11 ? y + 1 : y, (m + 1) % 12, 1) - IST_OFFSET_MS;
    const endDate = new Date(nextMonthUtc - 1);
    return {
      startDate,
      endDate: y === currentYear && m === currentMonth ? now : endDate,
      label: `${MONTH_NAMES[m]} ${y}`,
    };
  }

  if (monthlyRange === "yearly") {
    const y = customYear || currentYear;
    const startDate = new Date(Date.UTC(y, 0, 1) - IST_OFFSET_MS);
    const endDate =
      y === currentYear
        ? now
        : new Date(Date.UTC(y, 11, 31, 23, 59, 59, 999) - IST_OFFSET_MS);
    return { startDate, endDate, label: `Year ${y}` };
  }

  if (monthlyRange === "all_time") {
    const startDate = new Date(0);
    return { startDate, endDate: now, label: "All Time" };
  }

  // Default: "this_month"
  const startDate = new Date(Date.UTC(currentYear, currentMonth, 1) - IST_OFFSET_MS);
  return {
    startDate,
    endDate: now,
    label: `${MONTH_NAMES[currentMonth]} ${currentYear}`,
  };
}

// Helper: Resolve Weekday Windows (Monday to Sunday in IST)
function resolveWeekdayWindows(preset: WeekdayRangePreset): {
  startDate: Date;
  endDate: Date;
  label: string;
} {
  const now = new Date();
  const istNow = new Date(now.getTime() + IST_OFFSET_MS);

  // getUTCDay: 0=Sun, 1=Mon, 2=Tue, 3=Wed, 4=Thu, 5=Fri, 6=Sat
  const currentDow = istNow.getUTCDay();
  const daysSinceMonday = (currentDow + 6) % 7; // Mon=0, Tue=1 ... Sun=6

  const startOfTodayUtc =
    Date.UTC(istNow.getUTCFullYear(), istNow.getUTCMonth(), istNow.getUTCDate()) -
    IST_OFFSET_MS;
  const thisMondayUtc = startOfTodayUtc - daysSinceMonday * 24 * 60 * 60 * 1000;
  const thisSundayEndUtc = thisMondayUtc + 7 * 24 * 60 * 60 * 1000 - 1;

  if (preset === "last_week") {
    const lastMondayUtc = thisMondayUtc - 7 * 24 * 60 * 60 * 1000;
    const lastSundayEndUtc = thisMondayUtc - 1;
    return {
      startDate: new Date(lastMondayUtc),
      endDate: new Date(lastSundayEndUtc),
      label: "Last Week",
    };
  }

  // "this_week"
  return {
    startDate: new Date(thisMondayUtc),
    endDate: new Date(Math.min(now.getTime(), thisSundayEndUtc)),
    label: "This Week",
  };
}

// Helper: Resolve Traffic Windows (Today vs Yesterday in IST)
function resolveTrafficWindows(preset: TrafficRangePreset): {
  startDate: Date;
  endDate: Date;
  label: string;
  dateStr: string;
} {
  const now = new Date();
  const istNow = new Date(now.getTime() + IST_OFFSET_MS);

  const isToday = preset === "today";
  const targetDate = isToday
    ? istNow
    : new Date(istNow.getTime() - 24 * 60 * 60 * 1000);
  const tYear = targetDate.getUTCFullYear();
  const tMonth = targetDate.getUTCMonth();
  const tDate = targetDate.getUTCDate();

  const startUtc = new Date(Date.UTC(tYear, tMonth, tDate) - IST_OFFSET_MS);
  const endUtc = isToday
    ? now
    : new Date(Date.UTC(tYear, tMonth, tDate, 23, 59, 59, 999) - IST_OFFSET_MS);

  return {
    startDate: startUtc,
    endDate: endUtc,
    label: isToday ? "Today" : "Yesterday",
    dateStr: `${tYear}-${String(tMonth + 1).padStart(2, "0")}-${String(tDate).padStart(2, "0")}`,
  };
}

const EXCLUDED_ORDER_STATUSES = NON_REVENUE_ORDER_STATUSES;

const analyticsSectionSchema = z.enum([
  "main",
  "traffic",
  "weekday",
  "consumption_details",
  "performance",
  "all",
]).default("main");

export async function GET(request: Request) {
  try {
    const guard = await requireRoleSession({ allowedRoles: ["owner", "admin"] });
    if (!guard.ok) {
      return NextResponse.json(
        { success: false, error: guard.error },
        { status: guard.status }
      );
    }

    await connectToDatabase();
    const tenantId = guard.tenantObjectId;

    const { searchParams } = new URL(request.url);
    const parsedSection = analyticsSectionSchema.safeParse(searchParams.get("section") || "main");
    if (!parsedSection.success) {
      return NextResponse.json(
        { success: false, error: "Invalid analytics section parameter" },
        { status: 400 }
      );
    }
    const section = parsedSection.data;

    // ==========================================
    // SECTION: TRAFFIC (Hourly Booking Density)
    // ==========================================
    if (section === "traffic") {
      const preset = (searchParams.get("preset") as TrafficRangePreset) || "today";
      const { startDate, endDate, label, dateStr } = resolveTrafficWindows(preset);

      const hourlyAgg = await Order.aggregate([
        {
          $match: {
            tenantId,
            ...buildEffectiveOrderDateMatch(startDate, endDate),
            status: { $nin: EXCLUDED_ORDER_STATUSES },
          },
        },
        ...buildPeriodOrderIncomeStages(startDate, endDate),
        {
          $match: {
            isSameDayFullyRefunded: { $ne: true },
          },
        },
        {
          $project: {
            effectivePaid: "$netPaid",
            hour: { $hour: { date: "$effectiveDate", timezone: "+05:30" } },
          },
        },
        {
          $group: {
            _id: "$hour",
            count: { $sum: 1 },
            revenue: { $sum: "$effectivePaid" },
          },
        },
      ]);

      const hourlyMap = new Map<number, { count: number; revenue: number }>();
      (hourlyAgg || []).forEach((item: { _id: number; count: number; revenue: number }) => {
        hourlyMap.set(item._id, { count: item.count, revenue: item.revenue });
      });

      const hourly = [];
      for (let h = 10; h <= 21; h++) {
        const data = hourlyMap.get(h) || { count: 0, revenue: 0 };
        const hLabel = h === 12 ? "12 PM" : h > 12 ? `${h - 12} PM` : `${h} AM`;
        hourly.push({
          hour: h,
          label: hLabel,
          count: data.count,
          revenue: data.revenue,
        });
      }

      const trafficData: TrafficAnalyticsData = {
        preset,
        date: dateStr,
        label,
        hourly,
      };

      return NextResponse.json({ success: true, data: trafficData });
    }

    // ==========================================
    // SECTION: WEEKDAY (Busiest Days of Week)
    // ==========================================
    if (section === "weekday") {
      const preset = (searchParams.get("preset") as WeekdayRangePreset) || "this_week";
      const { startDate, endDate, label } = resolveWeekdayWindows(preset);

      const weekdayAgg = await Order.aggregate([
        {
          $match: {
            tenantId,
            ...buildEffectiveOrderDateMatch(startDate, endDate),
            status: { $nin: EXCLUDED_ORDER_STATUSES },
          },
        },
        ...buildPeriodOrderIncomeStages(startDate, endDate),
        {
          $match: {
            isSameDayFullyRefunded: { $ne: true },
          },
        },
        {
          $project: {
            effectivePaid: "$netPaid",
            dayOfWeek: { $dayOfWeek: { date: "$effectiveDate", timezone: "+05:30" } }, // 1=Sun, 2=Mon... 7=Sat
          },
        },
        {
          $group: {
            _id: "$dayOfWeek",
            count: { $sum: 1 },
            revenue: { $sum: "$effectivePaid" },
          },
        },
      ]);

      const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
      const weekdayMap = new Map<number, { count: number; revenue: number }>();
      (weekdayAgg || []).forEach((item: { _id: number; count: number; revenue: number }) => {
        const dow = item._id - 1; // 0=Sun, 1=Mon...
        weekdayMap.set(dow, { count: item.count, revenue: item.revenue });
      });

      // Display order: Mon, Tue, Wed, Thu, Fri, Sat, Sun
      const weekday = [1, 2, 3, 4, 5, 6, 0].map((dIndex) => {
        const data = weekdayMap.get(dIndex) || { count: 0, revenue: 0 };
        return {
          day: dayNames[dIndex],
          dayIndex: dIndex,
          count: data.count,
          revenue: data.revenue,
        };
      });

      const weekdayData: WeekdayAnalyticsData = {
        preset,
        startDate: startDate.toISOString(),
        endDate: endDate.toISOString(),
        label,
        weekday,
      };

      return NextResponse.json({ success: true, data: weekdayData });
    }

    // ==========================================
    // SECTION: CONSUMPTION DETAILS (Drill-Down)
    // ==========================================
    if (section === "consumption_details") {
      const customStart = searchParams.get("startDate") || searchParams.get("customStart");
      const customEnd = searchParams.get("endDate") || searchParams.get("customEnd");
      const rangeParam = (searchParams.get("range") as AnalyticsRangePreset) || "30d";
      const yearParam = searchParams.get("year") ? Number(searchParams.get("year")) : null;
      const monthParam = searchParams.get("month") ? Number(searchParams.get("month")) : null;

      const { startDate, endDate } = resolveDateWindows(
        rangeParam,
        customStart,
        customEnd,
        yearParam,
        monthParam
      );

      const expenses = await Expense.find({
        tenantId,
        expenseDate: { $gte: startDate, $lte: endDate },
        $or: [
          { category: "stock_transfer_internal" },
          { paymentMode: "internal_transfer" },
        ],
      })
        .populate("linkedProductId", "name category purchaseCost expectedSellPrice")
        .sort({ expenseDate: -1 })
        .lean();

      let totalCost = 0;
      const items: InternalConsumptionMovementItem[] = (expenses || []).map((exp: any) => {
        const p = exp.linkedProductId;
        const qty = exp.linkedQuantity || 1;
        const cost = exp.amount || 0;
        totalCost += cost;
        const unitPrice =
          qty > 0 ? Math.round((cost / qty) * 100) / 100 : p?.purchaseCost || 0;

        let pName = p?.name;
        if (!pName && exp.title) {
          const match =
            exp.title.match(/Internal consumption — \d+x (.+?) \(/) ||
            exp.title.match(/Service usage: \d+x (.+?) \(/);
          if (match) pName = match[1];
          else pName = exp.title;
        }

        let reason: string | undefined;
        if (exp.title && exp.title.includes("(") && exp.title.includes(")")) {
          reason = exp.title.substring(
            exp.title.indexOf("(") + 1,
            exp.title.lastIndexOf(")")
          );
        }

        return {
          id: exp._id.toString(),
          productName: pName || "Salon Consumable",
          productId: p?._id?.toString() || exp.linkedProductId?.toString(),
          dateTime: new Date(exp.expenseDate).toISOString(),
          quantity: qty,
          unitPrice,
          totalCost: cost,
          notes: exp.notes || undefined,
          recordedBy: exp.recordedBy === "staff" ? "staff" : "owner",
          reason,
        };
      });

      const detailsData: ConsumptionDetailsData = {
        startDate: startDate.toISOString(),
        endDate: endDate.toISOString(),
        totalCost,
        totalItems: items.length,
        items,
      };

      return NextResponse.json({ success: true, data: detailsData });
    }

    // ==========================================
    // SECTION: PERFORMANCE (Monthly Group)
    // ==========================================
    if (section === "performance") {
      const monthlyRange =
        (searchParams.get("monthlyRange") as MonthlyRangePreset) || "this_month";
      const year = searchParams.get("year") ? Number(searchParams.get("year")) : null;
      const month = searchParams.get("month") ? Number(searchParams.get("month")) : null;

      const { startDate, endDate, label } = resolveMonthlyWindows(
        monthlyRange,
        year,
        month
      );

      const matchOrders = {
        tenantId,
        ...buildEffectiveOrderDateMatch(startDate, endDate),
        status: { $nin: EXCLUDED_ORDER_STATUSES },
      };

      const [lineItemsFacetAgg, allActiveProducts] = await Promise.all([
        Order.aggregate([
          { $match: matchOrders },
          ...buildPeriodOrderIncomeStages(startDate, endDate),
          { $match: { isSameDayFullyRefunded: { $ne: true } } },
          { $unwind: "$lineItems" },
          {
            $facet: {
              topServices: [
                { $match: { "lineItems.itemType": "service" } },
                {
                  $group: {
                    _id: {
                      itemId: "$lineItems.itemId",
                      name: "$lineItems.name",
                    },
                    revenue: {
                      $sum: {
                        $multiply: [
                          { $ifNull: ["$lineItems.unitPrice", 0] },
                          { $ifNull: ["$lineItems.quantity", 1] },
                        ],
                      },
                    },
                    bookingsCount: {
                      $sum: { $ifNull: ["$lineItems.quantity", 1] },
                    },
                  },
                },
                { $sort: { revenue: -1 } },
                { $limit: 5 },
              ],
              topRetailProducts: [
                { $match: { "lineItems.itemType": "product" } },
                {
                  $group: {
                    _id: {
                      itemId: "$lineItems.itemId",
                      name: "$lineItems.name",
                    },
                    grossRevenue: {
                      $sum: {
                        $multiply: [
                          { $ifNull: ["$lineItems.unitPrice", 0] },
                          { $ifNull: ["$lineItems.quantity", 1] },
                        ],
                      },
                    },
                    unitsSold: {
                      $sum: { $ifNull: ["$lineItems.quantity", 1] },
                    },
                  },
                },
                { $sort: { grossRevenue: -1 } },
                { $limit: 5 },
              ],
              serviceCategories: [
                { $match: { "lineItems.itemType": "service" } },
                {
                  $lookup: {
                    from: "services",
                    let: { svcId: "$lineItems.itemId" },
                    pipeline: [
                      {
                        $match: {
                          $expr: {
                            $and: [
                              { $eq: ["$_id", "$$svcId"] },
                              { $eq: ["$tenantId", tenantId] },
                            ],
                          },
                        },
                      },
                      { $project: { category: 1 } },
                    ],
                    as: "serviceDoc",
                  },
                },
                {
                  $group: {
                    _id: {
                      $ifNull: [
                        { $arrayElemAt: ["$serviceDoc.category", 0] },
                        "General",
                      ],
                    },
                    revenue: {
                      $sum: {
                        $multiply: [
                          { $ifNull: ["$lineItems.unitPrice", 0] },
                          { $ifNull: ["$lineItems.quantity", 1] },
                        ],
                      },
                    },
                    bookingsCount: {
                      $sum: { $ifNull: ["$lineItems.quantity", 1] },
                    },
                  },
                },
                { $sort: { revenue: -1 } },
              ],
            },
          },
        ]),
        Product.find(
          { tenantId, isActive: true },
          {
            name: 1,
            category: 1,
            stock: 1,
            sellStock: 1,
            purchaseCost: 1,
            expectedSellPrice: 1,
            isActive: 1,
          }
        ).lean(),
      ]);

      const topServices = (lineItemsFacetAgg[0]?.topServices || []).map(
        (s: {
          _id: { itemId: Types.ObjectId; name: string };
          revenue: number;
          bookingsCount: number;
        }) => ({
          id: s._id?.itemId?.toString() || "",
          name: s._id?.name || "Service",
          category: "Treatment",
          revenue: s.revenue || 0,
          bookingsCount: s.bookingsCount || 0,
          avgPrice: s.bookingsCount > 0 ? Math.round(s.revenue / s.bookingsCount) : 0,
        })
      );

      const soldProductIds = new Set<string>();
      const topRetailProducts = (lineItemsFacetAgg[0]?.topRetailProducts || []).map(
        (p: {
          _id: { itemId: Types.ObjectId; name: string };
          grossRevenue: number;
          unitsSold: number;
        }) => {
          const prodId = p._id?.itemId?.toString() || "";
          soldProductIds.add(prodId);
          const matchingProduct = (allActiveProducts || []).find(
            (ap: any) => ap._id.toString() === prodId
          );
          return {
            id: prodId,
            name: p._id?.name || "Product",
            category: matchingProduct?.category || "Retail",
            unitsSold: p.unitsSold || 0,
            grossRevenue: p.grossRevenue || 0,
            currentStock: resolveProductStock(matchingProduct).stock,
          };
        }
      );

      const rawCategories = lineItemsFacetAgg[0]?.serviceCategories || [];
      const totalCatRevenue =
        rawCategories.reduce((sum: number, c: any) => sum + (c.revenue || 0), 0) || 1;
      const categoryContribution = rawCategories.map((c: any) => ({
        category: c._id || "General",
        revenue: c.revenue || 0,
        percent: Math.round(((c.revenue || 0) / totalCatRevenue) * 100),
        bookingsCount: c.bookingsCount || 0,
      }));

      // Slow Moving & Dead Stock Warning (products with stock > 0 and 0 retail sales in this window)
      const slowMovingStock = (allActiveProducts || [])
        .filter(
          (p: any) =>
            resolveProductStock(p).stock > 0 &&
            !soldProductIds.has(p._id.toString()) &&
            p.purchaseCost > 0
        )
        .map((p: any) => {
          const curStock = resolveProductStock(p).stock;
          return {
            id: p._id.toString(),
            name: p.name,
            category: p.category || "General",
            sellStock: curStock,
            purchaseCost: p.purchaseCost || 0,
            lockedCapital: curStock * (p.purchaseCost || 0),
          };
        })
        .sort((a: any, b: any) => b.lockedCapital - a.lockedCapital)
        .slice(0, 5);

      const performanceData: PerformanceAnalyticsData = {
        monthlyRange,
        startDate: startDate.toISOString(),
        endDate: endDate.toISOString(),
        label,
        services: {
          topServices,
          categoryContribution,
        },
        inventory: {
          topRetailProducts,
          slowMovingStock,
        },
      };

      return NextResponse.json({ success: true, data: performanceData });
    }

    // ==========================================
    // SECTION: MAIN (Executive KPIs, Procurement, Cashflow, Retention)
    // ==========================================
    const rangeParam = (searchParams.get("range") as AnalyticsRangePreset) || "30d";
    const customStart = searchParams.get("startDate") || searchParams.get("customStart");
    const customEnd = searchParams.get("endDate") || searchParams.get("customEnd");
    const yearParam = searchParams.get("year") ? Number(searchParams.get("year")) : null;
    const monthParam = searchParams.get("month") ? Number(searchParams.get("month")) : null;

    const { startDate, endDate, previousStartDate, previousEndDate } =
      resolveDateWindows(rangeParam, customStart, customEnd, yearParam, monthParam);

    const rollupPromise =
      rangeParam === "select_month"
        ? Promise.all([
            ensurePeriodRollup(tenantId, "monthly", startDate),
            ensurePeriodRollup(tenantId, "monthly", previousStartDate),
          ])
        : rangeParam === "yearly"
          ? Promise.all([
              ensurePeriodRollup(tenantId, "yearly", startDate),
              ensurePeriodRollup(tenantId, "yearly", previousStartDate),
            ])
          : Promise.all([
              ensureDailyRollupsForRange(tenantId, startDate, endDate),
              ensureDailyRollupsForRange(tenantId, previousStartDate, previousEndDate),
            ]);

    // 1. Ensure rollups exist for current range & comparison window
    const [
      [currentRollups, previousRollups],
      earliestOrderDoc,
      uncollectedDuesAgg,
      procurementAgg,
      supplierBalancesAgg,
      vipClientsAgg,
      dormantClientsCount,
      internalConsumptionAgg,
      clientsServedAgg,
      lineItemsUnitsAgg,
      tenderCountsAgg,
    ] = await Promise.all([
      rollupPromise,
      Order.findOne({ tenantId })
        .sort({ orderDate: 1, createdAt: 1 })
        .select("orderDate createdAt")
        .lean(),

      Customer.aggregate([
        { $match: { tenantId, isActive: true, "stats.outstandingBalance": { $gt: 0 } } },
        { $group: { _id: null, totalDue: { $sum: "$stats.outstandingBalance" } } },
      ]),

      PurchaseOrder.aggregate([
        {
          $match: {
            tenantId,
            $or: [
              { createdAt: { $gte: startDate, $lte: endDate } },
              { invoiceDate: { $gte: startDate, $lte: endDate } },
            ],
            status: { $ne: "cancelled" },
          },
        },
        {
          $group: {
            _id: null,
            totalSpend: { $sum: "$totalAmount" },
            count: { $sum: 1 },
          },
        },
      ]),

      Supplier.aggregate([
        { $match: { tenantId } },
        {
          $group: {
            _id: null,
            pendingDues: {
              $sum: { $cond: [{ $gt: ["$totalPending", 0] }, "$totalPending", 0] },
            },
            credits: {
              $sum: { $ifNull: ["$totalCredit", 0] },
            },
          },
        },
      ]),

      Customer.find(
        { tenantId, isActive: true },
        { name: 1, phone: 1, stats: 1 }
      )
        .sort({ "stats.totalSpend": -1 })
        .limit(5)
        .lean(),

      Customer.countDocuments({
        tenantId,
        isActive: true,
        "stats.totalVisits": { $gte: 2 },
        "stats.lastVisitAt": {
          $lt: new Date(Date.now() - 45 * 24 * 60 * 60 * 1000),
        },
      }),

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
            transfersCount: { $sum: 1 },
          },
        },
      ]),

      Order.aggregate([
        {
          $match: {
            tenantId,
            ...buildEffectiveOrderDateMatch(startDate, endDate),
            status: { $nin: EXCLUDED_ORDER_STATUSES },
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
              {
                $lookup: {
                  from: "orders",
                  let: { custId: "$_id", firstWinDate: "$firstOrderInWindow" },
                  pipeline: [
                    {
                      $match: {
                        $expr: {
                          $and: [
                            { $eq: ["$tenantId", tenantId] },
                            { $eq: ["$customerId", "$$custId"] },
                            { $lt: [{ $ifNull: ["$orderDate", "$createdAt"] }, "$$firstWinDate"] },
                            { $not: { $in: ["$status", EXCLUDED_ORDER_STATUSES] } },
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
                  _id: 1,
                  hasPriorOrders: { $gt: [{ $size: "$priorOrders" }, 0] },
                },
              },
            ],
            guestOrders: [
              { $match: { customerId: null } },
              { $group: { _id: null, count: { $sum: 1 } } },
            ],
          },
        },
      ]),

      Order.aggregate([
        {
          $match: {
            tenantId,
            ...buildEffectiveOrderDateMatch(startDate, endDate),
            status: { $nin: EXCLUDED_ORDER_STATUSES },
          },
        },
        ...buildPeriodOrderIncomeStages(startDate, endDate),
        {
          $match: {
            isSameDayFullyRefunded: { $ne: true },
          },
        },
        { $unwind: "$lineItems" },
        {
          $group: {
            _id: "$lineItems.itemType",
            totalUnits: {
              $sum: {
                $max: [
                  0,
                  {
                    $subtract: [
                      { $ifNull: ["$lineItems.quantity", 1] },
                      { $ifNull: ["$lineItems.replacedQuantity", 0] },
                    ],
                  },
                ],
              },
            },
          },
        },
      ]),

      Order.aggregate([
        {
          $match: {
            tenantId,
            $or: [
              { orderDate: { $gte: startDate, $lte: endDate } },
              { orderDate: null, createdAt: { $gte: startDate, $lte: endDate } },
              { "payments.recordedAt": { $gte: startDate, $lte: endDate } },
            ],
            status: { $nin: EXCLUDED_ORDER_STATUSES },
          },
        },
        ...buildPeriodOrderIncomeStages(startDate, endDate),
        {
          $match: {
            isSameDayFullyRefunded: { $ne: true },
          },
        },
        {
          $project: {
            paymentMode: 1,
            amountPaid: 1,
            createdAt: { $ifNull: ["$orderDate", "$createdAt"] },
            hasPaymentHistory: { $gt: [{ $size: { $ifNull: ["$payments", []] } }, 0] },
            payments: {
              $filter: {
                input: { $ifNull: ["$payments", []] },
                as: "p",
                cond: {
                  $and: [
                    { $gte: ["$$p.recordedAt", startDate] },
                    { $lte: ["$$p.recordedAt", endDate] },
                    { $gt: ["$$p.amount", 0] },
                    { $ne: ["$$p.type", "refund"] },
                    {
                      $not: [
                        {
                          $regexMatch: {
                            input: { $ifNull: ["$$p.notes", ""] },
                            regex: "^Cleared via Order\\b",
                            options: "i",
                          },
                        },
                      ],
                    },
                  ],
                },
              },
            },
          },
        },
        {
          $project: {
            effectivePayments: {
              $cond: [
                "$hasPaymentHistory",
                "$payments",
                {
                  $cond: [
                    {
                      $and: [
                        { $gte: ["$createdAt", startDate] },
                        { $lte: ["$createdAt", endDate] },
                        { $gt: ["$amountPaid", 0] },
                      ],
                    },
                    [{ mode: { $ifNull: ["$paymentMode", "cash"] }, amount: "$amountPaid" }],
                    [],
                  ],
                },
              ],
            },
          },
        },
        { $unwind: "$effectivePayments" },
        {
          $group: {
            _id: { $toLower: "$effectivePayments.mode" },
            count: { $sum: 1 },
          },
        },
      ]),
    ]);

    // Aggregate Executive Totals
    const currentRev = currentRollups.reduce(
      (acc: number, r: any) => acc + (r.metrics?.revenue?.total || 0),
      0
    );
    const prevRev = previousRollups.reduce(
      (acc: number, r: any) => acc + (r.metrics?.revenue?.total || 0),
      0
    );

    const currentExp = currentRollups.reduce(
      (acc: number, r: any) => acc + (r.metrics?.expenses?.total || 0),
      0
    );
    const prevExp = previousRollups.reduce(
      (acc: number, r: any) => acc + (r.metrics?.expenses?.total || 0),
      0
    );

    const currentProfit = currentRev - currentExp;
    const prevProfit = prevRev - prevExp;

    const currentMarginPct =
      currentRev > 0 ? Math.round((currentProfit / currentRev) * 1000) / 10 : 0;
    const prevMarginPct =
      prevRev > 0 ? Math.round((prevProfit / prevRev) * 1000) / 10 : 0;

    const currentOrdersCount = currentRollups.reduce(
      (acc: number, r: any) =>
        acc + (r.metrics?.totalOrders ?? r.metrics?.completedOrders ?? 0),
      0
    );
    const prevOrdersCount = previousRollups.reduce(
      (acc: number, r: any) =>
        acc + (r.metrics?.totalOrders ?? r.metrics?.completedOrders ?? 0),
      0
    );

    const currentAtv =
      currentOrdersCount > 0 ? Math.round(currentRev / currentOrdersCount) : 0;
    const prevAtv = prevOrdersCount > 0 ? Math.round(prevRev / prevOrdersCount) : 0;

    const uncollectedDues = uncollectedDuesAgg[0]?.totalDue || 0;

    // Cashflow Timeline
    const isSingleDay =
      rangeParam === "today" ||
      (rangeParam === "custom" && Boolean(customStart && customEnd && customStart === customEnd));

    const timeline = [];
    if (isSingleDay) {
      const [todayHourlyRev, todayHourlyExp] = await Promise.all([
        Order.aggregate([
          {
            $match: {
              tenantId,
              $or: [
                { orderDate: { $gte: startDate, $lte: endDate } },
                { orderDate: null, createdAt: { $gte: startDate, $lte: endDate } },
                { "payments.recordedAt": { $gte: startDate, $lte: endDate } },
              ],
              status: { $nin: EXCLUDED_ORDER_STATUSES },
            },
          },
          ...buildPeriodOrderIncomeStages(startDate, endDate),
          {
            $group: {
              _id: { $hour: { date: "$effectiveDate", timezone: "+05:30" } },
              revenue: { $sum: "$netPaid" },
            },
          },
        ]),
        Expense.aggregate([
          {
            $match: {
              tenantId,
              expenseDate: { $gte: startDate, $lte: endDate },
              isSameDay: { $ne: true },
            },
          },
          {
            $group: {
              _id: { $hour: { date: "$expenseDate", timezone: "+05:30" } },
              expense: { $sum: "$amount" },
            },
          },
        ]),
      ]);

      const revByHour = new Map<number, number>();
      todayHourlyRev.forEach((item: any) => revByHour.set(item._id, item.revenue));
      const expByHour = new Map<number, number>();
      todayHourlyExp.forEach((item: any) => expByHour.set(item._id, item.expense));

      const minHour = Math.min(10, ...Array.from(revByHour.keys()), ...Array.from(expByHour.keys()));
      const maxHour = Math.max(21, ...Array.from(revByHour.keys()), ...Array.from(expByHour.keys()));

      for (let h = minHour; h <= maxHour; h++) {
        const rev = revByHour.get(h) || 0;
        const exp = expByHour.get(h) || 0;
        const hourStr = `${h}:00`;
        const label = h === 0 ? "12 AM" : h === 12 ? "12 PM" : h > 12 ? `${h - 12} PM` : `${h} AM`;
        timeline.push({
          date: hourStr,
          label,
          revenue: rev,
          expense: exp,
          net: rev - exp,
        });
      }
    } else if (rangeParam === "yearly") {
      const [yearlyMonthlyRev, yearlyMonthlyExp] = await Promise.all([
        Order.aggregate([
          {
            $match: {
              tenantId,
              $or: [
                { orderDate: { $gte: startDate, $lte: endDate } },
                { orderDate: null, createdAt: { $gte: startDate, $lte: endDate } },
                { "payments.recordedAt": { $gte: startDate, $lte: endDate } },
              ],
              status: { $nin: EXCLUDED_ORDER_STATUSES },
            },
          },
          ...buildPeriodOrderIncomeStages(startDate, endDate),
          {
            $group: {
              _id: { $month: { date: "$effectiveDate", timezone: "+05:30" } },
              revenue: { $sum: "$netPaid" },
            },
          },
        ]),
        Expense.aggregate([
          {
            $match: {
              tenantId,
              expenseDate: { $gte: startDate, $lte: endDate },
              isSameDay: { $ne: true },
            },
          },
          {
            $group: {
              _id: { $month: { date: "$expenseDate", timezone: "+05:30" } },
              expense: { $sum: "$amount" },
            },
          },
        ]),
      ]);

      const revByMonth = new Map<number, number>();
      yearlyMonthlyRev.forEach((item: any) => revByMonth.set(item._id, item.revenue));
      const expByMonth = new Map<number, number>();
      yearlyMonthlyExp.forEach((item: any) => expByMonth.set(item._id, item.expense));

      const targetYear = new Date(startDate.getTime() + IST_OFFSET_MS).getUTCFullYear();
      for (let m = 1; m <= 12; m++) {
        const rev = revByMonth.get(m) || 0;
        const exp = expByMonth.get(m) || 0;
        timeline.push({
          date: `${targetYear}-${String(m).padStart(2, "0")}`,
          label: MONTH_NAMES[m - 1],
          revenue: rev,
          expense: exp,
          net: rev - exp,
        });
      }
    } else if (rangeParam === "select_month") {
      const [monthDailyRev, monthDailyExp] = await Promise.all([
        Order.aggregate([
          {
            $match: {
              tenantId,
              $or: [
                { orderDate: { $gte: startDate, $lte: endDate } },
                { orderDate: null, createdAt: { $gte: startDate, $lte: endDate } },
                { "payments.recordedAt": { $gte: startDate, $lte: endDate } },
              ],
              status: { $nin: EXCLUDED_ORDER_STATUSES },
            },
          },
          ...buildPeriodOrderIncomeStages(startDate, endDate),
          {
            $group: {
              _id: {
                $dateToString: {
                  format: "%Y-%m-%d",
                  date: "$effectiveDate",
                  timezone: "+05:30",
                },
              },
              revenue: { $sum: "$netPaid" },
            },
          },
        ]),
        Expense.aggregate([
          {
            $match: {
              tenantId,
              expenseDate: { $gte: startDate, $lte: endDate },
              isSameDay: { $ne: true },
            },
          },
          {
            $group: {
              _id: {
                $dateToString: { format: "%Y-%m-%d", date: "$expenseDate", timezone: "+05:30" },
              },
              expense: { $sum: "$amount" },
            },
          },
        ]),
      ]);

      const revByDay = new Map<string, number>();
      monthDailyRev.forEach((item: any) => revByDay.set(item._id, item.revenue));
      const expByDay = new Map<string, number>();
      monthDailyExp.forEach((item: any) => expByDay.set(item._id, item.expense));

      const cursor = new Date(startDate.getTime());
      while (cursor.getTime() <= endDate.getTime()) {
        const istDay = new Date(cursor.getTime() + IST_OFFSET_MS);
        const key = `${istDay.getUTCFullYear()}-${String(istDay.getUTCMonth() + 1).padStart(2, "0")}-${String(istDay.getUTCDate()).padStart(2, "0")}`;
        const rev = revByDay.get(key) || 0;
        const exp = expByDay.get(key) || 0;
        timeline.push({
          date: key,
          label: formatISTDateLabel(cursor),
          revenue: rev,
          expense: exp,
          net: rev - exp,
        });
        cursor.setTime(cursor.getTime() + 24 * 60 * 60 * 1000);
      }
    } else {
      currentRollups.forEach((r: any) => {
        const rev = r.metrics?.revenue?.total || 0;
        const exp = r.metrics?.expenses?.total || 0;
        timeline.push({
          date: r.periodKey,
          label: formatISTDateLabel(r.startDate),
          revenue: rev,
          expense: exp,
          net: rev - exp,
        });
      });
    }

    // Revenue Mix
    const totalServiceRev = currentRollups.reduce(
      (acc: number, r: any) => acc + (r.metrics?.revenue?.service || 0),
      0
    );
    const totalProductRev = currentRollups.reduce(
      (acc: number, r: any) => acc + (r.metrics?.revenue?.product || 0),
      0
    );
    const totalPackageRev = currentRollups.reduce(
      (acc: number, r: any) => acc + (r.metrics?.revenue?.package || 0),
      0
    );
    const totalMixRevenue = totalServiceRev + totalProductRev + totalPackageRev || currentRev;

    let serviceUnits = 0;
    let productUnits = 0;
    let packageUnits = 0;
    (lineItemsUnitsAgg || []).forEach((item: any) => {
      if (item._id === "service") serviceUnits = item.totalUnits;
      else if (item._id === "product") productUnits = item.totalUnits;
      else if (item._id === "package") packageUnits = item.totalUnits;
    });

    const revenueMix = {
      services: {
        amount: totalServiceRev,
        percent:
          totalMixRevenue > 0
            ? Math.round((totalServiceRev / totalMixRevenue) * 100)
            : 0,
        count: serviceUnits,
      },
      products: {
        amount: totalProductRev,
        percent:
          totalMixRevenue > 0
            ? Math.round((totalProductRev / totalMixRevenue) * 100)
            : 0,
        count: productUnits,
      },
      packages: {
        amount: totalPackageRev,
        percent:
          totalMixRevenue > 0
            ? Math.round((totalPackageRev / totalMixRevenue) * 100)
            : 0,
        count: packageUnits,
      },
      total: totalMixRevenue,
    };

    // Tender Split
    const cashTotal = currentRollups.reduce(
      (acc: number, r: any) => acc + (r.metrics?.paymentModes?.cash || 0),
      0
    );
    const upiTotal = currentRollups.reduce(
      (acc: number, r: any) => acc + (r.metrics?.paymentModes?.upi || 0),
      0
    );
    const cardTotal = currentRollups.reduce(
      (acc: number, r: any) => acc + (r.metrics?.paymentModes?.card || 0),
      0
    );
    const splitTotal = currentRollups.reduce(
      (acc: number, r: any) => acc + (r.metrics?.paymentModes?.split || 0),
      0
    );
    const totalTender = cashTotal + upiTotal + cardTotal + splitTotal || currentRev;

    const tenderCounts: Record<string, number> = {};
    (tenderCountsAgg || []).forEach((item: any) => {
      if (item._id) tenderCounts[String(item._id).toLowerCase()] = item.count || 0;
    });

    const tenderSplit: TenderSplitItem[] = [
      {
        mode: "upi",
        label: "UPI / QR",
        amount: upiTotal,
        percent: totalTender > 0 ? Math.round((upiTotal / totalTender) * 100) : 0,
        count: tenderCounts["upi"] || 0,
      },
      {
        mode: "cash" as const,
        label: "Cash",
        amount: cashTotal,
        percent: totalTender > 0 ? Math.round((cashTotal / totalTender) * 100) : 0,
        count: tenderCounts["cash"] || 0,
      },
      {
        mode: "card" as const,
        label: "Card / POS",
        amount: cardTotal,
        percent: totalTender > 0 ? Math.round((cardTotal / totalTender) * 100) : 0,
        count: tenderCounts["card"] || 0,
      },
    ];
    if (splitTotal > 0 || (tenderCounts["split"] && tenderCounts["split"] > 0)) {
      tenderSplit.push({
        mode: "split" as const,
        label: "Split / Other",
        amount: splitTotal,
        percent: totalTender > 0 ? Math.round((splitTotal / totalTender) * 100) : 0,
        count: tenderCounts["split"] || 0,
      });
    }

    // Client Retention
    const clientRetentionFacet = (clientsServedAgg as any)?.[0] || {};
    const registeredList = clientRetentionFacet.registeredClients || [];
    const guestCount = clientRetentionFacet.guestOrders?.[0]?.count || 0;

    let returningClientsCount = 0;
    let newClientsCount = guestCount;
    for (const c of registeredList) {
      if (c.hasPriorOrders) {
        returningClientsCount++;
      } else {
        newClientsCount++;
      }
    }
    const totalClientsServed = newClientsCount + returningClientsCount;
    const repeatRatePercent =
      totalClientsServed > 0
        ? Math.round((returningClientsCount / totalClientsServed) * 100)
        : 0;

    const vipClients = (vipClientsAgg || []).map((c: any) => ({
      id: c._id.toString(),
      name: c.name,
      phone: c.phone || "",
      periodSpend: c.stats?.totalSpend || 0,
      lifetimeSpend: c.stats?.totalSpend || 0,
      totalVisits: c.stats?.totalVisits || 0,
      lastVisitAt: c.stats?.lastVisitAt
        ? new Date(c.stats.lastVisitAt).toISOString()
        : undefined,
    }));

    // Procurement Balances
    const poSpend = procurementAgg[0]?.totalSpend || 0;
    const poCount = procurementAgg[0]?.count || 0;
    const pendingDealerDues = supplierBalancesAgg[0]?.pendingDues || 0;
    const supplierCredits = Math.abs(supplierBalancesAgg[0]?.credits || 0);

    const procurement = {
      totalPOSpend: poSpend,
      purchaseOrdersCount: poCount,
      totalPendingDealerDues: pendingDealerDues,
      totalSupplierCredits: supplierCredits,
      netDealerBalance: pendingDealerDues - supplierCredits,
    };

    const internalStockCost = currentRollups.reduce(
      (acc: number, r: any) => acc + (r.metrics?.expenses?.internalStockConsumables || 0),
      0
    );

    const internalConsumption = {
      totalCost: internalConsumptionAgg[0]?.totalCost || internalStockCost || 0,
      transfersCount: internalConsumptionAgg[0]?.transfersCount || 0,
    };

    const executive = {
      netRevenue: calculateMetricDelta(currentRev, prevRev),
      totalExpenses: calculateMetricDelta(currentExp, prevExp),
      netProfit: calculateMetricDelta(currentProfit, prevProfit),
      profitMarginPercent: calculateMetricDelta(currentMarginPct, prevMarginPct),
      averageTicketValue: calculateMetricDelta(currentAtv, prevAtv),
      totalFootfall: calculateMetricDelta(currentOrdersCount, prevOrdersCount),
      uncollectedDues,
    };

    if (section === "main") {
      const istCurrentYear = new Date(Date.now() + IST_OFFSET_MS).getUTCFullYear();
      const earliestRawDate = earliestOrderDoc?.orderDate || earliestOrderDoc?.createdAt;
      const earliestYear = earliestRawDate
        ? new Date(new Date(earliestRawDate).getTime() + IST_OFFSET_MS).getUTCFullYear()
        : istCurrentYear;

      const mainData: MainAnalyticsData = {
        range: rangeParam,
        startDate: startDate.toISOString(),
        endDate: endDate.toISOString(),
        previousStartDate: previousStartDate.toISOString(),
        previousEndDate: previousEndDate.toISOString(),
        earliestYear: Math.min(earliestYear, istCurrentYear),
        executive,
        procurement,
        cashflow: {
          timeline,
          revenueMix,
          tenderSplit,
        },
        internalConsumption,
        clients: {
          retention: {
            newClientsCount,
            returningClientsCount,
            totalClientsServed,
            repeatRatePercent,
            dormantClientsCount: dormantClientsCount || 0,
          },
          vipClients,
        },
      };

      return NextResponse.json({ success: true, data: mainData });
    }

    // Default: Return all (for backward-compatibility, omitting highestMarginProducts)
    const responsePayload: AnalyticsResponseData = {
      range: rangeParam,
      startDate: startDate.toISOString(),
      endDate: endDate.toISOString(),
      previousStartDate: previousStartDate.toISOString(),
      previousEndDate: previousEndDate.toISOString(),
      executive,
      cashflow: {
        timeline,
        revenueMix,
        tenderSplit,
      },
      services: {
        topServices: [],
        categoryContribution: [],
        hourlyDistribution: [],
        weekdayDistribution: [],
      },
      inventory: {
        topRetailProducts: [],
        internalConsumption,
        slowMovingStock: [],
      },
      clients: {
        retention: {
          newClientsCount,
          returningClientsCount,
          totalClientsServed,
          repeatRatePercent,
          dormantClientsCount: dormantClientsCount || 0,
        },
        vipClients,
      },
      procurement,
    };

    return NextResponse.json({ success: true, data: responsePayload });
  } catch (error: any) {
    console.error("[Analytics API Error]:", error);
    return NextResponse.json(
      {
        success: false,
        error: "Failed to fetch analytics intelligence",
      },
      { status: 500 }
    );
  }
}
