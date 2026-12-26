import { PlanCatalog } from "@/lib/db/models/plan-catalog.model";
import { FeatureCatalog } from "@/lib/db/models/feature-catalog.model";

export const WHATSAPP_OFFERS_FEATURE_KEY = "whatsapp_offers";
export const DIGITAL_BILLS_REVIEWS_FEATURE_KEY = "digital_bills_reviews";
export const TELEGRAM_BOT_FEATURE_KEY = "telegram_bot";
export const ACADEMY_STANDALONE_PLAN_KEY = "academy_only";
export const SHOP_ACADEMY_PLAN_KEY = "shop_academy";

export interface DefaultPlanSeed {
  key: string;
  name: string;
  description: string;
  tenantPlanType: "trial" | "active";
  durationDays: number | null;
  defaultPriceInr: number;
  bundledFeatures: string[];
  enabledModules?: { shop: boolean; academy: boolean };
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
          PlanCatalog.updateOne(
            { key: ACADEMY_STANDALONE_PLAN_KEY },
            {
              $setOnInsert: {
                key: ACADEMY_STANDALONE_PLAN_KEY,
                name: "Academy Standalone",
                description:
                  "Dedicated Academy management workspace on academy.* (courses, batches, schedules, students & P&L).",
                tenantPlanType: "active",
                durationDays: 365,
                defaultPriceInr: 0,
                bundledFeatures: [],
                enabledModules: { shop: false, academy: true },
                sortOrder: 30,
                isActive: true,
              },
            },
            { upsert: true },
          ).catch(() => {}),
          PlanCatalog.updateOne(
            { key: SHOP_ACADEMY_PLAN_KEY },
            {
              $setOnInsert: {
                key: SHOP_ACADEMY_PLAN_KEY,
                name: "Shop + Academy Bundle",
                description:
                  "Full Salon Shop & Academy suite with 1-click Quick Switch and cross-shop stock transfers.",
                tenantPlanType: "active",
                durationDays: 365,
                defaultPriceInr: 0,
                bundledFeatures: [],
                enabledModules: { shop: true, academy: true },
                sortOrder: 40,
                isActive: true,
              },
            },
            { upsert: true },
          ).catch(() => {}),
          FeatureCatalog.updateOne(
            { key: WHATSAPP_OFFERS_FEATURE_KEY },
            {
              $setOnInsert: {
                key: WHATSAPP_OFFERS_FEATURE_KEY,
                name: "WhatsApp API & Broadcasts",
                description:
                  "Meta WhatsApp Business API broadcasts, festival greetings & Academy student class alerts via client's own WABA (client pays Meta per delivered msg).",
                category: "automation",
                accessType: "paid_addon",
                defaultAddonPriceInr: 1000,
                billingCycle: "yearly",
                rolloutStage: "live",
                supportedModules: { shop: true, academy: true },
                sortOrder: 10,
              },
            },
            { upsert: true },
          ).catch(() => {}),
          FeatureCatalog.updateOne(
            {
              key: WHATSAPP_OFFERS_FEATURE_KEY,
              "supportedModules.academy": { $ne: true },
            },
            { $set: { supportedModules: { shop: true, academy: true } } },
          ).catch(() => {}),
          FeatureCatalog.updateOne(
            { key: DIGITAL_BILLS_REVIEWS_FEATURE_KEY },
            {
              $setOnInsert: {
                key: DIGITAL_BILLS_REVIEWS_FEATURE_KEY,
                name: "Digital Client Bills & Google Reviews",
                description:
                  "Shop-only: live tokenized customer receipts via WhatsApp across all order stages alongside completed-order Google Review requests.",
                category: "automation",
                accessType: "paid_addon",
                defaultAddonPriceInr: 0,
                billingCycle: "yearly",
                rolloutStage: "live",
                supportedModules: { shop: true, academy: false },
                sortOrder: 20,
              },
            },
            { upsert: true },
          ).catch(() => {}),
          FeatureCatalog.updateOne(
            {
              key: DIGITAL_BILLS_REVIEWS_FEATURE_KEY,
              "supportedModules.academy": { $ne: false },
            },
            { $set: { supportedModules: { shop: true, academy: false } } },
          ).catch(() => {}),
          FeatureCatalog.updateOne(
            { key: TELEGRAM_BOT_FEATURE_KEY },
            {
              $setOnInsert: {
                key: TELEGRAM_BOT_FEATURE_KEY,
                name: "Telegram Owner Assistant",
                description:
                  "AI-powered Telegram assistant for Salon & Academy owners: live counter, inventory, advance orders, dues, customers, and voice-note queries.",
                category: "automation",
                accessType: "paid_addon",
                defaultAddonPriceInr: 0,
                billingCycle: "yearly",
                rolloutStage: "live",
                supportedModules: { shop: true, academy: true },
                sortOrder: 30,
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
