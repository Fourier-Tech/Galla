import { connectToDatabase } from "@/lib/db/mongodb";
import Tenant, {
  type ITenant,
  type ITenantFeatureEntitlement,
} from "@/lib/db/models/tenant.model";
import { PlanCatalog } from "@/lib/db/models/plan-catalog.model";
import { FeatureCatalog } from "@/lib/db/models/feature-catalog.model";
import { ensureCatalogSeeded } from "@/lib/features/feature-registry";

export interface ResolvedTenantFeature {
  key: string;
  enabled: boolean;
  source: "core" | "plan" | "addon" | "promo" | "manual" | "disabled";
  priceOverrideInr: number | null;
  expiresAt: string | null;
  note: string | null;
}

export class FeatureDisabledError extends Error {
  readonly code = "FEATURE_DISABLED";
  readonly status = 403;

  constructor(featureKey: string) {
    super(`Feature "${featureKey}" is not enabled on this salon subscription.`);
    this.name = "FeatureDisabledError";
  }
}

function readFeatureEntry(
  rawFeatures: ITenant["features"] | undefined,
  key: string,
): ITenantFeatureEntitlement | undefined {
  if (!rawFeatures) return undefined;
  const maybeMap = rawFeatures as unknown as { get?: (k: string) => ITenantFeatureEntitlement | undefined };
  if (typeof maybeMap.get === "function") {
    return maybeMap.get(key);
  }
  return (rawFeatures as Record<string, ITenantFeatureEntitlement>)[key];
}

export function isEntitlementActive(
  entry: ITenantFeatureEntitlement | undefined,
  nowMs = Date.now(),
): boolean {
  if (!entry || !entry.enabled) return false;
  if (entry.expiresAt) {
    const expMs = new Date(entry.expiresAt).getTime();
    if (!Number.isNaN(expMs) && expMs <= nowMs) return false;
  }
  return true;
}

/**
 * Resolves effective feature entitlements for a single tenant against PlanCatalog + FeatureCatalog.
 * Precedence:
 *  1. Non-expired explicit tenant override (`tenant.features[key]`)
 *  2. Core feature enabled for all (`accessType === "core_all"` & rolloutStage !== "disabled")
 *  3. Bundled in tenant's active plan (`planCatalog.bundledFeatures`)
 *  4. Default false
 */
export function resolveTenantFeatures(options: {
  tenant: Pick<ITenant, "planType" | "planKey" | "features">;
  catalogFeatures: Array<{
    key: string;
    accessType: string;
    rolloutStage: string;
  }>;
  planBundledKeys?: string[];
  now?: Date;
}): Record<string, ResolvedTenantFeature> {
  const { tenant, catalogFeatures, planBundledKeys = [], now = new Date() } = options;
  const nowMs = now.getTime();
  const bundledSet = new Set(planBundledKeys);
  const result: Record<string, ResolvedTenantFeature> = {};

  for (const feat of catalogFeatures) {
    const override = readFeatureEntry(tenant.features, feat.key);
    const hasExpiredOverride =
      Boolean(override?.enabled && override.expiresAt) &&
      new Date(override!.expiresAt!).getTime() <= nowMs;

    if (override && !hasExpiredOverride) {
      result[feat.key] = {
        key: feat.key,
        enabled: feat.rolloutStage === "disabled" ? false : Boolean(override.enabled),
        source: override.enabled
          ? (override.source as ResolvedTenantFeature["source"]) || "addon"
          : "disabled",
        priceOverrideInr:
          typeof override.priceOverrideInr === "number"
            ? override.priceOverrideInr
            : null,
        expiresAt: override.expiresAt
          ? new Date(override.expiresAt).toISOString()
          : null,
        note: override.note || null,
      };
      continue;
    }

    if (feat.rolloutStage === "disabled") {
      result[feat.key] = {
        key: feat.key,
        enabled: false,
        source: "disabled",
        priceOverrideInr: null,
        expiresAt: null,
        note: null,
      };
      continue;
    }

    if (feat.accessType === "core_all") {
      result[feat.key] = {
        key: feat.key,
        enabled: true,
        source: "core",
        priceOverrideInr: null,
        expiresAt: null,
        note: null,
      };
      continue;
    }

    if (feat.rolloutStage === "live" && bundledSet.has(feat.key)) {
      result[feat.key] = {
        key: feat.key,
        enabled: true,
        source: "plan",
        priceOverrideInr: null,
        expiresAt: null,
        note: null,
      };
      continue;
    }

    result[feat.key] = {
      key: feat.key,
      enabled: false,
      source: "disabled",
      priceOverrideInr: null,
      expiresAt: null,
      note: null,
    };
  }

  return result;
}

export async function getTenantResolvedFeatures(
  tenantId: string,
): Promise<Record<string, ResolvedTenantFeature>> {
  await connectToDatabase();
  await ensureCatalogSeeded();

  const tenant = await Tenant.findById(tenantId)
    .select("planType planKey features")
    .lean();
  if (!tenant) return {};

  const effectivePlanKey =
    tenant.planKey || (tenant.planType === "active" ? "yearly" : tenant.planType);

  const [catalogFeatures, planDoc] = await Promise.all([
    FeatureCatalog.find().sort({ sortOrder: 1 }).lean(),
    PlanCatalog.findOne({ key: effectivePlanKey }).lean(),
  ]);

  return resolveTenantFeatures({
    tenant,
    catalogFeatures,
    planBundledKeys: planDoc?.bundledFeatures ?? [],
  });
}

export async function hasTenantFeature(
  tenantId: string,
  featureKey: string,
): Promise<boolean> {
  const resolved = await getTenantResolvedFeatures(tenantId);
  return Boolean(resolved[featureKey]?.enabled);
}

/**
 * Server-side boundary enforcement for future gated feature endpoints / server actions.
 */
export async function assertTenantFeature(
  tenantId: string,
  featureKey: string,
): Promise<void> {
  const allowed = await hasTenantFeature(tenantId, featureKey);
  if (!allowed) {
    throw new FeatureDisabledError(featureKey);
  }
}
