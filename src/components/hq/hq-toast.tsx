"use client";

import React from "react";
import { AlertCircle, CheckCircle2, X } from "lucide-react";

export interface HqToastState {
  message: string;
  tone?: "success" | "error";
}

export function HqToast({
  toast,
  onClose,
}: {
  toast: HqToastState | null;
  onClose: () => void;
}) {
  if (!toast) return null;
  const isError = toast.tone === "error";

  return (
    <div
      role="status"
      aria-live="polite"
      className={`fixed top-4 right-4 z-[90] flex items-start gap-2.5 rounded-[10px] border px-4 py-3 text-[13px] shadow-xl w-[calc(100%-2rem)] sm:w-auto max-w-md animate-in fade-in slide-in-from-top-2 duration-150 ${
        isError
          ? "border-red-300 bg-red-50 text-red-900"
          : "border-emerald-300 bg-emerald-50 text-emerald-900"
      }`}
    >
      {isError ? (
        <AlertCircle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
      ) : (
        <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
      )}
      <span className="flex-1 font-medium leading-snug">{toast.message}</span>
      <button
        type="button"
        onClick={onClose}
        aria-label="Dismiss notification"
        className="rounded p-0.5 hover:bg-black/5 cursor-pointer shrink-0"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}
