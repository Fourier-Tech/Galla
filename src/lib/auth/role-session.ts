import { cookies, headers } from "next/headers";
import { SignJWT, jwtVerify } from "jose";
import { Types } from "mongoose";
import type { Session } from "next-auth";
import { connectToDatabase } from "@/lib/db/mongodb";
import { User } from "@/lib/db/models/user.model";
import { Tenant } from "@/lib/db/models/tenant.model";
import { auth } from "@/lib/auth/auth";
import { isAcademyHostname, isSecureRequestHeaders } from "@/lib/auth/hq-host";

export const ROLE_SESSION_COOKIE = "galla_role_session";

export type ActiveRole = "owner" | "staff" | "admin";
export type WorkspaceModule = "shop" | "academy";
export type ActiveSessionField =
  | "ownerActiveSessionId"
  | "staffActiveSessionId"
  | "academyOwnerActiveSessionId"
  | "academyStaffActiveSessionId";

export function getActiveSessionField(
  role: "owner" | "staff",
  workspace: WorkspaceModule = "shop",
): ActiveSessionField {
  if (workspace === "academy") {
    return role === "owner" ? "academyOwnerActiveSessionId" : "academyStaffActiveSessionId";
  }
  return role === "owner" ? "ownerActiveSessionId" : "staffActiveSessionId";
}

export async function resolveRequestWorkspace(): Promise<WorkspaceModule> {
  const hdrs = await headers();
  const host = hdrs.get("x-forwarded-host") || hdrs.get("x-galla-host") || hdrs.get("host");
  if (isAcademyHostname(host)) return "academy";
  const gallaPath = hdrs.get("x-galla-pathname") || "";
  if (gallaPath === "/academy" || gallaPath.startsWith("/academy/")) return "academy";
  return "shop";
}

export interface RoleSessionPayload {
  tenantId: string;
  userId: string;
  role: ActiveRole;
  workspace?: WorkspaceModule;
  activeSessionId: string;
  issuedAt: number;
}

export function getJwtSecret(): Uint8Array {
  const isProd = Boolean(
    process.env.VERCEL || process.env.NODE_ENV === "production"
  );
  const secret = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET;
  if (isProd && !secret) {
    throw new Error("AUTH_SECRET must be configured in production.");
  }
  return new TextEncoder().encode(
    secret || "galla-dev-role-session-secret-only"
  );
}

/**
 * Creates and sets an ephemeral, session-scoped cookie for the verified Role (Owner or Staff).
 * Omission of maxAge/expires ensures the browser clears it when the browser window closes.
 */
export async function setRoleSessionCookie(payload: Omit<RoleSessionPayload, "issuedAt">): Promise<string> {
  const fullPayload: RoleSessionPayload = {
    ...payload,
    issuedAt: Date.now(),
  };

  const jwt = await new SignJWT(fullPayload as unknown as Record<string, unknown>)
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("30d")
    .sign(getJwtSecret());

  const hdrs = await headers();
  const isSecure = isSecureRequestHeaders(
    hdrs.get("host"),
    hdrs.get("x-forwarded-proto"),
  );

  const cookieStore = await cookies();
  cookieStore.set(ROLE_SESSION_COOKIE, jwt, {
    httpOnly: true,
    secure: isSecure,
    sameSite: "lax",
    path: "/",
    // Ephemeral session cookie: clears automatically when browser/session ends
  });

  return jwt;
}

/**
 * Clears the ephemeral role session cookie (used on manual lock, shop login, or sign out).
 */
export async function clearRoleSessionCookie(): Promise<void> {
  try {
    const cookieStore = await cookies();
    cookieStore.delete(ROLE_SESSION_COOKIE);
  } catch (err) {
    // Ignore cookie deletion failure if headers were already sent
  }
}

export interface GetRoleSessionResult {
  role: "owner" | "staff" | "admin" | null;
  tenantId?: string;
  userId?: string;
  activeSessionId?: string;
  evicted?: boolean;
}

/**
 * Reads and verifies the role session cookie, checking single-device concurrency against MongoDB
 * and guaranteeing that the role was authenticated AFTER the current shop account login.
 */
