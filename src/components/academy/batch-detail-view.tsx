"use client";

import React from "react";
import {
  ArrowLeft,
  CalendarClock,
  Edit3,
  GraduationCap,
  MessageCircle,
  Ban,
  RotateCcw,
  Users,
  BookOpen,
  UserCheck,
  ClipboardCheck,
  Check,
  Plus,
} from "lucide-react";
import { formatMinutesTo12h, isAcademyBatchFull } from "@/lib/academy/schedule";
import { formatDisplayDate, formatRupee } from "@/lib/utils";
import type {
  AcademyBatchRow,
  AcademyCourseRow,
  AcademyEnrollmentRow,
  AcademyTutorRow,
} from "@/types/academy";

interface BatchDetailViewProps {
  batch: AcademyBatchRow;
  course: AcademyCourseRow | null;
  tutor: AcademyTutorRow | null;
  enrollments: AcademyEnrollmentRow[];
  busyCancel: boolean;
  onBack: () => void;
  onEnrollStudent: (batchId: string) => void;
  onEditBatch: (batch: AcademyBatchRow) => void;
  onToggleCancel: (batch: AcademyBatchRow) => void;
  onManageEnrollment: (enrollment: AcademyEnrollmentRow) => void;
  onSendWhatsAppReminder: (enrollment: AcademyEnrollmentRow) => void;
  onOpenStudent: (studentId: string) => void;
  onOpenAttendance: (batch: AcademyBatchRow, dateYmd?: string) => void;
}

