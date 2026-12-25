export type AcademyTabId =
  | "overview"
  | "courses"
  | "batches"
  | "students"
  | "tutors"
  | "expenses"
  | "analytics"
  | "profile";

export type AcademyRole = "owner" | "staff" | "admin";

export interface AcademyTutorRow {
  id: string;
  name: string;
  phone: string;
  email: string;
  specialization: string;
  payType: "salary" | "commission_pct" | "per_student";
  payRate: number;
  notes: string;
  isActive: boolean;
}

export interface AcademyCourseRow {
  id: string;
  name: string;
  category: string;
  description: string;
  durationValue: number;
  durationUnit: "days" | "weeks" | "months";
  totalSessions?: number | null;
  courseFee: number;
  defaultTutorId: string | null;
  defaultTutorName: string;
  syllabus: string;
  isActive: boolean;
}

import type { AcademyWeekday } from "@/lib/academy/schedule";

export interface AcademyBatchDateOverride {
  dateYmd: string;
  type: "rescheduled" | "holiday";
  startTime?: string;
  endTime?: string;
  startMinutes?: number;
  endMinutes?: number;
  reason?: string;
}

export interface AcademyBatchAttendanceRow {
  dateYmd: string;
  presentEnrollmentIds: string[];
}

export interface AcademyBatchDaySchedule {
  day: AcademyWeekday;
  startTime: string;
  endTime: string;
  startMinutes: number;
  endMinutes: number;
}

export interface AcademyBatchRow {
  id: string;
  courseId: string;
  courseName: string;
  tutorId: string;
  tutorName: string;
  name: string;
  startDate: string;
  endDate: string;
  daysOfWeek: string[];
  startTime: string;
  endTime: string;
  startMinutes: number;
  endMinutes: number;
  daySchedules?: AcademyBatchDaySchedule[];
  maxSeats: number | null;
  batchFee: number;
  status: "upcoming" | "ongoing" | "completed" | "cancelled";
  dateOverrides?: AcademyBatchDateOverride[];
  attendanceRecords?: AcademyBatchAttendanceRow[];
  todayPresentEnrollmentIds?: string[];
  attendanceSessionsCount?: number;
  notes: string;
  enrolledCount: number;
}

export interface AcademyStudentRow {
  id: string;
  name: string;
  phone: string;
  email: string;
  address: string;
  guardianName: string;
  guardianPhone: string;
  notes: string;
  activeEnrollmentsCount: number;
}

export interface AcademyPaymentRow {
  amount: number;
  mode: "cash" | "upi" | "card";
  type: "admission" | "installment" | "full_payment" | "refund";
  notes: string;
  recordedAt: string;
  recordedBy: AcademyRole;
}

export interface AcademyEnrollmentRow {
  id: string;
  enrollmentNumber: string;
  studentId: string;
  studentName: string;
  studentPhone: string;
  batchId: string;
  batchName: string;
  courseId: string;
  courseName: string;
  agreedFee: number;
  discount: number;
  netFee: number;
  amountPaid: number;
  amountPending: number;
  paymentMode: "cash" | "upi" | "card" | "split";
  payments: AcademyPaymentRow[];
  dueDate: string | null;
  status: "active" | "completed" | "dropped" | "transferred";
  attendedClasses: number;
  notes: string;
  enrolledAt: string;
  completedAt: string | null;
}

export interface AcademyExpenseRow {
  id: string;
  category: string;
  amount: number;
  description: string;
  expenseDate: string;
  tutorId: string | null;
  tutorName: string;
  batchId: string | null;
  batchName: string;
  sourceProductId: string | null;
  sourceProductName: string;
  sourceQuantity: number | null;
  sourceUnitCost: number | null;
  linkedOrderNumber: string;
  paymentMode: "cash" | "upi" | "card" | "bank_transfer" | "internal_transfer";
  recordedBy: AcademyRole;
  notes: string;
}

export interface AcademySalonProductOption {
  id: string;
  name: string;
  category: string;
  stock: number;
  purchaseCost: number;
}

export interface AcademyAnalyticsSummary {
  totalFeesCollected: number;
  totalExpenses: number;
  netProfit: number;
  marginPercent: number;
  pendingFeesTotal: number;
  enrollmentsCount: number;
  activeStudentsCount: number;
  expensesByCategory: Array<{ category: string; amount: number; count: number }>;
  courseBreakdown: Array<{
    courseId: string;
    courseName: string;
    enrollmentsCount: number;
    collectedInr: number;
    pendingInr: number;
  }>;
  tutorBreakdown: Array<{
    tutorId: string;
    tutorName: string;
    batchesCount: number;
    payoutsInr: number;
  }>;
  monthlyTrend: Array<{
    monthKey: string;
    label: string;
    revenue: number;
    expenses: number;
    profit: number;
  }>;
}
