"use client";

import React, { useEffect, useState } from "react";
import {
  X,
  Loader2,
  ClipboardCheck,
  AlertCircle,
  Check,
} from "lucide-react";
import { useUiLayer } from "@/lib/ui/layer-stack";
import { saveTodayBatchAttendanceAction } from "@/app/academy/actions";
import { formatDisplayDate } from "@/lib/utils";
import type { AcademyBatchRow, AcademyEnrollmentRow } from "@/types/academy";

interface Props {
  isOpen: boolean;
  batch: AcademyBatchRow | null;
  enrollments: AcademyEnrollmentRow[];
  todayYmd: string;
  initialDateYmd?: string;
  onClose: () => void;
  onSaved: (presentCount: number, dateYmd: string) => void;
}

export function TodayAttendanceModal({
  isOpen,
  batch,
  enrollments,
  todayYmd,
  initialDateYmd,
  onClose,
  onSaved,
}: Props) {
  const [dateYmd, setDateYmd] = useState(todayYmd);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useUiLayer(isOpen, onClose, { disabled: loading });

  const batchEnrollments = React.useMemo(() => {
    if (!batch) return [];
    return enrollments.filter(
      (e) =>
        e.batchId === batch.id &&
        (e.status === "active" || e.status === "completed"),
    );
  }, [batch, enrollments]);

  useEffect(() => {
    if (!isOpen || !batch) return;
    const startDate = initialDateYmd || todayYmd;
    setDateYmd(startDate);
    const existing = (batch.attendanceRecords || []).find(
      (r) => r.dateYmd === startDate,
    );
    setSelectedIds(existing ? existing.presentEnrollmentIds : []);
    setError(null);
  }, [isOpen, batch, initialDateYmd, todayYmd]);

  if (!isOpen || !batch) return null;

  const selectedSet = new Set(selectedIds);
  const hasSavedRecordForDate = Boolean(
    (batch.attendanceRecords || []).find((r) => r.dateYmd === dateYmd),
  );

  const handleDateChange = (nextDate: string) => {
    if (!nextDate) return;
    const clamped = nextDate > todayYmd ? todayYmd : nextDate;
    setDateYmd(clamped);
    const existing = (batch.attendanceRecords || []).find(
      (r) => r.dateYmd === clamped,
    );
    setSelectedIds(existing ? existing.presentEnrollmentIds : []);
    setError(null);
  };

  const toggleStudent = (enrollmentId: string) => {
    setSelectedIds((prev) =>
      prev.includes(enrollmentId)
        ? prev.filter((id) => id !== enrollmentId)
        : [...prev, enrollmentId],
    );
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    const res = await saveTodayBatchAttendanceAction({
      batchId: batch.id,
      dateYmd,
      presentEnrollmentIds: selectedIds,
    });
    setLoading(false);
    if (!res.success) {
      setError(res.error || "Unable to save attendance.");
      return;
    }
    onSaved(res.presentCount ?? selectedIds.length, dateYmd);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
      <div className="flex max-h-[88vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-galla-line bg-galla-surface shadow-2xl">
        <div className="flex items-start justify-between border-b border-galla-line px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-galla-teal/10 text-galla-teal">
              <ClipboardCheck className="h-5 w-5" />
            </div>
            <div>
              <h3 className="font-heading text-base font-bold text-galla-ink">
                Class Attendance ({formatDisplayDate(dateYmd)})
              </h3>
              <p className="text-xs text-galla-ink-soft">
                {batch.name} · {batch.courseName}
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

        <form onSubmit={handleSave} className="flex flex-col overflow-hidden">
          <div className="flex-1 space-y-3 overflow-y-auto px-6 py-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-galla-line bg-galla-paper/60 px-3.5 py-2.5">
              <div className="flex items-center gap-2">
                <label className="text-xs font-semibold text-galla-ink-soft">
                  Class Date:
                </label>
                <input
                  type="date"
                  max={todayYmd}
                  min={batch.startDate <= todayYmd ? batch.startDate : undefined}
                  value={dateYmd}
                  onChange={(e) => handleDateChange(e.target.value)}
                  className="rounded-lg border border-galla-line bg-galla-surface px-2.5 py-1 text-xs font-semibold text-galla-ink outline-none focus:border-galla-teal"
                />
              </div>
              <span
                className={`rounded-md px-2 py-0.5 text-[10.5px] font-bold uppercase ${
                  hasSavedRecordForDate
                    ? "bg-emerald-100 text-emerald-800"
                    : "bg-slate-100 text-slate-600"
                }`}
              >
                {hasSavedRecordForDate ? "Saved" : "Not Recorded"}
              </span>
            </div>

            <div className="flex items-center justify-between text-xs text-galla-ink-soft">
              <span>
                Optional check-in —{" "}
                <strong className="text-galla-ink">
                  {selectedIds.length} / {batchEnrollments.length}
                </strong>{" "}
                present
              </span>
              {batchEnrollments.length > 0 && (
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedIds(batchEnrollments.map((e) => e.id))
                    }
                    className="font-semibold text-galla-teal hover:underline cursor-pointer"
                  >
                    Mark All
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedIds([])}
                    className="font-semibold text-galla-ink-soft hover:underline cursor-pointer"
                  >
                    Clear
                  </button>
                </div>
              )}
            </div>

            {error && (
              <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {batchEnrollments.length === 0 ? (
              <p className="rounded-xl border border-dashed border-galla-line p-6 text-center text-sm text-galla-ink-soft">
                No students enrolled in this batch yet.
              </p>
            ) : (
              <div className="divide-y divide-galla-line rounded-xl border border-galla-line">
                {batchEnrollments.map((enr) => {
                  const checked = selectedSet.has(enr.id);
                  return (
                    <button
                      key={enr.id}
                      type="button"
                      onClick={() => toggleStudent(enr.id)}
                      className={`w-full flex items-center justify-between px-4 py-3 text-left transition cursor-pointer ${
                        checked ? "bg-galla-teal/5" : "hover:bg-galla-paper/60"
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-galla-ink truncate">
                          {enr.studentName}
                        </div>
                        <div className="text-xs text-galla-ink-soft">
                          {enr.enrollmentNumber}
                          {enr.attendedClasses > 0
                            ? ` · ${enr.attendedClasses} attended total`
                            : ""}
                        </div>
                      </div>
                      <span
                        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition ${
                          checked
                            ? "border-galla-teal bg-galla-teal text-white"
                            : "border-galla-line bg-galla-surface"
                        }`}
                      >
                        {checked && <Check className="h-3.5 w-3.5" />}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2 border-t border-galla-line px-6 py-4">
            <button
              type="button"
              onClick={onClose}
              disabled={loading}
              className="rounded-xl border border-galla-line px-4 py-2 text-xs font-semibold text-galla-ink-soft hover:bg-galla-paper cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading || batchEnrollments.length === 0}
              className="inline-flex items-center gap-1.5 rounded-xl bg-galla-teal px-4 py-2 text-xs font-semibold text-white hover:opacity-95 disabled:opacity-50 cursor-pointer"
            >
              {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Save Attendance
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
