"use server";

import crypto from "crypto";
import bcrypt from "bcryptjs";
import { SignJWT, jwtVerify } from "jose";
import { headers } from "next/headers";
import { auth } from "@/lib/auth/auth";
import { connectToDatabase } from "@/lib/db/mongodb";
import { User } from "@/lib/db/models/user.model";
import { Tenant } from "@/lib/db/models/tenant.model";
import {
  verifyRolePinSchema,
  changeRolePinsSchema,
  resetPinOtpSchema,
  requestMainPasswordResetOtpSchema,
  verifyMainPasswordResetOtpSchema,
  completeMainPasswordResetSchema,
} from "@/lib/validations/auth";
import {
  checkEmailLoginRateLimitAsync,
  checkRolePinRateLimitAsync,
  recordFailedRolePinAsync,
  resetRolePinRateLimitAsync,
  resetEmailLoginRateLimitAsync,
  checkPasswordResetRateLimitAsync,
  recordFailedPasswordResetAsync,
  resetPasswordResetRateLimitAsync,
  checkPasswordResetSendRateLimitAsync,
  recordPasswordResetSendAsync,
  checkForgotPinRateLimitAsync,
  recordFailedForgotPinAsync,
  resetForgotPinRateLimitAsync,
} from "@/lib/auth/rate-limiter";
import {
  setRoleSessionCookie,
  clearRoleSessionCookie,
  getRoleSession,
  getJwtSecret,
  getActiveSessionField,
  resolveRequestWorkspace,
} from "@/lib/auth/role-session";
import {
  sendForgotPinOtpEmail,
  sendMainPasswordResetOtpEmail,
} from "@/lib/email/email-service";
import { triggerTenantEvent } from "@/lib/realtime/pusher-server";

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

function maskEmail(email: string): string {
  const [user, domain] = email.split("@");
  if (!domain) return email;
  const visible = user.length > 2 ? `${user.slice(0, 2)}****` : `${user[0] || "*"}****`;
  return `${visible}@${domain}`;
}

/**
 * Checks whether a shop email account is currently locked out on /login so reloads preserve the disabled countdown.
 */
export async function getEmailLoginLockStatusAction(rawEmail: unknown): Promise<{
  locked: boolean;
  retryAfterSeconds: number;
}> {
  const parsed = requestMainPasswordResetOtpSchema.shape.email.safeParse(rawEmail);
  if (!parsed.success) {
    return { locked: false, retryAfterSeconds: 0 };
  }
  const status = await checkEmailLoginRateLimitAsync(parsed.data.toLowerCase().trim());
  return {
    locked: !status.allowed,
    retryAfterSeconds: status.allowed ? 0 : status.retryAfterSeconds,
  };
}

/**
 * Checks whether the current shop's Role PIN keypad is currently rate-limited so modal re-opens keep inputs locked.
 */
export async function getRolePinLockStatusAction(): Promise<{
  locked: boolean;
  retryAfterSeconds: number;
}> {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return { locked: false, retryAfterSeconds: 0 };
    }
    const ip = await getClientIp();
    const rateKey = `${session.user.tenantId || session.user.id}:${ip}`;
    const status = await checkRolePinRateLimitAsync(rateKey);
    return {
      locked: !status.allowed,
      retryAfterSeconds: status.allowed ? 0 : status.retryAfterSeconds,
    };
  } catch {
    return { locked: false, retryAfterSeconds: 0 };
  }
}

/**
 * Verifies the 6-digit Role Code (Owner vs Staff PIN) for the counter.
 * Evicts any existing active session of the same role on other devices.
 */
