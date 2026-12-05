"use client";

import React, { useState, useEffect, useCallback, useRef } from "react";
import { AnalyticsRangePreset, MainAnalyticsData } from "@/types/analytics";
import { getLocalDateString, handleUnauthorizedResponse } from "@/lib/utils";
import { DashboardOrder, DashboardExpense, DashboardProduct } from "@/types/dashboard";
import { AnalyticsHeader } from "@/components/dashboard/analytics/analytics-header";
import { ExecutiveMetricsGrid } from "@/components/dashboard/analytics/executive-metrics-grid";
import { CashflowTrendsCard } from "@/components/dashboard/analytics/cashflow-trends-card";
import { RevenueMixCard } from "@/components/dashboard/analytics/revenue-mix-card";
import { TenderSplitCard } from "@/components/dashboard/analytics/tender-split-card";
import { InternalConsumptionCard } from "@/components/dashboard/analytics/internal-consumption-card";
import { PerformanceAnalyticsSection } from "@/components/dashboard/analytics/performance-analytics-section";
import { ParlourHeatmapCard } from "@/components/dashboard/analytics/parlour-heatmap-card";
import {
  ClientRetentionCard,
  TopSalonClientsCard,
} from "@/components/dashboard/analytics/client-retention-card";
import { PartialProductsAnalyticsCard } from "@/components/dashboard/analytics/partial-products-analytics-card";
import { AlertCircle, RefreshCw } from "lucide-react";

interface AnalyticsTabProps {
  orders?: DashboardOrder[];
  expenses?: DashboardExpense[];
  products?: DashboardProduct[];
  pendingAmount?: number;
}

