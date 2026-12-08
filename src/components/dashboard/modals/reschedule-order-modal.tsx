"use client";

import React from "react";
import { DashboardOrder, DashboardProduct } from "@/types/dashboard";
import { rescheduleOrderAction } from "@/app/dashboard/actions";
import {
  formatDisplayNumber,
  getOrderPendingDue,
  checkOrderProductStockAvailability,
} from "@/lib/utils";
import { BaseRescheduleModal } from "./base-reschedule-modal";

interface RescheduleOrderModalProps {
  order: DashboardOrder | null;
  isOpen: boolean;
  onClose: () => void;
  onRescheduleSuccess: (updatedOrder: DashboardOrder) => void;
  salonName?: string;
  products?: DashboardProduct[];
  zIndex?: string;
}

export function RescheduleOrderModal({
  order,
  isOpen,
  onClose,
  onRescheduleSuccess,
  salonName,
  products,
  zIndex,
}: RescheduleOrderModalProps) {
  if (!isOpen || !order) return null;

  const isReplacementOrder =
    order.status === "replacement_pending" || order.status === "replacement";

  const isDueOrder =
    !isReplacementOrder &&
    (order.status === "created" ||
      (order.paid < order.amount &&
        order.status !== "advance_paid" &&
        order.status !== "cancelled_refunded" &&
        order.status !== "cancelled_converted"));

  const effectiveDueAmount = getOrderPendingDue(order);

  const isProductSale = order.type === "Product sale";
  const isProductInStock =
    isProductSale && !isReplacementOrder && !isDueOrder
      ? checkOrderProductStockAvailability(order, products).isInStock
      : undefined;

  const title = isReplacementOrder
    ? order.scheduledFor
      ? "Reschedule Replacement Delivery Date"
      : "Set Replacement Delivery Date"
    : isDueOrder
      ? order.scheduledFor
        ? "Reschedule Due Date"
        : "Set Payment Due Date"
      : isProductSale
        ? order.scheduledFor
          ? "Reschedule Scheduled Pickup Date"
          : "Set Scheduled Pickup Date"
        : "Reschedule & Set Time";

  const currentSlotLabel = isReplacementOrder
    ? "Current Expected Delivery:"
    : isDueOrder
      ? "Current Due Date:"
      : isProductSale
        ? "Current Scheduled Pickup:"
        : "Current Booking:";

  const dateLabel = isReplacementOrder
    ? "Expected Delivery Date"
    : isDueOrder
      ? "Payment Due Date"
      : isProductSale
        ? "Scheduled Pickup Date"
        : "Booking Date";

  const submitButtonLabel = isReplacementOrder
    ? "Confirm Delivery Date"
    : isDueOrder
      ? "Confirm Due Date"
      : isProductSale
        ? "Confirm Pickup Date"
        : "Confirm Booking Slot";

  return (
    <BaseRescheduleModal
      isOpen={isOpen}
      onClose={onClose}
      title={title}
      referenceText={`Order #${formatDisplayNumber(order.id)}`}
      entityName={order.customer}
      customerPhone={order.customerPhone}
      salonName={salonName}
      orderType={order.type}
      isReplacement={isReplacementOrder}
      isPaymentDue={isDueOrder}
      isProductInStock={isProductInStock}
      productName={order.itemsSummary}
      orderNumber={formatDisplayNumber(order.id)}
      dueAmount={effectiveDueAmount > 0 ? effectiveDueAmount : undefined}
      dueAmountLabel="Due"
      currentSlotLabel={currentSlotLabel}
      currentDate={order.scheduledFor}
      currentTime={order.scheduledTime}
      dateLabel={dateLabel}
      initialDate={order.scheduledFor}
      initialTime={order.scheduledTime}
      showTimePicker={!isDueOrder}
      submitButtonLabel={submitButtonLabel}
      zIndex={zIndex}
      onSave={async ({ newDate, newTime }) => {
        const res = await rescheduleOrderAction({
          orderId: order.id,
          newDate,
          newTime,
        });
        if (res.success && res.order) {
          onRescheduleSuccess(res.order);
          return { success: true };
        }
        return { success: false, error: res.error || "Failed to reschedule booking" };
      }}
    />
  );
}
