interface RateLimitRecord {
  count: number;
  resetAt: number;
}

// Tier 1: Email + Password (5 attempts per 15 minutes, per shop account)
const EMAIL_MAX_ATTEMPTS = 5;
const EMAIL_WINDOW_MS = 15 * 60 * 1000;

// Tier 2: Role Code / PIN (5 attempts per 10 minutes, per tenant + IP)
const PIN_MAX_ATTEMPTS = 5;
const PIN_WINDOW_MS = 10 * 60 * 1000;

// Tier 3: Admin / HQ Login (Strict: 3 attempts per 15 minutes)
const HQ_MAX_ATTEMPTS = 3;
const HQ_WINDOW_MS = 15 * 60 * 1000;

// Tier 4: HQ Provisioning Email OTP Verification (5 attempts per 15 minutes)
const PROVISION_OTP_MAX_ATTEMPTS = 5;
const PROVISION_OTP_WINDOW_MS = 15 * 60 * 1000;

// Tier 5: Main Shop Password Reset OTP Rate Limiting (5 attempts per 15 minutes)
const PASSWORD_RESET_MAX_ATTEMPTS = 5;
const PASSWORD_RESET_WINDOW_MS = 15 * 60 * 1000;

// Tier 6: Forgot-PIN OTP Verification Rate Limiting (5 attempts per 15 minutes)
const FORGOT_PIN_MAX_ATTEMPTS = 5;
const FORGOT_PIN_WINDOW_MS = 15 * 60 * 1000;

// Public Landing: Book Demo Inquiry Rate Limiting (5 requests per 15 minutes per IP)
const DEMO_REQUEST_MAX_ATTEMPTS = 5;
const DEMO_REQUEST_WINDOW_MS = 15 * 60 * 1000;

// Owner Telegram AI daily caps per 24 hours per tenant
export const TELEGRAM_TRIAL_AI_DAILY_LIMIT = 10;
export const TELEGRAM_BYOK_AI_DAILY_LIMIT = 200;
const TELEGRAM_AI_MAX_REQUESTS = TELEGRAM_TRIAL_AI_DAILY_LIMIT;
const TELEGRAM_AI_WINDOW_MS = 24 * 60 * 60 * 1000;

interface RateLimitStoreSet {
  emailAttempts: Map<string, RateLimitRecord>;
  pinAttempts: Map<string, RateLimitRecord>;
  hqAttempts: Map<string, RateLimitRecord>;
  provisionOtpAttempts: Map<string, RateLimitRecord>;
  passwordResetAttempts: Map<string, RateLimitRecord>;
  passwordResetSendAttempts: Map<string, RateLimitRecord>;
  forgotPinAttempts: Map<string, RateLimitRecord>;
  demoRequestAttempts: Map<string, RateLimitRecord>;
  telegramAiAttempts: Map<string, RateLimitRecord>;
}

const globalForRateLimit = globalThis as unknown as {
  __gallaRateLimitV3?: RateLimitStoreSet;
};

const stores: RateLimitStoreSet =
  globalForRateLimit.__gallaRateLimitV3 ??
  (globalForRateLimit.__gallaRateLimitV3 = {
    emailAttempts: new Map<string, RateLimitRecord>(),
    pinAttempts: new Map<string, RateLimitRecord>(),
    hqAttempts: new Map<string, RateLimitRecord>(),
    provisionOtpAttempts: new Map<string, RateLimitRecord>(),
    passwordResetAttempts: new Map<string, RateLimitRecord>(),
    passwordResetSendAttempts: new Map<string, RateLimitRecord>(),
    forgotPinAttempts: new Map<string, RateLimitRecord>(),
    demoRequestAttempts: new Map<string, RateLimitRecord>(),
    telegramAiAttempts: new Map<string, RateLimitRecord>(),
  });

const {
  emailAttempts,
  pinAttempts,
  hqAttempts,
  provisionOtpAttempts,
  passwordResetAttempts,
  passwordResetSendAttempts,
  forgotPinAttempts,
  demoRequestAttempts,
  telegramAiAttempts,
} = stores;

function normalizeAccountKey(identifier: string): string {
  return identifier.trim().toLowerCase();
}

