"use client";

import React, { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  CreditCard,
  Edit3,
  Layers,
  ListChecks,
  Loader2,
  Plus,
  ReceiptIndianRupee,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
  UploadCloud,
} from "lucide-react";
import {
  deletePlanCatalogAction,
  getSubscriptionsHubDataAction,
  syncCatalogToTargetDbAction,
} from "@/app/hq/actions";
import {
  getSignedEventRevenueInr,
  isPaidDocumentEligibleEvent,
} from "@/lib/subscriptions/recharge-calc";
import {
  formatFeatureCompatibilityLabel,
  formatWorkspaceScopeLabel,
} from "@/lib/features/feature-compatibility";
import {
  RefundEventModal,
  type RefundableEventTarget,
} from "@/components/hq/modals/refund-event-modal";
import { useUiLayer } from "@/lib/ui/layer-stack";
import { HqToast } from "@/components/hq/hq-toast";

type HubTab = "ledger" | "plans" | "features";
type PlanTierFilter = "all" | "trial" | "base" | "master";

function classifyPlanTier(plan: {
  tenantPlanType: "trial" | "active";
  bundledFeatures?: string[] | null;
}): Exclude<PlanTierFilter, "all"> {
  if (plan.tenantPlanType === "trial") return "trial";
  return (plan.bundledFeatures?.length ?? 0) > 0 ? "master" : "base";
}

interface SubEventRow {
  _id: string;
  tenantId: string;
  tenantSlug?: string;
  tenantName: string;
  tenantCode: string;
  action: string;
  planType: "trial" | "active";
  planKey: string | null;
  featureKey: string | null;
  refundedAmountInr?: number;
  periodStart: string;
  periodEnd: string | null;
  durationDays: number | null;
  amountPaid: number | null;
  paymentMode: string | null;
  paymentNote: string | null;
  receiptRef?: string | null;
  createdAt: string;
}

interface PlanRow {
  _id: string;
  key: string;
  name: string;
  description: string;
  tenantPlanType: "trial" | "active";
  durationDays: number | null;
  defaultPriceInr: number;
  bundledFeatures: string[];
  enabledModules?: { shop: boolean; academy: boolean };
  isActive: boolean;
}

interface FeatureRow {
  _id: string;
  key: string;
  name: string;
  description: string;
  defaultAddonPriceInr: number;
  billingCycle: "monthly" | "yearly" | "one_time" | "included";
  rolloutStage: "disabled" | "beta" | "live";
  supportedModules?: { shop: boolean; academy: boolean };
  enabledSalonsCount: number;
}

