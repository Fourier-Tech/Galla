"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  FileSignature,
  Loader2,
  Mail,
  ReceiptIndianRupee,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import {
  getHqProvisionContextAction,
  sendProvisionOtpAction,
  verifyProvisionOtpAndCreateAction,
} from "@/app/hq/actions";
import { formatPhoneInput, formatPhoneNumber, buildGoogleReviewUrl } from "@/lib/utils";
import {
  computeRechargeQuoteBreakdown,
  validateCashPaymentLimit,
} from "@/lib/subscriptions/recharge-calc";
import {
  formatFeatureCompatibilityLabel,
  formatWorkspaceScopeLabel,
  isFeatureCompatibleWithModules,
  modeToWorkspaceModules,
  workspaceModulesToMode,
  type WorkspaceModuleMode,
} from "@/lib/features/feature-compatibility";
import type {
  PlanCatalogOption,
  FeatureCatalogOption,
} from "@/lib/subscriptions/recharge-calc";
import { FieldLabel } from "@/components/hq/field-label";
import { useUiLayer } from "@/lib/ui/layer-stack";

interface ExistingReferrer {
  _id: string;
  name: string;
  tenantCode?: string;
  status: string;
  planType: string;
}

type BillingPaymentMode =
  | ""
  | "upi"
  | "bank_transfer"
  | "cash"
  | "card"
  | "complimentary";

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
  const target = parseLocalDate(dateStr);
  if (!target) return 0;
  const now = new Date();
  const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const targetMidnight = new Date(
    target.getFullYear(),
    target.getMonth(),
    target.getDate(),
  );
  const diffMs = targetMidnight.getTime() - todayMidnight.getTime();
  return Math.max(1, Math.round(diffMs / (1000 * 60 * 60 * 24)));
}

