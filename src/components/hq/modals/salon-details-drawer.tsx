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
  Trash2,
  ShieldAlert,
} from "lucide-react";
import type { DocumentKind } from "@/components/hq/modals/salon-document-generator-modal";
import { useUiLayer } from "@/lib/ui/layer-stack";
import { isPaidDocumentEligibleEvent } from "@/lib/subscriptions/recharge-calc";
import { FieldLabel } from "@/components/hq/field-label";
import { extractGooglePlaceIdOrUrl } from "@/lib/utils";
import {
  getSalonDetailsAction,
  hardDeleteExpiredTenantAction,
  saveTenantWhatsappConfigAction,
  testTenantWhatsappConfigAction,
  toggleTenantFeatureAction,
  unlockTenantLoginRateLimitAction,
  updateTenantModulesAction,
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
    planName?: string;
    planExpiresAt: string | null;
    enabledModules?: { shop: boolean; academy: boolean };
    masterAgreementRef?: string | null;
    masterAgreementEffectiveDate?: string | null;
    pendingPlan?: {
      planType: "trial" | "active";
      planKey: string;
      planName: string;
      startsAt: string;
      expiresAt: string;
    } | null;
    expiredDays?: number | null;
    isEligibleForHardDelete?: boolean;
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
      festivalTextTemplateName?: string;
      festivalImageTemplateName?: string;
      academyRescheduleTemplateName?: string;
      academyHolidayTemplateName?: string;
      templateLanguage: string;
      hasToken: boolean;
      connectedAt: string | null;
    };
    referralRewardCount?: number;
    referredBySalon?: {
      _id: string;
      name: string;
      tenantCode: string;
    } | null;
    referredSalons?: Array<{
      _id: string;
      name: string;
      tenantCode: string;
      planKey: string;
      status: string;
      createdAt: string;
    }>;
  };
  usageCounts?: {
    ordersCount: number;
    productsCount: number;
    servicesCount: number;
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
    agreementRef?: string | null;
    receiptRef?: string | null;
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
  refreshKey?: number;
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
  if (!iso) return "—";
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
  refreshKey = 0,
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
  const [waFestivalTextTemplate, setWaFestivalTextTemplate] = useState(
    "salon_festival_greeting",
  );
  const [waFestivalImageTemplate, setWaFestivalImageTemplate] = useState(
    "salon_festival_poster",
  );
  const [waAcademyRescheduleTemplate, setWaAcademyRescheduleTemplate] = useState(
    "academy_batch_reschedule",
  );
  const [waAcademyHolidayTemplate, setWaAcademyHolidayTemplate] = useState(
    "academy_holiday_notice",
  );
  const [waTestTemplateChoice, setWaTestTemplateChoice] = useState<
    "offer_text" | "festival_greeting" | "academy_reschedule" | "academy_holiday"
  >("offer_text");
  const [waTemplateLang, setWaTemplateLang] = useState("en");
  const [waHasSavedToken, setWaHasSavedToken] = useState(false);
  const [waTestPhone, setWaTestPhone] = useState("");
  const [waSaving, setWaSaving] = useState(false);
  const [waTesting, setWaTesting] = useState(false);
  const [hardDeleteOpen, setHardDeleteOpen] = useState(false);
  const [hardDeleteConfirmText, setHardDeleteConfirmText] = useState("");
  const [hardDeleting, setHardDeleting] = useState(false);
  const [savingModules, setSavingModules] = useState(false);

  useUiLayer(Boolean(tenantId), onClose, {
    disabled: hardDeleting || unlocking || togglingKey !== null,
  });
  useUiLayer(Boolean(tenantId) && hardDeleteOpen, () => {
    setHardDeleteOpen(false);
    setHardDeleteConfirmText("");
  }, {
    disabled: hardDeleting,
  });
  useUiLayer(Boolean(tenantId) && Boolean(billingKey), () => setBillingKey(null), {
    disabled: togglingKey !== null,
  });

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
        setWaFestivalTextTemplate(
          wc?.festivalTextTemplateName || "salon_festival_greeting",
        );
        setWaFestivalImageTemplate(
          wc?.festivalImageTemplateName || "salon_festival_poster",
        );
        setWaAcademyRescheduleTemplate(
          wc?.academyRescheduleTemplateName || "academy_batch_reschedule",
        );
        setWaAcademyHolidayTemplate(
          wc?.academyHolidayTemplateName || "academy_holiday_notice",
        );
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
      setHardDeleteOpen(false);
      setHardDeleteConfirmText("");
      return;
    }
    setHardDeleteOpen(false);
    setHardDeleteConfirmText("");
    loadDetails(tenantId);
  }, [tenantId, loadDetails]);

  useEffect(() => {
    if (tenantId && refreshKey > 0) {
      loadDetails(tenantId);
    }
  }, [refreshKey, tenantId, loadDetails]);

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
    // When adding an add-on mid-plan onto an existing store, confirm remaining plan duration & decided price
    if (nextEnabled && billingKey !== feat.key) {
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
        source:
          typeof chargeNum === "number" && chargeNum > 0
            ? "addon"
            : feat.defaultAddonPriceInr > 0
              ? "addon"
              : "promo",
        priceOverrideInr:
          typeof chargeNum === "number" && !Number.isNaN(chargeNum)
            ? chargeNum
            : null,
        recordBillingAmount:
          typeof chargeNum === "number" && !Number.isNaN(chargeNum)
            ? chargeNum
            : null,
        paymentMode: billingKey === feat.key ? addonChargeMode : null,
        expiresAt: details?.salon.planExpiresAt || null,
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

  const handleHardDelete = async () => {
    if (!tenantId || !details) return;
    setHardDeleting(true);
    try {
      const res = await hardDeleteExpiredTenantAction({
        tenantId,
        confirmationText: hardDeleteConfirmText,
      });
      if (res.success) {
        onToast(
          `Permanently deleted "${res.deletedSalonName || details.salon.name}" and all its data.`,
        );
        onMutated?.();
        onClose();
      } else {
        onToast(res.error || "Unable to permanently delete salon.", "error");
      }
    } catch {
      onToast("Network error deleting salon.", "error");
    } finally {
      setHardDeleting(false);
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
        festivalTextTemplateName: waFestivalTextTemplate,
        festivalImageTemplateName: waFestivalImageTemplate,
        academyRescheduleTemplateName: waAcademyRescheduleTemplate,
        academyHolidayTemplateName: waAcademyHolidayTemplate,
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
      const academyTitle = details?.salon.name || "Galla Academy";
      const testTargets = {
        offer_text: {
          templateName: waTextTemplate,
          bodyParams: undefined,
        },
        festival_greeting: {
          templateName: waFestivalTextTemplate,
          bodyParams: [
            "Aarav Sharma",
            "Happy Diwali",
            academyTitle,
            "May this celebration bring happiness, positivity, and new beginnings to you and your loved ones. (Test)",
          ],
        },
        academy_reschedule: {
          templateName: waAcademyRescheduleTemplate,
          bodyParams: [
            "Diya Panchal",
            academyTitle,
            "Thu, 17 Dec",
            "Bridal Morning Batch (Makeup Mastery)",
            "10:00 AM - 12:00 PM",
            "2:00 PM - 4:00 PM (Test alert)",
          ],
        },
        academy_holiday: {
          templateName: waAcademyHolidayTemplate,
          bodyParams: [
            "Diya Panchal",
            academyTitle,
            "Thu, 17 Dec",
            "all Academy classes",
            "Public Holiday (Test alert)",
          ],
        },
      }[waTestTemplateChoice];

      const res = await testTenantWhatsappConfigAction({
        tenantId,
        testPhone: waTestPhone,
        phoneNumberId: waPhoneNumberId,
        accessToken: waToken,
        templateName: testTargets.templateName,
        templateLanguage: waTemplateLang,
        bodyParams: testTargets.bodyParams,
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
    <div className="fixed inset-0 z-50 flex flex-col bg-white font-sans animate-in fade-in duration-150">
      {/* Sticky Header */}
      <div className="shrink-0 border-b border-galla-line bg-white px-4 pt-3 sm:px-6 sm:pt-4">
        <div className="mx-auto w-full max-w-6xl">
          <div className="flex items-start justify-between gap-3 mb-2.5">
            <div className="min-w-0">
              <h2 className="text-[16px] sm:text-[18px] font-bold text-galla-ink truncate">
                {details?.salon.name || "Salon Details"}
              </h2>
              {details && (
                <div className="mt-1 flex flex-wrap items-center gap-2 text-[12px] text-galla-ink-soft">
                  <span className="font-mono font-semibold text-galla-ink">
                    {details.salon.tenantCode || "NO-CODE"}
                  </span>
                  <span>•</span>
                  <span>{details.salon.planName || details.salon.planKey}</span>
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
              aria-label="Close salon details"
              className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-[6px] border border-galla-line bg-galla-surface text-galla-ink shadow-2xs transition-all hover:bg-galla-paper"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Modal Tabs */}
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
      </div>

      {/* Scrollable Full-Screen Content */}
      <div className="flex-1 min-h-0 overflow-y-auto bg-galla-paper/40 px-4 py-4 sm:px-6 sm:py-6">
        <div className="mx-auto w-full max-w-6xl space-y-5">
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
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-6 items-start">
              {/* Left: Registration & Account Info */}
              <div className="lg:col-span-7 rounded-[10px] border border-galla-line bg-white p-4 sm:p-5 space-y-3.5 shadow-2xs">
                <h3 className="text-[11px] font-bold uppercase tracking-wider text-galla-teal">
                  Registration &amp; Account Info
                </h3>
                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-[12.5px]">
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
                  {details.salon.pendingPlan && (
                    <div className="sm:col-span-2 rounded-[6px] border border-galla-teal/25 bg-galla-teal-soft/50 px-3 py-2">
                      <dt className="text-[10.5px] font-bold uppercase tracking-wide text-galla-teal">
                        Scheduled Next Plan
                      </dt>
                      <dd className="mt-0.5 text-[12.5px] font-semibold text-galla-ink">
                        {details.salon.pendingPlan.planName} &middot; Starts{" "}
                        {formatShortDate(details.salon.pendingPlan.startsAt)} →{" "}
                        {formatShortDate(details.salon.pendingPlan.expiresAt)}
                      </dd>
                    </div>
                  )}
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
                          <span className="font-mono text-[12px] break-all min-w-0">
                            {extractGooglePlaceIdOrUrl(details.salon.googleReviewUrl)}
                          </span>
                          <a
                            href={details.salon.googleReviewUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-galla-teal hover:underline shrink-0"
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
                  <div className="sm:col-span-2">
                    <dt className="text-galla-ink-soft text-[11px]">Referral Program</dt>
                    <dd className="mt-1 space-y-1 text-[12px] text-galla-ink">
                      {details.salon.referredBySalon ? (
                        <p>
                          Referred by:{" "}
                          <strong className="text-galla-teal">
                            {details.salon.referredBySalon.name}
                            {details.salon.referredBySalon.tenantCode
                              ? ` (${details.salon.referredBySalon.tenantCode})`
                              : ""}
                          </strong>
                        </p>
                      ) : (
                        <p className="text-galla-ink-soft">Direct onboarding (no referrer)</p>
                      )}
                      {details.salon.referredSalons && details.salon.referredSalons.length > 0 && (
                        <p>
                          Salons referred:{" "}
                          <strong>{details.salon.referredSalons.length}</strong> (
                          {(details.salon.referralRewardCount || details.salon.referredSalons.length) * 30}
                          d free earned) —{" "}
                          <span className="text-galla-ink-soft">
                            {details.salon.referredSalons
                              .map((r) => `${r.name}${r.tenantCode ? ` (${r.tenantCode})` : ""}`)
                              .join(", ")}
                          </span>
                        </p>
                      )}
                    </dd>
                  </div>
                  <div className="sm:col-span-2">
                    <dt className="text-galla-ink-soft text-[11px]">Active Add-Ons</dt>
                    <dd className="mt-1.5 flex flex-wrap gap-1.5">
                      {details.featuresCatalog.filter(
                        (f) => details.resolvedFeatures[f.key]?.enabled,
                      ).length === 0 ? (
                        <span className="text-[12px] text-galla-ink-soft">
                          Base Plan Only (No Add-Ons)
                        </span>
                      ) : (
                        details.featuresCatalog
                          .filter((f) => details.resolvedFeatures[f.key]?.enabled)
                          .map((f) => (
                            <span
                              key={f.key}
                              className="inline-flex items-center rounded-full bg-galla-sage-soft px-2.5 py-0.5 text-[11px] font-semibold text-galla-sage"
                            >
                              {f.name}
                            </span>
                          ))
                      )}
                    </dd>
                  </div>
                </dl>
              </div>

              {/* Right: Usage KPIs, Retention Guard & Actions */}
              <div className="lg:col-span-5 space-y-4">
                {details.usageCounts && (
                  <div className="grid grid-cols-3 gap-2.5">
                    {[
                      { label: "Orders", val: details.usageCounts.ordersCount },
                      { label: "Products", val: details.usageCounts.productsCount },
                      { label: "Services", val: details.usageCounts.servicesCount },
                    ].map((stat) => (
                      <div
                        key={stat.label}
                        className="rounded-[10px] border border-galla-line bg-white p-3.5 text-center shadow-2xs"
                      >
                        <div className="text-[18px] sm:text-[20px] font-bold font-mono text-galla-ink">
                          {stat.val.toLocaleString("en-IN")}
                        </div>
                        <div className="text-[11px] font-medium text-galla-ink-soft mt-0.5">
                          {stat.label}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Data Retention & Permanent Hard Delete (Strict 30+ Days Expired Guard) */}
                {details.salon.isEligibleForHardDelete ? (
                  <div className="rounded-[10px] border border-red-300 bg-red-50/70 p-4 space-y-3 shadow-2xs">
                    <div className="flex items-start gap-2.5">
                      <ShieldAlert className="h-4 w-4 text-red-700 shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <h4 className="text-[13px] font-bold text-red-900">
                          Expired {details.salon.expiredDays}+ Days Ago — Eligible for Permanent Purge
                        </h4>
                        <p className="text-[11.5px] text-red-800 mt-0.5 leading-relaxed">
                          Data is never auto-deleted. Since this suspended salon has passed the
                          30-day retention window, HQ can permanently erase all orders,
                          customers, inventory, accounts, and history.
                        </p>
                      </div>
                    </div>

                    {!hardDeleteOpen ? (
                      <button
                        type="button"
                        onClick={() => {
                          setHardDeleteConfirmText("");
                          setHardDeleteOpen(true);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-[6px] bg-red-600 px-3 py-2 text-[12px] font-semibold text-white hover:bg-red-700 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Hard Delete All Salon Data
                      </button>
                    ) : (
                      <div className="rounded-[6px] border border-red-300 bg-white p-3 space-y-2.5">
                        <p className="text-[11.5px] font-medium text-red-900">
                          Type <span className="font-mono font-bold">{details.salon.name}</span>
                          {details.salon.tenantCode
                            ? <> or <span className="font-mono font-bold">{details.salon.tenantCode}</span></>
                            : null}{" "}
                          to permanently delete everything:
                        </p>
                        <input
                          type="text"
                          value={hardDeleteConfirmText}
                          onChange={(e) => setHardDeleteConfirmText(e.target.value)}
                          placeholder={details.salon.name}
                          className="w-full rounded-[6px] border border-red-300 px-2.5 py-1.5 text-[12.5px] text-galla-ink focus:border-red-600 focus:outline-none"
                        />
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            disabled={hardDeleting}
                            onClick={() => {
                              setHardDeleteOpen(false);
                              setHardDeleteConfirmText("");
                            }}
                            className="rounded-[5px] border border-galla-line px-2.5 py-1 text-[11.5px] font-medium text-galla-ink-soft cursor-pointer"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            disabled={hardDeleting || !hardDeleteConfirmText.trim()}
                            onClick={handleHardDelete}
                            className="inline-flex items-center gap-1 rounded-[5px] bg-red-600 px-3 py-1 text-[11.5px] font-semibold text-white hover:bg-red-700 disabled:opacity-50 cursor-pointer"
                          >
                            <Trash2 className="h-3 w-3" />
                            {hardDeleting ? "Deleting All Data..." : "Confirm Permanent Delete"}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                ) : details.salon.status === "suspended" ? (
                  <div className="rounded-[10px] border border-galla-line bg-white px-4 py-3 text-[11.5px] text-galla-ink-soft shadow-2xs">
                    <strong className="text-galla-ink">Data Safely Retained:</strong> Accounts are
                    never auto-deleted. Manual hard-delete unlocks 30 days after expiry
                    {typeof details.salon.expiredDays === "number"
                      ? ` (${Math.max(0, 30 - details.salon.expiredDays)} day(s) remaining).`
                      : "."}
                  </div>
                ) : null}

                {/* Action Strip */}
                <div className="rounded-[10px] border border-galla-line bg-white p-4 sm:p-5 space-y-3 shadow-2xs">
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <h3 className="text-[11px] font-bold uppercase tracking-wider text-galla-teal">
                        Workspace Access (Shop &amp; Academy)
                      </h3>
                      {savingModules && (
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-galla-teal" />
                      )}
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(
                        [
                          { id: "shop", label: "Salon Shop", shop: true, academy: false },
                          { id: "academy", label: "Academy Only", shop: false, academy: true },
                          { id: "both", label: "Shop + Academy", shop: true, academy: true },
                        ] as const
                      ).map((opt) => {
                        const curShop = details.salon.enabledModules?.shop !== false;
                        const curAcad = Boolean(details.salon.enabledModules?.academy);
                        const curMode =
                          curShop && curAcad ? "both" : !curShop && curAcad ? "academy" : "shop";
                        const active = curMode === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            disabled={savingModules}
                            onClick={async () => {
                              if (active) return;
                              setSavingModules(true);
                              const res = await updateTenantModulesAction({
                                tenantId: details.salon._id,
                                enabledModules: { shop: opt.shop, academy: opt.academy },
                              });
                              setSavingModules(false);
                              if (res.success && res.enabledModules) {
                                onToast?.(`Workspace updated to ${opt.label}.`);
                                onMutated?.();
                                loadDetails(details.salon._id);
                              } else {
                                onToast?.(res.error || "Failed to update workspace modules.", "error");
                              }
                            }}
                            className={`rounded-[6px] border px-2 py-2 text-[11.5px] font-semibold cursor-pointer transition-colors disabled:opacity-60 ${
                              active
                                ? "border-galla-ink bg-galla-ink text-white shadow-xs"
                                : "border-galla-line bg-galla-paper/60 text-galla-ink-soft hover:bg-galla-paper"
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <div className="border-t border-galla-line pt-3">
                  <h3 className="text-[11px] font-bold uppercase tracking-wider text-galla-ink-soft mb-2">
                    Salon Actions
                  </h3>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => onRecharge(details.salon._id)}
                      className="col-span-2 inline-flex items-center justify-center gap-1.5 rounded-[6px] bg-galla-teal px-3 py-2.5 text-[12.5px] font-semibold text-white hover:bg-galla-teal/90 cursor-pointer shadow-xs"
                    >
                      <Zap className="h-3.5 w-3.5 shrink-0" />
                      <span>Recharge / Extend Subscription</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onManagePlan(details.salon._id)}
                      className="inline-flex items-center justify-center gap-1.5 rounded-[6px] border border-galla-line bg-white px-2.5 py-2 text-[11.5px] sm:text-[12px] font-semibold text-galla-ink hover:bg-galla-paper cursor-pointer"
                    >
                      <SlidersHorizontal className="h-3.5 w-3.5 text-galla-teal shrink-0" />
                      <span className="truncate">Edit Profile / PINs</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onImpersonate(details.salon._id)}
                      className="inline-flex items-center justify-center gap-1.5 rounded-[6px] border border-galla-line bg-white px-2.5 py-2 text-[11.5px] sm:text-[12px] font-semibold text-galla-ink hover:bg-galla-paper cursor-pointer"
                    >
                      <ExternalLink className="h-3.5 w-3.5 text-galla-teal shrink-0" />
                      <span className="truncate">Support Access</span>
                    </button>
                    {(() => {
                      const latestPaidDocEvent = details.subscriptionEvents.find(
                        isPaidDocumentEligibleEvent,
                      );
                      if (!onGenerateDocument || !latestPaidDocEvent) return null;
                      return (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              onGenerateDocument(
                                details.salon._id,
                                "agreement",
                                latestPaidDocEvent._id,
                              )
                            }
                            className="inline-flex items-center justify-center gap-1.5 rounded-[6px] border border-galla-line bg-white px-2.5 py-2 text-[11.5px] sm:text-[12px] font-semibold text-galla-ink hover:bg-galla-paper cursor-pointer"
                          >
                            <FileSignature className="h-3.5 w-3.5 text-galla-teal shrink-0" />
                            <span className="truncate">
                              Master Agreement
                              {details.salon.masterAgreementRef
                                ? ` (${details.salon.masterAgreementRef})`
                                : ""}
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onGenerateDocument(
                                details.salon._id,
                                "receipt",
                                latestPaidDocEvent._id,
                              )
                            }
                            className="inline-flex items-center justify-center gap-1.5 rounded-[6px] border border-galla-line bg-white px-2.5 py-2 text-[11.5px] sm:text-[12px] font-semibold text-galla-ink hover:bg-galla-paper cursor-pointer"
                          >
                            <ReceiptIndianRupee className="h-3.5 w-3.5 text-galla-teal shrink-0" />
                            <span className="truncate">Latest Bill</span>
                          </button>
                        </>
                      );
                    })()}
                    <button
                      type="button"
                      onClick={handleUnlockRateLimit}
                      disabled={unlocking}
                      className="inline-flex items-center justify-center gap-1.5 rounded-[6px] border border-galla-line bg-white px-2.5 py-2 text-[11.5px] sm:text-[12px] font-semibold text-galla-ink hover:bg-galla-paper disabled:opacity-60 cursor-pointer"
                    >
                      <Unlock className="h-3.5 w-3.5 text-galla-ink-soft shrink-0" />
                      <span className="truncate">{unlocking ? "Unlocking..." : "Unlock Login"}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onToggleStatus(
                          details.salon._id,
                          details.salon.status !== "suspended",
                        )
                      }
                      className={`inline-flex items-center justify-center gap-1.5 rounded-[6px] px-2.5 py-2 text-[11.5px] sm:text-[12px] font-semibold cursor-pointer ${
                        details.salon.status === "suspended"
                          ? "bg-galla-sage text-white hover:bg-galla-sage/90"
                          : "border border-galla-brick/30 bg-galla-brick-soft text-galla-brick hover:bg-galla-brick/15"
                      }`}
                    >
                      {details.salon.status === "suspended" ? (
                        <>
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                          <span className="truncate">Reactivate</span>
                        </>
                      ) : (
                        <>
                          <Ban className="h-3.5 w-3.5 shrink-0" />
                          <span className="truncate">Suspend</span>
                        </>
                      )}
                    </button>
                  </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {details && !loading && activeTab === "features" && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-6 items-start">
              <div className="lg:col-span-6 space-y-3">
                <div className="rounded-[10px] border border-galla-line bg-white p-3.5 text-[12px] text-galla-ink-soft leading-relaxed shadow-2xs">
                  Add-ons enabled on an existing salon run strictly for the{" "}
                  <strong className="text-galla-ink">
                    remaining duration of its current plan
                  </strong>{" "}
                  (until{" "}
                  <strong className="text-galla-ink">
                    {formatShortDate(details.salon.planExpiresAt)}
                  </strong>
                  ) at your decided price.
                </div>

                {details.featuresCatalog.length === 0 ? (
                  <div className="rounded-[10px] border border-dashed border-galla-line bg-white p-5 text-center">
                    <p className="text-[12.5px] text-galla-ink-soft">
                      No add-ons registered yet.
                    </p>
                  </div>
                ) : null}

                {details.featuresCatalog.map((feat) => {
                  const state = details.resolvedFeatures[feat.key];
                  const isEnabled = Boolean(state?.enabled);
                  const busy = togglingKey === feat.key;
                  const showBillingPrompt = billingKey === feat.key;
                  const isFreeAddon = (feat.defaultAddonPriceInr || 0) === 0;

                  return (
                    <div
                      key={feat.key}
                      className="rounded-[10px] border border-galla-line bg-white p-4 space-y-2.5 shadow-2xs"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-[13px] font-bold text-galla-ink">
                              {feat.name}
                            </span>
                            <span
                              className={`rounded px-1.5 py-0.2 font-mono text-[10.5px] font-semibold ${
                                isFreeAddon
                                  ? "bg-galla-sage-soft text-galla-sage"
                                  : "bg-galla-paper border border-galla-line text-galla-ink-soft"
                              }`}
                            >
                              {isFreeAddon
                                ? "Free Add-On"
                                : `₹${feat.defaultAddonPriceInr.toLocaleString("en-IN")}/${feat.billingCycle === "yearly" ? "yr" : feat.billingCycle === "monthly" ? "mo" : feat.billingCycle}`}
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
                          {isEnabled && (
                            <p className="text-[11px] font-medium text-galla-teal mt-1">
                              Active until {formatShortDate(state?.expiresAt || details.salon.planExpiresAt)}
                              {typeof state?.priceOverrideInr === "number"
                                ? ` · Decided fee: ₹${state.priceOverrideInr.toLocaleString("en-IN")}`
                                : ""}
                            </p>
                          )}
                        </div>

                        <button
                          type="button"
                          disabled={busy}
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
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="text-[11.5px] font-semibold text-galla-ink">
                              Decided Fee (₹) for Remaining Plan
                            </p>
                            <span className="text-[10.5px] font-mono text-galla-teal font-semibold">
                              Until {formatShortDate(details.salon.planExpiresAt)}
                            </span>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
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
                              <option value="complimentary">Free / Included</option>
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
                              {busy ? "Saving..." : "Activate Add-On"}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Meta WABA Client-Billed Offer Broadcast Credentials */}
              <div className="lg:col-span-6 rounded-[10px] border border-galla-line bg-white p-4 sm:p-5 space-y-3.5 shadow-2xs">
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
                    <FieldLabel
                      label="WABA ID"
                      htmlFor="wa-waba-id"
                      details="WhatsApp Business Account ID from Meta Business Suite → WhatsApp Accounts."
                      className="block text-[10.5px] font-semibold uppercase tracking-wide text-galla-ink-soft mb-1"
                    />
                    <input
                      id="wa-waba-id"
                      type="text"
                      value={waWabaId}
                      onChange={(e) => setWaWabaId(e.target.value)}
                      placeholder="e.g. 102938475610"
                      className="w-full rounded-[6px] border border-galla-line bg-white px-2.5 py-1.5 font-mono text-[12px] text-galla-ink focus:border-galla-teal focus:outline-none"
                    />
                  </div>
                  <div>
                    <FieldLabel
                      label="Phone Number ID"
                      htmlFor="wa-phone-id"
                      details="Numeric Phone Number ID in Meta WhatsApp Manager API Setup (used to send offers directly from this salon's number)."
                      className="block text-[10.5px] font-semibold uppercase tracking-wide text-galla-ink-soft mb-1"
                    />
                    <input
                      id="wa-phone-id"
                      type="text"
                      value={waPhoneNumberId}
                      onChange={(e) => setWaPhoneNumberId(e.target.value)}
                      placeholder="e.g. 412345678901"
                      className="w-full rounded-[6px] border border-galla-line bg-white px-2.5 py-1.5 font-mono text-[12px] text-galla-ink focus:border-galla-teal focus:outline-none"
                    />
                  </div>
                  <div>
                    <FieldLabel
                      label="Display WhatsApp Number"
                      htmlFor="wa-display-phone"
                      details="Public WhatsApp number shown for reference (with country code, e.g. +91...)."
                      className="block text-[10.5px] font-semibold uppercase tracking-wide text-galla-ink-soft mb-1"
                    />
                    <input
                      id="wa-display-phone"
                      type="text"
                      value={waDisplayPhone}
                      onChange={(e) => setWaDisplayPhone(e.target.value)}
                      placeholder="+91 98765 43210"
                      className="w-full rounded-[6px] border border-galla-line bg-white px-2.5 py-1.5 font-mono text-[12px] text-galla-ink focus:border-galla-teal focus:outline-none"
                    />
                  </div>
                  <div>
                    <FieldLabel
                      label="Template Language Code"
                      htmlFor="wa-template-lang"
                      details="Meta template language code approved for your templates (usually 'en' or 'en_US')."
                      className="block text-[10.5px] font-semibold uppercase tracking-wide text-galla-ink-soft mb-1"
                    />
                    <input
                      id="wa-template-lang"
                      type="text"
                      value={waTemplateLang}
                      onChange={(e) => setWaTemplateLang(e.target.value)}
                      placeholder="en"
                      className="w-full rounded-[6px] border border-galla-line bg-white px-2.5 py-1.5 font-mono text-[12px] text-galla-ink focus:border-galla-teal focus:outline-none"
                    />
                  </div>
                  <div>
                    <FieldLabel
                      label="Text Offer Template"
                      htmlFor="wa-text-template"
                      details="Exact approved Meta Marketing template name for text-only broadcasts (expects Hi {{1}}, {{2}})."
                      className="block text-[10.5px] font-semibold uppercase tracking-wide text-galla-ink-soft mb-1"
                    />
                    <input
                      id="wa-text-template"
                      type="text"
                      value={waTextTemplate}
                      onChange={(e) => setWaTextTemplate(e.target.value)}
                      placeholder="salon_offer_text"
                      className="w-full rounded-[6px] border border-galla-line bg-white px-2.5 py-1.5 font-mono text-[12px] text-galla-ink focus:border-galla-teal focus:outline-none"
                    />
                  </div>
                  <div>
                    <FieldLabel
                      label="Image Offer Template"
                      htmlFor="wa-image-template"
                      details="Exact approved Meta Marketing template name with an Image Header for poster broadcasts."
                      className="block text-[10.5px] font-semibold uppercase tracking-wide text-galla-ink-soft mb-1"
                    />
                    <input
                      id="wa-image-template"
                      type="text"
                      value={waImageTemplate}
                      onChange={(e) => setWaImageTemplate(e.target.value)}
                      placeholder="salon_offer_image"
                      className="w-full rounded-[6px] border border-galla-line bg-white px-2.5 py-1.5 font-mono text-[12px] text-galla-ink focus:border-galla-teal focus:outline-none"
                    />
                  </div>
                  <div>
                    <FieldLabel
                      label="Festival Greeting Template"
                      htmlFor="wa-festival-text-template"
                      details="Approved Meta Marketing template for text festival wishes (4 params: {{1}} Customer, {{2}} Greeting, {{3}} Salon Name, {{4}} Wish Message)."
                      className="block text-[10.5px] font-semibold uppercase tracking-wide text-galla-ink-soft mb-1"
                    />
                    <input
                      id="wa-festival-text-template"
                      type="text"
                      value={waFestivalTextTemplate}
                      onChange={(e) => setWaFestivalTextTemplate(e.target.value)}
                      placeholder="salon_festival_greeting"
                      className="w-full rounded-[6px] border border-galla-line bg-white px-2.5 py-1.5 font-mono text-[12px] text-galla-ink focus:border-galla-teal focus:outline-none"
                    />
                  </div>
                  <div>
                    <FieldLabel
                      label="Festival Poster Template"
                      htmlFor="wa-festival-image-template"
                      details="Approved Meta Marketing template with Image Header for festive posters (same 4 body params)."
                      className="block text-[10.5px] font-semibold uppercase tracking-wide text-galla-ink-soft mb-1"
                    />
                    <input
                      id="wa-festival-image-template"
                      type="text"
                      value={waFestivalImageTemplate}
                      onChange={(e) => setWaFestivalImageTemplate(e.target.value)}
                      placeholder="salon_festival_poster"
                      className="w-full rounded-[6px] border border-galla-line bg-white px-2.5 py-1.5 font-mono text-[12px] text-galla-ink focus:border-galla-teal focus:outline-none"
                    />
                  </div>
                  <div>
                    <FieldLabel
                      label="Academy Reschedule Template"
                      htmlFor="wa-academy-reschedule-template"
                      details="Approved Meta Utility template for batch time changes (6 params: {{1}} Student, {{2}} Academy, {{3}} Date, {{4}} Batch/Course, {{5}} Old Slot, {{6}} New Slot & Reason)."
                      className="block text-[10.5px] font-semibold uppercase tracking-wide text-galla-ink-soft mb-1"
                    />
                    <input
                      id="wa-academy-reschedule-template"
                      type="text"
                      value={waAcademyRescheduleTemplate}
                      onChange={(e) => setWaAcademyRescheduleTemplate(e.target.value)}
                      placeholder="academy_batch_reschedule"
                      className="w-full rounded-[6px] border border-galla-line bg-white px-2.5 py-1.5 font-mono text-[12px] text-galla-ink focus:border-galla-teal focus:outline-none"
                    />
                  </div>
                  <div>
                    <FieldLabel
                      label="Academy Holiday Template"
                      htmlFor="wa-academy-holiday-template"
                      details="Approved Meta Utility template for academy holiday notices (5 params: {{1}} Student, {{2}} Academy, {{3}} Date, {{4}} Scope/Batches, {{5}} Reason)."
                      className="block text-[10.5px] font-semibold uppercase tracking-wide text-galla-ink-soft mb-1"
                    />
                    <input
                      id="wa-academy-holiday-template"
                      type="text"
                      value={waAcademyHolidayTemplate}
                      onChange={(e) => setWaAcademyHolidayTemplate(e.target.value)}
                      placeholder="academy_holiday_notice"
                      className="w-full rounded-[6px] border border-galla-line bg-white px-2.5 py-1.5 font-mono text-[12px] text-galla-ink focus:border-galla-teal focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <FieldLabel
                    label={`Permanent System User Token ${waHasSavedToken ? "(Saved · AES-256-GCM)" : ""}`}
                    htmlFor="wa-system-token"
                    details="Never-expiring Meta System User Access Token (with whatsapp_business_messaging permission). Stored encrypted and never shown back."
                    className="block text-[10.5px] font-semibold uppercase tracking-wide text-galla-ink-soft mb-1"
                  />
                  <input
                    id="wa-system-token"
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
                  <select
                    aria-label="Template to test"
                    value={waTestTemplateChoice}
                    onChange={(e) =>
                      setWaTestTemplateChoice(
                        e.target.value as
                          | "offer_text"
                          | "festival_greeting"
                          | "academy_reschedule"
                          | "academy_holiday",
                      )
                    }
                    className="rounded-[6px] border border-galla-line bg-white px-2 py-1.5 text-[12px] font-medium text-galla-ink focus:border-galla-teal focus:outline-none"
                  >
                    <option value="offer_text">Text Offer</option>
                    <option value="festival_greeting">Festival Greeting</option>
                    <option value="academy_reschedule">Academy Reschedule</option>
                    <option value="academy_holiday">Academy Holiday</option>
                  </select>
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
                <p className="rounded-[10px] border border-dashed border-galla-line bg-white p-6 text-[12.5px] text-galla-ink-soft text-center">
                  No subscription events recorded yet for this salon.
                </p>
              ) : (
                details.subscriptionEvents.map((ev) => {
                  const paid = Number(ev.amountPaid || 0);
                  const refunded = Number(ev.refundedAmountInr || 0);
                  const canDownloadDocs = isPaidDocumentEligibleEvent(ev);
                  const canRefund =
                    ev.action !== "refunded" && paid > 0 && paid - refunded > 0;

                  return (
                    <div
                      key={ev._id}
                      className="rounded-[10px] border border-galla-line bg-white p-3.5 sm:p-4 text-[12.5px] space-y-1.5 shadow-2xs"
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
                          {ev.receiptRef && (
                            <span className="rounded bg-galla-paper border border-galla-line px-1.5 py-0.2 font-mono text-[10.5px] font-semibold text-galla-ink">
                              {ev.receiptRef}
                            </span>
                          )}
                          {ev.agreementRef && (
                            <span className="rounded bg-galla-paper border border-galla-line px-1.5 py-0.2 font-mono text-[10.5px] font-semibold text-galla-ink-soft">
                              {ev.agreementRef}
                            </span>
                          )}
                          {refunded > 0 && (
                            <span className="rounded bg-galla-brick-soft px-1.5 py-0.2 font-mono text-[10.5px] font-semibold text-galla-brick">
                              Refunded ₹{refunded.toLocaleString("en-IN")}
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {onGenerateDocument && canDownloadDocs && (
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
                                  createdAt: ev.createdAt,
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
