import { Types } from "mongoose";
import { connectToDatabase } from "@/lib/db/mongodb";
import { Tenant, resolveTenantModules } from "@/lib/db/models/tenant.model";
import { User } from "@/lib/db/models/user.model";
import { AcademyTutor } from "@/lib/db/models/academy-tutor.model";
import { AcademyCourse } from "@/lib/db/models/academy-course.model";
import { AcademyBatch } from "@/lib/db/models/academy-batch.model";
import { AcademyStudent } from "@/lib/db/models/academy-student.model";
import { AcademyEnrollment } from "@/lib/db/models/academy-enrollment.model";
import { AcademyExpense } from "@/lib/db/models/academy-expense.model";
import { Product } from "@/lib/db/models/product.model";
import { getTodayISTBounds } from "@/lib/utils";
import { hasTenantFeature } from "@/lib/features/feature-gate";
import { WHATSAPP_OFFERS_FEATURE_KEY } from "@/lib/features/feature-registry";
import { computeBatchStatus, getIstTodayContext, type AcademyWeekday } from "@/lib/academy/schedule";
import type { ActiveRole } from "@/lib/auth/role-session";
import type {
  AcademyBatchRow,
  AcademyCourseRow,
  AcademyEnrollmentRow,
  AcademyExpenseRow,
  AcademySalonProductOption,
  AcademyStudentRow,
  AcademyTutorRow,
} from "@/types/academy";
import type { DashboardSalonProfile } from "@/types/dashboard";

export interface AcademyInitialData {
  resolvedTenantId: string;
  academyName: string;
  enabledModules: { shop: boolean; academy: boolean };
  tenantStatus: "active" | "suspended" | "trial";
  planType: "trial" | "active";
  planExpiresAt: string | null;
  currency: string;
  profile: DashboardSalonProfile;
  tutors: AcademyTutorRow[];
  courses: AcademyCourseRow[];
  batches: AcademyBatchRow[];
  students: AcademyStudentRow[];
  enrollments: AcademyEnrollmentRow[];
  expenses: AcademyExpenseRow[];
  salonProducts: AcademySalonProductOption[];
  todayFeesCollected: number;
  todayExpensesTotal: number;
  pendingFeesTotal: number;
  whatsappAutomated: boolean;
}

