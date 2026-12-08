import mongoose, { Document, Model, Schema, Types } from "mongoose";
import { formatCustomerName, formatPhoneNumber } from "@/lib/utils";

export interface ICustomerStats {
  totalVisits: number;
  totalSpend: number;
  outstandingBalance: number;
  lastVisitAt?: Date;
}

export interface ICustomer extends Document {
  tenantId: Types.ObjectId;
  name: string;
  phone: string;
  email?: string;
  gender?: "female" | "male" | "other";
  address?: string;
  notes?: string;
  stats: ICustomerStats;
  isFavorite?: boolean;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const CustomerSchema = new Schema<ICustomer>(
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
      required: [true, "Customer name is required"],
      trim: true,
      set: (val: string) => formatCustomerName(val),
    },
    phone: {
      type: String,
      required: [true, "Customer phone number is required"],
      trim: true,
      set: (val: string) => formatPhoneNumber(val) || val?.trim() || "",
    },
    email: {
      type: String,
      trim: true,
      lowercase: true,
    },
    gender: {
      type: String,
      enum: ["female", "male", "other"],
    },
    address: {
      type: String,
      trim: true,
    },
    notes: {
      type: String,
      trim: true,
    },
    stats: {
      totalVisits: {
        type: Number,
        default: 0,
        min: 0,
      },
      totalSpend: {
        type: Number,
        default: 0,
        min: 0,
      },
      outstandingBalance: {
        type: Number,
        default: 0,
      },
      lastVisitAt: {
        type: Date,
      },
    },
    isFavorite: {
      type: Boolean,
      default: false,
      index: true,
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

// Compound tenant index: Phone MUST be unique PER TENANT
CustomerSchema.index({ tenantId: 1, phone: 1 }, { unique: true });
CustomerSchema.index({ tenantId: 1, name: 1 });
CustomerSchema.index({ tenantId: 1, "stats.lastVisitAt": -1 });
CustomerSchema.index({ tenantId: 1, isActive: 1, "stats.lastVisitAt": -1, updatedAt: -1 });
CustomerSchema.index({ tenantId: 1, isActive: 1, "stats.outstandingBalance": 1 });
CustomerSchema.index({ tenantId: 1, isActive: 1, "stats.totalSpend": -1 });
CustomerSchema.index({ tenantId: 1, isActive: 1, "stats.totalVisits": 1, "stats.lastVisitAt": -1 });
CustomerSchema.index({ tenantId: 1, isActive: 1, isFavorite: 1 });

if (process.env.NODE_ENV !== "production" && mongoose.models.Customer) {
  delete (mongoose.models as Record<string, unknown>).Customer;
}

export const Customer: Model<ICustomer> =
  mongoose.models.Customer || mongoose.model<ICustomer>("Customer", CustomerSchema);

export default Customer;
