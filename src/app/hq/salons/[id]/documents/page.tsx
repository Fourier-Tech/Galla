"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Download,
  FileSignature,
  Loader2,
  Printer,
  ReceiptIndianRupee,
  RotateCcw,
  Save,
} from "lucide-react";
import {
  getHqDocumentGeneratorContextAction,
  recordGeneratedDocumentAction,
  saveSubscriptionDocumentMetaAction,
} from "@/app/hq/actions";
import type { TransactionDocumentMeta } from "@/lib/subscriptions/recharge-calc";
import {
  buildSafeDocumentTitle,
  renderClientAgreementHtml,
  renderCommercialReceiptHtml,
} from "@/lib/legal/document-templates";
import {
  buildDefaultPlanInclusions,
  formatFeatureCompatibilityLabel,
  isFeatureCompatibleWithModules,
  modeToWorkspaceModules,
  workspaceModulesToMode,
} from "@/lib/features/feature-compatibility";
import type { ProviderLegalEntityConfig } from "@/lib/legal/policies";
import { HqToast, type HqToastState } from "@/components/hq/hq-toast";
import { useUiLayer } from "@/lib/ui/layer-stack";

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
  _id: string;
  slug?: string;
  name: string;
  tenantCode: string;
  phone: string;
  ownerEmail: string;
  address: string;
  gstin: string;
  enabledModules: { shop: boolean; academy: boolean };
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
  enabledModules?: { shop: boolean; academy: boolean };
}

interface ClientFeatureOption {
  key: string;
  name: string;
  accessType: string;
  defaultAddonPriceInr: number;
  billingCycle: string;
  supportedModules?: { shop: boolean; academy: boolean };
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

export default function ClientDocumentStudioPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const searchParams = useSearchParams();
  const clientId = params?.id || "";

  const initialTypeParam: DocumentKind =
    searchParams.get("type") === "receipt" ? "receipt" : "agreement";
  const initialEventIdParam = searchParams.get("event");

  const [docType, setDocType] = useState<DocumentKind>(initialTypeParam);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<HqToastState | null>(null);

  const [provider, setProvider] = useState<ProviderLegalEntityConfig | null>(null);
  const [plansCatalog, setPlansCatalog] = useState<ClientPlanOption[]>([]);
  const [featuresCatalog, setFeaturesCatalog] = useState<ClientFeatureOption[]>([]);
  const [events, setEvents] = useState<DocEventOption[]>([]);
  const [selectedEventId, setSelectedEventId] = useState<string>("");
  const [salonBaseline, setSalonBaseline] = useState<SalonBaselineSnapshot | null>(null);
  const [hasUnsavedEdits, setHasUnsavedEdits] = useState(false);
  const [savingMeta, setSavingMeta] = useState(false);
  const [savingAction, setSavingAction] = useState(false);
  const clientRouteSlug = salonBaseline?.slug || clientId;

  useUiLayer(
    true,
    () => router.push(`/salons/${clientRouteSlug}?tab=billing`),
    { disabled: savingMeta || savingAction, pushHistory: false },
  );

  // Client details
  const [salonName, setSalonName] = useState("");
  const [tenantCode, setTenantCode] = useState("");
  const [ownerName, setOwnerName] = useState("");
  const [phone, setPhone] = useState("");
  const [ownerEmail, setOwnerEmail] = useState("");
  const [branchAddress, setBranchAddress] = useState("");
  const [salonGstin, setSalonGstin] = useState("");

  // Commercial & scope fields
  const [docRef, setDocRef] = useState("");
  const [agreementRefLink, setAgreementRefLink] = useState("");
  const [effectiveDate, setEffectiveDate] = useState(todayYyyyMmDd);
  const [selectedPlanKey, setSelectedPlanKey] = useState<string>("__custom__");
  const [customPlanName, setCustomPlanName] = useState("");
  const [moduleMode, setModuleMode] = useState<"shop" | "academy" | "both">("shop");
  const [selectedAddonKeys, setSelectedAddonKeys] = useState<string[]>([]);
  const [customAddonNote, setCustomAddonNote] = useState("");
  const [periodStart, setPeriodStart] = useState(todayYyyyMmDd);
  const [periodEnd, setPeriodEnd] = useState("");
  const [amountInr, setAmountInr] = useState("0");
  const [paymentModeLabel, setPaymentModeLabel] = useState("UPI");
  const [transactionRef, setTransactionRef] = useState("");
  const [paymentDate, setPaymentDate] = useState(todayYyyyMmDd);

