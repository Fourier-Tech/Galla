"use client";

import React, { useState, useEffect } from "react";
import {
  X,
  ArrowLeft,
  Mail,
  KeyRound,
  Lock,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  RefreshCw,
  Clock,
} from "lucide-react";
import {
  getMaskedShopEmailHintAction,
  requestMainPasswordResetOtpAction,
  verifyMainPasswordResetOtpAction,
  completeMainPasswordResetAction,
  lockRoleSessionAction,
} from "@/app/actions/auth-actions";
import { formatCooldownTimer } from "@/lib/utils";

interface ResetMainPasswordModalProps {
  isOpen: boolean;
  onClose: () => void;
  mode: "login" | "manage";
  /** Optional typed email from LoginForm; shown masked as a hint without exposing plaintext. */
  loginEmailHint?: string;
  onResetSuccess?: (email: string) => void;
}

function maskEmailClient(email: string): string {
  const clean = email.trim().toLowerCase();
  const [local, domain] = clean.split("@");
  if (!domain || !local) return "";
  const visible = local.length > 2 ? `${local.slice(0, 2)}****` : `${local[0] || "*"}****`;
  return `${visible}@${domain}`;
}

export function ResetMainPasswordModal({
  isOpen,
  onClose,
  mode,
  loginEmailHint,
  onResetSuccess,
}: ResetMainPasswordModalProps) {
  const [step, setStep] = useState<"email" | "otp" | "reset">("email");
  const [email, setEmail] = useState("");
  const [maskedHint, setMaskedHint] = useState<string>("");
  const [resetToken, setResetToken] = useState("");
  const [verifiedResetToken, setVerifiedResetToken] = useState("");
  const [confirmedMaskedEmail, setConfirmedMaskedEmail] = useState("");

  const [otp, setOtp] = useState("");
  const [resendCooldown, setResendCooldown] = useState(0);
  const [resendLoading, setResendLoading] = useState(false);
  const [lockCooldown, setLockCooldown] = useState(0);

  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [newOwnerPin, setNewOwnerPin] = useState("");
  const [newStaffPin, setNewStaffPin] = useState("");
  const [showOwnerPin, setShowOwnerPin] = useState(false);
  const [showStaffPin, setShowStaffPin] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const isSubmittingRef = React.useRef(false);

  // Reset state whenever modal opens
  useEffect(() => {
    if (!isOpen) return;

    setStep("email");
    setEmail("");
    setMaskedHint(
      mode === "login" && loginEmailHint && loginEmailHint.includes("@")
        ? maskEmailClient(loginEmailHint)
        : "",
    );
    setResetToken("");
    setVerifiedResetToken("");
    setConfirmedMaskedEmail("");
    setOtp("");
    setResendCooldown(0);
    setResendLoading(false);
    setLockCooldown(0);
    setNewPassword("");
    setConfirmPassword("");
    setShowNewPassword(false);
    setShowConfirmPassword(false);
    setNewOwnerPin("");
    setNewStaffPin("");
    setShowOwnerPin(false);
    setShowStaffPin(false);
    setLoading(false);
    setError(null);
    setInfoMsg(null);
    setSuccessMsg(null);
    isSubmittingRef.current = false;

    if (mode === "manage") {
      let ignore = false;
      getMaskedShopEmailHintAction()
        .then((res) => {
          if (!ignore && res.success && res.maskedEmail) {
            setMaskedHint(res.maskedEmail);
          }
        })
        .catch(() => {});
      return () => {
        ignore = true;
      };
    }
  }, [isOpen, mode, loginEmailHint]);

  // Resend cooldown timer
  useEffect(() => {
    if (resendCooldown <= 0) return;
    const t = setTimeout(() => {
      setResendCooldown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearTimeout(t);
  }, [resendCooldown]);

  // Rate-limit lockout timer
  useEffect(() => {
    if (lockCooldown <= 0) return;
    const t = setTimeout(() => {
      setLockCooldown((prev) => {
        if (prev <= 1) {
          setError(null);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearTimeout(t);
  }, [lockCooldown]);

  // Escape key closes modal when not submitting
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !loading) {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, loading, onClose]);

  if (!isOpen) return null;

  const isLockedOut = lockCooldown > 0;

  const passwordsMismatch = Boolean(
    confirmPassword && newPassword !== confirmPassword,
  );
  const isSamePin = Boolean(newOwnerPin && newStaffPin && newOwnerPin === newStaffPin);

  const handleRequestOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingRef.current || lockCooldown > 0) return;

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes("@")) {
      setError("Please enter a valid email address linked with this shop.");
      return;
    }

    isSubmittingRef.current = true;
    setLoading(true);
    setError(null);
    setInfoMsg(null);

    try {
      const res = await requestMainPasswordResetOtpAction({
        email: cleanEmail,
        mode,
      });

      if (!res.success || !res.resetToken) {
        if (res.retryAfterSeconds && res.retryAfterSeconds > 0) {
          setLockCooldown(res.retryAfterSeconds);
        }
        setError(res.error || "Unable to verify email and send OTP.");
        return;
      }

      setResetToken(res.resetToken);
      setConfirmedMaskedEmail(res.maskedEmail || maskEmailClient(cleanEmail));
      setOtp("");
      setResendCooldown(30);
      if (res.provider === "mock") {
        setInfoMsg("Dev mode: Verification OTP logged to server console.");
      }
      setStep("otp");
    } catch {
      setError("Network error while sending OTP. Please try again.");
    } finally {
      isSubmittingRef.current = false;
      setLoading(false);
    }
  };

  const handleResendOtp = async () => {
    if (resendLoading || resendCooldown > 0 || loading || lockCooldown > 0) return;
    setResendLoading(true);
    setError(null);
    setInfoMsg(null);

    try {
      const res = await requestMainPasswordResetOtpAction({
        email: email.trim().toLowerCase(),
        mode,
      });

      if (!res.success || !res.resetToken) {
        if (res.retryAfterSeconds && res.retryAfterSeconds > 0) {
          setLockCooldown(res.retryAfterSeconds);
        }
        setError(res.error || "Failed to resend OTP.");
        return;
      }

      setResetToken(res.resetToken);
      setOtp("");
      setResendCooldown(30);
      setInfoMsg(
        res.provider === "mock"
          ? "Dev mode: New OTP logged to server console."
          : `A new 6-digit OTP was sent to ${res.maskedEmail || confirmedMaskedEmail}.`,
      );
    } catch {
      setError("Network error while resending OTP.");
    } finally {
      setResendLoading(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingRef.current || lockCooldown > 0) return;

    const cleanOtp = otp.replace(/\s+/g, "");
    if (!/^\d{6}$/.test(cleanOtp)) {
      setError("Please enter the 6-digit numeric OTP.");
      return;
    }

    isSubmittingRef.current = true;
    setLoading(true);
    setError(null);
    setInfoMsg(null);

    try {
      const res = await verifyMainPasswordResetOtpAction({
        resetToken,
        otp: cleanOtp,
      });

      if (!res.success || !res.verifiedResetToken) {
        if (res.retryAfterSeconds && res.retryAfterSeconds > 0) {
          setLockCooldown(res.retryAfterSeconds);
          setOtp("");
        }
        setError(res.error || "Invalid or expired OTP.");
        return;
      }

      setVerifiedResetToken(res.verifiedResetToken);
      setStep("reset");
    } catch {
      setError("Network error while verifying OTP.");
    } finally {
      isSubmittingRef.current = false;
      setLoading(false);
    }
  };

  const handleCompleteReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingRef.current) return;

    setError(null);

    if (!newPassword || newPassword.trim().length < 6) {
      setError("New main password must be at least 6 characters.");
      return;
    }
    if (newPassword.trim() !== confirmPassword.trim()) {
      setError("New password and confirm password do not match.");
      return;
    }
    if (newOwnerPin && newOwnerPin.length !== 6) {
      setError("New Owner PIN must be exactly 6 digits.");
      return;
    }
    if (newStaffPin && newStaffPin.length !== 6) {
      setError("New Staff PIN must be exactly 6 digits.");
      return;
    }
    if (isSamePin) {
      setError("Owner PIN and Staff PIN cannot be the same.");
      return;
    }

    isSubmittingRef.current = true;
    setLoading(true);

    try {
      const res = await completeMainPasswordResetAction({
        verifiedResetToken,
        newPassword: newPassword.trim(),
        confirmPassword: confirmPassword.trim(),
        newOwnerPin: newOwnerPin || undefined,
        newStaffPin: newStaffPin || undefined,
      });

      if (!res.success) {
        setError(res.error || "Failed to save new password.");
        return;
      }

      if (mode === "manage") {
        setSuccessMsg("Main password reset! Redirecting to sign in...");
        if (typeof window !== "undefined") {
          sessionStorage.removeItem("galla_role_session");
        }
        await lockRoleSessionAction().catch(() => {});
        setTimeout(() => {
          if (typeof window !== "undefined") {
            window.location.href = "/login?password_changed=1";
          }
        }, 1200);
        return;
      }

      setSuccessMsg("Main password reset successfully! You can sign in now.");
      setTimeout(() => {
        onResetSuccess?.(res.email || email.trim().toLowerCase());
        onClose();
      }, 1100);
    } catch {
      setError("Network error while saving new password.");
    } finally {
      isSubmittingRef.current = false;
      setLoading(false);
    }
  };

  const handleBack = () => {
    if (loading || resendLoading) return;
    setError(null);
    setInfoMsg(null);
    if (step === "otp") {
      setOtp("");
      setStep("email");
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 backdrop-blur-xs p-4 animate-in fade-in duration-150"
      onClick={() => {
        if (!loading) onClose();
      }}
    >
      <div
        className="w-full max-w-md max-h-[90dvh] overflow-y-auto bg-galla-surface border border-galla-line rounded-[8px] p-6 shadow-xl space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            {step === "otp" ? (
              <button
                type="button"
                onClick={handleBack}
                disabled={loading || resendLoading}
                className="h-9 w-9 rounded-[6px] bg-galla-paper border border-galla-line hover:bg-galla-teal/10 flex items-center justify-center text-galla-ink transition-colors cursor-pointer disabled:opacity-50"
                title="Back to email"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
            ) : (
              <div className="p-2 rounded-full bg-galla-paper border border-galla-line text-galla-teal">
                <KeyRound className="h-5 w-5" />
              </div>
            )}
            <div>
              <h3 className="font-bold text-[16px] text-galla-ink tracking-tight">
                {step === "email"
                  ? "Reset Main Account Password"
                  : step === "otp"
                    ? "Verify Email OTP"
                    : "Set New Main Password"}
              </h3>
              <p className="text-[12px] text-galla-ink-soft">
                {step === "email"
                  ? "Step 1 of 3 • Confirm main email linked with this shop"
                  : step === "otp"
                    ? "Step 2 of 3 • Enter the 6-digit code sent to your email"
                    : "Step 3 of 3 • Choose a new password & optional role PINs"}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={loading}
            className="h-9 w-9 rounded-[6px] bg-galla-surface border border-galla-line hover:bg-galla-paper flex items-center justify-center text-galla-ink shadow-2xs transition-all cursor-pointer shrink-0 disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Alerts */}
        {error && (
          <div
            role="alert"
            className="p-2.5 rounded-[5px] bg-red-50 border border-red-200 text-red-900 text-[12.5px] flex items-start gap-2"
          >
            <AlertTriangle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {isLockedOut && (
          <div className="p-2.5 rounded-[5px] bg-amber-50 border border-amber-200 text-amber-900 text-[12px] flex items-center justify-center gap-2 font-medium">
            <Clock className="h-3.5 w-3.5 text-amber-600 shrink-0" />
            <span>Verification temporarily locked. Retry in {formatCooldownTimer(lockCooldown)}</span>
          </div>
        )}

        {infoMsg && (
          <div className="p-2.5 rounded-[5px] bg-galla-teal-soft border border-galla-teal/20 text-galla-teal text-[12px]">
            {infoMsg}
          </div>
        )}

        {successMsg && (
          <div className="p-2.5 rounded-[5px] bg-emerald-50 border border-emerald-200 text-emerald-900 text-[12.5px] flex items-start gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
            <span>{successMsg}</span>
          </div>
        )}

        {/* Step 1: Enter Main Account Email */}
        {step === "email" && (
          <form onSubmit={handleRequestOtp} className="space-y-4 pt-1">
            {maskedHint && (
              <div className="p-3 rounded-[6px] bg-galla-paper border border-galla-line text-[12.5px] text-galla-ink flex items-center justify-between gap-2">
                <span className="text-galla-ink-soft">Shop Main Email Hint:</span>
                <span className="font-mono font-semibold text-galla-ink">
                  {maskedHint}
                </span>
              </div>
            )}

            <div>
              <label className="block text-[12.5px] font-medium text-galla-ink mb-1">
                Main Account Email <span className="text-red-500">*</span>
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-galla-ink-soft">
                  <Mail className="h-4 w-4" />
                </div>
                <input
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
                  placeholder={maskedHint ? `Confirm full email (${maskedHint})` : "Enter registered shop email"}
                  className="w-full bg-galla-paper/60 border border-galla-line rounded-[6px] pl-9 pr-3 py-2 text-[13.5px] text-galla-ink placeholder:text-galla-ink-soft/45 focus:outline-none focus:border-galla-teal focus:ring-1 focus:ring-galla-teal transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
                />
              </div>
              <p className="text-[11px] text-galla-ink-soft mt-1.5">
                Only someone who knows the registered main shop email can request the reset OTP.
              </p>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-galla-line">
              <button
                type="button"
                disabled={loading}
                onClick={onClose}
                className="px-3.5 py-1.5 rounded-[5px] border border-galla-line text-galla-ink text-[13px] font-medium hover:bg-galla-paper transition-colors cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={loading || isLockedOut || !email.trim()}
                className="px-4 py-1.5 rounded-[5px] bg-galla-teal hover:opacity-95 text-white text-[13px] font-medium shadow-sm transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center gap-2"
              >
                {loading ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Sending OTP...</span>
                  </>
                ) : isLockedOut ? (
                  <>
                    <Clock className="h-3.5 w-3.5" />
                    <span>Locked ({formatCooldownTimer(lockCooldown)})</span>
                  </>
                ) : (
                  <span>Send Verification OTP</span>
                )}
              </button>
            </div>
          </form>
        )}

        {/* Step 2: Verify 6-Digit Email OTP */}
        {step === "otp" && (
          <form onSubmit={handleVerifyOtp} className="space-y-4 pt-1">
            <div className="p-3 rounded-[6px] bg-galla-paper border border-galla-line text-[12.5px] text-galla-ink-soft">
              Enter the 6-digit verification code sent to{" "}
              <strong className="text-galla-ink font-semibold">
                {confirmedMaskedEmail}
              </strong>
              .
            </div>

            <div>
              <label className="block text-[12px] font-medium text-galla-ink mb-1">
                6-Digit Verification OTP <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                autoFocus
                required
                disabled={loading || isLockedOut}
                value={otp}
                onChange={(e) => {
                  setOtp(e.target.value.replace(/\D/g, "").slice(0, 6));
                  if (error) setError(null);
                }}
                placeholder="000000"
                className="w-full bg-galla-paper/60 border border-galla-line rounded-[6px] px-3 py-2.5 text-[20px] font-mono text-center font-bold tracking-[0.4em] text-galla-ink placeholder:text-galla-ink-soft/30 focus:outline-none focus:border-galla-teal focus:ring-1 focus:ring-galla-teal disabled:opacity-60 disabled:cursor-not-allowed"
              />
              <div className="flex items-center justify-between mt-2 text-[11.5px] text-galla-ink-soft">
                <span>Code expires in 15 minutes</span>
                <button
                  type="button"
                  onClick={handleResendOtp}
                  disabled={resendLoading || resendCooldown > 0 || loading || isLockedOut}
                  className="inline-flex items-center gap-1 font-semibold text-galla-teal hover:underline disabled:opacity-50 disabled:no-underline cursor-pointer disabled:cursor-not-allowed"
                >
                  <RefreshCw className={`h-3 w-3 ${resendLoading ? "animate-spin" : ""}`} />
                  <span>
                    {resendLoading
                      ? "Sending..."
                      : resendCooldown > 0
                        ? `Resend in ${resendCooldown}s`
                        : "Resend OTP"}
                  </span>
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 pt-2 border-t border-galla-line">
              <button
                type="button"
                onClick={handleBack}
                disabled={loading || resendLoading}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-[5px] border border-galla-line text-galla-ink text-[13px] font-medium hover:bg-galla-paper transition-colors cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Back</span>
              </button>
              <button
                type="submit"
                disabled={loading || isLockedOut || otp.length !== 6}
                className="px-4 py-1.5 rounded-[5px] bg-galla-teal hover:opacity-95 text-white text-[13px] font-medium shadow-sm transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center gap-2"
              >
                {loading ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Verifying...</span>
                  </>
                ) : isLockedOut ? (
                  <>
                    <Clock className="h-3.5 w-3.5" />
                    <span>Locked ({formatCooldownTimer(lockCooldown)})</span>
                  </>
                ) : (
                  <span>Verify OTP</span>
                )}
              </button>
            </div>
          </form>
        )}

        {/* Step 3: Set New Main Password + Confirm + Optional Role PINs */}
        {step === "reset" && (
          <form onSubmit={handleCompleteReset} className="space-y-3.5 pt-1">
            <div className="p-2.5 rounded-[5px] bg-emerald-50/70 border border-emerald-200 text-emerald-900 text-[12px] flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
              <span>
                Email verified ({confirmedMaskedEmail}). Set your new shop password below.
              </span>
            </div>

            {/* New Main Password */}
            <div>
              <label className="block text-[12.5px] font-medium text-galla-ink mb-1">
                New Main Password <span className="text-red-500">*</span>
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-galla-ink-soft">
                  <Lock className="h-4 w-4" />
                </div>
                <input
                  type={showNewPassword ? "text" : "password"}
                  autoComplete="new-password"
                  autoFocus
                  required
                  disabled={loading || Boolean(successMsg)}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Min 6 characters"
                  className="w-full bg-galla-paper/60 border border-galla-line rounded-[6px] pl-9 pr-9 py-2 text-[13.5px] text-galla-ink placeholder:text-galla-ink-soft/40 focus:outline-none focus:border-galla-teal focus:ring-1 focus:ring-galla-teal transition-colors"
                />
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={() => setShowNewPassword(!showNewPassword)}
                  className="absolute inset-y-0 right-0 pr-3 flex items-center text-galla-ink-soft hover:text-galla-ink cursor-pointer"
                >
                  {showNewPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {/* Confirm New Password */}
            <div>
              <label className="block text-[12.5px] font-medium text-galla-ink mb-1">
                Confirm New Password <span className="text-red-500">*</span>
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-galla-ink-soft">
                  <Lock className="h-4 w-4" />
                </div>
                <input
                  type={showConfirmPassword ? "text" : "password"}
                  autoComplete="new-password"
                  required
                  disabled={loading || Boolean(successMsg)}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter new password"
                  className={`w-full bg-galla-paper/60 border rounded-[6px] pl-9 pr-9 py-2 text-[13.5px] text-galla-ink placeholder:text-galla-ink-soft/40 focus:outline-none focus:ring-1 transition-colors ${
                    passwordsMismatch
                      ? "border-red-400 focus:border-red-500 focus:ring-red-400"
                      : "border-galla-line focus:border-galla-teal focus:ring-galla-teal"
                  }`}
                />
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                  className="absolute inset-y-0 right-0 pr-3 flex items-center text-galla-ink-soft hover:text-galla-ink cursor-pointer"
                >
                  {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              {passwordsMismatch && (
                <p className="text-[11px] text-red-600 mt-1">
                  Passwords do not match.
                </p>
              )}
            </div>

            {/* Optional Role PINs */}
            <div className="pt-2 border-t border-galla-line/60 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[12px] font-semibold text-galla-ink">
                  Reset Account PINs
                </span>
                <span className="text-[11px] text-galla-ink-soft">
                  Optional • leave blank to keep current PINs
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11.5px] font-medium text-galla-ink mb-1">
                    New Owner PIN
                  </label>
                  <div className="relative">
                    <input
                      type={showOwnerPin ? "text" : "password"}
                      inputMode="numeric"
                      autoComplete="off"
                      maxLength={6}
                      disabled={loading || Boolean(successMsg)}
                      value={newOwnerPin}
                      onChange={(e) => setNewOwnerPin(e.target.value.replace(/\D/g, ""))}
                      placeholder="6 digits"
                      className="w-full bg-galla-paper/60 border border-galla-line rounded-[6px] pl-3 pr-8 py-2 text-[13px] text-galla-ink placeholder:text-galla-ink-soft/40 focus:outline-none focus:border-galla-teal"
                    />
                    <button
                      type="button"
                      tabIndex={-1}
                      onClick={() => setShowOwnerPin(!showOwnerPin)}
                      className="absolute inset-y-0 right-0 pr-2.5 flex items-center text-galla-ink-soft hover:text-galla-ink cursor-pointer"
                    >
                      {showOwnerPin ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-[11.5px] font-medium text-galla-ink mb-1">
                    New Staff PIN
                  </label>
                  <div className="relative">
                    <input
                      type={showStaffPin ? "text" : "password"}
                      inputMode="numeric"
                      autoComplete="off"
                      maxLength={6}
                      disabled={loading || Boolean(successMsg)}
                      value={newStaffPin}
                      onChange={(e) => setNewStaffPin(e.target.value.replace(/\D/g, ""))}
                      placeholder="6 digits"
                      className="w-full bg-galla-paper/60 border border-galla-line rounded-[6px] pl-3 pr-8 py-2 text-[13px] text-galla-ink placeholder:text-galla-ink-soft/40 focus:outline-none focus:border-galla-teal"
                    />
                    <button
                      type="button"
                      tabIndex={-1}
                      onClick={() => setShowStaffPin(!showStaffPin)}
                      className="absolute inset-y-0 right-0 pr-2.5 flex items-center text-galla-ink-soft hover:text-galla-ink cursor-pointer"
                    >
                      {showStaffPin ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    </button>
                  </div>
                </div>
              </div>

              {isSamePin && (
                <div className="p-2 rounded-[5px] bg-red-50 border border-red-200 text-red-800 text-[11.5px] flex items-center gap-1.5">
                  <AlertTriangle className="h-3.5 w-3.5 text-red-600 shrink-0" />
                  <span>Owner PIN and Staff PIN cannot be identical.</span>
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-galla-line">
              <button
                type="button"
                disabled={loading || Boolean(successMsg)}
                onClick={onClose}
                className="px-3.5 py-1.5 rounded-[5px] border border-galla-line text-galla-ink text-[13px] font-medium hover:bg-galla-paper transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={
                  loading ||
                  Boolean(successMsg) ||
                  newPassword.trim().length < 6 ||
                  newPassword.trim() !== confirmPassword.trim() ||
                  (Boolean(newOwnerPin) && newOwnerPin.length !== 6) ||
                  (Boolean(newStaffPin) && newStaffPin.length !== 6) ||
                  isSamePin
                }
                className="px-4 py-1.5 rounded-[5px] bg-galla-teal hover:opacity-95 text-white text-[13px] font-medium shadow-sm transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center gap-2"
              >
                {loading ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Saving...</span>
                  </>
                ) : (
                  <span>Reset Password &amp; Save</span>
                )}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

export default ResetMainPasswordModal;