// Generic helper
function checkStore(
  store: Map<string, RateLimitRecord>,
  key: string,
  maxAttempts: number
) {
  const now = Date.now();
  const record = store.get(key);

  if (!record) {
    return { allowed: true, remainingAttempts: maxAttempts, retryAfterSeconds: 0 };
  }

  if (now > record.resetAt) {
    store.delete(key);
    return { allowed: true, remainingAttempts: maxAttempts, retryAfterSeconds: 0 };
  }

  if (record.count >= maxAttempts) {
    const retryAfterSeconds = Math.ceil((record.resetAt - now) / 1000);
    return { allowed: false, remainingAttempts: 0, retryAfterSeconds };
  }

  return {
    allowed: true,
    remainingAttempts: maxAttempts - record.count,
    retryAfterSeconds: 0,
  };
}

function recordFailInStore(
  store: Map<string, RateLimitRecord>,
  key: string,
  maxAttempts: number,
  windowMs: number
) {
  const now = Date.now();
  const record = store.get(key);

  if (!record || now > record.resetAt) {
    store.set(key, {
      count: 1,
      resetAt: now + windowMs,
    });
    return {
      allowed: true,
      remainingAttempts: maxAttempts - 1,
      retryAfterSeconds: 0,
    };
  }

  record.count += 1;
  const remaining = Math.max(0, maxAttempts - record.count);
  const retryAfterSeconds = Math.ceil((record.resetAt - now) / 1000);

  return {
    allowed: record.count < maxAttempts,
    remainingAttempts: remaining,
    retryAfterSeconds: record.count >= maxAttempts ? retryAfterSeconds : 0,
  };
}

/* =========================================================================
   Tier 1: Email + Password Rate Limiting (Account-Scoped)
   ========================================================================= */

export function checkEmailLoginRateLimit(accountEmail: string) {
  return checkStore(emailAttempts, normalizeAccountKey(accountEmail), EMAIL_MAX_ATTEMPTS);
}

export function recordFailedEmailLogin(accountEmail: string) {
  return recordFailInStore(
    emailAttempts,
    normalizeAccountKey(accountEmail),
    EMAIL_MAX_ATTEMPTS,
    EMAIL_WINDOW_MS
  );
}

export function resetEmailLoginRateLimit(accountEmail: string): void {
  emailAttempts.delete(normalizeAccountKey(accountEmail));
}

export function resetAllEmailLoginRateLimits(): void {
  emailAttempts.clear();
}

/* =========================================================================
   Tier 2: Role Code / PIN Rate Limiting
   ========================================================================= */

export function checkRolePinRateLimit(identifier: string) {
  return checkStore(pinAttempts, identifier, PIN_MAX_ATTEMPTS);
}

export function recordFailedRolePin(identifier: string) {
  return recordFailInStore(pinAttempts, identifier, PIN_MAX_ATTEMPTS, PIN_WINDOW_MS);
}

export function resetRolePinRateLimit(identifier: string): void {
  pinAttempts.delete(identifier);
}

/* =========================================================================
   Tier 3: Admin / HQ Login Rate Limiting (Strict: 3 attempts per 15 min)
   ========================================================================= */

export function checkHqLoginRateLimit(identifier: string) {
  return checkStore(hqAttempts, identifier, HQ_MAX_ATTEMPTS);
}

export function recordFailedHqLogin(identifier: string) {
  return recordFailInStore(hqAttempts, identifier, HQ_MAX_ATTEMPTS, HQ_WINDOW_MS);
}

export function resetHqLoginRateLimit(identifier: string): void {
  hqAttempts.delete(identifier);
}

/* =========================================================================
   Tier 4: HQ Provisioning Email OTP Verification
   ========================================================================= */

export function checkProvisionOtpRateLimit(identifier: string) {
  return checkStore(
    provisionOtpAttempts,
    identifier,
    PROVISION_OTP_MAX_ATTEMPTS,
  );
}

export function recordFailedProvisionOtp(identifier: string) {
  return recordFailInStore(
    provisionOtpAttempts,
    identifier,
    PROVISION_OTP_MAX_ATTEMPTS,
    PROVISION_OTP_WINDOW_MS,
  );
}

export function resetProvisionOtpRateLimit(identifier: string): void {
  provisionOtpAttempts.delete(identifier);
}

