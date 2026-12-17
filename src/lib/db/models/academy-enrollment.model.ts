import mongoose, { Document, Model, Schema, Types } from "mongoose";

export type EnrollmentStatus = "active" | "completed" | "dropped" | "transferred";

export interface IAcademyFeePayment {
  amount: number;
  mode: "cash" | "upi" | "card";
  type: "admission" | "installment" | "full_payment" | "refund";
  notes?: string;
  recordedAt: Date;
  recordedBy: "owner" | "staff" | "admin";
}

export interface IAcademyEnrollment extends Document {
  tenantId: Types.ObjectId;
  enrollmentNumber: string;
  studentId: Types.ObjectId;
  studentName: string;
  studentPhone: string;
  batchId: Types.ObjectId;
  batchName: string;
  courseId: Types.ObjectId;
  courseName: string;
  agreedFee: number;
  discount: number;
  netFee: number;
  amountPaid: number;
  amountPending: number;
  paymentMode: "cash" | "upi" | "card" | "split";
  payments: IAcademyFeePayment[];
  dueDate?: Date | null;
  status: EnrollmentStatus;
  attendedClasses: number;
  totalClasses: number;
  certificateIssued: boolean;
  notes?: string;
  enrolledAt: Date;
  completedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const AcademyFeePaymentSchema = new Schema<IAcademyFeePayment>(
  {
    amount: { type: Number, required: true },
    mode: { type: String, enum: ["cash", "upi", "card"], required: true },
    type: {
      type: String,
      enum: ["admission", "installment", "full_payment", "refund"],
      default: "installment",
    },
    notes: { type: String, trim: true },
    recordedAt: { type: Date, default: Date.now },
    recordedBy: {
      type: String,
      enum: ["owner", "staff", "admin"],
      default: "staff",
    },
  },
  { _id: false },
);

const AcademyEnrollmentSchema = new Schema<IAcademyEnrollment>(
  {
    tenantId: {
      type: Schema.Types.ObjectId,
      ref: "Tenant",
      required: true,
      index: true,
      immutable: true,
    },
    enrollmentNumber: {
      type: String,
      required: true,
      trim: true,
    },
    studentId: {
      type: Schema.Types.ObjectId,
      ref: "AcademyStudent",
      required: true,
      index: true,
    },
    studentName: { type: String, required: true, trim: true },
    studentPhone: { type: String, required: true, trim: true },
    batchId: {
      type: Schema.Types.ObjectId,
      ref: "AcademyBatch",
      required: true,
      index: true,
    },
    batchName: { type: String, required: true, trim: true },
    courseId: {
      type: Schema.Types.ObjectId,
      ref: "AcademyCourse",
      required: true,
      index: true,
    },
    courseName: { type: String, required: true, trim: true },
    agreedFee: { type: Number, required: true, min: 0 },
    discount: { type: Number, default: 0, min: 0 },
    netFee: { type: Number, required: true, min: 0 },
    amountPaid: { type: Number, default: 0, min: 0 },
    amountPending: { type: Number, default: 0, min: 0 },
    paymentMode: {
      type: String,
      enum: ["cash", "upi", "card", "split"],
      default: "upi",
    },
    payments: { type: [AcademyFeePaymentSchema], default: [] },
    dueDate: { type: Date, default: null },
    status: {
      type: String,
      enum: ["active", "completed", "dropped", "transferred"],
      default: "active",
      index: true,
    },
    attendedClasses: { type: Number, default: 0, min: 0 },
    totalClasses: { type: Number, default: 0, min: 0 },
    certificateIssued: { type: Boolean, default: false },
    notes: { type: String, trim: true },
    enrolledAt: { type: Date, default: Date.now },
    completedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

AcademyEnrollmentSchema.index(
  { tenantId: 1, enrollmentNumber: 1 },
  { unique: true },
);
AcademyEnrollmentSchema.index({ tenantId: 1, studentId: 1, status: 1 });
AcademyEnrollmentSchema.index({ tenantId: 1, batchId: 1, status: 1 });

export const AcademyEnrollment: Model<IAcademyEnrollment> =
  mongoose.models.AcademyEnrollment ||
  mongoose.model<IAcademyEnrollment>("AcademyEnrollment", AcademyEnrollmentSchema);
