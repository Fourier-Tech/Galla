import crypto from "crypto";
import { encode } from "next-auth/jwt";
import { SignJWT, jwtVerify } from "jose";
import type { NextResponse } from "next/server";
import { ImpersonationNonce } from "@/lib/db/models/impersonation-nonce.model";
import { ROLE_SESSION_COOKIE, WorkspaceModule, getJwtSecret } from "@/lib/auth/role-session";

export interface ModuleSwitchTokenPayload {
  purpose: "module_switch";
  jti: string;
  tenantId: string;
  userId: string;
  role: "owner" | "staff" | "admin" | null;
  activeSessionId?: string;
  targetModule: "shop" | "academy";
  targetPath?: string;
}

export async function createModuleSwitchToken(params: {
  tenantId: string;
  userId: string;
  role: "owner" | "staff" | "admin" | null;
  activeSessionId?: string;
  targetModule: "shop" | "academy";
  targetPath?: string;
}): Promise<string> {
  const jti = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + 90 * 1000);

  await ImpersonationNonce.create({
    jti,
    tenantId: params.tenantId,
    purpose: "module_switch",
    switchRole: params.role || "staff",
    reason: `Quick switch to ${params.targetModule}`,
    expiresAt,
  });

  return new SignJWT({
    purpose: "module_switch",
    jti,
    tenantId: params.tenantId,
    userId: params.userId,
    role: params.role,
    activeSessionId: params.activeSessionId,
    targetModule: params.targetModule,
    targetPath: params.targetPath,
  } as unknown as Record<string, unknown>)
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("90s")
    .sign(getJwtSecret());
}

export async function verifyModuleSwitchToken(
  token: string,
): Promise<ModuleSwitchTokenPayload | null> {
  try {
    const { payload } = await jwtVerify(token, getJwtSecret());
    const typed = payload as unknown as ModuleSwitchTokenPayload;
    if (
      typed.purpose !== "module_switch" ||
      !typed.jti ||
      !typed.tenantId ||
      !typed.userId ||
      (typed.targetModule !== "shop" && typed.targetModule !== "academy")
    ) {
      return null;
    }
    return typed;
  } catch {
    return null;
  }
}

export async function attachHostSessionCookies(params: {
  response: NextResponse;
  isSecure: boolean;
  userId: string;
  tenantId: string;
  email: string;
  role: "owner" | "staff" | "admin" | null;
  workspace?: WorkspaceModule;
  activeSessionId?: string;
  maxAgeSeconds?: number;
}) {
  const isProdEnv = Boolean(
    process.env.VERCEL || process.env.NODE_ENV === "production",
  );
  const authSecret = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET;
  if (isProdEnv && !authSecret) {
    throw new Error("AUTH_SECRET must be configured in production.");
  }
  const resolvedAuthSecret = authSecret || "galla-dev-nextauth-secret-only";
  const sessionCookieName = params.isSecure
    ? "__Secure-authjs.session-token"
    : "authjs.session-token";
  const legacyCookieName = params.isSecure
    ? "__Secure-next-auth.session-token"
    : "next-auth.session-token";

  const now = Date.now();
  const isAdmin = params.role === "admin";
  const maxAge = params.maxAgeSeconds ?? (isAdmin ? 60 * 60 : 30 * 24 * 60 * 60);

  const tokenData = {
    id: params.userId,
    tenantId: params.tenantId,
    email: params.email,
    ...(isAdmin ? { isAdminImpersonation: true } : {}),
    shopLoginAt: now,
    sessionCreatedAt: now,
    tokenIssuedAt: now,
    lastActive: now,
  };

  const [nextAuthToken, legacyAuthToken] = await Promise.all([
    encode({
      token: tokenData,
      secret: resolvedAuthSecret,
      salt: sessionCookieName,
      maxAge,
    }),
    encode({
      token: tokenData,
      secret: resolvedAuthSecret,
      salt: legacyCookieName,
      maxAge,
    }),
  ]);

  const cookieOpts = {
    httpOnly: true,
    secure: params.isSecure,
    sameSite: "lax" as const,
    path: "/",
    maxAge,
  };

  params.response.cookies.set(sessionCookieName, nextAuthToken, cookieOpts);
  params.response.cookies.set(legacyCookieName, legacyAuthToken, cookieOpts);

  if (params.role) {
    const roleSessionJwt = await new SignJWT({
      tenantId: params.tenantId,
      userId: params.userId,
      role: params.role,
      workspace: params.workspace || "shop",
      activeSessionId:
        params.activeSessionId ||
        (isAdmin
          ? `admin_impersonate_${crypto.randomUUID()}`
          : `${params.role}_${crypto.randomUUID()}`),
      issuedAt: now,
    } as Record<string, unknown>)
      .setProtectedHeader({ alg: "HS256" })
      .setIssuedAt()
      .setExpirationTime(isAdmin ? "1h" : "30d")
      .sign(getJwtSecret());

    params.response.cookies.set(ROLE_SESSION_COOKIE, roleSessionJwt, {
      httpOnly: true,
      secure: params.isSecure,
      sameSite: "lax",
      path: "/",
      ...(isAdmin ? { maxAge } : {}),
    });
  }
}
