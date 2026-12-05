import mongoose, { Document, Model, Schema, Types } from "mongoose";

export interface IProductUnit extends Document {
  tenantId: Types.ObjectId;
  productId: Types.ObjectId;
  unitNumber: number;
  status: "open" | "closed" | "defective";
  openedAt: Date;
  closedAt?: Date;
  purchaseCost: number;
  customerCount: number;
  attributedRevenue: number;
  attributedOneTimeCost: number;
  hasCompleteHistory: boolean;
  notes?: string;
  createdAt: Date;
  updatedAt: Date;
}

const ProductUnitSchema = new Schema<IProductUnit>(
  {
    tenantId: {
      type: Schema.Types.ObjectId,
      ref: "Tenant",
      required: true,
      index: true,
      immutable: true,
    },
    productId: {
      type: Schema.Types.ObjectId,
      ref: "Product",
      required: true,
      index: true,
    },
    unitNumber: {
      type: Number,
      required: true,
    },
    status: {
      type: String,
      enum: ["open", "closed", "defective"],
      default: "open",
      index: true,
    },
    openedAt: {
      type: Date,
      default: Date.now,
      required: true,
    },
    closedAt: {
      type: Date,
    },
    purchaseCost: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
    },
    customerCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    attributedRevenue: {
      type: Number,
      default: 0,
      min: 0,
    },
    attributedOneTimeCost: {
      type: Number,
      default: 0,
      min: 0,
    },
    hasCompleteHistory: {
      type: Boolean,
      default: true,
      index: true,
    },
    notes: {
      type: String,
      trim: true,
    },
  },
  {
    timestamps: true,
  }
);

ProductUnitSchema.index(
  { tenantId: 1, productId: 1, unitNumber: 1 },
  { unique: true }
);
ProductUnitSchema.index({ tenantId: 1, productId: 1, status: 1 });
ProductUnitSchema.index({ tenantId: 1, productId: 1, status: 1, closedAt: -1 });
ProductUnitSchema.index({ tenantId: 1, productId: 1, closedAt: -1 });
ProductUnitSchema.index({ tenantId: 1, status: 1, unitNumber: 1 });

export const ProductUnit: Model<IProductUnit> =
  mongoose.models.ProductUnit ||
  mongoose.model<IProductUnit>("ProductUnit", ProductUnitSchema);

export default ProductUnit;
