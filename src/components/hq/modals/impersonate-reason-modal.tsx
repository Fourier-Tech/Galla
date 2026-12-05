"use client";

import React, { useEffect, useState } from "react";
import { X, Loader2, ExternalLink } from "lucide-react";
import { createSalonImpersonationUrlAction } from "@/app/hq/actions";

interface Props {
  isOpen: boolean;
  salon: { _id: string; name: string; tenantCode?: string } | null;
  onClose: () => void;
  onSuccess?: (message: string) => void;
}

const PRESET_REASONS = [
  "Onboarding & setup assistance",
  "Billing / plan check",
  "Invoice / printer troubleshooting",
  "Owner requested support verification",
];

export function ImpersonateReasonModal({
  isOpen,
  salon,
  onClose,
  onSuccess,
}: Props) {
  const [reason, setReason] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [blockedUrl, setBlockedUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setBlockedUrl(null);
    setError(null);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen || !salon) return null;

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (reason.trim().length < 3) {
      setError("Please enter a short support reason (minimum 3 characters).");
      return;
    }

    setLoading(true);
    setError(null);
    setBlockedUrl(null);

    // Pre-open synchronously on click to satisfy strict Safari/mobile popup blockers
    const popup = window.open("about:blank", "_blank");
    if (popup) {
      try {
        popup.opener = null;
      } catch {}
    }

    try {
      const res = await createSalonImpersonationUrlAction(salon._id, reason.trim());
      if (res.success && res.url) {
        if (popup && !popup.closed) {
          popup.location.replace(res.url);
          onSuccess?.(`Support session opened for ${salon.name}.`);
          setReason("");
          onClose();
        } else {
          setBlockedUrl(res.url);
        }
      } else {
        popup?.close();
        setError(res.error || "Unable to launch support session.");
      }
    } catch {
      popup?.close();
      setError("Network error while opening support session.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-galla-ink/50 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-[10px] bg-white p-6 shadow-xl border border-galla-line"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 mb-3">
          <div>
            <h2 className="text-[17px] font-bold text-galla-ink">
              Login as Shop (Support)
            </h2>
            <p className="text-[12.5px] text-galla-ink-soft mt-0.5">
              {salon.name} {salon.tenantCode ? `(${salon.tenantCode})` : ""} — logged &amp; owner notified (1h max)
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-[6px] p-1 text-galla-ink-soft hover:bg-galla-paper"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {error && (
          <div className="mb-3 rounded-[6px] border border-red-200 bg-red-50 px-3 py-2 text-[12.5px] font-medium text-red-800">
            {error}
          </div>
        )}

        {blockedUrl && (
          <div className="mb-3 rounded-[6px] border border-amber-200 bg-amber-50 px-3 py-2.5 text-[12.5px] text-amber-900 space-y-2">
            <p className="font-medium">
              Your browser blocked opening the new tab automatically. Use the button below within 60 seconds:
            </p>
            <a
              href={blockedUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => {
                onSuccess?.(`Support session opened for ${salon.name}.`);
                setReason("");
                onClose();
              }}
              className="inline-flex items-center gap-1.5 rounded-[6px] bg-galla-teal px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-galla-teal/90"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Launch Support Session
            </a>
          </div>
        )}

        <form onSubmit={handleConfirm} className="space-y-3.5">
          <div className="flex flex-wrap gap-1.5">
            {PRESET_REASONS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setReason(preset)}
                className="rounded-[5px] border border-galla-line bg-galla-paper px-2.5 py-1 text-[11.5px] text-galla-ink-soft hover:border-galla-teal hover:text-galla-teal transition-colors cursor-pointer"
              >
                {preset}
              </button>
            ))}
          </div>

          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wide text-galla-ink-soft mb-1">
              Support Reason
            </label>
            <textarea
              required
              rows={2}
              maxLength={300}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Reason for opening shop session..."
              className="w-full rounded-[6px] border border-galla-line bg-galla-paper p-2.5 text-[13.5px] text-galla-ink focus:border-galla-teal focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-[6px] border border-galla-line px-3.5 py-2 text-[12.5px] font-medium text-galla-ink-soft hover:bg-galla-paper cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading || reason.trim().length < 3}
              className="inline-flex items-center gap-1.5 rounded-[6px] bg-galla-teal px-4 py-2 text-[12.5px] font-semibold text-white hover:bg-galla-teal/90 disabled:opacity-50 cursor-pointer"
            >
              {loading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <ExternalLink className="h-3.5 w-3.5" />
              )}
              Open Shop Tab
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
