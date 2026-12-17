"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  X,
  Zap,
  Calendar,
  Loader2,
  CheckCircle2,
  ExternalLink,
  ShieldAlert,
} from "lucide-react";
import { rechargeTenantPlanAction } from "@/app/hq/actions";
import { useUiLayer } from "@/lib/ui/layer-stack";
import {
  calculateRechargeExpiry,
  computeRechargeQuoteBreakdown,
  getCalendarDaysRemaining,
  resolveExtendBaseExpiry,
  validateCashPaymentLimit,
} from "@/lib/subscriptions/recharge-calc";
import { FieldLabel } from "@/components/hq/field-label";
import { PostTransactionDocPrompt } from "@/components/hq/post-transaction-doc-prompt";

export interface PlanCatalogOption {
  key: string;
  name: string;
  description?: string;
  tenantPlanType: "trial" | "active";
  durationDays: number | null;
  defaultPriceInr: number;
  bundledFeatures: string[];
  enabledModules?: { shop: boolean; academy: boolean };
  isActive: boolean;
}

export interface FeatureCatalogOption {
  key: string;
  name: string;
  description?: string;
  defaultAddonPriceInr: number;
  billingCycle: "monthly" | "yearly" | "one_time" | "included";
  rolloutStage?: "disabled" | "beta" | "live";
}

export interface RechargeSalonTarget {
  _id: string;
  name: string;
  tenantCode?: string;
  address?: string;
  gstin?: string;
  planType: string;
  planKey?: string;
  planExpiresAt: string | null;
  pendingPlan?: {
    planType: "trial" | "active";
    planKey: string;
    planName: string;
    startsAt: string;
    expiresAt: string;
  } | null;
  status: string;
  enabledModules?: { shop: boolean; academy: boolean };
  enabledAddonKeys?: string[];
  allEnabledFeatureKeys?: string[];
}

interface Props {
  isOpen: boolean;
  salon: RechargeSalonTarget | null;
  salonsList?: RechargeSalonTarget[];
  plansCatalog: PlanCatalogOption[];
  featuresCatalog: FeatureCatalogOption[];
  initialPlanKey?: string | null;
  onClose: () => void;
  onSuccess?: (message: string) => void;
  onGenerateDocument?: (
    tenantId: string,
    docType: "agreement" | "receipt",
    eventId?: string | null,
  ) => void;
}

const PAYMENT_MODES = [
  { id: "upi" as const, label: "UPI" },
  { id: "bank_transfer" as const, label: "Bank" },
  { id: "card" as const, label: "Card" },
  { id: "cash" as const, label: "Cash" },
  { id: "complimentary" as const, label: "Free" },
];

