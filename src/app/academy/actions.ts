"use server";

import mongoose, { Types } from "mongoose";
import { revalidatePath } from "next/cache";
import { auth } from "@/auth";
import { getRoleSession } from "@/lib/auth/role-session";
import { connectToDatabase } from "@/lib/db/mongodb";
import { Tenant, resolveTenantModules } from "@/lib/db/models/tenant.model";
import { AcademyTutor } from "@/lib/db/models/academy-tutor.model";
import { AcademyCourse } from "@/lib/db/models/academy-course.model";
import { AcademyBatch } from "@/lib/db/models/academy-batch.model";
import { AcademyStudent } from "@/lib/db/models/academy-student.model";
import { AcademyEnrollment } from "@/lib/db/models/academy-enrollment.model";
import { AcademyExpense } from "@/lib/db/models/academy-expense.model";
import { Product } from "@/lib/db/models/product.model";
import { Order } from "@/lib/db/models/order.model";
import { Counter } from "@/lib/db/models/counter.model";
import { triggerLiveRollupSync } from "@/lib/analytics/rollup-service";
import { triggerTenantEvent } from "@/lib/realtime/pusher-server";
import {
  formatPhoneNumber,
  formatCustomerName,
  getTodayISTBounds,
} from "@/lib/utils";
import { decryptSecretToken } from "@/lib/security/token-crypto";
import { hasTenantFeature } from "@/lib/features/feature-gate";
import { WHATSAPP_OFFERS_FEATURE_KEY } from "@/lib/features/feature-registry";
import {
  normalizeWhatsAppPhone,
  sendMetaTemplateMessage,
} from "@/lib/whatsapp/meta-cloud";
import {
  computeBatchStatus,
  formatMinutesTo12h,
  getEffectiveBatchSlotForDate,
  getIstTodayContext,
  parseTimeToMinutes,
  schedulesOverlap,
} from "@/lib/academy/schedule";
import {
  academyBatchAttendanceSchema,
  academyBatchSchema,
  academyCourseSchema,
  academyEnrollmentCreateSchema,
  academyEnrollmentStatusSchema,
  academyEnrollmentTransferSchema,
  academyExpenseSchema,
  academyFeePaymentSchema,
  academyStudentSchema,
  academyTodayBatchTimeSchema,
  academyTodayHolidaySchema,
  academyToggleBatchCancelSchema,
  academyTutorSchema,
} from "@/lib/validations/academy";
import type { AcademyAnalyticsSummary } from "@/types/academy";

async function getAcademyContext(requireOwner = false) {
  const session = await auth();
  if (!session?.user?.tenantId) {
    throw new Error("Unauthorized");
  }
  const roleRes = await getRoleSession(session);
  const role = roleRes.role;
  if (!role || roleRes.evicted) {
    throw new Error("Role PIN lock active");
  }
  if (requireOwner && role !== "owner" && role !== "admin") {
    throw new Error("Owner authorization required");
  }

  await connectToDatabase();
  const tenantId = new Types.ObjectId(session.user.tenantId);
  const tenant = await Tenant.findById(tenantId)
    .select("status enabledModules tenantCode name")
    .lean();

  if (!tenant) throw new Error("Account not found");
  if (tenant.status === "suspended" && role !== "admin") {
    throw new Error("Account suspended");
  }

  const modules = resolveTenantModules(tenant);
  if (!modules.academy) {
    throw new Error("Academy module is not enabled on this account");
  }

  return {
    tenantId,
    tenantIdStr: tenantId.toString(),
    tenantCode: tenant.tenantCode || "0001",
    tenantName: tenant.name || "Galla Academy",
    role: role as "owner" | "staff" | "admin",
    modules,
  };
}

function revalidateAcademyPaths() {
  revalidatePath("/academy");
  revalidatePath("/academy/courses");
  revalidatePath("/academy/batches");
  revalidatePath("/academy/students");
  revalidatePath("/academy/tutors");
  revalidatePath("/academy/expenses");
  revalidatePath("/academy/analytics");
}

function formatClashError(prefix: string, batch: { name: string; daysOfWeek: string[]; startMinutes: number; endMinutes: number }) {
  return `${prefix} clashes with "${batch.name}" (${batch.daysOfWeek.join(", ")} • ${formatMinutesTo12h(batch.startMinutes)}–${formatMinutesTo12h(batch.endMinutes)}).`;
}

// ─── Tutors ────────────────────────────────────────────────────────────────
export async function saveAcademyTutorAction(rawInput: unknown) {
  try {
    const ctx = await getAcademyContext(false);
    const parsed = academyTutorSchema.safeParse(rawInput);
    if (!parsed.success) {
      return { success: false, error: parsed.error.issues[0]?.message || "Invalid tutor details." };
    }

    const d = parsed.data;
    const isOwner = ctx.role === "owner" || ctx.role === "admin";

    if (d.id) {
      if (!Types.ObjectId.isValid(d.id)) return { success: false, error: "Invalid tutor ID." };
      const updateSet: Record<string, unknown> = {
        name: d.name,
        phone: d.phone?.trim() ? formatPhoneNumber(d.phone) || d.phone.trim() : undefined,
        email: d.email?.trim() || undefined,
        specialization: d.specialization?.trim() || "Beauty & Hair",
        notes: d.notes?.trim() || undefined,
        ...(typeof d.isActive === "boolean" ? { isActive: d.isActive } : {}),
      };
      if (isOwner) {
        updateSet.payType = d.payType;
        updateSet.payRate = d.payRate;
      }

      const updated = await AcademyTutor.findOneAndUpdate(
        { _id: d.id, tenantId: ctx.tenantId },
        { $set: updateSet },
        { returnDocument: "after" },
      ).lean();
      if (!updated) return { success: false, error: "Tutor not found." };

      await Promise.all([
        AcademyBatch.updateMany(
          { tenantId: ctx.tenantId, tutorId: updated._id },
          { $set: { tutorName: updated.name } },
        ),
        AcademyCourse.updateMany(
          { tenantId: ctx.tenantId, defaultTutorId: updated._id },
          { $set: { defaultTutorName: updated.name } },
        ),
      ]);

      revalidateAcademyPaths();
      return { success: true };
    }

    await AcademyTutor.create({
      tenantId: ctx.tenantId,
      name: d.name,
      phone: d.phone?.trim() ? formatPhoneNumber(d.phone) || d.phone.trim() : undefined,
      email: d.email?.trim() || undefined,
      specialization: d.specialization?.trim() || "Beauty & Hair",
      payType: isOwner ? d.payType : "salary",
      payRate: isOwner ? d.payRate : 0,
      notes: d.notes?.trim() || undefined,
      isActive: true,
    });

    revalidateAcademyPaths();
    return { success: true };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : "Unable to save tutor." };
  }
}

export async function deleteAcademyTutorAction(tutorId: string) {
  try {
    const ctx = await getAcademyContext(true);
    if (!Types.ObjectId.isValid(tutorId)) return { success: false, error: "Invalid tutor ID." };

    const activeBatch = await AcademyBatch.findOne({
      tenantId: ctx.tenantId,
      tutorId: new Types.ObjectId(tutorId),
      status: { $in: ["upcoming", "ongoing"] },
    })
      .select("name")
      .lean();
    if (activeBatch) {
      return {
        success: false,
        error: `Cannot delete tutor while assigned to active/upcoming batch "${activeBatch.name}".`,
      };
    }

    await AcademyTutor.deleteOne({ _id: tutorId, tenantId: ctx.tenantId });
    revalidateAcademyPaths();
    return { success: true };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : "Unable to delete tutor." };
  }
}

// ─── Courses ───────────────────────────────────────────────────────────────
export async function saveAcademyCourseAction(rawInput: unknown) {
  try {
    const ctx = await getAcademyContext(false);
    const parsed = academyCourseSchema.safeParse(rawInput);
    if (!parsed.success) {
      return { success: false, error: parsed.error.issues[0]?.message || "Invalid course details." };
    }

    const d = parsed.data;
    let defaultTutorId: Types.ObjectId | null = null;
    let defaultTutorName = "";
    if (d.defaultTutorId && Types.ObjectId.isValid(d.defaultTutorId)) {
      const tutor = await AcademyTutor.findOne({
        _id: d.defaultTutorId,
        tenantId: ctx.tenantId,
      })
        .select("name")
        .lean();
      if (tutor) {
        defaultTutorId = tutor._id;
        defaultTutorName = tutor.name;
      }
    }

    if (d.id) {
      if (!Types.ObjectId.isValid(d.id)) return { success: false, error: "Invalid course ID." };
      const updated = await AcademyCourse.findOneAndUpdate(
        { _id: d.id, tenantId: ctx.tenantId },
        {
          $set: {
            name: d.name,
            category: d.category,
            description: d.description || undefined,
            durationValue: d.durationValue,
            durationUnit: d.durationUnit,
            totalSessions: d.totalSessions ?? undefined,
            courseFee: d.courseFee,
            defaultTutorId,
            defaultTutorName,
            syllabus: d.syllabus || undefined,
            ...(typeof d.isActive === "boolean" ? { isActive: d.isActive } : {}),
          },
        },
        { returnDocument: "after" },
      ).lean();
      if (!updated) return { success: false, error: "Course not found." };
      revalidateAcademyPaths();
      return { success: true };
    }

    await AcademyCourse.create({
      tenantId: ctx.tenantId,
      name: d.name,
      category: d.category,
      description: d.description || undefined,
      durationValue: d.durationValue,
      durationUnit: d.durationUnit,
      totalSessions: d.totalSessions ?? undefined,
      courseFee: d.courseFee,
      defaultTutorId,
      defaultTutorName,
      syllabus: d.syllabus || undefined,
      isActive: true,
    });

    revalidateAcademyPaths();
    return { success: true };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : "Unable to save course." };
  }
}

