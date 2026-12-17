import mongoose, { Document, Model, Schema, Types } from "mongoose";
import {
  ACADEMY_EXPENSE_CATEGORIES,
  type AcademyExpenseCategory,
} from "@/lib/academy/schedule";

export { ACADEMY_EXPENSE_CATEGORIES, type AcademyExpenseCategory };

export interface IAcademyExpense extends Document {
  tenantId: Types.ObjectId;
  category: AcademyExpenseCategory | string;
  amount: number;
  description: string;
  expenseDate: Date;
  tutorId?: Types.ObjectId | null;
  tutorName?: string;
  batchId?: Types.ObjectId | null;
  batchName?: string;
  sourceProductId?: Types.ObjectId | null;
  sourceProductName?: string;
  sourceQuantity?: number;
  sourceUnitCost?: number;
  linkedOrderId?: Types.ObjectId | null;
  linkedOrderNumber?: string;
  paymentMode: "cash" | "upi" | "card" | "bank_transfer" | "internal_transfer";
  recordedBy: "owner" | "staff" | "admin";
  notes?: string;
  isDeleted?: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const AcademyExpenseSchema = new Schema<IAcademyExpense>(
  {
    tenantId: {
      type: Schema.Types.ObjectId,
      ref: "Tenant",
      required: true,
      index: true,
      immutable: true,
    },
    category: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    amount: {
      type: Number,
      required: true,
      min: 0,
    },
    description: {
      type: String,
      required: true,
      trim: true,
    },
    expenseDate: {
      type: Date,
      required: true,
      default: Date.now,
      index: true,
    },
    tutorId: {
      type: Schema.Types.ObjectId,
      ref: "AcademyTutor",
      default: null,
      index: true,
    },
    tutorName: { type: String, trim: true },
    batchId: {
      type: Schema.Types.ObjectId,
      ref: "AcademyBatch",
      default: null,
    },
    batchName: { type: String, trim: true },
    sourceProductId: {
      type: Schema.Types.ObjectId,
      ref: "Product",
      default: null,
    },
    sourceProductName: { type: String, trim: true },
    sourceQuantity: { type: Number, min: 1 },
    sourceUnitCost: { type: Number, min: 0 },
    linkedOrderId: {
      type: Schema.Types.ObjectId,
      ref: "Order",
      default: null,
    },
    linkedOrderNumber: { type: String, trim: true },
    paymentMode: {
      type: String,
      enum: ["cash", "upi", "card", "bank_transfer", "internal_transfer"],
      default: "upi",
    },
    recordedBy: {
      type: String,
      enum: ["owner", "staff", "admin"],
      default: "owner",
    },
    notes: { type: String, trim: true },
    isDeleted: { type: Boolean, default: false, index: true },
  },
  { timestamps: true },
);

AcademyExpenseSchema.index({ tenantId: 1, isDeleted: 1, expenseDate: -1 });

export const AcademyExpense: Model<IAcademyExpense> =
  mongoose.models.AcademyExpense ||
  mongoose.model<IAcademyExpense>("AcademyExpense", AcademyExpenseSchema);
