"use client";

import React from "react";
import { formatRupee } from "@/lib/utils";

interface GstBreakdownCardProps {
  supplyType: "intra_state" | "inter_state";
  usesUtgst?: boolean;
  totalTaxableAmount: number;
  totalCgstAmount: number;
  totalSgstAmount: number;
  totalIgstAmount: number;
  determinationReason?: string;
  showMissingSalonStateHint?: boolean;
  className?: string;
}

export function GstBreakdownCard({
  supplyType,
  usesUtgst,
  totalTaxableAmount,
  totalCgstAmount,
  totalSgstAmount,
  totalIgstAmount,
  determinationReason,
  showMissingSalonStateHint,
  className = "",
}: GstBreakdownCardProps) {
  const localLabel = usesUtgst ? "UTGST" : "SGST";
  return (
    <div
      className={`p-2.5 rounded-[6px] bg-galla-paper/60 border border-galla-line/80 space-y-1 text-[12px] ${className}`}
    >
      <div className="flex items-center justify-between gap-2 pb-1 border-b border-galla-line/60">
        <span className="text-[11px] font-bold uppercase tracking-wider text-galla-ink-soft">
          GST Breakdown
        </span>
        <span className="text-[10.5px] font-semibold px-1.5 py-0.5 rounded-[3px] bg-galla-teal-soft text-galla-teal">
          {supplyType === "inter_state"
            ? "Inter-State • IGST"
            : `Same State • CGST + ${localLabel}`}
        </span>
      </div>
      <div className="flex justify-between text-galla-ink-soft pt-0.5">
        <span>Taxable Base (Excl. GST)</span>
        <span className="tabular-nums font-medium text-galla-ink">
          {formatRupee(totalTaxableAmount)}
        </span>
      </div>
      {supplyType === "inter_state" ? (
        <div className="flex justify-between text-amber-800">
          <span>IGST</span>
          <span className="tabular-nums font-medium">
            +{formatRupee(totalIgstAmount)}
          </span>
        </div>
      ) : (
        <>
          <div className="flex justify-between text-amber-800">
            <span>CGST</span>
            <span className="tabular-nums font-medium">
              +{formatRupee(totalCgstAmount)}
            </span>
          </div>
          <div className="flex justify-between text-amber-800">
            <span>{localLabel}</span>
            <span className="tabular-nums font-medium">
              +{formatRupee(totalSgstAmount)}
            </span>
          </div>
        </>
      )}
      {determinationReason && (
        <p className="text-[10.5px] leading-snug text-galla-ink-soft/90 pt-1">
          {determinationReason}
        </p>
      )}
      {showMissingSalonStateHint && (
        <p className="text-[10.5px] leading-snug text-amber-800 bg-amber-50 border border-amber-200/80 rounded-[4px] px-2 py-1 mt-1">
          Set your Salon State or GSTIN in Profile so inter-state suppliers automatically switch to IGST.
        </p>
      )}
      <p className="text-[10px] leading-snug text-galla-ink-soft/75 pt-1 border-t border-galla-line/50">
        Disclaimer: GST tools are provided purely as a convenience feature and are not designed for professional tax compliance or CA report filing. FourierTech holds no liability for mistakes or discrepancies.
      </p>
    </div>
  );
}
