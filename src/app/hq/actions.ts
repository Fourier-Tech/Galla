"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import bcrypt from "bcryptjs";
import crypto from "crypto";
import mongoose from "mongoose";
import { SignJWT, jwtVerify } from "jose";
import { connectToDatabase } from "@/lib/db/mongodb";
import SuperAdmin from "@/lib/db/models/super-admin.model";
import Tenant, { resolveTenantModules, type ITenantFeatureEntitlement } from "@/lib/db/models/tenant.model";
import User from "@/lib/db/models/user.model";
import Order from "@/lib/db/models/order.model";
import Product from "@/lib/db/models/product.model";
import Service from "@/lib/db/models/service.model";
import { ProductUnit } from "@/lib/db/models/product-unit.model";
import { PackageTemplate } from "@/lib/db/models/package-template.model";
import { Expense } from "@/lib/db/models/expense.model";
import { Customer } from "@/lib/db/models/customer.model";
import { Supplier } from "@/lib/db/models/supplier.model";
import { PurchaseOrder } from "@/lib/db/models/purchase-order.model";
import { CustomerReplacement } from "@/lib/db/models/customer-replacement.model";
import { AnalyticsRollup } from "@/lib/db/models/analytics-rollup.model";
import { AcademyBatch } from "@/lib/db/models/academy-batch.model";
import { AcademyCourse } from "@/lib/db/models/academy-course.model";
import { AcademyEnrollment } from "@/lib/db/models/academy-enrollment.model";
import { AcademyExpense } from "@/lib/db/models/academy-expense.model";
import { AcademyStudent } from "@/lib/db/models/academy-student.model";
import { AcademyTutor } from "@/lib/db/models/academy-tutor.model";
import { WhatsappCampaign } from "@/lib/db/models/whatsapp-campaign.model";
import { Counter } from "@/lib/db/models/counter.model";
import { ProviderLegalSettings } from "@/lib/db/models/provider-legal-settings.model";
import { getProviderLegalSettings } from "@/lib/legal/provider-settings";
import { type ProviderLegalEntityConfig } from "@/lib/legal/policies";
import { SubscriptionEvent } from "@/lib/db/models/subscription-event.model";
import { AdminAuditLog } from "@/lib/db/models/admin-audit-log.model";
import { ImpersonationNonce } from "@/lib/db/models/impersonation-nonce.model";
import { PlanCatalog } from "@/lib/db/models/plan-catalog.model";
import { FeatureCatalog } from "@/lib/db/models/feature-catalog.model";
import {
  CATALOG_SYNC_MIGRATION_ID,
  ensureCatalogSeeded,
} from "@/lib/features/feature-registry";
import {
  formatFeatureCompatibilityLabel,
  isFeatureCompatibleWithModules,
  resolveFeatureSupportedModules,
} from "@/lib/features/feature-compatibility";
import {
  isEntitlementActive,
  resolveEffectivePlanKey,
  resolveTenantFeatures,
} from "@/lib/features/feature-gate";
import {
  calculateRechargeExpiry,
  calculateRefundExpiryRollback,
  getCalendarDaysRemaining,
  getExpiredDaysCount,
  getSignedEventRevenueInr,
  isPaidDocumentEligibleEvent,
  isSalonEligibleForHardDelete,
  resolveExtendBaseExpiry,
  resolveQueuedPlanStartDate,
} from "@/lib/subscriptions/recharge-calc";
import {
  activatePendingPlanIfDue,
  applyPlanEntitlementsToTenant,
  isPendingPlanDue,
  syncDuePendingPlansForIds,
} from "@/lib/subscriptions/pending-plan-service";
import {
  signHqSession,
  signHqImpersonationToken,
  HQ_COOKIE_NAME,
  getHqSession,
  getHqCookieName,
  isHqSecureRequest,
  setHqSessionCookie,
  clearHqSessionCookie,
  recordAdminAuditLog,
  ADMIN_SECRET,
  verifyHqSession,
} from "@/lib/auth/admin-auth";
import { hqExternalPath, resolveSalonOriginFromHost } from "@/lib/auth/hq-host";
import {
  checkHqLoginRateLimitAsync,
  recordFailedHqLoginAsync,
  resetHqLoginRateLimitAsync,
  resetEmailLoginRateLimitAsync,
  checkProvisionOtpRateLimitAsync,
  recordFailedProvisionOtpAsync,
  resetProvisionOtpRateLimitAsync,
  checkPasswordResetRateLimitAsync,
  recordFailedPasswordResetAsync,
  resetPasswordResetRateLimitAsync,
  checkPasswordResetSendRateLimitAsync,
  recordPasswordResetSendAsync,
  resetTelegramAiRateLimitAsync,
  unlockTenantRateLimitsAsync,
} from "@/lib/auth/rate-limiter";
import {
  provisionTenantSchema,
  verifyProvisionOtpSchema,
  hqRequestResetOtpSchema,
  hqVerifyResetOtpSchema,
  hqCompleteResetSchema,
  hqUpdateTenantSchema,
  hqToggleStatusSchema,
  hqImpersonateSchema,
  hqRechargeTenantSchema,
  hqToggleTenantFeatureSchema,
  hqUpsertPlanSchema,
  hqUpdateTenantModulesSchema,
  hqUpsertFeatureSchema,
  hqRefundEventSchema,
  hqLegalSettingsSchema,
  hqGenerateDocumentAuditSchema,
  hqSaveDocumentMetaSchema,
  hqSaveWhatsappConfigSchema,
  hqTestWhatsappConfigSchema,
  hqSaveTelegramAiConfigSchema,
  hqTestTelegramAiSlotSchema,
  hqHardDeleteTenantSchema,
  type ProvisionTenantValidatedInput,
} from "@/lib/validations/auth";
import { testSingleAiApiKey } from "@/lib/ai/client";
import { getAutoTrialPoolQuotaContext } from "@/lib/ai/owner-assistant";
import { encryptSecretToken, decryptSecretToken } from "@/lib/security/token-crypto";
import { normalizeWhatsAppPhone, sendMetaTemplateMessage } from "@/lib/whatsapp/meta-cloud";
import {
  sendBillingEmail,
  sendEmail,
  sendNotificationEmail,
  sendProvisionOtpEmail,
  sendWelcomeEmail,
} from "@/lib/email/email-service";
import { renderNotificationEmail } from "@/lib/email/templates/notification-template";
import { renderOtpEmail } from "@/lib/email/templates/otp-template";
import { revalidatePath } from "next/cache";
import { extractGstStateCode, formatPhoneNumber } from "@/lib/utils";

async function getClientIp(): Promise<string> {
  const headerList = await headers();
  const realIp = headerList.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  const vercelIp = headerList.get("x-vercel-forwarded-for")?.split(",")[0]?.trim();
  if (vercelIp) return vercelIp;
  const forwarded = headerList.get("x-forwarded-for")
    ?.split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return (forwarded && forwarded.length > 0 ? forwarded[0] : null) || "127.0.0.1";
}

function serializePendingPlan(
  pending?: {
    planType?: string;
    planKey?: string;
    planName?: string | null;
    startsAt?: Date | string | null;
    expiresAt?: Date | string | null;
  } | null,
  planMap?: Map<string, { name?: string }>,
) {
  if (!pending?.startsAt || !pending?.expiresAt || !pending?.planKey) return null;
  const displayStart =
    resolveQueuedPlanStartDate(pending.startsAt) || new Date(pending.startsAt);
  return {
    planType: (pending.planType === "trial" ? "trial" : "active") as "trial" | "active",
    planKey: pending.planKey,
    planName: planMap?.get(pending.planKey)?.name || pending.planName || pending.planKey,
    startsAt: displayStart.toISOString(),
    expiresAt: new Date(pending.expiresAt).toISOString(),
  };
}

function resolveEffectiveTenantStatus(
  status?: string | null,
  planType?: string | null,
): "trial" | "active" | "suspended" {
  if (status === "suspended") return "suspended";
  return planType === "trial" ? "trial" : "active";
}

function formatPlanLabelForDisplay(
  planKey: string | null | undefined,
  planType: string,
  planMap?: Map<string, { name?: string }>,
): string {
  if (planKey && planMap?.get(planKey)?.name) {
    return planMap.get(planKey)!.name!;
  }
  if (planKey && planKey !== "active" && planKey !== "trial") return planKey;
  return planType === "active" ? "Base Plan" : "Trial";
}

async function findTenantByIdentifier(identifier: string, select?: string) {
  let raw = (identifier || "").trim();
  try {
    raw = decodeURIComponent(raw).trim();
  } catch {
    // keep raw string
  }
  if (!raw) return null;
  const filter = mongoose.Types.ObjectId.isValid(raw)
    ? { _id: raw }
    : { $or: [{ slug: raw.toLowerCase() }, { tenantCode: raw }] };
  const query = Tenant.findOne(filter);
  if (select) query.select(select);
  return query.lean();
}

async function allocateReceiptRef(
  year = new Date().getFullYear(),
): Promise<string> {
  const recCounter = await Counter.findOneAndUpdate(
    { tenantId: null, name: `hq_rec_${year}` },
    { $inc: { seq: 1 } },
    { upsert: true, new: true },
  );
  return `REC-${year}-${String(recCounter.seq).padStart(4, "0")}`;
}

async function ensureSalonMasterAgreementRef(options: {
  tenantId: { toString(): string };
  existingMasterRef?: string | null;
  existingEffectiveDate?: Date | string | null;
  effectiveDate?: Date;
}): Promise<{ agreementRef: string; effectiveDate: Date; isNew: boolean }> {
  const {
    tenantId,
    existingMasterRef,
    existingEffectiveDate,
    effectiveDate = new Date(),
  } = options;
  if (existingMasterRef?.trim()) {
    return {
      agreementRef: existingMasterRef.trim(),
      effectiveDate: existingEffectiveDate
        ? new Date(existingEffectiveDate)
        : effectiveDate,
      isNew: false,
    };
  }

  const tenantIdStr = tenantId.toString();
  const earliestWithAgr = await SubscriptionEvent.findOne({
    tenantId: tenantIdStr,
    agreementRef: { $nin: [null, ""] },
  })
    .sort({ createdAt: 1 })
    .select("agreementRef createdAt")
    .lean();

  let ref = earliestWithAgr?.agreementRef?.trim() || "";
  const resolvedEffective = earliestWithAgr?.createdAt
    ? new Date(earliestWithAgr.createdAt)
    : effectiveDate;
  const isNew = !ref;

  if (!ref) {
    const year = resolvedEffective.getFullYear();
    const agrCounter = await Counter.findOneAndUpdate(
      { tenantId: null, name: `hq_agr_${year}` },
      { $inc: { seq: 1 } },
      { upsert: true, new: true },
    );
    ref = `AGR-${year}-${String(agrCounter.seq).padStart(4, "0")}`;
  }

  await Tenant.updateOne(
    { _id: tenantIdStr, masterAgreementRef: { $in: [null, ""] } },
    {
      $set: {
        masterAgreementRef: ref,
        masterAgreementEffectiveDate: resolvedEffective,
      },
    },
  );

  return { agreementRef: ref, effectiveDate: resolvedEffective, isNew };
}

async function allocatePaidEventDocRefs(options: {
  tenantId: { toString(): string };
  existingMasterRef?: string | null;
  existingEffectiveDate?: Date | string | null;
  action: string;
  planType?: string | null;
  amountPaid?: number | null;
}): Promise<{
  agreementRef: string | null;
  receiptRef: string | null;
  isNewAgreement: boolean;
  effectiveDate: Date | null;
}> {
  if (
    !isPaidDocumentEligibleEvent({
      action: options.action,
      planType: options.planType,
      amountPaid: options.amountPaid,
    })
  ) {
    return {
      agreementRef: null,
      receiptRef: null,
      isNewAgreement: false,
      effectiveDate: null,
    };
  }
  const [masterAgr, receiptRef] = await Promise.all([
    ensureSalonMasterAgreementRef({
      tenantId: options.tenantId,
      existingMasterRef: options.existingMasterRef,
      existingEffectiveDate: options.existingEffectiveDate,
    }),
    allocateReceiptRef(),
  ]);
  return {
    agreementRef: masterAgr.agreementRef,
    receiptRef,
    isNewAgreement: masterAgr.isNew,
    effectiveDate: masterAgr.effectiveDate,
  };
}

async function syncDueTenantsList<
  T extends { _id: { toString(): string }; pendingPlan?: { startsAt?: Date | string | null } | null },
>(tenants: T[], selectFields: string, sortOpt: Record<string, 1 | -1> = { createdAt: -1 }): Promise<T[]> {
  const nowMs = Date.now();
  const dueIds = tenants
    .filter((s) => isPendingPlanDue(s.pendingPlan, nowMs))
    .map((s) => s._id);
  if (dueIds.length === 0) return tenants;
  await syncDuePendingPlansForIds(dueIds, nowMs);
  return Tenant.find().select(selectFields).sort(sortOpt).lean() as unknown as Promise<T[]>;
}

// ─── Auth ────────────────────────────────────────────────────────────────────

export async function getHqLoginLockStatusAction(): Promise<{
  locked: boolean;
  retryAfterSeconds: number;
}> {
  try {
    const ip = await getClientIp();
    const status = await checkHqLoginRateLimitAsync(ip);
    return {
      locked: !status.allowed,
      retryAfterSeconds: status.allowed ? 0 : status.retryAfterSeconds,
    };
  } catch {
    return { locked: false, retryAfterSeconds: 0 };
  }
}

export async function hqLoginAction(email: string, password: string) {
  try {
    const ip = await getClientIp();
    const rateCheck = await checkHqLoginRateLimitAsync(ip);
    if (!rateCheck.allowed) {
      const mins = Math.ceil(rateCheck.retryAfterSeconds / 60);
      return {
        success: false,
        error: `Too many failed attempts. Admin portal is locked for ${mins} minute(s).`,
        retryAfterSeconds: rateCheck.retryAfterSeconds,
      };
    }

    await connectToDatabase();
    const cleanEmail = email.toLowerCase().trim();
    const admin = await SuperAdmin.findOne({ email: cleanEmail })
      .select("name email passwordHash role isActive mustChangePassword")
      .lean();

    if (!admin || !admin.isActive) {
      const fail = await recordFailedHqLoginAsync(ip);
      if (!fail.allowed) {
        const mins = Math.ceil(fail.retryAfterSeconds / 60);
        return {
          success: false,
          error: `Too many failed attempts. Admin portal is locked for ${mins} minute(s).`,
          retryAfterSeconds: fail.retryAfterSeconds,
        };
      }
      return {
        success: false,
        error: `Invalid credentials. (${fail.remainingAttempts} attempt(s) remaining)`,
      };
    }

    const isValid = await bcrypt.compare(password, admin.passwordHash);
    if (!isValid) {
      const fail = await recordFailedHqLoginAsync(ip);
      if (!fail.allowed) {
        const mins = Math.ceil(fail.retryAfterSeconds / 60);
        return {
          success: false,
          error: `Too many failed attempts. Admin portal is locked for ${mins} minute(s).`,
          retryAfterSeconds: fail.retryAfterSeconds,
        };
      }
      return {
        success: false,
        error: `Invalid credentials. (${fail.remainingAttempts} attempt(s) remaining)`,
      };
    }

    // Single-device concurrency: assign a new unique session ID and reset rate limit in parallel
    const activeSessionId = crypto.randomUUID();
    await Promise.all([
      resetHqLoginRateLimitAsync(ip),
      SuperAdmin.updateOne(
        { _id: admin._id },
        { $set: { activeSessionId, lastLoginAt: new Date() } },
      ),
    ]);

    const token = await signHqSession({
      adminId: admin._id.toString(),
      email: admin.email,
      name: admin.name,
      role: admin.role,
      activeSessionId,
      mustChangePassword: Boolean(admin.mustChangePassword),
    });

    await setHqSessionCookie(token);

    return {
      success: true,
      mustChangePassword: Boolean(admin.mustChangePassword),
    };
  } catch (err) {
    console.error("[hqLoginAction] Error:", err);
    return { success: false, error: "An unexpected error occurred." };
  }
}

export async function hqLogoutAction() {
  const cookieStore = await cookies();
  const isSecure = await isHqSecureRequest();
  const token =
    cookieStore.get(getHqCookieName(isSecure))?.value ??
    cookieStore.get(HQ_COOKIE_NAME)?.value;
  if (token) {
    try {
      const payload = await verifyHqSession(token);
      if (payload?.adminId) {
        await connectToDatabase();
        await SuperAdmin.findByIdAndUpdate(payload.adminId, { activeSessionId: null });
      }
    } catch (e) {
      console.error("[hqLogoutAction] Error clearing activeSessionId:", e);
    }
  }
  await clearHqSessionCookie();
  const hdrs = await headers();
  redirect(hqExternalPath("/login", hdrs.get("host")));
}

export async function checkHqSessionAction(): Promise<{
  valid: boolean;
  adminId?: string;
}> {
  try {
    const session = await getHqSession();
    if (!session) return { valid: false };
    return { valid: true, adminId: session.adminId };
  } catch {
    return { valid: true };
  }
}

// ─── HQ SuperAdmin Forgot Password OTP Flow ──────────────────────────────────

export async function sendHqResetOtpAction(rawEmail: string): Promise<{
  success: boolean;
  error?: string;
  retryAfterSeconds?: number;
}> {
  const parsed = hqRequestResetOtpSchema.safeParse({ email: rawEmail });
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message || "Please enter a valid admin email.",
    };
  }

  const email = parsed.data.email;
  const rateKey = `hq_reset:${email}`;
  const rateCheck = await checkPasswordResetSendRateLimitAsync(rateKey);
  if (!rateCheck.allowed) {
    return {
      success: false,
      error: `Too many OTP requests. Please wait ${Math.ceil(rateCheck.retryAfterSeconds / 60)} minute(s).`,
      retryAfterSeconds: rateCheck.retryAfterSeconds,
    };
  }

  await recordPasswordResetSendAsync(rateKey);

  try {
    await connectToDatabase();
    const admin = await SuperAdmin.findOne({ email, isActive: true });
    if (admin) {
      const otp = crypto.randomInt(100000, 1000000).toString();
      admin.resetOtpHash = await bcrypt.hash(otp, 10);
      admin.resetOtpExpiresAt = new Date(Date.now() + 15 * 60 * 1000);
      await admin.save();

      const { html, text } = renderOtpEmail({
        salonName: "Galla HQ Admin",
        otp,
        expiresInMinutes: 15,
        purpose: "HQ Admin Password Reset",
      });

      const emailRes = await sendEmail({
        to: email,
        subject: `HQ Password Reset OTP: ${otp} — Galla`,
        html,
        text,
        tags: ["hq", "password-reset-otp"],
      });

      if (!emailRes.success) {
        console.error("[sendHqResetOtpAction] Email dispatch failed:", emailRes.error);
      }
    }

    return { success: true };
  } catch (err) {
    console.error("[sendHqResetOtpAction] Error:", err);
    return { success: false, error: "Failed to initiate password reset. Please try again." };
  }
}

export async function verifyHqResetOtpAction(input: {
  email: string;
  otp: string;
}): Promise<{
  success: boolean;
  verifiedResetToken?: string;
  error?: string;
  retryAfterSeconds?: number;
}> {
  const parsed = hqVerifyResetOtpSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message || "Invalid email or 6-digit code.",
    };
  }

  const { email, otp } = parsed.data;
  const rateKey = `hq_reset:${email}`;
  const rateCheck = await checkPasswordResetRateLimitAsync(rateKey);
  if (!rateCheck.allowed) {
    return {
      success: false,
      error: `Too many incorrect codes. Try again in ${Math.ceil(rateCheck.retryAfterSeconds / 60)} minute(s).`,
      retryAfterSeconds: rateCheck.retryAfterSeconds,
    };
  }

  try {
    await connectToDatabase();
    const admin = await SuperAdmin.findOne({ email, isActive: true });
    if (
      !admin ||
      !admin.resetOtpHash ||
      !admin.resetOtpExpiresAt ||
      admin.resetOtpExpiresAt.getTime() < Date.now()
    ) {
      await recordFailedPasswordResetAsync(rateKey);
      return { success: false, error: "Invalid or expired verification code." };
    }

    const valid = await bcrypt.compare(otp, admin.resetOtpHash);
    if (!valid) {
      await recordFailedPasswordResetAsync(rateKey);
      return { success: false, error: "Invalid verification code." };
    }

    admin.resetOtpHash = null;
    admin.resetOtpExpiresAt = null;
    await admin.save();
    await resetPasswordResetRateLimitAsync(rateKey);

    const verifiedResetToken = await new SignJWT({
      purpose: "hq_password_reset",
      adminId: admin._id.toString(),
      email: admin.email,
    })
      .setProtectedHeader({ alg: "HS256" })
      .setIssuedAt()
      .setExpirationTime("10m")
      .sign(ADMIN_SECRET);

    return { success: true, verifiedResetToken };
  } catch (err) {
    console.error("[verifyHqResetOtpAction] Error:", err);
    return { success: false, error: "Verification failed. Please request a new code." };
  }
}

export async function completeHqResetPasswordAction(input: {
  verifiedResetToken: string;
  newPassword: string;
  confirmPassword: string;
}): Promise<{ success: boolean; error?: string }> {
  const parsed = hqCompleteResetSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message || "Invalid password input.",
    };
  }

  try {
    const { payload } = await jwtVerify(parsed.data.verifiedResetToken, ADMIN_SECRET);
    if (payload.purpose !== "hq_password_reset" || typeof payload.adminId !== "string") {
      return { success: false, error: "Reset session expired. Please verify your email again." };
    }

    await connectToDatabase();
    const admin = await SuperAdmin.findById(payload.adminId);
    if (!admin || !admin.isActive) {
      return { success: false, error: "Admin account not found or disabled." };
    }

    admin.passwordHash = await bcrypt.hash(parsed.data.newPassword, 12);
    admin.passwordChangedAt = new Date();
    admin.mustChangePassword = false;
    admin.activeSessionId = null;
    admin.resetOtpHash = null;
    admin.resetOtpExpiresAt = null;
    await admin.save();

    await recordAdminAuditLog({
      adminId: admin._id.toString(),
      adminEmail: admin.email,
      action: "reset_hq_password",
    });

    return { success: true };
  } catch {
    return { success: false, error: "Reset session expired or invalid. Please request a new OTP." };
  }
}

// ─── Tenant Provisioning ─────────────────────────────────────────────────────

export type PlanType = "trial" | "active";

export interface ProvisionTenantInput {
  name: string;
  ownerEmail: string;
  phone?: string;
  address?: string;
  gstin?: string;
  googleReviewUrl?: string;
  referredByTenantId?: string | null;
  currency?: string;
  password?: string;
  ownerPin?: string;
  staffPin?: string;
  planType: PlanType;
  /** Either trialDays OR expiresAt (or both) */
  trialDays?: number;
  expiresAt?: string; // YYYY-MM-DD or ISO string
}

interface ProvisionOtpTokenPayload {
  purpose: "provision_email_otp";
  adminId: string;
  ownerEmail: string;
  salonName: string;
  otpHash: string;
  payloadHash: string;
}

