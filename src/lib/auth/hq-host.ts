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

export function isAcademyHostname(hostHeader: string | null | undefined): boolean {
  const hostname = stripPort(hostHeader);
  if (!hostname) return false;
  return hostname === "academy.localhost" || hostname.startsWith("academy.");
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
  targetModule: "shop" | "academy" = "shop",
): string {
  const host = normalizeHost(hostHeader);
  const proto = isSecureRequestHeaders(hostHeader, protoHeader) ? "https" : "http";

  if (host.startsWith("hq.")) {
    const stripped = host.slice(3);
    const baseAppHost = LANDING_TO_APP_HOST[stripPort(stripped)] || stripped;
    if (targetModule === "academy") {
      if (isLocalHost(baseAppHost)) {
        const portPart = host.includes(":") ? `:${host.split(":")[1]}` : "";
        const localDomain = stripPort(baseAppHost).replace(/^app\./, "");
        return `http://academy.${localDomain}${portPart}`;
      }
      const acadHost = baseAppHost.startsWith("app.")
        ? `academy.${baseAppHost.slice(4)}`
        : `academy.${baseAppHost}`;
      return `${proto}://${acadHost}`;
    }
    const salonProto = isLocalHost(baseAppHost) ? "http" : proto;
    return `${salonProto}://${baseAppHost}`;
  }

  return resolveModuleOriginFromHost(hostHeader, protoHeader, targetModule);
}

/**
 * Resolves the target subdomain origin (`shop` = app.* or localhost, `academy` = academy.* or academy.localhost)
 * preserving ports in local dev and environment prefixes (`development.`) in preview.
 */
export function resolveModuleOriginFromHost(
  hostHeader: string | null | undefined,
  protoHeader: string | null | undefined,
  targetModule: "shop" | "academy",
): string {
  const normalized = normalizeHost(hostHeader);
  if (!normalized) {
    return targetModule === "academy"
      ? getCanonicalAppOrigin().replace("://app.", "://academy.")
      : getCanonicalAppOrigin();
  }

  const [rawHostname, port] = normalized.split(":");
  const portSuffix = port ? `:${port}` : "";
  const proto = isLocalHost(rawHostname)
    ? "http"
    : isSecureRequestHeaders(hostHeader, protoHeader)
      ? "https"
      : "http";

  let cleanBase = rawHostname
    .replace(/^academy\./, "")
    .replace(/^app\./, "")
    .replace(/^hq\./, "")
    .replace(/^landing\./, "");

  if (LANDING_TO_APP_HOST[cleanBase]) {
    cleanBase = LANDING_TO_APP_HOST[cleanBase].replace(/^app\./, "");
  }

  if (targetModule === "academy") {
    return `${proto}://academy.${cleanBase}${portSuffix}`;
  }

  if (isLocalHost(cleanBase)) {
    return `${proto}://${cleanBase}${portSuffix}`;
  }

  return `${proto}://app.${cleanBase}${portSuffix}`;
}

export function academyExternalPath(
  path: string,
  hostHeader?: string | null,
): string {
  const normalized = path.startsWith("/") ? path : `/${path}`;
  if (isAcademyHostname(hostHeader)) {
    if (normalized === "/academy") return "/";
    if (normalized.startsWith("/academy/")) return normalized.slice(8);
    return normalized;
  }
  if (normalized === "/academy" || normalized.startsWith("/academy/")) {
    return normalized;
  }
  return normalized === "/" ? "/academy" : `/academy${normalized}`;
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
