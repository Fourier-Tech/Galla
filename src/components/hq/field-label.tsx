"use client";

import React, { useState } from "react";
import { HelpCircle } from "lucide-react";

interface FieldLabelProps {
  label: React.ReactNode;
  details?: string;
  htmlFor?: string;
  required?: boolean;
  className?: string;
  rightSlot?: React.ReactNode;
}

/**
 * Clickable field label for HQ forms:
 * - Connects via `htmlFor` when an input ID is supplied.
 * - When `details` is provided, clicking the label (or info icon) toggles an inline plain-English help box.
 */
export function FieldLabel({
  label,
  details,
  htmlFor,
  required,
  className = "block text-[11px] font-semibold uppercase tracking-wide text-galla-ink-soft mb-1",
  rightSlot,
}: FieldLabelProps) {
  const [open, setOpen] = useState(false);

  return (
    <div>
      <div className={`flex items-center justify-between gap-2 ${className}`}>
        {details ? (
          <label
            htmlFor={htmlFor}
            onClick={() => setOpen((prev) => !prev)}
            title="Click to read what this field means"
            className="inline-flex items-center gap-1 cursor-pointer select-none hover:text-galla-teal transition-colors"
          >
            <span className="underline decoration-dotted decoration-galla-line underline-offset-3">
              {label}
            </span>
            {required && <span className="text-red-500">*</span>}
            <HelpCircle className="h-3 w-3 shrink-0 text-galla-teal/80" />
          </label>
        ) : (
          <label
            htmlFor={htmlFor}
            className={htmlFor ? "cursor-pointer" : undefined}
          >
            <span>{label}</span>
            {required && <span className="text-red-500 ml-0.5">*</span>}
          </label>
        )}
        {rightSlot}
      </div>
      {details && open && (
        <p className="mb-1.5 rounded-[5px] border border-galla-teal/25 bg-galla-teal/5 px-2.5 py-1.5 text-[11px] font-normal normal-case tracking-normal text-galla-ink leading-relaxed">
          {details}
        </p>
      )}
    </div>
  );
}
