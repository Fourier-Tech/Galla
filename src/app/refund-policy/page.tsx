import type { Metadata } from "next";
import { LegalDocumentLayout } from "@/components/legal/legal-document-layout";
import { CANONICAL_LANDING_ORIGIN } from "@/lib/auth/hq-host";
import { buildRefundPolicyDoc } from "@/lib/legal/policies";
import { getProviderLegalSettings } from "@/lib/legal/provider-settings";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Refund & Cancellation Policy — Galla by FourierTech",
  description:
    "Subscription billing, non-refundable activation terms, duplicate-payment corrections, and 30-day post-expiry data retention policy.",
  alternates: {
    canonical: `${CANONICAL_LANDING_ORIGIN}/refund-policy`,
  },
};

export default async function RefundPolicyPage() {
  const entity = await getProviderLegalSettings();
  return <LegalDocumentLayout document={buildRefundPolicyDoc(entity)} />;
}
