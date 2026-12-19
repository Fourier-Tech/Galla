"use client";

import React, { useState, useEffect, Suspense } from "react";
import Image from "next/image";
import Link from "next/link";
import { LEGAL_NAV_LINKS } from "@/lib/legal/policies";
import { useSearchParams } from "next/navigation";
import { signIn } from "next-auth/react";
import {
  getEmailLoginLockStatusAction,
  lockRoleSessionAction,
} from "@/app/actions/auth-actions";
import { formatCooldownTimer } from "@/lib/utils";
import { ResetMainPasswordModal } from "./reset-main-password-modal";
import {
  AlertTriangle,
  Mail,
  Lock,
  Eye,
  EyeOff,
  ArrowRight,
  Loader2,
  ShieldCheck,
  Clock,
} from "lucide-react";

function LoginFormContent() {
  const searchParams = useSearchParams();
  const urlError = searchParams.get("error");
  const urlCode = searchParams.get("code");
  const rawCallbackUrl = searchParams.get("callbackUrl");
  const isAcademyHost =
    typeof window !== "undefined" &&
    window.location.hostname.toLowerCase().startsWith("academy.");
  const defaultPostLoginUrl = isAcademyHost ? "/" : "/dashboard";
  const callbackUrl = rawCallbackUrl || defaultPostLoginUrl;

  // Invalidate any leftover role session state from previous logins
  useEffect(() => {
    if (typeof window !== "undefined") {
      sessionStorage.removeItem("galla_role_session");
    }
    lockRoleSessionAction().catch(() => {});
  }, []);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [lockCooldown, setLockCooldown] = useState(0);
  const [isResetModalOpen, setIsResetModalOpen] = useState(false);

  const isLockedOut = lockCooldown > 0;

  // Hydrate any active per-account lockout across page refreshes
  useEffect(() => {
    if (typeof window === "undefined") return;
    const lockedEmail = sessionStorage.getItem("galla_locked_login_email");
    if (!lockedEmail) return;

    let cancelled = false;
    getEmailLoginLockStatusAction(lockedEmail)
      .then((res) => {
        if (cancelled) return;
        if (res.locked && res.retryAfterSeconds > 0) {
          setEmail((prev) => prev || lockedEmail);
          setLockCooldown(res.retryAfterSeconds);
        } else {
          sessionStorage.removeItem("galla_locked_login_email");
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, []);

  // Tick down active login lockout timer
  useEffect(() => {
    if (lockCooldown <= 0) return;
    const timer = setTimeout(() => {
      setLockCooldown((prev) => {
        if (prev <= 1) {
          if (typeof window !== "undefined") {
            sessionStorage.removeItem("galla_locked_login_email");
          }
          setError(null);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearTimeout(timer);
  }, [lockCooldown]);

  // Map error query codes to human-readable error messages
  const getErrorMessage = () => {
    if (error) return error;
    if (urlCode === "rate_limited" || urlError === "rate_limited") {
      return "Too many failed attempts for this shop account. Sign in for this email is temporarily locked for 15 minutes.";
    }
    if (searchParams.get("suspended") === "1" || urlCode === "account_suspended" || urlError === "account_suspended") {
      return "This shop account has been suspended. Please contact Galla Support or your administrator to reactivate your services.";
    }
    if (searchParams.get("module_denied") === "1") {
      return "Your workspace subscription does not include this module. Please sign in to your assigned Galla workspace.";
    }
    if (searchParams.get("password_changed") === "1" || urlError === "password_changed") {
      return "The shop password was changed. All active sessions have been signed out. Please sign in with the new password.";
    }
    if (urlError === "CredentialsSignin") {
      return "Invalid email address or password. Please check your credentials.";
    }
    if (urlError === "inactive_session") {
      return "Your counter session expired after 7 days of inactivity. Please sign in again.";
    }
    if (urlError === "session_expired") {
      return "Your shop session has expired. Please sign in again.";
    }
    if (urlError === "AccessDenied") {
      return "Access denied. Your salon account is not active.";
    }
    if (urlError) {
      return "Authentication failed. Please verify your shop account.";
    }
    return null;
  };

  const activeError = getErrorMessage();

  const isSubmittingRef = React.useRef(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingRef.current || lockCooldown > 0) return;
    
    isSubmittingRef.current = true;
    setError(null);

    const cleanEmail = email.trim();
    if (!cleanEmail || !cleanEmail.includes("@")) {
      setError("Please enter a valid shop email address.");
      isSubmittingRef.current = false;
      return;
    }

    if (!password || password.length < 6) {
      setError("Password must be at least 6 characters.");
      isSubmittingRef.current = false;
      return;
    }

    setLoading(true);

    try {
      if (typeof window !== "undefined") {
        sessionStorage.removeItem("galla_role_session");
      }

      const safeCallbackUrl =
        callbackUrl.startsWith("/") && !callbackUrl.startsWith("//")
          ? callbackUrl
          : defaultPostLoginUrl;

      const res = await signIn("credentials", {
        email: cleanEmail,
        password,
        callbackUrl: safeCallbackUrl,
        redirect: false,
      });

      if (res?.error) {
        if (res.code === "rate_limited" || res.error === "rate_limited") {
          const lockStatus = await getEmailLoginLockStatusAction(cleanEmail).catch(
            () => ({ locked: true, retryAfterSeconds: 900 }),
          );
          const remaining = lockStatus.retryAfterSeconds > 0 ? lockStatus.retryAfterSeconds : 900;
          if (typeof window !== "undefined") {
            sessionStorage.setItem("galla_locked_login_email", cleanEmail.toLowerCase());
          }
          setLockCooldown(remaining);
          setError(
            `Too many failed attempts for this shop account. Sign in is locked for ${formatCooldownTimer(remaining)}.`
          );
        } else if (res.code === "account_suspended" || res.error === "account_suspended") {
          setError(
            "This shop account has been suspended. Please contact Galla Support or your administrator to reactivate your services."
          );
        } else {
          setError(
            "Invalid email address or password. Please check your salon credentials."
          );
        }
        setLoading(false);
        isSubmittingRef.current = false;
        return;
      }

      // Explicitly wipe client role session state so user must verify PIN on arrival
      if (typeof window !== "undefined") {
        sessionStorage.removeItem("galla_role_session");
      }

      // Navigate to workspace where Role Keypad will authenticate role
      const targetUrl =
        callbackUrl && callbackUrl.startsWith("/") && !callbackUrl.startsWith("//")
          ? callbackUrl
          : defaultPostLoginUrl;
      window.location.href = targetUrl;
    } catch (err) {
      console.error("[Login] Sign in exception:", err);
      setError("An unexpected connection error occurred. Please try again.");
      setLoading(false);
      isSubmittingRef.current = false;
    }
  };

  return (
    <div className="w-full max-w-[390px] bg-galla-surface border border-galla-line rounded-[8px] p-[32px] shadow-sm">
      {/* Brand Header */}
      <div className="flex flex-col items-center text-center">
        <Image
          src="/logo.png"
          alt="Galla"
          width={160}
          height={55}
          className="h-11 w-auto object-contain"
          priority
        />
        <span className="text-[12px] font-normal text-galla-ink-soft mt-1.5">
          Salon &amp; parlour management
        </span>
      </div>

      {/* Form Title */}
      <div className="mt-7 mb-6 text-center">
        <h1 className="font-bold text-[18px] text-galla-ink">
          Counter Sign In
        </h1>
        <p className="text-[13px] text-galla-ink-soft mt-1">
          Sign in to your salon&apos;s billing counter account
        </p>
      </div>

      {/* Failure Status Banner */}
      {activeError && (
        <div
          role="alert"
          className="mb-5 p-[13px] rounded-[6px] bg-red-50 border border-red-300 text-red-900 text-[13px] flex items-start gap-2.5 leading-snug shadow-xs"
        >
          <AlertTriangle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
          <div className="flex-1">
            <div className="font-semibold text-red-900">Sign In Failed</div>
            <div className="text-[12px] text-red-800 mt-0.5">{activeError}</div>
          </div>
        </div>
      )}

      {/* Login Form */}
      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        {/* Email Field */}
        <div>
          <label
            htmlFor="email"
            className="block text-[13px] font-medium text-galla-ink mb-1.5"
          >
            Shop Email
          </label>
          <div className="relative">
            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-galla-ink-soft">
              <Mail className="h-4 w-4" />
            </div>
            <input
              id="email"
              name="email"
              type="email"
              autoComplete="email"
              autoFocus
              required
              disabled={loading || isLockedOut}
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                if (error) setError(null);
              }}
              placeholder="owner@example.com"
              className="w-full bg-galla-paper/60 border border-galla-line rounded-[6px] pl-9 pr-4 py-2.5 text-[14px] text-galla-ink placeholder:text-galla-ink-soft/40 focus:outline-none focus:border-galla-teal focus:ring-1 focus:ring-galla-teal transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
            />
          </div>
        </div>

        {/* Password Field */}
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label
              htmlFor="password"
              className="block text-[13px] font-medium text-galla-ink"
            >
              Shop Password
            </label>
            <button
              type="button"
              disabled={loading}
              onClick={() => setIsResetModalOpen(true)}
              className="text-[12px] font-medium text-galla-teal hover:underline transition-colors cursor-pointer disabled:opacity-50"
            >
              Forgot password?
            </button>
          </div>
          <div className="relative">
            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-galla-ink-soft">
              <Lock className="h-4 w-4" />
            </div>
            <input
              id="password"
              name="password"
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              required
              disabled={loading || isLockedOut}
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                if (error) setError(null);
              }}
              placeholder="••••••••••••"
              className="w-full bg-galla-paper/60 border border-galla-line rounded-[6px] pl-9 pr-10 py-2.5 text-[14px] text-galla-ink placeholder:text-galla-ink-soft/40 focus:outline-none focus:border-galla-teal focus:ring-1 focus:ring-galla-teal transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
            />
            <button
              type="button"
              tabIndex={-1}
              disabled={loading || isLockedOut}
              onClick={() => setShowPassword(!showPassword)}
              className="absolute inset-y-0 right-0 pr-3 flex items-center text-galla-ink-soft hover:text-galla-ink transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {showPassword ? (
                <EyeOff className="h-4 w-4" />
              ) : (
                <Eye className="h-4 w-4" />
              )}
            </button>
          </div>
        </div>

        {isLockedOut && (
          <div className="p-2.5 rounded-[6px] bg-amber-50 border border-amber-200 text-amber-900 text-[12.5px] flex items-center justify-center gap-2 font-medium">
            <Clock className="h-4 w-4 text-amber-600 shrink-0" />
            <span>Inputs locked. Retry in {formatCooldownTimer(lockCooldown)}</span>
          </div>
        )}

        {/* Submit Button */}
        <button
          type="submit"
          disabled={loading || isLockedOut || !email.trim() || !password}
          className="w-full mt-2 inline-flex items-center justify-center gap-2 bg-galla-teal hover:opacity-95 text-white text-[14px] font-medium px-[13px] py-[10px] rounded-[6px] shadow-sm transition-all disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed"
        >
          {loading ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>Verifying Credentials...</span>
            </>
          ) : isLockedOut ? (
            <>
              <Clock className="h-4 w-4" />
              <span>Locked ({formatCooldownTimer(lockCooldown)})</span>
            </>
          ) : (
            <>
              <span>Sign In to Counter</span>
              <ArrowRight className="h-4 w-4" />
            </>
          )}
        </button>
      </form>

      {/* Security & Lifecycle Info */}
      <div className="mt-6 pt-5 border-t border-galla-line/80 space-y-2">
        <div className="flex items-center gap-2 text-[11.5px] text-galla-ink-soft">
          <Clock className="h-3.5 w-3.5 text-galla-teal shrink-0" />
          <span>30-day counter session with 7-day inactivity protection</span>
        </div>
        <div className="flex items-center gap-2 text-[11.5px] text-galla-ink-soft">
          <ShieldCheck className="h-3.5 w-3.5 text-galla-teal shrink-0" />
          <span>Two-tier authentication &amp; single-device counter security</span>
        </div>
        <div className="pt-2 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[11px] text-galla-ink-soft">
          {LEGAL_NAV_LINKS.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className="hover:text-galla-ink hover:underline transition-colors"
            >
              {link.label}
            </Link>
          ))}
        </div>
      </div>

      <ResetMainPasswordModal
        isOpen={isResetModalOpen}
        onClose={() => setIsResetModalOpen(false)}
        mode="login"
        loginEmailHint={email}
        onResetSuccess={(resetEmail) => {
          setEmail(resetEmail);
          setPassword("");
          setError(null);
        }}
      />
    </div>
  );
}

export function LoginForm() {
  return (
    <Suspense
      fallback={
        <div className="w-full max-w-[390px] h-[350px] bg-galla-surface border border-galla-line rounded-[8px] flex items-center justify-center">
          <Loader2 className="h-6 w-6 animate-spin text-galla-teal" />
        </div>
      }
    >
      <LoginFormContent />
    </Suspense>
  );
}

export default LoginForm;
