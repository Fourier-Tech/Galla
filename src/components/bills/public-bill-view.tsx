"use client";

import React from "react";
import { Printer, Star, ExternalLink, Calendar, RefreshCw } from "lucide-react";
import type { PublicBillData } from "@/lib/bills/get-public-bill";
import {
  formatBookingDate,
  formatRupee,
  formatAppointmentTime,
} from "@/lib/utils";

interface PublicBillViewProps {
  data: PublicBillData;
}

function formatDateTimeShort(iso?: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
    timeZone: "Asia/Kolkata",
  });
}

function getStageMeta(order: PublicBillData["order"]): {
  docTitle: string;
  pillText: string;
  pillClass: string;
  dotClass: string;
} {
  const { effectiveStatus, totals } = order;
  const isSettled = totals.dueAmount <= 0;

  switch (effectiveStatus) {
    case "advance_paid":
      return {
        docTitle: "Advance Booking Receipt",
        pillText: isSettled ? "Advance Paid · Settled" : "Advance Paid",
        pillClass:
          "bg-amber-50 text-amber-900 border border-amber-200",
        dotClass: "bg-amber-600",
      };
    case "completed":
    case "replacement_completed":
      return {
        docTitle: "Payment Receipt",
        pillText: "Completed · Paid in Full",
        pillClass:
          "bg-emerald-50 text-emerald-800 border border-emerald-200",
        dotClass: "bg-emerald-600",
      };
    case "replacement":
    case "replacement_pending":
      return {
        docTitle: "Replacement Receipt",
        pillText: "Replacement Pending",
        pillClass:
          "bg-amber-50 text-amber-900 border border-amber-200",
        dotClass: "bg-amber-600",
      };
    case "cancelled_refunded":
      return {
        docTitle: "Refund Receipt",
        pillText: "Cancelled · Refunded",
        pillClass: "bg-rose-50 text-rose-800 border border-rose-200",
        dotClass: "bg-rose-600",
      };
    case "cancelled_converted":
      return {
        docTitle: "Adjusted Booking Receipt",
        pillText: "Converted / Adjusted",
        pillClass:
          "bg-galla-paper text-galla-ink-soft border border-galla-line",
        dotClass: "bg-galla-ink-soft",
      };
    case "fulfilled":
      return {
        docTitle: isSettled ? "Payment Receipt" : "Service Bill · Balance Due",
        pillText: isSettled ? "Fulfilled · Paid" : "Fulfilled · Payment Due",
        pillClass: isSettled
          ? "bg-emerald-50 text-emerald-800 border border-emerald-200"
          : "bg-amber-50 text-amber-900 border border-amber-200",
        dotClass: isSettled ? "bg-emerald-600" : "bg-amber-600",
      };
    default:
      return {
        docTitle: isSettled ? "Payment Receipt" : "Bill / Payment Due",
        pillText: isSettled ? "Paid in Full" : "Payment Due",
        pillClass: isSettled
          ? "bg-emerald-50 text-emerald-800 border border-emerald-200"
          : "bg-amber-50 text-amber-900 border border-amber-200",
        dotClass: isSettled ? "bg-emerald-600" : "bg-amber-600",
      };
  }
}

