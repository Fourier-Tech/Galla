import mongoose, { Document, Model, Schema } from "mongoose";

export type AdminAuditAction =
  | "impersonate_salon"
  | "provision_salon"
  | "update_plan"
  | "recharge_salon"
  | "referral_reward"
  | "refund_salon"
  | "toggle_feature"
  | "update_catalog"
  | "suspend_salon"
  | "reactivate_salon"
  | "reset_tenant_credentials"
  | "unlock_rate_limit"
  | "update_whatsapp_config"
  | "update_telegram_ai_config"
  | "hard_delete_salon"
  | "change_hq_password"
  | "reset_hq_password"
  | "update_legal_settings"
  | "generate_legal_document";

export interface IAdminAuditLog extends Document {
  adminId?: mongoose.Types.ObjectId | null;
  adminEmail: string;
  action: AdminAuditAction;
  tenantId?: mongoose.Types.ObjectId | null;
  tenantName?: string | null;
  tenantCode?: string | null;
  reason?: string | null;
  ipAddress?: string | null;
  metadata?: Record<string, unknown> | null;
  createdAt: Date;
}

const AdminAuditLogSchema = new Schema<IAdminAuditLog>(
  {
    adminId: {
      type: Schema.Types.ObjectId,
      ref: "SuperAdmin",
      default: null,
    },
    adminEmail: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
    },
    action: {
      type: String,
      enum: [
        "impersonate_salon",
        "provision_salon",
        "update_plan",
        "recharge_salon",
        "referral_reward",
        "refund_salon",
        "toggle_feature",
        "update_catalog",
        "suspend_salon",
        "reactivate_salon",
        "reset_tenant_credentials",
        "unlock_rate_limit",
        "update_whatsapp_config",
        "update_telegram_ai_config",
        "hard_delete_salon",
        "change_hq_password",
        "reset_hq_password",
        "update_legal_settings",
        "generate_legal_document",
      ],
      required: true,
      index: true,
    },
    tenantId: {
      type: Schema.Types.ObjectId,
      ref: "Tenant",
      default: null,
      index: true,
    },
    tenantName: {
      type: String,
      default: null,
      trim: true,
    },
    tenantCode: {
      type: String,
      default: null,
      trim: true,
    },
    reason: {
      type: String,
      default: null,
      trim: true,
      maxlength: 500,
    },
    ipAddress: {
      type: String,
      default: null,
      trim: true,
    },
    metadata: {
      type: Schema.Types.Mixed,
      default: null,
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
  },
);

AdminAuditLogSchema.index({ createdAt: -1 });
AdminAuditLogSchema.index({ tenantId: 1, createdAt: -1 });

export const AdminAuditLog: Model<IAdminAuditLog> =
  mongoose.models.AdminAuditLog ||
  mongoose.model<IAdminAuditLog>("AdminAuditLog", AdminAuditLogSchema);