function buildProvisionPayloadHash(data: ProvisionTenantValidatedInput): string {
  const normalized = {
    name: data.name.trim(),
    ownerEmail: data.ownerEmail.toLowerCase().trim(),
    phone: data.phone?.trim() ? formatPhoneNumber(data.phone) || data.phone.trim() : "",
    address: data.address?.trim() || "",
    gstin: data.gstin?.trim().toUpperCase() || "",
    googleReviewUrl: data.googleReviewUrl?.trim() || "",
    referredByTenantId: data.referredByTenantId?.trim() || "",
    currency: data.currency?.trim() || "INR",
    password: data.password?.trim() || "password123",
    ownerPin: data.ownerPin?.trim() || "888888",
    staffPin: data.staffPin?.trim() || "567890",
    planType: data.planType,
    planKey: data.planKey?.trim().toLowerCase() || "",
    selectedAddonKeys: [...(data.selectedAddonKeys || [])].sort(),
    excludedAddonKeys: [...(data.excludedAddonKeys || [])].sort(),
    trialDays: data.trialDays ?? 0,
    expiresAt: data.expiresAt?.trim() || "",
    amountPaid: typeof data.amountPaid === "number" ? data.amountPaid : null,
    paymentMode: data.paymentMode || null,
    paymentNote: data.paymentNote?.trim() || null,
  };
  return crypto.createHash("sha256").update(JSON.stringify(normalized)).digest("hex");
}

const REFERRAL_REWARD_DAYS = 30;

function normalizePhoneDigits(phone?: string | null): string {
  const digits = (phone || "").replace(/\D/g, "");
  return digits.length > 10 ? digits.slice(-10) : digits;
}

async function validateReferralCandidate(
  referredByTenantId?: string | null,
  newSalonPhone?: string | null,
) {
  const cleanId = referredByTenantId?.trim();
  if (!cleanId) return { ok: true as const, referrer: null };
  if (!mongoose.Types.ObjectId.isValid(cleanId)) {
    return { ok: false as const, error: "Invalid referring salon selection." };
  }
  const referrer = await Tenant.findById(cleanId);
  if (!referrer) {
    return { ok: false as const, error: "Selected referring salon was not found." };
  }
  if (referrer.status === "suspended") {
    return {
      ok: false as const,
      error: "Suspended salons are not eligible to receive referral rewards.",
    };
  }
  const newDigits = normalizePhoneDigits(newSalonPhone);
  const refDigits = normalizePhoneDigits(referrer.phone);
  if (newDigits && refDigits && newDigits === refDigits) {
    return {
      ok: false as const,
      error:
        "Referring salon contact phone matches the new salon — self-referral is not permitted.",
    };
  }
  return { ok: true as const, referrer };
}

async function grantReferralRewardIfEligible(options: {
  referredTenantId: mongoose.Types.ObjectId | string;
  referredTenantName: string;
  referredTenantCode: string;
  referrerTenantId?: mongoose.Types.ObjectId | string | null;
  assignedPlanType: string;
  adminId: string;
  adminEmail: string;
  periodStart: Date;
}): Promise<{
  referrerName: string;
  referrerCode: string;
  newExpiresAt: string;
} | null> {
  const {
    referredTenantId,
    referredTenantName,
    referredTenantCode,
    referrerTenantId,
    assignedPlanType,
    adminId,
    adminEmail,
    periodStart,
  } = options;

  // Trial plans never qualify for the 1-month referral bonus; any Paid plan qualifies once.
  if (assignedPlanType === "trial" || !referrerTenantId) {
    return null;
  }

  const referrerTenant = await Tenant.findById(referrerTenantId);
  if (!referrerTenant || referrerTenant.status === "suspended") {
    return null;
  }

  const claimed = await Tenant.findOneAndUpdate(
    { _id: referredTenantId, referralRewardGranted: { $ne: true } },
    { $set: { referralRewardGranted: true } },
    { returnDocument: "before" },
  );
  if (!claimed) {
    return null;
  }

  const previousRefExpiresAt = referrerTenant.planExpiresAt
    ? new Date(referrerTenant.planExpiresAt)
    : null;
  const nextRefExpiresAt = calculateRechargeExpiry({
    currentExpiresAt: previousRefExpiresAt,
    durationDays: REFERRAL_REWARD_DAYS,
    mode: "extend",
  });
  if (!nextRefExpiresAt) {
    return null;
  }

  referrerTenant.planExpiresAt = nextRefExpiresAt;
  referrerTenant.expiryNotificationStages = [];
  referrerTenant.referralRewardCount = (referrerTenant.referralRewardCount || 0) + 1;

  if (referrerTenant.features) {
    const refFeatureEntries =
      referrerTenant.features instanceof Map
        ? Array.from(referrerTenant.features.entries())
        : Object.entries(referrerTenant.features as Record<string, any>);
    for (const [fKey, fVal] of refFeatureEntries) {
      if (fVal && fVal.enabled) {
        const updatedEntry = {
          ...(typeof fVal.toObject === "function" ? fVal.toObject() : fVal),
          expiresAt: nextRefExpiresAt,
        };
        if (referrerTenant.features instanceof Map) {
          referrerTenant.features.set(fKey, updatedEntry);
        } else {
          (referrerTenant.features as Record<string, any>)[fKey] = updatedEntry;
        }
      }
    }
    referrerTenant.markModified("features");
  }

  await referrerTenant.save();

  await SubscriptionEvent.create({
    tenantId: referrerTenant._id,
    action: "referral_reward",
    planType: referrerTenant.planType,
    planKey: referrerTenant.planKey || referrerTenant.planType,
    periodStart:
      previousRefExpiresAt && previousRefExpiresAt.getTime() > periodStart.getTime()
        ? previousRefExpiresAt
        : periodStart,
    periodEnd: nextRefExpiresAt,
    durationDays: REFERRAL_REWARD_DAYS,
    amountPaid: 0,
    paymentMode: "complimentary",
    paymentNote: `Referral reward (+${REFERRAL_REWARD_DAYS}d free): referred ${referredTenantName} (${referredTenantCode})`,
    recordedBy: adminEmail,
  });

  await recordAdminAuditLog({
    adminId,
    adminEmail,
    action: "referral_reward",
    tenantId: referrerTenant._id.toString(),
    tenantName: referrerTenant.name,
    tenantCode: referrerTenant.tenantCode || null,
    reason: `Referred paid salon ${referredTenantName} (${referredTenantCode})`,
    metadata: {
      referredTenantId: referredTenantId.toString(),
      referredTenantName,
      referredTenantCode,
      rewardDays: REFERRAL_REWARD_DAYS,
      newExpiresAt: nextRefExpiresAt.toISOString(),
    },
  });

  const referrerUser = await User.findOne({ tenantId: referrerTenant._id })
    .select("ownerEmail")
    .lean();
  if (referrerUser?.ownerEmail) {
    const expiryLabel = nextRefExpiresAt.toLocaleDateString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
    const { html, text } = renderNotificationEmail({
      salonName: referrerTenant.name,
      title: "Referral Reward Credited (+1 Month Free)",
      message: `Thank you for referring ${referredTenantName} to Galla!\n\nWe have credited +${REFERRAL_REWARD_DAYS} days (1 month) free onto your existing ${referrerTenant.planKey || referrerTenant.planType} plan.\nNew Valid Until Date: ${expiryLabel}`,
    });
    sendBillingEmail({
      to: referrerUser.ownerEmail,
      subject: `+1 Month Free Referral Reward Credited — Galla`,
      html,
      text,
      tags: ["billing", "referral_reward"],
    }).catch((err) =>
      console.warn("[grantReferralRewardIfEligible] Referral reward email failed:", err),
    );
  }

  return {
    referrerName: referrerTenant.name,
    referrerCode: referrerTenant.tenantCode || "",
    newExpiresAt: nextRefExpiresAt.toISOString(),
  };
}

/**
 * Step 1 of Salon Provisioning:
 * Validates inputs, checks duplicate email, sends a 6-digit OTP to ownerEmail,
 * and returns a short-lived signed verificationToken WITHOUT creating DB records yet.
 */
export async function sendProvisionOtpAction(rawInput: unknown): Promise<{
  success: boolean;
  verificationToken?: string;
  ownerEmail?: string;
  expiresInMinutes?: number;
  provider?: "brevo" | "smtp" | "mock";
  error?: string;
  retryAfterSeconds?: number;
}> {
  try {
    const session = await getHqSession();
    if (!session || session.role !== "superadmin") {
      return { success: false, error: "Unauthorized." };
    }

    const parsed = provisionTenantSchema.safeParse(rawInput);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || "Invalid provisioning details.",
      };
    }

    const data = parsed.data;
    const cleanEmail = data.ownerEmail.toLowerCase().trim();
    const rateKey = `${session.adminId}:${cleanEmail}`;
    const rateCheck = await checkProvisionOtpRateLimitAsync(rateKey);
    if (!rateCheck.allowed) {
      const mins = Math.ceil(rateCheck.retryAfterSeconds / 60);
      return {
        success: false,
        error: `Too many failed OTP attempts for this email. Try again in ${mins} minute(s).`,
        retryAfterSeconds: rateCheck.retryAfterSeconds,
      };
    }

    await connectToDatabase();
    const existingEmail = await User.findOne({ ownerEmail: cleanEmail });
    if (existingEmail) {
      return {
        success: false,
        error: "Owner email is already registered to another salon.",
      };
    }

    const referralCheck = await validateReferralCandidate(
      data.referredByTenantId,
      data.phone,
    );
    if (!referralCheck.ok) {
      return {
        success: false,
        error: referralCheck.error,
      };
    }

    const otp = crypto.randomInt(100000, 1000000).toString();
    const otpHash = await bcrypt.hash(otp, 10);
    const payloadHash = buildProvisionPayloadHash(data);

    const tokenPayload: ProvisionOtpTokenPayload = {
      purpose: "provision_email_otp",
      adminId: session.adminId,
      ownerEmail: cleanEmail,
      salonName: data.name.trim(),
      otpHash,
      payloadHash,
    };

    const verificationToken = await new SignJWT(
      tokenPayload as unknown as Record<string, unknown>,
    )
      .setProtectedHeader({ alg: "HS256" })
      .setIssuedAt()
      .setExpirationTime("15m")
      .sign(ADMIN_SECRET);

    const emailRes = await sendProvisionOtpEmail({
      to: cleanEmail,
      salonName: data.name.trim(),
      otp,
      expiresInMinutes: 15,
    });

    if (!emailRes.success) {
      return {
        success: false,
        error:
          emailRes.error ||
          "Failed to send verification OTP email. Please verify email configuration and try again.",
      };
    }

    return {
      success: true,
      verificationToken,
      ownerEmail: cleanEmail,
      expiresInMinutes: 15,
      provider: emailRes.provider,
    };
  } catch (err) {
    console.error("[sendProvisionOtpAction] Error:", err);
    return {
      success: false,
      error: "Failed to initiate email verification. Please try again.",
    };
  }
}

/**
 * Step 2 of Salon Provisioning:
 * Verifies the 6-digit OTP against the signed verificationToken and provisions
 * the Tenant + User ONLY upon verified email confirmation, then dispatches Welcome email.
 */
export async function verifyProvisionOtpAndCreateAction(rawInput: unknown): Promise<{
  success: boolean;
  tenantId?: string;
  tenantSlug?: string;
  salonName?: string;
  tenantCode?: string;
  eventId?: string;
  agreementRef?: string | null;
  receiptRef?: string | null;
  isNewAgreement?: boolean;
  welcomeEmailSent?: boolean;
  referralRewardInfo?: {
    referrerName: string;
    referrerCode: string;
    newExpiresAt: string;
  } | null;
  error?: string;
  retryAfterSeconds?: number;
}> {
  try {
    const session = await getHqSession();
    if (!session || session.role !== "superadmin") {
      return { success: false, error: "Unauthorized." };
    }

    const parsed = verifyProvisionOtpSchema.safeParse(rawInput);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || "Invalid verification request.",
      };
    }

    const { verificationToken, otp, data } = parsed.data;

    let tokenPayload: ProvisionOtpTokenPayload;
    try {
      const verified = await jwtVerify(verificationToken, ADMIN_SECRET);
      tokenPayload = verified.payload as unknown as ProvisionOtpTokenPayload;
    } catch {
      return {
        success: false,
        error: "Verification session expired. Please resend a fresh OTP.",
      };
    }

    if (
      tokenPayload.purpose !== "provision_email_otp" ||
      tokenPayload.adminId !== session.adminId
    ) {
      return { success: false, error: "Invalid verification session." };
    }

    const cleanEmail = data.ownerEmail.toLowerCase().trim();
    if (tokenPayload.ownerEmail !== cleanEmail) {
      return {
        success: false,
        error: "Email address does not match the verification code recipient.",
      };
    }

    const rateKey = `${session.adminId}:${cleanEmail}`;
    const rateCheck = await checkProvisionOtpRateLimitAsync(rateKey);
    if (!rateCheck.allowed) {
      const mins = Math.ceil(rateCheck.retryAfterSeconds / 60);
      return {
        success: false,
        error: `Too many invalid OTP attempts. Locked for ${mins} minute(s).`,
        retryAfterSeconds: rateCheck.retryAfterSeconds,
      };
    }

    const submittedHash = buildProvisionPayloadHash(data);
    const expectedBuf = Buffer.from(tokenPayload.payloadHash, "utf8");
    const submittedBuf = Buffer.from(submittedHash, "utf8");
    if (
      expectedBuf.length !== submittedBuf.length ||
      !crypto.timingSafeEqual(expectedBuf, submittedBuf)
    ) {
      return {
        success: false,
        error: "Salon details changed after OTP was sent. Please go back and request a new OTP.",
      };
    }

    const isOtpValid = await bcrypt.compare(otp, tokenPayload.otpHash);
    if (!isOtpValid) {
      const fail = await recordFailedProvisionOtpAsync(rateKey);
      if (!fail.allowed) {
        const mins = Math.ceil(fail.retryAfterSeconds / 60);
        return {
          success: false,
          error: `Incorrect OTP. Maximum attempts reached; locked for ${mins} minute(s).`,
          retryAfterSeconds: fail.retryAfterSeconds,
        };
      }
      return {
        success: false,
        error: `Incorrect 6-digit verification code. (${fail.remainingAttempts} attempt(s) remaining)`,
      };
    }

    await connectToDatabase();

    const existingEmail = await User.findOne({ ownerEmail: cleanEmail });
    if (existingEmail) {
      return {
        success: false,
        error: "Owner email is already registered to another salon.",
      };
    }

    // Auto-generate slug: sanitize name + random 6-char hex
    const baseSlug = data.name
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    const slug = `${baseSlug || "salon"}-${crypto.randomBytes(3).toString("hex")}`;

    // Sequential tenant code
    const tenantCode = await Counter.getNextTenantCode();

    // Calculate plan expiry
    let planExpiresAt: Date | null = null;
    if (data.expiresAt) {
      const d = new Date(data.expiresAt);
      d.setHours(23, 59, 59, 999);
      planExpiresAt = d;
    } else if (data.trialDays && data.trialDays > 0) {
      const d = new Date();
      d.setDate(d.getDate() + data.trialDays);
      d.setHours(23, 59, 59, 999);
      planExpiresAt = d;
    }

    // Hash passwords & PINs
    const rawPassword = data.password?.trim() || "password123";
    const rawOwnerPin = data.ownerPin?.trim() || "888888";
    const rawStaffPin = data.staffPin?.trim() || "567890";

    const passwordHash = await bcrypt.hash(rawPassword, 10);
    const ownerPinHash = await bcrypt.hash(rawOwnerPin, 10);
    const staffPinHash = await bcrypt.hash(rawStaffPin, 10);

    await ensureCatalogSeeded();
    const resolvedProvisionModules = data.enabledModules
      ? resolveTenantModules({ enabledModules: data.enabledModules })
      : { shop: true, academy: false };
    const requestedPlanKey = data.planKey?.trim().toLowerCase();
    const [matchedPlanDoc, selectedFeatureDocs] = await Promise.all([
      requestedPlanKey
        ? PlanCatalog.findOne({ key: requestedPlanKey }).select("key bundledFeatures").lean()
        : data.planType === "active"
          ? PlanCatalog.findOne({ key: { $in: ["yearly", "active"] } })
              .select("key bundledFeatures")
              .sort({ key: -1 })
              .lean()
          : Promise.resolve(null),
      data.selectedAddonKeys && data.selectedAddonKeys.length > 0
        ? FeatureCatalog.find({ key: { $in: data.selectedAddonKeys } })
            .select("key name defaultAddonPriceInr supportedModules")
            .lean()
        : Promise.resolve([]),
    ]);
    const resolvedPlanKey = matchedPlanDoc?.key || data.planType;
    const bundledFeatureSet = new Set(matchedPlanDoc?.bundledFeatures || []);
    const excludedFeatureSet = new Set(data.excludedAddonKeys || []);

    const initialFeatures = new Map<string, ITenantFeatureEntitlement>();
    for (const feat of selectedFeatureDocs) {
      if (excludedFeatureSet.has(feat.key)) continue;
      if (!isFeatureCompatibleWithModules(feat, resolvedProvisionModules)) {
        if (!bundledFeatureSet.has(feat.key)) {
          return {
            success: false,
            error: `${feat.name} is only available for ${formatFeatureCompatibilityLabel(feat)} accounts.`,
          };
        }
        continue;
      }
      const isBundled = bundledFeatureSet.has(feat.key);
      initialFeatures.set(feat.key, {
        enabled: true,
        source: isBundled ? "plan" : feat.defaultAddonPriceInr > 0 ? "addon" : "promo",
        priceOverrideInr: isBundled ? 0 : feat.defaultAddonPriceInr ?? 0,
        expiresAt: planExpiresAt,
        note: isBundled ? "Bundled in plan at provisioning" : "Included at store provisioning",
        updatedBy: session.email,
        updatedAt: new Date(),
      });
    }
    for (const excludedKey of excludedFeatureSet) {
      if (bundledFeatureSet.has(excludedKey)) {
        initialFeatures.set(excludedKey, {
          enabled: false,
          source: "manual",
          priceOverrideInr: null,
          expiresAt: null,
          note: "Excluded at store provisioning",
          updatedBy: session.email,
          updatedAt: new Date(),
        });
      }
    }

    const normalizedGstin = data.gstin?.trim().toUpperCase() || null;
    const derivedStateCode = extractGstStateCode(normalizedGstin) || null;

    const referralCheck = await validateReferralCandidate(
      data.referredByTenantId,
      data.phone,
    );
    if (!referralCheck.ok) {
      return {
        success: false,
        error: referralCheck.error,
      };
    }
    const referrerTenant = referralCheck.referrer;

    const tenant: any = await Tenant.create({
      name: data.name.trim(),
      slug,
      tenantCode,
      phone: data.phone?.trim()
        ? formatPhoneNumber(data.phone) || data.phone.trim()
        : null,
      address: data.address?.trim() || null,
      gstin: normalizedGstin,
      stateCode: derivedStateCode,
      googleReviewUrl: data.googleReviewUrl?.trim() || null,
      referredByTenantId: referrerTenant ? referrerTenant._id : null,
      status: data.planType === "trial" ? "trial" : "active",
      planType: data.planType,
      planKey: resolvedPlanKey,
      planExpiresAt,
      features: initialFeatures,
      ownerPinHash,
      staffPinHash,
      settings: {
        allowBackorders: true,
        lowStockNotification: true,
        currency: data.currency?.trim() || "INR",
      },
      enabledModules: resolvedProvisionModules,
    });

    try {
      await User.create({
        tenantId: tenant._id,
        ownerEmail: cleanEmail,
        passwordHash,
        ownerPinHash,
        staffPinHash,
      });
    } catch (userErr) {
      // Clean up orphan tenant if user creation fails
      await Tenant.deleteOne({ _id: tenant._id }).catch(() => {});
      throw userErr;
    }

    await resetProvisionOtpRateLimitAsync(rateKey);
    await resetEmailLoginRateLimitAsync(cleanEmail);

    const periodStart = new Date();
    const computedDurationDays = planExpiresAt
      ? Math.max(
          1,
          Math.ceil(
            (planExpiresAt.getTime() - periodStart.getTime()) /
              (1000 * 60 * 60 * 24),
          ),
        )
      : data.trialDays ?? null;

    const addonSummaryNote =
      selectedFeatureDocs.length > 0
        ? `Add-ons: ${selectedFeatureDocs.map((f) => f.name).join(", ")}`
        : null;
    const combinedProvisionNote = [data.paymentNote?.trim(), addonSummaryNote]
      .filter(Boolean)
      .join(" | ");

    const recordedProvisionAmount =
      data.planType === "trial"
        ? null
        : typeof data.amountPaid === "number"
          ? data.amountPaid
          : matchedPlanDoc?.defaultPriceInr ?? 0;

    const provisionAddonSnapshot = selectedFeatureDocs
      .filter((f) => !excludedFeatureSet.has(f.key))
      .map((f) => f.key);

    const provisionDocRefs = await allocatePaidEventDocRefs({
      tenantId: tenant._id,
      existingMasterRef: tenant.masterAgreementRef,
      existingEffectiveDate: tenant.masterAgreementEffectiveDate,
      action: "provisioned",
      planType: data.planType,
      amountPaid: recordedProvisionAmount,
    });

    const createdProvisionEvent = await SubscriptionEvent.create({
      tenantId: tenant._id,
      action: "provisioned",
      planType: data.planType,
      planKey: tenant.planKey || data.planType,
      previousPlanType: null,
      periodStart,
      periodEnd: planExpiresAt || null,
      durationDays: computedDurationDays,
      amountPaid: recordedProvisionAmount,
      paymentMode: data.planType === "trial" ? null : data.paymentMode || "upi",
      paymentNote: combinedProvisionNote || null,
      agreementRef: provisionDocRefs.agreementRef,
      receiptRef: provisionDocRefs.receiptRef,
      addonKeys: provisionAddonSnapshot,
      recordedBy: session.email,
    });

    await recordAdminAuditLog({
      adminId: session.adminId,
      adminEmail: session.email,
      action: "provision_salon",
      tenantId: tenant._id.toString(),
      tenantName: tenant.name,
      tenantCode,
      metadata: {
        planType: data.planType,
        planKey: tenant.planKey || data.planType,
        selectedAddonKeys: selectedFeatureDocs.map((f) => f.key),
        referredByTenantId: referrerTenant ? referrerTenant._id.toString() : null,
        expiresAt: planExpiresAt ? planExpiresAt.toISOString() : null,
      },
    });

    const referralRewardInfo = await grantReferralRewardIfEligible({
      referredTenantId: tenant._id,
      referredTenantName: tenant.name,
      referredTenantCode: tenantCode,
      referrerTenantId: referrerTenant ? referrerTenant._id : null,
      assignedPlanType: data.planType,
      adminId: session.adminId,
      adminEmail: session.email,
      periodStart,
    });

    let welcomeEmailSent = false;
    try {
      const hdrs = await headers();
      const createdModules = resolveTenantModules(tenant);
      const salonOrigin = resolveSalonOriginFromHost(
        hdrs.get("host"),
        hdrs.get("x-forwarded-proto"),
        !createdModules.shop && createdModules.academy ? "academy" : "shop",
      );
      const welcomeRes = await sendWelcomeEmail({
        to: cleanEmail,
        salonName: tenant.name,
        loginUrl: `${salonOrigin}/login`,
        tempPassword: rawPassword,
      });
      welcomeEmailSent = welcomeRes.success;
    } catch (welcomeErr) {
      console.error("[verifyProvisionOtpAndCreateAction] Welcome email failed (non-fatal):", welcomeErr);
    }

    revalidatePath("/hq/salons");
    revalidatePath("/hq/subscriptions");
    revalidatePath("/hq");
    return {
      success: true,
      tenantId: tenant._id.toString(),
      tenantSlug: tenant.slug,
      salonName: tenant.name,
      tenantCode,
      eventId: createdProvisionEvent._id.toString(),
      agreementRef: provisionDocRefs.agreementRef,
      receiptRef: provisionDocRefs.receiptRef,
      isNewAgreement: provisionDocRefs.isNewAgreement,
      welcomeEmailSent,
      referralRewardInfo,
    };
  } catch (err: unknown) {
    console.error("Verify & Provision Tenant Error:", err);
    const mongoErr = err as { code?: number; message?: string };
    if (mongoErr?.code === 11000) {
      return {
        success: false,
        error: "A salon record conflict occurred (duplicate code/slug). Please retry verification.",
      };
    }
    return {
      success: false,
      error: "Failed to provision salon. Please try again.",
    };
  }
}

