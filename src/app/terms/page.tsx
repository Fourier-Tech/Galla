import type { Metadata } from "next";
import { LegalDocumentLayout } from "@/components/legal/legal-document-layout";
import { CANONICAL_LANDING_ORIGIN } from "@/lib/auth/hq-host";
import { buildTermsOfServiceDoc } from "@/lib/legal/policies";
import { getProviderLegalSettings } from "@/lib/legal/provider-settings";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Terms of Service — Galla by FourierTech",
  description:
    "Terms of Service governing salon counter subscriptions, dual-PIN access, GST/accounting disclaimers, and liability for Galla.",
  alternates: {
    canonical: `${CANONICAL_LANDING_ORIGIN}/terms`,
  },
};

export default async function TermsOfServicePage() {
  const entity = await getProviderLegalSettings();
  return <LegalDocumentLayout document={buildTermsOfServiceDoc(entity)} />;
}