function toLocalYyyyMmDd(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function RechargeModal({
  isOpen,
  salon,
  salonsList = [],
  plansCatalog,
  featuresCatalog,
  initialPlanKey = null,
  onClose,
  onSuccess,
  onGenerateDocument,
}: Props) {
  const [selectedTenantId, setSelectedTenantId] = useState("");
  const [planKey, setPlanKey] = useState("yearly");
  const [expiryMode, setExpiryMode] = useState<"extend" | "from_today" | "custom">("extend");
  const [durationDays, setDurationDays] = useState<number>(365);
  const [customExpiresAt, setCustomExpiresAt] = useState<string>(() => {
    const d = new Date();
    d.setDate(d.getDate() + 365);
    return toLocalYyyyMmDd(d);
  });
  const [selectedAddonKeys, setSelectedAddonKeys] = useState<string[]>([]);
  const [moduleMode, setModuleMode] = useState<"shop" | "academy" | "both">("shop");
  const [amountPaid, setAmountPaid] = useState("4999");
  const [amountOverridden, setAmountOverridden] = useState(false);
  const [paymentMode, setPaymentMode] = useState<
    "upi" | "bank_transfer" | "cash" | "card" | "complimentary"
  >("upi");
  const [paymentNote, setPaymentNote] = useState("");
  const [sendEmailNotice, setSendEmailNotice] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [completedTarget, setCompletedTarget] = useState<{
    tenantId: string;
    salonName: string;
    planName: string;
    amount: number;
    eventId: string | null;
    agreementRef?: string | null;
    receiptRef?: string | null;
    isNewAgreement?: boolean;
    address?: string;
    gstin?: string;
    paymentNote?: string;
  } | null>(null);

  useUiLayer(isOpen, onClose, { disabled: loading });

  const activePlans = useMemo(
    () => plansCatalog.filter((p) => p.isActive),
    [plansCatalog],
  );
  const availableAddons = useMemo(
    () => featuresCatalog.filter((f) => f.rolloutStage !== "disabled"),
    [featuresCatalog],
  );

  const resolvedSalon = useMemo(() => {
    if (salon) return salon;
    return salonsList.find((s) => s._id === selectedTenantId) || salonsList[0] || null;
  }, [salon, salonsList, selectedTenantId]);

  const selectedPlan = useMemo(
    () => activePlans.find((p) => p.key === planKey) || activePlans[0] || null,
    [activePlans, planKey],
  );

  const selectedPlanBundledKeys = useMemo(
    () => selectedPlan?.bundledFeatures || [],
    [selectedPlan],
  );

  const excludedAddonKeys = useMemo(
    () => selectedPlanBundledKeys.filter((k) => !selectedAddonKeys.includes(k)),
    [selectedPlanBundledKeys, selectedAddonKeys],
  );

  const quoteBreakdown = useMemo(() => {
    const picked = availableAddons.filter((a) => selectedAddonKeys.includes(a.key));
    return computeRechargeQuoteBreakdown({
      planPriceInr: selectedPlan?.defaultPriceInr ?? 0,
      durationDays,
      bundledFeatureKeys: selectedPlanBundledKeys,
      enabledAddons: picked.map((a) => ({
        key: a.key,
        name: a.name,
        addonPriceInr: a.defaultAddonPriceInr,
        billingCycle: a.billingCycle,
      })),
    });
  }, [availableAddons, selectedAddonKeys, selectedPlan, selectedPlanBundledKeys, durationDays]);

  const applySuggestedAmountFor = useCallback(
    (
      planObj: PlanCatalogOption | null | undefined,
      nextDays: number,
      nextAddonKeys: string[],
    ) => {
      if (!planObj) return;
      const picked = availableAddons.filter((a) => nextAddonKeys.includes(a.key));
      const { totalInr } = computeRechargeQuoteBreakdown({
        planPriceInr: planObj.defaultPriceInr,
        durationDays: nextDays,
        bundledFeatureKeys: planObj.bundledFeatures || [],
        enabledAddons: picked.map((a) => ({
          key: a.key,
          name: a.name,
          addonPriceInr: a.defaultAddonPriceInr,
          billingCycle: a.billingCycle,
        })),
      });
      setAmountPaid(String(totalInr));
      if (totalInr === 0 && planObj.tenantPlanType === "trial") {
        setPaymentMode("complimentary");
      } else if (paymentMode === "complimentary" && totalInr > 0) {
        setPaymentMode("upi");
      }
    },
    [availableAddons, paymentMode],
  );

  const resolveInitialAddons = useCallback(
    (target: RechargeSalonTarget | null, planObj: PlanCatalogOption | undefined) => {
      const liveSet = new Set(availableAddons.map((a) => a.key));
      const bundled = (planObj?.bundledFeatures || []).filter((k) => liveSet.has(k));
      const targetExtras = (target?.enabledAddonKeys || []).filter((k) => liveSet.has(k));
      return Array.from(new Set([...bundled, ...targetExtras]));
    },
    [availableAddons],
  );

  // Initialize cleanly whenever modal opens or target/initialPlan changes
  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    setPaymentNote("");
    setCompletedTarget(null);
    setAmountOverridden(false);

    const target = salon || salonsList[0] || null;
    if (target) {
      setSelectedTenantId(target._id);
    }

    const resolvedInitialKey =
      initialPlanKey && activePlans.some((p) => p.key === initialPlanKey)
        ? initialPlanKey
        : target?.planKey && activePlans.some((p) => p.key === target.planKey)
          ? target.planKey
          : target?.planKey === "yearly" && activePlans.some((p) => p.key === "active")
            ? "active"
            : activePlans.find((p) => p.key === "active" || p.key === "yearly")?.key ||
              activePlans[0]?.key ||
              "active";

    const planObj =
      activePlans.find((p) => p.key === resolvedInitialKey) || activePlans[0];
    if (planObj) {
      const nextDays = planObj.durationDays ?? 30;
      const nextAddons = resolveInitialAddons(target, planObj);
      setPlanKey(planObj.key);
      setDurationDays(nextDays);
      setSelectedAddonKeys(nextAddons);
      const initMods = planObj.enabledModules || target?.enabledModules;
      setModuleMode(
        initMods?.academy && initMods?.shop !== false
          ? "both"
          : initMods?.academy
            ? "academy"
            : "shop",
      );

      const hasFutureExpiry = Boolean(
        target?.status !== "suspended" &&
          target?.planExpiresAt &&
          new Date(target.planExpiresAt).getTime() > Date.now(),
      );
      setExpiryMode(hasFutureExpiry ? "extend" : "from_today");

      const nextPreview = calculateRechargeExpiry({
        currentExpiresAt: resolveExtendBaseExpiry(
          target?.planExpiresAt,
          target?.pendingPlan?.expiresAt,
        ),
        durationDays: nextDays,
        mode: hasFutureExpiry ? "extend" : "from_today",
      });
      if (nextPreview) {
        setCustomExpiresAt(toLocalYyyyMmDd(nextPreview));
      }

      const picked = availableAddons.filter((a) => nextAddons.includes(a.key));
      const { totalInr } = computeRechargeQuoteBreakdown({
        planPriceInr: planObj.defaultPriceInr,
        durationDays: nextDays,
        bundledFeatureKeys: planObj.bundledFeatures || [],
        enabledAddons: picked.map((a) => ({
          key: a.key,
          name: a.name,
          addonPriceInr: a.defaultAddonPriceInr,
          billingCycle: a.billingCycle,
        })),
      });
      setAmountPaid(String(totalInr));
      setPaymentMode(
        totalInr === 0 && planObj.tenantPlanType === "trial" ? "complimentary" : "upi",
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, salon?._id, initialPlanKey]);

  if (!isOpen) return null;

  const handleTargetSalonChange = (nextId: string) => {
    setSelectedTenantId(nextId);
    const nextSalon = salonsList.find((s) => s._id === nextId) || null;
    if (nextSalon && selectedPlan) {
      const nextAddons = resolveInitialAddons(nextSalon, selectedPlan);
      setSelectedAddonKeys(nextAddons);
      const hasFuture = Boolean(
        nextSalon.status !== "suspended" &&
          nextSalon.planExpiresAt &&
          new Date(nextSalon.planExpiresAt).getTime() > Date.now(),
      );
      const nextMode = expiryMode === "custom" ? "custom" : hasFuture ? "extend" : "from_today";
      setExpiryMode(nextMode);
      if (!amountOverridden) {
        applySuggestedAmountFor(selectedPlan, durationDays, nextAddons);
      }
    }
  };

  const handlePlanSelect = (key: string) => {
    setPlanKey(key);
    const planObj = activePlans.find((p) => p.key === key);
    if (!planObj) return;
    const nextDays = planObj.durationDays ?? 30;
    const bundledSet = new Set(
      (planObj.bundledFeatures || []).filter((k) =>
        availableAddons.some((a) => a.key === k),
      ),
    );
    const extraKeep = selectedAddonKeys.filter(
      (k) => !selectedPlanBundledKeys.includes(k),
    );
    const nextAddons = Array.from(new Set([...bundledSet, ...extraKeep]));
    setSelectedAddonKeys(nextAddons);
    setDurationDays(nextDays);
    if (planObj.enabledModules) {
      setModuleMode(
        planObj.enabledModules.academy && planObj.enabledModules.shop !== false
          ? "both"
          : planObj.enabledModules.academy
            ? "academy"
            : "shop",
      );
    }
    setAmountOverridden(false);
    if (expiryMode === "custom") {
      const d = calculateRechargeExpiry({
        currentExpiresAt: resolvedSalon?.planExpiresAt,
        durationDays: nextDays,
        mode: "from_today",
      });
      if (d) setCustomExpiresAt(toLocalYyyyMmDd(d));
    }
    applySuggestedAmountFor(planObj, nextDays, nextAddons);
  };

  const toggleAddon = (key: string) => {
    const next = selectedAddonKeys.includes(key)
      ? selectedAddonKeys.filter((k) => k !== key)
      : [...selectedAddonKeys, key];
    setSelectedAddonKeys(next);
    if (!amountOverridden && selectedPlan) {
      applySuggestedAmountFor(selectedPlan, durationDays, next);
    }
  };

  const handleDurationChange = (nextDays: number) => {
    setDurationDays(nextDays);
    if (expiryMode === "custom" && nextDays > 0) {
      const d = new Date();
      d.setDate(d.getDate() + nextDays);
      setCustomExpiresAt(toLocalYyyyMmDd(d));
    }
    if (!amountOverridden && selectedPlan && nextDays > 0) {
      applySuggestedAmountFor(selectedPlan, nextDays, selectedAddonKeys);
    }
  };

  const effectiveExtendBase = resolveExtendBaseExpiry(
    resolvedSalon?.planExpiresAt,
    resolvedSalon?.pendingPlan?.expiresAt,
  );

  const newExpiryPreview =
    expiryMode === "custom" && customExpiresAt
      ? (() => {
          const parsed = new Date(`${customExpiresAt}T23:59:59`);
          return Number.isNaN(parsed.getTime()) ? null : parsed;
        })()
      : selectedPlan
        ? calculateRechargeExpiry({
            currentExpiresAt: effectiveExtendBase,
            durationDays,
            mode: expiryMode === "from_today" ? "from_today" : "extend",
          })
        : null;

  const isExtendingFromFuture = Boolean(
    expiryMode === "extend" &&
      resolvedSalon?.status !== "suspended" &&
      resolvedSalon?.planExpiresAt &&
      new Date(resolvedSalon.planExpiresAt).getTime() > Date.now(),
  );

  const currentRemainingDays = getCalendarDaysRemaining(resolvedSalon?.planExpiresAt);
  const hasUnexpiredPlan = Boolean(
    resolvedSalon?.planExpiresAt &&
      new Date(resolvedSalon.planExpiresAt).getTime() > Date.now(),
  );

  const cashPolicyErr = validateCashPaymentLimit(
    amountPaid.trim() ? Number(amountPaid) : 0,
    paymentMode,
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resolvedSalon || !selectedPlan) return;

    const numericAmount = Number(amountPaid);
    if (Number.isNaN(numericAmount) || numericAmount < 0) {
      setError("Please enter a valid recharge amount (₹0 or above).");
      return;
    }
    if (cashPolicyErr) {
      setError(cashPolicyErr);
      return;
    }
    if (expiryMode === "custom" && !customExpiresAt) {
      setError("Please choose a valid custom expiry date.");
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const res = await rechargeTenantPlanAction({
        tenantId: resolvedSalon._id,
        planKey: selectedPlan.key,
        expiryMode,
        durationDays: Math.max(1, durationDays || 30),
        customExpiresAt: expiryMode === "custom" ? customExpiresAt : null,
        selectedAddonKeys,
        excludedAddonKeys,
        amountPaid: numericAmount,
        paymentMode,
        paymentNote: paymentNote.trim() || undefined,
        enabledModules: {
          shop: moduleMode === "shop" || moduleMode === "both",
          academy: moduleMode === "academy" || moduleMode === "both",
        },
        sendEmailNotice,
      });

      if (res.success) {
        const refNote = res.referralRewardInfo
          ? ` +1 month (30d) referral prize credited to ${res.referralRewardInfo.referrerName}.`
          : "";
        const scheduledPrefix =
          res.scheduled && res.startsAt
            ? `Scheduled ${selectedPlan.name} for ${resolvedSalon.name} starting ${new Date(
                res.startsAt,
              ).toLocaleDateString("en-IN", {
                day: "2-digit",
                month: "short",
                year: "numeric",
              })}`
            : `Applied ${selectedPlan.name} for ${resolvedSalon.name}`;
        onSuccess?.(
          `${scheduledPrefix} (₹${numericAmount.toLocaleString("en-IN")}).${refNote}`,
        );
        if (selectedPlan.tenantPlanType === "active" && res.receiptRef && onGenerateDocument) {
          setCompletedTarget({
            tenantId: resolvedSalon._id,
            salonName: resolvedSalon.name,
            planName: selectedPlan.name,
            amount: numericAmount,
            eventId: res.eventId || null,
            agreementRef: res.agreementRef || null,
            receiptRef: res.receiptRef || null,
            isNewAgreement: Boolean(res.isNewAgreement),
            address: resolvedSalon.address || "",
            gstin: resolvedSalon.gstin || "",
            paymentNote: paymentNote.trim(),
          });
        } else {
          onClose();
        }
      } else {
        setError(res.error || "Failed to apply plan / recharge.");
      }
    } catch {
      setError("Network error while recording recharge.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex flex-col bg-white font-sans animate-in fade-in duration-150">
      {/* Sticky Header */}
      <div className="shrink-0 border-b border-galla-line bg-white px-4 py-3 sm:px-6 sm:py-4">
        <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[8px] bg-galla-teal-soft text-galla-teal">
              <Zap className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h2 className="truncate text-[15px] sm:text-[17px] font-bold text-galla-ink">
                {completedTarget ? "Subscription Updated" : "Apply / Recharge Salon Plan"}
              </h2>
              {resolvedSalon && (
                <p className="truncate text-[12px] text-galla-ink-soft">
                  {resolvedSalon.name}{" "}
                  {resolvedSalon.tenantCode ? `(${resolvedSalon.tenantCode})` : ""}
                  {resolvedSalon.planKey ? ` • Current: ${resolvedSalon.planKey}` : ""}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={onClose}
            aria-label="Close recharge modal"
            className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-[6px] border border-galla-line bg-galla-surface text-galla-ink shadow-2xs transition-all hover:bg-galla-paper disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Full-Screen Scrollable Body */}
      <div className="flex-1 min-h-0 overflow-y-auto bg-galla-paper/40 px-4 py-4 sm:px-6 sm:py-6">
        <div className="mx-auto w-full max-w-6xl space-y-4">
          {completedTarget ? (
            <PostTransactionDocPrompt
              title={`Subscription Recorded for ${completedTarget.salonName}`}
              subtitle={`${completedTarget.planName} · ₹${completedTarget.amount.toLocaleString("en-IN")}. ${
                completedTarget.isNewAgreement
                  ? "Master Agreement & Commercial Bill generated for this salon."
                  : "New Commercial Bill generated under the salon's existing Master Agreement."
              }`}
              tenantId={completedTarget.tenantId}
              eventId={completedTarget.eventId}
              receiptRef={completedTarget.receiptRef}
              agreementRef={completedTarget.agreementRef}
              isNewAgreement={completedTarget.isNewAgreement}
              defaultAddress={completedTarget.address}
              defaultGstin={completedTarget.gstin}
              defaultTransactionRef={completedTarget.paymentNote}
              onGenerateDocument={(tid, docType, evId) =>
                onGenerateDocument?.(tid, docType, evId)
              }
              onDone={onClose}
            />
          ) : (
            <form
              id="hq-recharge-form"
              onSubmit={handleSubmit}
              className="space-y-4"
            >
              {error && (
                <div className="rounded-[8px] border border-red-200 bg-red-50 px-3.5 py-2.5 text-[12.5px] font-medium text-red-800">
                  {error}
                </div>
              )}

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6 items-start">
                {/* ── Left Column: Salon, Plan Catalog & Expiry ─── */}
                <div className="space-y-4 sm:space-y-5">
                  <div className="rounded-[10px] border border-galla-line bg-white p-4 sm:p-5 space-y-3.5 shadow-2xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[12px] font-bold uppercase tracking-wider text-galla-teal">
                        1. Salon &amp; Current Status
                      </span>
                      {resolvedSalon && (
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold capitalize ${
                            resolvedSalon.status === "suspended"
                              ? "bg-galla-brick-soft text-galla-brick"
                              : resolvedSalon.status === "trial"
                                ? "bg-galla-brass-soft text-galla-brass"
                                : "bg-galla-sage-soft text-galla-sage"
                          }`}
                        >
                          {resolvedSalon.status}
                        </span>
                      )}
                    </div>

                    {!salon && salonsList.length > 0 && (
                      <div>
                        <FieldLabel
                          label="Select Salon"
                          htmlFor="recharge-salon-select"
                          details="Choose any salon to switch, assign, or extend its plan and add-ons."
                        />
                        <select
                          id="recharge-salon-select"
                          value={selectedTenantId}
                          onChange={(e) => handleTargetSalonChange(e.target.value)}
                          className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-3 py-2 text-[13.5px] font-medium text-galla-ink focus:border-galla-teal focus:outline-none"
                        >
                          {salonsList.map((s) => (
                            <option key={s._id} value={s._id}>
                              {s.name} {s.tenantCode ? `(${s.tenantCode})` : ""} •{" "}
                              {s.planKey || s.planType}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    {resolvedSalon && (
                      <div className="rounded-[8px] border border-galla-line bg-galla-paper/70 p-3 text-[12px] flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="text-galla-ink-soft">Current Plan: </span>
                          <strong className="capitalize text-galla-ink">
                            {resolvedSalon.planKey || resolvedSalon.planType}
                          </strong>
                        </div>
                        <div className="font-mono text-[11.5px]">
                          {resolvedSalon.planExpiresAt ? (
                            hasUnexpiredPlan &&
                            currentRemainingDays !== null &&
                            currentRemainingDays >= 0 ? (
                              <span className="text-galla-teal font-semibold">
                                {currentRemainingDays === 0
                                  ? "Expires today"
                                  : `${currentRemainingDays}d remaining`}{" "}
                                (until{" "}
                                {new Date(resolvedSalon.planExpiresAt).toLocaleDateString("en-IN", {
                                  day: "2-digit",
                                  month: "short",
                                  year: "numeric",
                                })}
                                )
                              </span>
                            ) : (
                              <span className="text-galla-brick font-semibold">
                                Expired ({Math.max(0, Math.abs(currentRemainingDays || 0))}d ago)
                              </span>
                            )
                          ) : (
                            <span className="text-galla-ink-soft">No expiry recorded</span>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Plan Catalog Selector */}
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <FieldLabel
                          label="2. Select Plan Tier"
                          details="Every active plan from Subscriptions → Plan Catalog is listed here with its default duration, price, and bundled add-ons."
                          className="text-[11px] font-semibold uppercase tracking-wide text-galla-ink-soft"
                        />
                        <Link
                          href="/subscriptions?tab=plans"
                          onClick={onClose}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-galla-teal hover:underline"
                        >
                          <span>Create / Edit Plans</span>
                          <ExternalLink className="h-3 w-3" />
                        </Link>
                      </div>
                      <select
                        id="recharge-plan-tier"
                        value={selectedPlan?.key || planKey}
                        onChange={(e) => handlePlanSelect(e.target.value)}
                        className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-3.5 py-2.5 text-[13.5px] font-semibold text-galla-ink focus:border-galla-teal focus:outline-none cursor-pointer"
                      >
                        {activePlans.map((p) => {
                          const bundledCount = p.bundledFeatures?.length || 0;
                          const typeLabel = p.tenantPlanType === "trial" ? "Trial" : "Paid";
                          const bundledLabel =
                            bundledCount > 0 ? ` · +${bundledCount} bundled` : "";
                          return (
                            <option key={p.key} value={p.key}>
                              {p.name} ({typeLabel} · ₹{p.defaultPriceInr.toLocaleString("en-IN")} ·{" "}
                              {p.durationDays ? `${p.durationDays}d` : "30d"}
                              {bundledLabel})
                            </option>
                          );
                        })}
                      </select>
                      {selectedPlan && (
                        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-[6px] bg-galla-paper/60 px-3 py-1.5 text-[11.5px] text-galla-ink-soft">
                          <span>
                            Base:{" "}
                            <strong className="font-mono text-galla-ink">
                              ₹{selectedPlan.defaultPriceInr.toLocaleString("en-IN")}
                            </strong>{" "}
                            / {selectedPlan.durationDays || 30} days
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                              selectedPlan.tenantPlanType === "trial"
                                ? "bg-galla-brass-soft text-galla-brass"
                                : "bg-galla-sage-soft text-galla-sage"
                            }`}
                          >
                            {selectedPlan.tenantPlanType === "trial" ? "Trial" : "Paid"}
                          </span>
                        </div>
                      )}
                    </div>

                    {/* Workspace Access */}
                    <div>
                      <FieldLabel
                        label="Workspace Modules"
                        details="Set whether this account can use Salon Shop (app.*), Academy Only (academy.*), or Both with 1-click Quick Switch."
                        className="block text-[11px] font-semibold uppercase tracking-wide text-galla-ink-soft mb-1.5"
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

                    {/* Expiry Mode & Duration Controls */}
                    {selectedPlan && (
                      <div className="rounded-[8px] border border-galla-line bg-galla-paper p-3.5 space-y-3">
                        <div>
                          <FieldLabel
                            label="Expiry Calculation Mode"
                            htmlFor="recharge-expiry-mode"
                            details="Extend adds days onto their current future expiry date; Start From Today restarts the term from today; Custom lets you pick any exact date."
                            className="block text-[11px] font-semibold uppercase tracking-wide text-galla-ink-soft mb-1.5"
                          />
                          <select
                            id="recharge-expiry-mode"
                            value={expiryMode}
                            onChange={(e) =>
                              setExpiryMode(
                                e.target.value as "extend" | "from_today" | "custom",
                              )
                            }
                            className="w-full rounded-[6px] border border-galla-line bg-white px-3 py-2 text-[12.5px] font-medium text-galla-ink focus:border-galla-teal focus:outline-none cursor-pointer"
                          >
                            <option value="extend">Extend Existing Expiry</option>
                            <option value="from_today">Start Fresh From Today</option>
                            <option value="custom">Custom Expiry Date</option>
                          </select>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <FieldLabel
                              label="Duration (Days)"
                              htmlFor="recharge-duration-days"
                              details="Number of days granted by this recharge. All selected add-ons inherit the exact same expiry."
                              className="text-[11px] font-semibold text-galla-ink-soft uppercase tracking-wide mb-1"
                            />
                            <input
                              id="recharge-duration-days"
                              type="number"
                              min={1}
                              max={3650}
                              value={durationDays || ""}
                              onChange={(e) =>
                                handleDurationChange(parseInt(e.target.value) || 30)
                              }
                              className="w-full rounded-[6px] border border-galla-line bg-white px-3 py-1.5 font-mono text-[13.5px] font-semibold text-galla-ink focus:border-galla-teal focus:outline-none"
                            />
                          </div>

                          <div>
                            <FieldLabel
                              label={expiryMode === "custom" ? "Exact Expiry Date" : "Resulting Expiry"}
                              htmlFor="recharge-custom-expiry"
                              details="Pick a custom expiry calendar date directly, or let Duration calculate it automatically."
                              className="text-[11px] font-semibold text-galla-ink-soft uppercase tracking-wide mb-1"
                            />
                            {expiryMode === "custom" ? (
                              <input
                                id="recharge-custom-expiry"
                                type="date"
                                value={customExpiresAt}
                                onChange={(e) => setCustomExpiresAt(e.target.value)}
                                className="w-full rounded-[6px] border border-galla-line bg-white px-3 py-1.5 text-[13.5px] font-medium text-galla-ink focus:border-galla-teal focus:outline-none"
                              />
                            ) : (
                              <div className="flex items-center justify-between gap-2 rounded-[6px] border border-galla-line bg-white px-3 py-1.5 text-[12.5px]">
                                <Calendar className="h-3.5 w-3.5 text-galla-teal shrink-0" />
                                <span className="font-mono font-bold text-galla-teal">
                                  {newExpiryPreview
                                    ? newExpiryPreview.toLocaleDateString("en-IN", {
                                        day: "2-digit",
                                        month: "short",
                                        year: "numeric",
                                      })
                                    : "—"}
                                </span>
                              </div>
                            )}
                          </div>
                        </div>

                        <p className="text-[11px] text-galla-ink-soft leading-relaxed">
                          {isExtendingFromFuture && effectiveExtendBase
                            ? `Keeps current plan active until ${new Date(effectiveExtendBase).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })}; schedules ${selectedPlan.name} to start after that (+${durationDays}d).`
                            : expiryMode === "custom"
                              ? "Activates immediately until the chosen custom date."
                              : `Activates immediately for ${durationDays} days starting today.`}
                        </p>
                        {resolvedSalon?.pendingPlan && (
                          <p className="rounded-[6px] border border-galla-teal/25 bg-galla-teal-soft/50 px-2.5 py-1.5 text-[11px] font-medium text-galla-teal">
                            Already scheduled: <strong>{resolvedSalon.pendingPlan.planName}</strong> (
                            {new Date(resolvedSalon.pendingPlan.startsAt).toLocaleDateString("en-IN", {
                              day: "2-digit",
                              month: "short",
                            })}{" "}
                            →{" "}
                            {new Date(resolvedSalon.pendingPlan.expiresAt).toLocaleDateString("en-IN", {
                              day: "2-digit",
                              month: "short",
                              year: "numeric",
                            })}
                            ). Choosing Start Fresh or Custom replaces it immediately.
                          </p>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Policy Notice */}
                  <div className="rounded-[10px] border border-amber-200 bg-amber-50/70 p-3.5 flex items-start gap-2.5 text-[11.5px] text-amber-950">
                    <ShieldAlert className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
                    <div className="space-y-0.5 leading-relaxed">
                      <p className="font-semibold">
                        Policy Compliance: Strictly Non-Refundable &amp; Cash &lt; ₹2,00,000
                      </p>
                      <p className="text-amber-900">
                        Once activated, plans and add-ons carry no mid-cycle or pro-rata cash refunds (Section 269ST applies for cash &ge; ₹2,00,000). To honor remaining days when switching plans early, keep &ldquo;Extend Existing&rdquo; selected.
                      </p>
                    </div>
                  </div>
                </div>

                {/* ── Right Column: Add-Ons & Payment ─────────────── */}
                <div className="rounded-[10px] border border-galla-line bg-white p-4 sm:p-5 space-y-4 shadow-2xs">
                  {availableAddons.length > 0 && (
                    <div className="space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <FieldLabel
                          label="3. Plan Add-Ons & Feature Overrides"
                          details="Features bundled in the chosen plan are pre-checked at ₹0 extra. You can add extra paid add-ons or exclude any bundled feature for this salon."
                          className="text-[12px] font-bold uppercase tracking-wider text-galla-teal"
                        />
                        <Link
                          href="/subscriptions?tab=features"
                          onClick={onClose}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-galla-teal hover:underline"
                        >
                          <span>Edit Add-Ons</span>
                          <ExternalLink className="h-3 w-3" />
                        </Link>
                      </div>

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
                                  ? "border-galla-teal bg-galla-teal-soft/30"
                                  : "border-galla-line bg-white hover:bg-galla-paper/60"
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
                                        {checked ? "Bundled in Plan" : "Excluded"}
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

                  {/* Price Breakdown Summary */}
                  {selectedPlan && (
                    <div className="rounded-[8px] border border-galla-line bg-galla-paper/70 px-3.5 py-2.5 text-[12px] space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-galla-ink-soft">
                        <span>
                          Plan ({selectedPlan.name}): ₹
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
                          <span className="text-amber-800">Custom final amount active</span>
                          <button
                            type="button"
                            onClick={() => {
                              setAmountOverridden(false);
                              applySuggestedAmountFor(
                                selectedPlan,
                                durationDays,
                                selectedAddonKeys,
                              );
                            }}
                            className="font-semibold text-galla-teal hover:underline cursor-pointer"
                          >
                            Reset to Suggested ₹{quoteBreakdown.totalInr.toLocaleString("en-IN")}
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Payment Details */}
                  <div className="space-y-3 pt-1 border-t border-galla-line">
                    <div className="text-[12px] font-bold uppercase tracking-wider text-galla-teal">
                      4. Payment &amp; Confirmation
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <FieldLabel
                          label="Amount Received (₹)"
                          htmlFor="recharge-amount-paid"
                          details="Auto-fills from Plan Base + extra non-bundled paid add-ons. Type any custom discounted or agreed amount."
                        />
                        <input
                          id="recharge-amount-paid"
                          type="number"
                          min={0}
                          required
                          value={amountPaid}
                          onChange={(e) => {
                            setAmountOverridden(true);
                            setAmountPaid(e.target.value);
                          }}
                          className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-3 py-2 font-mono text-[14px] font-bold text-galla-ink focus:border-galla-teal focus:outline-none"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-semibold uppercase tracking-wide text-galla-ink-soft mb-1">
                          Payment Mode
                        </label>
                        <div className="grid grid-cols-5 gap-1">
                          {PAYMENT_MODES.map((m) => (
                            <button
                              key={m.id}
                              type="button"
                              onClick={() => setPaymentMode(m.id)}
                              className={`rounded-[5px] border py-2 text-[11px] font-semibold cursor-pointer transition-colors ${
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
                    </div>

                    {cashPolicyErr && (
                      <div className="rounded-[6px] border border-red-200 bg-red-50 px-3 py-2 text-[11.5px] font-medium text-red-800">
                        {cashPolicyErr}
                      </div>
                    )}

                    <input
                      type="text"
                      maxLength={300}
                      value={paymentNote}
                      onChange={(e) => setPaymentNote(e.target.value)}
                      placeholder="UPI transaction ID / invoice reference / internal note (optional)"
                      className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-3 py-2 text-[13px] text-galla-ink focus:border-galla-teal focus:outline-none"
                    />

                    <label className="flex items-center gap-2 text-[12px] text-galla-ink-soft cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={sendEmailNotice}
                        onChange={(e) => setSendEmailNotice(e.target.checked)}
                        className="accent-galla-teal h-3.5 w-3.5"
                      />
                      Send recharge confirmation email to shop owner
                    </label>
                  </div>
                </div>
              </div>
            </form>
          )}
        </div>
      </div>

      {/* Sticky Footer */}
      <div className="shrink-0 border-t border-galla-line bg-white px-4 py-3 sm:px-6 sm:py-3.5">
        <div className="mx-auto flex w-full max-w-6xl flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2">
          {completedTarget ? (
            <button
              type="button"
              onClick={onClose}
              className="w-full sm:w-auto rounded-[6px] border border-galla-line bg-white px-4 py-2.5 sm:py-2 text-[13px] font-semibold text-galla-ink hover:bg-galla-paper cursor-pointer"
            >
              Done
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={onClose}
                className="w-full sm:w-auto rounded-[6px] border border-galla-line bg-white px-4 py-2.5 sm:py-2 text-[13px] font-medium text-galla-ink-soft hover:bg-galla-paper cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                form="hq-recharge-form"
                disabled={loading || !resolvedSalon || !selectedPlan}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 rounded-[6px] bg-galla-teal px-5 py-2.5 sm:py-2 text-[13px] font-semibold text-white hover:bg-galla-teal/90 disabled:opacity-50 cursor-pointer shadow-sm"
              >
                {loading ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-4 w-4" />
                )}
                Confirm &amp; Apply Plan
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
