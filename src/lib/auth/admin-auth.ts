import crypto from "crypto";
import { cache } from "react";
import { SignJWT, jwtVerify } from "jose";
import { cookies, headers } from "next/headers";

function timingSafeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Verifies CRON_SECRET fail-closed using constant-time comparison (header-only, no query strings).
 */
export function verifyCronSecretRequest(
  request: Request,
  options?: { allowDevBypass?: boolean; extraHeaderName?: string }
): { ok: true } | { ok: false; status: 401 | 500; error: string } {
  if (options?.allowDevBypass && process.env.NODE_ENV === "development") {
    return { ok: true };
  }

  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) {
    return {
      ok: false,
      status: 500,
      error: "CRON_SECRET is not configured.",
    };
  }

  const authHeader = request.headers.get("authorization");
  if (authHeader && timingSafeEquals(authHeader, `Bearer ${cronSecret}`)) {
    return { ok: true };
  }

  if (options?.extraHeaderName) {
    const extraHeader = request.headers.get(options.extraHeaderName);
    if (extraHeader && timingSafeEquals(extraHeader, cronSecret)) {
      return { ok: true };
    }
  }

  return { ok: false, status: 401, error: "Unauthorized" };
}

import {
  HQ_COOKIE_NAME,
  HQ_SECURE_COOKIE_NAME,
  getHqCookieName,
  isSecureRequestHeaders,
} from "@/lib/auth/hq-host";

const isProdEnv = Boolean(
  process.env.VERCEL || process.env.NODE_ENV === "production"
);
const rawHqSecret =
  process.env.HQ_AUTH_SECRET ||
  process.env.AUTH_SECRET ||
  process.env.NEXTAUTH_SECRET;
if (isProdEnv && !rawHqSecret) {
  throw new Error("HQ_AUTH_SECRET or AUTH_SECRET must be configured in production.");
}

const rawImpersonationSecret =
  process.env.HQ_IMPERSONATION_SECRET || rawHqSecret;
if (isProdEnv && !rawImpersonationSecret) {
  throw new Error("HQ_IMPERSONATION_SECRET or AUTH_SECRET must be configured in production.");
}

export const ADMIN_SECRET = new TextEncoder().encode(
  rawHqSecret || "galla-dev-admin-secret-only"
);

export const HQ_IMPERSONATION_SECRET = new TextEncoder().encode(
  rawImpersonationSecret || "galla-dev-impersonation-secret-only"
);

export { HQ_COOKIE_NAME, HQ_SECURE_COOKIE_NAME, getHqCookieName };

export interface HqSessionPayload {
  adminId: string;
  email: string;
  name?: string;
  role: string;
  activeSessionId?: string | null;
  mustChangePassword?: boolean;
  purpose?: string;
  iat?: number;
}

export interface HqImpersonationPayload {
  jti: string;
  tenantId: string;
  adminId: string;
  adminEmail: string;
  purpose: "impersonation";
}

export async function isHqSecureRequest(): Promise<boolean> {
  const hdrs = await headers();
  return isSecureRequestHeaders(
    hdrs.get("host"),
    hdrs.get("x-forwarded-proto"),
  );
}

export async function getHqClientIp(): Promise<string | null> {
  try {
    const hdrs = await headers();
    const forwarded = hdrs.get("x-forwarded-for");
    if (forwarded) return forwarded.split(",")[0].trim();
    return hdrs.get("x-real-ip");
  } catch {
    return null;
  }
}

export async function setHqSessionCookie(token: string): Promise<void> {
  const isSecure = await isHqSecureRequest();
  const cookieName = getHqCookieName(isSecure);
  const cookieStore = await cookies();
  cookieStore.set(cookieName, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: isSecure,
    path: "/",
    maxAge: 60 * 60 * 24,
  });
}

export async function clearHqSessionCookie(): Promise<void> {
  const isSecure = await isHqSecureRequest();
  const cookieStore = await cookies();
  cookieStore.delete(getHqCookieName(isSecure));
  // Clear legacy cookie name too if migrating from pre-hardening local/prod state
  cookieStore.delete(HQ_COOKIE_NAME);
}

export async function signHqSession(payload: HqSessionPayload): Promise<string> {
  return new SignJWT({
    ...payload,
    purpose: "hq_session",
  } as unknown as Record<string, unknown>)
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("24h")
    .sign(ADMIN_SECRET);
}