export async function getAcademyInitialData(
  userId: string,
  tenantId: string,
  userEmail: string | undefined,
  role: ActiveRole | null,
): Promise<AcademyInitialData | null> {
  if (!tenantId || !Types.ObjectId.isValid(tenantId)) return null;

  await connectToDatabase();
  const tenantObjectId = new Types.ObjectId(tenantId);

  const tenant = await Tenant.findById(tenantObjectId)
    .select("+whatsappConfig.encryptedAccessToken")
    .lean();
  if (!tenant) return null;

  const { todayYmd } = getIstTodayContext();
  const enabledModules = resolveTenantModules(tenant);
  const { start: todayStart, end: todayEnd } = getTodayISTBounds();
  const isOwnerOrAdmin = role === "owner" || role === "admin";
  const isStaff = role === "staff";

  const whatsappFeatureEnabled = isStaff
    ? false
    : await hasTenantFeature(tenantId, WHATSAPP_OFFERS_FEATURE_KEY);
  const wc = tenant.whatsappConfig;
  const hasCoreWaba = Boolean(
    wc?.enabled && wc?.phoneNumberId && wc?.encryptedAccessToken,
  );
  const whatsappAutomated = Boolean(whatsappFeatureEnabled && hasCoreWaba);

  const [
    ownerUser,
    rawTutors,
    rawCourses,
    rawBatches,
    rawStudents,
    rawEnrollments,
    rawExpenses,
    rawSalonProducts,
  ] = await Promise.all([
    User.findOne({ tenantId: tenantObjectId }).select("ownerEmail").lean(),
    AcademyTutor.find({ tenantId: tenantObjectId }).sort({ isActive: -1, name: 1 }).lean(),
    AcademyCourse.find({ tenantId: tenantObjectId }).sort({ isActive: -1, name: 1 }).lean(),
    AcademyBatch.find({ tenantId: tenantObjectId }).sort({ startDate: -1 }).lean(),
    AcademyStudent.find({ tenantId: tenantObjectId }).sort({ name: 1 }).lean(),
    AcademyEnrollment.find({ tenantId: tenantObjectId }).sort({ enrolledAt: -1 }).lean(),
    AcademyExpense.find({
      tenantId: tenantObjectId,
      isDeleted: { $ne: true },
      // Staff privacy boundary: staff only see today's expenses & never see historical tutor payouts
      ...(isStaff
        ? {
            expenseDate: { $gte: todayStart, $lte: todayEnd },
            category: { $nin: ["Tutor Salary", "Tutor Commission"] },
          }
        : {}),
    })
      .sort({ expenseDate: -1, createdAt: -1 })
      .limit(isStaff ? 100 : 300)
      .lean(),
    enabledModules.shop
      ? Product.find({ tenantId: tenantObjectId, isActive: true })
          .select("name category stock purchaseCost")
          .sort({ name: 1 })
          .lean()
      : Promise.resolve([]),
  ]);

  // Compute live enrolled counts per batch & student + today's Academy summary
  const batchEnrolledMap = new Map<string, number>();
  const studentActiveMap = new Map<string, number>();
  let todayFeesCollected = 0;
  let pendingFeesTotal = 0;

  for (const enr of rawEnrollments) {
    if (enr.status === "active") {
      const bid = enr.batchId.toString();
      batchEnrolledMap.set(bid, (batchEnrolledMap.get(bid) || 0) + 1);
      const sid = enr.studentId.toString();
      studentActiveMap.set(sid, (studentActiveMap.get(sid) || 0) + 1);
      pendingFeesTotal += Math.max(0, Number(enr.amountPending) || 0);
    }
    for (const p of enr.payments || []) {
      const pTime = new Date(p.recordedAt).getTime();
      if (pTime >= todayStart.getTime() && pTime <= todayEnd.getTime()) {
        todayFeesCollected += p.type === "refund" ? -Math.abs(p.amount) : p.amount;
      }
    }
  }

  // Compute today's total Academy expenses cleanly across ALL non-deleted today expenses
  let todayExpensesTotal = 0;
  if (isStaff) {
    const todayExpAgg = await AcademyExpense.aggregate([
      {
        $match: {
          tenantId: tenantObjectId,
          isDeleted: { $ne: true },
          expenseDate: { $gte: todayStart, $lte: todayEnd },
        },
      },
      { $group: { _id: null, total: { $sum: "$amount" } } },
    ]);
    todayExpensesTotal = todayExpAgg[0]?.total || 0;
  } else {
    for (const exp of rawExpenses) {
      const eTime = new Date(exp.expenseDate).getTime();
      if (eTime >= todayStart.getTime() && eTime <= todayEnd.getTime()) {
        todayExpensesTotal += Number(exp.amount) || 0;
      }
    }
  }

  return {
    resolvedTenantId: tenant._id.toString(),
    academyName: tenant.name,
    enabledModules,
    tenantStatus: tenant.status || "active",
    planType: tenant.planType || "trial",
    planExpiresAt: tenant.planExpiresAt ? new Date(tenant.planExpiresAt).toISOString() : null,
    currency: tenant.settings?.currency || "INR",
    profile: {
      id: tenant._id.toString(),
      tenantCode: tenant.tenantCode || "",
      name: tenant.name || "",
      slug: tenant.slug || "",
      email: isOwnerOrAdmin ? ownerUser?.ownerEmail || userEmail || "" : "",
      phone: tenant.phone || "",
      address: tenant.address || "",
      gstin: tenant.gstin || "",
      stateCode: tenant.stateCode || "",
      profileImageUrl: tenant.profileImageUrl || "",
      profileImagePublicId: isOwnerOrAdmin ? tenant.profileImagePublicId || "" : "",
      googleReviewUrl: tenant.googleReviewUrl || "",
      status: tenant.status || "active",
      currency: tenant.settings?.currency || "INR",
      ownerName: tenant.name || "Owner",
    },
    tutors: rawTutors.map((t) => ({
      id: t._id.toString(),
      name: t.name,
      phone: t.phone || "",
      email: t.email || "",
      specialization: t.specialization || "",
      payType: isOwnerOrAdmin
        ? t.payType === "custom"
          ? "salary"
          : t.payType
        : "salary",
      payRate: isOwnerOrAdmin ? t.payRate : 0,
      notes: t.notes || "",
      isActive: t.isActive,
    })),
    courses: rawCourses.map((c) => ({
      id: c._id.toString(),
      name: c.name,
      category: c.category || "Makeup",
      description: c.description || "",
      durationValue: c.durationValue,
      durationUnit: c.durationUnit,
      totalSessions: c.totalSessions ?? null,
      courseFee: c.courseFee,
      defaultTutorId: c.defaultTutorId ? c.defaultTutorId.toString() : null,
      defaultTutorName: c.defaultTutorName || "",
      syllabus: c.syllabus || "",
      isActive: c.isActive,
    })),
    batches: rawBatches.map((b) => ({
      id: b._id.toString(),
      courseId: b.courseId.toString(),
      courseName: b.courseName,
      tutorId: b.tutorId.toString(),
      tutorName: b.tutorName,
      name: b.name,
      startDate: new Date(b.startDate).toISOString().slice(0, 10),
      endDate: new Date(b.endDate).toISOString().slice(0, 10),
      daysOfWeek: b.daysOfWeek || [],
      startTime: b.startTime,
      endTime: b.endTime,
      startMinutes: b.startMinutes,
      endMinutes: b.endMinutes,
      daySchedules: (b.daySchedules || []).map((ds) => ({
        day: ds.day as AcademyWeekday,
        startTime: ds.startTime,
        endTime: ds.endTime,
        startMinutes: ds.startMinutes,
        endMinutes: ds.endMinutes,
      })),
      maxSeats: b.maxSeats ?? null,
      batchFee: b.batchFee,
      status: computeBatchStatus(b.startDate, b.endDate, b.status, todayYmd),
      dateOverrides: (b.dateOverrides || []).map((ov) => ({
        dateYmd: ov.dateYmd,
        type: ov.type,
        startTime: ov.startTime,
        endTime: ov.endTime,
        startMinutes: ov.startMinutes,
        endMinutes: ov.endMinutes,
        reason: ov.reason || "",
      })),
      attendanceRecords: [...(b.attendanceRecords || [])]
        .sort((a, c) => a.dateYmd.localeCompare(c.dateYmd))
        .map((r) => ({
          dateYmd: r.dateYmd,
          presentEnrollmentIds: r.presentEnrollmentIds.map((id) => id.toString()),
        })),
      todayPresentEnrollmentIds: (() => {
        const rec = (b.attendanceRecords || []).find((r) => r.dateYmd === todayYmd);
        return rec ? rec.presentEnrollmentIds.map((id) => id.toString()) : undefined;
      })(),
      attendanceSessionsCount: (b.attendanceRecords || []).length,
      notes: b.notes || "",
      enrolledCount: batchEnrolledMap.get(b._id.toString()) || 0,
    })),
    students: rawStudents.map((s) => ({
      id: s._id.toString(),
      name: s.name,
      phone: s.phone,
      email: s.email || "",
      address: s.address || "",
      guardianName: s.guardianName || "",
      guardianPhone: s.guardianPhone || "",
      notes: s.notes || "",
      activeEnrollmentsCount: studentActiveMap.get(s._id.toString()) || 0,
    })),
    enrollments: rawEnrollments.map((e) => ({
      id: e._id.toString(),
      enrollmentNumber: e.enrollmentNumber,
      studentId: e.studentId.toString(),
      studentName: e.studentName,
      studentPhone: e.studentPhone,
      batchId: e.batchId.toString(),
      batchName: e.batchName,
      courseId: e.courseId.toString(),
      courseName: e.courseName,
      agreedFee: e.agreedFee,
      discount: e.discount,
      netFee: e.netFee,
      amountPaid: e.amountPaid,
      amountPending: e.amountPending,
      paymentMode: e.paymentMode,
      payments: (e.payments || []).map((p) => ({
        amount: p.amount,
        mode: p.mode,
        type: p.type,
        notes: p.notes || "",
        recordedAt: new Date(p.recordedAt).toISOString(),
        recordedBy: p.recordedBy,
      })),
      dueDate: e.dueDate ? new Date(e.dueDate).toISOString().slice(0, 10) : null,
      status: e.status,
      attendedClasses: Number(e.attendedClasses) || 0,
      notes: e.notes || "",
      enrolledAt: new Date(e.enrolledAt).toISOString(),
      completedAt: e.completedAt ? new Date(e.completedAt).toISOString() : null,
    })),
    expenses: rawExpenses.map((ex) => ({
      id: ex._id.toString(),
      category: ex.category,
      amount: ex.amount,
      description: ex.description,
      expenseDate: new Date(ex.expenseDate).toISOString(),
      tutorId: ex.tutorId ? ex.tutorId.toString() : null,
      tutorName: ex.tutorName || "",
      batchId: ex.batchId ? ex.batchId.toString() : null,
      batchName: ex.batchName || "",
      sourceProductId: ex.sourceProductId ? ex.sourceProductId.toString() : null,
      sourceProductName: ex.sourceProductName || "",
      sourceQuantity: ex.sourceQuantity ?? null,
      sourceUnitCost: ex.sourceUnitCost ?? null,
      linkedOrderNumber: ex.linkedOrderNumber || "",
      paymentMode: ex.paymentMode,
      recordedBy: ex.recordedBy,
      notes: ex.notes || "",
    })),
    salonProducts: rawSalonProducts.map((p) => ({
      id: p._id.toString(),
      name: p.name,
      category: p.category || "General",
      stock: Number(p.stock) || 0,
      purchaseCost: Number(p.purchaseCost) || 0,
    })),
    todayFeesCollected,
    todayExpensesTotal,
    pendingFeesTotal,
    whatsappAutomated,
  };
}
