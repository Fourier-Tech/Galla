import mongoose, { Document, Model, Schema, Types } from "mongoose";
import { formatPhoneNumber } from "@/lib/utils";

export type TutorPayType = "salary" | "commission_pct" | "per_student" | "custom";

export interface IAcademyTutor extends Document {
  tenantId: Types.ObjectId;
  name: string;
  phone?: string;
  email?: string;
  specialization?: string;
  payType: TutorPayType;
  payRate: number;
  notes?: string;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const AcademyTutorSchema = new Schema<IAcademyTutor>(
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
    },
    phone: {
      type: String,
      trim: true,
      set: (val?: string) => (val?.trim() ? formatPhoneNumber(val) || val.trim() : undefined),
    },
    email: {
      type: String,
      trim: true,
      lowercase: true,
    },
    specialization: {
      type: String,
      trim: true,
      default: "Beauty & Hair",
    },
    payType: {
      type: String,
      enum: ["salary", "commission_pct", "per_student", "custom"],
      default: "salary",
    },
    payRate: {
      type: Number,
      min: 0,
      default: 0,
    },
    notes: {
      type: String,
      trim: true,
    },
    isActive: {
      type: Boolean,
      default: true,
      index: true,
    },
  },
  { timestamps: true },
);

AcademyTutorSchema.index({ tenantId: 1, isActive: 1, name: 1 });

export const AcademyTutor: Model<IAcademyTutor> =
  mongoose.models.AcademyTutor ||
  mongoose.model<IAcademyTutor>("AcademyTutor", AcademyTutorSchema);