export async function verifyRolePinAction(rawPin: unknown): Promise<{
  success: boolean;
  role?: "owner" | "staff";
  activeSessionId?: string;
  error?: string;
  retryAfterSeconds?: number;
}> {
  try {
    const parsed = verifyRolePinSchema.safeParse({ pin: rawPin });
    if (!parsed.success) {
      return {
        success: false,
        error: "Please enter a valid 6-digit numeric PIN.",
      };
    }

    const session = await auth();
    if (!session?.user?.id) {
      return {
        success: false,
        error: "Your shop counter session has expired. Please sign in again.",
      };
    }

    const ip = await getClientIp();
    const rateKey = `${session.user.tenantId || session.user.id}:${ip}`;
    const rateCheck = await checkRolePinRateLimitAsync(rateKey);
    if (!rateCheck.allowed) {
      return {
        success: false,
        error: `Too many failed attempts. Keypad is locked for ${Math.ceil(
          rateCheck.retryAfterSeconds / 60
        )} minute(s).`,
        retryAfterSeconds: rateCheck.retryAfterSeconds,
      };
    }

    await connectToDatabase();
    const user = await User.findById(session.user.id)
      .select("ownerPinHash staffPinHash tenantId")
      .lean();
    if (!user) {
      return { success: false, error: "Salon account not found." };
    }

    // Tenant existence & suspension was just verified inside auth() jwt callback; avoid redundant Tenant roundtrip.
    const pin = parsed.data.pin;

    // Check Owner PIN and Staff PIN concurrently
    const [isOwner, isStaff] = await Promise.all([
      user.ownerPinHash ? bcrypt.compare(pin, user.ownerPinHash) : false,
      user.staffPinHash ? bcrypt.compare(pin, user.staffPinHash) : false,
    ]);

    const resolvedRole: "owner" | "staff" | null = isOwner
      ? "owner"
      : isStaff
      ? "staff"
      : null;

    if (!resolvedRole) {
      const fail = await recordFailedRolePinAsync(rateKey);
      const remainingMsg =
        fail.remainingAttempts > 0
          ? ` (${fail.remainingAttempts} attempt(s) remaining)`
          : "";
      return {
        success: false,
        error: `Incorrect Role PIN. Please check with your salon owner.${remainingMsg}`,
        retryAfterSeconds: fail.retryAfterSeconds,
      };
    }

    // Concurrency control: Generate new activeSessionId for this role+workspace to displace old sessions in the same workspace
    const workspace = await resolveRequestWorkspace();
    const activeSessionId = crypto.randomUUID();
    const sessionField = getActiveSessionField(resolvedRole, workspace);
    const updateField = {
      [sessionField]: activeSessionId,
      lastRoleLoginAt: new Date(),
    };

    // Parallelize DB update, rate-limit reset, and cookie setting
    await Promise.all([
      User.updateOne({ _id: user._id }, { $set: updateField }),
      resetRolePinRateLimitAsync(rateKey),
      setRoleSessionCookie({
        tenantId: user.tenantId.toString(),
        userId: user._id.toString(),
        role: resolvedRole,
        workspace,
        activeSessionId,
      }),
    ]);

    // Broadcast instant displacement event to other devices asynchronously without blocking response
    triggerTenantEvent({
      tenantId: user.tenantId.toString(),
      event: "role_session_displaced",
      data: {
        role: resolvedRole,
        workspace,
        newSessionId: activeSessionId,
      },
    }).catch((err) =>
      console.error("[AuthAction] Pusher eviction broadcast error:", err)
    );

    return { success: true, role: resolvedRole, activeSessionId };
  } catch (error) {
    console.error("[AuthAction] verifyRolePinAction error:", error);
    return {
      success: false,
      error: "An unexpected error occurred while verifying your PIN.",
    };
  }
}

/**
 * Locks the current role session back to the keypad modal without logging out the shop account.
 */
export async function lockRoleSessionAction(): Promise<{ success: boolean }> {
  try {
    await clearRoleSessionCookie();
    return { success: true };
  } catch (error) {
    console.error("[AuthAction] lockRoleSessionAction error:", error);
    return { success: false };
  }
}

/**
 * Changes the Owner PIN and/or Staff PIN.
 * Owner-only action requiring the shop email password for verification.
 */
