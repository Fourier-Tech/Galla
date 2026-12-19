import mongoose, { Document, Model, Schema } from "mongoose";
import type { TransactionDocumentMeta } from "@/lib/subscriptions/recharge-calc";

export type SubscriptionEventAction =
  | "provisioned"
  | "recharged"
  | "upgraded"
  | "renewed"
  | "modified"
  | "addon_enabled"
  | "addon_disabled"
  | "referral_reward"
  | "refunded"
  | "suspended"
  | "reactivated";

export type SubscriptionPaymentMode =
  | "upi"
  | "bank_transfer"
  | "cash"
  | "card"
  | "complimentary";

export interface ISubscriptionEvent extends Document {
  tenantId: mongoose.Types.ObjectId;
  action: SubscriptionEventAction;
  planType: "trial" | "active";
  planKey?: string | null;
  previousPlanType?: "trial" | "active" | null;
  featureKey?: string | null;
  relatedEventId?: mongoose.Types.ObjectId | null;
  refundedAmountInr?: number;
  periodStart: Date;
  periodEnd?: Date | null;
  durationDays?: number | null;
  amountPaid?: number | null;
  paymentMode?: SubscriptionPaymentMode | null;
  paymentNote?: string | null;
  agreementRef?: string | null;
  receiptRef?: string | null;
  addonKeys?: string[];
  documentMeta?: TransactionDocumentMeta | null;
  recordedBy: string;
  createdAt: Date;
}

const SubscriptionEventSchema = new Schema<ISubscriptionEvent>(
  {
    tenantId: {
      type: Schema.Types.ObjectId,
      ref: "Tenant",
      required: true,
      index: true,
      immutable: true,
    },
    action: {
      type: String,
      enum: [
        "provisioned",
        "recharged",
        "upgraded",
        "renewed",
        "modified",
        "addon_enabled",
        "addon_disabled",
        "referral_reward",
        "refunded",
        "suspended",
        "reactivated",
      ],
      required: true,
    },
    planType: {
      type: String,
      enum: ["trial", "active"],
      required: true,
    },
    planKey: {
      type: String,
      default: null,
      trim: true,
    },
    previousPlanType: {
      type: String,
      enum: ["trial", "active"],
      default: null,
    },
    featureKey: {
      type: String,
      default: null,
      trim: true,
    },
    relatedEventId: {
      type: Schema.Types.ObjectId,
      ref: "SubscriptionEvent",
      default: null,
    },
    refundedAmountInr: {
      type: Number,
      min: 0,
      default: 0,
    },
    periodStart: {
      type: Date,
      required: true,
    },
    periodEnd: {
      type: Date,
      default: null,
    },
    durationDays: {
      type: Number,
      default: null,
    },
    amountPaid: {
      type: Number,
      min: 0,
      default: null,
    },
    paymentMode: {
      type: String,
      enum: ["upi", "bank_transfer", "cash", "card", "complimentary"],
      default: null,
    },
    paymentNote: {
      type: String,
      default: null,
      trim: true,
      maxlength: 300,
    },
    agreementRef: {
      type: String,
      default: null,
      trim: true,
    },
    receiptRef: {
      type: String,
      default: null,
      trim: true,
    },
    addonKeys: {
      type: [String],
      default: [],
    },
    documentMeta: {
      type: Schema.Types.Mixed,
      default: null,
    },
    recordedBy: {
      type: String,
      required: true,
      trim: true,
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
  },
);

SubscriptionEventSchema.index({ tenantId: 1, createdAt: -1 });
SubscriptionEventSchema.index({ createdAt: -1 });

export const SubscriptionEvent: Model<ISubscriptionEvent> =
  mongoose.models.SubscriptionEvent ||
  mongoose.model<ISubscriptionEvent>(
    "SubscriptionEvent",
    SubscriptionEventSchema,
  );
