"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  X,
  Calendar,
  History,
  Layers,
  Loader2,
  Unlock,
  ExternalLink,
  SlidersHorizontal,
  Ban,
  CheckCircle2,
  Zap,
  RotateCcw,
  FileSignature,
  ReceiptIndianRupee,
  MessageSquare,
  Send,
} from "lucide-react";
import type { DocumentKind } from "@/components/hq/modals/salon-document-generator-modal";
import Link from "next/link";
import { extractGooglePlaceIdOrUrl } from "@/lib/utils";
import {
  getSalonDetailsAction,
  saveTenantWhatsappConfigAction,
  testTenantWhatsappConfigAction,
  toggleTenantFeatureAction,
  unlockTenantLoginRateLimitAction,
} from "@/app/hq/actions";
import {
  RefundEventModal,
  type RefundableEventTarget,
} from "@/components/hq/modals/refund-event-modal";

interface FeatureCatalogRow {
  key: string;
  name: string;
  description: string;
  category: string;
  accessType: "core_all" | "plan_bundled" | "paid_addon";
  defaultAddonPriceInr: number;
  billingCycle: "monthly" | "yearly" | "one_time" | "included";
  rolloutStage: "disabled" | "beta" | "live";
}

interface ResolvedFeatureEntry {
  key: string;
  enabled: boolean;
  source: string;
  priceOverrideInr: number | null;
  expiresAt: string | null;
  note: string | null;
}

interface SalonDetails {
  salon: {
    _id: string;
    name: string;
    slug: string;
    tenantCode: string;
    phone: string;
    address: string;
    gstin: string;
    hasGstin: boolean;
    googleReviewUrl?: string;
    status: string;
    suspendedReason: string | null;
    planType: string;
    planKey: string;
    planExpiresAt: string | null;
    currency: string;
    createdAt: string;
    ownerEmail: string;
    lastRoleLoginAt: string | null;
    whatsappConfig?: {
      enabled: boolean;
      wabaId: string;
      phoneNumberId: string;
      displayPhoneNumber: string;
      textTemplateName: string;
      imageTemplateName: string;
      templateLanguage: string;
      hasToken: boolean;
      connectedAt: string | null;
    };
  };
  featuresCatalog: FeatureCatalogRow[];
  resolvedFeatures: Record<string, ResolvedFeatureEntry>;
  subscriptionEvents: Array<{
    _id: string;
    action: string;
    planType: string;
    planKey: string | null;
    previousPlanType: string | null;
    featureKey: string | null;
    relatedEventId?: string | null;
    refundedAmountInr?: number;
    periodStart: string;
    periodEnd: string | null;
    durationDays: number | null;
    amountPaid: number | null;
    paymentMode: string | null;
    paymentNote: string | null;
    recordedBy: string;
    createdAt: string;
  }>;
}

interface Props {
  tenantId: string | null;
  onClose: () => void;
  onRecharge: (tenantId: string) => void;
  onManagePlan: (tenantId: string) => void;
  onImpersonate: (tenantId: string) => void;
  onToggleStatus: (tenantId: string, suspend: boolean) => void;
  onGenerateDocument?: (
    tenantId: string,
    docType: DocumentKind,
    eventId?: string | null,
  ) => void;
  onToast: (message: string, tone?: "success" | "error") => void;
  onMutated?: () => void;
}