export default function AddNewClientPage() {
  const router = useRouter();
  const [contextLoading, setContextLoading] = useState(true);
  const [plansCatalog, setPlansCatalog] = useState<PlanCatalogOption[]>([]);
  const [featuresCatalog, setFeaturesCatalog] = useState<FeatureCatalogOption[]>([]);
  const [existingSalons, setExistingSalons] = useState<ExistingReferrer[]>([]);

  const [step, setStep] = useState<1 | 2 | 3>(1);

  // Step 1: Profile & Workspace
  const [name, setName] = useState("");
  const [ownerEmail, setOwnerEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [gstin, setGstin] = useState("");
  const [googlePlaceId, setGooglePlaceId] = useState("");
  const [referredByTenantId, setReferredByTenantId] = useState("");
  const [moduleMode, setModuleMode] = useState<WorkspaceModuleMode>("shop");
  const [showCredentials, setShowCredentials] = useState(false);
  const [password, setPassword] = useState("password123");
  const [ownerPin, setOwnerPin] = useState("888888");
  const [staffPin, setStaffPin] = useState("567890");

  // Step 2: Plan, Add-ons & Payment
  const [planType, setPlanType] = useState<"trial" | "active">("trial");
  const [planKey, setPlanKey] = useState("trial");
  const [selectedAddonKeys, setSelectedAddonKeys] = useState<string[]>([]);
  const [durationDays, setDurationDays] = useState(28);
  const [expiresAt, setExpiresAt] = useState(() => calculateDateFromDays(28));
  const [amountPaid, setAmountPaid] = useState("");
  const [amountOverridden, setAmountOverridden] = useState(false);
  const [paymentMode, setPaymentMode] = useState<BillingPaymentMode>("");
  const [paymentNote, setPaymentNote] = useState("");

  // Step 3: OTP Verification & Result
  const [otp, setOtp] = useState("");
  const [verificationToken, setVerificationToken] = useState("");
  const [resendCooldown, setResendCooldown] = useState(0);
  const [lockCooldown, setLockCooldown] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [resendLoading, setResendLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [copiedWelcome, setCopiedWelcome] = useState(false);

  const [createdResult, setCreatedResult] = useState<{
    tenantId: string;
    tenantSlug?: string;
    name: string;
    tenantCode: string;
    eventId?: string | null;
    receiptRef?: string | null;
    welcomeEmailSent: boolean;
    referralRewardInfo?: { referrerName: string } | null;
  } | null>(null);

  const isSubmittingRef = useRef(false);

  useUiLayer(
    true,
    () => {
      if (createdResult || step === 1) {
        router.push("/salons");
      } else if (step === 3) {
        setStep(2);
      } else {
        setStep(1);
      }
    },
    { disabled: submitting || resendLoading, pushHistory: false },
  );
  useUiLayer(
    step === 1 && !createdResult && showCredentials,
    () => setShowCredentials(false),
    { disabled: submitting, pushHistory: false },
  );

  useEffect(() => {
    let cancelled = false;
    setContextLoading(true);
    getHqProvisionContextAction()
      .then((res) => {
        if (cancelled) return;
        if (!res.success) {
          setError(res.error || "Failed to load onboarding settings.");
          return;
        }
        const loadedPlans = (res.plansCatalog || []) as PlanCatalogOption[];
        const loadedFeatures = (res.featuresCatalog || []) as FeatureCatalogOption[];
        setPlansCatalog(loadedPlans);
        setFeaturesCatalog(loadedFeatures);
        setExistingSalons((res.existingSalons || []) as ExistingReferrer[]);

        const activeOnly = loadedPlans.filter((p) => p.isActive);
        const starter =
          activeOnly.find((p) => p.key === "trial") ||
          activeOnly.find((p) => p.tenantPlanType === "trial") ||
          activeOnly[0];
        if (starter) {
          const mods = starter.enabledModules || { shop: true, academy: false };
          const days =
            starter.durationDays || (starter.tenantPlanType === "trial" ? 28 : 365);
          const bundled = (starter.bundledFeatures || []).filter((k) => {
            const feat = loadedFeatures.find((f) => f.key === k);
            return feat
              ? feat.rolloutStage !== "disabled" &&
                  isFeatureCompatibleWithModules(feat, mods)
              : false;
          });
          setPlanType(starter.tenantPlanType);
          setPlanKey(starter.key);
          setModuleMode(workspaceModulesToMode(mods));
          setDurationDays(days);
          setExpiresAt(calculateDateFromDays(days));
          setSelectedAddonKeys(bundled);
        }
      })
      .finally(() => {
        if (!cancelled) setContextLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const t = setInterval(() => setResendCooldown((p) => (p > 1 ? p - 1 : 0)), 1000);
    return () => clearInterval(t);
  }, [resendCooldown]);

  useEffect(() => {
    if (lockCooldown <= 0) return;
    const t = setInterval(() => setLockCooldown((p) => (p > 1 ? p - 1 : 0)), 1000);
    return () => clearInterval(t);
  }, [lockCooldown]);

  const currentModules = useMemo(
    () => modeToWorkspaceModules(moduleMode),
    [moduleMode],
  );
  const activePlans = useMemo(
    () => plansCatalog.filter((p) => p.isActive),
    [plansCatalog],
  );
  const availableAddons = useMemo(
    () => featuresCatalog.filter((f) => f.rolloutStage !== "disabled"),
    [featuresCatalog],
  );
  const selectedPlanObj = useMemo(
    () =>
      activePlans.find((p) => p.key === planKey) ||
      activePlans.find((p) => p.tenantPlanType === planType) ||
      activePlans[0] ||
      null,
    [activePlans, planKey, planType],
  );

  const selectedPlanBundledKeys = useMemo(
    () =>
      (selectedPlanObj?.bundledFeatures || []).filter((k) => {
        const feat = availableAddons.find((a) => a.key === k);
        return feat ? isFeatureCompatibleWithModules(feat, currentModules) : true;
      }),
    [selectedPlanObj, availableAddons, currentModules],
  );
  const excludedAddonKeys = useMemo(
    () => selectedPlanBundledKeys.filter((k) => !selectedAddonKeys.includes(k)),
    [selectedPlanBundledKeys, selectedAddonKeys],
  );

  const quoteBreakdown = useMemo(() => {
    const picked = availableAddons.filter(
      (a) =>
        selectedAddonKeys.includes(a.key) &&
        isFeatureCompatibleWithModules(a, currentModules),
    );
    return computeRechargeQuoteBreakdown({
      planPriceInr: selectedPlanObj?.defaultPriceInr ?? 0,
      durationDays: durationDays || selectedPlanObj?.durationDays || null,
      bundledFeatureKeys: selectedPlanBundledKeys,
      enabledAddons: picked.map((a) => ({
        key: a.key,
        name: a.name,
        addonPriceInr: a.defaultAddonPriceInr,
        billingCycle: a.billingCycle,
      })),
    });
  }, [
    availableAddons,
    selectedAddonKeys,
    selectedPlanObj,
    selectedPlanBundledKeys,
    durationDays,
    currentModules,
  ]);

  const applySuggestedAmount = useCallback(
    (
      planObj: PlanCatalogOption | null | undefined,
      nextPlanType: "trial" | "active",
      nextDays: number,
      nextAddons: string[],
      modsOverride?: { shop: boolean; academy: boolean },
    ) => {
      const mods = modsOverride ?? modeToWorkspaceModules(moduleMode);
      const compatBundled = (planObj?.bundledFeatures || []).filter((k) => {
        const feat = availableAddons.find((a) => a.key === k);
        return feat ? isFeatureCompatibleWithModules(feat, mods) : true;
      });
      const picked = availableAddons.filter(
        (a) => nextAddons.includes(a.key) && isFeatureCompatibleWithModules(a, mods),
      );
      const { totalInr } = computeRechargeQuoteBreakdown({
        planPriceInr: planObj?.defaultPriceInr ?? 0,
        durationDays: nextDays,
        bundledFeatureKeys: compatBundled,
        enabledAddons: picked.map((a) => ({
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
        setPaymentMode("");
      } else {
        setAmountPaid("0");
        if (!paymentMode) setPaymentMode("complimentary");
      }
    },
    [availableAddons, paymentMode, moduleMode],
  );

  const handleSelectPlan = (plan: PlanCatalogOption) => {
    setPlanType(plan.tenantPlanType);
    setPlanKey(plan.key);
    const nextMods = plan.enabledModules || currentModules;
    if (plan.enabledModules) {
      setModuleMode(workspaceModulesToMode(plan.enabledModules));
    }
    const nextDays = plan.durationDays || (plan.tenantPlanType === "trial" ? 28 : 365);
    const compatSet = new Set(
      availableAddons
        .filter((a) => isFeatureCompatibleWithModules(a, nextMods))
        .map((a) => a.key),
    );
    const bundledSet = new Set(
      (plan.bundledFeatures || []).filter((k) => compatSet.has(k)),
    );
    const extraKeep = selectedAddonKeys.filter(
      (k) => !selectedPlanBundledKeys.includes(k) && compatSet.has(k),
    );
    const nextAddons = Array.from(new Set([...bundledSet, ...extraKeep]));
    setSelectedAddonKeys(nextAddons);
    setDurationDays(nextDays);
    setExpiresAt(calculateDateFromDays(nextDays));
    setAmountOverridden(false);
    applySuggestedAmount(plan, plan.tenantPlanType, nextDays, nextAddons, nextMods);
  };

  const toggleAddon = (key: string) => {
    const feat = availableAddons.find((a) => a.key === key);
    if (feat && !isFeatureCompatibleWithModules(feat, currentModules)) return;
    const next = selectedAddonKeys.includes(key)
      ? selectedAddonKeys.filter((k) => k !== key)
      : [...selectedAddonKeys, key];
    setSelectedAddonKeys(next);
    if (!amountOverridden) {
      applySuggestedAmount(selectedPlanObj, planType, durationDays, next);
    }
  };

  const buildPayload = () => ({
    name: name.trim(),
    ownerEmail: ownerEmail.trim().toLowerCase(),
    phone: phone.trim() ? formatPhoneNumber(phone) || phone.trim() : undefined,
    address: address.trim() || undefined,
    gstin: gstin.trim().toUpperCase() || undefined,
    googleReviewUrl: currentModules.shop
      ? buildGoogleReviewUrl(googlePlaceId) || undefined
      : undefined,
    referredByTenantId: referredByTenantId.trim() || undefined,
    currency: "INR",
    password: password.trim() || "password123",
    ownerPin: ownerPin.trim() || "888888",
    staffPin: staffPin.trim() || "567890",
    planType,
    planKey,
    selectedAddonKeys,
    excludedAddonKeys,
    trialDays: durationDays,
    expiresAt,
    amountPaid: amountPaid.trim() ? Number(amountPaid) : undefined,
    paymentMode: paymentMode || undefined,
    paymentNote: paymentNote.trim() || undefined,
    enabledModules: currentModules,
  });

  const handleNextToStep2 = () => {
    setError(null);
    if (!name.trim() || name.trim().length < 2) {
      setError("Please enter a business name (at least 2 characters).");
      return;
    }
    if (!ownerEmail.trim() || !ownerEmail.includes("@")) {
      setError("Please enter a valid owner email address.");
      return;
    }
    const cleanPwd = password.trim() || "password123";
    const cleanOwner = ownerPin.trim() || "888888";
    const cleanStaff = staffPin.trim() || "567890";
    if (cleanPwd.length < 6) {
      setError("Password must be at least 6 characters.");
      return;
    }
    if (!/^\d{6}$/.test(cleanOwner) || !/^\d{6}$/.test(cleanStaff)) {
      setError("Owner PIN and Staff PIN must each be 6 digits.");
      return;
    }
    if (cleanOwner === cleanStaff) {
      setError("Owner PIN and Staff PIN cannot be the same.");
      return;
    }
    setStep(2);
  };

  const handleSendOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingRef.current || lockCooldown > 0) return;
    setError(null);
    setInfoMsg(null);

    if (durationDays < 1 && !expiresAt) {
      setError("Please choose duration days or an expiry date.");
      return;
    }
    const parsedAmt = amountPaid.trim() ? Number(amountPaid) : 0;
    if (planType === "active") {
      if (!amountPaid.trim() || Number.isNaN(parsedAmt) || parsedAmt < 0) {
        setError("Enter a valid payment amount (₹0 or above).");
        return;
      }
      if (!paymentMode) {
        setError("Select a payment mode for this paid plan.");
        return;
      }
    }
    const cashErr = validateCashPaymentLimit(parsedAmt, paymentMode);
    if (cashErr) {
      setError(cashErr);
      return;
    }

    isSubmittingRef.current = true;
    setSubmitting(true);
    try {
      const res = await sendProvisionOtpAction(buildPayload());
      if (res.success && res.verificationToken) {
        setVerificationToken(res.verificationToken);
        setOtp("");
        setResendCooldown(30);
        if (res.provider === "mock") {
          setInfoMsg("Dev mode: Verification OTP logged in server console.");
        }
        setStep(3);
      } else {
        if (res.retryAfterSeconds && res.retryAfterSeconds > 0) {
          setLockCooldown(res.retryAfterSeconds);
        }
        setError(res.error || "Failed to send email verification code.");
      }
    } catch {
      setError("Network error sending verification code.");
    } finally {
      isSubmittingRef.current = false;
      setSubmitting(false);
    }
  };

  const handleResendOtp = async () => {
    if (resendLoading || resendCooldown > 0 || submitting || lockCooldown > 0) return;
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
            ? "New verification OTP logged in server console."
            : `Sent a new verification code to ${ownerEmail.trim().toLowerCase()}.`,
        );
      } else {
        if (res.retryAfterSeconds && res.retryAfterSeconds > 0) {
          setLockCooldown(res.retryAfterSeconds);
        }
        setError(res.error || "Failed to resend code.");
      }
    } finally {
      setResendLoading(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingRef.current || lockCooldown > 0) return;
    const cleanOtp = otp.replace(/\s+/g, "");
    if (!/^\d{6}$/.test(cleanOtp)) {
      setError("Enter the 6-digit numeric verification code.");
      return;
    }

    isSubmittingRef.current = true;
    setSubmitting(true);
    setError(null);
    try {
      const res = await verifyProvisionOtpAndCreateAction({
        verificationToken,
        otp: cleanOtp,
        data: buildPayload(),
      });
      if (res.success && res.tenantId) {
        setCreatedResult({
          tenantId: res.tenantId,
          tenantSlug: res.tenantSlug || undefined,
          name: res.salonName || name.trim(),
          tenantCode: res.tenantCode || "",
          eventId: res.eventId || null,
          receiptRef: res.receiptRef || null,
          welcomeEmailSent: res.welcomeEmailSent !== false,
          referralRewardInfo: res.referralRewardInfo || null,
        });
      } else {
        if (res.retryAfterSeconds && res.retryAfterSeconds > 0) {
          setLockCooldown(res.retryAfterSeconds);
          setOtp("");
        }
        setError(res.error || "Verification failed. Please check the code.");
      }
    } catch {
      setError("Network error while verifying code.");
    } finally {
      isSubmittingRef.current = false;
      setSubmitting(false);
    }
  };

  const handleCopyWelcome = async () => {
    if (!createdResult) return;
    const portalUrl =
      moduleMode === "academy"
        ? "https://academy.galla.fouriertech.in"
        : "https://app.galla.fouriertech.in";
    const text = [
      `Welcome to Galla, ${createdResult.name}!`,
      `Portal: ${portalUrl}`,
      `Login Email: ${ownerEmail.trim().toLowerCase()}`,
      `Password: ${password.trim() || "password123"}`,
      `Owner PIN: ${ownerPin.trim() || "888888"}`,
      `Staff PIN: ${staffPin.trim() || "567890"}`,
    ].join("\n");
    await navigator.clipboard.writeText(text);
    setCopiedWelcome(true);
    setTimeout(() => setCopiedWelcome(false), 3000);
  };

  if (contextLoading) {
    return (
      <div className="flex items-center justify-center py-24 text-[13px] text-galla-ink-soft gap-2">
        <Loader2 className="h-4 w-4 animate-spin" />
        Preparing onboarding wizard...
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-6xl mx-auto space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <Link
            href="/salons"
            className="inline-flex items-center gap-1.5 text-[12px] font-medium text-galla-ink-soft hover:text-galla-ink mb-1"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back to Clients</span>
          </Link>
          <h1 className="text-[22px] sm:text-[24px] font-bold text-galla-ink tracking-tight">
            {createdResult ? "Client Account Ready" : "Add New Client"}
          </h1>
        </div>

        {/* 3-Step Indicator */}
        {!createdResult && (
          <div className="flex items-center gap-2 text-[12px]">
            {[
              { num: 1 as const, label: "Business Details" },
              { num: 2 as const, label: "Plan & Payment" },
              { num: 3 as const, label: "Verify Email" },
            ].map((item, idx) => {
              const active = step === item.num;
              const done = step > item.num;
              return (
                <React.Fragment key={item.num}>
                  {idx > 0 && <span className="text-galla-line">→</span>}
                  <div
                    className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-medium border ${
                      active
                        ? "border-galla-teal bg-galla-teal text-white font-semibold"
                        : done
                          ? "border-galla-sage/30 bg-galla-sage-soft text-galla-sage"
                          : "border-galla-line bg-white text-galla-ink-soft"
                    }`}
                  >
                    <span>{done ? "✓" : item.num}</span>
                    <span className="hidden sm:inline">{item.label}</span>
                  </div>
                </React.Fragment>
              );
            })}
          </div>
        )}
      </div>

      {error && (
        <div className="rounded-[8px] border border-galla-brick/30 bg-galla-brick-soft px-4 py-3 text-[13px] font-medium text-galla-brick">
          {error}
        </div>
      )}
      {infoMsg && (
        <div className="rounded-[8px] border border-galla-teal/30 bg-galla-teal-soft px-4 py-3 text-[13px] font-medium text-galla-teal">
          {infoMsg}
        </div>
      )}

      {/* Welcome Kit After Success */}
      {createdResult ? (
        <div className="mx-auto max-w-2xl rounded-[12px] border border-galla-line bg-white p-6 sm:p-8 space-y-5 text-center shadow-2xs">
          <div className="mx-auto h-12 w-12 rounded-full bg-galla-sage-soft text-galla-sage flex items-center justify-center">
            <CheckCircle2 className="h-6 w-6" />
          </div>
          <div>
            <h2 className="text-[20px] font-bold text-galla-ink">
              {createdResult.name} is now live
            </h2>
            <p className="text-[13px] text-galla-ink-soft mt-1">
              Code: <strong className="font-mono text-galla-ink">{createdResult.tenantCode || "Assigned"}</strong> ·{" "}
              {formatWorkspaceScopeLabel(currentModules)} ·{" "}
              {createdResult.welcomeEmailSent
                ? "Welcome email dispatched."
                : "Email skipped — copy credentials below."}
            </p>
            {createdResult.referralRewardInfo && (
              <p className="text-[12px] font-medium text-galla-teal mt-1.5">
                +30 free referral days credited to {createdResult.referralRewardInfo.referrerName}.
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
            <Link
              href={`/salons/${createdResult.tenantSlug || createdResult.tenantId}`}
              className="inline-flex items-center gap-1.5 rounded-[6px] bg-galla-teal hover:bg-galla-teal/90 text-white px-4 py-2 text-[13px] font-semibold"
            >
              Open Client Profile
            </Link>
            <button
              type="button"
              onClick={handleCopyWelcome}
              className="inline-flex items-center gap-1.5 rounded-[6px] border border-galla-line bg-white hover:bg-galla-paper text-galla-ink px-4 py-2 text-[13px] font-semibold cursor-pointer"
            >
              {copiedWelcome ? <Check className="h-4 w-4 text-galla-sage" /> : <Copy className="h-4 w-4 text-galla-teal" />}
              <span>{copiedWelcome ? "Copied!" : "Copy Login Details"}</span>
            </button>
            {planType === "active" && createdResult.receiptRef && (
              <>
                <Link
                  href={`/salons/${createdResult.tenantSlug || createdResult.tenantId}/documents?type=agreement${
                    createdResult.eventId ? `&event=${createdResult.eventId}` : ""
                  }`}
                  className="inline-flex items-center gap-1.5 rounded-[6px] border border-galla-line bg-white hover:bg-galla-paper text-galla-ink px-4 py-2 text-[13px] font-semibold"
                >
                  <FileSignature className="h-4 w-4 text-galla-teal" />
                  <span>Master Agreement</span>
                </Link>
                <Link
                  href={`/salons/${createdResult.tenantSlug || createdResult.tenantId}/documents?type=receipt${
                    createdResult.eventId ? `&event=${createdResult.eventId}` : ""
                  }`}
                  className="inline-flex items-center gap-1.5 rounded-[6px] border border-galla-line bg-white hover:bg-galla-paper text-galla-ink px-4 py-2 text-[13px] font-semibold"
                >
                  <ReceiptIndianRupee className="h-4 w-4 text-galla-teal" />
                  <span>Print Bill</span>
                </Link>
              </>
            )}
          </div>
        </div>
      ) : step === 1 ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left: Business Details */}
          <div className="lg:col-span-7 rounded-[10px] border border-galla-line bg-white p-5 sm:p-6 space-y-4">
            <div className="flex items-center gap-2 text-[13px] font-bold text-galla-ink border-b border-galla-line pb-3">
              <Building2 className="h-4 w-4 text-galla-teal" />
              <span>1. Business Profile &amp; Contact</span>
            </div>

            <div>
              <label className="block text-[11.5px] font-semibold uppercase tracking-wide text-galla-ink-soft mb-1">
                Business / Brand Name <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Shree Hari Salon & Academy"
                className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-3.5 py-2 text-[14px] text-galla-ink focus:border-galla-teal focus:bg-white focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-[11.5px] font-semibold uppercase tracking-wide text-galla-ink-soft mb-1">
                  Owner Email (Login ID) <span className="text-red-500">*</span>
                </label>
                <input
                  type="email"
                  value={ownerEmail}
                  onChange={(e) => setOwnerEmail(e.target.value)}
                  placeholder="owner@business.com"
                  className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-3.5 py-2 text-[14px] text-galla-ink focus:border-galla-teal focus:bg-white focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11.5px] font-semibold uppercase tracking-wide text-galla-ink-soft mb-1">
                  Phone Number
                </label>
                <input
                  type="tel"
                  maxLength={15}
                  value={phone}
                  onChange={(e) => setPhone(formatPhoneInput(e.target.value))}
                  placeholder="+91 98765 43210"
                  className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-3.5 py-2 text-[14px] text-galla-ink focus:border-galla-teal focus:bg-white focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11.5px] font-semibold uppercase tracking-wide text-galla-ink-soft mb-1">
                Branch Address
              </label>
              <input
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Shop / Studio address, City"
                className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-3.5 py-2 text-[14px] text-galla-ink focus:border-galla-teal focus:bg-white focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-[11.5px] font-semibold uppercase tracking-wide text-galla-ink-soft mb-1">
                  GSTIN (Optional)
                </label>
                <input
                  type="text"
                  maxLength={15}
                  value={gstin}
                  onChange={(e) => setGstin(e.target.value.toUpperCase())}
                  placeholder="24ABCDE1234F1Z5"
                  className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-3.5 py-2 font-mono text-[13px] text-galla-ink focus:border-galla-teal focus:bg-white focus:outline-none"
                />
              </div>
              <div>
                <FieldLabel
                  label="Referred By (Optional)"
                  details="Referring client receives +30 free days automatically once this account activates a paid plan."
                  className="block text-[11.5px] font-semibold uppercase tracking-wide text-galla-ink-soft mb-1"
                />
                <select
                  value={referredByTenantId}
                  onChange={(e) => setReferredByTenantId(e.target.value)}
                  className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-3 py-2 text-[13.5px] text-galla-ink focus:border-galla-teal focus:bg-white focus:outline-none"
                >
                  <option value="">Direct onboarding (No referrer)</option>
                  {existingSalons.map((s) => (
                    <option key={s._id} value={s._id}>
                      {s.name} {s.tenantCode ? `(${s.tenantCode})` : ""}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <FieldLabel
                label="Google Review Place ID (Optional · Shop Plans)"
                details="Paste the Place ID (e.g. ChIJ...) for completed-order review prompts on Shop plans."
                className="block text-[11.5px] font-semibold uppercase tracking-wide text-galla-ink-soft mb-1"
              />
              <input
                type="text"
                value={googlePlaceId}
                onChange={(e) => setGooglePlaceId(e.target.value)}
                placeholder="ChIJ..."
                className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-3.5 py-2 font-mono text-[13px] text-galla-ink focus:border-galla-teal focus:bg-white focus:outline-none"
              />
            </div>
          </div>

          {/* Right: Initial Credentials & Continue */}
          <div className="lg:col-span-5 space-y-4">
            <div className="rounded-[10px] border border-galla-line bg-white p-5 space-y-3">
              <button
                type="button"
                onClick={() => setShowCredentials((v) => !v)}
                className="w-full flex items-center justify-between text-left cursor-pointer"
              >
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-galla-teal" />
                  <div>
                    <p className="text-[13px] font-bold text-galla-ink">
                      Initial Password &amp; PINs
                    </p>
                    <p className="text-[11px] text-galla-ink-soft">
                      Defaults: Owner {ownerPin} · Staff {staffPin}
                    </p>
                  </div>
                </div>
                {showCredentials ? (
                  <ChevronUp className="h-4 w-4 text-galla-ink-soft" />
                ) : (
                  <ChevronDown className="h-4 w-4 text-galla-ink-soft" />
                )}
              </button>

              {showCredentials && (
                <div className="pt-2 border-t border-galla-line space-y-3">
                  <div>
                    <label className="block text-[11px] font-semibold uppercase text-galla-ink-soft mb-1">
                      Account Password
                    </label>
                    <input
                      type="text"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-3 py-1.5 font-mono text-[13px]"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-semibold uppercase text-galla-ink-soft mb-1">
                        Owner PIN (6d)
                      </label>
                      <input
                        type="text"
                        maxLength={6}
                        value={ownerPin}
                        onChange={(e) => setOwnerPin(e.target.value.replace(/\D/g, ""))}
                        className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-3 py-1.5 font-mono text-[13px] font-bold text-center"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold uppercase text-galla-ink-soft mb-1">
                        Staff PIN (6d)
                      </label>
                      <input
                        type="text"
                        maxLength={6}
                        value={staffPin}
                        onChange={(e) => setStaffPin(e.target.value.replace(/\D/g, ""))}
                        className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-3 py-1.5 font-mono text-[13px] font-bold text-center"
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={handleNextToStep2}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-[6px] bg-galla-teal hover:bg-galla-teal/90 text-white px-5 py-2.5 text-[13.5px] font-semibold cursor-pointer"
              >
                <span>Next: Plan &amp; Add-Ons</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      ) : step === 2 ? (
        <form
          onSubmit={handleSendOtp}
          className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start"
        >
          {/* Left: Plan, Duration & Add-ons */}
          <div className="lg:col-span-7 space-y-5">
            <div className="rounded-[10px] border border-galla-line bg-white p-5 space-y-3.5">
              <div className="flex items-center justify-between border-b border-galla-line pb-2.5">
                <h2 className="text-[14px] font-bold text-galla-ink">
                  Choose Subscription Plan
                </h2>
                <span className="text-[11.5px] font-semibold text-galla-teal">
                  {formatWorkspaceScopeLabel(currentModules)}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {activePlans.map((p) => {
                  const active = (selectedPlanObj?.key || planKey) === p.key;
                  const compat =
                    !p.enabledModules ||
                    workspaceModulesToMode(p.enabledModules) === moduleMode;
                  return (
                    <button
                      key={p.key}
                      type="button"
                      onClick={() => handleSelectPlan(p)}
                      className={`text-left rounded-[8px] border p-3.5 transition-colors cursor-pointer ${
                        active
                          ? "border-galla-teal bg-galla-teal-soft/40"
                          : compat
                            ? "border-galla-line bg-white hover:bg-galla-paper/60"
                            : "border-galla-line/70 bg-galla-paper/40 opacity-75 hover:opacity-100"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-[13.5px] text-galla-ink">
                          {p.name}
                        </span>
                        <span className="font-mono text-[12px] font-bold text-galla-teal">
                          ₹{p.defaultPriceInr.toLocaleString("en-IN")}
                        </span>
                      </div>
                      <p className="text-[11.5px] text-galla-ink-soft mt-1">
                        {p.tenantPlanType === "trial" ? "Trial" : "Paid"} ·{" "}
                        {p.durationDays || 30} days
                        {p.enabledModules
                          ? ` · ${formatWorkspaceScopeLabel(p.enabledModules)}`
                          : ""}
                      </p>
                    </button>
                  );
                })}
              </div>

              {/* Duration & Expiry */}
              <div className="pt-2 space-y-3 border-t border-galla-line">
                <div className="flex flex-wrap gap-1.5">
                  {(planType === "trial"
                    ? [
                        { label: "14 Days", days: 14 },
                        { label: "28 Days", days: 28 },
                        { label: "30 Days", days: 30 },
                      ]
                    : [
                        { label: "1 Year (365d)", days: 365 },
                        { label: "1 Yr + 1 Mo (395d)", days: 395 },
                        { label: "2 Years (730d)", days: 730 },
                      ]
                  ).map((preset) => (
                    <button
                      key={preset.days}
                      type="button"
                      onClick={() => {
                        setDurationDays(preset.days);
                        setExpiresAt(calculateDateFromDays(preset.days));
                        if (!amountOverridden) {
                          applySuggestedAmount(
                            selectedPlanObj,
                            planType,
                            preset.days,
                            selectedAddonKeys,
                          );
                        }
                      }}
                      className={`px-2.5 py-1 text-[11.5px] font-medium rounded-[5px] border cursor-pointer ${
                        durationDays === preset.days
                          ? "bg-galla-teal text-white border-galla-teal font-semibold"
                          : "bg-galla-paper text-galla-ink border-galla-line hover:bg-white"
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold uppercase text-galla-ink-soft mb-1">
                      Duration (Days)
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={durationDays || ""}
                      onChange={(e) => {
                        const d = parseInt(e.target.value, 10) || 0;
                        setDurationDays(d);
                        if (d > 0) setExpiresAt(calculateDateFromDays(d));
                      }}
                      className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-3 py-1.5 font-mono text-[13.5px]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold uppercase text-galla-ink-soft mb-1">
                      Expiry Date
                    </label>
                    <input
                      type="date"
                      value={expiresAt}
                      min={toLocalYyyyMmDd(new Date())}
                      onChange={(e) => {
                        setExpiresAt(e.target.value);
                        if (e.target.value) {
                          setDurationDays(calculateDaysFromDate(e.target.value));
                        }
                      }}
                      className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-3 py-1.5 font-mono text-[13px]"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Compatible Add-Ons */}
            {availableAddons.length > 0 && (
              <div className="rounded-[10px] border border-galla-line bg-white p-5 space-y-3">
                <div className="border-b border-galla-line pb-2">
                  <h2 className="text-[14px] font-bold text-galla-ink">
                    Feature Add-Ons (Optional)
                  </h2>
                  <p className="text-[11.5px] text-galla-ink-soft">
                    Run until the account&apos;s expiry date. Shop-only features stay disabled for Academy Only accounts.
                  </p>
                </div>

                <div className="space-y-2">
                  {availableAddons.map((addon) => {
                    const compatible = isFeatureCompatibleWithModules(
                      addon,
                      currentModules,
                    );
                    const checked = compatible && selectedAddonKeys.includes(addon.key);
                    const isBundled =
                      compatible && selectedPlanBundledKeys.includes(addon.key);
                    const compatLabel = formatFeatureCompatibilityLabel(addon);
                    return (
                      <label
                        key={addon.key}
                        className={`flex items-start justify-between gap-3 rounded-[8px] border p-3 ${
                          !compatible
                            ? "border-galla-line/70 bg-galla-paper/50 opacity-60 cursor-not-allowed"
                            : checked
                              ? "border-galla-teal bg-galla-teal-soft/30 cursor-pointer"
                              : "border-galla-line bg-white hover:bg-galla-paper/50 cursor-pointer"
                        }`}
                      >
                        <div className="flex items-start gap-2.5 min-w-0">
                          <input
                            type="checkbox"
                            disabled={!compatible}
                            checked={checked}
                            onChange={() => toggleAddon(addon.key)}
                            className="mt-1 accent-galla-teal disabled:cursor-not-allowed"
                          />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-[13px] font-semibold text-galla-ink">
                                {addon.name}
                              </span>
                              <span
                                className={`rounded px-1.5 py-0.2 text-[10px] font-semibold ${
                                  compatLabel === "Shop Only"
                                    ? "bg-amber-100 text-amber-800"
                                    : "bg-galla-paper border border-galla-line text-galla-ink-soft"
                                }`}
                              >
                                {compatLabel}
                              </span>
                              {isBundled && (
                                <span className="rounded bg-galla-teal-soft px-1.5 py-0.2 text-[10px] font-semibold text-galla-teal">
                                  {checked ? "In Plan" : "Excluded"}
                                </span>
                              )}
                            </div>
                            <p className="text-[11.5px] text-galla-ink-soft mt-0.5">
                              {compatible
                                ? addon.description
                                : "Requires Salon Shop — unavailable on Academy Only."}
                            </p>
                          </div>
                        </div>
                        <span className="shrink-0 font-mono text-[11.5px] font-semibold text-galla-ink">
                          {isBundled
                            ? "₹0"
                            : addon.defaultAddonPriceInr === 0
                              ? "Free"
                              : `+₹${addon.defaultAddonPriceInr.toLocaleString("en-IN")}`}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Right: Sticky Summary & Payment */}
          <div className="lg:col-span-5 rounded-[10px] border border-galla-line bg-white p-5 space-y-4 lg:sticky lg:top-20">
            <h2 className="text-[14px] font-bold text-galla-ink border-b border-galla-line pb-2.5">
              Payment Summary
            </h2>

            <div className="rounded-[8px] bg-galla-paper p-3.5 text-[12.5px] space-y-1.5">
              <div className="flex justify-between">
                <span className="text-galla-ink-soft">
                  {selectedPlanObj?.name || planKey} ({durationDays}d)
                </span>
                <span className="font-mono font-semibold">
                  ₹{quoteBreakdown.planBaseInr.toLocaleString("en-IN")}
                </span>
              </div>
              {quoteBreakdown.extraAddonsTotalInr > 0 && (
                <div className="flex justify-between">
                  <span className="text-galla-ink-soft">Add-Ons</span>
                  <span className="font-mono font-semibold">
                    +₹{quoteBreakdown.extraAddonsTotalInr.toLocaleString("en-IN")}
                  </span>
                </div>
              )}
              <div className="flex justify-between border-t border-galla-line pt-1.5 font-bold text-galla-ink">
                <span>Suggested Total</span>
                <span className="font-mono">
                  ₹{quoteBreakdown.totalInr.toLocaleString("en-IN")}
                </span>
              </div>
            </div>

            <div>
              <label className="block text-[11.5px] font-semibold uppercase text-galla-ink-soft mb-1">
                Final Amount Paid (₹)
              </label>
              <input
                type="number"
                min={0}
                value={amountPaid}
                onChange={(e) => {
                  setAmountPaid(e.target.value);
                  setAmountOverridden(true);
                }}
                placeholder="0"
                className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-3 py-2 font-mono text-[15px] font-bold text-galla-ink focus:border-galla-teal focus:bg-white focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-[11.5px] font-semibold uppercase text-galla-ink-soft mb-1.5">
                Payment Mode
              </label>
              <div className="grid grid-cols-3 gap-1.5">
                {[
                  { id: "upi" as const, label: "UPI" },
                  { id: "bank_transfer" as const, label: "Bank" },
                  { id: "card" as const, label: "Card" },
                  { id: "cash" as const, label: "Cash" },
                  { id: "complimentary" as const, label: "Free" },
                ].map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setPaymentMode(m.id)}
                    className={`rounded-[6px] border py-1.5 text-[12px] font-semibold cursor-pointer ${
                      paymentMode === m.id
                        ? "border-galla-ink bg-galla-ink text-white"
                        : "border-galla-line bg-white text-galla-ink-soft hover:bg-galla-paper"
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-[11.5px] font-semibold uppercase text-galla-ink-soft mb-1">
                UTR / Transaction Note (Optional)
              </label>
              <input
                type="text"
                value={paymentNote}
                onChange={(e) => setPaymentNote(e.target.value)}
                placeholder="e.g. GPay UTR 4123..."
                className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-3 py-2 text-[13px] text-galla-ink focus:border-galla-teal focus:bg-white focus:outline-none"
              />
            </div>

            <div className="flex items-center gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setStep(1);
                }}
                className="rounded-[6px] border border-galla-line bg-white hover:bg-galla-paper px-4 py-2.5 text-[13px] font-semibold text-galla-ink cursor-pointer"
              >
                ← Back
              </button>
              <button
                type="submit"
                disabled={submitting || lockCooldown > 0}
                className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-[6px] bg-galla-teal hover:bg-galla-teal/90 text-white px-4 py-2.5 text-[13.5px] font-semibold cursor-pointer disabled:opacity-60"
              >
                {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                <span>
                  {submitting
                    ? "Sending OTP..."
                    : lockCooldown > 0
                      ? `Wait ${lockCooldown}s`
                      : "Send Verification OTP →"}
                </span>
              </button>
            </div>
          </div>
        </form>
      ) : (
        <form
          onSubmit={handleVerifyOtp}
          className="mx-auto max-w-lg rounded-[10px] border border-galla-line bg-white p-6 space-y-5 shadow-2xs"
        >
          <div className="flex items-start gap-3 rounded-[8px] border border-galla-line bg-galla-paper p-4">
            <div className="h-9 w-9 rounded-[6px] bg-galla-teal/10 text-galla-teal flex items-center justify-center shrink-0">
              <Mail className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <p className="text-[13.5px] font-bold text-galla-ink">
                Verify Owner Email
              </p>
              <p className="text-[12.5px] text-galla-ink-soft mt-0.5">
                Enter the 6-digit code sent to{" "}
                <strong className="text-galla-ink break-all">
                  {ownerEmail.trim().toLowerCase()}
                </strong>{" "}
                to create <strong>{name.trim()}</strong>.
              </p>
            </div>
          </div>

          <div>
            <input
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              autoFocus
              maxLength={6}
              disabled={submitting || lockCooldown > 0}
              value={otp}
              onChange={(e) => {
                setOtp(e.target.value.replace(/\D/g, "").slice(0, 6));
                if (error) setError(null);
              }}
              placeholder="000000"
              className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-4 py-3 text-center font-mono text-[24px] font-bold tracking-[0.45em] text-galla-ink focus:border-galla-teal focus:bg-white focus:outline-none"
            />
            <div className="flex items-center justify-between mt-2 text-[12px] text-galla-ink-soft">
              <span>Valid for 15 minutes</span>
              <button
                type="button"
                onClick={handleResendOtp}
                disabled={resendLoading || resendCooldown > 0 || submitting || lockCooldown > 0}
                className="inline-flex items-center gap-1 font-semibold text-galla-teal hover:underline disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw className={`h-3 w-3 ${resendLoading ? "animate-spin" : ""}`} />
                <span>
                  {resendCooldown > 0 ? `Resend in ${resendCooldown}s` : "Resend OTP"}
                </span>
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => {
                setError(null);
                setStep(2);
              }}
              disabled={submitting}
              className="rounded-[6px] border border-galla-line px-4 py-2.5 text-[13px] font-semibold text-galla-ink hover:bg-galla-paper cursor-pointer"
            >
              ← Back
            </button>
            <button
              type="submit"
              disabled={submitting || lockCooldown > 0 || otp.length < 6}
              className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-[6px] bg-galla-teal hover:bg-galla-teal/90 px-4 py-2.5 text-[13.5px] font-semibold text-white cursor-pointer disabled:opacity-60"
            >
              {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>{submitting ? "Creating Account..." : "Confirm & Create Client"}</span>
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