// ─── Tenant Management ───────────────────────────────────────────────────────

export interface GetSalonsFilterParams {
  search?: string;
  status?: "all" | "active" | "trial" | "suspended" | "near_expiry" | "expired_30d";
  sort?: "newest" | "oldest" | "expiring" | "name";
}

export async function getSalonsAction(params?: GetSalonsFilterParams) {
  try {
    const session = await getHqSession();
    if (!session) return { success: false, error: "Unauthorized." };

    await connectToDatabase();
    await ensureCatalogSeeded();
    const salonSelect =
      "name slug tenantCode phone address gstin googleReviewUrl status suspendedReason planType planKey planExpiresAt pendingPlan settings.currency enabledModules features createdAt updatedAt";
    const [rawSalons, plansCatalog, featuresCatalog] = await Promise.all([
      Tenant.find().select(salonSelect).sort({ createdAt: -1 }).lean(),
      PlanCatalog.find().sort({ sortOrder: 1 }).lean(),
      FeatureCatalog.find().sort({ sortOrder: 1 }).lean(),
    ]);
    const salons = await syncDueTenantsList(rawSalons, salonSelect);
    const tenantIds = salons.map((s) => s._id);
    const users = await User.find(
      { tenantId: { $in: tenantIds } },
      "tenantId ownerEmail lastRoleLoginAt",
    ).lean();
    const userMap = new Map(users.map((u) => [u.tenantId.toString(), u]));
    const planMap = new Map(plansCatalog.map((p) => [p.key, p]));

    let formattedSalons = salons.map((salon) => {
      const userDoc = userMap.get(salon._id.toString());
      const effectivePlanKey = resolveEffectivePlanKey({
        planType: salon.planType,
        planKey: salon.planKey,
        availablePlanKeys: Array.from(planMap.keys()),
      });
      const planDoc = planMap.get(effectivePlanKey);
      const resolved = resolveTenantFeatures({
        tenant: salon,
        catalogFeatures: featuresCatalog,
        planBundledKeys: planDoc?.bundledFeatures ?? [],
      });
      const enabledAddonKeys = Object.values(resolved)
        .filter((f) => f.enabled && (f.source === "addon" || f.source === "promo" || f.source === "manual"))
        .map((f) => f.key);

      return {
        _id: salon._id.toString(),
        name: salon.name,
        slug: salon.slug,
        tenantCode: salon.tenantCode || "",
        phone: salon.phone || "",
        address: salon.address || "",
        gstin: salon.gstin || "",
        hasGstin: Boolean(salon.gstin),
        googleReviewUrl: salon.googleReviewUrl || "",
        ownerEmail: userDoc?.ownerEmail || "",
        lastRoleLoginAt: userDoc?.lastRoleLoginAt
          ? new Date(userDoc.lastRoleLoginAt).toISOString()
          : null,
        status: resolveEffectiveTenantStatus(salon.status, salon.planType),
        suspendedReason: salon.suspendedReason || null,
        planType: salon.planType || "trial",
        planKey: effectivePlanKey,
        planName: formatPlanLabelForDisplay(effectivePlanKey, salon.planType || "trial", planMap),
        planExpiresAt: salon.planExpiresAt ? salon.planExpiresAt.toISOString() : null,
        pendingPlan: serializePendingPlan(salon.pendingPlan, planMap),
        expiredDays: getExpiredDaysCount(salon.planExpiresAt, salon.planType),
        isEligibleForHardDelete: isSalonEligibleForHardDelete({
          status: salon.status,
          planType: salon.planType,
          planExpiresAt: salon.planExpiresAt,
        }),
        currency: salon.settings?.currency || "INR",
        enabledModules: resolveTenantModules(salon),
        activeAddonsCount: enabledAddonKeys.length,
        enabledAddonKeys,
        allEnabledFeatureKeys: Object.values(resolved)
          .filter((f) => f.enabled)
          .map((f) => f.key),
        createdAt: salon.createdAt ? salon.createdAt.toISOString() : "",
        updatedAt: salon.updatedAt ? salon.updatedAt.toISOString() : "",
      };
    });

    if (params?.search?.trim()) {
      const q = params.search.trim().toLowerCase();
      formattedSalons = formattedSalons.filter(
        (s) =>
          s.name.toLowerCase().includes(q) ||
          s.tenantCode.toLowerCase().includes(q) ||
          s.ownerEmail.toLowerCase().includes(q) ||
          s.phone.toLowerCase().includes(q) ||
          s.gstin.toLowerCase().includes(q),
      );
    }

    if (params?.status && params.status !== "all") {
      if (params.status === "near_expiry") {
        const now = Date.now();
        const tenDaysFromNow = now + 10 * 24 * 60 * 60 * 1000;
        formattedSalons = formattedSalons.filter((s) => {
          if (!s.planExpiresAt) return false;
          const expMs = new Date(s.planExpiresAt).getTime();
          return expMs > now && expMs <= tenDaysFromNow;
        });
      } else if (params.status === "expired_30d") {
        formattedSalons = formattedSalons.filter((s) => s.isEligibleForHardDelete);
      } else {
        formattedSalons = formattedSalons.filter((s) => s.status === params.status);
      }
    }

    if (params?.sort === "oldest") {
      formattedSalons.sort(
        (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
      );
    } else if (params?.sort === "name") {
      formattedSalons.sort((a, b) => a.name.localeCompare(b.name));
    } else if (params?.sort === "expiring") {
      formattedSalons.sort((a, b) => {
        const aTime = a.planExpiresAt ? new Date(a.planExpiresAt).getTime() : Number.MAX_SAFE_INTEGER;
        const bTime = b.planExpiresAt ? new Date(b.planExpiresAt).getTime() : Number.MAX_SAFE_INTEGER;
        return aTime - bTime;
      });
    }

    return {
      success: true,
      salons: formattedSalons,
      plansCatalog: plansCatalog.map((p) => ({
        key: p.key,
        name: p.name,
        description: p.description || "",
        tenantPlanType: p.tenantPlanType,
        durationDays: p.durationDays,
        defaultPriceInr: p.defaultPriceInr,
        bundledFeatures: p.bundledFeatures || [],
        enabledModules: resolveTenantModules({ enabledModules: p.enabledModules }),
        isActive: p.isActive,
      })),
      featuresCatalog: featuresCatalog.map((f) => ({
        key: f.key,
        name: f.name,
        description: f.description,
        category: f.category,
        accessType: f.accessType,
        defaultAddonPriceInr: f.defaultAddonPriceInr,
        billingCycle: f.billingCycle,
        rolloutStage: f.rolloutStage,
        supportedModules: resolveFeatureSupportedModules(f),
      })),
    };
  } catch (err) {
    console.error("Failed to fetch salons:", err);
    return { success: false, error: "Failed to fetch salons." };
  }
}

export async function getSalonDetailsAction(tenantId: string) {
  try {
    const session = await getHqSession();
    if (!session) return { success: false, error: "Unauthorized." };

    await connectToDatabase();
    await ensureCatalogSeeded();
    const [initialTenant, plansCatalog, trialPoolQuota] = await Promise.all([
      findTenantByIdentifier(
        tenantId,
        "+whatsappConfig.encryptedAccessToken +telegramBot.apiSlots",
      ),
      PlanCatalog.find().select("key name bundledFeatures").lean(),
      getAutoTrialPoolQuotaContext(),
    ]);
    if (!initialTenant) return { success: false, error: "Salon not found." };
    let tenant = initialTenant;
    if (isPendingPlanDue(tenant.pendingPlan, Date.now())) {
      await syncDuePendingPlansForIds([tenant._id], Date.now());
      const refreshed = await Tenant.findById(tenant._id)
        .select("+whatsappConfig.encryptedAccessToken +telegramBot.apiSlots")
        .lean();
      if (refreshed) tenant = refreshed;
    }

    const planMap = new Map(plansCatalog.map((p) => [p.key, p]));
    const effectivePlanKey = resolveEffectivePlanKey({
      planType: tenant.planType,
      planKey: tenant.planKey,
      availablePlanKeys: Array.from(planMap.keys()),
    });
    const planDoc = planMap.get(effectivePlanKey) || null;

    // Strict zero-PII boundary: read only tenant/subscription metadata & aggregate counts
    const [
      user,
      ordersCount,
      productsCount,
      servicesCount,
      coursesCount,
      batchesCount,
      studentsCount,
      subscriptionEvents,
      auditLogs,
      featuresCatalog,
      referredBySalon,
      referredSalons,
    ] = await Promise.all([
      User.findOne(
        { tenantId: tenant._id },
        "ownerEmail lastRoleLoginAt passwordChangedAt createdAt",
      ).lean(),
      Order.countDocuments({ tenantId: tenant._id }),
      Product.countDocuments({ tenantId: tenant._id }),
      Service.countDocuments({ tenantId: tenant._id }),
      AcademyCourse.countDocuments({ tenantId: tenant._id }),
      AcademyBatch.countDocuments({ tenantId: tenant._id }),
      AcademyStudent.countDocuments({ tenantId: tenant._id }),
      SubscriptionEvent.find({ tenantId: tenant._id })
        .sort({ createdAt: -1 })
        .limit(50)
        .lean(),
      AdminAuditLog.find({ tenantId: tenant._id })
        .sort({ createdAt: -1 })
        .limit(30)
        .lean(),
      FeatureCatalog.find().sort({ sortOrder: 1 }).lean(),
      tenant.referredByTenantId
        ? Tenant.findById(tenant.referredByTenantId)
            .select("name tenantCode")
            .lean()
        : Promise.resolve(null),
      Tenant.find({ referredByTenantId: tenant._id })
        .select("name tenantCode planKey status createdAt")
        .sort({ createdAt: -1 })
        .lean(),
    ]);

    const resolvedFeatures = resolveTenantFeatures({
      tenant,
      catalogFeatures: featuresCatalog,
      planBundledKeys: planDoc?.bundledFeatures ?? [],
    });

    return {
      success: true,
      details: {
        salon: {
          _id: tenant._id.toString(),
          name: tenant.name,
          slug: tenant.slug,
          tenantCode: tenant.tenantCode || "",
          phone: tenant.phone || "",
          address: tenant.address || "",
          gstin: tenant.gstin || "",
          hasGstin: Boolean(tenant.gstin),
          googleReviewUrl: tenant.googleReviewUrl || "",
          status: resolveEffectiveTenantStatus(tenant.status, tenant.planType),
          suspendedReason: tenant.suspendedReason || null,
          planType: tenant.planType || "trial",
          planKey: effectivePlanKey,
          planName: formatPlanLabelForDisplay(effectivePlanKey, tenant.planType || "trial", planMap),
          planExpiresAt: tenant.planExpiresAt
            ? new Date(tenant.planExpiresAt).toISOString()
            : null,
          pendingPlan: serializePendingPlan(tenant.pendingPlan, planMap),
          masterAgreementRef: tenant.masterAgreementRef || null,
          masterAgreementEffectiveDate: tenant.masterAgreementEffectiveDate
            ? new Date(tenant.masterAgreementEffectiveDate).toISOString()
            : null,
          expiredDays: getExpiredDaysCount(tenant.planExpiresAt, tenant.planType),
          isEligibleForHardDelete: isSalonEligibleForHardDelete({
            status: tenant.status,
            planType: tenant.planType,
            planExpiresAt: tenant.planExpiresAt,
          }),
          currency: tenant.settings?.currency || "INR",
          enabledModules: resolveTenantModules(tenant),
          createdAt: tenant.createdAt ? new Date(tenant.createdAt).toISOString() : "",
          ownerEmail: user?.ownerEmail || "",
          lastRoleLoginAt: user?.lastRoleLoginAt
            ? new Date(user.lastRoleLoginAt).toISOString()
            : null,
          passwordChangedAt: user?.passwordChangedAt
            ? new Date(user.passwordChangedAt).toISOString()
            : null,
          whatsappConfig: {
            enabled: Boolean(tenant.whatsappConfig?.enabled),
            wabaId: tenant.whatsappConfig?.wabaId || "",
            phoneNumberId: tenant.whatsappConfig?.phoneNumberId || "",
            displayPhoneNumber: tenant.whatsappConfig?.displayPhoneNumber || "",
            textTemplateName:
              tenant.whatsappConfig?.textTemplateName || "salon_offer_text",
            imageTemplateName:
              tenant.whatsappConfig?.imageTemplateName || "salon_offer_image",
            festivalTextTemplateName:
              tenant.whatsappConfig?.festivalTextTemplateName ||
              "salon_festival_greeting",
            festivalImageTemplateName:
              tenant.whatsappConfig?.festivalImageTemplateName ||
              "salon_festival_poster",
            academyRescheduleTemplateName:
              tenant.whatsappConfig?.academyRescheduleTemplateName ||
              "academy_batch_reschedule",
            academyHolidayTemplateName:
              tenant.whatsappConfig?.academyHolidayTemplateName ||
              "academy_holiday_notice",
            templateLanguage: tenant.whatsappConfig?.templateLanguage || "en",
            hasToken: Boolean(tenant.whatsappConfig?.encryptedAccessToken),
            connectedAt: tenant.whatsappConfig?.connectedAt
              ? new Date(tenant.whatsappConfig.connectedAt).toISOString()
              : null,
          },
          telegramAiConfig: {
            linked: Boolean(tenant.telegramBot?.chatId),
            username: tenant.telegramBot?.username || null,
            linkedAt: tenant.telegramBot?.linkedAt
              ? new Date(tenant.telegramBot.linkedAt).toISOString()
              : null,
            aiMode:
              tenant.telegramBot?.aiMode === "client_byok"
                ? ("client_byok" as const)
                : ("trial_pool" as const),
            aiDailyLimit: tenant.telegramBot?.aiDailyLimit ?? null,
            autoTrialDailyCap: trialPoolQuota.autoDailyCap,
            activeTrialBotPoolCount: trialPoolQuota.activeTrialBotPoolCount,
            apiSlots: (tenant.telegramBot?.apiSlots || []).map((s) => ({
              slotId: s.slotId,
              provider: s.provider,
              label: s.label || "",
              model: s.model || "",
              keyPreview: s.keyPreview || "",
              hasKey: Boolean(s.apiKeyEncrypted),
              lastStatus: s.lastStatus || "untested",
              lastError: s.lastError || "",
              lastCheckedAt: s.lastCheckedAt
                ? new Date(s.lastCheckedAt).toISOString()
                : null,
            })),
          },
          referralRewardCount: tenant.referralRewardCount || 0,
          referredBySalon: referredBySalon
            ? {
                _id: referredBySalon._id.toString(),
                name: referredBySalon.name,
                tenantCode: referredBySalon.tenantCode || "",
              }
            : null,
          referredSalons: referredSalons.map((r) => ({
            _id: r._id.toString(),
            name: r.name,
            tenantCode: r.tenantCode || "",
            planKey: r.planKey || "trial",
            status: r.status,
            createdAt: r.createdAt ? new Date(r.createdAt).toISOString() : "",
          })),
        },
        usageCounts: {
          ordersCount,
          productsCount,
          servicesCount,
          coursesCount,
          batchesCount,
          studentsCount,
        },
        featuresCatalog: featuresCatalog.map((f) => ({
          key: f.key,
          name: f.name,
          description: f.description,
          category: f.category,
          accessType: f.accessType,
          defaultAddonPriceInr: f.defaultAddonPriceInr,
          billingCycle: f.billingCycle,
          rolloutStage: f.rolloutStage,
          supportedModules: resolveFeatureSupportedModules(f),
        })),
        resolvedFeatures,
        subscriptionEvents: subscriptionEvents.map((ev) => ({
          _id: ev._id.toString(),
          action: ev.action,
          planType: ev.planType,
          planKey: ev.planKey || null,
          previousPlanType: ev.previousPlanType || null,
          featureKey: ev.featureKey || null,
          relatedEventId: ev.relatedEventId ? ev.relatedEventId.toString() : null,
          refundedAmountInr: ev.refundedAmountInr ?? 0,
          periodStart: ev.periodStart ? new Date(ev.periodStart).toISOString() : "",
          periodEnd: ev.periodEnd ? new Date(ev.periodEnd).toISOString() : null,
          durationDays: ev.durationDays ?? null,
          amountPaid: ev.amountPaid ?? null,
          paymentMode: ev.paymentMode || null,
          paymentNote: ev.paymentNote || null,
          agreementRef: ev.agreementRef || null,
          receiptRef: ev.receiptRef || null,
          addonKeys: ev.addonKeys || [],
          recordedBy: ev.recordedBy,
          createdAt: ev.createdAt ? new Date(ev.createdAt).toISOString() : "",
        })),
        auditLogs: auditLogs.map((log) => ({
          _id: log._id.toString(),
          adminEmail: log.adminEmail,
          action: log.action,
          reason: log.reason || null,
          detailSummary: formatAdminAuditSummary({
            action: log.action,
            reason: log.reason,
            metadata: log.metadata as Record<string, unknown> | null,
          }),
          ipAddress: log.ipAddress || null,
          createdAt: log.createdAt ? new Date(log.createdAt).toISOString() : "",
        })),
      },
    };
  } catch (err) {
    console.error("[getSalonDetailsAction] Error:", err);
    return { success: false, error: "Failed to load salon details." };
  }
}

export async function getHqDashboardDataAction() {
  try {
    const session = await getHqSession();
    if (!session) return { success: false, error: "Unauthorized." };

    await connectToDatabase();
    await ensureCatalogSeeded();

    const now = new Date();
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const startOfLastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const sixMonthsAgo = new Date(now.getFullYear(), now.getMonth() - 5, 1);

    const dashTenantSelect =
      "name slug tenantCode address gstin status suspendedReason planType planKey planExpiresAt pendingPlan enabledModules createdAt features";
    const [
      rawTenants,
      allUsers,
      plansCatalog,
      featuresCatalog,
      recentSubscriptionEvents,
      recentBillingEvents6m,
    ] = await Promise.all([
      Tenant.find().select(dashTenantSelect).sort({ createdAt: -1 }).lean(),
      User.find({}, "tenantId ownerEmail").lean(),
      PlanCatalog.find().sort({ sortOrder: 1 }).lean(),
      FeatureCatalog.find().sort({ sortOrder: 1 }).lean(),
      SubscriptionEvent.find()
        .populate("tenantId", "name slug tenantCode")
        .sort({ createdAt: -1 })
        .limit(8)
        .lean(),
      SubscriptionEvent.find({
        createdAt: { $gte: sixMonthsAgo },
        amountPaid: { $gt: 0 },
      })
        .select("action amountPaid createdAt")
        .lean(),
    ]);
    const allTenants = await syncDueTenantsList(rawTenants, dashTenantSelect);

    const userEmailMap = new Map(allUsers.map((u) => [u.tenantId.toString(), u.ownerEmail]));

    let activeSalons = 0;
    let trialSalons = 0;
    let suspendedSalons = 0;
    let expiredSuspendedCount = 0;
    let nearExpiryCount = 0;
    let activePaidAddonsCount = 0;
    const workspaceMixCounts = { shop: 0, academy: 0, both: 0 };

    const tierCountMap = new Map<string, number>();
    const salonsForQuickSelect: Array<{
      _id: string;
      slug: string;
      name: string;
      tenantCode: string;
      address?: string;
      gstin?: string;
      planType: "trial" | "active";
      planKey: string;
      planExpiresAt: string | null;
      pendingPlan?: {
        planType: "trial" | "active";
        planKey: string;
        planName: string;
        startsAt: string;
        expiresAt: string;
      } | null;
      status: "trial" | "active" | "suspended";
      enabledModules: { shop: boolean; academy: boolean };
      enabledAddonKeys: string[];
      allEnabledFeatureKeys?: string[];
    }> = [];

    const renewalsQueue: Array<{
      _id: string;
      slug: string;
      name: string;
      tenantCode: string;
      ownerEmail: string;
      status: string;
      suspendedReason: string | null;
      planType: string;
      planKey: string;
      planName: string;
      planExpiresAt: string | null;
      daysLeft: number | null;
      enabledModules: { shop: boolean; academy: boolean };
      enabledAddonKeys: string[];
    }> = [];

    const planMap = new Map(plansCatalog.map((p) => [p.key, p]));
    const planKeySet = new Set(planMap.keys());
    for (const s of allTenants) {
      const effStatus = resolveEffectiveTenantStatus(s.status, s.planType);
      if (effStatus === "active") activeSalons++;
      else if (effStatus === "trial") trialSalons++;
      else if (effStatus === "suspended") {
        suspendedSalons++;
        if (s.suspendedReason === "plan_expired") expiredSuspendedCount++;
      }

      const mods = resolveTenantModules(s);
      if (mods.shop && mods.academy) workspaceMixCounts.both++;
      else if (mods.academy) workspaceMixCounts.academy++;
      else workspaceMixCounts.shop++;

      const effectiveKey = resolveEffectivePlanKey({
        planType: s.planType,
        planKey: s.planKey,
        availablePlanKeys: planKeySet,
      });
      tierCountMap.set(effectiveKey, (tierCountMap.get(effectiveKey) || 0) + 1);

      const resolved = resolveTenantFeatures({
        tenant: s,
        catalogFeatures: featuresCatalog,
        planBundledKeys: planMap.get(effectiveKey)?.bundledFeatures ?? [],
      });
      const quickSelectAddonKeys = Object.values(resolved)
        .filter((f) => f.enabled && (f.source === "addon" || f.source === "promo" || f.source === "manual"))
        .map((f) => f.key);

      salonsForQuickSelect.push({
        _id: s._id.toString(),
        slug: s.slug || "",
        name: s.name,
        tenantCode: s.tenantCode || "",
        address: s.address || "",
        gstin: s.gstin || "",
        planType: (s.planType || "trial") as "trial" | "active",
        planKey: effectiveKey,
        planExpiresAt: s.planExpiresAt ? new Date(s.planExpiresAt).toISOString() : null,
        pendingPlan: serializePendingPlan(s.pendingPlan, planMap),
        status: effStatus,
        enabledModules: resolveTenantModules(s),
        enabledAddonKeys: quickSelectAddonKeys,
        allEnabledFeatureKeys: Object.values(resolved)
          .filter((f) => f.enabled)
          .map((f) => f.key),
      });

      const enabledAddonKeys: string[] = [];
      if (s.features) {
        const entries =
          s.features instanceof Map
            ? Array.from(s.features.entries())
            : Object.entries(s.features);
        for (const [k, v] of entries) {
          if (isEntitlementActive(v, now.getTime())) {
            enabledAddonKeys.push(k);
            if (v.source === "addon") activePaidAddonsCount++;
          }
        }
      }

      const expDate = s.planExpiresAt ? new Date(s.planExpiresAt) : null;
      const daysLeft = expDate ? getCalendarDaysRemaining(expDate, now) : null;

      const isNearExpiry =
        s.status !== "suspended" &&
        !s.pendingPlan?.startsAt &&
        expDate !== null &&
        daysLeft !== null &&
        daysLeft <= 10;
      if (isNearExpiry && expDate && expDate.getTime() > now.getTime()) {
        nearExpiryCount++;
      }

      const isExpiredSuspended =
        s.status === "suspended" && s.suspendedReason === "plan_expired";

      if (isNearExpiry || isExpiredSuspended) {
        renewalsQueue.push({
          _id: s._id.toString(),
          slug: s.slug || "",
          name: s.name,
          tenantCode: s.tenantCode || "",
          ownerEmail: userEmailMap.get(s._id.toString()) || "",
          status: effStatus,
          suspendedReason: s.suspendedReason || null,
          planType: s.planType,
          planKey: effectiveKey,
          planName: formatPlanLabelForDisplay(effectiveKey, s.planType, planMap),
          planExpiresAt: expDate ? expDate.toISOString() : null,
          daysLeft,
          enabledModules: mods,
          enabledAddonKeys,
        });
      }
    }

    renewalsQueue.sort((a, b) => {
      const aTime = a.planExpiresAt ? new Date(a.planExpiresAt).getTime() : 0;
      const bTime = b.planExpiresAt ? new Date(b.planExpiresAt).getTime() : 0;
      return aTime - bTime;
    });

    // Monthly net collections & refunds for last 6 months
    const monthBuckets = new Map<
      string,
      {
        monthKey: string;
        label: string;
        baseInr: number;
        addonInr: number;
        refundInr: number;
        totalInr: number;
        count: number;
      }
    >();
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const monthKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
      const label = d.toLocaleDateString("en-IN", { month: "short" });
      monthBuckets.set(monthKey, {
        monthKey,
        label,
        baseInr: 0,
        addonInr: 0,
        refundInr: 0,
        totalInr: 0,
        count: 0,
      });
    }

    let collectedThisMonthInr = 0;
    let collectedLastMonthInr = 0;
    let refundedThisMonthInr = 0;

    for (const ev of recentBillingEvents6m) {
      const signedAmt = getSignedEventRevenueInr(ev);
      if (!signedAmt) continue;
      const created = new Date(ev.createdAt);

      if (created >= startOfMonth) {
        collectedThisMonthInr += signedAmt;
        if (ev.action === "refunded") refundedThisMonthInr += Math.abs(signedAmt);
      } else if (created >= startOfLastMonth && created < startOfMonth) {
        collectedLastMonthInr += signedAmt;
      }

      const key = `${created.getFullYear()}-${String(created.getMonth() + 1).padStart(2, "0")}`;
      const bucket = monthBuckets.get(key);
      if (bucket) {
        if (ev.action === "refunded") {
          bucket.refundInr += Math.abs(signedAmt);
        } else if (ev.action === "addon_enabled") {
          bucket.addonInr += signedAmt;
        } else {
          bucket.baseInr += signedAmt;
        }
        bucket.totalInr += signedAmt;
        bucket.count++;
      }
    }

    const palette = ["#B83A5D", "#107B53", "#B86A28", "#7A666E", "#1E1217"];
    const seenTierKeys = new Set<string>();
    const planMixChart: Array<{ name: string; value: number; fill: string }> = [];

    plansCatalog.forEach((p, idx) => {
      seenTierKeys.add(p.key);
      planMixChart.push({
        name: p.name,
        value: tierCountMap.get(p.key) || 0,
        fill: palette[idx % palette.length],
      });
    });

    for (const [k, count] of tierCountMap.entries()) {
      if (!seenTierKeys.has(k) && count > 0) {
        planMixChart.push({
          name: k === "active" ? "Paid Plan" : k,
          value: count,
          fill: palette[planMixChart.length % palette.length],
        });
      }
    }

    return {
      success: true,
      kpis: {
        totalSalons: allTenants.length,
        activeSalons,
        trialSalons,
        suspendedSalons,
        expiredSuspendedCount,
        nearExpiryCount,
        collectedThisMonthInr,
        collectedLastMonthInr,
        refundedThisMonthInr,
        activePaidAddonsCount,
      },
      renewalsQueue: renewalsQueue.slice(0, 12),
      monthlyCollectionsChart: Array.from(monthBuckets.values()),
      planMixChart,
      workspaceMixCounts,
      recentSubscriptionEvents: recentSubscriptionEvents.map((ev) => {
        const tenantObj = ev.tenantId as unknown as
          | {
              _id?: { toString(): string };
              name?: string;
              slug?: string;
              tenantCode?: string;
            }
          | null;
        return {
          _id: ev._id.toString(),
          tenantId: tenantObj?._id?.toString() || "",
          tenantSlug: tenantObj?.slug || "",
          tenantName: tenantObj?.name || "Salon",
          tenantCode: tenantObj?.tenantCode || "",
          action: ev.action,
          planType: ev.planType,
          planKey: ev.planKey || null,
          featureKey: ev.featureKey || null,
          amountPaid: ev.amountPaid ?? null,
          paymentMode: ev.paymentMode || null,
          recordedBy: ev.recordedBy,
          createdAt: ev.createdAt ? new Date(ev.createdAt).toISOString() : "",
        };
      }),
      plansCatalog: plansCatalog.map((p) => ({
        key: p.key,
        name: p.name,
        description: p.description || "",
        tenantPlanType: p.tenantPlanType,
        durationDays: p.durationDays,
        defaultPriceInr: p.defaultPriceInr,
        bundledFeatures: p.bundledFeatures || [],
        enabledModules: resolveTenantModules({ enabledModules: p.enabledModules }),
        isActive: p.isActive,
      })),
      featuresCatalog: featuresCatalog.map((f) => ({
        key: f.key,
        name: f.name,
        description: f.description,
        category: f.category,
        accessType: f.accessType,
        defaultAddonPriceInr: f.defaultAddonPriceInr,
        billingCycle: f.billingCycle,
        rolloutStage: f.rolloutStage,
        supportedModules: resolveFeatureSupportedModules(f),
      })),
      salonsForQuickSelect,
    };
  } catch (err) {
    console.error("[getHqDashboardDataAction] Error:", err);
    return { success: false, error: "Failed to load HQ overview." };
  }
}

