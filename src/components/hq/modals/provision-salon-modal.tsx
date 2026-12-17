"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import {
  X,
  ArrowLeft,
  Mail,
  RefreshCw,
  Loader2,
  Store,
  Calendar,
  Hash,
  KeyRound,
  ChevronDown,
  ChevronUp,
  Sparkles,
  Eye,
  EyeOff,
  Clock,
  CheckCircle2,
  FileSignature,
  Star,
  ExternalLink,
  Gift,
} from "lucide-react";
import {
  sendProvisionOtpAction,
  verifyProvisionOtpAndCreateAction,
  type PlanType,
} from "@/app/hq/actions";
import { useUiLayer } from "@/lib/ui/layer-stack";
import {
  formatCooldownTimer,
  formatPhoneNumber,
  formatPhoneInput,
  GOOGLE_REVIEW_PREFIX,
  extractGooglePlaceIdOrUrl,
  buildGoogleReviewUrl,
} from "@/lib/utils";
import {
  BillingLedgerFields,
  type BillingPaymentMode,
} from "@/components/hq/billing-ledger-fields";
import { FieldLabel } from "@/components/hq/field-label";
import { PostTransactionDocPrompt } from "@/components/hq/post-transaction-doc-prompt";
import type {
  FeatureCatalogOption,
  PlanCatalogOption,
} from "@/components/hq/modals/recharge-modal";
import {
  computeRechargeQuoteBreakdown,
  validateCashPaymentLimit,
} from "@/lib/subscriptions/recharge-calc";

export interface ProvisionFeatureOption extends FeatureCatalogOption {
  description?: string;
  rolloutStage?: "disabled" | "beta" | "live";
}

export interface ExistingReferrerSalon {
  _id: string;
  name: string;
  tenantCode?: string;
  status: string;
  planType: string;
  planKey?: string;
  planExpiresAt?: string | null;
}

interface Props {
  isOpen: boolean;
  onClose: () => void;
  plansCatalog?: PlanCatalogOption[];
  featuresCatalog?: ProvisionFeatureOption[];
  existingSalons?: ExistingReferrerSalon[];
  onSuccess?: (message: string, tone?: "success" | "error") => void;
  onGenerateDocument?: (
    tenantId: string,
    docType: "agreement" | "receipt",
    eventId?: string | null,
  ) => void;
}

