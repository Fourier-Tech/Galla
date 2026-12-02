import { NextRequest, NextResponse } from "next/server";
import { ROLE_SESSION_COOKIE } from "@/lib/auth/role-session";

const AUTH_COOKIE_NAMES = [
  ROLE_SESSION_COOKIE,
  "authjs.session-token",
  "__Secure-authjs.session-token",
  "next-auth.session-token",
  "__Secure-next-auth.session-token",
];

function resolveLogoutOrigin(request: NextRequest): string {
  const isProd = Boolean(
    process.env.VERCEL || process.env.NODE_ENV === "production",
  );
  if (isProd && request.nextUrl.hostname.includes("vercel.app")) {
    const canonicalHost = (
      process.env.NEXT_PUBLIC_APP_URL || "https://galla.fouriertech.in"
    ).replace(/^https?:\/\//, "");
    return `https://${canonicalHost}`;
  }
  return request.nextUrl.origin;
}

/**
 * Clears Auth.js & Role session cookies server-side and redirects directly to /login
 * without triggering an unauthenticated RSC refresh of /dashboard (?error=session_expired).
 */
export async function GET(request: NextRequest) {
  const origin = resolveLogoutOrigin(request);
  const loginUrl = new URL("/login", origin);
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