export function AnalyticsTab({
  orders = [],
  expenses = [],
  products = [],
  pendingAmount = 0,
}: AnalyticsTabProps) {
  // Main Global Filter State (Controls Top Executive/Procurement metrics, Cashflow, Revenue Mix, Tender Split, Internal Consumption, and Retention)
  const [range, setRange] = useState<AnalyticsRangePreset>("today");
  const [customStart, setCustomStart] = useState<string>("");
  const [customEnd, setCustomEnd] = useState<string>("");
  const [selectedYear, setSelectedYear] = useState<number>(() => new Date().getFullYear());
  const [selectedMonth, setSelectedMonth] = useState<number>(() => new Date().getMonth() + 1);
  const [data, setData] = useState<MainAnalyticsData | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const abortControllerRef = useRef<AbortController | null>(null);
  const dataMutationSignature = `${orders.length}:${orders.reduce((s, o) => s + (o.paid || 0) + (o.amount || 0), 0)}:${expenses.length}:${expenses.reduce((s, e) => s + (e.amount || 0), 0)}:${pendingAmount}`;
  const prevSignatureRef = useRef<string>(dataMutationSignature);

  const fetchMainAnalytics = useCallback(async () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setIsLoading(true);
    setError(null);

    try {
      const params = new URLSearchParams({
        section: "main",
        range,
      });
      if (range === "custom" && customStart && customEnd) {
        params.set("startDate", customStart);
        params.set("endDate", customEnd);
        params.set("customStart", customStart);
        params.set("customEnd", customEnd);
      } else if (range === "select_month") {
        params.set("year", String(selectedYear));
        params.set("month", String(selectedMonth));
      } else if (range === "yearly") {
        params.set("year", String(selectedYear));
      }

      const res = await fetch(`/api/analytics?${params.toString()}`, {
        signal: controller.signal,
      });

      if (await handleUnauthorizedResponse(res)) {
        return;
      }

      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.error || `HTTP ${res.status}: Failed to fetch analytics`);
      }

      const json = await res.json();
      if (json.success && json.data) {
        setData(json.data);
      } else {
        throw new Error(json.error || "Malformed analytics payload");
      }
    } catch (err: any) {
      if (err.name === "AbortError") return;
      console.error("[AnalyticsTab Fetch Error]:", err);
      setError(err.message || "Failed to load analytics");
    } finally {
      if (abortControllerRef.current === controller) {
        setIsLoading(false);
      }
    }
  }, [range, customStart, customEnd, selectedYear, selectedMonth]);

  useEffect(() => {
    fetchMainAnalytics();
    return () => {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
    };
  }, [fetchMainAnalytics]);

  useEffect(() => {
    if (prevSignatureRef.current !== dataMutationSignature) {
      prevSignatureRef.current = dataMutationSignature;
      fetchMainAnalytics();
    }
  }, [dataMutationSignature, fetchMainAnalytics]);

  const rangeLabels: Record<AnalyticsRangePreset, string> = {
    today: "Today",
    "7d": "Last 7 Days",
    this_month: "This Month",
    "30d": "Last 30 Days",
    select_month: "Select Month",
    yearly: "Yearly",
    custom: "Custom Range",
  };

  const getActiveRangeLabel = () => {
    if (range === "select_month") {
      return new Date(selectedYear, selectedMonth - 1, 1).toLocaleDateString("en-IN", {
        month: "long",
        year: "numeric",
      });
    }
    if (range === "yearly") {
      return `Year ${selectedYear}`;
    }
    if (range === "custom" && customStart && customEnd) {
      const [sY, sM, sD] = customStart.split("-").map(Number);
      const [eY, eM, eD] = customEnd.split("-").map(Number);
      const sDate = new Date(sY, sM - 1, sD);
      const eDate = new Date(eY, eM - 1, eD);
      if (customStart === customEnd) {
        return sDate.toLocaleDateString("en-IN", {
          day: "numeric",
          month: "short",
          year: "numeric",
        });
      }
      const sStr = sDate.toLocaleDateString("en-IN", {
        day: "numeric",
        month: "short",
      });
      const eStr = eDate.toLocaleDateString("en-IN", {
        day: "numeric",
        month: "short",
        year: "numeric",
      });
      return `${sStr} – ${eStr}`;
    }
    return rangeLabels[range] || "Custom Range";
  };

  const activeRangeLabel = getActiveRangeLabel();

  return (
    <div className="space-y-6 w-full pb-12">
      {/* Group 1: Main Filter & Controlled Sections (Images 1, 2, 3, 4) */}
      <div className="bg-galla-surface/40 border border-galla-line rounded-[8px] p-4 sm:p-5 space-y-6">
        <AnalyticsHeader
          range={range}
          rangeLabel={activeRangeLabel}
          onRangeChange={(newRange) => {
            setRange(newRange);
            if (newRange === "custom") {
              const today = new Date();
              const todayStr = getLocalDateString(today);
              const min60Str = getLocalDateString(new Date(today.getTime() - 59 * 24 * 60 * 60 * 1000));
              if (!customStart || !customEnd) {
                const thirtyDaysAgo = new Date(today.getTime() - 29 * 24 * 60 * 60 * 1000);
                setCustomStart(getLocalDateString(thirtyDaysAgo));
                setCustomEnd(todayStr);
              } else {
                if (customStart < min60Str) setCustomStart(min60Str);
                if (customEnd > todayStr) setCustomEnd(todayStr);
              }
            }
          }}
          customStartDate={customStart}
          customEndDate={customEnd}
          onCustomDateChange={(start, end) => {
            setCustomStart(start);
            setCustomEnd(end);
          }}
          selectedMonth={selectedMonth}
          selectedYear={selectedYear}
          onMonthYearChange={(month, year) => {
            setSelectedMonth(month);
            setSelectedYear(year);
          }}
          earliestYear={data?.earliestYear}
          onRefresh={fetchMainAnalytics}
          isLoading={isLoading}
        />

        {/* Error Banner */}
        {error && (
          <div className="p-4 rounded-[5px] bg-red-50 border border-red-200 text-red-900 flex items-center justify-between">
            <div className="flex items-center gap-2.5 font-sans text-[13px]">
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
              <span>{error}</span>
            </div>
            <button
              type="button"
              onClick={fetchMainAnalytics}
              className="flex items-center gap-1.5 px-3 py-1 rounded-[4px] bg-white border border-red-200 text-red-800 text-[12px] font-sans font-medium hover:bg-red-100 transition-colors"
            >
              <RefreshCw className="w-3 h-3" />
              Retry
            </button>
          </div>
        )}

        {/* Loading Skeleton (Initial Load & Filter Switch) */}
        {isLoading && (
          <div className="space-y-6 animate-pulse" aria-hidden="true">
            <div className="space-y-3">
              <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-px bg-galla-line border border-galla-line rounded-[5px] overflow-hidden">
                {[...Array(6)].map((_, i) => (
                  <div key={i} className="h-24 bg-galla-surface p-4 space-y-2">
                    <div className="h-3 w-20 bg-galla-line/65 rounded" />
                    <div className="h-6 w-24 bg-galla-line/65 rounded" />
                    <div className="h-2.5 w-16 bg-galla-line/50 rounded" />
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                {[...Array(4)].map((_, i) => (
                  <div key={i} className="h-20 bg-galla-surface border border-galla-line rounded-[5px] p-3.5 space-y-2">
                    <div className="h-3 w-24 bg-galla-line/65 rounded" />
                    <div className="h-5 w-20 bg-galla-line/65 rounded" />
                  </div>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-[1.618fr_1fr] gap-[21px]">
              <div className="h-72 bg-galla-surface border border-galla-line rounded-[5px] p-5 flex flex-col justify-between">
                <div className="space-y-2">
                  <div className="h-4 w-48 bg-galla-line/65 rounded" />
                  <div className="h-3 w-64 bg-galla-line/50 rounded" />
                </div>
                <div className="flex items-end gap-3 h-40 pt-4">
                  {[45, 70, 55, 85, 40, 65, 90, 50].map((h, i) => (
                    <div key={i} className="flex-1 bg-galla-line/55 rounded-t" style={{ height: `${h}%` }} />
                  ))}
                </div>
              </div>
              <div className="h-72 bg-galla-surface border border-galla-line rounded-[5px] p-5 space-y-4">
                <div className="h-4 w-40 bg-galla-line/65 rounded" />
                <div className="h-3 w-full bg-galla-line/55 rounded-full" />
                <div className="space-y-3 pt-2">
                  {[...Array(3)].map((_, i) => (
                    <div key={i} className="flex justify-between">
                      <div className="h-4 w-32 bg-galla-line/65 rounded" />
                      <div className="h-4 w-16 bg-galla-line/65 rounded" />
                    </div>
                  ))}
                </div>
              </div>
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-[21px]">
              <div className="h-56 bg-galla-surface border border-galla-line rounded-[5px] p-5 space-y-3">
                <div className="h-4 w-44 bg-galla-line/65 rounded" />
                {[...Array(3)].map((_, i) => (
                  <div key={i} className="space-y-1.5 pt-1">
                    <div className="h-3.5 w-full bg-galla-line/55 rounded" />
                    <div className="h-1.5 w-full bg-galla-line/45 rounded-full" />
                  </div>
                ))}
              </div>
              <div className="h-56 bg-galla-surface border border-galla-line rounded-[5px] p-5 space-y-4">
                <div className="h-4 w-48 bg-galla-line/65 rounded" />
                <div className="grid grid-cols-2 gap-3">
                  <div className="h-20 bg-galla-paper border border-galla-line rounded-[5px]" />
                  <div className="h-20 bg-galla-paper border border-galla-line rounded-[5px]" />
                </div>
                <div className="h-2 w-full bg-galla-line/55 rounded-full" />
              </div>
            </div>
            <div className="h-20 bg-galla-surface border border-galla-line rounded-[5px] p-4 flex items-center justify-between">
              <div className="space-y-2">
                <div className="h-4 w-48 bg-galla-line/65 rounded" />
                <div className="h-3 w-72 bg-galla-line/50 rounded" />
              </div>
              <div className="h-6 w-20 bg-galla-line/65 rounded" />
            </div>
          </div>
        )}

        {/* Main Filter Controlled Content */}
        {!isLoading && data && (
          <div className="space-y-6">
            {/* Section 1: Top Summary Numbers (Operating Metrics + Procurement Cash Flow & Dealer Balances) */}
            <section>
              <ExecutiveMetricsGrid
                metrics={data.executive}
                procurement={data.procurement}
                rangeLabel={activeRangeLabel}
              />
            </section>

            {/* Section 2: Cashflow Trends & Revenue Mix */}
            <section className="grid grid-cols-1 lg:grid-cols-[1.618fr_1fr] gap-[21px]">
              <CashflowTrendsCard
                timeline={data.cashflow.timeline}
                rangeLabel={activeRangeLabel}
              />
              <RevenueMixCard mix={data.cashflow.revenueMix} />
            </section>

            {/* Section 3: Tender & Payment Mode Split + Client Retention Side-by-Side */}
            <section className={data.clients ? "grid grid-cols-1 lg:grid-cols-2 gap-[21px]" : ""}>
              <TenderSplitCard split={data.cashflow.tenderSplit} />
              {data.clients && (
                <ClientRetentionCard retention={data.clients.retention} />
              )}
            </section>

            {/* Section 4: Internal Salon Consumption Cost (with Drill-Down Modal) */}
            <section>
              <InternalConsumptionCard
                internalConsumption={data.internalConsumption}
                range={range}
                rangeLabel={activeRangeLabel}
                customStart={customStart}
                customEnd={customEnd}
                selectedMonth={selectedMonth}
                selectedYear={selectedYear}
              />
            </section>
          </div>
        )}
      </div>

      {/* Group 2: Monthly/Yearly Filter & Products/Services Performance (Images 6, 7) */}
      <section>
        <PerformanceAnalyticsSection />
      </section>

      {/* Group 3: Fixed-Scope & Lifetime Analytics (Not tied to the date filters above) */}
      <section>
        <ParlourHeatmapCard />
      </section>

      <section className="space-y-6">
        <PartialProductsAnalyticsCard products={products} />
        {data?.clients && (
          <TopSalonClientsCard vipClients={data.clients.vipClients} />
        )}
      </section>
    </div>
  );
}
