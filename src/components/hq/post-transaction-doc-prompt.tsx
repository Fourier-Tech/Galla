"use client";

import React, { useState } from "react";
import { CheckCircle2, FileSignature, Loader2, ReceiptIndianRupee } from "lucide-react";
import { saveSubscriptionDocumentMetaAction } from "@/app/hq/actions";

interface Props {
  title: string;
  subtitle: string;
  tenantId: string;
  eventId?: string | null;
  receiptRef?: string | null;
  agreementRef?: string | null;
  isNewAgreement?: boolean;
  defaultAddress?: string;
  defaultGstin?: string;
  defaultTransactionRef?: string;
  referralRewardInfo?: {
    referrerName: string;
    referrerCode: string;
  } | null;
  onGenerateDocument: (
    tenantId: string,
    docType: "agreement" | "receipt",
    eventId?: string | null,
  ) => void;
  onDone: () => void;
}

/**
 * Post-transaction prompt shown right after a paid provision or recharge completes.
 * Collects any remaining signatory/document fields not required during billing and
 * saves them onto the SubscriptionEvent before opening the Bill or B2B Agreement.
 */
export function PostTransactionDocPrompt({
  title,
  subtitle,
  tenantId,
  eventId,
  receiptRef,
  agreementRef,
  isNewAgreement = false,
  defaultAddress = "",
  defaultGstin = "",
  defaultTransactionRef = "",
  referralRewardInfo,
  onGenerateDocument,
  onDone,
}: Props) {
  const [ownerName, setOwnerName] = useState("");
  const [transactionRef, setTransactionRef] = useState(defaultTransactionRef);
  const [salonGstin, setSalonGstin] = useState(defaultGstin);
  const [branchAddress, setBranchAddress] = useState(defaultAddress);
  const [savingKind, setSavingKind] = useState<"receipt" | "agreement" | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  const handleOpenDocument = async (docType: "receipt" | "agreement") => {
    setSavingKind(docType);
    setSaveError(null);
    try {
      if (eventId) {
        const res = await saveSubscriptionDocumentMetaAction({
          eventId,
          documentMeta: {
            ownerName: ownerName.trim(),
            transactionRef: transactionRef.trim(),
            salonGstin: salonGstin.trim().toUpperCase(),
            branchAddress: branchAddress.trim(),
          },
        });
        if (!res.success) {
          setSaveError(res.error || "Could not save remaining details.");
          setSavingKind(null);
          return;
        }
      }
      onDone();
      onGenerateDocument(tenantId, docType, eventId);
    } catch {
      setSaveError("Network error while saving document details.");
    } finally {
      setSavingKind(null);
    }
  };

  return (
    <div className="mx-auto max-w-2xl rounded-[10px] border border-galla-sage/30 bg-white p-5 sm:p-6 space-y-4 shadow-2xs">
      <div className="text-center space-y-2">
        <div className="h-11 w-11 rounded-full bg-galla-sage text-white flex items-center justify-center mx-auto">
          <CheckCircle2 className="h-5.5 w-5.5" />
        </div>
        <h3 className="text-[16px] font-bold text-galla-ink">{title}</h3>
        <p className="text-[13px] text-galla-ink-soft leading-relaxed">{subtitle}</p>
        {(receiptRef || agreementRef) && (
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            {receiptRef && (
              <span className="rounded-full border border-galla-teal/30 bg-galla-teal-soft px-3 py-0.5 font-mono text-[11.5px] font-semibold text-galla-teal">
                Bill: {receiptRef}
              </span>
            )}
            {agreementRef && (
              <span className="rounded-full border border-galla-line bg-galla-paper px-3 py-0.5 font-mono text-[11.5px] font-semibold text-galla-ink">
                {isNewAgreement ? "New Master Agreement" : "Under Master Agreement"}:{" "}
                {agreementRef}
              </span>
            )}
          </div>
        )}
        {referralRewardInfo && (
          <p className="text-[12.5px] font-semibold text-galla-teal pt-1">
            Referral Reward Credited: +30 days free added to {referralRewardInfo.referrerName}
            {referralRewardInfo.referrerCode ? ` (${referralRewardInfo.referrerCode})` : ""}!
          </p>
        )}
      </div>

      <div className="rounded-[8px] border border-galla-line bg-galla-paper/60 p-4 space-y-3 text-left">
        <div>
          <p className="text-[12px] font-bold uppercase tracking-wider text-galla-teal">
            Confirm Remaining Details for Bill &amp; Agreement
          </p>
          <p className="text-[11.5px] text-galla-ink-soft mt-0.5">
            Fill or verify signatory details before downloading. You can edit any field later as well.
          </p>
        </div>

        {saveError && (
          <div className="rounded-[6px] border border-red-200 bg-red-50 px-3 py-2 text-[12px] text-red-800">
            {saveError}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-[11.5px] font-semibold text-galla-ink mb-1">
              Owner / Signatory Name
            </label>
            <input
              type="text"
              value={ownerName}
              onChange={(e) => setOwnerName(e.target.value)}
              placeholder="e.g. Rajeshbhai Patel"
              className="w-full rounded-[6px] border border-galla-line bg-white px-3 py-1.5 text-[12.5px] text-galla-ink focus:border-galla-teal focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-[11.5px] font-semibold text-galla-ink mb-1">
              UTR / Payment Ref No.
            </label>
            <input
              type="text"
              value={transactionRef}
              onChange={(e) => setTransactionRef(e.target.value)}
              placeholder="UPI Ref / Bank UTR / Note"
              className="w-full rounded-[6px] border border-galla-line bg-white px-3 py-1.5 text-[12.5px] text-galla-ink focus:border-galla-teal focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-[11.5px] font-semibold text-galla-ink mb-1">
              Salon GSTIN (Optional)
            </label>
            <input
              type="text"
              value={salonGstin}
              onChange={(e) => setSalonGstin(e.target.value.toUpperCase())}
              placeholder="N/A if unregistered"
              className="w-full rounded-[6px] border border-galla-line bg-white px-3 py-1.5 font-mono text-[12px] text-galla-ink focus:border-galla-teal focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-[11.5px] font-semibold text-galla-ink mb-1">
              Branch Address
            </label>
            <input
              type="text"
              value={branchAddress}
              onChange={(e) => setBranchAddress(e.target.value)}
              placeholder="Full shop address"
              className="w-full rounded-[6px] border border-galla-line bg-white px-3 py-1.5 text-[12.5px] text-galla-ink focus:border-galla-teal focus:outline-none"
            />
          </div>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-2.5 pt-1">
        <button
          type="button"
          disabled={Boolean(savingKind)}
          onClick={() => void handleOpenDocument("receipt")}
          className="inline-flex items-center justify-center gap-1.5 rounded-[6px] bg-galla-teal px-4 py-2.5 text-[12.5px] font-semibold text-white hover:bg-galla-teal/90 disabled:opacity-50 cursor-pointer shadow-xs"
        >
          {savingKind === "receipt" ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <ReceiptIndianRupee className="h-3.5 w-3.5" />
          )}
          Generate &amp; Download Bill
        </button>
        <button
          type="button"
          disabled={Boolean(savingKind)}
          onClick={() => void handleOpenDocument("agreement")}
          className="inline-flex items-center justify-center gap-1.5 rounded-[6px] border border-galla-line bg-white px-4 py-2.5 text-[12.5px] font-semibold text-galla-ink hover:bg-galla-paper disabled:opacity-50 cursor-pointer"
        >
          {savingKind === "agreement" ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <FileSignature className="h-3.5 w-3.5 text-galla-teal" />
          )}
          Generate &amp; Download Agreement
        </button>
      </div>
    </div>
  );
}
