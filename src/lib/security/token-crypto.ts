import crypto from "crypto";

const ALGORITHM = "aes-256-gcm";
const PREFIX = "v1";

function resolveEncryptionKey(): Buffer {
  const isProd = Boolean(
    process.env.VERCEL || process.env.NODE_ENV === "production",
  );
  const raw = process.env.WHATSAPP_TOKEN_ENCRYPTION_KEY?.trim();

  if (!raw) {
    if (isProd) {
      throw new Error(
        "WHATSAPP_TOKEN_ENCRYPTION_KEY must be configured in production.",
      );
    }
    const devSeed =
      process.env.AUTH_SECRET ||
      process.env.NEXTAUTH_SECRET ||
      "galla-dev-whatsapp-token-encryption-key";
    return crypto.createHash("sha256").update(devSeed).digest();
  }

  if (/^[0-9a-fA-F]{64}$/.test(raw)) {
    return Buffer.from(raw, "hex");
  }

  try {
    const b64 = Buffer.from(raw, "base64");
    if (b64.length === 32) {
      return b64;
    }
  } catch {
    // Fall through to deterministic 32-byte digest
  }

  return crypto.createHash("sha256").update(raw, "utf8").digest();
}

/**
 * Encrypts a sensitive Meta System User token with AES-256-GCM before persisting in MongoDB.
 */
export function encryptSecretToken(plainText: string): string {
  const key = resolveEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([
    cipher.update(plainText, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return `${PREFIX}:${iv.toString("base64")}:${tag.toString("base64")}:${encrypted.toString("base64")}`;
}

/**
 * Decrypts a stored AES-256-GCM encrypted token on the server only.
 */
export function decryptSecretToken(payload: string): string {
  const parts = payload.split(":");
  if (parts.length !== 4 || parts[0] !== PREFIX) {
    throw new Error("Unsupported encrypted token format.");
  }
  const [, ivB64, tagB64, dataB64] = parts;
  const key = resolveEncryptionKey();
  const decipher = crypto.createDecipheriv(
    ALGORITHM,
    key,
    Buffer.from(ivB64, "base64"),
  );
  decipher.setAuthTag(Buffer.from(tagB64, "base64"));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataB64, "base64")),
    decipher.final(),
  ]);
  return decrypted.toString("utf8");
}
