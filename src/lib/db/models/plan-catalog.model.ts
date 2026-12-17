import mongoose, { Document, Model, Schema } from "mongoose";

export type PlanCatalogKey =
  | "trial"
  | "monthly"
  | "quarterly"
  | "yearly"
  | "active";

export interface IPlanCatalog extends Document {
  key: string;
  name: string;
  description: string;
  tenantPlanType: "trial" | "active";
  durationDays: number | null;
  defaultPriceInr: number;
  bundledFeatures: string[];
  enabledModules: {
    shop: boolean;
    academy: boolean;
  };
  sortOrder: number;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const PlanCatalogSchema = new Schema<IPlanCatalog>(
  {
    key: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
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
    tenantPlanType: {
      type: String,
      enum: ["trial", "active"],
      required: true,
      default: "active",
    },
    durationDays: {
      type: Number,
      default: null,
    },
    defaultPriceInr: {
      type: Number,
      min: 0,
      default: 0,
    },
    bundledFeatures: {
      type: [String],
      default: [],
    },
    enabledModules: {
      shop: { type: Boolean, default: true },
      academy: { type: Boolean, default: false },
    },
    sortOrder: {
      type: Number,
      default: 0,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  { timestamps: true },
);

export const PlanCatalog: Model<IPlanCatalog> =
  mongoose.models.PlanCatalog ||
  mongoose.model<IPlanCatalog>("PlanCatalog", PlanCatalogSchema);