export async function deleteAcademyCourseAction(courseId: string) {
  try {
    const ctx = await getAcademyContext(true);
    if (!Types.ObjectId.isValid(courseId)) return { success: false, error: "Invalid course ID." };

    const activeBatch = await AcademyBatch.findOne({
      tenantId: ctx.tenantId,
      courseId: new Types.ObjectId(courseId),
      status: { $in: ["upcoming", "ongoing"] },
    })
      .select("name")
      .lean();
    if (activeBatch) {
      return {
        success: false,
        error: `Cannot delete course with active/upcoming batch "${activeBatch.name}".`,
      };
    }

    await AcademyCourse.deleteOne({ _id: courseId, tenantId: ctx.tenantId });
    revalidateAcademyPaths();
    return { success: true };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : "Unable to delete course." };
  }
}

// ─── Batches (with strict Tutor + Enrolled Student Overlap Enforcement) ─────
export async function saveAcademyBatchAction(rawInput: unknown) {
  try {
    const ctx = await getAcademyContext(false);
    const parsed = academyBatchSchema.safeParse(rawInput);
    if (!parsed.success) {
      return { success: false, error: parsed.error.issues[0]?.message || "Invalid batch details." };
    }

    const d = parsed.data;
    if (!Types.ObjectId.isValid(d.courseId) || !Types.ObjectId.isValid(d.tutorId)) {
      return { success: false, error: "Invalid course or tutor reference." };
    }

    const startMinutes = parseTimeToMinutes(d.startTime);
    const endMinutes = parseTimeToMinutes(d.endTime);
    if (startMinutes === null || endMinutes === null || endMinutes <= startMinutes) {
      return { success: false, error: "Invalid batch class time slot." };
    }

    const [course, tutor] = await Promise.all([
      AcademyCourse.findOne({ _id: d.courseId, tenantId: ctx.tenantId }).select("name").lean(),
      AcademyTutor.findOne({ _id: d.tutorId, tenantId: ctx.tenantId }).select("name").lean(),
    ]);
    if (!course) return { success: false, error: "Course not found." };
    if (!tutor) return { success: false, error: "Tutor not found." };

    const startDate = new Date(d.startDate);
    const endDate = new Date(d.endDate);
    let existingStoredStatus: string | null = null;
    if (d.id) {
      if (!Types.ObjectId.isValid(d.id)) return { success: false, error: "Invalid batch ID." };
      const curBatch = await AcademyBatch.findOne({
        _id: d.id,
        tenantId: ctx.tenantId,
      })
        .select("status")
        .lean();
      if (!curBatch) return { success: false, error: "Batch not found." };
      existingStoredStatus = curBatch.status;
    }

    const batchStatus = computeBatchStatus(
      startDate,
      endDate,
      d.status === "cancelled" ? "cancelled" : existingStoredStatus,
    );
    const daySet = new Set(d.daysOfWeek);
    const dayScheduleMap = new Map<
      string,
      { day: (typeof d.daysOfWeek)[number]; startTime: string; endTime: string; startMinutes: number; endMinutes: number }
    >();
    for (const item of d.daySchedules || []) {
      if (!daySet.has(item.day)) continue;
      const ds = parseTimeToMinutes(item.startTime);
      const de = parseTimeToMinutes(item.endTime);
      if (ds === null || de === null || de <= ds) {
        return { success: false, error: `Invalid time slot for ${item.day}.` };
      }
      if (ds === startMinutes && de === endMinutes) continue;
      dayScheduleMap.set(item.day, {
        day: item.day,
        startTime: item.startTime,
        endTime: item.endTime,
        startMinutes: ds,
        endMinutes: de,
      });
    }
    const daySchedules = Array.from(dayScheduleMap.values());

    const candidateWindow = {
      startDate,
      endDate,
      daysOfWeek: d.daysOfWeek,
      startMinutes,
      endMinutes,
      daySchedules,
    };

    // Enforce overlap rules when batch is active/upcoming
    if (batchStatus === "upcoming" || batchStatus === "ongoing") {
      const batchIdFilter = d.id && Types.ObjectId.isValid(d.id) ? { $ne: new Types.ObjectId(d.id) } : undefined;

      // 1. Check tutor schedule conflicts across all other upcoming/ongoing batches
      const tutorBatches = await AcademyBatch.find({
        tenantId: ctx.tenantId,
        tutorId: tutor._id,
        status: { $in: ["upcoming", "ongoing"] },
        ...(batchIdFilter ? { _id: batchIdFilter } : {}),
      }).lean();

      for (const other of tutorBatches) {
        if (schedulesOverlap(candidateWindow, other)) {
          return {
            success: false,
            error: formatClashError(`Tutor "${tutor.name}"`, other),
          };
        }
      }

      // 2. When editing an existing batch, also validate all active students inside this batch against their other batches
      if (d.id && Types.ObjectId.isValid(d.id)) {
        const batchObjId = new Types.ObjectId(d.id);
        const batchEnrollments = await AcademyEnrollment.find({
          tenantId: ctx.tenantId,
          batchId: batchObjId,
          status: "active",
        })
          .select("studentId studentName")
          .lean();

        if (batchEnrollments.length > 0) {
          const studentIds = batchEnrollments.map((e) => e.studentId);
          const otherStudentEnrollments = await AcademyEnrollment.find({
            tenantId: ctx.tenantId,
            studentId: { $in: studentIds },
            batchId: { $ne: batchObjId },
            status: "active",
          })
            .select("studentName batchId")
            .lean();

          if (otherStudentEnrollments.length > 0) {
            const otherBatchIds = Array.from(
              new Set(otherStudentEnrollments.map((e) => e.batchId.toString())),
            ).map((id) => new Types.ObjectId(id));

            const otherBatches = await AcademyBatch.find({
              _id: { $in: otherBatchIds },
              tenantId: ctx.tenantId,
              status: { $in: ["upcoming", "ongoing"] },
            }).lean();
            const batchMap = new Map(otherBatches.map((b) => [b._id.toString(), b]));

            for (const enr of otherStudentEnrollments) {
              const ob = batchMap.get(enr.batchId.toString());
              if (ob && schedulesOverlap(candidateWindow, ob)) {
                return {
                  success: false,
                  error: formatClashError(`Enrolled student "${enr.studentName}"`, ob),
                };
              }
            }
          }
        }
      }
    }

    if (d.id) {
      if (!Types.ObjectId.isValid(d.id)) return { success: false, error: "Invalid batch ID." };
      const updated = await AcademyBatch.findOneAndUpdate(
        { _id: d.id, tenantId: ctx.tenantId },
        {
          $set: {
            courseId: course._id,
            courseName: course.name,
            tutorId: tutor._id,
            tutorName: tutor.name,
            name: d.name,
            startDate,
            endDate,
            daysOfWeek: d.daysOfWeek,
            startTime: d.startTime,
            endTime: d.endTime,
            startMinutes,
            endMinutes,
            daySchedules,
            maxSeats: d.maxSeats ?? null,
            batchFee: d.batchFee,
            status: batchStatus,
            notes: d.notes || undefined,
          },
        },
        { returnDocument: "after" },
      ).lean();
      if (!updated) return { success: false, error: "Batch not found." };

      await AcademyEnrollment.updateMany(
        { tenantId: ctx.tenantId, batchId: updated._id },
        { $set: { batchName: updated.name, courseName: course.name } },
      );

      revalidateAcademyPaths();
      return { success: true };
    }

    await AcademyBatch.create({
      tenantId: ctx.tenantId,
      courseId: course._id,
      courseName: course.name,
      tutorId: tutor._id,
      tutorName: tutor.name,
      name: d.name,
      startDate,
      endDate,
      daysOfWeek: d.daysOfWeek,
      startTime: d.startTime,
      endTime: d.endTime,
      startMinutes,
      endMinutes,
      daySchedules,
      maxSeats: d.maxSeats ?? null,
      batchFee: d.batchFee,
      status: batchStatus,
      notes: d.notes || undefined,
    });

    revalidateAcademyPaths();
    return { success: true };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : "Unable to save batch." };
  }
}

export async function deleteAcademyBatchAction(batchId: string) {
  try {
    const ctx = await getAcademyContext(true);
    if (!Types.ObjectId.isValid(batchId)) return { success: false, error: "Invalid batch ID." };

    const activeEnr = await AcademyEnrollment.findOne({
      tenantId: ctx.tenantId,
      batchId: new Types.ObjectId(batchId),
      status: "active",
    })
      .select("studentName")
      .lean();
    if (activeEnr) {
      return {
        success: false,
        error: `Cannot delete batch while active students are enrolled (e.g. ${activeEnr.studentName}).`,
      };
    }

    await AcademyBatch.deleteOne({ _id: batchId, tenantId: ctx.tenantId });
    revalidateAcademyPaths();
    return { success: true };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : "Unable to delete batch." };
  }
}

