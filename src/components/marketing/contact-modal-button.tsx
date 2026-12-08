"use client";

import React, { useEffect, useId, useState } from "react";
import Link from "next/link";
import { createPortal } from "react-dom";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Loader2,
  Mail,
  Send,
  X,
} from "lucide-react";

const CONTACT_EMAIL = "galla.contact@fouriertech.in";

interface ContactModalButtonProps {
  subject: string;
  className: string;
  children: React.ReactNode;
}

export function ContactModalButton({
  subject,
  className,
  children,
}: ContactModalButtonProps) {
  const fieldId = useId();
  const [isOpen, setIsOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  const [name, setName] = useState("");
  const [salonName, setSalonName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [notes, setNotes] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isSuccess, setIsSuccess] = useState(false);

  const handleClose = () => {
    setIsOpen(false);
    setErrorMsg(null);
    if (isSuccess) {
      setIsSuccess(false);
      setName("");
      setSalonName("");
      setPhone("");
      setEmail("");
      setNotes("");
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setIsOpen(false);
        setErrorMsg(null);
        if (isSuccess) {
          setIsSuccess(false);
          setName("");
          setSalonName("");
          setPhone("");
          setEmail("");
          setNotes("");
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, isSuccess]);

  const encodedSubject = encodeURIComponent(subject);
  const gmailUrl = `https://mail.google.com/mail/?view=cm&fs=1&to=${CONTACT_EMAIL}&su=${encodedSubject}`;

  const handleOpen = () => {
    setErrorMsg(null);
    setIsOpen(true);
  };

  const handleCopy = async () => {
    let didCopy = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(CONTACT_EMAIL);
        didCopy = true;
      }
    } catch {
      didCopy = false;
    }

    if (!didCopy && typeof document !== "undefined") {
      try {
        const textarea = document.createElement("textarea");
        textarea.value = CONTACT_EMAIL;
        textarea.setAttribute("readonly", "");
        textarea.style.position = "fixed";
        textarea.style.opacity = "0";
        document.body.appendChild(textarea);
        textarea.select();
        didCopy = document.execCommand("copy");
        document.body.removeChild(textarea);
      } catch {
        didCopy = false;
      }
    }

    if (didCopy) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setErrorMsg(null);
    setIsSubmitting(true);

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 12000);

    try {
      const res = await fetch("/api/demo-request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          name: name.trim(),
          salonName: salonName.trim(),
          phone: phone.trim(),
          email: email.trim() || undefined,
          notes: notes.trim() || undefined,
          source: subject,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        setErrorMsg(data?.error || "Could not submit your request. Please try again.");
        return;
      }
      setIsSuccess(true);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        setErrorMsg("Request timed out. Please try again or email us directly below.");
      } else {
        setErrorMsg("Network error. Please try again or email us directly below.");
      }
    } finally {
      clearTimeout(timeoutId);
      setIsSubmitting(false);
    }
  };

  const modalMarkup = isOpen ? (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 backdrop-blur-xs p-3 sm:p-4"
      onClick={handleClose}
      role="dialog"
      aria-modal="true"
      aria-label="Book a Demo with FourierTech"
    >
          <div
            className="w-full max-w-md max-h-[90dvh] overflow-y-auto bg-galla-surface border border-galla-line rounded-[14px] p-4 sm:p-6 shadow-2xl space-y-4 sm:space-y-5 text-left"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="h-10 w-10 rounded-[8px] bg-galla-teal-soft border border-galla-teal/20 text-galla-teal flex items-center justify-center shrink-0">
                  <Mail className="h-5 w-5" />
                </span>
                <div>
                  <h3 className="text-[16px] font-bold text-galla-ink leading-tight">
                    Book a Live Demo
                  </h3>
                  <p className="text-[12px] text-galla-ink-soft mt-0.5">
                    Share your details and our team will reach out shortly
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleClose}
                aria-label="Close demo request modal"
                className="h-8 w-8 rounded-[6px] bg-galla-paper border border-galla-line hover:bg-galla-line/40 flex items-center justify-center text-galla-ink cursor-pointer shrink-0"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {isSuccess ? (
              <div className="rounded-[10px] border border-galla-sage/25 bg-galla-sage-soft/60 p-5 text-center space-y-3">
                <CheckCircle2 className="h-9 w-9 text-galla-sage mx-auto" />
                <div className="space-y-1">
                  <div className="text-[16px] font-bold text-galla-ink">
                    Demo request received
                  </div>
                  <p className="text-[14px] text-galla-ink-soft">
                    Thank you, {name}. Our FourierTech team will contact you on WhatsApp or email to schedule your walkthrough.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleClose}
                  className="mt-2 inline-flex items-center justify-center bg-galla-ink hover:bg-galla-teal text-white text-[14px] font-semibold px-5 py-2 rounded-[6px] transition-colors cursor-pointer"
                >
                  Done
                </button>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-3.5">
                {errorMsg && (
                  <div className="p-3 rounded-[8px] bg-galla-brick-soft border border-galla-brick/25 text-galla-brick text-[12px] font-medium flex items-start gap-2">
                    <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                    <span>{errorMsg}</span>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label
                      htmlFor={`${fieldId}-name`}
                      className="block text-[12px] font-semibold text-galla-ink"
                    >
                      Your Name *
                    </label>
                    <input
                      id={`${fieldId}-name`}
                      type="text"
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="e.g. Riya Patel"
                      className="w-full px-3 py-2 rounded-[6px] bg-galla-paper/50 border border-galla-line text-[14px] text-galla-ink placeholder:text-galla-ink-soft/60 outline-none focus:border-galla-teal focus:ring-1 focus:ring-galla-teal"
                    />
                  </div>
                  <div className="space-y-1">
                    <label
                      htmlFor={`${fieldId}-salon`}
                      className="block text-[12px] font-semibold text-galla-ink"
                    >
                      Salon / Parlour Name *
                    </label>
                    <input
                      id={`${fieldId}-salon`}
                      type="text"
                      required
                      value={salonName}
                      onChange={(e) => setSalonName(e.target.value)}
                      placeholder="e.g. Aura Studio"
                      className="w-full px-3 py-2 rounded-[6px] bg-galla-paper/50 border border-galla-line text-[14px] text-galla-ink placeholder:text-galla-ink-soft/60 outline-none focus:border-galla-teal focus:ring-1 focus:ring-galla-teal"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label
                      htmlFor={`${fieldId}-phone`}
                      className="block text-[12px] font-semibold text-galla-ink"
                    >
                      Phone / WhatsApp *
                    </label>
                    <input
                      id={`${fieldId}-phone`}
                      type="tel"
                      required
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+91 98765 43210"
                      className="w-full px-3 py-2 rounded-[6px] bg-galla-paper/50 border border-galla-line text-[14px] text-galla-ink placeholder:text-galla-ink-soft/60 outline-none focus:border-galla-teal focus:ring-1 focus:ring-galla-teal"
                    />
                  </div>
                  <div className="space-y-1">
                    <label
                      htmlFor={`${fieldId}-email`}
                      className="block text-[12px] font-semibold text-galla-ink"
                    >
                      Email Address <span className="text-galla-ink-soft font-normal">(optional)</span>
                    </label>
                    <input
                      id={`${fieldId}-email`}
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@salon.com"
                      className="w-full px-3 py-2 rounded-[6px] bg-galla-paper/50 border border-galla-line text-[14px] text-galla-ink placeholder:text-galla-ink-soft/60 outline-none focus:border-galla-teal focus:ring-1 focus:ring-galla-teal"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor={`${fieldId}-notes`}
                    className="block text-[12px] font-semibold text-galla-ink"
                  >
                    Preferred Time or Notes (Optional)
                  </label>
                  <textarea
                    id={`${fieldId}-notes`}
                    rows={2}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Preferred callback time, number of staff, or questions..."
                    className="w-full px-3 py-2 rounded-[6px] bg-galla-paper/50 border border-galla-line text-[14px] text-galla-ink placeholder:text-galla-ink-soft/60 outline-none focus:border-galla-teal focus:ring-1 focus:ring-galla-teal resize-none"
                  />
                </div>

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full inline-flex items-center justify-center gap-2 bg-galla-teal hover:opacity-95 text-white text-[14px] font-semibold px-4 py-2.5 rounded-[6px] shadow-xs transition-all cursor-pointer disabled:opacity-60"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>Sending Request...</span>
                    </>
                  ) : (
                    <>
                      <Send className="h-4 w-4" />
                      <span>Submit Demo Request</span>
                    </>
                  )}
                </button>

                <p className="text-[11px] text-galla-ink-soft text-center leading-snug">
                  By submitting, you agree to our{" "}
                  <Link href="/privacy" className="text-galla-teal hover:underline">
                    Privacy Policy
                  </Link>{" "}
                  and{" "}
                  <Link href="/terms" className="text-galla-teal hover:underline">
                    Terms of Service
                  </Link>
                  .
                </p>
              </form>
            )}

            {/* Direct Email Fallback */}
            <div className="pt-3 border-t border-galla-line/80 flex items-center justify-between gap-2 text-[12px]">
              <span className="text-galla-ink-soft truncate">{CONTACT_EMAIL}</span>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={handleCopy}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-[5px] bg-galla-paper border border-galla-line hover:border-galla-teal/40 font-semibold text-galla-ink cursor-pointer"
                >
                  {copied ? (
                    <>
                      <Check className="h-3 w-3 text-galla-sage" />
                      <span className="text-galla-sage">Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3 text-galla-teal" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
                <a
                  href={gmailUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-[5px] bg-galla-paper border border-galla-line hover:border-galla-teal/40 font-semibold text-galla-ink"
                >
                  <span>Gmail</span>
                  <ExternalLink className="h-3 w-3 text-galla-teal" />
                </a>
              </div>
            </div>
          </div>
        </div>
  ) : null;

  return (
    <>
      <button
        type="button"
        onClick={handleOpen}
        className={`${className} cursor-pointer`}
      >
        {children}
      </button>

      {typeof document !== "undefined" && modalMarkup
        ? createPortal(modalMarkup, document.body)
        : null}
    </>
  );
}
