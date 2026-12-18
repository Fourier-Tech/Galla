"use client";

import React from "react";
import {
  ArrowLeft,
  BookOpen,
  CalendarClock,
  ChevronRight,
  Clock,
  Edit3,
  GraduationCap,
  Plus,
  Trash2,
  UserCheck,
  Users,
} from "lucide-react";
import { formatMinutesTo12h, isAcademyBatchFull } from "@/lib/academy/schedule";
import { formatDisplayDate, formatRupee } from "@/lib/utils";
import type {
  AcademyBatchRow,
  AcademyCourseRow,
  AcademyEnrollmentRow,
  AcademyTutorRow,
} from "@/types/academy";

interface CourseDetailViewProps {
  course: AcademyCourseRow;
  defaultTutor: AcademyTutorRow | null;
  batches: AcademyBatchRow[];
  enrollments: AcademyEnrollmentRow[];
  busyDelete: boolean;
  onBack: () => void;
  onNewBatch: (courseId: string) => void;
  onEditCourse: (course: AcademyCourseRow) => void;
  onDeleteCourse: (course: AcademyCourseRow) => void;
  onOpenBatch: (batchId: string) => void;
  onEditBatch: (batch: AcademyBatchRow) => void;
  onEnrollStudent: (batchId: string) => void;
}

const BATCH_STATUS_BADGE: Record<AcademyBatchRow["status"], string> = {
  ongoing: "bg-emerald-100 text-emerald-800",
  upcoming: "bg-galla-teal-soft text-galla-teal",
  cancelled: "bg-red-50 text-red-600",
  completed: "bg-slate-100 text-slate-700",
};

