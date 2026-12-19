"use client";

import React, { useEffect, useMemo, useState } from "react";
import { X, Loader2, CalendarClock, AlertCircle, AlertTriangle, Clock } from "lucide-react";
import { useUiLayer } from "@/lib/ui/layer-stack";
import {
  saveAcademyBatchAction,
  toggleAcademyBatchCancelAction,
} from "@/app/academy/actions";
import {
  ACADEMY_WEEKDAYS,
  computeBatchStatus,
  formatMinutesTo12h,
  parseTimeToMinutes,
  schedulesOverlap,
} from "@/lib/academy/schedule";
import type {
  AcademyBatchRow,
  AcademyCourseRow,
  AcademyTutorRow,
} from "@/types/academy";

interface Props {
  isOpen: boolean;
  batchToEdit: AcademyBatchRow | null;
  defaultCourseId?: string;
  courses: AcademyCourseRow[];
  tutors: AcademyTutorRow[];
  existingBatches: AcademyBatchRow[];
  onClose: () => void;
  onSaved: () => void;
}

export function BatchModal({
  isOpen,
  batchToEdit,
  defaultCourseId,
  courses,
  tutors,
  existingBatches,
  onClose,
  onSaved,
}: Props) {
  const [courseId, setCourseId] = useState("");
  const [tutorId, setTutorId] = useState("");
  const [name, setName] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [daysOfWeek, setDaysOfWeek] = useState<string[]>(["Mon", "Tue", "Wed", "Thu", "Fri"]);
  const [startTime, setStartTime] = useState("10:00");
  const [endTime, setEndTime] = useState("13:00");
  const [customDayTimes, setCustomDayTimes] = useState<
    Record<string, { startTime: string; endTime: string }>
  >({});
  const [showCustomDays, setShowCustomDays] = useState(false);
  const [maxSeats, setMaxSeats] = useState("");
  const [batchFee, setBatchFee] = useState("");
  const [status, setStatus] = useState<AcademyBatchRow["status"]>("upcoming");
  const [notes, setNotes] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useUiLayer(isOpen, onClose, { disabled: loading });

  useEffect(() => {
    if (!isOpen) return;
    if (batchToEdit) {
      setCourseId(batchToEdit.courseId);
      setTutorId(batchToEdit.tutorId);
      setName(batchToEdit.name);
      setStartDate(batchToEdit.startDate);
      setEndDate(batchToEdit.endDate);
      setDaysOfWeek(batchToEdit.daysOfWeek);
      setStartTime(batchToEdit.startTime);
      setEndTime(batchToEdit.endTime);
      const nextCustom: Record<string, { startTime: string; endTime: string }> = {};
      for (const ds of batchToEdit.daySchedules || []) {
        nextCustom[ds.day] = { startTime: ds.startTime, endTime: ds.endTime };
      }
      setCustomDayTimes(nextCustom);
      setShowCustomDays(Object.keys(nextCustom).length > 0);
      setMaxSeats(batchToEdit.maxSeats ? String(batchToEdit.maxSeats) : "");
      setBatchFee(String(batchToEdit.batchFee));
      setStatus(batchToEdit.status);
      setNotes(batchToEdit.notes || "");
    } else {
      const initialCourse =
        courses.find((c) => c.id === defaultCourseId) || courses[0];
      const today = new Date().toISOString().slice(0, 10);
      const nextMonth = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)
        .toISOString()
        .slice(0, 10);
      setCourseId(initialCourse?.id || "");
      setTutorId(initialCourse?.defaultTutorId || tutors[0]?.id || "");
      setName(initialCourse ? `${initialCourse.name} — Morning` : "");
      setStartDate(today);
      setEndDate(nextMonth);
      setDaysOfWeek(["Mon", "Tue", "Wed", "Thu", "Fri"]);
      setStartTime("10:00");
      setEndTime("13:00");
      setCustomDayTimes({});
      setShowCustomDays(false);
      setMaxSeats("");
      setBatchFee(initialCourse ? String(initialCourse.courseFee) : "0");
      setStatus("upcoming");
      setNotes("");
    }
    setError(null);
  }, [isOpen, batchToEdit, defaultCourseId, courses, tutors]);

  const normalizedDaySchedules = useMemo(() => {
    const out: Array<{
      day: string;
      startTime: string;
      endTime: string;
      startMinutes: number;
      endMinutes: number;
    }> = [];
    for (const day of daysOfWeek) {
      const slot = customDayTimes[day];
      if (!slot) continue;
      const ds = parseTimeToMinutes(slot.startTime);
      const de = parseTimeToMinutes(slot.endTime);
      if (ds !== null && de !== null && de > ds) {
        out.push({
          day,
          startTime: slot.startTime,
          endTime: slot.endTime,
          startMinutes: ds,
          endMinutes: de,
        });
      }
    }
    return out;
  }, [daysOfWeek, customDayTimes]);

  const invalidCustomDay = useMemo(() => {
    for (const day of daysOfWeek) {
      const slot = customDayTimes[day];
      if (!slot) continue;
      const ds = parseTimeToMinutes(slot.startTime);
      const de = parseTimeToMinutes(slot.endTime);
      if (ds === null || de === null || de <= ds) return day;
    }
    return null;
  }, [daysOfWeek, customDayTimes]);

  // Live Tutor Overlap Preview
  const tutorConflict = useMemo(() => {
    if (!tutorId || !startDate || !endDate || daysOfWeek.length === 0) return null;
    if (status === "completed" || status === "cancelled") return null;
    const s = parseTimeToMinutes(startTime);
    const e = parseTimeToMinutes(endTime);
    if (s === null || e === null || e <= s) return null;

    return existingBatches.find((b) => {
      if (batchToEdit && b.id === batchToEdit.id) return false;
      if (b.tutorId !== tutorId) return false;
      if (b.status !== "upcoming" && b.status !== "ongoing") return false;
      return schedulesOverlap(
        {
          startDate,
          endDate,
          daysOfWeek,
          startMinutes: s,
          endMinutes: e,
          daySchedules: normalizedDaySchedules,
        },
        b,
      );
    }) || null;
  }, [tutorId, startDate, endDate, daysOfWeek, startTime, endTime, normalizedDaySchedules, status, existingBatches, batchToEdit]);

  if (!isOpen) return null;

  const toggleDay = (day: string) => {
    setDaysOfWeek((prev) => {
      const next = prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day];
      if (prev.includes(day)) {
        setCustomDayTimes((c) => {
          if (!c[day]) return c;
          const copy = { ...c };
          delete copy[day];
          return copy;
        });
      }
      return next;
    });
  };

  const toggleCustomDayTime = (day: string) => {
    setCustomDayTimes((prev) => {
      if (prev[day]) {
        const copy = { ...prev };
        delete copy[day];
        return copy;
      }
      return { ...prev, [day]: { startTime, endTime } };
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (invalidCustomDay) {
      setError(`End time must be after start time for ${invalidCustomDay}.`);
      return;
    }
    setLoading(true);
    setError(null);
    const res = await saveAcademyBatchAction({
      id: batchToEdit?.id,
      courseId,
      tutorId,
      name: name.trim(),
      startDate,
      endDate,
      daysOfWeek,
      startTime,
      endTime,
      daySchedules: normalizedDaySchedules.map((item) => ({
        day: item.day,
        startTime: item.startTime,
        endTime: item.endTime,
      })),
      maxSeats: maxSeats ? Math.max(1, parseInt(maxSeats, 10) || 1) : null,
      batchFee: Math.max(0, Number(batchFee) || 0),
      status: batchToEdit?.status === "cancelled" ? "cancelled" : undefined,
      notes: notes.trim(),
    });
    setLoading(false);
    if (res.success) {
      onSaved();
      onClose();
    } else {
      setError(res.error || "Unable to save batch.");
    }
  };

  const autoStatus = computeBatchStatus(
    startDate || new Date(),
    endDate || new Date(),
    status === "cancelled" ? "cancelled" : null,
  );

  const handleToggleCancel = async () => {
    if (!batchToEdit) return;
    const isCurrentlyCancelled = status === "cancelled";
    setLoading(true);
    setError(null);
    const res = await toggleAcademyBatchCancelAction({
      batchId: batchToEdit.id,
      cancel: !isCurrentlyCancelled,
    });
    setLoading(false);
    if (res.success) {
      onSaved();
      onClose();
    } else {
      setError(res.error || "Unable to update batch status.");
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs"
    >
      <div
        className="w-full max-w-2xl max-h-[90dvh] flex flex-col rounded-[8px] border border-galla-line bg-galla-surface shadow-xl overflow-hidden"
      >
        <div className="flex items-center justify-between border-b border-galla-line px-5 py-4 bg-galla-paper/30">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-[5px] bg-galla-teal-soft text-galla-teal">
              <CalendarClock className="h-4 w-4" />
            </div>
            <h3 className="text-[15px] font-bold text-galla-ink font-heading">
              {batchToEdit ? "Edit Batch & Schedule" : "Create Course Batch"}
            </h3>
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={onClose}
            className="h-8 w-8 rounded-[5px] border border-galla-line flex items-center justify-center text-galla-ink hover:bg-galla-paper cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 overflow-y-auto">
          {error && (
            <div className="flex items-center gap-2 p-2.5 rounded-[5px] bg-red-50 border border-red-200 text-[12.5px] text-red-700">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {tutorConflict && (
            <div className="flex items-start gap-2 p-3 rounded-[5px] bg-amber-50 border border-amber-300 text-[12px] text-amber-900">
              <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
              <span>
                Schedule clash detected: Tutor is already teaching{" "}
                <strong>{tutorConflict.name}</strong> ({tutorConflict.daysOfWeek.join(", ")} •{" "}
                {formatMinutesTo12h(tutorConflict.startMinutes)}–
                {formatMinutesTo12h(tutorConflict.endMinutes)}).
              </span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wide text-galla-ink-soft mb-1">
                Course <span className="text-red-500">*</span>
              </label>
              <select
                required
                value={courseId}
                onChange={(e) => {
                  const cid = e.target.value;
                  setCourseId(cid);
                  const found = courses.find((c) => c.id === cid);
                  if (found && !batchToEdit) {
                    setBatchFee(String(found.courseFee));
                    if (found.defaultTutorId) setTutorId(found.defaultTutorId);
                    if (!name.trim()) setName(`${found.name} — Batch`);
                  }
                }}
                className="w-full rounded-[5px] border border-galla-line bg-galla-paper px-3 py-2 text-[13px]"
              >
                <option value="">Select course...</option>
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} (₹{c.courseFee.toLocaleString("en-IN")})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wide text-galla-ink-soft mb-1">
                Assigned Tutor <span className="text-red-500">*</span>
              </label>
              <select
                required
                value={tutorId}
                onChange={(e) => setTutorId(e.target.value)}
                className="w-full rounded-[5px] border border-galla-line bg-galla-paper px-3 py-2 text-[13px]"
              >
                <option value="">Select tutor...</option>
                {tutors.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wide text-galla-ink-soft mb-1">
              Batch Title <span className="text-red-500">*</span>
            </label>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Jan Morning Bridal Batch"
              className="w-full rounded-[5px] border border-galla-line bg-galla-paper px-3 py-2 text-[13.5px]"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wide text-galla-ink-soft mb-1">
                Start Date
              </label>
              <input
                type="date"
                required
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full rounded-[5px] border border-galla-line bg-galla-paper px-3 py-2 text-[13px]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wide text-galla-ink-soft mb-1">
                End Date
              </label>
              <input
                type="date"
                required
                value={endDate}
                min={startDate || undefined}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full rounded-[5px] border border-galla-line bg-galla-paper px-3 py-2 text-[13px]"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wide text-galla-ink-soft mb-1.5">
              Class Days
            </label>
            <div className="flex flex-wrap gap-1.5">
              {ACADEMY_WEEKDAYS.map((day) => {
                const active = daysOfWeek.includes(day);
                return (
                  <button
                    key={day}
                    type="button"
                    onClick={() => toggleDay(day)}
                    className={`px-2.5 py-1 rounded-[5px] border text-[12px] font-semibold cursor-pointer transition-colors ${
                      active
                        ? "border-galla-teal bg-galla-teal text-white"
                        : "border-galla-line bg-galla-paper text-galla-ink-soft hover:text-galla-ink"
                    }`}
                  >
                    {day}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wide text-galla-ink-soft mb-1">
                Start Time
              </label>
              <input
                type="time"
                required
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="w-full rounded-[5px] border border-galla-line bg-galla-paper px-2.5 py-2 text-[13px]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wide text-galla-ink-soft mb-1">
                End Time
              </label>
              <input
                type="time"
                required
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                className="w-full rounded-[5px] border border-galla-line bg-galla-paper px-2.5 py-2 text-[13px]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wide text-galla-ink-soft mb-1">
                Batch Fee (₹)
              </label>
              <input
                type="number"
                min={0}
                required
                value={batchFee}
                onChange={(e) => setBatchFee(e.target.value)}
                className="w-full rounded-[5px] border border-galla-line bg-galla-paper px-2.5 py-2 font-mono text-[13px]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wide text-galla-ink-soft mb-1">
                Max Seats
              </label>
              <input
                type="number"
                min={1}
                value={maxSeats}
                onChange={(e) => setMaxSeats(e.target.value)}
                placeholder="Open"
                className="w-full rounded-[5px] border border-galla-line bg-galla-paper px-2.5 py-2 font-mono text-[13px]"
              />
            </div>
          </div>

          {/* Optional Different Time for Specific Class Days */}
          {daysOfWeek.length > 0 && (
            <div className="rounded-[6px] border border-galla-line bg-galla-paper/40 p-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-[11.5px] font-semibold text-galla-ink">
                  <Clock className="h-3.5 w-3.5 text-galla-teal" />
                  <span>
                    Different Time on Specific Days
                    {Object.keys(customDayTimes).length > 0
                      ? ` (${Object.keys(customDayTimes).length} customized)`
                      : " (Optional)"}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowCustomDays((v) => !v)}
                  className="text-[11.5px] font-semibold text-galla-teal hover:underline cursor-pointer"
                >
                  {showCustomDays ? "Hide" : "Customize Day Times"}
                </button>
              </div>

              {showCustomDays && (
                <div className="space-y-2.5 pt-1">
                  <div className="flex flex-wrap gap-1.5">
                    {ACADEMY_WEEKDAYS.filter((d) => daysOfWeek.includes(d)).map((day) => {
                      const isCustom = Boolean(customDayTimes[day]);
                      return (
                        <button
                          key={day}
                          type="button"
                          onClick={() => toggleCustomDayTime(day)}
                          className={`px-2 py-1 rounded-[5px] border text-[11px] font-semibold cursor-pointer transition-colors ${
                            isCustom
                              ? "border-galla-teal bg-galla-teal-soft text-galla-teal"
                              : "border-galla-line bg-galla-surface text-galla-ink-soft hover:text-galla-ink"
                          }`}
                        >
                          {isCustom ? `✓ ${day}` : `+ ${day}`}
                        </button>
                      );
                    })}
                  </div>

                  {Object.keys(customDayTimes).length > 0 && (
                    <div className="space-y-2">
                      {ACADEMY_WEEKDAYS.filter(
                        (d) => daysOfWeek.includes(d) && Boolean(customDayTimes[d]),
                      ).map((day) => {
                        const slot = customDayTimes[day];
                        return (
                          <div
                            key={day}
                            className="flex flex-wrap items-center gap-2 rounded-[5px] border border-galla-line bg-galla-surface px-2.5 py-2"
                          >
                            <span className="w-10 text-xs font-bold text-galla-teal">
                              {day}
                            </span>
                            <input
                              type="time"
                              aria-label={`${day} start time`}
                              value={slot.startTime}
                              onChange={(e) =>
                                setCustomDayTimes((prev) => ({
                                  ...prev,
                                  [day]: { ...prev[day], startTime: e.target.value },
                                }))
                              }
                              className="rounded-[5px] border border-galla-line bg-galla-paper px-2 py-1 text-xs"
                            />
                            <span className="text-xs text-galla-ink-soft">to</span>
                            <input
                              type="time"
                              aria-label={`${day} end time`}
                              value={slot.endTime}
                              onChange={(e) =>
                                setCustomDayTimes((prev) => ({
                                  ...prev,
                                  [day]: { ...prev[day], endTime: e.target.value },
                                }))
                              }
                              className="rounded-[5px] border border-galla-line bg-galla-paper px-2 py-1 text-xs"
                            />
                            <button
                              type="button"
                              onClick={() => toggleCustomDayTime(day)}
                              title={`Use default time for ${day}`}
                              className="ml-auto rounded p-1 text-galla-ink-soft hover:bg-galla-paper hover:text-red-600 cursor-pointer"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                  {invalidCustomDay && (
                    <p className="text-[11px] font-medium text-red-600">
                      End time must be after start time for {invalidCustomDay}.
                    </p>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Auto-decided Batch Status & Optional Cancel Control */}
          <div className="rounded-[6px] border border-galla-line bg-galla-paper/60 p-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-galla-ink-soft">
                  Status:
                </span>
                <span
                  className={`rounded px-2 py-0.5 text-[10.5px] font-bold uppercase ${
                    autoStatus === "ongoing"
                      ? "bg-emerald-100 text-emerald-800"
                      : autoStatus === "upcoming"
                        ? "bg-galla-teal-soft text-galla-teal"
                        : autoStatus === "cancelled"
                          ? "bg-red-50 text-red-600"
                          : "bg-slate-100 text-slate-700"
                  }`}
                >
                  {autoStatus}
                </span>
              </div>
              <p className="mt-1 text-[11px] text-galla-ink-soft">
                Upcoming, Ongoing &amp; Completed are auto-decided from Start Date, End Date &amp; Today.
              </p>
            </div>
            {batchToEdit && (
              <button
                type="button"
                disabled={loading}
                onClick={handleToggleCancel}
                className={`rounded-[5px] border px-3 py-1.5 text-[11.5px] font-semibold cursor-pointer transition ${
                  status === "cancelled"
                    ? "border-emerald-600/30 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                    : "border-red-200 bg-red-50 text-red-600 hover:bg-red-100"
                }`}
              >
                {status === "cancelled" ? "Restore Batch" : "Cancel Batch"}
              </button>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-galla-line">
            <button
              type="button"
              disabled={loading}
              onClick={onClose}
              className="rounded-[5px] border border-galla-line px-4 py-2 text-[12.5px] font-medium text-galla-ink-soft hover:bg-galla-paper cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading || Boolean(tutorConflict) || Boolean(invalidCustomDay)}
              className="inline-flex items-center gap-1.5 rounded-[5px] bg-galla-teal px-4 py-2 text-[12.5px] font-semibold text-white hover:opacity-95 cursor-pointer disabled:opacity-50"
            >
              {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>{batchToEdit ? "Save Batch" : "Create Batch"}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