export async function toggleAcademyBatchCancelAction(rawInput: unknown) {
  try {
    const ctx = await getAcademyContext(false);
    const parsed = academyToggleBatchCancelSchema.safeParse(rawInput);
    if (!parsed.success) {
      return { success: false, error: parsed.error.issues[0]?.message || "Invalid request." };
    }

    const { batchId, cancel } = parsed.data;
    if (!Types.ObjectId.isValid(batchId)) return { success: false, error: "Invalid batch ID." };

    const batch = await AcademyBatch.findOne({
      _id: batchId,
      tenantId: ctx.tenantId,
    });
    if (!batch) return { success: false, error: "Batch not found." };

    if (cancel) {
      batch.status = "cancelled";
      await batch.save();
      revalidateAcademyPaths();
      return { success: true, status: "cancelled" as const };
    }

    const restoredStatus = computeBatchStatus(batch.startDate, batch.endDate, "upcoming");
    if (restoredStatus === "upcoming" || restoredStatus === "ongoing") {
      const otherTutorBatches = await AcademyBatch.find({
        tenantId: ctx.tenantId,
        tutorId: batch.tutorId,
        status: { $in: ["upcoming", "ongoing"] },
        _id: { $ne: batch._id },
      }).lean();
      for (const other of otherTutorBatches) {
        if (schedulesOverlap(batch, other)) {
          return {
            success: false,
            error: formatClashError(`Tutor "${batch.tutorName}"`, other),
          };
        }
      }
    }

    batch.status = restoredStatus;
    await batch.save();
    revalidateAcademyPaths();
    return { success: true, status: restoredStatus };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : "Unable to update batch status." };
  }
}

export interface AcademyStudentAlertRecipient {
  studentId: string;
  studentName: string;
  studentPhone: string;
  message: string;
  waUrl: string;
}

async function notifyBatchStudentsWhatsApp(params: {
  tenantId: Types.ObjectId;
  academyName: string;
  batchIds: Types.ObjectId[];
  alertType: "reschedule" | "holiday";
  buildMessage: (studentName: string) => string;
  buildBodyParams: (studentName: string) => string[];
  autoSendWhatsapp: boolean;
}) {
  const activeEnrollments = await AcademyEnrollment.find({
    tenantId: params.tenantId,
    batchId: { $in: params.batchIds },
    status: "active",
  })
    .select("studentId studentName studentPhone")
    .lean();

  const uniqueStudents = new Map<string, { id: string; name: string; phone: string }>();
  for (const enr of activeEnrollments) {
    const sid = enr.studentId.toString();
    if (!uniqueStudents.has(sid)) {
      uniqueStudents.set(sid, {
        id: sid,
        name: enr.studentName,
        phone: enr.studentPhone,
      });
    }
  }

  const manualLinks: AcademyStudentAlertRecipient[] = [];
  for (const st of uniqueStudents.values()) {
    const msg = params.buildMessage(st.name);
    const digits = normalizeWhatsAppPhone(st.phone);
    if (digits) {
      manualLinks.push({
        studentId: st.id,
        studentName: st.name,
        studentPhone: st.phone,
        message: msg,
        waUrl: `https://wa.me/${digits}?text=${encodeURIComponent(msg)}`,
      });
    }
  }

  if (!params.autoSendWhatsapp || manualLinks.length === 0) {
    return {
      automated: false,
      totalStudents: uniqueStudents.size,
      sentCount: 0,
      failedCount: 0,
      haltReason: null as string | null,
      manualLinks,
    };
  }

  const [hasWhatsappAddon, tenant] = await Promise.all([
    hasTenantFeature(params.tenantId.toString(), WHATSAPP_OFFERS_FEATURE_KEY),
    Tenant.findById(params.tenantId)
      .select("+whatsappConfig.encryptedAccessToken whatsappConfig.enabled whatsappConfig.phoneNumberId whatsappConfig.academyRescheduleTemplateName whatsappConfig.academyHolidayTemplateName whatsappConfig.templateLanguage")
      .lean(),
  ]);

  const wc = tenant?.whatsappConfig;
  if (!hasWhatsappAddon || !wc?.enabled || !wc.phoneNumberId || !wc.encryptedAccessToken) {
    return {
      automated: false,
      totalStudents: uniqueStudents.size,
      sentCount: 0,
      failedCount: 0,
      haltReason: null as string | null,
      manualLinks,
    };
  }

  let accessToken = "";
  try {
    accessToken = decryptSecretToken(wc.encryptedAccessToken);
  } catch {
    return {
      automated: true,
      totalStudents: uniqueStudents.size,
      sentCount: 0,
      failedCount: manualLinks.length,
      haltReason:
        "Meta WhatsApp token could not be decrypted on this environment (verify WHATSAPP_TOKEN_ENCRYPTION_KEY or re-save token in HQ). Use the 1-click WhatsApp links below.",
      manualLinks,
    };
  }

  const templateName =
    params.alertType === "holiday"
      ? wc.academyHolidayTemplateName || "academy_holiday_notice"
      : wc.academyRescheduleTemplateName || "academy_batch_reschedule";
  const templateLanguage = wc.templateLanguage || "en";

  let sentCount = 0;
  let failedCount = 0;
  let haltReason: string | null = null;
  const failedOrManualLinks: AcademyStudentAlertRecipient[] = [];

  for (let i = 0; i < manualLinks.length; i += 10) {
    const chunk = manualLinks.slice(i, i + 10);
    const results = await Promise.all(
      chunk.map(async (rec) => {
        const toPhoneDigits = normalizeWhatsAppPhone(rec.studentPhone);
        if (!toPhoneDigits) {
          return {
            rec,
            res: { ok: false as const, code: null, message: "Invalid phone", isFatalAccountError: false },
          };
        }
        const res = await sendMetaTemplateMessage({
          phoneNumberId: wc.phoneNumberId!,
          accessToken,
          toPhoneDigits,
          templateName,
          templateLanguage,
          bodyParams: params.buildBodyParams(rec.studentName),
        });
        return { rec, res };
      }),
    );

    for (const { rec, res } of results) {
      if (res.ok) {
        sentCount++;
      } else {
        failedCount++;
        failedOrManualLinks.push(rec);
        if (res.isFatalAccountError && !haltReason) {
          haltReason = `Meta API error (${res.code || "Account"}): ${res.message}`;
        }
      }
    }

    if (haltReason) {
      // Append remaining unsent recipients as manual fallback links
      for (const rem of manualLinks.slice(i + 10)) {
        failedOrManualLinks.push(rem);
      }
      break;
    }
  }

  return {
    automated: true,
    totalStudents: uniqueStudents.size,
    sentCount,
    failedCount,
    haltReason,
    manualLinks: failedOrManualLinks.length > 0 ? failedOrManualLinks : manualLinks,
  };
}