export async function verifyHqSession(token: string): Promise<HqSessionPayload | null> {
  try {
    const { payload } = await jwtVerify(token, ADMIN_SECRET);
    if (payload.purpose !== "hq_session") {
      return null;
    }
    return payload as unknown as HqSessionPayload;
  } catch {
    return null;
  }
}

export async function signHqImpersonationToken(
  payload: Omit<HqImpersonationPayload, "purpose">,
): Promise<string> {
  return new SignJWT({
    ...payload,
    purpose: "impersonation",
  } as unknown as Record<string, unknown>)
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("60s")
    .sign(HQ_IMPERSONATION_SECRET);
}

export async function verifyHqImpersonationToken(
  token: string,
): Promise<HqImpersonationPayload | null> {
  try {
    const { payload } = await jwtVerify(token, HQ_IMPERSONATION_SECRET);
    if (
      payload.purpose !== "impersonation" ||
      typeof payload.jti !== "string" ||
      typeof payload.tenantId !== "string" ||
      typeof payload.adminId !== "string" ||
      typeof payload.adminEmail !== "string"
    ) {
      return null;
    }
    return payload as unknown as HqImpersonationPayload;
  } catch {
    return null;
  }
}

const verifyHqSessionCached = cache(
  async (token: string): Promise<HqSessionPayload | null> => {
    const payload = await verifyHqSession(token);
    if (!payload || !payload.adminId) return null;

    try {
      const { connectToDatabase } = await import("@/lib/db/mongodb");
      const { default: SuperAdmin } = await import("@/lib/db/models/super-admin.model");
      await connectToDatabase();

      const admin = await SuperAdmin.findById(payload.adminId)
        .select("name activeSessionId isActive passwordChangedAt mustChangePassword")
        .lean();
      if (!admin || !admin.isActive) {
        return null;
      }

      // Single-device concurrency check:
      // If activeSessionId is not present or doesn't match the current DB session, session is displaced.
      if (!payload.activeSessionId || admin.activeSessionId !== payload.activeSessionId) {
        return null;
      }

      // Invalidate tokens issued strictly before the last password change (1s clock tolerance)
      if (admin.passwordChangedAt && typeof payload.iat === "number") {
        if (payload.iat * 1000 < new Date(admin.passwordChangedAt).getTime() - 1000) {
          return null;
        }
      }

      return {
        ...payload,
        name: admin.name,
        mustChangePassword: Boolean(admin.mustChangePassword),
      };
    } catch (err) {
      console.error("[getHqSession] Failed to verify activeSessionId:", err);
      return null;
    }
  },
);

export async function getHqSession(): Promise<HqSessionPayload | null> {
  const cookieStore = await cookies();
  const isSecure = await isHqSecureRequest();
  const activeCookieName = getHqCookieName(isSecure);
  const token = cookieStore.get(activeCookieName)?.value;
  if (!token) return null;

  const session = await verifyHqSessionCached(token);
  if (!session) {
    try {
      cookieStore.delete(activeCookieName);
    } catch {
      // cookies() is read-only in Server Components; cookie deletion is handled on redirect by middleware
    }
    return null;
  }

  return session;
}

export async function recordAdminAuditLog(entry: {
  adminId?: string | null;
  adminEmail: string;
  action: import("@/lib/db/models/admin-audit-log.model").AdminAuditAction;
  tenantId?: string | null;
  tenantName?: string | null;
  tenantCode?: string | null;
  reason?: string | null;
  ipAddress?: string | null;
  metadata?: Record<string, unknown> | null;
}): Promise<void> {
  try {
    const { connectToDatabase } = await import("@/lib/db/mongodb");
    const { AdminAuditLog } = await import("@/lib/db/models/admin-audit-log.model");
    await connectToDatabase();
    const ipAddress = entry.ipAddress ?? (await getHqClientIp());
    await AdminAuditLog.create({
      adminId: entry.adminId || null,
      adminEmail: entry.adminEmail.toLowerCase(),
      action: entry.action,
      tenantId: entry.tenantId || null,
      tenantName: entry.tenantName || null,
      tenantCode: entry.tenantCode || null,
      reason: entry.reason || null,
      ipAddress,
      metadata: entry.metadata || null,
    });
  } catch (err) {
    console.error("[recordAdminAuditLog] Failed to write audit log:", err);
  }
}
