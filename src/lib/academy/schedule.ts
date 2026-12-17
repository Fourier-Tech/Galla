import type { TutorPayType } from "@/lib/db/models/academy-tutor.model";

export const ACADEMY_WEEKDAYS = [
  "Mon",
  "Tue",
  "Wed",
  "Thu",
  "Fri",
  "Sat",
  "Sun",
] as const;

export const ACADEMY_EXPENSE_CATEGORIES = [
  "Tutor Salary",
  "Tutor Commission",
  "Salon Product Usage",
  "Academy Supplies",
  "Marketing",
  "Rent & Utilities",
  "Miscellaneous",
] as const;

export type AcademyExpenseCategory = (typeof ACADEMY_EXPENSE_CATEGORIES)[number];

export type AcademyWeekday = (typeof ACADEMY_WEEKDAYS)[number];

/**
 * Converts HH:mm (24h) string into total minutes from midnight. Returns null if invalid.
 */
export function parseTimeToMinutes(timeStr: string): number | null {
  const match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(timeStr.trim());
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

export function formatMinutesTo12h(minutes: number): string {
  const clamped = Math.max(0, Math.min(1440, minutes));
  const h24 = Math.floor(clamped / 60) % 24;
  const m = clamped % 60;
  const suffix = h24 >= 12 ? "PM" : "AM";
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(m).padStart(2, "0")} ${suffix}`;
}

export interface ScheduleWindow {
  startDate: string | Date;
  endDate: string | Date;
  daysOfWeek: string[];
  startMinutes: number;
  endMinutes: number;
}

function toUtcDayStartMs(input: string | Date): number {
  const d = input instanceof Date ? input : new Date(input);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

/**
 * Returns true iff two batch schedules strictly clash:
 * 1) Date ranges overlap, AND
 * 2) At least 1 weekday overlaps, AND
 * 3) Time intervals strictly overlap (touching boundaries like 12:00 === 12:00 are allowed).
 */
export function schedulesOverlap(a: ScheduleWindow, b: ScheduleWindow): boolean {
  const aStart = toUtcDayStartMs(a.startDate);
  const aEnd = toUtcDayStartMs(a.endDate);
  const bStart = toUtcDayStartMs(b.startDate);
  const bEnd = toUtcDayStartMs(b.endDate);

  if (aStart > bEnd || bStart > aEnd) return false;

  const daysA = new Set(a.daysOfWeek.map((d) => d.trim().toLowerCase()));
  const sharedDay = b.daysOfWeek.some((d) => daysA.has(d.trim().toLowerCase()));
  if (!sharedDay) return false;

  return a.startMinutes < b.endMinutes && b.startMinutes < a.endMinutes;
}

/**
 * Computes suggested payout (Option B auto-calculator) from tutor rate and batch collection totals.
 */
export function calculateSuggestedTutorPayout(params: {
  payType: TutorPayType;
  payRate: number;
  enrolledCount: number;
  totalNetFeesInr: number;
  totalCollectedInr: number;
}): { suggestedAmount: number; basisLabel: string } {
  const rate = Math.max(0, Number(params.payRate) || 0);
  if (params.payType === "salary") {
    return {
      suggestedAmount: Math.round(rate),
      basisLabel: `Fixed salary rate ₹${Math.round(rate).toLocaleString("en-IN")}`,
    };
  }
  if (params.payType === "per_student") {
    const amt = Math.round(rate * Math.max(0, params.enrolledCount));
    return {
      suggestedAmount: amt,
      basisLabel: `${params.enrolledCount} active student${params.enrolledCount === 1 ? "" : "s"} × ₹${rate.toLocaleString("en-IN")}`,
    };
  }
  if (params.payType === "commission_pct") {
    const base = Math.max(0, params.totalCollectedInr);
    const amt = Math.round((base * rate) / 100);
    return {
      suggestedAmount: amt,
      basisLabel: `${rate}% of ₹${base.toLocaleString("en-IN")} collected (${params.enrolledCount} student${params.enrolledCount === 1 ? "" : "s"})`,
    };
  }
  return {
    suggestedAmount: Math.round(rate),
    basisLabel: "Custom payout (editable)",
  };
}

export type AutoComputedBatchStatus =
  | "upcoming"
  | "ongoing"
  | "completed"
  | "cancelled";

export function getIstTodayContext(nowInput: Date = new Date()): {
  todayYmd: string;
  todayWeekday: AcademyWeekday;
  nowIstMinutes: number;
  todayLabel: string;
} {
  const istMs = nowInput.getTime() + 330 * 60 * 1000;
  const ist = new Date(istMs);
  const weekdays: AcademyWeekday[] = [
    "Sun",
    "Mon",
    "Tue",
    "Wed",
    "Thu",
    "Fri",
    "Sat",
  ];
  const todayYmd = `${ist.getUTCFullYear()}-${String(ist.getUTCMonth() + 1).padStart(2, "0")}-${String(ist.getUTCDate()).padStart(2, "0")}`;
  const todayWeekday = weekdays[ist.getUTCDay()];
  const nowIstMinutes = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  const todayLabel = ist.toLocaleDateString("en-IN", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    timeZone: "UTC",
  });
  return { todayYmd, todayWeekday, nowIstMinutes, todayLabel };
}

function toYmd(input: string | Date): string {
  if (typeof input === "string" && /^\d{4}-\d{2}-\d{2}/.test(input)) {
    return input.slice(0, 10);
  }
  const d = input instanceof Date ? input : new Date(input);
  return d.toISOString().slice(0, 10);
}

/**
 * Automatically derives Upcoming / Ongoing / Completed from Start Date, End Date & IST Today.
 * Only "cancelled" is preserved as a user-controlled status.
 */
export function computeBatchStatus(
  startDate: string | Date,
  endDate: string | Date,
  storedStatus?: string | null,
  todayYmdOverride?: string,
): AutoComputedBatchStatus {
  if (storedStatus === "cancelled") return "cancelled";
  const todayYmd = todayYmdOverride || getIstTodayContext().todayYmd;
  const startYmd = toYmd(startDate);
  const endYmd = toYmd(endDate);
  if (todayYmd < startYmd) return "upcoming";
  if (todayYmd > endYmd) return "completed";
  return "ongoing";
}

export interface BatchDateOverrideLike {
  dateYmd: string;
  type: "rescheduled" | "holiday";
  startTime?: string;
  endTime?: string;
  startMinutes?: number;
  endMinutes?: number;
  reason?: string;
}

export function getEffectiveBatchSlotForDate(
  batch: {
    startTime: string;
    endTime: string;
    startMinutes: number;
    endMinutes: number;
    dateOverrides?: BatchDateOverrideLike[];
  },
  dateYmd: string,
): {
  startTime: string;
  endTime: string;
  startMinutes: number;
  endMinutes: number;
  overrideType: "normal" | "rescheduled" | "holiday";
  reason: string;
} {
  const ov = batch.dateOverrides?.find((item) => item.dateYmd === dateYmd);
  if (ov?.type === "holiday") {
    return {
      startTime: batch.startTime,
      endTime: batch.endTime,
      startMinutes: batch.startMinutes,
      endMinutes: batch.endMinutes,
      overrideType: "holiday",
      reason: ov.reason || "Holiday declared",
    };
  }
  if (
    ov?.type === "rescheduled" &&
    typeof ov.startMinutes === "number" &&
    typeof ov.endMinutes === "number"
  ) {
    return {
      startTime: ov.startTime || batch.startTime,
      endTime: ov.endTime || batch.endTime,
      startMinutes: ov.startMinutes,
      endMinutes: ov.endMinutes,
      overrideType: "rescheduled",
      reason: ov.reason || "",
    };
  }
  return {
    startTime: batch.startTime,
    endTime: batch.endTime,
    startMinutes: batch.startMinutes,
    endMinutes: batch.endMinutes,
    overrideType: "normal",
    reason: "",
  };
}

export function isAcademyBatchFull(
  batch?: { maxSeats?: number | null; enrolledCount: number } | null,
): boolean {
  return Boolean(
    batch &&
      typeof batch.maxSeats === "number" &&
      batch.maxSeats > 0 &&
      batch.enrolledCount >= batch.maxSeats,
  );
}
