import { PlanCatalog } from "@/lib/db/models/plan-catalog.model";
import { FeatureCatalog } from "@/lib/db/models/feature-catalog.model";

export const WHATSAPP_OFFERS_FEATURE_KEY = "whatsapp_offers";
export const DIGITAL_BILLS_REVIEWS_FEATURE_KEY = "digital_bills_reviews";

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
 * Seeds base plan tiers if PlanCatalog is completely empty and ensures core
 * add-on catalog definitions (such as ₹1,000/yr WhatsApp Offer Broadcasts) exist once.
 * Never overwrites admin-customized catalog pricing or rollout settings.
 */
export async function ensureCatalogSeeded(): Promise<void> {
  if (catalogChecked) return;
  if (!catalogSeedPromise) {
    catalogSeedPromise = (async () => {
      try {
        const existingCount = await PlanCatalog.estimatedDocumentCount();
        await Promise.all([
          existingCount === 0
            ? PlanCatalog.insertMany(DEFAULT_PLANS, { ordered: false }).catch(
                () => {},
              )
            : Promise.resolve(),
          FeatureCatalog.updateOne(
            { key: WHATSAPP_OFFERS_FEATURE_KEY },
            {
              $setOnInsert: {
                key: WHATSAPP_OFFERS_FEATURE_KEY,
                name: "WhatsApp Offer Broadcasts",
                description:
                  "Owner-only promo & poster broadcasts from Customers tab via each salon's own Meta WhatsApp Business account (client pays Meta per delivered msg).",
                category: "automation",
                accessType: "paid_addon",
                defaultAddonPriceInr: 1000,
                billingCycle: "yearly",
                rolloutStage: "live",
                sortOrder: 10,
              },
            },
            { upsert: true },
          ).catch(() => {}),
          FeatureCatalog.updateOne(
            { key: DIGITAL_BILLS_REVIEWS_FEATURE_KEY },
            {
              $setOnInsert: {
                key: DIGITAL_BILLS_REVIEWS_FEATURE_KEY,
                name: "Digital Client Bills & Google Reviews",
                description:
                  "Live tokenized customer receipts via WhatsApp across all order stages alongside completed-order Google Review requests.",
                category: "automation",
                accessType: "paid_addon",
                defaultAddonPriceInr: 0,
                billingCycle: "yearly",
                rolloutStage: "live",
                sortOrder: 20,
              },
            },
            { upsert: true },
          ).catch(() => {}),
        ]);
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
