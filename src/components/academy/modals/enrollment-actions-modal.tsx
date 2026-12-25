"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  X,
  Loader2,
  AlertCircle,
  AlertTriangle,
  IndianRupee,
  ArrowRightLeft,
  CheckCircle2,
  MessageCircle,
  Receipt,
} from "lucide-react";
import { useUiLayer } from "@/lib/ui/layer-stack";
import {
  recordAcademyFeePaymentAction,
  transferStudentBatchAction,
  updateEnrollmentStatusAction,
} from "@/app/academy/actions";
import {
  formatMinutesTo12h,
  isAcademyBatchFull,
  schedulesOverlap,
} from "@/lib/academy/schedule";
import { formatDisplayDate, formatRupee, getPhoneDigits } from "@/lib/utils";
import type { AcademyBatchRow, AcademyEnrollmentRow } from "@/types/academy";

interface Props {
  isOpen: boolean;
  enrollment: AcademyEnrollmentRow | null;
  batches: AcademyBatchRow[];
  allEnrollments: AcademyEnrollmentRow[];
  academyName: string;
  onClose: () => void;
  onSaved: () => void;
}

type ModalSection = "collect" | "transfer" | "status" | "ledger";

export function EnrollmentActionsModal({
  isOpen,
  enrollment,
  batches,
  allEnrollments,
  academyName,
  onClose,
  onSaved,
}: Props) {
  const [section, setSection] = useState<ModalSection>("collect");

  // Collect Fee
  const [payAmount, setPayAmount] = useState("");
  const [payMode, setPayMode] = useState<"cash" | "upi" | "card">("upi");
  const [dueDate, setDueDate] = useState("");
  const [payNotes, setPayNotes] = useState("");

  // Transfer Batch
  const [targetBatchId, setTargetBatchId] = useState("");
  const [transferNotes, setTransferNotes] = useState("");

  // Status / Drop
  const [refundAmount, setRefundAmount] = useState("0");
  const [refundMode, setRefundMode] = useState<"cash" | "upi" | "card">("upi");
  const [statusNotes, setStatusNotes] = useState("");

  const [paidReceipt, setPaidReceipt] = useState<{
    amount: number;
    mode: string;
    paidTotal: number;
    pendingRemaining: number;
  } | null>(null);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lastInitKeyRef = useRef<string | null>(null);

  useUiLayer(isOpen, onClose, { disabled: loading });

  const eligibleTargetBatches = useMemo(() => {
    if (!enrollment) return [];
    return batches.filter(
      (b) =>
        b.id !== enrollment.batchId &&
        (b.status === "upcoming" || b.status === "ongoing"),
    );
  }, [batches, enrollment]);

  useEffect(() => {
    if (!isOpen || !enrollment) {
      lastInitKeyRef.current = null;
      return;
    }
    const initKey = `${enrollment.id}`;
    if (lastInitKeyRef.current === initKey) return;
    lastInitKeyRef.current = initKey;

    setSection(
      enrollment.status === "active" && enrollment.amountPending > 0
        ? "collect"
        : "ledger",
    );
    setPayAmount(
      enrollment.amountPending > 0 ? String(enrollment.amountPending) : "",
    );
    setPayMode("upi");
    setDueDate(enrollment.dueDate || "");
    setPayNotes("");

    setTargetBatchId(eligibleTargetBatches[0]?.id || "");
    setTransferNotes("");

    setRefundAmount("0");
    setRefundMode("upi");
    setStatusNotes("");
    setPaidReceipt(null);
    setError(null);
  }, [isOpen, enrollment, eligibleTargetBatches]);

  const targetBatch = useMemo(
    () => eligibleTargetBatches.find((b) => b.id === targetBatchId) || null,
    [eligibleTargetBatches, targetBatchId],
  );

  const transferClash = useMemo(() => {
    if (!enrollment || !targetBatch) return null;
    const batchMap = new Map(batches.map((b) => [b.id, b]));
    const otherActive = allEnrollments.filter(
      (e) =>
        e.studentId === enrollment.studentId &&
        e.id !== enrollment.id &&
        e.status === "active",
    );
    for (const enr of otherActive) {
      const otherBatch = batchMap.get(enr.batchId);
      if (!otherBatch) continue;
      if (otherBatch.status === "completed" || otherBatch.status === "cancelled") {
        continue;
      }
      if (schedulesOverlap(targetBatch, otherBatch)) {
        return otherBatch;
      }
    }
    return null;
  }, [enrollment, targetBatch, batches, allEnrollments]);

  if (!isOpen || !enrollment) return null;

  const targetSeatFull = isAcademyBatchFull(targetBatch);

  const handleCollectFee = async (e: React.FormEvent) => {
    e.preventDefault();
    const amount = Number(payAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      setError("Enter a valid payment amount greater than 0.");
      return;
    }
    if (amount > enrollment.amountPending) {
      setError(
        `Amount cannot exceed pending balance (${formatRupee(enrollment.amountPending)}).`,
      );
      return;
    }
    setLoading(true);
    setError(null);
    const res = await recordAcademyFeePaymentAction({
      enrollmentId: enrollment.id,
      amount,
      mode: payMode,
      dueDate: dueDate || null,
      notes: payNotes.trim(),
    });
    setLoading(false);
    if (!res.success) {
      setError(res.error || "Failed to record fee payment");
      return;
    }
    const paidTotal = enrollment.amountPaid + amount;
    const pendingRemaining = Math.max(0, enrollment.amountPending - amount);
    setPaidReceipt({
      amount,
      mode: payMode,
      paidTotal,
      pendingRemaining,
    });
    setPayAmount(pendingRemaining > 0 ? String(pendingRemaining) : "");
    setPayNotes("");
    onSaved();
  };

  const handleTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetBatchId) {
      setError("Select a destination batch.");
      return;
    }
    if (transferClash) {
      setError(
        `Transfer blocked: overlaps with student's other batch "${transferClash.name}".`,
      );
      return;
    }
    if (targetSeatFull) {
      setError("Target batch is already full.");
      return;
    }
    setLoading(true);
    setError(null);
    const res = await transferStudentBatchAction({
      enrollmentId: enrollment.id,
      targetBatchId,
      notes: transferNotes.trim(),
    });
    setLoading(false);
    if (!res.success) {
      setError(res.error || "Failed to transfer batch");
      return;
    }
    onSaved();
    onClose();
  };

  const handleUpdateStatus = async (status: "completed" | "dropped" | "active") => {
    const refAmt = status === "dropped" ? Math.max(0, Number(refundAmount) || 0) : 0;
    if (refAmt > enrollment.amountPaid) {
      setError(
        `Refund cannot exceed total paid (${formatRupee(enrollment.amountPaid)}).`,
      );
      return;
    }
    setLoading(true);
    setError(null);
    const res = await updateEnrollmentStatusAction({
      enrollmentId: enrollment.id,
      status,
      refundAmount: refAmt > 0 ? refAmt : undefined,
      refundMode: refAmt > 0 ? refundMode : undefined,
      notes: statusNotes.trim(),
    });
    setLoading(false);
    if (!res.success) {
      setError(res.error || "Failed to update enrollment status");
      return;
    }
    onSaved();
    onClose();
  };

  const openFeeReceiptWhatsApp = (receipt: {
    amount: number;
    mode: string;
    paidTotal: number;
    pendingRemaining: number;
    dateStr?: string;
  }) => {
    const digits = getPhoneDigits(enrollment.studentPhone);
    if (!digits) return;
    const balanceLine =
      receipt.pendingRemaining > 0
        ? `• Balance Pending: *${formatRupee(receipt.pendingRemaining)}*`
        : `• Status: *Settled in Full*`;
    const dateLine = receipt.dateStr ? `\nDate: ${receipt.dateStr}` : "";
    const msg =
      `Hello ${enrollment.studentName},\n` +
      `Thank you for your payment at *${academyName}*!\n\n` +
      `Fee Payment Receipt (${enrollment.enrollmentNumber})${dateLine}\n` +
      `• Course: ${enrollment.courseName} (${enrollment.batchName})\n` +
      `• Amount Received: *${formatRupee(receipt.amount)}* (${receipt.mode.toUpperCase()})\n` +
      `• Total Paid: ${formatRupee(receipt.paidTotal)} / ${formatRupee(enrollment.netFee)}\n` +
      `${balanceLine}\n\n` +
      `Thank you!`;
    window.open(
      `https://wa.me/${digits}?text=${encodeURIComponent(msg)}`,
      "_blank",
      "noopener,noreferrer",
    );
  };

  const openFeeReminderWhatsApp = () => {
    const digits = getPhoneDigits(enrollment.studentPhone);
    if (!digits) return;
    const dueLine = enrollment.dueDate
      ? `\nDue Date: ${formatDisplayDate(enrollment.dueDate)}`
      : "";
    const msg =
      `Hello ${enrollment.studentName},\n` +
      `Greetings from *${academyName}*! 🎓\n\n` +
      `This is a gentle reminder for your enrollment *${enrollment.enrollmentNumber}* (${enrollment.courseName} — ${enrollment.batchName}):\n` +
      `• Net Course Fee: ${formatRupee(enrollment.netFee)}\n` +
      `• Paid So Far: ${formatRupee(enrollment.amountPaid)}\n` +
      `• Balance Pending: *${formatRupee(enrollment.amountPending)}*${dueLine}\n\n` +
      `Please let us know if you need any assistance. Thank you!`;
    window.open(
      `https://wa.me/${digits}?text=${encodeURIComponent(msg)}`,
      "_blank",
      "noopener,noreferrer",
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
    >
      <div
        className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-galla-line bg-galla-surface shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-start justify-between border-b border-galla-line px-6 py-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="rounded-md bg-galla-teal/10 px-2 py-0.5 font-mono text-xs font-bold text-galla-teal">
                {enrollment.enrollmentNumber}
              </span>
              <span className="rounded-md border border-galla-line px-2 py-0.5 text-[11px] font-semibold uppercase text-galla-ink-soft">
                {enrollment.status}
              </span>
              {enrollment.attendedClasses > 0 && (
                <span className="rounded-md bg-galla-paper px-2 py-0.5 text-[11px] font-semibold text-galla-ink-soft border border-galla-line">
                  Attended: {enrollment.attendedClasses}
                </span>
              )}
            </div>
            <h3 className="mt-1 font-heading text-lg font-bold text-galla-ink">
              {enrollment.studentName}
            </h3>
            <p className="text-xs text-galla-ink-soft">
              {enrollment.courseName} · {enrollment.batchName}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={loading}
            className="rounded-lg p-1.5 text-galla-ink-soft transition hover:bg-galla-paper hover:text-galla-ink"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Fee Summary Bar */}
        <div className="grid grid-cols-3 gap-2 border-b border-galla-line bg-galla-paper/60 px-6 py-3 text-center">
          <div>
            <div className="text-[11px] font-medium text-galla-ink-soft">Net Fee</div>
            <div className="text-sm font-bold text-galla-ink">
              {formatRupee(enrollment.netFee)}
            </div>
          </div>
          <div>
            <div className="text-[11px] font-medium text-galla-ink-soft">Paid</div>
            <div className="text-sm font-bold text-emerald-600">
              {formatRupee(enrollment.amountPaid)}
            </div>
          </div>
          <div>
            <div className="text-[11px] font-medium text-galla-ink-soft">Pending</div>
            <div
              className={`text-sm font-bold ${
                enrollment.amountPending > 0 ? "text-red-600" : "text-galla-ink"
              }`}
            >
              {formatRupee(enrollment.amountPending)}
            </div>
          </div>
        </div>

        {/* Section Tabs */}
        <div className="flex flex-wrap gap-1.5 border-b border-galla-line px-6 py-2.5">
          {((enrollment.status === "active" && enrollment.amountPending > 0) ||
            Boolean(paidReceipt)) && (
            <button
              type="button"
              onClick={() => {
                setSection("collect");
                setError(null);
              }}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                section === "collect"
                  ? "bg-galla-teal text-white"
                  : "text-galla-ink-soft hover:bg-galla-paper hover:text-galla-ink"
              }`}
            >
              <IndianRupee className="h-3.5 w-3.5" />
              Collect Fee
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setSection("ledger");
              setError(null);
            }}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
              section === "ledger"
                ? "bg-galla-teal text-white"
                : "text-galla-ink-soft hover:bg-galla-paper hover:text-galla-ink"
            }`}
          >
            <Receipt className="h-3.5 w-3.5" />
            Fee Ledger ({enrollment.payments.length})
          </button>
          {enrollment.status === "active" && (
            <>
              <button
                type="button"
                onClick={() => {
                  setSection("transfer");
                  setError(null);
                }}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                  section === "transfer"
                    ? "bg-galla-teal text-white"
                    : "text-galla-ink-soft hover:bg-galla-paper hover:text-galla-ink"
                }`}
              >
                <ArrowRightLeft className="h-3.5 w-3.5" />
                Transfer Batch
              </button>
              <button
                type="button"
                onClick={() => {
                  setSection("status");
                  setError(null);
                }}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                  section === "status"
                    ? "bg-galla-teal text-white"
                    : "text-galla-ink-soft hover:bg-galla-paper hover:text-galla-ink"
                }`}
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                Complete / Drop
              </button>
            </>
          )}
        </div>

        <div className="space-y-4 overflow-y-auto px-6 py-5">
          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-600">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {section === "collect" && (
            paidReceipt ? (
              <div className="rounded-2xl border border-emerald-600/30 bg-emerald-500/10 p-5 space-y-4">
                <div className="flex items-start gap-3">
                  <CheckCircle2 className="h-5 w-5 text-emerald-700 shrink-0 mt-0.5" />
                  <div>
                    <h4 className="text-sm font-bold text-emerald-900">
                      Payment Recorded — {formatRupee(paidReceipt.amount)} ({paidReceipt.mode.toUpperCase()})
                    </h4>
                    <p className="text-xs text-emerald-800 mt-1">
                      Total Paid: {formatRupee(paidReceipt.paidTotal)} ·{" "}
                      {paidReceipt.pendingRemaining > 0
                        ? `Remaining Balance: ${formatRupee(paidReceipt.pendingRemaining)}`
                        : "Fees settled in full!"}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-emerald-600/20">
                  <button
                    type="button"
                    onClick={() => openFeeReceiptWhatsApp(paidReceipt)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 cursor-pointer"
                  >
                    <MessageCircle className="h-4 w-4" />
                    Send Fee Receipt on WhatsApp
                  </button>
                  <div className="flex items-center gap-2">
                    {paidReceipt.pendingRemaining > 0 && (
                      <button
                        type="button"
                        onClick={() => setPaidReceipt(null)}
                        className="rounded-xl border border-galla-line bg-galla-surface px-3.5 py-2 text-xs font-semibold text-galla-ink hover:bg-galla-paper cursor-pointer"
                      >
                        Record Another
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={onClose}
                      className="rounded-xl bg-galla-teal px-4 py-2 text-xs font-semibold text-white hover:opacity-95 cursor-pointer"
                    >
                      Done
                    </button>
                  </div>
                </div>
              </div>
            ) : (
            <form onSubmit={handleCollectFee} className="space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-galla-ink-soft">
                    Installment Amount (₹)
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="number"
                      min={1}
                      max={enrollment.amountPending}
                      required
                      value={payAmount}
                      onChange={(e) => setPayAmount(e.target.value)}
                      className="w-full rounded-xl border border-galla-line bg-galla-paper px-3.5 py-2.5 text-sm text-galla-ink outline-none focus:border-galla-teal"
                    />
                    <button
                      type="button"
                      onClick={() => setPayAmount(String(enrollment.amountPending))}
                      className="shrink-0 rounded-xl border border-galla-line px-3 text-xs font-semibold text-galla-teal hover:bg-galla-teal/10"
                    >
                      Full
                    </button>
                  </div>
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-galla-ink-soft">
                    Payment Mode
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    {(["upi", "cash", "card"] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setPayMode(m)}
                        className={`rounded-xl border py-2.5 text-xs font-bold uppercase transition ${
                          payMode === m
                            ? "border-galla-teal bg-galla-teal text-white"
                            : "border-galla-line bg-galla-paper text-galla-ink-soft hover:text-galla-ink"
                        }`}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-galla-ink-soft">
                    Updated Due Date
                  </label>
                  <input
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="w-full rounded-xl border border-galla-line bg-galla-paper px-3.5 py-2.5 text-sm text-galla-ink outline-none focus:border-galla-teal"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-galla-ink-soft">
                    Receipt Notes
                  </label>
                  <input
                    type="text"
                    value={payNotes}
                    onChange={(e) => setPayNotes(e.target.value)}
                    placeholder="e.g., 2nd installment via GPay"
                    className="w-full rounded-xl border border-galla-line bg-galla-paper px-3.5 py-2.5 text-sm text-galla-ink outline-none focus:border-galla-teal"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-galla-line pt-4">
                <button
                  type="button"
                  onClick={openFeeReminderWhatsApp}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-600/30 bg-emerald-500/10 px-3.5 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-500/20"
                >
                  <MessageCircle className="h-4 w-4" />
                  WhatsApp Fee Reminder
                </button>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={onClose}
                    disabled={loading}
                    className="rounded-xl border border-galla-line px-4 py-2 text-sm font-semibold text-galla-ink-soft hover:bg-galla-paper"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={loading}
                    className="inline-flex items-center gap-2 rounded-xl bg-galla-teal px-5 py-2 text-sm font-semibold text-white hover:bg-galla-teal/90 disabled:opacity-50"
                  >
                    {loading && <Loader2 className="h-4 w-4 animate-spin" />}
                    Record Payment
                  </button>
                </div>
              </div>
            </form>
            )
          )}

          {section === "ledger" && (
            <div className="space-y-3">
              {enrollment.payments.length === 0 ? (
                <p className="py-6 text-center text-sm text-galla-ink-soft">
                  No fee payments recorded yet for this enrollment.
                </p>
              ) : (
                <div className="divide-y divide-galla-line rounded-xl border border-galla-line">
                  {enrollment.payments.map((p, idx) => (
                    <div
                      key={`${p.recordedAt}-${idx}`}
                      className="flex items-center justify-between gap-2 px-4 py-3 text-sm"
                    >
                      <div>
                        <div className="font-semibold capitalize text-galla-ink">
                          {p.type.replace("_", " ")} ·{" "}
                          <span className="uppercase">{p.mode}</span>
                        </div>
                        <div className="text-xs text-galla-ink-soft">
                          {formatDisplayDate(p.recordedAt.slice(0, 10))}
                          {p.notes ? ` · ${p.notes}` : ""}
                        </div>
                      </div>
                      <div className="flex items-center gap-2.5 shrink-0">
                        {p.type !== "refund" && (
                          <button
                            type="button"
                            onClick={() =>
                              openFeeReceiptWhatsApp({
                                amount: p.amount,
                                mode: p.mode,
                                paidTotal: enrollment.amountPaid,
                                pendingRemaining: enrollment.amountPending,
                                dateStr: formatDisplayDate(p.recordedAt.slice(0, 10)),
                              })
                            }
                            title="Send WhatsApp Receipt"
                            className="inline-flex items-center gap-1 rounded-lg border border-emerald-600/30 bg-emerald-500/10 px-2 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-500/20 cursor-pointer"
                          >
                            <MessageCircle className="h-3.5 w-3.5" />
                            Receipt
                          </button>
                        )}
                        <span
                          className={`font-bold ${
                            p.type === "refund"
                              ? "text-red-600"
                              : "text-emerald-600"
                          }`}
                        >
                          {p.type === "refund" ? "-" : "+"}
                          {formatRupee(p.amount)}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {enrollment.amountPending > 0 && (
                <div className="flex justify-end pt-2">
                  <button
                    type="button"
                    onClick={openFeeReminderWhatsApp}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-600/30 bg-emerald-500/10 px-4 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-500/20"
                  >
                    <MessageCircle className="h-4 w-4" />
                    Send WhatsApp Fee Reminder
                  </button>
                </div>
              )}
            </div>
          )}

          {section === "transfer" && (
            <form onSubmit={handleTransfer} className="space-y-4">
              {eligibleTargetBatches.length === 0 ? (
                <p className="rounded-xl border border-galla-line bg-galla-paper p-4 text-sm text-galla-ink-soft">
                  No other upcoming or ongoing batches are available for transfer.
                </p>
              ) : (
                <>
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-galla-ink-soft">
                      Destination Batch
                    </label>
                    <select
                      value={targetBatchId}
                      onChange={(e) => setTargetBatchId(e.target.value)}
                      required
                      className="w-full rounded-xl border border-galla-line bg-galla-paper px-3.5 py-2.5 text-sm text-galla-ink outline-none focus:border-galla-teal"
                    >
                      {eligibleTargetBatches.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name} — {b.courseName} ({b.daysOfWeek.join("/")} ·{" "}
                          {formatMinutesTo12h(b.startMinutes)} -{" "}
                          {formatMinutesTo12h(b.endMinutes)})
                        </option>
                      ))}
                    </select>
                  </div>

                  {transferClash && (
                    <div className="flex items-start gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-800">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                      <span>
                        Schedule clash with student&apos;s other active batch:{" "}
                        <strong>{transferClash.name}</strong> (
                        {formatMinutesTo12h(transferClash.startMinutes)} –{" "}
                        {formatMinutesTo12h(transferClash.endMinutes)}).
                      </span>
                    </div>
                  )}

                  {targetSeatFull && (
                    <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-600">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                      <span>Destination batch is full.</span>
                    </div>
                  )}

                  <div>
                    <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-galla-ink-soft">
                      Transfer Reason
                    </label>
                    <input
                      type="text"
                      value={transferNotes}
                      onChange={(e) => setTransferNotes(e.target.value)}
                      placeholder="e.g., Shifted to evening slot"
                      className="w-full rounded-xl border border-galla-line bg-galla-paper px-3.5 py-2.5 text-sm text-galla-ink outline-none focus:border-galla-teal"
                    />
                  </div>

                  <div className="flex justify-end gap-2 border-t border-galla-line pt-4">
                    <button
                      type="button"
                      onClick={onClose}
                      disabled={loading}
                      className="rounded-xl border border-galla-line px-4 py-2 text-sm font-semibold text-galla-ink-soft hover:bg-galla-paper"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={loading || Boolean(transferClash) || targetSeatFull}
                      className="inline-flex items-center gap-2 rounded-xl bg-galla-teal px-5 py-2 text-sm font-semibold text-white hover:bg-galla-teal/90 disabled:opacity-50"
                    >
                      {loading && <Loader2 className="h-4 w-4 animate-spin" />}
                      Transfer Student
                    </button>
                  </div>
                </>
              )}
            </form>
          )}

          {section === "status" && (
            <div className="space-y-4">
              <div className="rounded-2xl border border-emerald-600/25 bg-emerald-500/5 p-4 space-y-3">
                <h4 className="text-sm font-bold text-galla-ink">
                  Mark Course Completed
                </h4>
                <p className="text-xs text-galla-ink-soft">
                  Marks graduation/completion for this batch and frees the seat slot.
                </p>
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => handleUpdateStatus("completed")}
                  className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Mark Completed
                </button>
              </div>

              <div className="rounded-2xl border border-red-200 bg-red-50/60 p-4 space-y-3">
                <h4 className="text-sm font-bold text-red-600">
                  Drop / Withdraw Student
                </h4>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-galla-ink-soft">
                      Fee Refund (₹) — Max {formatRupee(enrollment.amountPaid)}
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={enrollment.amountPaid}
                      value={refundAmount}
                      onChange={(e) => setRefundAmount(e.target.value)}
                      className="w-full rounded-xl border border-galla-line bg-galla-surface px-3.5 py-2 text-sm text-galla-ink outline-none focus:border-galla-teal"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-galla-ink-soft">
                      Refund Mode
                    </label>
                    <select
                      value={refundMode}
                      onChange={(e) =>
                        setRefundMode(e.target.value as "cash" | "upi" | "card")
                      }
                      className="w-full rounded-xl border border-galla-line bg-galla-surface px-3.5 py-2 text-sm text-galla-ink outline-none focus:border-galla-teal"
                    >
                      <option value="upi">UPI</option>
                      <option value="cash">Cash</option>
                      <option value="card">Card</option>
                    </select>
                  </div>
                </div>
                <input
                  type="text"
                  value={statusNotes}
                  onChange={(e) => setStatusNotes(e.target.value)}
                  placeholder="Dropout / completion note..."
                  className="w-full rounded-xl border border-galla-line bg-galla-surface px-3.5 py-2 text-sm text-galla-ink outline-none focus:border-galla-teal"
                />
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => handleUpdateStatus("dropped")}
                  className="inline-flex items-center gap-2 rounded-xl bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-600/90 disabled:opacity-50"
                >
                  {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Confirm Drop Enrollment
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
