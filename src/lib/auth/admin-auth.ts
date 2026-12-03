import crypto from "crypto";
import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";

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

const isProdEnv = Boolean(
  process.env.VERCEL || process.env.NODE_ENV === "production"
);
const rawAdminSecret = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET;
if (isProdEnv && !rawAdminSecret) {
  throw new Error("AUTH_SECRET must be configured in production.");
}

export const ADMIN_SECRET = new TextEncoder().encode(
  rawAdminSecret || "galla-dev-admin-secret-only"
);

export const HQ_COOKIE_NAME = "galla_hq_session";

export interface HqSessionPayload {
  adminId: string;
  email: string;
  role: string;
  activeSessionId?: string | null;
}

export async function signHqSession(payload: HqSessionPayload): Promise<string> {
  return new SignJWT(payload as unknown as Record<string, unknown>)
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("24h")
    .sign(ADMIN_SECRET);
}

export async function verifyHqSession(token: string): Promise<HqSessionPayload | null> {
  try {
    const { payload } = await jwtVerify(token, ADMIN_SECRET);
    return payload as unknown as HqSessionPayload;
  } catch {
    return null;
  }
}

export async function getHqSession(): Promise<HqSessionPayload | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(HQ_COOKIE_NAME)?.value;
  if (!token) return null;

  const payload = await verifyHqSession(token);
  if (!payload || !payload.adminId) return null;

  try {
    const { connectToDatabase } = await import("@/lib/db/mongodb");
    const { default: SuperAdmin } = await import("@/lib/db/models/super-admin.model");
    await connectToDatabase();

    const safeDeleteCookie = () => {
      try {
        cookieStore.delete(HQ_COOKIE_NAME);
      } catch {
        // cookies() is read-only in Server Components; cookie deletion is handled on redirect by middleware
      }
    };

    const admin = await SuperAdmin.findById(payload.adminId).select("activeSessionId isActive");
    if (!admin || !admin.isActive) {
      safeDeleteCookie();
      return null;
    }

    // Single-device concurrency check:
    // If activeSessionId is not present or doesn't match the current DB session, session is displaced.
    if (!payload.activeSessionId || admin.activeSessionId !== payload.activeSessionId) {
      safeDeleteCookie();
      return null;
    }

    return payload;
  } catch (err) {
    console.error("[getHqSession] Failed to verify activeSessionId:", err);
    return null;
  }
}
