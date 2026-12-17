import { NextRequest, NextResponse } from "next/server";
import { encode } from "next-auth/jwt";
import { SignJWT } from "jose";
import crypto from "crypto";
import { connectToDatabase } from "@/lib/db/mongodb";
import Tenant, { resolveTenantModules } from "@/lib/db/models/tenant.model";
import User from "@/lib/db/models/user.model";
import { verifyHqImpersonationToken } from "@/lib/auth/admin-auth";
import {
  isHqHostname,
  isSecureRequestHeaders,
  normalizeHost,
  resolveModuleOriginFromHost,
} from "@/lib/auth/hq-host";
import { ImpersonationNonce } from "@/lib/db/models/impersonation-nonce.model";
import { ROLE_SESSION_COOKIE, getJwtSecret } from "@/lib/auth/role-session";

function buildSameHostUrl(request: NextRequest, pathAndQuery: string): URL {
  const hostHeader = normalizeHost(request.headers.get("host"));
  const isSecure = isSecureRequestHeaders(
    hostHeader,
    request.headers.get("x-forwarded-proto"),
  );
  if (hostHeader) {
    return new URL(pathAndQuery, `${isSecure ? "https" : "http"}://${hostHeader}`);
  }
  return new URL(pathAndQuery, request.nextUrl.origin);
}

export async function GET(request: NextRequest) {
  try {
    if (isHqHostname(request.headers.get("host"))) {
      return new NextResponse(null, { status: 404 });
    }

    const token = request.nextUrl.searchParams.get("token");
    if (!token) {
      return new NextResponse("Missing impersonation token", { status: 400 });
    }

    // Verify dedicated single-use impersonation token
    const payload = await verifyHqImpersonationToken(token);
    if (!payload || !payload.jti || !payload.tenantId) {
      return new NextResponse("Unauthorized or expired impersonation token", { status: 401 });
    }

    await connectToDatabase();

    // Atomically consume single-use nonce before minting any salon session cookie
    const consumedNonce = await ImpersonationNonce.findOneAndUpdate(
      {
        jti: payload.jti,
        tenantId: payload.tenantId,
        consumedAt: null,
        expiresAt: { $gt: new Date() },
      },
      { $set: { consumedAt: new Date() } },
      { returnDocument: "after" },
    );

    if (!consumedNonce) {
      return NextResponse.redirect(
        buildSameHostUrl(request, "/login?error=impersonation_expired"),
      );
    }

    const tenantId = payload.tenantId;
    const tenant = await Tenant.findById(tenantId);
    const user = await User.findOne({ tenantId });

    if (!tenant || !user) {
      return new NextResponse("Salon or owner user not found", { status: 404 });
    }

    const isSecure = isSecureRequestHeaders(
      request.headers.get("host"),
      request.headers.get("x-forwarded-proto"),
    );

    const isProdEnv = Boolean(
      process.env.VERCEL || process.env.NODE_ENV === "production"
    );
    const authSecret = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET;
    if (isProdEnv && !authSecret) {
      throw new Error("AUTH_SECRET must be configured in production.");
    }
    const resolvedAuthSecret = authSecret || "galla-dev-nextauth-secret-only";
    const sessionCookieName = isSecure ? "__Secure-authjs.session-token" : "authjs.session-token";
    const legacyCookieName = isSecure ? "__Secure-next-auth.session-token" : "next-auth.session-token";

    const now = Date.now();

    // 1. NextAuth Session Token (Authenticates shop tenant)
    const nextAuthToken = await encode({
      token: {
        id: user._id.toString(),
        tenantId: tenant._id.toString(),
        email: user.ownerEmail,
        isAdminImpersonation: true,
        shopLoginAt: now,
        sessionCreatedAt: now,
        tokenIssuedAt: now,
        lastActive: now,
      },
      secret: resolvedAuthSecret,
      salt: sessionCookieName,
      maxAge: 60 * 60, // 1 hour max support session
    });

    // 2. NextAuth Legacy Token (Encoded with matching legacy salt to prevent decryption error)
    const legacyAuthToken = await encode({
      token: {
        id: user._id.toString(),
        tenantId: tenant._id.toString(),
        email: user.ownerEmail,
        isAdminImpersonation: true,
        shopLoginAt: now,
        sessionCreatedAt: now,
        tokenIssuedAt: now,
        lastActive: now,
      },
      secret: resolvedAuthSecret,
      salt: legacyCookieName,
      maxAge: 60 * 60, // 1 hour max support session
    });

    // 3. Galla Role Session Token (Sets role strictly to "admin")
    const roleSessionJwt = await new SignJWT({
      tenantId: tenant._id.toString(),
      userId: user._id.toString(),
      role: "admin",
      activeSessionId: `admin_impersonate_${crypto.randomUUID()}`,
      issuedAt: now,
    } as Record<string, unknown>)
      .setProtectedHeader({ alg: "HS256" })
      .setIssuedAt()
      .setExpirationTime("1h")
      .sign(getJwtSecret());

    const modules = resolveTenantModules(tenant);
    const redirectPath =
      !modules.shop && modules.academy ? "/?support=1" : "/dashboard?support=1";
    const destinationUrl =
      !modules.shop && modules.academy
        ? new URL(
            redirectPath,
            resolveModuleOriginFromHost(
              request.headers.get("host"),
              request.headers.get("x-forwarded-proto"),
              "academy",
            ),
          )
        : buildSameHostUrl(request, redirectPath);
    const response = NextResponse.redirect(destinationUrl);

    const cookieOpts = {
      httpOnly: true,
      secure: isSecure,
      sameSite: "lax" as const,
      path: "/",
      maxAge: 60 * 60, // 1 hour max support session
    };

    response.cookies.set(sessionCookieName, nextAuthToken, cookieOpts);
    response.cookies.set(legacyCookieName, legacyAuthToken, cookieOpts);
    response.cookies.set(ROLE_SESSION_COOKIE, roleSessionJwt, cookieOpts);

    return response;
  } catch (err) {
    console.error("[Impersonation Error]:", err);
    return new NextResponse("Internal server error during impersonation", { status: 500 });
  }
}