export async function updateTenantAction(
  tenantId: string,
  data: {
    name?: string;
    phone?: string;
    address?: string;
    gstin?: string;
    googleReviewUrl?: string;
    ownerEmail?: string;
    planType: PlanType;
    status: "active" | "suspended" | "trial";
    trialDays?: number;
    expiresAt?: string;
    amountPaid?: number | null;
    paymentMode?: "upi" | "bank_transfer" | "cash" | "card" | "complimentary" | null;
    paymentNote?: string | null;
    resetOwnerPin?: string;
    resetStaffPin?: string;
    resetPassword?: string;
    enabledModules?: { shop: boolean; academy: boolean };
  },
) {
  try {
    const session = await getHqSession();
    if (!session || session.role !== "superadmin") {
      return { success: false, error: "Unauthorized." };
    }

    const parsed = hqUpdateTenantSchema.safeParse({
      tenantId,
      ...data,
      durationDays: data.trialDays,
    });
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || "Invalid salon update details.",
      };
    }

    const validated = parsed.data;
    await connectToDatabase();

    const existingTenant = await Tenant.findById(tenantId).select("+ownerPinHash +staffPinHash");
    if (!existingTenant) {
      return { success: false, error: "Salon not found." };
    }

    if (validated.ownerEmail?.trim()) {
      const cleanNextEmail = validated.ownerEmail.trim().toLowerCase();
      const duplicateOwner = await User.findOne({
        ownerEmail: cleanNextEmail,
        tenantId: { $ne: tenantId },
      })
        .select("_id")
        .lean();
      if (duplicateOwner) {
        return {
          success: false,
          error: "Owner email is already registered to another salon.",
        };
      }
    }

    if (
      validated.resetOwnerPin &&
      validated.resetOwnerPin.trim().length === 6 &&
      !validated.resetStaffPin &&
      existingTenant.staffPinHash
    ) {
      const matchesStaffPin = await bcrypt.compare(
        validated.resetOwnerPin.trim(),
        existingTenant.staffPinHash,
      );
      if (matchesStaffPin) {
        return {
          success: false,
          error: "Owner PIN cannot be the same as the current Staff PIN.",
        };
      }
    }

    if (
      validated.resetStaffPin &&
      validated.resetStaffPin.trim().length === 6 &&
      !validated.resetOwnerPin &&
      existingTenant.ownerPinHash
    ) {
      const matchesOwnerPin = await bcrypt.compare(
        validated.resetStaffPin.trim(),
        existingTenant.ownerPinHash,
      );
      if (matchesOwnerPin) {
        return {
          success: false,
          error: "Staff PIN cannot be the same as the current Owner PIN.",
        };
      }
    }

    const previousPlanType = existingTenant.planType;
    const previousExpiresAt = existingTenant.planExpiresAt
      ? new Date(existingTenant.planExpiresAt).getTime()
      : null;

    let planExpiresAt: Date | null | undefined;
    if (validated.expiresAt) {
      const d = new Date(validated.expiresAt);
      d.setHours(23, 59, 59, 999);
      planExpiresAt = d;
    } else if (validated.durationDays && validated.durationDays > 0) {
      const d = new Date();
      d.setDate(d.getDate() + validated.durationDays);
      d.setHours(23, 59, 59, 999);
      planExpiresAt = d;
    }

    const existingMods = resolveTenantModules(existingTenant);
    const fallbackTrialKey =
      !existingMods.shop && existingMods.academy
        ? "trial_academy"
        : existingMods.shop && existingMods.academy
          ? "trial_salon_academy"
          : "trial";

    const setFields: Record<string, unknown> = {
      planType: validated.planType,
      planKey:
        existingTenant.planType === validated.planType && existingTenant.planKey
          ? existingTenant.planKey
          : validated.planType === "active"
            ? "active"
            : fallbackTrialKey,
      status: resolveEffectiveTenantStatus(validated.status, validated.planType),
    };

    if (validated.name?.trim()) setFields.name = validated.name.trim();
    if (typeof validated.phone !== "undefined") {
      setFields.phone = validated.phone.trim()
        ? formatPhoneNumber(validated.phone) || validated.phone.trim()
        : null;
    }
    if (typeof validated.address !== "undefined") {
      setFields.address = validated.address.trim() || null;
    }
    if (typeof validated.gstin !== "undefined") {
      const normalizedGstin = validated.gstin.trim().toUpperCase() || null;
      setFields.gstin = normalizedGstin;
      const derivedStateCode = extractGstStateCode(normalizedGstin);
      if (derivedStateCode) {
        setFields.stateCode = derivedStateCode;
      }
    }
    if (typeof validated.googleReviewUrl !== "undefined") {
      setFields.googleReviewUrl = validated.googleReviewUrl.trim() || null;
    }

    if (planExpiresAt !== undefined) {
      setFields.planExpiresAt = planExpiresAt;
      setFields.expiryNotificationStages = [];
      const prevExpMs = existingTenant.planExpiresAt
        ? new Date(existingTenant.planExpiresAt).getTime()
        : null;
      if (
        (planExpiresAt ? planExpiresAt.getTime() : null) !== prevExpMs ||
        validated.planType !== existingTenant.planType
      ) {
        setFields.pendingPlan = null;
      }
    }

    if (validated.status === "suspended") {
      setFields.suspendedReason = "admin_manual";
    } else {
      setFields.suspendedReason = null;
    }

    if (validated.resetOwnerPin && validated.resetOwnerPin.trim().length === 6) {
      setFields.ownerPinHash = await bcrypt.hash(validated.resetOwnerPin.trim(), 10);
    }
    if (validated.resetStaffPin && validated.resetStaffPin.trim().length === 6) {
      setFields.staffPinHash = await bcrypt.hash(validated.resetStaffPin.trim(), 10);
    }
    if (validated.enabledModules) {
      const nextModules = resolveTenantModules({
        enabledModules: validated.enabledModules,
      });
      setFields.enabledModules = nextModules;
      const catalogForModules = await FeatureCatalog.find()
        .select("key supportedModules")
        .lean();
      const rawFeatEntries =
        existingTenant.features instanceof Map
          ? Array.from(existingTenant.features.entries())
          : Object.entries((existingTenant.features || {}) as Record<string, any>);
      for (const [fKey, fVal] of rawFeatEntries) {
        if (!fVal?.enabled) continue;
        const featDoc = catalogForModules.find((c) => c.key === fKey) || { key: fKey };
        if (!isFeatureCompatibleWithModules(featDoc, nextModules)) {
          setFields[`features.${fKey}.enabled`] = false;
          setFields[`features.${fKey}.source`] = "manual";
          setFields[`features.${fKey}.expiresAt`] = null;
          setFields[`features.${fKey}.note`] = "Disabled after workspace access change";
          setFields[`features.${fKey}.updatedBy`] = session.email;
          setFields[`features.${fKey}.updatedAt`] = new Date();
        }
      }
    }

    await Tenant.updateOne({ _id: tenantId }, { $set: setFields });

    const userUpdates: Record<string, unknown> = {};
    if (validated.ownerEmail?.trim()) {
      userUpdates.ownerEmail = validated.ownerEmail.trim().toLowerCase();
    }
    const passwordChanged = Boolean(
      validated.resetPassword && validated.resetPassword.trim().length >= 6,
    );
    if (passwordChanged) {
      userUpdates.passwordHash = await bcrypt.hash(validated.resetPassword!.trim(), 10);
      userUpdates.passwordChangedAt = new Date();
      userUpdates.ownerActiveSessionId = null;
      userUpdates.staffActiveSessionId = null;
    }
    if (setFields.ownerPinHash) {
      userUpdates.ownerPinHash = setFields.ownerPinHash;
    }
    if (setFields.staffPinHash) {
      userUpdates.staffPinHash = setFields.staffPinHash;
    }

    if (validated.status === "suspended") {
      userUpdates.ownerActiveSessionId = null;
      userUpdates.staffActiveSessionId = null;
    }

    if (Object.keys(userUpdates).length > 0) {
      await User.updateOne({ tenantId }, { $set: userUpdates });
      if (passwordChanged || validated.ownerEmail?.trim()) {
        const targetUser = await User.findOne({ tenantId }, "ownerEmail").lean();
        if (targetUser?.ownerEmail) {
          await resetEmailLoginRateLimitAsync(targetUser.ownerEmail);
        }
      }
    }

    const nextExpiresAt =
      planExpiresAt !== undefined ? planExpiresAt : existingTenant.planExpiresAt ?? null;
    const planOrBillingChanged =
      previousPlanType !== validated.planType ||
      (nextExpiresAt ? nextExpiresAt.getTime() : null) !== previousExpiresAt ||
      typeof validated.amountPaid === "number" ||
      Boolean(validated.paymentMode) ||
      Boolean(validated.paymentNote);

    if (planOrBillingChanged) {
      const action =
        previousPlanType === "trial" && validated.planType !== "trial"
          ? "upgraded"
          : previousPlanType === validated.planType &&
              nextExpiresAt &&
              previousExpiresAt &&
              nextExpiresAt.getTime() > previousExpiresAt
            ? "renewed"
            : "modified";

      const durationDays = !nextExpiresAt
        ? null
        : Math.max(
            1,
            Math.ceil((nextExpiresAt.getTime() - Date.now()) / (1000 * 60 * 60 * 24)),
          );

      const updatedDocRefs = await allocatePaidEventDocRefs({
        tenantId: existingTenant._id,
        existingMasterRef: existingTenant.masterAgreementRef,
        existingEffectiveDate: existingTenant.masterAgreementEffectiveDate,
        action,
        planType: validated.planType,
        amountPaid: typeof validated.amountPaid === "number" ? validated.amountPaid : null,
      });

      await SubscriptionEvent.create({
        tenantId: existingTenant._id,
        action,
        planType: validated.planType,
        previousPlanType,
        periodStart: new Date(),
        periodEnd: nextExpiresAt,
        durationDays,
        amountPaid:
          typeof validated.amountPaid === "number" ? validated.amountPaid : null,
        paymentMode: validated.paymentMode || null,
        paymentNote: validated.paymentNote?.trim() || null,
        agreementRef: updatedDocRefs.agreementRef,
        receiptRef: updatedDocRefs.receiptRef,
        recordedBy: session.email,
      });
    }

    await recordAdminAuditLog({
      adminId: session.adminId,
      adminEmail: session.email,
      action: "update_plan",
      tenantId: existingTenant._id.toString(),
      tenantName: (setFields.name as string) || existingTenant.name,
      tenantCode: existingTenant.tenantCode || null,
      reason: validated.paymentNote?.trim() || null,
      metadata: {
        previousPlanType,
        planType: validated.planType,
        status: validated.status,
      },
    });

    if (passwordChanged || setFields.ownerPinHash || setFields.staffPinHash) {
      await recordAdminAuditLog({
        adminId: session.adminId,
        adminEmail: session.email,
        action: "reset_tenant_credentials",
        tenantId: existingTenant._id.toString(),
        tenantName: (setFields.name as string) || existingTenant.name,
        tenantCode: existingTenant.tenantCode || null,
      });
    }

    if (validated.status === "suspended") {
      try {
        const { triggerTenantEvent } = await import("@/lib/realtime/pusher-server");
        await triggerTenantEvent({
          tenantId: tenantId.toString(),
          event: "tenant_suspended",
          data: {
            reason: "admin_manual",
            message: "Salon counter account has been suspended by Administrator.",
          },
        });
      } catch (err) {
        console.error("Failed to broadcast tenant_suspended event:", err);
      }
    }

    if (passwordChanged) {
      try {
        const { triggerTenantEvent } = await import("@/lib/realtime/pusher-server");
        await triggerTenantEvent({
          tenantId: tenantId.toString(),
          event: "shop_password_changed",
          data: {
            message:
              "Master shop password has been changed by SuperAdmin. All sessions signed out.",
          },
        });
      } catch (err) {
        console.error("Failed to broadcast shop_password_changed event:", err);
      }
    }

    const profileUpdated =
      typeof validated.name !== "undefined" ||
      typeof validated.phone !== "undefined" ||
      typeof validated.address !== "undefined" ||
      typeof validated.googleReviewUrl !== "undefined";

    if (profileUpdated && validated.status !== "suspended" && !passwordChanged) {
      try {
        const { triggerTenantEvent } = await import("@/lib/realtime/pusher-server");
        await triggerTenantEvent({
          tenantId: tenantId.toString(),
          event: "data_updated",
          data: { action: "profile_updated", timestamp: Date.now() },
        });
      } catch (err) {
        console.warn("Failed to broadcast profile_updated event:", err);
      }
    }

    await grantReferralRewardIfEligible({
      referredTenantId: existingTenant._id,
      referredTenantName: (setFields.name as string) || existingTenant.name,
      referredTenantCode: existingTenant.tenantCode || "",
      referrerTenantId: existingTenant.referredByTenantId,
      assignedPlanType: validated.planType,
      adminId: session.adminId,
      adminEmail: session.email,
      periodStart: new Date(),
    });

    revalidatePath("/dashboard");
    revalidatePath("/hq/salons");
    revalidatePath("/hq/subscriptions");
    revalidatePath("/hq");
    return { success: true };
  } catch (err) {
    console.error("Failed to update salon:", err);
    return { success: false, error: "Failed to update salon." };
  }
}

export async function toggleTenantStatusAction(
  tenantId: string,
  suspend: boolean,
  reason?: string,
) {
  try {
    const session = await getHqSession();
    if (!session || session.role !== "superadmin") {
      return { success: false, error: "Unauthorized." };
    }

    const parsed = hqToggleStatusSchema.safeParse({
      tenantId,
      targetStatus: suspend ? "suspended" : "active",
      reason,
    });
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || "Invalid status request.",
      };
    }

    await connectToDatabase();
    const tenant = await Tenant.findById(tenantId);
    if (!tenant) return { success: false, error: "Salon not found." };

    tenant.status = suspend ? "suspended" : tenant.planType === "trial" ? "trial" : "active";
    tenant.suspendedReason = suspend
      ? parsed.data.reason || "admin_manual"
      : null;
    await tenant.save();

    if (suspend) {
      await User.updateOne(
        { tenantId: tenant._id },
        { $set: { ownerActiveSessionId: null, staffActiveSessionId: null } },
      );

      try {
        const { triggerTenantEvent } = await import("@/lib/realtime/pusher-server");
        await triggerTenantEvent({
          tenantId: tenant._id.toString(),
          event: "tenant_suspended",
          data: {
            reason: "admin_manual",
            message: "Salon counter account has been suspended by Administrator.",
          },
        });
      } catch (err) {
        console.error("Failed to broadcast tenant_suspended event:", err);
      }
    }

    await SubscriptionEvent.create({
      tenantId: tenant._id,
      action: suspend ? "suspended" : "reactivated",
      planType: tenant.planType,
      previousPlanType: tenant.planType,
      periodStart: new Date(),
      periodEnd: tenant.planExpiresAt || null,
      durationDays: null,
      paymentNote: parsed.data.reason || (suspend ? "Manual HQ suspension" : "Manual HQ reactivation"),
      recordedBy: session.email,
    });

    await recordAdminAuditLog({
      adminId: session.adminId,
      adminEmail: session.email,
      action: suspend ? "suspend_salon" : "reactivate_salon",
      tenantId: tenant._id.toString(),
      tenantName: tenant.name,
      tenantCode: tenant.tenantCode || null,
      reason: parsed.data.reason || null,
    });

    revalidatePath("/hq/salons");
    revalidatePath("/hq");
    return { success: true };
  } catch {
    return { success: false, error: "Failed to update salon status." };
  }
}

export async function runPlanExpiryCheckAction() {
  try {
    const session = await getHqSession();
    if (!session || session.role !== "superadmin") {
      return { success: false, error: "Unauthorized." };
    }

    const { processPlanExpirations } = await import("@/lib/services/plan-expiry-service");
    const result = await processPlanExpirations();

    revalidatePath("/hq/salons");
    revalidatePath("/hq");
    return { success: true, result };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to run check.";
    console.error("Failed to run plan expiry check:", err);
    return { success: false, error: message };
  }
}