export async function updateTodayBatchScheduleAction(rawInput: unknown) {
  try {
    const ctx = await getAcademyContext(false);
    const parsed = academyTodayBatchTimeSchema.safeParse(rawInput);
    if (!parsed.success) {
      return { success: false, error: parsed.error.issues[0]?.message || "Invalid schedule time." };
    }

    const d = parsed.data;
    if (!Types.ObjectId.isValid(d.batchId)) {
      return { success: false, error: "Invalid batch ID." };
    }

    const startMinutes = parseTimeToMinutes(d.startTime);
    const endMinutes = parseTimeToMinutes(d.endTime);
    if (startMinutes === null || endMinutes === null || endMinutes <= startMinutes) {
      return { success: false, error: "End time must be after start time." };
    }

    const { todayYmd, todayWeekday, nowIstMinutes, todayLabel } = getIstTodayContext();
    const batch = await AcademyBatch.findOne({
      _id: d.batchId,
      tenantId: ctx.tenantId,
    });
    if (!batch) return { success: false, error: "Batch not found." };

    const effectiveStatus = computeBatchStatus(batch.startDate, batch.endDate, batch.status, todayYmd);
    if (effectiveStatus === "cancelled" || effectiveStatus === "completed") {
      return { success: false, error: `Cannot reschedule a ${effectiveStatus} batch.` };
    }

    const startY = new Date(batch.startDate).toISOString().slice(0, 10);
    const endY = new Date(batch.endDate).toISOString().slice(0, 10);
    if (todayYmd < startY || todayYmd > endY || !batch.daysOfWeek.includes(todayWeekday)) {
      return { success: false, error: "This batch is not scheduled for today." };
    }

    const prevSlot = getEffectiveBatchSlotForDate(batch, todayYmd);
    if (nowIstMinutes >= prevSlot.startMinutes) {
      return {
        success: false,
        error: "Only upcoming classes of today (not yet started or completed) can change timing.",
      };
    }
    if (startMinutes <= nowIstMinutes) {
      return {
        success: false,
        error: "New class start time for today must be in the future.",
      };
    }

    // Validate today's new time slot doesn't collide with tutor's or enrolled students' OTHER classes running today
    const otherBatches = await AcademyBatch.find({
      tenantId: ctx.tenantId,
      _id: { $ne: batch._id },
      status: { $ne: "cancelled" },
    }).lean();

    const todayActiveOtherBatches = otherBatches.filter((ob) => {
      const obStatus = computeBatchStatus(ob.startDate, ob.endDate, ob.status, todayYmd);
      if (obStatus !== "ongoing" && obStatus !== "upcoming") return false;
      const startY = new Date(ob.startDate).toISOString().slice(0, 10);
      const endY = new Date(ob.endDate).toISOString().slice(0, 10);
      if (todayYmd < startY || todayYmd > endY) return false;
      if (!ob.daysOfWeek.includes(todayWeekday)) return false;
      const eff = getEffectiveBatchSlotForDate(ob, todayYmd);
      return eff.overrideType !== "holiday";
    });

    for (const ob of todayActiveOtherBatches) {
      if (ob.tutorId.toString() === batch.tutorId.toString()) {
        const eff = getEffectiveBatchSlotForDate(ob, todayYmd);
        if (startMinutes < eff.endMinutes && eff.startMinutes < endMinutes) {
          return {
            success: false,
            error: `Today's timing overlaps with Tutor "${batch.tutorName}" batch "${ob.name}" (${formatMinutesTo12h(eff.startMinutes)} – ${formatMinutesTo12h(eff.endMinutes)}).`,
          };
        }
      }
    }

    const batchEnrollments = await AcademyEnrollment.find({
      tenantId: ctx.tenantId,
      batchId: batch._id,
      status: "active",
    })
      .select("studentId studentName")
      .lean();

    if (batchEnrollments.length > 0 && todayActiveOtherBatches.length > 0) {
      const studentIds = batchEnrollments.map((e) => e.studentId);
      const todayOtherBatchIds = todayActiveOtherBatches.map((ob) => ob._id);
      const conflictingEnrs = await AcademyEnrollment.find({
        tenantId: ctx.tenantId,
        studentId: { $in: studentIds },
        batchId: { $in: todayOtherBatchIds },
        status: "active",
      })
        .select("studentName batchId")
        .lean();

      const obMap = new Map(todayActiveOtherBatches.map((ob) => [ob._id.toString(), ob]));
      for (const enr of conflictingEnrs) {
        const ob = obMap.get(enr.batchId.toString());
        if (!ob) continue;
        const eff = getEffectiveBatchSlotForDate(ob, todayYmd);
        if (startMinutes < eff.endMinutes && eff.startMinutes < endMinutes) {
          return {
            success: false,
            error: `Today's timing overlaps for enrolled student "${enr.studentName}" in "${ob.name}" (${formatMinutesTo12h(eff.startMinutes)} – ${formatMinutesTo12h(eff.endMinutes)}).`,
          };
        }
      }
    }

    const oldTimeText = `${formatMinutesTo12h(prevSlot.startMinutes)} – ${formatMinutesTo12h(prevSlot.endMinutes)}`;
    const newTimeText = `${formatMinutesTo12h(startMinutes)} – ${formatMinutesTo12h(endMinutes)}`;

    const remainingOverrides = (batch.dateOverrides || []).filter((ov) => ov.dateYmd !== todayYmd);
    remainingOverrides.push({
      dateYmd: todayYmd,
      type: "rescheduled",
      startTime: d.startTime,
      endTime: d.endTime,
      startMinutes,
      endMinutes,
      reason: d.reason?.trim() || "Time updated for today",
      updatedAt: new Date(),
    });
    await AcademyBatch.collection.updateOne(
      { _id: batch._id, tenantId: ctx.tenantId },
      { $set: { dateOverrides: remainingOverrides, updatedAt: new Date() } },
    );

    const trimmedReason = d.reason?.trim();
    const newSlotSummary = trimmedReason
      ? `${newTimeText} (Reason: ${trimmedReason})`
      : newTimeText;

    const notifyResult = await notifyBatchStudentsWhatsApp({
      tenantId: ctx.tenantId,
      academyName: ctx.tenantName,
      batchIds: [batch._id],
      alertType: "reschedule",
      autoSendWhatsapp: d.autoSendWhatsapp,
      buildBodyParams: (studentName) => [
        studentName,
        ctx.tenantName,
        todayLabel,
        `${batch.name} (${batch.courseName})`,
        oldTimeText,
        newSlotSummary,
      ],
      buildMessage: (studentName) =>
        `Hello *${studentName}*,\nUpdate from *${ctx.tenantName}*\n\nToday (*${todayLabel}*), your *${batch.name} (${batch.courseName})* class timing has been changed from *${oldTimeText}* to *${newSlotSummary}*.\n\nPlease join accordingly. Thank you!`,
    });

    revalidateAcademyPaths();
    return { success: true, ...notifyResult };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Failed to update today's class timing.",
    };
  }
}

export async function declareTodayHolidayAction(rawInput: unknown) {
  try {
    const ctx = await getAcademyContext(false);
    const parsed = academyTodayHolidaySchema.safeParse(rawInput);
    if (!parsed.success) {
      return { success: false, error: parsed.error.issues[0]?.message || "Invalid holiday details." };
    }

    const d = parsed.data;
    const { todayYmd, todayWeekday, nowIstMinutes, todayLabel } = getIstTodayContext();

    const allBatches = await AcademyBatch.find({
      tenantId: ctx.tenantId,
      status: { $ne: "cancelled" },
    });

    const targetBatches = allBatches.filter((b) => {
      const effectiveStatus = computeBatchStatus(b.startDate, b.endDate, b.status, todayYmd);
      if (effectiveStatus !== "ongoing" && effectiveStatus !== "upcoming") return false;
      const startY = new Date(b.startDate).toISOString().slice(0, 10);
      const endY = new Date(b.endDate).toISOString().slice(0, 10);
      if (todayYmd < startY || todayYmd > endY) return false;
      if (!b.daysOfWeek.includes(todayWeekday)) return false;

      const curSlot = getEffectiveBatchSlotForDate(b, todayYmd);
      if (nowIstMinutes >= curSlot.startMinutes) return false;

      if (d.declareAllToday) return true;
      return d.batchIds.includes(b._id.toString());
    });

    if (targetBatches.length === 0) {
      return {
        success: false,
        error: "Only upcoming classes of today (not yet started or completed) can be changed or marked as holiday.",
      };
    }

    const reasonText = d.reason?.trim() || "Academy Holiday";

    await Promise.all(
      targetBatches.map(async (b) => {
        const filtered = (b.dateOverrides || []).filter((ov) => ov.dateYmd !== todayYmd);
        if (!d.restoreScheduled) {
          filtered.push({
            dateYmd: todayYmd,
            type: "holiday",
            reason: reasonText,
            updatedAt: new Date(),
          });
        }
        await AcademyBatch.collection.updateOne(
          { _id: b._id, tenantId: ctx.tenantId },
          { $set: { dateOverrides: filtered, updatedAt: new Date() } },
        );
      }),
    );

    if (d.restoreScheduled) {
      revalidateAcademyPaths();
      return {
        success: true,
        restored: true,
        automated: false,
        totalStudents: 0,
        sentCount: 0,
        failedCount: 0,
        haltReason: null,
        manualLinks: [] as AcademyStudentAlertRecipient[],
      };
    }

    const scopeLabel = d.declareAllToday
      ? "all Academy classes"
      : targetBatches.map((b) => b.name).join(", ");

    const notifyResult = await notifyBatchStudentsWhatsApp({
      tenantId: ctx.tenantId,
      academyName: ctx.tenantName,
      batchIds: targetBatches.map((b) => b._id),
      alertType: "holiday",
      autoSendWhatsapp: d.autoSendWhatsapp,
      buildBodyParams: (studentName) => [
        studentName,
        ctx.tenantName,
        todayLabel,
        scopeLabel,
        reasonText,
      ],
      buildMessage: (studentName) =>
        `Hello *${studentName}*,\nHoliday Notice from *${ctx.tenantName}*\n\nToday *${todayLabel}*, *${scopeLabel}* will remain closed (*${reasonText}*).\n\nNormal class schedule will resume from the next session. Thank you!`,
    });

    revalidateAcademyPaths();
    return { success: true, restored: false, ...notifyResult };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Failed to update today's holiday status.",
    };
  }
}

