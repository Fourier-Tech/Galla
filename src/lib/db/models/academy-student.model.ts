import mongoose, { Document, Model, Schema, Types } from "mongoose";
import { formatCustomerName, formatPhoneNumber } from "@/lib/utils";

export interface IAcademyStudent extends Document {
  tenantId: Types.ObjectId;
  name: string;
  phone: string;
  email?: string;
  address?: string;
  guardianName?: string;
  guardianPhone?: string;
  notes?: string;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const AcademyStudentSchema = new Schema<IAcademyStudent>(
  {
    tenantId: {
      type: Schema.Types.ObjectId,
      ref: "Tenant",
      required: true,
      index: true,
      immutable: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
      set: (val: string) => (val ? formatCustomerName(val) : val),
    },
    phone: {
      type: String,
      required: true,
      trim: true,
      set: (val: string) => (val ? formatPhoneNumber(val) : val),
    },
    email: {
      type: String,
      trim: true,
      lowercase: true,
    },
    address: {
      type: String,
      trim: true,
    },
    guardianName: {
      type: String,
      trim: true,
    },
    guardianPhone: {
      type: String,
      trim: true,
      set: (val?: string) => (val?.trim() ? formatPhoneNumber(val) || val.trim() : undefined),
    },
    notes: {
      type: String,
      trim: true,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  { timestamps: true },
);

AcademyStudentSchema.index({ tenantId: 1, phone: 1 }, { unique: true });
AcademyStudentSchema.index({ tenantId: 1, name: 1 });

export const AcademyStudent: Model<IAcademyStudent> =
  mongoose.models.AcademyStudent ||
  mongoose.model<IAcademyStudent>("AcademyStudent", AcademyStudentSchema);
