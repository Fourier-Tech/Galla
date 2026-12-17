import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/db/mongodb";
import Tenant, { resolveTenantModules } from "@/lib/db/models/tenant.model";
import User from "@/lib/db/models/user.model";
import { ImpersonationNonce } from "@/lib/db/models/impersonation-nonce.model";
import {
  isHqHostname,
  isSecureRequestHeaders,
  normalizeHost,
  resolveModuleOriginFromHost,
} from "@/lib/auth/hq-host";
import {
  attachHostSessionCookies,
  verifyModuleSwitchToken,
} from "@/lib/auth/module-switch";
import { getActiveSessionField } from "@/lib/auth/role-session";
import { triggerTenantEvent } from "@/lib/realtime/pusher-server";

function buildSameHostUrl(request: NextRequest, pathAndQuery: string): URL {
  const hostHeader = normalizeHost(request.headers.get("host"));
  const isSecure = isSecureRequestHeaders(
    hostHeader,
    request.headers.get("x-forwarded-proto"),
  );
  if (hostHeader) {
    return new URL(
      pathAndQuery,
      `${isSecure ? "https" : "http"}://${hostHeader}`,
    );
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
      return NextResponse.redirect(buildSameHostUrl(request, "/login"));
    }

    const payload = await verifyModuleSwitchToken(token);
    if (!payload) {
      return NextResponse.redirect(
        buildSameHostUrl(request, "/login?error=session_expired"),
      );
    }

    await connectToDatabase();

    const consumed = await ImpersonationNonce.findOneAndUpdate(
      {
        jti: payload.jti,
        tenantId: payload.tenantId,
        purpose: "module_switch",
        consumedAt: null,
        expiresAt: { $gt: new Date() },
      },
      { $set: { consumedAt: new Date() } },
      { returnDocument: "after" },
    );

    if (!consumed) {
      return NextResponse.redirect(
        buildSameHostUrl(request, "/login?error=session_expired"),
      );
    }

    const [tenant, user] = await Promise.all([
      Tenant.findById(payload.tenantId).lean(),
      User.findById(payload.userId).lean(),
    ]);

    if (
      !tenant ||
      !user ||
      (tenant.status === "suspended" && payload.role !== "admin")
    ) {
      return NextResponse.redirect(
        buildSameHostUrl(request, "/login?error=AccessDenied"),
      );
    }

    const modules = resolveTenantModules(tenant);
    if (!modules[payload.targetModule]) {
      const fallbackModule = modules.academy ? "academy" : "shop";
      const fallbackOrigin = resolveModuleOriginFromHost(
        request.headers.get("host"),
        request.headers.get("x-forwarded-proto"),
        fallbackModule,
      );
      return NextResponse.redirect(
        new URL(
          fallbackModule === "academy" ? "/login?module_denied=1" : "/login",
          fallbackOrigin,
        ),
      );
    }

    const safePath =
      payload.targetPath && payload.targetPath.startsWith("/")
        ? payload.targetPath
        : payload.targetModule === "academy"
          ? "/"
          : "/dashboard";

    const isSecure = isSecureRequestHeaders(
      request.headers.get("host"),
      request.headers.get("x-forwarded-proto"),
    );

    let targetSessionId = payload.activeSessionId;
    if (payload.role === "owner" || payload.role === "staff") {
      targetSessionId = crypto.randomUUID();
      const sessionField = getActiveSessionField(payload.role, payload.targetModule);
      await User.updateOne(
        { _id: user._id },
        { $set: { [sessionField]: targetSessionId, lastRoleLoginAt: new Date() } },
      );
      triggerTenantEvent({
        tenantId: tenant._id.toString(),
        event: "role_session_displaced",
        data: {
          role: payload.role,
          workspace: payload.targetModule,
          newSessionId: targetSessionId,
        },
      }).catch(() => {});
    }

    const response = NextResponse.redirect(buildSameHostUrl(request, safePath));
    await attachHostSessionCookies({
      response,
      isSecure,
      userId: user._id.toString(),
      tenantId: tenant._id.toString(),
      email: user.ownerEmail,
      role: payload.role,
      workspace: payload.targetModule,
      activeSessionId: targetSessionId,
    });

    return response;
  } catch (err) {
    console.error("[Handoff Error]:", err);
    return NextResponse.redirect(
      buildSameHostUrl(request, "/login?error=session_expired"),
    );
  }
}
