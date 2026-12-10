"use client";

import React, { useEffect, useState } from "react";
import { X, RotateCcw, Loader2, ShieldAlert } from "lucide-react";
import { refundSubscriptionEventAction } from "@/app/hq/actions";
import { validateCashPaymentLimit } from "@/lib/subscriptions/recharge-calc";
import { useUiLayer } from "@/lib/ui/layer-stack";
import { FieldLabel } from "@/components/hq/field-label";

export interface RefundableEventTarget {
  _id: string;
  tenantName?: string;
  action: string;
  planType: string;
  planKey?: string | null;
  featureKey?: string | null;
  durationDays?: number | null;
  amountPaid: number | null;
  refundedAmountInr?: number;
  paymentMode?: string | null;
  createdAt?: string;
}

interface Props {
  isOpen: boolean;
  event: RefundableEventTarget | null;
  onClose: () => void;
  onSuccess?: (message: string) => void;
}

type PolicyExceptionType =
  | "duplicate_payment"
  | "over_collection"
  | "unactivated_error";

const POLICY_EXCEPTION_OPTIONS: Array<{
  value: PolicyExceptionType;
  label: string;
}> = [
  {
    value: "duplicate_payment",
    label: "Duplicate Payment (Paid twice via UPI / Bank Transfer)",
  },
  {
    value: "over_collection",
    label: "Over-Collection / Billing Error (Collected above agreed invoice)",
  },
  {
    value: "unactivated_error",
    label: "Unactivated Technical Error (Paid but plan/add-on never activated)",
  },
];

const PAYMENT_MODES = [
  { id: "upi" as const, label: "UPI" },
  { id: "bank_transfer" as const, label: "Bank" },
  { id: "card" as const, label: "Card" },
  { id: "cash" as const, label: "Cash" },
];