export async function changeRolePinsAction(rawInput: unknown): Promise<{
  success: boolean;
  passwordChanged?: boolean;
  message?: string;
  error?: string;
}> {
  try {
    const roleSession = await getRoleSession();
    if (roleSession.role !== "owner") {
      return {
        success: false,
        error: "Permission denied. Only the salon owner can change role PINs or shop password.",
      };
    }

    const parsed = changeRolePinsSchema.safeParse(rawInput);
    if (!parsed.success) {
      const firstErr = parsed.error.issues[0]?.message || "Invalid input";
      return { success: false, error: firstErr };
    }

    const { emailPassword, newOwnerPin, newStaffPin, newShopPassword } = parsed.data;

    const session = await auth();
    if (!session?.user?.id) {
      return { success: false, error: "Session expired. Please log in again." };
    }

    await connectToDatabase();
    const user = await User.findById(session.user.id);
    if (!user) {
      return { success: false, error: "Salon account not found." };
    }

    // Verify email password strictly from DB (rate-limited per user)
    if (!user.passwordHash) {
      return {
        success: false,
        error: "No password configured for this account in the database.",
      };
    }

    const pwdCheck = await checkRolePinRateLimitAsync(`changepwd:${session.user.id}`);
    if (!pwdCheck.allowed) {
      const mins = Math.ceil(pwdCheck.retryAfterSeconds / 60);
      return {
        success: false,
        error: `Too many incorrect password attempts. Please try again in ${mins} minute(s).`,
      };
    }

    const isPasswordCorrect = await bcrypt.compare(emailPassword, user.passwordHash);
    if (!isPasswordCorrect) {
      await recordFailedRolePinAsync(`changepwd:${session.user.id}`);
      return {
        success: false,
        error: "Incorrect current shop password. Credentials were not saved.",
      };
    }
    await resetRolePinRateLimitAsync(`changepwd:${session.user.id}`);

    // Ensure Owner PIN and Staff PIN cannot be identical
    if (newOwnerPin && newStaffPin && newOwnerPin === newStaffPin) {
      return {
        success: false,
        error: "Owner PIN and Staff PIN cannot be the same.",
      };
    }

    if (newOwnerPin && !newStaffPin && user.staffPinHash) {
      const matchesStaff = await bcrypt.compare(newOwnerPin, user.staffPinHash);
      if (matchesStaff) {
        return {
          success: false,
          error: "New Owner PIN cannot be identical to the current Staff PIN.",
        };
      }
    }

    if (newStaffPin && !newOwnerPin && user.ownerPinHash) {
      const matchesOwner = await bcrypt.compare(newStaffPin, user.ownerPinHash);
      if (matchesOwner) {
        return {
          success: false,
          error: "New Staff PIN cannot be identical to the current Owner PIN.",
        };
      }
    }

    const updates: Record<string, unknown> = {};
    const passwordChanged = Boolean(newShopPassword && newShopPassword.trim().length >= 6);

    if (passwordChanged) {
      updates.passwordHash = await bcrypt.hash(newShopPassword!.trim(), 10);
      updates.passwordChangedAt = new Date();
      updates.ownerActiveSessionId = null;
      updates.staffActiveSessionId = null;
      updates.academyOwnerActiveSessionId = null;
      updates.academyStaffActiveSessionId = null;
    }

    if (newOwnerPin) {
      updates.ownerPinHash = await bcrypt.hash(newOwnerPin, 10);
    }
    if (newStaffPin) {
      updates.staffPinHash = await bcrypt.hash(newStaffPin, 10);
    }

    await User.updateOne({ _id: user._id }, { $set: updates });

    // Also update Tenant if pins are mirrored there
    const tenantUpdates: Record<string, unknown> = {};
    if (newOwnerPin) tenantUpdates.ownerPinHash = updates.ownerPinHash;
    if (newStaffPin) tenantUpdates.staffPinHash = updates.staffPinHash;
    if (Object.keys(tenantUpdates).length > 0) {
      await Tenant.updateOne({ _id: user.tenantId }, { $set: tenantUpdates });
    }

    if (passwordChanged) {
      if (user.ownerEmail) {
        await resetEmailLoginRateLimitAsync(user.ownerEmail);
      }
      // Invalidate all active sessions across all devices for this shop
      await triggerTenantEvent({
        tenantId: user.tenantId.toString(),
        event: "shop_password_changed",
        data: {
          message: "Master shop password has been changed. All active sessions have been signed out.",
        },
      });

      await lockRoleSessionAction();

      return {
        success: true,
        passwordChanged: true,
        message: "Shop password updated successfully. Logging out all sessions...",
      };
    }

    return { success: true, message: "Role PINs updated successfully." };
  } catch (error) {
    console.error("[AuthAction] changeRolePinsAction error:", error);
    return {
      success: false,
      error: "Failed to update credentials. Please try again.",
    };
  }
}

/**
 * Dispatches a 6-digit verification code to the registered owner email
 * to reset forgotten Role PINs.
 */
