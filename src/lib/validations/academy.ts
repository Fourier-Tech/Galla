import { z } from "zod";
import { ACADEMY_WEEKDAYS, parseTimeToMinutes } from "@/lib/academy/schedule";
import { ACADEMY_EXPENSE_CATEGORIES } from "@/lib/db/models/academy-expense.model";

export const academyTutorSchema = z.object({
  id: z.string().optional(),
  name: z.string().trim().min(2, "Tutor name must be at least 2 characters").max(120),
  phone: z.string().trim().max(25).optional(),
  email: z.string().trim().email("Enter a valid email").optional().or(z.literal("")),
  specialization: z.string().trim().max(120).optional(),
  payType: z.enum(["salary", "commission_pct", "per_student"]),
  payRate: z.number().min(0).max(10_000_000),
  notes: z.string().trim().max(500).optional(),
  isActive: z.boolean().optional(),
});

export const academyCourseSchema = z.object({
  id: z.string().optional(),
  name: z.string().trim().min(2, "Course name must be at least 2 characters").max(150),
  category: z.string().trim().min(1, "Category is required").max(80),
  description: z.string().trim().max(800).optional(),
  durationValue: z.number().int().min(1).max(365),
  durationUnit: z.enum(["days", "weeks", "months"]),
  totalSessions: z.number().int().min(1).max(1000).optional().nullable(),
  courseFee: z.number().min(0).max(10_000_000),
  defaultTutorId: z.string().trim().optional().nullable(),
  syllabus: z.string().trim().max(3000).optional(),
  isActive: z.boolean().optional(),
});

export const academyBatchDayScheduleSchema = z
  .object({
    day: z.enum(ACADEMY_WEEKDAYS),
    startTime: z.string().trim().min(4),
    endTime: z.string().trim().min(4),
  })
  .refine(
    (data) => {
      const s = parseTimeToMinutes(data.startTime);
      const e = parseTimeToMinutes(data.endTime);
      return s !== null && e !== null && e > s;
    },
    { message: "Custom day end time must be after start time", path: ["endTime"] },
  );

export const academyBatchSchema = z
  .object({
    id: z.string().optional(),
    courseId: z.string().min(1, "Course is required"),
    tutorId: z.string().min(1, "Tutor is required"),
    name: z.string().trim().min(2, "Batch name must be at least 2 characters").max(150),
    startDate: z.string().trim().min(1, "Start date is required"),
    endDate: z.string().trim().min(1, "End date is required"),
    daysOfWeek: z.array(z.enum(ACADEMY_WEEKDAYS)).min(1, "Select at least one weekday"),
    startTime: z.string().trim().min(4),
    endTime: z.string().trim().min(4),
    daySchedules: z.array(academyBatchDayScheduleSchema).optional().default([]),
    maxSeats: z.number().int().min(1).max(500).optional().nullable(),
    batchFee: z.number().min(0).max(10_000_000),
    status: z.enum(["upcoming", "ongoing", "completed", "cancelled"]).optional(),
    notes: z.string().trim().max(600).optional(),
  })
  .refine(
    (data) => new Date(data.startDate).getTime() <= new Date(data.endDate).getTime(),
    { message: "End date must be on or after start date", path: ["endDate"] },
  )
  .refine(
    (data) => {
      const s = parseTimeToMinutes(data.startTime);
      const e = parseTimeToMinutes(data.endTime);
      return s !== null && e !== null && e > s;
    },
    { message: "End time must be after start time", path: ["endTime"] },
  );

export const academyStudentSchema = z.object({
  id: z.string().optional(),
  name: z.string().trim().min(2, "Student name is required").max(120),
  phone: z
    .string()
    .trim()
    .min(7, "Valid phone number is required")
    .max(20),
  email: z.string().trim().email("Enter a valid email").optional().or(z.literal("")),
  address: z.string().trim().max(300).optional(),
  guardianName: z.string().trim().max(120).optional(),
  guardianPhone: z.string().trim().max(25).optional(),
  notes: z.string().trim().max(600).optional(),
});

export const academyBatchEnrollmentItemSchema = z
  .object({
    batchId: z.string().min(1, "Please select a batch"),
    agreedFee: z.number().min(0).max(10_000_000),
    discount: z.number().min(0).max(10_000_000).default(0),
    initialPaid: z.number().min(0).max(10_000_000).default(0),
    dueDate: z.string().trim().optional().nullable(),
  })
  .refine((d) => d.discount <= d.agreedFee, {
    message: "Discount cannot exceed agreed fee",
    path: ["discount"],
  })
  .refine((d) => d.initialPaid <= Math.max(0, d.agreedFee - d.discount), {
    message: "Initial payment cannot exceed net fee",
    path: ["initialPaid"],
  });

