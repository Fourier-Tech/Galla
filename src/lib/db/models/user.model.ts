import mongoose, { Document, Model, Schema, Types } from "mongoose";

export interface IUser extends Document {
  tenantId: Types.ObjectId;
  ownerEmail: string;
  passwordHash?: string;
  passwordChangedAt?: Date | null;
  ownerPinHash?: string;
  staffPinHash?: string;
  ownerActiveSessionId?: string | null;
  staffActiveSessionId?: string | null;
  academyOwnerActiveSessionId?: string | null;
  academyStaffActiveSessionId?: string | null;
  lastRoleLoginAt?: Date | null;
  resetOtpHash?: string | null;
  resetOtpExpiresAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const UserSchema = new Schema<IUser>(
  {
    tenantId: {
      type: Schema.Types.ObjectId,
      ref: "Tenant",
      required: [true, "Tenant ID is required"],
      unique: true,
      index: true,
      immutable: true,
    },
    ownerEmail: {
      type: String,
      required: [true, "Owner email is required"],
      lowercase: true,
      trim: true,
      unique: true,
      index: true,
    },
    passwordHash: {
      type: String,
      required: false,
    },
    passwordChangedAt: {
      type: Date,
      default: null,
    },
    ownerPinHash: {
      type: String,
      default: null,
    },
    staffPinHash: {
      type: String,
      default: null,
    },
    ownerActiveSessionId: {
      type: String,
      default: null,
    },
    staffActiveSessionId: {
      type: String,
      default: null,
    },
    academyOwnerActiveSessionId: {
      type: String,
      default: null,
    },
    academyStaffActiveSessionId: {
      type: String,
      default: null,
    },
    lastRoleLoginAt: {
      type: Date,
      default: null,
      index: true,
    },
    resetOtpHash: {
      type: String,
      default: null,
    },
    resetOtpExpiresAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

if (process.env.NODE_ENV !== "production" && mongoose.models.User) {
  delete (mongoose.models as Record<string, unknown>).User;
}

export const User: Model<IUser> =
  mongoose.models.User || mongoose.model<IUser>("User", UserSchema);

export default User;
