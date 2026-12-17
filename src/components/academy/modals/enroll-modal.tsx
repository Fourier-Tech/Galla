"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  X,
  Loader2,
  GraduationCap,
  AlertCircle,
  AlertTriangle,
  UserPlus,
  Users,
} from "lucide-react";
import { useUiLayer } from "@/lib/ui/layer-stack";
import { enrollStudentInBatchAction } from "@/app/academy/actions";
import { formatMinutesTo12h, schedulesOverlap } from "@/lib/academy/schedule";
import { formatPhoneInput, formatRupee } from "@/lib/utils";
import type {
  AcademyBatchRow,
  AcademyEnrollmentRow,
  AcademyStudentRow,
} from "@/types/academy";

interface Props {
  isOpen: boolean;
  defaultBatchId?: string;
  defaultStudentId?: string;
  students: AcademyStudentRow[];
  batches: AcademyBatchRow[];
  enrollments: AcademyEnrollmentRow[];
  onClose: () => void;
  onSaved: () => void;
}

export function EnrollModal({
  isOpen,
  defaultBatchId,
  defaultStudentId,
  students,
  batches,
  enrollments,
  onClose,
  onSaved,
}: Props) {
  const [studentMode, setStudentMode] = useState<"existing" | "new">(
    students.length > 0 ? "existing" : "new",
  );
  const [studentId, setStudentId] = useState("");
  const [studentSearch, setStudentSearch] = useState("");
  const [studentName, setStudentName] = useState("");
  const [studentPhone, setStudentPhone] = useState("");
  const [studentEmail, setStudentEmail] = useState("");
  const [studentAddress, setStudentAddress] = useState("");

  const [batchId, setBatchId] = useState("");
  const [agreedFee, setAgreedFee] = useState("");
  const [discount, setDiscount] = useState("0");
  const [initialPaid, setInitialPaid] = useState("0");
  const [paymentMode, setPaymentMode] = useState<"cash" | "upi" | "card">("upi");
  const [dueDate, setDueDate] = useState("");
  const [notes, setNotes] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useUiLayer(isOpen, onClose, { disabled: loading });

  const openBatches = useMemo(
    () => batches.filter((b) => b.status === "upcoming" || b.status === "ongoing"),
    [batches],
  );

  useEffect(() => {
    if (!isOpen) return;
    const hasStudents = students.length > 0;
    const initialMode = defaultStudentId || hasStudents ? "existing" : "new";
    setStudentMode(initialMode);
    setStudentId(defaultStudentId || students[0]?.id || "");
    setStudentSearch("");
    setStudentName("");
    setStudentPhone("");
    setStudentEmail("");
    setStudentAddress("");

    const initialBatch =
      openBatches.find((b) => b.id === defaultBatchId) || openBatches[0];
    setBatchId(initialBatch?.id || "");
    setAgreedFee(initialBatch ? String(initialBatch.batchFee) : "0");
    setDiscount("0");
    setInitialPaid("0");
    setPaymentMode("upi");
    setDueDate("");
    setNotes("");
    setError(null);
  }, [isOpen, defaultBatchId, defaultStudentId, students, openBatches]);

  const selectedBatch = useMemo(
    () => openBatches.find((b) => b.id === batchId) || null,
    [openBatches, batchId],
  );

  const filteredStudents = useMemo(() => {
    const q = studentSearch.trim().toLowerCase();
    if (!q) return students;
    return students.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.phone.toLowerCase().includes(q),
    );
  }, [students, studentSearch]);

  const batchOverlapCheck = (() => {
    if (studentMode !== "existing" || !studentId || !selectedBatch) {
      return { duplicate: false, clash: null as AcademyBatchRow | null };
    }
    const studentEnrollments = enrollments.filter(
      (e) => e.studentId === studentId && e.status === "active",
    );
    if (studentEnrollments.some((e) => e.batchId === selectedBatch.id)) {
      return { duplicate: true, clash: null };
    }
    const batchMap = new Map(batches.map((b) => [b.id, b]));
    for (const enr of studentEnrollments) {
      const otherBatch = batchMap.get(enr.batchId);
      if (!otherBatch) continue;
      if (otherBatch.status === "completed" || otherBatch.status === "cancelled") {
        continue;
      }
      if (
        schedulesOverlap(
          {
            startDate: selectedBatch.startDate,
            endDate: selectedBatch.endDate,
            daysOfWeek: selectedBatch.daysOfWeek,
            startMinutes: selectedBatch.startMinutes,
            endMinutes: selectedBatch.endMinutes,
          },
          {
            startDate: otherBatch.startDate,
            endDate: otherBatch.endDate,
            daysOfWeek: otherBatch.daysOfWeek,
            startMinutes: otherBatch.startMinutes,
            endMinutes: otherBatch.endMinutes,
          },
        )
      ) {
        return { duplicate: false, clash: otherBatch };
      }
    }
    return { duplicate: false, clash: null };
  })();

  const seatFull =
    selectedBatch !== null &&
    selectedBatch.maxSeats !== null &&
    selectedBatch.enrolledCount >= selectedBatch.maxSeats;

  const feeNum = Math.max(0, Number(agreedFee) || 0);
  const discNum = Math.max(0, Number(discount) || 0);
  const netFee = Math.max(0, feeNum - discNum);
  const paidNum = Math.max(0, Number(initialPaid) || 0);
  const pendingAfter = Math.max(0, netFee - paidNum);

  if (!isOpen) return null;

  const handleBatchChange = (nextBatchId: string) => {
    setBatchId(nextBatchId);
    const nextBatch = openBatches.find((b) => b.id === nextBatchId);
    if (nextBatch) {
      setAgreedFee(String(nextBatch.batchFee));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!batchId) {
      setError("Please select an active or upcoming batch.");
      return;
    }
    if (batchOverlapCheck.duplicate) {
      setError("This student is already actively enrolled in the selected batch.");
      return;
    }
    if (batchOverlapCheck.clash) {
      setError(
        `Student schedule overlaps with ${batchOverlapCheck.clash.name} (${formatMinutesTo12h(batchOverlapCheck.clash.startMinutes)} - ${formatMinutesTo12h(batchOverlapCheck.clash.endMinutes)}).`,
      );
      return;
    }
    if (seatFull) {
      setError("This batch has reached maximum capacity.");
      return;
    }
    if (discNum > feeNum) {
      setError("Discount cannot exceed agreed fee.");
      return;
    }
    if (paidNum > netFee) {
      setError("Initial payment cannot exceed net payable fee.");
      return;
    }

    setLoading(true);
    setError(null);

    const res = await enrollStudentInBatchAction({
      studentId: studentMode === "existing" ? studentId : undefined,
      studentName: studentMode === "new" ? studentName.trim() : undefined,
      studentPhone: studentMode === "new" ? studentPhone.trim() : undefined,
      studentEmail: studentMode === "new" ? studentEmail.trim() : undefined,
      studentAddress: studentMode === "new" ? studentAddress.trim() : undefined,
      batchId,
      agreedFee: feeNum,
      discount: discNum,
      initialPaid: paidNum,
      paymentMode,
      dueDate: pendingAfter > 0 && dueDate ? dueDate : null,
      notes: notes.trim(),
    });

    setLoading(false);
    if (!res.success) {
      setError(res.error || "Failed to enroll student");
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
        className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-galla-line bg-galla-surface shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-galla-line px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-galla-teal/10 text-galla-teal">
              <GraduationCap className="h-5 w-5" />
            </div>
            <div>
              <h3 className="font-heading text-lg font-bold text-galla-ink">
                Enroll Student in Batch
              </h3>
              <p className="text-xs text-galla-ink-soft">
                Automatic clash guard checks student batch schedules & seat limits.
              </p>
            </div>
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

        <form onSubmit={handleSubmit} className="space-y-4 overflow-y-auto px-6 py-5">
          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-600">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Step 1: Student Selection */}
          <div className="rounded-2xl border border-galla-line bg-galla-paper/50 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-galla-ink-soft">
                1. Student Profile
              </span>
              <div className="inline-flex rounded-xl border border-galla-line bg-galla-surface p-0.5">
                <button
                  type="button"
                  onClick={() => setStudentMode("existing")}
                  disabled={students.length === 0}
                  className={`flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-semibold transition ${
                    studentMode === "existing"
                      ? "bg-galla-teal text-white"
                      : "text-galla-ink-soft hover:text-galla-ink disabled:opacity-40"
                  }`}
                >
                  <Users className="h-3.5 w-3.5" />
                  Existing ({students.length})
                </button>
                <button
                  type="button"
                  onClick={() => setStudentMode("new")}
                  className={`flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-semibold transition ${
                    studentMode === "new"
                      ? "bg-galla-teal text-white"
                      : "text-galla-ink-soft hover:text-galla-ink"
                  }`}
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  New Student
                </button>
              </div>
            </div>

            {studentMode === "existing" ? (
              <div className="space-y-2">
                <input
                  type="text"
                  value={studentSearch}
                  onChange={(e) => setStudentSearch(e.target.value)}
                  placeholder="Filter student by name or phone..."
                  className="w-full rounded-xl border border-galla-line bg-galla-surface px-3.5 py-2 text-sm text-galla-ink outline-none focus:border-galla-teal"
                />
                <select
                  value={studentId}
                  onChange={(e) => setStudentId(e.target.value)}
                  required
                  className="w-full rounded-xl border border-galla-line bg-galla-surface px-3.5 py-2.5 text-sm text-galla-ink outline-none focus:border-galla-teal"
                >
                  {filteredStudents.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.phone})
                      {s.activeEnrollmentsCount > 0
                        ? ` · ${s.activeEnrollmentsCount} active batch${s.activeEnrollmentsCount > 1 ? "es" : ""}`
                        : ""}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-galla-ink-soft">
                    Full Name <span className="text-red-600">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={studentName}
                    onChange={(e) => setStudentName(e.target.value)}
                    placeholder="e.g., Riya Sharma"
                    className="w-full rounded-xl border border-galla-line bg-galla-surface px-3.5 py-2 text-sm text-galla-ink outline-none focus:border-galla-teal"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-galla-ink-soft">
                    Mobile Phone <span className="text-red-600">*</span>
                  </label>
                  <input
                    type="tel"
                    required
                    value={studentPhone}
                    onChange={(e) => setStudentPhone(formatPhoneInput(e.target.value))}
                    placeholder="e.g., 9876543210"
                    className="w-full rounded-xl border border-galla-line bg-galla-surface px-3.5 py-2 text-sm text-galla-ink outline-none focus:border-galla-teal"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-galla-ink-soft">
                    Email
                  </label>
                  <input
                    type="email"
                    value={studentEmail}
                    onChange={(e) => setStudentEmail(e.target.value)}
                    placeholder="student@email.com"
                    className="w-full rounded-xl border border-galla-line bg-galla-surface px-3.5 py-2 text-sm text-galla-ink outline-none focus:border-galla-teal"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-galla-ink-soft">
                    City / Address
                  </label>
                  <input
                    type="text"
                    value={studentAddress}
                    onChange={(e) => setStudentAddress(e.target.value)}
                    placeholder="Area, City"
                    className="w-full rounded-xl border border-galla-line bg-galla-surface px-3.5 py-2 text-sm text-galla-ink outline-none focus:border-galla-teal"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Step 2: Batch Selection */}
          <div className="space-y-2">
            <label className="block text-xs font-bold uppercase tracking-wider text-galla-ink-soft">
              2. Target Batch & Time Slot <span className="text-red-600">*</span>
            </label>
            {openBatches.length === 0 ? (
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-800">
                No upcoming or ongoing batches exist yet. Create a batch first in Batches & Slots.
              </div>
            ) : (
              <select
                value={batchId}
                onChange={(e) => handleBatchChange(e.target.value)}
                required
                className="w-full rounded-xl border border-galla-line bg-galla-paper px-3.5 py-2.5 text-sm text-galla-ink outline-none focus:border-galla-teal"
              >
                {openBatches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} — {b.courseName} ({b.daysOfWeek.join("/")} ·{" "}
                    {formatMinutesTo12h(b.startMinutes)} -{" "}
                    {formatMinutesTo12h(b.endMinutes)}) [
                    {b.maxSeats ? `${b.enrolledCount}/${b.maxSeats} seats` : `${b.enrolledCount} enrolled`}]
                  </option>
                ))}
              </select>
            )}

            {selectedBatch && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-galla-line bg-galla-paper/60 px-3.5 py-2 text-xs text-galla-ink-soft">
                <span>
                  Tutor: <strong className="text-galla-ink">{selectedBatch.tutorName}</strong> ·{" "}
                  {selectedBatch.startDate} to {selectedBatch.endDate}
                </span>
                <span>
                  Standard Fee:{" "}
                  <strong className="text-galla-teal">{formatRupee(selectedBatch.batchFee)}</strong>
                </span>
              </div>
            )}

            {batchOverlapCheck.duplicate && (
              <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-600">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>This student is already actively enrolled in this batch.</span>
              </div>
            )}

            {batchOverlapCheck.clash && (
              <div className="flex items-start gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-800">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                <div>
                  <p className="font-semibold">Student Schedule Overlap Detected</p>
                  <p>
                    This student already attends{" "}
                    <strong>{batchOverlapCheck.clash.name}</strong> (
                    {batchOverlapCheck.clash.daysOfWeek.join(", ")} ·{" "}
                    {formatMinutesTo12h(batchOverlapCheck.clash.startMinutes)} –{" "}
                    {formatMinutesTo12h(batchOverlapCheck.clash.endMinutes)}).
                  </p>
                </div>
              </div>
            )}

            {seatFull && (
              <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-600">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  Batch capacity reached ({selectedBatch?.enrolledCount}/{selectedBatch?.maxSeats} seats).
                </span>
              </div>
            )}
          </div>

          {/* Step 3: Fee & Initial Payment */}
          <div className="rounded-2xl border border-galla-line bg-galla-paper/50 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-galla-ink-soft">
                3. Fee & Initial Collection
              </span>
              <span className="text-xs font-semibold text-galla-teal">
                Net Fee: {formatRupee(netFee)} · Due: {formatRupee(pendingAfter)}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-galla-ink-soft">
                  Agreed Fee (₹) <span className="text-red-600">*</span>
                </label>
                <input
                  type="number"
                  min={0}
                  required
                  value={agreedFee}
                  onChange={(e) => setAgreedFee(e.target.value)}
                  className="w-full rounded-xl border border-galla-line bg-galla-surface px-3.5 py-2 text-sm text-galla-ink outline-none focus:border-galla-teal"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-galla-ink-soft">
                  Discount (₹)
                </label>
                <input
                  type="number"
                  min={0}
                  value={discount}
                  onChange={(e) => setDiscount(e.target.value)}
                  className="w-full rounded-xl border border-galla-line bg-galla-surface px-3.5 py-2 text-sm text-galla-ink outline-none focus:border-galla-teal"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-galla-ink-soft">
                  Paid Now (₹)
                </label>
                <div className="flex gap-1.5">
                  <input
                    type="number"
                    min={0}
                    max={netFee}
                    value={initialPaid}
                    onChange={(e) => setInitialPaid(e.target.value)}
                    className="w-full rounded-xl border border-galla-line bg-galla-surface px-3 py-2 text-sm text-galla-ink outline-none focus:border-galla-teal"
                  />
                  <button
                    type="button"
                    onClick={() => setInitialPaid(String(netFee))}
                    className="shrink-0 rounded-xl border border-galla-line bg-galla-surface px-2.5 text-xs font-semibold text-galla-teal hover:bg-galla-teal/10"
                  >
                    Full
                  </button>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-galla-ink-soft">
                  Payment Mode
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(["upi", "cash", "card"] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setPaymentMode(m)}
                      className={`rounded-xl border py-2 text-xs font-bold uppercase transition ${
                        paymentMode === m
                          ? "border-galla-teal bg-galla-teal text-white"
                          : "border-galla-line bg-galla-surface text-galla-ink-soft hover:text-galla-ink"
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-galla-ink-soft">
                  Next Due Date {pendingAfter === 0 ? "(Settled)" : ""}
                </label>
                <input
                  type="date"
                  disabled={pendingAfter === 0}
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="w-full rounded-xl border border-galla-line bg-galla-surface px-3.5 py-2 text-sm text-galla-ink outline-none focus:border-galla-teal disabled:opacity-50"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-galla-ink-soft">
                Enrollment Notes
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Installment plan, kit included, reference note..."
                className="w-full rounded-xl border border-galla-line bg-galla-surface px-3.5 py-2 text-sm text-galla-ink outline-none focus:border-galla-teal"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 border-t border-galla-line pt-4">
            <button
              type="button"
              onClick={onClose}
              disabled={loading}
              className="rounded-xl border border-galla-line px-4 py-2 text-sm font-semibold text-galla-ink-soft transition hover:bg-galla-paper hover:text-galla-ink"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={
                loading ||
                openBatches.length === 0 ||
                batchOverlapCheck.duplicate ||
                Boolean(batchOverlapCheck.clash) ||
                seatFull
              }
              className="inline-flex items-center gap-2 rounded-xl bg-galla-teal px-5 py-2 text-sm font-semibold text-white transition hover:bg-galla-teal/90 disabled:opacity-50"
            >
              {loading && <Loader2 className="h-4 w-4 animate-spin" />}
              Confirm Enrollment
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
