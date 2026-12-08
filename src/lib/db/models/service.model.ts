import mongoose, { Document, Model, Schema, Types } from "mongoose";

export interface IServiceProductItem {
  productId: Types.ObjectId;
  name: string;
  quantity: number;
  unitCost?: number;
  usageType?: "one_time" | "partial";
}

export interface IService extends Document {
  tenantId: Types.ObjectId;
  name: string;
  category: string;
  price: number;
  description?: string;
  products?: IServiceProductItem[];
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const ServiceProductItemSchema = new Schema<IServiceProductItem>(
  {
    productId: {
      type: Schema.Types.ObjectId,
      ref: "Product",
      required: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    quantity: {
      type: Number,
      required: true,
      min: 1,
      default: 1,
      validate: {
        validator: Number.isInteger,
        message: "Product quantity must be an integer",
      },
    },
    unitCost: {
      type: Number,
      min: 0,
      default: 0,
    },
    usageType: {
      type: String,
      enum: ["one_time", "partial"],
      default: "one_time",
    },
  },
  { _id: false }
);

const ServiceSchema = new Schema<IService>(
  {
    tenantId: {
      type: Schema.Types.ObjectId,
      ref: "Tenant",
      required: [true, "Tenant ID is strictly required"],
      index: true,
      immutable: true,
    },
    name: {
      type: String,
      required: [true, "Service name is required"],
      trim: true,
    },
    category: {
      type: String,
      trim: true,
      default: "General",
      index: true,
    },
    price: {
      type: Number,
      required: [true, "Service price is required"],
      min: [0, "Service price cannot be negative"],
      default: 0,
    },
    description: {
      type: String,
      trim: true,
    },
    products: {
      type: [ServiceProductItemSchema],
      default: [],
    },
    isActive: {
      type: Boolean,
      default: true,
      index: true,
    },
  },
  {
    timestamps: true,
  }
);

ServiceSchema.index({ tenantId: 1, name: 1 });
ServiceSchema.index({ tenantId: 1, category: 1 });
ServiceSchema.index({ tenantId: 1, category: 1, name: 1 });
ServiceSchema.index({ tenantId: 1, isActive: 1 });

if (process.env.NODE_ENV !== "production") {
  delete mongoose.models.Service;
}

export const Service: Model<IService> =
  mongoose.models.Service || mongoose.model<IService>("Service", ServiceSchema);

export default Service;
