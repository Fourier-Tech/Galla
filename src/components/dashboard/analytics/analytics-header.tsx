"use client";

import React, { useState, useRef, useEffect } from "react";
import { RefreshCw, Calendar, ChevronDown, Check } from "lucide-react";
import { AnalyticsRangePreset } from "@/types/analytics";
import { getLocalDateString } from "@/lib/utils";

interface AnalyticsHeaderProps {
  range: AnalyticsRangePreset;
  rangeLabel?: string;
  onRangeChange: (range: AnalyticsRangePreset) => void;
  customStartDate: string;
  customEndDate: string;
  onCustomDateChange: (start: string, end: string) => void;
  selectedMonth?: number;
  selectedYear?: number;
  onMonthYearChange?: (month: number, year: number) => void;
  earliestYear?: number;
  onRefresh: () => void;
  isLoading: boolean;
}

export interface RangePresetOption<T extends string = string> {
  key: T;
  label: string;
  hint?: string;
}

interface RangePresetDropdownProps<T extends string> {
  value: T;
  options: RangePresetOption<T>[];
  onChange: (value: T) => void;
}

export function RangePresetDropdown<T extends string>({
  value,
  options,
  onChange,
}: RangePresetDropdownProps<T>) {
  const [isOpen, setIsOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    function handleClickOutside(e: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setIsOpen(false);
    }
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen]);

  const activeOption = options.find((opt) => opt.key === value) || options[0];

  return (
    <div className="relative" ref={dropdownRef}>
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        className={`min-w-[165px] bg-galla-surface border rounded-[5px] px-3 py-1.5 text-[12px] font-sans flex items-center justify-between gap-2.5 transition-all cursor-pointer shadow-2xs select-none ${
          isOpen
            ? "border-galla-teal ring-1 ring-galla-teal"
            : "border-galla-line hover:border-galla-ink-soft/40"
        }`}
      >
        <span className="flex items-center gap-2 text-galla-ink font-semibold truncate">
          <Calendar className="w-3.5 h-3.5 text-galla-teal shrink-0" />
          <span>{activeOption.label}</span>
        </span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-galla-ink-soft shrink-0 transition-transform duration-150 ${
            isOpen ? "rotate-180 text-galla-teal" : ""
          }`}
        />
      </button>

      {isOpen && (
        <div className="absolute left-0 lg:left-auto lg:right-0 top-full mt-1.5 w-52 bg-galla-surface border border-galla-line rounded-[6px] shadow-xl z-30 py-1 overflow-hidden">
          {options.map((opt) => {
            const isSelected = value === opt.key;
            return (
              <button
                key={opt.key}
                type="button"
                onClick={() => {
                  onChange(opt.key);
                  setIsOpen(false);
                }}
                className={`w-full px-3 py-2 text-left text-[12px] font-sans flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                  isSelected
                    ? "bg-galla-teal-soft/50 text-galla-teal font-semibold"
                    : "text-galla-ink hover:bg-galla-paper"
                }`}
              >
                <span className="flex items-center gap-2">
                  <span>{opt.label}</span>
                  {opt.hint && (
                    <span className="text-[10px] text-galla-ink-soft font-normal">
                      ({opt.hint})
                    </span>
                  )}
                </span>
                {isSelected && <Check className="w-3.5 h-3.5 text-galla-teal shrink-0" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

const PRESETS: RangePresetOption<AnalyticsRangePreset>[] = [
  { key: "today", label: "Today" },
  { key: "7d", label: "Last 7 Days" },
  { key: "this_month", label: "This Month" },
  { key: "30d", label: "Last 30 Days" },
  { key: "select_month", label: "Select Month", hint: "Past 2 yrs" },
  { key: "yearly", label: "Yearly", hint: "Full year" },
  { key: "custom", label: "Custom Range", hint: "Last 60 days" },
];

const MONTH_OPTIONS = [
  { value: 1, label: "January" },
  { value: 2, label: "February" },
  { value: 3, label: "March" },
  { value: 4, label: "April" },
  { value: 5, label: "May" },
  { value: 6, label: "June" },
  { value: 7, label: "July" },
  { value: 8, label: "August" },
  { value: 9, label: "September" },
  { value: 10, label: "October" },
  { value: 11, label: "November" },
  { value: 12, label: "December" },
];

export function AnalyticsHeader({
  range,
  rangeLabel,
  onRangeChange,
  customStartDate,
  customEndDate,
  onCustomDateChange,
  selectedMonth,
  selectedYear,
  onMonthYearChange,
  earliestYear,
  onRefresh,
  isLoading,
}: AnalyticsHeaderProps) {
  return (
    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-galla-line">
      {/* Title & Badge */}
      <div>
        <div className="inline-flex items-center gap-2 px-[10px] py-[3px] rounded-[3px] bg-galla-teal-soft text-galla-teal text-[12px] font-semibold mb-1.5">
          Owner business intelligence
        </div>
        <div className="flex items-center gap-2.5 flex-wrap">
          <h2 className="text-[24px] font-bold tracking-[-0.01em] text-galla-ink">
            Executive Financials &amp; Operational Analytics
          </h2>
          {rangeLabel && (
            <span className="font-sans text-[11px] font-semibold text-galla-teal bg-galla-teal-soft/40 px-2 py-0.5 rounded-[3px] border border-galla-teal/20">
              {rangeLabel}
            </span>
          )}
        </div>
        <p className="font-sans text-[13px] text-galla-ink-soft mt-0.5">
          Financial overview, cash flow &amp; client retention for this filter
        </p>
      </div>

      {/* Date Range Controls */}
      <div className="flex flex-wrap items-center gap-2 lg:justify-end">
        <RangePresetDropdown
          value={range}
          options={PRESETS}
          onChange={onRangeChange}
        />

        {/* Custom Date Inputs if custom is active (Last 60 Days only) */}
        {range === "custom" && (() => {
          const now = new Date();
          const todayStr = getLocalDateString(now);
          const min60DateStr = getLocalDateString(new Date(now.getTime() - 59 * 24 * 60 * 60 * 1000));
          const clampDate = (d: string) => (d < min60DateStr ? min60DateStr : d > todayStr ? todayStr : d);
          return (
            <div className="flex items-center gap-1.5 bg-galla-paper border border-galla-line rounded-[5px] px-2.5 py-1 text-[12px] font-sans">
              <input
                type="date"
                value={customStartDate}
                min={min60DateStr}
                max={customEndDate && customEndDate <= todayStr ? customEndDate : todayStr}
                onChange={(e) => {
                  const raw = e.target.value;
                  if (!raw) return;
                  const newStart = clampDate(raw);
                  const currentEnd = customEndDate ? clampDate(customEndDate) : todayStr;
                  const newEnd = newStart > currentEnd ? newStart : currentEnd;
                  onCustomDateChange(newStart, newEnd);
                }}
                onClick={(e) => {
                  try {
                    (e.target as HTMLInputElement).showPicker?.();
                  } catch {}
                }}
                className="bg-transparent text-galla-ink text-[12px] outline-none tabular-nums cursor-pointer"
              />
              <span className="text-galla-ink-soft text-[11px] px-0.5">to</span>
              <input
                type="date"
                value={customEndDate}
                min={customStartDate && customStartDate >= min60DateStr ? customStartDate : min60DateStr}
                max={todayStr}
                onChange={(e) => {
                  const raw = e.target.value;
                  if (!raw) return;
                  const newEnd = clampDate(raw);
                  const currentStart = customStartDate ? clampDate(customStartDate) : min60DateStr;
                  const newStart = newEnd < currentStart ? newEnd : currentStart;
                  onCustomDateChange(newStart, newEnd);
                }}
                onClick={(e) => {
                  try {
                    (e.target as HTMLInputElement).showPicker?.();
                  } catch {}
                }}
                className="bg-transparent text-galla-ink text-[12px] outline-none tabular-nums cursor-pointer"
              />
              <span className="hidden sm:inline text-[10px] text-galla-ink-soft border-l border-galla-line/70 pl-1.5 ml-0.5">
                Last 60 days
              </span>
            </div>
          );
        })()}

        {/* Month & Year Selector if select_month is active (Past 2 Years) */}
        {range === "select_month" && onMonthYearChange && (() => {
          const now = new Date();
          const currentYear = now.getFullYear();
          const currentMonth = now.getMonth() + 1;
          const minYear = currentYear - 2;
          const activeYear = Math.min(Math.max(selectedYear ?? currentYear, minYear), currentYear);
          const minMonthForYear = activeYear === minYear ? currentMonth : 1;
          const maxMonthForYear = activeYear === currentYear ? currentMonth : 12;
          const activeMonth = Math.min(
            Math.max(selectedMonth ?? currentMonth, minMonthForYear),
            maxMonthForYear
          );
          const yearChoices = [currentYear, currentYear - 1, currentYear - 2];
          const monthChoices = MONTH_OPTIONS.filter(
            (m) => m.value >= minMonthForYear && m.value <= maxMonthForYear
          );

          return (
            <div className="flex items-center gap-1.5 bg-galla-paper border border-galla-line rounded-[5px] px-2.5 py-1 text-[12px] font-sans">
              <select
                value={activeMonth}
                onChange={(e) => onMonthYearChange(Number(e.target.value), activeYear)}
                className="bg-transparent text-galla-ink text-[12px] font-medium outline-none cursor-pointer pr-1"
              >
                {monthChoices.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
              <select
                value={activeYear}
                onChange={(e) => {
                  const newYear = Number(e.target.value);
                  const newMinM = newYear === minYear ? currentMonth : 1;
                  const newMaxM = newYear === currentYear ? currentMonth : 12;
                  const clampedMonth = Math.min(Math.max(activeMonth, newMinM), newMaxM);
                  onMonthYearChange(clampedMonth, newYear);
                }}
                className="bg-transparent text-galla-ink text-[12px] font-medium outline-none cursor-pointer border-l border-galla-line/70 pl-1.5"
              >
                {yearChoices.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </div>
          );
        })()}

        {/* Year Selector if yearly is active (Any entire year) */}
        {range === "yearly" && onMonthYearChange && (() => {
          const currentYear = new Date().getFullYear();
          const minYearly = Math.min(earliestYear ?? currentYear - 4, currentYear - 4);
          const activeYear = Math.min(Math.max(selectedYear ?? currentYear, minYearly), currentYear);
          const yearChoices: number[] = [];
          for (let y = currentYear; y >= minYearly; y--) {
            yearChoices.push(y);
          }

          return (
            <div className="flex items-center gap-1.5 bg-galla-paper border border-galla-line rounded-[5px] px-2.5 py-1 text-[12px] font-sans">
              <span className="text-[11px] text-galla-ink-soft">Year:</span>
              <select
                value={activeYear}
                onChange={(e) => onMonthYearChange(selectedMonth ?? 1, Number(e.target.value))}
                className="bg-transparent text-galla-ink text-[12px] font-medium outline-none cursor-pointer"
              >
                {yearChoices.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </div>
          );
        })()}

        {/* Refresh Action */}
        <button
          type="button"
          onClick={onRefresh}
          disabled={isLoading}
          title="Refresh analytics data"
          className="p-2 rounded-[5px] bg-galla-surface hover:bg-galla-paper border border-galla-line text-galla-ink-soft hover:text-galla-ink transition-colors disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? "animate-spin text-galla-teal" : ""}`} />
        </button>
      </div>
    </div>
  );
}
