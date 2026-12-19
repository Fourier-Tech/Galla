"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  X,
  Loader2,
  GraduationCap,
  AlertCircle,
  AlertTriangle,
  UserPlus,
  Users,
  Check,
  Search,
} from "lucide-react";
import { useUiLayer } from "@/lib/ui/layer-stack";
import { enrollStudentInBatchAction } from "@/app/academy/actions";
import {
  formatMinutesTo12h,
  isAcademyBatchFull,
  schedulesOverlap,
} from "@/lib/academy/schedule";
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
  onSaved: (enrolledCount?: number) => void;
}

interface BatchFeeDraft {
  agreedFee: string;
  discount: string;
  initialPaid: string;
  dueDate: string;
}

function makeDefaultFeeDraft(batch: AcademyBatchRow): BatchFeeDraft {
  return {
    agreedFee: String(batch.batchFee),
    discount: "0",
    initialPaid: "0",
    dueDate: "",
  };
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

  const [selectedBatchIds, setSelectedBatchIds] = useState<string[]>([]);
  const [batchSearch, setBatchSearch] = useState("");
  const [batchFees, setBatchFees] = useState<Record<string, BatchFeeDraft>>({});
  const [paymentMode, setPaymentMode] = useState<"cash" | "upi" | "card">("upi");
  const [notes, setNotes] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useUiLayer(isOpen, onClose, { disabled: loading });

  const openBatches = useMemo(
    () => batches.filter((b) => b.status === "upcoming" || b.status === "ongoing"),
    [batches],
  );

  const batchMap = useMemo(
    () => new Map(batches.map((b) => [b.id, b])),
    [batches],
  );

  useEffect(() => {
    if (!isOpen) return;
    const hasStudents = students.length > 0;
    const initialMode = defaultStudentId || hasStudents ? "existing" : "new";
    const resolvedStudentId = defaultStudentId || students[0]?.id || "";
    setStudentMode(initialMode);
    setStudentId(resolvedStudentId);
    setStudentSearch("");
    setStudentName("");
    setStudentPhone("");
    setStudentEmail("");
    setStudentAddress("");
    setBatchSearch("");

    const activeEnrs =
      initialMode === "existing" && resolvedStudentId
        ? enrollments.filter(
            (e) => e.studentId === resolvedStudentId && e.status === "active",
          )
        : [];
    const activeBatchSet = new Set(activeEnrs.map((e) => e.batchId));
    const activeStudentBatches = activeEnrs
      .map((e) => batchMap.get(e.batchId))
      .filter(
        (b): b is AcademyBatchRow =>
          Boolean(b) && b!.status !== "completed" && b!.status !== "cancelled",
      );

    const initialBatch =
      openBatches.find((b) => b.id === defaultBatchId) ||
      openBatches.find(
        (b) =>
          !isAcademyBatchFull(b) &&
          !activeBatchSet.has(b.id) &&
          !activeStudentBatches.some((sb) => schedulesOverlap(b, sb)),
      );

    if (initialBatch) {
      setSelectedBatchIds([initialBatch.id]);
      setBatchFees({ [initialBatch.id]: makeDefaultFeeDraft(initialBatch) });
    } else {
      setSelectedBatchIds([]);
      setBatchFees({});
    }

    setPaymentMode("upi");
    setNotes("");
    setError(null);
  }, [isOpen, defaultBatchId, defaultStudentId, students, openBatches, enrollments, batchMap]);

  const selectedBatches = useMemo(
    () =>
      selectedBatchIds
        .map((id) => openBatches.find((b) => b.id === id))
        .filter((b): b is AcademyBatchRow => Boolean(b)),
    [openBatches, selectedBatchIds],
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

  const existingActiveBatchesForStudent = useMemo(() => {
    if (studentMode !== "existing" || !studentId) return [];
    const activeEnrs = enrollments.filter(
      (e) => e.studentId === studentId && e.status === "active",
    );
    return activeEnrs
      .map((e) => batchMap.get(e.batchId))
      .filter((b): b is AcademyBatchRow => Boolean(b));
  }, [studentMode, studentId, enrollments, batchMap]);

  const existingBatchIdSet = useMemo(() => {
    if (studentMode !== "existing" || !studentId) return new Set<string>();
    return new Set(
      enrollments
        .filter((e) => e.studentId === studentId && e.status === "active")
        .map((e) => e.batchId),
    );
  }, [studentMode, studentId, enrollments]);

  const getBatchIssue = useCallback(
    (batch: AcademyBatchRow): string | null => {
      if (existingBatchIdSet.has(batch.id)) {
        return "Already enrolled";
      }
      if (isAcademyBatchFull(batch)) {
        return `Full (${batch.enrolledCount}/${batch.maxSeats})`;
      }
      for (const activeBatch of existingActiveBatchesForStudent) {
        if (
          activeBatch.status !== "completed" &&
          activeBatch.status !== "cancelled" &&
          schedulesOverlap(batch, activeBatch)
        ) {
          return `Clashes with ${activeBatch.name}`;
        }
      }
      for (const other of selectedBatches) {
        if (other.id !== batch.id && schedulesOverlap(batch, other)) {
          return `Overlaps ${other.name}`;
        }
      }
      return null;
    },
    [existingBatchIdSet, existingActiveBatchesForStudent, selectedBatches],
  );

  const filteredOpenBatches = useMemo(() => {
    const q = batchSearch.trim().toLowerCase();
    if (!q) return openBatches;
    return openBatches.filter(
      (b) =>
        b.name.toLowerCase().includes(q) ||
        b.courseName.toLowerCase().includes(q) ||
        b.tutorName.toLowerCase().includes(q),
    );
  }, [openBatches, batchSearch]);

  const selectedBatchIssues = useMemo(
    () =>
      selectedBatches
        .map((b) => ({ batch: b, issue: getBatchIssue(b) }))
        .filter((entry): entry is { batch: AcademyBatchRow; issue: string } =>
          Boolean(entry.issue),
        ),
    [selectedBatches, getBatchIssue],
  );

  const feeSummaries = useMemo(() => {
    return selectedBatches.map((batch) => {
      const draft = batchFees[batch.id] || makeDefaultFeeDraft(batch);
      const agreedFee = Math.max(0, Number(draft.agreedFee) || 0);
      const discount = Math.max(0, Number(draft.discount) || 0);
      const netFee = Math.max(0, agreedFee - discount);
      const initialPaid = Math.max(0, Number(draft.initialPaid) || 0);
      const pending = Math.max(0, netFee - initialPaid);
      return {
        batch,
        draft,
        agreedFee,
        discount,
        netFee,
        initialPaid,
        pending,
      };
    });
  }, [selectedBatches, batchFees]);

  const totalNet = feeSummaries.reduce((sum, item) => sum + item.netFee, 0);
  const totalPaid = feeSummaries.reduce((sum, item) => sum + item.initialPaid, 0);
  const totalPending = feeSummaries.reduce((sum, item) => sum + item.pending, 0);

  if (!isOpen) return null;

  const toggleBatch = (batch: AcademyBatchRow) => {
    setError(null);
    setSelectedBatchIds((prev) => {
      if (prev.includes(batch.id)) {
        return prev.filter((id) => id !== batch.id);
      }
      return [...prev, batch.id];
    });
    setBatchFees((prev) =>
      prev[batch.id]
        ? prev
        : { ...prev, [batch.id]: makeDefaultFeeDraft(batch) },
    );
  };

  const updateBatchFee = (
    id: string,
    patch: Partial<BatchFeeDraft>,
  ) => {
    setBatchFees((prev) => {
      const batch = openBatches.find((b) => b.id === id);
      const base = prev[id] || (batch ? makeDefaultFeeDraft(batch) : { agreedFee: "0", discount: "0", initialPaid: "0", dueDate: "" });
      return {
        ...prev,
        [id]: { ...base, ...patch },
      };
    });
  };

  const fillFullAll = () => {
    setBatchFees((prev) => {
      const next = { ...prev };
      for (const item of feeSummaries) {
        next[item.batch.id] = {
          ...item.draft,
          initialPaid: String(item.netFee),
        };
      }
      return next;
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedBatches.length === 0) {
      setError("Please select at least one active or upcoming batch.");
      return;
    }
    if (selectedBatchIssues.length > 0) {
      const first = selectedBatchIssues[0];
      setError(`${first.batch.name}: ${first.issue}.`);
      return;
    }
    for (const item of feeSummaries) {
      if (item.discount > item.agreedFee) {
        setError(`${item.batch.name}: Discount cannot exceed agreed fee.`);
        return;
      }
      if (item.initialPaid > item.netFee) {
        setError(`${item.batch.name}: Initial payment cannot exceed net payable fee.`);
        return;
      }
    }

    setLoading(true);
    setError(null);

    const res = await enrollStudentInBatchAction({
      studentId: studentMode === "existing" ? studentId : undefined,
      studentName: studentMode === "new" ? studentName.trim() : undefined,
      studentPhone: studentMode === "new" ? studentPhone.trim() : undefined,
      studentEmail: studentMode === "new" ? studentEmail.trim() : undefined,
      studentAddress: studentMode === "new" ? studentAddress.trim() : undefined,
      enrollments: feeSummaries.map((item) => ({
        batchId: item.batch.id,
        agreedFee: item.agreedFee,
        discount: item.discount,
        initialPaid: item.initialPaid,
        dueDate: item.pending > 0 && item.draft.dueDate ? item.draft.dueDate : null,
      })),
      paymentMode,
      notes: notes.trim(),
    });

    setLoading(false);
    if (!res.success) {
      setError(res.error || "Failed to enroll student");
      return;
    }
    onSaved("enrolledCount" in res ? res.enrolledCount : feeSummaries.length);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
    >
      <div
        className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-galla-line bg-galla-surface shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-galla-line px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-galla-teal/10 text-galla-teal">
              <GraduationCap className="h-5 w-5" />
            </div>
            <div>
              <h3 className="font-heading text-lg font-bold text-galla-ink">
                Enroll Student in Batches
              </h3>
              <p className="text-xs text-galla-ink-soft">
                Select one or more non-overlapping batches · automatic clash &amp; seat check.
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
                {existingActiveBatchesForStudent.length > 0 && (
                  <p className="text-[11px] text-galla-ink-soft">
                    Active batches:{" "}
                    <span className="font-semibold text-galla-ink">
                      {existingActiveBatchesForStudent.map((b) => b.name).join(", ")}
                    </span>
                  </p>
                )}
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

          {/* Step 2: Multi-Batch Selection */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="block text-xs font-bold uppercase tracking-wider text-galla-ink-soft">
                2. Target Batches &amp; Time Slots <span className="text-red-600">*</span>
              </label>
              <span
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                  selectedBatches.length > 0
                    ? "bg-galla-teal/15 text-galla-teal"
                    : "bg-galla-paper text-galla-ink-soft"
                }`}
              >
                {selectedBatches.length} batch{selectedBatches.length === 1 ? "" : "es"} selected
              </span>
            </div>

            {openBatches.length === 0 ? (
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-800">
                No upcoming or ongoing batches exist yet. Create a batch first in Batches &amp; Slots.
              </div>
            ) : (
              <>
                {openBatches.length > 4 && (
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-galla-ink-soft" />
                    <input
                      type="text"
                      value={batchSearch}
                      onChange={(e) => setBatchSearch(e.target.value)}
                      placeholder="Filter batches by name, course or tutor..."
                      className="w-full rounded-xl border border-galla-line bg-galla-surface py-1.5 pl-8 pr-3 text-xs text-galla-ink outline-none focus:border-galla-teal"
                    />
                  </div>
                )}

                <div className="max-h-56 space-y-2 overflow-y-auto pr-1">
                  {filteredOpenBatches.map((b) => {
                    const isSelected = selectedBatchIds.includes(b.id);
                    const issue = getBatchIssue(b);
                    const disabled = !isSelected && Boolean(issue);
                    return (
                      <button
                        key={b.id}
                        type="button"
                        disabled={disabled}
                        onClick={() => toggleBatch(b)}
                        className={`flex w-full items-start justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-left transition ${
                          isSelected
                            ? issue
                              ? "border-red-300 bg-red-50/70"
                              : "border-galla-teal bg-galla-teal/5"
                            : disabled
                              ? "cursor-not-allowed border-galla-line bg-galla-paper/40 opacity-60"
                              : "cursor-pointer border-galla-line bg-galla-surface hover:border-galla-teal/60"
                        }`}
                      >
                        <div className="flex items-start gap-2.5 min-w-0">
                          <span
                            className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                              isSelected
                                ? "border-galla-teal bg-galla-teal text-white"
                                : "border-galla-line bg-galla-surface"
                            }`}
                          >
                            {isSelected && <Check className="h-3 w-3" />}
                          </span>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-sm font-semibold text-galla-ink">
                                {b.name}
                              </span>
                              <span className="rounded px-1.5 py-0.5 text-[10px] font-bold uppercase bg-galla-paper text-galla-ink-soft">
                                {b.status}
                              </span>
                              {issue && (
                                <span className="rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-semibold text-red-700">
                                  {issue}
                                </span>
                              )}
                            </div>
                            <p className="mt-0.5 text-xs text-galla-ink-soft">
                              {b.courseName} · Tutor: {b.tutorName}
                            </p>
                            <p className="mt-0.5 text-[11px] text-galla-ink-soft">
                              {b.daysOfWeek.join("/")} · {formatMinutesTo12h(b.startMinutes)} –{" "}
                              {formatMinutesTo12h(b.endMinutes)} · {b.startDate} → {b.endDate}
                            </p>
                          </div>
                        </div>

                        <div className="shrink-0 text-right">
                          <div className="text-xs font-bold text-galla-teal">
                            {formatRupee(b.batchFee)}
                          </div>
                          <div className="text-[11px] text-galla-ink-soft">
                            {b.maxSeats
                              ? `${b.enrolledCount}/${b.maxSeats} seats`
                              : `${b.enrolledCount} enrolled`}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </>
            )}

            {selectedBatchIssues.length > 0 && (
              <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-600">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <p className="font-semibold">Resolve batch issue before confirming:</p>
                  <ul className="mt-0.5 list-disc pl-4">
                    {selectedBatchIssues.map(({ batch, issue }) => (
                      <li key={batch.id}>
                        <strong>{batch.name}</strong>: {issue}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            )}
          </div>

          {/* Step 3: Fee & Initial Collection */}
          {feeSummaries.length > 0 && (
            <div className="rounded-2xl border border-galla-line bg-galla-paper/50 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-galla-ink-soft">
                  3. Fee &amp; Initial Collection
                </span>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-galla-teal">
                    Net: {formatRupee(totalNet)} · Paid: {formatRupee(totalPaid)} · Due:{" "}
                    {formatRupee(totalPending)}
                  </span>
                  {feeSummaries.length > 1 && (
                    <button
                      type="button"
                      onClick={fillFullAll}
                      className="rounded-lg border border-galla-teal/40 bg-galla-surface px-2 py-0.5 text-[11px] font-semibold text-galla-teal hover:bg-galla-teal/10 cursor-pointer"
                    >
                      Pay Full All
                    </button>
                  )}
                </div>
              </div>

              <div className="space-y-3">
                {feeSummaries.map((item) => (
                  <div
                    key={item.batch.id}
                    className={
                      feeSummaries.length > 1
                        ? "rounded-xl border border-galla-line bg-galla-surface p-3 space-y-2.5"
                        : "space-y-3"
                    }
                  >
                    {feeSummaries.length > 1 && (
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-galla-line pb-2">
                        <div className="text-xs font-bold text-galla-ink">
                          {item.batch.name}{" "}
                          <span className="font-normal text-galla-ink-soft">
                            · {item.batch.courseName}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 text-[11px] font-semibold text-galla-teal">
                          <span>
                            Net {formatRupee(item.netFee)} · Due {formatRupee(item.pending)}
                          </span>
                          <button
                            type="button"
                            onClick={() => toggleBatch(item.batch)}
                            className="rounded p-0.5 text-galla-ink-soft hover:bg-galla-paper hover:text-red-600 cursor-pointer"
                            title="Remove batch"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-4">
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-galla-ink-soft">
                          Agreed Fee (₹) <span className="text-red-600">*</span>
                        </label>
                        <input
                          type="number"
                          min={0}
                          required
                          value={item.draft.agreedFee}
                          onChange={(e) =>
                            updateBatchFee(item.batch.id, { agreedFee: e.target.value })
                          }
                          className="w-full rounded-xl border border-galla-line bg-galla-surface px-3 py-2 text-sm text-galla-ink outline-none focus:border-galla-teal"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-galla-ink-soft">
                          Discount (₹)
                        </label>
                        <input
                          type="number"
                          min={0}
                          value={item.draft.discount}
                          onChange={(e) =>
                            updateBatchFee(item.batch.id, { discount: e.target.value })
                          }
                          className="w-full rounded-xl border border-galla-line bg-galla-surface px-3 py-2 text-sm text-galla-ink outline-none focus:border-galla-teal"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-galla-ink-soft">
                          Paid Now (₹)
                        </label>
                        <div className="flex gap-1">
                          <input
                            type="number"
                            min={0}
                            max={item.netFee}
                            value={item.draft.initialPaid}
                            onChange={(e) =>
                              updateBatchFee(item.batch.id, { initialPaid: e.target.value })
                            }
                            className="w-full rounded-xl border border-galla-line bg-galla-surface px-3 py-2 text-sm text-galla-ink outline-none focus:border-galla-teal"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              updateBatchFee(item.batch.id, {
                                initialPaid: String(item.netFee),
                              })
                            }
                            className="shrink-0 rounded-xl border border-galla-line bg-galla-surface px-2 text-xs font-semibold text-galla-teal hover:bg-galla-teal/10 cursor-pointer"
                          >
                            Full
                          </button>
                        </div>
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-galla-ink-soft">
                          Next Due {item.pending === 0 ? "(Settled)" : "Date"}
                        </label>
                        <input
                          type="date"
                          disabled={item.pending === 0}
                          value={item.draft.dueDate}
                          onChange={(e) =>
                            updateBatchFee(item.batch.id, { dueDate: e.target.value })
                          }
                          className="w-full rounded-xl border border-galla-line bg-galla-surface px-3 py-2 text-sm text-galla-ink outline-none focus:border-galla-teal disabled:opacity-50"
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 pt-1">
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
                        className={`rounded-xl border py-2 text-xs font-bold uppercase transition cursor-pointer ${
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
            </div>
          )}

          <div className="flex items-center justify-end gap-3 border-t border-galla-line pt-4">
            <button
              type="button"
              onClick={onClose}
              disabled={loading}
              className="rounded-xl border border-galla-line px-4 py-2 text-sm font-semibold text-galla-ink-soft transition hover:bg-galla-paper hover:text-galla-ink cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={
                loading ||
                openBatches.length === 0 ||
                selectedBatches.length === 0 ||
                selectedBatchIssues.length > 0
              }
              className="inline-flex items-center gap-2 rounded-xl bg-galla-teal px-5 py-2 text-sm font-semibold text-white transition hover:bg-galla-teal/90 disabled:opacity-50 cursor-pointer"
            >
              {loading && <Loader2 className="h-4 w-4 animate-spin" />}
              {selectedBatches.length > 1
                ? `Confirm Enrollment (${selectedBatches.length} Batches)`
                : "Confirm Enrollment"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
