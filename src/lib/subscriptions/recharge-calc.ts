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
