/**
 * Shared pure subscription expiry, revenue & refund calculation helpers
 * used consistently across client modals, dashboards, and server actions.
 */

export function calculateRechargeExpiry(options: {
  currentExpiresAt?: Date | string | null;
  durationDays?: number | null;
  isLifetime?: boolean;
  now?: Date;
}): Date | null {
  const { currentExpiresAt, durationDays, isLifetime = false, now = new Date() } = options;
  if (isLifetime || !durationDays || durationDays <= 0) {
    return null;
  }

  let base = new Date(now);
  if (currentExpiresAt) {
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

export function calculateSuggestedRechargeTotal(options: {
  planPriceInr: number;
  durationDays: number | null;
  enabledAddons: Array<{
    addonPriceInr: number;
    billingCycle: "monthly" | "yearly" | "one_time" | "included";
  }>;
}): number {
  const { planPriceInr, durationDays, enabledAddons } = options;
  let total = Math.max(0, Math.round(planPriceInr));

  for (const addon of enabledAddons) {
    if (addon.billingCycle === "included" || addon.billingCycle === "one_time") {
      continue;
    }
    const price = Math.max(0, addon.addonPriceInr || 0);
    if (!price) continue;

    if (!durationDays || addon.billingCycle === "yearly") {
      total += Math.round(price);
    } else {
      const months = Math.max(1, Math.round(durationDays / 30));
      total += Math.round(price * months);
    }
  }

  return total;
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

/**
 * Returns whole days elapsed since planExpiresAt, or null if not yet expired / lifetime.
 */
export function getExpiredDaysCount(
  planExpiresAt?: Date | string | null,
  planType?: string | null,
  nowMs = Date.now(),
): number | null {
  if (planType === "lifetime" || !planExpiresAt) return null;
  const expMs = new Date(planExpiresAt).getTime();
  if (Number.isNaN(expMs) || expMs > nowMs) return null;
  return Math.floor((nowMs - expMs) / (1000 * 60 * 60 * 24));
}

/**
 * Manual permanent purge in HQ unlocks strictly when a non-lifetime salon
 * has been suspended/expired for 30+ calendar days (never automated).
 */
export function isSalonEligibleForHardDelete(options: {
  status?: string | null;
  planType?: string | null;
  planExpiresAt?: Date | string | null;
  nowMs?: number;
}): boolean {
  if (options.status !== "suspended" || options.planType === "lifetime") {
    return false;
  }
  const daysExpired = getExpiredDaysCount(
    options.planExpiresAt,
    options.planType,
    options.nowMs,
  );
  return daysExpired !== null && daysExpired >= EXPIRY_DATA_RETENTION_DAYS;
}