export function BatchDetailView({
  batch,
  course,
  tutor,
  enrollments,
  busyCancel,
  onBack,
  onEnrollStudent,
  onEditBatch,
  onToggleCancel,
  onManageEnrollment,
  onSendWhatsAppReminder,
  onOpenStudent,
  onOpenAttendance,
}: BatchDetailViewProps) {
  const attendanceEnrollments = enrollments.filter(
    (e) => e.status === "active" || e.status === "completed",
  );
  const attendanceRecords = batch.attendanceRecords || [];
  const activeCount = enrollments.filter((e) => e.status === "active").length;
  const isFull = isAcademyBatchFull({
    maxSeats: batch.maxSeats,
    enrolledCount: activeCount,
  });
  const canEnroll = (batch.status === "upcoming" || batch.status === "ongoing") && !isFull;
  const totalCollected = enrollments.reduce((s, e) => s + e.amountPaid, 0);
  const totalPending = enrollments.reduce(
    (s, e) => (e.status === "active" ? s + e.amountPending : s),
    0,
  );
  const seatPct = batch.maxSeats
    ? Math.min(100, Math.round((activeCount / batch.maxSeats) * 100))
    : null;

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
          Back to Batches
        </button>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busyCancel}
            onClick={() => onToggleCancel(batch)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold cursor-pointer disabled:opacity-50 ${
              batch.status === "cancelled"
                ? "border-emerald-600/30 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                : "border-red-200 bg-red-50 text-red-600 hover:bg-red-100"
            }`}
          >
            {batch.status === "cancelled" ? (
              <>
                <RotateCcw className="h-3.5 w-3.5" />
                Restore Batch
              </>
            ) : (
              <>
                <Ban className="h-3.5 w-3.5" />
                Cancel Batch
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => onEditBatch(batch)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-galla-line bg-galla-surface px-3.5 py-2 text-xs font-semibold text-galla-ink hover:border-galla-teal cursor-pointer"
          >
            <Edit3 className="h-3.5 w-3.5 text-galla-teal" />
            Edit Batch
          </button>

          {attendanceEnrollments.length > 0 && (
            <button
              type="button"
              onClick={() => onOpenAttendance(batch)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-galla-line bg-galla-surface px-3.5 py-2 text-xs font-semibold text-galla-ink hover:border-galla-teal cursor-pointer"
            >
              <ClipboardCheck className="h-3.5 w-3.5 text-galla-teal" />
              Mark Attendance
            </button>
          )}

          {canEnroll && (
            <button
              type="button"
              onClick={() => onEnrollStudent(batch.id)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-galla-teal px-4 py-2 text-xs font-semibold text-white hover:opacity-95 cursor-pointer"
            >
              <GraduationCap className="h-3.5 w-3.5" />
              + Enroll Student
            </button>
          )}
        </div>
      </div>

      {/* Batch Summary + Fee Metrics */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <div className="lg:col-span-2 rounded-2xl border border-galla-line bg-galla-surface p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <span
                className={`inline-block rounded-md px-2 py-0.5 text-[10.5px] font-bold uppercase ${
                  batch.status === "ongoing"
                    ? "bg-emerald-100 text-emerald-800"
                    : batch.status === "upcoming"
                      ? "bg-galla-teal-soft text-galla-teal"
                      : batch.status === "cancelled"
                        ? "bg-red-50 text-red-600"
                        : "bg-slate-100 text-slate-700"
                }`}
              >
                {batch.status}
              </span>
              <h2 className="mt-1.5 font-heading text-xl font-bold text-galla-ink">
                {batch.name}
              </h2>
            </div>
            <div className="text-right">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-galla-ink-soft">
                Batch Fee
              </div>
              <div className="font-heading text-xl font-bold text-galla-teal">
                {formatRupee(batch.batchFee)}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 rounded-xl border border-galla-line bg-galla-paper/60 p-4 text-xs">
            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5 text-galla-ink">
                <BookOpen className="h-3.5 w-3.5 text-galla-teal" />
                <span>
                  Course: <strong>{batch.courseName}</strong>
                  {course
                    ? ` (${course.durationValue} ${course.durationUnit}${course.totalSessions ? ` · ${course.totalSessions} sessions` : ""})`
                    : ""}
                </span>
              </div>
              <div className="flex items-center gap-1.5 text-galla-ink">
                <UserCheck className="h-3.5 w-3.5 text-galla-teal" />
                <span>
                  Tutor: <strong>{batch.tutorName}</strong>
                  {tutor?.phone ? ` · ${tutor.phone}` : ""}
                </span>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5 text-galla-ink">
                <CalendarClock className="h-3.5 w-3.5 text-galla-teal shrink-0" />
                <span>
                  <strong>
                    {formatMinutesTo12h(batch.startMinutes)} –{" "}
                    {formatMinutesTo12h(batch.endMinutes)}
                  </strong>{" "}
                  ({batch.daysOfWeek.join(", ")})
                </span>
              </div>
              {batch.daySchedules && batch.daySchedules.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {batch.daySchedules.map((ds) => (
                    <span
                      key={ds.day}
                      className="rounded border border-galla-teal/40 bg-galla-teal-soft px-1.5 py-0.5 text-[10px] font-semibold text-galla-teal"
                    >
                      {ds.day}: {formatMinutesTo12h(ds.startMinutes)} –{" "}
                      {formatMinutesTo12h(ds.endMinutes)}
                    </span>
                  ))}
                </div>
              )}
              <div className="text-galla-ink-soft">
                Dates:{" "}
                <strong className="text-galla-ink">
                  {formatDisplayDate(batch.startDate)} →{" "}
                  {formatDisplayDate(batch.endDate)}
                </strong>
              </div>
            </div>
          </div>

          {batch.notes && (
            <p className="text-xs text-galla-ink-soft">{batch.notes}</p>
          )}
        </div>

        <div className="rounded-2xl border border-galla-line bg-galla-surface p-5 flex flex-col justify-between space-y-3">
          <div className="space-y-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-galla-ink-soft">
              Seats &amp; Batch Collections
            </h3>
            <div className="flex items-center justify-between text-xs">
              <span className="text-galla-ink-soft">Active Seats</span>
              <span className="font-bold text-galla-ink">
                {batch.maxSeats
                  ? `${activeCount} / ${batch.maxSeats} seats`
                  : `${activeCount} enrolled`}
              </span>
            </div>
            {seatPct !== null && (
              <div className="h-2 w-full overflow-hidden rounded-full bg-galla-paper">
                <div
                  className={`h-full rounded-full ${
                    seatPct >= 100 ? "bg-red-600" : "bg-galla-teal"
                  }`}
                  style={{ width: `${seatPct}%` }}
                />
              </div>
            )}
          </div>

          <div className="space-y-2 border-t border-galla-line pt-3 text-sm">
            <div className="flex justify-between">
              <span className="text-galla-ink-soft">Fees Collected</span>
              <span className="font-bold text-emerald-600">
                {formatRupee(totalCollected)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-galla-ink-soft">Fees Pending</span>
              <span
                className={`font-bold ${
                  totalPending > 0 ? "text-red-600" : "text-galla-ink"
                }`}
              >
                {formatRupee(totalPending)}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Enrolled Students Table */}
      <div className="rounded-2xl border border-galla-line bg-galla-surface overflow-hidden shadow-xs">
        <div className="flex items-center justify-between border-b border-galla-line px-5 py-4">
          <div className="flex items-center gap-2">
            <Users className="h-4.5 w-4.5 text-galla-teal" />
            <h3 className="font-heading text-base font-bold text-galla-ink">
              Enrolled Students ({enrollments.length})
            </h3>
          </div>
        </div>

        {enrollments.length === 0 ? (
          <div className="p-8 text-center text-sm text-galla-ink-soft">
            No students enrolled in this batch yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-galla-line bg-galla-paper/70 text-[11px] font-bold uppercase tracking-wider text-galla-ink-soft">
                  <th className="px-4 py-3">Enrollment #</th>
                  <th className="px-4 py-3">Student</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Net Fee</th>
                  <th className="px-4 py-3 text-right">Paid</th>
                  <th className="px-4 py-3 text-right">Pending</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-galla-line text-sm">
                {enrollments.map((enr) => (
                  <tr key={enr.id} className="hover:bg-galla-paper/40 transition">
                    <td className="px-4 py-3.5 whitespace-nowrap font-mono text-xs font-bold text-galla-teal">
                      {enr.enrollmentNumber}
                    </td>
                    <td className="px-4 py-3.5">
                      <button
                        type="button"
                        onClick={() => onOpenStudent(enr.studentId)}
                        className="font-heading font-bold text-galla-ink hover:text-galla-teal hover:underline text-left cursor-pointer"
                      >
                        {enr.studentName}
                      </button>
                      <div className="text-xs text-galla-ink-soft">
                        {enr.studentPhone}
                        {enr.dueDate && enr.amountPending > 0
                          ? ` · Due ${formatDisplayDate(enr.dueDate)}`
                          : ""}
                      </div>
                    </td>
                    <td className="px-4 py-3.5 whitespace-nowrap">
                      <span
                        className={`inline-block rounded px-2 py-0.5 text-[10.5px] font-bold uppercase ${
                          enr.status === "active"
                            ? "bg-emerald-100 text-emerald-800"
                            : enr.status === "completed"
                              ? "bg-blue-100 text-blue-800"
                              : "bg-slate-100 text-slate-700"
                        }`}
                      >
                        {enr.status}
                      </span>
                      {enr.attendedClasses > 0 && (
                        <div className="mt-1 text-[10px] text-galla-ink-soft">
                          Attended: {enr.attendedClasses}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3.5 whitespace-nowrap text-right font-semibold text-galla-ink">
                      {formatRupee(enr.netFee)}
                    </td>
                    <td className="px-4 py-3.5 whitespace-nowrap text-right font-semibold text-emerald-600">
                      {formatRupee(enr.amountPaid)}
                    </td>
                    <td
                      className={`px-4 py-3.5 whitespace-nowrap text-right font-bold ${
                        enr.amountPending > 0 ? "text-red-600" : "text-galla-ink-soft"
                      }`}
                    >
                      {formatRupee(enr.amountPending)}
                    </td>
                    <td className="px-4 py-3.5 whitespace-nowrap text-right">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        {enr.amountPending > 0 && (
                          <button
                            type="button"
                            onClick={() => onSendWhatsAppReminder(enr)}
                            title="Send WhatsApp Fee Reminder"
                            className="rounded-lg border border-emerald-600/30 bg-emerald-500/10 p-1.5 text-emerald-700 hover:bg-emerald-500/20 cursor-pointer"
                          >
                            <MessageCircle className="h-4 w-4" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onManageEnrollment(enr)}
                          className="rounded-lg bg-galla-teal px-3 py-1.5 text-xs font-semibold text-white hover:opacity-95 cursor-pointer"
                        >
                          {enr.status === "active" && enr.amountPending > 0
                            ? "Collect / Manage"
                            : "Manage"}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Day & Batch-Wise Attendance Sheet */}
      {attendanceEnrollments.length > 0 && (
        <div className="rounded-2xl border border-galla-line bg-galla-surface overflow-hidden shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-galla-line px-5 py-4">
            <div className="flex items-center gap-2">
              <ClipboardCheck className="h-4.5 w-4.5 text-galla-teal" />
              <div>
                <h3 className="font-heading text-base font-bold text-galla-ink">
                  Day-Wise Attendance Sheet
                </h3>
                <p className="text-xs text-galla-ink-soft">
                  {attendanceRecords.length > 0
                    ? `${attendanceRecords.length} class session${attendanceRecords.length === 1 ? "" : "s"} recorded · click any date to edit`
                    : "Optional tracking — record any class date when you want attendance logs"}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onOpenAttendance(batch)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-galla-line bg-galla-paper px-3 py-1.5 text-xs font-semibold text-galla-ink hover:border-galla-teal cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5 text-galla-teal" />
              Mark / Edit Date
            </button>
          </div>

          {attendanceRecords.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-galla-line bg-galla-paper/70 text-[11px] font-bold uppercase tracking-wider text-galla-ink-soft">
                    <th className="sticky left-0 z-10 bg-galla-paper px-4 py-3 min-w-[170px]">
                      Student
                    </th>
                    {attendanceRecords.map((rec) => (
                      <th
                        key={rec.dateYmd}
                        className="px-3 py-3 text-center whitespace-nowrap"
                      >
                        <button
                          type="button"
                          onClick={() => onOpenAttendance(batch, rec.dateYmd)}
                          title={`Edit attendance for ${rec.dateYmd}`}
                          className="inline-flex flex-col items-center rounded-md px-1.5 py-0.5 text-galla-ink hover:bg-galla-teal/10 hover:text-galla-teal cursor-pointer"
                        >
                          <span>{formatDisplayDate(rec.dateYmd)}</span>
                        </button>
                      </th>
                    ))}
                    <th className="px-4 py-3 text-right whitespace-nowrap">
                      Total Attended
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-galla-line text-sm">
                  {attendanceEnrollments.map((enr) => {
                    const attendedCount = attendanceRecords.filter((rec) =>
                      rec.presentEnrollmentIds.includes(enr.id),
                    ).length;
                    return (
                      <tr
                        key={enr.id}
                        className="hover:bg-galla-paper/40 transition"
                      >
                        <td className="sticky left-0 z-10 bg-galla-surface px-4 py-3 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => onOpenStudent(enr.studentId)}
                            className="font-semibold text-galla-ink hover:text-galla-teal hover:underline text-left cursor-pointer"
                          >
                            {enr.studentName}
                          </button>
                        </td>
                        {attendanceRecords.map((rec) => {
                          const present = rec.presentEnrollmentIds.includes(
                            enr.id,
                          );
                          return (
                            <td
                              key={`${enr.id}-${rec.dateYmd}`}
                              className="px-3 py-3 text-center"
                            >
                              {present ? (
                                <span
                                  title={`Present on ${formatDisplayDate(rec.dateYmd)}`}
                                  className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-emerald-100 text-emerald-700"
                                >
                                  <Check className="h-3.5 w-3.5" />
                                </span>
                              ) : (
                                <span
                                  title={`Absent on ${formatDisplayDate(rec.dateYmd)}`}
                                  className="text-xs text-galla-ink-soft/60"
                                >
                                  —
                                </span>
                              )}
                            </td>
                          );
                        })}
                        <td className="px-4 py-3 text-right whitespace-nowrap font-semibold text-galla-ink tabular-nums">
                          {attendedCount} / {attendanceRecords.length}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="border-t border-galla-line bg-galla-paper/60 text-xs font-bold text-galla-ink-soft">
                    <td className="sticky left-0 z-10 bg-galla-paper px-4 py-2.5">
                      Present Count
                    </td>
                    {attendanceRecords.map((rec) => {
                      const count = attendanceEnrollments.filter((enr) =>
                        rec.presentEnrollmentIds.includes(enr.id),
                      ).length;
                      return (
                        <td
                          key={`total-${rec.dateYmd}`}
                          className="px-3 py-2.5 text-center tabular-nums text-galla-ink"
                        >
                          {count}/{attendanceEnrollments.length}
                        </td>
                      );
                    })}
                    <td className="px-4 py-2.5 text-right text-galla-ink-soft">
                      —
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