  const iframeRef = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(t);
  }, [toast]);

  const applyEventFields = useCallback(
    (
      ev: DocEventOption | undefined,
      loadedPlans: ClientPlanOption[],
      loadedFeatures: ClientFeatureOption[],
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

      const nextModules =
        meta?.enabledModules ||
        matchedPlan?.enabledModules ||
        salonSnapshot.enabledModules;
      setModuleMode(workspaceModulesToMode(nextModules));

      const compatSnapshotAddons = snapshotAddons.filter((k) => {
        const feat = loadedFeatures.find((f) => f.key === k);
        return feat ? isFeatureCompatibleWithModules(feat, nextModules) : true;
      });
      setSelectedAddonKeys(compatSnapshotAddons);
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
    if (!clientId) return;
    let cancelled = false;
    setLoading(true);
    setError(null);

    getHqDocumentGeneratorContextAction(clientId)
      .then((res) => {
        if (cancelled) return;
        if (!res.success || !res.provider || !res.salon) {
          setError(res.error || "Unable to load client document context.");
          return;
        }
        setProvider(res.provider);
        const loadedPlans = (res.plansCatalog || []) as ClientPlanOption[];
        const loadedFeatures = (res.featuresCatalog || []) as ClientFeatureOption[];
        setPlansCatalog(loadedPlans);
        setFeaturesCatalog(loadedFeatures);

        const baseline: SalonBaselineSnapshot = {
          _id: res.salon._id,
          slug: res.salon.slug || undefined,
          name: res.salon.name,
          tenantCode: res.salon.tenantCode,
          phone: res.salon.phone,
          ownerEmail: res.salon.ownerEmail,
          address: res.salon.address,
          gstin: res.salon.gstin,
          enabledModules: res.salon.enabledModules || { shop: true, academy: false },
          enabledAddonKeys: (res.salon.enabledAddonKeys || []) as string[],
          masterAgreementEffectiveYmd: isoToYyyyMmDd(
            res.salon.masterAgreementEffectiveDate,
          ),
        };
        setSalonBaseline(baseline);
        setModuleMode(workspaceModulesToMode(baseline.enabledModules));
        if (
          typeof window !== "undefined" &&
          baseline.slug &&
          baseline.slug !== clientId
        ) {
          window.history.replaceState(
            window.history.state,
            "",
            `/salons/${baseline.slug}/documents${window.location.search}`,
          );
        }

        const loadedEvents = (res.events || []) as DocEventOption[];
        setEvents(loadedEvents);
        const priorOwner =
          loadedEvents.find((e) => e.documentMeta?.ownerName?.trim())
            ?.documentMeta?.ownerName?.trim() || "";
        const chosen =
          (initialEventIdParam
            ? loadedEvents.find((e) => e._id === initialEventIdParam)
            : undefined) || loadedEvents[0];

        if (chosen) {
          setSelectedEventId(chosen._id);
          applyEventFields(
            chosen,
            loadedPlans,
            loadedFeatures,
            baseline,
            initialTypeParam,
            false,
            priorOwner,
          );
        } else {
          setSelectedEventId("");
          setSalonName(baseline.name);
          setTenantCode(baseline.tenantCode);
          setPhone(baseline.phone);
          setOwnerEmail(baseline.ownerEmail);
          setBranchAddress(baseline.address);
          setSalonGstin(baseline.gstin);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [clientId, initialTypeParam, initialEventIdParam, applyEventFields]);

  const selectedEvent = useMemo(
    () => events.find((e) => e._id === selectedEventId) || null,
    [events, selectedEventId],
  );
  const currentDocModules = useMemo(
    () => modeToWorkspaceModules(moduleMode),
    [moduleMode],
  );

  const handlePlanDropdownChange = (nextKey: string) => {
    setSelectedPlanKey(nextKey);
    setHasUnsavedEdits(true);
    if (nextKey === "__custom__") {
      if (salonBaseline) {
        setModuleMode(workspaceModulesToMode(salonBaseline.enabledModules));
      }
      return;
    }
    const planObj = plansCatalog.find((p) => p.key === nextKey);
    if (!planObj) return;
    setCustomPlanName(planObj.name);
    const isSpecificPlan =
      Boolean(planObj.enabledModules?.academy) ||
      (planObj.key !== "trial" && planObj.key !== "active");
    const nextMods =
      isSpecificPlan && planObj.enabledModules
        ? planObj.enabledModules
        : salonBaseline?.enabledModules || currentDocModules;
    setModuleMode(workspaceModulesToMode(nextMods));
    const compatAddons = selectedAddonKeys.filter((k) => {
      const feat = featuresCatalog.find((f) => f.key === k);
      return feat ? isFeatureCompatibleWithModules(feat, nextMods) : true;
    });
    setSelectedAddonKeys(compatAddons);

    if (planObj.durationDays) {
      const nextExp = addDaysYyyyMmDd(periodStart || todayYyyyMmDd(), planObj.durationDays);
      if (nextExp) setPeriodEnd(nextExp);
    }
    const addonTotal = featuresCatalog
      .filter((f) => compatAddons.includes(f.key) && f.defaultAddonPriceInr > 0)
      .reduce((sum, f) => sum + f.defaultAddonPriceInr, 0);
    setAmountInr(String(planObj.defaultPriceInr + addonTotal));
  };

  const planIncludedSummary = useMemo(() => {
    const planObj = plansCatalog.find((p) => p.key === selectedPlanKey);
    const bundledNames = (planObj?.bundledFeatures || [])
      .filter((k) => {
        const feat = featuresCatalog.find((f) => f.key === k);
        return feat ? isFeatureCompatibleWithModules(feat, currentDocModules) : true;
      })
      .map((k) => featuresCatalog.find((f) => f.key === k)?.name || k);
    return buildDefaultPlanInclusions(currentDocModules, bundledNames);
  }, [plansCatalog, selectedPlanKey, featuresCatalog, currentDocModules]);

  const resolvedPlanDisplayName = useMemo(() => {
    if (selectedPlanKey !== "__custom__") {
      return plansCatalog.find((p) => p.key === selectedPlanKey)?.name || customPlanName;
    }
    return customPlanName;
  }, [selectedPlanKey, plansCatalog, customPlanName]);

  const resolvedAddonsSummary = useMemo(() => {
    const names = selectedAddonKeys
      .filter((k) => {
        const feat = featuresCatalog.find((f) => f.key === k);
        return feat ? isFeatureCompatibleWithModules(feat, currentDocModules) : true;
      })
      .map((k) => featuresCatalog.find((f) => f.key === k)?.name || k);
    if (customAddonNote.trim()) names.push(customAddonNote.trim());
    return names.length > 0 ? names.join(", ") : "None";
  }, [selectedAddonKeys, featuresCatalog, customAddonNote, currentDocModules]);

  const hasMissingFirmPlaceholders = useMemo(() => {
    if (!provider) return false;
    return [
      provider.registeredAddress,
      provider.authorisedPartnerName,
      provider.grievanceOfficerName,
      provider.jurisdictionCity,
    ].some((v) => !v.trim() || v.trim().startsWith("["));
  }, [provider]);

  const numericAmount = Number(amountInr) || 0;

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
      eventAction: selectedEvent?.action,
      planName: resolvedPlanDisplayName,
      planIncludedSummary,
      addonsSummary: resolvedAddonsSummary,
      enabledModules: currentDocModules,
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
    selectedEvent?.action,
    resolvedPlanDisplayName,
    planIncludedSummary,
    resolvedAddonsSummary,
    currentDocModules,
    periodStart,
    periodEnd,
    numericAmount,
    paymentModeLabel,
    transactionRef,
    paymentDate,
  ]);

  const persistDocumentEditsIfDirty = async () => {
    if (!selectedEvent || !hasUnsavedEdits) return true;
    setSavingMeta(true);
    try {
      const payloadMeta: TransactionDocumentMeta = {
        ownerName: ownerName.trim(),
        salonName: salonName.trim(),
        phone: phone.trim(),
        branchAddress: branchAddress.trim(),
        salonGstin: salonGstin.trim().toUpperCase(),
        effectiveDate,
        planName: resolvedPlanDisplayName,
        planIncludedSummary: planIncludedSummary.trim(),
        addonsSummary: customAddonNote.trim(),
        enabledModules: currentDocModules,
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
        setToast({ message: res.error || "Failed to save edits.", tone: "error" });
        return false;
      }
      setHasUnsavedEdits(false);
      return true;
    } finally {
      setSavingMeta(false);
    }
  };

  const handlePrintPdf = async () => {
    if (!previewHtml) return;
    setSavingAction(true);
    const pdfTitle = buildSafeDocumentTitle(salonName, docType, docRef);
    const prevTitle = document.title;
    try {
      await persistDocumentEditsIfDirty();
      if (docRef.trim() && selectedEvent) {
        await recordGeneratedDocumentAction({
          tenantId: salonBaseline?._id || clientId,
          docType,
          docRef: docRef.trim(),
          eventId: selectedEvent._id,
          amount: numericAmount,
        }).catch(() => {});
      }
      document.title = pdfTitle;
      const win = iframeRef.current?.contentWindow;
      if (win) {
        if (win.document) win.document.title = pdfTitle;
        win.focus();
        win.print();
      }
      setTimeout(() => {
        document.title = prevTitle;
      }, 2000);
    } finally {
      setSavingAction(false);
    }
  };

  const handleDownloadHtml = async () => {
    if (!previewHtml) return;
    setSavingAction(true);
    try {
      await persistDocumentEditsIfDirty();
      if (docRef.trim() && selectedEvent) {
        await recordGeneratedDocumentAction({
          tenantId: salonBaseline?._id || clientId,
          docType,
          docRef: docRef.trim(),
          eventId: selectedEvent._id,
          amount: numericAmount,
        }).catch(() => {});
      }
      const fileTitle = buildSafeDocumentTitle(salonName, docType, docRef);
      const blob = new Blob([previewHtml], { type: "text/html;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${fileTitle}.html`;
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setSavingAction(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-24 text-[13px] text-galla-ink-soft gap-2">
        <Loader2 className="h-4 w-4 animate-spin" />
        Loading document studio...
      </div>
    );
  }

  if (error || !salonBaseline) {
    return (
      <div className="p-6 max-w-3xl mx-auto space-y-4">
        <Link href={`/salons/${clientRouteSlug}`} className="inline-flex items-center gap-1 text-[12.5px] text-galla-ink-soft">
          <ArrowLeft className="h-3.5 w-3.5" /> Back to Client
        </Link>
        <div className="rounded-[10px] border border-galla-brick/30 bg-galla-brick-soft p-5 text-[13px] text-galla-brick">
          {error || "Unable to load client."}
        </div>
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6 space-y-4 max-w-[1440px] mx-auto">
      <HqToast toast={toast} onClose={() => setToast(null)} />

      {/* Top Studio Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 rounded-[10px] border border-galla-line bg-white px-4 py-3">
        <div className="flex items-center gap-3 flex-wrap">
          <Link
            href={`/salons/${clientRouteSlug}?tab=billing`}
            className="inline-flex items-center gap-1 text-[12.5px] font-medium text-galla-ink-soft hover:text-galla-ink"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            {salonBaseline.name}
          </Link>

          <div className="inline-flex rounded-[6px] border border-galla-line bg-galla-paper p-0.5">
            <button
              type="button"
              onClick={() => {
                setDocType("agreement");
                if (selectedEvent) {
                  setDocRef(agreementRefLink || selectedEvent.agreementRef || "");
                }
              }}
              className={`inline-flex items-center gap-1.5 rounded-[5px] px-3 py-1.5 text-[12px] font-semibold cursor-pointer ${
                docType === "agreement"
                  ? "bg-white text-galla-ink shadow-2xs"
                  : "text-galla-ink-soft hover:text-galla-ink"
              }`}
            >
              <FileSignature className="h-3.5 w-3.5 text-galla-teal" />
              Master Agreement
            </button>
            <button
              type="button"
              onClick={() => {
                setDocType("receipt");
                if (selectedEvent) {
                  setDocRef(selectedEvent.receiptRef || "");
                }
              }}
              className={`inline-flex items-center gap-1.5 rounded-[5px] px-3 py-1.5 text-[12px] font-semibold cursor-pointer ${
                docType === "receipt"
                  ? "bg-white text-galla-ink shadow-2xs"
                  : "text-galla-ink-soft hover:text-galla-ink"
              }`}
            >
              <ReceiptIndianRupee className="h-3.5 w-3.5 text-galla-teal" />
              Commercial Bill
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {hasUnsavedEdits && (
            <button
              type="button"
              disabled={savingMeta}
              onClick={() => void persistDocumentEditsIfDirty().then((ok) => ok && setToast({ message: "Saved document edits.", tone: "success" }))}
              className="inline-flex items-center gap-1 rounded-[6px] border border-galla-teal/40 bg-galla-teal-soft px-3 py-1.5 text-[12px] font-semibold text-galla-teal cursor-pointer"
            >
              <Save className="h-3.5 w-3.5" />
              {savingMeta ? "Saving..." : "Save Edits"}
            </button>
          )}
          <button
            type="button"
            disabled={savingAction || !previewHtml}
            onClick={handleDownloadHtml}
            className="inline-flex items-center gap-1.5 rounded-[6px] border border-galla-line bg-white hover:bg-galla-paper px-3 py-1.5 text-[12px] font-semibold text-galla-ink cursor-pointer"
          >
            <Download className="h-3.5 w-3.5 text-galla-teal" />
            HTML
          </button>
          <button
            type="button"
            disabled={savingAction || !previewHtml}
            onClick={handlePrintPdf}
            className="inline-flex items-center gap-1.5 rounded-[6px] bg-galla-teal hover:bg-galla-teal/90 px-4 py-1.5 text-[12.5px] font-semibold text-white cursor-pointer"
          >
            <Printer className="h-3.5 w-3.5" />
            Print / Save PDF
          </button>
        </div>
      </div>

      {hasMissingFirmPlaceholders && (
        <div className="flex items-center justify-between gap-3 rounded-[8px] border border-amber-300 bg-amber-50 px-4 py-2.5 text-[12.5px] text-amber-950">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0" />
            <span>
              Your Firm Legal Profile has placeholder fields (highlighted in yellow on the preview).
            </span>
          </div>
          <Link href="/settings?tab=legal" className="font-semibold underline shrink-0">
            Update Firm Profile →
          </Link>
        </div>
      )}

      {/* Split Workspace: Controls Left, Live A4 Sheet Right */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-4 rounded-[10px] border border-galla-line bg-white p-4 space-y-4">
          {events.length > 0 && docType === "receipt" && (
            <div>
              <label className="block text-[11px] font-semibold uppercase text-galla-ink-soft mb-1">
                Paid Transaction
              </label>
              <select
                value={selectedEventId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setSelectedEventId(nextId);
                  const found = events.find((ev) => ev._id === nextId);
                  if (found && salonBaseline) {
                    applyEventFields(
                      found,
                      plansCatalog,
                      featuresCatalog,
                      salonBaseline,
                      docType,
                      false,
                      ownerName,
                    );
                  }
                }}
                className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-2.5 py-1.5 text-[12.5px]"
              >
                {events.map((ev) => (
                  <option key={ev._id} value={ev._id}>
                    {ev.receiptRef || "REC"} · {ev.planName} (₹
                    {(ev.amountPaid || 0).toLocaleString("en-IN")})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="flex items-center justify-between text-[12px] rounded-[6px] bg-galla-paper px-3 py-2">
            <span>
              Ref: <strong className="font-mono text-galla-teal">{docRef || "—"}</strong>
            </span>
            {selectedEvent && (
              <button
                type="button"
                onClick={() => {
                  applyEventFields(
                    selectedEvent,
                    plansCatalog,
                    featuresCatalog,
                    salonBaseline,
                    docType,
                    true,
                  );
                  setHasUnsavedEdits(true);
                }}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-galla-ink-soft hover:text-galla-ink cursor-pointer"
              >
                <RotateCcw className="h-3 w-3" /> Reset
              </button>
            )}
          </div>

          {/* Client Fields */}
          <div className="space-y-2.5">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-galla-ink-soft">
              Client Details
            </h3>
            <input
              type="text"
              value={ownerName}
              onChange={(e) => {
                setOwnerName(e.target.value);
                setHasUnsavedEdits(true);
              }}
              placeholder="Owner / Signatory Name"
              className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-2.5 py-1.5 text-[12.5px]"
            />
            <input
              type="text"
              value={salonName}
              onChange={(e) => {
                setSalonName(e.target.value);
                setHasUnsavedEdits(true);
              }}
              placeholder="Business Name"
              className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-2.5 py-1.5 text-[12.5px]"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="tel"
                value={phone}
                onChange={(e) => {
                  setPhone(e.target.value);
                  setHasUnsavedEdits(true);
                }}
                placeholder="Phone"
                className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-2.5 py-1.5 text-[12.5px]"
              />
              <input
                type="text"
                value={salonGstin}
                onChange={(e) => {
                  setSalonGstin(e.target.value.toUpperCase());
                  setHasUnsavedEdits(true);
                }}
                placeholder="Client GSTIN"
                className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-2.5 py-1.5 font-mono text-[12px]"
              />
            </div>
            <input
              type="text"
              value={branchAddress}
              onChange={(e) => {
                setBranchAddress(e.target.value);
                setHasUnsavedEdits(true);
              }}
              placeholder="Branch Address"
              className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-2.5 py-1.5 text-[12.5px]"
            />
          </div>

          {/* Plan, Pricing & Add-Ons */}
          <div className="space-y-2.5 border-t border-galla-line pt-3">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-galla-ink-soft">
              Plan &amp; Add-Ons
            </h3>

            <div className="grid grid-cols-2 gap-2">
              <select
                value={selectedPlanKey}
                onChange={(e) => handlePlanDropdownChange(e.target.value)}
                className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-2 py-1.5 text-[12px]"
              >
                {plansCatalog.map((p) => (
                  <option key={p.key} value={p.key}>
                    {p.name}
                  </option>
                ))}
                <option value="__custom__">Custom Label...</option>
              </select>
              <input
                type="number"
                min={0}
                value={amountInr}
                onChange={(e) => {
                  setAmountInr(e.target.value);
                  setHasUnsavedEdits(true);
                }}
                placeholder="Amount ₹"
                className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-2.5 py-1.5 font-mono text-[12.5px] font-bold"
              />
            </div>

            {selectedPlanKey === "__custom__" && (
              <input
                type="text"
                value={customPlanName}
                onChange={(e) => {
                  setCustomPlanName(e.target.value);
                  setHasUnsavedEdits(true);
                }}
                placeholder="Plan label"
                className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-2.5 py-1.5 text-[12.5px]"
              />
            )}

            <div>
              <label className="block text-[11px] font-medium text-galla-ink mb-1">
                Feature Add-Ons
              </label>
              <div className="flex flex-wrap gap-1.5">
                {featuresCatalog.map((feat) => {
                  const compatible = isFeatureCompatibleWithModules(
                    feat,
                    currentDocModules,
                  );
                  const checked = compatible && selectedAddonKeys.includes(feat.key);
                  return (
                    <button
                      key={feat.key}
                      type="button"
                      disabled={!compatible}
                      title={
                        compatible
                          ? formatFeatureCompatibilityLabel(feat)
                          : `${feat.name} requires Salon Shop`
                      }
                      onClick={() => {
                        if (!compatible) return;
                        setHasUnsavedEdits(true);
                        setSelectedAddonKeys((prev) =>
                          prev.includes(feat.key)
                            ? prev.filter((k) => k !== feat.key)
                            : [...prev, feat.key],
                        );
                      }}
                      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium ${
                        !compatible
                          ? "border-galla-line/70 bg-galla-paper/40 text-galla-ink-soft/60 line-through cursor-not-allowed"
                          : checked
                            ? "border-galla-teal bg-galla-teal-soft text-galla-teal font-semibold cursor-pointer"
                            : "border-galla-line bg-galla-paper text-galla-ink-soft cursor-pointer"
                      }`}
                    >
                      {checked && <Check className="h-3 w-3" />}
                      <span>{feat.name}</span>
                    </button>
                  );
                })}
              </div>
              <input
                type="text"
                value={customAddonNote}
                onChange={(e) => {
                  setCustomAddonNote(e.target.value);
                  setHasUnsavedEdits(true);
                }}
                placeholder="Additional scope note (optional)"
                className="mt-2 w-full rounded-[6px] border border-galla-line bg-galla-paper px-2.5 py-1.5 text-[12px]"
              />
            </div>
          </div>

          {/* Dates & Payment */}
          <div className="space-y-2.5 border-t border-galla-line pt-3">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-galla-ink-soft">
              Dates &amp; Payment
            </h3>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[10.5px] text-galla-ink-soft mb-0.5">
                  Ref No.
                </label>
                <input
                  type="text"
                  value={docRef}
                  onChange={(e) => {
                    setDocRef(e.target.value);
                    setHasUnsavedEdits(true);
                  }}
                  className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-2 py-1.5 font-mono text-[12px]"
                />
              </div>
              <div>
                <label className="block text-[10.5px] text-galla-ink-soft mb-0.5">
                  Document Date
                </label>
                <input
                  type="date"
                  value={effectiveDate}
                  onChange={(e) => {
                    setEffectiveDate(e.target.value);
                    setHasUnsavedEdits(true);
                  }}
                  className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-2 py-1.5 font-mono text-[11.5px]"
                />
              </div>
            </div>

            {docType === "receipt" && (
              <>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10.5px] text-galla-ink-soft mb-0.5">
                      Period Start
                    </label>
                    <input
                      type="date"
                      value={periodStart}
                      onChange={(e) => {
                        setPeriodStart(e.target.value);
                        setHasUnsavedEdits(true);
                      }}
                      className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-2 py-1.5 font-mono text-[11.5px]"
                    />
                  </div>
                  <div>
                    <label className="block text-[10.5px] text-galla-ink-soft mb-0.5">
                      Period End
                    </label>
                    <input
                      type="date"
                      value={periodEnd}
                      onChange={(e) => {
                        setPeriodEnd(e.target.value);
                        setHasUnsavedEdits(true);
                      }}
                      className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-2 py-1.5 font-mono text-[11.5px]"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={paymentModeLabel}
                    onChange={(e) => {
                      setPaymentModeLabel(e.target.value);
                      setHasUnsavedEdits(true);
                    }}
                    className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-2 py-1.5 text-[12px]"
                  >
                    {PAYMENT_MODE_OPTIONS.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                  <input
                    type="date"
                    value={paymentDate}
                    onChange={(e) => {
                      setPaymentDate(e.target.value);
                      setHasUnsavedEdits(true);
                    }}
                    className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-2 py-1.5 font-mono text-[11.5px]"
                  />
                </div>
                <input
                  type="text"
                  value={transactionRef}
                  onChange={(e) => {
                    setTransactionRef(e.target.value);
                    setHasUnsavedEdits(true);
                  }}
                  placeholder="UTR / Payment reference"
                  className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-2.5 py-1.5 text-[12px]"
                />
              </>
            )}
          </div>
        </div>

        {/* Right: Live A4 Preview Sheet */}
        <div className="lg:col-span-8 rounded-[10px] border border-galla-line bg-galla-paper/80 p-3 sm:p-5">
          <div className="rounded-[8px] border border-galla-line bg-white overflow-hidden shadow-xs">
            <iframe
              ref={iframeRef}
              title="Legal Document Live Preview"
              srcDoc={previewHtml}
              className="w-full h-[78vh] min-h-[680px] bg-white border-0"
            />
          </div>
        </div>
      </div>
    </div>
  );
}
