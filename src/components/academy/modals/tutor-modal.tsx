"use client";

import React, { useEffect, useState } from "react";
import { X, Loader2, UserCheck, AlertCircle } from "lucide-react";
import { useUiLayer } from "@/lib/ui/layer-stack";
import { saveAcademyTutorAction } from "@/app/academy/actions";
import { formatPhoneInput } from "@/lib/utils";
import type { AcademyRole, AcademyTutorRow } from "@/types/academy";

interface Props {
  isOpen: boolean;
  tutorToEdit: AcademyTutorRow | null;
  role: AcademyRole;
  onClose: () => void;
  onSaved: () => void;
}

export function TutorModal({
  isOpen,
  tutorToEdit,
  role,
  onClose,
  onSaved,
}: Props) {
  const isOwner = role === "owner" || role === "admin";
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [specialization, setSpecialization] = useState("Bridal & Hair");
  const [payType, setPayType] = useState<"salary" | "commission_pct" | "per_student">("salary");
  const [payRate, setPayRate] = useState("0");
  const [notes, setNotes] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useUiLayer(isOpen, onClose, { disabled: loading });

  useEffect(() => {
    if (!isOpen) return;
    if (tutorToEdit) {
      setName(tutorToEdit.name);
      setPhone(tutorToEdit.phone || "");
      setEmail(tutorToEdit.email || "");
      setSpecialization(tutorToEdit.specialization || "Beauty & Hair");
      setPayType(
        tutorToEdit.payType === "commission_pct" ||
          tutorToEdit.payType === "per_student"
          ? tutorToEdit.payType
          : "salary",
      );
      setPayRate(String(tutorToEdit.payRate ?? 0));
      setNotes(tutorToEdit.notes || "");
    } else {
      setName("");
      setPhone("");
      setEmail("");
      setSpecialization("Bridal & Hair");
      setPayType("salary");
      setPayRate("0");
      setNotes("");
    }
    setError(null);
  }, [isOpen, tutorToEdit]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    const res = await saveAcademyTutorAction({
      id: tutorToEdit?.id,
      name: name.trim(),
      phone: phone.trim(),
      email: email.trim(),
      specialization: specialization.trim(),
      payType: isOwner ? payType : "salary",
      payRate: isOwner ? Math.max(0, Number(payRate) || 0) : 0,
      notes: notes.trim(),
    });
    setLoading(false);
    if (res.success) {
      onSaved();
      onClose();
    } else {
      setError(res.error || "Unable to save tutor.");
    }
  };

  return (
    <div
      onClick={() => !loading && onClose()}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md max-h-[90dvh] flex flex-col rounded-[8px] border border-galla-line bg-galla-surface shadow-xl overflow-hidden"
      >
        <div className="flex items-center justify-between border-b border-galla-line px-5 py-4 bg-galla-paper/30">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-[5px] bg-galla-teal-soft text-galla-teal">
              <UserCheck className="h-4 w-4" />
            </div>
            <h3 className="text-[15px] font-bold text-galla-ink font-heading">
              {tutorToEdit ? "Edit Tutor" : "Add Academy Tutor"}
            </h3>
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={onClose}
            className="h-8 w-8 rounded-[5px] border border-galla-line flex items-center justify-center text-galla-ink hover:bg-galla-paper cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 overflow-y-auto">
          {error && (
            <div className="flex items-center gap-2 p-2.5 rounded-[5px] bg-red-50 border border-red-200 text-[12.5px] text-red-700">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wide text-galla-ink-soft mb-1">
              Tutor Name <span className="text-red-500">*</span>
            </label>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Riya Patel"
              className="w-full rounded-[5px] border border-galla-line bg-galla-paper px-3 py-2 text-[13.5px] text-galla-ink focus:border-galla-teal focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wide text-galla-ink-soft mb-1">
                Phone
              </label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(formatPhoneInput(e.target.value))}
                placeholder="+91 98765 43210"
                className="w-full rounded-[5px] border border-galla-line bg-galla-paper px-3 py-2 text-[13px] text-galla-ink focus:border-galla-teal focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wide text-galla-ink-soft mb-1">
                Specialization
              </label>
              <input
                value={specialization}
                onChange={(e) => setSpecialization(e.target.value)}
                placeholder="e.g. Bridal Makeup, Hair"
                className="w-full rounded-[5px] border border-galla-line bg-galla-paper px-3 py-2 text-[13px] text-galla-ink focus:border-galla-teal focus:outline-none"
              />
            </div>
          </div>

          {isOwner && (
            <div className="rounded-[6px] border border-galla-line bg-galla-paper/60 p-3.5 space-y-3">
              <div className="text-[11px] font-bold uppercase tracking-wide text-galla-teal">
                Payout Terms (Owner Only)
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-semibold text-galla-ink-soft mb-1">
                    Pay Model
                  </label>
                  <select
                    value={payType}
                    onChange={(e) => setPayType(e.target.value as any)}
                    className="w-full rounded-[5px] border border-galla-line bg-white px-2.5 py-2 text-[12.5px] text-galla-ink"
                  >
                    <option value="salary">Fixed Salary (₹)</option>
                    <option value="commission_pct">Fee Commission (%)</option>
                    <option value="per_student">Per Student (₹)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-galla-ink-soft mb-1">
                    {payType === "commission_pct" ? "Rate (%)" : "Rate (₹)"}
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    value={payRate}
                    onChange={(e) => setPayRate(e.target.value)}
                    className="w-full rounded-[5px] border border-galla-line bg-white px-2.5 py-2 font-mono text-[13px] text-galla-ink"
                  />
                </div>
              </div>
            </div>
          )}

          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wide text-galla-ink-soft mb-1">
              Notes
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Availability or certification notes..."
              className="w-full rounded-[5px] border border-galla-line bg-galla-paper p-2.5 text-[12.5px] text-galla-ink focus:border-galla-teal focus:outline-none"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-galla-line">
            <button
              type="button"
              disabled={loading}
              onClick={onClose}
              className="rounded-[5px] border border-galla-line px-4 py-2 text-[12.5px] font-medium text-galla-ink-soft hover:bg-galla-paper cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-[5px] bg-galla-teal px-4 py-2 text-[12.5px] font-semibold text-white hover:opacity-95 cursor-pointer disabled:opacity-60"
            >
              {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>{tutorToEdit ? "Save Changes" : "Add Tutor"}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
