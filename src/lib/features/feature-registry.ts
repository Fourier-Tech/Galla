import { PlanCatalog } from "@/lib/db/models/plan-catalog.model";
import { FeatureCatalog } from "@/lib/db/models/feature-catalog.model";

export const WHATSAPP_OFFERS_FEATURE_KEY = "whatsapp_offers";
export const DIGITAL_BILLS_REVIEWS_FEATURE_KEY = "digital_bills_reviews";
export const TELEGRAM_BOT_FEATURE_KEY = "telegram_bot";
export const ACADEMY_STANDALONE_PLAN_KEY = "academy_only";
export const SHOP_ACADEMY_PLAN_KEY = "shop_academy";

export const CATALOG_SYNC_MIGRATION_ID = "catalog_sync_2026_12_26_v1";

interface CatalogFeatureSpec {
  key: string;
  name: string;
  description: string;
  category: string;
  accessType: "free" | "paid_addon";
  defaultAddonPriceInr: number;
  billingCycle: "monthly" | "yearly" | "one_time" | "included";
  rolloutStage: "disabled" | "beta" | "live";
  supportedModules: { shop: boolean; academy: boolean };
  sortOrder: number;
}

interface CatalogPlanSpec {
  key: string;
  name: string;
  matchNames: string[];
  description: string;
  tenantPlanType: "trial" | "active";
  durationDays: number;
  defaultPriceInr: number;
  bundledFeatures: string[];
  enabledModules: { shop: boolean; academy: boolean };
  sortOrder: number;
  isActive: boolean;
}

