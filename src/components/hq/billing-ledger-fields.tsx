"use client";

import React from "react";

export type BillingPaymentMode =
  | ""
  | "upi"
  | "bank_transfer"
  | "cash"
  | "card"
  | "complimentary";

interface Props {
  amountPaid: string;
  onAmountPaidChange: (val: string) => void;
  paymentMode: BillingPaymentMode;
  onPaymentModeChange: (val: BillingPaymentMode) => void;
  paymentNote: string;
  onPaymentNoteChange: (val: string) => void;
  title?: string;
}

export function BillingLedgerFields({
  amountPaid,
  onAmountPaidChange,
  paymentMode,
  onPaymentModeChange,
  paymentNote,
  onPaymentNoteChange,
  title = "Billing Ledger Entry (Optional)",
}: Props) {
  return (
    <div className="p-3.5 bg-galla-paper/60 rounded-[8px] border border-galla-line space-y-2.5">
      <p className="text-[11px] font-semibold text-galla-ink-soft uppercase tracking-wide">
        {title}
      </p>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="block text-[11px] text-galla-ink-soft mb-1">
            Amount Paid (₹)
          </label>
          <input
            type="number"
            min={0}
            step="1"
            value={amountPaid}
            onChange={(e) => onAmountPaidChange(e.target.value)}
            placeholder="e.g. 4999"
            className="w-full bg-white border border-galla-line rounded-[6px] px-3 py-1.5 text-[13px] text-galla-ink focus:outline-none focus:border-galla-teal"
          />
        </div>
        <div>
          <label className="block text-[11px] text-galla-ink-soft mb-1">
            Payment Mode
          </label>
          <select
            value={paymentMode}
            onChange={(e) =>
              onPaymentModeChange(e.target.value as BillingPaymentMode)
            }
            className="w-full bg-white border border-galla-line rounded-[6px] px-3 py-1.5 text-[13px] text-galla-ink focus:outline-none focus:border-galla-teal"
          >
            <option value="">Not recorded</option>
            <option value="upi">UPI</option>
            <option value="bank_transfer">Bank Transfer</option>
            <option value="card">Card</option>
            <option value="cash">Cash</option>
            <option value="complimentary">Complimentary</option>
          </select>
        </div>
      </div>
      <input
        type="text"
        maxLength={300}
        value={paymentNote}
        onChange={(e) => onPaymentNoteChange(e.target.value)}
        placeholder="Billing note / invoice ref (optional)"
        className="w-full bg-white border border-galla-line rounded-[6px] px-3 py-1.5 text-[13px] text-galla-ink focus:outline-none focus:border-galla-teal"
      />
    </div>
  );
}
