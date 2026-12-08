export const HQ_COOKIE_NAME = "galla_hq_session";
export const HQ_SECURE_COOKIE_NAME = "__Host-galla_hq_session";

export const CANONICAL_LANDING_ORIGIN = (
  process.env.NEXT_PUBLIC_SITE_URL || "https://galla.fouriertech.in"
).replace(/\/+$/, "");

// ponytail: Static host mapping keeps prod/dev/local domain isolation synchronous without DB lookups. Upgrade path: move to tenant/domain config if custom partner domains are added.
const LANDING_TO_APP_HOST: Record<string, string> = {
  "galla.fouriertech.in": "app.galla.fouriertech.in",
  "www.galla.fouriertech.in": "app.galla.fouriertech.in",
  "development.galla.fouriertech.in": "app.development.galla.fouriertech.in",
  "development.fouriertech.in": "app.development.galla.fouriertech.in",
};

export function normalizeHost(hostHeader: string | null | undefined): string {
  return (hostHeader || "").split(",")[0].trim().toLowerCase();
}

export function stripPort(hostHeader: string | null | undefined): string {
  return normalizeHost(hostHeader).split(":")[0];
}

export function isHqHostname(hostHeader: string | null | undefined): boolean {
  const hostname = stripPort(hostHeader);
  if (!hostname) return false;
  return hostname === "hq.localhost" || hostname.startsWith("hq.");
}

export function isProductionLandingHostname(
  hostHeader: string | null | undefined,
): boolean {
  const hostname = stripPort(hostHeader);
  return hostname === "galla.fouriertech.in" || hostname === "www.galla.fouriertech.in";
}

export function isLandingHostname(hostHeader: string | null | undefined): boolean {
  const hostname = stripPort(hostHeader);
  if (!hostname) return false;
  return (
    isProductionLandingHostname(hostname) ||
    hostname === "development.galla.fouriertech.in" ||
    hostname === "landing.localhost"
  );
}

/**
 * Returns the canonical software portal origin (`https://app.galla.fouriertech.in` in prod,
 * `https://app.development.galla.fouriertech.in` in preview). Prevents legacy landing-domain
 * `NEXT_PUBLIC_APP_URL` values from sending software users/emails to landing pages.
 */
export function getCanonicalAppOrigin(): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim().replace(/\/+$/, "");
  if (!configured) return "https://app.galla.fouriertech.in";
  try {
    const mappedHost = LANDING_TO_APP_HOST[stripPort(new URL(configured).host)];
    if (mappedHost) return `https://${mappedHost}`;
  } catch {
    return "https://app.galla.fouriertech.in";
  }
  return configured;
}

export function isLocalHost(hostHeader: string | null | undefined): boolean {
  const hostname = stripPort(hostHeader);
  return (
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname === "127.0.0.1"
  );
}

export function isSecureRequestHeaders(
  hostHeader: string | null | undefined,
  protoHeader: string | null | undefined,
): boolean {
  const proto = (protoHeader || "").split(",")[0].trim().toLowerCase();
  if (proto === "https") return true;
  if (proto === "http") return false;
  if (isLocalHost(hostHeader)) return false;
  return process.env.NODE_ENV === "production";
}

export function getHqCookieName(isSecure: boolean): string {
  return isSecure ? HQ_SECURE_COOKIE_NAME : HQ_COOKIE_NAME;
}

/**
 * Resolves the sibling salon portal origin from an HQ host header.
 * e.g. hq.galla.fouriertech.in -> https://app.galla.fouriertech.in
 *      hq.development.galla.fouriertech.in -> https://app.development.galla.fouriertech.in
 *      hq.localhost:3000 -> http://localhost:3000
 */
export function resolveSalonOriginFromHost(
  hostHeader: string | null | undefined,
  protoHeader?: string | null | undefined,
): string {
  const host = normalizeHost(hostHeader);
  const proto = isSecureRequestHeaders(hostHeader, protoHeader) ? "https" : "http";

  if (host.startsWith("hq.")) {
    const stripped = host.slice(3);
    const salonHost = LANDING_TO_APP_HOST[stripPort(stripped)] || stripped;
    const salonProto = isLocalHost(salonHost) ? "http" : proto;
    return `${salonProto}://${salonHost}`;
  }

  return getCanonicalAppOrigin();
}

/**
 * Formats an HQ route for browser navigation/redirects.
 * Under `hq.*` hosts, routes are root-relative (`/`, `/salons`, `/settings`, `/login`).
 */
export function hqExternalPath(
  path: string,
  hostHeader?: string | null,
): string {
  const normalized = path.startsWith("/") ? path : `/${path}`;
  if (isHqHostname(hostHeader)) {
    if (normalized === "/hq") return "/";
    if (normalized.startsWith("/hq/")) return normalized.slice(3);
    return normalized;
  }
  if (normalized === "/hq" || normalized.startsWith("/hq/")) {
    return normalized;
  }
  return normalized === "/" ? "/hq" : `/hq${normalized}`;
}
