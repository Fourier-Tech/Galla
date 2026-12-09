"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from "recharts";
import {
  Store,
  Activity,
  TrendingUp,
  Clock,
  AlertTriangle,
  IndianRupee,
  Zap,
  ArrowRight,
  Plus,
  Layers,
  X,
} from "lucide-react";
import {
  RechargeModal,
  type FeatureCatalogOption,
  type PlanCatalogOption,
  type RechargeSalonTarget,
} from "@/components/hq/modals/recharge-modal";
import {
  SalonDocumentGeneratorModal,
  type DocumentKind,
} from "@/components/hq/modals/salon-document-generator-modal";

export interface HqDashboardData {
  kpis: {
    totalSalons: number;
    activeSalons: number;
    trialSalons: number;
    suspendedSalons: number;
    expiredSuspendedCount: number;
    nearExpiryCount: number;
    collectedThisMonthInr: number;
    collectedLastMonthInr: number;
    refundedThisMonthInr?: number;
    activePaidAddonsCount: number;
  };
  renewalsQueue: Array<{
    _id: string;
    name: string;
    tenantCode: string;
    ownerEmail: string;
    status: string;
    suspendedReason: string | null;
    planType: string;
    planKey: string;
    planName?: string;
    planExpiresAt: string | null;
    daysLeft: number | null;
    enabledAddonKeys: string[];
  }>;
  monthlyCollectionsChart: Array<{
    monthKey: string;
    label: string;
    baseInr: number;
    addonInr: number;
    refundInr?: number;
    totalInr: number;
    count: number;
  }>;
  planMixChart: Array<{ name: string; value: number; fill: string }>;
  recentSubscriptionEvents: Array<{
    _id: string;
    tenantId: string;
    tenantName: string;
    tenantCode: string;
    action: string;
    planType: string;
    planKey: string | null;
    featureKey: string | null;
    amountPaid: number | null;
    paymentMode: string | null;
    recordedBy: string;
    createdAt: string;
  }>;
  plansCatalog: PlanCatalogOption[];
  featuresCatalog: FeatureCatalogOption[];
  salonsForQuickSelect: RechargeSalonTarget[];
}

function formatShortDate(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-IN", { day: "2-digit", month: "short" });
}

function formatEventTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function HqDashboardClient({ data }: { data: HqDashboardData }) {
  const router = useRouter();
  const [rechargeOpen, setRechargeOpen] = useState(false);
  const [rechargeTarget, setRechargeTarget] =
    useState<RechargeSalonTarget | null>(null);
  const [docGeneratorTarget, setDocGeneratorTarget] = useState<{
    tenantId: string;
    docType: DocumentKind;
    eventId?: string | null;
  } | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(t);
  }, [toast]);

  const { kpis } = data;
  const maxTierCount = Math.max(
    1,
    ...data.planMixChart.map((item) => item.value),
  );

  const openRechargeFor = (salon: RechargeSalonTarget | null) => {
    setRechargeTarget(salon);
    setRechargeOpen(true);
  };

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-[22px] sm:text-[24px] font-bold text-galla-ink tracking-tight">
            Platform Overview
          </h1>
          <p className="text-[13px] text-galla-ink-soft mt-0.5">
            {kpis.totalSalons} salons on Galla •{" "}
            {kpis.activePaidAddonsCount} active add-on entitlement
            {kpis.activePaidAddonsCount === 1 ? "" : "s"}
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => openRechargeFor(null)}
            disabled={data.salonsForQuickSelect.length === 0}
            className="inline-flex items-center gap-1.5 rounded-[6px] bg-galla-teal hover:bg-galla-teal/90 text-white px-3.5 py-2 text-[12.5px] font-semibold transition-colors cursor-pointer disabled:opacity-50 shadow-sm"
          >
            <Zap className="h-3.5 w-3.5" />
            Record Recharge
          </button>
          <Link
            href="/salons"
            className="inline-flex items-center gap-1.5 rounded-[6px] border border-galla-line bg-white hover:bg-galla-paper text-galla-ink px-3.5 py-2 text-[12.5px] font-semibold transition-colors"
          >
            <Plus className="h-3.5 w-3.5 text-galla-teal" />
            Manage Salons
          </Link>
        </div>
      </div>

      {toast && (
        <div className="flex items-center justify-between gap-3 rounded-[8px] border border-emerald-300 bg-emerald-50 px-4 py-2.5 text-[13px] text-emerald-900">
          <span>{toast}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="rounded p-0.5 hover:bg-black/5 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* 5-Card Executive KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-4">
        <Link href="/salons?filter=active" className="block">
          <div className="bg-white border border-galla-line hover:border-galla-teal/40 rounded-[10px] p-4 sm:p-5 h-full flex flex-col justify-between gap-2 transition-colors">
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-medium text-galla-ink-soft">
                Active Paid
              </span>
              <span className="h-8 w-8 rounded-[6px] bg-galla-sage-soft text-galla-sage flex items-center justify-center">
                <Activity className="h-4 w-4" />
              </span>
            </div>
            <div>
              <p className="text-[26px] font-bold text-galla-ink leading-tight">
                {kpis.activeSalons}
              </p>
              <p className="text-[11px] text-galla-ink-soft mt-0.5">
                of {kpis.totalSalons} total shops
              </p>
            </div>
          </div>
        </Link>

        <Link href="/salons?filter=trial" className="block">
          <div className="bg-white border border-galla-line hover:border-galla-teal/40 rounded-[10px] p-4 sm:p-5 h-full flex flex-col justify-between gap-2 transition-colors">
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-medium text-galla-ink-soft">
                On Trial
              </span>
              <span className="h-8 w-8 rounded-[6px] bg-galla-brass-soft text-galla-brass flex items-center justify-center">
                <TrendingUp className="h-4 w-4" />
              </span>
            </div>
            <div>
              <p className="text-[26px] font-bold text-galla-ink leading-tight">
                {kpis.trialSalons}
              </p>
              <p className="text-[11px] text-galla-ink-soft mt-0.5">
                Active 28d trials
              </p>
            </div>
          </div>
        </Link>

        <Link href="/subscriptions" className="block col-span-2 sm:col-span-1">
          <div className="bg-white border border-galla-line hover:border-galla-teal/40 rounded-[10px] p-4 sm:p-5 h-full flex flex-col justify-between gap-2 transition-colors">
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-medium text-galla-ink-soft">
                Collected (Month)
              </span>
              <span className="h-8 w-8 rounded-[6px] bg-galla-teal-soft text-galla-teal flex items-center justify-center">
                <IndianRupee className="h-4 w-4" />
              </span>
            </div>
            <div>
              <p className="text-[24px] font-bold font-mono text-galla-ink leading-tight">
                ₹{kpis.collectedThisMonthInr.toLocaleString("en-IN")}
              </p>
              <p className="text-[11px] text-galla-ink-soft mt-0.5 font-mono">
                {(kpis.refundedThisMonthInr || 0) > 0
                  ? `Refunded: -₹${(kpis.refundedThisMonthInr || 0).toLocaleString("en-IN")}`
                  : `Last mo: ₹${kpis.collectedLastMonthInr.toLocaleString("en-IN")}`}
              </p>
            </div>
          </div>
        </Link>

        <Link href="/salons?filter=near_expiry" className="block">
          <div className="bg-white border border-galla-line hover:border-amber-400 rounded-[10px] p-4 sm:p-5 h-full flex flex-col justify-between gap-2 transition-colors">
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-medium text-galla-ink-soft">
                Expiring ≤10d
              </span>
              <span className="h-8 w-8 rounded-[6px] bg-amber-100 text-amber-800 flex items-center justify-center">
                <Clock className="h-4 w-4" />
              </span>
            </div>
            <div>
              <p className="text-[26px] font-bold text-galla-ink leading-tight">
                {kpis.nearExpiryCount}
              </p>
              <p className="text-[11px] text-galla-ink-soft mt-0.5">
                Due for renewal
              </p>
            </div>
          </div>
        </Link>

        <Link href="/salons?filter=suspended" className="block">
          <div className="bg-white border border-galla-line hover:border-galla-brick/50 rounded-[10px] p-4 sm:p-5 h-full flex flex-col justify-between gap-2 transition-colors">
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-medium text-galla-ink-soft">
                Suspended
              </span>
              <span className="h-8 w-8 rounded-[6px] bg-galla-brick-soft text-galla-brick flex items-center justify-center">
                <AlertTriangle className="h-4 w-4" />
              </span>
            </div>
            <div>
              <p className="text-[26px] font-bold text-galla-ink leading-tight">
                {kpis.suspendedSalons}
              </p>
              <p className="text-[11px] text-galla-ink-soft mt-0.5">
                {kpis.expiredSuspendedCount} plan expired
              </p>
            </div>
          </div>
        </Link>
      </div>

      {/* Middle Action Queue + Recent Recharges */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-4 sm:gap-5">
        {/* Renewals & Expirations Queue */}
        <div className="lg:col-span-3 bg-white border border-galla-line rounded-[10px] p-4 sm:p-5 flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2">
              <Clock className="h-4 w-4 text-galla-teal" />
              <h2 className="text-[15px] font-bold text-galla-ink">
                Renewals &amp; Expirations Queue
              </h2>
            </div>
            <Link
              href="/salons?filter=near_expiry"
              className="text-[12px] font-semibold text-galla-teal hover:underline inline-flex items-center gap-1"
            >
              All Salons <ArrowRight className="h-3 w-3" />
            </Link>
          </div>

          {data.renewalsQueue.length === 0 ? (
            <div className="rounded-[8px] border border-dashed border-galla-line bg-galla-paper/50 p-6 text-center text-[12.5px] text-galla-ink-soft my-auto">
              All active subscriptions are healthy — no shops expiring within 10 days.
            </div>
          ) : (
            <div className="divide-y divide-galla-line">
              {data.renewalsQueue.map((item) => {
                const isExpired =
                  item.status === "suspended" ||
                  (item.planExpiresAt
                    ? new Date(item.planExpiresAt).getTime() <= Date.now()
                    : false) ||
                  (item.daysLeft !== null && item.daysLeft < 0);
                return (
                  <div
                    key={item._id}
                    className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <Link
                          href={`/salons?open=${item._id}`}
                          className="font-semibold text-[13.5px] text-galla-ink hover:text-galla-teal hover:underline truncate"
                        >
                          {item.name}
                        </Link>
                        {item.tenantCode && (
                          <span className="font-mono text-[11px] bg-galla-paper border border-galla-line px-1.5 py-0.2 rounded text-galla-ink-soft">
                            {item.tenantCode}
                          </span>
                        )}
                        <span
                          className={`text-[10.5px] font-semibold px-2 py-0.5 rounded-full ${
                            isExpired
                              ? "bg-galla-brick-soft text-galla-brick"
                              : "bg-amber-100 text-amber-800"
                          }`}
                        >
                          {isExpired
                            ? "Expired"
                            : item.daysLeft === 0
                              ? `Expires today (${formatShortDate(item.planExpiresAt)})`
                              : `${item.daysLeft}d left (${formatShortDate(item.planExpiresAt)})`}
                        </span>
                      </div>
                      <p className="text-[11.5px] text-galla-ink-soft mt-0.5 truncate">
                        {item.ownerEmail || "No email"} • Plan:{" "}
                        <span>{item.planName || item.planKey}</span>
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => openRechargeFor(item)}
                      className="inline-flex items-center justify-center gap-1 rounded-[6px] bg-galla-teal hover:bg-galla-teal/90 text-white px-3 py-1.5 text-[12px] font-semibold shrink-0 cursor-pointer"
                    >
                      <Zap className="h-3.5 w-3.5" />
                      Recharge
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Recent Recharges & Billing */}
        <div className="lg:col-span-2 bg-white border border-galla-line rounded-[10px] p-4 sm:p-5 flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2">
              <Store className="h-4 w-4 text-galla-teal" />
              <h2 className="text-[15px] font-bold text-galla-ink">
                Recent Billing Events
              </h2>
            </div>
            <Link
              href="/subscriptions"
              className="text-[12px] font-semibold text-galla-teal hover:underline"
            >
              Full Ledger →
            </Link>
          </div>

          {data.recentSubscriptionEvents.length === 0 ? (
            <div className="rounded-[8px] border border-dashed border-galla-line bg-galla-paper/50 p-6 text-center text-[12.5px] text-galla-ink-soft my-auto">
              Recharges, provisions, and add-on events will appear here.
            </div>
          ) : (
            <div className="divide-y divide-galla-line">
              {data.recentSubscriptionEvents.map((ev) => (
                <div
                  key={ev._id}
                  className="py-2.5 flex items-center justify-between gap-2 text-[12.5px]"
                >
                  <div className="min-w-0">
                    <Link
                      href={`/salons?open=${ev.tenantId}`}
                      className="font-semibold text-galla-ink hover:text-galla-teal hover:underline truncate block"
                    >
                      {ev.tenantName}
                    </Link>
                    <p className="text-[11.5px] text-galla-ink-soft capitalize truncate">
                      {ev.action.replace(/_/g, " ")} •{" "}
                      {ev.featureKey || ev.planKey || ev.planType}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    {typeof ev.amountPaid === "number" ? (
                      <p
                        className={`font-mono font-bold ${
                          ev.action === "refunded"
                            ? "text-galla-brick"
                            : "text-galla-sage"
                        }`}
                      >
                        {ev.action === "refunded" ? "-" : "+"}₹
                        {ev.amountPaid.toLocaleString("en-IN")}
                      </p>
                    ) : (
                      <p className="text-[11px] text-galla-ink-soft">—</p>
                    )}
                    <p className="text-[10.5px] text-galla-ink-soft font-mono">
                      {formatEventTime(ev.createdAt)}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Bottom Recharts Analytics Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-5">
        {/* Monthly SaaS Collections */}
        <div className="bg-white border border-galla-line rounded-[10px] p-4 sm:p-5 min-w-0">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-[15px] font-bold text-galla-ink">
                Monthly SaaS Collections
              </h2>
              <p className="text-[12px] text-galla-ink-soft">
                Last 6 months subscription &amp; add-on revenue (₹)
              </p>
            </div>
          </div>

          <div className="h-56 w-full min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={data.monthlyCollectionsChart}
                margin={{ top: 8, right: 8, left: -12, bottom: 0 }}
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  stroke="#EFE5E9"
                  vertical={false}
                />
                <XAxis
                  dataKey="label"
                  tick={{ fill: "#7A666E", fontSize: 11 }}
                  axisLine={{ stroke: "#EFE5E9" }}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fill: "#7A666E", fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  formatter={(value: unknown) => [
                    `₹${Number(value || 0).toLocaleString("en-IN")}`,
                  ]}
                  contentStyle={{
                    borderRadius: 8,
                    borderColor: "#EFE5E9",
                    fontSize: 12,
                  }}
                />
                <Bar
                  dataKey="baseInr"
                  name="Base Plans"
                  stackId="rev"
                  fill="#B83A5D"
                  radius={[4, 4, 0, 0]}
                />
                <Bar
                  dataKey="addonInr"
                  name="Add-Ons"
                  stackId="rev"
                  fill="#107B53"
                  radius={[4, 4, 0, 0]}
                />
                <Bar
                  dataKey="refundInr"
                  name="Refunded"
                  fill="#C23B4E"
                  radius={[4, 4, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Plan Distribution & Add-On Readiness */}
        <div className="bg-white border border-galla-line rounded-[10px] p-4 sm:p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="text-[15px] font-bold text-galla-ink">
                  Plan Tier Distribution
                </h2>
                <p className="text-[12px] text-galla-ink-soft">
                  Breakdown across active, trial &amp; perpetual tiers
                </p>
              </div>
              <Link
                href="/subscriptions?tab=features"
                className="inline-flex items-center gap-1 rounded-[5px] bg-galla-teal-soft px-2.5 py-1 text-[11px] font-semibold text-galla-teal hover:bg-galla-teal/15"
              >
                <Layers className="h-3 w-3" />
                {data.featuresCatalog.length} Feature Toggles
              </Link>
            </div>

            <div className="space-y-3">
              {data.planMixChart.map((tier) => {
                const pct = Math.round((tier.value / maxTierCount) * 100);
                return (
                  <div key={tier.name} className="space-y-1">
                    <div className="flex items-center justify-between text-[12.5px]">
                      <span className="font-medium text-galla-ink">{tier.name}</span>
                      <span className="font-mono font-bold text-galla-ink">
                        {tier.value}
                      </span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-galla-paper overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all"
                        style={{ width: `${pct}%`, backgroundColor: tier.fill }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="mt-5 pt-3 border-t border-galla-line flex items-center justify-between text-[12px] text-galla-ink-soft">
            <span>Configure tiers, pricing &amp; paid feature add-ons</span>
            <Link
              href="/subscriptions"
              className="font-semibold text-galla-teal hover:underline"
            >
              Open Plans Hub →
            </Link>
          </div>
        </div>
      </div>

      {/* Unified Fast Recharge Modal */}
      <RechargeModal
        isOpen={rechargeOpen}
        salon={rechargeTarget}
        salonsList={data.salonsForQuickSelect}
        plansCatalog={data.plansCatalog}
        featuresCatalog={data.featuresCatalog}
        onClose={() => setRechargeOpen(false)}
        onSuccess={(msg) => {
          setToast(msg);
          router.refresh();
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
        onToast={(msg) => setToast(msg)}
      />
    </div>
  );
}