// ─── Students & Batch Enrollment (Strict Student Overlap + Atomic Tx) ─────
export async function saveAcademyStudentAction(rawInput: unknown) {
  try {
    const ctx = await getAcademyContext(false);
    const parsed = academyStudentSchema.safeParse(rawInput);
    if (!parsed.success) {
      return { success: false, error: parsed.error.issues[0]?.message || "Invalid student details." };
    }
    const d = parsed.data;
    const normalizedPhone = formatPhoneNumber(d.phone) || d.phone.trim();
    const formattedName = formatCustomerName(d.name);

    if (d.id) {
      if (!Types.ObjectId.isValid(d.id)) return { success: false, error: "Invalid student ID." };
      const dup = await AcademyStudent.findOne({
        tenantId: ctx.tenantId,
        phone: normalizedPhone,
        _id: { $ne: d.id },
      })
        .select("_id")
        .lean();
      if (dup) return { success: false, error: "Another student already uses this phone number." };

      const updated = await AcademyStudent.findOneAndUpdate(
        { _id: d.id, tenantId: ctx.tenantId },
        {
          $set: {
            name: formattedName,
            phone: normalizedPhone,
            email: d.email?.trim() || undefined,
            address: d.address?.trim() || undefined,
            guardianName: d.guardianName?.trim() || undefined,
            guardianPhone: d.guardianPhone?.trim()
              ? formatPhoneNumber(d.guardianPhone) || d.guardianPhone.trim()
              : undefined,
            notes: d.notes?.trim() || undefined,
          },
        },
        { returnDocument: "after" },
      ).lean();
      if (!updated) return { success: false, error: "Student not found." };

      await AcademyEnrollment.updateMany(
        { tenantId: ctx.tenantId, studentId: updated._id },
        { $set: { studentName: updated.name, studentPhone: updated.phone } },
      );

      revalidateAcademyPaths();
      return { success: true };
    }

    const existing = await AcademyStudent.findOne({
      tenantId: ctx.tenantId,
      phone: normalizedPhone,
    })
      .select("_id")
      .lean();
    if (existing) {
      return { success: false, error: "A student with this phone number already exists." };
    }

    await AcademyStudent.create({
      tenantId: ctx.tenantId,
      name: formattedName,
      phone: normalizedPhone,
      email: d.email?.trim() || undefined,
      address: d.address?.trim() || undefined,
      guardianName: d.guardianName?.trim() || undefined,
      guardianPhone: d.guardianPhone?.trim()
        ? formatPhoneNumber(d.guardianPhone) || d.guardianPhone.trim()
        : undefined,
      notes: d.notes?.trim() || undefined,
    });

    revalidateAcademyPaths();
    return { success: true };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : "Unable to save student." };
  }
}

export async function enrollStudentInBatchAction(rawInput: unknown) {
  try {
    const ctx = await getAcademyContext(false);
    const parsed = academyEnrollmentCreateSchema.safeParse(rawInput);
    if (!parsed.success) {
      return { success: false, error: parsed.error.issues[0]?.message || "Invalid enrollment details." };
    }
    const d = parsed.data;
    const items = d.enrollments?.length
      ? d.enrollments
      : [
          {
            batchId: d.batchId!,
            agreedFee: d.agreedFee!,
            discount: d.discount ?? 0,
            initialPaid: d.initialPaid ?? 0,
            dueDate: d.dueDate ?? null,
          },
        ];

    if (items.some((item) => !Types.ObjectId.isValid(item.batchId))) {
      return { success: false, error: "Invalid batch selected." };
    }

    const batchIds = items.map((item) => item.batchId);
    const targetBatchesRaw = await AcademyBatch.find({
      _id: { $in: batchIds },
      tenantId: ctx.tenantId,
    }).lean();
    const targetBatchMap = new Map(
      targetBatchesRaw.map((b) => [b._id.toString(), b]),
    );

    const orderedBatches = items.map((item) => ({
      item,
      batch: targetBatchMap.get(item.batchId),
    }));
    for (const { batch } of orderedBatches) {
      if (!batch) return { success: false, error: "Batch not found." };
      const liveStatus = computeBatchStatus(
        batch.startDate,
        batch.endDate,
        batch.status,
      );
      if (liveStatus === "cancelled" || liveStatus === "completed") {
        return {
          success: false,
          error: `Cannot enroll into a ${liveStatus} batch.`,
        };
      }
    }

    // Check pairwise clashes among the selected target batches themselves
    for (let i = 0; i < orderedBatches.length; i += 1) {
      const bi = orderedBatches[i].batch!;
      for (let j = i + 1; j < orderedBatches.length; j += 1) {
        const bj = orderedBatches[j].batch!;
        if (schedulesOverlap(bi, bj)) {
          return {
            success: false,
            error: formatClashError(`Selected batch "${bi.name}"`, bj),
          };
        }
      }
    }

    const dbSession = await mongoose.startSession();
    try {
      await dbSession.withTransaction(async () => {
        // 1. Resolve or create AcademyStudent
        let studentDoc: any;
        if (d.studentId && Types.ObjectId.isValid(d.studentId)) {
          studentDoc = await AcademyStudent.findOne({
            _id: d.studentId,
            tenantId: ctx.tenantId,
          }).session(dbSession);
          if (!studentDoc) throw new Error("Selected student not found.");
        } else {
          const cleanPhone = formatPhoneNumber(d.studentPhone!) || d.studentPhone!.trim();
          const existingByPhone = await AcademyStudent.findOne({
            tenantId: ctx.tenantId,
            phone: cleanPhone,
          }).session(dbSession);

          if (existingByPhone) {
            studentDoc = existingByPhone;
          } else {
            const [created] = await AcademyStudent.create(
              [
                {
                  tenantId: ctx.tenantId,
                  name: formatCustomerName(d.studentName!),
                  phone: cleanPhone,
                  email: d.studentEmail?.trim() || undefined,
                  address: d.studentAddress?.trim() || undefined,
                },
              ],
              { session: dbSession },
            );
            studentDoc = created;
          }
        }

        // 2. Prevent duplicate active enrollment in any selected batch
        const alreadyInBatch = await AcademyEnrollment.findOne({
          tenantId: ctx.tenantId,
          studentId: studentDoc._id,
          batchId: { $in: batchIds },
          status: "active",
        })
          .select("batchName")
          .session(dbSession)
          .lean();
        if (alreadyInBatch) {
          throw new Error(`${studentDoc.name} is already enrolled in "${alreadyInBatch.batchName}".`);
        }

        // 3. Enforce max seats for every selected batch
        for (const { batch: targetBatch } of orderedBatches) {
          if (targetBatch!.maxSeats && targetBatch!.maxSeats > 0) {
            const activeCount = await AcademyEnrollment.countDocuments({
              tenantId: ctx.tenantId,
              batchId: targetBatch!._id,
              status: "active",
            }).session(dbSession);
            if (activeCount >= targetBatch!.maxSeats) {
              throw new Error(`Batch "${targetBatch!.name}" is already full (${targetBatch!.maxSeats} seats).`);
            }
          }
        }

        // 4. Enforce strict student schedule overlap check against ALL existing active enrollments
        const activeEnrollments = await AcademyEnrollment.find({
          tenantId: ctx.tenantId,
          studentId: studentDoc._id,
          status: "active",
        })
          .select("batchId")
          .session(dbSession)
          .lean();

        if (activeEnrollments.length > 0) {
          const activeBatchIds = activeEnrollments.map((e) => e.batchId);
          const studentBatches = await AcademyBatch.find({
            _id: { $in: activeBatchIds },
            tenantId: ctx.tenantId,
            status: { $in: ["upcoming", "ongoing"] },
          })
            .session(dbSession)
            .lean();

          for (const { batch: targetBatch } of orderedBatches) {
            for (const sb of studentBatches) {
              if (schedulesOverlap(targetBatch!, sb)) {
                throw new Error(formatClashError(`${studentDoc.name}'s schedule`, sb));
              }
            }
          }
        }

        // 5. Create enrollment records atomically with sequential AC numbers
        const now = new Date();
        for (const { item, batch: targetBatch } of orderedBatches) {
          const { fullNumber: enrollmentNumber } = await Counter.getNextSequence({
            tenantId: ctx.tenantId,
            tenantCode: ctx.tenantCode,
            type: "academy_enrollment",
            session: dbSession,
          });

          const netFee = Math.max(0, item.agreedFee - item.discount);
          const initialPaid = Math.min(netFee, Math.max(0, item.initialPaid));
          const amountPending = Math.max(0, netFee - initialPaid);

          await AcademyEnrollment.create(
            [
              {
                tenantId: ctx.tenantId,
                enrollmentNumber,
                studentId: studentDoc._id,
                studentName: studentDoc.name,
                studentPhone: studentDoc.phone,
                batchId: targetBatch!._id,
                batchName: targetBatch!.name,
                courseId: targetBatch!.courseId,
                courseName: targetBatch!.courseName,
                agreedFee: item.agreedFee,
                discount: item.discount,
                netFee,
                amountPaid: initialPaid,
                amountPending,
                paymentMode: d.paymentMode,
                payments:
                  initialPaid > 0
                    ? [
                        {
                          amount: initialPaid,
                          mode: d.paymentMode,
                          type: amountPending === 0 ? "full_payment" : "admission",
                          notes: d.notes || "Enrollment fee payment",
                          recordedAt: now,
                          recordedBy: ctx.role,
                        },
                      ]
                    : [],
                dueDate: item.dueDate ? new Date(item.dueDate) : null,
                status: "active",
                notes: d.notes || undefined,
                enrolledAt: now,
              },
            ],
            { session: dbSession },
          );
        }
      });
    } finally {
      await dbSession.endSession();
    }

    revalidateAcademyPaths();
    return { success: true, enrolledCount: items.length };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : "Unable to enroll student." };
  }
}