export async function requestForgotPinOtpAction(): Promise<{
  success: boolean;
  maskedEmail?: string;
  error?: string;
}> {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return {
        success: false,
        error: "Shop account session expired. Please sign in with email and password first.",
      };
    }

    const forgotSendKey = `send:${session.user.tenantId || session.user.id}`;
    const sendCheck = await checkForgotPinRateLimitAsync(forgotSendKey);
    if (!sendCheck.allowed) {
      const mins = Math.ceil(sendCheck.retryAfterSeconds / 60);
      return {
        success: false,
        error: `Too many PIN reset requests. Please wait ${mins} minute(s) before requesting another code.`,
      };
    }

    await connectToDatabase();
    const user = await User.findById(session.user.id);
    const tenant = user ? await Tenant.findById(user.tenantId) : null;

    if (!user || !tenant) {
      return { success: false, error: "Salon account details not found." };
    }
    if (tenant.status === "suspended") {
      return { success: false, error: "This salon account is suspended." };
    }

    await recordFailedForgotPinAsync(forgotSendKey);

    // Generate 6-digit numeric OTP
    const otp = crypto.randomInt(100000, 1000000).toString();
    const resetOtpHash = await bcrypt.hash(otp, 10);
    const resetOtpExpiresAt = new Date(Date.now() + 15 * 60 * 1000); // 15 mins

    await User.updateOne(
      { _id: user._id },
      { $set: { resetOtpHash, resetOtpExpiresAt } }
    );
    await resetForgotPinRateLimitAsync(`verify:${session.user.tenantId || session.user.id}`);

    // Send professional minimalist email
    const sent = await sendForgotPinOtpEmail({
      to: user.ownerEmail,
      salonName: tenant.name || "Salon",
      otp,
      expiresInMinutes: 15,
    });

    if (!sent) {
      return {
        success: false,
        error: "Unable to dispatch verification code email. Please contact support or try again.",
      };
    }

    return {
      success: true,
      maskedEmail: maskEmail(user.ownerEmail),
    };
  } catch (error) {
    console.error("[AuthAction] requestForgotPinOtpAction error:", error);
    return {
      success: false,
      error: "Unable to send verification code. Please try again or contact support.",
    };
  }
}

/**
 * Verifies the 6-digit email OTP and sets new Owner and Staff PINs immediately.
 */
export async function verifyOtpAndResetPinsAction(rawInput: unknown): Promise<{
  success: boolean;
  role?: "owner";
  activeSessionId?: string;
  error?: string;
}> {
  try {
    const parsed = resetPinOtpSchema.safeParse(rawInput);
    if (!parsed.success) {
      const firstErr = parsed.error.issues[0]?.message || "Invalid input";
      return { success: false, error: firstErr };
    }

    const { otp, newOwnerPin, newStaffPin } = parsed.data;

    if (!newOwnerPin && !newStaffPin) {
      return {
        success: false,
        error: "Please enter at least one new PIN to reset.",
      };
    }

    if (newOwnerPin && newStaffPin && newOwnerPin === newStaffPin) {
      return {
        success: false,
        error: "Owner PIN and Staff PIN cannot be the same.",
      };
    }

    const session = await auth();
    if (!session?.user?.id) {
      return { success: false, error: "Session expired. Please log in again." };
    }

    const forgotVerifyKey = `verify:${session.user.tenantId || session.user.id}`;
    const verifyCheck = await checkForgotPinRateLimitAsync(forgotVerifyKey);
    if (!verifyCheck.allowed) {
      const mins = Math.ceil(verifyCheck.retryAfterSeconds / 60);
      return {
        success: false,
        error: `Too many invalid OTP attempts. PIN reset is locked for ${mins} minute(s).`,
      };
    }

    await connectToDatabase();
    const user = await User.findById(session.user.id);
    if (!user) {
      return { success: false, error: "Salon account not found." };
    }

    const tenantStatusDoc = await Tenant.collection.findOne(
      { _id: user.tenantId },
      { projection: { status: 1 } }
    );
    if (!tenantStatusDoc || tenantStatusDoc.status === "suspended") {
      return { success: false, error: "This salon account is suspended." };
    }

    // If updating only Owner PIN, check it doesn't match current Staff PIN
    if (newOwnerPin && !newStaffPin && user.staffPinHash) {
      const matchesStaff = await bcrypt.compare(newOwnerPin, user.staffPinHash);
      if (matchesStaff) {
        return {
          success: false,
          error: "New Owner PIN cannot be identical to the current Staff PIN.",
        };
      }
    }

    // If updating only Staff PIN, check it doesn't match current Owner PIN
    if (newStaffPin && !newOwnerPin && user.ownerPinHash) {
      const matchesOwner = await bcrypt.compare(newStaffPin, user.ownerPinHash);
      if (matchesOwner) {
        return {
          success: false,
          error: "New Staff PIN cannot be identical to the current Owner PIN.",
        };
      }
    }

    if (!user.resetOtpHash || !user.resetOtpExpiresAt) {
      return {
        success: false,
        error: "No active reset request found. Please request a new code.",
      };
    }

    if (new Date() > new Date(user.resetOtpExpiresAt)) {
      return {
        success: false,
        error: "Verification code has expired. Please request a new code.",
      };
    }

    const isMatch = await bcrypt.compare(otp, user.resetOtpHash);
    if (!isMatch) {
      const fail = await recordFailedForgotPinAsync(forgotVerifyKey);
      if (!fail.allowed) {
        await User.updateOne(
          { _id: user._id },
          { $set: { resetOtpHash: null, resetOtpExpiresAt: null } }
        );
        const mins = Math.ceil(fail.retryAfterSeconds / 60);
        return {
          success: false,
          error: `Maximum invalid OTP attempts reached. Code invalidated; locked for ${mins} minute(s).`,
        };
      }
      return {
        success: false,
        error: `Invalid 6-digit verification code. (${fail.remainingAttempts} attempt(s) remaining)`,
      };
    }

    await resetForgotPinRateLimitAsync(forgotVerifyKey);

    // Generate new activeSessionId for Owner to unlock the current workspace
    const workspace = await resolveRequestWorkspace();
    const activeSessionId = crypto.randomUUID();
    const ownerSessionField = getActiveSessionField("owner", workspace);

    const userUpdates: Record<string, unknown> = {
      [ownerSessionField]: activeSessionId,
      lastRoleLoginAt: new Date(),
      resetOtpHash: null,
      resetOtpExpiresAt: null,
    };
    const tenantUpdates: Record<string, unknown> = {};

    if (newOwnerPin) {
      const ownerPinHash = await bcrypt.hash(newOwnerPin, 10);
      userUpdates.ownerPinHash = ownerPinHash;
      tenantUpdates.ownerPinHash = ownerPinHash;
    }

    if (newStaffPin) {
      const staffPinHash = await bcrypt.hash(newStaffPin, 10);
      userUpdates.staffPinHash = staffPinHash;
      tenantUpdates.staffPinHash = staffPinHash;
    }

    await User.updateOne({ _id: user._id }, { $set: userUpdates });

    if (Object.keys(tenantUpdates).length > 0) {
      await Tenant.updateOne({ _id: user.tenantId }, { $set: tenantUpdates });
    }

    // Set role session cookie for owner
    await setRoleSessionCookie({
      tenantId: user.tenantId.toString(),
      userId: user._id.toString(),
      role: "owner",
      workspace,
      activeSessionId,
    });

    // Broadcast instant displacement event to any other device currently open as Owner in the same workspace
    await triggerTenantEvent({
      tenantId: user.tenantId.toString(),
      event: "role_session_displaced",
      data: {
        role: "owner",
        workspace,
        newSessionId: activeSessionId,
      },
    });

    return { success: true, role: "owner", activeSessionId };
  } catch (error) {
    console.error("[AuthAction] verifyOtpAndResetPinsAction error:", error);
    return {
      success: false,
      error: "Failed to reset PINs. Please try again.",
    };
  }
}

