"use client";

import React, { useState } from "react";
import { X, Lock, KeyRound, CheckCircle2, AlertTriangle, Loader2, Eye, EyeOff } from "lucide-react";
import { changeRolePinsAction } from "@/app/actions/auth-actions";
import { ResetMainPasswordModal } from "@/components/auth/reset-main-password-modal";
import { useUiLayer } from "@/lib/ui/layer-stack";

interface ChangePinModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function ChangePinModal({ isOpen, onClose }: ChangePinModalProps) {
  const [emailPassword, setEmailPassword] = useState("");
  const [newShopPassword, setNewShopPassword] = useState("");
  const [newOwnerPin, setNewOwnerPin] = useState("");
  const [newStaffPin, setNewStaffPin] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showNewShopPassword, setShowNewShopPassword] = useState(false);
  const [showOwnerPin, setShowOwnerPin] = useState(false);
  const [showStaffPin, setShowStaffPin] = useState(false);
  const [loading, setLoading] = useState(false);
  const isSubmittingRef = React.useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [isResetModalOpen, setIsResetModalOpen] = useState(false);

  useUiLayer(isOpen, onClose, { disabled: loading });

  if (!isOpen) return null;

  const isSamePin = Boolean(newOwnerPin && newStaffPin && newOwnerPin === newStaffPin);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);

    if (!emailPassword) {
      setError("Please enter the shop email password to verify your identity.");
      return;
    }

    if (!newOwnerPin && !newStaffPin && !newShopPassword) {
      setError("Please specify a new password or at least one new PIN to update.");
      return;
    }

    if (newShopPassword && newShopPassword.trim().length < 6) {
      setError("New master shop password must be at least 6 characters.");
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

    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setLoading(true);

    try {
      const res = await changeRolePinsAction({
        emailPassword,
        newShopPassword: newShopPassword.trim() || undefined,
        newOwnerPin: newOwnerPin || undefined,
        newStaffPin: newStaffPin || undefined,
      });

      if (!res.success) {
        setError(res.error || "Failed to update credentials.");
        isSubmittingRef.current = false;
        setLoading(false);
        return;
      }

      setSuccessMsg(res.message || "Credentials updated successfully.");
      setEmailPassword("");
      setNewShopPassword("");
      setNewOwnerPin("");
      setNewStaffPin("");

      if (res.passwordChanged) {
        // Log out immediately across all devices
        setTimeout(() => {
          if (typeof window !== "undefined") {
            sessionStorage.removeItem("galla_role_session");
            window.location.href = "/login?password_changed=1";
          }
        }, 1200);
        return;
      }

      setTimeout(() => {
        onClose();
        setSuccessMsg(null);
      }, 1500);
    } catch {
      setError("An unexpected error occurred while updating credentials.");
    } finally {
      isSubmittingRef.current = false;
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4 animate-in fade-in duration-150">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="change-pin-modal-title"
        className="w-full max-w-md max-h-[90dvh] overflow-y-auto bg-galla-surface border border-galla-line rounded-[8px] p-6 shadow-xl space-y-4"
      >
        {/* Header */}
        <div className="flex items-start justify-between">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-full bg-galla-paper border border-galla-line text-galla-teal">
              <KeyRound className="h-5 w-5" />
            </div>
            <div>
              <h3 id="change-pin-modal-title" className="font-bold text-[16px] text-galla-ink tracking-tight">
                Update Password &amp; Role PINs
              </h3>
              <p className="text-[12.5px] text-galla-ink-soft">
                Manage master shop password and counter access PINs
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="h-9 w-9 rounded-[6px] bg-galla-surface border border-galla-line hover:bg-galla-paper flex items-center justify-center text-galla-ink shadow-2xs transition-all cursor-pointer shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Feedback Messages */}
        {error && (
          <div
            role="alert"
            className="p-2.5 rounded-[5px] bg-red-50 border border-red-200 text-red-900 text-[12.5px] flex items-start gap-2"
          >
            <AlertTriangle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {successMsg && (
          <div className="p-2.5 rounded-[5px] bg-emerald-50 border border-emerald-200 text-emerald-900 text-[12.5px] flex items-start gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
            <span>{successMsg}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5 pt-1">
          {/* Email Password */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-[12.5px] font-medium text-galla-ink">
                Current Shop Password <span className="text-red-500">*</span>
              </label>
              <button
                type="button"
                disabled={loading}
                onClick={() => setIsResetModalOpen(true)}
                className="text-[11.5px] font-medium text-galla-teal hover:underline transition-colors cursor-pointer disabled:opacity-50"
              >
                Forgot / Reset via Email OTP?
              </button>
            </div>
            <div className="relative">
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-galla-ink-soft">
                <Lock className="h-4 w-4" />
              </div>
              <input
                type={showPassword ? "text" : "password"}
                required
                autoFocus
                disabled={loading}
                value={emailPassword}
                onChange={(e) => setEmailPassword(e.target.value)}
                placeholder="Enter current shop password"
                className="w-full bg-galla-paper/60 border border-galla-line rounded-[6px] pl-9 pr-9 py-2 text-[13.5px] text-galla-ink placeholder:text-galla-ink-soft/40 focus:outline-none focus:border-galla-teal focus:ring-1 focus:ring-galla-teal transition-colors"
              />
              <button
                type="button"
                tabIndex={-1}
                onClick={() => setShowPassword(!showPassword)}
                className="absolute inset-y-0 right-0 pr-3 flex items-center text-galla-ink-soft hover:text-galla-ink cursor-pointer"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            <p className="text-[11px] text-galla-ink-soft mt-1">
              Required to authorize changes
            </p>
          </div>

          {/* New Master Shop Password */}
          <div>
            <label className="block text-[12.5px] font-medium text-galla-ink mb-1">
              New Master Shop Password <span className="text-galla-ink-soft text-[11px]">(Optional)</span>
            </label>
            <div className="relative">
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-galla-ink-soft">
                <KeyRound className="h-4 w-4" />
              </div>
              <input
                type={showNewShopPassword ? "text" : "password"}
                disabled={loading}
                value={newShopPassword}
                onChange={(e) => setNewShopPassword(e.target.value)}
                placeholder="Leave blank to keep current password"
                className="w-full bg-galla-paper/60 border border-galla-line rounded-[6px] pl-9 pr-9 py-2 text-[13.5px] text-galla-ink placeholder:text-galla-ink-soft/40 focus:outline-none focus:border-galla-teal focus:ring-1 focus:ring-galla-teal transition-colors"
              />
              <button
                type="button"
                tabIndex={-1}
                onClick={() => setShowNewShopPassword(!showNewShopPassword)}
                className="absolute inset-y-0 right-0 pr-3 flex items-center text-galla-ink-soft hover:text-galla-ink cursor-pointer"
              >
                {showNewShopPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            <p className="text-[11px] text-galla-ink-soft mt-1">
              Min 6 characters. Updating password logs out all other active sessions.
            </p>
          </div>

          <div className="pt-2 border-t border-galla-line/60 grid grid-cols-2 gap-3">
            {/* New Owner PIN */}
            <div>
              <label className="block text-[12px] font-medium text-galla-ink mb-1">
                New Owner PIN
              </label>
              <div className="relative">
                <input
                  type={showOwnerPin ? "text" : "password"}
                  inputMode="numeric"
                  maxLength={6}
                  disabled={loading}
                  value={newOwnerPin}
                  onChange={(e) =>
                    setNewOwnerPin(e.target.value.replace(/\D/g, ""))
                  }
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

            {/* New Staff PIN */}
            <div>
              <label className="block text-[12px] font-medium text-galla-ink mb-1">
                New Staff PIN
              </label>
              <div className="relative">
                <input
                  type={showStaffPin ? "text" : "password"}
                  inputMode="numeric"
                  maxLength={6}
                  disabled={loading}
                  value={newStaffPin}
                  onChange={(e) =>
                    setNewStaffPin(e.target.value.replace(/\D/g, ""))
                  }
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

            {/* Inline Duplicate Warning */}
            {isSamePin && (
              <div className="col-span-2 p-2 rounded-[5px] bg-red-50 border border-red-200 text-red-800 text-[11.5px] flex items-center gap-1.5">
                <AlertTriangle className="h-3.5 w-3.5 text-red-600 shrink-0" />
                <span>Owner PIN and Staff PIN cannot be identical.</span>
              </div>
            )}
          </div>

          {/* Actions */}
          <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-galla-line">
            <button
              type="button"
              disabled={loading}
              onClick={onClose}
              className="px-3.5 py-1.5 rounded-[5px] border border-galla-line text-galla-ink font-sans text-[13px] font-medium hover:bg-galla-paper transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={
                loading ||
                !emailPassword ||
                (!newOwnerPin && !newStaffPin && !newShopPassword) ||
                (Boolean(newShopPassword) && newShopPassword.trim().length < 6) ||
                (Boolean(newOwnerPin) && newOwnerPin.length !== 6) ||
                (Boolean(newStaffPin) && newStaffPin.length !== 6) ||
                isSamePin
              }
              className="px-4 py-1.5 rounded-[5px] bg-galla-teal hover:opacity-95 text-white font-sans text-[13px] font-medium shadow-sm transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center gap-2"
            >
              {loading ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>Updating...</span>
                </>
              ) : (
                <span>Update Credentials</span>
              )}
            </button>
          </div>
        </form>
      </div>

      <ResetMainPasswordModal
        isOpen={isResetModalOpen}
        onClose={() => setIsResetModalOpen(false)}
        mode="manage"
      />
    </div>
  );
}

export default ChangePinModal;
