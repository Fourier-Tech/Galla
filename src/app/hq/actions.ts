"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import bcrypt from "bcryptjs";
import crypto from "crypto";
import { SignJWT, jwtVerify } from "jose";
import { connectToDatabase } from "@/lib/db/mongodb";
import SuperAdmin from "@/lib/db/models/super-admin.model";
import Tenant from "@/lib/db/models/tenant.model";
import User from "@/lib/db/models/user.model";
import { Counter } from "@/lib/db/models/counter.model";
import { signHqSession, HQ_COOKIE_NAME, getHqSession, ADMIN_SECRET, verifyHqSession } from "@/lib/auth/admin-auth";
import {
  checkHqLoginRateLimitAsync,
  recordFailedHqLoginAsync,
  resetHqLoginRateLimitAsync,
  resetEmailLoginRateLimitAsync,
  checkProvisionOtpRateLimitAsync,
  recordFailedProvisionOtpAsync,
  resetProvisionOtpRateLimitAsync,
} from "@/lib/auth/rate-limiter";
import {
  provisionTenantSchema,
  verifyProvisionOtpSchema,
  type ProvisionTenantValidatedInput,
} from "@/lib/validations/auth";
import {
  sendProvisionOtpEmail,
  sendWelcomeEmail,
} from "@/lib/email/email-service";
import { revalidatePath } from "next/cache";
import { formatPhoneNumber } from "@/lib/utils";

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
  return (forwarded && forwarded.length > 0 ? forwarded[forwarded.length - 1] : null) || "127.0.0.1";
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
    const admin = await SuperAdmin.findOne({ email: cleanEmail });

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

    // Successful login — reset failed attempts
    await resetHqLoginRateLimitAsync(ip);

    // Single-device concurrency: assign a new unique session ID to displace any other active session
    const activeSessionId = crypto.randomUUID();
    admin.activeSessionId = activeSessionId;
    admin.lastLoginAt = new Date();
    await admin.save();

    const token = await signHqSession({
      adminId: admin._id.toString(),
      email: admin.email,
      role: admin.role,
      activeSessionId,
    });

    (await cookies()).set(HQ_COOKIE_NAME, token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24, // 24 hours
    });

    return { success: true };
  } catch (err) {
    console.error("[hqLoginAction] Error:", err);
    return { success: false, error: "An unexpected error occurred." };
  }
}

export async function hqLogoutAction() {
  const cookieStore = await cookies();
  const token = cookieStore.get(HQ_COOKIE_NAME)?.value;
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
  cookieStore.delete(HQ_COOKIE_NAME);
  redirect("/hq/login");
}

export async function checkHqSessionAction(): Promise<{ valid: boolean }> {
  try {
    const session = await getHqSession();
    return { valid: Boolean(session) };
  } catch {
    return { valid: true };
  }
}

// ─── Tenant Provisioning ─────────────────────────────────────────────────────

export type PlanType = "trial" | "active" | "lifetime";

