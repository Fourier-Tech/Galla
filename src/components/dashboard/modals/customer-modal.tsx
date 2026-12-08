"use client";

import React, { useState, useEffect } from "react";
import { X, User, AlertCircle, Loader2, Star } from "lucide-react";
import { DashboardCustomer } from "@/types/dashboard";
import {
  createCustomerAction,
  updateCustomerAction,
} from "@/app/dashboard/actions";
import {
  formatPhoneNumber,
  formatPhoneInput,
  formatCustomerName,
} from "@/lib/utils";
import { useUiLayer } from "@/lib/ui/layer-stack";

interface CustomerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSaveCustomer: (customer: DashboardCustomer) => void;
  customerToEdit?: DashboardCustomer | null;
}

export function CustomerModal({
  isOpen,
  onClose,
  onSaveCustomer,
  customerToEdit,
}: CustomerModalProps) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [gender, setGender] = useState<"female" | "male" | "other" | "">("");
  const [address, setAddress] = useState("");
  const [notes, setNotes] = useState("");
  const [isFavorite, setIsFavorite] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const isSubmittingRef = React.useRef(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Sync state when modal opens or customerToEdit changes
  useEffect(() => {
    if (customerToEdit) {
      setName(customerToEdit.name || "");
      setPhone(customerToEdit.phone || "");
      setEmail(customerToEdit.email || "");
      setGender(customerToEdit.gender || "");
      setAddress(customerToEdit.address || "");
      setNotes(customerToEdit.notes || "");
      setIsFavorite(Boolean(customerToEdit.isFavorite));
    } else {
      setName("");
      setPhone("");
      setEmail("");
      setGender("");
      setAddress("");
      setNotes("");
      setIsFavorite(false);
    }
    setErrorMsg(null);
  }, [customerToEdit, isOpen]);

  // Close on Escape / mobile Back press
  useUiLayer(isOpen, onClose, { disabled: isSubmitting });

  // Lock scroll
  useEffect(() => {
    if (!isOpen) return;
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = originalOverflow;
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const isEditMode = Boolean(customerToEdit);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const trimmedName = formatCustomerName(name);
    if (!trimmedName) {
      setErrorMsg("Customer name is required.");
      return;
    }

    const digitsOnly = phone.replace(/\D/g, "");
    if (digitsOnly.length < 10) {
      setErrorMsg("A valid 10-digit contact phone number is required.");
      return;
    }

    if (isSubmittingRef.current) return; isSubmittingRef.current = true; setIsSubmitting(true);
    try {
      const payload = {
        name: trimmedName,
        phone: formatPhoneNumber(phone),
        email: email.trim() || undefined,
        gender: gender ? gender : undefined,
        address: address.trim() || undefined,
        notes: notes.trim() || undefined,
        isFavorite,
      };
      const res = customerToEdit
        ? await updateCustomerAction({
            id: customerToEdit.id,
            originalPhone: customerToEdit.phone,
            ...payload,
          })
        : await createCustomerAction(payload);

      if (res.success && res.customer) {
        onSaveCustomer(res.customer);
        onClose();
      } else {
        setErrorMsg(
          res.error ||
            (customerToEdit
              ? "Failed to update customer profile."
              : "Failed to add customer profile.")
        );
      }
    } catch {
      setErrorMsg("A network error occurred. Please try again.");
    } finally {
      isSubmittingRef.current = false; setIsSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-[2px] overscroll-contain"
    >
      <div className="w-full max-w-[460px] max-h-[90dvh] flex flex-col bg-galla-surface border border-galla-line rounded-[8px] shadow-xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-galla-line bg-galla-paper/30 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-[6px] bg-galla-teal/10 text-galla-teal border border-galla-teal/20">
              <User className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-[15px] font-bold text-galla-ink">
                {isEditMode ? "Edit Client Details" : "Add New Client"}
              </h3>
              <p className="font-sans text-[12px] text-galla-ink-soft">
                {isEditMode
                  ? "Update name, contact info, gender & internal client preferences"
                  : "Enter client contact info, gender & internal preferences"}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="h-9 w-9 rounded-[6px] bg-galla-surface border border-galla-line hover:bg-galla-paper flex items-center justify-center text-galla-ink shadow-2xs transition-all cursor-pointer shrink-0 disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Form Body */}
        <form onSubmit={handleSubmit} className="flex-1 min-h-0 overflow-y-auto p-5 space-y-4">
          {errorMsg && (
            <div className="flex items-start gap-2 p-3 rounded-[5px] bg-red-50 border border-red-200 text-red-800 text-[12.5px] font-sans">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-red-600" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Customer Name */}
          <div>
            <label className="block text-[12px] font-medium text-galla-ink mb-1.5">
              Full Name <span className="text-red-500">*</span>
            </label>
            <input
              type="text"
              autoFocus
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              onBlur={() => {
                if (name.trim()) setName(formatCustomerName(name));
              }}
              placeholder="e.g. Priya Sharma"
              className="w-full px-3 py-2 rounded-[5px] bg-galla-surface border border-galla-line text-[13.5px] font-sans text-galla-ink focus:border-galla-teal focus:ring-1 focus:ring-galla-teal outline-none"
            />
          </div>

          {/* Phone Number */}
          <div>
            <label className="block text-[12px] font-medium text-galla-ink mb-1.5">
              Mobile Number <span className="text-red-500">*</span>
            </label>
            <input
              type="tel"
              autoComplete="off"
              maxLength={15}
              required
              value={phone}
              onChange={(e) => setPhone(formatPhoneInput(e.target.value))}
              onBlur={() => {
                if (phone.trim()) {
                  setPhone(formatPhoneInput(phone));
                }
              }}
              placeholder="+91 98765 43210"
              className="w-full px-3 py-2 rounded-[5px] bg-galla-surface border border-galla-line text-[13.5px] font-sans tabular-nums text-galla-ink focus:border-galla-teal focus:ring-1 focus:ring-galla-teal outline-none"
            />
          </div>

          {/* Email Address & Gender Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[12px] font-medium text-galla-ink mb-1.5">
                Email Address <span className="text-galla-ink-soft text-[11px] font-normal">(Optional)</span>
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="client@example.com"
                className="w-full px-3 py-2 rounded-[5px] bg-galla-surface border border-galla-line text-[13px] font-sans text-galla-ink focus:border-galla-teal focus:ring-1 focus:ring-galla-teal outline-none"
              />
            </div>

            <div>
              <label className="block text-[12px] font-medium text-galla-ink mb-1.5">
                Gender <span className="text-galla-ink-soft text-[11px] font-normal">(Optional)</span>
              </label>
              <select
                value={gender}
                onChange={(e) => setGender(e.target.value as any)}
                className="w-full px-3 py-2 rounded-[5px] bg-galla-surface border border-galla-line text-[13px] font-sans text-galla-ink focus:border-galla-teal focus:ring-1 focus:ring-galla-teal outline-none cursor-pointer"
              >
                <option value="">Not Specified</option>
                <option value="female">Female</option>
                <option value="male">Male</option>
                <option value="other">Other</option>
              </select>
            </div>
          </div>

          {/* Address */}
          <div>
            <label className="block text-[12px] font-medium text-galla-ink mb-1.5">
              Address <span className="text-galla-ink-soft text-[11px] font-normal">(Optional)</span>
            </label>
            <input
              type="text"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="e.g. 102, Shivalik Heights, Surat"
              className="w-full px-3 py-2 rounded-[5px] bg-galla-surface border border-galla-line text-[13px] font-sans text-galla-ink focus:border-galla-teal focus:ring-1 focus:ring-galla-teal outline-none"
            />
          </div>

          {/* Internal Notes */}
          <div>
            <label className="block text-[12px] font-medium text-galla-ink mb-1.5">
              Client Preferences &amp; Notes <span className="text-galla-ink-soft text-[11px] font-normal">(Optional)</span>
            </label>
            <textarea
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Sensitive scalp, prefers herbal oil, allergic to ammonia"
              className="w-full px-3 py-2 rounded-[5px] bg-galla-surface border border-galla-line text-[13px] font-sans text-galla-ink focus:border-galla-teal focus:ring-1 focus:ring-galla-teal outline-none resize-none"
            />
          </div>

          {/* Favourite Group Toggle */}
          <label className="flex items-center justify-between gap-3 rounded-[6px] border border-galla-line bg-galla-paper/50 px-3 py-2.5 cursor-pointer hover:bg-galla-paper transition-colors">
            <span className="flex items-center gap-2 text-[13px] font-medium text-galla-ink">
              <Star
                className={`h-4 w-4 ${
                  isFavorite ? "fill-amber-400 text-amber-500" : "text-galla-ink-soft"
                }`}
              />
              <span>Add to Favourites</span>
            </span>
            <input
              type="checkbox"
              checked={isFavorite}
              onChange={(e) => setIsFavorite(e.target.checked)}
              className="h-4 w-4 rounded accent-galla-teal cursor-pointer"
            />
          </label>

          {/* Footer Actions */}
          <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-galla-line">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="px-4 py-2 rounded-[5px] border border-galla-line font-sans text-[13px] font-medium text-galla-ink hover:bg-galla-paper transition-colors cursor-pointer disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-[5px] bg-galla-teal hover:opacity-95 text-white font-sans text-[13px] font-medium shadow-sm transition-all cursor-pointer disabled:opacity-50"
            >
              {isSubmitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>
                {isSubmitting
                  ? "Saving..."
                  : isEditMode
                    ? "Save Changes"
                    : "Add Client"}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
