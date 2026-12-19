/**
 * Shared pure subscription expiry, revenue & refund calculation helpers
 * used consistently across client modals, dashboards, and server actions.
 */

const IST_DAY_FORMATTER = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Kolkata",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

function toIstDayUtcMs(date: Date): number {
  const [y, m, d] = IST_DAY_FORMATTER.format(date).split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

/**
 * Returns calendar days remaining until `targetDate` in IST
 * (e.g. 10 Dec on 09 Dec => 1, 09 Dec on 09 Dec => 0, 08 Dec on 09 Dec => -1).
 */
export function getCalendarDaysRemaining(
  targetDate?: Date | string | null,
  now: Date = new Date(),
): number | null {
  if (!targetDate) return null;
  const parsed = new Date(targetDate);
  if (Number.isNaN(parsed.getTime())) return null;
  return Math.round((toIstDayUtcMs(parsed) - toIstDayUtcMs(now)) / 86_400_000);
}

export const SECTION_269ST_CASH_LIMIT = 200_000;

export function validateCashPaymentLimit(
  amountInr: number | null | undefined,
  paymentMode?: string | null,
): string | null {
  if (
    paymentMode === "cash" &&
    typeof amountInr === "number" &&
    Number.isFinite(amountInr) &&
    amountInr >= SECTION_269ST_CASH_LIMIT
  ) {
    return "Cash payments of ₹2,00,000 or above are prohibited under Section 269ST. Please select UPI, Bank Transfer, or Card.";
  }
  return null;
}

export function calculateRechargeExpiry(options: {
  currentExpiresAt?: Date | string | null;
  durationDays?: number | null;
  mode?: "extend" | "from_today";
  now?: Date;
}): Date | null {
  const { currentExpiresAt, durationDays, mode = "extend", now = new Date() } = options;
  if (!durationDays || durationDays <= 0) {
    return null;
  }

  let base = new Date(now);
  if (mode === "extend" && currentExpiresAt) {
    const parsed = new Date(currentExpiresAt);
    if (!Number.isNaN(parsed.getTime()) && parsed.getTime() > now.getTime()) {
      base = parsed;
    }
  }

  const next = new Date(base);
  next.setDate(next.getDate() + durationDays);
  next.setHours(23, 59, 59, 999);
  return next;
}

export interface AddonChargeInput {
  key?: string;
  addonPriceInr: number;
  billingCycle: "monthly" | "yearly" | "one_time" | "included";
}

export function calculateSingleAddonChargeInr(
  addon: AddonChargeInput,
  durationDays: number | null,
): number {
  if (addon.billingCycle === "included") return 0;
  const price = Math.max(0, addon.addonPriceInr || 0);
  if (!price) return 0;

  if (addon.billingCycle === "one_time") {
    return Math.round(price);
  }
  if (addon.billingCycle === "yearly") {
    const years =
      durationDays && durationDays > 365 ? Math.max(1, Math.round(durationDays / 365)) : 1;
    return Math.round(price * years);
  }
  const months = durationDays ? Math.max(1, Math.round(durationDays / 30)) : 1;
  return Math.round(price * months);
}

export function computeRechargeQuoteBreakdown(options: {
  planPriceInr: number;
  durationDays: number | null;
  bundledFeatureKeys?: string[];
  enabledAddons: Array<AddonChargeInput & { name?: string }>;
}): {
  planBaseInr: number;
  bundledKeys: string[];
  extraAddons: Array<{ key: string; name: string; chargedInr: number }>;
  extraAddonsTotalInr: number;
  totalInr: number;
} {
  const { planPriceInr, durationDays, bundledFeatureKeys = [], enabledAddons } = options;
  const bundledSet = new Set(bundledFeatureKeys);
  const planBaseInr = Math.max(0, Math.round(planPriceInr));
  const extraAddons: Array<{ key: string; name: string; chargedInr: number }> = [];
  let extraAddonsTotalInr = 0;

  for (const addon of enabledAddons) {
    if (addon.key && bundledSet.has(addon.key)) {
      continue;
    }
    const chargedInr = calculateSingleAddonChargeInr(addon, durationDays);
    if (chargedInr > 0) {
      extraAddonsTotalInr += chargedInr;
      extraAddons.push({
        key: addon.key || addon.name || "addon",
        name: addon.name || addon.key || "Add-On",
        chargedInr,
      });
    }
  }

  return {
    planBaseInr,
    bundledKeys: bundledFeatureKeys,
    extraAddons,
    extraAddonsTotalInr,
    totalInr: planBaseInr + extraAddonsTotalInr,
  };
}

export function calculateSuggestedRechargeTotal(options: {
  planPriceInr: number;
  durationDays: number | null;
  bundledFeatureKeys?: string[];
  enabledAddons: AddonChargeInput[];
}): number {
  return computeRechargeQuoteBreakdown(options).totalInr;
}

/**
 * Signed revenue contribution of a SubscriptionEvent.
 * Collection events add positive INR; "refunded" events subtract INR.
 */
export function getSignedEventRevenueInr(event: {
  action: string;
  amountPaid?: number | null;
}): number {
  const amt = Number(event.amountPaid || 0);
  if (!Number.isFinite(amt) || amt <= 0) return 0;
  return event.action === "refunded" ? -Math.abs(amt) : Math.abs(amt);
}

/**
 * Rolls back plan expiry by `rollbackDays` upon refund.
 * Returns { nextExpiresAt, shouldSuspend } cleanly.
 */
export function calculateRefundExpiryRollback(options: {
  currentExpiresAt?: Date | string | null;
  rollbackDays?: number | null;
  now?: Date;
}): { nextExpiresAt: Date | null; shouldSuspend: boolean } {
  const { currentExpiresAt, rollbackDays, now = new Date() } = options;
  if (!currentExpiresAt || !rollbackDays || rollbackDays <= 0) {
    return {
      nextExpiresAt: currentExpiresAt ? new Date(currentExpiresAt) : null,
      shouldSuspend: false,
    };
  }
  const base = new Date(currentExpiresAt);
  if (Number.isNaN(base.getTime())) {
    return { nextExpiresAt: null, shouldSuspend: false };
  }
  const rolled = new Date(base);
  rolled.setDate(rolled.getDate() - rollbackDays);
  rolled.setHours(23, 59, 59, 999);

  if (rolled.getTime() <= now.getTime()) {
    return { nextExpiresAt: rolled, shouldSuspend: true };
  }
  return { nextExpiresAt: rolled, shouldSuspend: false };
}

export const EXPIRY_DATA_RETENTION_DAYS = 30;

export interface PlanCatalogOption {
  key: string;
  name: string;
  description?: string;
  tenantPlanType: "trial" | "active";
  durationDays: number | null;
  defaultPriceInr: number;
  bundledFeatures: string[];
  enabledModules?: { shop: boolean; academy: boolean };
  isActive: boolean;
}

export interface FeatureCatalogOption {
  key: string;
  name: string;
  description?: string;
  defaultAddonPriceInr: number;
  billingCycle: "monthly" | "yearly" | "one_time" | "included";
  rolloutStage?: "disabled" | "beta" | "live";
  supportedModules?: { shop: boolean; academy: boolean };
}

export interface RechargeSalonTarget {
  _id: string;
  slug?: string;
  name: string;
  tenantCode?: string;
  address?: string;
  gstin?: string;
  planType: string;
  planKey?: string;
  planExpiresAt: string | null;
  pendingPlan?: {
    planType: "trial" | "active";
    planKey: string;
    planName: string;
    startsAt: string;
    expiresAt: string;
  } | null;
  status: string;
  enabledModules?: { shop: boolean; academy: boolean };
  enabledAddonKeys?: string[];
}

export interface TransactionDocumentMeta {
  ownerName?: string | null;
  salonName?: string | null;
  phone?: string | null;
  branchAddress?: string | null;
  salonGstin?: string | null;
  effectiveDate?: string | null;
  planName?: string | null;
  planIncludedSummary?: string | null;
  addonsSummary?: string | null;
  enabledModules?: { shop: boolean; academy: boolean } | null;
  periodStart?: string | null;
  periodEnd?: string | null;
  amountInr?: number | null;
  paymentModeLabel?: string | null;
  transactionRef?: string | null;
  paymentDate?: string | null;
}

const PAID_PURCHASE_DOC_ACTIONS = new Set([
  "provisioned",
  "recharged",
  "upgraded",
  "renewed",
  "addon_enabled",
]);

/**
 * Only paid-tier commercial purchases generate Bills & B2B Agreements.
 * Trial plans, unbilled toggles, referral rewards, refunds, and suspensions do NOT.
 */
export function isPaidDocumentEligibleEvent(ev: {
  action: string;
  planType?: string | null;
  amountPaid?: number | null;
}): boolean {
  if (!PAID_PURCHASE_DOC_ACTIONS.has(ev.action)) return false;
  if (ev.planType === "trial") return false;
  if (typeof ev.amountPaid !== "number" || !Number.isFinite(ev.amountPaid) || ev.amountPaid < 0) {
    return false;
  }
  if (ev.action === "addon_enabled" && ev.amountPaid <= 0) {
    return false;
  }
  return true;
}

/**
 * Pure check for whether a scheduled upcoming plan's start timestamp has arrived.
 */
export function isPendingPlanDue(
  pendingPlan?: { startsAt?: Date | string | null } | null,
  nowMs: number = Date.now(),
): boolean {
  if (!pendingPlan?.startsAt) return false;
  const startsMs = new Date(pendingPlan.startsAt).getTime();
  return !Number.isNaN(startsMs) && startsMs <= nowMs;
}

/**
 * Converts an end-of-day expiry handover (`23:59:xx` IST) into exact next-day midnight
 * (`00:00:00.000` IST) so queued plan start dates show the first full day they take effect.
 */
export function resolveQueuedPlanStartDate(
  startsAt?: Date | string | null,
): Date | null {
  if (!startsAt) return null;
  const d = new Date(startsAt);
  if (Number.isNaN(d.getTime())) return null;
  const hhmm = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(d);
  if (hhmm === "23:59") {
    return new Date(
      d.getTime() + (60 - d.getSeconds()) * 1000 - d.getMilliseconds(),
    );
  }
  return d;
}

/**
 * Returns the later valid expiry timestamp when chaining an extension past an active or queued term.
 */
export function resolveExtendBaseExpiry(
  planExpiresAt?: Date | string | null,
  pendingPlanExpiresAt?: Date | string | null,
): Date | null {
  const primary = planExpiresAt ? new Date(planExpiresAt) : null;
  const queued = pendingPlanExpiresAt ? new Date(pendingPlanExpiresAt) : null;
  const validPrimary = primary && !Number.isNaN(primary.getTime()) ? primary : null;
  const validQueued = queued && !Number.isNaN(queued.getTime()) ? queued : null;
  if (validQueued && (!validPrimary || validQueued.getTime() > validPrimary.getTime())) {
    return validQueued;
  }
  return validPrimary;
}

/**
 * Returns whole days elapsed since planExpiresAt, or null if not yet expired.
 */
export function getExpiredDaysCount(
  planExpiresAt?: Date | string | null,
  _planType?: string | null,
  nowMs = Date.now(),
): number | null {
  if (!planExpiresAt) return null;
  const expMs = new Date(planExpiresAt).getTime();
  if (Number.isNaN(expMs) || expMs > nowMs) return null;
  return Math.floor((nowMs - expMs) / (1000 * 60 * 60 * 24));
}

/**
 * Manual permanent purge in HQ is available immediately whenever a client's
 * operation has been stopped (status === "suspended"). Never automated.
 */
export function isSalonEligibleForHardDelete(options: {
  status?: string | null;
  planType?: string | null;
  planExpiresAt?: Date | string | null;
  nowMs?: number;
}): boolean {
  return options.status === "suspended";
}
