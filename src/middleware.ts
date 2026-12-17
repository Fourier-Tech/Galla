import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import {
  CANONICAL_LANDING_ORIGIN,
  HQ_COOKIE_NAME,
  getCanonicalAppOrigin,
  getHqCookieName,
  isAcademyHostname,
  isHqHostname,
  isLandingHostname,
  isProductionLandingHostname,
  isSecureRequestHeaders,
  resolveModuleOriginFromHost,
} from "@/lib/auth/hq-host";

const ACADEMY_SECTION_PREFIXES = [
  "/courses",
  "/batches",
  "/students",
  "/tutors",
  "/expenses",
  "/analytics",
  "/profile",
];

function isAcademySectionPath(pathname: string): boolean {
  return ACADEMY_SECTION_PREFIXES.some(
    (p) => pathname === p || pathname.startsWith(`${p}/`),
  );
}

const MARKETING_ONLY_PREFIXES = [
  "/salon-billing-software",
  "/beauty-parlour-software",
  "/salon-inventory-software",
  "/whatsapp-salon-software",
  "/free-trial",
  "/guides",
];

function isMarketingOnlyPath(pathname: string): boolean {
  return MARKETING_ONLY_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

const NEXTAUTH_COOKIES = [
  "authjs.session-token",
  "__Secure-authjs.session-token",
  "next-auth.session-token",
  "__Secure-next-auth.session-token",
];

function withNoIndex(response: NextResponse): NextResponse {
  response.headers.set("X-Robots-Tag", "noindex, nofollow");
  return response;
}

export function middleware(request: NextRequest) {
  const { pathname, searchParams } = request.nextUrl;
  const hostHeader = request.headers.get("host") || "";
  const host = hostHeader.split(":")[0].toLowerCase();
  const proto = request.headers.get("x-forwarded-proto");
  const isHqHost = isHqHostname(hostHeader);
  const isAcademyHost = isAcademyHostname(hostHeader);
  const isLandingHost = isLandingHostname(hostHeader);
  const isSecure = isSecureRequestHeaders(hostHeader, proto);

  // Permanently 301-redirect any legacy vercel.app URLs to canonical app portal URL
  if (host.endsWith(".vercel.app")) {
    const canonicalHost = getCanonicalAppOrigin().replace(/^https?:\/\//, "");
    const targetUrl = new URL(request.url);
    targetUrl.protocol = "https:";
    targetUrl.host = canonicalHost;
    targetUrl.port = "";
    return NextResponse.redirect(targetUrl, 301);
  }

  // ── Marketing Landing Host (`galla.fouriertech.in`): Never expose login, dashboard, or HQ ─
  if (isLandingHost) {
    if (host === "www.galla.fouriertech.in") {
      const apexUrl = new URL(request.url);
      apexUrl.protocol = "https:";
      apexUrl.host = "galla.fouriertech.in";
      apexUrl.port = "";
      return NextResponse.redirect(apexUrl, 301);
    }
    if (pathname === "/hq" || pathname.startsWith("/hq/") || pathname.startsWith("/api/hq/")) {
      return new NextResponse(null, { status: 404 });
    }
    if (
      pathname === "/login" ||
      pathname.startsWith("/login/") ||
      pathname === "/register" ||
      pathname.startsWith("/register/") ||
      pathname === "/dashboard" ||
      pathname.startsWith("/dashboard/") ||
      pathname === "/academy" ||
      pathname.startsWith("/academy/")
    ) {
      const landingRoot = request.nextUrl.clone();
      landingRoot.pathname = "/";
      landingRoot.search = "";
      return NextResponse.redirect(landingRoot, 301);
    }
    return isProductionLandingHostname(hostHeader)
      ? NextResponse.next()
      : withNoIndex(NextResponse.next());
  }

  // ── Strictly isolate HQ domain (`hq.*`) ───────────────────────────────
  if (isHqHost) {
    // Disallow salon/customer/academy paths & impersonation exchange on HQ host
    if (
      pathname === "/dashboard" ||
      pathname.startsWith("/dashboard/") ||
      pathname === "/academy" ||
      pathname.startsWith("/academy/") ||
      pathname === "/register" ||
      pathname === "/api/hq/impersonate"
    ) {
      return new NextResponse(null, { status: 404 });
    }

    // API endpoints inside HQ host (handlers enforce getHqSession)
    if (pathname.startsWith("/api/hq/")) {
      return NextResponse.next();
    }

    // Canonicalize `/hq/*` browser paths to clean root-relative URLs on GET
    const isServerActionPost =
      request.method === "POST" && request.headers.has("next-action");
    if (
      !isServerActionPost &&
      (pathname === "/hq" || pathname.startsWith("/hq/"))
    ) {
      const url = request.nextUrl.clone();
      url.pathname = pathname === "/hq" ? "/" : pathname.slice(3);
      return NextResponse.redirect(url);
    }

    const hqCookieName = getHqCookieName(isSecure);
    const hqToken = request.cookies.get(hqCookieName)?.value;
    const isLoginPath = pathname === "/login" || pathname === "/hq/login";

    if (isLoginPath) {
      const hasSessionClearReason =
        searchParams.has("evicted") ||
        searchParams.has("error") ||
        searchParams.has("expired");

      if (!isServerActionPost && hqToken && !hasSessionClearReason) {
        const url = request.nextUrl.clone();
        url.pathname = "/";
        url.search = "";
        return NextResponse.redirect(url);
      }

      const response =
        pathname === "/login"
          ? NextResponse.rewrite(
              Object.assign(request.nextUrl.clone(), { pathname: "/hq/login" }),
            )
          : NextResponse.next();

      if (hqToken && hasSessionClearReason) {
        response.cookies.delete(hqCookieName);
        response.cookies.delete(HQ_COOKIE_NAME);
      }
      return withNoIndex(response);
    }

    // Protected HQ routes (`/`, `/salons`, `/subscriptions`, `/settings`)
    const isHqRoute =
      pathname === "/" ||
      pathname === "/salons" ||
      pathname.startsWith("/salons/") ||
      pathname === "/subscriptions" ||
      pathname.startsWith("/subscriptions/") ||
      pathname === "/settings" ||
      pathname.startsWith("/settings/") ||
      pathname === "/hq" ||
      pathname.startsWith("/hq/");

    if (isHqRoute) {
      if (!hqToken) {
        const url = request.nextUrl.clone();
        url.pathname = "/login";
        url.search = "";
        return NextResponse.redirect(url);
      }

      if (!pathname.startsWith("/hq")) {
        const url = request.nextUrl.clone();
        url.pathname = pathname === "/" ? "/hq" : `/hq${pathname}`;
        return withNoIndex(NextResponse.rewrite(url));
      }
    }

    return withNoIndex(NextResponse.next());
  }

  // ── Non-HQ (Salon) Hosts: HQ routes are completely hidden (404) ───────
  if (pathname === "/hq" || pathname.startsWith("/hq/")) {
    return new NextResponse(null, { status: 404 });
  }

  // Redirect public SEO pages accessed on app subdomain to canonical landing domain
  if (isMarketingOnlyPath(pathname)) {
    const landingUrl = new URL(`${pathname}${request.nextUrl.search}`, CANONICAL_LANDING_ORIGIN);
    return NextResponse.redirect(landingUrl, 301);
  }

  if (pathname.startsWith("/api/hq/") && pathname !== "/api/hq/impersonate") {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const token = NEXTAUTH_COOKIES.map((name) => request.cookies.get(name)?.value).find(
    Boolean,
  );

  // ── Strictly isolate Academy Host (`academy.*`) ────────────────────────
  if (isAcademyHost) {
    if (pathname === "/dashboard" || pathname.startsWith("/dashboard/")) {
      const targetUrl = new URL(
        pathname + request.nextUrl.search,
        resolveModuleOriginFromHost(hostHeader, proto, "shop"),
      );
      return NextResponse.redirect(targetUrl);
    }

    if (pathname.startsWith("/register")) {
      const url = request.nextUrl.clone();
      url.pathname = "/login";
      return NextResponse.redirect(url);
    }

    const isServerActionPost =
      request.method === "POST" && request.headers.has("next-action");
    if (
      !isServerActionPost &&
      (pathname === "/academy" || pathname.startsWith("/academy/"))
    ) {
      const url = request.nextUrl.clone();
      url.pathname = pathname === "/academy" ? "/" : pathname.slice(8);
      return NextResponse.redirect(url);
    }

    if (pathname.startsWith("/login")) {
      if (token) {
        if (
          searchParams.has("error") ||
          searchParams.has("expired") ||
          searchParams.has("password_changed") ||
          searchParams.has("suspended") ||
          searchParams.has("module_denied")
        ) {
          const response = NextResponse.next();
          for (const name of NEXTAUTH_COOKIES) {
            response.cookies.delete(name);
          }
          response.cookies.delete("galla_role_session");
          return withNoIndex(response);
        }
        const rootUrl = request.nextUrl.clone();
        rootUrl.pathname = "/";
        rootUrl.search = "";
        return NextResponse.redirect(rootUrl);
      }
      const response = NextResponse.next();
      response.cookies.delete("galla_role_session");
      return withNoIndex(response);
    }

    const isProtectedAcademyPath = pathname === "/" || isAcademySectionPath(pathname);
    if (isProtectedAcademyPath) {
      if (!token) {
        const loginUrl = request.nextUrl.clone();
        loginUrl.pathname = "/login";
        if (pathname !== "/") {
          loginUrl.searchParams.set("callbackUrl", pathname);
        }
        const response = NextResponse.redirect(loginUrl);
        response.cookies.delete("galla_role_session");
        return withNoIndex(response);
      }

      const rewrittenPath = pathname === "/" ? "/academy" : `/academy${pathname}`;
      const rewriteUrl = request.nextUrl.clone();
      rewriteUrl.pathname = rewrittenPath;

      const requestHeaders = new Headers(request.headers);
      requestHeaders.set("x-galla-pathname", rewrittenPath);
      requestHeaders.set("x-galla-host", hostHeader);

      return withNoIndex(
        NextResponse.rewrite(rewriteUrl, {
          request: { headers: requestHeaders },
        }),
      );
    }

    return withNoIndex(NextResponse.next());
  }

  // Redirect `/academy/*` accessed on app.* host straight to `academy.*` host
  if (pathname === "/academy" || pathname.startsWith("/academy/")) {
    const targetUrl = new URL(
      `${pathname === "/academy" ? "/" : pathname.slice(8)}${request.nextUrl.search}`,
      resolveModuleOriginFromHost(hostHeader, proto, "academy"),
    );
    return NextResponse.redirect(targetUrl);
  }

  const isLoginPage = pathname.startsWith("/login");
  const isDashboardPage = pathname.startsWith("/dashboard");

  if (pathname === "/") {
    const url = request.nextUrl.clone();
    url.pathname = token ? "/dashboard" : "/login";
    return NextResponse.redirect(url);
  }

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
      searchParams.has("error") ||
      searchParams.has("expired") ||
      searchParams.has("password_changed") ||
      searchParams.has("suspended")
    ) {
      const response = NextResponse.next();
      for (const name of NEXTAUTH_COOKIES) {
        response.cookies.delete(name);
      }
      response.cookies.delete("galla_role_session");
      return withNoIndex(response);
    }
    const dashboardUrl = request.nextUrl.clone();
    dashboardUrl.pathname = "/dashboard";
    return NextResponse.redirect(dashboardUrl);
  }

  if (isLoginPage && !token) {
    const response = NextResponse.next();
    response.cookies.delete("galla_role_session");
    return withNoIndex(response);
  }

  if (pathname.startsWith("/dashboard")) {
    const requestHeaders = new Headers(request.headers);
    requestHeaders.set("x-galla-pathname", pathname);
    const filterParam = request.nextUrl.searchParams.get("filter");
    if (filterParam) {
      requestHeaders.set("x-galla-filter", filterParam);
    }
    return withNoIndex(
      NextResponse.next({
        request: {
          headers: requestHeaders,
        },
      })
    );
  }

  return withNoIndex(NextResponse.next());
}

export const config = {
  matcher: [
    "/",
    "/salon-billing-software",
    "/beauty-parlour-software",
    "/salon-inventory-software",
    "/whatsapp-salon-software",
    "/free-trial",
    "/guides",
    "/guides/:path*",
    "/privacy",
    "/terms",
    "/refund-policy",
    "/dashboard/:path*",
    "/academy/:path*",
    "/courses/:path*",
    "/batches/:path*",
    "/students/:path*",
    "/tutors/:path*",
    "/expenses/:path*",
    "/analytics/:path*",
    "/profile/:path*",
    "/login/:path*",
    "/register/:path*",
    "/hq/:path*",
    "/salons/:path*",
    "/subscriptions/:path*",
    "/settings/:path*",
    "/api/hq/:path*",
  ],
};