function toLocalYyyyMmDd(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function parseLocalDate(dateStr: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (match) {
    return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  }
  const parsed = new Date(dateStr);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function calculateDateFromDays(days: number): string {
  if (!days || days < 1) return "";
  const d = new Date();
  d.setDate(d.getDate() + days);
  return toLocalYyyyMmDd(d);
}

function calculateDaysFromDate(dateStr: string): number {
  if (!dateStr) return 0;
  const target = parseLocalDate(dateStr);
  if (!target) return 0;
  const now = new Date();
  target.setHours(0, 0, 0, 0);
  now.setHours(0, 0, 0, 0);
  const diffTime = target.getTime() - now.getTime();
  const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
  return Math.max(0, diffDays);
}

export function ProvisionSalonModal({
  isOpen,
  onClose,
  plansCatalog = [],
  featuresCatalog = [],
  existingSalons = [],
  onSuccess,
  onGenerateDocument,
}: Props) {
  // Profile fields
  const [name, setName] = useState("");
  const [ownerEmail, setOwnerEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [gstin, setGstin] = useState("");
  const [googlePlaceId, setGooglePlaceId] = useState("");
  const [referredByTenantId, setReferredByTenantId] = useState("");
  const [currency, setCurrency] = useState("INR");

  // Credentials fields
  const [showCredentials, setShowCredentials] = useState(false);
  const [password, setPassword] = useState("password123");
  const [showPassword, setShowPassword] = useState(false);
  const [ownerPin, setOwnerPin] = useState("888888");
  const [staffPin, setStaffPin] = useState("567890");

  // Subscription & Expiry fields
  const [moduleMode, setModuleMode] = useState<"shop" | "academy" | "both">("shop");
  const [planType, setPlanType] = useState<PlanType>("trial");
  const [planKey, setPlanKey] = useState<string>("trial");
  const [selectedAddonKeys, setSelectedAddonKeys] = useState<string[]>([]);
  const [trialDays, setTrialDays] = useState(28);
  const [expiresAt, setExpiresAt] = useState(() => calculateDateFromDays(28));
  const [amountPaid, setAmountPaid] = useState("");
  const [amountOverridden, setAmountOverridden] = useState(false);
  const [paymentMode, setPaymentMode] = useState<BillingPaymentMode>("");
  const [paymentNote, setPaymentNote] = useState("");
  const [provisionedTarget, setProvisionedTarget] = useState<{
    tenantId: string;
    salonName: string;
    tenantCode: string;
    eventId?: string | null;
    agreementRef?: string | null;
    receiptRef?: string | null;
    isNewAgreement?: boolean;
    address?: string;
    gstin?: string;
    paymentNote?: string;
    referralRewardInfo?: {
      referrerName: string;
      referrerCode: string;
      newExpiresAt: string;
    } | null;
  } | null>(null);

  const [step, setStep] = useState<"form" | "otp">("form");
  const [verificationToken, setVerificationToken] = useState("");
  const [otp, setOtp] = useState("");
  const [resendCooldown, setResendCooldown] = useState(0);
  const [resendLoading, setResendLoading] = useState(false);
  const [lockCooldown, setLockCooldown] = useState(0);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isSubmittingRef = React.useRef(false);
  const isLockedOut = lockCooldown > 0;

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = setTimeout(() => {
      setResendCooldown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearTimeout(timer);
  }, [resendCooldown]);

  useEffect(() => {
    if (lockCooldown <= 0) return;
    const timer = setTimeout(() => {
      setLockCooldown((prev) => {
        if (prev <= 1) {
          setError(null);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearTimeout(timer);
  }, [lockCooldown]);

  const eligibleReferrers = React.useMemo(
    () => existingSalons.filter((s) => s.status !== "suspended"),
    [existingSalons],
  );
  const selectedReferrer = React.useMemo(
    () => eligibleReferrers.find((s) => s._id === referredByTenantId) || null,
    [eligibleReferrers, referredByTenantId],
  );

  const availableAddons = React.useMemo(
    () => featuresCatalog.filter((f) => f.rolloutStage !== "disabled"),
    [featuresCatalog],
  );
  const activePlans = React.useMemo(
    () => plansCatalog.filter((p) => p.isActive),
    [plansCatalog],
  );
  const selectedPlanObj = React.useMemo(
    () =>
      activePlans.find((p) => p.key === planKey) ||
      activePlans.find((p) => p.tenantPlanType === planType) ||
      activePlans[0] ||
      null,
    [activePlans, planKey, planType],
  );
  const selectedPlanBundledKeys = React.useMemo(
    () => selectedPlanObj?.bundledFeatures || [],
    [selectedPlanObj],
  );
  const excludedAddonKeys = React.useMemo(
    () => selectedPlanBundledKeys.filter((k) => !selectedAddonKeys.includes(k)),
    [selectedPlanBundledKeys, selectedAddonKeys],
  );

  const quoteBreakdown = React.useMemo(() => {
    const pickedAddons = availableAddons.filter((a) => selectedAddonKeys.includes(a.key));
    return computeRechargeQuoteBreakdown({
      planPriceInr: selectedPlanObj?.defaultPriceInr ?? 0,
      durationDays: trialDays || selectedPlanObj?.durationDays || null,
      bundledFeatureKeys: selectedPlanBundledKeys,
      enabledAddons: pickedAddons.map((a) => ({
        key: a.key,
        name: a.name,
        addonPriceInr: a.defaultAddonPriceInr,
        billingCycle: a.billingCycle,
      })),
    });
  }, [availableAddons, selectedAddonKeys, selectedPlanObj, selectedPlanBundledKeys, trialDays]);

  const applySuggestedAmount = React.useCallback(
    (
      planObj: PlanCatalogOption | undefined | null,
      nextPlanType: PlanType,
      nextDays: number,
      nextAddons: string[],
    ) => {
      const pickedAddons = availableAddons.filter((a) => nextAddons.includes(a.key));
      const { totalInr } = computeRechargeQuoteBreakdown({
        planPriceInr: planObj?.defaultPriceInr ?? 0,
        durationDays: nextDays,
        bundledFeatureKeys: planObj?.bundledFeatures || [],
        enabledAddons: pickedAddons.map((a) => ({
          key: a.key,
          name: a.name,
          addonPriceInr: a.defaultAddonPriceInr,
          billingCycle: a.billingCycle,
        })),
      });
      if (totalInr > 0) {
        setAmountPaid(String(totalInr));
        if (!paymentMode || paymentMode === "complimentary") {
          setPaymentMode("upi");
        }
      } else if (nextPlanType === "trial") {
        setAmountPaid("");
      } else {
        setAmountPaid("0");
        if (!paymentMode) setPaymentMode("complimentary");
      }
    },
    [availableAddons, paymentMode],
  );

  // Sync initial catalog plan & bundled features cleanly when modal opens
  const catalogInitializedRef = React.useRef(false);
  useEffect(() => {
    if (!isOpen) {
      catalogInitializedRef.current = false;
      return;
    }
    if (catalogInitializedRef.current || activePlans.length === 0) return;
    catalogInitializedRef.current = true;
    const starterPlan =
      activePlans.find((p) => p.key === "trial") ||
      activePlans.find((p) => p.tenantPlanType === "trial") ||
      activePlans[0];
    if (!starterPlan) return;
    const nextDays =
      starterPlan.durationDays || (starterPlan.tenantPlanType === "trial" ? 28 : 365);
    const bundled = (starterPlan.bundledFeatures || []).filter((k) =>
      availableAddons.some((a) => a.key === k),
    );
    setPlanType(starterPlan.tenantPlanType);
    setPlanKey(starterPlan.key);
    if (starterPlan.enabledModules) {
      setModuleMode(
        starterPlan.enabledModules.academy && starterPlan.enabledModules.shop !== false
          ? "both"
          : starterPlan.enabledModules.academy
            ? "academy"
            : "shop",
      );
    }
    setTrialDays(nextDays);
    setExpiresAt(calculateDateFromDays(nextDays));
    setSelectedAddonKeys(bundled);
    setAmountOverridden(false);
    applySuggestedAmount(starterPlan, starterPlan.tenantPlanType, nextDays, bundled);
  }, [isOpen, activePlans, availableAddons, applySuggestedAmount]);

  // Select any plan tier from Plan Catalog, automatically loading its duration, bundled add-ons & price
  const handleSelectPlan = (plan: PlanCatalogOption) => {
    setPlanType(plan.tenantPlanType);
    setPlanKey(plan.key);
    if (plan.enabledModules) {
      setModuleMode(
        plan.enabledModules.academy && plan.enabledModules.shop !== false
          ? "both"
          : plan.enabledModules.academy
            ? "academy"
            : "shop",
      );
    }
    const nextDays = plan.durationDays || (plan.tenantPlanType === "trial" ? 28 : 365);
    const bundledSet = new Set(
      (plan.bundledFeatures || []).filter((k) => availableAddons.some((a) => a.key === k)),
    );
    // Preserve any extra unbundled add-ons the admin already ticked + add newly bundled add-ons
    const extraKeep = selectedAddonKeys.filter(
      (k) => !selectedPlanBundledKeys.includes(k),
    );
    const nextAddons = Array.from(new Set([...bundledSet, ...extraKeep]));
    setSelectedAddonKeys(nextAddons);
    setTrialDays(nextDays);
    setExpiresAt(calculateDateFromDays(nextDays));
    setAmountOverridden(false);
    applySuggestedAmount(plan, plan.tenantPlanType, nextDays, nextAddons);
  };

  const toggleAddon = (key: string) => {
    const next = selectedAddonKeys.includes(key)
      ? selectedAddonKeys.filter((k) => k !== key)
      : [...selectedAddonKeys, key];
    setSelectedAddonKeys(next);
    if (!amountOverridden) {
      applySuggestedAmount(selectedPlanObj, planType, trialDays, next);
    }
  };

  // Synchronized days input handler
  const handleDaysChange = (daysVal: number) => {
    setTrialDays(daysVal);
    if (daysVal > 0) {
      setExpiresAt(calculateDateFromDays(daysVal));
      if (!amountOverridden) {
        applySuggestedAmount(selectedPlanObj, planType, daysVal, selectedAddonKeys);
      }
    } else {
      setExpiresAt("");
    }
  };

  // Synchronized date picker handler
  const handleDateChange = (dateVal: string) => {
    setExpiresAt(dateVal);
    if (dateVal) {
      const daysVal = calculateDaysFromDate(dateVal);
      setTrialDays(daysVal);
      if (!amountOverridden && daysVal > 0) {
        applySuggestedAmount(selectedPlanObj, planType, daysVal, selectedAddonKeys);
      }
    }
  };

  // Quick Presets
  const applyPreset = (daysCount: number) => {
    setTrialDays(daysCount);
    setExpiresAt(calculateDateFromDays(daysCount));
    if (!amountOverridden) {
      applySuggestedAmount(selectedPlanObj, planType, daysCount, selectedAddonKeys);
    }
  };

  const reset = () => {
    setName("");
    setOwnerEmail("");
    setPhone("");
    setAddress("");
    setGstin("");
    setGooglePlaceId("");
    setReferredByTenantId("");
    setCurrency("INR");
    setPassword("password123");
    setOwnerPin("888888");
    setStaffPin("567890");
    setShowCredentials(false);
    setModuleMode("shop");
    setPlanType("trial");
    setPlanKey("trial");
    setSelectedAddonKeys([]);
    setTrialDays(28);
    setExpiresAt(calculateDateFromDays(28));
    setAmountPaid("");
    setAmountOverridden(false);
    setPaymentMode("");
    setPaymentNote("");
    setProvisionedTarget(null);
    setStep("form");
    setVerificationToken("");
    setOtp("");
    setResendCooldown(0);
    setResendLoading(false);
    setLockCooldown(0);
    setInfoMsg(null);
    setError(null);
  };

  const handleClose = () => {
    if (loading) return;
    reset();
    onClose();
  };

  useUiLayer(isOpen, handleClose, { disabled: loading });

  if (!isOpen) return null;

  const buildPayload = () => ({
    name: name.trim(),
    ownerEmail: ownerEmail.trim().toLowerCase(),
    phone: phone.trim() ? formatPhoneNumber(phone) || phone.trim() : undefined,
    address: address.trim() || undefined,
    gstin: gstin.trim().toUpperCase() || undefined,
    googleReviewUrl: buildGoogleReviewUrl(googlePlaceId) || undefined,
    referredByTenantId: referredByTenantId.trim() || undefined,
    currency,
    password: password.trim() || "password123",
    ownerPin: ownerPin.trim() || "888888",
    staffPin: staffPin.trim() || "567890",
    planType,
    planKey,
    selectedAddonKeys,
    excludedAddonKeys,
    trialDays,
    expiresAt,
    amountPaid: amountPaid.trim() ? Number(amountPaid) : undefined,
    paymentMode: paymentMode || undefined,
    paymentNote: paymentNote.trim() || undefined,
    enabledModules: {
      shop: moduleMode === "shop" || moduleMode === "both",
      academy: moduleMode === "academy" || moduleMode === "both",
    },
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingRef.current || lockCooldown > 0) return;

    if (!name.trim() || name.trim().length < 2) {
      setError("Salon name must be at least 2 characters.");
      return;
    }
    if (!ownerEmail.trim()) {
      setError("Owner email is required.");
      return;
    }

    if (trialDays < 1 && !expiresAt) {
      setError("Please enter duration in days or select an expiry date.");
      return;
    }

    const cleanPwd = password.trim() || "password123";
    const cleanOwnerPin = ownerPin.trim() || "888888";
    const cleanStaffPin = staffPin.trim() || "567890";
    if (cleanPwd.length < 6) {
      setError("Default password must be at least 6 characters.");
      return;
    }
    if (!/^\d{6}$/.test(cleanOwnerPin) || !/^\d{6}$/.test(cleanStaffPin)) {
      setError("Owner PIN and Staff PIN must each be exactly 6 digits.");
      return;
    }
    if (cleanOwnerPin === cleanStaffPin) {
      setError("Owner PIN and Staff PIN cannot be identical.");
      return;
    }

    const parsedAmt = amountPaid.trim() ? Number(amountPaid) : 0;
    if (planType === "active") {
      if (!amountPaid.trim() || Number.isNaN(parsedAmt) || parsedAmt < 0) {
        setError("Please enter the subscription payment amount (₹0 or above) for a paid plan.");
        return;
      }
      if (!paymentMode) {
        setError("Please select a payment mode for this paid plan.");
        return;
      }
    }
    const cashPolicyErr = validateCashPaymentLimit(parsedAmt, paymentMode);
    if (cashPolicyErr) {
      setError(cashPolicyErr);
      return;
    }

    isSubmittingRef.current = true;
    setLoading(true);
    setError(null);
    setInfoMsg(null);

    try {
      const res = await sendProvisionOtpAction(buildPayload());

      if (res.success && res.verificationToken) {
        setVerificationToken(res.verificationToken);
        setOtp("");
        setResendCooldown(30);
        if (res.provider === "mock") {
          setInfoMsg("Dev mode: Verification OTP logged to server console.");
        }
        setStep("otp");
      } else {
        if (res.retryAfterSeconds && res.retryAfterSeconds > 0) {
          setLockCooldown(res.retryAfterSeconds);
        }
        setError(res.error ?? "Failed to send verification OTP.");
      }
    } catch {
      setError("A network error occurred. Please try again.");
    } finally {
      isSubmittingRef.current = false;
      setLoading(false);
    }
  };

  const handleResendOtp = async () => {
    if (resendLoading || resendCooldown > 0 || loading || lockCooldown > 0) return;
    setResendLoading(true);
    setError(null);
    setInfoMsg(null);

    try {
      const res = await sendProvisionOtpAction(buildPayload());
      if (res.success && res.verificationToken) {
        setVerificationToken(res.verificationToken);
        setOtp("");
        setResendCooldown(30);
        setInfoMsg(
          res.provider === "mock"
            ? "New verification OTP logged to server console (dev mock)."
            : `A new 6-digit verification code has been sent to ${ownerEmail.trim().toLowerCase()}.`,
        );
      } else {
        if (res.retryAfterSeconds && res.retryAfterSeconds > 0) {
          setLockCooldown(res.retryAfterSeconds);
        }
        setError(res.error ?? "Failed to resend verification code.");
      }
    } catch {
      setError("Network error while resending verification code.");
    } finally {
      setResendLoading(false);
    }
  };

  const handleBackToForm = () => {
    if (loading || resendLoading) return;
    setStep("form");
    setOtp("");
    setError(null);
    setInfoMsg(null);
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingRef.current || lockCooldown > 0) return;

    const cleanOtp = otp.replace(/\s+/g, "");
    if (!/^\d{6}$/.test(cleanOtp)) {
      setError("Please enter the 6-digit numeric verification code.");
      return;
    }

    isSubmittingRef.current = true;
    setLoading(true);
    setError(null);

    try {
      const res = await verifyProvisionOtpAndCreateAction({
        verificationToken,
        otp: cleanOtp,
        data: buildPayload(),
      });

      if (res.success) {
        const codeSuffix = res.tenantCode ? ` (${res.tenantCode})` : "";
        const refNote = res.referralRewardInfo
          ? ` +1 month (30d) credited to ${res.referralRewardInfo.referrerName}.`
          : "";
        if (res.welcomeEmailSent === false) {
          onSuccess?.(
            `Provisioned ${res.salonName || name.trim()}${codeSuffix}, but welcome email could not be sent — share credentials manually.${refNote}`,
            "error",
          );
        } else {
          onSuccess?.(
            `Provisioned ${res.salonName || name.trim()}${codeSuffix} and dispatched welcome email.${refNote}`,
            "success",
          );
        }
        if (planType === "active" && res.tenantId && res.receiptRef && onGenerateDocument) {
          setProvisionedTarget({
            tenantId: res.tenantId,
            salonName: res.salonName || name.trim(),
            tenantCode: res.tenantCode || "",
            eventId: res.eventId || null,
            agreementRef: res.agreementRef || null,
            receiptRef: res.receiptRef || null,
            isNewAgreement: Boolean(res.isNewAgreement),
            address: address.trim(),
            gstin: gstin.trim().toUpperCase(),
            paymentNote: paymentNote.trim(),
            referralRewardInfo: res.referralRewardInfo || null,
          });
        } else {
          reset();
          onClose();
        }
      } else {
        if (res.retryAfterSeconds && res.retryAfterSeconds > 0) {
          setLockCooldown(res.retryAfterSeconds);
          setOtp("");
        }
        setError(res.error ?? "Verification failed. Please check the OTP and try again.");
      }
    } catch {
      setError("A network error occurred while verifying the OTP.");
    } finally {
      isSubmittingRef.current = false;
      setLoading(false);
    }
  };

  const formattedExpiryDisplay = expiresAt
    ? new Date(expiresAt + "T00:00:00").toLocaleDateString("en-IN", {
        weekday: "short",
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : null;

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-white font-sans animate-in fade-in duration-150">
      {/* Sticky Header */}
      <div className="shrink-0 border-b border-galla-line bg-white px-4 py-3 sm:px-6 sm:py-4">
        <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            {step === "otp" ? (
              <button
                type="button"
                onClick={handleBackToForm}
                disabled={loading || resendLoading}
                className="h-9 w-9 shrink-0 rounded-[8px] bg-galla-paper border border-galla-line hover:bg-galla-teal/10 hover:border-galla-teal/30 flex items-center justify-center text-galla-ink transition-all cursor-pointer disabled:opacity-50"
                title="Back to salon details"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
            ) : (
              <div className="h-9 w-9 shrink-0 rounded-[8px] bg-galla-teal/10 flex items-center justify-center">
                <Store className="h-5 w-5 text-galla-teal" />
              </div>
            )}
            <div className="min-w-0">
              <h2 className="truncate text-[15px] sm:text-[17px] font-bold text-galla-ink">
                {provisionedTarget
                  ? "Salon Provisioned"
                  : step === "otp"
                    ? "Verify Owner Email"
                    : "Provision New Salon"}
              </h2>
              <p className="truncate text-[12px] text-galla-ink-soft">
                {provisionedTarget
                  ? "Optionally generate Agreement & Bill now or skip for later"
                  : step === "otp"
                    ? "Step 2 of 2 • Salon is created only after email verification"
                    : "Create full salon profile and access"}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            disabled={loading}
            aria-label="Close modal"
            className="h-9 w-9 rounded-[6px] bg-galla-surface border border-galla-line hover:bg-galla-paper flex items-center justify-center text-galla-ink shadow-2xs transition-all cursor-pointer shrink-0 disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Full-Screen Scrollable Form / OTP Body */}
      <div className="flex-1 min-h-0 overflow-y-auto bg-galla-paper/40 px-4 py-4 sm:px-6 sm:py-6">
        <div className="mx-auto w-full max-w-6xl space-y-4">
          {error && (
            <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-[13px] rounded-[8px] flex items-start gap-2">
              <span className="font-semibold shrink-0">Error:</span>
              <span className="min-w-0 break-words">{error}</span>
            </div>
          )}

          {isLockedOut && (
            <div className="p-2.5 bg-amber-50 border border-amber-200 text-amber-900 text-[12.5px] rounded-[8px] flex items-center justify-center gap-2 font-medium">
              <Clock className="h-4 w-4 text-amber-600 shrink-0" />
              <span>Verification temporarily locked. Retry in {formatCooldownTimer(lockCooldown)}</span>
            </div>
          )}

          {infoMsg && (
            <div className="p-3 bg-galla-teal-soft border border-galla-teal/20 text-galla-teal text-[12.5px] rounded-[8px]">
              {infoMsg}
            </div>
          )}

          {provisionedTarget ? (
            <PostTransactionDocPrompt
              title={`${provisionedTarget.salonName}${
                provisionedTarget.tenantCode ? ` (${provisionedTarget.tenantCode})` : ""
              } is Live!`}
              subtitle="Commercial Bill & B2B Agreement have been generated for this paid onboarding."
              tenantId={provisionedTarget.tenantId}
              eventId={provisionedTarget.eventId}
              receiptRef={provisionedTarget.receiptRef}
              agreementRef={provisionedTarget.agreementRef}
              isNewAgreement={provisionedTarget.isNewAgreement}
              defaultAddress={provisionedTarget.address}
              defaultGstin={provisionedTarget.gstin}
              defaultTransactionRef={provisionedTarget.paymentNote}
              referralRewardInfo={provisionedTarget.referralRewardInfo}
              onGenerateDocument={(tid, docType, evId) =>
                onGenerateDocument?.(tid, docType, evId)
              }
              onDone={() => {
                reset();
                onClose();
              }}
            />
          ) : step === "otp" ? (
            <form
              id="provision-otp-form"
              onSubmit={handleVerifyOtp}
              className="mx-auto max-w-xl rounded-[10px] border border-galla-line bg-white p-4 sm:p-6 space-y-4 shadow-2xs"
            >
              <div className="p-4 bg-galla-paper border border-galla-line rounded-[8px] space-y-2">
                <div className="flex items-start gap-3">
                  <div className="h-9 w-9 rounded-[6px] bg-galla-teal/10 text-galla-teal flex items-center justify-center shrink-0 mt-0.5">
                    <Mail className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-[13px] font-semibold text-galla-ink">
                      6-digit verification code sent
                    </div>
                    <p className="text-[12.5px] text-galla-ink-soft mt-0.5 leading-relaxed">
                      Enter the OTP sent to{" "}
                      <strong className="text-galla-ink font-semibold break-all">
                        {ownerEmail.trim().toLowerCase()}
                      </strong>{" "}
                      to confirm email ownership and provision{" "}
                      <strong className="text-galla-ink font-semibold">
                        {name.trim()}
                      </strong>
                      .
                    </p>
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-[12px] font-semibold text-galla-ink-soft uppercase tracking-wide mb-1.5">
                  Email Verification OTP <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  autoFocus
                  maxLength={6}
                  disabled={loading || isLockedOut}
                  value={otp}
                  onChange={(e) => {
                    setOtp(e.target.value.replace(/\D/g, "").slice(0, 6));
                    if (error) setError(null);
                  }}
                  placeholder="000000"
                  className="w-full bg-galla-paper border border-galla-line rounded-[6px] px-4 py-3 text-[24px] font-mono font-bold tracking-[0.45em] text-center text-galla-ink focus:outline-none focus:border-galla-teal focus:ring-2 focus:ring-galla-teal/15 transition-all placeholder:text-galla-ink-soft/30 disabled:opacity-60 disabled:cursor-not-allowed"
                />
                <div className="flex items-center justify-between mt-2 text-[12px] text-galla-ink-soft">
                  <span>Code valid for 15 minutes</span>
                  <button
                    type="button"
                    onClick={handleResendOtp}
                    disabled={resendLoading || resendCooldown > 0 || loading || isLockedOut}
                    className="inline-flex items-center gap-1.5 font-semibold text-galla-teal hover:underline disabled:opacity-50 disabled:no-underline cursor-pointer disabled:cursor-not-allowed"
                  >
                    <RefreshCw className={`h-3 w-3 ${resendLoading ? "animate-spin" : ""}`} />
                    <span>
                      {resendLoading
                        ? "Sending..."
                        : resendCooldown > 0
                          ? `Resend in ${resendCooldown}s`
                          : "Resend OTP"}
                    </span>
                  </button>
                </div>
              </div>
            </form>
          ) : (
            <form
              id="provision-form"
              onSubmit={handleSubmit}
              className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6 items-start"
            >
              {/* ── Left Column: Salon Profile & Default Credentials ─── */}
              <div className="space-y-4 sm:space-y-5">
                <div className="rounded-[10px] border border-galla-line bg-white p-4 sm:p-5 space-y-3.5 shadow-2xs">
                  <div className="text-[12px] font-bold uppercase tracking-wider text-galla-teal">
                    Salon Profile Details
                  </div>

                  <div>
                    <label className="block text-[11.5px] sm:text-[12px] font-semibold text-galla-ink-soft uppercase tracking-wide mb-1.5">
                      Salon Name <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      disabled={loading || isLockedOut}
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="e.g. Ghachu Beauty Care"
                      className="w-full bg-galla-paper border border-galla-line rounded-[6px] px-3.5 py-2 text-[14px] text-galla-ink focus:outline-none focus:border-galla-teal focus:ring-2 focus:ring-galla-teal/10 transition-all placeholder:text-galla-ink-soft/40 disabled:opacity-60 disabled:cursor-not-allowed"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11.5px] sm:text-[12px] font-semibold text-galla-ink-soft uppercase tracking-wide mb-1.5">
                        Owner Login Email <span className="text-red-500">*</span>
                      </label>
                      <input
                        type="email"
                        autoComplete="off"
                        required
                        disabled={loading || isLockedOut}
                        value={ownerEmail}
                        onChange={(e) => setOwnerEmail(e.target.value)}
                        placeholder="owner@ghachu.com"
                        className="w-full bg-galla-paper border border-galla-line rounded-[6px] px-3.5 py-2 text-[14px] text-galla-ink focus:outline-none focus:border-galla-teal focus:ring-2 focus:ring-galla-teal/10 transition-all placeholder:text-galla-ink-soft/40 disabled:opacity-60 disabled:cursor-not-allowed"
                      />
                    </div>

                    <div>
                      <label className="block text-[11.5px] sm:text-[12px] font-semibold text-galla-ink-soft uppercase tracking-wide mb-1.5">
                        Contact Phone
                      </label>
                      <input
                        type="tel"
                        autoComplete="off"
                        maxLength={15}
                        value={phone}
                        onChange={(e) => setPhone(formatPhoneInput(e.target.value))}
                        onBlur={() => {
                          if (phone.trim()) {
                            setPhone(formatPhoneInput(phone));
                          }
                        }}
                        placeholder="+91 98765 43210"
                        className="w-full bg-galla-paper border border-galla-line rounded-[6px] px-3.5 py-2 text-[14px] text-galla-ink focus:outline-none focus:border-galla-teal focus:ring-2 focus:ring-galla-teal/10 transition-all placeholder:text-galla-ink-soft/40"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11.5px] sm:text-[12px] font-semibold text-galla-ink-soft uppercase tracking-wide mb-1.5">
                      Salon Address
                    </label>
                    <input
                      type="text"
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      placeholder="e.g. Lila Icon, Nikol, Ahmedabad"
                      className="w-full bg-galla-paper border border-galla-line rounded-[6px] px-3.5 py-2 text-[14px] text-galla-ink focus:outline-none focus:border-galla-teal focus:ring-2 focus:ring-galla-teal/10 transition-all placeholder:text-galla-ink-soft/40"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-2">
                      <label className="block text-[11.5px] sm:text-[12px] font-semibold text-galla-ink-soft uppercase tracking-wide mb-1.5">
                        Salon GSTIN <span className="font-normal normal-case text-galla-ink-soft">(Optional)</span>
                      </label>
                      <input
                        type="text"
                        maxLength={15}
                        value={gstin}
                        onChange={(e) => setGstin(e.target.value.toUpperCase())}
                        placeholder="e.g. 24ABCDE1234F1Z5"
                        className="w-full bg-galla-paper border border-galla-line rounded-[6px] px-3.5 py-2 font-mono text-[14px] uppercase text-galla-ink placeholder:font-sans placeholder:normal-case placeholder:text-galla-ink-soft/40 focus:outline-none focus:border-galla-teal"
                      />
                    </div>

                    <div>
                      <label className="block text-[11.5px] sm:text-[12px] font-semibold text-galla-ink-soft uppercase tracking-wide mb-1.5">
                        Currency
                      </label>
                      <select
                        value={currency}
                        onChange={(e) => setCurrency(e.target.value)}
                        className="w-full bg-galla-paper border border-galla-line rounded-[6px] px-3 py-2 text-[14px] text-galla-ink focus:outline-none focus:border-galla-teal transition-all"
                      >
                        <option value="INR">INR (₹)</option>
                        <option value="USD">USD ($)</option>
                        <option value="AED">AED (د.إ)</option>
                        <option value="EUR">EUR (€)</option>
                        <option value="GBP">GBP (£)</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <FieldLabel
                      label="Referred By Existing Salon (Optional)"
                      htmlFor="prov-referred-by"
                      details="Pick the existing salon that referred this new shop. No code needed: the +30 days (1 month) free bonus is credited strictly when enrolling on a Paid plan (Trial plans do not trigger the bonus)."
                      className="text-[11.5px] sm:text-[12px] font-semibold text-galla-ink-soft uppercase tracking-wide mb-1.5"
                    />
                    <select
                      id="prov-referred-by"
                      disabled={loading || isLockedOut}
                      value={referredByTenantId}
                      onChange={(e) => setReferredByTenantId(e.target.value)}
                      className="w-full bg-galla-paper border border-galla-line rounded-[6px] px-3 py-2 text-[13.5px] text-galla-ink focus:outline-none focus:border-galla-teal transition-all disabled:opacity-60"
                    >
                      <option value="">None — Direct Onboarding</option>
                      {eligibleReferrers.map((s) => (
                        <option key={s._id} value={s._id}>
                          {s.name}
                          {s.tenantCode ? ` (${s.tenantCode})` : ""} •{" "}
                          {(s.planKey || s.planType).toUpperCase()}
                        </option>
                      ))}
                    </select>
                    {selectedReferrer && (
                      planType === "trial" ? (
                        <div className="mt-2 rounded-[6px] border border-amber-200 bg-amber-50/80 px-3 py-2 flex items-start gap-2 text-[11.5px] text-amber-950">
                          <Gift className="h-3.5 w-3.5 text-amber-700 shrink-0 mt-0.5" />
                          <span>
                            <strong>No Bonus on Trial Plan:</strong> Selecting a Trial plan records{" "}
                            <strong>{selectedReferrer.name}</strong> as referrer only. The{" "}
                            <strong>+30 days (1 month) prize</strong> is granted only when enrolling on (or later upgrading to) a Paid plan.
                          </span>
                        </div>
                      ) : (
                        <div className="mt-2 rounded-[6px] border border-galla-teal/25 bg-galla-teal-soft/50 px-3 py-2 flex items-start gap-2 text-[11.5px] text-galla-ink">
                          <Gift className="h-3.5 w-3.5 text-galla-teal shrink-0 mt-0.5" />
                          <span>
                            <strong>Referral Reward:</strong>{" "}
                            <strong>{selectedReferrer.name}</strong> will automatically receive{" "}
                            <strong>+30 days (1 month) free</strong> on their existing{" "}
                            <span className="capitalize font-semibold">
                              {selectedReferrer.planKey || selectedReferrer.planType}
                            </span>{" "}
                            plan once enrolled on this Paid plan.
                          </span>
                        </div>
                      )
                    )}
                  </div>

                  <div>
                    <FieldLabel
                      label="Google Review Place ID / Link"
                      htmlFor="prov-google-place-id"
                      details="Optional at provisioning. Find the salon on Google Place ID Finder (starts with ChIJ...) or paste the full writereview URL."
                      className="text-[11.5px] sm:text-[12px] font-semibold text-galla-ink-soft uppercase tracking-wide mb-1.5"
                      rightSlot={
                        buildGoogleReviewUrl(googlePlaceId) ? (
                          <a
                            href={buildGoogleReviewUrl(googlePlaceId)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[11.5px] font-semibold normal-case text-galla-teal hover:underline shrink-0"
                          >
                            <span>Test Link</span>
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        ) : null
                      }
                    />
                    <div className="flex flex-col rounded-[6px] border border-galla-line bg-galla-paper overflow-hidden focus-within:border-galla-teal">
                      <span className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border-b border-galla-line text-[11px] font-mono text-galla-ink-soft min-w-0">
                        <Star className="h-3.5 w-3.5 text-amber-500 shrink-0" />
                        <span className="truncate">{GOOGLE_REVIEW_PREFIX}</span>
                      </span>
                      <input
                        id="prov-google-place-id"
                        type="text"
                        value={googlePlaceId}
                        onChange={(e) =>
                          setGooglePlaceId(extractGooglePlaceIdOrUrl(e.target.value))
                        }
                        placeholder="ChIJ... or full review URL"
                        className="w-full min-w-0 bg-transparent px-3.5 py-2 text-[13px] font-mono text-galla-ink placeholder:font-sans placeholder:text-galla-ink-soft/40 focus:outline-none"
                      />
                    </div>
                  </div>
                </div>

                {/* ── Security & Credentials (Collapsible) ───────── */}
                <div className="rounded-[10px] border border-galla-line bg-white p-4 sm:p-5 shadow-2xs">
                  <button
                    type="button"
                    onClick={() => setShowCredentials(!showCredentials)}
                    className="w-full flex items-center justify-between gap-2 text-left text-[12px] font-bold text-galla-ink uppercase tracking-wider hover:text-galla-teal transition-colors cursor-pointer"
                  >
                    <span className="flex items-center gap-1.5 min-w-0 leading-snug">
                      <KeyRound className="h-3.5 w-3.5 text-galla-teal shrink-0" />
                      <span>Initial Password &amp; PINs (Defaults)</span>
                    </span>
                    {showCredentials ? (
                      <ChevronUp className="h-4 w-4 text-galla-ink-soft shrink-0" />
                    ) : (
                      <ChevronDown className="h-4 w-4 text-galla-ink-soft shrink-0" />
                    )}
                  </button>

                  {showCredentials && (
                    <div className="mt-3 p-3 bg-galla-paper rounded-[8px] border border-galla-line space-y-3 animate-in fade-in duration-100">
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div>
                          <label className="block text-[11px] font-semibold text-galla-ink-soft uppercase tracking-wide mb-1">
                            Default Password
                          </label>
                          <div className="relative">
                            <input
                              type={showPassword ? "text" : "password"}
                              name="salon-default-password"
                              autoComplete="new-password"
                              value={password}
                              onChange={(e) => setPassword(e.target.value)}
                              className="w-full bg-white border border-galla-line rounded-[6px] pl-2.5 pr-8 py-1.5 text-[13px] font-mono text-galla-ink focus:outline-none focus:border-galla-teal"
                            />
                            <button
                              type="button"
                              tabIndex={-1}
                              onClick={() => setShowPassword(!showPassword)}
                              className="absolute right-2 top-1/2 -translate-y-1/2 text-galla-ink-soft hover:text-galla-ink transition-colors cursor-pointer"
                            >
                              {showPassword ? (
                                <EyeOff className="h-3.5 w-3.5" />
                              ) : (
                                <Eye className="h-3.5 w-3.5" />
                              )}
                            </button>
                          </div>
                        </div>

                        <div>
                          <label className="block text-[11px] font-semibold text-galla-ink-soft uppercase tracking-wide mb-1">
                            Owner PIN (6 Digits)
                          </label>
                          <input
                            type="text"
                            name="salon-owner-pin"
                            autoComplete="off"
                            maxLength={6}
                            value={ownerPin}
                            onChange={(e) => setOwnerPin(e.target.value.replace(/\D/g, ""))}
                            className="w-full bg-white border border-galla-line rounded-[6px] px-2.5 py-1.5 text-[13px] font-mono text-galla-ink focus:outline-none focus:border-galla-teal text-center font-bold tracking-widest"
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-semibold text-galla-ink-soft uppercase tracking-wide mb-1">
                            Staff PIN (6 Digits)
                          </label>
                          <input
                            type="text"
                            name="salon-staff-pin"
                            autoComplete="off"
                            maxLength={6}
                            value={staffPin}
                            onChange={(e) => setStaffPin(e.target.value.replace(/\D/g, ""))}
                            className="w-full bg-white border border-galla-line rounded-[6px] px-2.5 py-1.5 text-[13px] font-mono text-galla-ink focus:outline-none focus:border-galla-teal text-center font-bold tracking-widest"
                          />
                        </div>
                      </div>
                      <p className="text-[11px] text-galla-ink-soft">
                        The owner can update these anytime inside their salon profile and settings.
                      </p>
                    </div>
                  )}
                </div>
              </div>

              {/* ── Right Column: Plan, Add-Ons & Billing ────────────── */}
              <div className="rounded-[10px] border border-galla-line bg-white p-4 sm:p-5 space-y-4 shadow-2xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[12px] font-bold uppercase tracking-wider text-galla-teal">
                    Subscription &amp; Expiry Plan
                  </span>
                  <Link
                    href="/subscriptions?tab=plans"
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-galla-teal hover:underline"
                  >
                    <span>Manage Plans</span>
                    <ExternalLink className="h-3 w-3" />
                  </Link>
                </div>

                {/* Standalone / Bundle Module Access */}
                <div>
                  <FieldLabel
                    label="Workspace Access"
                    details="Choose whether this client gets Salon Shop Only (app), Academy Only (academy), or Both with instant workspace switching."
                    className="block text-[11px] font-semibold text-galla-ink-soft uppercase tracking-wide mb-1.5"
                  />
                  <div className="grid grid-cols-3 gap-1.5">
                    {[
                      { id: "shop" as const, label: "Salon Shop" },
                      { id: "academy" as const, label: "Academy Only" },
                      { id: "both" as const, label: "Shop + Academy" },
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setModuleMode(opt.id)}
                        className={`rounded-[6px] border px-2 py-2 text-[11.5px] font-semibold cursor-pointer transition-colors ${
                          moduleMode === opt.id
                            ? "border-galla-ink bg-galla-ink text-white shadow-xs"
                            : "border-galla-line bg-galla-paper/60 text-galla-ink-soft hover:bg-galla-paper"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Full Plan Catalog Tier Dropdown */}
                {activePlans.length === 0 ? (
                  <div className="rounded-[6px] border border-dashed border-galla-line p-3 text-[12px] text-galla-ink-soft">
                    No active plans found in Plan Catalog.
                  </div>
                ) : (
                  <div className="space-y-2">
                    <select
                      aria-label="Select Subscription Plan Tier"
                      value={selectedPlanObj?.key || planKey}
                      onChange={(e) => {
                        const found = activePlans.find((p) => p.key === e.target.value);
                        if (found) handleSelectPlan(found);
                      }}
                      className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-3.5 py-2.5 text-[13.5px] font-semibold text-galla-ink focus:border-galla-teal focus:outline-none cursor-pointer"
                    >
                      {activePlans.map((p) => {
                        const bundledCount = p.bundledFeatures?.length || 0;
                        const typeLabel = p.tenantPlanType === "trial" ? "Trial" : "Paid";
                        const bundledLabel =
                          bundledCount > 0 ? ` · +${bundledCount} included` : "";
                        return (
                          <option key={p.key} value={p.key}>
                            {p.name} ({typeLabel} · ₹{p.defaultPriceInr.toLocaleString("en-IN")} ·{" "}
                            {p.durationDays || 30}d{bundledLabel})
                          </option>
                        );
                      })}
                    </select>
                    {selectedPlanObj && (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-[6px] bg-galla-paper/60 px-3 py-1.5 text-[11.5px] text-galla-ink-soft">
                        <span>
                          Base:{" "}
                          <strong className="font-mono text-galla-ink">
                            ₹{selectedPlanObj.defaultPriceInr.toLocaleString("en-IN")}
                          </strong>{" "}
                          / {selectedPlanObj.durationDays || 30} days
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                            selectedPlanObj.tenantPlanType === "trial"
                              ? "bg-galla-brass-soft text-galla-brass"
                              : "bg-galla-sage-soft text-galla-sage"
                          }`}
                        >
                          {selectedPlanObj.tenantPlanType === "trial" ? "Trial" : "Paid"}
                        </span>
                      </div>
                    )}
                  </div>
                )}

                {/* Expiry Settings */}
                <div className="p-3.5 bg-galla-paper rounded-[8px] border border-galla-line space-y-3">
                  {/* Quick presets for duration */}
                  <div>
                    <label className="block text-[11px] font-semibold text-galla-ink-soft uppercase tracking-wide mb-1.5 flex flex-wrap items-center justify-between gap-1">
                      <span>Quick Duration Presets</span>
                      <span className="text-galla-teal flex items-center gap-1 font-medium normal-case">
                        <Sparkles className="h-3 w-3 shrink-0" /> Auto-calculates date
                      </span>
                    </label>
                    <div className="flex flex-wrap gap-1.5">
                      {planType === "trial" ? (
                        <>
                          {[
                            { label: "14 Days", days: 14 },
                            { label: "28 Days", days: 28 },
                            { label: "30 Days (1 Mo)", days: 30 },
                            { label: "60 Days (2 Mo)", days: 60 },
                          ].map((preset) => (
                            <button
                              key={preset.days}
                              type="button"
                              onClick={() => applyPreset(preset.days)}
                              className={`px-2.5 py-1 text-[11px] font-medium rounded-[4px] border transition-all cursor-pointer ${
                                trialDays === preset.days
                                  ? "bg-galla-teal text-white border-galla-teal font-semibold"
                                  : "bg-white text-galla-ink border-galla-line hover:bg-galla-teal-soft"
                              }`}
                            >
                              {preset.label}
                            </button>
                          ))}
                        </>
                      ) : (
                        <>
                          {[
                            { label: "1 Year (365d)", days: 365 },
                            { label: "1 Yr + 1 Mo Free (395d)", days: 395 },
                            { label: "1 Yr + 2 Mo Free (425d)", days: 425 },
                            { label: "1 Yr + 3 Mo Free (455d)", days: 455 },
                            { label: "2 Years (730d)", days: 730 },
                          ].map((preset) => (
                            <button
                              key={preset.days}
                              type="button"
                              onClick={() => applyPreset(preset.days)}
                              className={`px-2.5 py-1 text-[11px] font-medium rounded-[4px] border transition-all cursor-pointer ${
                                trialDays === preset.days
                                  ? "bg-galla-teal text-white border-galla-teal font-semibold"
                                  : "bg-white text-galla-ink border-galla-line hover:bg-galla-teal-soft"
                              }`}
                            >
                              {preset.label}
                            </button>
                          ))}
                        </>
                      )}
                    </div>
                  </div>

                  {/* Dual Synchronized Inputs */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    <div>
                      <FieldLabel
                        label={
                          <span className="inline-flex items-center gap-1">
                            <Hash className="h-3 w-3 text-galla-teal" /> Duration in Days
                          </span>
                        }
                        htmlFor="prov-duration-days"
                        details="Number of days of access from today before this salon's plan expires. Also recalculates the suggested plan amount."
                        className="block text-[11px] font-semibold text-galla-ink-soft uppercase tracking-wide mb-1"
                      />
                      <input
                        id="prov-duration-days"
                        type="number"
                        min={1}
                        value={trialDays || ""}
                        onChange={(e) => handleDaysChange(parseInt(e.target.value) || 0)}
                        placeholder="e.g. 28"
                        className="w-full bg-white border border-galla-line rounded-[6px] px-3 py-1.5 text-[14px] font-medium text-galla-ink focus:outline-none focus:border-galla-teal focus:ring-1 focus:ring-galla-teal"
                      />
                    </div>

                    <div>
                      <FieldLabel
                        label={
                          <span className="inline-flex items-center gap-1">
                            <Calendar className="h-3 w-3 text-galla-teal" /> Calculated Expiry Date
                          </span>
                        }
                        htmlFor="prov-expiry-date"
                        details="Exact date when access automatically pauses unless recharged. Editing either Days or Expiry Date updates the other automatically."
                        className="block text-[11px] font-semibold text-galla-ink-soft uppercase tracking-wide mb-1"
                      />
                      <input
                        id="prov-expiry-date"
                        type="date"
                        value={expiresAt}
                        min={toLocalYyyyMmDd(new Date())}
                        onChange={(e) => handleDateChange(e.target.value)}
                        className="w-full bg-white border border-galla-line rounded-[6px] px-3 py-1.5 text-[14px] font-medium text-galla-ink focus:outline-none focus:border-galla-teal focus:ring-1 focus:ring-galla-teal"
                      />
                    </div>
                  </div>

                  {/* Live Expiry Summary */}
                  {formattedExpiryDisplay && (
                    <div className="bg-white border border-galla-line/80 rounded-[6px] px-3 py-2 text-[12px] flex flex-wrap items-center justify-between gap-1 text-galla-ink">
                      <span className="text-galla-ink-soft">Expires on:</span>
                      <span className="font-semibold text-galla-teal">
                        {formattedExpiryDisplay} ({trialDays} days from today)
                      </span>
                    </div>
                  )}
                </div>

                {/* Free & Paid Add-Ons Decided at Provisioning */}
                {availableAddons.length > 0 && (
                  <div className="p-3.5 bg-galla-paper rounded-[8px] border border-galla-line space-y-2.5">
                    <FieldLabel
                      label="Include Add-Ons (Free / Paid)"
                      details="Choose which platform add-ons are turned on for this salon right from Day 1. All add-ons run until the salon's plan expiry date and pre-fill the total amount below."
                      rightSlot={
                        <span className="text-[11px] font-normal normal-case text-galla-ink-soft">
                          Synced with plan expiry
                        </span>
                      }
                      className="text-[11px] font-bold uppercase tracking-wide text-galla-ink"
                    />
                    <div className="space-y-1.5">
                      {availableAddons.map((addon) => {
                        const checked = selectedAddonKeys.includes(addon.key);
                        const isBundledInPlan = selectedPlanBundledKeys.includes(addon.key);
                        const isFree = (addon.defaultAddonPriceInr || 0) === 0;
                        return (
                          <label
                            key={addon.key}
                            className={`flex items-start justify-between gap-3 rounded-[6px] border p-2.5 cursor-pointer transition-colors ${
                              checked
                                ? "border-galla-teal bg-white"
                                : "border-galla-line bg-white/70 hover:bg-white"
                            }`}
                          >
                            <div className="flex items-start gap-2 min-w-0">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleAddon(addon.key)}
                                className="mt-0.5 accent-galla-teal cursor-pointer"
                              />
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="text-[12.5px] font-semibold text-galla-ink">
                                    {addon.name}
                                  </span>
                                  {isBundledInPlan && (
                                    <span className="rounded bg-galla-teal-soft px-1.5 py-0.2 text-[10px] font-semibold text-galla-teal">
                                      {checked ? "In Plan" : "Excluded"}
                                    </span>
                                  )}
                                </div>
                                {addon.description && (
                                  <p className="text-[11px] text-galla-ink-soft line-clamp-2 mt-0.5">
                                    {addon.description}
                                  </p>
                                )}
                              </div>
                            </div>
                            <span
                              className={`shrink-0 rounded-full px-2 py-0.5 font-mono text-[10.5px] font-semibold ${
                                isBundledInPlan || isFree
                                  ? "bg-galla-sage-soft text-galla-sage"
                                  : "bg-galla-paper border border-galla-line text-galla-ink"
                              }`}
                            >
                              {isBundledInPlan
                                ? "Included (₹0)"
                                : isFree
                                  ? "Free (₹0)"
                                  : `+₹${addon.defaultAddonPriceInr.toLocaleString("en-IN")}/${addon.billingCycle === "yearly" ? "yr" : addon.billingCycle === "monthly" ? "mo" : addon.billingCycle}`}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Pricing Breakdown & Policy Notice */}
                <div className="rounded-[8px] border border-galla-line bg-white px-3.5 py-2.5 text-[11.5px] text-galla-ink-soft space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span>
                      Plan Base ({selectedPlanObj?.name || planKey}): ₹
                      {quoteBreakdown.planBaseInr.toLocaleString("en-IN")}
                      {quoteBreakdown.extraAddonsTotalInr > 0
                        ? ` + Extra Add-Ons: ₹${quoteBreakdown.extraAddonsTotalInr.toLocaleString("en-IN")}`
                        : ""}
                    </span>
                    <span className="font-mono font-bold text-galla-ink">
                      Suggested: ₹{quoteBreakdown.totalInr.toLocaleString("en-IN")}
                    </span>
                  </div>
                  {amountOverridden && (
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-amber-800">Custom amount override active</span>
                      <button
                        type="button"
                        onClick={() => {
                          setAmountOverridden(false);
                          applySuggestedAmount(
                            selectedPlanObj,
                            planType,
                            trialDays,
                            selectedAddonKeys,
                          );
                        }}
                        className="font-semibold text-galla-teal hover:underline cursor-pointer"
                      >
                        Use Suggested ₹{quoteBreakdown.totalInr.toLocaleString("en-IN")}
                      </button>
                    </div>
                  )}
                </div>

                {validateCashPaymentLimit(
                  amountPaid.trim() ? Number(amountPaid) : 0,
                  paymentMode,
                ) && (
                  <div className="rounded-[6px] border border-red-200 bg-red-50 px-3 py-2 text-[11.5px] font-medium text-red-800">
                    {validateCashPaymentLimit(
                      amountPaid.trim() ? Number(amountPaid) : 0,
                      paymentMode,
                    )}
                  </div>
                )}

                {planType === "active" ? (
                  <>
                    <BillingLedgerFields
                      amountPaid={amountPaid}
                      onAmountPaidChange={(val) => {
                        setAmountOverridden(true);
                        setAmountPaid(val);
                      }}
                      paymentMode={paymentMode}
                      onPaymentModeChange={setPaymentMode}
                      paymentNote={paymentNote}
                      onPaymentNoteChange={setPaymentNote}
                      title="Subscription Billing (Generates Bill & Agreement)"
                    />
                    <p className="text-[11.5px] text-galla-ink-soft -mt-1">
                      Recording this paid plan automatically generates the transaction Bill &amp; B2B Agreement.
                    </p>
                  </>
                ) : (
                  <div className="rounded-[8px] border border-galla-line bg-galla-paper/60 px-3.5 py-2.5 text-[12px] text-galla-ink-soft">
                    <strong className="text-galla-ink">Trial Plan (₹0):</strong> Billing, Commercial Bills, and B2B Agreements are not generated for trial accounts.
                  </div>
                )}
              </div>
            </form>
          )}
        </div>
      </div>

      {/* Sticky Footer */}
      <div className="shrink-0 border-t border-galla-line bg-white px-4 py-3 sm:px-6 sm:py-3.5">
        <div className="mx-auto flex w-full max-w-6xl flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            {step === "otp" && (
              <button
                type="button"
                onClick={handleBackToForm}
                disabled={loading || resendLoading}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-3 py-2 text-[13px] font-medium text-galla-ink hover:bg-galla-paper rounded-[6px] border border-galla-line transition-colors cursor-pointer disabled:opacity-50"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Back</span>
              </button>
            )}
          </div>

          <div className="flex flex-col-reverse sm:flex-row sm:items-center gap-2">
            {provisionedTarget ? (
              <button
                type="button"
                onClick={() => {
                  reset();
                  onClose();
                }}
                className="w-full sm:w-auto px-4 py-2.5 sm:py-2 text-[13px] font-medium text-galla-ink-soft hover:text-galla-ink hover:bg-galla-paper border border-galla-line sm:border-transparent rounded-[6px] transition-colors cursor-pointer"
              >
                Skip / Finish
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={handleClose}
                  disabled={loading}
                  className="w-full sm:w-auto px-4 py-2.5 sm:py-2 text-[13px] font-medium text-galla-ink-soft hover:text-galla-ink hover:bg-galla-paper border border-galla-line sm:border-transparent rounded-[6px] transition-colors cursor-pointer disabled:opacity-50"
                >
                  Cancel
                </button>
                {step === "otp" ? (
                  <button
                    type="submit"
                    form="provision-otp-form"
                    disabled={loading || isLockedOut || otp.replace(/\s+/g, "").length !== 6}
                    className="w-full sm:w-auto flex items-center justify-center gap-2 bg-galla-teal hover:bg-galla-teal/90 text-white px-5 py-2.5 sm:py-2 rounded-[6px] text-[13px] font-semibold transition-all disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer shadow-sm"
                  >
                    {loading ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        <span>Verifying &amp; Provisioning...</span>
                      </>
                    ) : isLockedOut ? (
                      <>
                        <Clock className="h-4 w-4" />
                        <span>Locked ({formatCooldownTimer(lockCooldown)})</span>
                      </>
                    ) : (
                      "Verify & Provision Salon"
                    )}
                  </button>
                ) : (
                  <button
                    type="submit"
                    form="provision-form"
                    disabled={loading || isLockedOut || !name.trim() || !ownerEmail.trim()}
                    className="w-full sm:w-auto flex items-center justify-center gap-2 bg-galla-teal hover:bg-galla-teal/90 text-white px-5 py-2.5 sm:py-2 rounded-[6px] text-[13px] font-semibold transition-all disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer shadow-sm"
                  >
                    {loading ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        <span>Sending OTP...</span>
                      </>
                    ) : (
                      "Provision Salon"
                    )}
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
