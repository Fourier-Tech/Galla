import mongoose, { Document, Model, Schema, Types } from "mongoose";

export interface IAcademyCourse extends Document {
  tenantId: Types.ObjectId;
  name: string;
  category: string;
  description?: string;
  durationValue: number;
  durationUnit: "days" | "weeks" | "months";
  totalSessions?: number;
  courseFee: number;
  defaultTutorId?: Types.ObjectId | null;
  defaultTutorName?: string;
  syllabus?: string;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const AcademyCourseSchema = new Schema<IAcademyCourse>(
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
    category: {
      type: String,
      trim: true,
      default: "Makeup",
      index: true,
    },
    description: {
      type: String,
      trim: true,
    },
    durationValue: {
      type: Number,
      required: true,
      min: 1,
      default: 1,
    },
    durationUnit: {
      type: String,
      enum: ["days", "weeks", "months"],
      default: "months",
    },
    totalSessions: {
      type: Number,
      min: 1,
    },
    courseFee: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
    },
    defaultTutorId: {
      type: Schema.Types.ObjectId,
      ref: "AcademyTutor",
      default: null,
    },
    defaultTutorName: {
      type: String,
      trim: true,
    },
    syllabus: {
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

AcademyCourseSchema.index({ tenantId: 1, isActive: 1, category: 1 });

export const AcademyCourse: Model<IAcademyCourse> =
  mongoose.models.AcademyCourse ||
  mongoose.model<IAcademyCourse>("AcademyCourse", AcademyCourseSchema);