/* =========================================================================
   Tier 5: Main Shop Password Reset OTP Rate Limiting (Account-Scoped)
   ========================================================================= */

export function checkPasswordResetRateLimit(accountEmail: string) {
  return checkStore(
    passwordResetAttempts,
    normalizeAccountKey(accountEmail),
    PASSWORD_RESET_MAX_ATTEMPTS,
  );
}

export function recordFailedPasswordReset(accountEmail: string) {
  return recordFailInStore(
    passwordResetAttempts,
    normalizeAccountKey(accountEmail),
    PASSWORD_RESET_MAX_ATTEMPTS,
    PASSWORD_RESET_WINDOW_MS,
  );
}

export function resetPasswordResetRateLimit(accountEmail: string): void {
  passwordResetAttempts.delete(normalizeAccountKey(accountEmail));
}

// Backward compatibility aliases
export const checkRateLimit = checkEmailLoginRateLimit;
export const recordFailedAttempt = recordFailedEmailLogin;
export const resetRateLimit = resetEmailLoginRateLimit;

/* =========================================================================
   Persistent MongoDB-Backed Rate Limiter (Serverless-Safe Across Lambdas)
   ========================================================================= */

async function checkPersistent(
  scope: string,
  store: Map<string, RateLimitRecord>,
  key: string,
  maxAttempts: number
) {
  try {
    const { connectToDatabase } = await import("@/lib/db/mongodb");
    const { RateLimitEntry } = await import("@/lib/db/models/rate-limit-entry.model");
    await connectToDatabase();
    const dbKey = `${scope}:${key}`;
    const doc = await RateLimitEntry.findOne({ key: dbKey }).lean();
    const now = Date.now();
    if (!doc) {
      return { allowed: true, remainingAttempts: maxAttempts, retryAfterSeconds: 0 };
    }
    const resetMs = new Date(doc.resetAt).getTime();
    if (now > resetMs) {
      await RateLimitEntry.deleteOne({ key: dbKey }).catch(() => {});
      store.delete(key);
      return { allowed: true, remainingAttempts: maxAttempts, retryAfterSeconds: 0 };
    }
    if (doc.count >= maxAttempts) {
      return {
        allowed: false,
        remainingAttempts: 0,
        retryAfterSeconds: Math.max(1, Math.ceil((resetMs - now) / 1000)),
      };
    }
    return {
      allowed: true,
      remainingAttempts: Math.max(0, maxAttempts - doc.count),
      retryAfterSeconds: 0,
    };
  } catch {
    return checkStore(store, key, maxAttempts);
  }
}

async function recordFailurePersistent(
  scope: string,
  store: Map<string, RateLimitRecord>,
  key: string,
  maxAttempts: number,
  windowMs: number
) {
  const local = recordFailInStore(store, key, maxAttempts, windowMs);
  try {
    const { connectToDatabase } = await import("@/lib/db/mongodb");
    const { RateLimitEntry } = await import("@/lib/db/models/rate-limit-entry.model");
    await connectToDatabase();
    const dbKey = `${scope}:${key}`;
    const now = Date.now();
    const existing = await RateLimitEntry.findOne({ key: dbKey }).lean();

    if (!existing || now > new Date(existing.resetAt).getTime()) {
      const nextReset = new Date(now + windowMs);
      await RateLimitEntry.findOneAndUpdate(
        { key: dbKey },
        { $set: { count: 1, resetAt: nextReset } },
        { upsert: true, new: true }
      );
      return {
        allowed: maxAttempts > 1,
        remainingAttempts: Math.max(0, maxAttempts - 1),
        retryAfterSeconds: maxAttempts <= 1 ? Math.ceil(windowMs / 1000) : 0,
      };
    }

    const updated = await RateLimitEntry.findOneAndUpdate(
      { key: dbKey },
      { $inc: { count: 1 } },
      { new: true }
    ).lean();
    const count = updated?.count ?? existing.count + 1;
    const resetMs = new Date(updated?.resetAt || existing.resetAt).getTime();
    const remaining = Math.max(0, maxAttempts - count);
    const retryAfterSeconds = Math.max(1, Math.ceil((resetMs - now) / 1000));
    return {
      allowed: count < maxAttempts,
      remainingAttempts: remaining,
      retryAfterSeconds: count >= maxAttempts ? retryAfterSeconds : 0,
    };
  } catch {
    return local;
  }
}

