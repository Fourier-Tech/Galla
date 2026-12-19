import Tenant, { type ITenant } from "@/lib/db/models/tenant.model";
import { PlanCatalog } from "@/lib/db/models/plan-catalog.model";
import { FeatureCatalog } from "@/lib/db/models/feature-catalog.model";
import { isFeatureCompatibleWithModules } from "@/lib/features/feature-compatibility";
import { isPendingPlanDue } from "@/lib/subscriptions/recharge-calc";

export { isPendingPlanDue };

/**
 * Shared helper that applies a PlanCatalog tier's add-on entitlements onto a Tenant
 * document in memory (without saving), used by both immediate recharges and scheduled
 * pendingPlan promotions.
 */
export async function applyPlanEntitlementsToTenant(options: {
  tenant: ITenant;
  planName: string;
  bundledFeatures: string[];
  nextExpiresAt: Date | null;
  selectedAddonKeys?: string[] | null;
  excludedAddonKeys?: string[] | null;
  updatedBy: string;
}): Promise<{ snapshotAddonKeys: string[] }> {
  const {
    tenant,
    planName,
    bundledFeatures,
    nextExpiresAt,
    selectedAddonKeys,
    excludedAddonKeys,
    updatedBy,
  } = options;

  if (!tenant.features) {
    tenant.features = new Map();
  }

  const hasExplicitAddonUpdate =
    Array.isArray(selectedAddonKeys) || Array.isArray(excludedAddonKeys);

  if (hasExplicitAddonUpdate) {
    const allFeatures = await FeatureCatalog.find()
      .select("key defaultAddonPriceInr supportedModules")
      .lean();
    const bundledSet = new Set(bundledFeatures || []);
    const selectedSet = new Set(selectedAddonKeys || []);
    const excludedSet = new Set(excludedAddonKeys || []);
    const featureMap =
      tenant.features instanceof Map
        ? tenant.features
        : new Map(Object.entries(tenant.features as Record<string, any>));

    for (const feat of allFeatures) {
      const prevEntry = featureMap.get(feat.key);
      const prevObj =
        prevEntry && typeof prevEntry.toObject === "function"
          ? prevEntry.toObject()
          : prevEntry;
      const isCompatible = isFeatureCompatibleWithModules(feat, tenant.enabledModules);

      if (!isCompatible) {
        if (prevObj && prevObj.enabled) {
          featureMap.set(feat.key, {
            enabled: false,
            source: "manual",
            priceOverrideInr: null,
            expiresAt: null,
            note: "Not compatible with active workspace modules",
            updatedBy,
            updatedAt: new Date(),
          });
        }
        continue;
      }

      if (selectedSet.has(feat.key) && !excludedSet.has(feat.key)) {
        const isBundled = bundledSet.has(feat.key);
        featureMap.set(feat.key, {
          enabled: true,
          source: isBundled
            ? "plan"
            : prevObj?.source && prevObj.source !== "plan" && prevObj.source !== "manual"
              ? prevObj.source
              : feat.defaultAddonPriceInr > 0
                ? "addon"
                : "promo",
          priceOverrideInr: isBundled
            ? 0
            : typeof prevObj?.priceOverrideInr === "number"
              ? prevObj.priceOverrideInr
              : feat.defaultAddonPriceInr ?? 0,
          expiresAt: nextExpiresAt,
          note: isBundled
            ? `Included in ${planName} plan`
            : prevObj?.note || `Renewed with ${planName}`,
          updatedBy,
          updatedAt: new Date(),
        });
      } else if (bundledSet.has(feat.key) || (prevObj && prevObj.enabled)) {
        featureMap.set(feat.key, {
          enabled: false,
          source: "manual",
          priceOverrideInr: null,
          expiresAt: null,
          note: bundledSet.has(feat.key)
            ? "Excluded during recharge"
            : "Disabled during recharge",
          updatedBy,
          updatedAt: new Date(),
        });
      }
    }

    if (tenant.features instanceof Map) {
      for (const [k, v] of featureMap.entries()) {
        tenant.features.set(k, v);
      }
    } else {
      tenant.features = Object.fromEntries(featureMap.entries()) as any;
    }
    tenant.markModified("features");
  } else {
    const allFeatures = await FeatureCatalog.find()
      .select("key supportedModules")
      .lean();
    const featureByKey = new Map(allFeatures.map((f) => [f.key, f]));
    const featureEntries =
      tenant.features instanceof Map
        ? Array.from(tenant.features.entries())
        : Object.entries(tenant.features as Record<string, any>);
    for (const [fKey, fVal] of featureEntries) {
      if (fVal && fVal.enabled) {
        const featMeta = featureByKey.get(fKey) || { key: fKey };
        const compatible = isFeatureCompatibleWithModules(featMeta, tenant.enabledModules);
        const updatedEntry = compatible
          ? {
              ...(typeof fVal.toObject === "function" ? fVal.toObject() : fVal),
              expiresAt: nextExpiresAt,
            }
          : {
              ...(typeof fVal.toObject === "function" ? fVal.toObject() : fVal),
              enabled: false,
              source: "manual",
              expiresAt: null,
              note: "Not compatible with active workspace modules",
            };
        if (tenant.features instanceof Map) {
          tenant.features.set(fKey, updatedEntry);
        } else {
          (tenant.features as Record<string, any>)[fKey] = updatedEntry;
        }
      }
    }
    tenant.markModified("features");
  }

  const snapshotAddonKeys: string[] = [];
  const finalEntries =
    tenant.features instanceof Map
      ? Array.from(tenant.features.entries())
      : Object.entries((tenant.features || {}) as Record<string, { enabled?: boolean }>);
  for (const [fKey, fVal] of finalEntries) {
    if (fVal && fVal.enabled) {
      snapshotAddonKeys.push(fKey);
    }
  }

  return { snapshotAddonKeys };
}

