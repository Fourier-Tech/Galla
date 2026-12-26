"use client";

import React, { useState } from "react";
import {
  ChevronDown,
  GraduationCap,
  Lock,
  PackageCheck,
  ReceiptIndianRupee,
  Send,
  ShieldCheck,
  Sparkles,
  Unlock,
} from "lucide-react";

type ShowcaseTab = "counter" | "academy" | "inventory" | "telegram";

export function InteractiveCounterShowcase() {
  const [tab, setTab] = useState<ShowcaseTab>("counter");
  const [roleMode, setRoleMode] = useState<"owner" | "staff">("owner");
  const [sealedBoxes, setSealedBoxes] = useState(14);
  const [inUseUnits, setInUseUnits] = useState(3);

  const handleOpenSeal = () => {
    if (sealedBoxes <= 1) {
      setSealedBoxes(14);
      setInUseUnits(3);
      return;
    }
    setSealedBoxes((s) => s - 1);
    setInUseUnits((u) => u + 1);
  };

  return (
    <div className="relative bg-galla-surface border border-galla-line rounded-[14px] shadow-[0_20px_50px_-24px_rgba(30,18,23,0.16)] overflow-hidden">
      {/* Studio Top Bar */}
      <div className="px-4 sm:px-5 py-3.5 border-b border-galla-line bg-galla-paper/60 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <span
            className="h-3 w-3 rounded-full bg-[#FF5F56] ring-1 ring-black/10"
            aria-hidden="true"
          />
          <span
            className="h-3 w-3 rounded-full bg-[#FFBD2E] ring-1 ring-black/10"
            aria-hidden="true"
          />
          <span
            className="h-3 w-3 rounded-full bg-[#27C93F] ring-1 ring-black/10"
            aria-hidden="true"
          />
          <span className="ml-2 text-[12px] font-medium text-galla-ink-soft">
            Interactive Counter Preview
          </span>
        </div>

        {/* Live Tab Switcher */}
        <div className="inline-flex items-center p-1 rounded-[8px] bg-galla-surface border border-galla-line gap-1">
          {[
            { id: "counter" as const, label: "Counter", icon: ReceiptIndianRupee },
            { id: "academy" as const, label: "Academy", icon: GraduationCap },
            { id: "inventory" as const, label: "Stock", icon: PackageCheck },
            { id: "telegram" as const, label: "Telegram AI", icon: Send },
          ].map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[6px] text-[12px] font-semibold transition-all cursor-pointer ${
                  active
                    ? "bg-galla-teal text-white shadow-2xs"
                    : "text-galla-ink-soft hover:text-galla-ink"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Tab Body */}
      <div className="p-5 sm:p-6 min-h-[300px] flex flex-col justify-between">
        {tab === "counter" && (
          <div key="counter" className="galla-panel-enter space-y-4">
            {/* Role Privacy Live Toggle */}
            <div className="flex items-center justify-between gap-3 p-3 rounded-[10px] bg-galla-paper/70 border border-galla-line">
              <div className="flex items-center gap-2.5">
                <span className="h-8 w-8 rounded-[6px] bg-galla-teal-soft text-galla-teal flex items-center justify-center">
                  {roleMode === "owner" ? (
                    <Unlock className="h-4 w-4" />
                  ) : (
                    <Lock className="h-4 w-4" />
                  )}
                </span>
                <div>
                  <div className="text-[14px] font-semibold text-galla-ink leading-tight">
                    {roleMode === "owner" ? "Owner PIN Unlocked" : "Staff Desk Mode"}
                  </div>
                  <div className="text-[12px] text-galla-ink-soft">
                    {roleMode === "owner"
                      ? "Full margins & analytics visible"
                      : "Billing open · Profit margins hidden"}
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setRoleMode((m) => (m === "owner" ? "staff" : "owner"))}
                className="px-3 py-1.5 rounded-[6px] bg-galla-surface border border-galla-line hover:border-galla-teal/40 text-[12px] font-semibold text-galla-ink transition-colors cursor-pointer shrink-0"
              >
                Switch to {roleMode === "owner" ? "Staff" : "Owner"}
              </button>
            </div>

            {/* Sample Order Ledger Card */}
            <div className="rounded-[10px] border border-galla-line p-4 space-y-3 bg-galla-surface">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] font-medium px-2 py-0.5 rounded bg-galla-paper border border-galla-line text-galla-ink-soft tabular-nums">
                  #S-2612-0014
                </span>
                <span className="text-[12px] font-semibold px-2.5 py-0.5 rounded bg-galla-brass-soft border border-galla-brass/20 text-galla-brass">
                  Advance Paid
                </span>
              </div>

              <div className="flex items-baseline justify-between gap-3">
                <div>
                  <div className="text-[16px] font-bold text-galla-ink">
                    Bridal Hair &amp; Keratin Ritual
                  </div>
                  <div className="text-[12px] text-galla-ink-soft mt-0.5">
                    Service + 1 Retail Serum · Due balance ₹1,200
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-[18px] font-bold text-galla-ink tabular-nums">
                    ₹4,200
                  </div>
                  <div className="text-[12px] font-semibold text-galla-sage tabular-nums">
                    ₹3,000 UPI
                  </div>
                </div>
              </div>

              <div className="pt-2.5 border-t border-galla-line/70 flex items-center justify-between text-[12px]">
                <span className="text-galla-ink-soft">Backbar Product Deduction</span>
                <span className="font-semibold text-galla-ink tabular-nums">
                  {roleMode === "owner" ? "Cost ₹340 · Net +₹3,860" : "Protected by Owner PIN"}
                </span>
              </div>
            </div>
          </div>
        )}

        {tab === "academy" && (
          <div key="academy" className="galla-panel-enter space-y-3.5">
            <div className="rounded-[10px] border border-galla-line p-4 space-y-3 bg-galla-surface">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-galla-teal">
                  <GraduationCap className="h-3.5 w-3.5" />
                  <span>Galla Academy · Active Batch</span>
                </span>
                <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-galla-sage-soft text-galla-sage">
                  18 Students
                </span>
              </div>

              <div>
                <div className="text-[16px] font-bold text-galla-ink">
                  Pro Bridal &amp; Hair Course
                </div>
                <div className="text-[12px] text-galla-ink-soft mt-0.5">
                  Daily schedule: 10:30 AM Theory · 02:00 PM Live Practice
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5 pt-2 border-t border-galla-line/70 text-[12px]">
                <div className="rounded-[8px] bg-galla-paper/60 border border-galla-line px-3 py-2">
                  <span className="text-galla-ink-soft block">Fees Collected</span>
                  <span className="font-bold text-galla-sage tabular-nums">₹1,62,000</span>
                </div>
                <div className="rounded-[8px] bg-galla-paper/60 border border-galla-line px-3 py-2">
                  <span className="text-galla-ink-soft block">Pending Installments</span>
                  <span className="font-bold text-galla-brass tabular-nums">₹18,000</span>
                </div>
              </div>
            </div>

            <div className="rounded-[8px] border border-galla-line bg-galla-paper/50 px-3.5 py-2.5 flex items-center justify-between text-[12px]">
              <span className="text-galla-ink-soft">Shop + Academy Quick Switch</span>
              <span className="font-semibold text-galla-teal">Separate P&amp;L &amp; Dues</span>
            </div>
          </div>
        )}

        {tab === "inventory" && (
          <div key="inventory" className="galla-panel-enter space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="text-[16px] font-bold text-galla-ink">
                  Argan Smoothing Serum · Batch A
                </div>
                <div className="text-[12px] text-galla-ink-soft">
                  Try opening a sealed bottle for treatment use
                </div>
              </div>
              <button
                type="button"
                onClick={handleOpenSeal}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] bg-galla-teal hover:opacity-95 text-white text-[12px] font-semibold transition-all cursor-pointer shrink-0 active:scale-95"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>{sealedBoxes <= 1 ? "Reset Stock" : "Open 1 Seal"}</span>
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-[10px] border border-galla-line bg-galla-paper/60 p-4 space-y-2">
                <span className="text-[12px] font-medium text-galla-ink-soft block">
                  Sealed (For Sale)
                </span>
                <div className="text-[30px] font-bold text-galla-ink tabular-nums leading-none">
                  {sealedBoxes}
                </div>
                <div className="h-1.5 w-full rounded-full bg-galla-line overflow-hidden">
                  <div
                    className="h-full bg-galla-teal rounded-full transition-all duration-300"
                    style={{ width: `${Math.min(100, (sealedBoxes / 16) * 100)}%` }}
                  />
                </div>
              </div>

              <div className="rounded-[10px] border border-galla-line bg-galla-paper/60 p-4 space-y-2">
                <span className="text-[12px] font-medium text-galla-ink-soft block">
                  In-Use (Backbar)
                </span>
                <div className="text-[30px] font-bold text-galla-sage tabular-nums leading-none">
                  {inUseUnits}
                </div>
                <div className="h-1.5 w-full rounded-full bg-galla-line overflow-hidden">
                  <div
                    className="h-full bg-galla-sage rounded-full transition-all duration-300"
                    style={{ width: `${Math.min(100, (inUseUnits / 16) * 100)}%` }}
                  />
                </div>
              </div>
            </div>

            <div className="rounded-[8px] border border-galla-line/80 bg-galla-paper/40 px-3.5 py-2.5 flex items-center justify-between text-[12px] text-galla-ink-soft">
              <span>Sell Price ₹950 · Cost ₹520</span>
              <span className="font-semibold text-galla-ink">Zero Untracked Leakage</span>
            </div>
          </div>
        )}

        {tab === "telegram" && (
          <div key="telegram" className="galla-panel-enter space-y-3">
            <div className="flex justify-end">
              <div className="rounded-[10px] rounded-tr-xs bg-galla-teal text-white px-3.5 py-2 text-[12.5px] font-medium max-w-[85%]">
                &ldquo;Aaj ka galla aur overdue booking dikhao&rdquo;
              </div>
            </div>

            <div className="rounded-[10px] rounded-tl-xs border border-galla-line bg-galla-paper/70 p-3.5 space-y-1.5 text-[12px]">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-semibold text-galla-ink">
                  <Send className="h-3.5 w-3.5 text-galla-teal" />
                  <span>Galla Owner Assistant</span>
                </span>
                <span className="text-[11px] font-medium text-galla-sage">Read-Only</span>
              </div>
              <p className="text-galla-ink-soft leading-relaxed">
                <strong className="text-galla-ink">Today&apos;s Counter:</strong> ₹14,850 (Cash ₹5,200 · UPI ₹9,650)
                <br />
                <strong className="text-galla-ink">Overdue Booking:</strong> 1 pending (₹800 balance due)
              </p>
            </div>

            <div className="flex flex-wrap gap-1.5 text-[11px] text-galla-ink-soft">
              {["Today's Counter", "Low Stock", "Pending Dues", "Academy", "Voice Notes"].map((chip) => (
                <span
                  key={chip}
                  className="rounded-full border border-galla-line bg-galla-surface px-2.5 py-0.5 font-medium"
                >
                  {chip}
                </span>
              ))}
            </div>
          </div>
        )}

        {/* Footer Status Strip inside Preview */}
        <div className="mt-5 pt-3 border-t border-galla-line/70 flex items-center justify-between text-[12px] text-galla-ink-soft">
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="h-3.5 w-3.5 text-galla-sage" />
            <span>Multi-device counter sync</span>
          </span>
          <span className="font-medium text-galla-ink">Phone · Tablet · Desktop</span>
        </div>
      </div>
    </div>
  );
}