export async function createSalonImpersonationUrlAction(
  tenantId: string,
  reason: string,
) {
  try {
    const session = await getHqSession();
    if (!session || session.role !== "superadmin") {
      return { success: false, error: "Unauthorized." };
    }

    const parsed = hqImpersonateSchema.safeParse({ tenantId, reason });
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || "Please provide a valid support reason.",
      };
    }

    await connectToDatabase();
    const tenant = await Tenant.findById(tenantId).select("name tenantCode");
    if (!tenant) {
      return { success: false, error: "Salon not found." };
    }

    const ownerUser = await User.findOne({ tenantId: tenant._id }).select("ownerEmail").lean();

    const jti = crypto.randomUUID();
    await ImpersonationNonce.create({
      jti,
      tenantId: tenant._id,
      adminId: session.adminId,
      adminEmail: session.email,
      reason: parsed.data.reason,
      expiresAt: new Date(Date.now() + 60 * 1000),
    });

    const token = await signHqImpersonationToken({
      jti,
      tenantId: tenant._id.toString(),
      adminId: session.adminId,
      adminEmail: session.email,
    });

    await recordAdminAuditLog({
      adminId: session.adminId,
      adminEmail: session.email,
      action: "impersonate_salon",
      tenantId: tenant._id.toString(),
      tenantName: tenant.name,
      tenantCode: tenant.tenantCode || null,
      reason: parsed.data.reason,
    });

    // Notify salon owner of support access for transparency & privacy compliance
    if (ownerUser?.ownerEmail) {
      sendNotificationEmail({
        to: ownerUser.ownerEmail,
        salonName: tenant.name,
        title: "Security Notice: FourierTech Support Session Opened",
        message: `An authorized Galla support administrator (${session.email}) opened a temporary support session for ${tenant.name} at ${new Date().toISOString()}.\n\nStated Support Reason: "${parsed.data.reason}"\n\nThis session expires automatically within 1 hour. If you did not request support assistance, please reply to galla.support@fouriertech.in immediately.`,
      }).catch((err) => {
        console.warn("[createSalonImpersonationUrlAction] Notice email failed:", err);
      });
    }

    const hdrs = await headers();
    const tenantModules = resolveTenantModules(tenant);
    const salonOrigin = resolveSalonOriginFromHost(
      hdrs.get("host"),
      hdrs.get("x-forwarded-proto"),
      !tenantModules.shop && tenantModules.academy ? "academy" : "shop",
    );

    return {
      success: true,
      url: `${salonOrigin}/api/hq/impersonate?token=${encodeURIComponent(token)}`,
    };
  } catch (err) {
    console.error("Failed to create impersonation URL:", err);
    return { success: false, error: "Failed to generate impersonation session." };
  }
}

export async function unlockTenantLoginRateLimitAction(tenantId: string) {
  try {
    const session = await getHqSession();
    if (!session || session.role !== "superadmin") {
      return { success: false, error: "Unauthorized." };
    }

    await connectToDatabase();
    const tenant = await Tenant.findById(tenantId).select("name tenantCode").lean();
    if (!tenant) {
      return { success: false, error: "Salon not found." };
    }

    const user = await User.findOne({ tenantId }, "ownerEmail").lean();
    await unlockTenantRateLimitsAsync(tenantId, user?.ownerEmail);

    await recordAdminAuditLog({
      adminId: session.adminId,
      adminEmail: session.email,
      action: "unlock_rate_limit",
      tenantId: tenant._id.toString(),
      tenantName: tenant.name,
      tenantCode: tenant.tenantCode || null,
    });

    revalidatePath("/hq/salons");
    revalidatePath("/hq/subscriptions");
    revalidatePath("/hq");
    return { success: true };
  } catch (err) {
    console.error("[unlockTenantLoginRateLimitAction] Error:", err);
    return { success: false, error: "Failed to clear login rate limits." };
  }
}

// ─── Recharge, Feature Toggles & Catalog Management ──────────────────────────

export async function rechargeTenantPlanAction(rawInput: unknown) {
  try {
    const session = await getHqSession();
    if (!session || session.role !== "superadmin") {
      return { success: false, error: "Unauthorized." };
    }

    const parsed = hqRechargeTenantSchema.safeParse(rawInput);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || "Invalid recharge details.",
      };
    }

    const data = parsed.data;
    await connectToDatabase();
    await ensureCatalogSeeded();

    const [tenant, planDoc, user] = await Promise.all([
      Tenant.findById(data.tenantId),
      PlanCatalog.findOne({ key: data.planKey }).lean(),
      User.findOne({ tenantId: data.tenantId }).select("ownerEmail").lean(),
    ]);

    if (!tenant) return { success: false, error: "Salon not found." };
    if (!planDoc) return { success: false, error: "Selected plan tier was not found." };

    const previousPlanType = tenant.planType;
    const resolvedDays = data.durationDays ?? planDoc.durationDays ?? 30;
    const nowMs = Date.now();
    const existingExpiryDate = tenant.planExpiresAt ? new Date(tenant.planExpiresAt) : null;
    const hasActiveFutureExpiry = Boolean(
      tenant.status !== "suspended" &&
        existingExpiryDate &&
        existingExpiryDate.getTime() > nowMs,
    );

    // "extend" while current Trial/plan still has time remaining schedules the new plan
    // to start right after current plan expires (instead of replacing it early).
    const shouldScheduleFuture = Boolean(
      data.expiryMode === "extend" && hasActiveFutureExpiry,
    );

    const hasExplicitAddonUpdate =
      typeof data.selectedAddonKeys !== "undefined" ||
      typeof data.excludedAddonKeys !== "undefined";

    let nextExpiresAt: Date | null = null;
    let eventPeriodStart = new Date(nowMs);
    let startsAtDate: Date | null = null;

    if (shouldScheduleFuture && existingExpiryDate) {
      const rawStarts =
        tenant.pendingPlan?.startsAt &&
        new Date(tenant.pendingPlan.startsAt).getTime() > nowMs
          ? new Date(tenant.pendingPlan.startsAt)
          : existingExpiryDate;
      startsAtDate = resolveQueuedPlanStartDate(rawStarts) || rawStarts;
      const baseForEnd =
        resolveExtendBaseExpiry(existingExpiryDate, tenant.pendingPlan?.expiresAt) ||
        existingExpiryDate;
      eventPeriodStart = resolveQueuedPlanStartDate(baseForEnd) || baseForEnd;
      nextExpiresAt = calculateRechargeExpiry({
        currentExpiresAt: baseForEnd,
        durationDays: resolvedDays,
        mode: "extend",
      });
    } else if ((data.expiryMode === "custom" || !data.expiryMode) && data.customExpiresAt) {
      const parsedDate = new Date(data.customExpiresAt);
      if (!Number.isNaN(parsedDate.getTime())) {
        parsedDate.setHours(23, 59, 59, 999);
        nextExpiresAt = parsedDate;
      }
    } else {
      nextExpiresAt = calculateRechargeExpiry({
        currentExpiresAt: tenant.planExpiresAt,
        durationDays: resolvedDays,
        mode: data.expiryMode === "from_today" ? "from_today" : "extend",
      });
    }

    const effectiveEventDays = nextExpiresAt
      ? Math.max(
          1,
          Math.ceil(
            (nextExpiresAt.getTime() - eventPeriodStart.getTime()) /
              (1000 * 60 * 60 * 24),
          ),
        )
      : resolvedDays;

    const nextRechargeModules = resolveTenantModules({
      enabledModules: data.enabledModules || planDoc.enabledModules || tenant.enabledModules,
    });
    const catalogFeatures = await FeatureCatalog.find()
      .select("key name supportedModules")
      .lean();
    const featureByKey = new Map(catalogFeatures.map((f) => [f.key, f]));
    if (hasExplicitAddonUpdate && data.selectedAddonKeys?.length) {
      for (const key of data.selectedAddonKeys) {
        const feat = featureByKey.get(key) || { key, name: key };
        if (!isFeatureCompatibleWithModules(feat, nextRechargeModules)) {
          return {
            success: false,
            error: `${feat.name} is only available for ${formatFeatureCompatibilityLabel(feat)} accounts.`,
          };
        }
      }
    }

    const scheduledSelectedSet = new Set(
      hasExplicitAddonUpdate
        ? data.selectedAddonKeys || []
        : planDoc.bundledFeatures || [],
    );
    const scheduledExcludedSet = new Set(data.excludedAddonKeys || []);
    let rechargeAddonSnapshot: string[] = Array.from(scheduledSelectedSet).filter(
      (k) =>
        !scheduledExcludedSet.has(k) &&
        isFeatureCompatibleWithModules(featureByKey.get(k) || { key: k }, nextRechargeModules),
    );

    if (!shouldScheduleFuture) {
      tenant.planType = planDoc.tenantPlanType;
      tenant.planKey = planDoc.key;
      tenant.planExpiresAt = nextExpiresAt;
      tenant.pendingPlan = null;
      tenant.expiryNotificationStages = [];
      tenant.status = planDoc.tenantPlanType === "trial" ? "trial" : "active";
      tenant.suspendedReason = null;

      if (data.enabledModules || planDoc.enabledModules) {
        tenant.enabledModules = nextRechargeModules;
      }

      const applied = await applyPlanEntitlementsToTenant({
        tenant,
        planName: planDoc.name,
        bundledFeatures: planDoc.bundledFeatures || [],
        nextExpiresAt,
        selectedAddonKeys: hasExplicitAddonUpdate ? data.selectedAddonKeys || [] : null,
        excludedAddonKeys: hasExplicitAddonUpdate ? data.excludedAddonKeys || [] : null,
        updatedBy: session.email,
      });
      rechargeAddonSnapshot = applied.snapshotAddonKeys;
    }

    const rechargeDocRefs = await allocatePaidEventDocRefs({
      tenantId: tenant._id,
      existingMasterRef: tenant.masterAgreementRef,
      existingEffectiveDate: tenant.masterAgreementEffectiveDate,
      action: "recharged",
      planType: planDoc.tenantPlanType,
      amountPaid: data.amountPaid,
    });
    if (rechargeDocRefs.agreementRef) {
      tenant.masterAgreementRef = rechargeDocRefs.agreementRef;
      if (rechargeDocRefs.effectiveDate && !tenant.masterAgreementEffectiveDate) {
        tenant.masterAgreementEffectiveDate = rechargeDocRefs.effectiveDate;
      }
    }

    const createdEvent = await SubscriptionEvent.create({
      tenantId: tenant._id,
      action: "recharged",
      planType: planDoc.tenantPlanType,
      planKey: planDoc.key,
      previousPlanType,
      periodStart: eventPeriodStart,
      periodEnd: nextExpiresAt,
      durationDays: effectiveEventDays,
      amountPaid: data.amountPaid,
      paymentMode: data.paymentMode,
      paymentNote: data.paymentNote?.trim() || null,
      agreementRef: rechargeDocRefs.agreementRef,
      receiptRef: rechargeDocRefs.receiptRef,
      addonKeys: rechargeAddonSnapshot,
      recordedBy: session.email,
    });

    if (shouldScheduleFuture && startsAtDate && nextExpiresAt) {
      // ponytail: Single pendingPlan slot assumes at most one queued upcoming plan ahead of the active term; upgrade path: pendingPlans[] FIFO queue.
      tenant.pendingPlan = {
        planType: planDoc.tenantPlanType,
        planKey: planDoc.key,
        planName: planDoc.name,
        startsAt: startsAtDate,
        expiresAt: nextExpiresAt,
        selectedAddonKeys: hasExplicitAddonUpdate
          ? data.selectedAddonKeys || []
          : planDoc.bundledFeatures || [],
        excludedAddonKeys: hasExplicitAddonUpdate ? data.excludedAddonKeys || [] : [],
        eventId: createdEvent._id,
        scheduledBy: session.email,
        scheduledAt: new Date(),
      };
    }

    await tenant.save();

    if (!shouldScheduleFuture && hasExplicitAddonUpdate) {
      try {
        const { triggerTenantEvent } = await import("@/lib/realtime/pusher-server");
        await triggerTenantEvent({
          tenantId: tenant._id.toString(),
          event: "features_updated",
          data: { planKey: planDoc.key },
        });
      } catch (pusherErr) {
        console.warn("[rechargeTenantPlanAction] Pusher notify skipped:", pusherErr);
      }
    }

    await recordAdminAuditLog({
      adminId: session.adminId,
      adminEmail: session.email,
      action: "recharge_salon",
      tenantId: tenant._id.toString(),
      tenantName: tenant.name,
      tenantCode: tenant.tenantCode || null,
      reason: data.paymentNote?.trim() || null,
      metadata: {
        planKey: planDoc.key,
        amountPaid: data.amountPaid,
        paymentMode: data.paymentMode,
        expiresAt: nextExpiresAt ? nextExpiresAt.toISOString() : null,
      },
    });

    if (data.sendEmailNotice && user?.ownerEmail) {
      const startsLabel = startsAtDate
        ? startsAtDate.toLocaleDateString("en-IN", {
            day: "2-digit",
            month: "short",
            year: "numeric",
          })
        : null;
      const expiryLabel = nextExpiresAt
        ? nextExpiresAt.toLocaleDateString("en-IN", {
            day: "2-digit",
            month: "short",
            year: "numeric",
          })
        : "No expiry";
      const { html, text } = renderNotificationEmail({
        salonName: tenant.name,
        title: shouldScheduleFuture
          ? `Upcoming Plan Scheduled — ${planDoc.name}`
          : `Subscription Recharged — ${planDoc.name}`,
        message: shouldScheduleFuture
          ? `Your Galla subscription for ${tenant.name} has been scheduled to activate automatically when your current plan finishes.\n\nUpcoming Plan: ${planDoc.name}\nStarts On: ${startsLabel}\nValid Until: ${expiryLabel}\nAmount Recorded: ₹${data.amountPaid.toLocaleString("en-IN")} (${data.paymentMode.replace("_", " ").toUpperCase()})${data.paymentNote ? `\nNote: ${data.paymentNote}` : ""}`
          : `Your Galla subscription for ${tenant.name} has been recharged.\n\nPlan: ${planDoc.name}\nValid Until: ${expiryLabel}\nAmount Recorded: ₹${data.amountPaid.toLocaleString("en-IN")} (${data.paymentMode.replace("_", " ").toUpperCase()})${data.paymentNote ? `\nNote: ${data.paymentNote}` : ""}`,
      });
      sendBillingEmail({
        to: user.ownerEmail,
        subject: shouldScheduleFuture
          ? `Upcoming Plan Scheduled (${planDoc.name}) — Galla`
          : `Subscription Recharged (${planDoc.name}) — Galla`,
        html,
        text,
        tags: ["billing", "recharge"],
      }).catch((err) => console.warn("[rechargeTenantPlanAction] Email failed:", err));
    }

    const referralRewardInfo = await grantReferralRewardIfEligible({
      referredTenantId: tenant._id,
      referredTenantName: tenant.name,
      referredTenantCode: tenant.tenantCode || "",
      referrerTenantId: tenant.referredByTenantId,
      assignedPlanType: planDoc.tenantPlanType,
      adminId: session.adminId,
      adminEmail: session.email,
      periodStart: new Date(),
    });

    revalidatePath("/hq");
    revalidatePath("/hq/salons");
    revalidatePath("/hq/subscriptions");

    return {
      success: true,
      eventId: createdEvent._id.toString(),
      agreementRef: rechargeDocRefs.agreementRef,
      receiptRef: rechargeDocRefs.receiptRef,
      isNewAgreement: rechargeDocRefs.isNewAgreement,
      scheduled: shouldScheduleFuture,
      startsAt: startsAtDate ? startsAtDate.toISOString() : null,
      expiresAt: nextExpiresAt ? nextExpiresAt.toISOString() : null,
      referralRewardInfo,
    };
  } catch (err) {
    console.error("[rechargeTenantPlanAction] Error:", err);
    return { success: false, error: "Failed to record subscription recharge." };
  }
}

export async function toggleTenantFeatureAction(rawInput: unknown) {
  try {
    const session = await getHqSession();
    if (!session || session.role !== "superadmin") {
      return { success: false, error: "Unauthorized." };
    }

    const parsed = hqToggleTenantFeatureSchema.safeParse(rawInput);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || "Invalid feature toggle input.",
      };
    }

    const data = parsed.data;
    await connectToDatabase();
    await ensureCatalogSeeded();

    const [tenant, featureDoc] = await Promise.all([
      Tenant.findById(data.tenantId),
      FeatureCatalog.findOne({ key: data.featureKey }).lean(),
    ]);

    if (!tenant) return { success: false, error: "Salon not found." };
    if (!featureDoc) return { success: false, error: "Feature not registered in catalog." };

    if (
      data.enabled &&
      !isFeatureCompatibleWithModules(featureDoc, tenant.enabledModules)
    ) {
      return {
        success: false,
        error: `${featureDoc.name} is only compatible with ${formatFeatureCompatibilityLabel(featureDoc)} accounts and cannot be enabled on an Academy-only account.`,
      };
    }

    // Mid-plan add-ons inherit the remaining duration of the salon's existing plan only
    let parsedExpiresAt: Date | null = null;
    if (tenant.planExpiresAt) {
      parsedExpiresAt = new Date(tenant.planExpiresAt);
    } else if (data.expiresAt) {
      const d = new Date(data.expiresAt);
      if (!Number.isNaN(d.getTime())) {
        d.setHours(23, 59, 59, 999);
        parsedExpiresAt = d;
      }
    }

    if (!tenant.features) {
      tenant.features = new Map();
    }

    const entitlement = {
      enabled: data.enabled,
      source: data.source,
      priceOverrideInr:
        typeof data.priceOverrideInr === "number" ? data.priceOverrideInr : null,
      expiresAt: parsedExpiresAt,
      note: data.note?.trim() || null,
      updatedBy: session.email,
      updatedAt: new Date(),
    };

    const maybeMap = tenant.features as unknown as {
      set?: (k: string, v: unknown) => void;
    };
    if (typeof maybeMap.set === "function") {
      maybeMap.set(data.featureKey, entitlement);
    } else {
      (tenant.features as Record<string, unknown>)[data.featureKey] = entitlement;
    }
    tenant.markModified("features");
    await tenant.save();

    const addonAction = data.enabled ? "addon_enabled" : "addon_disabled";
    const addonAmount =
      data.enabled && typeof data.recordBillingAmount === "number"
        ? data.recordBillingAmount
        : null;
    const addonDocRefs = await allocatePaidEventDocRefs({
      tenantId: tenant._id,
      existingMasterRef: tenant.masterAgreementRef,
      existingEffectiveDate: tenant.masterAgreementEffectiveDate,
      action: addonAction,
      planType: tenant.planType,
      amountPaid: addonAmount,
    });

    await SubscriptionEvent.create({
      tenantId: tenant._id,
      action: addonAction,
      planType: tenant.planType,
      planKey: tenant.planKey || null,
      featureKey: data.featureKey,
      periodStart: new Date(),
      periodEnd: parsedExpiresAt || tenant.planExpiresAt || null,
      amountPaid: addonAmount,
      paymentMode: data.enabled ? data.paymentMode || null : null,
      paymentNote: data.note?.trim() || `${featureDoc.name} toggled ${data.enabled ? "ON" : "OFF"}`,
      agreementRef: addonDocRefs.agreementRef,
      receiptRef: addonDocRefs.receiptRef,
      addonKeys: [data.featureKey],
      recordedBy: session.email,
    });

    await recordAdminAuditLog({
      adminId: session.adminId,
      adminEmail: session.email,
      action: "toggle_feature",
      tenantId: tenant._id.toString(),
      tenantName: tenant.name,
      tenantCode: tenant.tenantCode || null,
      reason: data.note?.trim() || null,
      metadata: {
        featureKey: data.featureKey,
        enabled: data.enabled,
        priceOverrideInr: data.priceOverrideInr ?? null,
      },
    });

    try {
      const { triggerTenantEvent } = await import("@/lib/realtime/pusher-server");
      await triggerTenantEvent({
        tenantId: tenant._id.toString(),
        event: "features_updated",
        data: { featureKey: data.featureKey, enabled: data.enabled },
      });
    } catch (pusherErr) {
      console.warn("[toggleTenantFeatureAction] Pusher notify skipped:", pusherErr);
    }

    revalidatePath("/hq/salons");
    revalidatePath("/hq/subscriptions");
    revalidatePath("/hq");
    return { success: true };
  } catch (err) {
    console.error("[toggleTenantFeatureAction] Error:", err);
    return { success: false, error: "Failed to toggle feature." };
  }
}

function getCatalogSyncTargetConfig(): {
  uri: string;
  dbName?: string;
  label: string;
} | null {
  const uri = process.env.CATALOG_SYNC_TARGET_MONGODB_URI?.trim();
  if (!uri) return null;
  const dbOverride = process.env.CATALOG_SYNC_TARGET_DB_NAME?.trim();
  let parsedDb = dbOverride || "";
  if (!parsedDb) {
    try {
      parsedDb = new URL(uri).pathname.replace(/^\/+/, "").trim();
    } catch {
      parsedDb = "";
    }
  }
  return {
    uri,
    dbName: dbOverride || undefined,
    label: parsedDb || "Main DB",
  };
}

