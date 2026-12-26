import mongoose, { Document, Model, Schema } from "mongoose";
import { formatPhoneNumber } from "@/lib/utils";

export interface ITenantSettings {
  allowBackorders: boolean;
  lowStockNotification: boolean;
  currency: string;
}

export interface ITenantFeatureEntitlement {
  enabled: boolean;
  source?: "plan" | "addon" | "promo" | "manual";
  priceOverrideInr?: number | null;
  expiresAt?: Date | null;
  note?: string | null;
  updatedBy?: string | null;
  updatedAt?: Date | null;
}

export interface ITenantWhatsappConfig {
  enabled: boolean;
  wabaId?: string | null;
  phoneNumberId?: string | null;
  displayPhoneNumber?: string | null;
  encryptedAccessToken?: string | null;
  textTemplateName?: string | null;
  imageTemplateName?: string | null;
  festivalTextTemplateName?: string | null;
  festivalImageTemplateName?: string | null;
  academyRescheduleTemplateName?: string | null;
  academyHolidayTemplateName?: string | null;
  templateLanguage?: string | null;
  connectedAt?: Date | null;
}

export interface ITenantPendingPlan {
  planType: "trial" | "active";
  planKey: string;
  planName?: string | null;
  startsAt: Date;
  expiresAt: Date;
  selectedAddonKeys?: string[] | null;
  excludedAddonKeys?: string[] | null;
  eventId?: mongoose.Types.ObjectId | null;
  scheduledBy?: string | null;
  scheduledAt?: Date | null;
}

export interface ITenantModuleAccess {
  shop: boolean;
  academy: boolean;
}

export interface ITenantTelegramTurn {
  role: "user" | "assistant";
  content: string;
  at: Date;
}

export type TelegramAiProvider =
  | "groq"
  | "gemini"
  | "cerebras"
  | "mistral"
  | "openrouter";

export type TelegramAiMode = "trial_pool" | "client_byok";

export type TelegramApiSlotStatus =
  | "untested"
  | "ok"
  | "rate_limited"
  | "invalid";

export interface ITenantTelegramApiSlot {
  slotId: string;
  provider: TelegramAiProvider;
  label?: string | null;
  model?: string | null;
  apiKeyEncrypted?: string | null;
  keyPreview?: string | null;
  lastStatus?: TelegramApiSlotStatus;
  lastError?: string | null;
  lastCheckedAt?: Date | null;
}

export interface ITenantTelegramBot {
  chatId?: string | null;
  username?: string | null;
  linkedAt?: Date | null;
  linkTokenHash?: string | null;
  linkTokenExpiresAt?: Date | null;
  aiMode?: TelegramAiMode;
  aiDailyLimit?: number | null;
  apiSlots?: ITenantTelegramApiSlot[];
  recentTurns?: ITenantTelegramTurn[];
}

export function resolveTenantModules(
  tenant?: { enabledModules?: Partial<ITenantModuleAccess> | null } | null,
): ITenantModuleAccess {
  const shop = tenant?.enabledModules?.shop !== false;
  const academy = Boolean(tenant?.enabledModules?.academy);
  if (!shop && !academy) {
    return { shop: true, academy: false };
  }
  return { shop, academy };
}

export interface ITenant extends Document {
  tenantCode?: string;
  name: string;
  slug: string;
  status: "active" | "suspended" | "trial";
  planType: "trial" | "active";
  planKey?: string | null;
  planExpiresAt?: Date | null;
  pendingPlan?: ITenantPendingPlan | null;
  enabledModules?: ITenantModuleAccess;
  masterAgreementRef?: string | null;
  masterAgreementEffectiveDate?: Date | null;
  expiryNotificationStages?: string[];
  suspendedReason?: string | null;
  features?: Map<string, ITenantFeatureEntitlement> | Record<string, ITenantFeatureEntitlement>;
  ownerPinHash?: string | null;
  staffPinHash?: string | null;
  phone?: string | null;
  address?: string | null;
  gstin?: string | null;
  stateCode?: string | null;
  profileImageUrl?: string | null;
  profileImagePublicId?: string | null;
  googleReviewUrl?: string | null;
  referredByTenantId?: mongoose.Types.ObjectId | null;
  referralRewardGranted?: boolean;
  referralRewardCount?: number;
  staffNames?: string[];
  whatsappConfig?: ITenantWhatsappConfig;
  telegramBot?: ITenantTelegramBot;
  settings: ITenantSettings;
  createdAt: Date;
  updatedAt: Date;
}

