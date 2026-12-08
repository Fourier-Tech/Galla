import mongoose, { Document, Model, Schema } from "mongoose";

export interface IProviderLegalSettings extends Document {
  key: string;
  firmName: string;
  legalForm: string;
  udyamNumber: string;
  registeredAddress: string;
  authorisedPartnerName: string;
  grievanceOfficerName: string;
  jurisdictionCity: string;
  contactEmail: string;
  isGstRegistered: boolean;
  gstin: string;
  updatedBy: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const ProviderLegalSettingsSchema = new Schema<IProviderLegalSettings>(
  {
    key: {
      type: String,
      required: true,
      unique: true,
      default: "default",
    },
    firmName: {
      type: String,
      required: true,
      trim: true,
      default: "FourierTech",
    },
    legalForm: {
      type: String,
      required: true,
      trim: true,
      default: "Partnership Firm (MSME Udyam Registered)",
    },
    udyamNumber: {
      type: String,
      required: true,
      trim: true,
      default: "UDYAM-GJ-01-0703853",
    },
    registeredAddress: {
      type: String,
      required: true,
      trim: true,
      default: "[Registered Office Address, Gujarat, India]",
    },
    authorisedPartnerName: {
      type: String,
      required: true,
      trim: true,
      default: "[Partner Name]",
    },
    grievanceOfficerName: {
      type: String,
      required: true,
      trim: true,
      default: "[Authorised Partner / Grievance Officer Name]",
    },
    jurisdictionCity: {
      type: String,
      required: true,
      trim: true,
      default: "[City, Gujarat]",
    },
    contactEmail: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      default: "galla.contact@fouriertech.in",
    },
    isGstRegistered: {
      type: Boolean,
      default: false,
    },
    gstin: {
      type: String,
      trim: true,
      uppercase: true,
      default: "",
    },
    updatedBy: {
      type: String,
      trim: true,
      default: null,
    },
  },
  {
    timestamps: true,
  },
);

if (process.env.NODE_ENV !== "production") {
  delete mongoose.models.ProviderLegalSettings;
}

export const ProviderLegalSettings: Model<IProviderLegalSettings> =
  mongoose.models.ProviderLegalSettings ||
  mongoose.model<IProviderLegalSettings>(
    "ProviderLegalSettings",
    ProviderLegalSettingsSchema,
  );

export default ProviderLegalSettings;