export function PublicBillView({ data }: PublicBillViewProps) {
  const { salon, order, termsUrl } = data;
  const stage = getStageMeta(order);
  const initials =
    salon.name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => w[0] || "")
      .join("")
      .toUpperCase() || "G";

  const isAdvance = order.effectiveStatus === "advance_paid";
  const isCompleted =
    order.effectiveStatus === "completed" ||
    order.effectiveStatus === "replacement_completed";
  const isReplacement =
    order.effectiveStatus === "replacement" ||
    order.effectiveStatus === "replacement_pending";
  const isRefunded = order.effectiveStatus === "cancelled_refunded";
  const isConverted = order.effectiveStatus === "cancelled_converted";
  const showReviewButton = Boolean(isCompleted && salon.googleReviewUrl);

  const formattedScheduledDate = order.scheduledFor
    ? formatBookingDate(order.scheduledFor)
    : null;
  const formattedScheduledTime = order.scheduledTime
    ? formatAppointmentTime(order.scheduledTime)
    : null;

  return (
    <div className="min-h-dvh bg-galla-paper py-6 px-3 sm:py-10 sm:px-6 print:min-h-0 print:bg-white print:p-0">
      <article className="mx-auto max-w-[780px] rounded-[10px] border border-galla-line bg-white shadow-sm overflow-hidden print:max-w-none print:border print:border-galla-line print:shadow-none print:rounded-[8px]">
        {/* Salon Identity & Status Header */}
        <header className="bg-galla-paper/80 border-b border-galla-line px-5 py-5 sm:px-7 sm:py-6 flex flex-col sm:flex-row sm:items-start justify-between gap-4 print:bg-galla-paper/60 print:flex-row print:items-start print:px-5 print:py-4">
          <div className="flex items-start gap-3.5 min-w-0">
            {salon.profileImageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={salon.profileImageUrl}
                alt={salon.name}
                className="h-12 w-12 rounded-[8px] object-cover border border-galla-line bg-white shrink-0"
              />
            ) : (
              <div className="h-12 w-12 rounded-[8px] bg-galla-teal-soft border border-galla-teal/20 text-galla-teal font-bold text-[17px] flex items-center justify-center shrink-0">
                {initials}
              </div>
            )}
            <div className="min-w-0">
              <h1 className="text-[18px] sm:text-[20px] font-bold text-galla-ink leading-tight break-words">
                {salon.name}
              </h1>
              {(salon.address || salon.phone) && (
                <p className="text-[12px] text-galla-ink-soft mt-1 leading-relaxed break-words">
                  {[salon.address, salon.phone].filter(Boolean).join(" · ")}
                </p>
              )}
              {salon.gstin && (
                <p className="text-[11.5px] font-mono text-galla-ink-soft mt-0.5">
                  GSTIN: {salon.gstin}
                </p>
              )}
            </div>
          </div>

          <div className="sm:text-right print:text-right shrink-0 flex flex-row sm:flex-col print:flex-col items-center sm:items-end print:items-end justify-between gap-2">
            <div className="text-[12px] font-bold uppercase tracking-wider text-galla-ink">
              {stage.docTitle}
            </div>
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold ${stage.pillClass}`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${stage.dotClass}`} />
              {stage.pillText}
            </span>
          </div>
        </header>

        {/* Body */}
        <div className="p-5 sm:p-7 space-y-5 print:p-5 print:space-y-3.5">
          {/* Customer & Order Meta */}
          <div className="grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 gap-3.5 print:gap-3">
            <div className="rounded-[8px] border border-galla-line bg-galla-paper/60 p-3.5 space-y-1">
              <div className="text-[10.5px] font-bold uppercase tracking-wider text-galla-ink-soft">
                Billed To
              </div>
              <div className="text-[14px] font-bold text-galla-ink">
                {order.customer.name}
              </div>
              {order.customer.phone && (
                <div className="text-[12px] font-mono text-galla-ink-soft">
                  {order.customer.phone}
                </div>
              )}
              {order.customer.address && (
                <div className="text-[12px] text-galla-ink-soft">
                  {order.customer.address}
                </div>
              )}
            </div>

            <div className="rounded-[8px] border border-galla-line bg-galla-paper/60 p-3.5 space-y-1">
              <div className="text-[10.5px] font-bold uppercase tracking-wider text-galla-ink-soft">
                Receipt Details
              </div>
              <div className="text-[14px] font-bold font-mono text-galla-ink">
                #{order.displayOrderNumber}
              </div>
              <div className="text-[12px] text-galla-ink-soft">
                {isAdvance ? "Booked On: " : "Order Date: "}
                {formatDateTimeShort(order.placedAt)}
              </div>
              {order.completedAt && isCompleted ? (
                <div className="text-[12px] text-galla-ink-soft">
                  Completed: {formatDateTimeShort(order.completedAt)}
                </div>
              ) : order.refundedAt && isRefunded ? (
                <div className="text-[12px] text-galla-ink-soft">
                  Refunded: {formatDateTimeShort(order.refundedAt)}
                </div>
              ) : (
                <div className="text-[12px] text-galla-ink-soft">
                  Type: {order.orderTypeLabel}
                </div>
              )}
            </div>
          </div>

          {/* Appointment / Pickup / Replacement Slot Banner */}
          {formattedScheduledDate && (isAdvance || isReplacement || order.totals.dueAmount > 0) && (
            <div className="rounded-[8px] border border-amber-200 bg-amber-50/70 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[12px] text-amber-950">
              <div className="flex items-center gap-2 font-medium">
                <Calendar className="h-3.5 w-3.5 text-amber-700 shrink-0" />
                <span>
                  <strong className="font-semibold">
                    {isReplacement
                      ? "Expected Replacement Pickup:"
                      : order.orderType === "product_sale"
                        ? "Scheduled Pickup:"
                        : isAdvance
                          ? "Confirmed Appointment:"
                          : "Scheduled Due Date:"}
                  </strong>{" "}
                  {formattedScheduledDate}
                  {formattedScheduledTime ? ` at ${formattedScheduledTime}` : ""}
                </span>
              </div>
              {isAdvance && (
                <span className="text-[11.5px] font-semibold text-amber-900">
                  {order.totals.dueAmount > 0
                    ? "Deposit Secured · Remaining payable at visit"
                    : "Paid in Full · Ready for Visit"}
                </span>
              )}
            </div>
          )}

          {/* Ordered Items Table */}
          <div>
            <div className="text-[10.5px] font-bold uppercase tracking-wider text-galla-ink-soft mb-2">
              Ordered Items &amp; Services
            </div>
            <div className="overflow-x-auto border border-galla-line rounded-[8px]">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="bg-galla-paper/80 border-b border-galla-line text-[10.5px] font-bold uppercase tracking-wider text-galla-ink-soft">
                    <th className="py-2.5 px-3.5">Particulars</th>
                    <th className="py-2.5 px-3 text-right">Qty</th>
                    <th className="py-2.5 px-3 text-right">Rate</th>
                    <th className="py-2.5 px-3.5 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-galla-line/70 text-[12.5px]">
                  {order.lineItems.map((item, idx) => {
                    const isFullyReturned =
                      item.returnedQuantity >= item.quantity;
                    return (
                      <tr key={idx} className="align-top">
                        <td className="py-3 px-3.5">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span
                              className={`font-semibold ${
                                isFullyReturned
                                  ? "line-through text-galla-ink-soft"
                                  : "text-galla-ink"
                              }`}
                            >
                              {item.name}
                            </span>
                            <span className="inline-block rounded-[4px] border border-galla-line bg-galla-paper px-1.5 py-0.5 text-[10px] font-semibold uppercase text-galla-ink-soft">
                              {item.itemType}
                            </span>
                          </div>
                          {item.packageComponents.length > 0 && (
                            <div className="text-[11px] text-galla-ink-soft mt-1">
                              Includes: {item.packageComponents.join(" · ")}
                            </div>
                          )}
                          <div className="flex flex-wrap gap-1.5 mt-1.5">
                            {item.returnedQuantity > 0 && (
                              <span className="inline-block rounded-[4px] border border-rose-200 bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold text-rose-800">
                                Returned ({item.returnedQuantity})
                              </span>
                            )}
                            {item.replacedQuantity > 0 && (
                              <span className="inline-block rounded-[4px] border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900">
                                Replaced ({item.replacedQuantity})
                              </span>
                            )}
                            {!isRefunded &&
                              !isConverted &&
                              item.returnedQuantity === 0 &&
                              item.replacedQuantity === 0 && (
                                <span
                                  className={`inline-block rounded-[4px] px-1.5 py-0.5 text-[10px] font-semibold border ${
                                    item.fulfilled || isCompleted
                                      ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                                      : "bg-amber-50 text-amber-900 border-amber-200"
                                  }`}
                                >
                                  {item.fulfilled || isCompleted
                                    ? item.itemType === "product"
                                      ? "Delivered"
                                      : "Completed"
                                    : item.itemType === "product"
                                      ? "Pending Pickup"
                                      : "Scheduled"}
                                </span>
                              )}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-right font-mono text-galla-ink">
                          {item.quantity}
                        </td>
                        <td className="py-3 px-3 text-right font-mono text-galla-ink-soft">
                          {formatRupee(item.unitPrice)}
                        </td>
                        <td className="py-3 px-3.5 text-right font-mono font-bold text-galla-ink">
                          {formatRupee(item.finalPrice)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Replacement / Return Summary Banner if any */}
          {order.returns.length > 0 && (
            <div className="rounded-[8px] border border-galla-line bg-galla-paper/50 p-3.5 space-y-1.5">
              <div className="flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-wider text-galla-ink-soft">
                <RefreshCw className="h-3 w-3 text-galla-teal" />
                <span>Returns &amp; Replacements</span>
              </div>
              <div className="space-y-1 text-[12px] text-galla-ink">
                {order.returns.map((ret, idx) => (
                  <div
                    key={idx}
                    className="flex flex-wrap items-center justify-between gap-2"
                  >
                    <span>
                      <strong>{ret.productName}</strong> × {ret.quantity} —{" "}
                      {ret.customerResolution === "replacement"
                        ? ret.replacementProductName
                          ? `Replaced with ${ret.replacementProductName}`
                          : "Replacement requested"
                        : "Returned"}
                    </span>
                    <span className="font-mono text-[11.5px] text-galla-ink-soft">
                      {ret.customerResolution === "replacement" &&
                      typeof ret.priceDifference === "number" &&
                      ret.priceDifference !== 0
                        ? `${ret.priceDifference > 0 ? "+" : "-"}${formatRupee(Math.abs(ret.priceDifference))}`
                        : ret.refundAmount > 0
                          ? `-${formatRupee(ret.refundAmount)}`
                          : formatDateTimeShort(ret.returnedAt)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Bottom Split: Payment Ledger + Bill Summary */}
          <div className="grid grid-cols-1 md:grid-cols-[1.1fr_1fr] print:grid-cols-[1.1fr_1fr] gap-4 print:gap-3 items-start print:break-inside-avoid">
            {/* Payment & Deposit Ledger */}
            <div className="rounded-[8px] border border-galla-line bg-white p-4 space-y-2.5">
              <div className="text-[10.5px] font-bold uppercase tracking-wider text-galla-ink-soft">
                {isAdvance ? "Payment & Deposit Proof" : "Payment Ledger"}
              </div>
              {order.payments.length > 0 ? (
                <div className="divide-y divide-dashed divide-galla-line">
                  {order.payments.map((p, idx) => {
                    const isNeg = p.amount < 0 || p.type === "refund";
                    return (
                      <div
                        key={idx}
                        className="py-2 first:pt-0 last:pb-0 flex items-center justify-between gap-3 text-[12px]"
                      >
                        <div>
                          <div className="font-semibold text-galla-ink">
                            {idx + 1}. {p.label}
                          </div>
                          <div className="text-[11px] text-galla-ink-soft">
                            {formatDateTimeShort(p.recordedAt)}
                          </div>
                        </div>
                        <span
                          className={`font-mono font-bold tabular-nums shrink-0 ${
                            isNeg ? "text-rose-700" : "text-emerald-700"
                          }`}
                        >
                          {isNeg
                            ? `-${formatRupee(Math.abs(p.amount))}`
                            : formatRupee(p.amount)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="text-[12px] text-galla-ink-soft">
                  No payments recorded yet against this bill.
                </p>
              )}

              {order.clearedDues.length > 0 && (
                <div className="pt-2 border-t border-galla-line/70 text-[11.5px] text-galla-ink-soft">
                  Previous dues settled:{" "}
                  <span className="font-mono text-galla-ink">
                    {order.clearedDues
                      .map(
                        (cd) => `#${cd.orderNumber} (${formatRupee(cd.amount)})`,
                      )
                      .join(", ")}
                  </span>
                </div>
              )}

              {isAdvance && (
                <p className="pt-2 border-t border-galla-line/70 text-[11px] text-galla-ink-soft leading-relaxed">
                  This digital receipt confirms your advance deposit against
                  Order <span className="font-mono">#{order.displayOrderNumber}</span>.
                  Balance updates live here once settled.
                </p>
              )}
              {isConverted && order.conversionDetails && (
                <p className="pt-2 border-t border-galla-line/70 text-[11px] text-galla-ink-soft leading-relaxed">
                  Deposit of{" "}
                  <strong className="font-mono text-galla-ink">
                    {formatRupee(order.conversionDetails.transferredAmount)}
                  </strong>{" "}
                  was adjusted into an updated order on{" "}
                  {formatDateTimeShort(order.conversionDetails.convertedAt)}.
                </p>
              )}
            </div>

            {/* Bill Summary */}
            <div className="rounded-[8px] border border-galla-line bg-white p-4 space-y-2">
              <div className="text-[10.5px] font-bold uppercase tracking-wider text-galla-ink-soft">
                Bill Summary
              </div>

              <div className="space-y-1.5 text-[12.5px]">
                {order.breakdown.rows.map((row, idx) => {
                  const toneCls =
                    row.tone === "emerald"
                      ? "text-emerald-700 font-semibold"
                      : row.tone === "amber"
                        ? "text-amber-800 font-semibold"
                        : row.tone === "rose"
                          ? "text-rose-700 font-semibold"
                          : row.bold
                            ? "text-galla-ink font-bold"
                            : "text-galla-ink-soft";

                  return (
                    <div
                      key={`${row.label}-${idx}`}
                      className={`flex items-baseline justify-between gap-3 ${
                        row.dividerBefore
                          ? "pt-2 mt-1 border-t border-galla-line"
                          : ""
                      } ${row.bold ? "text-[13.5px] text-galla-ink font-bold" : ""}`}
                    >
                      <span className={toneCls}>{row.label}</span>
                      <span className={`font-mono tabular-nums ${toneCls}`}>
                        {row.value}
                      </span>
                    </div>
                  );
                })}
              </div>

              {/* Highlight Box */}
              {(() => {
                const h = order.breakdown.highlight;
                const boxCls =
                  h.tone === "emerald"
                    ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                    : h.tone === "amber"
                      ? "bg-amber-50 border-amber-200 text-amber-900"
                      : h.tone === "rose"
                        ? "bg-rose-50 border-rose-200 text-rose-800"
                        : "bg-galla-paper border-galla-line text-galla-ink";

                return (
                  <div
                    className={`mt-2.5 rounded-[7px] border px-3 py-2.5 flex items-center justify-between gap-2 text-[13px] font-bold ${boxCls}`}
                  >
                    <span>{h.label}</span>
                    <span className="font-mono tabular-nums">{h.value}</span>
                  </div>
                );
              })()}

              {order.breakdown.statusNote && (
                <p className="text-[11.5px] text-galla-ink-soft pt-1">
                  {order.breakdown.statusNote.text}
                </p>
              )}
            </div>
          </div>
        </div>

        {/* Clean Footer */}
        <footer className="bg-galla-paper/80 border-t border-galla-line px-5 py-3.5 sm:px-7 flex flex-col sm:flex-row sm:items-center justify-between gap-3 print:bg-galla-paper/60 print:px-5 print:py-2.5 print:flex-row print:items-center">
          <div className="text-[11.5px] text-galla-ink-soft">
            Verified Digital Receipt · Powered by Galla ·{" "}
            <a
              href={termsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="text-galla-teal hover:underline font-medium"
            >
              Terms
            </a>
          </div>

          <div className="flex flex-wrap items-center gap-2 print:hidden">
            {showReviewButton && (
              <a
                href={salon.googleReviewUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-[5px] border border-emerald-200 bg-emerald-50 px-3 py-2 text-[12px] font-semibold text-emerald-800 hover:bg-emerald-100 transition-colors"
              >
                <Star className="h-3.5 w-3.5 text-amber-500" />
                <span>Leave a Google Review</span>
                <ExternalLink className="h-3 w-3 opacity-75" />
              </a>
            )}
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-[5px] bg-galla-teal px-3.5 py-2 text-[12px] font-semibold text-white hover:opacity-95 transition-opacity cursor-pointer shadow-2xs"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>Print / Save as PDF</span>
            </button>
          </div>
        </footer>
      </article>
    </div>
  );
}
