import mongoose, { Document, Model, Schema, Types } from "mongoose";

export interface IWhatsappFailedRecipient {
  customerId?: string | null;
  phone: string;
  name: string;
  error: string;
}

export interface IWhatsappCampaign extends Document {
  tenantId: Types.ObjectId;
  createdBy: "owner" | "admin";
  campaignType: "offer" | "festival";
  festivalGreeting?: string | null;
  templateType: "text" | "image";
  templateName: string;
  offerText: string;
  imageUrl?: string | null;
  imagePublicId?: string | null;
  targetCount: number;
  sentCount: number;
  failedCount: number;
  attemptedPhones: string[];
  failedRecipients: IWhatsappFailedRecipient[];
  haltReason?: string | null;
  status: "sending" | "completed" | "failed" | "halted";
  createdAt: Date;
  updatedAt: Date;
}

const WhatsappCampaignSchema = new Schema<IWhatsappCampaign>(
  {
    tenantId: {
      type: Schema.Types.ObjectId,
      ref: "Tenant",
      required: [true, "Tenant ID is strictly required"],
      index: true,
      immutable: true,
    },
    createdBy: {
      type: String,
      enum: ["owner", "admin"],
      default: "owner",
    },
    campaignType: {
      type: String,
      enum: ["offer", "festival"],
      default: "offer",
    },
    festivalGreeting: {
      type: String,
      trim: true,
      maxlength: 120,
      default: null,
    },
    templateType: {
      type: String,
      enum: ["text", "image"],
      required: true,
    },
    templateName: {
      type: String,
      required: true,
      trim: true,
    },
    offerText: {
      type: String,
      required: true,
      trim: true,
      maxlength: 1000,
    },
    imageUrl: {
      type: String,
      default: null,
      trim: true,
    },
    imagePublicId: {
      type: String,
      default: null,
      trim: true,
    },
    targetCount: {
      type: Number,
      required: true,
      min: 1,
    },
    sentCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    failedCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    attemptedPhones: {
      type: [String],
      default: [],
      select: false,
    },
    failedRecipients: {
      type: [
        new Schema<IWhatsappFailedRecipient>(
          {
            customerId: { type: String, default: null },
            phone: { type: String, required: true, trim: true },
            name: { type: String, required: true, trim: true },
            error: { type: String, required: true, trim: true },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
    haltReason: {
      type: String,
      default: null,
      trim: true,
    },
    status: {
      type: String,
      enum: ["sending", "completed", "failed", "halted"],
      default: "sending",
      index: true,
    },
  },
  { timestamps: true },
);

WhatsappCampaignSchema.index({ tenantId: 1, createdAt: -1 });

if (process.env.NODE_ENV !== "production" && mongoose.models.WhatsappCampaign) {
  delete (mongoose.models as Record<string, unknown>).WhatsappCampaign;
}

export const WhatsappCampaign: Model<IWhatsappCampaign> =
  mongoose.models.WhatsappCampaign ||
  mongoose.model<IWhatsappCampaign>("WhatsappCampaign", WhatsappCampaignSchema);

export default WhatsappCampaign;
