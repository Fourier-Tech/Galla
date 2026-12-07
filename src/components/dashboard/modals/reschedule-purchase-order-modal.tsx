"use client";

import React, { useState } from "react";
import { DashboardPurchaseOrder } from "@/types/dashboard";
import { reschedulePurchaseOrderAction } from "@/app/dashboard/actions";
import { formatDisplayNumber } from "@/lib/utils";
import { BaseRescheduleModal } from "./base-reschedule-modal";

interface ReschedulePurchaseOrderModalProps {
  po: DashboardPurchaseOrder | null;
  isOpen: boolean;
  mode?: "delivery" | "due_date";
  salonName?: string;
  onClose: () => void;
  onRescheduleSuccess: (updatedPO: DashboardPurchaseOrder) => void;
}

export function ReschedulePurchaseOrderModal({
  po,
  isOpen,
  mode,
  salonName,
  onClose,
  onRescheduleSuccess,
}: ReschedulePurchaseOrderModalProps) {
  if (!isOpen || !po) return null;

  return (
    <ReschedulePurchaseOrderModalContent
      key={`${po.id}-${po.expectedDeliveryDate}-${po.deliveryTime}-${po.dueDate}-${mode}`}
      po={po}
      initialMode={mode}
      salonName={salonName}
      isOpen={isOpen}
      onClose={onClose}
      onRescheduleSuccess={onRescheduleSuccess}
    />
  );
}

function ReschedulePurchaseOrderModalContent({
  po,
  initialMode,
  salonName,
  isOpen,
  onClose,
  onRescheduleSuccess,
}: {
  po: DashboardPurchaseOrder;
  initialMode?: "delivery" | "due_date";
  salonName?: string;
  isOpen: boolean;
  onClose: () => void;
  onRescheduleSuccess: (updatedPO: DashboardPurchaseOrder) => void;
}) {
  const canDoDelivery = Boolean(
    po.expectedDeliveryDate || po.settlementMode === "advance" || po.stockAllocated === false
  );
  const canDoDueDate = po.amountPending > 0 || Boolean(po.dueDate) || po.paymentMode === "credit";

  const resolvedInitialMode: "delivery" | "due_date" =
    initialMode || (canDoDueDate && !canDoDelivery ? "due_date" : "delivery");

  const [activeMode, setActiveMode] = useState<"delivery" | "due_date">(resolvedInitialMode);
  const isDueMode = activeMode === "due_date";

  const currentScheduledDate = isDueMode
    ? po.dueDate
    : po.expectedDeliveryDate;
  const currentTime = isDueMode ? undefined : po.deliveryTime;

  const title = isDueMode
    ? currentScheduledDate
      ? "Reschedule Due Date"
      : "Set Payment Due Date"
    : currentScheduledDate
      ? "Reschedule & Set Time"
      : "Set Delivery Date & Time";

  const currentSlotLabel = isDueMode ? "Current Due Date:" : "Current Booking:";
  const dateLabel = isDueMode ? "Payment Due Date" : "Expected Delivery Date";
  const submitButtonLabel = isDueMode ? "Confirm Due Date" : "Confirm Booking Slot";

  const extraHeaderControl =
    canDoDelivery && canDoDueDate ? (
      <div className="flex items-center p-1 bg-galla-paper/80 border border-galla-line rounded-[6px] text-[12px] font-sans">
        <button
          type="button"
          onClick={() => setActiveMode("delivery")}
          className={`flex-1 py-1 rounded-[4px] font-medium transition-all cursor-pointer ${activeMode === "delivery"
              ? "bg-galla-surface text-galla-ink font-semibold shadow-2xs border border-galla-line"
              : "text-galla-ink-soft hover:text-galla-ink"
            }`}
        >
          Delivery Date
        </button>
        <button
          type="button"
          onClick={() => setActiveMode("due_date")}
          className={`flex-1 py-1 rounded-[4px] font-medium transition-all cursor-pointer ${activeMode === "due_date"
              ? "bg-galla-surface text-galla-ink font-semibold shadow-2xs border border-galla-line"
              : "text-galla-ink-soft hover:text-galla-ink"
            }`}
        >
          Payment Due Date
        </button>
      </div>
    ) : null;

  return (
    <BaseRescheduleModal
      isOpen={isOpen}
      onClose={onClose}
      title={title}
      referenceText={po.dealerInvoiceNumber ? `Invoice #${po.dealerInvoiceNumber}` : `Bill #${formatDisplayNumber(po.purchaseOrderNumber)}`}
      entityName={po.supplierName}
      customerPhone={po.supplierPhone}
      salonName={salonName}
      isSupplier={true}
      isPaymentDue={isDueMode}
      dealerInvoiceNumber={po.dealerInvoiceNumber}
      dueAmount={po.amountPending > 0 ? po.amountPending : undefined}
      totalAmount={po.totalAmount}
      amountPaid={po.amountPaid}
      dueAmountLabel="Due"
      currentSlotLabel={currentSlotLabel}
      currentDate={currentScheduledDate}
      currentTime={currentTime}
      dateLabel={dateLabel}
      initialDate={currentScheduledDate}
      initialTime={currentTime}
      showTimePicker={!isDueMode}
      submitButtonLabel={submitButtonLabel}
      extraHeaderControl={extraHeaderControl}
      onSave={async ({ newDate, newTime }) => {
        let res;
        if (isDueMode) {
          res = await reschedulePurchaseOrderAction({
            purchaseOrderId: po.id,
            dueDate: newDate,
          });
        } else {
          res = await reschedulePurchaseOrderAction({
            purchaseOrderId: po.id,
            expectedDeliveryDate: newDate,
            deliveryTime: newTime?.trim() || undefined,
          });
        }

        if (res.success && res.purchaseOrder) {
          onRescheduleSuccess(res.purchaseOrder);
          return { success: true };
        }
        return {
          success: false,
          error:
            res.error ||
            (isDueMode
              ? "Failed to update payment due date"
              : "Failed to update delivery schedule"),
        };
      }}
    />
  );
}