export async function getSubscriptionsHubDataAction() {
  try {
    const session = await getHqSession();
    if (!session) return { success: false, error: "Unauthorized." };

    await connectToDatabase();
    await ensureCatalogSeeded();

    const hubTenantSelect =
      "name tenantCode address gstin status planType planKey planExpiresAt pendingPlan enabledModules features";
    const [events, plansCatalog, featuresCatalog, rawHubTenants] = await Promise.all([
      SubscriptionEvent.find()
        .populate("tenantId", "name slug tenantCode")
        .sort({ createdAt: -1 })
        .limit(200)
        .lean(),
      PlanCatalog.find().sort({ sortOrder: 1 }).lean(),
      FeatureCatalog.find().sort({ sortOrder: 1 }).lean(),
      Tenant.find().select(hubTenantSelect).sort({ createdAt: -1 }).lean(),
    ]);
    const tenants = await syncDueTenantsList(rawHubTenants, hubTenantSelect);

    // Count active salons per feature across catalog & build quick-select targets in single pass
    const activeFeatureCounts = new Map<string, number>();
    for (const feat of featuresCatalog) {
      activeFeatureCounts.set(feat.key, 0);
    }
    const planMap = new Map(plansCatalog.map((p) => [p.key, p]));
    const planKeySet = new Set(planMap.keys());
    const hubSalonsForQuickSelect: Array<{
      _id: string;
      name: string;
      tenantCode: string;
      address?: string;
      gstin?: string;
      planType: "trial" | "active";
      planKey: string;
      planExpiresAt: string | null;
      pendingPlan?: {
        planType: "trial" | "active";
        planKey: string;
        planName: string;
        startsAt: string;
        expiresAt: string;
      } | null;
      status: "trial" | "active" | "suspended";
      enabledModules: { shop: boolean; academy: boolean };
      enabledAddonKeys: string[];
      allEnabledFeatureKeys?: string[];
    }> = [];

    for (const t of tenants) {
      const pKey = resolveEffectivePlanKey({
        planType: t.planType,
        planKey: t.planKey,
        availablePlanKeys: planKeySet,
      });
      const resolved = resolveTenantFeatures({
        tenant: t,
        catalogFeatures: featuresCatalog,
        planBundledKeys: planMap.get(pKey)?.bundledFeatures ?? [],
      });
      const enabledAddonKeys: string[] = [];
      const allEnabledFeatureKeys: string[] = [];
      for (const [k, v] of Object.entries(resolved)) {
        if (v.enabled) {
          allEnabledFeatureKeys.push(k);
          activeFeatureCounts.set(k, (activeFeatureCounts.get(k) || 0) + 1);
          if (v.source === "addon" || v.source === "promo" || v.source === "manual") {
            enabledAddonKeys.push(k);
          }
        }
      }
      hubSalonsForQuickSelect.push({
        _id: t._id.toString(),
        name: t.name,
        tenantCode: t.tenantCode || "",
        address: t.address || "",
        gstin: t.gstin || "",
        planType: (t.planType || "trial") as "trial" | "active",
        planKey: pKey,
        planExpiresAt: t.planExpiresAt ? new Date(t.planExpiresAt).toISOString() : null,
        pendingPlan: serializePendingPlan(t.pendingPlan, planMap),
        status: resolveEffectiveTenantStatus(t.status, t.planType),
        enabledModules: resolveTenantModules(t),
        enabledAddonKeys,
        allEnabledFeatureKeys,
      });
    }

    return {
      success: true,
      events: events.map((ev) => {
        const tenantObj = ev.tenantId as unknown as
          | {
              _id?: { toString(): string };
              name?: string;
              slug?: string;
              tenantCode?: string;
            }
          | null;
        return {
          _id: ev._id.toString(),
          tenantId: tenantObj?._id?.toString() || "",
          tenantSlug: tenantObj?.slug || "",
          tenantName: tenantObj?.name || "Salon",
          tenantCode: tenantObj?.tenantCode || "",
          action: ev.action,
          planType: ev.planType,
          planKey: ev.planKey || null,
          featureKey: ev.featureKey || null,
          relatedEventId: ev.relatedEventId ? ev.relatedEventId.toString() : null,
          refundedAmountInr: ev.refundedAmountInr ?? 0,
          periodStart: ev.periodStart ? new Date(ev.periodStart).toISOString() : "",
          periodEnd: ev.periodEnd ? new Date(ev.periodEnd).toISOString() : null,
          durationDays: ev.durationDays ?? null,
          amountPaid: ev.amountPaid ?? null,
          paymentMode: ev.paymentMode || null,
          paymentNote: ev.paymentNote || null,
          agreementRef: ev.agreementRef || null,
          receiptRef: ev.receiptRef || null,
          addonKeys: ev.addonKeys || [],
          recordedBy: ev.recordedBy,
          createdAt: ev.createdAt ? new Date(ev.createdAt).toISOString() : "",
        };
      }),
      plansCatalog: plansCatalog.map((p) => ({
        _id: p._id.toString(),
        key: p.key,
        name: p.name,
        description: p.description,
        tenantPlanType: p.tenantPlanType,
        durationDays: p.durationDays,
        defaultPriceInr: p.defaultPriceInr,
        bundledFeatures: p.bundledFeatures || [],
        enabledModules: resolveTenantModules({ enabledModules: p.enabledModules }),
        isActive: p.isActive,
      })),
      featuresCatalog: featuresCatalog.map((f) => ({
        _id: f._id.toString(),
        key: f.key,
        name: f.name,
        description: f.description,
        category: f.category,
        accessType: f.accessType,
        defaultAddonPriceInr: f.defaultAddonPriceInr,
        billingCycle: f.billingCycle,
        rolloutStage: f.rolloutStage,
        supportedModules: resolveFeatureSupportedModules(f),
        enabledSalonsCount: activeFeatureCounts.get(f.key) || 0,
      })),
      salonsForQuickSelect: hubSalonsForQuickSelect,
      catalogSyncTarget:
        session.role === "superadmin"
          ? (() => {
              const target = getCatalogSyncTargetConfig();
              return target ? { label: target.label } : null;
            })()
          : null,
    };
  } catch (err) {
    console.error("[getSubscriptionsHubDataAction] Error:", err);
    return { success: false, error: "Failed to load subscriptions data." };
  }
}

export async function upsertPlanCatalogAction(rawInput: unknown) {
  try {
    const session = await getHqSession();
    if (!session || session.role !== "superadmin") {
      return { success: false, error: "Unauthorized." };
    }

    const parsed = hqUpsertPlanSchema.safeParse(rawInput);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || "Invalid plan details.",
      };
    }

    const data = parsed.data;
    await connectToDatabase();
    await ensureCatalogSeeded();
    const resolvedPlanModules = resolveTenantModules({
      enabledModules: data.enabledModules,
    });
    if (data.bundledFeatures.length > 0) {
      const bundledDocs = await FeatureCatalog.find({
        key: { $in: data.bundledFeatures },
      })
        .select("key name supportedModules")
        .lean();
      for (const feat of bundledDocs) {
        if (!isFeatureCompatibleWithModules(feat, resolvedPlanModules)) {
          return {
            success: false,
            error: `${feat.name} cannot be bundled on a ${resolvedPlanModules.shop ? "" : "Academy-only "}plan (${formatFeatureCompatibilityLabel(feat)} only).`,
          };
        }
      }
    }
    const existingPlan = await PlanCatalog.findOne({ key: data.key })
      .select("name defaultPriceInr durationDays isActive")
      .lean();
    await PlanCatalog.findOneAndUpdate(
      { key: data.key },
      {
        $set: {
          name: data.name,
          description: data.description,
          tenantPlanType: data.tenantPlanType,
          durationDays: data.durationDays,
          defaultPriceInr: data.defaultPriceInr,
          bundledFeatures: data.bundledFeatures,
          enabledModules: resolvedPlanModules,
          isActive: data.isActive,
        },
        $setOnInsert: { sortOrder: 99 },
      },
      { upsert: true, returnDocument: "after" },
    );

    await recordAdminAuditLog({
      adminId: session.adminId,
      adminEmail: session.email,
      action: "update_catalog",
      metadata: {
        type: "plan",
        key: data.key,
        name: data.name,
        previousPriceInr: existingPlan?.defaultPriceInr ?? null,
        defaultPriceInr: data.defaultPriceInr,
        durationDays: data.durationDays,
        isActive: data.isActive,
      },
    });

    revalidatePath("/hq/subscriptions");
    revalidatePath("/hq/salons");
    revalidatePath("/hq");
    return { success: true };
  } catch (err) {
    console.error("[upsertPlanCatalogAction] Error:", err);
    return { success: false, error: "Failed to save plan tier." };
  }
}

export async function upsertFeatureCatalogAction(rawInput: unknown) {
  try {
    const session = await getHqSession();
    if (!session || session.role !== "superadmin") {
      return { success: false, error: "Unauthorized." };
    }

    const parsed = hqUpsertFeatureSchema.safeParse(rawInput);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || "Invalid feature definition.",
      };
    }

    const data = parsed.data;
    await connectToDatabase();
    await ensureCatalogSeeded();

    const existingFeature = await FeatureCatalog.findOne({ key: data.key }).lean();
    if (!existingFeature) {
      return {
        success: false,
        error:
          "New add-ons can only be registered via codebase. Only existing add-ons can be edited here.",
      };
    }

    const nextCategory = data.category ?? existingFeature.category;
    const nextAccessType = data.accessType ?? existingFeature.accessType;

    await FeatureCatalog.updateOne(
      { key: data.key },
      {
        $set: {
          name: data.name,
          description: data.description,
          category: nextCategory,
          accessType: nextAccessType,
          defaultAddonPriceInr: data.defaultAddonPriceInr,
          billingCycle: data.billingCycle,
          rolloutStage: data.rolloutStage,
        },
      },
    );

    await recordAdminAuditLog({
      adminId: session.adminId,
      adminEmail: session.email,
      action: "update_catalog",
      metadata: {
        type: "feature",
        key: data.key,
        name: data.name,
        previousAccessType: existingFeature.accessType,
        accessType: nextAccessType,
        previousPriceInr: existingFeature.defaultAddonPriceInr ?? null,
        defaultAddonPriceInr: data.defaultAddonPriceInr,
        rolloutStage: data.rolloutStage,
      },
    });

    revalidatePath("/hq/subscriptions");
    revalidatePath("/hq/salons");
    revalidatePath("/hq");
    return { success: true };
  } catch (err) {
    console.error("[upsertFeatureCatalogAction] Error:", err);
    return { success: false, error: "Failed to save feature module." };
  }
}

export async function deletePlanCatalogAction(rawKey: string) {
  try {
    const session = await getHqSession();
    if (!session || session.role !== "superadmin") {
      return { success: false, error: "Unauthorized." };
    }

    const key = rawKey.trim().toLowerCase();
    if (["trial", "active"].includes(key)) {
      return {
        success: false,
        error: "Core base plans (trial, active) cannot be deleted, only edited.",
      };
    }

    await connectToDatabase();
    const inUseCount = await Tenant.countDocuments({ planKey: key });
    if (inUseCount > 0) {
      return {
        success: false,
        error: `Cannot delete "${key}": ${inUseCount} salon(s) are currently assigned to this plan.`,
      };
    }

    await PlanCatalog.deleteOne({ key });
    await recordAdminAuditLog({
      adminId: session.adminId,
      adminEmail: session.email,
      action: "update_catalog",
      metadata: { type: "plan_deleted", key },
    });

    revalidatePath("/hq/subscriptions");
    revalidatePath("/hq/salons");
    revalidatePath("/hq");
    return { success: true };
  } catch (err) {
    console.error("[deletePlanCatalogAction] Error:", err);
    return { success: false, error: "Failed to delete plan." };
  }
}

export async function syncCatalogToTargetDbAction() {
  let targetConn: mongoose.Connection | null = null;
  try {
    const session = await getHqSession();
    if (!session || session.role !== "superadmin") {
      return { success: false, error: "Unauthorized." };
    }

    const target = getCatalogSyncTargetConfig();
    if (!target) {
      return {
        success: false,
        error:
          "Target database not configured. Set CATALOG_SYNC_TARGET_MONGODB_URI in environment variables.",
      };
    }

    await connectToDatabase();
    await ensureCatalogSeeded();

    const [plans, features] = await Promise.all([
      PlanCatalog.find().sort({ sortOrder: 1 }).lean(),
      FeatureCatalog.find().sort({ sortOrder: 1 }).lean(),
    ]);

    targetConn = await mongoose
      .createConnection(target.uri, {
        bufferCommands: false,
        serverSelectionTimeoutMS: 5000,
        socketTimeoutMS: 30000,
        ...(target.dbName ? { dbName: target.dbName } : {}),
      })
      .asPromise();

    if (
      targetConn.name === mongoose.connection.name &&
      targetConn.host === mongoose.connection.host
    ) {
      return {
        success: false,
        error: "Sync target points to the same database as the active environment.",
      };
    }

    const targetDb = targetConn.db;
    if (!targetDb) {
      return { success: false, error: "Unable to open target database handle." };
    }

    const now = new Date();
    const featCol = targetDb.collection("featurecatalogs");
    for (const feat of features) {
      await featCol.updateOne(
        { key: feat.key },
        {
          $set: {
            name: feat.name,
            description: feat.description || "",
            category: feat.category,
            accessType: feat.accessType,
            defaultAddonPriceInr: feat.defaultAddonPriceInr,
            billingCycle: feat.billingCycle,
            rolloutStage: feat.rolloutStage,
            supportedModules: resolveFeatureSupportedModules(feat),
            sortOrder: feat.sortOrder ?? 0,
            updatedAt: now,
          },
          $setOnInsert: {
            key: feat.key,
            createdAt: now,
          },
        },
        { upsert: true },
      );
    }

    const planCol = targetDb.collection("plancatalogs");
    for (const plan of plans) {
      const existing =
        (await planCol.findOne({ key: plan.key }, { projection: { _id: 1 } })) ||
        (await planCol.findOne({ name: plan.name }, { projection: { _id: 1 } }));

      const fields = {
        name: plan.name,
        description: plan.description || "",
        tenantPlanType: plan.tenantPlanType,
        durationDays: plan.durationDays ?? 365,
        defaultPriceInr: plan.defaultPriceInr ?? 0,
        bundledFeatures: plan.bundledFeatures || [],
        enabledModules: resolveTenantModules({ enabledModules: plan.enabledModules }),
        sortOrder: plan.sortOrder ?? 99,
        isActive: Boolean(plan.isActive),
        updatedAt: now,
      };

      if (existing) {
        await planCol.updateOne({ _id: existing._id }, { $set: fields });
      } else {
        await planCol.insertOne({
          key: plan.key,
          ...fields,
          createdAt: now,
        });
      }
    }

    await targetDb
      .collection<{ _id: string; appliedAt: Date }>("_migrations")
      .updateOne(
        { _id: CATALOG_SYNC_MIGRATION_ID },
        { $setOnInsert: { _id: CATALOG_SYNC_MIGRATION_ID, appliedAt: now } },
        { upsert: true },
      );

    await recordAdminAuditLog({
      adminId: session.adminId,
      adminEmail: session.email,
      action: "update_catalog",
      metadata: {
        type: "sync_to_target_db",
        targetDb: targetConn.name || target.label,
        plansCount: plans.length,
        featuresCount: features.length,
      },
    });

    return {
      success: true,
      plansSynced: plans.length,
      featuresSynced: features.length,
      targetDbName: targetConn.name || target.label,
    };
  } catch (err) {
    console.error("[syncCatalogToTargetDbAction] Error:", err);
    return {
      success: false,
      error: "Failed to sync catalog to target database.",
    };
  } finally {
    if (targetConn) {
      await targetConn.close().catch(() => {});
    }
  }
}

export async function refundSubscriptionEventAction(rawInput: unknown) {
  try {
    const session = await getHqSession();
    if (!session || session.role !== "superadmin") {
      return { success: false, error: "Unauthorized." };
    }

    const parsed = hqRefundEventSchema.safeParse(rawInput);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || "Invalid refund request.",
      };
    }

    const data = parsed.data;
    await connectToDatabase();

    const original = await SubscriptionEvent.findById(data.eventId);
    if (!original) {
      return { success: false, error: "Original transaction not found." };
    }
    if (original.action === "refunded") {
      return { success: false, error: "Cannot refund an already-refunded entry." };
    }

    const originalPaid = Number(original.amountPaid || 0);
    if (originalPaid <= 0) {
      return { success: false, error: "Only paid transactions (> ₹0) can be refunded." };
    }

    // Atomically claim refundable balance to prevent concurrent double-refunds
    const updatedOriginal = await SubscriptionEvent.findOneAndUpdate(
      {
        _id: original._id,
        $expr: {
          $lte: [
            { $add: [{ $ifNull: ["$refundedAmountInr", 0] }, data.refundAmount] },
            originalPaid,
          ],
        },
      },
      { $inc: { refundedAmountInr: data.refundAmount } },
      { returnDocument: "after" },
    );

    if (!updatedOriginal) {
      const remaining = Math.max(0, originalPaid - Number(original.refundedAmountInr || 0));
      return {
        success: false,
        error: `Refund exceeds remaining refundable balance (₹${remaining.toLocaleString("en-IN")}).`,
      };
    }

    const [tenant, user] = await Promise.all([
      Tenant.findById(original.tenantId),
      User.findOne({ tenantId: original.tenantId }).select("ownerEmail").lean(),
    ]);

    if (!tenant) {
      return { success: false, error: "Associated salon not found." };
    }

    let rolledBackExpiry: Date | null = tenant.planExpiresAt || null;
    let suspendedNow = false;

    if (data.planAction === "suspend_salon") {
      tenant.status = "suspended";
      tenant.suspendedReason = "refunded";
      if (tenant.pendingPlan?.eventId?.toString() === original._id.toString()) {
        tenant.pendingPlan = null;
      }
      suspendedNow = true;
    } else if (data.planAction === "rollback_days") {
      if (tenant.pendingPlan?.eventId?.toString() === original._id.toString()) {
        tenant.pendingPlan = null;
      } else if (original.durationDays && original.durationDays > 0) {
        const rollback = calculateRefundExpiryRollback({
          currentExpiresAt: tenant.planExpiresAt,
          rollbackDays: original.durationDays,
        });
        tenant.planExpiresAt = rollback.nextExpiresAt;
        rolledBackExpiry = rollback.nextExpiresAt;
        if (rollback.shouldSuspend) {
          tenant.status = "suspended";
          tenant.suspendedReason = "refunded";
          suspendedNow = true;
        }
      }
    } else if (data.planAction === "disable_addon" && original.featureKey) {
      if (!tenant.features) tenant.features = new Map();
      const entitlement = {
        enabled: false,
        source: "manual" as const,
        note: `Disabled on refund: ${data.reason}`,
        updatedBy: session.email,
        updatedAt: new Date(),
      };
      const maybeMap = tenant.features as unknown as {
        set?: (k: string, v: unknown) => void;
      };
      if (typeof maybeMap.set === "function") {
        maybeMap.set(original.featureKey, entitlement);
      } else {
        (tenant.features as Record<string, unknown>)[original.featureKey] = entitlement;
      }
      tenant.markModified("features");
    }

    await tenant.save();

    if (suspendedNow) {
      await User.updateOne(
        { tenantId: tenant._id },
        { $set: { ownerActiveSessionId: null, staffActiveSessionId: null } },
      );
      try {
        const { triggerTenantEvent } = await import("@/lib/realtime/pusher-server");
        await triggerTenantEvent({
          tenantId: tenant._id.toString(),
          event: "tenant_suspended",
          data: {
            reason: "refunded",
            message: "Subscription was refunded and counter access has been paused.",
          },
        });
      } catch (pusherErr) {
        console.warn("[refundSubscriptionEventAction] Suspend Pusher failed:", pusherErr);
      }
    } else if (data.planAction === "disable_addon" && original.featureKey) {
      try {
        const { triggerTenantEvent } = await import("@/lib/realtime/pusher-server");
        await triggerTenantEvent({
          tenantId: tenant._id.toString(),
          event: "features_updated",
          data: { featureKey: original.featureKey, enabled: false },
        });
      } catch {}
    }

    const policyLabels = {
      duplicate_payment: "Duplicate Payment",
      over_collection: "Over-Collection / Billing Error",
      unactivated_error: "Technical / Unactivated Error",
    } as const;
    const policyPrefix = `[${policyLabels[data.policyExceptionType]}]`;

    await SubscriptionEvent.create({
      tenantId: tenant._id,
      action: "refunded",
      planType: tenant.planType,
      planKey: original.planKey || tenant.planKey || null,
      previousPlanType: original.planType,
      featureKey: original.featureKey || null,
      relatedEventId: original._id,
      periodStart: new Date(),
      periodEnd: rolledBackExpiry,
      durationDays: original.durationDays ?? null,
      amountPaid: data.refundAmount,
      paymentMode: data.paymentMode,
      paymentNote: `${policyPrefix} ${data.reason}`.slice(0, 300),
      recordedBy: session.email,
    });

    await recordAdminAuditLog({
      adminId: session.adminId,
      adminEmail: session.email,
      action: "refund_salon",
      tenantId: tenant._id.toString(),
      tenantName: tenant.name,
      tenantCode: tenant.tenantCode || null,
      reason: `${policyPrefix} ${data.reason}`,
      metadata: {
        originalEventId: original._id.toString(),
        policyExceptionType: data.policyExceptionType,
        refundAmount: data.refundAmount,
        planAction: data.planAction,
      },
    });

    if (data.sendEmailNotice && user?.ownerEmail) {
      const { html, text } = renderNotificationEmail({
        salonName: tenant.name,
        title: "Subscription Refund Processed",
        message: `A refund of ₹${data.refundAmount.toLocaleString("en-IN")} (${data.paymentMode.replace("_", " ").toUpperCase()}) has been recorded for ${tenant.name}.\n\nReason: ${data.reason}${suspendedNow ? "\nAccount access has been paused accordingly." : ""}`,
      });
      sendBillingEmail({
        to: user.ownerEmail,
        subject: `Subscription Refund Processed — Galla`,
        html,
        text,
        tags: ["billing", "refund"],
      }).catch((err) => console.warn("[refundSubscriptionEventAction] Email failed:", err));
    }

    revalidatePath("/hq");
    revalidatePath("/hq/salons");
    revalidatePath("/hq/subscriptions");
    return { success: true };
  } catch (err) {
    console.error("[refundSubscriptionEventAction] Error:", err);
    return { success: false, error: "Failed to process subscription refund." };
  }
}

function formatInrSafe(val: unknown): string | null {
  const num = typeof val === "number" ? val : Number(val);
  return Number.isFinite(num) ? `₹${num.toLocaleString("en-IN")}` : null;
}

function formatAdminAuditSummary(log: {
  action: string;
  reason?: string | null;
  metadata?: Record<string, unknown> | null;
}): string | null {
  const m = log.metadata || {};
  switch (log.action) {
    case "update_catalog": {
      const label = String(m.name || m.key || "").trim();
      if (m.type === "plan_deleted") {
        return label ? `Deleted plan "${label}"` : "Deleted plan";
      }
      if (m.type === "plan") {
        const nextPrice = formatInrSafe(m.defaultPriceInr);
        const prevPrice =
          m.previousPriceInr !== undefined && m.previousPriceInr !== null
            ? formatInrSafe(m.previousPriceInr)
            : null;
        const pricePart =
          prevPrice && nextPrice && prevPrice !== nextPrice
            ? `${prevPrice} → ${nextPrice}`
            : nextPrice;
        const durPart =
          typeof m.durationDays === "number" ? `${m.durationDays}d` : null;
        const parts = [pricePart, durPart].filter(Boolean).join(" · ");
        return `Plan "${label || "Unknown"}"${parts ? `: ${parts}` : ""}`;
      }
      if (m.type === "feature") {
        const nextPrice = formatInrSafe(m.defaultAddonPriceInr);
        const prevPrice =
          m.previousPriceInr !== undefined && m.previousPriceInr !== null
            ? formatInrSafe(m.previousPriceInr)
            : null;
        const pricePart =
          prevPrice && nextPrice && prevPrice !== nextPrice
            ? `${prevPrice} → ${nextPrice}`
            : nextPrice;
        const modePart = m.accessType ? String(m.accessType).replace(/_/g, " ") : null;
        const parts = [pricePart, modePart].filter(Boolean).join(" · ");
        return `Add-on "${label || "Unknown"}"${parts ? `: ${parts}` : ""}`;
      }
      return label ? `Updated catalog: ${label}` : null;
    }
    case "recharge_salon": {
      const amt = formatInrSafe(m.amountPaid);
      const mode = m.paymentMode ? String(m.paymentMode).replace(/_/g, " ").toUpperCase() : null;
      const plan = m.planKey ? `Plan ${String(m.planKey)}` : null;
      return [plan, amt, mode].filter(Boolean).join(" · ") || null;
    }
    case "toggle_feature": {
      const fk = m.featureKey ? String(m.featureKey) : "Add-on";
      const state = m.enabled === true ? "Enabled" : m.enabled === false ? "Disabled" : "";
      const fee = m.priceOverrideInr !== null && m.priceOverrideInr !== undefined
        ? formatInrSafe(m.priceOverrideInr)
        : null;
      return `${fk} → ${state}${fee ? ` (${fee})` : ""}`.trim();
    }
    case "provision_salon": {
      const plan = String(m.planKey || m.planType || "");
      const addons = Array.isArray(m.selectedAddonKeys) ? m.selectedAddonKeys.length : 0;
      const parts = [plan ? `Plan: ${plan}` : null, addons > 0 ? `${addons} add-on(s)` : null];
      return parts.filter(Boolean).join(" · ") || null;
    }
    case "update_plan": {
      if (m.enabledModules && typeof m.enabledModules === "object") {
        const mods = m.enabledModules as { shop?: boolean; academy?: boolean };
        const names = [mods.shop ? "Shop" : null, mods.academy ? "Academy" : null].filter(Boolean);
        return `Workspace modules → ${names.join(" + ") || "None"}`;
      }
      const planTransition =
        m.previousPlanType && m.planType
          ? `${String(m.previousPlanType)} → ${String(m.planType)}`
          : null;
      const statusPart = m.status ? `Status: ${String(m.status)}` : null;
      return [planTransition, statusPart].filter(Boolean).join(" · ") || null;
    }
    case "refund_salon": {
      const amt = formatInrSafe(m.refundAmount);
      const act = m.planAction ? String(m.planAction).replace(/_/g, " ") : null;
      return [amt ? `Refunded ${amt}` : null, act].filter(Boolean).join(" · ") || null;
    }
    case "referral_reward": {
      const refName = m.referredTenantName ? String(m.referredTenantName) : null;
      const days = typeof m.rewardDays === "number" ? `+${m.rewardDays}d` : null;
      return [days, refName ? `Referred ${refName}` : null].filter(Boolean).join(" · ") || null;
    }
    case "update_whatsapp_config": {
      const state = m.enabled ? "Enabled" : "Paused";
      const tokenNote = m.rotatedToken ? " · Token updated" : "";
      return `Meta WABA ${state}${tokenNote}`;
    }
    case "update_legal_settings": {
      const parts = [
        m.udyamNumber ? `Udyam ${String(m.udyamNumber)}` : null,
        m.jurisdictionCity ? String(m.jurisdictionCity) : null,
        m.isGstRegistered ? "GST registered" : null,
      ];
      return parts.filter(Boolean).join(" · ") || null;
    }
    case "generate_legal_document": {
      const ref = m.docRef ? String(m.docRef) : null;
      const amt = m.amount !== null && m.amount !== undefined ? formatInrSafe(m.amount) : null;
      const label = m.docType === "agreement" ? "B2B Agreement" : "Commercial Bill";
      return [label, ref, amt].filter(Boolean).join(" · ");
    }
    case "hard_delete_salon": {
      const counts = (m.deletedCounts || {}) as Record<string, unknown>;
      const orders = typeof counts.orders === "number" ? `${counts.orders} orders` : null;
      const customers = typeof counts.customers === "number" ? `${counts.customers} customers` : null;
      return [orders, customers].filter(Boolean).join(", ") || null;
    }
    default:
      return null;
  }
}

