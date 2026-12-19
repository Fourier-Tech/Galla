"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Edit3,
  ExternalLink,
  FileSignature,
  GraduationCap,
  History,
  KeyRound,
  Layers,
  Loader2,
  MessageSquare,
  ReceiptIndianRupee,
  RotateCcw,
  Save,
  Send,
  ShieldAlert,
  Store,
  Trash2,
  Unlock,
  Zap,
} from "lucide-react";
import {
  getSalonDetailsAction,
  hardDeleteExpiredTenantAction,
  saveTenantWhatsappConfigAction,
  testTenantWhatsappConfigAction,
  toggleTenantFeatureAction,
  toggleTenantStatusAction,
  unlockTenantLoginRateLimitAction,
  updateTenantAction,
  updateTenantModulesAction,
} from "@/app/hq/actions";
import {
  formatFeatureCompatibilityLabel,
  formatWorkspaceScopeLabel,
  isFeatureCompatibleWithModules,
} from "@/lib/features/feature-compatibility";
import { isPaidDocumentEligibleEvent } from "@/lib/subscriptions/recharge-calc";
import {
  buildGoogleReviewUrl,
  extractGooglePlaceIdOrUrl,
  formatPhoneInput,
  formatPhoneNumber,
} from "@/lib/utils";
import { FieldLabel } from "@/components/hq/field-label";
import { HqToast, type HqToastState } from "@/components/hq/hq-toast";
import { ImpersonateReasonModal } from "@/components/hq/modals/impersonate-reason-modal";
import {
  RefundEventModal,
  type RefundableEventTarget,
} from "@/components/hq/modals/refund-event-modal";
import { useUiLayer } from "@/lib/ui/layer-stack";

type ProfileTab = "overview" | "addons" | "security" | "billing";

interface FeatureCatalogRow {
  key: string;
  name: string;
  description: string;
  category: string;
  accessType: "core_all" | "plan_bundled" | "paid_addon";
  defaultAddonPriceInr: number;
  billingCycle: "monthly" | "yearly" | "one_time" | "included";
  rolloutStage: "disabled" | "beta" | "live";
  supportedModules?: { shop: boolean; academy: boolean };
}

interface ResolvedFeatureEntry {
  key: string;
  enabled: boolean;
  source: string;
  priceOverrideInr: number | null;
  expiresAt: string | null;
  note: string | null;
}

interface ClientDetailsPayload {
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
    pendingPlan?: {
      planType: "trial" | "active";
      planKey: string;
      planName: string;
      startsAt: string;
      expiresAt: string;
    } | null;
    expiredDays?: number | null;
    isEligibleForHardDelete?: boolean;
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
    };
    referralRewardCount?: number;
    referredBySalon?: { _id: string; name: string; tenantCode: string } | null;
    referredSalons?: Array<{ _id: string; name: string; tenantCode: string }>;
  };
  usageCounts?: {
    ordersCount: number;
    productsCount: number;
    servicesCount: number;
    coursesCount?: number;
    batchesCount?: number;
    studentsCount?: number;
  };
  featuresCatalog: FeatureCatalogRow[];
  resolvedFeatures: Record<string, ResolvedFeatureEntry>;
  subscriptionEvents: Array<{
    _id: string;
    action: string;
    planType: string;
    planKey: string | null;
    featureKey: string | null;
    refundedAmountInr?: number;
    periodStart: string;
    periodEnd: string | null;
    durationDays: number | null;
    amountPaid: number | null;
    paymentMode: string | null;
    paymentNote: string | null;
    agreementRef?: string | null;
    receiptRef?: string | null;
    createdAt: string;
  }>;
}

