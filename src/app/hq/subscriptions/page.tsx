"use client";

import React, { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  CreditCard,
  Layers,
  ListChecks,
  Plus,
  Search,
  RefreshCw,
  Loader2,
  X,
  Edit3,
  Trash2,
  RotateCcw,
  Zap,
  ReceiptIndianRupee,
} from "lucide-react";
import {
  SalonDocumentGeneratorModal,
  type DocumentKind,
} from "@/components/hq/modals/salon-document-generator-modal";
import {
  deletePlanCatalogAction,
  getSubscriptionsHubDataAction,
  upsertFeatureCatalogAction,
  upsertPlanCatalogAction,
} from "@/app/hq/actions";
import {
  getSignedEventRevenueInr,
  isPaidDocumentEligibleEvent,
} from "@/lib/subscriptions/recharge-calc";
import {
  RechargeModal,
  type RechargeSalonTarget,
} from "@/components/hq/modals/recharge-modal";
import {
  RefundEventModal,
  type RefundableEventTarget,
} from "@/components/hq/modals/refund-event-modal";
import { useUiLayer } from "@/lib/ui/layer-stack";
import { FieldLabel } from "@/components/hq/field-label";
import { HqToast } from "@/components/hq/hq-toast";

function generatePlanKeySlug(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40);
}

type HubTab = "ledger" | "plans" | "features";

interface SubEventRow {
  _id: string;
  tenantId: string;
  tenantName: string;
  tenantCode: string;
  action: string;
  planType: string;
  planKey: string | null;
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
  category: "operations" | "analytics" | "automation" | "branding" | "general";
  accessType: "core_all" | "plan_bundled" | "paid_addon";
  defaultAddonPriceInr: number;
  billingCycle: "monthly" | "yearly" | "one_time" | "included";
  rolloutStage: "disabled" | "beta" | "live";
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
  const [salonsList, setSalonsList] = useState<RechargeSalonTarget[]>([]);

  // Ledger filters
  const [searchQuery, setSearchQuery] = useState("");
  const [modeFilter, setModeFilter] = useState<string>("all");
  const [actionFilter, setActionFilter] = useState<string>("all");

  const [toast, setToast] = useState<{
    message: string;
    tone: "success" | "error";
  } | null>(null);

  const [rechargeOpen, setRechargeOpen] = useState(false);
  const [rechargeInitialPlanKey, setRechargeInitialPlanKey] = useState<string | null>(null);
  const [refundTarget, setRefundTarget] = useState<RefundableEventTarget | null>(
    null,
  );
  const [docGeneratorTarget, setDocGeneratorTarget] = useState<{
    tenantId: string;
    docType: DocumentKind;
    eventId?: string | null;
  } | null>(null);

  // Plan Form Modal State
  const [planForm, setPlanForm] = useState<{
    isEdit: boolean;
    key: string;
    keyManuallyEdited?: boolean;
    showKeyOverride?: boolean;
    name: string;
    description: string;
    tenantPlanType: "trial" | "active";
    durationDays: string;
    defaultPriceInr: string;
    bundledFeatures: string[];
    moduleMode: "shop" | "academy" | "both";
    isActive: boolean;
  } | null>(null);

  // Feature Edit Modal State (create/delete disabled in HQ UI)
  const [featureForm, setFeatureForm] = useState<{
    key: string;
    name: string;
    description: string;
    pricingType: "free" | "paid";
    defaultAddonPriceInr: string;
    billingCycle: FeatureRow["billingCycle"];
    rolloutStage: FeatureRow["rolloutStage"];
  } | null>(null);

  const [savingCatalog, setSavingCatalog] = useState(false);
  const [deletingKey, setDeletingKey] = useState<string | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<{
    key: string;
    name: string;
  } | null>(null);

