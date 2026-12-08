import mongoose, { Document, Model, Schema, Types } from "mongoose";

export interface IProduct extends Document {
  tenantId: Types.ObjectId;
  name: string;
  category: string;
  unit: "pieces";
  purchaseCost: number;
  expectedSellPrice: number;
  stock: number;
  inUseUnitsCount: number;
  sellStock: number;
  useStock: number;
  defectiveStock: number;
  lowStockThreshold: number;
  barcode?: string;
  hsnCode?: string;
  description?: string;
  expiryDate?: Date | null;
  expiryNotifiedAt?: Date | null;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const ProductSchema = new Schema<IProduct>(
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
      required: [true, "Product name is required"],
      trim: true,
    },
    category: {
      type: String,
      trim: true,
      default: "General",
      index: true,
    },
    unit: {
      type: String,
      enum: ["pieces"],
      default: "pieces",
      required: true,
    },
    purchaseCost: {
      type: Number,
      required: [true, "Purchase cost is required"],
      min: [0, "Purchase cost cannot be negative"],
      default: 0,
    },
    expectedSellPrice: {
      type: Number,
      required: [true, "Expected retail sell price is required"],
      min: [0, "Sell price cannot be negative"],
      default: 0,
    },
    stock: {
      type: Number,
      required: true,
      default: 0,
      min: [0, "Stock cannot be negative"],
      validate: {
        validator: Number.isInteger,
        message: "Stock must be an integer piece quantity",
      },
    },
    inUseUnitsCount: {
      type: Number,
      required: true,
      min: [0, "In-use units count cannot be negative"],
      default: 0,
      validate: {
        validator: Number.isInteger,
        message: "In-use units count must be an integer",
      },
    },
    defectiveStock: {
      type: Number,
      required: true,
      min: [0, "Defective stock cannot be negative"],
      default: 0,
      validate: {
        validator: Number.isInteger,
        message: "Defective stock must be an integer piece quantity",
      },
    },
    lowStockThreshold: {
      type: Number,
      min: 0,
      default: 0,
    },
    barcode: {
      type: String,
      trim: true,
      index: true,
      sparse: true,
    },
    hsnCode: {
      type: String,
      trim: true,
      uppercase: true,
    },
    description: {
      type: String,
      trim: true,
    },
    expiryDate: {
      type: Date,
      default: null,
      index: true,
    },
    expiryNotifiedAt: {
      type: Date,
      default: null,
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

// Virtual accessors for unified inventory backwards compatibility
ProductSchema.virtual("sellStock")
  .get(function (this: IProduct) {
    return this.stock ?? 0;
  })
  .set(function (this: IProduct, v: number) {
    this.stock = v;
  });

ProductSchema.virtual("useStock")
  .get(function (this: IProduct) {
    return this.inUseUnitsCount ?? 0;
  })
  .set(function (this: IProduct, v: number) {
    this.inUseUnitsCount = v;
  });

// Compound tenant indexes
ProductSchema.index(
  { tenantId: 1, name: 1 },
  {
    unique: true,
    partialFilterExpression: { isActive: true },
    collation: { locale: "en", strength: 2 },
  }
);
ProductSchema.index({ tenantId: 1, category: 1 });
ProductSchema.index({ tenantId: 1, isActive: 1, category: 1 });
ProductSchema.index({ tenantId: 1, isActive: 1, name: 1 });
ProductSchema.index({ tenantId: 1, isActive: 1, stock: 1 });
ProductSchema.index({ tenantId: 1, isActive: 1, expiryDate: 1 });
ProductSchema.index({ tenantId: 1, createdAt: 1 });

export const Product: Model<IProduct> =
  mongoose.models.Product || mongoose.model<IProduct>("Product", ProductSchema);

export default Product;
