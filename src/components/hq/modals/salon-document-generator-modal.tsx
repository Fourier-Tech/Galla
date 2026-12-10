"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Check,
  Download,
  FileSignature,
  Loader2,
  Lock,
  Printer,
  ReceiptIndianRupee,
  RotateCcw,
  Save,
  X,
} from "lucide-react";
import {
  getHqDocumentGeneratorContextAction,
  recordGeneratedDocumentAction,
  saveSubscriptionDocumentMetaAction,
} from "@/app/hq/actions";
import type { TransactionDocumentMeta } from "@/lib/subscriptions/recharge-calc";
import { useUiLayer } from "@/lib/ui/layer-stack";
import {
  buildSafeDocumentTitle,
  renderClientAgreementHtml,
  renderCommercialReceiptHtml,
} from "@/lib/legal/document-templates";
import type { ProviderLegalEntityConfig } from "@/lib/legal/policies";

export type DocumentKind = "agreement" | "receipt";

interface DocEventOption {
  _id: string;
  action: string;
  planType: string;
  planKey: string | null;
  planName: string;
  featureKey: string | null;
  addonKeys?: string[];
  agreementRef?: string | null;
  receiptRef?: string | null;
  documentMeta?: TransactionDocumentMeta | null;
  periodStart: string;
  periodEnd: string | null;
  amountPaid: number | null;
  paymentMode: string | null;
  paymentNote: string | null;
  createdAt: string;
}

interface SalonBaselineSnapshot {
  name: string;
  tenantCode: string;
  phone: string;
  ownerEmail: string;
  address: string;
  gstin: string;
  enabledAddonKeys: string[];
  masterAgreementEffectiveYmd?: string;
}

interface ClientPlanOption {
  key: string;
  name: string;
  tenantPlanType: string;
  durationDays: number | null;
  defaultPriceInr: number;
  bundledFeatures: string[];
}

interface ClientFeatureOption {
  key: string;
  name: string;
  accessType: string;
  defaultAddonPriceInr: number;
  billingCycle: string;
}

interface Props {
  isOpen: boolean;
  tenantId: string | null;
  initialDocType?: DocumentKind;
  initialEventId?: string | null;
  onClose: () => void;
  onSaved?: () => void;
  onToast?: (message: string, tone?: "success" | "error") => void;
}

