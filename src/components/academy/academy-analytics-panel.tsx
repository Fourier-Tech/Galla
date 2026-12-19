"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from "recharts";
import {
  TrendingUp,
  IndianRupee,
  Wallet,
  GraduationCap,
  Loader2,
  RefreshCw,
  AlertCircle,
} from "lucide-react";
import { getAcademyAnalyticsAction } from "@/app/academy/actions";
import { formatRupee } from "@/lib/utils";
import type { AcademyAnalyticsSummary } from "@/types/academy";

type RangePreset = "today" | "7d" | "month" | "30d" | "all" | "custom";

const PRESETS: Array<{ id: RangePreset; label: string }> = [
  { id: "today", label: "Today" },
  { id: "7d", label: "7 Days" },
  { id: "month", label: "This Month" },
  { id: "30d", label: "30 Days" },
  { id: "all", label: "All Time" },
  { id: "custom", label: "Custom" },
];

export function AcademyAnalyticsPanel() {
  const [range, setRange] = useState<RangePreset>("month");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [data, setData] = useState<AcademyAnalyticsSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadAnalytics = useCallback(async () => {
    if (range === "custom" && (!startDate || !endDate)) return;
    setLoading(true);
    setError(null);
    const res = await getAcademyAnalyticsAction({
      range,
      startDate: range === "custom" ? startDate : undefined,
      endDate: range === "custom" ? endDate : undefined,
    });
    setLoading(false);
    if (!res.success || !res.analytics) {
      setError(res.error || "Failed to load Academy analytics");
      return;
    }
    setData(res.analytics);
  }, [range, startDate, endDate]);

  useEffect(() => {
    loadAnalytics();
  }, [loadAnalytics]);

  return (
    <div className="space-y-6">
      {/* Header & Date Controls */}
      <div className="flex flex-col gap-4 rounded-2xl border border-galla-line bg-galla-surface p-5 shadow-xs sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-heading text-xl font-bold text-galla-ink">
            Academy P&amp;L &amp; Performance
          </h2>
          <p className="text-xs text-galla-ink-soft">
            Completely isolated from Salon Shop analytics — tracks tuition fees, tutor payouts &amp; academy expenses only.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap gap-1 rounded-xl border border-galla-line bg-galla-paper p-1">
            {PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setRange(p.id)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  range === p.id
                    ? "bg-galla-teal text-white"
                    : "text-galla-ink-soft hover:text-galla-ink"
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={loadAnalytics}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-xl border border-galla-line bg-galla-paper px-3 py-2 text-xs font-semibold text-galla-ink transition hover:border-galla-teal"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>
      </div>

      {range === "custom" && (
        <div className="flex flex-wrap items-end gap-3 rounded-2xl border border-galla-line bg-galla-surface p-4">
          <div>
            <label className="mb-1 block text-xs font-semibold text-galla-ink-soft">
              From Date
            </label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="rounded-xl border border-galla-line bg-galla-paper px-3 py-2 text-sm text-galla-ink outline-none focus:border-galla-teal"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-galla-ink-soft">
              To Date
            </label>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="rounded-xl border border-galla-line bg-galla-paper px-3 py-2 text-sm text-galla-ink outline-none focus:border-galla-teal"
            />
          </div>
          <button
            type="button"
            onClick={loadAnalytics}
            disabled={!startDate || !endDate || loading}
            className="rounded-xl bg-galla-teal px-4 py-2 text-xs font-semibold text-white hover:bg-galla-teal/90 disabled:opacity-50"
          >
            Apply Range
          </button>
        </div>
      )}

      {error && (
        <div className="flex items-center gap-2 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-600">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading && !data ? (
        <div className="flex min-h-[260px] items-center justify-center rounded-2xl border border-galla-line bg-galla-surface">
          <Loader2 className="h-6 w-6 animate-spin text-galla-teal" />
        </div>
      ) : data ? (
        <>
          {/* KPI Strip */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-galla-line bg-galla-surface p-5">
              <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-galla-ink-soft">
                <span>Fees Collected</span>
                <IndianRupee className="h-4 w-4 text-emerald-600" />
              </div>
              <div className="mt-2 font-heading text-2xl font-bold text-galla-ink">
                {formatRupee(data.totalFeesCollected)}
              </div>
              <div className="mt-1 text-xs text-galla-ink-soft">
                {data.enrollmentsCount} enrollment{data.enrollmentsCount === 1 ? "" : "s"} in range
              </div>
            </div>

            <div className="rounded-2xl border border-galla-line bg-galla-surface p-5">
              <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-galla-ink-soft">
                <span>Academy Expenses</span>
                <Wallet className="h-4 w-4 text-red-600" />
              </div>
              <div className="mt-2 font-heading text-2xl font-bold text-galla-ink">
                {formatRupee(data.totalExpenses)}
              </div>
              <div className="mt-1 text-xs text-galla-ink-soft">
                Tutor payouts, stock &amp; overheads
              </div>
            </div>

            <div className="rounded-2xl border border-galla-line bg-galla-surface p-5">
              <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-galla-ink-soft">
                <span>Net Profit</span>
                <TrendingUp className="h-4 w-4 text-galla-teal" />
              </div>
              <div
                className={`mt-2 font-heading text-2xl font-bold ${
                  data.netProfit >= 0 ? "text-emerald-600" : "text-red-600"
                }`}
              >
                {formatRupee(data.netProfit)}
              </div>
              <div className="mt-1 text-xs text-galla-ink-soft">
                Margin: {data.marginPercent}%
              </div>
            </div>

            <div className="rounded-2xl border border-galla-line bg-galla-surface p-5">
              <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-galla-ink-soft">
                <span>Pending Tuition Dues</span>
                <GraduationCap className="h-4 w-4 text-amber-600" />
              </div>
              <div className="mt-2 font-heading text-2xl font-bold text-galla-ink">
                {formatRupee(data.pendingFeesTotal)}
              </div>
              <div className="mt-1 text-xs text-galla-ink-soft">
                Across {data.activeStudentsCount} active student{data.activeStudentsCount === 1 ? "" : "s"}
              </div>
            </div>
          </div>

          {/* 6-Month Cashflow Chart */}
          <div className="rounded-2xl border border-galla-line bg-galla-surface p-5">
            <h3 className="font-heading text-base font-bold text-galla-ink">
              Monthly Revenue vs Expenses (Last 6 Months)
            </h3>
            <p className="mb-4 text-xs text-galla-ink-soft">
              Cashflow trend based on fee installments collected &amp; academy expenses recorded.
            </p>
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={data.monthlyTrend}
                  margin={{ top: 10, right: 12, left: 0, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(120,120,120,0.15)" />
                  <XAxis dataKey="label" tick={{ fontSize: 12 }} />
                  <YAxis
                    tick={{ fontSize: 11 }}
                    tickFormatter={(v) => `₹${Math.round(Number(v) / 1000)}k`}
                  />
                  <Tooltip
                    formatter={(value) => formatRupee(Number(value ?? 0))}
                    contentStyle={{
                      borderRadius: "12px",
                      border: "1px solid rgba(15,76,92,0.15)",
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: "12px" }} />
                  <Bar
                    dataKey="revenue"
                    name="Fees Collected"
                    fill="#0f4c5c"
                    radius={[6, 6, 0, 0]}
                  />
                  <Bar
                    dataKey="expenses"
                    name="Expenses"
                    fill="#9e2a2b"
                    radius={[6, 6, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Breakdown Grid */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {/* Course Breakdown */}
            <div className="rounded-2xl border border-galla-line bg-galla-surface p-5">
              <h3 className="mb-3 font-heading text-base font-bold text-galla-ink">
                Course Revenue Breakdown
              </h3>
              {data.courseBreakdown.length === 0 ? (
                <p className="py-6 text-center text-xs text-galla-ink-soft">
                  No course enrollments recorded in this range.
                </p>
              ) : (
                <div className="divide-y divide-galla-line">
                  {data.courseBreakdown.map((c) => (
                    <div
                      key={c.courseId}
                      className="flex items-center justify-between py-2.5 text-sm"
                    >
                      <div>
                        <div className="font-semibold text-galla-ink">
                          {c.courseName}
                        </div>
                        <div className="text-xs text-galla-ink-soft">
                          {c.enrollmentsCount} student{c.enrollmentsCount === 1 ? "" : "s"}
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="font-bold text-emerald-600">
                          {formatRupee(c.collectedInr)}
                        </div>
                        {c.pendingInr > 0 && (
                          <div className="text-xs text-red-600">
                            Due: {formatRupee(c.pendingInr)}
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Expense Categories & Tutor Payouts */}
            <div className="space-y-6">
              <div className="rounded-2xl border border-galla-line bg-galla-surface p-5">
                <h3 className="mb-3 font-heading text-base font-bold text-galla-ink">
                  Expense Categories
                </h3>
                {data.expensesByCategory.length === 0 ? (
                  <p className="py-4 text-center text-xs text-galla-ink-soft">
                    No expenses recorded in this range.
                  </p>
                ) : (
                  <div className="divide-y divide-galla-line">
                    {data.expensesByCategory.map((item) => (
                      <div
                        key={item.category}
                        className="flex items-center justify-between py-2 text-sm"
                      >
                        <div>
                          <span className="font-medium text-galla-ink">
                            {item.category}
                          </span>
                          <span className="ml-2 text-xs text-galla-ink-soft">
                            ({item.count})
                          </span>
                        </div>
                        <span className="font-bold text-red-600">
                          {formatRupee(item.amount)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="rounded-2xl border border-galla-line bg-galla-surface p-5">
                <h3 className="mb-3 font-heading text-base font-bold text-galla-ink">
                  Tutor Payouts &amp; Active Batches
                </h3>
                {data.tutorBreakdown.length === 0 ? (
                  <p className="py-4 text-center text-xs text-galla-ink-soft">
                    No tutor activity recorded.
                  </p>
                ) : (
                  <div className="divide-y divide-galla-line">
                    {data.tutorBreakdown.map((t) => (
                      <div
                        key={t.tutorId}
                        className="flex items-center justify-between py-2 text-sm"
                      >
                        <div>
                          <div className="font-medium text-galla-ink">
                            {t.tutorName}
                          </div>
                          <div className="text-xs text-galla-ink-soft">
                            {t.batchesCount} batch{t.batchesCount === 1 ? "" : "es"}
                          </div>
                        </div>
                        <span className="font-bold text-galla-ink">
                          {formatRupee(t.payoutsInr)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}
