export const HQ_COOKIE_NAME = "galla_hq_session";
export const HQ_SECURE_COOKIE_NAME = "__Host-galla_hq_session";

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
 * Resolves the sibling salon origin from an HQ host header.
 * e.g. hq.galla.fouriertech.in -> https://galla.fouriertech.in
 *      hq.development.galla.fouriertech.in -> https://development.galla.fouriertech.in
 *      hq.localhost:3000 -> http://localhost:3000
 */
export function resolveSalonOriginFromHost(
  hostHeader: string | null | undefined,
  protoHeader?: string | null | undefined,
): string {
  const host = normalizeHost(hostHeader);
  const proto = isSecureRequestHeaders(hostHeader, protoHeader) ? "https" : "http";

  if (host.startsWith("hq.")) {
    const salonHost = host.slice(3);
    const salonProto = isLocalHost(salonHost) ? "http" : proto;
    return `${salonProto}://${salonHost}`;
  }

  if (process.env.NEXT_PUBLIC_APP_URL) {
    return process.env.NEXT_PUBLIC_APP_URL.replace(/\/+$/, "");
  }

  const fallbackHost = host || "localhost:3000";
  const fallbackProto = isLocalHost(fallbackHost) ? "http" : proto;
  return `${fallbackProto}://${fallbackHost}`;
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
