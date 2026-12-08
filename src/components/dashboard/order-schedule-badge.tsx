"use client";

import React from "react";
import { Calendar } from "lucide-react";
import { DashboardOrder } from "@/types/dashboard";
import {
  formatBookingDate,
  formatAppointmentTime,
  getBookingUrgency,
} from "@/lib/utils";

interface OrderScheduleBadgeProps {
  order: DashboardOrder;
  isPendingOrder: boolean;
  isDueOrder: boolean;
  isReplacementOrder: boolean;
  urgency: ReturnType<typeof getBookingUrgency>;
  onReschedule: (order: DashboardOrder) => void;
}

interface ScheduleBadgeMeta {
  label: string;
  cta: string;
  badgeClass: string;
  iconClass: string;
  title: string;
}

function resolveScheduleBadgeMeta({
  order,
  isPendingOrder,
  isDueOrder,
  isReplacementOrder,
  urgency,
}: Omit<OrderScheduleBadgeProps, "onReschedule">): ScheduleBadgeMeta | null {
  if (isDueOrder && !order.scheduledFor) {
    return {
      label: "Set Due Date",
      cta: "+ Add",
      badgeClass: "text-[11px] text-amber-800 bg-amber-50/90 border-amber-200/80 font-medium hover:bg-amber-100",
      iconClass: "text-amber-700",
      title: "Click to set payment due date",
    };
  }

  if (isReplacementOrder && !order.scheduledFor) {
    return {
      label: "Set Delivery Date",
      cta: "+ Add",
      badgeClass: "text-[11px] text-purple-800 bg-purple-50/90 border-purple-200/80 font-medium hover:bg-purple-100",
      iconClass: "text-purple-700",
      title: "Click to set expected replacement delivery date",
    };
  }

  if (!(isPendingOrder || isDueOrder) || !order.scheduledFor) {
    return null;
  }

  const dateStr = formatBookingDate(order.scheduledFor);
  const timeStr = order.scheduledTime ? formatAppointmentTime(order.scheduledTime) : null;
  const fullSlot = timeStr ? `${dateStr}, ${timeStr}` : dateStr;

  if (!urgency) {
    return {
      label: `Booked for: ${dateStr}${timeStr ? ` at ${timeStr}` : ""}`,
      cta: "Reschedule",
      badgeClass: "text-[11.5px] text-galla-ink-soft bg-galla-paper border-galla-line/80 font-normal hover:opacity-85",
      iconClass: "text-galla-ink-soft",
      title: "Click to reschedule appointment date and time",
    };
  }

  const { tone } = urgency;
  const isToday = tone === "today";
  const isTomorrow = tone === "tomorrow";
  const isOverdue = tone === "overdue";
  const isProductSale = order.type === "Product sale";

  if (isDueOrder) {
    return {
      label: isOverdue ? `Overdue Due Date (${fullSlot})` : isToday ? `Due Today (${fullSlot})` : `Due: ${fullSlot}`,
      cta: "Reschedule",
      badgeClass: `text-[11.5px] shadow-2xs hover:opacity-85 ${
        isOverdue
          ? "text-red-900 bg-red-100 border-red-300 font-semibold"
          : isToday
            ? "text-rose-800 bg-rose-50 border-rose-300 font-semibold"
            : "text-galla-ink-soft bg-galla-paper border-galla-line/80 font-normal"
      }`,
      iconClass: "",
      title: "Click to reschedule payment due date",
    };
  }

  const badgeClass = isReplacementOrder
    ? isTomorrow
      ? "text-rose-900 bg-rose-50 border-rose-300 font-semibold shadow-xs ring-1 ring-rose-300/40"
      : isToday
        ? "text-rose-800 bg-rose-50 border-rose-200 font-semibold"
        : isOverdue
          ? "text-red-900 bg-red-100 border-red-300 font-semibold"
          : "text-galla-ink-soft bg-galla-paper border-galla-line/80 font-normal"
    : isProductSale && isTomorrow
      ? "text-rose-800 bg-rose-50 border-rose-300 font-semibold"
      : isToday
        ? "text-rose-800 bg-rose-50 border-rose-200 font-medium"
        : isTomorrow
          ? "text-amber-900 bg-amber-50 border-amber-300 font-medium"
          : isOverdue
            ? "text-red-900 bg-red-100 border-red-300 font-semibold"
            : "text-galla-ink-soft bg-galla-paper border-galla-line/80 font-normal";

  const label = isReplacementOrder
    ? isTomorrow
      ? `Urgent: Replacement Delivery Tomorrow (${fullSlot})`
      : isToday
        ? `Replacement Delivery Today (${fullSlot})`
        : isOverdue
          ? `Replacement Delivery Overdue (${fullSlot})`
          : `Expected Delivery: ${fullSlot}`
    : isProductSale
      ? isTomorrow
        ? `Urgent: Expected Tomorrow (${fullSlot})`
        : isToday
          ? `Ready for Pickup Today (${fullSlot})`
          : isOverdue
            ? `Pickup Overdue (${fullSlot})`
            : `Expected Pickup: ${fullSlot}`
      : isToday
        ? `Today (${fullSlot})`
        : isTomorrow
          ? `Tomorrow (${fullSlot})`
          : isOverdue
            ? `Overdue (${fullSlot})`
            : `Booked for: ${fullSlot}`;

  return {
    label,
    cta: "Reschedule",
    badgeClass: `text-[11.5px] shadow-2xs hover:opacity-85 ${badgeClass}`,
    iconClass: "",
    title: isReplacementOrder
      ? "Click to reschedule replacement delivery date"
      : isProductSale
        ? "Click to reschedule product pickup date"
        : "Click to reschedule appointment date and time",
  };
}

export function OrderScheduleBadge({
  onReschedule,
  ...rest
}: OrderScheduleBadgeProps) {
  const meta = resolveScheduleBadgeMeta(rest);
  if (!meta) return null;

  return (
    <div className="mt-1.5">
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onReschedule(rest.order);
        }}
        className={`inline-flex items-center gap-1 font-sans border px-2 py-0.5 rounded-[4px] transition-all cursor-pointer group ${meta.badgeClass}`}
        title={meta.title}
      >
        <Calendar className={`h-3 w-3 shrink-0 ${meta.iconClass}`} />
        <span>{meta.label}</span>
        <span className="text-[10px] opacity-75 underline ml-0.5 group-hover:opacity-100 font-normal">
          {meta.cta}
        </span>
      </button>
    </div>
  );
}