/**
 * Promotes `tenant.pendingPlan` into the live plan once `pendingPlan.startsAt <= nowMs`.
 * Persists the updated tenant document and pushes a real-time feature refresh event.
 */
export async function activatePendingPlanIfDue(
  tenant: ITenant,
  nowMs: number = Date.now(),
): Promise<boolean> {
  if (!isPendingPlanDue(tenant.pendingPlan, nowMs) || !tenant.pendingPlan) {
    return false;
  }

  const pending = tenant.pendingPlan;
  const planDoc = await PlanCatalog.findOne({ key: pending.planKey }).lean();

  tenant.planType = pending.planType;
  tenant.planKey = pending.planKey;
  tenant.planExpiresAt = new Date(pending.expiresAt);
  tenant.status = pending.planType === "trial" ? "trial" : "active";
  tenant.suspendedReason = null;
  tenant.expiryNotificationStages = [];

  await applyPlanEntitlementsToTenant({
    tenant,
    planName: planDoc?.name || pending.planName || pending.planKey,
    bundledFeatures: planDoc?.bundledFeatures || [],
    nextExpiresAt: tenant.planExpiresAt,
    selectedAddonKeys: pending.selectedAddonKeys ?? null,
    excludedAddonKeys: pending.excludedAddonKeys ?? null,
    updatedBy: pending.scheduledBy || "system_schedule",
  });

  tenant.pendingPlan = null;
  await tenant.save();

  try {
    const { triggerTenantEvent } = await import("@/lib/realtime/pusher-server");
    await triggerTenantEvent({
      tenantId: tenant._id.toString(),
      event: "features_updated",
      data: { planKey: tenant.planKey },
    });
  } catch {}

  return true;
}

/**
 * Batch-promotes any tenants with due `pendingPlan` records before read queries
 * serialize stale trial/prior-plan badges.
 */
export async function syncDuePendingPlansForIds(
  tenantIds: Array<string | { toString(): string }>,
  nowMs: number = Date.now(),
): Promise<void> {
  if (tenantIds.length === 0) return;
  const stringIds = tenantIds.map((id) => id.toString());
  const dueTenants = await Tenant.find({
    _id: { $in: stringIds },
    "pendingPlan.startsAt": { $lte: new Date(nowMs) },
  });
  for (const tenant of dueTenants) {
    await activatePendingPlanIfDue(tenant as ITenant, nowMs);
  }
}