function formatDateTime(iso: string): string {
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

function SubscriptionsHubContent() {
  const searchParams = useSearchParams();
  const initialTabParam = searchParams.get("tab");

  const [activeTab, setActiveTab] = useState<HubTab>(
    initialTabParam === "plans" || initialTabParam === "features"
      ? initialTabParam
      : "ledger",
  );
  const [loading, setLoading] = useState(true);
  const [events, setEvents] = useState<SubEventRow[]>([]);
  const [plans, setPlans] = useState<PlanRow[]>([]);
  const [features, setFeatures] = useState<FeatureRow[]>([]);

  const [searchQuery, setSearchQuery] = useState("");
  const [modeFilter, setModeFilter] = useState("all");
  const [actionFilter, setActionFilter] = useState("all");
  const [planTierFilter, setPlanTierFilter] = useState<PlanTierFilter>("all");

  const [toast, setToast] = useState<{
    message: string;
    tone: "success" | "error";
  } | null>(null);
  const [refundTarget, setRefundTarget] = useState<RefundableEventTarget | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<{ key: string; name: string } | null>(
    null,
  );
  const [deletingKey, setDeletingKey] = useState<string | null>(null);
  const [catalogSyncTarget, setCatalogSyncTarget] = useState<{ label: string } | null>(null);
  const [syncConfirmOpen, setSyncConfirmOpen] = useState(false);
  const [syncingTarget, setSyncingTarget] = useState(false);

  useUiLayer(Boolean(deleteConfirm), () => setDeleteConfirm(null), {
    disabled: Boolean(deletingKey),
  });
  useUiLayer(syncConfirmOpen, () => setSyncConfirmOpen(false), {
    disabled: syncingTarget,
  });

  useEffect(() => {
    const param = searchParams.get("tab");
    if (param === "ledger" || param === "plans" || param === "features") {
      setActiveTab(param);
    }
  }, [searchParams]);

  const handleSelectTab = (tabId: HubTab) => {
    setActiveTab(tabId);
    if (typeof window !== "undefined") {
      const url = tabId === "ledger" ? "/subscriptions" : `/subscriptions?tab=${tabId}`;
      if (window.location.pathname + window.location.search !== url) {
        window.history.replaceState(window.history.state, "", url);
      }
    }
  };

  const showToast = useCallback(
    (message: string, tone: "success" | "error" = "success") => {
      setToast({ message, tone });
    },
    [],
  );

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(t);
  }, [toast]);

  const fetchHubData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await getSubscriptionsHubDataAction();
      if (res.success) {
        setEvents((res.events || []) as SubEventRow[]);
        setPlans((res.plansCatalog || []) as PlanRow[]);
        setFeatures((res.featuresCatalog || []) as FeatureRow[]);
        setCatalogSyncTarget(res.catalogSyncTarget ?? null);
      } else {
        showToast(res.error || "Failed to load billing data.", "error");
      }
    } catch {
      showToast("Network error loading subscriptions.", "error");
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    fetchHubData();
  }, [fetchHubData]);

  const featureNameMap = useMemo(
    () => new Map(features.map((f) => [f.key, f.name])),
    [features],
  );

  const filteredEvents = useMemo(() => {
    return events.filter((ev) => {
      if (actionFilter !== "all" && ev.action !== actionFilter) return false;
      if (modeFilter !== "all" && (ev.paymentMode || "") !== modeFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        const hit =
          ev.tenantName.toLowerCase().includes(q) ||
          ev.tenantCode.toLowerCase().includes(q) ||
          (ev.paymentNote || "").toLowerCase().includes(q) ||
          (ev.receiptRef || "").toLowerCase().includes(q) ||
          (ev.featureKey || "").toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [events, actionFilter, modeFilter, searchQuery]);

  const ledgerStats = useMemo(() => {
    let grossCollected = 0;
    let totalRefunded = 0;
    for (const ev of filteredEvents) {
      const signed = getSignedEventRevenueInr(ev);
      if (signed > 0) grossCollected += signed;
      else if (signed < 0) totalRefunded += Math.abs(signed);
    }
    return {
      grossCollected,
      totalRefunded,
      netCollected: grossCollected - totalRefunded,
    };
  }, [filteredEvents]);

  const planCounts = useMemo(() => {
    const counts = { trial: 0, base: 0, master: 0 };
    for (const p of plans) {
      counts[classifyPlanTier(p)] += 1;
    }
    return counts;
  }, [plans]);

  const filteredPlans = useMemo(() => {
    if (planTierFilter === "all") return plans;
    return plans.filter((p) => classifyPlanTier(p) === planTierFilter);
  }, [plans, planTierFilter]);

  const handleConfirmDeletePlan = async () => {
    if (!deleteConfirm) return;
    setDeletingKey(deleteConfirm.key);
    try {
      const res = await deletePlanCatalogAction(deleteConfirm.key);
      if (res.success) {
        showToast(`Deleted plan "${deleteConfirm.name}".`);
        setDeleteConfirm(null);
        fetchHubData();
      } else {
        showToast(res.error || "Failed to delete plan.", "error");
      }
    } finally {
      setDeletingKey(null);
    }
  };

  const handleConfirmSyncCatalog = async () => {
    setSyncingTarget(true);
    try {
      const res = await syncCatalogToTargetDbAction();
      if (res.success) {
        setSyncConfirmOpen(false);
        showToast(
          `Synced ${res.plansSynced ?? plans.length} plans & ${res.featuresSynced ?? features.length} add-ons to ${res.targetDbName || catalogSyncTarget?.label || "Main DB"}.`,
        );
      } else {
        showToast(res.error || "Failed to sync catalog.", "error");
      }
    } catch {
      showToast("Network error syncing catalog.", "error");
    } finally {
      setSyncingTarget(false);
    }
  };

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-[22px] sm:text-[24px] font-bold text-galla-ink tracking-tight">
            Plans &amp; Billing
          </h1>
          <p className="text-[13px] text-galla-ink-soft mt-0.5">
            Track payments &amp; refunds, configure subscription plans, and price add-ons.
          </p>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto">
          <button
            type="button"
            onClick={fetchHubData}
            disabled={loading}
            aria-label="Refresh billing hub"
            className="inline-flex items-center gap-1.5 rounded-[6px] border border-galla-line bg-white px-3 py-2 text-[12px] font-medium text-galla-ink-soft hover:bg-galla-paper cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          </button>
          {catalogSyncTarget && (activeTab === "plans" || activeTab === "features") && (
            <button
              type="button"
              onClick={() => setSyncConfirmOpen(true)}
              disabled={loading || syncingTarget}
              className="inline-flex items-center gap-1.5 rounded-[6px] border border-galla-teal/30 bg-galla-teal-soft hover:bg-galla-teal/15 px-3 py-2 text-[12.5px] font-semibold text-galla-teal cursor-pointer disabled:opacity-50"
            >
              <UploadCloud className="h-3.5 w-3.5" />
              <span>Sync to {catalogSyncTarget.label}</span>
            </button>
          )}
          {activeTab === "plans" && (
            <Link
              href="/subscriptions/plans/new"
              className="inline-flex items-center gap-1.5 rounded-[6px] bg-galla-teal hover:bg-galla-teal/90 px-3.5 py-2 text-[12.5px] font-semibold text-white"
            >
              <Plus className="h-4 w-4" />
              New Plan Tier
            </Link>
          )}
        </div>
      </div>

      <HqToast toast={toast} onClose={() => setToast(null)} />

      {/* 3 Tabs */}
      <div className="flex items-center gap-1.5 border-b border-galla-line overflow-x-auto">
        {[
          { id: "ledger" as const, label: "Payments Ledger", icon: CreditCard },
          { id: "plans" as const, label: `Plan Tiers (${plans.length})`, icon: ListChecks },
          { id: "features" as const, label: `Add-Ons (${features.length})`, icon: Layers },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => handleSelectTab(tab.id)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 text-[13px] font-semibold border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                active
                  ? "border-galla-teal text-galla-teal"
                  : "border-transparent text-galla-ink-soft hover:text-galla-ink"
              }`}
            >
              <Icon className="h-4 w-4" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {loading ? (
        <div className="flex items-center justify-center rounded-[10px] border border-galla-line bg-white py-20 text-[13px] text-galla-ink-soft gap-2">
          <Loader2 className="h-4 w-4 animate-spin" />
          Loading billing data...
        </div>
      ) : activeTab === "ledger" ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="rounded-[10px] border border-galla-line bg-white p-4">
              <p className="text-[11.5px] text-galla-ink-soft">Net Revenue (Filtered)</p>
              <p className="text-[22px] font-bold font-mono text-galla-ink mt-1">
                ₹{ledgerStats.netCollected.toLocaleString("en-IN")}
              </p>
            </div>
            <div className="rounded-[10px] border border-galla-line bg-white p-4">
              <p className="text-[11.5px] text-galla-ink-soft">Gross Collected</p>
              <p className="text-[22px] font-bold font-mono text-galla-sage mt-1">
                +₹{ledgerStats.grossCollected.toLocaleString("en-IN")}
              </p>
            </div>
            <div className="rounded-[10px] border border-galla-line bg-white p-4">
              <p className="text-[11.5px] text-galla-ink-soft">Total Refunded</p>
              <p className="text-[22px] font-bold font-mono text-galla-brick mt-1">
                -₹{ledgerStats.totalRefunded.toLocaleString("en-IN")}
              </p>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-galla-ink-soft" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search client, code, receipt ref, or note..."
                className="w-full rounded-[6px] border border-galla-line bg-white pl-8 pr-3 py-2 text-[13px]"
              />
            </div>
            <select
              value={actionFilter}
              onChange={(e) => setActionFilter(e.target.value)}
              className="rounded-[6px] border border-galla-line bg-white px-3 py-2 text-[12.5px] font-medium"
            >
              <option value="all">All Actions</option>
              <option value="recharged">Renewed / Recharged</option>
              <option value="provisioned">Provisioned</option>
              <option value="addon_enabled">Add-On Enabled</option>
              <option value="referral_reward">Referral Bonus</option>
              <option value="refunded">Refunded</option>
            </select>
            <select
              value={modeFilter}
              onChange={(e) => setModeFilter(e.target.value)}
              className="rounded-[6px] border border-galla-line bg-white px-3 py-2 text-[12.5px] font-medium"
            >
              <option value="all">All Modes</option>
              <option value="upi">UPI</option>
              <option value="bank_transfer">Bank Transfer</option>
              <option value="card">Card</option>
              <option value="cash">Cash</option>
              <option value="complimentary">Complimentary</option>
            </select>
          </div>

          {filteredEvents.length === 0 ? (
            <div className="rounded-[10px] border border-dashed border-galla-line bg-white p-10 text-center text-[13px] text-galla-ink-soft">
              No transactions match this filter.
            </div>
          ) : (
            <div className="overflow-hidden rounded-[10px] border border-galla-line bg-white">
              <table className="w-full text-left border-collapse text-[13px]">
                <thead>
                  <tr className="border-b border-galla-line bg-galla-paper/60 text-[11px] font-semibold uppercase tracking-wider text-galla-ink-soft">
                    <th className="px-4 py-3">Date</th>
                    <th className="px-4 py-3">Client</th>
                    <th className="px-4 py-3">Event &amp; Period</th>
                    <th className="px-4 py-3">Mode</th>
                    <th className="px-4 py-3 text-right">Amount</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-galla-line">
                  {filteredEvents.map((ev) => {
                    const paid = Number(ev.amountPaid || 0);
                    const refunded = Number(ev.refundedAmountInr || 0);
                    const canRefund =
                      ev.action !== "refunded" && paid > 0 && paid - refunded > 0;
                    const canBill = isPaidDocumentEligibleEvent(ev);
                    return (
                      <tr key={ev._id} className="hover:bg-galla-paper/40">
                        <td className="px-4 py-3 text-[12px] font-mono text-galla-ink-soft whitespace-nowrap">
                          {formatDateTime(ev.createdAt)}
                        </td>
                        <td className="px-4 py-3">
                          <Link
                            href={`/salons/${ev.tenantSlug || ev.tenantId}?tab=billing`}
                            className="font-semibold text-galla-ink hover:text-galla-teal hover:underline"
                          >
                            {ev.tenantName}
                          </Link>
                          <p className="text-[11px] font-mono text-galla-ink-soft">
                            {ev.receiptRef || ev.tenantCode || "—"}
                          </p>
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-medium capitalize text-galla-ink">
                            {ev.action.replace(/_/g, " ")} ·{" "}
                            {ev.featureKey
                              ? featureNameMap.get(ev.featureKey) || ev.featureKey
                              : ev.planKey || ev.planType}
                          </p>
                          <p className="text-[11.5px] text-galla-ink-soft">
                            {formatShortDate(ev.periodStart)} → {formatShortDate(ev.periodEnd)}
                          </p>
                        </td>
                        <td className="px-4 py-3 text-[12px] text-galla-ink-soft uppercase">
                          {ev.paymentMode || "—"}
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-bold whitespace-nowrap">
                          {typeof ev.amountPaid === "number" ? (
                            <span
                              className={
                                ev.action === "refunded" ? "text-galla-brick" : "text-galla-sage"
                              }
                            >
                              {ev.action === "refunded" ? "-" : "+"}₹
                              {ev.amountPaid.toLocaleString("en-IN")}
                            </span>
                          ) : (
                            "—"
                          )}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            {canBill && (
                              <Link
                                href={`/salons/${ev.tenantSlug || ev.tenantId}/documents?type=receipt&event=${ev._id}`}
                                className="inline-flex items-center gap-1 rounded-[5px] border border-galla-line bg-white px-2.5 py-1 text-[11px] font-semibold text-galla-ink hover:bg-galla-paper"
                              >
                                <ReceiptIndianRupee className="h-3 w-3 text-galla-teal" />
                                Bill
                              </Link>
                            )}
                            {canRefund && (
                              <button
                                type="button"
                                onClick={() =>
                                  setRefundTarget({
                                    _id: ev._id,
                                    tenantName: ev.tenantName,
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
                                className="inline-flex items-center gap-1 rounded-[5px] border border-galla-brick/30 bg-galla-brick-soft px-2.5 py-1 text-[11px] font-semibold text-galla-brick cursor-pointer"
                              >
                                <RotateCcw className="h-3 w-3" />
                                Refund
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : activeTab === "plans" ? (
        <div className="space-y-4">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            {[
              { id: "all" as const, label: `All (${plans.length})` },
              { id: "trial" as const, label: `Trial Plans (${planCounts.trial})` },
              { id: "base" as const, label: `Base Plans (${planCounts.base})` },
              { id: "master" as const, label: `Master Plans (${planCounts.master})` },
            ].map((pill) => {
              const active = planTierFilter === pill.id;
              return (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setPlanTierFilter(pill.id)}
                  className={`px-3 py-1.5 rounded-[6px] text-[12.5px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    active
                      ? "bg-galla-ink text-white font-semibold"
                      : "bg-white text-galla-ink-soft hover:bg-galla-paper border border-galla-line"
                  }`}
                >
                  {pill.label}
                </button>
              );
            })}
          </div>

          {filteredPlans.length === 0 ? (
            <div className="rounded-[10px] border border-dashed border-galla-line bg-white p-10 text-center text-[13px] text-galla-ink-soft">
              No plan tiers match this filter.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredPlans.map((plan) => {
                const isCoreTier = ["trial", "active"].includes(plan.key);
                const tier = classifyPlanTier(plan);
                return (
                  <div
                    key={plan.key}
                    className="rounded-[10px] border border-galla-line bg-white p-5 flex flex-col justify-between gap-4"
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h3 className="text-[16px] font-bold text-galla-ink leading-snug">
                            {plan.name}
                          </h3>
                          <div className="flex items-center gap-1.5 flex-wrap mt-1">
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                                tier === "trial"
                                  ? "bg-galla-brass-soft text-galla-brass"
                                  : tier === "master"
                                    ? "bg-purple-100 text-purple-800"
                                    : "bg-galla-sage-soft text-galla-sage"
                              }`}
                            >
                              {tier === "trial"
                                ? "Trial"
                                : tier === "master"
                                  ? "Paid · Master"
                                  : "Paid · Base"}
                            </span>
                            <span className="rounded-full bg-galla-teal-soft border border-galla-teal/20 px-2 py-0.5 text-[10px] font-semibold text-galla-teal">
                              {formatWorkspaceScopeLabel(plan.enabledModules)}
                            </span>
                            {!plan.isActive && (
                              <span className="rounded-full bg-galla-paper border border-galla-line px-2 py-0.5 text-[10px] text-galla-ink-soft">
                                Hidden
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-1">
                          <Link
                            href={`/subscriptions/plans/${encodeURIComponent(plan.key)}`}
                            aria-label={`Edit ${plan.name}`}
                            className="rounded-[6px] border border-galla-line p-1.5 text-galla-ink-soft hover:text-galla-ink hover:bg-galla-paper"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </Link>
                          {!isCoreTier && (
                            <button
                              type="button"
                              onClick={() =>
                                setDeleteConfirm({ key: plan.key, name: plan.name })
                              }
                              aria-label={`Delete ${plan.name}`}
                              className="rounded-[6px] border border-galla-line p-1.5 text-galla-brick hover:bg-galla-brick-soft cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      {plan.description && (
                        <p className="text-[12px] text-galla-ink-soft">{plan.description}</p>
                      )}

                      <div className="flex items-baseline gap-1 pt-1">
                        <span className="font-mono text-[22px] font-bold text-galla-ink">
                          ₹{plan.defaultPriceInr.toLocaleString("en-IN")}
                        </span>
                        <span className="text-[12px] text-galla-ink-soft">
                          / {plan.durationDays || 30} days
                        </span>
                      </div>
                    </div>

                    <div className="pt-3 border-t border-galla-line space-y-2">
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-galla-ink-soft">
                        Bundled Add-Ons ({plan.bundledFeatures.length})
                      </p>
                      {plan.bundledFeatures.length === 0 ? (
                        <p className="text-[11.5px] text-galla-ink-soft">Base features only</p>
                      ) : (
                        <div className="flex flex-wrap gap-1">
                          {plan.bundledFeatures.map((fk) => (
                            <span
                              key={fk}
                              className="rounded-full bg-galla-teal-soft px-2 py-0.5 text-[11px] font-medium text-galla-teal"
                            >
                              {featureNameMap.get(fk) || fk}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {features.map((feat) => {
            const isFree = (feat.defaultAddonPriceInr || 0) === 0;
            const compatLabel = formatFeatureCompatibilityLabel(feat);
            return (
              <div
                key={feat.key}
                className="rounded-[10px] border border-galla-line bg-white p-5 space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-[15px] font-bold text-galla-ink">{feat.name}</h3>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
                          compatLabel === "Shop Only"
                            ? "bg-amber-100 text-amber-800"
                            : "bg-galla-teal-soft text-galla-teal"
                        }`}
                      >
                        {compatLabel}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold uppercase ${
                          feat.rolloutStage === "live"
                            ? "bg-galla-sage-soft text-galla-sage"
                            : feat.rolloutStage === "beta"
                              ? "bg-galla-brass-soft text-galla-brass"
                              : "bg-galla-brick-soft text-galla-brick"
                        }`}
                      >
                        {feat.rolloutStage}
                      </span>
                    </div>
                    <p className="text-[12.5px] text-galla-ink-soft mt-1.5">
                      {feat.description}
                    </p>
                  </div>

                  <Link
                    href={`/subscriptions/features/${encodeURIComponent(feat.key)}`}
                    className="inline-flex items-center gap-1 rounded-[6px] border border-galla-line px-2.5 py-1.5 text-[12px] font-medium text-galla-ink-soft hover:bg-galla-paper shrink-0"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    Edit
                  </Link>
                </div>

                <div className="flex items-center justify-between pt-2.5 border-t border-galla-line text-[12px]">
                  <span className="font-mono font-semibold text-galla-ink">
                    {isFree
                      ? "Free Add-On (₹0)"
                      : `₹${feat.defaultAddonPriceInr.toLocaleString("en-IN")} / ${feat.billingCycle}`}
                  </span>
                  <span className="text-galla-ink-soft">
                    Active on <strong className="text-galla-ink">{feat.enabledSalonsCount}</strong>{" "}
                    client{feat.enabledSalonsCount === 1 ? "" : "s"}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <RefundEventModal
        isOpen={Boolean(refundTarget)}
        event={refundTarget}
        onClose={() => setRefundTarget(null)}
        onSuccess={(msg) => {
          showToast(msg, "success");
          fetchHubData();
        }}
      />

      {deleteConfirm && (
        <div
          onClick={() => !deletingKey && setDeleteConfirm(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-galla-ink/50 p-4 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-[10px] border border-galla-line bg-white p-6 space-y-4 shadow-xl"
          >
            <h2 className="text-[17px] font-bold text-galla-ink">
              Delete Plan &ldquo;{deleteConfirm.name}&rdquo;?
            </h2>
            <p className="text-[12.5px] text-galla-ink-soft">
              Removes this plan tier from provisioning &amp; renewal selectors cleanly without altering past bills.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteConfirm(null)}
                className="rounded-[6px] border border-galla-line px-4 py-2 text-[12.5px] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={Boolean(deletingKey)}
                onClick={handleConfirmDeletePlan}
                className="rounded-[6px] bg-galla-brick px-4 py-2 text-[12.5px] font-semibold text-white cursor-pointer disabled:opacity-60"
              >
                {deletingKey ? "Deleting..." : "Confirm Delete"}
              </button>
            </div>
          </div>
        </div>
      )}

      {syncConfirmOpen && catalogSyncTarget && (
        <div
          onClick={() => !syncingTarget && setSyncConfirmOpen(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-galla-ink/50 p-4 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-[10px] border border-galla-line bg-white p-6 space-y-4 shadow-xl"
          >
            <h2 className="text-[17px] font-bold text-galla-ink">
              Sync Catalog to &ldquo;{catalogSyncTarget.label}&rdquo;?
            </h2>
            <p className="text-[12.5px] text-galla-ink-soft">
              Copies and updates all <strong>{plans.length} Plan Tiers</strong> and{" "}
              <strong>{features.length} Add-Ons</strong> (names, prices, modules &amp; bundles) into{" "}
              <code className="rounded bg-galla-paper px-1 py-0.5 font-mono text-[11.5px]">
                {catalogSyncTarget.label}
              </code>
              . Client accounts, active subscriptions, and payment bills are not touched.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={syncingTarget}
                onClick={() => setSyncConfirmOpen(false)}
                className="rounded-[6px] border border-galla-line px-4 py-2 text-[12.5px] cursor-pointer disabled:opacity-60"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={syncingTarget}
                onClick={handleConfirmSyncCatalog}
                className="inline-flex items-center gap-1.5 rounded-[6px] bg-galla-teal px-4 py-2 text-[12.5px] font-semibold text-white cursor-pointer disabled:opacity-60"
              >
                {syncingTarget && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>{syncingTarget ? "Syncing..." : "Confirm Sync"}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function SubscriptionsHubPage() {
  return (
    <Suspense
      fallback={
        <div className="flex items-center justify-center py-20 text-[13px] text-galla-ink-soft">
          Loading plans &amp; billing...
        </div>
      }
    >
      <SubscriptionsHubContent />
    </Suspense>
  );
}
