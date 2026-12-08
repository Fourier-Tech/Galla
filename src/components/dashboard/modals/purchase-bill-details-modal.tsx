"use client";

import React, { useMemo, useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import {
  X,
  ArrowLeft,
  Receipt,
  Truck,
  Building2,
  Phone,
  Package,
  Wallet,
  AlertCircle,
  CheckCircle2,
  FileText,
  MessageSquare,
  Calendar,
  Clock,
  PackageCheck,
  RotateCcw,
  Loader2,
} from "lucide-react";
import {
  returnPurchaseOrderItemAction,
  getPurchaseOrderByIdAction,
} from "@/app/dashboard/actions";
import {
  DashboardPurchaseOrder,
  DashboardPurchaseOrderPayment,
  DashboardPurchaseOrderReturn,
} from "@/types/dashboard";
import { StatusPill } from "@/components/dashboard/status-pill";
import { GstBreakdownCard } from "@/components/dashboard/gst-breakdown-card";
import {
  formatRupee,
  formatBookingDate,
  formatAppointmentTime,
  getBookingUrgency,
  getSupplierWhatsAppReminderUrl,
  getWhatsAppUrl,
  formatDisplayNumber,
  formatNoteDisplay,
  getBillStatus,
  extractGstStateCode,
  getGstStateInfo,
  buildPurchaseBillBreakdown,
} from "@/lib/utils";
import { useUiLayer } from "@/lib/ui/layer-stack";

function formatDateTime(dateStr?: string | Date | null): string | null {
  if (!dateStr) return null;
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return typeof dateStr === "string" ? dateStr : null;
    return d.toLocaleDateString("en-IN", {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return typeof dateStr === "string" ? dateStr : null;
  }
}

interface PurchaseBillDetailsModalProps {
  bill: DashboardPurchaseOrder | null;
  isOpen: boolean;
  onClose: () => void;
  onOpenPayNow?: (bill: DashboardPurchaseOrder) => void;
  onOpenReschedule?: (bill: DashboardPurchaseOrder, mode: "delivery" | "due_date") => void;
  salonName?: string;
  zIndex?: string;
}

export function PurchaseBillDetailsModal({
  bill: billProp,
  isOpen,
  onClose,
  onOpenPayNow,
  onOpenReschedule,
  salonName,
  zIndex = "z-50",
}: PurchaseBillDetailsModalProps) {
  const router = useRouter();
  const [overrideBill, setOverrideBill] = useState<DashboardPurchaseOrder | null>(null);
  const [returnTarget, setReturnTarget] = useState<{
    productId: string;
    productName: string;
    maxQty: number;
    unitCost: number;
  } | null>(null);
  const [returnQty, setReturnQty] = useState(1);
  const [deductFromDue, setDeductFromDue] = useState(true);
  const [returnPaymentMode, setReturnPaymentMode] = useState<"credit" | "cash" | "upi" | "bank_transfer" | "card">("credit");
  const [returnNotes, setReturnNotes] = useState("");
  const [returnSubmitting, setReturnSubmitting] = useState(false);
  const [returnError, setReturnError] = useState<string | null>(null);
  const [returnSuccessMsg, setReturnSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    setOverrideBill(null);
    setReturnTarget(null);
    setReturnError(null);
    setReturnSuccessMsg(null);
  }, [billProp?.id, isOpen]);

  const bill = overrideBill && billProp && overrideBill.id === billProp.id ? overrideBill : billProp;
  useUiLayer(isOpen, onClose, { disabled: returnSubmitting });
  useUiLayer(Boolean(returnTarget), () => !returnSubmitting && setReturnTarget(null), {
    disabled: returnSubmitting,
  });

  React.useEffect(() => {
    if (!isOpen) return;
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = originalOverflow;
    };
  }, [isOpen]);

  const returnEvents: DashboardPurchaseOrderReturn[] = useMemo(() => {
    if (!bill) return [];
    const directReturns = Array.isArray(bill.returns) ? [...bill.returns] : [];
    if (
      bill.notes &&
      /\[Defective Credit Settle\]|\[Return Due Deduction\]/i.test(bill.notes)
    ) {
      const regex1 =
        /\[Defective Credit Settle\]\s*Deducted\s*₹?([0-9,]+(?:\.[0-9]+)?)\s*(?:from due\s*)?for\s*(\d+)x\s*([^.\n]+)/gi;
      let match;
      while ((match = regex1.exec(bill.notes)) !== null) {
        const deducted = parseFloat(match[1].replace(/,/g, ""));
        const qty = parseInt(match[2], 10);
        const name = match[3].trim();
        if (
          !directReturns.some(
            (r) =>
              r.productName?.toLowerCase() === name.toLowerCase() &&
              r.quantity === qty,
          )
        ) {
          directReturns.push({
            returnNumber: `RET-${formatDisplayNumber(bill.purchaseOrderNumber)}`,
            productId: "",
            productName: name,
            quantity: qty,
            unitCost: Math.round(deducted / (qty || 1)),
            amountDeductedFromDue: deducted,
            totalRefundAmount: deducted,
            refundMode: "reduce_due",
            stockType: "defective",
            notes: "Recorded from stock in defective claim notes",
            returnedAt: bill.createdAt
              ? new Date(bill.createdAt).toISOString()
              : new Date().toISOString(),
          });
        }
      }
    }
    return directReturns;
  }, [bill]);

  const resolvedPayments: DashboardPurchaseOrderPayment[] = useMemo(() => {
    if (!bill) return [];
    const payments = Array.isArray(bill.payments) ? [...bill.payments] : [];
    const matchedPaymentIndices = new Set<number>();

    returnEvents.forEach((ret) => {
      const dueDed = ret.amountDeductedFromDue || 0;
      if (dueDed > 0) {
        const foundIdx = payments.findIndex(
          (p, idx) =>
            !matchedPaymentIndices.has(idx) &&
            (p.type === "return_due_deduction" ||
              p.paymentMode === "reduce_due") &&
            Math.abs(Math.abs(p.amount) - dueDed) < 0.01 &&
            (
              (ret.returnNumber && p.notes?.includes(ret.returnNumber)) ||
              (ret.returnedAt &&
                p.recordedAt &&
                Math.abs(new Date(p.recordedAt).getTime() - new Date(ret.returnedAt).getTime()) < 60000) ||
              p.notes?.includes(ret.productName) ||
              (p.notes?.includes("due") && p.notes?.includes("Return"))
            ),
        );
        if (foundIdx !== -1) {
          matchedPaymentIndices.add(foundIdx);
        } else {
          payments.push({
            amount: -dueDed,
            paymentMode: "reduce_due",
            notes:
              ret.notes ||
              `[Return Due Deduction] Deducted ${formatRupee(dueDed)} for ${ret.quantity}x ${ret.productName}`,
            type: "return_due_deduction",
            recordedAt: ret.returnedAt || bill.createdAt,
            recordedBy: (ret.recordedBy as "owner" | "staff") || "owner",
          });
        }
      }

      const totalVal =
        ret.totalRefundAmount || ret.quantity * (ret.unitCost || 0);
      const supplierCredit = Math.max(0, totalVal - dueDed);
      if (supplierCredit > 0 && ret.refundMode === "reduce_due") {
        const foundCreditIdx = payments.findIndex(
          (p, idx) =>
            !matchedPaymentIndices.has(idx) &&
            p.type === "supplier_credit" &&
            Math.abs(Math.abs(p.amount) - supplierCredit) < 0.01 &&
            (
              (ret.returnNumber && p.notes?.includes(ret.returnNumber)) ||
              (ret.returnedAt &&
                p.recordedAt &&
                Math.abs(new Date(p.recordedAt).getTime() - new Date(ret.returnedAt).getTime()) < 60000) ||
              p.notes?.includes(ret.productName)
            ),
        );
        if (foundCreditIdx !== -1) {
          matchedPaymentIndices.add(foundCreditIdx);
        } else {
          payments.push({
            amount: supplierCredit,
            paymentMode: "credit",
            notes: `[Supplier Balance Credit] Credited ${formatRupee(supplierCredit)} from return of ${ret.quantity}x ${ret.productName}`,
            type: "supplier_credit",
            recordedAt: ret.returnedAt || bill.createdAt,
            recordedBy: (ret.recordedBy as "owner" | "staff") || "owner",
          });
        }
      }
    });

    return payments.filter((p) => (Number(p.amount) || 0) !== 0);
  }, [bill, returnEvents]);

  const waInfo = useMemo(() => {
    if (!bill?.supplierPhone) {
      return { url: null, isPrefilled: false, title: "Open WhatsApp chat" };
    }

    const billStatus = getBillStatus(bill);
    const isCompleted =
      billStatus.statusKey === "completed" ||
      bill.settlementMode === "completed" ||
      (bill.paymentStatus === "paid" && bill.stockAllocated !== false) ||
      (bill.amountPending <= 0 && bill.stockAllocated !== false);
    const hasPendingDelivery = !isCompleted && bill.stockAllocated === false;
    const hasPendingPayment = !isCompleted && bill.amountPending > 0;

    // Completed / settled bills open a clean blank WhatsApp chat
    if (isCompleted || (!hasPendingDelivery && !hasPendingPayment)) {
      return {
        url: getWhatsAppUrl(bill.supplierPhone),
        isPrefilled: false,
        title: "Open WhatsApp chat",
      };
    }

    const itemsSummary = (bill.items || [])
      .map((item) => {
        const qty = (item.quantityForSell || 0) + (item.quantityForUse || 0);
        return `${item.productName} (${qty > 0 ? qty : 1} pcs @ ${formatRupee(item.purchaseCost)})`;
      })
      .join(", ");

    const reminderMode: "delivery" | "advance" | "payment_due" = hasPendingDelivery
      ? bill.amountPending > 0
        ? "advance"
        : "delivery"
      : "payment_due";

    return {
      url: getSupplierWhatsAppReminderUrl({
        phone: bill.supplierPhone,
        supplierName: bill.supplierName,
        salonName: salonName || "our salon",
        poNumber: bill.purchaseOrderNumber,
        dealerInvoiceNumber: bill.dealerInvoiceNumber,
        deliveryDate: hasPendingDelivery ? bill.expectedDeliveryDate : undefined,
        deliveryTime: hasPendingDelivery ? bill.deliveryTime : undefined,
        dueDate: hasPendingPayment ? bill.dueDate : undefined,
        totalAmount: bill.totalAmount,
        amountPaid: bill.amountPaid,
        amountPending: bill.amountPending,
        itemsSummary,
        items: bill.items,
        mode: reminderMode,
        isAdvance: hasPendingDelivery,
      }),
      isPrefilled: true,
      title: hasPendingDelivery
        ? "Ask supplier for delivery / dispatch update via WhatsApp"
        : "Message supplier about pending bill payment via WhatsApp",
    };
  }, [bill, salonName]);

  if (!isOpen || !bill) return null;

  const dueAmount = Math.max(0, bill.amountPending);
  const isDue = dueAmount > 0;
  const isPaid = bill.paymentStatus === "paid" || dueAmount <= 0;
  const isPartial = !isPaid && bill.amountPaid > 0;

  const hasReturns = returnEvents.length > 0;

  const totalDueDeductions = returnEvents.reduce(
    (sum, r) => sum + (r.amountDeductedFromDue || 0),
    0,
  );

  const totalSupplierCredits = returnEvents.reduce((sum, r) => {
    if (r.refundMode !== "reduce_due") return sum;
    const due = r.amountDeductedFromDue || 0;
    const total = r.totalRefundAmount || (r.quantity * (r.unitCost || 0));
    return sum + Math.max(0, total - due);
  }, 0);

  // Initial payment made at order creation (FIXED to order placement)
  const initialPayment =
    (resolvedPayments || []).find((p) => p.type === "initial") ||
    (resolvedPayments || []).find((p) => p.type === "full_payment") ||
    (resolvedPayments || []).find(
      (p) =>
        p.type !== "settlement" &&
        p.type !== "supplier_credit_applied" &&
        p.type !== "return_due_deduction" &&
        p.type !== "supplier_credit" &&
        p.type !== "refund" &&
        p.paymentMode !== "reduce_due" &&
        p.paymentMode !== "credit" &&
        p.amount > 0,
    );

  // Settlement payments (cash / upi / card / bank_transfer payments made after order creation)
  const settlementPayments = (resolvedPayments || []).filter(
    (p) =>
      (p.type === "settlement" ||
        (p !== initialPayment && p.type === "full_payment")) &&
      p.amount > 0 &&
      p.paymentMode !== "credit" &&
      p.paymentMode !== "reduce_due",
  );

  const totalSettlementPaid = settlementPayments.reduce(
    (sum, p) => sum + p.amount,
    0,
  );

  const initialAmountPaid =
    initialPayment && typeof initialPayment.amount === "number"
      ? initialPayment.amount
      : Math.max(0, (bill.amountPaid || 0) - totalSettlementPaid);

  const initialPaymentMode = initialPayment?.paymentMode || bill.paymentMode;

  const itemsTotalCost =
    bill.items && bill.items.length > 0
      ? bill.items.reduce((sum, item) => {
        const qty = (item.quantityForSell || 0) + (item.quantityForUse || 0);
        return sum + item.purchaseCost * (qty > 0 ? qty : 1);
      }, 0)
      : bill.totalAmount;

  // Total Credit Applied (from supplier credit)
  const paymentsCreditApplied = (resolvedPayments || [])
    .filter(
      (p) =>
        (p.type === "supplier_credit_applied" ||
          (p.type === "supplier_credit" &&
            p.amount > 0 &&
            (p.notes?.includes("Credit Applied") ||
              p.notes?.includes("used from supplier credit")))) &&
        p.amount > 0,
    )
    .reduce((sum, p) => sum + p.amount, 0);

  const ledgerCreditApplied =
    bill.ledgerAdjustment && Number(bill.ledgerAdjustment) > 0
      ? Number(bill.ledgerAdjustment)
      : 0;

  const totalCreditApplied = Math.max(paymentsCreditApplied, ledgerCreditApplied);
  const oldDuesPaid =
    bill.ledgerAdjustment && Number(bill.ledgerAdjustment) < 0
      ? Math.abs(Number(bill.ledgerAdjustment))
      : 0;

  const initials = bill.supplierName
    ? bill.supplierName
      .split(" ")
      .map((n) => n[0])
      .slice(0, 2)
      .join("")
      .toUpperCase()
    : "S";

  const billStatus = getBillStatus(bill);
  const isCompleted =
    billStatus.statusKey === "completed" ||
    bill.settlementMode === "completed" ||
    (bill.paymentStatus === "paid" && bill.stockAllocated !== false) ||
    (dueAmount <= 0 && bill.stockAllocated !== false);

  const hasPendingDelivery = !isCompleted && bill.stockAllocated === false;
  const isAdvance =
    !isCompleted &&
    (bill.settlementMode === "advance" ||
      bill.stockAllocated === false ||
      Boolean(bill.expectedDeliveryDate) ||
      Boolean(bill.notes && /advance/i.test(bill.notes)));

  const deliveryTarget = hasPendingDelivery
    ? bill.expectedDeliveryDate
    : undefined;
  const deliveryUrgency = deliveryTarget
    ? getBookingUrgency(deliveryTarget)
    : null;
  const isDeliveryToday =
    hasPendingDelivery && deliveryUrgency?.tone === "today";
  const isDeliveryOverdue =
    hasPendingDelivery && deliveryUrgency?.tone === "overdue";

  const hasPendingDue = !isCompleted && dueAmount > 0;
  const dueTarget = hasPendingDue ? bill.dueDate : undefined;
  const dueUrgency = dueTarget ? getBookingUrgency(dueTarget) : null;
  const isDueToday = hasPendingDue && dueUrgency?.tone === "today";
  const isDueOverdue = hasPendingDue && dueUrgency?.tone === "overdue";

  const getPaymentBadge = (
    p: DashboardPurchaseOrderPayment,
    idx: number,
    total: number,
  ) => {
    const isCreditApplied = Boolean(
      p.type === "supplier_credit_applied" ||
      (p.type === "supplier_credit" && p.amount != null && p.amount > 0 && (
        p.notes?.includes("Credit Applied") ||
        p.notes?.includes("used from supplier credit")
      )) ||
      (p.paymentMode === "credit" && (p.notes?.includes("Credit Applied") || p.notes?.includes("used from supplier credit")))
    );

    if (isCreditApplied) {
      return {
        label: "Supplier Credit Applied",
        style: "bg-teal-50 text-teal-800 border-teal-200/90",
      };
    }

    if (p.type === "supplier_credit") {
      return {
        label: "Return (Supplier Credit)",
        style: "bg-emerald-50 text-emerald-800 border-emerald-200/90",
      };
    }
    if (p.type === "return_due_deduction" || p.paymentMode === "reduce_due") {
      return {
        label: "Return (Due Deducted)",
        style: "bg-purple-50 text-purple-800 border-purple-200/90",
      };
    }
    if (p.type === "refund") {
      return {
        label: "Refund",
        style: "bg-rose-50 text-rose-800 border-rose-200/90",
      };
    }
    if (p.amount != null && p.amount < 0) {
      return {
        label: "Refund / Deduction",
        style: "bg-rose-50 text-rose-800 border-rose-200/90",
      };
    }
    if (p.type === "full_payment") {
      return {
        label: "Full Payment",
        style: "bg-galla-teal/10 text-galla-teal border-galla-teal/20",
      };
    }
    if (p.type === "settlement") {
      return {
        label: "Settlement",
        style: "bg-emerald-50 text-emerald-800 border-emerald-200/90",
      };
    }

    const isAdvanceOrder =
      bill.settlementMode === "advance" ||
      bill.stockAllocated === false ||
      Boolean(bill.expectedDeliveryDate);

    if (p.type === "initial") {
      return {
        label: isAdvanceOrder ? "Advance" : "Partial Paid",
        style: "bg-amber-50 text-amber-800 border-amber-200/90",
      };
    }

    if (
      idx === 0 &&
      total === 1 &&
      isPaid &&
      !isAdvanceOrder
    ) {
      return {
        label: "Full Payment",
        style: "bg-galla-teal/10 text-galla-teal border-galla-teal/20",
      };
    }

    if (idx === 0) {
      return {
        label: isAdvanceOrder ? "Advance" : "Initial / Stock In",
        style: "bg-amber-50 text-amber-800 border-amber-200/90",
      };
    }

    if (idx === total - 1 && isPaid) {
      return {
        label: "Full Settlement",
        style: "bg-emerald-50 text-emerald-800 border-emerald-200/90",
      };
    }

    if (isDue) {
      return {
        label: "Partial",
        style: "bg-amber-50 text-amber-800 border-amber-200/90",
      };
    }

    return {
      label: "Full Payment",
      style: "bg-galla-teal/10 text-galla-teal border-galla-teal/20",
    };
  };

  const latestPayment =
    resolvedPayments.length > 0
      ? resolvedPayments[resolvedPayments.length - 1]
      : null;
  const latestPaymentDate = formatDateTime(
    latestPayment?.recordedAt || bill.createdAt,
  );

  const hasMultipleProducts = (bill.items?.length || 0) > 1;
  const totalUnits = (bill.items || []).reduce(
    (sum, item) =>
      sum + (item.quantityForSell || 0) + (item.quantityForUse || 0),
    0,
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      className={`fixed inset-0 ${zIndex} bg-galla-paper flex flex-col overflow-y-auto font-sans text-galla-ink animate-in fade-in duration-200`}
    >
      {/* ======================================================== */}
      {/* TOP STICKY HEADER                                        */}
      {/* TOP HEADER (Sticky)                                      */}
      {/* ======================================================== */}
      <header className="sticky top-0 z-20 bg-galla-surface/95 backdrop-blur-md border-b border-galla-line px-4 sm:px-6 py-3.5 flex items-center justify-between gap-4 shrink-0 shadow-2xs">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onClose}
            className="h-9 w-9 rounded-[6px] bg-galla-surface border border-galla-line hover:bg-galla-paper flex items-center justify-center text-galla-ink shadow-2xs transition-all cursor-pointer shrink-0"
            title="Back to purchase orders"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-[17px] font-bold text-galla-ink tracking-tight">
                Bill #{formatDisplayNumber(bill.purchaseOrderNumber)}
              </h1>
              <StatusPill
                status={billStatus.pillStatus}
                customLabel={billStatus.label}
              />
            </div>
            <p className="text-[12px] text-galla-ink-soft truncate">
              Purchase Bill &bull; {formatDateTime(bill.createdAt || bill.invoiceDate) || "Recorded"} &bull;{" "}
              {bill.dealerInvoiceNumber ? `Vendor Inv: #${bill.dealerInvoiceNumber}` : "Direct Stock In"}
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
      </header>

      {/* ======================================================== */}
      {/* MAIN TWO-COLUMN LAYOUT                                   */}
      {/* ======================================================== */}
      <div className="max-w-7xl w-full mx-auto p-4 sm:p-6 grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_420px] gap-6 items-start flex-1">
        {/* ====================================================== */}
        {/* LEFT COLUMN: SUPPLIER, TIMELINE, ITEMS & RETURNS       */}
        {/* ====================================================== */}
        <main className="space-y-6 min-w-0 order-1">
          {/* Card 1: Supplier Details */}
          <section className="bg-galla-surface border border-galla-line rounded-[8px] p-5 shadow-xs space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Truck className="h-4 w-4 text-galla-teal" />
                <h2 className="text-[14px] font-bold text-galla-ink uppercase tracking-wider">
                  Supplier Details
                </h2>
              </div>
              <div className="text-[12px] text-galla-ink-soft">
                {bill.dealerInvoiceNumber
                  ? `Vendor Inv: #${bill.dealerInvoiceNumber}`
                  : "Direct Stock In"}
              </div>
            </div>

            <div className="p-4 bg-galla-paper/40 border border-galla-line/70 rounded-[6px] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-3.5">
                <div className="h-12 w-12 rounded-full bg-galla-teal-soft border border-galla-teal/30 flex items-center justify-center text-galla-teal font-bold text-[16px] shrink-0">
                  {initials}
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-bold text-[16px] text-galla-ink">
                      {bill.supplierName}
                    </span>
                    {bill.supplierCompany && (
                      <span className="inline-flex items-center gap-1 text-[11.5px] px-2 py-0.5 rounded-[4px] bg-galla-surface border border-galla-line text-galla-ink-soft">
                        <Building2 className="h-3 w-3" />
                        <span>{bill.supplierCompany}</span>
                      </span>
                    )}
                    {bill.supplierGstin && (
                      <span className="inline-flex items-center text-[11px] font-mono px-2 py-0.5 rounded-[4px] bg-galla-teal-soft text-galla-teal border border-galla-teal/20">
                        GSTIN: {bill.supplierGstin}
                        {(() => {
                          const st = getGstStateInfo(extractGstStateCode(bill.supplierGstin));
                          return st ? ` (${st.name})` : "";
                        })()}
                      </span>
                    )}
                  </div>
                  {bill.supplierPhone ? (
                    <div className="tabular-nums text-[13px] text-galla-ink-soft mt-0.5 flex items-center gap-1.5">
                      <Phone className="h-3.5 w-3.5 text-galla-teal" />
                      <span>{bill.supplierPhone}</span>
                    </div>
                  ) : (
                    <div className="text-[12px] text-galla-ink-soft/70 italic mt-0.5">
                      No phone number recorded
                    </div>
                  )}
                </div>
              </div>

              {bill.supplierPhone && (
                <div className="flex items-center gap-2 shrink-0">
                  <a
                    href={`tel:${bill.supplierPhone.replace(/\D/g, "")}`}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[5px] text-[12.5px] font-medium bg-galla-surface text-galla-ink border border-galla-line hover:border-galla-teal hover:text-galla-teal transition-all shadow-2xs"
                    title={`Call ${bill.supplierName}`}
                  >
                    <Phone className="h-3.5 w-3.5 text-galla-teal" />
                    <span>Call</span>
                  </a>
                  {waInfo.url && (
                    <a
                      href={waInfo.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[5px] text-[12.5px] font-medium bg-emerald-50 text-emerald-800 border border-emerald-300 hover:bg-emerald-100 transition-all shadow-2xs"
                      title={waInfo.title}
                    >
                      <MessageSquare className="h-3.5 w-3.5 text-emerald-700" />
                      <span>{waInfo.isPrefilled ? "WhatsApp Msg" : "WhatsApp"}</span>
                    </a>
                  )}
                </div>
              )}
            </div>
          </section>

          {/* Card 2: Timeline & Status Tracking */}
          <section className="bg-galla-surface border border-galla-line rounded-[8px] p-5 shadow-xs space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Calendar className="h-4 w-4 text-galla-teal" />
                <h2 className="text-[14px] font-bold text-galla-ink uppercase tracking-wider">
                  Timeline &amp; Status Tracking
                </h2>
              </div>
              <div className="text-[12px] text-galla-ink-soft font-medium">
                {isCompleted
                  ? "Completed"
                  : bill.settlementMode === "pending"
                    ? "Pending / Payment Due"
                    : isAdvance
                      ? "Advance Order"
                      : "Completed"}
              </div>
            </div>

            {/* 3 Status/Timeline Blocks */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {/* Block 1: Bill Date & Recording Info */}
              <div className="p-3.5 bg-galla-paper/40 border border-galla-line/70 rounded-[6px] space-y-1">
                <span className="text-[11.5px] font-medium text-galla-ink-soft flex items-center gap-1">
                  <Calendar className="h-3.5 w-3.5 text-galla-teal" />
                  <span>Bill Date</span>
                </span>
                <div className="text-[13px] font-bold text-galla-ink">
                  {formatDateTime(bill.invoiceDate || bill.createdAt) || "Recorded"}
                </div>
                <div className="text-[11px] text-galla-ink-soft">
                  {bill.createdAt &&
                  bill.invoiceDate &&
                  formatBookingDate(bill.invoiceDate) !== formatBookingDate(bill.createdAt)
                    ? `Logged: ${formatBookingDate(bill.createdAt)}`
                    : bill.recordedBy
                      ? `Recorded by ${bill.recordedBy}`
                      : "Recorded in system"}
                </div>
              </div>

              {/* Block 2: Physical Inventory Status */}
              <div className="p-3.5 bg-galla-paper/40 border border-galla-line/70 rounded-[6px] space-y-1">
                <span className="text-[11.5px] font-medium text-galla-ink-soft flex items-center gap-1">
                  <PackageCheck className="h-3.5 w-3.5 text-galla-teal" />
                  <span>Inventory Stock</span>
                </span>
                <div>
                  {bill.stockAllocated ? (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[4px] text-[11.5px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200">
                      <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                      <span>Stock In Inventory</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[4px] text-[11.5px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                      <Clock className="h-3 w-3 text-amber-600" />
                      <span>Awaiting Delivery</span>
                    </span>
                  )}
                </div>
                <div className="text-[11px] text-galla-ink-soft">
                  {bill.stockAllocated ? "Products added to inventory" : "Delivery pending from supplier"}
                </div>
              </div>

              {/* Block 3: Payment Status */}
              <div className={`p-3.5 rounded-[6px] border space-y-1 ${isAdvance && bill.totalAmount === 0
                  ? "bg-amber-50/50 border-amber-200/80"
                  : isPaid
                    ? "bg-emerald-50/50 border-emerald-200/80"
                    : isPartial
                      ? "bg-amber-50/50 border-amber-200/80"
                      : "bg-rose-50/50 border-rose-200/80"
                }`}>
                <span className="text-[11.5px] font-medium text-galla-ink-soft flex items-center gap-1">
                  <Wallet className="h-3.5 w-3.5 text-galla-teal" />
                  <span>Payment Status</span>
                </span>
                <div className="text-[13px] font-bold">
                  {isAdvance && bill.totalAmount === 0 ? (
                    <span className="text-amber-800">
                      Advance Paid ({formatRupee(bill.amountPaid)}) &bull; Price TBD
                    </span>
                  ) : isPaid ? (
                    <span className="text-emerald-800">Fully Settled</span>
                  ) : isPartial ? (
                    <span className="text-amber-800">Partially Paid ({formatRupee(dueAmount)} due)</span>
                  ) : (
                    <span className="text-rose-800">Full Pending ({formatRupee(dueAmount)} due)</span>
                  )}
                </div>
                <div className="text-[11px] text-galla-ink-soft">
                  {latestPaymentDate ? `Last payment: ${latestPaymentDate}` : `Billed: ${formatDateTime(bill.createdAt || bill.invoiceDate)}`}
                </div>
              </div>
            </div>

            {/* Delivery / Due Date Alerts & Targets */}
            {(isDeliveryToday || isDeliveryOverdue || isDueToday || isDueOverdue || deliveryTarget || (hasPendingDue && bill.dueDate)) && (
              <div className="p-3.5 bg-galla-paper/40 border border-galla-line/80 rounded-[6px] space-y-2">
                {/* Urgent badges */}
                <div className="flex items-center gap-2 flex-wrap">
                  {isDeliveryToday && (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[4px] text-[11.5px] font-bold bg-rose-100 text-rose-800 border border-rose-300">
                      <Clock className="h-3.5 w-3.5 text-rose-700 shrink-0" />
                      <span>Delivery Expected Today</span>
                    </span>
                  )}
                  {isDeliveryOverdue && (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[4px] text-[11.5px] font-bold bg-red-100 text-red-800 border border-red-300">
                      <AlertCircle className="h-3.5 w-3.5 text-red-700 shrink-0" />
                      <span>Delivery Overdue</span>
                    </span>
                  )}
                  {isDueToday && (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[4px] text-[11.5px] font-bold bg-rose-100 text-rose-800 border border-rose-300">
                      <Clock className="h-3.5 w-3.5 text-rose-700 shrink-0" />
                      <span>Payment Due Today</span>
                    </span>
                  )}
                  {isDueOverdue && (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[4px] text-[11.5px] font-bold bg-red-100 text-red-800 border border-red-300">
                      <AlertCircle className="h-3.5 w-3.5 text-red-700 shrink-0" />
                      <span>Payment Overdue</span>
                    </span>
                  )}
                </div>

                {/* Date tracking & edit actions */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-[12.5px] pt-1">
                  {hasPendingDelivery && (
                    <div className="flex items-center gap-2">
                      <Clock className="h-4 w-4 text-galla-teal shrink-0" />
                      <span>
                        Expected Arrival:{" "}
                        <strong className="text-galla-ink">
                          {deliveryTarget ? formatBookingDate(deliveryTarget) : "Not set"}
                        </strong>
                        {bill.deliveryTime ? ` at ${formatAppointmentTime(bill.deliveryTime)}` : ""}
                      </span>
                      {onOpenReschedule && (
                        <button
                          type="button"
                          onClick={() => onOpenReschedule(bill, "delivery")}
                          className="text-[11.5px] font-medium text-galla-teal hover:underline cursor-pointer ml-1"
                        >
                          {deliveryTarget ? "Edit" : "+ Set Date"}
                        </button>
                      )}
                    </div>
                  )}

                  {hasPendingDue && (
                    <div className="flex items-center gap-2">
                      <Calendar className="h-4 w-4 text-amber-700 shrink-0" />
                      <span>
                        Payment Due:{" "}
                        <strong className="text-galla-ink">
                          {bill.dueDate ? formatBookingDate(bill.dueDate) : "Not set"}
                        </strong>
                      </span>
                      {onOpenReschedule && (
                        <button
                          type="button"
                          onClick={() => onOpenReschedule(bill, "due_date")}
                          className="text-[11.5px] font-medium text-amber-800 hover:underline cursor-pointer ml-1"
                        >
                          {bill.dueDate ? "Edit" : "+ Set Due Date"}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}
          </section>

          {/* Card 3: Stock Items Purchased */}
          <section className="bg-galla-surface border border-galla-line rounded-[8px] p-5 shadow-xs space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Package className="h-4 w-4 text-galla-teal" />
                <h2 className="text-[14px] font-bold text-galla-ink uppercase tracking-wider">
                  Stock Items Purchased
                </h2>
              </div>
              <div className="text-[12px] text-galla-ink-soft">
                {bill.items?.length || 0} {bill.items?.length === 1 ? "Product" : "Products"} &bull; {totalUnits} {totalUnits === 1 ? "Unit" : "Units"}
              </div>
            </div>

            <div className="space-y-2.5">
              {bill.items && bill.items.length > 0 ? (
                bill.items.map((item, idx) => {
                  const purchasedQty = (item.quantityForSell || 0) + (item.quantityForUse || 0) || 1;
                  const itemReturnRecords = returnEvents.filter(
                    (ret) =>
                      ret.productId === item.productId ||
                      (ret.productName && ret.productName.toLowerCase() === item.productName.toLowerCase()),
                  );
                  const isReplacementReturn = (ret: any) =>
                    ret.refundMode === "replacement_pending";

                  const replacedQty = itemReturnRecords.length > 0
                    ? itemReturnRecords
                      .filter((ret) => isReplacementReturn(ret))
                      .reduce((sum, r) => sum + (r.quantity || 0), 0)
                    : (item.replacedQuantity || 0);

                  const returnedQty = itemReturnRecords.length > 0
                    ? itemReturnRecords
                      .filter((ret) => !isReplacementReturn(ret))
                      .reduce((sum, r) => sum + (r.quantity || 0), 0)
                    : (item.returnedQuantity || 0);

                  const isFullyReturned = returnedQty >= purchasedQty;
                  const remainingReturnable = Math.max(0, purchasedQty - returnedQty - replacedQty);
                  const canReturnGoodStock =
                    bill.stockAllocated !== false &&
                    !item.isReplacement &&
                    remainingReturnable > 0 &&
                    Boolean(item.productId);

                  return (
                    <div
                      key={idx}
                      className="p-4 bg-galla-paper/30 border border-galla-line/80 rounded-[6px] flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:border-galla-teal/40 transition-colors"
                    >
                      <div className="space-y-1.5 min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <div className="h-7 w-7 rounded-[5px] bg-blue-50 border border-blue-200 flex items-center justify-center text-blue-700 shrink-0">
                            <Package className="h-3.5 w-3.5" />
                          </div>
                          <span
                            className={`font-semibold text-[14.5px] ${isFullyReturned ? "text-galla-ink-soft line-through" : "text-galla-ink"}`}
                          >
                            {item.productName}
                          </span>
                          {returnedQty > 0 && (
                            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-[4px] bg-rose-50 text-rose-700 border border-rose-200">
                              {returnedQty} Returned
                            </span>
                          )}
                          {replacedQty > 0 && (
                            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-[4px] bg-blue-50 text-blue-700 border border-blue-200">
                              {replacedQty} Replaced
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-2 text-[12px] text-galla-ink-soft flex-wrap pl-9">
                          <span className="inline-flex items-center gap-1 bg-galla-paper px-2 py-0.5 rounded-[4px] border border-galla-line/70 text-galla-ink font-medium">
                            <span className="text-galla-ink-soft text-[11px]">Price:</span>
                            <strong className="tabular-nums text-galla-ink">
                              {isAdvance && item.purchaseCost === 0 && !item.isReplacement
                                ? "TBD"
                                : formatRupee(item.purchaseCost)}
                            </strong>
                          </span>

                          <span className="inline-flex items-center gap-1 bg-galla-paper px-2 py-0.5 rounded-[4px] border border-galla-line/70 text-galla-ink font-medium">
                            <span className="text-galla-ink-soft text-[11px]">Qty:</span>
                            <strong className="tabular-nums text-galla-ink">{purchasedQty} pcs</strong>
                          </span>

                          {item.hsnCode && (
                            <span className="inline-flex items-center gap-1 bg-galla-paper px-2 py-0.5 rounded-[4px] border border-galla-line/70 text-galla-ink font-mono text-[11px]">
                              HSN: {item.hsnCode}
                            </span>
                          )}

                          {item.quantityForSell > 0 && item.quantityForUse > 0 && (
                            <span className="text-[11.5px] text-galla-ink-soft">
                              ({item.quantityForSell} retail + {item.quantityForUse} salon)
                            </span>
                          )}

                          {Boolean(item.gstPercent && item.gstPercent > 0 && (item.gstAmount ?? 0) > 0) && (
                            <span className="inline-flex items-center gap-1 bg-amber-50/80 px-2 py-0.5 rounded-[4px] border border-amber-200/80 text-amber-900 text-[11px] font-medium tabular-nums">
                              {item.gstTaxType === "igst"
                                ? `IGST ${item.igstPercent ?? item.gstPercent}% (${formatRupee(item.igstAmount || item.gstAmount || 0)})`
                                : item.gstTaxType === "cgst_sgst"
                                  ? `CGST ${item.cgstPercent ?? item.gstPercent! / 2}% + ${bill.gstBreakdown?.usesUtgst ? "UTGST" : "SGST"} ${item.sgstPercent ?? item.gstPercent! / 2}% (${formatRupee(item.gstAmount || 0)})`
                                  : `GST ${item.gstPercent}%${item.gstIncluded ? " (incl.)" : ""}`}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="text-right shrink-0 pl-9 sm:pl-0 flex sm:flex-col items-center sm:items-end justify-between gap-2">
                        <div>
                          <div className="text-[11px] text-galla-ink-soft font-medium">Line Total</div>
                          <div className="text-[16px] font-bold text-galla-ink tabular-nums">
                            {formatRupee(purchasedQty * item.purchaseCost)}
                          </div>
                          <div className="text-[11.5px] text-galla-ink-soft tabular-nums">
                            {purchasedQty} &times; {formatRupee(item.purchaseCost)}
                          </div>
                        </div>
                        {canReturnGoodStock && (
                          <button
                            type="button"
                            onClick={() => {
                              setReturnError(null);
                              setReturnSuccessMsg(null);
                              setReturnTarget({
                                productId: String(item.productId),
                                productName: item.productName,
                                maxQty: remainingReturnable,
                                unitCost: item.purchaseCost,
                              });
                              setReturnQty(1);
                              setDeductFromDue(dueAmount > 0);
                              setReturnPaymentMode("credit");
                              setReturnNotes("");
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[5px] border border-galla-line bg-galla-surface hover:border-galla-teal hover:text-galla-teal text-galla-ink text-[11.5px] font-medium transition-colors cursor-pointer"
                          >
                            <RotateCcw className="h-3 w-3" />
                            <span>Return Stock</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              ) : (
                <div className="p-4 text-[13px] text-galla-ink-soft flex items-center justify-between">
                  <span>Stock In Products</span>
                  <span className="text-[15px] font-semibold text-galla-ink tabular-nums">
                    {formatRupee(itemsTotalCost)}
                  </span>
                </div>
              )}

              {returnSuccessMsg && (
                <div className="p-3 rounded-[6px] bg-emerald-50 border border-emerald-200 text-emerald-900 text-[12.5px] font-medium flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                  <span>{returnSuccessMsg}</span>
                </div>
              )}

              {returnTarget && (
                <div className="p-4 rounded-[6px] border border-galla-teal/40 bg-galla-paper/50 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h4 className="text-[13px] font-bold text-galla-ink">
                        Return Sealed Stock to Supplier — {returnTarget.productName}
                      </h4>
                      <p className="text-[11.5px] text-galla-ink-soft">
                        Deducts undamaged retail pieces from shelf stock and updates supplier dues/credits ({returnTarget.maxQty} max on this bill).
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={returnSubmitting}
                      onClick={() => {
                        setReturnTarget(null);
                        setReturnError(null);
                      }}
                      className="p-1 text-galla-ink-soft hover:text-galla-ink cursor-pointer"
                      aria-label="Cancel stock return"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>

                  {returnError && (
                    <div
                      role="alert"
                      className="p-2.5 rounded-[5px] bg-red-50 border border-red-200 text-red-900 text-[12px] font-medium"
                    >
                      {returnError}
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11.5px] font-medium text-galla-ink mb-1">
                        Quantity to Return (pcs)
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={returnTarget.maxQty}
                        step={1}
                        disabled={returnSubmitting}
                        value={returnQty}
                        onChange={(e) => {
                          const v = parseInt(e.target.value, 10);
                          setReturnQty(Number.isNaN(v) ? 1 : Math.max(1, Math.min(returnTarget.maxQty, v)));
                        }}
                        className="w-full px-3 py-1.5 rounded-[5px] border border-galla-line bg-galla-surface text-[13px] text-galla-ink outline-none focus:border-galla-teal tabular-nums"
                      />
                      <p className="text-[11px] text-galla-ink-soft mt-1 tabular-nums">
                        Return value: <strong className="text-galla-ink">{formatRupee(returnQty * returnTarget.unitCost)}</strong>
                      </p>
                    </div>

                    <div>
                      <label className="block text-[11.5px] font-medium text-galla-ink mb-1">
                        Excess / Refund Mode
                      </label>
                      <select
                        disabled={returnSubmitting}
                        value={returnPaymentMode}
                        onChange={(e) => setReturnPaymentMode(e.target.value as any)}
                        className="w-full px-3 py-1.5 rounded-[5px] border border-galla-line bg-galla-surface text-[13px] text-galla-ink outline-none focus:border-galla-teal"
                      >
                        <option value="credit">Supplier Balance Credit</option>
                        <option value="cash">Cash Refund Received</option>
                        <option value="upi">UPI Refund Received</option>
                        <option value="bank_transfer">Bank Transfer Received</option>
                        <option value="card">Card Refund Received</option>
                      </select>
                    </div>
                  </div>

                  {dueAmount > 0 && (
                    <label className="flex items-center gap-2 text-[12.5px] text-galla-ink cursor-pointer">
                      <input
                        type="checkbox"
                        disabled={returnSubmitting}
                        checked={deductFromDue}
                        onChange={(e) => setDeductFromDue(e.target.checked)}
                        className="rounded border-galla-line accent-galla-teal"
                      />
                      <span>
                        Deduct from pending bill due first ({formatRupee(Math.min(dueAmount, returnQty * returnTarget.unitCost))} of {formatRupee(dueAmount)} due)
                      </span>
                    </label>
                  )}

                  <div>
                    <label className="block text-[11.5px] font-medium text-galla-ink mb-1">
                      Reason / Notes (Optional)
                    </label>
                    <input
                      type="text"
                      maxLength={250}
                      disabled={returnSubmitting}
                      value={returnNotes}
                      onChange={(e) => setReturnNotes(e.target.value)}
                      placeholder="e.g., Overstocked sealed pack returned"
                      className="w-full px-3 py-1.5 rounded-[5px] border border-galla-line bg-galla-surface text-[13px] text-galla-ink outline-none focus:border-galla-teal"
                    />
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-1">
                    <button
                      type="button"
                      disabled={returnSubmitting}
                      onClick={() => {
                        setReturnTarget(null);
                        setReturnError(null);
                      }}
                      className="px-3 py-1.5 rounded-[5px] border border-galla-line bg-galla-surface text-[12px] font-medium text-galla-ink hover:bg-galla-paper cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={returnSubmitting}
                      onClick={async () => {
                        setReturnError(null);
                        setReturnSubmitting(true);
                        try {
                          const res = await returnPurchaseOrderItemAction(
                            bill.id || bill.purchaseOrderNumber,
                            returnTarget.productId,
                            returnQty,
                            "sellStock",
                            "reduce_due",
                            returnNotes.trim() || undefined,
                            {
                              deductFromDue,
                              paymentMode: returnPaymentMode,
                            },
                          );
                          if (!res.success) {
                            setReturnError(res.error || "Failed to return stock to supplier.");
                            return;
                          }
                          const refreshed = await getPurchaseOrderByIdAction(bill.id || bill.purchaseOrderNumber);
                          if (refreshed.success && refreshed.purchaseOrder) {
                            setOverrideBill(refreshed.purchaseOrder);
                          }
                          setReturnSuccessMsg(
                            `Returned ${returnQty}x ${returnTarget.productName} (${formatRupee(returnQty * returnTarget.unitCost)}) to supplier.`,
                          );
                          setReturnTarget(null);
                          router.refresh();
                        } catch {
                          setReturnError("A network error occurred while processing the return.");
                        } finally {
                          setReturnSubmitting(false);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-[5px] bg-galla-teal hover:bg-galla-teal/90 text-white text-[12px] font-semibold cursor-pointer disabled:opacity-50"
                    >
                      {returnSubmitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                      <span>Confirm Stock Return</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Subtotal Row */}
              {hasMultipleProducts && (
                <div className="p-3.5 bg-galla-paper/60 border border-galla-line/80 rounded-[6px] flex items-center justify-between">
                  <span className="text-[13px] font-semibold text-galla-ink">
                    Products Subtotal ({bill.items?.length} Products &bull; {totalUnits} Units)
                  </span>
                  <span className="text-[16px] font-bold text-galla-ink tabular-nums">
                    {formatRupee(itemsTotalCost || bill.totalAmount)}
                  </span>
                </div>
              )}
            </div>
          </section>

          {/* Card 4: Item Returns & Replacements History Log */}
          {hasReturns && (
            <section className="bg-galla-surface border border-rose-200 rounded-[8px] p-5 shadow-xs space-y-4">
              <div className="flex items-center justify-between border-b border-rose-100 pb-3">
                <div className="flex items-center gap-2">
                  <RotateCcw className="h-4 w-4 text-rose-700" />
                  <h2 className="text-[14px] font-bold text-rose-950 uppercase tracking-wider">
                    Item Returns &amp; Replacements ({returnEvents.length})
                  </h2>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  {totalSupplierCredits > 0 && (
                    <span className="text-[11.5px] font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-[4px]">
                      Supplier Credit: +{formatRupee(totalSupplierCredits)}
                    </span>
                  )}
                </div>
              </div>

              <div className="space-y-2.5">
                {returnEvents.map((ret, rIdx) => {
                  const stockTypeBadge = (() => {
                    if (ret.stockType === "sell") {
                      return {
                        label: "Retail Shelf",
                        style: "bg-blue-50 text-blue-700 border-blue-200",
                      };
                    }
                    if (ret.stockType === "use") {
                      return {
                        label: "Salon Use",
                        style: "bg-purple-50 text-purple-700 border-purple-200",
                      };
                    }
                    if (ret.stockType === "defective") {
                      return {
                        label: "Defective Stock",
                        style: "bg-rose-50 text-rose-700 border-rose-200",
                      };
                    }
                    return {
                      label: "Mixed Locations",
                      style: "bg-amber-50 text-amber-700 border-amber-200",
                    };
                  })();

                  const isReplacement = ret.refundMode === "replacement_pending";

                  return (
                    <div
                      key={rIdx}
                      className={`p-3.5 rounded-[6px] border text-[12.5px] space-y-2 ${isReplacement
                          ? "bg-blue-50/20 border-blue-200/80"
                          : "bg-rose-50/30 border-rose-200/80"
                        }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-semibold text-galla-ink text-[13.5px]">
                            {ret.quantity}x {ret.productName}
                          </span>
                          <span
                            className={`text-[11px] font-semibold px-2 py-0.5 rounded-[4px] border ${isReplacement
                                ? "bg-blue-50 text-blue-700 border-blue-200"
                                : "bg-rose-50 text-rose-700 border-rose-200"
                              }`}
                          >
                            {isReplacement ? "Replacement" : "Return"}
                          </span>
                          <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-[4px] border ${stockTypeBadge.style}`}>
                            {stockTypeBadge.label}
                          </span>
                        </div>
                        <span className="tabular-nums text-[11.5px] text-galla-ink-soft shrink-0">
                          {ret.returnedAt ? formatDateTime(ret.returnedAt) : ""}
                        </span>
                      </div>

                      <div className="flex items-center gap-2.5 flex-wrap text-[12px] text-galla-ink-soft">
                        <span>
                          Resolution:{" "}
                          <strong className="text-galla-ink font-medium">
                            {isReplacement
                              ? (() => {
                                const isSalon = ret.notes?.toLowerCase().includes("salon use");
                                const isRetail = ret.notes?.toLowerCase().includes("retail");
                                if (isSalon) return "Replaced with New Stock (Salon Use)";
                                if (isRetail) return "Replaced with New Stock (Retail Shelf)";
                                return "Replaced with New Stock";
                              })()
                              : ret.refundMode === "reduce_due"
                                ? (() => {
                                  const due = ret.amountDeductedFromDue || 0;
                                  const total = ret.totalRefundAmount || (ret.quantity * (ret.unitCost || 0));
                                  const credit = Math.max(0, total - due);
                                  if (due > 0 && credit > 0) {
                                    return `Deducted ${formatRupee(due)} from due + ${formatRupee(credit)} credited to supplier balance`;
                                  }
                                  if (due > 0) {
                                    return `Deducted ${formatRupee(due)} from pending due`;
                                  }
                                  return `Credited ${formatRupee(total)} to supplier balance (Bill was fully paid)`;
                                })()
                                : `Refunded ${formatRupee(ret.totalRefundAmount)} via ${(ret.refundMode || "cash").toUpperCase()}`}
                          </strong>
                        </span>
                        {ret.unitCost > 0 && (
                          <span>
                            &bull; Value:{" "}
                            <span className="tabular-nums font-semibold text-galla-ink">
                              {formatRupee(ret.totalRefundAmount || ret.quantity * ret.unitCost)}
                            </span>{" "}
                            <span className="text-[11px]">
                              ({ret.quantity} &times; {formatRupee(ret.unitCost)})
                            </span>
                          </span>
                        )}
                        {ret.recordedBy && (
                          <span className="capitalize">
                            &bull; By {ret.recordedBy}
                          </span>
                        )}
                      </div>

                      {(() => {
                        const displayNote = ret.notes
                          ? ret.notes
                            .replace(/₹\d+(?:\.\d+)?\s+received\s+via\s+[A-Za-z_-]+(?:\.|\s|$)/gi, "")
                            .replace(/₹\d+(?:\.\d+)?\s+deducted\s+from\s+bill\s+due(?:\.|\s|$)/gi, "")
                            .replace(/₹\d+(?:\.\d+)?\s+added\s+as\s+supplier\s+credit(?:\.|\s|$)/gi, "")
                            .replace(/\[Stock\s+Replaced\]\s*Received[^\n\r.]*(?:\.|$)/gi, "")
                            .replace(/^[\s.,-]+|[\s.,-]+$/g, "")
                            .trim()
                          : "";
                        if (!displayNote) return null;
                        return (
                          <div className="text-[12px] text-galla-ink-soft bg-galla-surface p-2 rounded-[4px] border border-galla-line/60 whitespace-pre-wrap break-words">
                            {formatNoteDisplay(displayNote)}
                          </div>
                        );
                      })()}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Card 5: Internal Remarks / Terms */}
          {bill.notes && (
            <section className="bg-galla-surface border border-galla-line rounded-[8px] p-5 shadow-xs space-y-3">
              <div className="flex items-center gap-2">
                <FileText className="h-4 w-4 text-amber-700" />
                <h2 className="text-[14px] font-bold text-galla-ink uppercase tracking-wider">
                  Notes &amp; Terms
                </h2>
              </div>
              <div className="p-3.5 bg-amber-50/60 border border-amber-200/80 rounded-[6px] text-[12.5px] text-amber-950 leading-relaxed whitespace-pre-wrap break-words">
                {formatNoteDisplay(bill.notes)}
              </div>
            </section>
          )}
        </main>

        {/* ====================================================== */}
        {/* RIGHT COLUMN: FINANCIAL BREAKDOWN, PAYMENTS & ACTIONS   */}
        {/* ====================================================== */}
        <aside className="space-y-6 order-2 lg:sticky lg:top-[76px]">
          {/* Card 1: Bill & Settlement Summary */}
          <section className="bg-galla-surface border border-galla-line rounded-[8px] p-5 shadow-xs space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Receipt className="h-4 w-4 text-galla-teal" />
                <h2 className="text-[14px] font-bold text-galla-ink uppercase tracking-wider">
                  Bill &amp; Settlement
                </h2>
              </div>
              <StatusPill
                status={billStatus.pillStatus}
                customLabel={billStatus.label}
              />
            </div>

            <div className="space-y-2 text-[13px] pt-1">
              {/* GST Tax Breakdown (when GST applies) */}
              {bill.gstBreakdown && bill.gstBreakdown.totalGstAmount > 0 && (
                <GstBreakdownCard
                  supplyType={bill.gstBreakdown.supplyType}
                  usesUtgst={bill.gstBreakdown.usesUtgst}
                  totalTaxableAmount={bill.gstBreakdown.totalTaxableAmount}
                  totalCgstAmount={bill.gstBreakdown.totalCgstAmount}
                  totalSgstAmount={bill.gstBreakdown.totalSgstAmount}
                  totalIgstAmount={bill.gstBreakdown.totalIgstAmount}
                  className="mb-2"
                />
              )}

              {(() => {
                const purchaseBreakdown = buildPurchaseBillBreakdown({
                  itemsTotalCost,
                  totalAmount: bill.totalAmount,
                  initialAmountPaid,
                  initialPaymentMode,
                  settlementPayments,
                  creditApplied: totalCreditApplied,
                  oldDuesPaid,
                  dueDeductions: totalDueDeductions,
                  dueAmount,
                  isAdvancePendingDelivery: bill.stockAllocated === false,
                  amountPaidTotal: bill.amountPaid || 0,
                });

                const h = purchaseBreakdown.highlight;
                const highlightToneClass =
                  h.tone === "emerald"
                    ? "text-emerald-800"
                    : h.tone === "amber"
                      ? "text-amber-900"
                      : h.tone === "rose"
                        ? "text-rose-700"
                        : "text-galla-ink";
                const boxClass = h.boxed
                  ? h.tone === "emerald"
                    ? "bg-emerald-50/70 px-3 py-2 rounded-[6px] border border-emerald-200/80"
                    : h.tone === "amber"
                      ? "bg-amber-50/70 px-3 py-2 rounded-[6px] border border-amber-200/80"
                      : "bg-galla-paper/60 px-3 py-2 rounded-[6px] border border-galla-line"
                  : purchaseBreakdown.rows.length > 0
                    ? "pt-2.5 mt-1 border-t border-galla-line"
                    : "pt-1";

                return (
                  <>
                    {purchaseBreakdown.rows.map((row, idx) => {
                      const labelToneClass =
                        row.tone === "emerald"
                          ? "text-emerald-700 font-medium"
                          : row.tone === "amber"
                            ? "text-amber-800 font-medium"
                            : row.tone === "rose"
                              ? "text-rose-700 font-medium"
                              : row.tone === "muted"
                                ? "text-galla-ink-soft"
                                : "text-galla-ink";
                      const valueToneClass =
                        row.tone === "emerald"
                          ? "text-emerald-700 font-semibold"
                          : row.tone === "amber"
                            ? "text-amber-800 font-semibold"
                            : row.tone === "rose"
                              ? "text-rose-700 font-semibold"
                              : row.bold
                                ? "text-galla-ink font-semibold"
                                : "text-galla-ink font-medium";

                      return (
                        <div
                          key={`${row.label}-${idx}`}
                          className={`flex justify-between items-baseline gap-3 text-[13px] ${
                            row.dividerBefore ? "pt-2 mt-1 border-t border-galla-line/70" : ""
                          }`}
                        >
                          <span className={`inline-flex items-center gap-1.5 ${labelToneClass} ${row.bold ? "font-semibold" : ""}`}>
                            <span>{row.label}</span>
                            {row.badge && (
                              <span className="text-[10.5px] font-medium px-1.5 py-0.2 rounded-[4px] bg-galla-paper text-galla-ink-soft border border-galla-line/60 uppercase">
                                {row.badge}
                              </span>
                            )}
                          </span>
                          <span className={`tabular-nums shrink-0 ${valueToneClass}`}>
                            {row.value}
                          </span>
                        </div>
                      );
                    })}

                    <div
                      className={`flex justify-between items-baseline gap-3 text-[15px] font-bold ${highlightToneClass} ${boxClass}`}
                    >
                      <span>{h.label}</span>
                      <span className="tabular-nums shrink-0">{h.value}</span>
                    </div>

                    {purchaseBreakdown.statusNote && (
                      <div
                        className={`flex items-center gap-1.5 text-[13px] pt-0.5 ${
                          purchaseBreakdown.statusNote.tone === "emerald"
                            ? "text-emerald-700 font-medium"
                            : purchaseBreakdown.statusNote.tone === "amber"
                              ? "text-amber-800 font-medium"
                              : purchaseBreakdown.statusNote.tone === "rose"
                                ? "text-rose-700 font-medium"
                                : "text-galla-ink-soft"
                        }`}
                      >
                        {purchaseBreakdown.statusNote.tone === "emerald" && (
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                        )}
                        <span>{purchaseBreakdown.statusNote.text}</span>
                      </div>
                    )}
                  </>
                );
              })()}
            </div>
          </section>

          {/* Card 2: Payment History Log */}
          {resolvedPayments.length > 0 && (
            <section className="bg-galla-surface border border-galla-line rounded-[8px] p-5 shadow-xs space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Wallet className="h-4 w-4 text-galla-teal" />
                  <h2 className="text-[14px] font-bold text-galla-ink uppercase tracking-wider">
                    Payment History
                  </h2>
                </div>
                <span className="text-[12px] text-galla-ink-soft font-semibold">
                  {resolvedPayments.length} {resolvedPayments.length === 1 ? "entry" : "entries"}
                </span>
              </div>

              <div className="space-y-2">
                {resolvedPayments.map((p, pIdx) => {
                  const badge = getPaymentBadge(p, pIdx, resolvedPayments.length);
                  const isCreditApplied = Boolean(
                    p.type === "supplier_credit_applied" ||
                    (p.type === "supplier_credit" && p.amount != null && p.amount > 0 && (
                      p.notes?.includes("Credit Applied") ||
                      p.notes?.includes("used from supplier credit")
                    )) ||
                    (p.paymentMode === "credit" && (p.notes?.includes("Credit Applied") || p.notes?.includes("used from supplier credit")))
                  );
                  const isReturnCredit = p.type === "supplier_credit" && !isCreditApplied;
                  const isDueDeduction = p.type === "return_due_deduction" || (!isReturnCredit && !isCreditApplied && p.paymentMode === "reduce_due");
                  const isNegative = (p.amount != null && p.amount < 0) || p.type === "refund";

                  return (
                    <div
                      key={pIdx}
                      className="p-3 bg-galla-paper/30 border border-galla-line/70 rounded-[6px] space-y-1.5 text-[12.5px]"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-[4px] border ${badge.style}`}>
                            {badge.label}
                          </span>
                          <span
                            className={`font-bold tabular-nums ${
                              isCreditApplied
                                ? "text-teal-700"
                                : isReturnCredit
                                ? "text-emerald-700"
                                : isDueDeduction
                                ? "text-purple-700"
                                : isNegative
                                ? "text-rose-700"
                                : "text-galla-ink"
                            }`}
                          >
                            {isCreditApplied
                              ? formatRupee(Math.abs(p.amount))
                              : isReturnCredit
                              ? `+${formatRupee(Math.abs(p.amount))}`
                              : isDueDeduction
                              ? `-${formatRupee(Math.abs(p.amount))}`
                              : formatRupee(p.amount)}
                          </span>
                        </div>
                        <span className="text-[11px] text-galla-ink-soft tabular-nums">
                          {formatDateTime(p.recordedAt) || formatDateTime(bill.createdAt)}
                        </span>
                      </div>

                      <div className="text-[11.5px] text-galla-ink-soft flex items-center gap-2 flex-wrap">
                        {isCreditApplied ? (
                          <span className="text-teal-700 font-medium">applied from supplier credit</span>
                        ) : isReturnCredit ? (
                          <span className="text-emerald-700 font-medium">credited to supplier balance</span>
                        ) : isDueDeduction ? (
                          <span className="text-purple-700 font-medium">adjusted in bill due</span>
                        ) : (
                          <span>
                            via <strong className="uppercase text-galla-ink">{p.paymentMode}</strong>
                          </span>
                        )}
                        {p.recordedBy && <span>&bull; Recorded by {p.recordedBy}</span>}
                      </div>

                      {p.notes && (
                        <div className="text-[11.5px] text-galla-ink-soft bg-galla-surface p-2 rounded-[4px] border border-galla-line/50 mt-1 whitespace-pre-wrap break-words">
                          {formatNoteDisplay(p.notes)}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Card 3: Action Buttons */}
          <section className="bg-galla-surface border border-galla-line rounded-[8px] p-5 shadow-xs space-y-3">
            <div className="text-[12px] text-galla-ink-soft pb-1">
              {bill.stockAllocated === false ? (
                <span className="text-amber-800 font-medium">
                  Advance paid ({formatRupee(bill.amountPaid)}) &bull; Delivery awaiting completion
                </span>
              ) : isDue ? (
                <span className="text-amber-800 font-medium">
                  Supplier has {formatRupee(dueAmount)} remaining due
                </span>
              ) : (
                <span className="text-emerald-700 font-medium">
                  Bill is fully settled &amp; paid
                </span>
              )}
            </div>

            {/* Primary Action Button */}
            {(isDue || bill.stockAllocated === false) && onOpenPayNow && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenPayNow(bill);
                }}
                className="w-full py-3 rounded-[5px] bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-[14px] shadow-sm transition-all cursor-pointer flex items-center justify-center gap-2"
              >
                <CheckCircle2 className="h-4 w-4" />
                <span>
                  {bill.stockAllocated === false
                    ? "Complete Order & Receive Stock"
                    : isDue
                      ? `Settle Bill (${formatRupee(dueAmount)})`
                      : "Settle Bill"}
                </span>
              </button>
            )}

            {/* Secondary Buttons Row */}
            {onOpenReschedule && (hasPendingDelivery || hasPendingDue) && (
              <div className="flex items-center gap-2">
                {hasPendingDelivery && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenReschedule(bill, "delivery");
                    }}
                    className="flex-1 py-2 rounded-[5px] text-[12.5px] font-medium bg-galla-surface text-galla-ink border border-galla-line hover:border-galla-ink-soft hover:bg-galla-paper/50 transition-colors cursor-pointer text-center"
                  >
                    {deliveryTarget ? "Reschedule Delivery" : "Set Delivery Date"}
                  </button>
                )}

                {hasPendingDue && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenReschedule(bill, "due_date");
                    }}
                    className="flex-1 py-2 rounded-[5px] text-[12.5px] font-medium bg-galla-surface text-galla-ink border border-galla-line hover:border-galla-ink-soft hover:bg-galla-paper/50 transition-colors cursor-pointer text-center"
                  >
                    {bill.dueDate ? "Change Due Date" : "Set Due Date"}
                  </button>
                )}
              </div>
            )}

            <button
              type="button"
              onClick={onClose}
              className="w-full py-2.5 rounded-[5px] border border-galla-line hover:bg-galla-paper text-galla-ink font-semibold text-[13px] transition-colors cursor-pointer"
            >
              Close
            </button>
          </section>
        </aside>
      </div>
    </div>
  );
}