async function resetPersistent(
  scope: string,
  store: Map<string, RateLimitRecord>,
  key: string
): Promise<void> {
  store.delete(key);
  try {
    const { connectToDatabase } = await import("@/lib/db/mongodb");
    const { RateLimitEntry } = await import("@/lib/db/models/rate-limit-entry.model");
    await connectToDatabase();
    await RateLimitEntry.deleteOne({ key: `${scope}:${key}` });
  } catch {}
}

export const checkEmailLoginRateLimitAsync = (accountEmail: string) =>
  checkPersistent("email", emailAttempts, normalizeAccountKey(accountEmail), EMAIL_MAX_ATTEMPTS);
export const recordFailedEmailLoginAsync = (accountEmail: string) =>
  recordFailurePersistent("email", emailAttempts, normalizeAccountKey(accountEmail), EMAIL_MAX_ATTEMPTS, EMAIL_WINDOW_MS);
export const resetEmailLoginRateLimitAsync = (accountEmail: string) =>
  resetPersistent("email", emailAttempts, normalizeAccountKey(accountEmail));

export const checkRolePinRateLimitAsync = (identifier: string) =>
  checkPersistent("pin", pinAttempts, identifier, PIN_MAX_ATTEMPTS);
export const recordFailedRolePinAsync = (identifier: string) =>
  recordFailurePersistent("pin", pinAttempts, identifier, PIN_MAX_ATTEMPTS, PIN_WINDOW_MS);
export const resetRolePinRateLimitAsync = (identifier: string) =>
  resetPersistent("pin", pinAttempts, identifier);

export const checkHqLoginRateLimitAsync = (identifier: string) =>
  checkPersistent("hq", hqAttempts, identifier, HQ_MAX_ATTEMPTS);
export const recordFailedHqLoginAsync = (identifier: string) =>
  recordFailurePersistent("hq", hqAttempts, identifier, HQ_MAX_ATTEMPTS, HQ_WINDOW_MS);
export const resetHqLoginRateLimitAsync = (identifier: string) =>
  resetPersistent("hq", hqAttempts, identifier);

export const checkProvisionOtpRateLimitAsync = (identifier: string) =>
  checkPersistent("prov_otp", provisionOtpAttempts, identifier, PROVISION_OTP_MAX_ATTEMPTS);
export const recordFailedProvisionOtpAsync = (identifier: string) =>
  recordFailurePersistent("prov_otp", provisionOtpAttempts, identifier, PROVISION_OTP_MAX_ATTEMPTS, PROVISION_OTP_WINDOW_MS);
export const resetProvisionOtpRateLimitAsync = (identifier: string) =>
  resetPersistent("prov_otp", provisionOtpAttempts, identifier);

export const checkPasswordResetRateLimitAsync = (accountEmail: string) =>
  checkPersistent("pwd_reset", passwordResetAttempts, normalizeAccountKey(accountEmail), PASSWORD_RESET_MAX_ATTEMPTS);
export const recordFailedPasswordResetAsync = (accountEmail: string) =>
  recordFailurePersistent("pwd_reset", passwordResetAttempts, normalizeAccountKey(accountEmail), PASSWORD_RESET_MAX_ATTEMPTS, PASSWORD_RESET_WINDOW_MS);
export const resetPasswordResetRateLimitAsync = (accountEmail: string) =>
  resetPersistent("pwd_reset", passwordResetAttempts, normalizeAccountKey(accountEmail));

export const checkPasswordResetSendRateLimitAsync = (accountEmail: string) =>
  checkPersistent("pwd_send", passwordResetSendAttempts, normalizeAccountKey(accountEmail), PASSWORD_RESET_MAX_ATTEMPTS);
export const recordPasswordResetSendAsync = (accountEmail: string) =>
  recordFailurePersistent("pwd_send", passwordResetSendAttempts, normalizeAccountKey(accountEmail), PASSWORD_RESET_MAX_ATTEMPTS, PASSWORD_RESET_WINDOW_MS);

