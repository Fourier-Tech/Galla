"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Activity,
  TrendingUp,
  IndianRupee,
  Clock,
  ArrowRight,
  Zap,
  ReceiptIndianRupee,
  Store,
  GraduationCap,
  Layers,
  X,
} from "lucide-react";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
} from "recharts";
import { formatWorkspaceScopeLabel } from "@/lib/features/feature-compatibility";
import { useUiLayer } from "@/lib/ui/layer-stack";

interface HqDashboardData {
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
    slug?: string;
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
    enabledModules?: { shop: boolean; academy: boolean };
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
  workspaceMixCounts: {
    shop: number;
    academy: number;
    both: number;
  };
  recentSubscriptionEvents: Array<{
    _id: string;
    tenantId: string;
    tenantSlug?: string;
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
  salonsForQuickSelect: Array<{
    _id: string;
    slug?: string;
    name: string;
    tenantCode: string;
    status: string;
    enabledModules?: { shop: boolean; academy: boolean };
  }>;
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
  const [renewPickerOpen, setRenewPickerOpen] = useState(false);
  const [selectedClientId, setSelectedClientId] = useState<string>(
    data.salonsForQuickSelect[0]?._id || "",
  );

  useUiLayer(renewPickerOpen, () => setRenewPickerOpen(false));

  const { kpis, workspaceMixCounts } = data;
  const attentionTotal = kpis.nearExpiryCount + kpis.expiredSuspendedCount;
  const totalMix = Math.max(
    1,
    workspaceMixCounts.shop + workspaceMixCounts.academy + workspaceMixCounts.both,
  );

  const workspaceRows = useMemo(
    () => [
      {
        label: "Salon Shop Only",
        count: workspaceMixCounts.shop,
        color: "#B83A5D",
        icon: Store,
      },
      {
        label: "Galla Academy Only",
        count: workspaceMixCounts.academy,
        color: "#0F766E",
        icon: GraduationCap,
      },
      {
        label: "Shop + Academy Suite",
        count: workspaceMixCounts.both,
        color: "#B86A28",
        icon: Layers,
      },
    ],
    [workspaceMixCounts],
  );

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-[22px] sm:text-[24px] font-bold text-galla-ink tracking-tight">
            Overview
          </h1>
          <p className="text-[13px] text-galla-ink-soft mt-0.5">
            {kpis.totalSalons} client{kpis.totalSalons === 1 ? "" : "s"} on Galla ·{" "}
            {kpis.activePaidAddonsCount} active paid add-on
            {kpis.activePaidAddonsCount === 1 ? "" : "s"}
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            if (!selectedClientId && data.salonsForQuickSelect[0]) {
              setSelectedClientId(data.salonsForQuickSelect[0]._id);
            }
            setRenewPickerOpen(true);
          }}
          disabled={data.salonsForQuickSelect.length === 0}
          className="inline-flex items-center gap-1.5 rounded-[6px] border border-galla-line bg-white hover:bg-galla-paper text-galla-ink px-3.5 py-2 text-[12.5px] font-semibold transition-colors cursor-pointer disabled:opacity-50 self-start sm:self-auto"
        >
          <Zap className="h-3.5 w-3.5 text-galla-teal" />
          <span>Renew a Client</span>
        </button>
      </div>

      {/* 4-Card Health Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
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
                of {kpis.totalSalons} total accounts
              </p>
            </div>
          </div>
        </Link>

        <Link href="/salons?filter=trial" className="block">
          <div className="bg-white border border-galla-line hover:border-galla-teal/40 rounded-[10px] p-4 sm:p-5 h-full flex flex-col justify-between gap-2 transition-colors">
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-medium text-galla-ink-soft">
                On Free Trial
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
                Evaluation accounts
              </p>
            </div>
          </div>
        </Link>

        <Link href="/subscriptions" className="block">
          <div className="bg-white border border-galla-line hover:border-galla-teal/40 rounded-[10px] p-4 sm:p-5 h-full flex flex-col justify-between gap-2 transition-colors">
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-medium text-galla-ink-soft">
                Revenue (This Month)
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
          <div
            className={`bg-white border rounded-[10px] p-4 sm:p-5 h-full flex flex-col justify-between gap-2 transition-colors ${
              attentionTotal > 0
                ? "border-amber-300 hover:border-amber-400"
                : "border-galla-line hover:border-galla-teal/40"
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-medium text-galla-ink-soft">
                Needs Renewal
              </span>
              <span
                className={`h-8 w-8 rounded-[6px] flex items-center justify-center ${
                  attentionTotal > 0
                    ? "bg-amber-100 text-amber-800"
                    : "bg-galla-paper text-galla-ink-soft"
                }`}
              >
                <Clock className="h-4 w-4" />
              </span>
            </div>
            <div>
              <p className="text-[26px] font-bold text-galla-ink leading-tight">
                {attentionTotal}
              </p>
              <p className="text-[11px] text-galla-ink-soft mt-0.5">
                {kpis.nearExpiryCount} expiring ≤10d · {kpis.expiredSuspendedCount} expired
              </p>
            </div>
          </div>
        </Link>
      </div>

      {/* Middle Action Queue + Recent Payments */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-4 sm:gap-5">
        <div className="lg:col-span-3 bg-white border border-galla-line rounded-[10px] p-4 sm:p-5 flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2">
              <Clock className="h-4 w-4 text-galla-teal" />
              <h2 className="text-[15px] font-bold text-galla-ink">
                Renewals &amp; Expirations
              </h2>
            </div>
            <Link
              href="/salons?filter=near_expiry"
              className="text-[12px] font-semibold text-galla-teal hover:underline inline-flex items-center gap-1"
            >
              Attention List <ArrowRight className="h-3 w-3" />
            </Link>
          </div>

          {data.renewalsQueue.length === 0 ? (
            <div className="rounded-[8px] border border-dashed border-galla-line bg-galla-paper/50 p-8 text-center text-[12.5px] text-galla-ink-soft my-auto">
              All active subscriptions are healthy — no accounts expiring in the next 10 days.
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
                          href={`/salons/${item.slug || item._id}`}
                          className="font-semibold text-[13.5px] text-galla-ink hover:text-galla-teal hover:underline truncate"
                        >
                          {item.name}
                        </Link>
                        <span className="text-[10.5px] font-medium px-1.5 py-0.2 rounded bg-galla-paper border border-galla-line text-galla-ink-soft">
                          {formatWorkspaceScopeLabel(item.enabledModules)}
                        </span>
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
                        {item.ownerEmail || "No email"} · {item.planName || item.planKey}
                      </p>
                    </div>

                    <Link
                      href={`/salons/${item.slug || item._id}/renew`}
                      className="inline-flex items-center justify-center gap-1 rounded-[6px] bg-galla-teal hover:bg-galla-teal/90 text-white px-3 py-1.5 text-[12px] font-semibold shrink-0"
                    >
                      <Zap className="h-3.5 w-3.5" />
                      Renew
                    </Link>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="lg:col-span-2 bg-white border border-galla-line rounded-[10px] p-4 sm:p-5 flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2">
              <ReceiptIndianRupee className="h-4 w-4 text-galla-teal" />
              <h2 className="text-[15px] font-bold text-galla-ink">
                Recent Payments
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
            <div className="rounded-[8px] border border-dashed border-galla-line bg-galla-paper/50 p-8 text-center text-[12.5px] text-galla-ink-soft my-auto">
              Provisions, renewals, and add-on payments appear here.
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
                      href={`/salons/${ev.tenantSlug || ev.tenantId}?tab=billing`}
                      className="font-semibold text-galla-ink hover:text-galla-teal hover:underline truncate block"
                    >
                      {ev.tenantName}
                    </Link>
                    <p className="text-[11.5px] text-galla-ink-soft capitalize truncate">
                      {ev.action.replace(/_/g, " ")}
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

      {/* Bottom Analytics Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-5">
        <div className="bg-white border border-galla-line rounded-[10px] p-4 sm:p-5 min-w-0">
          <div className="mb-4">
            <h2 className="text-[15px] font-bold text-galla-ink">
              Monthly Collections
            </h2>
            <p className="text-[12px] text-galla-ink-soft">
              Last 6 months plan &amp; add-on revenue (₹)
            </p>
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

        <div className="bg-white border border-galla-line rounded-[10px] p-4 sm:p-5 flex flex-col justify-between">
          <div>
            <div className="mb-4">
              <h2 className="text-[15px] font-bold text-galla-ink">
                Clients by Workspace
              </h2>
              <p className="text-[12px] text-galla-ink-soft">
                Distribution across Salon Shop, Academy Only &amp; Combined Suite
              </p>
            </div>

            <div className="space-y-4">
              {workspaceRows.map((row) => {
                const Icon = row.icon;
                const pct = Math.round((row.count / totalMix) * 100);
                return (
                  <div key={row.label} className="space-y-1.5">
                    <div className="flex items-center justify-between text-[12.5px]">
                      <span className="inline-flex items-center gap-2 font-medium text-galla-ink">
                        <Icon className="h-3.5 w-3.5 text-galla-ink-soft" />
                        {row.label}
                      </span>
                      <span className="font-mono font-bold text-galla-ink">
                        {row.count}{" "}
                        <span className="text-[11px] font-normal text-galla-ink-soft">
                          ({pct}%)
                        </span>
                      </span>
                    </div>
                    <div className="h-2.5 w-full rounded-full bg-galla-paper overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all"
                        style={{ width: `${pct}%`, backgroundColor: row.color }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="mt-5 pt-3 border-t border-galla-line flex items-center justify-between text-[12px] text-galla-ink-soft">
            <span>Manage pricing tiers and add-ons</span>
            <Link
              href="/subscriptions?tab=plans"
              className="font-semibold text-galla-teal hover:underline"
            >
              Plans &amp; Add-Ons →
            </Link>
          </div>
        </div>
      </div>

      {/* Tiny 1-step Client Picker for Overview "Renew a Client" */}
      {renewPickerOpen && (
        <div
          onClick={() => setRenewPickerOpen(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-galla-ink/40 p-4 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-[10px] border border-galla-line bg-white p-5 shadow-xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-[16px] font-bold text-galla-ink">
                Choose Client to Renew
              </h3>
              <button
                type="button"
                onClick={() => setRenewPickerOpen(false)}
                className="rounded p-1 text-galla-ink-soft hover:bg-galla-paper cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <select
              value={selectedClientId}
              onChange={(e) => setSelectedClientId(e.target.value)}
              className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-3 py-2 text-[13px] font-medium text-galla-ink focus:border-galla-teal focus:outline-none"
            >
              {data.salonsForQuickSelect.map((s) => (
                <option key={s._id} value={s._id}>
                  {s.name}
                  {s.tenantCode ? ` (${s.tenantCode})` : ""} —{" "}
                  {formatWorkspaceScopeLabel(s.enabledModules)}
                </option>
              ))}
            </select>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRenewPickerOpen(false)}
                className="rounded-[6px] border border-galla-line px-3.5 py-2 text-[12.5px] font-medium text-galla-ink-soft hover:bg-galla-paper cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!selectedClientId}
                onClick={() => {
                  const chosen = data.salonsForQuickSelect.find(
                    (s) => s._id === selectedClientId,
                  );
                  setRenewPickerOpen(false);
                  router.push(`/salons/${chosen?.slug || selectedClientId}/renew`);
                }}
                className="inline-flex items-center gap-1.5 rounded-[6px] bg-galla-teal px-4 py-2 text-[12.5px] font-semibold text-white hover:bg-galla-teal/90 cursor-pointer disabled:opacity-50"
              >
                <span>Continue</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
