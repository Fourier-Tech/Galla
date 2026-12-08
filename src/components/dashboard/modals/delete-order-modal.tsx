"use client";

import React, { useState } from "react";
import { AlertTriangle, Trash2, X, Loader2, Clock, CheckCircle2 } from "lucide-react";
import { DashboardOrder, DashboardProduct } from "@/types/dashboard";
import { formatRupee, formatDisplayNumber } from "@/lib/utils";
import { deleteOrderAction } from "@/app/dashboard/actions";
import { useUiLayer } from "@/lib/ui/layer-stack";

interface DeleteOrderModalProps {
  order: DashboardOrder;
  onClose: () => void;
  onDeleteSuccess: (
    orderId: string,
    updatedProducts?: DashboardProduct[],
    revertedClearedOrderIds?: string[],
    deletedExpenseIds?: string[],
  ) => void;
}

export function DeleteOrderModal({
  order,
  onClose,
  onDeleteSuccess,
}: DeleteOrderModalProps) {
  const [reason, setReason] = useState("");
  const [isDeleting, setIsDeleting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useUiLayer(true, onClose, { disabled: isDeleting });

  const createdTime = order.createdAt ? new Date(order.createdAt).getTime() : 0;
  const elapsedMs = createdTime > 0 ? Date.now() - createdTime : 0;
  const remainingHours = Math.max(0, Math.floor((24 * 60 * 60 * 1000 - elapsedMs) / (1000 * 60 * 60)));
  const remainingMinutes = Math.max(0, Math.floor(((24 * 60 * 60 * 1000 - elapsedMs) % (1000 * 60 * 60)) / (1000 * 60)));

  const isWindowExpired = elapsedMs > 24 * 60 * 60 * 1000;

  const handleDelete = async () => {
    if (isWindowExpired) {
      setErrorMsg("The 24-hour edit/delete window has expired for this order.");
      return;
    }

    setIsDeleting(true);
    setErrorMsg(null);

    try {
      const res = await deleteOrderAction({
        orderId: order.id,
        reason: reason.trim() || undefined,
      });

      if (!res.success) {
        setErrorMsg(res.error || "Failed to delete order");
        setIsDeleting(false);
        return;
      }

      onDeleteSuccess(
        order.id,
        res.updatedProducts,
        res.revertedClearedOrderIds,
        res.deletedExpenseIds,
      );
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || "An unexpected error occurred");
      setIsDeleting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs animate-in fade-in duration-150">
      <div
        className="w-full max-w-[480px] max-h-[90dvh] bg-galla-surface border border-galla-line rounded-[8px] shadow-lg flex flex-col overflow-hidden"
        role="dialog"
        aria-modal="true"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-galla-line/70 bg-galla-paper/40 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-[6px] bg-red-50 border border-red-200 flex items-center justify-center text-red-700 shrink-0">
              <Trash2 className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-[15px] font-bold text-galla-ink">
                Delete Order #{formatDisplayNumber(order.id)}
              </h2>
              <p className="text-[12px] text-galla-ink-soft">
                Customer: <span className="font-semibold text-galla-ink">{order.customer}</span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="h-9 w-9 rounded-[6px] bg-galla-surface border border-galla-line hover:bg-galla-paper flex items-center justify-center text-galla-ink shadow-2xs transition-all cursor-pointer shrink-0"
            title="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 flex-1 min-h-0 overflow-y-auto">
          {/* 24-hour Window Badge */}
          <div className={`flex items-center justify-between px-3 py-2 rounded-[5px] text-[12px] font-medium border ${
            isWindowExpired
              ? "bg-red-50 border-red-200 text-red-900"
              : "bg-amber-50/70 border-amber-200 text-amber-950"
          }`}>
            <span className="flex items-center gap-1.5">
              <Clock className="h-3.5 w-3.5" />
              <span>24h Reversible Window:</span>
            </span>
            <span className="font-semibold tabular-nums">
              {isWindowExpired
                ? "Expired"
                : `${remainingHours}h ${remainingMinutes}m remaining`}
            </span>
          </div>

          {/* Warning Card */}
          <div className="p-3.5 bg-red-50/70 border border-red-200/90 rounded-[6px] space-y-2 text-[12.5px] text-red-950">
            <div className="flex items-center gap-2 font-bold text-red-900">
              <AlertTriangle className="h-4 w-4 shrink-0 text-red-700" />
              <span>Reversible Inventory &amp; Financial Rollback</span>
            </div>
            <ul className="list-disc list-inside space-y-1 text-red-900/90 text-[12px] pl-1">
              <li>Delivered products will be restocked to inventory shelf.</li>
              <li>Used salon &ldquo;dabbas&rdquo; will have their service count &amp; revenue reverted.</li>
              <li>Customer spend ({formatRupee(order.paid)}) and balance due ({formatRupee(order.amount - order.paid)}) will be subtracted from their account.</li>
              <li>The order will be safely voided and excluded from cash register totals.</li>
            </ul>
          </div>

          {/* Reason Input */}
          <div className="space-y-1.5">
            <label className="block text-[12.5px] font-semibold text-galla-ink">
              Reason for Deletion <span className="text-galla-ink-soft font-normal">(Optional)</span>
            </label>
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Accidental double entry, wrong customer billed, typo in services..."
              rows={2}
              className="w-full px-3 py-2 text-[12.5px] rounded-[6px] border border-galla-line bg-galla-surface text-galla-ink placeholder:text-galla-ink-soft/60 focus:outline-none focus:ring-1.5 focus:ring-red-400 focus:border-red-400 transition-all resize-none"
            />
          </div>

          {errorMsg && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-[5px] text-[12.5px] font-medium text-red-900 flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 text-red-700" />
              <span>{errorMsg}</span>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2.5 px-5 py-3.5 border-t border-galla-line/70 bg-galla-paper/40 shrink-0">
          <button
            type="button"
            onClick={onClose}
            disabled={isDeleting}
            className="px-4 py-2 border border-galla-line rounded-[5px] text-[13px] font-medium text-galla-ink hover:bg-galla-paper transition-colors cursor-pointer disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleDelete}
            disabled={isDeleting || isWindowExpired}
            className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-[5px] text-[13px] font-semibold transition-colors cursor-pointer flex items-center gap-1.5 shadow-xs disabled:opacity-50"
          >
            {isDeleting ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>Rolling Back...</span>
              </>
            ) : (
              <>
                <Trash2 className="h-3.5 w-3.5" />
                <span>Confirm Void &amp; Restock</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