/**
 * Returns the masked owner email hint (e.g. ga****@gmail.com) for the currently
 * signed-in shop owner when opening password reset from Manage Passwords.
 */
export async function getMaskedShopEmailHintAction(): Promise<{
  success: boolean;
  maskedEmail?: string;
  error?: string;
}> {
  try {
    const session = await auth();
    const roleSession = await getRoleSession();
    if (!session?.user?.id || !session?.user?.tenantId || roleSession.role !== "owner") {
      return { success: false, error: "Owner session required." };
    }

    await connectToDatabase();
    const user = await User.findOne({
      _id: session.user.id,
      tenantId: session.user.tenantId,
    })
      .select("ownerEmail")
      .lean();

    if (!user?.ownerEmail) {
      return { success: false, error: "Salon account not found." };
    }

    return {
      success: true,
      maskedEmail: maskEmail(user.ownerEmail),
    };
  } catch (err) {
    console.error("[AuthAction] getMaskedShopEmailHintAction error:", err);
    return { success: false, error: "Unable to load email hint." };
  }
}

interface PasswordResetOtpJwtPayload {
  purpose: "main_password_reset_otp";
  userId: string;
  tenantId: string;
  email: string;
}

interface PasswordResetVerifiedJwtPayload {
  purpose: "main_password_reset_verified";
  userId: string;
  tenantId: string;
  email: string;
  nonce: string;
}

/**
 * Step 1 of Main Password Reset:
 * Verifies the entered email belongs to the shop (in manage mode, matches the signed-in tenant's
 * ownerEmail; in login mode, matches an active User), generates & emails a 6-digit OTP.
 */
