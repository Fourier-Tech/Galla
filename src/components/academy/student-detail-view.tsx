"use client";

import React from "react";
import {
  ArrowLeft,
  Edit3,
  Plus,
  Phone,
  Mail,
  MapPin,
  ShieldCheck,
  MessageCircle,
  CalendarClock,
  GraduationCap,
  ClipboardCheck,
  Check,
} from "lucide-react";
import { formatMinutesTo12h } from "@/lib/academy/schedule";
import { formatDisplayDate, formatRupee } from "@/lib/utils";
import type {
  AcademyBatchRow,
  AcademyEnrollmentRow,
  AcademyStudentRow,
} from "@/types/academy";

interface StudentDetailViewProps {
  student: AcademyStudentRow;
  enrollments: AcademyEnrollmentRow[];
  batches: AcademyBatchRow[];
  onBack: () => void;
  onEditStudent: (student: AcademyStudentRow) => void;
  onEnrollBatch: (studentId: string) => void;
  onManageEnrollment: (enrollment: AcademyEnrollmentRow) => void;
  onSendWhatsAppReminder: (enrollment: AcademyEnrollmentRow) => void;
}

export function StudentDetailView({
  student,
  enrollments,
  batches,
  onBack,
  onEditStudent,
  onEnrollBatch,
  onManageEnrollment,
  onSendWhatsAppReminder,
}: StudentDetailViewProps) {
  const batchMap = new Map(batches.map((b) => [b.id, b]));
  const enrollmentsWithAttendance = enrollments
    .map((enr) => {
      const batch = batchMap.get(enr.batchId);
      const records = batch?.attendanceRecords || [];
      return { enr, batch, records };
    })
    .filter((item) => item.records.length > 0);

  const totalNet = enrollments.reduce(
    (sum, e) => (e.status !== "dropped" ? sum + e.netFee : sum),
    0,
  );
  const totalPaid = enrollments.reduce((sum, e) => sum + e.amountPaid, 0);
  const totalPending = enrollments.reduce(
    (sum, e) => (e.status === "active" ? sum + e.amountPending : sum),
    0,
  );

  return (
    <div className="space-y-5">
      {/* Top Back & Actions Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 rounded-xl border border-galla-line bg-galla-surface px-3.5 py-2 text-xs font-semibold text-galla-ink hover:border-galla-teal cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Students
        </button>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onEditStudent(student)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-galla-line bg-galla-surface px-3.5 py-2 text-xs font-semibold text-galla-ink hover:border-galla-teal cursor-pointer"
          >
            <Edit3 className="h-3.5 w-3.5 text-galla-teal" />
            Edit Profile
          </button>
          <button
            type="button"
            onClick={() => onEnrollBatch(student.id)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-galla-teal px-4 py-2 text-xs font-semibold text-white hover:opacity-95 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            Enroll in Another Batch
          </button>
        </div>
      </div>

      {/* Student Profile + Aggregated Fee Strip */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <div className="lg:col-span-2 rounded-2xl border border-galla-line bg-galla-surface p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="font-heading text-xl font-bold text-galla-ink">
                  {student.name}
                </h2>
                <span className="rounded-md bg-galla-teal-soft px-2 py-0.5 text-[11px] font-bold text-galla-teal">
                  {student.activeEnrollmentsCount} active batch
                  {student.activeEnrollmentsCount === 1 ? "" : "es"}
                </span>
              </div>
              <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-galla-ink-soft">
                <span className="inline-flex items-center gap-1.5 text-galla-ink font-medium">
                  <Phone className="h-3.5 w-3.5 text-galla-teal" />
                  {student.phone}
                </span>
                {student.email && (
                  <span className="inline-flex items-center gap-1.5">
                    <Mail className="h-3.5 w-3.5 text-galla-teal" />
                    {student.email}
                  </span>
                )}
                {student.address && (
                  <span className="inline-flex items-center gap-1.5">
                    <MapPin className="h-3.5 w-3.5 text-galla-teal" />
                    {student.address}
                  </span>
                )}
              </div>
            </div>
          </div>

          {(student.guardianName || student.guardianPhone || student.notes) && (
            <div className="rounded-xl border border-galla-line bg-galla-paper/60 p-3.5 space-y-1.5 text-xs">
              {(student.guardianName || student.guardianPhone) && (
                <div className="flex items-center gap-1.5 text-galla-ink">
                  <ShieldCheck className="h-3.5 w-3.5 text-galla-teal shrink-0" />
                  <span>
                    Guardian:{" "}
                    <strong>{student.guardianName || "—"}</strong>
                    {student.guardianPhone ? ` · ${student.guardianPhone}` : ""}
                  </span>
                </div>
              )}
              {student.notes && (
                <p className="text-galla-ink-soft">{student.notes}</p>
              )}
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-galla-line bg-galla-surface p-5 flex flex-col justify-between space-y-3">
          <h3 className="text-xs font-bold uppercase tracking-wider text-galla-ink-soft">
            Student Fee Summary
          </h3>
          <div className="space-y-2.5 text-sm">
            <div className="flex items-center justify-between">
              <span className="text-galla-ink-soft">Total Course Fees</span>
              <span className="font-bold text-galla-ink">
                {formatRupee(totalNet)}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-galla-ink-soft">Total Paid</span>
              <span className="font-bold text-emerald-600">
                {formatRupee(totalPaid)}
              </span>
            </div>
            <div className="flex items-center justify-between border-t border-galla-line pt-2.5">
              <span className="font-semibold text-galla-ink">Balance Pending</span>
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

      {/* Enrolled Batches & Fee Ledger */}
      <div className="rounded-2xl border border-galla-line bg-galla-surface overflow-hidden shadow-xs">
        <div className="flex items-center justify-between border-b border-galla-line px-5 py-4">
          <div className="flex items-center gap-2">
            <GraduationCap className="h-4.5 w-4.5 text-galla-teal" />
            <h3 className="font-heading text-base font-bold text-galla-ink">
              Enrolled Courses &amp; Batches ({enrollments.length})
            </h3>
          </div>
        </div>

        {enrollments.length === 0 ? (
          <div className="p-8 text-center text-sm text-galla-ink-soft">
            This student is not enrolled in any batch yet. Click &ldquo;Enroll in Another Batch&rdquo; above to add one.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-galla-line bg-galla-paper/70 text-[11px] font-bold uppercase tracking-wider text-galla-ink-soft">
                  <th className="px-4 py-3">Enrollment #</th>
                  <th className="px-4 py-3">Course &amp; Batch</th>
                  <th className="px-4 py-3">Schedule &amp; Dates</th>
                  <th className="px-4 py-3 text-right">Net Fee</th>
                  <th className="px-4 py-3 text-right">Paid</th>
                  <th className="px-4 py-3 text-right">Pending</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-galla-line text-sm">
                {enrollments.map((enr) => {
                  const batch = batchMap.get(enr.batchId);
                  const records = batch?.attendanceRecords || [];
                  const attendedCount = records.length > 0
                    ? records.filter((rec) =>
                        rec.presentEnrollmentIds.includes(enr.id),
                      ).length
                    : enr.attendedClasses;
                  return (
                    <tr key={enr.id} className="hover:bg-galla-paper/40 transition">
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <div className="font-mono text-xs font-bold text-galla-teal">
                          {enr.enrollmentNumber}
                        </div>
                        <span
                          className={`mt-1 inline-block rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                            enr.status === "active"
                              ? "bg-emerald-100 text-emerald-800"
                              : enr.status === "completed"
                                ? "bg-blue-100 text-blue-800"
                                : "bg-slate-100 text-slate-700"
                          }`}
                        >
                          {enr.status}
                        </span>
                        {attendedCount > 0 && (
                          <div className="mt-1 text-[10px] font-semibold text-galla-ink-soft">
                            Attended:{" "}
                            {records.length > 0
                              ? `${attendedCount} / ${records.length}`
                              : attendedCount}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3.5 min-w-[200px]">
                        <div className="font-heading font-bold text-galla-ink">
                          {enr.courseName}
                        </div>
                        <div className="text-xs text-galla-ink-soft">
                          {enr.batchName}
                          {batch?.tutorName ? ` · Tutor: ${batch.tutorName}` : ""}
                        </div>
                        {enr.dueDate && enr.amountPending > 0 && (
                          <div className="mt-0.5 text-[11px] font-medium text-amber-700">
                            Due: {formatDisplayDate(enr.dueDate)}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-xs text-galla-ink-soft whitespace-nowrap">
                        {batch ? (
                          <div className="space-y-0.5">
                            <div className="inline-flex items-center gap-1 font-semibold text-galla-ink">
                              <CalendarClock className="h-3.5 w-3.5 text-galla-teal" />
                              {formatMinutesTo12h(batch.startMinutes)} –{" "}
                              {formatMinutesTo12h(batch.endMinutes)}
                            </div>
                            <div>
                              {batch.daysOfWeek.join(", ")}
                            </div>
                            <div>
                              {formatDisplayDate(batch.startDate)} →{" "}
                              {formatDisplayDate(batch.endDate)}
                            </div>
                          </div>
                        ) : (
                          "—"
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
                              ? "Collect Fee / Manage"
                              : "Manage"}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Dedicated Day-Wise Attendance History per Batch */}
      {enrollmentsWithAttendance.length > 0 && (
        <div className="rounded-2xl border border-galla-line bg-galla-surface overflow-hidden shadow-xs">
          <div className="flex items-center justify-between border-b border-galla-line px-5 py-4">
            <div className="flex items-center gap-2">
              <ClipboardCheck className="h-4.5 w-4.5 text-galla-teal" />
              <div>
                <h3 className="font-heading text-base font-bold text-galla-ink">
                  Attendance History
                </h3>
                <p className="text-xs text-galla-ink-soft">
                  Class-by-class attendance recorded across enrolled batches
                </p>
              </div>
            </div>
          </div>

          <div className="divide-y divide-galla-line">
            {enrollmentsWithAttendance.map(({ enr, records }) => {
              const presentCount = records.filter((rec) =>
                rec.presentEnrollmentIds.includes(enr.id),
              ).length;
              return (
                <div key={enr.id} className="p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="font-heading text-sm font-bold text-galla-ink">
                        {enr.courseName} — {enr.batchName}
                      </div>
                      <div className="font-mono text-[11px] text-galla-ink-soft">
                        {enr.enrollmentNumber}
                      </div>
                    </div>
                    <span className="rounded-lg border border-galla-line bg-galla-paper px-2.5 py-1 text-xs font-semibold text-galla-ink tabular-nums">
                      Attended: {presentCount} / {records.length}
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {records.map((rec) => {
                      const present = rec.presentEnrollmentIds.includes(enr.id);
                      return (
                        <div
                          key={`${enr.id}-${rec.dateYmd}`}
                          className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium ${
                            present
                              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                              : "border-galla-line bg-galla-paper/60 text-galla-ink-soft"
                          }`}
                        >
                          {present ? (
                            <Check className="h-3 w-3 text-emerald-600" />
                          ) : (
                            <span className="text-[11px] leading-none">—</span>
                          )}
                          <span>{formatDisplayDate(rec.dateYmd)}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
