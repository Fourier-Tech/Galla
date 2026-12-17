"use client";

import React, { useState } from "react";
import {
  X,
  Loader2,
  Calendar,
  Hash,
  Sparkles,
  KeyRound,
  Store,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  Star,
  ExternalLink,
} from "lucide-react";
import { updateTenantAction, type PlanType } from "@/app/hq/actions";
import { useUiLayer } from "@/lib/ui/layer-stack";
import {
  BillingLedgerFields,
  type BillingPaymentMode,
} from "@/components/hq/billing-ledger-fields";
import { FieldLabel } from "@/components/hq/field-label";
import {
  formatPhoneNumber,
  formatPhoneInput,
  GOOGLE_REVIEW_PREFIX,
  extractGooglePlaceIdOrUrl,
  buildGoogleReviewUrl,
} from "@/lib/utils";

type Salon = {
  _id: string;
  name: string;
  slug?: string;
  tenantCode?: string;
  phone?: string;
  address?: string;
  gstin?: string;
  googleReviewUrl?: string;
  ownerEmail?: string;
  status: "active" | "trial" | "suspended";
  planType: PlanType;
  planExpiresAt?: string | null;
  enabledModules?: { shop: boolean; academy: boolean };
};

interface Props {
  salon: Salon;
  onClose: () => void;
  onSaved?: (message: string) => void;
}