export async function recordAcademyFeePaymentAction(rawInput: unknown) {
  try {
    const ctx = await getAcademyContext(false);
    const parsed = academyFeePaymentSchema.safeParse(rawInput);
    if (!parsed.success) {
      return { success: false, error: parsed.error.issues[0]?.message || "Invalid payment details." };
    }
    const d = parsed.data;
    if (!Types.ObjectId.isValid(d.enrollmentId)) {
      return { success: false, error: "Invalid enrollment ID." };
    }

    const enrollment = await AcademyEnrollment.findOne({
      _id: d.enrollmentId,
      tenantId: ctx.tenantId,
    });
    if (!enrollment) return { success: false, error: "Enrollment not found." };
    if (d.amount > enrollment.amountPending) {
      return {
        success: false,
        error: `Payment exceeds remaining balance (₹${enrollment.amountPending.toLocaleString("en-IN")}).`,
      };
    }

    const nextPaid = enrollment.amountPaid + d.amount;
    const nextPending = Math.max(0, enrollment.netFee - nextPaid);
    const modes = new Set(enrollment.payments.map((p) => p.mode));
    modes.add(d.mode);

    enrollment.amountPaid = nextPaid;
    enrollment.amountPending = nextPending;
    enrollment.paymentMode = modes.size > 1 ? "split" : d.mode;
    if (typeof d.dueDate !== "undefined") {
      enrollment.dueDate = d.dueDate ? new Date(d.dueDate) : null;
    }
    enrollment.payments.push({
      amount: d.amount,
      mode: d.mode,
      type: nextPending === 0 ? "full_payment" : "installment",
      notes: d.notes || undefined,
      recordedAt: new Date(),
      recordedBy: ctx.role,
    });

    await enrollment.save();
    revalidateAcademyPaths();
    return { success: true };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : "Unable to record fee payment." };
  }
}

export async function transferStudentBatchAction(rawInput: unknown) {
  try {
    const ctx = await getAcademyContext(false);
    const parsed = academyEnrollmentTransferSchema.safeParse(rawInput);
    if (!parsed.success) {
      return { success: false, error: parsed.error.issues[0]?.message || "Invalid transfer request." };
    }
    const d = parsed.data;
    if (!Types.ObjectId.isValid(d.enrollmentId) || !Types.ObjectId.isValid(d.targetBatchId)) {
      return { success: false, error: "Invalid ID." };
    }

    const [enrollment, targetBatch] = await Promise.all([
      AcademyEnrollment.findOne({ _id: d.enrollmentId, tenantId: ctx.tenantId }),
      AcademyBatch.findOne({ _id: d.targetBatchId, tenantId: ctx.tenantId }).lean(),
    ]);
    if (!enrollment) return { success: false, error: "Enrollment not found." };
    if (!targetBatch) return { success: false, error: "Target batch not found." };
    if (enrollment.batchId.toString() === targetBatch._id.toString()) {
      return { success: false, error: "Student is already in this batch." };
    }
    if (targetBatch.status === "cancelled" || targetBatch.status === "completed") {
      return { success: false, error: `Cannot transfer to a ${targetBatch.status} batch.` };
    }

    if (targetBatch.maxSeats && targetBatch.maxSeats > 0) {
      const count = await AcademyEnrollment.countDocuments({
        tenantId: ctx.tenantId,
        batchId: targetBatch._id,
        status: "active",
      });
      if (count >= targetBatch.maxSeats) {
        return { success: false, error: `Target batch "${targetBatch.name}" is full.` };
      }
    }

    // Check student schedule clash excluding the source batch being transferred out of
    const otherEnrollments = await AcademyEnrollment.find({
      tenantId: ctx.tenantId,
      studentId: enrollment.studentId,
      _id: { $ne: enrollment._id },
      status: "active",
    })
      .select("batchId")
      .lean();

    if (otherEnrollments.length > 0) {
      const otherBatches = await AcademyBatch.find({
        _id: { $in: otherEnrollments.map((e) => e.batchId) },
        tenantId: ctx.tenantId,
        status: { $in: ["upcoming", "ongoing"] },
      }).lean();
      for (const ob of otherBatches) {
        if (schedulesOverlap(targetBatch, ob)) {
          return {
            success: false,
            error: formatClashError(`${enrollment.studentName}'s schedule`, ob),
          };
        }
      }
    }

    enrollment.batchId = targetBatch._id;
    enrollment.batchName = targetBatch.name;
    enrollment.courseId = targetBatch.courseId;
    enrollment.courseName = targetBatch.courseName;
    if (d.notes) {
      enrollment.notes = [enrollment.notes, `Transferred: ${d.notes}`].filter(Boolean).join(" | ");
    }
    await enrollment.save();

    revalidateAcademyPaths();
    return { success: true };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : "Unable to transfer student." };
  }
}

export async function updateEnrollmentStatusAction(rawInput: unknown) {
  try {
    const ctx = await getAcademyContext(false);
    const parsed = academyEnrollmentStatusSchema.safeParse(rawInput);
    if (!parsed.success) {
      return { success: false, error: parsed.error.issues[0]?.message || "Invalid status update." };
    }
    const d = parsed.data;
    if (!Types.ObjectId.isValid(d.enrollmentId)) return { success: false, error: "Invalid ID." };

    const enrollment = await AcademyEnrollment.findOne({
      _id: d.enrollmentId,
      tenantId: ctx.tenantId,
    });
    if (!enrollment) return { success: false, error: "Enrollment not found." };

    if (d.status === "completed" && enrollment.amountPending > 0) {
      return {
        success: false,
        error: `Cannot mark completed while ₹${enrollment.amountPending.toLocaleString("en-IN")} fee is still pending.`,
      };
    }

    if (d.status === "dropped" && d.refundAmount && d.refundAmount > 0) {
      if (d.refundAmount > enrollment.amountPaid) {
        return {
          success: false,
          error: "Refund cannot exceed total amount collected from student.",
        };
      }
      enrollment.amountPaid -= d.refundAmount;
      enrollment.payments.push({
        amount: d.refundAmount,
        mode: d.refundMode || "upi",
        type: "refund",
        notes: d.notes || "Dropout fee refund",
        recordedAt: new Date(),
        recordedBy: ctx.role,
      });
      enrollment.amountPending = 0;
    }

    enrollment.status = d.status;
    enrollment.completedAt = d.status === "completed" ? new Date() : null;
    if (d.notes) {
      enrollment.notes = [enrollment.notes, d.notes].filter(Boolean).join(" | ");
    }

    await enrollment.save();
    revalidateAcademyPaths();
    return { success: true };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : "Unable to update status." };
  }
}

export async function saveTodayBatchAttendanceAction(rawInput: unknown) {
  try {
    const ctx = await getAcademyContext(false);
    const parsed = academyBatchAttendanceSchema.safeParse(rawInput);
    if (!parsed.success) {
      return { success: false, error: parsed.error.issues[0]?.message || "Invalid attendance payload." };
    }
    const { batchId, dateYmd, presentEnrollmentIds } = parsed.data;
    if (!Types.ObjectId.isValid(batchId)) {
      return { success: false, error: "Invalid batch ID." };
    }

    const batch = await AcademyBatch.findOne({
      _id: new Types.ObjectId(batchId),
      tenantId: ctx.tenantId,
    });
    if (!batch) {
      return { success: false, error: "Batch not found." };
    }

    const { todayYmd } = getIstTodayContext();
    const targetDateYmd = dateYmd || todayYmd;
    if (targetDateYmd > todayYmd) {
      return { success: false, error: "Cannot record attendance for a future date." };
    }
    const validEnrollments = await AcademyEnrollment.find({
      tenantId: ctx.tenantId,
      batchId: batch._id,
      status: { $in: ["active", "completed"] },
    })
      .select("_id")
      .lean();
    const allowedSet = new Set(validEnrollments.map((e) => e._id.toString()));

    const dedupedValidIds = Array.from(
      new Set(presentEnrollmentIds.filter((id) => allowedSet.has(id))),
    );
    const nextObjectIds = dedupedValidIds.map((id) => new Types.ObjectId(id));

    const existingRecords = [...(batch.attendanceRecords || [])];
    const existingIdx = existingRecords.findIndex((r) => r.dateYmd === targetDateYmd);
    const prevSet = new Set(
      existingIdx >= 0
        ? existingRecords[existingIdx].presentEnrollmentIds.map((id) => id.toString())
        : [],
    );
    const nextSet = new Set(dedupedValidIds);

    const addedIds = dedupedValidIds
      .filter((id) => !prevSet.has(id))
      .map((id) => new Types.ObjectId(id));
    const removedIds = Array.from(prevSet)
      .filter((id) => !nextSet.has(id))
      .map((id) => new Types.ObjectId(id));

    if (existingIdx >= 0) {
      existingRecords[existingIdx] = {
        dateYmd: targetDateYmd,
        presentEnrollmentIds: nextObjectIds,
        updatedAt: new Date(),
      };
    } else {
      existingRecords.push({
        dateYmd: targetDateYmd,
        presentEnrollmentIds: nextObjectIds,
        updatedAt: new Date(),
      });
    }
    batch.attendanceRecords = existingRecords;

    const dbSession = await mongoose.startSession();
    try {
      await dbSession.withTransaction(async () => {
        await batch.save({ session: dbSession });
        if (addedIds.length > 0) {
          await AcademyEnrollment.updateMany(
            { tenantId: ctx.tenantId, _id: { $in: addedIds } },
            { $inc: { attendedClasses: 1 } },
            { session: dbSession },
          );
        }
        if (removedIds.length > 0) {
          await AcademyEnrollment.updateMany(
            { tenantId: ctx.tenantId, _id: { $in: removedIds }, attendedClasses: { $gt: 0 } },
            { $inc: { attendedClasses: -1 } },
            { session: dbSession },
          );
        }
      });
    } finally {
      await dbSession.endSession();
    }

    revalidateAcademyPaths();
    return { success: true, presentCount: dedupedValidIds.length };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Unable to save attendance.",
    };
  }
}