  useUiLayer(Boolean(planForm), () => setPlanForm(null), {
    disabled: savingCatalog,
  });
  useUiLayer(Boolean(featureForm), () => setFeatureForm(null), {
    disabled: savingCatalog,
  });
  useUiLayer(Boolean(deleteConfirm), () => setDeleteConfirm(null), {
    disabled: Boolean(deletingKey),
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
      window.scrollTo({ top: 0 });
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
        setSalonsList(res.salonsForQuickSelect || []);
      } else {
        showToast(res.error || "Failed to load subscriptions data.", "error");
      }
    } catch {
      showToast("Network error loading subscriptions hub.", "error");
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    fetchHubData();
  }, [fetchHubData]);

  const filteredEvents = useMemo(() => {
    return events.filter((ev) => {
      if (modeFilter !== "all" && ev.paymentMode !== modeFilter) return false;
      if (actionFilter !== "all" && ev.action !== actionFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        return (
          ev.tenantName.toLowerCase().includes(q) ||
          ev.tenantCode.toLowerCase().includes(q) ||
          (ev.paymentNote || "").toLowerCase().includes(q) ||
          (ev.featureKey || "").toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [events, modeFilter, actionFilter, searchQuery]);

  const ledgerStats = useMemo(() => {
    let grossCollected = 0;
    let totalRefunded = 0;
    let netCollected = 0;
    for (const ev of filteredEvents) {
      const signed = getSignedEventRevenueInr(ev);
      if (!signed) continue;
      netCollected += signed;
      if (signed < 0) totalRefunded += Math.abs(signed);
      else grossCollected += signed;
    }
    return { grossCollected, totalRefunded, netCollected };
  }, [filteredEvents]);

  const handleSavePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!planForm) return;
    setSavingCatalog(true);
    try {
      const res = await upsertPlanCatalogAction({
        key: planForm.key,
        name: planForm.name,
        description: planForm.description,
        tenantPlanType: planForm.tenantPlanType,
        durationDays: parseInt(planForm.durationDays) || 30,
        defaultPriceInr: Number(planForm.defaultPriceInr) || 0,
        bundledFeatures: planForm.bundledFeatures,
        enabledModules: {
          shop: planForm.moduleMode === "shop" || planForm.moduleMode === "both",
          academy: planForm.moduleMode === "academy" || planForm.moduleMode === "both",
        },
        isActive: planForm.isActive,
      });
      if (res.success) {
        showToast(`Saved plan "${planForm.name}".`);
        setPlanForm(null);
        fetchHubData();
      } else {
        showToast(res.error || "Failed to save plan.", "error");
      }
    } catch {
      showToast("Network error saving plan.", "error");
    } finally {
      setSavingCatalog(false);
    }
  };

  const handleDeletePlan = async (key: string, name: string) => {
    setDeletingKey(key);
    try {
      const res = await deletePlanCatalogAction(key);
      if (res.success) {
        showToast(`Deleted plan "${name}".`);
        setPlanForm(null);
        fetchHubData();
      } else {
        showToast(res.error || "Unable to delete plan.", "error");
      }
    } catch {
      showToast("Network error deleting plan.", "error");
    } finally {
      setDeletingKey(null);
    }
  };

  const handleSaveFeature = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!featureForm) return;
    setSavingCatalog(true);
    const isFree = featureForm.pricingType === "free";
    try {
      const res = await upsertFeatureCatalogAction({
        key: featureForm.key,
        name: featureForm.name,
        description: featureForm.description,
        accessType: "paid_addon",
        defaultAddonPriceInr: isFree
          ? 0
          : Math.max(0, Number(featureForm.defaultAddonPriceInr) || 0),
        billingCycle: isFree
          ? "included"
          : featureForm.billingCycle === "included"
            ? "yearly"
            : featureForm.billingCycle,
        rolloutStage: featureForm.rolloutStage,
      });
      if (res.success) {
        showToast(`Saved add-on "${featureForm.name}".`);
        setFeatureForm(null);
        fetchHubData();
      } else {
        showToast(res.error || "Failed to save add-on.", "error");
      }
    } catch {
      showToast("Network error saving add-on.", "error");
    } finally {
      setSavingCatalog(false);
    }
  };

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-[24px] font-bold text-galla-ink">
            Subscriptions &amp; Feature Catalog
          </h1>
          <p className="text-[13px] text-galla-ink-soft mt-0.5">
            Track SaaS collections &amp; refunds, configure plans, and manage paid add-ons.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={fetchHubData}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-[6px] border border-galla-line bg-white px-3 py-2 text-[12px] font-medium text-galla-ink-soft hover:bg-galla-paper cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
          {activeTab === "plans" && (
            <button
              type="button"
              onClick={() =>
                setPlanForm({
                  isEdit: false,
                  key: "",
                  keyManuallyEdited: false,
                  showKeyOverride: false,
                  name: "",
                  description: "",
                  tenantPlanType: "active",
                  durationDays: "30",
                  defaultPriceInr: "0",
                  bundledFeatures: [],
                  moduleMode: "shop",
                  isActive: true,
                })
              }
              className="inline-flex items-center gap-1.5 rounded-[6px] bg-galla-teal px-3.5 py-2 text-[12.5px] font-semibold text-white hover:bg-galla-teal/90 cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              Add Plan Tier
            </button>
          )}
        </div>
      </div>

      <HqToast toast={toast} onClose={() => setToast(null)} />

      {/* Navigation Tabs */}
      <div className="flex items-center gap-1.5 border-b border-galla-line overflow-x-auto">
        {[
          { id: "ledger" as const, label: "Collections Ledger", icon: CreditCard },
          { id: "plans" as const, label: `Plan Catalog (${plans.length})`, icon: ListChecks },
          {
            id: "features" as const,
            label: `Feature Add-Ons (${features.length})`,
            icon: Layers,
          },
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
          Loading subscriptions...
        </div>
      ) : activeTab === "ledger" ? (
        <div className="space-y-4">
          {/* Summary Strip */}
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

          {/* Filters */}
          <div className="flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-galla-ink-soft" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search salon, code, note, feature key..."
                className="w-full rounded-[6px] border border-galla-line bg-white pl-8 pr-3 py-2 text-[13px] text-galla-ink focus:border-galla-teal focus:outline-none"
              />
            </div>
            <select
              value={actionFilter}
              onChange={(e) => setActionFilter(e.target.value)}
              className="rounded-[6px] border border-galla-line bg-white px-3 py-2 text-[12.5px] font-medium text-galla-ink focus:border-galla-teal focus:outline-none"
            >
              <option value="all">All Actions</option>
              <option value="recharged">Recharged</option>
              <option value="provisioned">Provisioned</option>
              <option value="addon_enabled">Add-On Enabled</option>
              <option value="referral_reward">Referral Reward (+30d)</option>
              <option value="refunded">Refunded</option>
              <option value="upgraded">Upgraded</option>
              <option value="suspended">Suspended</option>
            </select>
            <select
              value={modeFilter}
              onChange={(e) => setModeFilter(e.target.value)}
              className="rounded-[6px] border border-galla-line bg-white px-3 py-2 text-[12.5px] font-medium text-galla-ink focus:border-galla-teal focus:outline-none"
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
              No subscription transactions recorded for this filter yet.
            </div>
          ) : (
            <>
              {/* Desktop Table */}
              <div className="hidden lg:block overflow-hidden rounded-[10px] border border-galla-line bg-white">
                <table className="w-full text-left border-collapse text-[13px]">
                  <thead>
                    <tr className="border-b border-galla-line bg-galla-paper/60 text-[11px] font-semibold uppercase tracking-wider text-galla-ink-soft">
                      <th className="px-4 py-3">Date</th>
                      <th className="px-4 py-3">Salon</th>
                      <th className="px-4 py-3">Event &amp; Period</th>
                      <th className="px-4 py-3">Mode / Note</th>
                      <th className="px-4 py-3 text-right">Amount</th>
                      <th className="px-4 py-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-galla-line">
                    {filteredEvents.map((ev) => {
                      const paid = Number(ev.amountPaid || 0);
                      const refunded = Number(ev.refundedAmountInr || 0);
                      const canRefund =
                        ev.action !== "refunded" && paid > 0 && paid - refunded > 0;

                      return (
                        <tr key={ev._id} className="hover:bg-galla-paper/40">
                          <td className="px-4 py-3 text-[12px] font-mono text-galla-ink-soft whitespace-nowrap">
                            {formatDateTime(ev.createdAt)}
                          </td>
                          <td className="px-4 py-3">
                            <Link
                              href={`/salons?open=${ev.tenantId}`}
                              className="font-semibold text-galla-ink hover:text-galla-teal hover:underline"
                            >
                              {ev.tenantName}
                            </Link>
                            <p className="text-[11px] font-mono text-galla-ink-soft">
                              {ev.tenantCode || "—"}
                            </p>
                          </td>
                          <td className="px-4 py-3">
                            <p className="font-medium capitalize text-galla-ink">
                              {ev.action.replace(/_/g, " ")} •{" "}
                              {ev.featureKey || ev.planKey || ev.planType}
                            </p>
                            <p className="text-[11.5px] text-galla-ink-soft">
                              {formatShortDate(ev.periodStart)} →{" "}
                              {formatShortDate(ev.periodEnd)}
                            </p>
                          </td>
                          <td className="px-4 py-3 text-[12px] text-galla-ink-soft">
                            <span className="uppercase font-medium text-galla-ink">
                              {ev.paymentMode || "—"}
                            </span>
                            {ev.paymentNote ? ` • ${ev.paymentNote}` : ""}
                          </td>
                          <td className="px-4 py-3 text-right font-mono font-bold whitespace-nowrap">
                            {typeof ev.amountPaid === "number" ? (
                              <div className="space-y-0.5">
                                <span
                                  className={
                                    ev.action === "refunded"
                                      ? "text-galla-brick"
                                      : "text-galla-sage"
                                  }
                                >
                                  {ev.action === "refunded" ? "-" : "+"}₹
                                  {ev.amountPaid.toLocaleString("en-IN")}
                                </span>
                                {refunded > 0 && (
                                  <p className="text-[10.5px] font-normal text-galla-brick">
                                    Refunded ₹{refunded.toLocaleString("en-IN")}
                                  </p>
                                )}
                              </div>
                            ) : (
                              "—"
                            )}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <div className="inline-flex items-center justify-end gap-1.5">
                              {isPaidDocumentEligibleEvent(ev) && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setDocGeneratorTarget({
                                      tenantId: ev.tenantId,
                                      docType: "receipt",
                                      eventId: ev._id,
                                    })
                                  }
                                  className="inline-flex items-center gap-1 rounded-[5px] border border-galla-line bg-white px-2.5 py-1 text-[11px] font-semibold text-galla-ink hover:bg-galla-paper cursor-pointer"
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
                                  className="inline-flex items-center gap-1 rounded-[5px] border border-galla-brick/30 bg-galla-brick-soft px-2.5 py-1 text-[11px] font-semibold text-galla-brick hover:bg-galla-brick/15 cursor-pointer"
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

              {/* Mobile Cards */}
              <div className="space-y-2.5 lg:hidden">
                {filteredEvents.map((ev) => {
                  const paid = Number(ev.amountPaid || 0);
                  const refunded = Number(ev.refundedAmountInr || 0);
                  const canRefund =
                    ev.action !== "refunded" && paid > 0 && paid - refunded > 0;
                  return (
                    <div
                      key={ev._id}
                      className="rounded-[10px] border border-galla-line bg-white p-3.5 space-y-1.5 text-[12.5px]"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <Link
                          href={`/salons?open=${ev.tenantId}`}
                          className="font-bold text-galla-ink hover:text-galla-teal hover:underline truncate"
                        >
                          {ev.tenantName}
                        </Link>
                        <span
                          className={`font-mono font-bold ${
                            ev.action === "refunded"
                              ? "text-galla-brick"
                              : "text-galla-sage"
                          }`}
                        >
                          {typeof ev.amountPaid === "number"
                            ? `${ev.action === "refunded" ? "-" : "+"}₹${ev.amountPaid.toLocaleString("en-IN")}`
                            : "—"}
                        </span>
                      </div>
                      <p className="capitalize text-galla-ink">
                        {ev.action.replace(/_/g, " ")} •{" "}
                        {ev.featureKey || ev.planKey || ev.planType}
                      </p>
                      <div className="flex items-center justify-between gap-2 pt-0.5">
                        <p className="text-[11.5px] text-galla-ink-soft">
                          {formatDateTime(ev.createdAt)}
                          {ev.paymentMode ? ` • ${ev.paymentMode.toUpperCase()}` : ""}
                        </p>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {isPaidDocumentEligibleEvent(ev) && (
                            <button
                              type="button"
                              onClick={() =>
                                setDocGeneratorTarget({
                                  tenantId: ev.tenantId,
                                  docType: "receipt",
                                  eventId: ev._id,
                                })
                              }
                              className="inline-flex items-center gap-1 rounded-[5px] border border-galla-line bg-white px-2 py-1 text-[11px] font-semibold text-galla-ink"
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
                              className="inline-flex items-center gap-1 rounded-[5px] border border-galla-brick/30 bg-galla-brick-soft px-2 py-1 text-[11px] font-semibold text-galla-brick"
                            >
                              <RotateCcw className="h-3 w-3" />
                              Refund
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      ) : activeTab === "plans" ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {plans.map((plan) => {
            const isCoreTier = ["trial", "active"].includes(plan.key);
            return (
              <div
                key={plan.key}
                className="rounded-[10px] border border-galla-line bg-white p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <h3 className="text-[16px] font-bold text-galla-ink truncate">
                          {plan.name}
                        </h3>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                            plan.tenantPlanType === "trial"
                              ? "bg-galla-brass-soft text-galla-brass"
                              : "bg-galla-sage-soft text-galla-sage"
                          }`}
                        >
                          {plan.tenantPlanType === "trial" ? "Trial" : "Paid"}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                            plan.enabledModules?.academy
                              ? "bg-galla-teal-soft text-galla-teal border border-galla-teal/20"
                              : "bg-galla-paper text-galla-ink-soft border border-galla-line"
                          }`}
                        >
                          {plan.enabledModules?.academy
                            ? plan.enabledModules.shop
                              ? "Shop + Academy"
                              : "Academy Only"
                            : "Salon Shop"}
                        </span>
                        {!plan.isActive && (
                          <span className="rounded-full bg-galla-paper border border-galla-line px-2 py-0.5 text-[10px] font-semibold text-galla-ink-soft uppercase">
                            Hidden
                          </span>
                        )}
                      </div>
                      <p className="font-mono text-[11px] text-galla-ink-soft mt-0.5">
                        key: {plan.key}
                      </p>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        title="Edit Plan Tier"
                        aria-label={`Edit ${plan.name}`}
                        onClick={() =>
                          setPlanForm({
                            isEdit: true,
                            key: plan.key,
                            keyManuallyEdited: true,
                            showKeyOverride: false,
                            name: plan.name,
                            description: plan.description || "",
                            tenantPlanType: plan.tenantPlanType,
                            durationDays: plan.durationDays
                              ? String(plan.durationDays)
                              : "",
                            defaultPriceInr: String(plan.defaultPriceInr),
                            bundledFeatures: plan.bundledFeatures || [],
                            moduleMode:
                              plan.enabledModules?.academy && plan.enabledModules?.shop !== false
                                ? "both"
                                : plan.enabledModules?.academy
                                  ? "academy"
                                  : "shop",
                            isActive: plan.isActive,
                          })
                        }
                        className="rounded-[6px] border border-galla-line p-1.5 text-galla-ink-soft hover:bg-galla-paper cursor-pointer"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </button>
                      {!isCoreTier && (
                        <button
                          type="button"
                          title="Delete Plan Tier"
                          aria-label={`Delete ${plan.name}`}
                          disabled={deletingKey === plan.key}
                          onClick={() =>
                            setDeleteConfirm({
                              key: plan.key,
                              name: plan.name,
                            })
                          }
                          className="rounded-[6px] border border-galla-brick/30 bg-galla-brick-soft p-1.5 text-galla-brick hover:bg-galla-brick/15 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  <p className="text-[22px] font-bold font-mono text-galla-teal">
                    ₹{plan.defaultPriceInr.toLocaleString("en-IN")}
                    <span className="text-[12px] font-sans font-normal text-galla-ink-soft">
                      {" "}
                      / {plan.durationDays ? `${plan.durationDays} days` : "30 days"}
                    </span>
                  </p>

                  {plan.description && (
                    <p className="text-[12px] text-galla-ink-soft">{plan.description}</p>
                  )}
                </div>

                <div className="border-t border-galla-line pt-3 space-y-2.5">
                  <div className="space-y-1.5">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-galla-ink-soft">
                      Included Bundled Add-Ons ({plan.bundledFeatures.length})
                    </p>
                    <div className="flex flex-wrap gap-1">
                      {plan.bundledFeatures.length === 0 ? (
                        <span className="text-[11.5px] text-galla-ink-soft">Base plan only</span>
                      ) : (
                        plan.bundledFeatures.map((fk) => {
                          const featName = features.find((f) => f.key === fk)?.name || fk;
                          return (
                            <span
                              key={fk}
                              className="rounded bg-galla-teal-soft border border-galla-teal/20 px-2 py-0.5 text-[10.5px] font-semibold text-galla-teal"
                            >
                              {featName}
                            </span>
                          );
                        })
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={salonsList.length === 0}
                    onClick={() => {
                      setRechargeInitialPlanKey(plan.key);
                      setRechargeOpen(true);
                    }}
                    className="w-full inline-flex items-center justify-center gap-1.5 rounded-[6px] border border-galla-teal/30 bg-galla-paper hover:bg-galla-teal hover:text-white px-3 py-1.5 text-[12px] font-semibold text-galla-teal transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <Zap className="h-3.5 w-3.5" />
                    Apply / Recharge a Salon
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      ) : features.length === 0 ? (
        <div className="rounded-[10px] border border-dashed border-galla-line bg-white p-10 text-center space-y-2">
          <p className="text-[14px] font-semibold text-galla-ink">
            No Add-Ons Configured Yet
          </p>
          <p className="text-[12.5px] text-galla-ink-soft max-w-md mx-auto">
            Platform add-ons are registered directly in the codebase and appear here for editing price and rollout status.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {features.map((feat) => {
            const isFreeAddon = (feat.defaultAddonPriceInr || 0) === 0;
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
                  <p className="font-mono text-[11px] text-galla-ink-soft mt-0.5">
                    {feat.key}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    setFeatureForm({
                      key: feat.key,
                      name: feat.name,
                      description: feat.description || "",
                      pricingType: isFreeAddon ? "free" : "paid",
                      defaultAddonPriceInr: String(feat.defaultAddonPriceInr),
                      billingCycle: feat.billingCycle,
                      rolloutStage: feat.rolloutStage,
                    })
                  }
                  className="inline-flex items-center gap-1 rounded-[6px] border border-galla-line px-2.5 py-1.5 text-[12px] font-medium text-galla-ink-soft hover:bg-galla-paper cursor-pointer"
                >
                  <Edit3 className="h-3.5 w-3.5" />
                  <span>Edit</span>
                </button>
              </div>

              <p className="text-[12.5px] text-galla-ink-soft">{feat.description}</p>

              <div className="flex items-center justify-between pt-2 border-t border-galla-line text-[12px]">
                <span className="font-mono font-semibold text-galla-ink">
                  {isFreeAddon
                    ? "Free Add-On (₹0)"
                    : `₹${feat.defaultAddonPriceInr.toLocaleString("en-IN")} / ${feat.billingCycle}`}
                </span>
                <span className="text-galla-ink-soft">
                  Enabled on{" "}
                  <strong className="text-galla-ink">{feat.enabledSalonsCount}</strong>{" "}
                  salon{feat.enabledSalonsCount === 1 ? "" : "s"}
                </span>
              </div>
            </div>
            );
          })}
        </div>
      )}

      {/* Upsert Plan Modal */}
      {planForm && (
        <div
          onClick={() => {
            if (!savingCatalog) setPlanForm(null);
          }}
          className="fixed inset-0 z-[60] flex items-center justify-center bg-galla-ink/50 p-4 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md max-h-[90dvh] flex flex-col rounded-[10px] bg-white border border-galla-line shadow-xl overflow-hidden"
          >
            <div className="flex items-center justify-between border-b border-galla-line px-5 py-4">
              <div>
                <h2 className="text-[16px] font-bold text-galla-ink">
                  {planForm.isEdit ? "Edit Plan Tier" : "Add Plan Tier"}
                </h2>
                {planForm.isEdit && (
                  <p className="font-mono text-[11px] text-galla-ink-soft mt-0.5">
                    System ID: {planForm.key} (locked)
                  </p>
                )}
              </div>
              <button
                type="button"
                disabled={savingCatalog}
                onClick={() => setPlanForm(null)}
                className="rounded p-1 text-galla-ink-soft hover:bg-galla-paper cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSavePlan} className="overflow-y-auto p-5 space-y-3.5">
              <div>
                <FieldLabel
                  label="Plan Name"
                  htmlFor="hq-plan-name"
                  required
                  details="Friendly plan name shown when adding or recharging a salon (for example: Monthly, Half Yearly, Yearly). An internal key ID is created automatically from this name."
                />
                <input
                  id="hq-plan-name"
                  required
                  value={planForm.name}
                  placeholder="e.g. Half Yearly"
                  onChange={(e) => {
                    const nextName = e.target.value;
                    setPlanForm({
                      ...planForm,
                      name: nextName,
                      key:
                        !planForm.isEdit && !planForm.keyManuallyEdited
                          ? generatePlanKeySlug(nextName)
                          : planForm.key,
                    });
                  }}
                  className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-3 py-2 text-[13px] text-galla-ink focus:border-galla-teal focus:outline-none"
                />

                {!planForm.isEdit && (
                  <div className="mt-1.5 space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-[11px] text-galla-ink-soft">
                      <FieldLabel
                        label={
                          <span className="normal-case font-medium">
                            Auto ID:{" "}
                            <span className="font-mono font-semibold text-galla-ink">
                              {planForm.key || "auto_from_name"}
                            </span>
                          </span>
                        }
                        htmlFor="hq-plan-key"
                        details="Internal database key generated from Plan Name (lowercase + underscores, like half_yearly). Existing salons stay safely linked to this ID even if you rename the Plan Name later."
                        className="text-[11px] text-galla-ink-soft"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setPlanForm({
                            ...planForm,
                            showKeyOverride: !planForm.showKeyOverride,
                          })
                        }
                        className="text-[11px] font-semibold text-galla-teal hover:underline cursor-pointer shrink-0"
                      >
                        {planForm.showKeyOverride ? "Hide ID" : "Customize ID"}
                      </button>
                    </div>
                    {planForm.showKeyOverride && (
                      <input
                        id="hq-plan-key"
                        required
                        value={planForm.key}
                        onChange={(e) =>
                          setPlanForm({
                            ...planForm,
                            keyManuallyEdited: true,
                            key: generatePlanKeySlug(e.target.value),
                          })
                        }
                        placeholder="e.g. half_yearly"
                        className="w-full rounded-[6px] border border-galla-line bg-white px-3 py-1.5 font-mono text-[12px] text-galla-ink focus:border-galla-teal focus:outline-none"
                      />
                    )}
                  </div>
                )}
              </div>

              <div>
                <FieldLabel
                  label="Description (Optional)"
                  htmlFor="hq-plan-desc"
                  details="Short note for your internal team explaining when to pitch or use this tier."
                />
                <input
                  id="hq-plan-desc"
                  type="text"
                  value={planForm.description}
                  onChange={(e) =>
                    setPlanForm({ ...planForm, description: e.target.value })
                  }
                  placeholder="Short description (optional)"
                  className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-3 py-2 text-[12.5px] focus:border-galla-teal focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <FieldLabel
                    label="Plan Type"
                    htmlFor="hq-plan-type"
                    details="Trial gives a free starter window; Paid is a normal renewable subscription."
                  />
                  <select
                    id="hq-plan-type"
                    value={planForm.tenantPlanType}
                    onChange={(e) =>
                      setPlanForm({
                        ...planForm,
                        tenantPlanType: e.target.value as "trial" | "active",
                      })
                    }
                    className="w-full rounded-[6px] border border-galla-line bg-white px-2.5 py-2 text-[12.5px]"
                  >
                    <option value="trial">Trial</option>
                    <option value="active">Paid</option>
                  </select>
                </div>
                <div>
                  <FieldLabel
                    label="Days"
                    htmlFor="hq-plan-days"
                    details="How many days are added to the salon's plan when this tier is applied."
                  />
                  <input
                    id="hq-plan-days"
                    type="number"
                    min={1}
                    max={3650}
                    value={planForm.durationDays}
                    onChange={(e) =>
                      setPlanForm({ ...planForm, durationDays: e.target.value })
                    }
                    className="w-full rounded-[6px] border border-galla-line bg-white px-2.5 py-2 font-mono text-[13px]"
                  />
                </div>
                <div>
                  <FieldLabel
                    label="Price (₹)"
                    htmlFor="hq-plan-price"
                    details="Default base plan fee suggested during onboarding or recharge. You can still override it per salon."
                  />
                  <input
                    id="hq-plan-price"
                    type="number"
                    min={0}
                    required
                    value={planForm.defaultPriceInr}
                    onChange={(e) =>
                      setPlanForm({ ...planForm, defaultPriceInr: e.target.value })
                    }
                    className="w-full rounded-[6px] border border-galla-line bg-white px-2.5 py-2 font-mono text-[13px]"
                  />
                </div>
              </div>
              <div>
                <FieldLabel
                  label="Workspace Access"
                  details="Choose whether this plan activates Salon Shop only, Academy Only (academy.*), or Both with 1-click Quick Switch."
                  className="text-[11px] font-semibold uppercase text-galla-ink-soft mb-1.5"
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
                      onClick={() =>
                        setPlanForm({ ...planForm, moduleMode: opt.id })
                      }
                      className={`rounded-[6px] border px-2 py-2 text-[11.5px] font-semibold cursor-pointer transition-colors ${
                        planForm.moduleMode === opt.id
                          ? "border-galla-ink bg-galla-ink text-white shadow-xs"
                          : "border-galla-line bg-galla-paper/60 text-galla-ink-soft hover:bg-galla-paper"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
              {features.length > 0 && (
                <div>
                  <FieldLabel
                    label="Bundled Add-Ons (Optional)"
                    details="Any add-on ticked here is automatically turned on whenever a salon receives this plan tier."
                    className="text-[11px] font-semibold uppercase text-galla-ink-soft mb-1.5"
                  />
                  <div className="space-y-1.5 max-h-36 overflow-y-auto rounded-[6px] border border-galla-line bg-galla-paper p-2.5">
                    {features.map((f) => {
                      const checked = planForm.bundledFeatures.includes(f.key);
                      return (
                        <label
                          key={f.key}
                          className="flex items-center gap-2 text-[12px] text-galla-ink cursor-pointer select-none"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              const next = e.target.checked
                                ? [...planForm.bundledFeatures, f.key]
                                : planForm.bundledFeatures.filter((k) => k !== f.key);
                              setPlanForm({ ...planForm, bundledFeatures: next });
                            }}
                            className="accent-galla-teal"
                          />
                          <span>{f.name}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}
              <label className="flex items-center gap-2 text-[12px] font-medium text-galla-ink cursor-pointer select-none pt-0.5">
                <input
                  type="checkbox"
                  checked={planForm.isActive}
                  onChange={(e) =>
                    setPlanForm({ ...planForm, isActive: e.target.checked })
                  }
                  className="accent-galla-teal h-3.5 w-3.5"
                />
                <span>Show this tier in Recharge &amp; Provision selectors</span>
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={savingCatalog}
                  onClick={() => setPlanForm(null)}
                  className="rounded-[6px] border border-galla-line px-4 py-2 text-[12.5px] cursor-pointer hover:bg-galla-paper"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingCatalog || !planForm.key.trim()}
                  className="rounded-[6px] bg-galla-teal px-4 py-2 text-[12.5px] font-semibold text-white cursor-pointer disabled:opacity-50"
                >
                  {savingCatalog ? "Saving..." : "Save Plan"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Add-On Modal */}
      {featureForm && (
        <div
          onClick={() => {
            if (!savingCatalog) setFeatureForm(null);
          }}
          className="fixed inset-0 z-[60] flex items-center justify-center bg-galla-ink/50 p-4 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md max-h-[90dvh] flex flex-col rounded-[10px] bg-white border border-galla-line shadow-xl overflow-hidden"
          >
            <div className="flex items-center justify-between border-b border-galla-line px-5 py-4">
              <div>
                <h2 className="text-[16px] font-bold text-galla-ink">
                  Edit Add-On Details
                </h2>
                <p className="font-mono text-[11px] text-galla-ink-soft mt-0.5">
                  System ID: {featureForm.key} (code-managed)
                </p>
              </div>
              <button
                type="button"
                disabled={savingCatalog}
                onClick={() => setFeatureForm(null)}
                className="rounded p-1 text-galla-ink-soft hover:bg-galla-paper cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSaveFeature} className="overflow-y-auto p-5 space-y-3.5">
              <div>
                <FieldLabel
                  label="Display Name"
                  htmlFor="hq-addon-name"
                  required
                  details="Name shown in Provisioning, Salon Details, and Feature Add-Ons."
                />
                <input
                  id="hq-addon-name"
                  required
                  value={featureForm.name}
                  onChange={(e) =>
                    setFeatureForm({ ...featureForm, name: e.target.value })
                  }
                  className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-3 py-2 text-[13px] focus:border-galla-teal focus:outline-none"
                />
              </div>
              <div>
                <FieldLabel
                  label="Description"
                  htmlFor="hq-addon-desc"
                  details="Short summary of what this add-on unlocks for the salon."
                />
                <textarea
                  id="hq-addon-desc"
                  rows={2}
                  value={featureForm.description}
                  onChange={(e) =>
                    setFeatureForm({ ...featureForm, description: e.target.value })
                  }
                  placeholder="Short description..."
                  className="w-full rounded-[6px] border border-galla-line bg-galla-paper p-2.5 text-[12.5px] focus:border-galla-teal focus:outline-none"
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <FieldLabel
                    label="Pricing Type"
                    htmlFor="hq-addon-pricing-type"
                    details="Free Add-Ons cost ₹0; Paid Add-Ons suggest their default price when added at provisioning or mid-plan."
                  />
                  <select
                    id="hq-addon-pricing-type"
                    value={featureForm.pricingType}
                    onChange={(e) => {
                      const nextType = e.target.value as "free" | "paid";
                      setFeatureForm({
                        ...featureForm,
                        pricingType: nextType,
                        defaultAddonPriceInr:
                          nextType === "free" ? "0" : featureForm.defaultAddonPriceInr,
                        billingCycle:
                          nextType === "free"
                            ? "included"
                            : featureForm.billingCycle === "included"
                              ? "yearly"
                              : featureForm.billingCycle,
                      });
                    }}
                    className="w-full rounded-[6px] border border-galla-line bg-white px-2.5 py-2 text-[12.5px]"
                  >
                    <option value="free">Free Add-On (₹0)</option>
                    <option value="paid">Paid Add-On</option>
                  </select>
                </div>
                <div>
                  <FieldLabel
                    label="Status"
                    htmlFor="hq-addon-status"
                    details="Live is active for salons; Beta is marked experimental; Disabled temporarily hides access for everyone."
                  />
                  <select
                    id="hq-addon-status"
                    value={featureForm.rolloutStage}
                    onChange={(e) =>
                      setFeatureForm({
                        ...featureForm,
                        rolloutStage: e.target.value as FeatureRow["rolloutStage"],
                      })
                    }
                    className="w-full rounded-[6px] border border-galla-line bg-white px-2.5 py-2 text-[12.5px]"
                  >
                    <option value="live">Live</option>
                    <option value="beta">Beta</option>
                    <option value="disabled">Disabled</option>
                  </select>
                </div>
                <div>
                  <FieldLabel
                    label="Default Price (₹)"
                    htmlFor="hq-addon-price"
                    details="Default fee suggested for this add-on. Mid-plan activations still let you type any custom negotiated price."
                  />
                  <input
                    id="hq-addon-price"
                    type="number"
                    min={0}
                    disabled={featureForm.pricingType === "free"}
                    value={featureForm.pricingType === "free" ? "0" : featureForm.defaultAddonPriceInr}
                    onChange={(e) =>
                      setFeatureForm({
                        ...featureForm,
                        defaultAddonPriceInr: e.target.value,
                      })
                    }
                    className="w-full rounded-[6px] border border-galla-line bg-white px-2.5 py-2 font-mono text-[13px] disabled:opacity-60"
                  />
                </div>
                <div>
                  <FieldLabel
                    label="Billing Cycle"
                    htmlFor="hq-addon-cycle"
                    details="Determines how this add-on's price adds onto base recharges (Yearly is added once per year, Monthly scales with days)."
                  />
                  <select
                    id="hq-addon-cycle"
                    disabled={featureForm.pricingType === "free"}
                    value={featureForm.pricingType === "free" ? "included" : featureForm.billingCycle}
                    onChange={(e) =>
                      setFeatureForm({
                        ...featureForm,
                        billingCycle: e.target.value as FeatureRow["billingCycle"],
                      })
                    }
                    className="w-full rounded-[6px] border border-galla-line bg-white px-2.5 py-2 text-[12.5px] disabled:opacity-60"
                  >
                    <option value="yearly">Yearly</option>
                    <option value="monthly">Monthly</option>
                    <option value="one_time">One Time</option>
                    {featureForm.pricingType === "free" && (
                      <option value="included">Free</option>
                    )}
                  </select>
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={savingCatalog}
                  onClick={() => setFeatureForm(null)}
                  className="rounded-[6px] border border-galla-line px-4 py-2 text-[12.5px] cursor-pointer hover:bg-galla-paper"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingCatalog}
                  className="rounded-[6px] bg-galla-teal px-4 py-2 text-[12.5px] font-semibold text-white cursor-pointer"
                >
                  {savingCatalog ? "Saving..." : "Save Add-On"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

                      {/* Recharge & Refund Modals */}
      <RechargeModal
        isOpen={rechargeOpen}
        salon={null}
        salonsList={salonsList}
        plansCatalog={plans}
        featuresCatalog={features}
        initialPlanKey={rechargeInitialPlanKey}
        onClose={() => {
          setRechargeOpen(false);
          setRechargeInitialPlanKey(null);
        }}
        onSuccess={(msg) => {
          showToast(msg, "success");
          fetchHubData();
        }}
        onGenerateDocument={(tenantId, docType, eventId) =>
          setDocGeneratorTarget({ tenantId, docType, eventId })
        }
      />

      <SalonDocumentGeneratorModal
        isOpen={Boolean(docGeneratorTarget)}
        tenantId={docGeneratorTarget?.tenantId || null}
        initialDocType={docGeneratorTarget?.docType}
        initialEventId={docGeneratorTarget?.eventId}
        onClose={() => setDocGeneratorTarget(null)}
        onToast={showToast}
      />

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
          className="fixed inset-0 z-[60] flex items-center justify-center bg-galla-ink/50 p-4 backdrop-blur-xs"
          onClick={() => setDeleteConfirm(null)}
        >
          <div
            className="w-full max-w-sm rounded-[10px] bg-white p-5 shadow-xl border border-galla-line space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="text-[16px] font-bold text-galla-ink">
              Delete Plan Tier?
            </h2>
            <p className="text-[12.5px] text-galla-ink-soft leading-relaxed">
              Deleting &ldquo;{deleteConfirm.name}&rdquo; permanently removes this tier from the catalog.
            </p>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setDeleteConfirm(null)}
                className="rounded-[6px] border border-galla-line px-3.5 py-1.5 text-[12.5px] font-medium text-galla-ink-soft hover:bg-galla-paper cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={Boolean(deletingKey)}
                onClick={async () => {
                  const target = deleteConfirm;
                  setDeleteConfirm(null);
                  await handleDeletePlan(target.key, target.name);
                }}
                className="rounded-[6px] bg-galla-brick px-3.5 py-1.5 text-[12.5px] font-semibold text-white hover:bg-galla-brick/90 cursor-pointer disabled:opacity-60"
              >
                Confirm Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function HqSubscriptionsPage() {
  return (
    <Suspense
      fallback={
        <div className="flex items-center justify-center py-20 text-[13px] text-galla-ink-soft">
          Loading subscriptions...
        </div>
      }
    >
      <SubscriptionsHubContent />
    </Suspense>
  );
}