export async function requestMainPasswordResetOtpAction(rawInput: unknown): Promise<{
  success: boolean;
  resetToken?: string;
  maskedEmail?: string;
  provider?: "brevo" | "smtp" | "mock";
  error?: string;
  retryAfterSeconds?: number;
}> {
  try {
    const parsed = requestMainPasswordResetOtpSchema.safeParse(rawInput);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || "Please enter a valid email address.",
      };
    }

    const { email, mode } = parsed.data;
    const cleanEmail = email.toLowerCase().trim();

    const rateCheck = await checkPasswordResetRateLimitAsync(cleanEmail);
    const sendRateCheck = await checkPasswordResetSendRateLimitAsync(cleanEmail);
    if (!rateCheck.allowed || !sendRateCheck.allowed) {
      const retryAfter = Math.max(rateCheck.retryAfterSeconds, sendRateCheck.retryAfterSeconds);
      const mins = Math.ceil(retryAfter / 60);
      return {
        success: false,
        error: `Too many reset attempts. Please wait ${mins} minute(s) before requesting another OTP.`,
        retryAfterSeconds: retryAfter,
      };
    }

    await connectToDatabase();

    let userDoc: {
      _id: { toString(): string };
      tenantId: { toString(): string };
      ownerEmail: string;
    } | null = null;

    if (mode === "manage") {
      const session = await auth();
      const roleSession = await getRoleSession();
      if (!session?.user?.id || !session?.user?.tenantId || roleSession.role !== "owner") {
        return {
          success: false,
          error: "Permission denied. Owner session is required to reset from settings.",
        };
      }

      const activeUser = await User.findOne({
        _id: session.user.id,
        tenantId: session.user.tenantId,
      })
        .select("_id tenantId ownerEmail")
        .lean();

      if (!activeUser) {
        return { success: false, error: "Salon account not found." };
      }

      if (activeUser.ownerEmail.toLowerCase().trim() !== cleanEmail) {
        await recordFailedPasswordResetAsync(cleanEmail);
        return {
          success: false,
          error: "This email does not match the registered main account linked to this shop.",
        };
      }

      userDoc = activeUser;
    } else {
      const matchedUser = await User.findOne({ ownerEmail: cleanEmail })
        .select("_id tenantId ownerEmail")
        .lean();
      if (!matchedUser) {
        await recordFailedPasswordResetAsync(cleanEmail);
        return {
          success: false,
          error:
            "Unable to verify that email for an active salon account. Please double-check or contact Galla Support.",
        };
      }
      userDoc = matchedUser;
    }

    const tenant = await Tenant.findById(userDoc.tenantId)
      .select("name status")
      .lean();
    if (!tenant || tenant.status === "suspended") {
      return {
        success: false,
        error:
          "Unable to verify that email for an active salon account. Please double-check or contact Galla Support.",
      };
    }

    await recordPasswordResetSendAsync(cleanEmail);

    const otp = crypto.randomInt(100000, 1000000).toString();
    const resetOtpHash = await bcrypt.hash(otp, 10);
    const resetOtpExpiresAt = new Date(Date.now() + 15 * 60 * 1000);

    await User.updateOne(
      { _id: userDoc._id.toString(), tenantId: userDoc.tenantId.toString() },
      { $set: { resetOtpHash, resetOtpExpiresAt } },
    );

    const emailRes = await sendMainPasswordResetOtpEmail({
      to: userDoc.ownerEmail,
      salonName: tenant.name || "Salon",
      otp,
      expiresInMinutes: 15,
    });

    if (!emailRes.success) {
      await User.updateOne(
        { _id: userDoc._id.toString(), tenantId: userDoc.tenantId.toString() },
        { $set: { resetOtpHash: null, resetOtpExpiresAt: null } },
      );
      return {
        success: false,
        error:
          emailRes.error ||
          "Unable to send verification OTP email. Please try again.",
      };
    }

    const tokenPayload: PasswordResetOtpJwtPayload = {
      purpose: "main_password_reset_otp",
      userId: userDoc._id.toString(),
      tenantId: userDoc.tenantId.toString(),
      email: userDoc.ownerEmail.toLowerCase().trim(),
    };

    const resetToken = await new SignJWT(
      tokenPayload as unknown as Record<string, unknown>,
    )
      .setProtectedHeader({ alg: "HS256" })
      .setIssuedAt()
      .setExpirationTime("15m")
      .sign(getJwtSecret());

    return {
      success: true,
      resetToken,
      maskedEmail: maskEmail(userDoc.ownerEmail),
      provider: emailRes.provider,
    };
  } catch (err) {
    console.error("[AuthAction] requestMainPasswordResetOtpAction error:", err);
    return {
      success: false,
      error: "Failed to dispatch verification OTP. Please try again.",
    };
  }
}