export const academyEnrollmentCreateSchema = z
  .object({
    studentId: z.string().optional(),
    studentName: z.string().trim().min(2).max(120).optional(),
    studentPhone: z.string().trim().min(7).max(20).optional(),
    studentEmail: z.string().trim().email().optional().or(z.literal("")),
    studentAddress: z.string().trim().max(300).optional(),
    enrollments: z.array(academyBatchEnrollmentItemSchema).min(1).max(20).optional(),
    batchId: z.string().min(1, "Please select a batch").optional(),
    agreedFee: z.number().min(0).max(10_000_000).optional(),
    discount: z.number().min(0).max(10_000_000).default(0),
    initialPaid: z.number().min(0).max(10_000_000).default(0),
    paymentMode: z.enum(["cash", "upi", "card"]).default("upi"),
    dueDate: z.string().trim().optional().nullable(),
    notes: z.string().trim().max(600).optional(),
  })
  .refine(
    (d) => Boolean(d.studentId) || (Boolean(d.studentName) && Boolean(d.studentPhone)),
    { message: "Select an existing student or enter name & phone", path: ["studentId"] },
  )
  .refine(
    (d) =>
      Boolean(d.enrollments?.length) ||
      (Boolean(d.batchId) && d.agreedFee !== undefined),
    { message: "Select at least one batch", path: ["enrollments"] },
  )
  .refine(
    (d) => {
      if (d.enrollments?.length || d.agreedFee === undefined) return true;
      return d.discount <= d.agreedFee;
    },
    {
      message: "Discount cannot exceed agreed fee",
      path: ["discount"],
    },
  )
  .refine(
    (d) => {
      if (d.enrollments?.length || d.agreedFee === undefined) return true;
      return d.initialPaid <= Math.max(0, d.agreedFee - d.discount);
    },
    {
      message: "Initial payment cannot exceed net fee",
      path: ["initialPaid"],
    },
  )
  .refine(
    (d) => {
      if (!d.enrollments?.length) return true;
      return new Set(d.enrollments.map((item) => item.batchId)).size === d.enrollments.length;
    },
    {
      message: "Duplicate batch selected.",
      path: ["enrollments"],
    },
  );

export const academyFeePaymentSchema = z.object({
  enrollmentId: z.string().min(1),
  amount: z.number().positive("Amount must be greater than zero").max(10_000_000),
  mode: z.enum(["cash", "upi", "card"]),
  notes: z.string().trim().max(300).optional(),
  dueDate: z.string().trim().optional().nullable(),
});

export const academyEnrollmentTransferSchema = z.object({
  enrollmentId: z.string().min(1),
  targetBatchId: z.string().min(1, "Target batch is required"),
  notes: z.string().trim().max(300).optional(),
});

export const academyEnrollmentStatusSchema = z.object({
  enrollmentId: z.string().min(1),
  status: z.enum(["active", "completed", "dropped"]),
  refundAmount: z.number().min(0).max(10_000_000).optional(),
  refundMode: z.enum(["cash", "upi", "card"]).optional(),
  notes: z.string().trim().max(400).optional(),
});

export const academyTodayBatchTimeSchema = z
  .object({
    batchId: z.string().min(1, "Batch is required"),
    startTime: z.string().trim().min(4),
    endTime: z.string().trim().min(4),
    reason: z.string().trim().max(250).optional(),
    autoSendWhatsapp: z.boolean().optional().default(true),
  })
  .refine(
    (data) => {
      const s = parseTimeToMinutes(data.startTime);
      const e = parseTimeToMinutes(data.endTime);
      return s !== null && e !== null && e > s;
    },
    { message: "End time must be after start time", path: ["endTime"] },
  );

export const academyTodayHolidaySchema = z.object({
  batchIds: z.array(z.string().min(1)).optional().default([]),
  declareAllToday: z.boolean().optional().default(false),
  restoreScheduled: z.boolean().optional().default(false),
  reason: z.string().trim().max(250).optional(),
  autoSendWhatsapp: z.boolean().optional().default(true),
});

export const academyToggleBatchCancelSchema = z.object({
  batchId: z.string().min(1, "Batch is required"),
  cancel: z.boolean(),
});

export const academyBatchAttendanceSchema = z.object({
  batchId: z.string().min(1, "Batch is required"),
  dateYmd: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD")
    .optional(),
  presentEnrollmentIds: z.array(z.string().min(1)),
});

export const academyExpenseSchema = z
  .object({
    category: z.union([z.enum(ACADEMY_EXPENSE_CATEGORIES), z.string().trim().min(1).max(80)]),
    amount: z.number().min(0).max(10_000_000),
    description: z.string().trim().min(2, "Description is required").max(300),
    expenseDate: z.string().trim().optional(),
    tutorId: z.string().trim().optional().nullable(),
    batchId: z.string().trim().optional().nullable(),
    sourceProductId: z.string().trim().optional().nullable(),
    sourceQuantity: z.number().int().min(1).max(10_000).optional().nullable(),
    paymentMode: z
      .enum(["cash", "upi", "card", "bank_transfer", "internal_transfer"])
      .default("upi"),
    notes: z.string().trim().max(500).optional(),
  })
  .refine(
    (d) =>
      d.category !== "Salon Product Usage" ||
      (Boolean(d.sourceProductId) && Boolean(d.sourceQuantity && d.sourceQuantity >= 1)),
    {
      message: "Select a Salon Product and quantity for Salon Product Usage",
      path: ["sourceProductId"],
    },
  );
