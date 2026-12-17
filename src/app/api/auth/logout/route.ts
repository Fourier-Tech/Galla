import { NextRequest, NextResponse } from "next/server";
import { ROLE_SESSION_COOKIE } from "@/lib/auth/role-session";
import {
  getCanonicalAppOrigin,
  isAcademyHostname,
  isHqHostname,
  isLandingHostname,
  isSecureRequestHeaders,
  normalizeHost,
  resolveModuleOriginFromHost,
  stripPort,
} from "@/lib/auth/hq-host";

const AUTH_COOKIE_NAMES = [
  ROLE_SESSION_COOKIE,
  "authjs.session-token",
  "__Secure-authjs.session-token",
  "next-auth.session-token",
  "__Secure-next-auth.session-token",
];

function getEffectiveHostHeader(request: NextRequest): string {
  return normalizeHost(
    request.headers.get("x-forwarded-host") || request.headers.get("host"),
  );
}

function resolveLogoutOrigin(request: NextRequest): string {
  const hostHeader = getEffectiveHostHeader(request);
  const protoHeader = request.headers.get("x-forwarded-proto");
  const isProd = Boolean(
    process.env.VERCEL || process.env.NODE_ENV === "production",
  );
  const hostname = stripPort(hostHeader) || request.nextUrl.hostname;
  if (isProd && hostname.includes("vercel.app")) {
    return getCanonicalAppOrigin();
  }
  if (hostHeader) {
    const isSecure = isSecureRequestHeaders(hostHeader, protoHeader);
    return `${isSecure ? "https" : "http"}://${hostHeader}`;
  }
  return request.nextUrl.origin;
}

function canClearSiblingModuleOrigin(hostHeader: string): boolean {
  const hostname = stripPort(hostHeader);
  if (!hostname || hostname === "127.0.0.1") return false;
  if (isHqHostname(hostHeader) || isLandingHostname(hostHeader)) return false;
  return (
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname.includes("galla.fouriertech.in")
  );
}

/**
 * Clears Auth.js & Role session cookies server-side (across both shop and academy
 * hosts when applicable) and redirects directly to /login on the originating host
 * without triggering an unauthenticated RSC refresh of /dashboard (?error=session_expired).
 */
export async function GET(request: NextRequest) {
  const hostHeader = getEffectiveHostHeader(request);
  const protoHeader = request.headers.get("x-forwarded-proto");
  const origin = resolveLogoutOrigin(request);
  const clearReturn = request.nextUrl.searchParams.get("clear_return");
  const isAcademyHost = isAcademyHostname(hostHeader);

  let loginUrl: URL;
  if (clearReturn === "academy" || clearReturn === "shop") {
    const returnOrigin = resolveModuleOriginFromHost(
      hostHeader,
      protoHeader,
      clearReturn,
    );
    loginUrl = new URL("/login", returnOrigin);
  } else if (!clearReturn && canClearSiblingModuleOrigin(hostHeader)) {
    const siblingModule = isAcademyHost ? "shop" : "academy";
    const returnModule = isAcademyHost ? "academy" : "shop";
    const siblingOrigin = resolveModuleOriginFromHost(
      hostHeader,
      protoHeader,
      siblingModule,
    );
    if (siblingOrigin !== origin) {
      loginUrl = new URL("/api/auth/logout", siblingOrigin);
      loginUrl.searchParams.set("clear_return", returnModule);
    } else {
      loginUrl = new URL("/login", origin);
    }
  } else {
    loginUrl = new URL("/login", origin);
  }

  const response = NextResponse.redirect(loginUrl);
  response.headers.set("Cache-Control", "no-store, max-age=0");

  const isHttps = origin.startsWith("https://");
  const cookieNames = new Set<string>(AUTH_COOKIE_NAMES);

  for (const cookie of request.cookies.getAll()) {
    if (
      cookie.name === ROLE_SESSION_COOKIE ||
      cookie.name.includes("session-token")
    ) {
      cookieNames.add(cookie.name);
    }
  }

  for (const name of cookieNames) {
    response.cookies.set(name, "", {
      httpOnly: true,
      sameSite: "lax",
      secure: name.startsWith("__Secure-") ? true : isHttps,
      path: "/",
      maxAge: 0,
      expires: new Date(0),
    });
  }

  return response;
}
