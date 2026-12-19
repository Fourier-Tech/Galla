import mongoose, { Document, Model, Schema } from "mongoose";

export type FeatureCategory =
  | "operations"
  | "analytics"
  | "automation"
  | "branding"
  | "general";

export type FeatureAccessType = "core_all" | "plan_bundled" | "paid_addon";
export type FeatureBillingCycle = "monthly" | "yearly" | "one_time" | "included";
export type FeatureRolloutStage = "disabled" | "beta" | "live";

export interface IFeatureCatalog extends Document {
  key: string;
  name: string;
  description: string;
  category: FeatureCategory;
  accessType: FeatureAccessType;
  defaultAddonPriceInr: number;
  billingCycle: FeatureBillingCycle;
  rolloutStage: FeatureRolloutStage;
  supportedModules: {
    shop: boolean;
    academy: boolean;
  };
  sortOrder: number;
  createdAt: Date;
  updatedAt: Date;
}

const FeatureCatalogSchema = new Schema<IFeatureCatalog>(
  {
    key: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      match: [/^[a-z][a-z0-9_]{1,48}$/, "Invalid feature key format"],
      index: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    description: {
      type: String,
      default: "",
      trim: true,
    },
    category: {
      type: String,
      enum: ["operations", "analytics", "automation", "branding", "general"],
      default: "general",
    },
    accessType: {
      type: String,
      enum: ["core_all", "plan_bundled", "paid_addon"],
      default: "paid_addon",
    },
    defaultAddonPriceInr: {
      type: Number,
      min: 0,
      default: 0,
    },
    billingCycle: {
      type: String,
      enum: ["monthly", "yearly", "one_time", "included"],
      default: "monthly",
    },
    rolloutStage: {
      type: String,
      enum: ["disabled", "beta", "live"],
      default: "live",
    },
    supportedModules: {
      shop: { type: Boolean, default: true },
      academy: { type: Boolean, default: true },
    },
    sortOrder: {
      type: Number,
      default: 0,
    },
  },
  { timestamps: true },
);

export const FeatureCatalog: Model<IFeatureCatalog> =
  mongoose.models.FeatureCatalog ||
  mongoose.model<IFeatureCatalog>("FeatureCatalog", FeatureCatalogSchema);