export function CourseDetailView({
  course,
  defaultTutor,
  batches,
  enrollments,
  busyDelete,
  onBack,
  onNewBatch,
  onEditCourse,
  onDeleteCourse,
  onOpenBatch,
  onEditBatch,
  onEnrollStudent,
}: CourseDetailViewProps) {
  const activeBatchesCount = batches.filter(
    (b) => b.status === "ongoing" || b.status === "upcoming",
  ).length;
  const activeStudentsCount = enrollments.filter(
    (e) => e.status === "active",
  ).length;
  const totalCollected = enrollments.reduce((s, e) => s + e.amountPaid, 0);
  const totalPending = enrollments.reduce(
    (s, e) => (e.status === "active" ? s + e.amountPending : s),
    0,
  );

  return (
    <div className="space-y-5">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 rounded-xl border border-galla-line bg-galla-surface px-3.5 py-2 text-xs font-semibold text-galla-ink hover:border-galla-teal cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Courses
        </button>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busyDelete}
            onClick={() => onDeleteCourse(course)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-semibold text-red-600 hover:bg-red-100 cursor-pointer disabled:opacity-50"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Delete Course
          </button>

          <button
            type="button"
            onClick={() => onEditCourse(course)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-galla-line bg-galla-surface px-3.5 py-2 text-xs font-semibold text-galla-ink hover:border-galla-teal cursor-pointer"
          >
            <Edit3 className="h-3.5 w-3.5 text-galla-teal" />
            Edit Course
          </button>

          <button
            type="button"
            onClick={() => onNewBatch(course.id)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-galla-teal px-4 py-2 text-xs font-semibold text-white hover:opacity-95 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            New Batch
          </button>
        </div>
      </div>

      {/* Course Overview + Metrics */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <div className="lg:col-span-2 rounded-2xl border border-galla-line bg-galla-surface p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-block rounded-md bg-galla-teal-soft px-2 py-0.5 text-[11px] font-bold text-galla-teal">
                  {course.category}
                </span>
                <span
                  className={`inline-block rounded-md px-2 py-0.5 text-[10.5px] font-bold uppercase ${
                    course.isActive
                      ? "bg-emerald-100 text-emerald-800"
                      : "bg-slate-100 text-slate-600"
                  }`}
                >
                  {course.isActive ? "Active" : "Inactive"}
                </span>
              </div>
              <h2 className="mt-2 font-heading text-xl font-bold text-galla-ink">
                {course.name}
              </h2>
            </div>

            <div className="text-right">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-galla-ink-soft">
                Standard Course Fee
              </div>
              <div className="font-heading text-xl font-bold text-galla-teal">
                {formatRupee(course.courseFee)}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 rounded-xl border border-galla-line bg-galla-paper/60 p-4 text-xs">
            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5 text-galla-ink">
                <Clock className="h-3.5 w-3.5 text-galla-teal shrink-0" />
                <span>
                  Duration:{" "}
                  <strong>
                    {course.durationValue} {course.durationUnit}
                  </strong>
                  {course.totalSessions ? ` · ${course.totalSessions} sessions` : ""}
                </span>
              </div>
              <div className="flex items-center gap-1.5 text-galla-ink">
                <UserCheck className="h-3.5 w-3.5 text-galla-teal shrink-0" />
                <span>
                  Default Tutor:{" "}
                  <strong>
                    {defaultTutor?.name || course.defaultTutorName || "Not assigned"}
                  </strong>
                  {defaultTutor?.specialization ? ` (${defaultTutor.specialization})` : ""}
                </span>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5 text-galla-ink">
                <CalendarClock className="h-3.5 w-3.5 text-galla-teal shrink-0" />
                <span>
                  Batches:{" "}
                  <strong>{batches.length}</strong> total ({activeBatchesCount} active)
                </span>
              </div>
              <div className="flex items-center gap-1.5 text-galla-ink">
                <Users className="h-3.5 w-3.5 text-galla-teal shrink-0" />
                <span>
                  Active Enrollments: <strong>{activeStudentsCount}</strong>
                </span>
              </div>
            </div>
          </div>

          {course.description && (
            <div className="space-y-1">
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-galla-ink-soft">
                Description
              </h3>
              <p className="text-xs leading-relaxed text-galla-ink whitespace-pre-line">
                {course.description}
              </p>
            </div>
          )}

          {course.syllabus && (
            <div className="space-y-1 rounded-xl border border-galla-line bg-galla-paper/40 p-3.5">
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-galla-ink-soft">
                Curriculum &amp; Syllabus
              </h3>
              <p className="text-xs leading-relaxed text-galla-ink whitespace-pre-line">
                {course.syllabus}
              </p>
            </div>
          )}
        </div>

        {/* Course Fee & Batch Stats Card */}
        <div className="rounded-2xl border border-galla-line bg-galla-surface p-5 flex flex-col justify-between space-y-3">
          <h3 className="text-xs font-bold uppercase tracking-wider text-galla-ink-soft">
            Course Revenue Summary
          </h3>
          <div className="space-y-2.5 text-sm">
            <div className="flex items-center justify-between">
              <span className="text-galla-ink-soft">Total Enrollments</span>
              <span className="font-bold text-galla-ink">{enrollments.length}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-galla-ink-soft">Active Students</span>
              <span className="font-bold text-galla-teal">{activeStudentsCount}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-galla-ink-soft">Fees Collected</span>
              <span className="font-bold text-emerald-600">
                {formatRupee(totalCollected)}
              </span>
            </div>
            <div className="flex items-center justify-between border-t border-galla-line pt-2.5">
              <span className="font-semibold text-galla-ink">Pending Balance</span>
              <span
                className={`font-heading text-lg font-bold ${
                  totalPending > 0 ? "text-red-600" : "text-galla-ink"
                }`}
              >
                {formatRupee(totalPending)}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Course Batches Breakdown */}
      <div className="rounded-2xl border border-galla-line bg-galla-surface overflow-hidden shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-galla-line px-5 py-4">
          <div className="flex items-center gap-2">
            <BookOpen className="h-4.5 w-4.5 text-galla-teal" />
            <h3 className="font-heading text-base font-bold text-galla-ink">
              Batches for this Course ({batches.length})
            </h3>
          </div>
          <button
            type="button"
            onClick={() => onNewBatch(course.id)}
            className="inline-flex items-center gap-1 rounded-lg bg-galla-teal-soft px-3 py-1.5 text-xs font-semibold text-galla-teal hover:bg-galla-teal/15 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Batch
          </button>
        </div>

        {batches.length === 0 ? (
          <div className="p-8 text-center text-sm text-galla-ink-soft">
            No batches scheduled for this course yet. Click &ldquo;New Batch&rdquo; above to schedule one.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 p-5 md:grid-cols-2">
            {batches.map((b) => {
              const seatPct = b.maxSeats
                ? Math.min(100, Math.round((b.enrolledCount / b.maxSeats) * 100))
                : null;
              const isFull = isAcademyBatchFull(b);
              const canEnroll =
                (b.status === "upcoming" || b.status === "ongoing") && !isFull;

              return (
                <div
                  key={b.id}
                  onClick={() => onOpenBatch(b.id)}
                  className="rounded-2xl border border-galla-line bg-galla-paper/30 p-4 flex flex-col justify-between gap-3.5 hover:border-galla-teal transition cursor-pointer"
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span
                          className={`inline-block rounded-md px-2 py-0.5 text-[10.5px] font-bold uppercase ${BATCH_STATUS_BADGE[b.status]}`}
                        >
                          {b.status}
                        </span>
                        <h4 className="mt-1.5 font-heading text-base font-bold text-galla-ink">
                          {b.name}
                        </h4>
                        <p className="text-xs text-galla-ink-soft">
                          Tutor: <strong className="text-galla-ink">{b.tutorName}</strong>
                        </p>
                      </div>
                      <div className="text-right font-heading text-base font-bold text-galla-teal">
                        {formatRupee(b.batchFee)}
                      </div>
                    </div>

                    <div className="rounded-xl bg-galla-surface border border-galla-line p-3 text-xs space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-1">
                        <span className="font-semibold text-galla-ink">
                          {formatDisplayDate(b.startDate)} → {formatDisplayDate(b.endDate)}
                        </span>
                        <span className="font-semibold text-galla-teal">
                          {formatMinutesTo12h(b.startMinutes)} –{" "}
                          {formatMinutesTo12h(b.endMinutes)}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {b.daysOfWeek.map((d) => {
                          const customSlot = b.daySchedules?.find((s) => s.day === d);
                          return (
                            <span
                              key={d}
                              className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
                                customSlot
                                  ? "border-galla-teal/40 bg-galla-teal-soft text-galla-teal"
                                  : "bg-galla-paper border-galla-line text-galla-ink-soft"
                              }`}
                            >
                              {customSlot
                                ? `${d} · ${formatMinutesTo12h(customSlot.startMinutes)}–${formatMinutesTo12h(customSlot.endMinutes)}`
                                : d}
                            </span>
                          );
                        })}
                      </div>
                      {b.notes && (
                        <p className="pt-1 text-[11px] text-galla-ink-soft">{b.notes}</p>
                      )}
                    </div>

                    <div>
                      <div className="flex items-center justify-between text-xs text-galla-ink-soft">
                        <span>
                          Enrolled:{" "}
                          <strong className="text-galla-ink">{b.enrolledCount}</strong>
                          {b.maxSeats ? ` / ${b.maxSeats} seats` : " students"}
                        </span>
                        {seatPct !== null && <span>{seatPct}% filled</span>}
                      </div>
                      {seatPct !== null && (
                        <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-galla-line/50">
                          <div
                            className={`h-full rounded-full ${
                              seatPct >= 100 ? "bg-red-600" : "bg-galla-teal"
                            }`}
                            style={{ width: `${seatPct}%` }}
                          />
                        </div>
                      )}
                    </div>
                  </div>

                  <div
                    className="flex flex-wrap items-center justify-between gap-2 border-t border-galla-line pt-3"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {canEnroll ? (
                      <button
                        type="button"
                        onClick={() => onEnrollStudent(b.id)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-galla-teal px-3 py-1.5 text-xs font-semibold text-white hover:opacity-95 cursor-pointer"
                      >
                        <GraduationCap className="h-3.5 w-3.5" />
                        Enroll Student
                      </button>
                    ) : isFull ? (
                      <span className="text-xs font-semibold text-red-600">
                        Batch Full
                      </span>
                    ) : (
                      <span className="text-xs text-galla-ink-soft">
                        Enrollment closed
                      </span>
                    )}

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onEditBatch(b)}
                        title="Edit Batch"
                        className="rounded-lg border border-galla-line bg-galla-surface p-1.5 text-galla-ink-soft hover:border-galla-teal hover:text-galla-ink cursor-pointer"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenBatch(b.id)}
                        className="inline-flex items-center gap-1 rounded-lg bg-galla-teal-soft px-2.5 py-1.5 text-xs font-semibold text-galla-teal hover:bg-galla-teal/15 cursor-pointer"
                      >
                        <span>View Batch</span>
                        <ChevronRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