export interface ProvisionTenantInput {
  name: string;
  ownerEmail: string;
  phone?: string;
  address?: string;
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
    currency: data.currency?.trim() || "INR",
    password: data.password?.trim() || "password123",
    ownerPin: data.ownerPin?.trim() || "888888",
    staffPin: data.staffPin?.trim() || "567890",
    planType: data.planType,
    trialDays: data.planType !== "lifetime" ? (data.trialDays ?? 0) : 0,
    expiresAt: data.planType !== "lifetime" ? (data.expiresAt?.trim() || "") : "",
  };
  return crypto.createHash("sha256").update(JSON.stringify(normalized)).digest("hex");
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
  salonName?: string;
  tenantCode?: string;
  welcomeEmailSent?: boolean;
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
    if (data.planType !== "lifetime") {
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
    }

    // Hash passwords & PINs
    const rawPassword = data.password?.trim() || "password123";
    const rawOwnerPin = data.ownerPin?.trim() || "888888";
    const rawStaffPin = data.staffPin?.trim() || "567890";

    const passwordHash = await bcrypt.hash(rawPassword, 10);
    const ownerPinHash = await bcrypt.hash(rawOwnerPin, 10);
    const staffPinHash = await bcrypt.hash(rawStaffPin, 10);

    const tenant: any = await Tenant.create({
      name: data.name.trim(),
      slug,
      tenantCode,
      phone: data.phone?.trim()
        ? formatPhoneNumber(data.phone) || data.phone.trim()
        : null,
      address: data.address?.trim() || null,
      status: data.planType === "trial" ? "trial" : "active",
      planType: data.planType,
      planExpiresAt,
      ownerPinHash,
      staffPinHash,
      settings: {
        allowBackorders: true,
        lowStockNotification: true,
        currency: data.currency?.trim() || "INR",
      },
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

    let welcomeEmailSent = false;
    try {
      const welcomeRes = await sendWelcomeEmail({
        to: cleanEmail,
        salonName: tenant.name,
        tempPassword: rawPassword,
      });
      welcomeEmailSent = welcomeRes.success;
    } catch (welcomeErr) {
      console.error("[verifyProvisionOtpAndCreateAction] Welcome email failed (non-fatal):", welcomeErr);
    }

    revalidatePath("/hq/salons");
    revalidatePath("/hq");
    return {
      success: true,
      salonName: tenant.name,
      tenantCode,
      welcomeEmailSent,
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

export async function getSalonsAction() {
  try {
    const session = await getHqSession();
    if (!session) return { success: false, error: "Unauthorized." };

    await connectToDatabase();
    const salons = await Tenant.find().sort({ createdAt: -1 }).lean();
    const tenantIds = salons.map((s) => s._id);
    const users = await User.find({ tenantId: { $in: tenantIds } }, "tenantId ownerEmail").lean();
    const userMap = new Map(users.map((u) => [u.tenantId.toString(), u.ownerEmail]));

    const formattedSalons = salons.map((salon) => ({
      _id: salon._id.toString(),
      name: salon.name,
      slug: salon.slug,
      tenantCode: salon.tenantCode || "",
      phone: salon.phone || "",
      address: salon.address || "",
      ownerEmail: userMap.get(salon._id.toString()) || "",
      status: salon.status,
      suspendedReason: salon.suspendedReason || null,
      planType: salon.planType || "trial",
      planExpiresAt: salon.planExpiresAt ? salon.planExpiresAt.toISOString() : null,
      currency: salon.settings?.currency || "INR",
      createdAt: salon.createdAt ? salon.createdAt.toISOString() : "",
      updatedAt: salon.updatedAt ? salon.updatedAt.toISOString() : "",
    }));

    return { success: true, salons: formattedSalons };
  } catch (err) {
    console.error("Failed to fetch salons:", err);
    return { success: false, error: "Failed to fetch salons." };
  }
}

export async function updateTenantAction(
  tenantId: string,
  data: {
    name?: string;
    phone?: string;
    address?: string;
    ownerEmail?: string;
    planType: PlanType;
    status: "active" | "suspended" | "trial";
    trialDays?: number;
    expiresAt?: string;
    resetOwnerPin?: string;
    resetStaffPin?: string;
    resetPassword?: string;
  }
) {
  try {
    const session = await getHqSession();
    if (!session || session.role !== "superadmin") return { success: false, error: "Unauthorized." };

    await connectToDatabase();

    let planExpiresAt: Date | null | undefined;
    if (data.planType === "lifetime") {
      planExpiresAt = null;
    } else if (data.expiresAt) {
      const d = new Date(data.expiresAt);
      d.setHours(23, 59, 59, 999);
      planExpiresAt = d;
    } else if (data.trialDays && data.trialDays > 0) {
      const d = new Date();
      d.setDate(d.getDate() + data.trialDays);
      d.setHours(23, 59, 59, 999);
      planExpiresAt = d;
    }

    const setFields: Record<string, unknown> = {
      planType: data.planType,
      status: data.status,
    };

    if (data.name?.trim()) setFields.name = data.name.trim();
    if (typeof data.phone !== "undefined") {
      setFields.phone = data.phone.trim()
        ? formatPhoneNumber(data.phone) || data.phone.trim()
        : null;
    }
    if (typeof data.address !== "undefined") setFields.address = data.address.trim() || null;

    if (planExpiresAt !== undefined) {
      setFields.planExpiresAt = planExpiresAt;
      // Reset notification stages so reminders are dispatched for the new expiration date
      setFields.expiryNotificationStages = [];
    }

    if (data.status === "suspended") {
      setFields.suspendedReason = "admin_manual";
    } else if (data.status) {
      setFields.suspendedReason = null;
    }

    // Optional PIN reset
    if (data.resetOwnerPin && data.resetOwnerPin.trim().length === 6) {
      setFields.ownerPinHash = await bcrypt.hash(data.resetOwnerPin.trim(), 10);
    }
    if (data.resetStaffPin && data.resetStaffPin.trim().length === 6) {
      setFields.staffPinHash = await bcrypt.hash(data.resetStaffPin.trim(), 10);
    }

    await Tenant.updateOne({ _id: tenantId }, { $set: setFields });

    // Update User model if email, PINs, or master password changed
    const userUpdates: Record<string, unknown> = {};
    if (data.ownerEmail?.trim()) {
      userUpdates.ownerEmail = data.ownerEmail.trim().toLowerCase();
    }
    const passwordChanged = Boolean(data.resetPassword && data.resetPassword.trim().length >= 6);
    if (passwordChanged) {
      userUpdates.passwordHash = await bcrypt.hash(data.resetPassword!.trim(), 10);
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

    // If tenant suspended, wipe active session tokens on User
    if (data.status === "suspended") {
      userUpdates.ownerActiveSessionId = null;
      userUpdates.staffActiveSessionId = null;
    }

    if (Object.keys(userUpdates).length > 0) {
      await User.updateOne({ tenantId }, { $set: userUpdates });
      if (passwordChanged || data.ownerEmail?.trim()) {
        const targetUser = await User.findOne({ tenantId }, "ownerEmail").lean();
        if (targetUser?.ownerEmail) {
          await resetEmailLoginRateLimitAsync(targetUser.ownerEmail);
        }
      }
    }

    // If salon was suspended, broadcast realtime event to kick out any active counter sessions
    if (data.status === "suspended") {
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
            message: "Master shop password has been changed by SuperAdmin. All sessions signed out.",
          },
        });
      } catch (err) {
        console.error("Failed to broadcast shop_password_changed event:", err);
      }
    }

    revalidatePath("/hq/salons");
    revalidatePath("/hq");
    return { success: true };
  } catch (err) {
    console.error("Failed to update salon:", err);
    return { success: false, error: "Failed to update salon." };
  }
}

