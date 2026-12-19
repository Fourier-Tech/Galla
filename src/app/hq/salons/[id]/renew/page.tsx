"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  ArrowLeft,
  Calendar,
  CheckCircle2,
  FileSignature,
  Loader2,
  ReceiptIndianRupee,
  ShieldAlert,
  Zap,
} from "lucide-react";
import {
  getHqRenewContextAction,
  rechargeTenantPlanAction,
} from "@/app/hq/actions";
import {
  calculateRechargeExpiry,
  computeRechargeQuoteBreakdown,
  resolveExtendBaseExpiry,
  validateCashPaymentLimit,
  type FeatureCatalogOption,
  type PlanCatalogOption,
  type RechargeSalonTarget,
} from "@/lib/subscriptions/recharge-calc";
import {
  formatFeatureCompatibilityLabel,
  formatWorkspaceScopeLabel,
  isFeatureCompatibleWithModules,
  modeToWorkspaceModules,
  workspaceModulesToMode,
  type WorkspaceModuleMode,
} from "@/lib/features/feature-compatibility";
import { useUiLayer } from "@/lib/ui/layer-stack";

function toLocalYyyyMmDd(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export default function RenewClientPlanPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const clientId = params?.id || "";

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [client, setClient] = useState<RechargeSalonTarget | null>(null);
  const clientRouteSlug = client?.slug || clientId;

  useUiLayer(
    true,
    () => router.push(`/salons/${clientRouteSlug}`),
    { disabled: submitting, pushHistory: false },
  );
  const [error, setError] = useState<string | null>(null);

  const [plansCatalog, setPlansCatalog] = useState<PlanCatalogOption[]>([]);
  const [featuresCatalog, setFeaturesCatalog] = useState<FeatureCatalogOption[]>([]);

  const [moduleMode, setModuleMode] = useState<WorkspaceModuleMode>("shop");
  const [planKey, setPlanKey] = useState<string>("");
  const [expiryMode, setExpiryMode] = useState<"extend" | "from_today" | "custom">("extend");
  const [durationDays, setDurationDays] = useState(365);
  const [customExpiresAt, setCustomExpiresAt] = useState("");
  const [selectedAddonKeys, setSelectedAddonKeys] = useState<string[]>([]);
  const [amountPaid, setAmountPaid] = useState("0");
  const [amountOverridden, setAmountOverridden] = useState(false);
  const [paymentMode, setPaymentMode] = useState<
    "upi" | "bank_transfer" | "cash" | "card" | "complimentary"
  >("upi");
  const [paymentNote, setPaymentNote] = useState("");
  const [sendEmailNotice, setSendEmailNotice] = useState(true);

  const [completed, setCompleted] = useState<{
    planName: string;
    amount: number;
    eventId: string | null;
    receiptRef?: string | null;
    scheduledFuture: boolean;
  } | null>(null);

  useEffect(() => {
    if (!clientId) return;
    let cancelled = false;
    setLoading(true);
    setError(null);

    getHqRenewContextAction(clientId)
      .then((res) => {
        if (cancelled) return;
        if (!res.success || !res.salon) {
          setError(res.error || "Unable to load renewal details.");
          return;
        }
        const loadedPlans = (res.plansCatalog || []) as PlanCatalogOption[];
        const loadedFeatures = (res.featuresCatalog || []) as FeatureCatalogOption[];
        const target = res.salon as RechargeSalonTarget;
        setClient(target);
        if (
          typeof window !== "undefined" &&
          target.slug &&
          target.slug !== clientId
        ) {
          window.history.replaceState(
            window.history.state,
            "",
            `/salons/${target.slug}/renew${window.location.search}`,
          );
        }
        setPlansCatalog(loadedPlans);
        setFeaturesCatalog(loadedFeatures);

        const activePlans = loadedPlans.filter((p) => p.isActive);
        const availAddons = loadedFeatures.filter((f) => f.rolloutStage !== "disabled");

        const initialPlan =
          activePlans.find((p) => p.key === target.planKey) ||
          activePlans.find((p) => p.key === "active" || p.key === "yearly") ||
          activePlans[0];

        if (initialPlan) {
          const days = initialPlan.durationDays ?? 365;
          const initMods = initialPlan.enabledModules || target.enabledModules;
          const compatSet = new Set(
            availAddons
              .filter((a) => isFeatureCompatibleWithModules(a, initMods))
              .map((a) => a.key),
          );
          const bundled = (initialPlan.bundledFeatures || []).filter((k) =>
            compatSet.has(k),
          );
          const extras = (target.enabledAddonKeys || []).filter((k) => compatSet.has(k));
          const initialAddons = Array.from(new Set([...bundled, ...extras]));

          setPlanKey(initialPlan.key);
          setDurationDays(days);
          setModuleMode(workspaceModulesToMode(initMods));
          setSelectedAddonKeys(initialAddons);

          const hasFuture = Boolean(
            target.status !== "suspended" &&
              target.planExpiresAt &&
              new Date(target.planExpiresAt).getTime() > Date.now(),
          );
          setExpiryMode(hasFuture ? "extend" : "from_today");

          const preview = calculateRechargeExpiry({
            currentExpiresAt: resolveExtendBaseExpiry(
              target.planExpiresAt,
              target.pendingPlan?.expiresAt,
            ),
            durationDays: days,
            mode: hasFuture ? "extend" : "from_today",
          });
          if (preview) setCustomExpiresAt(toLocalYyyyMmDd(preview));

          const picked = availAddons.filter((a) => initialAddons.includes(a.key));
          const { totalInr } = computeRechargeQuoteBreakdown({
            planPriceInr: initialPlan.defaultPriceInr,
            durationDays: days,
            bundledFeatureKeys: bundled,
            enabledAddons: picked.map((a) => ({
              key: a.key,
              name: a.name,
              addonPriceInr: a.defaultAddonPriceInr,
              billingCycle: a.billingCycle,
            })),
          });
          setAmountPaid(String(totalInr));
          setPaymentMode(
            totalInr === 0 && initialPlan.tenantPlanType === "trial" ? "complimentary" : "upi",
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [clientId]);

  const activePlans = useMemo(
    () => plansCatalog.filter((p) => p.isActive),
    [plansCatalog],
  );
  const availableAddons = useMemo(
    () => featuresCatalog.filter((f) => f.rolloutStage !== "disabled"),
    [featuresCatalog],
  );
  const selectedPlan = useMemo(
    () => activePlans.find((p) => p.key === planKey) || activePlans[0] || null,
    [activePlans, planKey],
  );
  const currentModules = useMemo(
    () => modeToWorkspaceModules(moduleMode),
    [moduleMode],
  );
  const selectedPlanBundledKeys = useMemo(
    () =>
      (selectedPlan?.bundledFeatures || []).filter((k) => {
        const feat = availableAddons.find((a) => a.key === k);
        return feat ? isFeatureCompatibleWithModules(feat, currentModules) : true;
      }),
    [selectedPlan, availableAddons, currentModules],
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
  }, [availableAddons, selectedAddonKeys, selectedPlan, selectedPlanBundledKeys, durationDays, currentModules]);

  const applySuggestedAmountFor = useCallback(
    (
      planObj: PlanCatalogOption | null | undefined,
      nextDays: number,
      nextAddons: string[],
      modsOverride?: { shop: boolean; academy: boolean },
    ) => {
      if (!planObj) return;
      const mods = modsOverride ?? modeToWorkspaceModules(moduleMode);
      const compatBundled = (planObj.bundledFeatures || []).filter((k) => {
        const feat = availableAddons.find((a) => a.key === k);
        return feat ? isFeatureCompatibleWithModules(feat, mods) : true;
      });
      const picked = availableAddons.filter(
        (a) => nextAddons.includes(a.key) && isFeatureCompatibleWithModules(a, mods),
      );
      const { totalInr } = computeRechargeQuoteBreakdown({
        planPriceInr: planObj.defaultPriceInr,
        durationDays: nextDays,
        bundledFeatureKeys: compatBundled,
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
    [availableAddons, paymentMode, moduleMode],
  );

  const handlePlanSelect = (key: string) => {
    setPlanKey(key);
    const planObj = activePlans.find((p) => p.key === key);
    if (!planObj) return;
    const nextDays = planObj.durationDays ?? 365;
    const nextMods = planObj.enabledModules || currentModules;
    if (planObj.enabledModules) {
      setModuleMode(workspaceModulesToMode(planObj.enabledModules));
    }
    const compatSet = new Set(
      availableAddons
        .filter((a) => isFeatureCompatibleWithModules(a, nextMods))
        .map((a) => a.key),
    );
    const bundled = (planObj.bundledFeatures || []).filter((k) => compatSet.has(k));
    const extras = selectedAddonKeys.filter(
      (k) => !selectedPlanBundledKeys.includes(k) && compatSet.has(k),
    );
    const nextAddons = Array.from(new Set([...bundled, ...extras]));
    setSelectedAddonKeys(nextAddons);
    setDurationDays(nextDays);
    setAmountOverridden(false);
    applySuggestedAmountFor(planObj, nextDays, nextAddons, nextMods);
  };

  const toggleAddon = (key: string) => {
    const feat = availableAddons.find((a) => a.key === key);
    if (feat && !isFeatureCompatibleWithModules(feat, currentModules)) return;
    const next = selectedAddonKeys.includes(key)
      ? selectedAddonKeys.filter((k) => k !== key)
      : [...selectedAddonKeys, key];
    setSelectedAddonKeys(next);
    if (!amountOverridden && selectedPlan) {
      applySuggestedAmountFor(selectedPlan, durationDays, next);
    }
  };

  const effectiveExtendBase = resolveExtendBaseExpiry(
    client?.planExpiresAt,
    client?.pendingPlan?.expiresAt,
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
      client?.status !== "suspended" &&
      client?.planExpiresAt &&
      new Date(client.planExpiresAt).getTime() > Date.now(),
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!client || !selectedPlan) return;
    const numericAmount = Number(amountPaid);
    if (Number.isNaN(numericAmount) || numericAmount < 0) {
      setError("Please enter a valid amount (₹0 or above).");
      return;
    }
    const cashErr = validateCashPaymentLimit(numericAmount, paymentMode);
    if (cashErr) {
      setError(cashErr);
      return;
    }
    if (expiryMode === "custom" && !customExpiresAt) {
      setError("Please choose a valid custom expiry date.");
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const res = await rechargeTenantPlanAction({
        tenantId: client._id,
        planKey: selectedPlan.key,
        expiryMode,
        durationDays: Math.max(1, durationDays || 30),
        customExpiresAt: expiryMode === "custom" ? customExpiresAt : null,
        selectedAddonKeys,
        excludedAddonKeys,
        amountPaid: numericAmount,
        paymentMode,
        paymentNote: paymentNote.trim() || undefined,
        enabledModules: currentModules,
        sendEmailNotice,
      });

      if (res.success) {
        setCompleted({
          planName: selectedPlan.name,
          amount: numericAmount,
          eventId: res.eventId || null,
          receiptRef: res.receiptRef || null,
          scheduledFuture: Boolean(res.scheduled),
        });
      } else {
        setError(res.error || "Failed to renew subscription.");
      }
    } catch {
      setError("Network error recording renewal.");
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-24 text-[13px] text-galla-ink-soft gap-2">
        <Loader2 className="h-4 w-4 animate-spin" />
        Loading renewal checkout...
      </div>
    );
  }

  if (!client) {
    return (
      <div className="p-6 max-w-3xl mx-auto space-y-4">
        <Link href="/salons" className="inline-flex items-center gap-1 text-[12.5px] text-galla-ink-soft">
          <ArrowLeft className="h-3.5 w-3.5" /> Back to Clients
        </Link>
        <div className="rounded-[10px] border border-galla-brick/30 bg-galla-brick-soft p-5 text-[13px] text-galla-brick">
          {error || "Client not found."}
        </div>
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-6xl mx-auto space-y-5">
      <div>
        <Link
          href={`/salons/${clientRouteSlug}`}
          className="inline-flex items-center gap-1 text-[12px] font-medium text-galla-ink-soft hover:text-galla-ink mb-1"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to {client.name}
        </Link>
        <h1 className="text-[22px] sm:text-[24px] font-bold text-galla-ink tracking-tight">
          Renew or Change Plan — {client.name}
        </h1>
      </div>

      {error && (
        <div className="rounded-[8px] border border-galla-brick/30 bg-galla-brick-soft px-4 py-3 text-[13px] font-medium text-galla-brick">
          {error}
        </div>
      )}

      {completed ? (
        <div className="mx-auto max-w-xl rounded-[12px] border border-galla-line bg-white p-6 sm:p-8 text-center space-y-5">
          <div className="mx-auto h-12 w-12 rounded-full bg-galla-sage-soft text-galla-sage flex items-center justify-center">
            <CheckCircle2 className="h-6 w-6" />
          </div>
          <div>
            <h2 className="text-[20px] font-bold text-galla-ink">
              {completed.scheduledFuture ? "Renewal Scheduled" : "Plan Activated"}
            </h2>
            <p className="text-[13px] text-galla-ink-soft mt-1">
              {completed.planName} · ₹{completed.amount.toLocaleString("en-IN")} recorded for{" "}
              <strong>{client.name}</strong>.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            {completed.receiptRef && (
              <>
                <Link
                  href={`/salons/${clientRouteSlug}/documents?type=receipt${
                    completed.eventId ? `&event=${completed.eventId}` : ""
                  }`}
                  className="inline-flex items-center gap-1.5 rounded-[6px] bg-galla-teal hover:bg-galla-teal/90 text-white px-4 py-2 text-[13px] font-semibold"
                >
                  <ReceiptIndianRupee className="h-4 w-4" />
                  Print Bill ({completed.receiptRef})
                </Link>
                <Link
                  href={`/salons/${clientRouteSlug}/documents?type=agreement${
                    completed.eventId ? `&event=${completed.eventId}` : ""
                  }`}
                  className="inline-flex items-center gap-1.5 rounded-[6px] border border-galla-line bg-white hover:bg-galla-paper text-galla-ink px-4 py-2 text-[13px] font-semibold"
                >
                  <FileSignature className="h-4 w-4 text-galla-teal" />
                  Master Agreement
                </Link>
              </>
            )}
            <Link
              href={`/salons/${clientRouteSlug}`}
              className="inline-flex items-center gap-1.5 rounded-[6px] border border-galla-line px-4 py-2 text-[13px] font-semibold text-galla-ink hover:bg-galla-paper"
            >
              Back to Profile
            </Link>
          </div>
        </div>
      ) : (
        <form
          onSubmit={handleSubmit}
          className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start"
        >
          {/* Left: Configuration Steps */}
          <div className="lg:col-span-7 space-y-5">
            <div className="rounded-[10px] border border-galla-line bg-white p-5 space-y-3">
              <div className="flex items-center justify-between border-b border-galla-line pb-2">
                <h2 className="text-[14px] font-bold text-galla-ink">
                  1. Select Plan Tier
                </h2>
                <span className="text-[11.5px] font-semibold text-galla-teal">
                  {formatWorkspaceScopeLabel(currentModules)}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {activePlans.map((p) => {
                  const active = selectedPlan?.key === p.key;
                  return (
                    <button
                      key={p.key}
                      type="button"
                      onClick={() => handlePlanSelect(p.key)}
                      className={`text-left rounded-[8px] border p-3.5 cursor-pointer transition-colors ${
                        active
                          ? "border-galla-teal bg-galla-teal-soft/40"
                          : "border-galla-line bg-white hover:bg-galla-paper/50"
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

              <div className="pt-3 border-t border-galla-line space-y-3">
                <label className="block text-[11.5px] font-semibold uppercase text-galla-ink-soft">
                  2. When should this start?
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {[
                    { id: "extend" as const, label: "Extend after current expiry" },
                    { id: "from_today" as const, label: "Start immediately today" },
                    { id: "custom" as const, label: "Pick custom end date" },
                  ].map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setExpiryMode(m.id)}
                      className={`rounded-[6px] border px-3 py-2 text-[12px] font-semibold cursor-pointer text-left ${
                        expiryMode === m.id
                          ? "border-galla-teal bg-galla-teal-soft/40 text-galla-teal"
                          : "border-galla-line bg-white text-galla-ink-soft hover:bg-galla-paper"
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>

                {expiryMode === "custom" ? (
                  <input
                    type="date"
                    value={customExpiresAt}
                    onChange={(e) => setCustomExpiresAt(e.target.value)}
                    className="w-full sm:w-64 rounded-[6px] border border-galla-line bg-galla-paper px-3 py-2 font-mono text-[13px]"
                  />
                ) : (
                  <div className="flex items-center gap-3">
                    <div className="w-40">
                      <label className="block text-[10.5px] font-semibold uppercase text-galla-ink-soft mb-1">
                        Days to Add
                      </label>
                      <input
                        type="number"
                        min={1}
                        value={durationDays}
                        onChange={(e) => {
                          const d = parseInt(e.target.value, 10) || 0;
                          setDurationDays(d);
                          if (!amountOverridden && selectedPlan && d > 0) {
                            applySuggestedAmountFor(selectedPlan, d, selectedAddonKeys);
                          }
                        }}
                        className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-3 py-1.5 font-mono text-[13.5px]"
                      />
                    </div>
                    {newExpiryPreview && (
                      <div className="text-[12px] text-galla-ink-soft pt-4">
                        <Calendar className="inline h-3.5 w-3.5 text-galla-teal mr-1" />
                        {isExtendingFromFuture ? "Queues seamlessly · ends " : "Active until "}
                        <strong className="text-galla-ink">
                          {newExpiryPreview.toLocaleDateString("en-IN", {
                            day: "2-digit",
                            month: "short",
                            year: "numeric",
                          })}
                        </strong>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            {availableAddons.length > 0 && (
              <div className="rounded-[10px] border border-galla-line bg-white p-5 space-y-3">
                <h2 className="text-[14px] font-bold text-galla-ink border-b border-galla-line pb-2">
                  3. Feature Add-Ons
                </h2>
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
                                  {checked ? "Bundled" : "Excluded"}
                                </span>
                              )}
                            </div>
                            <p className="text-[11.5px] text-galla-ink-soft mt-0.5">
                              {compatible
                                ? addon.description
                                : "Requires Salon Shop module — unavailable on Academy Only."}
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

          {/* Right: Sticky Checkout Summary */}
          <div className="lg:col-span-5 rounded-[10px] border border-galla-line bg-white p-5 space-y-4 lg:sticky lg:top-20">
            <h2 className="text-[14px] font-bold text-galla-ink border-b border-galla-line pb-2.5">
              Payment Receipt Summary
            </h2>

            <div className="rounded-[8px] bg-galla-paper p-3.5 text-[12.5px] space-y-1.5">
              <div className="flex justify-between">
                <span className="text-galla-ink-soft">
                  Workspace: <strong className="text-galla-ink">{formatWorkspaceScopeLabel(currentModules)}</strong>
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-galla-ink-soft">
                  {selectedPlan?.name} ({durationDays}d)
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
              <label className="block text-[11px] font-semibold uppercase text-galla-ink-soft mb-1">
                Amount Received (₹)
              </label>
              <input
                type="number"
                min={0}
                value={amountPaid}
                onChange={(e) => {
                  setAmountPaid(e.target.value);
                  setAmountOverridden(true);
                }}
                className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-3 py-2 font-mono text-[15px] font-bold text-galla-ink focus:border-galla-teal focus:bg-white focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold uppercase text-galla-ink-soft mb-1.5">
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
              <label className="block text-[11px] font-semibold uppercase text-galla-ink-soft mb-1">
                Transaction / UTR Note
              </label>
              <input
                type="text"
                value={paymentNote}
                onChange={(e) => setPaymentNote(e.target.value)}
                placeholder="e.g. GPay UTR 5123..."
                className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-3 py-2 text-[13px]"
              />
            </div>

            <label className="flex items-center gap-2 text-[12px] text-galla-ink cursor-pointer">
              <input
                type="checkbox"
                checked={sendEmailNotice}
                onChange={(e) => setSendEmailNotice(e.target.checked)}
                className="accent-galla-teal"
              />
              <span>Send renewal confirmation email to owner</span>
            </label>

            <div className="rounded-[8px] border border-amber-200 bg-amber-50/70 p-3 flex items-start gap-2 text-[11.5px] text-amber-900">
              <ShieldAlert className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
              <span>Non-refundable once activated; cash payments strictly under ₹2,00,000.</span>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full inline-flex items-center justify-center gap-2 rounded-[6px] bg-galla-teal hover:bg-galla-teal/90 px-4 py-2.5 text-[13.5px] font-semibold text-white cursor-pointer disabled:opacity-60"
            >
              {submitting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Zap className="h-4 w-4" />
              )}
              <span>
                {submitting
                  ? "Recording..."
                  : isExtendingFromFuture
                    ? "Schedule Renewal"
                    : "Confirm & Activate"}
              </span>
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