export function RefundEventModal({
  isOpen,
  event,
  onClose,
  onSuccess,
}: Props) {
  const [policyExceptionType, setPolicyExceptionType] =
    useState<PolicyExceptionType>("duplicate_payment");
  const [refundAmount, setRefundAmount] = useState("");
  const [paymentMode, setPaymentMode] = useState<
    "upi" | "bank_transfer" | "cash" | "card" | "complimentary"
  >("upi");
  const [reason, setReason] = useState("");
  const [planAction, setPlanAction] = useState<
    "keep" | "rollback_days" | "suspend_salon" | "disable_addon"
  >("keep");
  const [sendEmailNotice, setSendEmailNotice] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const originalPaid = Number(event?.amountPaid || 0);
  const alreadyRefunded = Number(event?.refundedAmountInr || 0);
  const maxRefundable = Math.max(0, originalPaid - alreadyRefunded);

  const isPast7DayWindow = Boolean(
    event?.createdAt &&
      Date.now() - new Date(event.createdAt).getTime() > 7 * 24 * 60 * 60 * 1000,
  );

  useUiLayer(isOpen && Boolean(event), onClose, { disabled: loading });

  useEffect(() => {
    if (!isOpen || !event) return;
    const paid = Number(event.amountPaid || 0);
    const prevRefund = Number(event.refundedAmountInr || 0);
    const rem = Math.max(0, paid - prevRefund);
    setPolicyExceptionType("duplicate_payment");
    setRefundAmount(String(rem));
    const initialMode =
      event.paymentMode === "bank_transfer" ||
      event.paymentMode === "card" ||
      event.paymentMode === "cash"
        ? event.paymentMode
        : "upi";
    setPaymentMode(initialMode);
    setReason("");
    setPlanAction(
      event.featureKey
        ? "disable_addon"
        : event.durationDays && event.durationDays > 0
          ? "rollback_days"
          : "keep",
    );
    setSendEmailNotice(true);
    setError(null);
  }, [isOpen, event]);

  if (!isOpen || !event) return null;

  const cashPolicyErr = validateCashPaymentLimit(
    refundAmount.trim() ? Number(refundAmount) : 0,
    paymentMode,
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const numeric = Number(refundAmount);
    if (Number.isNaN(numeric) || numeric <= 0 || numeric > maxRefundable) {
      setError(
        `Refund amount must be between ₹1 and ₹${maxRefundable.toLocaleString("en-IN")}.`,
      );
      return;
    }
    if (cashPolicyErr) {
      setError(cashPolicyErr);
      return;
    }
    if (reason.trim().length < 3) {
      setError("Please enter a verified billing error reference / reason (minimum 3 chars).");
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const res = await refundSubscriptionEventAction({
        eventId: event._id,
        policyExceptionType,
        refundAmount: numeric,
        paymentMode,
        reason: reason.trim(),
        planAction,
        sendEmailNotice,
      });

      if (res.success) {
        onSuccess?.(
          `Refunded ₹${numeric.toLocaleString("en-IN")} for ${event.tenantName || "salon"}. Revenue totals updated.`,
        );
        onClose();
      } else {
        setError(res.error || "Failed to process refund.");
      }
    } catch {
      setError("Network error while processing refund.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      onClick={() => {
        if (!loading) onClose();
      }}
      className="fixed inset-0 z-[60] flex items-center justify-center bg-galla-ink/50 p-3 sm:p-4 backdrop-blur-xs font-sans"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md max-h-[90dvh] flex flex-col rounded-[10px] bg-white shadow-2xl border border-galla-line overflow-hidden"
      >
        <div className="flex items-center justify-between gap-3 border-b border-galla-line px-5 py-4 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <div className="h-8 w-8 rounded-[6px] bg-galla-brick-soft text-galla-brick flex items-center justify-center shrink-0">
              <RotateCcw className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-[16px] font-bold text-galla-ink truncate">
                Issue Policy Exception Refund
              </h2>
              <p className="text-[12px] text-galla-ink-soft truncate">
                {event.tenantName || "Salon"} • Original ₹
                {originalPaid.toLocaleString("en-IN")}
                {alreadyRefunded > 0
                  ? ` (Refunded ₹${alreadyRefunded.toLocaleString("en-IN")})`
                  : ""}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-[6px] p-1 text-galla-ink-soft hover:bg-galla-paper"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form
          id="hq-refund-form"
          onSubmit={handleSubmit}
          className="flex-1 overflow-y-auto p-5 space-y-4"
        >
          {/* Strict No-Refund Policy Notice */}
          <div className="rounded-[8px] border border-amber-200 bg-amber-50/80 p-3 flex items-start gap-2 text-[11.5px] text-amber-950">
            <ShieldAlert className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
            <div className="space-y-0.5 leading-relaxed">
              <p className="font-semibold">Galla No-Refund Policy</p>
              <p className="text-amber-900">
                Activated plans and add-ons have no pro-rata or mid-cycle change-of-mind refunds. Only verified billing/technical error exceptions qualify (7–14 business days to original source).
              </p>
              {isPast7DayWindow && (
                <p className="font-semibold text-red-700 pt-0.5">
                  Note: Payment is older than Galla&apos;s standard 7-day claim window.
                </p>
              )}
            </div>
          </div>

          {error && (
            <div className="rounded-[6px] border border-red-200 bg-red-50 px-3 py-2 text-[12.5px] font-medium text-red-800">
              {error}
            </div>
          )}

          <div>
            <FieldLabel
              label="Verified Policy Exception Type"
              htmlFor="refund-policy-exception"
              required
              details="Per Galla's Refund & Cancellation Policy, refunds are strictly permitted only for duplicate charges, over-collection, or unactivated payment errors."
            />
            <select
              id="refund-policy-exception"
              value={policyExceptionType}
              onChange={(e) =>
                setPolicyExceptionType(e.target.value as PolicyExceptionType)
              }
              className="w-full rounded-[6px] border border-galla-line bg-white px-3 py-2 text-[12.5px] text-galla-ink focus:border-galla-teal focus:outline-none"
            >
              {POLICY_EXCEPTION_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-[11px] font-semibold uppercase tracking-wide text-galla-ink-soft">
                Refund Amount (Max ₹{maxRefundable.toLocaleString("en-IN")})
              </label>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => setRefundAmount(String(maxRefundable))}
                  className="text-[11px] font-semibold text-galla-teal hover:underline cursor-pointer"
                >
                  Full
                </button>
                {maxRefundable >= 2 && (
                  <button
                    type="button"
                    onClick={() => setRefundAmount(String(Math.floor(maxRefundable / 2)))}
                    className="text-[11px] font-semibold text-galla-ink-soft hover:underline cursor-pointer"
                  >
                    50%
                  </button>
                )}
              </div>
            </div>
            <input
              type="number"
              min={1}
              max={maxRefundable}
              required
              value={refundAmount}
              onChange={(e) => setRefundAmount(e.target.value)}
              className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-3 py-2 font-mono text-[14px] font-bold text-galla-ink focus:border-galla-teal focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wide text-galla-ink-soft mb-1">
              Refund Mode
            </label>
            <div className="grid grid-cols-4 gap-1.5">
              {PAYMENT_MODES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setPaymentMode(m.id)}
                  className={`rounded-[5px] border py-2 text-[11.5px] font-semibold cursor-pointer ${
                    paymentMode === m.id
                      ? "border-galla-ink bg-galla-ink text-white"
                      : "border-galla-line bg-white text-galla-ink-soft hover:bg-galla-paper"
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
            {cashPolicyErr && (
              <p className="mt-1.5 text-[11px] font-medium text-red-700">
                {cashPolicyErr}
              </p>
            )}
          </div>

          <div>
            <FieldLabel
              label="Account / Expiry Adjustment"
              htmlFor="refund-plan-action"
              details="Keep keeps their expiry unchanged (e.g. refunding only a duplicate extra transfer). Deduct Days rolls back billed days and auto-suspends if expired. Disable Add-On turns off that add-on. Suspend immediately locks shop login."
            />
            <select
              id="refund-plan-action"
              value={planAction}
              onChange={(e) =>
                setPlanAction(
                  e.target.value as
                    | "keep"
                    | "rollback_days"
                    | "suspend_salon"
                    | "disable_addon",
                )
              }
              className="w-full rounded-[6px] border border-galla-line bg-white px-3 py-2 text-[12.5px] text-galla-ink focus:border-galla-teal focus:outline-none"
            >
              <option value="keep">
                Keep active term unchanged (e.g. duplicate payment reversal)
              </option>
              {event.durationDays && event.durationDays > 0 && (
                <option value="rollback_days">
                  Deduct {event.durationDays}d from expiry (auto-suspend if past due)
                </option>
              )}
              {event.featureKey && (
                <option value="disable_addon">
                  Disable billed add-on ({event.featureKey}) immediately
                </option>
              )}
              <option value="suspend_salon">Suspend salon access immediately</option>
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wide text-galla-ink-soft mb-1">
              Verification Notes &amp; UTR / Reference
            </label>
            <textarea
              rows={2}
              required
              maxLength={300}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Verified duplicate UPI transfer UTR #..."
              className="w-full rounded-[6px] border border-galla-line bg-galla-paper p-2.5 text-[13px] text-galla-ink focus:border-galla-teal focus:outline-none"
            />
          </div>

          <label className="flex items-center gap-2 text-[12px] text-galla-ink-soft cursor-pointer select-none">
            <input
              type="checkbox"
              checked={sendEmailNotice}
              onChange={(e) => setSendEmailNotice(e.target.checked)}
              className="accent-galla-teal h-3.5 w-3.5"
            />
            Send refund notice email to shop owner
          </label>
        </form>

        <div className="flex items-center justify-end gap-2 border-t border-galla-line bg-galla-paper/60 px-5 py-3.5 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="rounded-[6px] border border-galla-line bg-white px-4 py-2 text-[12.5px] font-medium text-galla-ink-soft hover:bg-galla-paper cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            form="hq-refund-form"
            disabled={loading || maxRefundable <= 0}
            className="inline-flex items-center gap-1.5 rounded-[6px] bg-galla-brick px-4 py-2 text-[12.5px] font-semibold text-white hover:bg-galla-brick/90 disabled:opacity-50 cursor-pointer"
          >
            {loading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RotateCcw className="h-3.5 w-3.5" />
            )}
            Record Policy Refund
          </button>
        </div>
      </div>
    </div>
  );
}
