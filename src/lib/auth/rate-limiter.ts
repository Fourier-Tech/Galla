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

// Tier 5: Main Password Reset Email OTP (5 attempts per 15 minutes)
const PASSWORD_RESET_MAX_ATTEMPTS = 5;
const PASSWORD_RESET_WINDOW_MS = 15 * 60 * 1000;

interface RateLimitStoreSet {
  emailAttempts: Map<string, RateLimitRecord>;
  pinAttempts: Map<string, RateLimitRecord>;
  hqAttempts: Map<string, RateLimitRecord>;
  provisionOtpAttempts: Map<string, RateLimitRecord>;
  passwordResetAttempts: Map<string, RateLimitRecord>;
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
  });

const {
  emailAttempts,
  pinAttempts,
  hqAttempts,
  provisionOtpAttempts,
  passwordResetAttempts,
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
