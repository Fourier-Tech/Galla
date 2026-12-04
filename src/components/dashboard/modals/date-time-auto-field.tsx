"use client";

import React, { useEffect, useId, useState } from "react";
import { isFutureTimestamp, toLocalDateTimeInputString } from "@/lib/utils";

interface DateTimeAutoFieldProps {
  label: string;
  autoLabel: string;
  resetTitle?: string;
  isCustom: boolean;
  value: string;
  onChange: (isCustom: boolean, value: string) => void;
  disallowFuture?: boolean;
  minDateTime?: string;
  minViolationMessage?: string;
  className?: string;
}

/**
 * Shared IST date & time selector matching the Order Date & Time UX:
 * defaults to automatic timestamp at submission, with an Edit toggle, optional min bound, and future-time guard.
 */
export function DateTimeAutoField({
  label,
  autoLabel,
  resetTitle = "Reset to current date & time",
  isCustom,
  value,
  onChange,
  disallowFuture = true,
  minDateTime,
  minViolationMessage = "Selected date & time cannot be before purchase date.",
  className,
}: DateTimeAutoFieldProps) {
  const inputId = useId();
  const [maxDateTime, setMaxDateTime] = useState(() => toLocalDateTimeInputString());

  const syncMax = React.useCallback(() => {
    if (disallowFuture) setMaxDateTime(toLocalDateTimeInputString());
  }, [disallowFuture]);

  useEffect(() => {
    if (!isCustom || !disallowFuture) return;
    const id = window.setInterval(syncMax, 2_000);
    return () => window.clearInterval(id);
  }, [isCustom, disallowFuture, syncMax]);

  const isFuture = disallowFuture && isCustom && Boolean(value) && isFutureTimestamp(value);
  const isBeforeMin = Boolean(
    minDateTime &&
      isCustom &&
      value &&
      !isNaN(new Date(value).getTime()) &&
      !isNaN(new Date(minDateTime).getTime()) &&
      new Date(value).getTime() < Math.floor(new Date(minDateTime).getTime() / 60_000) * 60_000
  );
  const hasError = isFuture || isBeforeMin;

  return (
    <div className={className}>
      <div className="flex items-center justify-between gap-2 mb-1.5">
        <label
          htmlFor={isCustom ? inputId : undefined}
          className="block text-[12px] font-medium text-galla-ink"
        >
          {label}
        </label>
        <div className="flex items-center gap-2 shrink-0">
          {isCustom && (
            <button
              type="button"
              onClick={() => onChange(false, "")}
              className="text-[11px] text-galla-teal hover:underline font-medium cursor-pointer"
              title={resetTitle}
            >
              Reset to Auto
            </button>
          )}
          <span className="text-[10.5px] text-galla-teal font-medium">IST</span>
        </div>
      </div>

      {isCustom ? (
        <div>
          <input
            id={inputId}
            type="datetime-local"
            value={value}
            min={minDateTime || undefined}
            max={disallowFuture ? maxDateTime : undefined}
            aria-invalid={hasError || undefined}
            onMouseDown={syncMax}
            onFocus={syncMax}
            onChange={(e) => onChange(true, e.target.value)}
            className={`w-full bg-galla-surface border rounded-[5px] px-3 py-2 font-sans text-[13px] font-medium text-galla-ink focus:outline-none focus:ring-1 transition-all shadow-2xs ${
              hasError
                ? "border-red-500 focus:border-red-500 focus:ring-red-500"
                : "border-galla-teal focus:ring-galla-teal"
            }`}
          />
          {isFuture && (
            <p className="text-[11px] text-red-600 mt-1 font-medium">
              Date &amp; time cannot exceed current date &amp; time.
            </p>
          )}
          {!isFuture && isBeforeMin && (
            <p className="text-[11px] text-red-600 mt-1 font-medium">
              {minViolationMessage}
            </p>
          )}
        </div>
      ) : (
        <button
          type="button"
          onClick={() => {
            const nowStr = toLocalDateTimeInputString();
            if (disallowFuture) setMaxDateTime(nowStr);
            onChange(true, minDateTime && nowStr < minDateTime ? minDateTime : nowStr);
          }}
          className="w-full bg-galla-paper/60 border border-galla-line rounded-[5px] px-3 py-2 font-sans text-[13px] font-medium text-galla-ink flex items-center justify-between gap-2 cursor-pointer hover:border-galla-teal/50 hover:bg-galla-paper transition-all shadow-2xs select-none text-left"
          title="Click to edit date and time"
        >
          <span className="text-galla-ink truncate">{autoLabel}</span>
          <span className="text-[11.5px] text-galla-teal font-medium hover:underline shrink-0">
            Edit
          </span>
        </button>
      )}
    </div>
  );
}
