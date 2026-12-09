import type { Metadata } from "next";
import { LegalDocumentLayout } from "@/components/legal/legal-document-layout";
import { CANONICAL_LANDING_ORIGIN } from "@/lib/auth/hq-host";
import { buildPrivacyPolicyDoc } from "@/lib/legal/policies";
import { getProviderLegalSettings } from "@/lib/legal/provider-settings";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Privacy Policy — Galla by FourierTech",
  description:
    "Privacy Policy & DPDP Act 2023 compliance notice for Galla salon and parlour management software by FourierTech.",
  alternates: {
    canonical: `${CANONICAL_LANDING_ORIGIN}/privacy`,
  },
};

export default async function PrivacyPolicyPage() {
  const entity = await getProviderLegalSettings();
  return <LegalDocumentLayout document={buildPrivacyPolicyDoc(entity)} />;
}