function isoToYyyyMmDd(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function todayYyyyMmDd(): string {
  return isoToYyyyMmDd(new Date().toISOString());
}

function addDaysYyyyMmDd(startYmd: string, days: number | null): string {
  if (!startYmd || !days || days < 1) return "";
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(startYmd);
  if (!match) return "";
  const d = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  d.setDate(d.getDate() + days);
  return isoToYyyyMmDd(d.toISOString());
}

function formatYmdToDisplay(ymd: string): string {
  const trimmed = ymd.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (match) {
    return `${match[3]}/${match[2]}/${match[1]}`;
  }
  return trimmed;
}

function formatPaymentModeLabel(mode: string | null | undefined): string {
  if (!mode) return "UPI";
  const map: Record<string, string> = {
    upi: "UPI",
    bank_transfer: "Bank Transfer",
    cash: "Cash",
    card: "Card",
    complimentary: "Complimentary",
  };
  return map[mode] || mode;
}

const PAYMENT_MODE_OPTIONS = [
  "UPI",
  "Bank Transfer",
  "Cash",
  "Card",
  "Complimentary",
];

export function SalonDocumentGeneratorModal({
  isOpen,
  tenantId,
  initialDocType = "agreement",
  initialEventId = null,
  onClose,
  onSaved,
  onToast,
}: Props) {
  const [docType, setDocType] = useState<DocumentKind>(initialDocType);
  const [loading, setLoading] = useState(false);
  const [savingAction, setSavingAction] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [provider, setProvider] = useState<ProviderLegalEntityConfig | null>(null);
  const [plansCatalog, setPlansCatalog] = useState<ClientPlanOption[]>([]);
  const [featuresCatalog, setFeaturesCatalog] = useState<ClientFeatureOption[]>([]);
  const [events, setEvents] = useState<DocEventOption[]>([]);
  const [selectedEventId, setSelectedEventId] = useState<string>("");
  const [salonBaseline, setSalonBaseline] = useState<SalonBaselineSnapshot | null>(null);
  const [hasUnsavedEdits, setHasUnsavedEdits] = useState(false);
  const [savingMeta, setSavingMeta] = useState(false);

  // Client placeholders & overrides
  const [salonName, setSalonName] = useState("");
  const [tenantCode, setTenantCode] = useState("");
  const [ownerName, setOwnerName] = useState("");
  const [phone, setPhone] = useState("");
  const [ownerEmail, setOwnerEmail] = useState("");
  const [branchAddress, setBranchAddress] = useState("");
  const [salonGstin, setSalonGstin] = useState("");

  // Commercial / Bill details (dates stored as YYYY-MM-DD for native <input type="date">)
  const [docRef, setDocRef] = useState("");
  const [agreementRefLink, setAgreementRefLink] = useState("");
  const [effectiveDate, setEffectiveDate] = useState(todayYyyyMmDd);
  const [selectedPlanKey, setSelectedPlanKey] = useState<string>("__custom__");
  const [customPlanName, setCustomPlanName] = useState("");
  const [selectedAddonKeys, setSelectedAddonKeys] = useState<string[]>([]);
  const [customAddonNote, setCustomAddonNote] = useState("");
  const [periodStart, setPeriodStart] = useState(todayYyyyMmDd);
  const [periodEnd, setPeriodEnd] = useState("");
  const [amountInr, setAmountInr] = useState("0");
  const [paymentModeLabel, setPaymentModeLabel] = useState("UPI");
  const [transactionRef, setTransactionRef] = useState("");
  const [paymentDate, setPaymentDate] = useState(todayYyyyMmDd);

  const iframeRef = useRef<HTMLIFrameElement>(null);

  const applyEventFields = useCallback(
    (
      ev: DocEventOption | undefined,
      loadedPlans: ClientPlanOption[],
      salonSnapshot: SalonBaselineSnapshot,
      activeDocType: DocumentKind,
      ignoreSavedMeta = false,
      fallbackOwnerName = "",
    ) => {
      if (!ev) return;
      const meta = !ignoreSavedMeta && ev.documentMeta ? ev.documentMeta : null;
      const startYmd =
        isoToYyyyMmDd(ev.periodStart || ev.createdAt) || todayYyyyMmDd();
      const matchedPlan = loadedPlans.find(
        (p) =>
          p.key === ev.planKey ||
          p.name.toLowerCase() === ev.planName.toLowerCase(),
      );
      const endYmd =
        isoToYyyyMmDd(ev.periodEnd) ||
        addDaysYyyyMmDd(startYmd, matchedPlan?.durationDays ?? null);

      const snapshotAddons =
        ev.addonKeys && ev.addonKeys.length > 0
          ? ev.addonKeys
          : ev.featureKey
            ? Array.from(new Set([...salonSnapshot.enabledAddonKeys, ev.featureKey]))
            : salonSnapshot.enabledAddonKeys;

      setSalonName(meta?.salonName?.trim() || salonSnapshot.name);
      setTenantCode(salonSnapshot.tenantCode);
      setOwnerName(meta?.ownerName || fallbackOwnerName || "");
      setPhone(meta?.phone?.trim() || salonSnapshot.phone);
      setOwnerEmail(salonSnapshot.ownerEmail);
      setBranchAddress(meta?.branchAddress?.trim() || salonSnapshot.address);
      setSalonGstin(meta?.salonGstin?.trim() || salonSnapshot.gstin);

      const savedPlanLabel = meta?.planName?.trim();
      const matchedSavedPlan = savedPlanLabel
        ? loadedPlans.find((p) => p.name.toLowerCase() === savedPlanLabel.toLowerCase())
        : undefined;
      if (matchedSavedPlan) {
        setSelectedPlanKey(matchedSavedPlan.key);
        setCustomPlanName(matchedSavedPlan.name);
      } else if (savedPlanLabel && savedPlanLabel !== (matchedPlan?.name || ev.planName)) {
        setSelectedPlanKey("__custom__");
        setCustomPlanName(savedPlanLabel);
      } else {
        setSelectedPlanKey(matchedPlan ? matchedPlan.key : "__custom__");
        setCustomPlanName(matchedPlan?.name || ev.planName);
      }

      setSelectedAddonKeys(snapshotAddons);
      setCustomAddonNote(meta?.addonsSummary || "");

      const agrRef = ev.agreementRef || "";
      const recRef = ev.receiptRef || "";
      setAgreementRefLink(agrRef);
      setDocRef(activeDocType === "receipt" ? recRef : agrRef);

      setPeriodStart(meta?.periodStart?.trim() || startYmd);
      setPeriodEnd(meta?.periodEnd?.trim() || endYmd);
      setAmountInr(
        typeof meta?.amountInr === "number"
          ? String(meta.amountInr)
          : typeof ev.amountPaid === "number"
            ? String(ev.amountPaid)
            : "0",
      );
      setPaymentModeLabel(
        meta?.paymentModeLabel?.trim() || formatPaymentModeLabel(ev.paymentMode),
      );
      setTransactionRef(
        meta?.transactionRef !== undefined && meta?.transactionRef !== null
          ? meta.transactionRef
          : ev.paymentNote || "",
      );
      const createdYmd = isoToYyyyMmDd(ev.createdAt) || startYmd;
      setPaymentDate(meta?.paymentDate?.trim() || createdYmd);
      const defaultEffectiveYmd =
        activeDocType === "agreement" && salonSnapshot.masterAgreementEffectiveYmd
          ? salonSnapshot.masterAgreementEffectiveYmd
          : createdYmd;
      setEffectiveDate(meta?.effectiveDate?.trim() || defaultEffectiveYmd);
      setHasUnsavedEdits(false);
    },
    [],
  );

  useEffect(() => {
    if (!isOpen) return;
    setDocType(initialDocType);
    setHasUnsavedEdits(false);
  }, [isOpen, initialDocType]);

  useEffect(() => {
    if (!isOpen || !tenantId) return;
    let cancelled = false;
    setLoading(true);
    setError(null);

    getHqDocumentGeneratorContextAction(tenantId)
      .then((res) => {
        if (cancelled) return;
        if (!res.success || !res.provider || !res.salon) {
          setError(res.error || "Unable to load salon document details.");
          return;
        }

        setProvider(res.provider);
        const loadedPlans = (res.plansCatalog || []) as ClientPlanOption[];
        const loadedFeatures = (res.featuresCatalog || []) as ClientFeatureOption[];
        setPlansCatalog(loadedPlans);
        setFeaturesCatalog(loadedFeatures);

        const baseline: SalonBaselineSnapshot = {
          name: res.salon.name,
          tenantCode: res.salon.tenantCode,
          phone: res.salon.phone,
          ownerEmail: res.salon.ownerEmail,
          address: res.salon.address,
          gstin: res.salon.gstin,
          enabledAddonKeys: (res.salon.enabledAddonKeys || []) as string[],
          masterAgreementEffectiveYmd: isoToYyyyMmDd(
            res.salon.masterAgreementEffectiveDate,
          ),
        };
        setSalonBaseline(baseline);

        const loadedEvents = (res.events || []) as DocEventOption[];
        setEvents(loadedEvents);
        const priorOwnerName =
          loadedEvents.find((e) => e.documentMeta?.ownerName?.trim())
            ?.documentMeta?.ownerName?.trim() || "";

        const chosenEvent =
          (initialEventId
            ? loadedEvents.find((e) => e._id === initialEventId)
            : undefined) || loadedEvents[0];

        if (chosenEvent) {
          setSelectedEventId(chosenEvent._id);
          applyEventFields(
            chosenEvent,
            loadedPlans,
            baseline,
            initialDocType,
            false,
            priorOwnerName,
          );
        } else {
          setSelectedEventId("");
          setSalonName(baseline.name);
          setTenantCode(baseline.tenantCode);
          setPhone(baseline.phone);
          setOwnerEmail(baseline.ownerEmail);
          setBranchAddress(baseline.address);
          setSalonGstin(baseline.gstin);
          setSelectedAddonKeys([]);
          setDocRef("");
          setAgreementRefLink("");
        }
      })
      .catch(() => {
        if (!cancelled) setError("Network error loading document generator.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, tenantId, initialDocType, initialEventId, applyEventFields]);

  useUiLayer(isOpen, onClose);

  const selectedEvent = useMemo(
    () => events.find((e) => e._id === selectedEventId) || null,
    [events, selectedEventId],
  );

  const handlePlanDropdownChange = (nextKey: string) => {
    setSelectedPlanKey(nextKey);
    setHasUnsavedEdits(true);
    if (nextKey === "__custom__") return;
    const planObj = plansCatalog.find((p) => p.key === nextKey);
    if (!planObj) return;
    setCustomPlanName(planObj.name);
    if (planObj.durationDays) {
      const nextExp = addDaysYyyyMmDd(periodStart || todayYyyyMmDd(), planObj.durationDays);
      if (nextExp) setPeriodEnd(nextExp);
    }
    const addonTotal = featuresCatalog
      .filter((f) => selectedAddonKeys.includes(f.key) && f.defaultAddonPriceInr > 0)
      .reduce((sum, f) => sum + f.defaultAddonPriceInr, 0);
    setAmountInr(String(planObj.defaultPriceInr + addonTotal));
  };

  const handlePeriodStartChange = (nextStartYmd: string) => {
    setPeriodStart(nextStartYmd);
    setHasUnsavedEdits(true);
    const planObj = plansCatalog.find((p) => p.key === selectedPlanKey);
    if (planObj?.durationDays && nextStartYmd) {
      const computedEnd = addDaysYyyyMmDd(nextStartYmd, planObj.durationDays);
      if (computedEnd) setPeriodEnd(computedEnd);
    }
  };

  const handleToggleAddon = (key: string) => {
    setHasUnsavedEdits(true);
    setSelectedAddonKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key],
    );
  };

  const handleSwitchDocType = (nextType: DocumentKind) => {
    setDocType(nextType);
    if (selectedEvent) {
      setDocRef(
        nextType === "agreement"
          ? agreementRefLink || selectedEvent.agreementRef || ""
          : selectedEvent.receiptRef || "",
      );
      if (nextType === "agreement") {
        setAgreementRefLink(selectedEvent.agreementRef || agreementRefLink);
        if (
          !selectedEvent.documentMeta?.effectiveDate &&
          salonBaseline?.masterAgreementEffectiveYmd
        ) {
          setEffectiveDate(salonBaseline.masterAgreementEffectiveYmd);
        }
      } else if (!selectedEvent.documentMeta?.effectiveDate) {
        setEffectiveDate(isoToYyyyMmDd(selectedEvent.createdAt) || todayYyyyMmDd());
      }
    }
  };

  const resolvedPlanDisplayName = useMemo(() => {
    if (selectedPlanKey !== "__custom__") {
      return (
        plansCatalog.find((p) => p.key === selectedPlanKey)?.name ||
        customPlanName
      );
    }
    return customPlanName;
  }, [selectedPlanKey, plansCatalog, customPlanName]);

  const resolvedAddonsSummary = useMemo(() => {
    const names = selectedAddonKeys.map(
      (k) => featuresCatalog.find((f) => f.key === k)?.name || k,
    );
    if (customAddonNote.trim()) {
      names.push(customAddonNote.trim());
    }
    return names.length > 0 ? names.join(", ") : "None";
  }, [selectedAddonKeys, featuresCatalog, customAddonNote]);

  const hasMissingFirmPlaceholders = useMemo(() => {
    if (!provider) return false;
    return [
      provider.registeredAddress,
      provider.authorisedPartnerName,
      provider.grievanceOfficerName,
      provider.jurisdictionCity,
    ].some((val) => !val.trim() || val.trim().startsWith("["));
  }, [provider]);

  const numericAmount = Number(amountInr) || 0;
  const isCashOver269StLimit =
    paymentModeLabel === "Cash" && numericAmount >= 200000;

  const previewHtml = useMemo(() => {
    if (!provider) return "";
    const clientPayload = {
      salonName,
      tenantCode,
      ownerName,
      phone,
      ownerEmail,
      branchAddress,
      salonGstin,
    };
    const commercialPayload = {
      docRef,
      effectiveDate: formatYmdToDisplay(effectiveDate),
      agreementRef: agreementRefLink,
      planName: resolvedPlanDisplayName,
      addonsSummary: resolvedAddonsSummary,
      periodStart: formatYmdToDisplay(periodStart),
      periodEnd: formatYmdToDisplay(periodEnd),
      amountInr: numericAmount,
      paymentModeLabel,
      transactionRef,
      paymentDate: formatYmdToDisplay(paymentDate),
    };

    return docType === "agreement"
      ? renderClientAgreementHtml({
          provider,
          client: clientPayload,
          commercial: commercialPayload,
        })
      : renderCommercialReceiptHtml({
          provider,
          client: clientPayload,
          commercial: commercialPayload,
        });
  }, [
    provider,
    docType,
    salonName,
    tenantCode,
    ownerName,
    phone,
    ownerEmail,
    branchAddress,
    salonGstin,
    docRef,
    effectiveDate,
    agreementRefLink,
    resolvedPlanDisplayName,
    resolvedAddonsSummary,
    periodStart,
    periodEnd,
    numericAmount,
    paymentModeLabel,
    transactionRef,
    paymentDate,
  ]);

  if (!isOpen || !tenantId) return null;

  const persistDocumentEditsIfDirty = async () => {
    if (!selectedEvent || !hasUnsavedEdits) return true;
    setSavingMeta(true);
    try {
      const payloadMeta = {
        ownerName: ownerName.trim(),
        salonName: salonName.trim(),
        phone: phone.trim(),
        branchAddress: branchAddress.trim(),
        salonGstin: salonGstin.trim().toUpperCase(),
        effectiveDate,
        planName: resolvedPlanDisplayName,
        addonsSummary: customAddonNote.trim(),
        periodStart,
        periodEnd,
        amountInr: numericAmount,
        paymentModeLabel,
        transactionRef: transactionRef.trim(),
        paymentDate,
      };
      const nextAgreementRef =
        docType === "agreement" ? docRef.trim() : agreementRefLink.trim();
      const nextReceiptRef =
        docType === "receipt" ? docRef.trim() : selectedEvent.receiptRef || "";
      const res = await saveSubscriptionDocumentMetaAction({
        eventId: selectedEvent._id,
        agreementRef: nextAgreementRef || undefined,
        receiptRef: nextReceiptRef || undefined,
        addonKeys: selectedAddonKeys,
        documentMeta: payloadMeta,
      });
      if (!res.success) {
        onToast?.(res.error || "Failed to save document edits.", "error");
        return false;
      }
      setEvents((prev) =>
        prev.map((ev) =>
          ev._id === selectedEvent._id
            ? {
                ...ev,
                agreementRef: nextAgreementRef || ev.agreementRef,
                receiptRef: nextReceiptRef || ev.receiptRef,
                addonKeys: selectedAddonKeys,
                documentMeta: payloadMeta,
              }
            : ev,
        ),
      );
      setHasUnsavedEdits(false);
      onSaved?.();
      return true;
    } finally {
      setSavingMeta(false);
    }
  };

  const handleSaveMetaOnly = async () => {
    const ok = await persistDocumentEditsIfDirty();
    if (ok) {
      onToast?.("Saved edits to this transaction's document record.", "success");
    }
  };

  const logGenerationAudit = async () => {
    if (!tenantId || !docRef.trim() || !selectedEvent) return;
    await persistDocumentEditsIfDirty();
    await recordGeneratedDocumentAction({
      tenantId,
      docType,
      docRef: docRef.trim(),
      eventId: selectedEvent._id,
      amount: numericAmount,
    }).catch(() => {});
  };

  const handlePrintPdf = async () => {
    if (!previewHtml) return;
    setSavingAction(true);
    const pdfTitle = buildSafeDocumentTitle(salonName, docType, docRef);
    const prevParentTitle = document.title;
    let restored = false;
    const restoreTitle = () => {
      if (restored) return;
      restored = true;
      document.title = prevParentTitle;
    };

    try {
      await logGenerationAudit();
      document.title = pdfTitle;
      window.addEventListener("afterprint", restoreTitle, { once: true });

      const win = iframeRef.current?.contentWindow;
      if (win) {
        if (win.document) {
          win.document.title = pdfTitle;
        }
        win.addEventListener("afterprint", restoreTitle, { once: true });
        win.focus();
        win.print();
      } else {
        const popup = window.open("", "_blank", "width=900,height=720");
        if (popup) {
          popup.document.write(previewHtml);
          popup.document.close();
          popup.document.title = pdfTitle;
          popup.focus();
          popup.print();
        }
      }
      window.setTimeout(restoreTitle, 3000);
      onToast?.(
        `Opened print / PDF view for ${pdfTitle}.`,
        "success",
      );
    } finally {
      setSavingAction(false);
    }
  };

  const handleDownloadHtml = async () => {
    if (!previewHtml) return;
    setSavingAction(true);
    const fileTitle = buildSafeDocumentTitle(salonName, docType, docRef);
    try {
      await logGenerationAudit();
      const blob = new Blob([previewHtml], { type: "text/html;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${fileTitle}.html`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      onToast?.(`Downloaded ${fileTitle}.html.`, "success");
    } finally {
      setSavingAction(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Generate Client Agreement or Commercial Bill"
      onClick={onClose}
      className="fixed inset-0 z-[70] flex items-center justify-center bg-galla-ink/55 p-2 sm:p-4 backdrop-blur-xs font-sans"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-6xl h-[92dvh] flex flex-col rounded-[12px] bg-white shadow-2xl border border-galla-line overflow-hidden"
      >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-galla-line px-4 sm:px-5 py-3.5 shrink-0 bg-galla-paper/50">
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-9 w-9 rounded-[8px] bg-galla-teal/10 text-galla-teal flex items-center justify-center shrink-0">
              {docType === "agreement" ? (
                <FileSignature className="h-4.5 w-4.5" />
              ) : (
                <ReceiptIndianRupee className="h-4.5 w-4.5" />
              )}
            </div>
            <div className="min-w-0">
              <h2 className="text-[15px] sm:text-[16px] font-bold text-galla-ink truncate">
                Transaction Bill &amp; B2B Agreement
              </h2>
              <p className="text-[11.5px] text-galla-ink-soft truncate">
                Auto-generated from paid purchase records &bull; Download PDF/HTML or edit details.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex items-center rounded-[7px] border border-galla-line bg-white p-0.5 text-[12px] font-semibold">
              <button
                type="button"
                onClick={() => handleSwitchDocType("agreement")}
                className={`px-3 py-1.5 rounded-[5px] transition-colors cursor-pointer ${
                  docType === "agreement"
                    ? "bg-galla-ink text-white"
                    : "text-galla-ink-soft hover:text-galla-ink"
                }`}
              >
                B2B Agreement
              </button>
              <button
                type="button"
                onClick={() => handleSwitchDocType("receipt")}
                className={`px-3 py-1.5 rounded-[5px] transition-colors cursor-pointer ${
                  docType === "receipt"
                    ? "bg-galla-ink text-white"
                    : "text-galla-ink-soft hover:text-galla-ink"
                }`}
              >
                Bill / Receipt
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="rounded-[6px] p-1.5 text-galla-ink-soft hover:bg-galla-paper hover:text-galla-ink cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        {loading ? (
          <div className="flex-1 flex items-center justify-center gap-2 text-[13px] text-galla-ink-soft">
            <Loader2 className="h-4 w-4 animate-spin" />
            Loading salon &amp; legal profile...
          </div>
        ) : error ? (
          <div className="flex-1 p-6">
            <div className="rounded-[8px] border border-red-200 bg-red-50 p-4 text-[13px] text-red-800">
              {error}
            </div>
          </div>
        ) : events.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-3 bg-galla-paper/30">
            <div className="h-12 w-12 rounded-full bg-galla-paper border border-galla-line flex items-center justify-center text-galla-ink-soft">
              <Lock className="h-5 w-5" />
            </div>
            <h3 className="text-[15px] font-bold text-galla-ink">
              No Paid Subscription Transactions Yet
            </h3>
            <p className="max-w-md text-[13px] text-galla-ink-soft leading-relaxed">
              Commercial Bills and B2B Agreements are generated automatically only when a salon purchases or recharges a <strong>paid plan</strong>. Trial plans do not generate bills or agreements.
            </p>
          </div>
        ) : (
          <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 overflow-hidden">
            {/* Left Transaction Summary / Edit Details */}
            <div className="lg:col-span-5 border-b lg:border-b-0 lg:border-r border-galla-line overflow-y-auto p-4 space-y-4 bg-white">
              {hasMissingFirmPlaceholders && (
                <div className="rounded-[8px] border border-amber-200 bg-amber-50 p-3 flex items-start gap-2 text-[12px] text-amber-900">
                  <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <p className="font-semibold">Provider placeholders incomplete</p>
                    <p>
                      Set your firm address, partner name &amp; court city once in{" "}
                      <Link
                        href="/settings?tab=legal"
                        onClick={onClose}
                        className="underline font-semibold"
                      >
                        Settings → Legal &amp; Billing Profile
                      </Link>
                      .
                    </p>
                  </div>
                </div>
              )}

              {docType === "agreement" ? (
                <div className="rounded-[8px] border border-galla-teal/25 bg-galla-teal-soft/50 p-3 text-[12px] text-galla-ink leading-relaxed">
                  <strong className="text-galla-teal">Single Continuing Master Agreement:</strong>{" "}
                  One agreement (<strong>{docRef || "AGR"}</strong>) covers this salon&rsquo;s initial plan as well as all future add-ons, plan changes, and renewals until the salon stops service.
                </div>
              ) : (
                <div>
                  <label className="block text-[11px] font-semibold uppercase tracking-wide text-galla-ink-soft mb-1">
                    Paid Purchase Transaction (Bill)
                  </label>
                  <select
                    value={selectedEventId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setSelectedEventId(nextId);
                      const found = events.find((ev) => ev._id === nextId);
                      const fallbackOwner =
                        events.find((ev) => ev.documentMeta?.ownerName?.trim())
                          ?.documentMeta?.ownerName?.trim() || "";
                      if (salonBaseline) {
                        applyEventFields(
                          found,
                          plansCatalog,
                          salonBaseline,
                          docType,
                          false,
                          fallbackOwner,
                        );
                      }
                    }}
                    className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-3 py-2 text-[12.5px] text-galla-ink focus:border-galla-teal focus:outline-none cursor-pointer"
                  >
                    {events.map((ev) => (
                      <option key={ev._id} value={ev._id}>
                        {ev.receiptRef || "REC"} • {formatYmdToDisplay(isoToYyyyMmDd(ev.createdAt))} •{" "}
                        {ev.planName}
                        {typeof ev.amountPaid === "number"
                          ? ` (₹${ev.amountPaid.toLocaleString("en-IN")})`
                          : ""}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-galla-line bg-galla-paper/60 px-3 py-2">
                <div className="text-[12px]">
                  <span className="text-galla-ink-soft">Transaction Ref: </span>
                  <strong className="font-mono text-galla-teal">{docRef || "—"}</strong>
                  {selectedEvent?.documentMeta && (
                    <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                      Edited
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  {selectedEvent && salonBaseline && (
                    <button
                      type="button"
                      onClick={() => {
                        applyEventFields(
                          selectedEvent,
                          plansCatalog,
                          salonBaseline,
                          docType,
                          true,
                        );
                        setHasUnsavedEdits(true);
                      }}
                      className="inline-flex items-center gap-1 rounded-[5px] border border-galla-line bg-white px-2.5 py-1 text-[11px] font-semibold text-galla-ink-soft hover:text-galla-ink cursor-pointer"
                    >
                      <RotateCcw className="h-3 w-3" />
                      Reset
                    </button>
                  )}
                  {hasUnsavedEdits && (
                    <button
                      type="button"
                      onClick={() => void handleSaveMetaOnly()}
                      disabled={savingMeta}
                      className="inline-flex items-center gap-1 rounded-[5px] bg-galla-teal px-2.5 py-1 text-[11.5px] font-semibold text-white hover:bg-galla-teal/90 cursor-pointer"
                    >
                      <Save className="h-3 w-3" />
                      {savingMeta ? "Saving..." : "Save Edits"}
                    </button>
                  )}
                </div>
              </div>

              <div className="space-y-2.5">
                <h3 className="text-[11px] font-bold uppercase tracking-wider text-galla-ink-soft">
                  Client Salon Details
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11.5px] font-medium text-galla-ink mb-1">
                      Owner / Signatory Name
                    </label>
                    <input
                      type="text"
                      value={ownerName}
                      onChange={(e) => {
                        setOwnerName(e.target.value);
                        setHasUnsavedEdits(true);
                      }}
                      placeholder="e.g. Rajeshbhai Patel"
                      className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-2.5 py-1.5 text-[12.5px] text-galla-ink focus:border-galla-teal focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11.5px] font-medium text-galla-ink mb-1">
                      Salon Business Name
                    </label>
                    <input
                      type="text"
                      value={salonName}
                      onChange={(e) => {
                        setSalonName(e.target.value);
                        setHasUnsavedEdits(true);
                      }}
                      className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-2.5 py-1.5 text-[12.5px] text-galla-ink focus:border-galla-teal focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11.5px] font-medium text-galla-ink mb-1">
                      Phone
                    </label>
                    <input
                      type="tel"
                      value={phone}
                      onChange={(e) => {
                        setPhone(e.target.value);
                        setHasUnsavedEdits(true);
                      }}
                      placeholder="+91 XXXXX XXXXX"
                      className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-2.5 py-1.5 text-[12.5px] text-galla-ink focus:border-galla-teal focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11.5px] font-medium text-galla-ink mb-1">
                      Salon GSTIN (Optional)
                    </label>
                    <input
                      type="text"
                      value={salonGstin}
                      onChange={(e) => {
                        setSalonGstin(e.target.value.toUpperCase());
                        setHasUnsavedEdits(true);
                      }}
                      placeholder="N/A"
                      className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-2.5 py-1.5 font-mono text-[12px] text-galla-ink focus:border-galla-teal focus:outline-none"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-[11.5px] font-medium text-galla-ink mb-1">
                    Branch Address
                  </label>
                  <input
                    type="text"
                    value={branchAddress}
                    onChange={(e) => {
                      setBranchAddress(e.target.value);
                      setHasUnsavedEdits(true);
                    }}
                    placeholder="Full shop address"
                    className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-2.5 py-1.5 text-[12.5px] text-galla-ink focus:border-galla-teal focus:outline-none"
                  />
                </div>
              </div>

              <div className="space-y-3 pt-2 border-t border-galla-line/70">
                <h3 className="text-[11px] font-bold uppercase tracking-wider text-galla-ink-soft">
                  Commercial &amp; Receipt Terms
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11.5px] font-medium text-galla-ink mb-1">
                      {docType === "agreement" ? "Agreement Ref No." : "Receipt No."}
                    </label>
                    <input
                      type="text"
                      value={docRef}
                      onChange={(e) => {
                        setDocRef(e.target.value);
                        setHasUnsavedEdits(true);
                      }}
                      className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-2.5 py-1.5 font-mono text-[12px] text-galla-ink focus:border-galla-teal focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11.5px] font-medium text-galla-ink mb-1">
                      Document Date
                    </label>
                    <input
                      type="date"
                      value={effectiveDate}
                      onChange={(e) => {
                        setEffectiveDate(e.target.value);
                        setHasUnsavedEdits(true);
                      }}
                      className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-2.5 py-1.5 font-mono text-[12px] text-galla-ink focus:border-galla-teal focus:outline-none cursor-pointer"
                    />
                  </div>
                  <div>
                    <label className="block text-[11.5px] font-medium text-galla-ink mb-1">
                      Subscription Plan
                    </label>
                    <select
                      value={selectedPlanKey}
                      onChange={(e) => handlePlanDropdownChange(e.target.value)}
                      className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-2.5 py-1.5 text-[12.5px] font-medium text-galla-ink focus:border-galla-teal focus:outline-none cursor-pointer"
                    >
                      {plansCatalog.map((p) => (
                        <option key={p.key} value={p.key}>
                          {p.name} (₹{p.defaultPriceInr.toLocaleString("en-IN")}
                          {p.durationDays ? ` · ${p.durationDays}d` : ""})
                        </option>
                      ))}
                      <option value="__custom__">Custom Plan Name...</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11.5px] font-medium text-galla-ink mb-1">
                      Amount (₹)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={amountInr}
                      onChange={(e) => {
                        setAmountInr(e.target.value);
                        setHasUnsavedEdits(true);
                      }}
                      className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-2.5 py-1.5 font-mono text-[12.5px] font-semibold text-galla-ink focus:border-galla-teal focus:outline-none"
                    />
                  </div>

                  {selectedPlanKey === "__custom__" && (
                    <div className="sm:col-span-2">
                      <label className="block text-[11.5px] font-medium text-galla-ink mb-1">
                        Custom Plan Label
                      </label>
                      <input
                        type="text"
                        value={customPlanName}
                        onChange={(e) => {
                          setCustomPlanName(e.target.value);
                          setHasUnsavedEdits(true);
                        }}
                        placeholder="e.g. Yearly Paid Plan"
                        className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-2.5 py-1.5 text-[12.5px] text-galla-ink focus:border-galla-teal focus:outline-none"
                      />
                    </div>
                  )}

                  {docType === "receipt" && (
                    <>
                      <div>
                        <label className="block text-[11.5px] font-medium text-galla-ink mb-1">
                          Term Start Date
                        </label>
                        <input
                          type="date"
                          value={periodStart}
                          onChange={(e) => handlePeriodStartChange(e.target.value)}
                          className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-2.5 py-1.5 font-mono text-[12px] text-galla-ink focus:border-galla-teal focus:outline-none cursor-pointer"
                        />
                      </div>
                      <div>
                        <label className="block text-[11.5px] font-medium text-galla-ink mb-1">
                          Term Expiry Date
                        </label>
                        <input
                          type="date"
                          value={periodEnd}
                          min={periodStart || undefined}
                          onChange={(e) => {
                            setPeriodEnd(e.target.value);
                            setHasUnsavedEdits(true);
                          }}
                          className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-2.5 py-1.5 font-mono text-[12px] text-galla-ink focus:border-galla-teal focus:outline-none cursor-pointer"
                        />
                      </div>
                    </>
                  )}
                </div>

                {/* Add-Ons Selector */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="block text-[11.5px] font-medium text-galla-ink">
                      Enabled Feature Add-Ons
                    </label>
                    {selectedAddonKeys.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedAddonKeys([]);
                          setHasUnsavedEdits(true);
                        }}
                        className="text-[11px] font-medium text-galla-ink-soft hover:text-galla-brick cursor-pointer"
                      >
                        Clear ({selectedAddonKeys.length})
                      </button>
                    )}
                  </div>
                  {featuresCatalog.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {featuresCatalog.map((feat) => {
                        const checked = selectedAddonKeys.includes(feat.key);
                        return (
                          <button
                            key={feat.key}
                            type="button"
                            onClick={() => handleToggleAddon(feat.key)}
                            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11.5px] font-medium transition-colors cursor-pointer ${
                              checked
                                ? "border-galla-teal bg-galla-teal-soft text-galla-teal font-semibold"
                                : "border-galla-line bg-galla-paper text-galla-ink-soft hover:text-galla-ink"
                            }`}
                          >
                            {checked && <Check className="h-3 w-3 shrink-0" />}
                            <span>{feat.name}</span>
                          </button>
                        );
                      })}
                    </div>
                  ) : null}
                  <input
                    type="text"
                    value={customAddonNote}
                    onChange={(e) => {
                      setCustomAddonNote(e.target.value);
                      setHasUnsavedEdits(true);
                    }}
                    placeholder="Additional add-on / custom scope note (optional)"
                    className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-2.5 py-1.5 text-[12px] text-galla-ink focus:border-galla-teal focus:outline-none"
                  />
                </div>

                {docType === "receipt" && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                    <div>
                      <label className="block text-[11.5px] font-medium text-galla-ink mb-1">
                        Payment Mode
                      </label>
                      <select
                        value={paymentModeLabel}
                        onChange={(e) => {
                          setPaymentModeLabel(e.target.value);
                          setHasUnsavedEdits(true);
                        }}
                        className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-2.5 py-1.5 text-[12.5px] text-galla-ink focus:border-galla-teal focus:outline-none cursor-pointer"
                      >
                        {PAYMENT_MODE_OPTIONS.map((mode) => (
                          <option key={mode} value={mode}>
                            {mode}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11.5px] font-medium text-galla-ink mb-1">
                        Payment Date
                      </label>
                      <input
                        type="date"
                        value={paymentDate}
                        onChange={(e) => {
                          setPaymentDate(e.target.value);
                          setHasUnsavedEdits(true);
                        }}
                        className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-2.5 py-1.5 font-mono text-[12px] text-galla-ink focus:border-galla-teal focus:outline-none cursor-pointer"
                      />
                    </div>
                    <div>
                      <label className="block text-[11.5px] font-medium text-galla-ink mb-1">
                        UTR / Ref No.
                      </label>
                      <input
                        type="text"
                        value={transactionRef}
                        onChange={(e) => {
                          setTransactionRef(e.target.value);
                          setHasUnsavedEdits(true);
                        }}
                        placeholder="UPI Ref / Bank UTR"
                        className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-2.5 py-1.5 text-[12.5px] text-galla-ink focus:border-galla-teal focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[11.5px] font-medium text-galla-ink mb-1">
                        Linked Agreement Ref
                      </label>
                      <input
                        type="text"
                        value={agreementRefLink}
                        onChange={(e) => {
                          setAgreementRefLink(e.target.value);
                          setHasUnsavedEdits(true);
                        }}
                        className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-2.5 py-1.5 font-mono text-[12px] text-galla-ink focus:border-galla-teal focus:outline-none"
                      />
                    </div>
                    {isCashOver269StLimit && (
                      <div className="sm:col-span-2 rounded-[6px] border border-red-200 bg-red-50 px-3 py-2 text-[11.5px] font-medium text-red-800">
                        Section 269ST Compliance: Cash payments of ₹2,00,000 or more are prohibited under the Income-tax Act, 1961. Switch mode to UPI or Bank Transfer.
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Right Live Print Preview */}
            <div className="lg:col-span-7 bg-galla-paper/80 p-3 sm:p-4 overflow-hidden flex flex-col">
              <div className="flex items-center justify-between text-[11px] text-galla-ink-soft mb-2 px-1">
                <span>Live A4 Document Preview</span>
                <span>Yellow highlights indicate unfilled placeholders</span>
              </div>
              <iframe
                ref={iframeRef}
                title="Legal document preview"
                srcDoc={previewHtml}
                className="flex-1 w-full rounded-[8px] border border-galla-line bg-white shadow-xs"
              />
            </div>
          </div>
        )}

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-galla-line px-4 sm:px-5 py-3 shrink-0 bg-white">
          <button
            type="button"
            onClick={onClose}
            className="rounded-[6px] border border-galla-line px-4 py-2 text-[12.5px] font-medium text-galla-ink-soft hover:bg-galla-paper cursor-pointer"
          >
            Close
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={loading || Boolean(error) || events.length === 0 || savingAction || savingMeta || isCashOver269StLimit}
              onClick={handleDownloadHtml}
              className="inline-flex items-center gap-1.5 rounded-[6px] border border-galla-line bg-white px-3.5 py-2 text-[12.5px] font-semibold text-galla-ink hover:bg-galla-paper disabled:opacity-50 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5 text-galla-teal" />
              Download HTML
            </button>
            <button
              type="button"
              disabled={loading || Boolean(error) || events.length === 0 || savingAction || savingMeta || isCashOver269StLimit}
              onClick={handlePrintPdf}
              className="inline-flex items-center gap-1.5 rounded-[6px] bg-galla-teal px-4 py-2 text-[12.5px] font-semibold text-white hover:bg-galla-teal/90 disabled:opacity-50 cursor-pointer shadow-xs"
            >
              {savingAction || savingMeta ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Printer className="h-3.5 w-3.5" />
              )}
              {hasUnsavedEdits ? "Save Edits & Print PDF" : "Print / Save as PDF"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