const SYNCED_FEATURES: CatalogFeatureSpec[] = [
  {
    key: WHATSAPP_OFFERS_FEATURE_KEY,
    name: "WhatsApp Offer Broadcasts",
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
  {
    key: DIGITAL_BILLS_REVIEWS_FEATURE_KEY,
    name: "Digital Client Bills & Google Reviews",
    description:
      "Shop-only: live tokenized customer receipts via WhatsApp across all order stages alongside completed-order Google Review requests.",
    category: "automation",
    accessType: "paid_addon",
    defaultAddonPriceInr: 1000,
    billingCycle: "yearly",
    rolloutStage: "live",
    supportedModules: { shop: true, academy: false },
    sortOrder: 20,
  },
  {
    key: TELEGRAM_BOT_FEATURE_KEY,
    name: "Telegram Owner Assistant",
    description:
      "AI-powered Telegram assistant for Salon & Academy owners: live counter, inventory, advance orders, dues, customers, and voice-note queries.",
    category: "automation",
    accessType: "paid_addon",
    defaultAddonPriceInr: 2000,
    billingCycle: "yearly",
    rolloutStage: "live",
    supportedModules: { shop: true, academy: true },
    sortOrder: 30,
  },
];

const SYNCED_PLANS: CatalogPlanSpec[] = [
  {
    key: "trial",
    name: "Trial - Salon",
    matchNames: ["Trial - Salon", "Trial"],
    description: "",
    tenantPlanType: "trial",
    durationDays: 30,
    defaultPriceInr: 0,
    bundledFeatures: [WHATSAPP_OFFERS_FEATURE_KEY, DIGITAL_BILLS_REVIEWS_FEATURE_KEY],
    enabledModules: { shop: true, academy: false },
    sortOrder: 1,
    isActive: true,
  },
  {
    key: "trial_academy",
    name: "Trial - Academy",
    matchNames: ["Trial - Academy"],
    description: "",
    tenantPlanType: "trial",
    durationDays: 30,
    defaultPriceInr: 0,
    bundledFeatures: [WHATSAPP_OFFERS_FEATURE_KEY],
    enabledModules: { shop: false, academy: true },
    sortOrder: 2,
    isActive: true,
  },
  {
    key: "trial_salon_academy",
    name: "Trial - (Salon + Academy)",
    matchNames: ["Trial - (Salon + Academy)", "Trial - (Salon + Academy"],
    description: "",
    tenantPlanType: "trial",
    durationDays: 30,
    defaultPriceInr: 0,
    bundledFeatures: [WHATSAPP_OFFERS_FEATURE_KEY, DIGITAL_BILLS_REVIEWS_FEATURE_KEY],
    enabledModules: { shop: true, academy: true },
    sortOrder: 3,
    isActive: true,
  },
  {
    key: "active",
    name: "Base Plan - Salon",
    matchNames: ["Base Plan - Salon", "Paid Plan"],
    description: "",
    tenantPlanType: "active",
    durationDays: 365,
    defaultPriceInr: 7000,
    bundledFeatures: [],
    enabledModules: { shop: true, academy: false },
    sortOrder: 10,
    isActive: true,
  },
  {
    key: ACADEMY_STANDALONE_PLAN_KEY,
    name: "Base Plan - Academy",
    matchNames: ["Base Plan - Academy", "Academy Standalone"],
    description: "",
    tenantPlanType: "active",
    durationDays: 365,
    defaultPriceInr: 4000,
    bundledFeatures: [],
    enabledModules: { shop: false, academy: true },
    sortOrder: 20,
    isActive: true,
  },
  {
    key: SHOP_ACADEMY_PLAN_KEY,
    name: "Mix Base Plan - (Salon + Academy)",
    matchNames: [
      "Mix Base Plan - (Salon + Academy)",
      "Mix Base Plan - (Salon + Academy",
      "Shop + Academy Bundle",
    ],
    description: "",
    tenantPlanType: "active",
    durationDays: 365,
    defaultPriceInr: 10000,
    bundledFeatures: [],
    enabledModules: { shop: true, academy: true },
    sortOrder: 30,
    isActive: true,
  },
  {
    key: "all_addons",
    name: "Master Plan - Salon",
    matchNames: ["Master Plan - Salon"],
    description: "",
    tenantPlanType: "active",
    durationDays: 365,
    defaultPriceInr: 10000,
    bundledFeatures: [
      WHATSAPP_OFFERS_FEATURE_KEY,
      DIGITAL_BILLS_REVIEWS_FEATURE_KEY,
      TELEGRAM_BOT_FEATURE_KEY,
    ],
    enabledModules: { shop: true, academy: false },
    sortOrder: 40,
    isActive: true,
  },
  {
    key: "master_plan_academy",
    name: "Master Plan - Academy",
    matchNames: ["Master Plan - Academy"],
    description: "",
    tenantPlanType: "active",
    durationDays: 365,
    defaultPriceInr: 6000,
    bundledFeatures: [WHATSAPP_OFFERS_FEATURE_KEY, TELEGRAM_BOT_FEATURE_KEY],
    enabledModules: { shop: false, academy: true },
    sortOrder: 50,
    isActive: true,
  },
  {
    key: "mix_master_plan_salon_academy",
    name: "Mix Master Plan - (Salon + Academy)",
    matchNames: [
      "Mix Master Plan - (Salon + Academy)",
      "Mix Master Plan - (Salon + Academy",
    ],
    description: "",
    tenantPlanType: "active",
    durationDays: 365,
    defaultPriceInr: 13000,
    bundledFeatures: [
      WHATSAPP_OFFERS_FEATURE_KEY,
      DIGITAL_BILLS_REVIEWS_FEATURE_KEY,
      TELEGRAM_BOT_FEATURE_KEY,
    ],
    enabledModules: { shop: true, academy: true },
    sortOrder: 60,
    isActive: true,
  },
];

/**
 * One-time idempotent migration syncing the Production (main) DB catalog with
 * the dummy catalog's plans, add-ons, and pricing without overwriting future HQ edits.
 */
async function applyCatalogSnapshotOnce(): Promise<void> {
  const migrationCol = FeatureCatalog.db.collection<{
    _id: string;
    appliedAt: Date;
  }>("_migrations");

  const alreadyApplied = await migrationCol.findOne({
    _id: CATALOG_SYNC_MIGRATION_ID,
  });
  if (alreadyApplied) return;

  try {
    await migrationCol.insertOne({
      _id: CATALOG_SYNC_MIGRATION_ID,
      appliedAt: new Date(),
    });
  } catch (err: unknown) {
    const code = (err as { code?: number } | null)?.code;
    if (code === 11000) return; // Concurrent cold start already claimed the migration
    throw err;
  }

  try {
    for (const feat of SYNCED_FEATURES) {
      await FeatureCatalog.updateOne(
        { key: feat.key },
        {
          $set: {
            name: feat.name,
            category: feat.category,
            accessType: feat.accessType,
            defaultAddonPriceInr: feat.defaultAddonPriceInr,
            billingCycle: feat.billingCycle,
            rolloutStage: feat.rolloutStage,
            supportedModules: feat.supportedModules,
            sortOrder: feat.sortOrder,
          },
          $setOnInsert: {
            key: feat.key,
            description: feat.description,
          },
        },
        { upsert: true },
      );
    }

    for (const plan of SYNCED_PLANS) {
      const existing =
        (await PlanCatalog.findOne({ key: plan.key }).select("_id").lean()) ||
        (await PlanCatalog.findOne({ name: { $in: plan.matchNames } })
          .select("_id")
          .lean());

      if (existing) {
        await PlanCatalog.updateOne(
          { _id: existing._id },
          {
            $set: {
              name: plan.name,
              tenantPlanType: plan.tenantPlanType,
              durationDays: plan.durationDays,
              defaultPriceInr: plan.defaultPriceInr,
              bundledFeatures: plan.bundledFeatures,
              enabledModules: plan.enabledModules,
              sortOrder: plan.sortOrder,
              isActive: plan.isActive,
            },
          },
        );
      } else {
        await PlanCatalog.create({
          key: plan.key,
          name: plan.name,
          description: plan.description,
          tenantPlanType: plan.tenantPlanType,
          durationDays: plan.durationDays,
          defaultPriceInr: plan.defaultPriceInr,
          bundledFeatures: plan.bundledFeatures,
          enabledModules: plan.enabledModules,
          sortOrder: plan.sortOrder,
          isActive: plan.isActive,
        });
      }
    }
  } catch (err) {
    await migrationCol
      .deleteOne({ _id: CATALOG_SYNC_MIGRATION_ID })
      .catch(() => {});
    throw err;
  }
}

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
        await applyCatalogSnapshotOnce();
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
