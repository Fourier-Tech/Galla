"use client";

import React, { useState, useEffect, Suspense } from "react";
import Image from "next/image";
import { useSearchParams } from "next/navigation";
import { getHqLoginLockStatusAction, hqLoginAction } from "@/app/hq/actions";
import { HqForgotPasswordModal } from "@/components/hq/modals/hq-forgot-password-modal";
import { formatCooldownTimer } from "@/lib/utils";
import { Loader2, AlertTriangle, Eye, EyeOff, ShieldAlert, Clock } from "lucide-react";

function HqLoginForm() {
  const searchParams = useSearchParams();
  const isEvicted = searchParams.get("evicted") === "1";
  const nextRaw = searchParams.get("next");
  const safeNext =
    nextRaw && nextRaw.startsWith("/") && !nextRaw.startsWith("//")
      ? nextRaw
      : null;

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [showForgotModal, setShowForgotModal] = useState(false);
  const [loading, setLoading] = useState(false);
  const [lockCooldown, setLockCooldown] = useState(0);
  const isSubmittingRef = React.useRef(false);
  const isLockedOut = lockCooldown > 0;

  useEffect(() => {
    let cancelled = false;
    getHqLoginLockStatusAction()
      .then((res) => {
        if (!cancelled && res.locked && res.retryAfterSeconds > 0) {
          setLockCooldown(res.retryAfterSeconds);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (lockCooldown <= 0) return;
    const timer = setTimeout(() => {
      setLockCooldown((prev) => {
        if (prev <= 1) {
          setError(null);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearTimeout(timer);
  }, [lockCooldown]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingRef.current || lockCooldown > 0) return;
    isSubmittingRef.current = true;
    setLoading(true);
    setError(null);

    try {
      const res = await hqLoginAction(email, password);
      if (res.success) {
        // Hard replace ensures a single clean document load with the new HQ cookie and avoids router.replace/refresh race
        const target = res.mustChangePassword
          ? "/settings?tab=security&firstLogin=1"
          : safeNext || "/";
        window.location.replace(target);
      } else {
        if (res.retryAfterSeconds && res.retryAfterSeconds > 0) {
          setLockCooldown(res.retryAfterSeconds);
        }
        setError(res.error ?? "Login failed.");
        isSubmittingRef.current = false;
        setLoading(false);
      }
    } catch {
      setError("Network error. Please try again.");
      isSubmittingRef.current = false;
      setLoading(false);
    }
  };

  return (
    <div className="w-full max-w-[360px]">
      {/* Logo */}
      <div className="flex flex-col items-center mb-8">
        <div className="h-16 w-16 rounded-[14px] bg-white shadow-sm border border-galla-line flex items-center justify-center mb-4 overflow-hidden p-1">
          <Image
            src="/logo.png"
            alt="Galla"
            width={56}
            height={56}
            className="object-contain w-full h-full"
          />
        </div>
        <h1 className="text-[22px] font-bold text-galla-ink tracking-tight">Galla HQ</h1>
        <p className="text-[13px] text-galla-ink-soft mt-1">Restricted Admin Portal</p>
      </div>

      {/* Evicted Banner */}
      {isEvicted && !error && (
        <div className="mb-4 flex items-start gap-2.5 p-3 rounded-[6px] bg-amber-50 border border-amber-200 text-[12.5px] text-amber-900 leading-snug">
          <ShieldAlert className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
          <span>
            <strong>Session Displaced:</strong> Your admin profile was logged into from another device. Sign in to resume here.
          </span>
        </div>
      )}

      {/* Card */}
      <div className="bg-white border border-galla-line rounded-[10px] p-6 shadow-sm">
        {infoMessage && !error && (
          <div className="mb-4 flex items-start gap-2.5 p-3 rounded-[6px] bg-emerald-50 border border-emerald-200 text-[12.5px] text-emerald-900 leading-snug">
            <span>{infoMessage}</span>
          </div>
        )}
        {error && (
          <div className="mb-5 flex items-start gap-2.5 p-3 rounded-[6px] bg-red-50 border border-red-200 text-[13px] text-red-800">
            <AlertTriangle className="h-4 w-4 text-red-500 shrink-0 mt-0.5" />
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-[12px] font-semibold text-galla-ink-soft uppercase tracking-wide mb-1.5">
              Admin Email
            </label>
            <input
              type="email"
              autoComplete="email"
              required
              disabled={loading || isLockedOut}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full bg-galla-paper border border-galla-line rounded-[6px] px-3.5 py-2.5 text-[14px] text-galla-ink placeholder:text-galla-ink-soft/50 focus:outline-none focus:border-galla-teal focus:ring-2 focus:ring-galla-teal/10 transition-all disabled:opacity-60 disabled:cursor-not-allowed"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="block text-[12px] font-semibold text-galla-ink-soft uppercase tracking-wide">
                Password
              </label>
              <button
                type="button"
                onClick={() => setShowForgotModal(true)}
                className="text-[11.5px] font-semibold text-galla-teal hover:underline cursor-pointer"
              >
                Forgot password?
              </button>
            </div>
            <div className="relative">
              <input
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                required
                disabled={loading || isLockedOut}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full bg-galla-paper border border-galla-line rounded-[6px] pl-3.5 pr-10 py-2.5 text-[14px] text-galla-ink placeholder:text-galla-ink-soft/50 focus:outline-none focus:border-galla-teal focus:ring-2 focus:ring-galla-teal/10 transition-all disabled:opacity-60 disabled:cursor-not-allowed"
              />
              <button
                type="button"
                tabIndex={-1}
                disabled={loading || isLockedOut}
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-galla-ink-soft hover:text-galla-ink transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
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
              <span>Admin login locked. Retry in {formatCooldownTimer(lockCooldown)}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={loading || isLockedOut || !email || !password}
            className="w-full flex items-center justify-center gap-2 bg-galla-ink hover:bg-galla-ink/90 text-white text-[14px] font-semibold px-4 py-2.5 rounded-[6px] transition-all disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer mt-1"
          >
            {loading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : isLockedOut ? (
              <>
                <Clock className="h-4 w-4" />
                <span>Locked ({formatCooldownTimer(lockCooldown)})</span>
              </>
            ) : (
              "Sign In"
            )}
          </button>
        </form>
      </div>

      <p className="text-center text-[11px] text-galla-ink-soft/60 mt-6">
        Galla HQ · FourierTech Internal
      </p>

      <HqForgotPasswordModal
        isOpen={showForgotModal}
        initialEmail={email}
        onClose={() => setShowForgotModal(false)}
        onSuccess={(msg) => setInfoMessage(msg)}
      />
    </div>
  );
}

export default function HqLoginPage() {
  return (
    <div className="min-h-screen bg-galla-paper flex items-center justify-center p-4 font-sans">
      <Suspense fallback={null}>
        <HqLoginForm />
      </Suspense>
    </div>
  );
}