export function FaqAccordion({
  items,
}: {
  items: { question: string; answer: string }[];
}) {
  const [openIndex, setOpenIndex] = useState<number>(0);

  return (
    <div className="divide-y divide-galla-line border border-galla-line rounded-[12px] bg-galla-surface overflow-hidden">
      {items.map((item, idx) => {
        const isOpen = openIndex === idx;
        return (
          <div key={item.question} className="transition-colors hover:bg-galla-paper/40">
              <button
              type="button"
              aria-expanded={isOpen}
              onClick={() => setOpenIndex(isOpen ? -1 : idx)}
              className="w-full px-4 sm:px-6 py-3.5 sm:py-5 flex items-center justify-between gap-4 text-left cursor-pointer"
            >
              <span className="text-[14px] sm:text-[16px] font-semibold text-galla-ink leading-snug">
                {item.question}
              </span>
              <ChevronDown
                className={`h-4 w-4 text-galla-teal shrink-0 transition-transform duration-300 ${
                  isOpen ? "rotate-180" : ""
                }`}
              />
            </button>
            <div
              className={`grid transition-[grid-template-rows] duration-300 ease-out ${
                isOpen ? "grid-rows-[1fr]" : "grid-rows-[0fr]"
              }`}
            >
              <div className="overflow-hidden">
                <p className="px-4 sm:px-6 pb-4 sm:pb-5 text-[13px] sm:text-[14px] leading-relaxed text-galla-ink-soft">
                  {item.answer}
                </p>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
