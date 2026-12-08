import { PlanCatalog } from "@/lib/db/models/plan-catalog.model";

export interface DefaultPlanSeed {
  key: string;
  name: string;
  description: string;
  tenantPlanType: "trial" | "active" | "lifetime";
  durationDays: number | null;
  defaultPriceInr: number;
  bundledFeatures: string[];
  sortOrder: number;
  isActive: boolean;
}

/**
 * Minimal structural plan tiers matching TenantSchema's core planType values.
 * Zero dummy prices or fabricated add-on features are pre-populated;
 * platform admins create and price custom plans and add-ons directly in HQ.
 */
export const DEFAULT_PLANS: DefaultPlanSeed[] = [
  {
    key: "trial",
    name: "Trial",
    description: "Initial trial period",
    tenantPlanType: "trial",
    durationDays: 28,
    defaultPriceInr: 0,
    bundledFeatures: [],
    sortOrder: 1,
    isActive: true,
  },
  {
    key: "active",
    name: "Paid Plan",
    description: "Standard active subscription",
    tenantPlanType: "active",
    durationDays: 365,
    defaultPriceInr: 0,
    bundledFeatures: [],
    sortOrder: 2,
    isActive: true,
  },
  {
    key: "lifetime",
    name: "Lifetime",
    description: "Perpetual access license",
    tenantPlanType: "lifetime",
    durationDays: null,
    defaultPriceInr: 0,
    bundledFeatures: [],
    sortOrder: 3,
    isActive: true,
  },
];

let catalogChecked = false;
let catalogSeedPromise: Promise<void> | null = null;

/**
 * Seeds only the 3 base plan definitions if PlanCatalog is completely empty
 * (fresh database). Never overwrites or re-inserts deleted plans/features.
 */
export async function ensureCatalogSeeded(): Promise<void> {
  if (catalogChecked) return;
  if (!catalogSeedPromise) {
    catalogSeedPromise = (async () => {
      try {
        const existingCount = await PlanCatalog.estimatedDocumentCount();
        if (existingCount === 0) {
          await PlanCatalog.insertMany(DEFAULT_PLANS, { ordered: false }).catch(
            () => {},
          );
        }
        catalogChecked = true;
      } catch (err) {
        console.error("[ensureCatalogSeeded] Failed:", err);
      } finally {
        catalogSeedPromise = null;
      }
    })();
  }
  return catalogSeedPromise;
}
