import crypto from "crypto";
import { Types } from "mongoose";

interface BillTokenPayload {
  t: string;
  o: string;
}

const isProdEnv = Boolean(
  process.env.VERCEL || process.env.NODE_ENV === "production",
);

function getBillSigningSecret(): string | null {
  const secret =
    process.env.BILL_TOKEN_SECRET ||
    process.env.AUTH_SECRET ||
    process.env.NEXTAUTH_SECRET;
  if (secret && secret.trim().length > 0) {
    return secret;
  }
  if (isProdEnv) {
    return null;
  }
  return "galla-dev-bill-token-secret-only";
}

function computeSignature(payloadB64: string, secret: string): string {
  return crypto
    .createHmac("sha256", secret)
    .update(`galla-bill-v1:${payloadB64}`)
    .digest("base64url");
}

/**
 * Generates a deterministic, tamper-proof URL token binding tenantId and orderNumber.
 * Returns null if signing secrets are unconfigured in production.
 */
export function signOrderBillToken(
  tenantId: string | Types.ObjectId,
  orderNumber: string,
): string | null {
  const cleanTenantId = String(tenantId || "").trim();
  const cleanOrderNumber = String(orderNumber || "").trim();
  if (!Types.ObjectId.isValid(cleanTenantId) || !cleanOrderNumber) {
    return null;
  }

  const secret = getBillSigningSecret();
  if (!secret) {
    throw new Error(
      "BILL_TOKEN_SECRET or AUTH_SECRET must be configured in production.",
    );
  }

  const payload: BillTokenPayload = {
    t: cleanTenantId,
    o: cleanOrderNumber,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), "utf8").toString(
    "base64url",
  );
  const sigB64 = computeSignature(payloadB64, secret);
  return `${payloadB64}.${sigB64}`;
}

/**
 * Verifies a public digital bill token using constant-time HMAC comparison.
 * Never trusts client-supplied tenant identifiers without signature validation.
 */
export function verifyOrderBillToken(
  token: string | null | undefined,
): { tenantId: string; orderNumber: string } | null {
  if (!token || typeof token !== "string") return null;

  const trimmed = token.trim();
  const parts = trimmed.split(".");
  if (parts.length !== 2) return null;

  const [payloadB64, providedSig] = parts;
  if (!payloadB64 || !providedSig) return null;

  const secret = getBillSigningSecret();
  if (!secret) return null;

  const expectedSig = computeSignature(payloadB64, secret);
  const bufProvided = Buffer.from(providedSig, "utf8");
  const bufExpected = Buffer.from(expectedSig, "utf8");
  if (bufProvided.length !== bufExpected.length) return null;
  if (!crypto.timingSafeEqual(bufProvided, bufExpected)) return null;

  try {
    const raw = Buffer.from(payloadB64, "base64url").toString("utf8");
    const parsed = JSON.parse(raw) as Partial<BillTokenPayload>;
    if (
      typeof parsed?.t !== "string" ||
      typeof parsed?.o !== "string" ||
      !Types.ObjectId.isValid(parsed.t) ||
      !parsed.o.trim()
    ) {
      return null;
    }
    return {
      tenantId: parsed.t,
      orderNumber: parsed.o.trim(),
    };
  } catch {
    return null;
  }
}