export async function getHqAuditLogsAction() {
  try {
    const session = await getHqSession();
    if (!session) return { success: false, error: "Unauthorized." };

    await connectToDatabase();
    const [logs, admins] = await Promise.all([
      AdminAuditLog.find().sort({ createdAt: -1 }).limit(150).lean(),
      SuperAdmin.find().select("email name").lean(),
    ]);

    const nameByEmail = new Map(
      admins.map((a) => [a.email.toLowerCase(), a.name]),
    );

    return {
      success: true,
      logs: logs.map((l) => ({
        _id: l._id.toString(),
        adminEmail: l.adminEmail,
        adminName: nameByEmail.get(l.adminEmail.toLowerCase()) || null,
        action: l.action,
        tenantName: l.tenantName || null,
        tenantCode: l.tenantCode || null,
        reason: l.reason || null,
        detailSummary: formatAdminAuditSummary({
          action: l.action,
          reason: l.reason,
          metadata: l.metadata as Record<string, unknown> | null,
        }),
        ipAddress: l.ipAddress || null,
        createdAt: l.createdAt ? new Date(l.createdAt).toISOString() : "",
      })),
    };
  } catch (err) {
    console.error("[getHqAuditLogsAction] Error:", err);
    return { success: false, error: "Failed to load admin audit trail." };
  }
}

// ─── Legal Profile & Client Document Generation ──────────────────────────────

export async function getProviderLegalSettingsAction(): Promise<{
  success: boolean;
  settings?: ProviderLegalEntityConfig;
  error?: string;
}> {
  try {
    const session = await getHqSession();
    if (!session) return { success: false, error: "Unauthorized." };

    const settings = await getProviderLegalSettings();
    return { success: true, settings };
  } catch (err) {
    console.error("[getProviderLegalSettingsAction] Error:", err);
    return { success: false, error: "Failed to load provider legal profile." };
  }
}

export async function updateProviderLegalSettingsAction(rawInput: unknown) {
  try {
    const session = await getHqSession();
    if (!session || session.role !== "superadmin") {
      return { success: false, error: "Unauthorized." };
    }

    const parsed = hqLegalSettingsSchema.safeParse(rawInput);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || "Invalid legal settings.",
      };
    }

    const data = parsed.data;
    if (data.isGstRegistered && !data.gstin) {
      return {
        success: false,
        error: "Please enter a GSTIN or turn off GST Registered.",
      };
    }

    await connectToDatabase();
    await ProviderLegalSettings.findOneAndUpdate(
      { key: "default" },
      {
        $set: {
          firmName: data.firmName,
          legalForm: data.legalForm,
          udyamNumber: data.udyamNumber,
          registeredAddress: data.registeredAddress,
          authorisedPartnerName: data.authorisedPartnerName,
          grievanceOfficerName: data.grievanceOfficerName,
          jurisdictionCity: data.jurisdictionCity,
          contactEmail: data.contactEmail,
          isGstRegistered: data.isGstRegistered,
          gstin: data.isGstRegistered ? data.gstin : "",
          updatedBy: session.email,
        },
      },
      { upsert: true, new: true },
    );

    await recordAdminAuditLog({
      adminId: session.adminId,
      adminEmail: session.email,
      action: "update_legal_settings",
      metadata: {
        udyamNumber: data.udyamNumber,
        jurisdictionCity: data.jurisdictionCity,
        isGstRegistered: data.isGstRegistered,
      },
    });

    revalidatePath("/hq/settings");
    revalidatePath("/privacy");
    revalidatePath("/terms");
    revalidatePath("/refund-policy");

    return { success: true };
  } catch (err) {
    console.error("[updateProviderLegalSettingsAction] Error:", err);
    return { success: false, error: "Failed to save provider legal profile." };
  }
}

export async function getHqDocumentGeneratorContextAction(tenantId: string) {
  try {
    const session = await getHqSession();
    if (!session) return { success: false, error: "Unauthorized." };

    await connectToDatabase();
    await ensureCatalogSeeded();

    const year = new Date().getFullYear();
    const tenant = await findTenantByIdentifier(tenantId);
    if (!tenant) {
      return { success: false, error: "Salon not found." };
    }

    const [provider, user, events, plans, features] =
      await Promise.all([
        getProviderLegalSettings(),
        User.findOne({ tenantId: tenant._id }).select("ownerEmail").lean(),
        SubscriptionEvent.find({ tenantId: tenant._id })
          .sort({ createdAt: -1 })
          .limit(30)
          .lean(),
        PlanCatalog.find().lean(),
        FeatureCatalog.find().lean(),
      ]);

    const planMap = new Map(plans.map((p) => [p.key, p]));
    const effectivePlanKey = resolveEffectivePlanKey({
      planType: tenant.planType,
      planKey: tenant.planKey,
      availablePlanKeys: Array.from(planMap.keys()),
    });
    const planDoc = planMap.get(effectivePlanKey) || null;
    const featureNamesByKey = new Map(features.map((f) => [f.key, f.name]));
    const resolved = resolveTenantFeatures({
      tenant,
      catalogFeatures: features,
      planBundledKeys: planDoc?.bundledFeatures ?? [],
    });
    const allEnabledEntries = Object.values(resolved).filter(
      (entry) => entry.enabled && entry.source !== "core",
    );
    const activeAddonEntries = allEnabledEntries.filter(
      (entry) => entry.source !== "plan",
    );
    const activeAddonKeys = allEnabledEntries.map((entry) => entry.key);
    const activeAddons = activeAddonEntries.map(
      (entry) => featureNamesByKey.get(entry.key) || entry.key,
    );

    const clientPlans = plans
      .filter((p) => p.isActive)
      .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))
      .map((p) => ({
        key: p.key,
        name: p.name,
        tenantPlanType: p.tenantPlanType,
        durationDays: p.durationDays ?? null,
        defaultPriceInr: p.defaultPriceInr ?? 0,
        bundledFeatures: p.bundledFeatures || [],
        enabledModules: resolveTenantModules({ enabledModules: p.enabledModules }),
      }));

    const clientFeatures = features
      .filter((f) => f.accessType !== "core_all")
      .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))
      .map((f) => ({
        key: f.key,
        name: f.name,
        accessType: f.accessType,
        defaultAddonPriceInr: f.defaultAddonPriceInr ?? 0,
        billingCycle: f.billingCycle,
        supportedModules: resolveFeatureSupportedModules(f),
      }));

    const eligiblePaidEvents = events.filter((ev) =>
      isPaidDocumentEligibleEvent({
        action: ev.action,
        planType: ev.planType,
        amountPaid: ev.amountPaid ?? null,
      }),
    );

    let masterAgreementRef = tenant.masterAgreementRef || null;
    let masterAgreementEffectiveDate = tenant.masterAgreementEffectiveDate
      ? new Date(tenant.masterAgreementEffectiveDate)
      : null;

    if (eligiblePaidEvents.length > 0) {
      const oldestPaid = eligiblePaidEvents[eligiblePaidEvents.length - 1];
      const masterAgr = await ensureSalonMasterAgreementRef({
        tenantId: tenant._id,
        existingMasterRef: masterAgreementRef,
        existingEffectiveDate: masterAgreementEffectiveDate,
        effectiveDate: oldestPaid.createdAt
          ? new Date(oldestPaid.createdAt)
          : new Date(),
      });
      masterAgreementRef = masterAgr.agreementRef;
      masterAgreementEffectiveDate = masterAgr.effectiveDate;

      for (const ev of eligiblePaidEvents) {
        if (!ev.receiptRef || ev.agreementRef !== masterAgreementRef) {
          const evYear = ev.createdAt ? new Date(ev.createdAt).getFullYear() : year;
          const nextRec = ev.receiptRef || (await allocateReceiptRef(evYear));
          await SubscriptionEvent.updateOne(
            { _id: ev._id },
            { $set: { agreementRef: masterAgreementRef, receiptRef: nextRec } },
          );
          ev.agreementRef = masterAgreementRef;
          ev.receiptRef = nextRec;
        }
      }
    }

    return {
      success: true,
      provider,
      plansCatalog: clientPlans,
      featuresCatalog: clientFeatures,
      salon: {
        _id: tenant._id.toString(),
        slug: tenant.slug,
        name: tenant.name,
        tenantCode: tenant.tenantCode || "",
        phone: tenant.phone || "",
        address: tenant.address || "",
        gstin: tenant.gstin || "",
        ownerEmail: user?.ownerEmail || "",
        planKey: effectivePlanKey,
        planName:
          planDoc?.name ||
          tenant.planKey ||
          tenant.planType,
        planType: tenant.planType,
        planExpiresAt: tenant.planExpiresAt
          ? new Date(tenant.planExpiresAt).toISOString()
          : null,
        enabledModules: resolveTenantModules(tenant),
        masterAgreementRef,
        masterAgreementEffectiveDate: masterAgreementEffectiveDate
          ? masterAgreementEffectiveDate.toISOString()
          : null,
        createdAt: tenant.createdAt
          ? new Date(tenant.createdAt).toISOString()
          : new Date().toISOString(),
        enabledAddonKeys: activeAddonKeys,
        activeAddonsSummary: activeAddons.join(", ") || "None",
      },
      suggestedAgreementRef: masterAgreementRef || "",
      suggestedReceiptRef: "",
      events: eligiblePaidEvents.map((ev) => ({
        _id: ev._id.toString(),
        action: ev.action,
        planType: ev.planType,
        planKey: ev.planKey || null,
        planName:
          (ev.planKey ? planMap.get(ev.planKey)?.name : null) ||
          (ev.featureKey ? featureNamesByKey.get(ev.featureKey) : null) ||
          ev.planKey ||
          ev.planType,
        featureKey: ev.featureKey || null,
        addonKeys: Array.isArray(ev.addonKeys) ? ev.addonKeys : [],
        agreementRef: ev.agreementRef || null,
        receiptRef: ev.receiptRef || null,
        documentMeta: ev.documentMeta || null,
        periodStart: ev.periodStart ? new Date(ev.periodStart).toISOString() : "",
        periodEnd: ev.periodEnd ? new Date(ev.periodEnd).toISOString() : null,
        amountPaid: typeof ev.amountPaid === "number" ? ev.amountPaid : null,
        paymentMode: ev.paymentMode || null,
        paymentNote: ev.paymentNote || null,
        createdAt: ev.createdAt ? new Date(ev.createdAt).toISOString() : "",
      })),
    };
  } catch (err) {
    console.error("[getHqDocumentGeneratorContextAction] Error:", err);
    return { success: false, error: "Failed to load document generator data." };
  }
}

export async function recordGeneratedDocumentAction(rawInput: unknown) {
  try {
    const session = await getHqSession();
    if (!session || session.role !== "superadmin") {
      return { success: false, error: "Unauthorized." };
    }

    const parsed = hqGenerateDocumentAuditSchema.safeParse(rawInput);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || "Invalid document payload.",
      };
    }

    const { tenantId, docType, docRef, eventId, amount } = parsed.data;
    await connectToDatabase();

    const tenant = await Tenant.findById(tenantId)
      .select("name tenantCode")
      .lean();
    if (!tenant) {
      return { success: false, error: "Salon not found." };
    }

    await recordAdminAuditLog({
      adminId: session.adminId,
      adminEmail: session.email,
      action: "generate_legal_document",
      tenantId,
      tenantName: tenant.name,
      tenantCode: tenant.tenantCode || null,
      reason: `Downloaded ${docType === "agreement" ? "B2B Agreement" : "Commercial Bill"} (${docRef})`,
      metadata: {
        docType,
        docRef,
        eventId: eventId || null,
        amount: typeof amount === "number" ? amount : null,
      },
    });

    return { success: true };
  } catch (err) {
    console.error("[recordGeneratedDocumentAction] Error:", err);
    return { success: false, error: "Failed to log generated document." };
  }
}

export async function saveSubscriptionDocumentMetaAction(rawInput: unknown) {
  try {
    const session = await getHqSession();
    if (!session || session.role !== "superadmin") {
      return { success: false, error: "Unauthorized." };
    }

    const parsed = hqSaveDocumentMetaSchema.safeParse(rawInput);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || "Invalid document details.",
      };
    }

    const { eventId, agreementRef, receiptRef, addonKeys, documentMeta } = parsed.data;
    await connectToDatabase();

    const ev = await SubscriptionEvent.findById(eventId);
    if (!ev) {
      return { success: false, error: "Subscription transaction not found." };
    }
    if (
      !isPaidDocumentEligibleEvent({
        action: ev.action,
        planType: ev.planType,
        amountPaid: ev.amountPaid ?? null,
      })
    ) {
      return {
        success: false,
        error: "Bills and Agreements are only available for paid transactions.",
      };
    }

    if (agreementRef) {
      ev.agreementRef = agreementRef;
      await Promise.all([
        Tenant.updateOne(
          { _id: ev.tenantId },
          { $set: { masterAgreementRef: agreementRef } },
        ),
        SubscriptionEvent.updateMany(
          { tenantId: ev.tenantId, agreementRef: { $nin: [null, ""] } },
          { $set: { agreementRef } },
        ),
      ]);
    }
    if (receiptRef) ev.receiptRef = receiptRef;
    if (Array.isArray(addonKeys)) {
      ev.addonKeys = addonKeys;
      ev.markModified("addonKeys");
    }
    ev.documentMeta = {
      ...(ev.documentMeta && typeof ev.documentMeta === "object"
        ? ev.documentMeta
        : {}),
      ...documentMeta,
    };
    ev.markModified("documentMeta");
    await ev.save();

    return { success: true };
  } catch (err) {
    console.error("[saveSubscriptionDocumentMetaAction] Error:", err);
    return { success: false, error: "Failed to save document edits." };
  }
}

export async function saveTenantWhatsappConfigAction(rawInput: unknown) {
  try {
    const session = await getHqSession();
    if (!session || session.role !== "superadmin") {
      return { success: false, error: "Unauthorized." };
    }

    const parsed = hqSaveWhatsappConfigSchema.safeParse(rawInput);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || "Invalid WhatsApp configuration.",
      };
    }

    const data = parsed.data;
    await connectToDatabase();
    const tenant = await Tenant.findById(data.tenantId).select(
      "+whatsappConfig.encryptedAccessToken",
    );
    if (!tenant) {
      return { success: false, error: "Salon not found." };
    }

    const nextEncryptedToken = data.accessToken.trim()
      ? encryptSecretToken(data.accessToken.trim())
      : tenant.whatsappConfig?.encryptedAccessToken || null;

    if (data.enabled) {
      if (!data.wabaId.trim() || !data.phoneNumberId.trim()) {
        return {
          success: false,
          error: "WABA ID and Phone Number ID are required before enabling.",
        };
      }
      if (!nextEncryptedToken) {
        return {
          success: false,
          error: "A permanent Meta System User Access Token is required.",
        };
      }
      if (!data.textTemplateName.trim()) {
        return {
          success: false,
          error: "Text offer template name is required.",
        };
      }
    }

    tenant.whatsappConfig = {
      enabled: data.enabled,
      wabaId: data.wabaId.trim() || null,
      phoneNumberId: data.phoneNumberId.trim() || null,
      displayPhoneNumber: data.displayPhoneNumber.trim() || null,
      encryptedAccessToken: nextEncryptedToken,
      textTemplateName: data.textTemplateName.trim() || "salon_offer_text",
      imageTemplateName: data.imageTemplateName.trim() || "salon_offer_image",
      festivalTextTemplateName:
        data.festivalTextTemplateName.trim() || "salon_festival_greeting",
      festivalImageTemplateName:
        data.festivalImageTemplateName.trim() || "salon_festival_poster",
      academyRescheduleTemplateName:
        data.academyRescheduleTemplateName.trim() || "academy_batch_reschedule",
      academyHolidayTemplateName:
        data.academyHolidayTemplateName.trim() || "academy_holiday_notice",
      templateLanguage: data.templateLanguage.trim() || "en",
      connectedAt:
        data.enabled && !tenant.whatsappConfig?.connectedAt
          ? new Date()
          : tenant.whatsappConfig?.connectedAt || (data.enabled ? new Date() : null),
    };
    await tenant.save();

    await recordAdminAuditLog({
      adminId: session.adminId,
      adminEmail: session.email,
      action: "update_whatsapp_config",
      tenantId: tenant._id.toString(),
      tenantName: tenant.name,
      tenantCode: tenant.tenantCode || null,
      metadata: {
        enabled: data.enabled,
        wabaId: data.wabaId.trim() || null,
        phoneNumberId: data.phoneNumberId.trim() || null,
        rotatedToken: Boolean(data.accessToken.trim()),
      },
    });

    revalidatePath("/hq/salons");
    revalidatePath("/dashboard");
    revalidatePath("/academy");
    return { success: true };
  } catch (err) {
    console.error("[saveTenantWhatsappConfigAction] Error:", err);
    return { success: false, error: "Failed to save WhatsApp configuration." };
  }
}

function maskAiApiKey(rawKey: string): string {
  const k = rawKey.trim();
  if (k.length <= 8) return `••••${k.slice(-3)}`;
  return `${k.slice(0, 4)}••••${k.slice(-4)}`;
}

export async function saveTenantTelegramAiConfigAction(rawInput: unknown) {
  try {
    const session = await getHqSession();
    if (!session || session.role !== "superadmin") {
      return { success: false, error: "Unauthorized." };
    }

    const parsed = hqSaveTelegramAiConfigSchema.safeParse(rawInput);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || "Invalid Telegram AI configuration.",
      };
    }

    const data = parsed.data;
    await connectToDatabase();
    const tenant = await Tenant.findById(data.tenantId)
      .select("name tenantCode +telegramBot.apiSlots")
      .lean();
    if (!tenant) {
      return { success: false, error: "Salon not found." };
    }

    const prevMap = new Map(
      (tenant.telegramBot?.apiSlots || []).map((s) => [s.slotId, s]),
    );

    const pendingSlots: Array<{
      slotId: string;
      provider: (typeof data.slots)[number]["provider"];
      label: string | null;
      model: string | null;
      apiKeyEncrypted: string;
      keyPreview: string;
      rawKeyToVerify: string | null;
      prevStatus: "untested" | "ok" | "rate_limited" | "invalid";
      prevError: string | null;
      prevCheckedAt: Date | null;
    }> = [];

    for (const slot of data.slots) {
      const prev = prevMap.get(slot.slotId);
      const rawKey = slot.apiKey.trim();
      const encryptedKey = rawKey
        ? encryptSecretToken(rawKey)
        : prev?.apiKeyEncrypted || null;

      if (!encryptedKey) {
        return {
          success: false,
          error: `Enter an API key for slot "${slot.label || slot.provider}" or remove it.`,
        };
      }

      const keyChanged = Boolean(rawKey);
      pendingSlots.push({
        slotId: slot.slotId,
        provider: slot.provider,
        label: slot.label.trim() || null,
        model: slot.model.trim() || null,
        apiKeyEncrypted: encryptedKey,
        keyPreview: rawKey ? maskAiApiKey(rawKey) : prev?.keyPreview || "Saved Key",
        rawKeyToVerify: keyChanged ? rawKey : null,
        prevStatus: prev?.lastStatus || "untested",
        prevError: prev?.lastError || null,
        prevCheckedAt: prev?.lastCheckedAt || null,
      });
    }

    if (data.aiMode === "client_byok" && pendingSlots.length === 0) {
      return {
        success: false,
        error: "Add at least one API key before enabling Client BYOK mode.",
      };
    }

    // Auto-verify newly entered/rotated keys in parallel so status shows immediately after Save
    const now = new Date();
    const nextSlots = await Promise.all(
      pendingSlots.map(async (s) => {
        if (!s.rawKeyToVerify) {
          return {
            slotId: s.slotId,
            provider: s.provider,
            label: s.label,
            model: s.model,
            apiKeyEncrypted: s.apiKeyEncrypted,
            keyPreview: s.keyPreview,
            lastStatus: s.prevStatus,
            lastError: s.prevError,
            lastCheckedAt: s.prevCheckedAt,
          };
        }
        const check = await testSingleAiApiKey({
          provider: s.provider,
          apiKey: s.rawKeyToVerify,
          model: s.model,
        });
        return {
          slotId: s.slotId,
          provider: s.provider,
          label: s.label,
          model: s.model,
          apiKeyEncrypted: s.apiKeyEncrypted,
          keyPreview: s.keyPreview,
          lastStatus: check.status,
          lastError: check.ok ? null : check.message,
          lastCheckedAt: now,
        };
      }),
    );

    await Tenant.updateOne(
      { _id: tenant._id },
      {
        $set: {
          "telegramBot.aiMode": data.aiMode,
          "telegramBot.aiDailyLimit": data.aiDailyLimit ?? null,
          "telegramBot.apiSlots": nextSlots,
        },
      },
    );

    await resetTelegramAiRateLimitAsync(tenant._id.toString());

    await recordAdminAuditLog({
      adminId: session.adminId,
      adminEmail: session.email,
      action: "update_telegram_ai_config",
      tenantId: tenant._id.toString(),
      tenantName: tenant.name,
      tenantCode: tenant.tenantCode || null,
      metadata: {
        aiMode: data.aiMode,
        aiDailyLimit: data.aiDailyLimit ?? null,
        slotsCount: nextSlots.length,
        providers: nextSlots.map((s) => s.provider),
      },
    });

    revalidatePath("/hq/salons");
    revalidatePath("/dashboard");
    revalidatePath("/academy");
    return { success: true };
  } catch (err) {
    console.error("[saveTenantTelegramAiConfigAction] Error:", err);
    return { success: false, error: "Failed to save Telegram AI settings." };
  }
}