export const checkForgotPinRateLimitAsync = (identifier: string) =>
  checkPersistent("forgot_pin", forgotPinAttempts, identifier, FORGOT_PIN_MAX_ATTEMPTS);
export const recordFailedForgotPinAsync = (identifier: string) =>
  recordFailurePersistent("forgot_pin", forgotPinAttempts, identifier, FORGOT_PIN_MAX_ATTEMPTS, FORGOT_PIN_WINDOW_MS);
export const resetForgotPinRateLimitAsync = (identifier: string) =>
  resetPersistent("forgot_pin", forgotPinAttempts, identifier);

function raceWithTimeout<T>(promise: Promise<T>, fallback: () => T, ms = 1500): Promise<T> {
  // ponytail: Caps MongoDB lookup at 1.5s with in-memory fallback so slow DB DNS never stalls public demo requests.
  return Promise.race([
    promise,
    new Promise<T>((resolve) => setTimeout(() => resolve(fallback()), ms)),
  ]);
}

export const checkDemoRequestRateLimitAsync = (identifier: string) =>
  raceWithTimeout(
    checkPersistent("demo_req", demoRequestAttempts, identifier, DEMO_REQUEST_MAX_ATTEMPTS),
    () => checkStore(demoRequestAttempts, identifier, DEMO_REQUEST_MAX_ATTEMPTS),
  );
export const recordDemoRequestAsync = (identifier: string) =>
  raceWithTimeout(
    recordFailurePersistent("demo_req", demoRequestAttempts, identifier, DEMO_REQUEST_MAX_ATTEMPTS, DEMO_REQUEST_WINDOW_MS),
    () => recordFailInStore(demoRequestAttempts, identifier, DEMO_REQUEST_MAX_ATTEMPTS, DEMO_REQUEST_WINDOW_MS),
  );

export const checkTelegramAiRateLimitAsync = (
  tenantId: string,
  maxRequests: number = TELEGRAM_AI_MAX_REQUESTS,
) => checkPersistent("tg_ai", telegramAiAttempts, tenantId, maxRequests);
export const recordTelegramAiRequestAsync = (
  tenantId: string,
  maxRequests: number = TELEGRAM_AI_MAX_REQUESTS,
) =>
  recordFailurePersistent(
    "tg_ai",
    telegramAiAttempts,
    tenantId,
    maxRequests,
    TELEGRAM_AI_WINDOW_MS,
  );
export const resetTelegramAiRateLimitAsync = (tenantId: string) =>
  resetPersistent("tg_ai", telegramAiAttempts, tenantId);

/**
 * Clears all login and PIN rate-limit locks for a specific salon tenant (HQ support action).
 */
export async function unlockTenantRateLimitsAsync(
  tenantId: string,
  ownerEmail?: string | null,
): Promise<void> {
  if (ownerEmail) {
    const normalized = normalizeAccountKey(ownerEmail);
    emailAttempts.delete(normalized);
    passwordResetAttempts.delete(normalized);
    passwordResetSendAttempts.delete(normalized);
  }
  for (const key of pinAttempts.keys()) {
    if (key.startsWith(`${tenantId}:`) || key === tenantId) {
      pinAttempts.delete(key);
    }
  }
  for (const key of forgotPinAttempts.keys()) {
    if (key.startsWith(`${tenantId}:`) || key === tenantId) {
      forgotPinAttempts.delete(key);
    }
  }

  try {
    const { connectToDatabase } = await import("@/lib/db/mongodb");
    const { RateLimitEntry } = await import("@/lib/db/models/rate-limit-entry.model");
    await connectToDatabase();
    const escapedTenantId = tenantId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const conditions: Record<string, unknown>[] = [
      { key: { $regex: `^(pin|forgot_pin):${escapedTenantId}(:|$)` } },
    ];
    if (ownerEmail) {
      const normalized = normalizeAccountKey(ownerEmail);
      conditions.push({
        key: {
          $in: [
            `email:${normalized}`,
            `pwd_reset:${normalized}`,
            `pwd_send:${normalized}`,
          ],
        },
      });
    }
    await RateLimitEntry.deleteMany({ $or: conditions });
  } catch (err) {
    console.error("[unlockTenantRateLimitsAsync] Failed to clear rate limit entries:", err);
  }
}