// ─── Expenses (Including Salon Product Usage Transfer @ Purchase Cost) ──────
export async function createAcademyExpenseAction(rawInput: unknown) {
  try {
    const ctx = await getAcademyContext(false);
    const parsed = academyExpenseSchema.safeParse(rawInput);
    if (!parsed.success) {
      return { success: false, error: parsed.error.issues[0]?.message || "Invalid expense entry." };
    }
    const d = parsed.data;
    const isOwner = ctx.role === "owner" || ctx.role === "admin";
    const expDate = d.expenseDate ? new Date(d.expenseDate) : new Date();

    if ((d.category === "Tutor Salary" || d.category === "Tutor Commission") && !isOwner) {
      return {
        success: false,
        error: "Only the Owner PIN can record Tutor Salary or Commission payouts.",
      };
    }

    let tutorId: Types.ObjectId | null = null;
    let tutorName = "";
    if (d.tutorId && Types.ObjectId.isValid(d.tutorId)) {
      const tutor = await AcademyTutor.findOne({ _id: d.tutorId, tenantId: ctx.tenantId })
        .select("name")
        .lean();
      if (tutor) {
        tutorId = tutor._id;
        tutorName = tutor.name;
      }
    }

    let batchId: Types.ObjectId | null = null;
    let batchName = "";
    if (d.batchId && Types.ObjectId.isValid(d.batchId)) {
      const batch = await AcademyBatch.findOne({ _id: d.batchId, tenantId: ctx.tenantId })
        .select("name")
        .lean();
      if (batch) {
        batchId = batch._id;
        batchName = batch.name;
      }
    }

    // Cross-module transfer: deduct Salon sealed stock + log Salon Shop Income + log Academy Expense @ purchaseCost
    if (d.category === "Salon Product Usage") {
      if (!ctx.modules.shop) {
        return {
          success: false,
          error: "Salon Shop module is not active on this account.",
        };
      }
      if (!d.sourceProductId || !Types.ObjectId.isValid(d.sourceProductId) || !d.sourceQuantity) {
        return { success: false, error: "Select a valid Salon Product and quantity." };
      }

      const qty = d.sourceQuantity;
      const dbSession = await mongoose.startSession();
      let createdOrderDate: Date = expDate;

      try {
        await dbSession.withTransaction(async () => {
          const prod = await Product.findOneAndUpdate(
            {
              _id: new Types.ObjectId(d.sourceProductId!),
              tenantId: ctx.tenantId,
              isActive: true,
              stock: { $gte: qty },
            },
            { $inc: { stock: -qty } },
            { returnDocument: "before", session: dbSession },
          );

          if (!prod) {
            throw new Error("Insufficient sealed retail stock in Salon Shop for this transfer.");
          }

          const unitCost = Math.max(0, Number(prod.purchaseCost) || 0);
          const transferTotal = Math.round(unitCost * qty);

          const { fullNumber: orderNumber } = await Counter.getNextSequence({
            tenantId: ctx.tenantId,
            tenantCode: ctx.tenantCode,
            type: "product_sale",
            date: expDate,
            session: dbSession,
          });

          const [createdOrder] = await Order.create(
            [
              {
                tenantId: ctx.tenantId,
                orderNumber,
                customerSnapshot: {
                  name: "Galla Academy (Internal Transfer)",
                  phone: "0000000000",
                },
                orderType: "product_sale",
                status: "completed",
                lineItems: [
                  {
                    itemType: "product",
                    itemId: prod._id,
                    name: `${prod.name} (Academy Usage)`,
                    unitPrice: unitCost,
                    quantity: qty,
                    discount: 0,
                    finalPrice: transferTotal,
                    fulfilled: true,
                    purchaseCost: unitCost,
                  },
                ],
                subtotal: transferTotal,
                discountType: "flat",
                discountValue: 0,
                discountAmount: 0,
                totalAmount: transferTotal,
                amountPaid: transferTotal,
                amountPending: 0,
                paymentMode: "upi",
                payments:
                  transferTotal > 0
                    ? [
                        {
                          amount: transferTotal,
                          mode: "upi",
                          recordedAt: expDate,
                          recordedBy: ctx.role === "admin" ? "owner" : ctx.role,
                          type: "full_payment",
                          notes: "Internal transfer to Galla Academy at purchase cost",
                        },
                      ]
                    : [],
                notes: `Internal stock transfer to Galla Academy (${qty} × ₹${unitCost})`,
                orderDate: expDate,
                completedAt: expDate,
                recordedBy: ctx.role === "admin" ? "owner" : ctx.role,
              },
            ],
            { session: dbSession },
          );

          createdOrderDate = createdOrder.orderDate || expDate;

          await AcademyExpense.create(
            [
              {
                tenantId: ctx.tenantId,
                category: "Salon Product Usage",
                amount: transferTotal,
                description: d.description || `${prod.name} × ${qty} from Salon Shop`,
                expenseDate: expDate,
                tutorId,
                tutorName,
                batchId,
                batchName,
                sourceProductId: prod._id,
                sourceProductName: prod.name,
                sourceQuantity: qty,
                sourceUnitCost: unitCost,
                linkedOrderId: createdOrder._id,
                linkedOrderNumber: orderNumber,
                paymentMode: "internal_transfer",
                recordedBy: ctx.role,
                notes: d.notes || `Transferred ${qty} unit(s) @ ₹${unitCost} purchase cost`,
              },
            ],
            { session: dbSession },
          );
        });
      } finally {
        await dbSession.endSession();
      }

      await Promise.all([
        triggerLiveRollupSync(ctx.tenantId, [createdOrderDate]),
        triggerTenantEvent({
          tenantId: ctx.tenantIdStr,
          event: "order_created",
          data: { source: "academy_transfer" },
        }).catch(() => {}),
      ]);

      revalidateAcademyPaths();
      revalidatePath("/dashboard");
      revalidatePath("/dashboard/orders");
      revalidatePath("/dashboard/inventory");
      return { success: true };
    }

    await AcademyExpense.create({
      tenantId: ctx.tenantId,
      category: d.category,
      amount: d.amount,
      description: d.description,
      expenseDate: expDate,
      tutorId,
      tutorName,
      batchId,
      batchName,
      paymentMode: d.paymentMode === "internal_transfer" ? "upi" : d.paymentMode,
      recordedBy: ctx.role,
      notes: d.notes || undefined,
    });

    revalidateAcademyPaths();
    return { success: true };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : "Unable to record expense." };
  }
}

export async function deleteAcademyExpenseAction(expenseId: string) {
  try {
    const ctx = await getAcademyContext(true);
    if (!Types.ObjectId.isValid(expenseId)) return { success: false, error: "Invalid expense ID." };

    const expense = await AcademyExpense.findOne({
      _id: expenseId,
      tenantId: ctx.tenantId,
      isDeleted: { $ne: true },
    });
    if (!expense) return { success: false, error: "Expense not found." };

    // If linked to a Salon Product Usage transfer, cleanly restore Salon stock & soft-delete linked Order
    if (expense.linkedOrderId && expense.sourceProductId && expense.sourceQuantity) {
      const dbSession = await mongoose.startSession();
      let affectedDate = expense.expenseDate;
      try {
        await dbSession.withTransaction(async () => {
          await Product.updateOne(
            { _id: expense.sourceProductId, tenantId: ctx.tenantId },
            { $inc: { stock: expense.sourceQuantity! } },
            { session: dbSession },
          );
          const linkedOrder = await Order.findOneAndUpdate(
            { _id: expense.linkedOrderId, tenantId: ctx.tenantId },
            {
              $set: {
                isDeleted: true,
                deletedAt: new Date(),
                deletedBy: "owner",
                deleteReason: "Academy expense transfer reversed",
              },
            },
            { returnDocument: "before", session: dbSession },
          );
          if (linkedOrder?.orderDate) affectedDate = linkedOrder.orderDate;

          expense.isDeleted = true;
          await expense.save({ session: dbSession });
        });
      } finally {
        await dbSession.endSession();
      }
      await triggerLiveRollupSync(ctx.tenantId, [affectedDate]);
    } else {
      expense.isDeleted = true;
      await expense.save();
    }

    revalidateAcademyPaths();
    return { success: true };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : "Unable to delete expense." };
  }
}