export async function getRoleSession(
  existingShopSession?: Session | null
): Promise<GetRoleSessionResult> {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get(ROLE_SESSION_COOKIE)?.value;

    if (!token) {
      return { role: null, evicted: false };
    }

    const { payload } = await jwtVerify(token, getJwtSecret());
    const rolePayload = payload as unknown as RoleSessionPayload;

    if (
      !rolePayload.userId ||
      !rolePayload.tenantId ||
      !rolePayload.role ||
      !rolePayload.activeSessionId ||
      !rolePayload.issuedAt
    ) {
      return { role: null, evicted: false };
    }

    // Always verify outer shop account session BEFORE trusting any role cookie (including admin impersonation)
    const shopSession =
      existingShopSession !== undefined ? existingShopSession : await auth();
    if (!shopSession?.user?.id || !shopSession.user.tenantId) {
      return { role: null, evicted: false };
    }

    if (
      rolePayload.tenantId !== shopSession.user.tenantId ||
      rolePayload.userId !== shopSession.user.id
    ) {
      return { role: null, evicted: false };
    }

    // HQ Admin impersonation sessions bound to the verified NextAuth session have full access without concurrency displacement
    if (rolePayload.role === "admin") {
      return {
        role: "admin",
        tenantId: rolePayload.tenantId,
        userId: rolePayload.userId,
        activeSessionId: rolePayload.activeSessionId,
        evicted: false,
      };
    }

    // If shop account logged in AFTER this role session was issued, the role session is stale and must be discarded
    const shopLoginAt = shopSession.user.shopLoginAt;
    if (shopLoginAt && rolePayload.issuedAt < shopLoginAt) {
      try {
        cookieStore.delete(ROLE_SESSION_COOKIE);
      } catch {}
      return { role: null, evicted: false };
    }

    // Verify concurrency in database: Has this role been displaced on another device in the same workspace?
    await connectToDatabase();
    const dbUser = await User.collection.findOne(
      { _id: new Types.ObjectId(rolePayload.userId) },
      {
        projection: {
          ownerActiveSessionId: 1,
          staffActiveSessionId: 1,
          academyOwnerActiveSessionId: 1,
          academyStaffActiveSessionId: 1,
        },
      }
    );

    if (!dbUser) {
      return { role: null, evicted: false };
    }

    const workspace: WorkspaceModule =
      rolePayload.workspace === "academy" ? "academy" : "shop";
    const sessionField = getActiveSessionField(rolePayload.role, workspace);
    const currentActiveId = dbUser[sessionField];

    if (!currentActiveId) {
      return { role: null, evicted: false };
    }

    if (currentActiveId !== rolePayload.activeSessionId) {
      // Evicted! Another device logged into this role.
      return { role: null, evicted: true };
    }

    return {
      role: rolePayload.role,
      tenantId: rolePayload.tenantId,
      userId: rolePayload.userId,
      activeSessionId: rolePayload.activeSessionId,
      evicted: false,
    };
  } catch (err) {
    console.error("[getRoleSession Verification Error]:", err);
    return { role: null, evicted: false };
  }
}

export type RequireRoleSessionResult =
  | {
      ok: true;
      tenantId: string;
      tenantObjectId: Types.ObjectId;
      userId: string;
      role: ActiveRole;
      activeSessionId?: string;
    }
  | {
      ok: false;
      status: 401 | 403;
      error: string;
    };

/**
 * Enforces two-tier authentication (NextAuth shop session + unlocked Role PIN session),
 * optional role restriction, and live non-suspended Tenant status check.
 */
export async function requireRoleSession(options?: {
  allowedRoles?: ActiveRole[];
  existingSession?: Session | null;
}): Promise<RequireRoleSessionResult> {
  const session =
    options?.existingSession !== undefined ? options.existingSession : await auth();
  if (!session?.user?.id || !session.user.tenantId || !Types.ObjectId.isValid(session.user.tenantId)) {
    return {
      ok: false,
      status: 401,
      error: "Unauthorized session",
    };
  }

  const tenantObjectId = new Types.ObjectId(session.user.tenantId);
  await connectToDatabase();

  const [roleSession, tenantDoc] = await Promise.all([
    getRoleSession(session),
    Tenant.collection.findOne(
      { _id: tenantObjectId },
      { projection: { status: 1 } }
    ),
  ]);

  if (!roleSession.role || roleSession.evicted) {
    return {
      ok: false,
      status: 401,
      error: roleSession.evicted
        ? "Counter session displaced on another device. Unlock with Role PIN."
        : "Counter is locked. Please verify your Role PIN.",
    };
  }

  if (options?.allowedRoles && !options.allowedRoles.includes(roleSession.role)) {
    return {
      ok: false,
      status: 403,
      error: "Forbidden: Owner authorization required.",
    };
  }

  if (!tenantDoc) {
    return {
      ok: false,
      status: 401,
      error: "Salon workspace not found.",
    };
  }

  if (tenantDoc.status === "suspended" && roleSession.role !== "admin") {
    return {
      ok: false,
      status: 403,
      error: "This salon account is suspended.",
    };
  }

  return {
    ok: true,
    tenantId: session.user.tenantId,
    tenantObjectId,
    userId: session.user.id,
    role: roleSession.role,
    activeSessionId: roleSession.activeSessionId,
  };
}

