import mongoose, { Document, Model, Schema } from "mongoose";

export interface IImpersonationNonce extends Document {
  jti: string;
  tenantId: mongoose.Types.ObjectId;
  purpose?: "hq_impersonate" | "module_switch";
  switchRole?: "owner" | "staff" | "admin";
  adminId?: mongoose.Types.ObjectId;
  adminEmail?: string;
  reason?: string;
  consumedAt?: Date | null;
  expiresAt: Date;
  createdAt: Date;
}

const ImpersonationNonceSchema = new Schema<IImpersonationNonce>(
  {
    jti: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    tenantId: {
      type: Schema.Types.ObjectId,
      ref: "Tenant",
      required: true,
      index: true,
      immutable: true,
    },
    purpose: {
      type: String,
      enum: ["hq_impersonate", "module_switch"],
      default: "hq_impersonate",
    },
    switchRole: {
      type: String,
      enum: ["owner", "staff", "admin"],
      default: "admin",
    },
    adminId: {
      type: Schema.Types.ObjectId,
      ref: "SuperAdmin",
      required: false,
    },
    adminEmail: {
      type: String,
      required: false,
      lowercase: true,
      trim: true,
    },
    reason: {
      type: String,
      required: false,
      trim: true,
      maxlength: 500,
    },
    consumedAt: {
      type: Date,
      default: null,
    },
    expiresAt: {
      type: Date,
      required: true,
      index: { expireAfterSeconds: 0 },
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
  },
);

export const ImpersonationNonce: Model<IImpersonationNonce> =
  mongoose.models.ImpersonationNonce ||
  mongoose.model<IImpersonationNonce>(
    "ImpersonationNonce",
    ImpersonationNonceSchema,
  );
