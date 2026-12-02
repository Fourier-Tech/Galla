import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

export function middleware(request: NextRequest) {
  // ==========================================
  // CANONICAL DOMAIN ENFORCEMENT
  // ==========================================
  // Permanently 301-redirect any legacy vercel.app URLs to galla.fouriertech.in
  const host = (request.headers.get("host") || "").split(":")[0].toLowerCase();
  if (host.endsWith(".vercel.app")) {
    const canonicalHost = (
      process.env.NEXT_PUBLIC_APP_URL || "https://galla.fouriertech.in"
    ).replace(/^https?:\/\//, "");
    const targetUrl = new URL(request.url);
    targetUrl.protocol = "https:";
    targetUrl.host = canonicalHost;
    targetUrl.port = "";
    return NextResponse.redirect(targetUrl, 301);
  }

  const { pathname } = request.nextUrl;
  
  // ==========================================
  // SUPER ADMIN (HQ) ROUTING
  // ==========================================
  if (pathname.startsWith("/hq")) {
    const hqToken = request.cookies.get("galla_hq_session")?.value;
    const isHqLogin = pathname === "/hq/login";

    if (!hqToken && !isHqLogin) {
      const url = request.nextUrl.clone();
      url.pathname = "/hq/login";
      return NextResponse.redirect(url);
    }

    if (hqToken && isHqLogin) {
      if (
        request.nextUrl.searchParams.has("evicted") ||
        request.nextUrl.searchParams.has("error") ||
        request.nextUrl.searchParams.has("expired")
      ) {
        const response = NextResponse.next();
        response.cookies.delete("galla_hq_session");
        return response;
      }
      const url = request.nextUrl.clone();
      url.pathname = "/hq";
      return NextResponse.redirect(url);
    }
    
    return NextResponse.next();
  }

  // ==========================================
  // TENANT (SALON) ROUTING
  // ==========================================
  const token =
    request.cookies.get("authjs.session-token")?.value ||
    request.cookies.get("__Secure-authjs.session-token")?.value ||
    request.cookies.get("next-auth.session-token")?.value ||
    request.cookies.get("__Secure-next-auth.session-token")?.value;

  const isLoginPage = pathname.startsWith("/login");
  const isDashboardPage = pathname.startsWith("/dashboard");

  // Galla has no public landing page. Direct to /dashboard if logged in, else /login
  if (pathname === "/") {
    const url = request.nextUrl.clone();
    url.pathname = token ? "/dashboard" : "/login";
    return NextResponse.redirect(url);
  }

  // Redirect any legacy /register requests straight to /login
  if (pathname.startsWith("/register")) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    return NextResponse.redirect(url);
  }

  if (isDashboardPage && !token) {
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = "/login";
    loginUrl.searchParams.set("callbackUrl", pathname);
    const response = NextResponse.redirect(loginUrl);
    response.cookies.delete("galla_role_session");
    return response;
  }

  if (isLoginPage && token) {
    if (
      request.nextUrl.searchParams.has("error") ||
      request.nextUrl.searchParams.has("expired") ||
      request.nextUrl.searchParams.has("password_changed") ||
      request.nextUrl.searchParams.has("suspended")
    ) {
      const response = NextResponse.next();
      response.cookies.delete("authjs.session-token");
      response.cookies.delete("__Secure-authjs.session-token");
      response.cookies.delete("next-auth.session-token");
      response.cookies.delete("__Secure-next-auth.session-token");
      response.cookies.delete("galla_role_session");
      return response;
    }
    const dashboardUrl = request.nextUrl.clone();
    dashboardUrl.pathname = "/dashboard";
    return NextResponse.redirect(dashboardUrl);
  }

  if (isLoginPage && !token) {
    const response = NextResponse.next();
    response.cookies.delete("galla_role_session");
    return response;
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/", "/dashboard/:path*", "/login", "/register", "/hq/:path*"],
};
