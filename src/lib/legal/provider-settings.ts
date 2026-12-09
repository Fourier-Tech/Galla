import { connectToDatabase } from "@/lib/db/mongodb";
import ProviderLegalSettings from "@/lib/db/models/provider-legal-settings.model";
import {
  DEFAULT_PROVIDER_LEGAL_ENTITY,
  type ProviderLegalEntityConfig,
} from "@/lib/legal/policies";

export async function getProviderLegalSettings(): Promise<ProviderLegalEntityConfig> {
  try {
    await connectToDatabase();
    const doc = await ProviderLegalSettings.findOne({ key: "default" }).lean();
    if (!doc) return { ...DEFAULT_PROVIDER_LEGAL_ENTITY };

    return {
      brandName: DEFAULT_PROVIDER_LEGAL_ENTITY.brandName,
      firmName: doc.firmName || DEFAULT_PROVIDER_LEGAL_ENTITY.firmName,
      legalForm: doc.legalForm || DEFAULT_PROVIDER_LEGAL_ENTITY.legalForm,
      udyamNumber: doc.udyamNumber || DEFAULT_PROVIDER_LEGAL_ENTITY.udyamNumber,
      registeredAddress:
        doc.registeredAddress || DEFAULT_PROVIDER_LEGAL_ENTITY.registeredAddress,
      authorisedPartnerName:
        doc.authorisedPartnerName ||
        DEFAULT_PROVIDER_LEGAL_ENTITY.authorisedPartnerName,
      grievanceOfficerName:
        doc.grievanceOfficerName ||
        DEFAULT_PROVIDER_LEGAL_ENTITY.grievanceOfficerName,
      jurisdictionCity:
        doc.jurisdictionCity || DEFAULT_PROVIDER_LEGAL_ENTITY.jurisdictionCity,
      contactEmail:
        doc.contactEmail || DEFAULT_PROVIDER_LEGAL_ENTITY.contactEmail,
      isGstRegistered: Boolean(doc.isGstRegistered),
      gstin: doc.gstin || "",
      websiteUrl: DEFAULT_PROVIDER_LEGAL_ENTITY.websiteUrl,
      appUrl: DEFAULT_PROVIDER_LEGAL_ENTITY.appUrl,
      parentUrl: DEFAULT_PROVIDER_LEGAL_ENTITY.parentUrl,
    };
  } catch (err) {
    console.warn("[getProviderLegalSettings] Fallback to defaults:", err);
    return { ...DEFAULT_PROVIDER_LEGAL_ENTITY };
  }
}