export async function testTenantTelegramAiSlotAction(rawInput: unknown) {
  try {
    const session = await getHqSession();
    if (!session || session.role !== "superadmin") {
      return { success: false, error: "Unauthorized." };
    }

    const parsed = hqTestTelegramAiSlotSchema.safeParse(rawInput);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || "Invalid AI key test payload.",
      };
    }

    const data = parsed.data;
    await connectToDatabase();
    const tenant = await Tenant.findById(data.tenantId)
      .select("+telegramBot.apiSlots")
      .lean();
    if (!tenant) {
      return { success: false, error: "Salon not found." };
    }

    const existingSlot = data.slotId
      ? (tenant.telegramBot?.apiSlots || []).find((s) => s.slotId === data.slotId)
      : undefined;

    let apiKey = data.apiKey.trim();
    if (!apiKey && existingSlot?.apiKeyEncrypted) {
      apiKey = decryptSecretToken(existingSlot.apiKeyEncrypted);
    }
    if (!apiKey) {
      return { success: false, error: "Enter or save an API key first." };
    }

    const testRes = await testSingleAiApiKey({
      provider: data.provider,
      apiKey,
      model: data.model.trim() || null,
    });

    if (existingSlot && !data.apiKey.trim()) {
      await Tenant.updateOne(
        { _id: tenant._id, "telegramBot.apiSlots.slotId": existingSlot.slotId },
        {
          $set: {
            "telegramBot.apiSlots.$.lastStatus": testRes.status,
            "telegramBot.apiSlots.$.lastError": testRes.ok ? null : testRes.message,
            "telegramBot.apiSlots.$.lastCheckedAt": new Date(),
          },
        },
      ).catch(() => {});
    }

    return {
      success: testRes.ok,
      status: testRes.status,
      message: testRes.message,
      error: testRes.ok ? undefined : testRes.message,
    };
  } catch (err) {
    console.error("[testTenantTelegramAiSlotAction] Error:", err);
    return { success: false, error: "Failed to test API key." };
  }
}

export async function testTenantWhatsappConfigAction(rawInput: unknown) {
  try {
    const session = await getHqSession();
    if (!session || session.role !== "superadmin") {
      return { success: false, error: "Unauthorized." };
    }

    const parsed = hqTestWhatsappConfigSchema.safeParse(rawInput);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || "Invalid test details.",
      };
    }

    const data = parsed.data;
    const toPhoneDigits = normalizeWhatsAppPhone(data.testPhone);
    if (!toPhoneDigits) {
      return {
        success: false,
        error: "Enter a valid phone number (e.g. +91 9876543210).",
      };
    }

    await connectToDatabase();
    const tenant = await Tenant.findById(data.tenantId)
      .select("name +whatsappConfig.encryptedAccessToken whatsappConfig.phoneNumberId whatsappConfig.templateLanguage")
      .lean();
    if (!tenant) {
      return { success: false, error: "Salon not found." };
    }

    const phoneNumberId =
      data.phoneNumberId.trim() || tenant.whatsappConfig?.phoneNumberId || "";
    if (!phoneNumberId) {
      return {
        success: false,
        error: "Phone Number ID is missing. Enter it first.",
      };
    }

    let accessToken = data.accessToken.trim();
    if (!accessToken && tenant.whatsappConfig?.encryptedAccessToken) {
      accessToken = decryptSecretToken(tenant.whatsappConfig.encryptedAccessToken);
    }
    if (!accessToken) {
      return {
        success: false,
        error: "Meta Access Token is missing. Enter or save a token first.",
      };
    }

    const sendRes = await sendMetaTemplateMessage({
      phoneNumberId,
      accessToken,
      toPhoneDigits,
      templateName: data.templateName.trim(),
      templateLanguage:
        data.templateLanguage.trim() ||
        tenant.whatsappConfig?.templateLanguage ||
        "en",
      customerName: tenant.name || "Salon Owner",
      offerText: "Your Meta WhatsApp offer broadcast setup is verified and ready in Galla.",
      bodyParams: data.bodyParams,
    });

    if (!sendRes.ok) {
      return { success: false, error: sendRes.message };
    }

    return {
      success: true,
      messageId: sendRes.messageId,
    };
  } catch (err) {
    console.error("[testTenantWhatsappConfigAction] Error:", err);
    return { success: false, error: "Failed to run Meta WhatsApp connection test." };
  }
}

/**
 * Permanently deletes a salon and ALL associated operational/user records after
 * confirming the account has been expired & suspended for at least 30 days.
 */
export async function hardDeleteExpiredTenantAction(rawInput: unknown): Promise<{
  success: boolean;
  deletedSalonName?: string;
  error?: string;
}> {
  try {
    const session = await getHqSession();
    if (!session || session.role !== "superadmin") {
      return { success: false, error: "Unauthorized." };
    }

    const parsed = hqHardDeleteTenantSchema.safeParse(rawInput);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || "Invalid deletion request.",
      };
    }

    await connectToDatabase();
    const tenant = await Tenant.findById(parsed.data.tenantId);
    if (!tenant) {
      return { success: false, error: "Salon not found." };
    }

    const eligible = isSalonEligibleForHardDelete({
      status: tenant.status,
      planType: tenant.planType,
      planExpiresAt: tenant.planExpiresAt,
    });
    if (!eligible) {
      return {
        success: false,
        error:
          "Stop (pause) this client's operation before permanently deleting account data.",
      };
    }

    const confirm = parsed.data.confirmationText.trim().toLowerCase();
    const matchesName = confirm === tenant.name.trim().toLowerCase();
    const matchesCode =
      Boolean(tenant.tenantCode) &&
      confirm === tenant.tenantCode!.trim().toLowerCase();
    if (!matchesName && !matchesCode) {
      return {
        success: false,
        error: `Confirmation text must exactly match "${tenant.name}"${tenant.tenantCode ? ` or "${tenant.tenantCode}"` : ""}.`,
      };
    }

    const tid = tenant._id;
    const deletedCountsResults = await Promise.all([
      Order.deleteMany({ tenantId: tid }),
      Product.deleteMany({ tenantId: tid }),
      ProductUnit.deleteMany({ tenantId: tid }),
      Service.deleteMany({ tenantId: tid }),
      PackageTemplate.deleteMany({ tenantId: tid }),
      Expense.deleteMany({ tenantId: tid }),
      Customer.deleteMany({ tenantId: tid }),
      Supplier.deleteMany({ tenantId: tid }),
      PurchaseOrder.deleteMany({ tenantId: tid }),
      CustomerReplacement.deleteMany({ tenantId: tid }),
      SubscriptionEvent.deleteMany({ tenantId: tid }),
      WhatsappCampaign.deleteMany({ tenantId: tid }),
      AnalyticsRollup.deleteMany({ tenantId: tid }),
      AcademyCourse.deleteMany({ tenantId: tid }),
      AcademyBatch.deleteMany({ tenantId: tid }),
      AcademyStudent.deleteMany({ tenantId: tid }),
      AcademyEnrollment.deleteMany({ tenantId: tid }),
      AcademyExpense.deleteMany({ tenantId: tid }),
      AcademyTutor.deleteMany({ tenantId: tid }),
      User.deleteMany({ tenantId: tid }),
    ]);

    await Tenant.deleteOne({ _id: tid });

    const [
      ordersRes,
      productsRes,
      unitsRes,
      servicesRes,
      packagesRes,
      expensesRes,
      customersRes,
      suppliersRes,
      poRes,
      replRes,
      subRes,
      waRes,
      rollupRes,
      academyCoursesRes,
      academyBatchesRes,
      academyStudentsRes,
      academyEnrollmentsRes,
      academyExpensesRes,
      academyTutorsRes,
      usersRes,
    ] = deletedCountsResults;

    await recordAdminAuditLog({
      adminId: session.adminId,
      adminEmail: session.email,
      action: "hard_delete_salon",
      tenantId: tid.toString(),
      tenantName: tenant.name,
      tenantCode: tenant.tenantCode || null,
      reason: "Manual permanent purge of stopped client account",
      metadata: {
        expiredAt: tenant.planExpiresAt
          ? new Date(tenant.planExpiresAt).toISOString()
          : null,
        deletedCounts: {
          orders: ordersRes.deletedCount || 0,
          products: productsRes.deletedCount || 0,
          productUnits: unitsRes.deletedCount || 0,
          services: servicesRes.deletedCount || 0,
          packages: packagesRes.deletedCount || 0,
          expenses: expensesRes.deletedCount || 0,
          customers: customersRes.deletedCount || 0,
          suppliers: suppliersRes.deletedCount || 0,
          purchaseOrders: poRes.deletedCount || 0,
          replacements: replRes.deletedCount || 0,
          subscriptionEvents: subRes.deletedCount || 0,
          whatsappCampaigns: waRes.deletedCount || 0,
          analyticsRollups: rollupRes.deletedCount || 0,
          academyCourses: academyCoursesRes.deletedCount || 0,
          academyBatches: academyBatchesRes.deletedCount || 0,
          academyStudents: academyStudentsRes.deletedCount || 0,
          academyEnrollments: academyEnrollmentsRes.deletedCount || 0,
          academyExpenses: academyExpensesRes.deletedCount || 0,
          academyTutors: academyTutorsRes.deletedCount || 0,
          users: usersRes.deletedCount || 0,
        },
      },
    });

    revalidatePath("/hq/salons");
    revalidatePath("/hq/subscriptions");
    revalidatePath("/hq");
    return { success: true, deletedSalonName: tenant.name };
  } catch (err) {
    console.error("[hardDeleteExpiredTenantAction] Error:", err);
    return {
      success: false,
      error: "Failed to permanently delete client data.",
    };
  }
}

export async function updateTenantModulesAction(rawInput: unknown) {
  try {
    const session = await getHqSession();
    if (!session || session.role !== "superadmin") {
      return { success: false, error: "Unauthorized." };
    }

    const parsed = hqUpdateTenantModulesSchema.safeParse(rawInput);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || "Invalid workspace modules.",
      };
    }

    const { tenantId, enabledModules } = parsed.data;
    await connectToDatabase();
    await ensureCatalogSeeded();

    const resolvedModules = resolveTenantModules({ enabledModules });
    const [tenant, catalogFeatures] = await Promise.all([
      Tenant.findById(tenantId),
      FeatureCatalog.find().select("key supportedModules").lean(),
    ]);

    if (!tenant) {
      return { success: false, error: "Salon account not found." };
    }

    tenant.enabledModules = resolvedModules;
    if (tenant.features) {
      const featureMap =
        tenant.features instanceof Map
          ? tenant.features
          : new Map(Object.entries(tenant.features as Record<string, any>));
      let modified = false;
      for (const [fKey, fVal] of featureMap.entries()) {
        if (!fVal?.enabled) continue;
        const featDoc = catalogFeatures.find((c) => c.key === fKey) || { key: fKey };
        if (!isFeatureCompatibleWithModules(featDoc, resolvedModules)) {
          featureMap.set(fKey, {
            ...(typeof fVal.toObject === "function" ? fVal.toObject() : fVal),
            enabled: false,
            source: "manual",
            expiresAt: null,
            note: "Auto-disabled: not available for this workspace mode",
            updatedBy: session.email,
            updatedAt: new Date(),
          });
          modified = true;
        }
      }
      if (modified) {
        if (!(tenant.features instanceof Map)) {
          tenant.features = Object.fromEntries(featureMap.entries()) as any;
        }
        tenant.markModified("features");
      }
    }
    await tenant.save();

    await recordAdminAuditLog({
      adminId: session.adminId,
      adminEmail: session.email,
      action: "update_plan",
      tenantId: tenant._id.toString(),
      tenantName: tenant.name,
      tenantCode: tenant.tenantCode || null,
      metadata: { enabledModules: resolvedModules },
    });

    revalidatePath("/hq/salons");
    revalidatePath("/hq");
    revalidatePath("/dashboard");
    revalidatePath("/academy");

    return {
      success: true,
      enabledModules: resolvedModules,
    };
  } catch (err) {
    console.error("[updateTenantModulesAction] Error:", err);
    return { success: false, error: "Failed to update workspace modules." };
  }
}

export async function getHqQuickSearchClientsAction(rawQuery: string) {
  try {
    const session = await getHqSession();
    if (!session) return { success: false, clients: [] };

    const q = rawQuery.trim();
    if (!q) return { success: true, clients: [] };

    await connectToDatabase();
    const safeRegex = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");

    const [byTenant, byUser] = await Promise.all([
      Tenant.find({
        $or: [
          { name: safeRegex },
          { tenantCode: safeRegex },
          { phone: safeRegex },
        ],
      })
        .select("name slug tenantCode phone status enabledModules")
        .limit(8)
        .lean(),
      User.find({ ownerEmail: safeRegex })
        .select("tenantId ownerEmail")
        .limit(8)
        .lean(),
    ]);

    const emailByTenant = new Map(byUser.map((u) => [u.tenantId.toString(), u.ownerEmail]));
    const matchedIds = new Set(byTenant.map((t) => t._id.toString()));
    const extraTenantIds = byUser
      .map((u) => u.tenantId)
      .filter((id) => !matchedIds.has(id.toString()));

    const extraTenants =
      extraTenantIds.length > 0
        ? await Tenant.find({ _id: { $in: extraTenantIds } })
            .select("name slug tenantCode phone status enabledModules")
            .lean()
        : [];

    const combined = [...byTenant, ...extraTenants].slice(0, 8);
    if (combined.length > 0) {
      const missingEmailIds = combined
        .map((t) => t._id)
        .filter((id) => !emailByTenant.has(id.toString()));
      if (missingEmailIds.length > 0) {
        const users = await User.find({ tenantId: { $in: missingEmailIds } })
          .select("tenantId ownerEmail")
          .lean();
        for (const u of users) {
          emailByTenant.set(u.tenantId.toString(), u.ownerEmail);
        }
      }
    }

    return {
      success: true,
      clients: combined.map((t) => ({
        _id: t._id.toString(),
        slug: t.slug || "",
        name: t.name,
        tenantCode: t.tenantCode || "",
        phone: t.phone || "",
        ownerEmail: emailByTenant.get(t._id.toString()) || "",
        status: t.status,
        enabledModules: resolveTenantModules(t),
      })),
    };
  } catch (err) {
    console.error("[getHqQuickSearchClientsAction] Error:", err);
    return { success: false, clients: [] };
  }
}

export async function getHqProvisionContextAction() {
  try {
    const session = await getHqSession();
    if (!session) return { success: false, error: "Unauthorized." };

    await connectToDatabase();
    await ensureCatalogSeeded();

    const [plansCatalog, featuresCatalog, existingSalons] = await Promise.all([
      PlanCatalog.find().sort({ sortOrder: 1 }).lean(),
      FeatureCatalog.find().sort({ sortOrder: 1 }).lean(),
      Tenant.find()
        .select("name tenantCode status planType planKey planExpiresAt")
        .sort({ createdAt: -1 })
        .lean(),
    ]);

    return {
      success: true,
      plansCatalog: plansCatalog.map((p) => ({
        key: p.key,
        name: p.name,
        description: p.description || "",
        tenantPlanType: p.tenantPlanType,
        durationDays: p.durationDays,
        defaultPriceInr: p.defaultPriceInr,
        bundledFeatures: p.bundledFeatures || [],
        enabledModules: resolveTenantModules({ enabledModules: p.enabledModules }),
        isActive: p.isActive,
      })),
      featuresCatalog: featuresCatalog.map((f) => ({
        key: f.key,
        name: f.name,
        description: f.description,
        category: f.category,
        accessType: f.accessType,
        defaultAddonPriceInr: f.defaultAddonPriceInr,
        billingCycle: f.billingCycle,
        rolloutStage: f.rolloutStage,
        supportedModules: resolveFeatureSupportedModules(f),
      })),
      existingSalons: existingSalons.map((s) => ({
        _id: s._id.toString(),
        name: s.name,
        tenantCode: s.tenantCode || "",
        status: s.status,
        planType: s.planType || "trial",
        planKey: s.planKey || s.planType || "trial",
        planExpiresAt: s.planExpiresAt ? new Date(s.planExpiresAt).toISOString() : null,
      })),
    };
  } catch (err) {
    console.error("[getHqProvisionContextAction] Error:", err);
    return { success: false, error: "Failed to load onboarding options." };
  }
}

export async function getHqRenewContextAction(tenantId: string) {
  try {
    const session = await getHqSession();
    if (!session) return { success: false, error: "Unauthorized." };

    await connectToDatabase();
    await ensureCatalogSeeded();

    const [rawTenant, plansCatalog, featuresCatalog] = await Promise.all([
      findTenantByIdentifier(tenantId),
      PlanCatalog.find().sort({ sortOrder: 1 }).lean(),
      FeatureCatalog.find().sort({ sortOrder: 1 }).lean(),
    ]);
    if (!rawTenant) {
      return { success: false, error: "Client account not found." };
    }

    const tenantDoc = await Tenant.findById(rawTenant._id);
    let tenant = rawTenant;
    if (tenantDoc && (await activatePendingPlanIfDue(tenantDoc))) {
      tenant = tenantDoc.toObject();
    }

    const planMap = new Map(plansCatalog.map((p) => [p.key, p]));
    const effectivePlanKey = resolveEffectivePlanKey({
      planType: tenant.planType,
      planKey: tenant.planKey,
      availablePlanKeys: Array.from(planMap.keys()),
    });
    const resolved = resolveTenantFeatures({
      tenant,
      catalogFeatures: featuresCatalog,
      planBundledKeys: planMap.get(effectivePlanKey)?.bundledFeatures ?? [],
    });
    const enabledAddonKeys = Object.values(resolved)
      .filter((f) => f.enabled && (f.source === "addon" || f.source === "promo" || f.source === "manual"))
      .map((f) => f.key);

    return {
      success: true,
      salon: {
        _id: tenant._id.toString(),
        slug: tenant.slug,
        name: tenant.name,
        tenantCode: tenant.tenantCode || "",
        address: tenant.address || "",
        gstin: tenant.gstin || "",
        planType: (tenant.planType || "trial") as "trial" | "active",
        planKey: effectivePlanKey,
        planExpiresAt: tenant.planExpiresAt
          ? new Date(tenant.planExpiresAt).toISOString()
          : null,
        pendingPlan: serializePendingPlan(tenant.pendingPlan, planMap),
        status: tenant.status,
        enabledModules: resolveTenantModules(tenant),
        enabledAddonKeys,
      },
      plansCatalog: plansCatalog.map((p) => ({
        key: p.key,
        name: p.name,
        description: p.description || "",
        tenantPlanType: p.tenantPlanType,
        durationDays: p.durationDays,
        defaultPriceInr: p.defaultPriceInr,
        bundledFeatures: p.bundledFeatures || [],
        enabledModules: resolveTenantModules({ enabledModules: p.enabledModules }),
        isActive: p.isActive,
      })),
      featuresCatalog: featuresCatalog.map((f) => ({
        key: f.key,
        name: f.name,
        description: f.description,
        category: f.category,
        accessType: f.accessType,
        defaultAddonPriceInr: f.defaultAddonPriceInr,
        billingCycle: f.billingCycle,
        rolloutStage: f.rolloutStage,
        supportedModules: resolveFeatureSupportedModules(f),
      })),
    };
  } catch (err) {
    console.error("[getHqRenewContextAction] Error:", err);
    return { success: false, error: "Failed to load renewal context." };
  }
}

export async function getHqPlanCatalogItemAction(rawKey: string) {
  try {
    const session = await getHqSession();
    if (!session) return { success: false, error: "Unauthorized." };

    await connectToDatabase();
    await ensureCatalogSeeded();

    const cleanKey = decodeURIComponent(rawKey).trim().toLowerCase();
    const [plan, features] = await Promise.all([
      cleanKey === "new" ? Promise.resolve(null) : PlanCatalog.findOne({ key: cleanKey }).lean(),
      FeatureCatalog.find().sort({ sortOrder: 1 }).lean(),
    ]);

    if (cleanKey !== "new" && !plan) {
      return { success: false, error: "Plan tier not found." };
    }

    return {
      success: true,
      isNew: cleanKey === "new",
      plan: plan
        ? {
            key: plan.key,
            name: plan.name,
            description: plan.description || "",
            tenantPlanType: plan.tenantPlanType,
            durationDays: plan.durationDays,
            defaultPriceInr: plan.defaultPriceInr,
            bundledFeatures: plan.bundledFeatures || [],
            enabledModules: resolveTenantModules({ enabledModules: plan.enabledModules }),
            isActive: plan.isActive,
          }
        : null,
      featuresCatalog: features.map((f) => ({
        key: f.key,
        name: f.name,
        description: f.description,
        defaultAddonPriceInr: f.defaultAddonPriceInr,
        billingCycle: f.billingCycle,
        rolloutStage: f.rolloutStage,
        supportedModules: resolveFeatureSupportedModules(f),
      })),
    };
  } catch (err) {
    console.error("[getHqPlanCatalogItemAction] Error:", err);
    return { success: false, error: "Failed to load plan details." };
  }
}

export async function getHqFeatureCatalogItemAction(rawKey: string) {
  try {
    const session = await getHqSession();
    if (!session) return { success: false, error: "Unauthorized." };

    await connectToDatabase();
    await ensureCatalogSeeded();

    const cleanKey = decodeURIComponent(rawKey).trim().toLowerCase();
    const [feature, tenants] = await Promise.all([
      FeatureCatalog.findOne({ key: cleanKey }).lean(),
      Tenant.find().select("features").lean(),
    ]);

    if (!feature) {
      return { success: false, error: "Add-on not found." };
    }

    let enabledSalonsCount = 0;
    const nowMs = Date.now();
    for (const t of tenants) {
      const fMap = t.features instanceof Map ? t.features : new Map(Object.entries(t.features || {}));
      const val = fMap.get(cleanKey);
      if (isEntitlementActive(val, nowMs)) {
        enabledSalonsCount++;
      }
    }

    return {
      success: true,
      feature: {
        key: feature.key,
        name: feature.name,
        description: feature.description || "",
        category: feature.category,
        accessType: feature.accessType,
        defaultAddonPriceInr: feature.defaultAddonPriceInr,
        billingCycle: feature.billingCycle,
        rolloutStage: feature.rolloutStage,
        supportedModules: resolveFeatureSupportedModules(feature),
        enabledSalonsCount,
      },
    };
  } catch (err) {
    console.error("[getHqFeatureCatalogItemAction] Error:", err);
    return { success: false, error: "Failed to load add-on details." };
  }
}