/**
 * Step 2 of Main Password Reset:
 * Verifies the 6-digit OTP and issues a single-use verification token for Step 3.
 */
export async function verifyMainPasswordResetOtpAction(rawInput: unknown): Promise<{
  success: boolean;
  verifiedResetToken?: string;
  maskedEmail?: string;
  error?: string;
  retryAfterSeconds?: number;
}> {
  try {
    const parsed = verifyMainPasswordResetOtpSchema.safeParse(rawInput);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || "Please enter a valid 6-digit OTP.",
      };
    }

    const { resetToken, otp } = parsed.data;

    let payload: PasswordResetOtpJwtPayload;
    try {
      const verified = await jwtVerify(resetToken, getJwtSecret());
      payload = verified.payload as unknown as PasswordResetOtpJwtPayload;
    } catch {
      return {
        success: false,
        error: "Verification code session expired. Please request a fresh OTP.",
      };
    }

    if (
      payload.purpose !== "main_password_reset_otp" ||
      !payload.userId ||
      !payload.tenantId ||
      !payload.email
    ) {
      return { success: false, error: "Invalid verification session." };
    }

    const rateCheck = await checkPasswordResetRateLimitAsync(payload.email);
    if (!rateCheck.allowed) {
      const mins = Math.ceil(rateCheck.retryAfterSeconds / 60);
      return {
        success: false,
        error: `Too many invalid OTP attempts. Locked for ${mins} minute(s).`,
        retryAfterSeconds: rateCheck.retryAfterSeconds,
      };
    }

    await connectToDatabase();
    const user = await User.findOne({
      _id: payload.userId,
      tenantId: payload.tenantId,
    })
      .select("_id tenantId ownerEmail resetOtpHash resetOtpExpiresAt")
      .lean();

    if (!user || !user.resetOtpHash || !user.resetOtpExpiresAt) {
      return {
        success: false,
        error: "No active OTP request found. Please request a new code.",
      };
    }

    if (new Date() > new Date(user.resetOtpExpiresAt)) {
      return {
        success: false,
        error: "Verification OTP has expired. Please request a fresh code.",
      };
    }

    const isOtpValid = await bcrypt.compare(otp, user.resetOtpHash);
    if (!isOtpValid) {
      const fail = await recordFailedPasswordResetAsync(payload.email);
      if (!fail.allowed) {
        await User.updateOne(
          { _id: user._id, tenantId: user.tenantId },
          { $set: { resetOtpHash: null, resetOtpExpiresAt: null } }
        );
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

    // Consume OTP immediately and store single-use verified nonce for Step 3
    const verifiedNonce = crypto.randomUUID();
    const verifiedNonceHash = await bcrypt.hash(verifiedNonce, 8);
    const verifiedExpiresAt = new Date(Date.now() + 10 * 60 * 1000);

    await User.updateOne(
      { _id: user._id, tenantId: user.tenantId },
      { $set: { resetOtpHash: verifiedNonceHash, resetOtpExpiresAt: verifiedExpiresAt } },
    );

    await resetPasswordResetRateLimitAsync(payload.email);

    const verifiedPayload: PasswordResetVerifiedJwtPayload = {
      purpose: "main_password_reset_verified",
      userId: user._id.toString(),
      tenantId: user.tenantId.toString(),
      email: user.ownerEmail.toLowerCase().trim(),
      nonce: verifiedNonce,
    };

    const verifiedResetToken = await new SignJWT(
      verifiedPayload as unknown as Record<string, unknown>,
    )
      .setProtectedHeader({ alg: "HS256" })
      .setIssuedAt()
      .setExpirationTime("10m")
      .sign(getJwtSecret());

    return {
      success: true,
      verifiedResetToken,
      maskedEmail: maskEmail(user.ownerEmail),
    };
  } catch (err) {
    console.error("[AuthAction] verifyMainPasswordResetOtpAction error:", err);
    return {
      success: false,
      error: "Failed to verify OTP. Please try again.",
    };
  }
}

/**
 * Step 3 of Main Password Reset:
 * Saves the new main password (and optional new Owner/Staff Role PINs), invalidates
 * existing sessions, and clears any active login rate-limit locks for this account.
 */
