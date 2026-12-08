"use client";

import React, { useState, useEffect, useCallback, useRef } from "react";
import {
  MonthlyRangePreset,
  PerformanceAnalyticsData,
} from "@/types/analytics";
import { ServiceIntelligenceCard } from "./service-intelligence-card";
import { InventoryIntelligenceCard } from "./inventory-intelligence-card";
import { RangePresetDropdown, RangePresetOption } from "./analytics-header";
import { handleUnauthorizedResponse } from "@/lib/utils";
import {
  Sparkles,
  Loader2,
  AlertCircle,
  RefreshCw,
} from "lucide-react";

const PERFORMANCE_PRESETS: RangePresetOption<MonthlyRangePreset>[] = [
  { key: "this_month", label: "This Month" },
  { key: "30d", label: "Last 30 Days" },
  { key: "custom_month", label: "Select Month" },
  { key: "yearly", label: "Yearly" },
  { key: "all_time", label: "All Time" },
];

export function PerformanceAnalyticsSection() {
  const now = new Date();
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth() + 1; // 1-12

  const [monthlyRange, setMonthlyRange] = useState<MonthlyRangePreset>("this_month");
  const [selectedYear, setSelectedYear] = useState<number>(currentYear);
  const [selectedMonth, setSelectedMonth] = useState<number>(currentMonth);

  const [data, setData] = useState<PerformanceAnalyticsData | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const abortControllerRef = useRef<AbortController | null>(null);

  const fetchPerformance = useCallback(async () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setIsLoading(true);
    setError(null);

    try {
      const params = new URLSearchParams({
        section: "performance",
        monthlyRange,
      });

      if (monthlyRange === "custom_month") {
        params.set("year", String(selectedYear));
        params.set("month", String(selectedMonth));
      } else if (monthlyRange === "yearly") {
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
        throw new Error(errJson.error || `HTTP ${res.status}: Failed to fetch performance`);
      }

      const json = await res.json();
      if (json.success && json.data) {
        setData(json.data);
      } else {
        throw new Error(json.error || "Malformed performance data");
      }
    } catch (err: any) {
      if (err.name === "AbortError") return;
      console.error("[PerformanceAnalytics] Fetch error:", err);
      setError(err.message || "Failed to load performance metrics");
    } finally {
      if (abortControllerRef.current === controller) {
        setIsLoading(false);
      }
    }
  }, [monthlyRange, selectedYear, selectedMonth]);

  useEffect(() => {
    fetchPerformance();
    return () => {
      if (abortControllerRef.current) abortControllerRef.current.abort();
    };
  }, [fetchPerformance]);

  const months = [
    { value: 1, name: "January" },
    { value: 2, name: "February" },
    { value: 3, name: "March" },
    { value: 4, name: "April" },
    { value: 5, name: "May" },
    { value: 6, name: "June" },
    { value: 7, name: "July" },
    { value: 8, name: "August" },
    { value: 9, name: "September" },
    { value: 10, name: "October" },
    { value: 11, name: "November" },
    { value: 12, name: "December" },
  ];

  const availableYears = [currentYear, currentYear - 1, currentYear - 2];

  return (
    <div className="bg-galla-surface/40 border border-galla-line rounded-[8px] p-4 sm:p-5 space-y-5">
      {/* Section Header & Monthly Controls Bar */}
      <div className="pb-4 border-b border-galla-line flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-galla-teal" />
            <h3 className="text-[16px] font-bold text-galla-ink">
              Products &amp; Services Performance
            </h3>
            {data?.label && (
              <span className="font-sans text-[11px] font-semibold text-galla-teal bg-galla-teal-soft/40 px-2 py-0.5 rounded-[3px] border border-galla-teal/20">
                {data.label}
              </span>
            )}
          </div>
          <p className="font-sans text-[12.5px] text-galla-ink-soft mt-0.5">
            Top performing services, retail sellers &amp; slow-moving stock for this filter
          </p>
        </div>

        {/* Filter Controls */}
        <div className="flex flex-wrap items-center gap-2">
          <RangePresetDropdown
            value={monthlyRange}
            options={PERFORMANCE_PRESETS}
            onChange={setMonthlyRange}
          />

          {/* Month & Year Selectors for custom_month */}
          {monthlyRange === "custom_month" && (
            <div className="flex items-center gap-1.5 animate-in fade-in duration-100">
              <select
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(Number(e.target.value))}
                className="text-[12px] font-sans bg-galla-surface border border-galla-line rounded-[4px] px-2 py-1 text-galla-ink focus:outline-none focus:border-galla-teal"
              >
                {months.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.name}
                  </option>
                ))}
              </select>
              <select
                value={selectedYear}
                onChange={(e) => setSelectedYear(Number(e.target.value))}
                className="text-[12px] font-sans bg-galla-surface border border-galla-line rounded-[4px] px-2 py-1 text-galla-ink focus:outline-none focus:border-galla-teal"
              >
                {availableYears.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Year selector for yearly */}
          {monthlyRange === "yearly" && (
            <div className="flex items-center gap-1.5 animate-in fade-in duration-100">
              <select
                value={selectedYear}
                onChange={(e) => setSelectedYear(Number(e.target.value))}
                className="text-[12px] font-sans bg-galla-surface border border-galla-line rounded-[4px] px-2 py-1 text-galla-ink focus:outline-none focus:border-galla-teal"
              >
                {availableYears.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Inline Loading / Refresh indicator */}
          {isLoading && (
            <Loader2 className="w-3.5 h-3.5 animate-spin text-galla-teal ml-1" />
          )}
        </div>
      </div>

      {/* Error View */}
      {error && !isLoading && (
        <div className="p-4 rounded-[5px] bg-red-50 border border-red-200 text-red-900 flex items-center justify-between text-[12.5px] font-sans">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={fetchPerformance}
            className="flex items-center gap-1 px-2.5 py-1 rounded-[4px] bg-white border border-red-200 text-red-800 text-[11.5px] hover:bg-red-50"
          >
            <RefreshCw className="w-3 h-3" /> Retry
          </button>
        </div>
      )}

      {/* Loading Skeleton (Initial Load & Filter Switch) */}
      {isLoading && (
        <div className="space-y-6 animate-pulse" aria-hidden="true">
          <div className="bg-galla-surface border border-galla-line rounded-[5px] p-[21px] space-y-4">
            <div className="h-4 w-48 bg-galla-line/65 rounded" />
            <div className="h-3 w-64 bg-galla-line/50 rounded" />
            <div className="space-y-2.5 pt-2">
              {[...Array(5)].map((_, i) => (
                <div key={i} className="h-12 bg-galla-paper border border-galla-line/60 rounded-[5px]" />
              ))}
            </div>
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-[21px]">
            {[...Array(2)].map((_, col) => (
              <div key={col} className="bg-galla-surface border border-galla-line rounded-[5px] p-[21px] space-y-4">
                <div className="h-4 w-48 bg-galla-line/65 rounded" />
                <div className="h-3 w-60 bg-galla-line/50 rounded" />
                <div className="space-y-2.5 pt-2">
                  {[...Array(4)].map((_, i) => (
                    <div key={i} className="h-12 bg-galla-paper border border-galla-line/60 rounded-[5px]" />
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Render Cards with Monthly-Scoped Data */}
      {!isLoading && data && (
        <div className="space-y-6">
          <ServiceIntelligenceCard
            topServices={data.services.topServices}
            rangeLabel={data.label}
          />
          <InventoryIntelligenceCard
            topRetail={data.inventory.topRetailProducts}
            slowMoving={data.inventory.slowMovingStock}
            rangeLabel={data.label}
          />
        </div>
      )}
    </div>
  );
}
