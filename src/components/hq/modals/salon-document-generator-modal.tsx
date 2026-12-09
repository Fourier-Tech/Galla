"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Check,
  Download,
  FileSignature,
  Loader2,
  Printer,
  ReceiptIndianRupee,
  X,
} from "lucide-react";
import {
  getHqDocumentGeneratorContextAction,
  recordGeneratedDocumentAction,
} from "@/app/hq/actions";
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
  periodStart: string;
  periodEnd: string | null;
  amountPaid: number | null;
  paymentMode: string | null;
  paymentNote: string | null;
  createdAt: string;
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
  const [suggestedAgreementRef, setSuggestedAgreementRef] = useState("");
  const [suggestedReceiptRef, setSuggestedReceiptRef] = useState("");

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
      salonAddonKeys: string[],
      fallbackPlanName: string,
    ) => {
      if (!ev) return;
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

      if (matchedPlan) {
        setSelectedPlanKey(matchedPlan.key);
        setCustomPlanName(matchedPlan.name);
      } else {
        setSelectedPlanKey("__custom__");
        setCustomPlanName(ev.planName || fallbackPlanName);
      }

      if (ev.featureKey) {
        setSelectedAddonKeys(
          Array.from(new Set([...salonAddonKeys, ev.featureKey])),
        );
      } else {
        setSelectedAddonKeys(salonAddonKeys);
      }

      setPeriodStart(startYmd);
      setPeriodEnd(endYmd);
      setAmountInr(
        typeof ev.amountPaid === "number" ? String(ev.amountPaid) : "0",
      );
      setPaymentModeLabel(formatPaymentModeLabel(ev.paymentMode));
      setTransactionRef(ev.paymentNote || "");
      const createdYmd = isoToYyyyMmDd(ev.createdAt) || startYmd;
      setPaymentDate(createdYmd);
      setEffectiveDate(createdYmd);
    },
    [],
  );

  useEffect(() => {
    if (!isOpen) return;
    setDocType(initialDocType);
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

        setSalonName(res.salon.name);
        setTenantCode(res.salon.tenantCode);
        setOwnerName("");
        setPhone(res.salon.phone);
        setOwnerEmail(res.salon.ownerEmail);
        setBranchAddress(res.salon.address);
        setSalonGstin(res.salon.gstin);

        const agrRef = res.suggestedAgreementRef || "";
        const recRef = res.suggestedReceiptRef || "";
        setSuggestedAgreementRef(agrRef);
        setSuggestedReceiptRef(recRef);
        setDocRef(initialDocType === "receipt" ? recRef : agrRef);
        setAgreementRefLink(agrRef);
        setCustomAddonNote("");

        const salonAddons = (res.salon.enabledAddonKeys || []) as string[];
        const loadedEvents = (res.events || []) as DocEventOption[];
        setEvents(loadedEvents);

        const chosenEvent =
          (initialEventId
            ? loadedEvents.find((e) => e._id === initialEventId)
            : undefined) ||
          loadedEvents.find(
            (e) => e.action !== "refunded" && (e.amountPaid || 0) > 0,
          ) ||
          loadedEvents[0];

        if (chosenEvent) {
          setSelectedEventId(chosenEvent._id);
          applyEventFields(
            chosenEvent,
            loadedPlans,
            salonAddons,
            res.salon.planName,
          );
        } else {
          setSelectedEventId("");
          const today = todayYyyyMmDd();
          setEffectiveDate(today);
          setPaymentDate(today);
          const matchedPlan = loadedPlans.find(
            (p) => p.key === res.salon?.planKey,
          );
          if (matchedPlan) {
            setSelectedPlanKey(matchedPlan.key);
            setCustomPlanName(matchedPlan.name);
            setAmountInr(String(matchedPlan.defaultPriceInr));
          } else {
            setSelectedPlanKey("__custom__");
            setCustomPlanName(res.salon.planName);
            setAmountInr("0");
          }
          setSelectedAddonKeys(salonAddons);
          const startYmd = isoToYyyyMmDd(res.salon.createdAt) || today;
          setPeriodStart(startYmd);
          setPeriodEnd(
            isoToYyyyMmDd(res.salon.planExpiresAt) ||
              addDaysYyyyMmDd(startYmd, matchedPlan?.durationDays ?? null),
          );
          setPaymentModeLabel("UPI");
          setTransactionRef("");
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

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [isOpen, onClose]);

  const handlePlanDropdownChange = (nextKey: string) => {
    setSelectedPlanKey(nextKey);
    if (nextKey === "__custom__") return;
    const planObj = plansCatalog.find((p) => p.key === nextKey);
    if (!planObj) return;
    setCustomPlanName(planObj.name);
    if (planObj.durationDays) {
      const nextExp = addDaysYyyyMmDd(periodStart || todayYyyyMmDd(), planObj.durationDays);
      if (nextExp) setPeriodEnd(nextExp);
    }
    // Suggest plan price + active add-ons when switching tiers cleanly
    const addonTotal = featuresCatalog
      .filter((f) => selectedAddonKeys.includes(f.key) && f.defaultAddonPriceInr > 0)
      .reduce((sum, f) => sum + f.defaultAddonPriceInr, 0);
    setAmountInr(String(planObj.defaultPriceInr + addonTotal));
  };

  const handlePeriodStartChange = (nextStartYmd: string) => {
    setPeriodStart(nextStartYmd);
    const planObj = plansCatalog.find((p) => p.key === selectedPlanKey);
    if (planObj?.durationDays && nextStartYmd) {
      const computedEnd = addDaysYyyyMmDd(nextStartYmd, planObj.durationDays);
      if (computedEnd) setPeriodEnd(computedEnd);
    }
  };

  const handleToggleAddon = (key: string) => {
    setSelectedAddonKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key],
    );
  };

  const handleSwitchDocType = (nextType: DocumentKind) => {
    setDocType(nextType);
    if (nextType === "agreement" && suggestedAgreementRef) {
      setDocRef(suggestedAgreementRef);
    } else if (nextType === "receipt" && suggestedReceiptRef) {
      if (docRef === suggestedAgreementRef) {
        setAgreementRefLink(docRef);
      }
      setDocRef(suggestedReceiptRef);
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

  const logGenerationAudit = async () => {
    if (!tenantId || !docRef.trim()) return;
    await recordGeneratedDocumentAction({
      tenantId,
      docType,
      docRef: docRef.trim(),
      eventId: selectedEventId || null,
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-galla-ink/55 p-2 sm:p-4 backdrop-blur-xs font-sans"
    >
      <div className="w-full max-w-6xl h-[92dvh] flex flex-col rounded-[12px] bg-white shadow-2xl border border-galla-line overflow-hidden">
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
                Client Agreement &amp; Commercial Bill Generator
              </h2>
              <p className="text-[11.5px] text-galla-ink-soft truncate">
                Fill salon signatory details, preview live A4 layout, and Save as PDF or print.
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
        ) : (
          <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 overflow-hidden">
            {/* Left Editable Inputs */}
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

              {events.length > 0 && (
                <div>
                  <label className="block text-[11px] font-semibold uppercase tracking-wide text-galla-ink-soft mb-1">
                    Prefill From Subscription Event
                  </label>
                  <select
                    value={selectedEventId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setSelectedEventId(nextId);
                      const found = events.find((ev) => ev._id === nextId);
                      applyEventFields(
                        found,
                        plansCatalog,
                        selectedAddonKeys,
                        resolvedPlanDisplayName,
                      );
                    }}
                    className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-3 py-2 text-[12.5px] text-galla-ink focus:border-galla-teal focus:outline-none"
                  >
                    {events.map((ev) => (
                      <option key={ev._id} value={ev._id}>
                        {formatYmdToDisplay(isoToYyyyMmDd(ev.createdAt))} •{" "}
                        {ev.action.replace(/_/g, " ")} • {ev.planName}
                        {typeof ev.amountPaid === "number"
                          ? ` (₹${ev.amountPaid.toLocaleString("en-IN")})`
                          : ""}
                      </option>
                    ))}
                  </select>
                </div>
              )}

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
                      onChange={(e) => setOwnerName(e.target.value)}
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
                      onChange={(e) => setSalonName(e.target.value)}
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
                      onChange={(e) => setPhone(e.target.value)}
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
                      onChange={(e) => setSalonGstin(e.target.value.toUpperCase())}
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
                    onChange={(e) => setBranchAddress(e.target.value)}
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
                      onChange={(e) => setDocRef(e.target.value)}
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
                      onChange={(e) => setEffectiveDate(e.target.value)}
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
                      onChange={(e) => setAmountInr(e.target.value)}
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
                        onChange={(e) => setCustomPlanName(e.target.value)}
                        placeholder="e.g. Yearly Paid Plan"
                        className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-2.5 py-1.5 text-[12.5px] text-galla-ink focus:border-galla-teal focus:outline-none"
                      />
                    </div>
                  )}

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
                      onChange={(e) => setPeriodEnd(e.target.value)}
                      className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-2.5 py-1.5 font-mono text-[12px] text-galla-ink focus:border-galla-teal focus:outline-none cursor-pointer"
                    />
                  </div>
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
                        onClick={() => setSelectedAddonKeys([])}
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
                    onChange={(e) => setCustomAddonNote(e.target.value)}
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
                        onChange={(e) => setPaymentModeLabel(e.target.value)}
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
                        onChange={(e) => setPaymentDate(e.target.value)}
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
                        onChange={(e) => setTransactionRef(e.target.value)}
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
                        onChange={(e) => setAgreementRefLink(e.target.value)}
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
            Skip / Close
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={loading || Boolean(error) || savingAction || isCashOver269StLimit}
              onClick={handleDownloadHtml}
              className="inline-flex items-center gap-1.5 rounded-[6px] border border-galla-line bg-white px-3.5 py-2 text-[12.5px] font-semibold text-galla-ink hover:bg-galla-paper disabled:opacity-50 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5 text-galla-teal" />
              Download HTML
            </button>
            <button
              type="button"
              disabled={loading || Boolean(error) || savingAction || isCashOver269StLimit}
              onClick={handlePrintPdf}
              className="inline-flex items-center gap-1.5 rounded-[6px] bg-galla-teal px-4 py-2 text-[12.5px] font-semibold text-white hover:bg-galla-teal/90 disabled:opacity-50 cursor-pointer shadow-xs"
            >
              {savingAction ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Printer className="h-3.5 w-3.5" />
              )}
              Print / Save as PDF
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