export async function completeMainPasswordResetAction(rawInput: unknown): Promise<{
  success: boolean;
  email?: string;
  message?: string;
  error?: string;
}> {
  try {
    const parsed = completeMainPasswordResetSchema.safeParse(rawInput);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || "Invalid password reset details.",
      };
    }

    const {
      verifiedResetToken,
      newPassword,
      newOwnerPin,
      newStaffPin,
    } = parsed.data;

    let payload: PasswordResetVerifiedJwtPayload;
    try {
      const verified = await jwtVerify(verifiedResetToken, getJwtSecret());
      payload = verified.payload as unknown as PasswordResetVerifiedJwtPayload;
    } catch {
      return {
        success: false,
        error: "Password reset session expired. Please verify your email OTP again.",
      };
    }

    if (
      payload.purpose !== "main_password_reset_verified" ||
      !payload.userId ||
      !payload.tenantId ||
      !payload.nonce
    ) {
      return { success: false, error: "Invalid password reset session." };
    }

    await connectToDatabase();
    const user = await User.findOne({
      _id: payload.userId,
      tenantId: payload.tenantId,
    });

    if (!user || !user.resetOtpHash || !user.resetOtpExpiresAt) {
      return {
        success: false,
        error: "Reset session already used or expired. Please request a new OTP.",
      };
    }

    if (new Date() > new Date(user.resetOtpExpiresAt)) {
      return {
        success: false,
        error: "Reset session expired. Please request a new OTP.",
      };
    }

    const isNonceValid = await bcrypt.compare(payload.nonce, user.resetOtpHash);
    if (!isNonceValid) {
      return {
        success: false,
        error: "Invalid or already consumed reset session.",
      };
    }

    const cleanOwnerPin = newOwnerPin?.trim() || "";
    const cleanStaffPin = newStaffPin?.trim() || "";

    if (cleanOwnerPin && !cleanStaffPin && user.staffPinHash) {
      const matchesStaff = await bcrypt.compare(cleanOwnerPin, user.staffPinHash);
      if (matchesStaff) {
        return {
          success: false,
          error: "New Owner PIN cannot be identical to the current Staff PIN.",
        };
      }
    }

    if (cleanStaffPin && !cleanOwnerPin && user.ownerPinHash) {
      const matchesOwner = await bcrypt.compare(cleanStaffPin, user.ownerPinHash);
      if (matchesOwner) {
        return {
          success: false,
          error: "New Staff PIN cannot be identical to the current Owner PIN.",
        };
      }
    }

    const passwordHash = await bcrypt.hash(newPassword.trim(), 10);
    const userUpdates: Record<string, unknown> = {
      passwordHash,
      passwordChangedAt: new Date(),
      ownerActiveSessionId: null,
      staffActiveSessionId: null,
      academyOwnerActiveSessionId: null,
      academyStaffActiveSessionId: null,
      resetOtpHash: null,
      resetOtpExpiresAt: null,
    };

    const tenantUpdates: Record<string, unknown> = {};
    if (cleanOwnerPin) {
      const ownerPinHash = await bcrypt.hash(cleanOwnerPin, 10);
      userUpdates.ownerPinHash = ownerPinHash;
      tenantUpdates.ownerPinHash = ownerPinHash;
    }
    if (cleanStaffPin) {
      const staffPinHash = await bcrypt.hash(cleanStaffPin, 10);
      userUpdates.staffPinHash = staffPinHash;
      tenantUpdates.staffPinHash = staffPinHash;
    }

    await User.updateOne(
      { _id: user._id, tenantId: user.tenantId },
      { $set: userUpdates },
    );

    if (Object.keys(tenantUpdates).length > 0) {
      await Tenant.updateOne({ _id: user.tenantId }, { $set: tenantUpdates });
    }

    await Promise.all([
      resetEmailLoginRateLimitAsync(user.ownerEmail),
      resetPasswordResetRateLimitAsync(user.ownerEmail),
    ]);

    try {
      await triggerTenantEvent({
        tenantId: user.tenantId.toString(),
        event: "shop_password_changed",
        data: {
          message:
            "Master shop password has been reset. All active sessions have been signed out.",
        },
      });
    } catch (pusherErr) {
      console.error("[AuthAction] Pusher broadcast skipped:", pusherErr);
    }

    return {
      success: true,
      email: user.ownerEmail,
      message: "Main password updated successfully.",
    };
  } catch (err) {
    console.error("[AuthAction] completeMainPasswordResetAction error:", err);
    return {
      success: false,
      error: "Failed to save new password. Please try again.",
    };
  }
}