// Backward-compatible alias
export const updateTenantPlanAction = updateTenantAction;

export async function toggleTenantStatusAction(tenantId: string, suspend: boolean) {
  try {
    const session = await getHqSession();
    if (!session || session.role !== "superadmin") return { success: false, error: "Unauthorized." };

    await connectToDatabase();
    const tenant = await Tenant.findById(tenantId);
    if (!tenant) return { success: false, error: "Salon not found." };

    tenant.status = suspend ? "suspended" : (tenant.planType === "trial" ? "trial" : "active");
    tenant.suspendedReason = suspend ? "admin_manual" : null;
    await tenant.save();

    if (suspend) {
      // Invalidate active session tokens on User
      await User.updateOne(
        { tenantId: tenant._id },
        { $set: { ownerActiveSessionId: null, staffActiveSessionId: null } }
      );

      // Broadcast instant eviction to all connected client devices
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
  } catch (err: any) {
    console.error("Failed to run plan expiry check:", err);
    return { success: false, error: err.message || "Failed to run check." };
  }
}

export async function createSalonImpersonationUrlAction(tenantId: string) {
  try {
    const session = await getHqSession();
    if (!session || session.role !== "superadmin") {
      return { success: false, error: "Unauthorized." };
    }


    const token = await new SignJWT({
      adminId: session.adminId,
      email: session.email,
      role: "superadmin",
      targetTenantId: tenantId,
    } as any)
      .setProtectedHeader({ alg: "HS256" })
      .setIssuedAt()
      .setExpirationTime("5m")
      .sign(ADMIN_SECRET);

    return {
      success: true,
      url: `/api/hq/impersonate?token=${token}`,
    };
  } catch (err) {
    console.error("Failed to create impersonation URL:", err);
    return { success: false, error: "Failed to generate impersonation session." };
  }
}
