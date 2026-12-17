"use client";

import React, { useEffect, useState } from "react";
import {
  X,
  Loader2,
  Clock,
  CalendarOff,
  AlertCircle,
  MessageCircle,
  CheckCircle2,
  Send,
  RotateCcw,
} from "lucide-react";
import { useUiLayer } from "@/lib/ui/layer-stack";
import {
  declareTodayHolidayAction,
  updateTodayBatchScheduleAction,
  type AcademyStudentAlertRecipient,
} from "@/app/academy/actions";
import {
  formatMinutesTo12h,
  getEffectiveBatchSlotForDate,
} from "@/lib/academy/schedule";
import type { AcademyBatchRow } from "@/types/academy";

interface Props {
  isOpen: boolean;
  mode: "reschedule" | "holiday";
  batch: AcademyBatchRow | null;
  todayBatches: AcademyBatchRow[];
  todayYmd: string;
  todayLabel: string;
  whatsappAutomated: boolean;
  onClose: () => void;
  onSaved: () => void;
}

interface DispatchSummary {
  automated: boolean;
  restored?: boolean;
  totalStudents: number;
  sentCount: number;
  failedCount: number;
  haltReason: string | null;
  manualLinks: AcademyStudentAlertRecipient[];
}

export function TodayScheduleModal({
  isOpen,
  mode,
  batch,
  todayBatches,
  todayYmd,
  todayLabel,
  whatsappAutomated,
  onClose,
  onSaved,
}: Props) {
  const [startTime, setStartTime] = useState("10:00");
  const [endTime, setEndTime] = useState("13:00");
  const [reason, setReason] = useState("");
  const [declareAllToday, setDeclareAllToday] = useState(false);
  const [autoSendWhatsapp, setAutoSendWhatsapp] = useState(whatsappAutomated);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<DispatchSummary | null>(null);

  useUiLayer(isOpen, onClose, { disabled: loading });

  useEffect(() => {
    if (!isOpen) return;
    if (mode === "reschedule" && batch) {
      const effective = getEffectiveBatchSlotForDate(batch, todayYmd);
      setStartTime(effective.startTime);
      setEndTime(effective.endTime);
      setReason(effective.overrideType === "rescheduled" ? effective.reason : "");
    } else {
      setDeclareAllToday(!batch);
      setReason("Public / Academy Holiday");
    }
    setAutoSendWhatsapp(whatsappAutomated);
    setError(null);
    setResult(null);
  }, [isOpen, mode, batch, todayYmd, whatsappAutomated]);

  if (!isOpen) return null;

  const isSingleBatchHoliday =
    mode === "holiday" &&
    batch &&
    !declareAllToday &&
    getEffectiveBatchSlotForDate(batch, todayYmd).overrideType === "holiday";

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    if (mode === "reschedule") {
      if (!batch) {
        setLoading(false);
        return;
      }
      const res = await updateTodayBatchScheduleAction({
        batchId: batch.id,
        startTime,
        endTime,
        reason: reason.trim(),
        autoSendWhatsapp,
      });
      setLoading(false);
      if (!res.success || !("manualLinks" in res)) {
        setError(res.error || "Unable to update today's class timing.");
        return;
      }
      onSaved();
      if (res.manualLinks.length === 0) {
        onClose();
        return;
      }
      setResult({
        automated: res.automated,
        totalStudents: res.totalStudents,
        sentCount: res.sentCount,
        failedCount: res.failedCount,
        haltReason: res.haltReason,
        manualLinks: res.manualLinks,
      });
      return;
    }

    // Holiday declaration
    const targetIds = declareAllToday
      ? todayBatches.map((b) => b.id)
      : batch
        ? [batch.id]
        : [];
    const res = await declareTodayHolidayAction({
      batchIds: targetIds,
      declareAllToday,
      restoreScheduled: false,
      reason: reason.trim(),
      autoSendWhatsapp,
    });
    setLoading(false);
    if (!res.success || !("manualLinks" in res)) {
      setError(res.error || "Unable to declare holiday for today.");
      return;
    }
    onSaved();
    if (res.manualLinks.length === 0) {
      onClose();
      return;
    }
    setResult({
      automated: res.automated,
      restored: res.restored,
      totalStudents: res.totalStudents,
      sentCount: res.sentCount,
      failedCount: res.failedCount,
      haltReason: res.haltReason,
      manualLinks: res.manualLinks,
    });
  };

  const handleRestoreNormalSlot = async () => {
    setLoading(true);
    setError(null);
    const targetIds = declareAllToday
      ? todayBatches.map((b) => b.id)
      : batch
        ? [batch.id]
        : [];
    const res = await declareTodayHolidayAction({
      batchIds: targetIds,
      declareAllToday,
      restoreScheduled: true,
      autoSendWhatsapp: false,
    });
    setLoading(false);
    if (!res.success) {
      setError(res.error || "Unable to restore scheduled class.");
      return;
    }
    onSaved();
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      onClick={() => !loading && onClose()}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-galla-line bg-galla-surface shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-galla-line px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div
              className={`flex h-9 w-9 items-center justify-center rounded-xl ${
                mode === "holiday"
                  ? "bg-amber-500/10 text-amber-700"
                  : "bg-galla-teal-soft text-galla-teal"
              }`}
            >
              {mode === "holiday" ? (
                <CalendarOff className="h-5 w-5" />
              ) : (
                <Clock className="h-5 w-5" />
              )}
            </div>
            <div>
              <h3 className="font-heading text-base font-bold text-galla-ink">
                {mode === "reschedule"
                  ? `Change Today's Class Time (${todayLabel})`
                  : `Declare Today Holiday (${todayLabel})`}
              </h3>
              <p className="text-xs text-galla-ink-soft">
                {batch && !declareAllToday
                  ? `${batch.name} · Normal: ${formatMinutesTo12h(batch.startMinutes)} – ${formatMinutesTo12h(batch.endMinutes)}`
                  : `Applies to ${todayBatches.length} class${todayBatches.length === 1 ? "" : "es"} scheduled today`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={loading}
            className="rounded-lg p-1.5 text-galla-ink-soft hover:bg-galla-paper"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="overflow-y-auto px-6 py-5 space-y-4">
          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {result ? (
            <div className="space-y-4">
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 space-y-1.5">
                <div className="flex items-center gap-2 text-sm font-bold text-emerald-800">
                  <CheckCircle2 className="h-4 w-4" />
                  <span>
                    {mode === "reschedule"
                      ? "Today's batch timing updated."
                      : "Today's holiday status saved."}
                  </span>
                </div>
                {result.automated && !result.haltReason ? (
                  <p className="text-xs text-emerald-700">
                    WhatsApp API sent automatically: <strong>{result.sentCount}</strong> delivered
                    {result.failedCount > 0 ? `, ${result.failedCount} failed` : ""}.
                  </p>
                ) : result.haltReason ? (
                  <p className="text-xs font-medium text-amber-800">
                    {result.haltReason}
                  </p>
                ) : (
                  <p className="text-xs text-emerald-800">
                    Meta WhatsApp API is not enabled on this account — click any student below to send their pre-filled message on WhatsApp.
                  </p>
                )}
              </div>

              {(!result.automated || result.failedCount > 0) &&
                result.manualLinks.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-xs font-bold uppercase tracking-wider text-galla-ink-soft">
                      Send Message on WhatsApp ({result.manualLinks.length} student
                      {result.manualLinks.length === 1 ? "" : "s"})
                    </p>
                    <div className="max-h-64 overflow-y-auto divide-y divide-galla-line rounded-xl border border-galla-line">
                      {result.manualLinks.map((rec) => (
                        <div
                          key={rec.studentId}
                          className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="font-semibold text-galla-ink truncate">
                              {rec.studentName}
                            </p>
                            <p className="text-galla-ink-soft">{rec.studentPhone}</p>
                          </div>
                          <a
                            href={rec.waUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                          >
                            <MessageCircle className="h-3.5 w-3.5" />
                            Send WhatsApp
                          </a>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

              <div className="flex justify-end pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-xl bg-galla-teal px-5 py-2 text-xs font-semibold text-white hover:opacity-95 cursor-pointer"
                >
                  Done
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {mode === "reschedule" ? (
                <>
                  <div className="rounded-xl border border-galla-line bg-galla-paper/60 px-3.5 py-2.5 text-xs text-galla-ink-soft">
                    Updates timing for <strong>today ({todayLabel}) only</strong>. Other days keep their regular schedule.
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-galla-ink-soft">
                        Today Start Time
                      </label>
                      <input
                        type="time"
                        required
                        value={startTime}
                        onChange={(e) => setStartTime(e.target.value)}
                        className="w-full rounded-xl border border-galla-line bg-galla-paper px-3 py-2 text-sm text-galla-ink outline-none focus:border-galla-teal"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-galla-ink-soft">
                        Today End Time
                      </label>
                      <input
                        type="time"
                        required
                        value={endTime}
                        onChange={(e) => setEndTime(e.target.value)}
                        className="w-full rounded-xl border border-galla-line bg-galla-paper px-3 py-2 text-sm text-galla-ink outline-none focus:border-galla-teal"
                      />
                    </div>
                  </div>
                </>
              ) : (
                batch && (
                  <div className="flex gap-2 rounded-xl border border-galla-line bg-galla-paper p-1">
                    <button
                      type="button"
                      onClick={() => setDeclareAllToday(false)}
                      className={`flex-1 rounded-lg py-2 text-xs font-semibold cursor-pointer ${
                        !declareAllToday
                          ? "bg-galla-ink text-white"
                          : "text-galla-ink-soft hover:text-galla-ink"
                      }`}
                    >
                      Only {batch.name}
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeclareAllToday(true)}
                      className={`flex-1 rounded-lg py-2 text-xs font-semibold cursor-pointer ${
                        declareAllToday
                          ? "bg-galla-ink text-white"
                          : "text-galla-ink-soft hover:text-galla-ink"
                      }`}
                    >
                      All Today&apos;s Classes ({todayBatches.length})
                    </button>
                  </div>
                )
              )}

              <div>
                <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-galla-ink-soft">
                  {mode === "holiday" ? "Holiday Reason" : "Reason (Optional)"}
                </label>
                <input
                  type="text"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder={
                    mode === "holiday"
                      ? "e.g., Public Holiday, Bridal Booking Day, Salon Event..."
                      : "e.g., Tutor request, Model availability..."
                  }
                  className="w-full rounded-xl border border-galla-line bg-galla-paper px-3.5 py-2.5 text-sm text-galla-ink outline-none focus:border-galla-teal"
                />
              </div>

              <label className="flex items-start gap-2.5 rounded-xl border border-galla-line bg-galla-paper/60 p-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoSendWhatsapp}
                  onChange={(e) => setAutoSendWhatsapp(e.target.checked)}
                  className="mt-0.5 accent-galla-teal"
                />
                <div className="text-xs">
                  <div className="font-semibold text-galla-ink flex items-center gap-1.5">
                    <Send className="h-3.5 w-3.5 text-galla-teal" />
                    {whatsappAutomated
                      ? "Auto-send WhatsApp alerts to all enrolled students"
                      : "Prepare WhatsApp alert messages for enrolled students"}
                  </div>
                  <p className="text-galla-ink-soft mt-0.5">
                    {whatsappAutomated
                      ? "WhatsApp add-on & Meta Business API are active — students will be messaged automatically."
                      : "Automated bulk WhatsApp requires the WhatsApp Offer Broadcasts add-on + Meta WABA setup — 1-click WhatsApp links will be shown after saving."}
                  </p>
                </div>
              </label>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-galla-line pt-4">
                {(isSingleBatchHoliday ||
                  (mode === "reschedule" &&
                    batch &&
                    getEffectiveBatchSlotForDate(batch, todayYmd).overrideType ===
                      "rescheduled")) ? (
                  <button
                    type="button"
                    disabled={loading}
                    onClick={handleRestoreNormalSlot}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-galla-line px-3 py-2 text-xs font-semibold text-galla-ink hover:bg-galla-paper cursor-pointer"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Restore Normal Slot
                  </button>
                ) : (
                  <span />
                )}

                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={loading}
                    onClick={onClose}
                    className="rounded-xl border border-galla-line px-4 py-2 text-xs font-semibold text-galla-ink-soft hover:bg-galla-paper cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={loading}
                    className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white cursor-pointer disabled:opacity-50 ${
                      mode === "holiday"
                        ? "bg-amber-600 hover:bg-amber-700"
                        : "bg-galla-teal hover:opacity-95"
                    }`}
                  >
                    {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    {mode === "reschedule"
                      ? "Save Today's Time"
                      : "Declare Holiday"}
                  </button>
                </div>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