function formatShortDate(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function formatDateTime(iso: string | null): string {
  if (!iso) return "No activity yet";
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

export default function ClientWorkspacePage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const searchParams = useSearchParams();
  const clientId = params?.id || "";

  const paramTab = searchParams.get("tab") as ProfileTab | null;
  const [activeTab, setActiveTab] = useState<ProfileTab>(
    paramTab && ["overview", "addons", "security", "billing"].includes(paramTab)
      ? paramTab
      : "overview",
  );

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [details, setDetails] = useState<ClientDetailsPayload | null>(null);
  const [toast, setToast] = useState<HqToastState | null>(null);

  // Inline Profile Edit State
  const [editingProfile, setEditingProfile] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [editName, setEditName] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [editAddress, setEditAddress] = useState("");
  const [editGstin, setEditGstin] = useState("");
  const [editPlaceId, setEditPlaceId] = useState("");

  // Workspace Modules Switcher
  const [savingModules, setSavingModules] = useState(false);

  // Add-ons
  const [togglingKey, setTogglingKey] = useState<string | null>(null);
  const [billingKey, setBillingKey] = useState<string | null>(null);
  const [addonChargeAmt, setAddonChargeAmt] = useState("");
  const [addonChargeMode, setAddonChargeMode] = useState<
    "upi" | "bank_transfer" | "cash" | "card" | "complimentary"
  >("upi");
  const [addonNote, setAddonNote] = useState("");

  // WABA Settings
  const [waEnabled, setWaEnabled] = useState(false);
  const [waWabaId, setWaWabaId] = useState("");
  const [waPhoneNumberId, setWaPhoneNumberId] = useState("");
  const [waDisplayPhone, setWaDisplayPhone] = useState("");
  const [waToken, setWaToken] = useState("");
  const [waHasSavedToken, setWaHasSavedToken] = useState(false);
  const [showAdvancedWa, setShowAdvancedWa] = useState(false);
  const [waTextTemplate, setWaTextTemplate] = useState("salon_offer_text");
  const [waImageTemplate, setWaImageTemplate] = useState("salon_offer_image");
  const [waFestivalTextTemplate, setWaFestivalTextTemplate] = useState("salon_festival_greeting");
  const [waFestivalImageTemplate, setWaFestivalImageTemplate] = useState("salon_festival_poster");
  const [waAcademyRescheduleTemplate, setWaAcademyRescheduleTemplate] = useState("academy_batch_reschedule");
  const [waAcademyHolidayTemplate, setWaAcademyHolidayTemplate] = useState("academy_holiday_notice");
  const [waTemplateLang, setWaTemplateLang] = useState("en");
  const [waTestPhone, setWaTestPhone] = useState("");
  const [waTestTemplateChoice, setWaTestTemplateChoice] = useState<
    "offer_text" | "festival_greeting" | "academy_reschedule" | "academy_holiday"
  >("offer_text");
  const [waSaving, setWaSaving] = useState(false);
  const [waTesting, setWaTesting] = useState(false);

  // Security & PINs
  const [newPassword, setNewPassword] = useState("");
  const [newOwnerPin, setNewOwnerPin] = useState("");
  const [newStaffPin, setNewStaffPin] = useState("");
  const [savingSecurity, setSavingSecurity] = useState(false);
  const [unlocking, setUnlocking] = useState(false);

  // Small Dialogs
  const [impersonatingOpen, setImpersonatingOpen] = useState(false);
  const [statusDialogOpen, setStatusDialogOpen] = useState(false);
  const [statusReason, setStatusReason] = useState("");
  const [statusUpdating, setStatusUpdating] = useState(false);
  const [refundTarget, setRefundTarget] = useState<RefundableEventTarget | null>(null);
  const [hardDeleteOpen, setHardDeleteOpen] = useState(false);
  const [hardDeleteConfirmText, setHardDeleteConfirmText] = useState("");
  const [hardDeleting, setHardDeleting] = useState(false);

  // Escape navigation: close topmost inline form/dialog first, then return to Clients directory
  useUiLayer(true, () => router.push("/salons"), {
    disabled: loading || savingProfile || statusUpdating || hardDeleting || waSaving,
    pushHistory: false,
  });
  useUiLayer(editingProfile, () => setEditingProfile(false), {
    disabled: savingProfile,
    pushHistory: false,
  });
  useUiLayer(Boolean(billingKey), () => setBillingKey(null), {
    disabled: Boolean(togglingKey),
    pushHistory: false,
  });
  useUiLayer(showAdvancedWa, () => setShowAdvancedWa(false), {
    disabled: waSaving,
    pushHistory: false,
  });
  useUiLayer(hardDeleteOpen, () => setHardDeleteOpen(false), {
    disabled: hardDeleting,
    pushHistory: false,
  });
  useUiLayer(statusDialogOpen, () => setStatusDialogOpen(false), {
    disabled: statusUpdating,
  });

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(t);
  }, [toast]);

  const showToast = useCallback(
    (message: string, tone: "success" | "error" = "success") => {
      setToast({ message, tone });
    },
    [],
  );

  const loadDetails = useCallback(async () => {
    if (!clientId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await getSalonDetailsAction(clientId);
      if (!res.success && res.error?.includes("Unauthorized")) {
        window.location.replace("/login?evicted=1");
        return;
      }
      if (res.success && res.details) {
        const loaded = res.details as ClientDetailsPayload;
        setDetails(loaded);
        setEditName(loaded.salon.name);
        setEditEmail(loaded.salon.ownerEmail || "");
        setEditPhone(loaded.salon.phone || "");
        setEditAddress(loaded.salon.address || "");
        setEditGstin(loaded.salon.gstin || "");
        setEditPlaceId(extractGooglePlaceIdOrUrl(loaded.salon.googleReviewUrl || ""));

        const wc = loaded.salon.whatsappConfig;
        setWaEnabled(Boolean(wc?.enabled));
        setWaWabaId(wc?.wabaId || "");
        setWaPhoneNumberId(wc?.phoneNumberId || "");
        setWaDisplayPhone(wc?.displayPhoneNumber || "");
        setWaTextTemplate(wc?.textTemplateName || "salon_offer_text");
        setWaImageTemplate(wc?.imageTemplateName || "salon_offer_image");
        setWaFestivalTextTemplate(wc?.festivalTextTemplateName || "salon_festival_greeting");
        setWaFestivalImageTemplate(wc?.festivalImageTemplateName || "salon_festival_poster");
        setWaAcademyRescheduleTemplate(wc?.academyRescheduleTemplateName || "academy_batch_reschedule");
        setWaAcademyHolidayTemplate(wc?.academyHolidayTemplateName || "academy_holiday_notice");
        setWaTemplateLang(wc?.templateLanguage || "en");
        setWaHasSavedToken(Boolean(wc?.hasToken));
        setWaToken("");
        setWaTestPhone(loaded.salon.phone || "");

        const canonicalKey = loaded.salon.slug || loaded.salon._id;
        if (
          typeof window !== "undefined" &&
          canonicalKey &&
          canonicalKey !== clientId
        ) {
          window.history.replaceState(
            window.history.state,
            "",
            `/salons/${canonicalKey}${window.location.search}`,
          );
        }
      } else {
        setError(res.error || "Unable to load client details.");
      }
    } catch {
      setError("Network error loading client workspace.");
    } finally {
      setLoading(false);
    }
  }, [clientId]);

  useEffect(() => {
    loadDetails();
  }, [loadDetails]);

  useEffect(() => {
    const t = searchParams.get("tab");
    if (t === "overview" || t === "addons" || t === "security" || t === "billing") {
      setActiveTab(t);
    }
    if (searchParams.get("action") === "delete") {
      setActiveTab("overview");
      setHardDeleteOpen(true);
    }
  }, [searchParams]);

  const clientRouteSlug = details
    ? details.salon.slug || details.salon._id
    : clientId;

  const selectTab = (nextTab: ProfileTab) => {
    setActiveTab(nextTab);
    if (typeof window !== "undefined") {
      const url =
        nextTab === "overview"
          ? `/salons/${clientRouteSlug}`
          : `/salons/${clientRouteSlug}?tab=${nextTab}`;
      if (window.location.pathname + window.location.search !== url) {
        window.history.replaceState(window.history.state, "", url);
      }
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!details) return;
    if (!editName.trim() || editName.trim().length < 2) {
      showToast("Business name must be at least 2 characters.", "error");
      return;
    }
    setSavingProfile(true);
    try {
      const shopEnabled = details.salon.enabledModules?.shop !== false;
      const res = await updateTenantAction(details.salon._id, {
        name: editName.trim(),
        ownerEmail: editEmail.trim() || undefined,
        phone: editPhone.trim() ? formatPhoneNumber(editPhone) || editPhone.trim() : "",
        address: editAddress.trim(),
        gstin: editGstin.trim().toUpperCase(),
        googleReviewUrl: shopEnabled ? buildGoogleReviewUrl(editPlaceId) : undefined,
        planType: details.salon.planType as "trial" | "active",
        status: details.salon.status as "active" | "suspended" | "trial",
      });
      if (res.success) {
        showToast("Business profile saved.");
        setEditingProfile(false);
        await loadDetails();
      } else {
        showToast(res.error || "Failed to update profile.", "error");
      }
    } catch {
      showToast("Network error saving profile.", "error");
    } finally {
      setSavingProfile(false);
    }
  };

  const handleFeatureSwitch = async (feat: FeatureCatalogRow, nextEnabled: boolean) => {
    if (!details) return;
    if (nextEnabled && !isFeatureCompatibleWithModules(feat, details.salon.enabledModules)) {
      showToast(`${feat.name} requires the Salon Shop module.`, "error");
      return;
    }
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
        tenantId: details.salon._id,
        featureKey: feat.key,
        enabled: nextEnabled,
        source:
          typeof chargeNum === "number" && chargeNum > 0
            ? "addon"
            : feat.defaultAddonPriceInr > 0
              ? "addon"
              : "promo",
        priceOverrideInr:
          typeof chargeNum === "number" && !Number.isNaN(chargeNum) ? chargeNum : null,
        recordBillingAmount:
          typeof chargeNum === "number" && !Number.isNaN(chargeNum) ? chargeNum : null,
        paymentMode: billingKey === feat.key ? addonChargeMode : null,
        expiresAt: details.salon.planExpiresAt || null,
        note: addonNote.trim() || null,
      });
      if (res.success) {
        setBillingKey(null);
        showToast(`${feat.name} ${nextEnabled ? "enabled" : "disabled"}.`);
        await loadDetails();
      } else {
        showToast(res.error || "Failed to toggle add-on.", "error");
      }
    } finally {
      setTogglingKey(null);
    }
  };

  const handleSaveWhatsappConfig = async () => {
    if (!details) return;
    setWaSaving(true);
    try {
      const res = await saveTenantWhatsappConfigAction({
        tenantId: details.salon._id,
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
        showToast("Meta WhatsApp settings saved.");
        setWaToken("");
        await loadDetails();
      } else {
        showToast(res.error || "Failed to save WhatsApp config.", "error");
      }
    } finally {
      setWaSaving(false);
    }
  };

  const handleTestWhatsapp = async () => {
    if (!details) return;
    setWaTesting(true);
    try {
      const title = details.salon.name;
      const targets = {
        offer_text: { templateName: waTextTemplate, bodyParams: undefined },
        festival_greeting: {
          templateName: waFestivalTextTemplate,
          bodyParams: ["Customer", "Festival Greetings", title, "Test notification from Galla."],
        },
        academy_reschedule: {
          templateName: waAcademyRescheduleTemplate,
          bodyParams: ["Student", title, "Today", "Morning Batch", "10:00 AM", "11:30 AM (Test)"],
        },
        academy_holiday: {
          templateName: waAcademyHolidayTemplate,
          bodyParams: ["Student", title, "Today", "All batches", "Test holiday notice"],
        },
      }[waTestTemplateChoice];
      const res = await testTenantWhatsappConfigAction({
        tenantId: details.salon._id,
        testPhone: waTestPhone,
        phoneNumberId: waPhoneNumberId,
        accessToken: waToken,
        templateName: targets.templateName,
        templateLanguage: waTemplateLang,
        bodyParams: targets.bodyParams,
      });
      if (res.success) {
        showToast(`Test sent cleanly (Message ID: ${res.messageId}).`);
      } else {
        showToast(res.error || "WhatsApp test failed.", "error");
      }
    } finally {
      setWaTesting(false);
    }
  };

  const handleSaveSecurity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!details) return;
    if (!newPassword.trim() && !newOwnerPin.trim() && !newStaffPin.trim()) {
      showToast("Enter a new password or 6-digit PIN to save.", "error");
      return;
    }
    if (newPassword.trim() && newPassword.trim().length < 6) {
      showToast("Password must be at least 6 characters.", "error");
      return;
    }
    if (newOwnerPin && newOwnerPin.length !== 6) {
      showToast("Owner PIN must be 6 digits.", "error");
      return;
    }
    if (newStaffPin && newStaffPin.length !== 6) {
      showToast("Staff PIN must be 6 digits.", "error");
      return;
    }
    if (newOwnerPin && newStaffPin && newOwnerPin === newStaffPin) {
      showToast("Owner PIN and Staff PIN cannot match.", "error");
      return;
    }
    setSavingSecurity(true);
    try {
      const res = await updateTenantAction(details.salon._id, {
        planType: details.salon.planType as "trial" | "active",
        status: details.salon.status as "active" | "suspended" | "trial",
        resetPassword: newPassword.trim() || undefined,
        resetOwnerPin: newOwnerPin || undefined,
        resetStaffPin: newStaffPin || undefined,
      });
      if (res.success) {
        showToast("Updated credentials cleanly.");
        setNewPassword("");
        setNewOwnerPin("");
        setNewStaffPin("");
        await loadDetails();
      } else {
        showToast(res.error || "Failed to update security settings.", "error");
      }
    } finally {
      setSavingSecurity(false);
    }
  };

  const handleUnlockLogins = async () => {
    if (!details) return;
    setUnlocking(true);
    try {
      const res = await unlockTenantLoginRateLimitAction(details.salon._id);
      if (res.success) {
        showToast("Cleared login and PIN rate-limit locks.");
      } else {
        showToast(res.error || "Failed to clear locks.", "error");
      }
    } finally {
      setUnlocking(false);
    }
  };

  const handleConfirmStatus = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!details) return;
    const suspend = details.salon.status !== "suspended";
    setStatusUpdating(true);
    try {
      const res = await toggleTenantStatusAction(
        details.salon._id,
        suspend,
        statusReason.trim() || undefined,
      );
      if (res.success) {
        showToast(`${details.salon.name} ${suspend ? "paused" : "reactivated"}.`);
        setStatusDialogOpen(false);
        setStatusReason("");
        await loadDetails();
      } else {
        showToast(res.error || "Failed to update status.", "error");
      }
    } finally {
      setStatusUpdating(false);
    }
  };

  const handleHardDelete = async () => {
    if (!details) return;
    setHardDeleting(true);
    try {
      const res = await hardDeleteExpiredTenantAction({
        tenantId: details.salon._id,
        confirmationText: hardDeleteConfirmText,
      });
      if (res.success) {
        router.push("/salons");
      } else {
        showToast(res.error || "Permanent delete failed.", "error");
      }
    } finally {
      setHardDeleting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-24 text-[13px] text-galla-ink-soft gap-2">
        <Loader2 className="h-4 w-4 animate-spin" />
        Loading client workspace...
      </div>
    );
  }

  if (error || !details) {
    return (
      <div className="p-6 max-w-3xl mx-auto space-y-4">
        <Link
          href="/salons"
          className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-galla-ink-soft hover:text-galla-ink"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Clients
        </Link>
        <div className="rounded-[10px] border border-galla-brick/30 bg-galla-brick-soft p-5 text-[13px] text-galla-brick">
          {error || "Client not found."}
        </div>
      </div>
    );
  }

  const shopOn = details.salon.enabledModules?.shop !== false;
  const academyOn = Boolean(details.salon.enabledModules?.academy);
  const currentMode = shopOn && academyOn ? "both" : academyOn ? "academy" : "shop";
  const isPaused = details.salon.status === "suspended";

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-6xl mx-auto space-y-5">
      <HqToast toast={toast} onClose={() => setToast(null)} />

      {/* Top Account Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <Link
            href="/salons"
            className="inline-flex items-center gap-1 text-[12px] font-medium text-galla-ink-soft hover:text-galla-ink"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            All Clients
          </Link>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-[22px] sm:text-[25px] font-bold text-galla-ink tracking-tight">
              {details.salon.name}
            </h1>
            {details.salon.tenantCode && (
              <span className="rounded bg-white border border-galla-line px-2 py-0.5 font-mono text-[11.5px] font-semibold text-galla-ink-soft">
                {details.salon.tenantCode}
              </span>
            )}
            <span
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold capitalize ${
                details.salon.status === "active"
                  ? "bg-galla-sage-soft text-galla-sage"
                  : details.salon.status === "trial"
                    ? "bg-galla-brass-soft text-galla-brass"
                    : "bg-galla-brick-soft text-galla-brick"
              }`}
            >
              {isPaused
                ? details.salon.suspendedReason === "plan_expired"
                  ? "Expired"
                  : "Paused"
                : details.salon.status}
            </span>
            <span className="rounded bg-galla-teal-soft border border-galla-teal/20 px-2 py-0.5 text-[11px] font-semibold text-galla-teal">
              {formatWorkspaceScopeLabel(details.salon.enabledModules)}
            </span>
          </div>
        </div>

        {/* Strictly 3 non-duplicate account actions */}
        <div className="flex items-center gap-2 flex-wrap">
          <Link
            href={`/salons/${clientRouteSlug}/renew`}
            className="inline-flex items-center gap-1.5 rounded-[6px] bg-galla-teal hover:bg-galla-teal/90 text-white px-3.5 py-2 text-[12.5px] font-semibold shadow-2xs"
          >
            <Zap className="h-3.5 w-3.5" />
            <span>Renew / Change Plan</span>
          </Link>
          <button
            type="button"
            onClick={() => setImpersonatingOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-[6px] border border-galla-line bg-white hover:bg-galla-paper text-galla-ink px-3 py-2 text-[12.5px] font-semibold cursor-pointer"
          >
            <ExternalLink className="h-3.5 w-3.5 text-galla-teal" />
            <span>Support Access</span>
          </button>
          <button
            type="button"
            onClick={() => setStatusDialogOpen(true)}
            className={`inline-flex items-center gap-1.5 rounded-[6px] px-3 py-2 text-[12.5px] font-semibold cursor-pointer ${
              isPaused
                ? "bg-galla-sage text-white hover:bg-galla-sage/90"
                : "border border-galla-brick/30 bg-galla-brick-soft text-galla-brick hover:bg-galla-brick/15"
            }`}
          >
            {isPaused ? "Reactivate" : "Pause"}
          </button>
        </div>
      </div>

      {/* 4 Crisp Page Tabs */}
      <div className="flex items-center gap-1 border-b border-galla-line overflow-x-auto">
        {[
          { id: "overview" as const, label: "Overview", icon: Calendar },
          { id: "addons" as const, label: "Add-Ons & WhatsApp", icon: Layers },
          { id: "security" as const, label: "Security & PINs", icon: KeyRound },
          { id: "billing" as const, label: "Billing & Documents", icon: History },
        ].map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => selectTab(t.id)}
              className={`inline-flex items-center gap-1.5 px-4 py-2.5 text-[13px] font-semibold border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                active
                  ? "border-galla-teal text-galla-teal"
                  : "border-transparent text-galla-ink-soft hover:text-galla-ink"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: Overview */}
      {activeTab === "overview" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left: Plan, Workspace Switcher & Usage */}
          <div className="lg:col-span-6 space-y-5">
            <div className="rounded-[10px] border border-galla-line bg-white p-5 space-y-4">
              <h2 className="text-[14px] font-bold text-galla-ink border-b border-galla-line pb-2.5">
                Subscription &amp; Workspace Access
              </h2>

              <dl className="grid grid-cols-2 gap-3 text-[13px]">
                <div>
                  <dt className="text-[11px] font-medium text-galla-ink-soft">Current Plan</dt>
                  <dd className="font-bold text-galla-ink mt-0.5">
                    {details.salon.planName || details.salon.planKey}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] font-medium text-galla-ink-soft">Expires On</dt>
                  <dd className="font-bold text-galla-ink mt-0.5">
                    {formatShortDate(details.salon.planExpiresAt)}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] font-medium text-galla-ink-soft">Joined On</dt>
                  <dd className="font-medium text-galla-ink mt-0.5">
                    {formatShortDate(details.salon.createdAt)}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] font-medium text-galla-ink-soft">Last Activity</dt>
                  <dd className="font-medium text-galla-ink mt-0.5">
                    {formatDateTime(details.salon.lastRoleLoginAt)}
                  </dd>
                </div>
              </dl>

              {details.salon.pendingPlan && (
                <div className="rounded-[6px] border border-galla-teal/30 bg-galla-teal-soft/50 px-3 py-2 text-[12px]">
                  <strong className="text-galla-teal">Upcoming Queued Plan:</strong>{" "}
                  {details.salon.pendingPlan.planName} ({formatShortDate(details.salon.pendingPlan.startsAt)} →{" "}
                  {formatShortDate(details.salon.pendingPlan.expiresAt)})
                </div>
              )}

              <div className="pt-2 border-t border-galla-line space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11.5px] font-semibold uppercase tracking-wide text-galla-ink-soft">
                    Workspace Mode
                  </span>
                  {savingModules && <Loader2 className="h-3.5 w-3.5 animate-spin text-galla-teal" />}
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: "shop", label: "Salon Shop", shop: true, academy: false, icon: Store },
                      { id: "academy", label: "Academy Only", shop: false, academy: true, icon: GraduationCap },
                      { id: "both", label: "Shop + Academy", shop: true, academy: true, icon: Layers },
                    ] as const
                  ).map((opt) => {
                    const Icon = opt.icon;
                    const active = currentMode === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={savingModules || active}
                        onClick={async () => {
                          setSavingModules(true);
                          const res = await updateTenantModulesAction({
                            tenantId: details.salon._id,
                            enabledModules: { shop: opt.shop, academy: opt.academy },
                          });
                          setSavingModules(false);
                          if (res.success) {
                            showToast(`Workspace switched to ${opt.label}.`);
                            await loadDetails();
                          } else {
                            showToast(res.error || "Failed to update workspace.", "error");
                          }
                        }}
                        className={`rounded-[6px] border p-2.5 text-center space-y-1 transition-colors ${
                          active
                            ? "border-galla-ink bg-galla-ink text-white cursor-default"
                            : "border-galla-line bg-galla-paper/60 text-galla-ink-soft hover:bg-galla-paper cursor-pointer"
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5 mx-auto" />
                        <span className="block text-[11.5px] font-semibold">{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Usage Stats */}
            {details.usageCounts && (
              <div className="rounded-[10px] border border-galla-line bg-white p-5 space-y-3">
                <h2 className="text-[14px] font-bold text-galla-ink">
                  Account Usage
                </h2>
                <div className="grid grid-cols-3 gap-2.5">
                  {shopOn &&
                    [
                      { label: "Orders", val: details.usageCounts.ordersCount },
                      { label: "Products", val: details.usageCounts.productsCount },
                      { label: "Services", val: details.usageCounts.servicesCount },
                    ].map((s) => (
                      <div
                        key={s.label}
                        className="rounded-[8px] border border-galla-line bg-galla-paper/50 p-3 text-center"
                      >
                        <p className="font-mono text-[18px] font-bold text-galla-ink">
                          {s.val.toLocaleString("en-IN")}
                        </p>
                        <p className="text-[11px] text-galla-ink-soft">{s.label}</p>
                      </div>
                    ))}
                  {academyOn &&
                    [
                      { label: "Courses", val: details.usageCounts.coursesCount ?? 0 },
                      { label: "Batches", val: details.usageCounts.batchesCount ?? 0 },
                      { label: "Students", val: details.usageCounts.studentsCount ?? 0 },
                    ].map((s) => (
                      <div
                        key={s.label}
                        className="rounded-[8px] border border-galla-line bg-galla-paper/50 p-3 text-center"
                      >
                        <p className="font-mono text-[18px] font-bold text-galla-ink">
                          {s.val.toLocaleString("en-IN")}
                        </p>
                        <p className="text-[11px] text-galla-ink-soft">{s.label}</p>
                      </div>
                    ))}
                </div>
              </div>
            )}

            {/* Permanent Delete Available Whenever Operation Is Stopped */}
            {(isPaused || details.salon.isEligibleForHardDelete) && (
              <div className="rounded-[10px] border border-red-300 bg-red-50/70 p-4 space-y-3">
                <div className="flex items-start gap-2.5">
                  <ShieldAlert className="h-4 w-4 text-red-700 shrink-0 mt-0.5" />
                  <div>
                    <h3 className="text-[13px] font-bold text-red-900">
                      Operation Stopped — Delete Client Data
                    </h3>
                    <p className="text-[12px] text-red-800 mt-0.5">
                      Account access is paused. When ready, you can permanently erase all data for this client immediately
                      {details.salon.expiredDays != null && details.salon.expiredDays > 0
                        ? ` (expired ${details.salon.expiredDays}d ago).`
                        : "."}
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
                    Permanently Delete Account Data
                  </button>
                ) : (
                  <div className="rounded-[6px] border border-red-300 bg-white p-3 space-y-2.5">
                    <p className="text-[12px] text-red-900">
                      Type <strong>{details.salon.name}</strong> to confirm permanent deletion:
                    </p>
                    <input
                      type="text"
                      value={hardDeleteConfirmText}
                      onChange={(e) => setHardDeleteConfirmText(e.target.value)}
                      className="w-full rounded-[6px] border border-red-300 px-2.5 py-1.5 text-[12.5px]"
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setHardDeleteOpen(false)}
                        className="rounded-[5px] border border-galla-line px-3 py-1 text-[11.5px] cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={hardDeleting}
                        onClick={handleHardDelete}
                        className="rounded-[5px] bg-red-600 px-3 py-1 text-[11.5px] font-semibold text-white cursor-pointer"
                      >
                        {hardDeleting ? "Deleting..." : "Confirm Purge"}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Right: Inline-Editable Business Profile */}
          <div className="lg:col-span-6 rounded-[10px] border border-galla-line bg-white p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-galla-line pb-2.5">
              <h2 className="text-[14px] font-bold text-galla-ink">
                Business &amp; Contact Profile
              </h2>
              {!editingProfile && (
                <button
                  type="button"
                  onClick={() => setEditingProfile(true)}
                  className="inline-flex items-center gap-1 rounded-[6px] border border-galla-line px-2.5 py-1 text-[12px] font-semibold text-galla-ink hover:bg-galla-paper cursor-pointer"
                >
                  <Edit3 className="h-3.5 w-3.5 text-galla-teal" />
                  Edit Details
                </button>
              )}
            </div>

            {editingProfile ? (
              <form onSubmit={handleSaveProfile} className="space-y-3">
                <div>
                  <label className="block text-[11px] font-semibold uppercase text-galla-ink-soft mb-1">
                    Business Name
                  </label>
                  <input
                    type="text"
                    required
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-3 py-2 text-[13.5px]"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold uppercase text-galla-ink-soft mb-1">
                      Owner Email
                    </label>
                    <input
                      type="email"
                      value={editEmail}
                      onChange={(e) => setEditEmail(e.target.value)}
                      className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-3 py-2 text-[13.5px]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold uppercase text-galla-ink-soft mb-1">
                      Phone
                    </label>
                    <input
                      type="tel"
                      maxLength={15}
                      value={editPhone}
                      onChange={(e) => setEditPhone(formatPhoneInput(e.target.value))}
                      className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-3 py-2 text-[13.5px]"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold uppercase text-galla-ink-soft mb-1">
                    Branch Address
                  </label>
                  <input
                    type="text"
                    value={editAddress}
                    onChange={(e) => setEditAddress(e.target.value)}
                    className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-3 py-2 text-[13.5px]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold uppercase text-galla-ink-soft mb-1">
                    GSTIN
                  </label>
                  <input
                    type="text"
                    maxLength={15}
                    value={editGstin}
                    onChange={(e) => setEditGstin(e.target.value.toUpperCase())}
                    className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-3 py-2 font-mono text-[13px]"
                  />
                </div>
                {shopOn && (
                  <div>
                    <label className="block text-[11px] font-semibold uppercase text-galla-ink-soft mb-1">
                      Google Review Place ID (Shop Only)
                    </label>
                    <input
                      type="text"
                      value={editPlaceId}
                      onChange={(e) => setEditPlaceId(e.target.value)}
                      placeholder="ChIJ..."
                      className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-3 py-2 font-mono text-[13px]"
                    />
                  </div>
                )}
                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    disabled={savingProfile}
                    onClick={() => setEditingProfile(false)}
                    className="rounded-[6px] border border-galla-line px-3.5 py-2 text-[12.5px] cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingProfile}
                    className="inline-flex items-center gap-1.5 rounded-[6px] bg-galla-teal px-4 py-2 text-[12.5px] font-semibold text-white cursor-pointer disabled:opacity-60"
                  >
                    <Save className="h-3.5 w-3.5" />
                    {savingProfile ? "Saving..." : "Save Changes"}
                  </button>
                </div>
              </form>
            ) : (
              <dl className="space-y-3 text-[13px]">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <dt className="text-[11px] font-medium text-galla-ink-soft">Owner Email</dt>
                    <dd className="font-medium text-galla-ink mt-0.5 break-all">
                      {details.salon.ownerEmail || "—"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] font-medium text-galla-ink-soft">Phone</dt>
                    <dd className="font-medium text-galla-ink mt-0.5">
                      {details.salon.phone || "—"}
                    </dd>
                  </div>
                </div>
                <div>
                  <dt className="text-[11px] font-medium text-galla-ink-soft">Branch Address</dt>
                  <dd className="font-medium text-galla-ink mt-0.5">
                    {details.salon.address || "Not provided"}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] font-medium text-galla-ink-soft">GSTIN</dt>
                  <dd className="font-mono font-medium text-galla-ink mt-0.5">
                    {details.salon.hasGstin ? details.salon.gstin : "Not set"}
                  </dd>
                </div>
                {shopOn && (
                  <div>
                    <dt className="text-[11px] font-medium text-galla-ink-soft">
                      Google Review Link
                    </dt>
                    <dd className="mt-0.5 flex items-center justify-between gap-2 flex-wrap">
                      {details.salon.googleReviewUrl ? (
                        <>
                          <span className="font-mono text-[12px] text-galla-ink truncate">
                            {extractGooglePlaceIdOrUrl(details.salon.googleReviewUrl)}
                          </span>
                          <a
                            href={details.salon.googleReviewUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[12px] font-semibold text-galla-teal hover:underline"
                          >
                            Test Link <ExternalLink className="h-3 w-3" />
                          </a>
                        </>
                      ) : (
                        <span className="text-galla-ink-soft">Not configured</span>
                      )}
                    </dd>
                  </div>
                )}
                <div className="pt-2 border-t border-galla-line">
                  <dt className="text-[11px] font-medium text-galla-ink-soft">Referrals</dt>
                  <dd className="mt-1 text-[12.5px] text-galla-ink space-y-0.5">
                    <p>
                      {details.salon.referredBySalon
                        ? `Referred by ${details.salon.referredBySalon.name}`
                        : "Direct onboarding"}
                    </p>
                    {details.salon.referredSalons && details.salon.referredSalons.length > 0 && (
                      <p className="text-galla-teal font-medium">
                        Referred {details.salon.referredSalons.length} client(s) ·{" "}
                        {(details.salon.referralRewardCount || details.salon.referredSalons.length) * 30}d bonus earned
                      </p>
                    )}
                  </dd>
                </div>
              </dl>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: Add-Ons & WhatsApp */}
      {activeTab === "addons" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left: Feature Toggles */}
          <div className="lg:col-span-6 space-y-3">
            <div className="rounded-[10px] border border-galla-line bg-white p-3.5 text-[12px] text-galla-ink-soft">
              Mid-plan add-ons run strictly until the current expiry date (
              <strong className="text-galla-ink">
                {formatShortDate(details.salon.planExpiresAt)}
              </strong>
              ) at your agreed fee.
            </div>

            {details.featuresCatalog.map((feat) => {
              const state = details.resolvedFeatures[feat.key];
              const compatible = isFeatureCompatibleWithModules(
                feat,
                details.salon.enabledModules,
              );
              const isEnabled = compatible && Boolean(state?.enabled);
              const busy = togglingKey === feat.key;
              const showBilling = compatible && billingKey === feat.key;
              const compatLabel = formatFeatureCompatibilityLabel(feat);
              const isFree = (feat.defaultAddonPriceInr || 0) === 0;

              return (
                <div
                  key={feat.key}
                  className={`rounded-[10px] border border-galla-line bg-white p-4 space-y-3 ${
                    !compatible ? "opacity-75 bg-galla-paper/50" : ""
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[13.5px] font-bold text-galla-ink">
                          {feat.name}
                        </span>
                        <span
                          className={`rounded px-1.5 py-0.2 text-[10px] font-semibold ${
                            compatLabel === "Shop Only"
                              ? "bg-amber-100 text-amber-800"
                              : "bg-galla-teal-soft text-galla-teal"
                          }`}
                        >
                          {compatLabel}
                        </span>
                        <span className="rounded bg-galla-paper border border-galla-line px-1.5 py-0.2 font-mono text-[10.5px] font-semibold text-galla-ink-soft">
                          {isFree
                            ? "Free"
                            : `₹${feat.defaultAddonPriceInr.toLocaleString("en-IN")}/${feat.billingCycle === "yearly" ? "yr" : feat.billingCycle}`}
                        </span>
                      </div>
                      <p className="text-[12px] text-galla-ink-soft mt-1">
                        {compatible
                          ? feat.description
                          : "Unavailable for Academy Only — switch Workspace Mode to Salon Shop in Overview."}
                      </p>
                      {isEnabled && (
                        <p className="text-[11px] font-medium text-galla-teal mt-1">
                          Active until {formatShortDate(state?.expiresAt || details.salon.planExpiresAt)}
                        </p>
                      )}
                    </div>

                    <button
                      type="button"
                      disabled={busy || !compatible}
                      onClick={() => handleFeatureSwitch(feat, !isEnabled)}
                      aria-label={`Toggle ${feat.name}`}
                      className={`relative inline-flex h-6 w-11 shrink-0 rounded-full border-2 border-transparent transition-colors disabled:opacity-50 ${
                        !compatible
                          ? "bg-galla-line cursor-not-allowed"
                          : isEnabled
                            ? "bg-galla-teal cursor-pointer"
                            : "bg-galla-line cursor-pointer"
                      }`}
                    >
                      <span
                        className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                          isEnabled ? "translate-x-5" : "translate-x-0"
                        }`}
                      />
                    </button>
                  </div>

                  {showBilling && (
                    <div className="rounded-[8px] border border-galla-line bg-galla-paper p-3 space-y-2.5">
                      <p className="text-[12px] font-semibold text-galla-ink">
                        Confirm Fee (₹) until {formatShortDate(details.salon.planExpiresAt)}
                      </p>
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="number"
                          min={0}
                          value={addonChargeAmt}
                          onChange={(e) => setAddonChargeAmt(e.target.value)}
                          className="rounded-[6px] border border-galla-line bg-white px-2.5 py-1.5 font-mono text-[12.5px]"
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
                          className="rounded-[6px] border border-galla-line bg-white px-2.5 py-1.5 text-[12px]"
                        >
                          <option value="upi">UPI</option>
                          <option value="bank_transfer">Bank</option>
                          <option value="card">Card</option>
                          <option value="cash">Cash</option>
                          <option value="complimentary">Free</option>
                        </select>
                      </div>
                      <input
                        type="text"
                        value={addonNote}
                        onChange={(e) => setAddonNote(e.target.value)}
                        placeholder="Note (optional)"
                        className="w-full rounded-[6px] border border-galla-line bg-white px-2.5 py-1.5 text-[12px]"
                      />
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setBillingKey(null)}
                          className="rounded-[5px] border border-galla-line bg-white px-3 py-1 text-[11.5px] cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleFeatureSwitch(feat, true)}
                          className="rounded-[5px] bg-galla-teal px-3 py-1 text-[11.5px] font-semibold text-white cursor-pointer"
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

          {/* Right: Meta WhatsApp Cloud API (Progressive Disclosure) */}
          <div className="lg:col-span-6 rounded-[10px] border border-galla-line bg-white p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-1.5">
                  <MessageSquare className="h-4 w-4 text-galla-teal" />
                  <h2 className="text-[14px] font-bold text-galla-ink">
                    Meta WhatsApp Cloud API (Client WABA)
                  </h2>
                </div>
                <p className="text-[11.5px] text-galla-ink-soft mt-0.5">
                  Connect the client&apos;s own Meta Business account for automated Shop &amp; Academy alerts.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setWaEnabled((v) => !v)}
                aria-label="Enable Meta WABA"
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

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold uppercase text-galla-ink-soft mb-1">
                  Display WhatsApp Number
                </label>
                <input
                  type="text"
                  value={waDisplayPhone}
                  onChange={(e) => setWaDisplayPhone(e.target.value)}
                  placeholder="+91 98765 43210"
                  className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-2.5 py-1.5 font-mono text-[12px]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold uppercase text-galla-ink-soft mb-1">
                  Phone Number ID
                </label>
                <input
                  type="text"
                  value={waPhoneNumberId}
                  onChange={(e) => setWaPhoneNumberId(e.target.value)}
                  placeholder="412345678901"
                  className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-2.5 py-1.5 font-mono text-[12px]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold uppercase text-galla-ink-soft mb-1">
                  WABA ID
                </label>
                <input
                  type="text"
                  value={waWabaId}
                  onChange={(e) => setWaWabaId(e.target.value)}
                  placeholder="102938475610"
                  className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-2.5 py-1.5 font-mono text-[12px]"
                />
              </div>
              <div>
                <FieldLabel
                  label={`System Access Token ${waHasSavedToken ? "(Saved)" : ""}`}
                  details="Permanent Meta System User token. Encrypted at rest; enter a new value only to rotate."
                  className="block text-[11px] font-semibold uppercase text-galla-ink-soft mb-1"
                />
                <input
                  type="password"
                  autoComplete="off"
                  value={waToken}
                  onChange={(e) => setWaToken(e.target.value)}
                  placeholder={waHasSavedToken ? "Saved · enter to replace" : "Paste Meta token"}
                  className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-2.5 py-1.5 font-mono text-[12px]"
                />
              </div>
            </div>

            {/* Advanced Template Names Collapsed by Default */}
            <div className="border-t border-galla-line pt-2.5">
              <button
                type="button"
                onClick={() => setShowAdvancedWa((v) => !v)}
                className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-galla-ink-soft hover:text-galla-ink cursor-pointer"
              >
                {showAdvancedWa ? (
                  <ChevronUp className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
                )}
                <span>Advanced Meta Template Names &amp; Language</span>
              </button>

              {showAdvancedWa && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 mt-3">
                  <div>
                    <label className="block text-[10.5px] font-semibold text-galla-ink-soft mb-1">
                      Language Code
                    </label>
                    <input
                      type="text"
                      value={waTemplateLang}
                      onChange={(e) => setWaTemplateLang(e.target.value)}
                      className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-2.5 py-1.5 font-mono text-[12px]"
                    />
                  </div>
                  <div>
                    <label className="block text-[10.5px] font-semibold text-galla-ink-soft mb-1">
                      Shop Text Offer Template
                    </label>
                    <input
                      type="text"
                      value={waTextTemplate}
                      onChange={(e) => setWaTextTemplate(e.target.value)}
                      className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-2.5 py-1.5 font-mono text-[12px]"
                    />
                  </div>
                  <div>
                    <label className="block text-[10.5px] font-semibold text-galla-ink-soft mb-1">
                      Shop Image Poster Template
                    </label>
                    <input
                      type="text"
                      value={waImageTemplate}
                      onChange={(e) => setWaImageTemplate(e.target.value)}
                      className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-2.5 py-1.5 font-mono text-[12px]"
                    />
                  </div>
                  <div>
                    <label className="block text-[10.5px] font-semibold text-galla-ink-soft mb-1">
                      Festival Greeting Template
                    </label>
                    <input
                      type="text"
                      value={waFestivalTextTemplate}
                      onChange={(e) => setWaFestivalTextTemplate(e.target.value)}
                      className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-2.5 py-1.5 font-mono text-[12px]"
                    />
                  </div>
                  <div>
                    <label className="block text-[10.5px] font-semibold text-galla-ink-soft mb-1">
                      Festival Poster Template
                    </label>
                    <input
                      type="text"
                      value={waFestivalImageTemplate}
                      onChange={(e) => setWaFestivalImageTemplate(e.target.value)}
                      className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-2.5 py-1.5 font-mono text-[12px]"
                    />
                  </div>
                  <div>
                    <label className="block text-[10.5px] font-semibold text-galla-ink-soft mb-1">
                      Academy Reschedule Template
                    </label>
                    <input
                      type="text"
                      value={waAcademyRescheduleTemplate}
                      onChange={(e) => setWaAcademyRescheduleTemplate(e.target.value)}
                      className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-2.5 py-1.5 font-mono text-[12px]"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[10.5px] font-semibold text-galla-ink-soft mb-1">
                      Academy Holiday Notice Template
                    </label>
                    <input
                      type="text"
                      value={waAcademyHolidayTemplate}
                      onChange={(e) => setWaAcademyHolidayTemplate(e.target.value)}
                      className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-2.5 py-1.5 font-mono text-[12px]"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Test & Save */}
            <div className="flex flex-col sm:flex-row sm:items-center gap-2 pt-2 border-t border-galla-line">
              <select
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
                className="rounded-[6px] border border-galla-line bg-white px-2.5 py-1.5 text-[12px]"
              >
                <option value="offer_text">Offer Text</option>
                <option value="festival_greeting">Festival</option>
                <option value="academy_reschedule">Academy Timing</option>
                <option value="academy_holiday">Academy Holiday</option>
              </select>
              <input
                type="tel"
                value={waTestPhone}
                onChange={(e) => setWaTestPhone(e.target.value)}
                placeholder="Test phone (+91...)"
                className="flex-1 rounded-[6px] border border-galla-line bg-galla-paper px-2.5 py-1.5 font-mono text-[12px]"
              />
              <button
                type="button"
                disabled={waTesting}
                onClick={handleTestWhatsapp}
                className="inline-flex items-center justify-center gap-1 rounded-[6px] border border-galla-line bg-white px-3 py-1.5 text-[12px] font-semibold cursor-pointer hover:bg-galla-paper"
              >
                <Send className="h-3.5 w-3.5 text-galla-teal" />
                {waTesting ? "Sending..." : "Send Test"}
              </button>
              <button
                type="button"
                disabled={waSaving}
                onClick={handleSaveWhatsappConfig}
                className="inline-flex items-center justify-center rounded-[6px] bg-galla-teal px-3.5 py-1.5 text-[12px] font-semibold text-white hover:bg-galla-teal/90 cursor-pointer"
              >
                {waSaving ? "Saving..." : "Save WABA"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: Security & PINs */}
      {activeTab === "security" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <form
            onSubmit={handleSaveSecurity}
            className="lg:col-span-7 rounded-[10px] border border-galla-line bg-white p-5 space-y-4"
          >
            <h2 className="text-[14px] font-bold text-galla-ink border-b border-galla-line pb-2.5">
              Reset Password &amp; Dual-PIN Access
            </h2>
            <p className="text-[12.5px] text-galla-ink-soft">
              Leave any field blank to keep the existing credential unchanged. Updating the password logs out active shop/academy sessions immediately.
            </p>

            <div>
              <label className="block text-[11px] font-semibold uppercase text-galla-ink-soft mb-1">
                New Account Password (Min 6 chars)
              </label>
              <input
                type="text"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Leave blank to keep current password"
                className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-3 py-2 text-[13.5px]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <FieldLabel
                  label="New Owner PIN (6 digits)"
                  details="Unlocks full P&L analytics, history, and shop/academy settings."
                  className="block text-[11px] font-semibold uppercase text-galla-ink-soft mb-1"
                />
                <input
                  type="text"
                  maxLength={6}
                  value={newOwnerPin}
                  onChange={(e) => setNewOwnerPin(e.target.value.replace(/\D/g, ""))}
                  placeholder="6 digits"
                  className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-3 py-2 font-mono text-[14px] font-bold tracking-widest text-center"
                />
              </div>
              <div>
                <FieldLabel
                  label="New Staff PIN (6 digits)"
                  details="Counter/Academy daily operations and Today's summary only."
                  className="block text-[11px] font-semibold uppercase text-galla-ink-soft mb-1"
                />
                <input
                  type="text"
                  maxLength={6}
                  value={newStaffPin}
                  onChange={(e) => setNewStaffPin(e.target.value.replace(/\D/g, ""))}
                  placeholder="6 digits"
                  className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-3 py-2 font-mono text-[14px] font-bold tracking-widest text-center"
                />
              </div>
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="submit"
                disabled={savingSecurity}
                className="inline-flex items-center gap-1.5 rounded-[6px] bg-galla-teal hover:bg-galla-teal/90 px-4 py-2 text-[13px] font-semibold text-white cursor-pointer disabled:opacity-60"
              >
                <Save className="h-3.5 w-3.5" />
                {savingSecurity ? "Updating..." : "Update Credentials"}
              </button>
            </div>
          </form>

          <div className="lg:col-span-5 rounded-[10px] border border-galla-line bg-white p-5 space-y-3">
            <h2 className="text-[14px] font-bold text-galla-ink">
              Login &amp; PIN Rate-Limit Lockout
            </h2>
            <p className="text-[12.5px] text-galla-ink-soft leading-relaxed">
              If the salon entered a wrong password or PIN too many times and got temporarily locked out, clear the cooldown immediately.
            </p>
            <button
              type="button"
              disabled={unlocking}
              onClick={handleUnlockLogins}
              className="inline-flex items-center gap-1.5 rounded-[6px] border border-galla-line bg-white hover:bg-galla-paper px-3.5 py-2 text-[12.5px] font-semibold text-galla-ink cursor-pointer"
            >
              <Unlock className="h-3.5 w-3.5 text-galla-teal" />
              {unlocking ? "Clearing Locks..." : "Clear Login Locks"}
            </button>
          </div>
        </div>
      )}

      {/* TAB 4: Billing & Documents */}
      {activeTab === "billing" && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-[10px] border border-galla-line bg-white p-4">
            <div>
              <h2 className="text-[14px] font-bold text-galla-ink">
                Subscription Transactions &amp; Legal Documents
              </h2>
              <p className="text-[12px] text-galla-ink-soft">
                Master Agreement Ref: <strong>{details.salon.masterAgreementRef || "Generated on first paid bill"}</strong>
              </p>
            </div>
            <Link
              href={`/salons/${clientRouteSlug}/documents`}
              className="inline-flex items-center gap-1.5 rounded-[6px] bg-galla-teal hover:bg-galla-teal/90 text-white px-3.5 py-2 text-[12.5px] font-semibold self-start sm:self-auto"
            >
              <FileSignature className="h-3.5 w-3.5" />
              Open Document Studio
            </Link>
          </div>

          {details.subscriptionEvents.length === 0 ? (
            <div className="rounded-[10px] border border-dashed border-galla-line bg-white p-8 text-center text-[13px] text-galla-ink-soft">
              No transactions recorded yet for this client.
            </div>
          ) : (
            <div className="space-y-2.5">
              {details.subscriptionEvents.map((ev) => {
                const paid = Number(ev.amountPaid || 0);
                const refunded = Number(ev.refundedAmountInr || 0);
                const canDocs = isPaidDocumentEligibleEvent(ev);
                const canRefund = ev.action !== "refunded" && paid > 0 && paid - refunded > 0;
                return (
                  <div
                    key={ev._id}
                    className="rounded-[10px] border border-galla-line bg-white p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-[12.5px]"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold capitalize text-galla-ink">
                          {ev.action.replace(/_/g, " ")} · {ev.featureKey || ev.planKey || ev.planType}
                        </span>
                        {ev.receiptRef && (
                          <span className="rounded bg-galla-paper border border-galla-line px-1.5 py-0.2 font-mono text-[10.5px] font-semibold">
                            {ev.receiptRef}
                          </span>
                        )}
                      </div>
                      <p className="text-[12px] text-galla-ink-soft">
                        {formatShortDate(ev.periodStart)} → {formatShortDate(ev.periodEnd)} · Recorded{" "}
                        {formatDateTime(ev.createdAt)}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 flex-wrap">
                      {typeof ev.amountPaid === "number" && (
                        <span
                          className={`font-mono font-bold mr-1 ${
                            ev.action === "refunded" ? "text-galla-brick" : "text-galla-sage"
                          }`}
                        >
                          {ev.action === "refunded" ? "-" : "+"}₹{ev.amountPaid.toLocaleString("en-IN")}
                        </span>
                      )}
                      {canDocs && (
                        <>
                          <Link
                            href={`/salons/${clientRouteSlug}/documents?type=agreement&event=${ev._id}`}
                            className="inline-flex items-center gap-1 rounded-[5px] border border-galla-line bg-white px-2.5 py-1 text-[11.5px] font-semibold text-galla-ink hover:bg-galla-paper"
                          >
                            <FileSignature className="h-3 w-3 text-galla-teal" />
                            Agreement
                          </Link>
                          <Link
                            href={`/salons/${clientRouteSlug}/documents?type=receipt&event=${ev._id}`}
                            className="inline-flex items-center gap-1 rounded-[5px] border border-galla-line bg-white px-2.5 py-1 text-[11.5px] font-semibold text-galla-ink hover:bg-galla-paper"
                          >
                            <ReceiptIndianRupee className="h-3 w-3 text-galla-teal" />
                            Bill
                          </Link>
                        </>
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
                          className="inline-flex items-center gap-1 rounded-[5px] border border-galla-brick/30 bg-galla-brick-soft px-2.5 py-1 text-[11.5px] font-semibold text-galla-brick cursor-pointer"
                        >
                          <RotateCcw className="h-3 w-3" />
                          Refund
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Small Confirmation Dialogs Only */}
      <ImpersonateReasonModal
        isOpen={impersonatingOpen}
        salon={{ _id: details.salon._id, name: details.salon.name }}
        onClose={() => setImpersonatingOpen(false)}
        onSuccess={(msg) => showToast(msg, "success")}
      />

      <RefundEventModal
        isOpen={Boolean(refundTarget)}
        event={refundTarget}
        onClose={() => setRefundTarget(null)}
        onSuccess={(msg) => {
          showToast(msg, "success");
          loadDetails();
        }}
      />

      {statusDialogOpen && (
        <div
          onClick={() => {
            if (!statusUpdating) setStatusDialogOpen(false);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-galla-ink/50 p-4 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-[10px] bg-white p-6 shadow-xl border border-galla-line space-y-4"
          >
            <h2 className="text-[17px] font-bold text-galla-ink">
              {isPaused ? "Reactivate Client Account?" : "Pause Client Account?"}
            </h2>
            <p className="text-[12.5px] text-galla-ink-soft">
              {isPaused
                ? `Restores portal access for ${details.salon.name} immediately.`
                : `Immediately blocks login and counter access for ${details.salon.name}.`}
            </p>
            <form onSubmit={handleConfirmStatus} className="space-y-3">
              <input
                type="text"
                maxLength={300}
                value={statusReason}
                onChange={(e) => setStatusReason(e.target.value)}
                placeholder="Reason (optional)"
                className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-3 py-2 text-[13px]"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setStatusDialogOpen(false)}
                  className="rounded-[6px] border border-galla-line px-4 py-2 text-[12.5px] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={statusUpdating}
                  className={`inline-flex items-center gap-1.5 rounded-[6px] px-4 py-2 text-[12.5px] font-semibold text-white cursor-pointer ${
                    isPaused ? "bg-galla-sage" : "bg-galla-brick"
                  }`}
                >
                  {statusUpdating && <CheckCircle2 className="h-3.5 w-3.5 animate-spin" />}
                  {isPaused ? "Confirm Reactivate" : "Confirm Pause"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