const TenantSchema = new Schema<ITenant>(
  {
    tenantCode: {
      type: String,
      unique: true,
      sparse: true,
      immutable: true,
      trim: true,
    },
    name: {
      type: String,
      required: [true, "Tenant name is required"],
      trim: true,
    },
    slug: {
      type: String,
      required: [true, "Tenant slug is required"],
      unique: true,
      lowercase: true,
      trim: true,
      index: true,
    },
    status: {
      type: String,
      enum: ["active", "suspended", "trial"],
      default: "active",
      index: true,
    },
    planType: {
      type: String,
      enum: ["trial", "active"],
      default: "trial",
      index: true,
    },
    planKey: {
      type: String,
      default: null,
      lowercase: true,
      trim: true,
    },
    planExpiresAt: {
      type: Date,
      default: null,
    },
    pendingPlan: {
      type: new Schema<ITenantPendingPlan>(
        {
          planType: { type: String, enum: ["trial", "active"], required: true },
          planKey: { type: String, required: true, lowercase: true, trim: true },
          planName: { type: String, default: null, trim: true },
          startsAt: { type: Date, required: true },
          expiresAt: { type: Date, required: true },
          selectedAddonKeys: { type: [String], default: undefined },
          excludedAddonKeys: { type: [String], default: undefined },
          eventId: {
            type: Schema.Types.ObjectId,
            ref: "SubscriptionEvent",
            default: null,
          },
          scheduledBy: { type: String, default: null, trim: true },
          scheduledAt: { type: Date, default: null },
        },
        { _id: false },
      ),
      default: null,
    },
    masterAgreementRef: {
      type: String,
      default: null,
      trim: true,
    },
    masterAgreementEffectiveDate: {
      type: Date,
      default: null,
    },
    expiryNotificationStages: {
      type: [String],
      default: [],
    },
    suspendedReason: {
      type: String,
      default: null,
    },
    features: {
      type: Map,
      of: new Schema<ITenantFeatureEntitlement>(
        {
          enabled: { type: Boolean, required: true },
          source: {
            type: String,
            enum: ["plan", "addon", "promo", "manual"],
            default: "addon",
          },
          priceOverrideInr: { type: Number, default: null },
          expiresAt: { type: Date, default: null },
          note: { type: String, default: null, trim: true, maxlength: 300 },
          updatedBy: { type: String, default: null, trim: true },
          updatedAt: { type: Date, default: null },
        },
        { _id: false },
      ),
      default: {},
    },
    ownerPinHash: {
      type: String,
      default: null,
      select: false,
    },
    staffPinHash: {
      type: String,
      default: null,
      select: false,
    },
    phone: {
      type: String,
      trim: true,
      default: null,
      set: (val?: string | null) =>
        val?.trim() ? formatPhoneNumber(val) || val.trim() : null,
    },
    address: {
      type: String,
      trim: true,
      default: null,
    },
    gstin: {
      type: String,
      trim: true,
      uppercase: true,
      default: null,
    },
    stateCode: {
      type: String,
      trim: true,
      default: null,
    },
    profileImageUrl: {
      type: String,
      trim: true,
      default: null,
    },
    profileImagePublicId: {
      type: String,
      trim: true,
      default: null,
    },
    googleReviewUrl: {
      type: String,
      trim: true,
      default: null,
    },
    referredByTenantId: {
      type: Schema.Types.ObjectId,
      ref: "Tenant",
      default: null,
      immutable: true,
      index: true,
    },
    referralRewardGranted: {
      type: Boolean,
      default: false,
    },
    referralRewardCount: {
      type: Number,
      min: 0,
      default: 0,
    },
    staffNames: {
      type: [String],
      default: [],
    },
    whatsappConfig: {
      enabled: {
        type: Boolean,
        default: false,
      },
      wabaId: {
        type: String,
        trim: true,
        default: null,
      },
      phoneNumberId: {
        type: String,
        trim: true,
        default: null,
      },
      displayPhoneNumber: {
        type: String,
        trim: true,
        default: null,
      },
      encryptedAccessToken: {
        type: String,
        default: null,
        select: false,
      },
      textTemplateName: {
        type: String,
        trim: true,
        default: null,
      },
      imageTemplateName: {
        type: String,
        trim: true,
        default: null,
      },
      festivalTextTemplateName: {
        type: String,
        trim: true,
        default: null,
      },
      festivalImageTemplateName: {
        type: String,
        trim: true,
        default: null,
      },
      academyRescheduleTemplateName: {
        type: String,
        trim: true,
        default: null,
      },
      academyHolidayTemplateName: {
        type: String,
        trim: true,
        default: null,
      },
      templateLanguage: {
        type: String,
        trim: true,
        default: "en",
      },
      connectedAt: {
        type: Date,
        default: null,
      },
    },
    settings: {
      allowBackorders: {
        type: Boolean,
        default: true,
      },
      lowStockNotification: {
        type: Boolean,
        default: true,
      },
      currency: {
        type: String,
        default: "INR",
      },
    },
    enabledModules: {
      shop: {
        type: Boolean,
        default: true,
      },
      academy: {
        type: Boolean,
        default: false,
      },
    },
    telegramBot: {
      chatId: {
        type: String,
        trim: true,
        default: null,
        unique: true,
        sparse: true,
      },
      username: {
        type: String,
        trim: true,
        default: null,
      },
      linkedAt: {
        type: Date,
        default: null,
      },
      linkTokenHash: {
        type: String,
        default: null,
        select: false,
        index: true,
        sparse: true,
      },
      linkTokenExpiresAt: {
        type: Date,
        default: null,
        select: false,
      },
      aiMode: {
        type: String,
        enum: ["trial_pool", "client_byok"],
        default: "trial_pool",
      },
      aiDailyLimit: {
        type: Number,
        min: 1,
        max: 500,
        default: null,
      },
      apiSlots: {
        type: [
          new Schema<ITenantTelegramApiSlot>(
            {
              slotId: { type: String, required: true, trim: true },
              provider: {
                type: String,
                enum: ["groq", "gemini", "cerebras", "mistral", "openrouter"],
                required: true,
              },
              label: { type: String, trim: true, default: null },
              model: { type: String, trim: true, default: null },
              apiKeyEncrypted: { type: String, default: null },
              keyPreview: { type: String, trim: true, default: null },
              lastStatus: {
                type: String,
                enum: ["untested", "ok", "rate_limited", "invalid"],
                default: "untested",
              },
              lastError: { type: String, trim: true, default: null },
              lastCheckedAt: { type: Date, default: null },
            },
            { _id: false },
          ),
        ],
        default: [],
        select: false,
      },
      recentTurns: {
        type: [
          new Schema<ITenantTelegramTurn>(
            {
              role: { type: String, enum: ["user", "assistant"], required: true },
              content: { type: String, required: true },
              at: { type: Date, required: true },
            },
            { _id: false },
          ),
        ],
        default: [],
        select: false,
      },
    },
  },
  {
    timestamps: true,
  }
);

TenantSchema.index({ planType: 1, planExpiresAt: 1 });
TenantSchema.index({ planKey: 1 });

if (process.env.NODE_ENV !== "production" && mongoose.models.Tenant) {
  delete (mongoose.models as Record<string, unknown>).Tenant;
}

export const Tenant: Model<ITenant> =
  mongoose.models.Tenant || mongoose.model<ITenant>("Tenant", TenantSchema);

export default Tenant;