type DrawerTab = "overview" | "features" | "history";

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return "Lifetime";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function SalonDetailsDrawer({
  tenantId,
  onClose,
  onRecharge,
  onManagePlan,
  onImpersonate,
  onToggleStatus,
  onGenerateDocument,
  onToast,
  onMutated,
}: Props) {
  const [activeTab, setActiveTab] = useState<DrawerTab>("overview");
  const [loading, setLoading] = useState(false);
  const [unlocking, setUnlocking] = useState(false);
  const [togglingKey, setTogglingKey] = useState<string | null>(null);
  const [billingKey, setBillingKey] = useState<string | null>(null);
  const [addonChargeAmt, setAddonChargeAmt] = useState("");
  const [addonChargeMode, setAddonChargeMode] = useState<
    "upi" | "bank_transfer" | "cash" | "card" | "complimentary"
  >("upi");
  const [addonNote, setAddonNote] = useState("");
  const [details, setDetails] = useState<SalonDetails | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refundTarget, setRefundTarget] = useState<RefundableEventTarget | null>(
    null,
  );
  const [waEnabled, setWaEnabled] = useState(false);
  const [waWabaId, setWaWabaId] = useState("");
  const [waPhoneNumberId, setWaPhoneNumberId] = useState("");
  const [waDisplayPhone, setWaDisplayPhone] = useState("");
  const [waToken, setWaToken] = useState("");
  const [waTextTemplate, setWaTextTemplate] = useState("salon_offer_text");
  const [waImageTemplate, setWaImageTemplate] = useState("salon_offer_image");
  const [waTemplateLang, setWaTemplateLang] = useState("en");
  const [waHasSavedToken, setWaHasSavedToken] = useState(false);
  const [waTestPhone, setWaTestPhone] = useState("");
  const [waSaving, setWaSaving] = useState(false);
  const [waTesting, setWaTesting] = useState(false);

  const loadDetails = useCallback(async (id: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await getSalonDetailsAction(id);
      if (res.success && res.details) {
        const loaded = res.details as SalonDetails;
        setDetails(loaded);
        const wc = loaded.salon.whatsappConfig;
        setWaEnabled(Boolean(wc?.enabled));
        setWaWabaId(wc?.wabaId || "");
        setWaPhoneNumberId(wc?.phoneNumberId || "");
        setWaDisplayPhone(wc?.displayPhoneNumber || "");
        setWaTextTemplate(wc?.textTemplateName || "salon_offer_text");
        setWaImageTemplate(wc?.imageTemplateName || "salon_offer_image");
        setWaTemplateLang(wc?.templateLanguage || "en");
        setWaHasSavedToken(Boolean(wc?.hasToken));
        setWaToken("");
        setWaTestPhone(loaded.salon.phone || "");
      } else {
        setError(res.error || "Unable to load salon details.");
      }
    } catch {
      setError("Network error loading salon details.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!tenantId) {
      setDetails(null);
      setActiveTab("overview");
      setBillingKey(null);
      return;
    }
    loadDetails(tenantId);
  }, [tenantId, loadDetails]);

  if (!tenantId) return null;

  const handleUnlockRateLimit = async () => {
    setUnlocking(true);
    try {
      const res = await unlockTenantLoginRateLimitAction(tenantId);
      if (res.success) {
        onToast("Cleared login & PIN rate-limit locks for this salon.");
      } else {
        onToast(res.error || "Failed to clear locks.", "error");
      }
    } catch {
      onToast("Network error while clearing locks.", "error");
    } finally {
      setUnlocking(false);
    }
  };

  const handleFeatureSwitch = async (feat: FeatureCatalogRow, nextEnabled: boolean) => {
    // If enabling a paid add-on, open inline charge confirm unless already open
    if (nextEnabled && feat.accessType === "paid_addon" && billingKey !== feat.key) {
      setBillingKey(feat.key);
      setAddonChargeAmt(String(feat.defaultAddonPriceInr || 0));
      setAddonChargeMode(feat.defaultAddonPriceInr > 0 ? "upi" : "complimentary");
      setAddonNote("");
      return;
    }

    setTogglingKey(feat.key);
    try {
      const chargeNum =
        nextEnabled && billingKey === feat.key && addonChargeAmt.trim()
          ? Number(addonChargeAmt)
          : undefined;
      const res = await toggleTenantFeatureAction({
        tenantId,
        featureKey: feat.key,
        enabled: nextEnabled,
        source: feat.accessType === "plan_bundled" ? "plan" : "addon",
        priceOverrideInr:
          typeof chargeNum === "number" && !Number.isNaN(chargeNum)
            ? chargeNum
            : null,
        recordBillingAmount:
          typeof chargeNum === "number" && !Number.isNaN(chargeNum)
            ? chargeNum
            : null,
        paymentMode: billingKey === feat.key ? addonChargeMode : null,
        note: addonNote.trim() || null,
      });

      if (res.success) {
        setBillingKey(null);
        onToast(
          `${feat.name} ${nextEnabled ? "enabled" : "disabled"} for ${details?.salon.name || "salon"}.`,
        );
        await loadDetails(tenantId);
        onMutated?.();
      } else {
        onToast(res.error || "Failed to update feature.", "error");
      }
    } catch {
      onToast("Network error toggling feature.", "error");
    } finally {
      setTogglingKey(null);
    }
  };

  const handleSaveWhatsappConfig = async () => {
    setWaSaving(true);
    try {
      const res = await saveTenantWhatsappConfigAction({
        tenantId,
        enabled: waEnabled,
        wabaId: waWabaId,
        phoneNumberId: waPhoneNumberId,
        displayPhoneNumber: waDisplayPhone,
        accessToken: waToken,
        textTemplateName: waTextTemplate,
        imageTemplateName: waImageTemplate,
        templateLanguage: waTemplateLang,
      });
      if (res.success) {
        onToast("WhatsApp WABA settings saved cleanly.");
        setWaToken("");
        await loadDetails(tenantId);
        onMutated?.();
      } else {
        onToast(res.error || "Failed to save WhatsApp config.", "error");
      }
    } catch {
      onToast("Network error saving WhatsApp config.", "error");
    } finally {
      setWaSaving(false);
    }
  };

  const handleTestWhatsappConnection = async () => {
    setWaTesting(true);
    try {
      const res = await testTenantWhatsappConfigAction({
        tenantId,
        testPhone: waTestPhone,
        phoneNumberId: waPhoneNumberId,
        accessToken: waToken,
        templateName: waTextTemplate,
        templateLanguage: waTemplateLang,
      });
      if (res.success) {
        onToast(`Test message sent! Meta Message ID: ${res.messageId}`);
      } else {
        onToast(res.error || "Meta WhatsApp test failed.", "error");
      }
    } catch {
      onToast("Network error running WhatsApp test.", "error");
    } finally {
      setWaTesting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end font-sans">
      <div
        className="fixed inset-0 bg-galla-ink/40 backdrop-blur-xs"
        onClick={onClose}
      />
      <div className="relative z-10 flex h-full w-full max-w-lg flex-col bg-white shadow-2xl border-l border-galla-line">
        {/* Sticky Header */}
        <div className="border-b border-galla-line px-5 pt-4 pb-0 shrink-0">
          <div className="flex items-start justify-between gap-3 mb-3">
            <div className="min-w-0">
              <h2 className="text-[17px] font-bold text-galla-ink truncate">
                {details?.salon.name || "Salon Details"}
              </h2>
              {details && (
                <div className="mt-1 flex flex-wrap items-center gap-2 text-[12px] text-galla-ink-soft">
                  <span className="font-mono font-semibold text-galla-ink">
                    {details.salon.tenantCode || "NO-CODE"}
                  </span>
                  <span>•</span>
                  <span className="capitalize">{details.salon.planKey}</span>
                  <span>•</span>
                  <span className="capitalize font-medium text-galla-ink">
                    {details.salon.status}
                  </span>
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-[6px] p-1.5 text-galla-ink-soft hover:bg-galla-paper hover:text-galla-ink cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {/* Drawer Tabs */}
          <div className="flex items-center gap-1 overflow-x-auto">
            {[
              { id: "overview" as const, label: "Overview", icon: Calendar },
              {
                id: "features" as const,
                label: "Features & Add-Ons",
                icon: Layers,
              },
              { id: "history" as const, label: "Plan History", icon: History },
            ].map((t) => {
              const Icon = t.icon;
              const active = activeTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTab(t.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-2.5 text-[12.5px] font-semibold border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                    active
                      ? "border-galla-teal text-galla-teal"
                      : "border-transparent text-galla-ink-soft hover:text-galla-ink"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {t.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {loading && (
            <div className="flex items-center justify-center py-16 text-galla-ink-soft gap-2 text-[13px]">
              <Loader2 className="h-4 w-4 animate-spin" />
              Loading salon details...
            </div>
          )}

          {error && !loading && (
            <div className="rounded-[8px] border border-red-200 bg-red-50 p-4 text-[13px] text-red-800">
              {error}
            </div>
          )}

          {details && !loading && activeTab === "overview" && (
            <>
              <div className="rounded-[8px] border border-galla-line bg-galla-paper p-4 space-y-3">
                <h3 className="text-[11px] font-bold uppercase tracking-wider text-galla-ink-soft">
                  Registration &amp; Account Info
                </h3>
                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[12.5px]">
                  <div>
                    <dt className="text-galla-ink-soft text-[11px]">Registered On</dt>
                    <dd className="font-semibold text-galla-ink mt-0.5">
                      {formatDateTime(details.salon.createdAt)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-galla-ink-soft text-[11px]">Plan Expires</dt>
                    <dd className="font-semibold text-galla-ink mt-0.5">
                      {formatShortDate(details.salon.planExpiresAt)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-galla-ink-soft text-[11px]">Owner Email</dt>
                    <dd className="font-medium text-galla-ink mt-0.5 break-all">
                      {details.salon.ownerEmail || "—"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-galla-ink-soft text-[11px]">Phone</dt>
                    <dd className="font-medium text-galla-ink mt-0.5">
                      {details.salon.phone || "—"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-galla-ink-soft text-[11px]">GSTIN</dt>
                    <dd className="font-mono font-medium text-galla-ink mt-0.5">
                      {details.salon.hasGstin ? details.salon.gstin : "Not set"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-galla-ink-soft text-[11px]">Last Shop Activity</dt>
                    <dd className="font-medium text-galla-ink mt-0.5">
                      {formatDateTime(details.salon.lastRoleLoginAt)}
                    </dd>
                  </div>
                  <div className="sm:col-span-2">
                    <dt className="text-galla-ink-soft text-[11px]">Google Review Link</dt>
                    <dd className="font-medium text-galla-ink mt-0.5 flex items-center justify-between gap-2 flex-wrap">
                      {details.salon.googleReviewUrl ? (
                        <>
                          <span className="font-mono text-[12px] truncate max-w-[260px]">
                            {extractGooglePlaceIdOrUrl(details.salon.googleReviewUrl)}
                          </span>
                          <a
                            href={details.salon.googleReviewUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-galla-teal hover:underline"
                          >
                            <span>Test Link</span>
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        </>
                      ) : (
                        <span className="text-galla-ink-soft">
                          Not configured (click Edit Profile / PINs)
                        </span>
                      )}
                    </dd>
                  </div>
                </dl>
              </div>

              {/* Action Strip */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => onRecharge(details.salon._id)}
                  className="col-span-2 inline-flex items-center justify-center gap-1.5 rounded-[6px] bg-galla-teal px-3 py-2.5 text-[12.5px] font-semibold text-white hover:bg-galla-teal/90 cursor-pointer shadow-xs"
                >
                  <Zap className="h-3.5 w-3.5" />
                  Recharge / Extend Subscription
                </button>
                <button
                  type="button"
                  onClick={() => onManagePlan(details.salon._id)}
                  className="inline-flex items-center justify-center gap-1.5 rounded-[6px] border border-galla-line bg-white px-3 py-2 text-[12px] font-semibold text-galla-ink hover:bg-galla-paper cursor-pointer"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5 text-galla-teal" />
                  Edit Profile / PINs
                </button>
                <button
                  type="button"
                  onClick={() => onImpersonate(details.salon._id)}
                  className="inline-flex items-center justify-center gap-1.5 rounded-[6px] border border-galla-line bg-white px-3 py-2 text-[12px] font-semibold text-galla-ink hover:bg-galla-paper cursor-pointer"
                >
                  <ExternalLink className="h-3.5 w-3.5 text-galla-teal" />
                  Support Access
                </button>
                {onGenerateDocument && (
                  <>
                    <button
                      type="button"
                      onClick={() => onGenerateDocument(details.salon._id, "agreement")}
                      className="inline-flex items-center justify-center gap-1.5 rounded-[6px] border border-galla-line bg-white px-3 py-2 text-[12px] font-semibold text-galla-ink hover:bg-galla-paper cursor-pointer"
                    >
                      <FileSignature className="h-3.5 w-3.5 text-galla-teal" />
                      Generate Agreement
                    </button>
                    <button
                      type="button"
                      onClick={() => onGenerateDocument(details.salon._id, "receipt")}
                      className="inline-flex items-center justify-center gap-1.5 rounded-[6px] border border-galla-line bg-white px-3 py-2 text-[12px] font-semibold text-galla-ink hover:bg-galla-paper cursor-pointer"
                    >
                      <ReceiptIndianRupee className="h-3.5 w-3.5 text-galla-teal" />
                      Generate Bill
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={handleUnlockRateLimit}
                  disabled={unlocking}
                  className="inline-flex items-center justify-center gap-1.5 rounded-[6px] border border-galla-line bg-white px-3 py-2 text-[12px] font-semibold text-galla-ink hover:bg-galla-paper disabled:opacity-60 cursor-pointer"
                >
                  <Unlock className="h-3.5 w-3.5 text-galla-ink-soft" />
                  {unlocking ? "Unlocking..." : "Unlock Login"}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onToggleStatus(
                      details.salon._id,
                      details.salon.status !== "suspended",
                    )
                  }
                  className={`inline-flex items-center justify-center gap-1.5 rounded-[6px] px-3 py-2 text-[12px] font-semibold cursor-pointer ${
                    details.salon.status === "suspended"
                      ? "bg-galla-sage text-white hover:bg-galla-sage/90"
                      : "border border-galla-brick/30 bg-galla-brick-soft text-galla-brick hover:bg-galla-brick/15"
                  }`}
                >
                  {details.salon.status === "suspended" ? (
                    <>
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Reactivate
                    </>
                  ) : (
                    <>
                      <Ban className="h-3.5 w-3.5" />
                      Suspend
                    </>
                  )}
                </button>
              </div>
            </>
          )}

          {details && !loading && activeTab === "features" && (
            <div className="space-y-3">
              <p className="text-[12px] text-galla-ink-soft">
                Toggle optional add-ons or beta features for{" "}
                <strong className="text-galla-ink">{details.salon.name}</strong>.
                Changes sync to the salon dashboard immediately.
              </p>

              {details.featuresCatalog.length === 0 ? (
                <div className="rounded-[8px] border border-dashed border-galla-line bg-galla-paper/50 p-5 text-center space-y-2">
                  <p className="text-[12.5px] text-galla-ink-soft">
                    No feature toggles or paid add-ons registered yet.
                  </p>
                  <Link
                    href="/subscriptions?tab=features"
                    className="inline-block text-[12px] font-semibold text-galla-teal hover:underline"
                  >
                    + Register Add-Ons in Subscriptions →
                  </Link>
                </div>
              ) : null}

              {details.featuresCatalog.map((feat) => {
                const state = details.resolvedFeatures[feat.key];
                const isEnabled = Boolean(state?.enabled);
                const isCore = feat.accessType === "core_all";
                const busy = togglingKey === feat.key;
                const showBillingPrompt = billingKey === feat.key;

                return (
                  <div
                    key={feat.key}
                    className="rounded-[8px] border border-galla-line bg-white p-3.5 space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-[13px] font-bold text-galla-ink">
                            {feat.name}
                          </span>
                          <span className="rounded bg-galla-paper border border-galla-line px-1.5 py-0.2 font-mono text-[10.5px] text-galla-ink-soft">
                            {feat.accessType === "core_all"
                              ? "Core"
                              : feat.accessType === "plan_bundled"
                                ? "Plan Bundled"
                                : `₹${feat.defaultAddonPriceInr}/${feat.billingCycle}`}
                          </span>
                          {feat.rolloutStage === "beta" && (
                            <span className="rounded bg-galla-brass-soft px-1.5 py-0.2 text-[10px] font-semibold text-galla-brass uppercase">
                              Beta
                            </span>
                          )}
                        </div>
                        <p className="text-[11.5px] text-galla-ink-soft mt-1">
                          {feat.description}
                        </p>
                      </div>

                      <button
                        type="button"
                        disabled={isCore || busy}
                        onClick={() => handleFeatureSwitch(feat, !isEnabled)}
                        aria-label={`Toggle ${feat.name}`}
                        className={`relative inline-flex h-6 w-11 shrink-0 rounded-full border-2 border-transparent transition-colors cursor-pointer disabled:opacity-50 ${
                          isEnabled ? "bg-galla-teal" : "bg-galla-line"
                        }`}
                      >
                        <span
                          className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                            isEnabled ? "translate-x-5" : "translate-x-0"
                          }`}
                        />
                      </button>
                    </div>

                    {showBillingPrompt && (
                      <div className="rounded-[6px] border border-galla-line bg-galla-paper p-3 space-y-2.5">
                        <p className="text-[11.5px] font-semibold text-galla-ink">
                          Record Add-On Fee (₹)
                        </p>
                        <div className="grid grid-cols-2 gap-2">
                          <input
                            type="number"
                            min={0}
                            value={addonChargeAmt}
                            onChange={(e) => setAddonChargeAmt(e.target.value)}
                            className="rounded-[6px] border border-galla-line bg-white px-2.5 py-1.5 font-mono text-[12.5px] text-galla-ink focus:border-galla-teal focus:outline-none"
                          />
                          <select
                            value={addonChargeMode}
                            onChange={(e) =>
                              setAddonChargeMode(
                                e.target.value as
                                  | "upi"
                                  | "bank_transfer"
                                  | "cash"
                                  | "card"
                                  | "complimentary",
                              )
                            }
                            className="rounded-[6px] border border-galla-line bg-white px-2.5 py-1.5 text-[12px] text-galla-ink focus:border-galla-teal focus:outline-none"
                          >
                            <option value="upi">UPI</option>
                            <option value="bank_transfer">Bank</option>
                            <option value="card">Card</option>
                            <option value="cash">Cash</option>
                            <option value="complimentary">Free / Promo</option>
                          </select>
                        </div>
                        <input
                          type="text"
                          value={addonNote}
                          onChange={(e) => setAddonNote(e.target.value)}
                          placeholder="Billing note (optional)"
                          className="w-full rounded-[6px] border border-galla-line bg-white px-2.5 py-1.5 text-[12px] text-galla-ink focus:border-galla-teal focus:outline-none"
                        />
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setBillingKey(null)}
                            className="rounded-[5px] border border-galla-line bg-white px-2.5 py-1 text-[11.5px] font-medium text-galla-ink-soft cursor-pointer"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleFeatureSwitch(feat, true)}
                            className="rounded-[5px] bg-galla-teal px-3 py-1 text-[11.5px] font-semibold text-white hover:bg-galla-teal/90 cursor-pointer"
                          >
                            {busy ? "Saving..." : "Enable Add-On"}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}

              {/* Meta WABA Client-Billed Offer Broadcast Credentials */}
              <div className="rounded-[8px] border border-galla-line bg-galla-paper/60 p-4 space-y-3 mt-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-1.5">
                      <MessageSquare className="h-4 w-4 text-galla-teal" />
                      <h4 className="text-[13px] font-bold text-galla-ink">
                        WhatsApp Offer Broadcasts (Client WABA)
                      </h4>
                    </div>
                    <p className="text-[11px] text-galla-ink-soft mt-0.5">
                      Uses the salon&apos;s own Meta Business account &amp; billing card. Also enable the{" "}
                      <span className="font-mono font-semibold text-galla-ink">whatsapp_offers</span>{" "}
                      ₹1,000/yr add-on above.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setWaEnabled((v) => !v)}
                    aria-label="Toggle WABA connection enabled"
                    className={`relative inline-flex h-6 w-11 shrink-0 rounded-full border-2 border-transparent transition-colors cursor-pointer ${
                      waEnabled ? "bg-galla-teal" : "bg-galla-line"
                    }`}
                  >
                    <span
                      className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                        waEnabled ? "translate-x-5" : "translate-x-0"
                      }`}
                    />
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[10.5px] font-semibold uppercase tracking-wide text-galla-ink-soft mb-1">
                      WABA ID
                    </label>
                    <input
                      type="text"
                      value={waWabaId}
                      onChange={(e) => setWaWabaId(e.target.value)}
                      placeholder="e.g. 102938475610"
                      className="w-full rounded-[6px] border border-galla-line bg-white px-2.5 py-1.5 font-mono text-[12px] text-galla-ink focus:border-galla-teal focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[10.5px] font-semibold uppercase tracking-wide text-galla-ink-soft mb-1">
                      Phone Number ID
                    </label>
                    <input
                      type="text"
                      value={waPhoneNumberId}
                      onChange={(e) => setWaPhoneNumberId(e.target.value)}
                      placeholder="e.g. 412345678901"
                      className="w-full rounded-[6px] border border-galla-line bg-white px-2.5 py-1.5 font-mono text-[12px] text-galla-ink focus:border-galla-teal focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[10.5px] font-semibold uppercase tracking-wide text-galla-ink-soft mb-1">
                      Display WhatsApp Number
                    </label>
                    <input
                      type="text"
                      value={waDisplayPhone}
                      onChange={(e) => setWaDisplayPhone(e.target.value)}
                      placeholder="+91 98765 43210"
                      className="w-full rounded-[6px] border border-galla-line bg-white px-2.5 py-1.5 font-mono text-[12px] text-galla-ink focus:border-galla-teal focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[10.5px] font-semibold uppercase tracking-wide text-galla-ink-soft mb-1">
                      Template Language Code
                    </label>
                    <input
                      type="text"
                      value={waTemplateLang}
                      onChange={(e) => setWaTemplateLang(e.target.value)}
                      placeholder="en"
                      className="w-full rounded-[6px] border border-galla-line bg-white px-2.5 py-1.5 font-mono text-[12px] text-galla-ink focus:border-galla-teal focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[10.5px] font-semibold uppercase tracking-wide text-galla-ink-soft mb-1">
                      Text Offer Template
                    </label>
                    <input
                      type="text"
                      value={waTextTemplate}
                      onChange={(e) => setWaTextTemplate(e.target.value)}
                      placeholder="salon_offer_text"
                      className="w-full rounded-[6px] border border-galla-line bg-white px-2.5 py-1.5 font-mono text-[12px] text-galla-ink focus:border-galla-teal focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[10.5px] font-semibold uppercase tracking-wide text-galla-ink-soft mb-1">
                      Image Offer Template
                    </label>
                    <input
                      type="text"
                      value={waImageTemplate}
                      onChange={(e) => setWaImageTemplate(e.target.value)}
                      placeholder="salon_offer_image"
                      className="w-full rounded-[6px] border border-galla-line bg-white px-2.5 py-1.5 font-mono text-[12px] text-galla-ink focus:border-galla-teal focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[10.5px] font-semibold uppercase tracking-wide text-galla-ink-soft mb-1">
                    Permanent System User Token {waHasSavedToken ? "(Saved · AES-256-GCM)" : ""}
                  </label>
                  <input
                    type="password"
                    autoComplete="off"
                    value={waToken}
                    onChange={(e) => setWaToken(e.target.value)}
                    placeholder={
                      waHasSavedToken
                        ? "Encrypted token stored — enter new token only to rotate"
                        : "Paste Meta permanent access token"
                    }
                    className="w-full rounded-[6px] border border-galla-line bg-white px-2.5 py-1.5 font-mono text-[12px] text-galla-ink focus:border-galla-teal focus:outline-none"
                  />
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center gap-2 pt-1 border-t border-galla-line/70">
                  <input
                    type="tel"
                    value={waTestPhone}
                    onChange={(e) => setWaTestPhone(e.target.value)}
                    placeholder="Test recipient phone (+91...)"
                    className="flex-1 rounded-[6px] border border-galla-line bg-white px-2.5 py-1.5 font-mono text-[12px] text-galla-ink focus:border-galla-teal focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={waTesting}
                    onClick={handleTestWhatsappConnection}
                    className="inline-flex items-center justify-center gap-1 rounded-[6px] border border-galla-line bg-white px-3 py-1.5 text-[12px] font-semibold text-galla-ink hover:bg-galla-paper disabled:opacity-60 cursor-pointer shrink-0"
                  >
                    <Send className="h-3.5 w-3.5 text-galla-teal" />
                    {waTesting ? "Testing..." : "Send Test"}
                  </button>
                  <button
                    type="button"
                    disabled={waSaving}
                    onClick={handleSaveWhatsappConfig}
                    className="inline-flex items-center justify-center gap-1 rounded-[6px] bg-galla-teal px-3.5 py-1.5 text-[12px] font-semibold text-white hover:bg-galla-teal/90 disabled:opacity-60 cursor-pointer shrink-0"
                  >
                    {waSaving ? "Saving..." : "Save WABA"}
                  </button>
                </div>
              </div>
            </div>
          )}

          {details && !loading && activeTab === "history" && (
            <div className="space-y-2.5">
              {details.subscriptionEvents.length === 0 ? (
                <p className="rounded-[8px] border border-dashed border-galla-line p-5 text-[12.5px] text-galla-ink-soft text-center">
                  No subscription events recorded yet for this salon.
                </p>
              ) : (
                details.subscriptionEvents.map((ev) => {
                  const paid = Number(ev.amountPaid || 0);
                  const refunded = Number(ev.refundedAmountInr || 0);
                  const canRefund =
                    ev.action !== "refunded" && paid > 0 && paid - refunded > 0;

                  return (
                    <div
                      key={ev._id}
                      className="rounded-[8px] border border-galla-line bg-white p-3 text-[12.5px] space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold capitalize text-galla-ink">
                          {ev.action.replace(/_/g, " ")} •{" "}
                          {ev.featureKey || ev.planKey || ev.planType}
                        </span>
                        <span className="text-[11px] font-mono text-galla-ink-soft">
                          {formatDateTime(ev.createdAt)}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-galla-ink-soft">
                        <div className="flex flex-wrap gap-x-3 gap-y-1">
                          <span>
                            {formatShortDate(ev.periodStart)} →{" "}
                            {formatShortDate(ev.periodEnd)}
                          </span>
                          {ev.durationDays ? <span>({ev.durationDays}d)</span> : null}
                          {typeof ev.amountPaid === "number" ? (
                            <span
                              className={`font-mono font-semibold ${
                                ev.action === "refunded"
                                  ? "text-galla-brick"
                                  : "text-galla-sage"
                              }`}
                            >
                              {ev.action === "refunded" ? "-" : ""}₹
                              {ev.amountPaid.toLocaleString("en-IN")}
                              {ev.paymentMode ? ` (${ev.paymentMode})` : ""}
                            </span>
                          ) : null}
                          {refunded > 0 && (
                            <span className="rounded bg-galla-brick-soft px-1.5 py-0.2 font-mono text-[10.5px] font-semibold text-galla-brick">
                              Refunded ₹{refunded.toLocaleString("en-IN")}
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {onGenerateDocument && ev.action !== "refunded" && (
                            <button
                              type="button"
                              onClick={() =>
                                onGenerateDocument(details.salon._id, "receipt", ev._id)
                              }
                              className="inline-flex items-center gap-1 rounded-[5px] border border-galla-line bg-white px-2 py-1 text-[11px] font-semibold text-galla-ink hover:bg-galla-paper cursor-pointer"
                            >
                              <ReceiptIndianRupee className="h-3 w-3 text-galla-teal" />
                              Bill
                            </button>
                          )}
                          {canRefund && (
                            <button
                              type="button"
                              onClick={() =>
                                setRefundTarget({
                                  _id: ev._id,
                                  tenantName: details.salon.name,
                                  action: ev.action,
                                  planType: ev.planType,
                                  planKey: ev.planKey,
                                  featureKey: ev.featureKey,
                                  durationDays: ev.durationDays,
                                  amountPaid: ev.amountPaid,
                                  refundedAmountInr: ev.refundedAmountInr,
                                  paymentMode: ev.paymentMode,
                                })
                              }
                              className="inline-flex items-center gap-1 rounded-[5px] border border-galla-brick/30 bg-galla-brick-soft px-2 py-1 text-[11px] font-semibold text-galla-brick hover:bg-galla-brick/15 cursor-pointer"
                            >
                              <RotateCcw className="h-3 w-3" />
                              Refund
                            </button>
                          )}
                        </div>
                      </div>
                      {ev.paymentNote && (
                        <p className="text-[11.5px] text-galla-ink-soft italic">
                          {ev.paymentNote}
                        </p>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>
      </div>

      <RefundEventModal
        isOpen={Boolean(refundTarget)}
        event={refundTarget}
        onClose={() => setRefundTarget(null)}
        onSuccess={async (msg) => {
          onToast(msg, "success");
          if (tenantId) await loadDetails(tenantId);
          onMutated?.();
        }}
      />
    </div>
  );
}