function toLocalYyyyMmDd(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function parseLocalDate(dateStr: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (match) {
    return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  }
  const parsed = new Date(dateStr);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function calculateDateFromDays(days: number): string {
  if (!days || days < 1) return "";
  const d = new Date();
  d.setDate(d.getDate() + days);
  return toLocalYyyyMmDd(d);
}

function calculateDaysFromDate(dateStr: string): number {
  if (!dateStr) return 0;
  const target = parseLocalDate(dateStr);
  if (!target) return 0;
  const now = new Date();
  target.setHours(0, 0, 0, 0);
  now.setHours(0, 0, 0, 0);
  const diffTime = target.getTime() - now.getTime();
  const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
  return Math.max(0, diffDays);
}

export function ManagePlanModal({ salon, onClose, onSaved }: Props) {
  // Salon profile fields
  const [name, setName] = useState(salon.name || "");
  const [phone, setPhone] = useState(salon.phone || "");
  const [address, setAddress] = useState(salon.address || "");
  const [gstin, setGstin] = useState(salon.gstin || "");
  const [googlePlaceId, setGooglePlaceId] = useState(() =>
    extractGooglePlaceIdOrUrl(salon.googleReviewUrl),
  );
  const [ownerEmail, setOwnerEmail] = useState(salon.ownerEmail || "");

  // Plan & Status
  const [moduleMode, setModuleMode] = useState<"shop" | "academy" | "both">(() => {
    const shop = salon.enabledModules?.shop !== false;
    const acad = Boolean(salon.enabledModules?.academy);
    if (shop && acad) return "both";
    if (!shop && acad) return "academy";
    return "shop";
  });
  const [planType, setPlanType] = useState<PlanType>(salon.planType || "trial");
  const [status, setStatus] = useState<"active" | "suspended" | "trial">(
    salon.status || "active"
  );

  // Expiry calculation
  const initialDateStr = salon.planExpiresAt
    ? toLocalYyyyMmDd(new Date(salon.planExpiresAt))
    : calculateDateFromDays(28);
  const [expiresAt, setExpiresAt] = useState(initialDateStr);
  const [durationDays, setDurationDays] = useState(() =>
    calculateDaysFromDate(initialDateStr)
  );

  // Security / PIN & Password reset (optional)
  const [showSecurity, setShowSecurity] = useState(false);
  const [amountPaid, setAmountPaid] = useState("");
  const [paymentMode, setPaymentMode] = useState<BillingPaymentMode>("");
  const [paymentNote, setPaymentNote] = useState("");
  const [resetPassword, setResetPassword] = useState("");
  const [showResetPassword, setShowResetPassword] = useState(false);
  const [resetOwnerPin, setResetOwnerPin] = useState("");
  const [resetStaffPin, setResetStaffPin] = useState("");

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isSubmittingRef = React.useRef(false);

  useUiLayer(true, onClose, { disabled: loading });

  const handlePlanChange = (type: PlanType) => {
    setPlanType(type);
    if (type === "active") {
      setStatus("active");
    } else if (type === "trial") {
      setStatus("trial");
    }
  };

  const handleDaysChange = (days: number) => {
    setDurationDays(days);
    if (days > 0) {
      setExpiresAt(calculateDateFromDays(days));
    } else {
      setExpiresAt("");
    }
  };

  const handleDateChange = (dateStr: string) => {
    setExpiresAt(dateStr);
    if (dateStr) {
      setDurationDays(calculateDaysFromDate(dateStr));
    }
  };

  const addExtraDays = (additionalDays: number) => {
    // If currently has a valid future date, extend from that date; otherwise from today
    let base = new Date();
    if (expiresAt) {
      const current = parseLocalDate(expiresAt);
      if (current && current.getTime() > base.getTime()) {
        base = current;
      }
    }
    base.setDate(base.getDate() + additionalDays);
    const newDateStr = toLocalYyyyMmDd(base);
    setExpiresAt(newDateStr);
    setDurationDays(calculateDaysFromDate(newDateStr));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingRef.current) return;

    if (!name.trim()) {
      setError("Salon name is required.");
      return;
    }

    if (!expiresAt) {
      setError("Please set a valid expiry date or duration.");
      return;
    }

    if (resetPassword && resetPassword.trim().length < 6) {
      setError("New master password must be at least 6 characters.");
      return;
    }

    if (resetOwnerPin && resetOwnerPin.length !== 6) {
      setError("Owner PIN must be exactly 6 digits.");
      return;
    }
    if (resetStaffPin && resetStaffPin.length !== 6) {
      setError("Staff PIN must be exactly 6 digits.");
      return;
    }
    if (resetOwnerPin && resetStaffPin && resetOwnerPin === resetStaffPin) {
      setError("Owner PIN and Staff PIN cannot be the same.");
      return;
    }

    const parsedAmt = amountPaid.trim() ? Number(amountPaid) : 0;
    if (amountPaid.trim() && (Number.isNaN(parsedAmt) || parsedAmt < 0)) {
      setError("Please enter a valid payment amount.");
      return;
    }
    if (parsedAmt > 0 && !paymentMode) {
      setError("Please select a payment mode for the recorded amount.");
      return;
    }

    isSubmittingRef.current = true;
    setLoading(true);
    setError(null);

    try {
      const res = await updateTenantAction(salon._id, {
        name: name.trim(),
        phone: phone.trim() ? formatPhoneNumber(phone) || phone.trim() : undefined,
        address: address.trim() || undefined,
        gstin: gstin.trim().toUpperCase(),
        googleReviewUrl: buildGoogleReviewUrl(googlePlaceId),
        ownerEmail: ownerEmail.trim() || undefined,
        planType,
        status,
        expiresAt,
        amountPaid: amountPaid.trim() ? Number(amountPaid) : undefined,
        paymentMode: paymentMode || undefined,
        paymentNote: paymentNote.trim() || undefined,
        resetPassword: resetPassword.trim() || undefined,
        resetOwnerPin: resetOwnerPin || undefined,
        resetStaffPin: resetStaffPin || undefined,
        enabledModules: {
          shop: moduleMode === "shop" || moduleMode === "both",
          academy: moduleMode === "academy" || moduleMode === "both",
        },
      });

      if (res.success) {
        onSaved?.(`Updated ${name.trim()} profile & plan settings.`);
        onClose();
      } else {
        setError(res.error ?? "Failed to update salon.");
      }
    } catch {
      setError("A network error occurred. Please try again.");
    } finally {
      isSubmittingRef.current = false;
      setLoading(false);
    }
  };

  const formattedExpiryDisplay = expiresAt
    ? new Date(expiresAt + "T00:00:00").toLocaleDateString("en-IN", {
        weekday: "short",
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : null;

  return (
    <div className="fixed inset-0 z-[60] flex flex-col bg-white font-sans animate-in fade-in duration-150">
      {/* Sticky Header */}
      <div className="shrink-0 border-b border-galla-line bg-white px-4 py-3 sm:px-6 sm:py-4">
        <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[8px] bg-galla-teal/10">
              <Store className="h-5 w-5 text-galla-teal" />
            </div>
            <div className="min-w-0">
              <h2 className="truncate text-[15px] sm:text-[17px] font-bold text-galla-ink">
                Manage Salon &amp; Plan
              </h2>
              <p className="truncate text-[12px] text-galla-ink-soft">
                {salon.tenantCode ? `${salon.tenantCode} • ` : ""}
                {salon.name}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={onClose}
            aria-label="Close modal"
            className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-[6px] border border-galla-line bg-galla-surface text-galla-ink shadow-2xs transition-all hover:bg-galla-paper disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Full-Screen Scrollable Form Body */}
      <div className="flex-1 min-h-0 overflow-y-auto bg-galla-paper/40 px-4 py-4 sm:px-6 sm:py-6">
        <div className="mx-auto w-full max-w-6xl space-y-4">
          {error && (
            <div className="flex items-start gap-2 rounded-[8px] border border-red-200 bg-red-50 p-3 text-[13px] text-red-700">
              <span className="font-semibold shrink-0">Error:</span>
              <span className="min-w-0 break-words">{error}</span>
            </div>
          )}

          <form
            id="manage-form"
            onSubmit={handleSubmit}
            className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6 items-start"
          >
            {/* ── Left Column: Salon Profile & Credentials ─────── */}
            <div className="space-y-4 sm:space-y-5">
              <div className="rounded-[10px] border border-galla-line bg-white p-4 sm:p-5 space-y-3.5 shadow-2xs">
                <div className="text-[12px] font-bold uppercase tracking-wider text-galla-teal">
                  Salon Profile
                </div>

                <div>
                  <label className="block text-[11.5px] sm:text-[12px] font-semibold text-galla-ink-soft uppercase tracking-wide mb-1.5">
                    Salon Name
                  </label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full bg-galla-paper border border-galla-line rounded-[6px] px-3.5 py-2 text-[14px] text-galla-ink focus:outline-none focus:border-galla-teal"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11.5px] sm:text-[12px] font-semibold text-galla-ink-soft uppercase tracking-wide mb-1.5">
                      Owner Login Email
                    </label>
                    <input
                      type="email"
                      value={ownerEmail}
                      onChange={(e) => setOwnerEmail(e.target.value)}
                      className="w-full bg-galla-paper border border-galla-line rounded-[6px] px-3.5 py-2 text-[14px] text-galla-ink focus:outline-none focus:border-galla-teal"
                    />
                  </div>

                  <div>
                    <label className="block text-[11.5px] sm:text-[12px] font-semibold text-galla-ink-soft uppercase tracking-wide mb-1.5">
                      Contact Phone
                    </label>
                    <input
                      type="tel"
                      autoComplete="off"
                      maxLength={15}
                      value={phone}
                      onChange={(e) => setPhone(formatPhoneInput(e.target.value))}
                      onBlur={() => {
                        if (phone.trim()) {
                          setPhone(formatPhoneInput(phone));
                        }
                      }}
                      placeholder="+91 98765 43210"
                      className="w-full bg-galla-paper border border-galla-line rounded-[6px] px-3.5 py-2 text-[14px] text-galla-ink focus:outline-none focus:border-galla-teal"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11.5px] sm:text-[12px] font-semibold text-galla-ink-soft uppercase tracking-wide mb-1.5">
                    Salon Address
                  </label>
                  <input
                    type="text"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="e.g. Lila Icon, Nikol, Ahmedabad"
                    className="w-full bg-galla-paper border border-galla-line rounded-[6px] px-3.5 py-2 text-[14px] text-galla-ink focus:outline-none focus:border-galla-teal"
                  />
                </div>

                <div>
                  <label className="block text-[11.5px] sm:text-[12px] font-semibold text-galla-ink-soft uppercase tracking-wide mb-1.5">
                    Salon GSTIN <span className="font-normal normal-case text-galla-ink-soft">(Optional)</span>
                  </label>
                  <input
                    type="text"
                    maxLength={15}
                    value={gstin}
                    onChange={(e) => setGstin(e.target.value.toUpperCase())}
                    placeholder="e.g. 24ABCDE1234F1Z5"
                    className="w-full bg-galla-paper border border-galla-line rounded-[6px] px-3.5 py-2 font-mono text-[14px] uppercase text-galla-ink placeholder:font-sans placeholder:normal-case placeholder:text-galla-ink-soft/60 focus:outline-none focus:border-galla-teal"
                  />
                </div>

                <div>
                  <FieldLabel
                    label="Google Review Place ID / Link"
                    htmlFor="manage-google-place-id"
                    details="Find the salon on Google Place ID Finder (usually starts with ChIJ...) or paste the full writereview link — Galla automatically extracts the ID for completed-order review messages."
                    className="text-[11.5px] sm:text-[12px] font-semibold text-galla-ink-soft uppercase tracking-wide mb-1.5"
                    rightSlot={
                      buildGoogleReviewUrl(googlePlaceId) ? (
                        <a
                          href={buildGoogleReviewUrl(googlePlaceId)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[11.5px] font-semibold normal-case text-galla-teal hover:underline shrink-0"
                        >
                          <span>Test Link</span>
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      ) : null
                    }
                  />
                  <div className="flex flex-col rounded-[6px] border border-galla-line bg-galla-paper overflow-hidden focus-within:border-galla-teal">
                    <span className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border-b border-galla-line text-[11px] font-mono text-galla-ink-soft min-w-0">
                      <Star className="h-3.5 w-3.5 text-amber-500 shrink-0" />
                      <span className="truncate">{GOOGLE_REVIEW_PREFIX}</span>
                    </span>
                    <input
                      id="manage-google-place-id"
                      type="text"
                      value={googlePlaceId}
                      onChange={(e) =>
                        setGooglePlaceId(extractGooglePlaceIdOrUrl(e.target.value))
                      }
                      placeholder="ChIJ... or full review URL"
                      className="w-full min-w-0 bg-transparent px-3.5 py-2 text-[13px] font-mono text-galla-ink placeholder:font-sans placeholder:text-galla-ink-soft/60 focus:outline-none"
                    />
                  </div>
                  <p className="text-[11px] text-galla-ink-soft mt-1">
                    Managed strictly by HQ so salons cannot alter or break completed-order Google review links.
                  </p>
                </div>
              </div>

              {/* ── Security / Reset PINs (Collapsible) ───── */}
              <div className="rounded-[10px] border border-galla-line bg-white p-4 sm:p-5 shadow-2xs">
                <button
                  type="button"
                  onClick={() => setShowSecurity(!showSecurity)}
                  className="w-full flex items-center justify-between gap-2 text-left text-[12px] font-bold text-galla-ink uppercase tracking-wider hover:text-galla-teal transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-1.5 min-w-0 leading-snug">
                    <KeyRound className="h-3.5 w-3.5 text-galla-teal shrink-0" />
                    <span>Master Shop Password &amp; PIN Reset (Optional)</span>
                  </span>
                  {showSecurity ? (
                    <ChevronUp className="h-4 w-4 text-galla-ink-soft shrink-0" />
                  ) : (
                    <ChevronDown className="h-4 w-4 text-galla-ink-soft shrink-0" />
                  )}
                </button>

                {showSecurity && (
                  <div className="mt-3 p-3 bg-galla-paper rounded-[8px] border border-galla-line space-y-3 animate-in fade-in duration-100">
                    <p className="text-[11px] text-galla-ink-soft">
                      Leave any field blank if you do not want to alter their current credentials.
                    </p>

                    <div>
                      <label className="block text-[11px] font-semibold text-galla-ink-soft uppercase tracking-wide mb-1">
                        New Master Shop Login Password
                      </label>
                      <div className="relative">
                        <input
                          type={showResetPassword ? "text" : "password"}
                          value={resetPassword}
                          onChange={(e) => setResetPassword(e.target.value)}
                          placeholder="Leave blank to keep existing password"
                          className="w-full bg-white border border-galla-line rounded-[6px] pl-3 pr-10 py-1.5 text-[13px] font-mono text-galla-ink focus:outline-none focus:border-galla-teal"
                        />
                        <button
                          type="button"
                          tabIndex={-1}
                          onClick={() => setShowResetPassword(!showResetPassword)}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-galla-ink-soft hover:text-galla-ink transition-colors cursor-pointer"
                        >
                          {showResetPassword ? (
                            <EyeOff className="h-4 w-4" />
                          ) : (
                            <Eye className="h-4 w-4" />
                          )}
                        </button>
                      </div>
                      <p className="text-[10px] text-galla-ink-soft mt-0.5">
                        Resets the shop owner&apos;s primary login password. Minimum 6 characters.
                      </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 border-t border-galla-line/60">
                      <div>
                        <label className="block text-[11px] font-semibold text-galla-ink-soft uppercase tracking-wide mb-1">
                          New Owner PIN (6 Digits)
                        </label>
                        <input
                          type="text"
                          maxLength={6}
                          value={resetOwnerPin}
                          onChange={(e) => setResetOwnerPin(e.target.value.replace(/\D/g, ""))}
                          placeholder="e.g. 888888"
                          className="w-full bg-white border border-galla-line rounded-[6px] px-3 py-1.5 text-[13px] font-mono text-center font-bold tracking-widest text-galla-ink focus:outline-none focus:border-galla-teal"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-galla-ink-soft uppercase tracking-wide mb-1">
                          New Staff PIN (6 Digits)
                        </label>
                        <input
                          type="text"
                          maxLength={6}
                          value={resetStaffPin}
                          onChange={(e) => setResetStaffPin(e.target.value.replace(/\D/g, ""))}
                          placeholder="e.g. 567890"
                          className="w-full bg-white border border-galla-line rounded-[6px] px-3 py-1.5 text-[13px] font-mono text-center font-bold tracking-widest text-galla-ink focus:outline-none focus:border-galla-teal"
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* ── Right Column: Plan, Expiry & Billing ──────── */}
            <div className="rounded-[10px] border border-galla-line bg-white p-4 sm:p-5 space-y-4 shadow-2xs">
              <div className="text-[12px] font-bold uppercase tracking-wider text-galla-teal">
                Plan &amp; Account Status
              </div>

              {/* Plan Type Selector */}
              <div>
                <FieldLabel
                  label="Current Plan"
                  details="Trial = starter evaluation period; Yearly (Paid) = recurring expiry-tracked subscription."
                  className="block text-[11px] font-semibold text-galla-ink-soft uppercase tracking-wide mb-1.5"
                />
                <div className="grid grid-cols-2 gap-2">
                  {(["trial", "active"] as PlanType[]).map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => handlePlanChange(p)}
                      className={[
                        "py-2 rounded-[6px] text-[13px] font-semibold border transition-all cursor-pointer",
                        planType === p
                          ? "bg-galla-ink text-white border-galla-ink shadow-sm"
                          : "bg-white text-galla-ink-soft border-galla-line hover:border-galla-ink/30",
                      ].join(" ")}
                    >
                      <span className="capitalize">{p === "active" ? "Yearly (Paid)" : p}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Status Switcher */}
              <div>
                <FieldLabel
                  label="Workspace Modules"
                  details="Salon Shop Only (app.*), Academy Only (academy.*), or Both with Quick Switch."
                  className="block text-[11px] font-semibold text-galla-ink-soft uppercase tracking-wide mb-1.5"
                />
                <div className="grid grid-cols-3 gap-1.5 mb-3">
                  {[
                    { id: "shop" as const, label: "Salon Shop" },
                    { id: "academy" as const, label: "Academy Only" },
                    { id: "both" as const, label: "Shop + Academy" },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setModuleMode(opt.id)}
                      className={`px-1.5 py-2 rounded-[6px] text-[11.5px] font-semibold border transition-all cursor-pointer truncate ${
                        moduleMode === opt.id
                          ? "bg-galla-ink text-white border-galla-ink shadow-xs"
                          : "bg-white text-galla-ink-soft border-galla-line hover:bg-galla-paper"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Status Switcher */}
              <div>
                <FieldLabel
                  label="Access Status"
                  details="Active = normal access; Trial = active evaluation; Suspended = immediately locks shop sign-in while preserving all data safely."
                  className="block text-[11px] font-semibold text-galla-ink-soft uppercase tracking-wide mb-1.5"
                />
                <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
                  {[
                    { id: "active", label: "Active", cls: "bg-galla-sage text-white border-galla-sage" },
                    { id: "trial", label: "Trial", cls: "bg-galla-brass text-white border-galla-brass" },
                    { id: "suspended", label: "Suspended", cls: "bg-galla-brick text-white border-galla-brick" },
                  ].map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setStatus(s.id as any)}
                      className={[
                        "px-1.5 py-2 rounded-[6px] text-[11.5px] sm:text-[12px] font-semibold border transition-all cursor-pointer truncate",
                        status === s.id
                          ? `${s.cls} shadow-sm`
                          : "bg-white text-galla-ink-soft border-galla-line hover:bg-galla-paper",
                      ].join(" ")}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Expiry Settings */}
              <div className="p-3.5 bg-galla-paper rounded-[8px] border border-galla-line space-y-3">
                <div>
                  <label className="block text-[11px] font-semibold text-galla-ink-soft uppercase tracking-wide mb-1.5 flex flex-wrap items-center justify-between gap-1">
                    <span>Add Duration / Free Months</span>
                    <span className="text-galla-teal flex items-center gap-1 font-medium normal-case">
                      <Sparkles className="h-3 w-3 shrink-0" /> Extends date automatically
                    </span>
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { label: "+14 Days", days: 14 },
                      { label: "+28 Days", days: 28 },
                      { label: "+1 Month Free (30d)", days: 30 },
                      { label: "+2 Months Free (60d)", days: 60 },
                      { label: "+3 Months Free (90d)", days: 90 },
                      { label: "+1 Year (365d)", days: 365 },
                    ].map((preset) => (
                      <button
                        key={preset.days}
                        type="button"
                        onClick={() => addExtraDays(preset.days)}
                        className="px-2.5 py-1 text-[11px] font-medium rounded-[4px] border border-galla-line bg-white hover:bg-galla-teal-soft text-galla-ink transition-colors cursor-pointer"
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Dual Synchronized Inputs */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <div>
                    <FieldLabel
                      label={
                        <span className="inline-flex items-center gap-1">
                          <Hash className="h-3 w-3 text-galla-teal" /> Days from Today
                        </span>
                      }
                      htmlFor="manage-days-from-today"
                      details="Total days remaining from today until expiry. Editing either Days or Expiry Date updates the other automatically."
                      className="block text-[11px] font-semibold text-galla-ink-soft uppercase tracking-wide mb-1"
                    />
                    <input
                      id="manage-days-from-today"
                      type="number"
                      min={1}
                      value={durationDays || ""}
                      onChange={(e) => handleDaysChange(parseInt(e.target.value) || 0)}
                      placeholder="e.g. 28"
                      className="w-full bg-white border border-galla-line rounded-[6px] px-3 py-1.5 text-[14px] font-medium text-galla-ink focus:outline-none focus:border-galla-teal focus:ring-1 focus:ring-galla-teal"
                    />
                  </div>

                  <div>
                    <FieldLabel
                      label={
                        <span className="inline-flex items-center gap-1">
                          <Calendar className="h-3 w-3 text-galla-teal" /> Expiry Date
                        </span>
                      }
                      htmlFor="manage-expiry-date"
                      details="Exact calendar date when this salon's access expires."
                      className="block text-[11px] font-semibold text-galla-ink-soft uppercase tracking-wide mb-1"
                    />
                    <input
                      id="manage-expiry-date"
                      type="date"
                      value={expiresAt}
                      onChange={(e) => handleDateChange(e.target.value)}
                      className="w-full bg-white border border-galla-line rounded-[6px] px-3 py-1.5 text-[14px] font-medium text-galla-ink focus:outline-none focus:border-galla-teal focus:ring-1 focus:ring-galla-teal"
                    />
                  </div>
                </div>

                {formattedExpiryDisplay && (
                  <div className="bg-white border border-galla-line/80 rounded-[6px] px-3 py-2 text-[12px] flex flex-wrap items-center justify-between gap-1 text-galla-ink">
                    <span className="text-galla-ink-soft">Expires on:</span>
                    <span className="font-semibold text-galla-teal">
                      {formattedExpiryDisplay} ({durationDays} days remaining)
                    </span>
                  </div>
                )}
              </div>

              {/* Optional SaaS Billing Ledger Entry */}
              <BillingLedgerFields
                amountPaid={amountPaid}
                onAmountPaidChange={setAmountPaid}
                paymentMode={paymentMode}
                onPaymentModeChange={setPaymentMode}
                paymentNote={paymentNote}
                onPaymentNoteChange={setPaymentNote}
              />
            </div>
          </form>
        </div>
      </div>

      {/* Sticky Footer */}
      <div className="shrink-0 border-t border-galla-line bg-white px-4 py-3 sm:px-6 sm:py-3.5">
        <div className="mx-auto flex w-full max-w-6xl flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="w-full sm:w-auto px-4 py-2.5 sm:py-2 text-[13px] font-medium text-galla-ink-soft hover:text-galla-ink hover:bg-galla-paper border border-galla-line sm:border-transparent rounded-[6px] transition-colors cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            form="manage-form"
            disabled={loading || !name.trim()}
            className="w-full sm:w-auto flex items-center justify-center gap-2 bg-galla-teal hover:bg-galla-teal/90 text-white px-5 py-2.5 sm:py-2 rounded-[6px] text-[13px] font-semibold transition-all disabled:opacity-50 cursor-pointer shadow-sm"
          >
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : "Save Changes"}
          </button>
        </div>
      </div>
    </div>
  );
}
