"use client";

import React, { useEffect, useState } from "react";
import { X, Mail, KeyRound, Lock, CheckCircle2, Loader2, ArrowLeft } from "lucide-react";
import {
  sendHqResetOtpAction,
  verifyHqResetOtpAction,
  completeHqResetPasswordAction,
} from "@/app/hq/actions";

interface Props {
  isOpen: boolean;
  initialEmail?: string;
  onClose: () => void;
  onSuccess?: (message: string) => void;
}

export function HqForgotPasswordModal({
  isOpen,
  initialEmail = "",
  onClose,
  onSuccess,
}: Props) {
  const [step, setStep] = useState<"email" | "otp" | "password">("email");
  const [email, setEmail] = useState(initialEmail);
  const [otp, setOtp] = useState("");
  const [verifiedResetToken, setVerifiedResetToken] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  const resetAndClose = () => {
    setStep("email");
    setOtp("");
    setVerifiedResetToken("");
    setNewPassword("");
    setConfirmPassword("");
    setError(null);
    setInfoMsg(null);
    onClose();
  };

  useEffect(() => {
    if (!isOpen) return;
    if (initialEmail) {
      setEmail(initialEmail);
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setStep("email");
        setOtp("");
        setVerifiedResetToken("");
        setNewPassword("");
        setConfirmPassword("");
        setError(null);
        setInfoMsg(null);
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, initialEmail, onClose]);

  if (!isOpen) return null;

  const handleSendOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMsg(null);
    setLoading(true);
    try {
      const res = await sendHqResetOtpAction(email.trim());
      if (res.success) {
        setInfoMsg(
          "If an active HQ admin account matches that email, a 6-digit verification code has been sent.",
        );
        setStep("otp");
      } else {
        setError(res.error || "Failed to send verification code.");
      }
    } catch {
      setError("Network error while requesting OTP.");
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await verifyHqResetOtpAction({
        email: email.trim(),
        otp: otp.trim(),
      });
      if (res.success && res.verifiedResetToken) {
        setVerifiedResetToken(res.verifiedResetToken);
        setInfoMsg(null);
        setStep("password");
      } else {
        setError(res.error || "Invalid or expired code.");
      }
    } catch {
      setError("Failed to verify code.");
    } finally {
      setLoading(false);
    }
  };

  const handleCompleteReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await completeHqResetPasswordAction({
        verifiedResetToken,
        newPassword,
        confirmPassword,
      });
      if (res.success) {
        onSuccess?.("HQ password reset successfully. Sign in with your new password.");
        resetAndClose();
      } else {
        setError(res.error || "Failed to update password.");
      }
    } catch {
      setError("Failed to update password.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-galla-ink/50 p-4 backdrop-blur-xs"
      onClick={resetAndClose}
    >
      <div
        className="w-full max-w-md rounded-[10px] bg-white p-6 shadow-xl border border-galla-line"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            {step !== "email" && (
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setInfoMsg(null);
                  setStep(step === "password" ? "otp" : "email");
                }}
                className="rounded-[6px] p-1 text-galla-ink-soft hover:bg-galla-paper hover:text-galla-ink cursor-pointer"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
            )}
            <h2 className="text-[17px] font-bold text-galla-ink">
              Reset HQ Password
            </h2>
          </div>
          <button
            type="button"
            onClick={resetAndClose}
            className="rounded-[6px] p-1 text-galla-ink-soft hover:bg-galla-paper hover:text-galla-ink"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {error && (
          <div className="mb-4 rounded-[6px] border border-red-200 bg-red-50 px-3.5 py-2.5 text-[12.5px] font-medium text-red-800">
            {error}
          </div>
        )}

        {infoMsg && (
          <div className="mb-4 rounded-[6px] border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-[12.5px] font-medium text-emerald-800">
            {infoMsg}
          </div>
        )}

        {step === "email" && (
          <form onSubmit={handleSendOtp} className="space-y-4">
            <p className="text-[12.5px] text-galla-ink-soft">
              Enter your registered HQ admin email address to receive a 6-digit verification OTP.
            </p>
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wide text-galla-ink-soft mb-1.5">
                Admin Email
              </label>
              <div className="relative">
                <Mail className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-galla-ink-soft" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="admin@fouriertech.in"
                  className="w-full rounded-[6px] border border-galla-line bg-galla-paper pl-9 pr-3 py-2 text-[14px] text-galla-ink focus:border-galla-teal focus:outline-none"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={loading}
              className="w-full flex items-center justify-center gap-2 rounded-[6px] bg-galla-teal py-2.5 text-[13px] font-semibold text-white hover:bg-galla-teal/90 disabled:opacity-60 cursor-pointer"
            >
              {loading && <Loader2 className="h-4 w-4 animate-spin" />}
              Send Reset OTP
            </button>
          </form>
        )}

        {step === "otp" && (
          <form onSubmit={handleVerifyOtp} className="space-y-4">
            <p className="text-[12.5px] text-galla-ink-soft">
              Enter the 6-digit OTP sent to <span className="font-semibold text-galla-ink">{email}</span>.
            </p>
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wide text-galla-ink-soft mb-1.5">
                6-Digit Verification Code
              </label>
              <div className="relative">
                <KeyRound className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-galla-ink-soft" />
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  required
                  value={otp}
                  onChange={(e) => setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))}
                  placeholder="123456"
                  className="w-full rounded-[6px] border border-galla-line bg-galla-paper pl-9 pr-3 py-2 text-[14px] font-mono tracking-[0.25em] text-galla-ink focus:border-galla-teal focus:outline-none"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={loading || otp.length !== 6}
              className="w-full flex items-center justify-center gap-2 rounded-[6px] bg-galla-teal py-2.5 text-[13px] font-semibold text-white hover:bg-galla-teal/90 disabled:opacity-60 cursor-pointer"
            >
              {loading && <Loader2 className="h-4 w-4 animate-spin" />}
              Verify OTP
            </button>
          </form>
        )}

        {step === "password" && (
          <form onSubmit={handleCompleteReset} className="space-y-4">
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wide text-galla-ink-soft mb-1.5">
                New Password (min 8 characters)
              </label>
              <div className="relative">
                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-galla-ink-soft" />
                <input
                  type="password"
                  required
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full rounded-[6px] border border-galla-line bg-galla-paper pl-9 pr-3 py-2 text-[14px] text-galla-ink focus:border-galla-teal focus:outline-none"
                />
              </div>
            </div>
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wide text-galla-ink-soft mb-1.5">
                Confirm New Password
              </label>
              <div className="relative">
                <CheckCircle2 className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-galla-ink-soft" />
                <input
                  type="password"
                  required
                  minLength={8}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full rounded-[6px] border border-galla-line bg-galla-paper pl-9 pr-3 py-2 text-[14px] text-galla-ink focus:border-galla-teal focus:outline-none"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={loading}
              className="w-full flex items-center justify-center gap-2 rounded-[6px] bg-galla-teal py-2.5 text-[13px] font-semibold text-white hover:bg-galla-teal/90 disabled:opacity-60 cursor-pointer"
            >
              {loading && <Loader2 className="h-4 w-4 animate-spin" />}
              Save New Password
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