// ─── Isolated Academy Analytics (Strictly Owner / Admin Only) ──────────────
export async function getAcademyAnalyticsAction(params?: {
  range?: "today" | "7d" | "month" | "30d" | "all" | "custom";
  startDate?: string;
  endDate?: string;
}): Promise<{ success: boolean; analytics?: AcademyAnalyticsSummary; error?: string }> {
  try {
    const ctx = await getAcademyContext(true);
    const range = params?.range || "month";
    const { start: todayStart, end: todayEnd } = getTodayISTBounds();

    let windowStart: Date | null = null;
    let windowEnd: Date | null = null;

    const IST_OFFSET_MS = 330 * 60 * 1000;
    const DAY_MS = 24 * 60 * 60 * 1000;

    if (range === "today") {
      windowStart = todayStart;
      windowEnd = todayEnd;
    } else if (range === "7d") {
      windowStart = new Date(todayStart.getTime() - 6 * DAY_MS);
      windowEnd = todayEnd;
    } else if (range === "30d") {
      windowStart = new Date(todayStart.getTime() - 29 * DAY_MS);
      windowEnd = todayEnd;
    } else if (range === "month") {
      const istNow = new Date(Date.now() + IST_OFFSET_MS);
      const y = istNow.getUTCFullYear();
      const m = istNow.getUTCMonth();
      windowStart = new Date(Date.UTC(y, m, 1) - IST_OFFSET_MS);
      windowEnd = todayEnd;
    } else if (range === "all") {
      // Match Salon's 2-year (24-month) historical retention cap
      const istNow = new Date(Date.now() + IST_OFFSET_MS);
      windowStart = new Date(
        Date.UTC(
          istNow.getUTCFullYear() - 2,
          istNow.getUTCMonth(),
          istNow.getUTCDate(),
        ) - IST_OFFSET_MS,
      );
      windowEnd = todayEnd;
    } else if (range === "custom" && params?.startDate && params?.endDate) {
      // Match Salon's strict last-60-days cap on Custom Range
      const min60StartMs = todayStart.getTime() - 59 * DAY_MS;
      const [fromStr, toStr] =
        params.startDate <= params.endDate
          ? [params.startDate, params.endDate]
          : [params.endDate, params.startDate];
      const rawStartMs = new Date(`${fromStr}T00:00:00+05:30`).getTime();
      const rawEndMs = new Date(`${toStr}T23:59:59.999+05:30`).getTime();
      const clampedEndMs = Math.max(
        min60StartMs + DAY_MS - 1,
        Math.min(todayEnd.getTime(), Number.isFinite(rawEndMs) ? rawEndMs : todayEnd.getTime()),
      );
      const clampedStartMs = Math.max(
        min60StartMs,
        Math.min(clampedEndMs, Number.isFinite(rawStartMs) ? rawStartMs : min60StartMs),
      );
      windowStart = new Date(clampedStartMs);
      windowEnd = new Date(clampedEndMs);
    }

    const inWindow = (dt: Date) => {
      const t = dt.getTime();
      if (windowStart && t < windowStart.getTime()) return false;
      if (windowEnd && t > windowEnd.getTime()) return false;
      return true;
    };

    const [enrollments, expenses, batches, tutors] = await Promise.all([
      AcademyEnrollment.find({ tenantId: ctx.tenantId }).lean(),
      AcademyExpense.find({ tenantId: ctx.tenantId, isDeleted: { $ne: true } }).lean(),
      AcademyBatch.find({ tenantId: ctx.tenantId }).select("tutorId tutorName").lean(),
      AcademyTutor.find({ tenantId: ctx.tenantId }).select("name").lean(),
    ]);

    const spanDays =
      windowStart && windowEnd
        ? Math.max(1, Math.round((windowEnd.getTime() - windowStart.getTime() + 1) / DAY_MS))
        : Infinity;
    const trendMode: "daily" | "weekly" | "monthly" =
      range === "all" || spanDays > 180
        ? "monthly"
        : spanDays <= 60
          ? "daily"
          : "weekly";

    const getBucketMeta = (dt: Date): { key: string; label: string } => {
      const ist = new Date(dt.getTime() + IST_OFFSET_MS);
      if (trendMode === "monthly") {
        const key = `${ist.getUTCFullYear()}-${String(ist.getUTCMonth() + 1).padStart(2, "0")}`;
        const label = ist.toLocaleDateString("en-IN", {
          month: "short",
          year: "numeric",
          timeZone: "UTC",
        });
        return { key, label };
      }
      if (trendMode === "weekly") {
        const dayIdx = ist.getUTCDay(); // 0=Sun..6=Sat
        const diffToMon = (dayIdx + 6) % 7;
        const mon = new Date(
          Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate() - diffToMon),
        );
        const key = mon.toISOString().slice(0, 10);
        const label = `Wk ${mon.toLocaleDateString("en-IN", {
          day: "numeric",
          month: "short",
          timeZone: "UTC",
        })}`;
        return { key, label };
      }
      const key = `${ist.getUTCFullYear()}-${String(ist.getUTCMonth() + 1).padStart(2, "0")}-${String(ist.getUTCDate()).padStart(2, "0")}`;
      const label = ist.toLocaleDateString("en-IN", {
        day: "numeric",
        month: "short",
        timeZone: "UTC",
      });
      return { key, label };
    };

    const trendMap = new Map<string, { label: string; revenue: number; expenses: number }>();
    if (range !== "all" && windowStart && windowEnd) {
      const cursor = new Date(windowStart.getTime());
      while (cursor.getTime() <= windowEnd.getTime()) {
        const { key, label } = getBucketMeta(cursor);
        if (!trendMap.has(key)) {
          trendMap.set(key, { label, revenue: 0, expenses: 0 });
        }
        cursor.setTime(cursor.getTime() + DAY_MS);
      }
    }

    const bumpTrend = (dt: Date, revDelta: number, expDelta: number) => {
      const { key, label } = getBucketMeta(dt);
      const prev = trendMap.get(key) || { label, revenue: 0, expenses: 0 };
      prev.revenue += revDelta;
      prev.expenses += expDelta;
      trendMap.set(key, prev);
    };

    let totalFeesCollected = 0;
    let pendingFeesTotal = 0;
    const activeStudentIds = new Set<string>();
    const courseMap = new Map<
      string,
      { courseId: string; courseName: string; enrollmentsCount: number; collectedInr: number; pendingInr: number }
    >();

    let enrollmentsInPeriod = 0;
    for (const enr of enrollments) {
      if (enr.status === "active") {
        pendingFeesTotal += Math.max(0, Number(enr.amountPending) || 0);
        activeStudentIds.add(enr.studentId.toString());
      }
      if (inWindow(new Date(enr.enrolledAt))) {
        enrollmentsInPeriod += 1;
      }

      const cid = enr.courseId.toString();
      const cEntry = courseMap.get(cid) || {
        courseId: cid,
        courseName: enr.courseName,
        enrollmentsCount: 0,
        collectedInr: 0,
        pendingInr: 0,
      };
      if (enr.status !== "dropped" && enr.status !== "transferred") {
        cEntry.enrollmentsCount += 1;
        cEntry.pendingInr += enr.status === "active" ? Math.max(0, Number(enr.amountPending) || 0) : 0;
      }

      for (const p of enr.payments || []) {
        const dt = new Date(p.recordedAt);
        if (!inWindow(dt)) continue;
        const signed = p.type === "refund" ? -Math.abs(p.amount) : p.amount;
        bumpTrend(dt, signed, 0);
        totalFeesCollected += signed;
        cEntry.collectedInr += signed;
      }
      courseMap.set(cid, cEntry);
    }

    let totalExpenses = 0;
    const catMap = new Map<string, { amount: number; count: number }>();
    const tutorPayoutMap = new Map<string, number>();

    for (const exp of expenses) {
      const dt = new Date(exp.expenseDate);
      if (!inWindow(dt)) continue;
      bumpTrend(dt, 0, exp.amount);

      totalExpenses += exp.amount;
      const analyticsCategory =
        exp.category === "Tutor Commission" ? "Tutor Salary" : exp.category;
      const catEntry = catMap.get(analyticsCategory) || { amount: 0, count: 0 };
      catEntry.amount += exp.amount;
      catEntry.count += 1;
      catMap.set(analyticsCategory, catEntry);

      if (exp.tutorId) {
        const tid = exp.tutorId.toString();
        tutorPayoutMap.set(tid, (tutorPayoutMap.get(tid) || 0) + exp.amount);
      }
    }

    const tutorBatchesCount = new Map<string, number>();
    for (const b of batches) {
      const tid = b.tutorId.toString();
      tutorBatchesCount.set(tid, (tutorBatchesCount.get(tid) || 0) + 1);
    }

    const tutorBreakdown = tutors.map((t) => {
      const tid = t._id.toString();
      return {
        tutorId: tid,
        tutorName: t.name,
        batchesCount: tutorBatchesCount.get(tid) || 0,
        payoutsInr: tutorPayoutMap.get(tid) || 0,
      };
    });

    const netProfit = totalFeesCollected - totalExpenses;
    const marginPercent =
      totalFeesCollected > 0 ? Math.round((netProfit / totalFeesCollected) * 100) : 0;

    const sortedTrend = Array.from(trendMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([monthKey, v]) => ({
        monthKey,
        label: v.label,
        revenue: v.revenue,
        expenses: v.expenses,
        profit: v.revenue - v.expenses,
      }));
    const monthlyTrend =
      range === "all" && sortedTrend.length > 24
        ? sortedTrend.slice(-24)
        : sortedTrend;

    return {
      success: true,
      analytics: {
        totalFeesCollected,
        totalExpenses,
        netProfit,
        marginPercent,
        pendingFeesTotal,
        enrollmentsCount: enrollmentsInPeriod,
        activeStudentsCount: activeStudentIds.size,
        expensesByCategory: Array.from(catMap.entries())
          .map(([category, v]) => ({ category, ...v }))
          .sort((a, b) => b.amount - a.amount),
        courseBreakdown: Array.from(courseMap.values()).sort(
          (a, b) => b.collectedInr - a.collectedInr,
        ),
        tutorBreakdown: tutorBreakdown.sort((a, b) => b.payoutsInr - a.payoutsInr),
        monthlyTrend,
      },
    };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : "Failed to load analytics." };
  }
}
