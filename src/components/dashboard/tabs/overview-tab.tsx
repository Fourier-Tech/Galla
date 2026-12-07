"use client";

import React, { useState, useMemo, useEffect } from "react";
import { Plus, AlertTriangle, AlertCircle, Wallet, Check, Loader2, Search, X, ArrowRight, Calendar, Phone, MessageSquare, Truck, CheckCircle2, Pencil, Trash2 } from "lucide-react";
import { DashboardOrder, DashboardProduct, DashboardSupplier, DashboardPurchaseOrder, DashboardCustomerReplacement, DashboardService, DashboardPackage, DashboardCustomer, OrderStatus } from "@/types/dashboard";
import { StatBlock } from "@/components/dashboard/stat-block";
import { StatusPill } from "@/components/dashboard/status-pill";
import { OrderScheduleBadge } from "@/components/dashboard/order-schedule-badge";
import { formatRupee, calculatePendingAmount, getOrderPendingDue, getOrderEffectiveStatus, getOrderEffectiveBilling, checkOrderProductStockAvailability, formatBookingDate, formatAppointmentTime, getBookingUrgency, getWhatsAppReminderUrl, formatDisplayNumber, formatNoteDisplay, getBillStatus, canOrderBeRefunded, canOrderBeModified24h, canOrderBeDeleted24h, getOrderRefundBreakdown, checkIsToday, computeOrderTodayPaid } from "@/lib/utils";
import { RescheduleOrderModal } from "@/components/dashboard/modals/reschedule-order-modal";
import { OrderDetailsModal } from "@/components/dashboard/modals/order-details-modal";
import { ChangeReplacementDateModal } from "@/components/dashboard/modals/change-replacement-date-modal";
import { DeleteOrderModal } from "@/components/dashboard/modals/delete-order-modal";
import { NewOrderModal } from "@/components/dashboard/modals/new-order-modal";
import { markCustomerReplacementCollectedAction } from "@/app/dashboard/actions";

interface OverviewTabProps {
  orders: DashboardOrder[];
  products: DashboardProduct[];
  services?: DashboardService[];
  packages?: DashboardPackage[];
  customers?: DashboardCustomer[];
  suppliers?: DashboardSupplier[];
  purchaseOrders?: DashboardPurchaseOrder[];
  expensesTotal: number;
  todayIncome?: number;
  advancePayment?: number;
  pendingAmount?: number;
  salonName?: string;
  customerReplacements?: DashboardCustomerReplacement[];
  onOpenNewOrder: () => void;
  onOpenNewExpense: () => void;
  onNavigateToAdvanceOrders?: () => void;
  onNavigateToDueOrders?: () => void;
  onNavigateToStockDeliveries?: (filter?: "pending" | "advance") => void;
  onCompleteOrder?: (orderId: string) => Promise<void> | void;
  onOpenRefund?: (order: DashboardOrder) => void;
  onNavigateToInventory?: () => void;
  onNavigateToReplacementOrders?: () => void;
  onOpenSettle?: (order: DashboardOrder) => void;
  onRescheduleOrder?: (updatedOrder: DashboardOrder) => void;
  onUpdateReplacement?: (updated: DashboardCustomerReplacement) => void;
  onRemoveReplacement?: (id: string) => void;
  onDeleteOrder?: (
    orderId: string,
    updatedProducts?: DashboardProduct[],
    revertedClearedOrderIds?: string[],
    deletedExpenseIds?: string[],
  ) => void;
  onEditOrder?: (
    updatedOrder: DashboardOrder,
    clearedDueOrderIds?: string[],
    revertedClearedOrderIds?: string[],
    updatedProducts?: DashboardProduct[],
  ) => void;
}

export function OverviewTab({
  orders,
  products,
  services = [],
  packages = [],
  customers = [],
  suppliers = [],
  purchaseOrders = [],
  expensesTotal,
  todayIncome: propsTodayIncome,
  advancePayment: propsAdvancePayment,
  pendingAmount: propsPendingAmount,
  salonName,
  onOpenNewOrder,
  onOpenNewExpense,
  onNavigateToAdvanceOrders,
  onNavigateToDueOrders,
  onNavigateToStockDeliveries,
  onCompleteOrder,
  onOpenRefund,
  onNavigateToInventory,
  onNavigateToReplacementOrders,
  onOpenSettle,
  onRescheduleOrder,
  customerReplacements = [],
  onUpdateReplacement,
  onRemoveReplacement,
  onDeleteOrder,
  onEditOrder,
}: OverviewTabProps) {
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [reschedulingOrder, setReschedulingOrder] = useState<DashboardOrder | null>(null);
  const [selectedOrderDetails, setSelectedOrderDetails] = useState<DashboardOrder | null>(null);
  const [orderToEdit, setOrderToEdit] = useState<DashboardOrder | null>(null);
  const [orderToDelete, setOrderToDelete] = useState<DashboardOrder | null>(null);
  const [searchQuery, setSearchQuery] = useState("");

  useEffect(() => {
    if (selectedOrderDetails) {
      const refreshed = orders.find((o) => o.id === selectedOrderDetails.id);
      if (refreshed && refreshed !== selectedOrderDetails) {
        setSelectedOrderDetails(refreshed);
      }
    }
  }, [orders, selectedOrderDetails]);

  const [replacementsList, setReplacementsList] = useState<DashboardCustomerReplacement[]>(customerReplacements || []);
  const [prevReplacements, setPrevReplacements] = useState(customerReplacements);
  if (customerReplacements !== prevReplacements) {
    setPrevReplacements(customerReplacements);
    setReplacementsList(customerReplacements || []);
  }

  const [selectedReplacementToChangeDate, setSelectedReplacementToChangeDate] = useState<DashboardCustomerReplacement | null>(null);
  const [collectingReplacementId, setCollectingReplacementId] = useState<string | null>(null);

  const arrivedReplacements = useMemo(
    () => (replacementsList || []).filter((r) => r.status === "arrived_call_client"),
    [replacementsList]
  );
  const pendingDealerReplacements = useMemo(
    () => (replacementsList || []).filter((r) => r.status === "pending_dealer"),
    [replacementsList]
  );
  const urgentDealerReplacements = useMemo(
    () =>
      (pendingDealerReplacements || []).filter((r) => {
        if (!r.expectedDate) return false;
        const u = getBookingUrgency(r.expectedDate);
        return u && (u.tone === "tomorrow" || u.tone === "today" || u.tone === "overdue");
      }),
    [pendingDealerReplacements]
  );

  const handleMarkCollected = async (r: DashboardCustomerReplacement) => {
    setCollectingReplacementId(r.id);
    try {
      const res = await markCustomerReplacementCollectedAction(r.id);
      if (res.success) {
        setReplacementsList((prev) => prev.filter((item) => item.id !== r.id));
        onRemoveReplacement?.(r.id);
      }
    } catch (err) {
      console.error("Failed to mark replacement collected:", err);
    } finally {
      setCollectingReplacementId(null);
    }
  };

  const handleComplete = async (id: string) => {
    if (!onCompleteOrder) return;
    setLoadingId(id);
    try {
      await onCompleteOrder(id);
    } finally {
      setLoadingId(null);
    }
  };
  // Today's Total Income: uses pre-saved persisted O(1) rollup metric directly
  const todayIncome =
    typeof propsTodayIncome === "number"
      ? propsTodayIncome
      : orders.reduce((sum, o) => sum + (o.todayPaid ?? computeOrderTodayPaid(o)), 0) +
        (purchaseOrders || []).reduce((sum, po) => {
          if (!po.payments || !Array.isArray(po.payments)) return sum;
          const poRefunds = po.payments.reduce((pSum: number, p: any) => {
            if (
              p.type === "refund" &&
              p.amount < 0 &&
              p.paymentMode !== "reduce_due" &&
              p.recordedAt &&
              checkIsToday(p.recordedAt)
            ) {
              return pSum + Math.abs(p.amount);
            }
            return pSum;
          }, 0);
          return sum + poRefunds;
        }, 0);

  // Overall Customer Outstanding Dues: uses pre-saved customer dues aggregate directly
  const pendingAmount =
    typeof propsPendingAmount === "number"
      ? propsPendingAmount
      : calculatePendingAmount(orders);

  // Overall Dealer / Supplier Dues and Credits
  const { totalDealerDues, totalDealerCredit, netDealerBalance } = useMemo(() => {
    let dues = 0;
    let credit = 0;
    for (const s of suppliers) {
      const p = s.totalPending || 0;
      if (p > 0) dues += p;
      const c = Math.max(0, s.totalCredit ?? (p < 0 ? Math.abs(p) : 0));
      credit += c;
    }
    return {
      totalDealerDues: dues,
      totalDealerCredit: credit,
      netDealerBalance: dues - credit,
    };
  }, [suppliers]);

  // Low stock products
  const lowStockProducts = useMemo(() => {
    return products.filter((p) => {
      const threshold = p.lowStockThreshold ?? 5;
      return p.sell <= threshold;
    });
  }, [products]);

  // Total Advance Bookings deposit received today: uses pre-saved rollup metric directly
  const advancePayment =
    typeof propsAdvancePayment === "number"
      ? propsAdvancePayment
      : orders
          .filter((o) => o.status === "advance_paid" && o.isToday)
          .reduce((sum, o) => sum + (o.advanceAmount ?? o.paid), 0);

  // Recent 24h Orders
  const recent24hOrders = useMemo(() => {
    const list = orders.filter((o) => {
      if (!(o.isToday || o.isLast24Hours)) return false;
      
      if (!searchQuery.trim()) return true;
      
      const q = searchQuery.toLowerCase();
      const idMatch = o.id.toLowerCase().includes(q);
      const customerMatch = o.customer.toLowerCase().includes(q);
      const typeMatch = o.type.toLowerCase().includes(q);
      const statusMatch = o.status.toLowerCase().includes(q);
      const refundReasonMatch = o.refundReason?.toLowerCase().includes(q);
      return Boolean(idMatch || customerMatch || typeMatch || statusMatch || refundReasonMatch);
    });

    return [...list].sort((a, b) => {
      const timeA = a.latestActivityAt ? new Date(a.latestActivityAt).getTime() : (a.createdAt ? new Date(a.createdAt).getTime() : 0);
      const timeB = b.latestActivityAt ? new Date(b.latestActivityAt).getTime() : (b.createdAt ? new Date(b.createdAt).getTime() : 0);
      if (Math.abs(timeB - timeA) < 5000) {
        if (a.id && b.id) {
          return b.id.localeCompare(a.id, undefined, { numeric: true });
        }
      }
      return timeB - timeA;
    });
  }, [orders, searchQuery]);

  // Advance bookings due near (Today, Tomorrow, or Day after tomorrow) - excludes completed & cancelled orders
  const upcomingAdvanceOrders = useMemo(() => {
    return orders.filter((o) => {
      const effStatus = getOrderEffectiveStatus(o);
      if (
        effStatus === "completed" ||
        effStatus === "replacement_completed" ||
        effStatus === "fulfilled" ||
        effStatus === "cancelled_refunded" ||
        effStatus === "cancelled_converted"
      ) {
        return false;
      }
      if (o.status !== "advance_paid" || !o.scheduledFor) return false;
      const urgency = getBookingUrgency(o.scheduledFor);
      if (!urgency) return false;
      return urgency.daysAway >= 0 && urgency.daysAway <= 2;
    });
  }, [orders]);

  // Advance orders scheduled for TODAY - only pending/uncompleted orders highlight the button
  const todayAdvanceOrders = useMemo(() => {
    return orders.filter((o) => {
      if (!o.scheduledFor) return false;
      const effStatus = getOrderEffectiveStatus(o);
      if (
        effStatus === "completed" ||
        effStatus === "replacement_completed" ||
        effStatus === "fulfilled" ||
        effStatus === "cancelled_refunded" ||
        effStatus === "cancelled_converted"
      ) {
        return false;
      }
      // Must be an advance booking order (NOT a pending payment due / debt collection order)
      const isAdvance =
        effStatus === "advance_paid" ||
        effStatus === "replacement" ||
        effStatus === "replacement_pending";
      if (!isAdvance) return false;

      const urgency = getBookingUrgency(o.scheduledFor);
      return urgency?.tone === "today";
    });
  }, [orders]);

  // Advance orders scheduled for past dates that are not yet settled or completed
  const overdueAdvanceOrders = useMemo(() => {
    return orders.filter((o) => {
      if (!o.scheduledFor) return false;
      const effStatus = getOrderEffectiveStatus(o);
      if (
        effStatus === "completed" ||
        effStatus === "replacement_completed" ||
        effStatus === "fulfilled" ||
        effStatus === "cancelled_refunded" ||
        effStatus === "cancelled_converted"
      ) {
        return false;
      }
      const isAdvance =
        effStatus === "advance_paid" ||
        effStatus === "replacement" ||
        effStatus === "replacement_pending";
      if (!isAdvance) return false;

      const urgency = getBookingUrgency(o.scheduledFor);
      return urgency !== null && urgency.daysAway < 0;
    });
  }, [orders]);

  // Customer payments due to clear: Due orders scheduled for Today or Overdue
  const dueOrdersToClear = useMemo(() => {
    return orders.filter((o) => {
      const isDue =
        getOrderPendingDue(o) > 0 &&
        o.status !== "advance_paid";
      if (!isDue || !o.scheduledFor) return false;
      const urgency = getBookingUrgency(o.scheduledFor);
      if (!urgency) return false;
      return urgency.tone === "today" || urgency.tone === "overdue";
    });
  }, [orders]);

  // Supplier Deliveries & Dues: Urgency triggers strictly on the selected date (Today) or if Overdue
  const urgentSupplierDeliveries = useMemo(() => {
    return (purchaseOrders || []).filter((po) => {
      // Must be an active advance bill awaiting delivery
      if (getBillStatus(po).statusKey !== "advance") return false;
      const targetDate = po.expectedDeliveryDate || po.dueDate || po.invoiceDate;
      if (!targetDate) return false;
      const urgency = getBookingUrgency(targetDate);
      return urgency && (urgency.tone === "today" || urgency.tone === "overdue");
    });
  }, [purchaseOrders]);

  const urgentSupplierDues = useMemo(() => {
    return (purchaseOrders || []).filter((po) => {
      // Must be a pending bill (NOT an advance order and NOT completed)
      if (getBillStatus(po).statusKey !== "pending") return false;
      if (po.amountPending <= 0) return false;
      const dueTarget = po.dueDate || (po.paymentMode === "credit" ? po.invoiceDate : undefined);
      if (!dueTarget) return false;
      const urgency = getBookingUrgency(dueTarget);
      return urgency && (urgency.tone === "today" || urgency.tone === "overdue");
    });
  }, [purchaseOrders]);

  const urgentSupplierItems = useMemo(() => {
    const map = new Map<string, DashboardPurchaseOrder>();
    urgentSupplierDeliveries.forEach((p) => map.set(p.id, p));
    urgentSupplierDues.forEach((p) => map.set(p.id, p));
    return Array.from(map.values());
  }, [urgentSupplierDeliveries, urgentSupplierDues]);

  const supplierItemsToday = useMemo(() => {
    return urgentSupplierItems.filter((po) => {
      const statusKey = getBillStatus(po).statusKey;
      const target = statusKey === "advance"
        ? (po.expectedDeliveryDate || po.dueDate || po.invoiceDate)
        : (po.dueDate || (po.paymentMode === "credit" ? po.invoiceDate : undefined));
      if (!target) return false;
      const u = getBookingUrgency(target);
      return u?.tone === "today";
    });
  }, [urgentSupplierItems]);

  const handleStockDeliveriesClick = () => {
    if (!onNavigateToStockDeliveries) return;
    const hasUrgentPending = urgentSupplierDues.length > 0;
    const hasUrgentAdvance = urgentSupplierDeliveries.length > 0;

    let targetFilter: "pending" | "advance" = "pending";

    if (hasUrgentPending && hasUrgentAdvance) {
      // Both pending and advance are urgent for today/overdue -> redirect to pending, Advance tab shows red dot
      targetFilter = "pending";
    } else if (hasUrgentAdvance && !hasUrgentPending) {
      // Only advance order date matches today -> redirect directly to advance tab
      targetFilter = "advance";
    } else if (hasUrgentPending && !hasUrgentAdvance) {
      // Only pending order date matches today -> redirect to pending tab
      targetFilter = "pending";
    } else {
      // Neither is urgent today: fallback based on available bills
      const hasAdvanceBills = (purchaseOrders || []).some((po) => getBillStatus(po).statusKey === "advance");
      const hasPendingBills = (purchaseOrders || []).some((po) => getBillStatus(po).statusKey === "pending");

      if (!hasPendingBills && hasAdvanceBills) {
        targetFilter = "advance";
      } else {
        targetFilter = "pending";
      }
    }

    onNavigateToStockDeliveries(targetFilter);
  };

  return (
    <div className="flex flex-col h-full min-h-0 space-y-3.5 w-full">
      {/* Section Header (Fixed) */}
      <div className="shrink-0 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h2 className="font-bold text-[24px] tracking-[-0.01em] text-galla-ink">
            Today&apos;s Counter
          </h2>
          <p className="text-[13px] text-galla-ink-soft mt-0.5">
            Real-time shop collections, register balance &amp; daily flow
          </p>
        </div>

        {/* Desktop Header Action Buttons */}
        <div className="hidden lg:flex flex-wrap items-center justify-end gap-2">
          {onNavigateToAdvanceOrders && (
            <button
              onClick={onNavigateToAdvanceOrders}
              className={`relative inline-flex items-center gap-1.5 whitespace-nowrap font-sans text-[13px] font-medium px-[13px] py-[7px] rounded-[5px] shadow-xs transition-all cursor-pointer border ${
                todayAdvanceOrders.length > 0
                  ? "bg-rose-50/90 hover:bg-rose-100 border-rose-300 text-rose-900 ring-2 ring-rose-400/40"
                  : overdueAdvanceOrders.length > 0
                    ? "bg-amber-50/90 hover:bg-amber-100 border-amber-300 text-amber-900 ring-2 ring-amber-400/40"
                    : "bg-galla-surface hover:bg-galla-paper border-galla-line text-galla-ink"
              }`}
              title={
                todayAdvanceOrders.length > 0
                  ? `${todayAdvanceOrders.length} advance order(s) scheduled for Today!`
                  : overdueAdvanceOrders.length > 0
                    ? `${overdueAdvanceOrders.length} past advance booking(s) pending resolution`
                    : "View Advance Bookings"
              }
            >
              <div className="relative flex items-center justify-center">
                <Calendar
                  className={`h-4 w-4 ${
                    todayAdvanceOrders.length > 0
                      ? "text-rose-700"
                      : overdueAdvanceOrders.length > 0
                        ? "text-amber-700"
                        : "text-galla-ink-soft"
                  }`}
                />
                {(todayAdvanceOrders.length > 0 || overdueAdvanceOrders.length > 0) && (
                  <span className="absolute -top-1 -right-1 flex h-2 w-2">
                    <span
                      className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${
                        todayAdvanceOrders.length > 0 ? "bg-rose-400" : "bg-amber-400"
                      }`}
                    ></span>
                    <span
                      className={`relative inline-flex rounded-full h-2 w-2 ${
                        todayAdvanceOrders.length > 0 ? "bg-rose-600" : "bg-amber-600"
                      }`}
                    ></span>
                  </span>
                )}
              </div>
              <span>Advance Bookings</span>
              {(todayAdvanceOrders.length > 0 || overdueAdvanceOrders.length > 0) && (
                <span
                  className={`ml-1 inline-flex items-center justify-center h-5 rounded-full text-[11px] font-bold text-white leading-none shadow-2xs shrink-0 tabular-nums ${
                    todayAdvanceOrders.length > 0 ? "bg-rose-600" : "bg-amber-600"
                  } ${(todayAdvanceOrders.length > 0 ? todayAdvanceOrders.length : overdueAdvanceOrders.length) > 9 ? "min-w-5 px-1.5" : "w-5"}`}
                >
                  {todayAdvanceOrders.length > 0 ? todayAdvanceOrders.length : overdueAdvanceOrders.length}
                </span>
              )}
            </button>
          )}
          {onNavigateToDueOrders && (
            <button
              onClick={onNavigateToDueOrders}
              className={`relative inline-flex items-center gap-1.5 whitespace-nowrap font-sans text-[13px] font-medium px-[13px] py-[7px] rounded-[5px] shadow-xs transition-all cursor-pointer border ${dueOrdersToClear.length > 0
                  ? "bg-rose-50/90 hover:bg-rose-100 border-rose-300 text-rose-900 ring-2 ring-rose-400/40"
                  : "bg-galla-surface hover:bg-galla-paper border-galla-line text-galla-ink"
                }`}
              title={
                dueOrdersToClear.length > 0
                  ? `${dueOrdersToClear.length} customer payment(s) due today or overdue`
                  : "View Payment Due Orders"
              }
            >
              <div className="relative flex items-center justify-center">
                <AlertTriangle className={`h-4 w-4 ${dueOrdersToClear.length > 0 ? "text-rose-700" : "text-galla-ink-soft"}`} />
                {dueOrdersToClear.length > 0 && (
                  <span className="absolute -top-1 -right-1 flex h-2 w-2">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-75"></span>
                    <span className="relative inline-flex rounded-full h-2 w-2 bg-rose-600"></span>
                  </span>
                )}
              </div>
              <span>Dues to Clear</span>
              {dueOrdersToClear.length > 0 && (
                <span
                  className={`ml-1 inline-flex items-center justify-center h-5 rounded-full text-[11px] font-bold bg-rose-600 text-white leading-none shadow-2xs shrink-0 tabular-nums ${dueOrdersToClear.length > 9 ? "min-w-5 px-1.5" : "w-5"
                    }`}
                >
                  {dueOrdersToClear.length}
                </span>
              )}
            </button>
          )}
          {onNavigateToStockDeliveries && (
            <button
              onClick={handleStockDeliveriesClick}
              className={`relative inline-flex items-center gap-1.5 whitespace-nowrap font-sans text-[13px] font-medium px-[13px] py-[7px] rounded-[5px] shadow-xs transition-all cursor-pointer border ${supplierItemsToday.length > 0
                  ? "bg-rose-50/90 hover:bg-rose-100 border-rose-300 text-rose-900 ring-2 ring-rose-400/40"
                  : urgentSupplierItems.length > 0
                    ? "bg-amber-50/90 hover:bg-amber-100 border-amber-300 text-amber-900 ring-2 ring-amber-400/40"
                    : "bg-galla-surface hover:bg-galla-paper border-galla-line text-galla-ink"
                }`}
              title={
                supplierItemsToday.length > 0
                  ? `${supplierItemsToday.length} supplier delivery / payment due TODAY`
                  : urgentSupplierItems.length > 0
                    ? `${urgentSupplierItems.length} supplier delivery / payment overdue`
                    : "View Supplier Bills & Deliveries"
              }
            >
              <div className="relative flex items-center justify-center">
                <Truck
                  className={`h-4 w-4 ${supplierItemsToday.length > 0
                      ? "text-rose-700"
                      : urgentSupplierItems.length > 0
                        ? "text-amber-700"
                        : "text-galla-ink-soft"
                    }`}
                />
                {urgentSupplierItems.length > 0 && (
                  <span className="absolute -top-1 -right-1 flex h-2 w-2">
                    <span
                      className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${supplierItemsToday.length > 0 ? "bg-rose-400" : "bg-amber-400"
                        }`}
                    ></span>
                    <span
                      className={`relative inline-flex rounded-full h-2 w-2 ${supplierItemsToday.length > 0 ? "bg-rose-600" : "bg-amber-600"
                        }`}
                    ></span>
                  </span>
                )}
              </div>
              <span>Stock Deliveries &amp; Dues</span>
              {urgentSupplierItems.length > 0 && (
                <span
                  className={`ml-1 inline-flex items-center justify-center h-5 rounded-full text-[11px] font-bold text-white leading-none shadow-2xs shrink-0 tabular-nums ${supplierItemsToday.length > 0 ? "bg-rose-600" : "bg-amber-600"
                    } ${urgentSupplierItems.length > 9 ? "min-w-5 px-1.5" : "w-5"}`}
                >
                  {urgentSupplierItems.length}
                </span>
              )}
            </button>
          )}
          <button
            onClick={onOpenNewExpense}
            className="inline-flex items-center gap-1.5 whitespace-nowrap bg-galla-surface hover:bg-galla-paper border border-galla-line text-galla-ink font-sans text-[13px] font-medium px-[13px] py-[7px] rounded-[5px] shadow-xs transition-colors cursor-pointer"
          >
            <Wallet className="h-4 w-4 text-galla-ink-soft" />
            <span>Add Expense</span>
          </button>
          <button
            onClick={onOpenNewOrder}
            className="inline-flex items-center gap-1.5 whitespace-nowrap bg-galla-teal hover:opacity-95 text-white font-sans text-[13px] font-medium px-[13px] py-[7px] rounded-[5px] shadow-sm transition-all cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            <span>New Order</span>
          </button>
        </div>

        {/* Mobile Urgent Replacement Pill (only when dealer replacements are pending) */}
        {urgentDealerReplacements.length > 0 && onNavigateToReplacementOrders && (
          <div className="flex lg:hidden items-center gap-2 overflow-x-auto pb-0.5 no-scrollbar w-full">
            <button
              type="button"
              onClick={onNavigateToReplacementOrders}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-purple-50 border border-purple-300 text-purple-900 text-[12px] font-semibold shrink-0 active:scale-95 shadow-xs"
            >
              <ArrowRight className="h-3.5 w-3.5 text-purple-700" />
              <span>{urgentDealerReplacements.length} Replacement{urgentDealerReplacements.length > 1 ? "s" : ""}</span>
            </button>
          </div>
        )}

        {/* Mobile Action Grid: Advance Bookings, Dues to Clear, Stock Deliveries & Dues, New Order */}
        <div className="grid grid-cols-2 gap-2 pt-0.5 lg:hidden w-full">
          {onNavigateToAdvanceOrders && (
            <button
              type="button"
              onClick={onNavigateToAdvanceOrders}
              className={`relative flex items-center justify-between gap-2 px-3 py-2.5 rounded-[7px] font-sans text-[12.5px] font-medium shadow-2xs transition-all active:scale-95 cursor-pointer border ${
                todayAdvanceOrders.length > 0
                  ? "bg-rose-50/90 border-rose-300 text-rose-900 ring-1 ring-rose-400/40"
                  : overdueAdvanceOrders.length > 0
                    ? "bg-amber-50/90 border-amber-300 text-amber-900 ring-1 ring-amber-400/40"
                    : "bg-galla-surface border-galla-line text-galla-ink"
              }`}
            >
              <span className="flex items-center gap-1.5 min-w-0">
                <span className="relative flex items-center justify-center shrink-0">
                  <Calendar
                    className={`h-4 w-4 ${
                      todayAdvanceOrders.length > 0
                        ? "text-rose-700"
                        : overdueAdvanceOrders.length > 0
                          ? "text-amber-700"
                          : "text-galla-ink-soft"
                    }`}
                  />
                  {(todayAdvanceOrders.length > 0 || overdueAdvanceOrders.length > 0) && (
                    <span className="absolute -top-1 -right-1 flex h-2 w-2">
                      <span
                        className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${
                          todayAdvanceOrders.length > 0 ? "bg-rose-400" : "bg-amber-400"
                        }`}
                      />
                      <span
                        className={`relative inline-flex rounded-full h-2 w-2 ${
                          todayAdvanceOrders.length > 0 ? "bg-rose-600" : "bg-amber-600"
                        }`}
                      />
                    </span>
                  )}
                </span>
                <span className="truncate">Advance Bookings</span>
              </span>
              {(todayAdvanceOrders.length > 0 || overdueAdvanceOrders.length > 0) && (
                <span
                  className={`inline-flex items-center justify-center h-5 rounded-full text-[11px] font-bold text-white leading-none shadow-2xs shrink-0 tabular-nums ${
                    todayAdvanceOrders.length > 0 ? "bg-rose-600" : "bg-amber-600"
                  } ${(todayAdvanceOrders.length > 0 ? todayAdvanceOrders.length : overdueAdvanceOrders.length) > 9 ? "min-w-5 px-1.5" : "w-5"}`}
                >
                  {todayAdvanceOrders.length > 0 ? todayAdvanceOrders.length : overdueAdvanceOrders.length}
                </span>
              )}
            </button>
          )}

          {onNavigateToDueOrders && (
            <button
              type="button"
              onClick={onNavigateToDueOrders}
              className={`relative flex items-center justify-between gap-2 px-3 py-2.5 rounded-[7px] font-sans text-[12.5px] font-medium shadow-2xs transition-all active:scale-95 cursor-pointer border ${
                dueOrdersToClear.length > 0
                  ? "bg-rose-50/90 border-rose-300 text-rose-900 ring-1 ring-rose-400/40"
                  : "bg-galla-surface border-galla-line text-galla-ink"
              }`}
            >
              <span className="flex items-center gap-1.5 min-w-0">
                <span className="relative flex items-center justify-center shrink-0">
                  <AlertTriangle
                    className={`h-4 w-4 ${dueOrdersToClear.length > 0 ? "text-rose-700" : "text-galla-ink-soft"}`}
                  />
                  {dueOrdersToClear.length > 0 && (
                    <span className="absolute -top-1 -right-1 flex h-2 w-2">
                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-75" />
                      <span className="relative inline-flex rounded-full h-2 w-2 bg-rose-600" />
                    </span>
                  )}
                </span>
                <span className="truncate">Dues to Clear</span>
              </span>
              {dueOrdersToClear.length > 0 && (
                <span
                  className={`inline-flex items-center justify-center h-5 rounded-full text-[11px] font-bold bg-rose-600 text-white leading-none shadow-2xs shrink-0 tabular-nums ${
                    dueOrdersToClear.length > 9 ? "min-w-5 px-1.5" : "w-5"
                  }`}
                >
                  {dueOrdersToClear.length}
                </span>
              )}
            </button>
          )}

          {onNavigateToStockDeliveries && (
            <button
              type="button"
              onClick={handleStockDeliveriesClick}
              className={`relative flex items-center justify-between gap-2 px-3 py-2.5 rounded-[7px] font-sans text-[12.5px] font-medium shadow-2xs transition-all active:scale-95 cursor-pointer border ${
                supplierItemsToday.length > 0
                  ? "bg-rose-50/90 border-rose-300 text-rose-900 ring-1 ring-rose-400/40"
                  : urgentSupplierItems.length > 0
                    ? "bg-amber-50/90 border-amber-300 text-amber-900 ring-1 ring-amber-400/40"
                    : "bg-galla-surface border-galla-line text-galla-ink"
              }`}
            >
              <span className="flex items-center gap-1.5 min-w-0">
                <span className="relative flex items-center justify-center shrink-0">
                  <Truck
                    className={`h-4 w-4 ${
                      supplierItemsToday.length > 0
                        ? "text-rose-700"
                        : urgentSupplierItems.length > 0
                          ? "text-amber-700"
                          : "text-galla-ink-soft"
                    }`}
                  />
                  {urgentSupplierItems.length > 0 && (
                    <span className="absolute -top-1 -right-1 flex h-2 w-2">
                      <span
                        className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${
                          supplierItemsToday.length > 0 ? "bg-rose-400" : "bg-amber-400"
                        }`}
                      />
                      <span
                        className={`relative inline-flex rounded-full h-2 w-2 ${
                          supplierItemsToday.length > 0 ? "bg-rose-600" : "bg-amber-600"
                        }`}
                      />
                    </span>
                  )}
                </span>
                <span className="truncate">Stock Deliveries &amp; Dues</span>
              </span>
              {urgentSupplierItems.length > 0 && (
                <span
                  className={`inline-flex items-center justify-center h-5 rounded-full text-[11px] font-bold text-white leading-none shadow-2xs shrink-0 tabular-nums ${
                    supplierItemsToday.length > 0 ? "bg-rose-600" : "bg-amber-600"
                  } ${urgentSupplierItems.length > 9 ? "min-w-5 px-1.5" : "w-5"}`}
                >
                  {urgentSupplierItems.length}
                </span>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={onOpenNewOrder}
            className="flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-[7px] bg-galla-teal hover:opacity-95 text-white font-sans text-[12.5px] font-semibold shadow-sm transition-all active:scale-95 cursor-pointer"
          >
            <Plus className="h-4 w-4 shrink-0" />
            <span className="truncate">New Order</span>
          </button>
        </div>
      </div>

      {/* 5 Major KPI Numbers Grid (Fixed) */}
      <div className="shrink-0 grid grid-cols-2 lg:grid-cols-5 gap-px bg-galla-line border border-galla-line rounded-[5px] overflow-hidden">
        <div className="bg-galla-surface">
          <StatBlock
            label="Income"
            badge="Today"
            value={formatRupee(todayIncome)}
            subtext="Collected today"
            tone="sage"
          />
        </div>
        <div className="bg-galla-surface">
          <StatBlock
            label="Expense"
            badge="Today"
            value={formatRupee(expensesTotal)}
            subtext="Spent today"
            tone="brick"
          />
        </div>
        <div className="bg-galla-surface">
          <StatBlock
            label="Advance"
            badge="Today"
            value={formatRupee(advancePayment)}
            subtext="Booking deposits today"
            tone="brass"
          />
        </div>
        <div className="bg-galla-surface">
          <StatBlock
            label="Customer Dues"
            badge="Overall"
            value={formatRupee(pendingAmount)}
            subtext="Unpaid across orders"
            tone="ink"
          />
        </div>
        <div className="bg-galla-surface col-span-2 lg:col-span-1">
          <StatBlock
            label={netDealerBalance < 0 ? "Dealer Credit" : "Dealer Dues"}
            badge="Overall"
            value={formatRupee(Math.abs(netDealerBalance))}
            subtext={
              totalDealerDues > 0 && totalDealerCredit > 0
                ? `Dues: ${formatRupee(totalDealerDues)} • Credit: ${formatRupee(totalDealerCredit)}`
                : totalDealerDues > 0
                ? `Dues: ${formatRupee(totalDealerDues)} • Owed to suppliers`
                : totalDealerCredit > 0
                ? `Credit: ${formatRupee(totalDealerCredit)} • Owed to you`
                : "No outstanding dues"
            }
            tone={netDealerBalance > 0 ? "brick" : netDealerBalance < 0 ? "sage" : "ink"}
          />
        </div>
      </div>

      {/* Low Stock Warning Banner (Fixed & Compact with Inventory redirect link) */}
      {lowStockProducts.length > 0 && (
        <div
          role="alert"
          className="shrink-0 px-3.5 py-2 rounded-[5px] bg-red-50 border border-red-300 text-red-900 text-[12px] font-sans flex items-center justify-between gap-3 shadow-xs"
        >
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="h-3.5 w-3.5 text-red-600 shrink-0" />
            <span className="truncate">
              <strong className="font-semibold">
                {lowStockProducts.length} product
                {lowStockProducts.length > 1 ? "s" : ""}
              </strong>{" "}
              {lowStockProducts.some((p) => p.sell === 0)
                ? "out of stock or low on sell stock"
                : "running low on sell stock"}{" "}
              &mdash; {lowStockProducts.map((p) => p.name).join(", ")}.
            </span>
          </div>

          {onNavigateToInventory && (
            <button
              type="button"
              onClick={onNavigateToInventory}
              className="inline-flex items-center gap-1 shrink-0 font-semibold text-[12px] text-red-800 hover:text-red-950 underline underline-offset-2 hover:underline-offset-4 transition-all cursor-pointer group"
              title="Go to Inventory tab to view stock and transfer items"
            >
              <span>Go to Inventory</span>
              <ArrowRight className="h-3.5 w-3.5 text-red-800 group-hover:translate-x-0.5 transition-transform" />
            </button>
          )}
        </div>
      )}

      {/* Customer Replacements Arrived Banner (Green - Compact Single Line) */}
      {arrivedReplacements.length > 0 && (
        <div
          role="alert"
          className="shrink-0 px-3.5 py-2 rounded-[5px] bg-emerald-50 border border-emerald-300 text-emerald-950 text-[12px] font-sans flex items-center justify-between gap-3 shadow-xs"
        >
          <div className="flex items-center gap-2 min-w-0">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
            <span className="truncate">
              <strong className="font-semibold">
                {arrivedReplacements.length} client replacement{arrivedReplacements.length > 1 ? "s" : ""} arrived from dealer
              </strong>{" "}
              &mdash; ready for client handover ({arrivedReplacements.map((r) => `${r.customerName} (#${formatDisplayNumber(r.orderNumber)})`).join(", ")}).
            </span>
          </div>

          {onNavigateToReplacementOrders && (
            <button
              type="button"
              onClick={onNavigateToReplacementOrders}
              className="inline-flex items-center gap-1 shrink-0 font-semibold text-[12px] text-emerald-900 hover:text-emerald-950 underline underline-offset-2 hover:underline-offset-4 transition-all cursor-pointer group"
              title="Go to Orders tab to view replacement orders"
            >
              <span>Go to Orders</span>
              <ArrowRight className="h-3.5 w-3.5 text-emerald-900 group-hover:translate-x-0.5 transition-transform" />
            </button>
          )}
        </div>
      )}

      {/* Customer Replacements Awaiting Dealer Banner (Shown ONLY when urgent: 1 day before / tomorrow, today, or overdue) */}
      {urgentDealerReplacements.length > 0 && (() => {
        const tomorrowList = urgentDealerReplacements.filter(
          (r) => getBookingUrgency(r.expectedDate)?.tone === "tomorrow"
        );
        const overdueOrTodayList = urgentDealerReplacements.filter((r) => {
          const t = getBookingUrgency(r.expectedDate)?.tone;
          return t === "today" || t === "overdue";
        });

        const alertStyle = overdueOrTodayList.length > 0
          ? "bg-rose-50 border-rose-300 text-rose-950 ring-1 ring-rose-400/30"
          : "bg-amber-50 border-amber-300 text-amber-950";

        const icon = overdueOrTodayList.length > 0 ? (
          <AlertCircle className="h-3.5 w-3.5 text-rose-600 shrink-0" />
        ) : (
          <AlertTriangle className="h-3.5 w-3.5 text-amber-600 shrink-0" />
        );

        return (
          <div
            role="alert"
            className={`shrink-0 px-3.5 py-2 rounded-[5px] border text-[12px] font-sans flex items-center justify-between gap-3 shadow-xs ${alertStyle}`}
          >
            <div className="flex items-center gap-2 min-w-0">
              {icon}
              <span className="truncate">
                {tomorrowList.length > 0 ? (
                  <>
                    <strong className="font-semibold text-rose-900">
                      Urgent (Inform Salon): {tomorrowList.length} client replacement{tomorrowList.length > 1 ? "s" : ""} expected tomorrow
                    </strong>{" "}
                    &mdash; {tomorrowList.map((r) => `${r.customerName} (#${formatDisplayNumber(r.orderNumber)})`).join(", ")}.
                    {pendingDealerReplacements.length > tomorrowList.length && (
                      <span className="text-rose-800/80 ml-1">
                        (+{pendingDealerReplacements.length - tomorrowList.length} others pending)
                      </span>
                    )}
                  </>
                ) : (
                  <>
                    <strong className="font-semibold text-rose-900">
                      {overdueOrTodayList.length} client replacement{overdueOrTodayList.length > 1 ? "s" : ""} due today / overdue
                    </strong>{" "}
                    &mdash; {overdueOrTodayList.map((r) => `${r.customerName} (#${formatDisplayNumber(r.orderNumber)})`).join(", ")}.
                  </>
                )}
              </span>
            </div>

            {onNavigateToReplacementOrders && (
              <button
                type="button"
                onClick={onNavigateToReplacementOrders}
                className="inline-flex items-center gap-1 shrink-0 font-semibold text-[12px] text-amber-900 hover:text-amber-950 underline underline-offset-2 hover:underline-offset-4 transition-all cursor-pointer group"
                title="Go to Orders tab to view replacement orders"
              >
                <span>Go to Orders</span>
                <ArrowRight className="h-3.5 w-3.5 group-hover:translate-x-0.5 transition-transform" />
              </button>
            )}
          </div>
        );
      })()}


      {/* Recent Orders Section (Flex-1 scrollable table) */}
      <div className="flex-1 flex flex-col min-h-0 space-y-2">
        <div className="shrink-0 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-center gap-2">
            <h3 className="font-bold text-[15px] text-galla-ink">
              Recent Counter Orders
            </h3>
            <span className="inline-flex items-center justify-center px-1.5 py-0.5 text-[11px] font-medium text-galla-ink-soft bg-galla-paper border border-galla-line rounded-[4px] tabular-nums">
              {recent24hOrders.length}
            </span>
          </div>

          <div className="flex items-center gap-2 px-2.5 py-1 rounded-[5px] bg-galla-surface border border-galla-line w-full sm:w-64 focus-within:border-galla-teal focus-within:ring-1 focus-within:ring-galla-teal transition-all shadow-2xs">
            <Search className="h-3.5 w-3.5 text-galla-ink-soft shrink-0" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search order, customer, service..."
              className="w-full bg-transparent font-sans text-[12.5px] text-galla-ink placeholder:text-galla-ink-soft/50 outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="text-galla-ink-soft hover:text-galla-ink cursor-pointer p-0.5"
                title="Clear search"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        <div className="flex-1 flex flex-col min-h-0 xl:bg-galla-surface xl:border xl:border-galla-line xl:rounded-[6px] xl:overflow-hidden xl:shadow-2xs">
          <div className="xl:overflow-x-auto flex-1 flex flex-col min-h-0">
            {/* Desktop Table View (Visible on 1280px+) */}
            <div className="hidden xl:flex min-w-0 flex-1 flex-col">
              {/* Sticky Table Header */}
              <div className="shrink-0 grid grid-cols-[95px_minmax(175px,1fr)_185px_125px_210px] gap-x-4 items-center px-[21px] py-[11px] bg-galla-paper/70 border-b border-galla-line text-[12px] font-medium text-galla-ink-soft z-10">
                <span>Order</span>
                <span>Customer &amp; service</span>
                <span className="text-right">Settlement</span>
                <span className="text-center">Status</span>
                <span className="text-right">Action</span>
              </div>

              {/* Scrollable Table Rows */}
              <div data-bg-scroll="true" className="flex-1 min-h-0 overflow-y-auto divide-y divide-galla-line">
                {recent24hOrders.map((order) => {
                  const refundBreakdown = getOrderRefundBreakdown(order);
                  const isPartialRefund = refundBreakdown.isPartialRefund;
                  const { effectiveOrderAmount, effectivePaid, effectiveDue } = getOrderEffectiveBilling(order);
                  const effectiveStatus = getOrderEffectiveStatus(order) as OrderStatus;
                  const isReplacementOrder =
                    effectiveStatus === "replacement" ||
                    effectiveStatus === "replacement_pending";
                  const isAdvanceOrder = effectiveStatus === "advance_paid";
                  const isDueOrder = getOrderPendingDue(order) > 0 && !isAdvanceOrder;
                  const isPendingOrder =
                    isAdvanceOrder ||
                    isReplacementOrder ||
                    (effectiveStatus === "created" && isDueOrder);
                  const urgency = (isPendingOrder || isDueOrder) && order.scheduledFor ? getBookingUrgency(order.scheduledFor) : null;
                  // ponytail: Settle/Done actions only show once appointment date has arrived (today or overdue), except Pay Later ("created") dues which can always be settled early.
                  const isAppointmentDue = effectiveStatus === "created" || !isPendingOrder || !order.scheduledFor || (urgency !== null && urgency.daysAway <= 0);

                  return (
                    <div
                      key={order.id}
                      onClick={() => setSelectedOrderDetails(order)}
                      className="grid grid-cols-[95px_minmax(175px,1fr)_185px_125px_210px] gap-x-4 items-center px-[21px] py-[14px] hover:bg-galla-paper/50 transition-colors cursor-pointer"
                    >
                      <span className="tabular-nums text-[13px] font-normal text-galla-ink-soft">
                        {formatDisplayNumber(order.id)}
                      </span>

                      <div className="min-w-0 pr-4">
                        <div className="font-semibold text-[15px] text-galla-ink leading-snug truncate">
                          {order.customer}
                        </div>
                        <div className="font-sans text-[12px] text-galla-ink-soft truncate">
                          {order.type} &bull; {order.time}
                        </div>
                        {order.lastUpdatedTime && (
                          <div className="font-sans text-[11px] text-galla-ink-soft/75 mt-0.5 flex items-center gap-1 truncate">
                            <span className="text-galla-ink-soft/60">Last update:</span>
                            <span className="font-medium text-galla-ink-soft">{order.lastUpdatedTime}</span>
                          </div>
                        )}
                        {order.notes && (
                          <div
                            className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[4px] bg-amber-50/90 border border-amber-200 text-amber-950 font-sans text-[11.5px] mt-1 max-w-full shadow-2xs"
                            title={`Note: ${formatNoteDisplay(order.notes)}`}
                          >
                            <span className="font-semibold not-italic text-[10px] bg-amber-200 text-amber-950 px-1.5 py-0.5 rounded shrink-0">
                              Note
                            </span>
                            <span className="truncate font-medium">{formatNoteDisplay(order.notes)}</span>
                          </div>
                        )}
                        {isDueOrder && !order.scheduledFor && (
                          <div className="mt-1">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setReschedulingOrder(order);
                              }}
                              className="inline-flex items-center gap-1 font-sans text-[11px] text-amber-800 bg-amber-50/90 border border-amber-200/80 px-2 py-0.5 rounded-[4px] font-medium hover:bg-amber-100 transition-all cursor-pointer group"
                              title="Click to set payment due date"
                            >
                              <Calendar className="h-3 w-3 text-amber-700 shrink-0" />
                              <span>Set Due Date</span>
                              <span className="text-[10px] opacity-75 underline ml-0.5 group-hover:opacity-100 font-normal">
                                + Add
                              </span>
                            </button>
                          </div>
                        )}
                        {isReplacementOrder && !order.scheduledFor && (
                          <div className="mt-1">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setReschedulingOrder(order);
                              }}
                              className="inline-flex items-center gap-1 font-sans text-[11px] text-purple-800 bg-purple-50/90 border border-purple-200/80 px-2 py-0.5 rounded-[4px] font-medium hover:bg-purple-100 transition-all cursor-pointer group"
                              title="Click to set expected replacement delivery date"
                            >
                              <Calendar className="h-3 w-3 text-purple-700 shrink-0" />
                              <span>Set Delivery Date</span>
                              <span className="text-[10px] opacity-75 underline ml-0.5 group-hover:opacity-100 font-normal">
                                + Add
                              </span>
                            </button>
                          </div>
                        )}
                        {(isPendingOrder || isDueOrder) && order.scheduledFor && (() => {
                          if (isDueOrder) {
                            const isToday = urgency?.tone === "today";
                            const isOverdue = urgency?.tone === "overdue";
                            const isUrgent = Boolean(isToday || isOverdue);

                            const dateStr = formatBookingDate(order.scheduledFor);
                            const timeStr = order.scheduledTime ? formatAppointmentTime(order.scheduledTime) : null;
                            const fullSlotStr = timeStr ? `${dateStr}, ${timeStr}` : dateStr;

                            const badgeStyle = isOverdue
                              ? "text-red-900 bg-red-100 border-red-300"
                              : isToday
                                ? "text-rose-800 bg-rose-50 border-rose-300"
                                : "text-galla-ink-soft bg-galla-paper border-galla-line/80 font-normal";

                            const badgeLabel = isOverdue
                              ? `Overdue Due Date (${fullSlotStr})`
                              : isToday
                                ? `Due Today (${fullSlotStr})`
                                : `Due: ${fullSlotStr}`;

                            const showContactOptions = isUrgent;

                            const waUrl = showContactOptions
                              ? getWhatsAppReminderUrl({
                                phone: order.customerPhone,
                                customerName: order.customer,
                                salonName: salonName || "our salon",
                                bookingDate: order.scheduledFor,
                                bookingTime: order.scheduledTime,
                                orderType: order.type,
                                productName: order.itemsSummary,
                                orderId: order.id,
                                pendingAmount: effectiveDue,
                                isPaymentDue: true,
                                isToday,
                                isOverdue,
                              })
                              : null;

                            return (
                              <div className="mt-1.5 space-y-1.5">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setReschedulingOrder(order);
                                    }}
                                    className={`inline-flex items-center gap-1 font-sans text-[11.5px] border px-2 py-0.5 rounded-[4px] font-medium shadow-2xs hover:opacity-85 hover:shadow-xs transition-all cursor-pointer group ${badgeStyle}`}
                                    title="Click to reschedule payment due date"
                                  >
                                    <Calendar className="h-3 w-3 shrink-0" />
                                    <span>{badgeLabel}</span>
                                    <span className="text-[10px] opacity-75 underline ml-0.5 group-hover:opacity-100 font-normal">
                                      Reschedule
                                    </span>
                                  </button>
                                </div>

                                {showContactOptions && (
                                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                                    {order.customerPhone ? (
                                      <a
                                        href={`tel:${order.customerPhone.replace(/\s+/g, "")}`}
                                        onClick={(e) => e.stopPropagation()}
                                        className="inline-flex items-center gap-1 text-[11.5px] font-sans font-medium px-2 py-0.5 rounded-[4px] bg-amber-100/70 hover:bg-amber-100 text-amber-900 border border-amber-300 transition-colors shadow-2xs cursor-pointer"
                                        title={`Call client: ${order.customerPhone}`}
                                      >
                                        <Phone className="h-3 w-3 text-amber-800 shrink-0" />
                                        <span>Call</span>
                                      </a>
                                    ) : null}

                                    {waUrl ? (
                                      <a
                                        href={waUrl}
                                        onClick={(e) => e.stopPropagation()}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center gap-1 text-[11.5px] font-sans font-medium px-2 py-0.5 rounded-[4px] bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300 transition-colors shadow-2xs cursor-pointer"
                                        title="Send pending balance reminder via WhatsApp"
                                      >
                                        <MessageSquare className="h-3 w-3 text-emerald-700 shrink-0" />
                                        <span>WhatsApp Msg</span>
                                      </a>
                                    ) : null}

                                    {!order.customerPhone && (
                                      <span className="text-[11px] text-galla-ink-soft/70 italic">
                                        No phone recorded
                                      </span>
                                    )}
                                  </div>
                                )}
                              </div>
                            );
                          }

                          if (!urgency) {
                            return (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setReschedulingOrder(order);
                                }}
                                className="inline-flex items-center gap-1 font-sans text-[11.5px] text-galla-ink-soft bg-galla-paper border border-galla-line/80 px-2 py-0.5 rounded-[4px] mt-1 font-normal hover:opacity-85 transition-all cursor-pointer group"
                                title="Click to reschedule appointment date and time"
                              >
                                <Calendar className="h-3 w-3 text-galla-ink-soft shrink-0" />
                                <span>
                                  Booked for: {formatBookingDate(order.scheduledFor)}
                                  {order.scheduledTime ? ` at ${formatAppointmentTime(order.scheduledTime)}` : ""}
                                </span>
                                <span className="text-[10px] opacity-75 underline ml-0.5 group-hover:opacity-100 font-normal">
                                  Reschedule
                                </span>
                              </button>
                            );
                          }

                          const isProductSale = order.type === "Product sale";
                          const isToday = urgency.tone === "today";
                          const isTomorrow = urgency.tone === "tomorrow";
                          const isOverdue = urgency.tone === "overdue";

                          const badgeStyle = isReplacementOrder
                            ? isTomorrow
                              ? "text-rose-900 bg-rose-50 border-rose-300 font-semibold shadow-xs ring-1 ring-rose-300/40"
                              : isToday
                              ? "text-rose-800 bg-rose-50 border-rose-200 font-semibold"
                              : isOverdue
                              ? "text-red-900 bg-red-100 border-red-300 font-semibold"
                              : "text-galla-ink-soft bg-galla-paper border-galla-line/80 font-normal"
                            : (isProductSale && isTomorrow)
                            ? "text-rose-800 bg-rose-50 border-rose-300 font-semibold"
                            : isToday
                              ? "text-rose-800 bg-rose-50 border-rose-200"
                              : isTomorrow
                                ? "text-amber-900 bg-amber-50 border-amber-300"
                                : isOverdue
                                  ? "text-red-900 bg-red-100 border-red-300 font-semibold"
                                  : "text-galla-ink-soft bg-galla-paper border-galla-line/80 font-normal";

                          const dateStr = formatBookingDate(order.scheduledFor);
                          const timeStr = order.scheduledTime ? formatAppointmentTime(order.scheduledTime) : null;
                          const fullSlotStr = timeStr ? `${dateStr}, ${timeStr}` : dateStr;

                          const isPaymentDueOrder = isDueOrder;

                          const badgeLabel = isReplacementOrder
                            ? isTomorrow
                              ? `Urgent: Replacement Delivery Tomorrow (${fullSlotStr})`
                              : isToday
                              ? `Replacement Delivery Today (${fullSlotStr})`
                              : isOverdue
                              ? `Replacement Delivery Overdue (${fullSlotStr})`
                              : `Expected Delivery: ${fullSlotStr}`
                            : isPaymentDueOrder
                            ? isTomorrow
                              ? `Urgent: Due Tomorrow (${fullSlotStr})`
                              : isToday
                              ? `Payment Due Today (${fullSlotStr})`
                              : isOverdue
                              ? `Payment Overdue (${fullSlotStr})`
                              : `Payment Due: ${fullSlotStr}`
                            : isProductSale
                            ? isTomorrow
                              ? `Urgent: Expected Tomorrow (${fullSlotStr})`
                              : isToday
                                ? `Ready for Pickup Today (${fullSlotStr})`
                                : isOverdue
                                  ? `Pickup Overdue (${fullSlotStr})`
                                  : `Expected Pickup: ${fullSlotStr}`
                            : isToday
                              ? `Today (${fullSlotStr})`
                              : isTomorrow
                                ? `Tomorrow (${fullSlotStr})`
                                : isOverdue
                                  ? `Overdue (${fullSlotStr})`
                                  : `Booked for: ${fullSlotStr}`;

                          const showContactOptions = isReplacementOrder
                            ? (isToday || isOverdue)
                            : isProductSale
                            ? (isToday || isOverdue)
                            : (isToday || isTomorrow || isOverdue);

                          const isProductInStock =
                            isProductSale && showContactOptions && !isReplacementOrder && !isPaymentDueOrder
                              ? checkOrderProductStockAvailability(order, products).isInStock
                              : undefined;

                          const waUrl = showContactOptions
                            ? getWhatsAppReminderUrl({
                              phone: order.customerPhone,
                              customerName: order.customer,
                              salonName: salonName || "our salon",
                              bookingDate: order.scheduledFor,
                              bookingTime: order.scheduledTime,
                              orderType: order.type,
                              productName: order.itemsSummary,
                              orderId: order.id,
                              pendingAmount: effectiveDue,
                              isReplacement: isReplacementOrder,
                              isProductInStock,
                              isTomorrow: isTomorrow,
                              isToday: isToday,
                              isOverdue: isOverdue,
                            })
                            : null;

                          return (
                            <div className="mt-1.5 space-y-1.5">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setReschedulingOrder(order);
                                  }}
                                  className={`inline-flex items-center gap-1 font-sans text-[11.5px] border px-2 py-0.5 rounded-[4px] font-medium shadow-2xs hover:opacity-85 hover:shadow-xs transition-all cursor-pointer group ${badgeStyle}`}
                                  title={
                                    isReplacementOrder
                                      ? "Click to reschedule replacement delivery date"
                                      : isProductSale
                                      ? "Click to reschedule product pickup date"
                                      : "Click to reschedule appointment date and time"
                                  }
                                >
                                  <Calendar className="h-3 w-3 shrink-0" />
                                  <span>{badgeLabel}</span>
                                  <span className="text-[10px] opacity-75 underline ml-0.5 group-hover:opacity-100 font-normal">
                                    Reschedule
                                  </span>
                                </button>
                              </div>

                              {showContactOptions && (
                                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                                  {order.customerPhone ? (
                                    <a
                                      href={`tel:${order.customerPhone.replace(/\s+/g, "")}`}
                                      onClick={(e) => e.stopPropagation()}
                                      className="inline-flex items-center gap-1 text-[11.5px] font-sans font-medium px-2 py-0.5 rounded-[4px] bg-amber-100/70 hover:bg-amber-100 text-amber-900 border border-amber-300 transition-colors shadow-2xs cursor-pointer"
                                      title={`Call client: ${order.customerPhone}`}
                                    >
                                      <Phone className="h-3 w-3 text-amber-800 shrink-0" />
                                      <span>Call</span>
                                    </a>
                                  ) : null}

                                  {waUrl ? (
                                    <a
                                      href={waUrl}
                                      onClick={(e) => e.stopPropagation()}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center gap-1 text-[11.5px] font-sans font-medium px-2 py-0.5 rounded-[4px] bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300 transition-colors shadow-2xs cursor-pointer"
                                      title={
                                        isReplacementOrder
                                          ? "Notify customer that replacement product has arrived via WhatsApp"
                                          : isProductSale
                                            ? isProductInStock === false
                                              ? "Product out of stock — send delay apology asking customer not to arrive yet via WhatsApp"
                                              : "Send pickup ready notification via WhatsApp"
                                            : isOverdue
                                              ? "Send overdue booking follow-up via WhatsApp"
                                              : "Send appointment reminder via WhatsApp"
                                      }
                                    >
                                      <MessageSquare className="h-3 w-3 text-emerald-700 shrink-0" />
                                      <span>WhatsApp Msg</span>
                                    </a>
                                  ) : null}

                                  {!order.customerPhone && (
                                    <span className="text-[11px] text-galla-ink-soft/70 italic">
                                      No phone recorded
                                    </span>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })()}
                        {order.status === "cancelled_refunded" &&
                          order.refundReason &&
                          order.refundReason !== "Customer requested refund" &&
                          order.refundReason !== "Customer refund at counter" && (
                            <div
                              className="inline-flex items-center gap-1 font-sans text-[11.5px] text-red-700/90 mt-1 bg-red-50/80 border border-red-200/80 px-1.5 py-0.5 rounded-[4px] max-w-full truncate"
                              title={`Refund Reason: ${order.refundReason}`}
                            >
                              <span className="font-semibold text-red-800 shrink-0">Reason:</span>
                              <span className="truncate">{order.refundReason}</span>
                            </div>
                          )}
                      </div>

                      <div className="text-right">
                        <div className="font-semibold text-[15px] text-galla-ink tabular-nums">
                          {formatRupee(effectiveOrderAmount)}
                        </div>
                        {order.status === "cancelled_refunded" ? (
                          <div className="space-y-0.5 mt-0.5">
                            {typeof order.advanceAmount === "number" && order.advanceAmount > 0 && (
                              <div className="font-sans text-[12px] text-galla-ink-soft font-medium flex items-center justify-end gap-1 tabular-nums">
                                <span>{formatRupee(order.advanceAmount)} adv. paid</span>
                                {(order.advancePaymentMode || order.paymentMode) && (
                                  <span className="capitalize text-[11px] font-normal px-1.5 py-0.5 rounded bg-galla-paper text-galla-ink-soft border border-galla-line/60">
                                    {order.advancePaymentMode || order.paymentMode}
                                  </span>
                                )}
                              </div>
                            )}
                            <div className="font-sans text-[12px] text-red-700 font-medium flex items-center justify-end gap-1 tabular-nums">
                              <span>
                                {order.refundAmount
                                  ? `${formatRupee(order.refundAmount)} refunded`
                                  : "Refunded"}
                              </span>
                              {order.refundMode && (
                                <span className="capitalize text-[11px] font-normal px-1.5 py-0.5 rounded bg-galla-paper text-galla-ink-soft border border-galla-line/60">
                                  {order.refundMode}
                                </span>
                              )}
                            </div>
                            {isPartialRefund && refundBreakdown.retainedAmount > 0 && (
                              <div className="font-sans text-[12px] text-galla-teal font-medium tabular-nums">
                                {formatRupee(refundBreakdown.retainedAmount)} kept
                              </div>
                            )}
                          </div>
                        ) : order.status === "cancelled_converted" ? (
                          <div className="font-sans text-[12px] text-purple-700 font-medium mt-0.5">
                            Converted
                          </div>
                        ) : effectiveDue > 0 ? (
                          <div className="space-y-0.5 mt-0.5">
                            {effectivePaid > 0 && (
                              <div className="font-sans text-[12px] text-galla-teal font-medium flex items-center justify-end gap-1 tabular-nums">
                                <span>
                                  {formatRupee(effectivePaid)}{" "}
                                  {order.status === "advance_paid" || order.scheduledFor
                                    ? "adv."
                                    : "paid"}
                                </span>
                                {order.paymentMode && (
                                  <span className="capitalize text-[11px] font-normal px-1.5 py-0.5 rounded bg-galla-paper text-galla-ink-soft border border-galla-line/60">
                                    {order.paymentMode}
                                  </span>
                                )}
                              </div>
                            )}
                            <div className="font-sans text-[12px] text-galla-brass font-medium tabular-nums">
                              {formatRupee(effectiveDue)} due
                            </div>
                          </div>
                        ) : order.advanceAmount && order.advanceAmount > 0 && order.advanceAmount < effectiveOrderAmount ? (
                          <div className="space-y-0.5 mt-0.5">
                            <div className="font-sans text-[12px] text-galla-ink-soft font-medium flex items-center justify-end gap-1 tabular-nums">
                              <span>{formatRupee(order.advanceAmount)} adv.</span>
                              {order.advancePaymentMode && (
                                <span className="capitalize text-[11px] font-normal px-1.5 py-0.5 rounded bg-galla-paper text-galla-ink-soft border border-galla-line/60">
                                  {order.advancePaymentMode}
                                </span>
                              )}
                            </div>
                            <div className="font-sans text-[12px] text-galla-teal font-medium flex items-center justify-end gap-1 tabular-nums">
                              <span>{formatRupee(effectiveOrderAmount - order.advanceAmount)} settled</span>
                              {order.paymentMode && (
                                <span className="capitalize text-[11px] font-normal px-1.5 py-0.5 rounded bg-galla-paper text-galla-ink-soft border border-galla-line/60">
                                  {order.paymentMode}
                                </span>
                              )}
                            </div>
                          </div>
                        ) : (
                          <div className="font-sans text-[12px] text-galla-ink-soft/80 mt-0.5 flex items-center justify-end gap-1">
                            <span>Settled</span>
                            {order.paymentMode && (
                              <span className="capitalize text-[11px] font-normal px-1.5 py-0.5 rounded bg-galla-paper text-galla-ink-soft border border-galla-line/60">
                                {order.paymentMode}
                              </span>
                            )}
                          </div>
                        )}
                      </div>

                      <div className="flex justify-center">
                        <StatusPill
                          status={effectiveStatus}
                          customLabel={
                            isPartialRefund && order.refundAmount
                              ? `${formatRupee(order.refundAmount)} Refunded`
                              : undefined
                          }
                          title={order.refundReason ? `Reason: ${order.refundReason}` : undefined}
                        />
                      </div>

                      <div className="flex items-center justify-end gap-2">
                        {effectiveStatus === "completed" || effectiveStatus === "replacement_completed" ? (
                          canOrderBeRefunded(order) && onOpenRefund ? (
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                onOpenRefund(order);
                              }}
                              className="inline-flex items-center text-[12px] font-sans font-medium px-2 py-1 rounded-[4px] bg-red-50 text-red-800 border border-red-300 hover:bg-red-100 hover:border-red-400 transition-all cursor-pointer shadow-2xs"
                              title="Process refund for this order"
                            >
                              Refund
                            </button>
                          ) : (
                            <span className="text-[12px] font-sans text-galla-ink-soft/40">—</span>
                          )
                        ) : effectiveStatus === "replacement_pending" || effectiveStatus === "replacement" ? (
                          <>
                            {isAppointmentDue && (
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  const isRep = effectiveStatus === "replacement_pending" || effectiveStatus === "replacement";
                                  const hasDeliverable = isRep || order.type === "Product sale" || Boolean(order.lineItems?.some((li) => !li.fulfilled));
                                  if (hasDeliverable && onOpenSettle) {
                                    onOpenSettle(order);
                                  } else {
                                    handleComplete(order.id);
                                  }
                                }}
                                disabled={loadingId === order.id}
                                className="inline-flex items-center gap-1 text-[12px] font-sans font-medium px-2.5 py-1 rounded-[4px] bg-green-50 text-green-800 border border-green-300 hover:bg-green-100 hover:border-green-400 transition-all cursor-pointer shadow-2xs disabled:opacity-50"
                                title={
                                  effectiveStatus === "replacement_pending" || effectiveStatus === "replacement"
                                    ? "Deliver replacement product and complete order"
                                    : order.type === "Product sale" || order.lineItems?.some((li) => !li.fulfilled)
                                    ? "Deliver products and complete order"
                                    : "Mark service as completed"
                                }
                              >
                                {loadingId === order.id ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin text-green-700" />
                                ) : (
                                  <>
                                    <span>
                                      {effectiveStatus === "replacement_pending" || effectiveStatus === "replacement" || order.type === "Product sale" || order.lineItems?.some((li) => !li.fulfilled)
                                        ? "Deliver & Done"
                                        : "Mark Done"}
                                    </span>
                                    <Check className="h-3.5 w-3.5 text-green-700" />
                                  </>
                                )}
                              </button>
                            )}
                            {onOpenRefund && order.paid > 0 ? (
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onOpenRefund(order);
                                }}
                                className="inline-flex items-center text-[12px] font-sans font-medium px-2 py-1 rounded-[4px] bg-red-50 text-red-800 border border-red-300 hover:bg-red-100 hover:border-red-400 transition-all cursor-pointer shadow-2xs"
                                title="Process refund"
                              >
                                Refund
                              </button>
                            ) : !isAppointmentDue ? (
                              <span className="text-[12px] font-sans text-galla-ink-soft/40">—</span>
                            ) : null}
                          </>
                        ) : effectiveStatus === "advance_paid" || effectiveStatus === "created" ? (
                          <>
                            {isAppointmentDue && (
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (onOpenSettle) {
                                    onOpenSettle(order);
                                  } else {
                                    handleComplete(order.id);
                                  }
                                }}
                                disabled={loadingId === order.id}
                                className="inline-flex items-center gap-1 text-[12px] font-sans font-medium px-2.5 py-1 rounded-[4px] bg-green-50 text-green-800 border border-green-300 hover:bg-green-100 hover:border-green-400 transition-all cursor-pointer shadow-2xs disabled:opacity-50"
                                title={`Settle ${formatRupee(order.amount - order.paid)} remaining balance and complete order`}
                              >
                                {loadingId === order.id ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin text-green-700" />
                                ) : (
                                  <>
                                    <span>Settle &amp; Done</span>
                                    <Check className="h-3.5 w-3.5 text-green-700" />
                                  </>
                                )}
                              </button>
                            )}
                            {onOpenRefund && order.paid > 0 ? (
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onOpenRefund(order);
                                }}
                                className="inline-flex items-center text-[12px] font-sans font-medium px-2 py-1 rounded-[4px] bg-red-50 text-red-800 border border-red-300 hover:bg-red-100 hover:border-red-400 transition-all cursor-pointer shadow-2xs"
                                title="Process refund"
                              >
                                Refund
                              </button>
                            ) : !isAppointmentDue ? (
                              <span className="text-[12px] font-sans text-galla-ink-soft/40">—</span>
                            ) : null}
                          </>
                        ) : (
                          <span className="text-[12px] font-sans text-galla-ink-soft/40">—</span>
                        )}

                        {/* 24-Hour Quick Edit & Delete Actions */}
                        {(() => {
                          const canEdit = canOrderBeModified24h(order).allowed;
                          const canDel = canOrderBeDeleted24h(order).allowed;
                          if (!canEdit && !canDel) return null;

                          return (
                            <div className="flex items-center gap-1 shrink-0 ml-1.5 pl-1.5 border-l border-galla-line/60">
                              {canEdit && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setOrderToEdit(order);
                                  }}
                                  className="p-1.5 rounded-[4px] text-galla-ink-soft hover:text-galla-teal hover:bg-galla-paper transition-colors cursor-pointer"
                                  title="Edit Order (within 24h)"
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </button>
                              )}
                              {canDel && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setOrderToDelete(order);
                                  }}
                                  className="p-1.5 rounded-[4px] text-galla-ink-soft hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                                  title="Delete / Void Order (within 24h)"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          );
                        })()}
                      </div>
                    </div>
                  );
                })}

                {recent24hOrders.length === 0 && (
                  <div className="p-8 text-center font-sans text-[13px] text-galla-ink-soft space-y-1.5">
                    {searchQuery ? (
                      <>
                        <p>No counter orders matching &ldquo;{searchQuery}&rdquo;</p>
                        <button
                          type="button"
                          onClick={() => setSearchQuery("")}
                          className="text-galla-teal hover:underline text-[12px] font-medium cursor-pointer"
                        >
                          Clear search filter
                        </button>
                      </>
                    ) : (
                      <p>No orders recorded in the last 24 hours.</p>
                    )}
                  </div>

                )}
              </div>
            </div>

            {/* Mobile & Compact Laptop Card Deck (Visible below 1280px) */}
            <div
              data-bg-scroll="true"
              className={`xl:hidden overflow-y-auto flex-1 min-h-0 p-1 pb-8 ${
                recent24hOrders.length > 0
                  ? "grid grid-cols-1 md:grid-cols-2 gap-3 content-start"
                  : "space-y-3"
              }`}
            >
              {recent24hOrders.map((order) => {
                const refundBreakdown = getOrderRefundBreakdown(order);
                const isPartialRefund = refundBreakdown.isPartialRefund;
                const { effectiveOrderAmount, effectivePaid, effectiveDue } = getOrderEffectiveBilling(order);
                const effectiveStatus = getOrderEffectiveStatus(order) as OrderStatus;
                const isReplacementOrder =
                  effectiveStatus === "replacement" ||
                  effectiveStatus === "replacement_pending";
                const isAdvanceOrder = effectiveStatus === "advance_paid";
                const isDueOrder = getOrderPendingDue(order) > 0 && !isAdvanceOrder;
                const isPendingOrder =
                  isAdvanceOrder ||
                  isReplacementOrder ||
                  (effectiveStatus === "created" && isDueOrder);
                const urgency = (isPendingOrder || isDueOrder) && order.scheduledFor ? getBookingUrgency(order.scheduledFor) : null;
                const isAppointmentDue = effectiveStatus === "created" || !isPendingOrder || !order.scheduledFor || (urgency !== null && urgency.daysAway <= 0);

                const isToday = urgency?.tone === "today";
                const isTomorrow = urgency?.tone === "tomorrow";
                const isOverdue = urgency?.tone === "overdue";
                const isProductSale = order.type === "Product sale";

                const showContactOptions = Boolean(
                  (isPendingOrder || isDueOrder) &&
                    order.scheduledFor &&
                    (isDueOrder
                      ? isToday || isOverdue
                      : isReplacementOrder || isProductSale
                        ? isToday || isOverdue
                        : isToday || isTomorrow || isOverdue)
                );

                const isProductInStock =
                  isProductSale && showContactOptions && !isReplacementOrder && !isDueOrder
                    ? checkOrderProductStockAvailability(order, products).isInStock
                    : undefined;

                const waUrl = showContactOptions
                  ? getWhatsAppReminderUrl({
                      phone: order.customerPhone,
                      customerName: order.customer,
                      salonName: salonName || "our salon",
                      bookingDate: order.scheduledFor,
                      bookingTime: order.scheduledTime,
                      orderType: order.type,
                      productName: order.itemsSummary,
                      orderId: order.id,
                      pendingAmount: effectiveDue,
                      isPaymentDue: isDueOrder,
                      isReplacement: isReplacementOrder,
                      isProductInStock,
                      isTomorrow: isTomorrow,
                      isToday: isToday,
                      isOverdue: isOverdue,
                    })
                  : null;

                return (
                  <div
                    key={`mobile-${order.id}`}
                    onClick={() => setSelectedOrderDetails(order)}
                    className="bg-galla-surface border border-galla-line/80 rounded-[12px] p-4 shadow-xs space-y-3 hover:border-galla-teal/40 active:scale-[0.99] transition-all cursor-pointer"
                  >
                    {/* Top Row: Order ID, Time & Status */}
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="tabular-nums text-[12px] font-bold text-galla-ink bg-galla-paper px-2 py-0.5 rounded border border-galla-line shrink-0 shadow-2xs">
                          #{formatDisplayNumber(order.id)}
                        </span>
                        <span className="text-[12px] text-galla-ink-soft truncate font-sans">
                          {order.time}
                        </span>
                      </div>
                      <StatusPill
                        status={effectiveStatus}
                        customLabel={
                          isPartialRefund && order.refundAmount
                            ? `${formatRupee(order.refundAmount)} Refunded`
                            : undefined
                        }
                      />
                    </div>

                    {/* Customer & Items Summary */}
                    <div className="min-w-0">
                      <div className="font-semibold text-[15px] text-galla-ink leading-tight truncate">
                        {order.customer}
                      </div>
                      <div className="font-sans text-[12.5px] text-galla-ink-soft mt-0.5 truncate">
                        {order.type} {order.itemsSummary ? `• ${order.itemsSummary}` : ""}
                      </div>
                      {order.notes && (
                        <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-950 text-[11px] mt-1 max-w-full truncate">
                          <span className="font-semibold text-[10px] bg-amber-200 px-1 rounded shrink-0">Note</span>
                          <span className="truncate">{formatNoteDisplay(order.notes)}</span>
                        </div>
                      )}
                      <OrderScheduleBadge
                        order={order}
                        isPendingOrder={isPendingOrder}
                        isDueOrder={isDueOrder}
                        isReplacementOrder={isReplacementOrder}
                        urgency={urgency}
                        onReschedule={setReschedulingOrder}
                      />
                    </div>

                    {/* Financial Figures Bar */}
                    <div className="flex items-center justify-between py-2 px-3 rounded-[6px] bg-galla-paper/70 border border-galla-line/70 text-[12px]">
                      <div className="flex items-center gap-3.5">
                        <div>
                          <span className="text-galla-ink-soft text-[10.5px] block font-medium">Total</span>
                          <span className="font-bold text-galla-ink tabular-nums text-[13px]">{formatRupee(effectiveOrderAmount)}</span>
                        </div>
                        <div>
                          <span className="text-galla-ink-soft text-[10.5px] block font-medium">Paid</span>
                          <span className="font-semibold text-emerald-700 tabular-nums text-[13px]">{formatRupee(effectivePaid)}</span>
                        </div>
                      </div>

                      {effectiveDue > 0 ? (
                        <div className="text-right">
                          <span className="text-rose-700 font-semibold text-[10.5px] block">Due Balance</span>
                          <span className="font-bold text-rose-700 tabular-nums text-[13px]">{formatRupee(effectiveDue)}</span>
                        </div>
                      ) : (
                        <div className="text-right">
                          <span className="text-galla-ink-soft text-[10.5px] block font-medium">Payment Mode</span>
                          <span className="capitalize font-medium text-galla-ink">{order.paymentMode || "Cash"}</span>
                        </div>
                      )}
                    </div>

                    {/* Quick Action Buttons Row */}
                    {(() => {
                      const canShowComplete = isAppointmentDue && (effectiveStatus === "advance_paid" || isReplacementOrder);
                      const canShowSettle = effectiveDue > 0 && Boolean(onOpenSettle);
                      const canShowRefund = canOrderBeRefunded(order) && Boolean(onOpenRefund) && (effectiveStatus === "completed" || effectiveStatus === "replacement_completed");
                      const canShowEditDelete = canOrderBeModified24h(order).allowed || canOrderBeDeleted24h(order).allowed;
                      const hasContactBtns = Boolean(showContactOptions && order.customerPhone);
                      if (!hasContactBtns && !canShowComplete && !canShowSettle && !canShowRefund && !canShowEditDelete) {
                        return null;
                      }
                      return (
                        <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-galla-line/50">
                          {/* Contact Actions */}
                          <div className="flex items-center gap-1.5">
                            {showContactOptions && order.customerPhone && (
                              <a
                                href={`tel:${order.customerPhone.replace(/\s+/g, "")}`}
                                onClick={(e) => e.stopPropagation()}
                                className="inline-flex items-center gap-1 text-[11.5px] font-sans font-medium px-2.5 py-1.5 rounded-[5px] bg-galla-surface hover:bg-galla-paper border border-galla-line text-galla-ink transition-colors shadow-2xs active:scale-95"
                                title={`Call ${order.customer}`}
                              >
                                <Phone className="h-3.5 w-3.5 text-galla-teal" />
                                <span>Call</span>
                              </a>
                            )}
                            {showContactOptions && waUrl && order.customerPhone && (
                              <a
                                href={waUrl}
                                onClick={(e) => e.stopPropagation()}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-[11.5px] font-sans font-medium px-2.5 py-1.5 rounded-[5px] bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 text-emerald-800 transition-colors shadow-2xs active:scale-95"
                                title={
                                  isDueOrder
                                    ? "Send pending balance reminder via WhatsApp"
                                    : isReplacementOrder
                                      ? "Notify customer replacement product arrived via WhatsApp"
                                      : isProductSale
                                        ? isProductInStock === false
                                          ? "Product out of stock — send delay apology asking customer not to arrive yet via WhatsApp"
                                          : "Send pickup ready notification via WhatsApp"
                                        : isOverdue
                                          ? "Send overdue booking follow-up via WhatsApp"
                                          : "Send appointment reminder via WhatsApp"
                                }
                              >
                                <MessageSquare className="h-3.5 w-3.5 text-emerald-700" />
                                <span>WhatsApp Msg</span>
                              </a>
                            )}
                          </div>

                      {/* Settlement / Complete Actions */}
                      <div className="flex items-center gap-1.5">
                        {isAppointmentDue && (effectiveStatus === "advance_paid" || isReplacementOrder) && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              const isRep = effectiveStatus === "replacement_pending" || effectiveStatus === "replacement";
                              const hasDeliverable = isRep || order.type === "Product sale" || Boolean(order.lineItems?.some((li) => !li.fulfilled));
                              if (hasDeliverable && onOpenSettle) {
                                onOpenSettle(order);
                              } else if (onCompleteOrder) {
                                handleComplete(order.id);
                              }
                            }}
                            disabled={loadingId === order.id}
                            className="inline-flex items-center gap-1 text-[11.5px] font-sans font-medium px-2.5 py-1.5 rounded-[5px] bg-green-50 text-green-800 border border-green-300 hover:bg-green-100 transition-colors shadow-2xs active:scale-95"
                          >
                            {loadingId === order.id ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin text-green-700" />
                            ) : (
                              <>
                                <span>Done</span>
                                <Check className="h-3.5 w-3.5 text-green-700" />
                              </>
                            )}
                          </button>
                        )}

                        {effectiveDue > 0 && onOpenSettle && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpenSettle(order);
                            }}
                            className="inline-flex items-center gap-1 text-[11.5px] font-sans font-semibold px-3 py-1.5 rounded-[5px] bg-galla-teal text-white hover:opacity-95 transition-opacity shadow-xs active:scale-95"
                          >
                            Settle Due
                          </button>
                        )}

                        {canOrderBeRefunded(order) && onOpenRefund && (effectiveStatus === "completed" || effectiveStatus === "replacement_completed") && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpenRefund(order);
                            }}
                            className="inline-flex items-center text-[11.5px] font-sans font-medium px-2 py-1.5 rounded-[5px] bg-red-50 text-red-800 border border-red-300 hover:bg-red-100 transition-colors shadow-2xs"
                          >
                            Refund
                          </button>
                        )}

                        {/* 24-Hour Quick Edit & Delete for Mobile */}
                        {(() => {
                          const canEdit = canOrderBeModified24h(order).allowed;
                          const canDel = canOrderBeDeleted24h(order).allowed;
                          if (!canEdit && !canDel) return null;

                          return (
                            <div className="flex items-center gap-1 shrink-0 ml-1">
                              {canEdit && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setOrderToEdit(order);
                                  }}
                                  className="p-1.5 rounded-[4px] border border-galla-line bg-galla-surface text-galla-ink hover:text-galla-teal transition-colors cursor-pointer"
                                  title="Edit Order (within 24h)"
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </button>
                              )}
                              {canDel && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setOrderToDelete(order);
                                  }}
                                  className="p-1.5 rounded-[4px] border border-red-200 bg-red-50 text-red-700 hover:bg-red-100 transition-colors cursor-pointer"
                                  title="Delete / Void Order (within 24h)"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          );
                        })()}
                      </div>
                    </div>
                      );
                    })()}
                  </div>
                );
              })}

              {recent24hOrders.length === 0 && (
                <div className="p-8 text-center font-sans text-[13px] text-galla-ink-soft space-y-1.5">
                  {searchQuery ? (
                    <>
                      <p>No counter orders matching &ldquo;{searchQuery}&rdquo;</p>
                      <button
                        type="button"
                        onClick={() => setSearchQuery("")}
                        className="text-galla-teal hover:underline text-[12px] font-medium cursor-pointer"
                      >
                        Clear search filter
                      </button>
                    </>
                  ) : (
                    <p>No orders recorded in the last 24 hours.</p>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      <RescheduleOrderModal
        order={reschedulingOrder}
        isOpen={Boolean(reschedulingOrder)}
        onClose={() => setReschedulingOrder(null)}
        salonName={salonName}
        products={products}
        onRescheduleSuccess={(updated) => {
          setSelectedOrderDetails((prev) =>
            prev && prev.id === updated.id ? updated : prev
          );
          if (onRescheduleOrder) {
            onRescheduleOrder(updated);
          }
        }}
      />

      {/* Order Details Modal */}
      <OrderDetailsModal
        order={selectedOrderDetails}
        isOpen={Boolean(selectedOrderDetails)}
        orders={orders}
        products={products}
        onClose={() => setSelectedOrderDetails(null)}
        salonName={salonName}
        onOpenSettle={onOpenSettle}
        onOpenReschedule={(ord) => {
          setReschedulingOrder(ord);
        }}
        onOpenRefund={onOpenRefund}
        onOpenEdit={(ord) => setOrderToEdit(ord)}
        onOpenDelete={(ord) => setOrderToDelete(ord)}
      />

      {/* Delete / Void Order Modal (24h) */}
      {orderToDelete && (
        <DeleteOrderModal
          order={orderToDelete}
          onClose={() => setOrderToDelete(null)}
          onDeleteSuccess={(deletedId, updatedProducts, revertedClearedOrderIds, deletedExpenseIds) => {
            onDeleteOrder?.(deletedId, updatedProducts, revertedClearedOrderIds, deletedExpenseIds);
            setOrderToDelete(null);
            if (selectedOrderDetails?.id === deletedId) {
              setSelectedOrderDetails(null);
            }
          }}
        />
      )}

      {/* Edit Order Modal (24h) */}
      {orderToEdit && (
        <NewOrderModal
          isOpen={true}
          editingOrder={orderToEdit}
          services={services}
          packages={packages}
          initialProducts={products}
          customers={customers}
          orders={orders}
          onClose={() => setOrderToEdit(null)}
          onEditOrder={(updated, clearedDueOrderIds, revertedClearedOrderIds, updatedProducts) => {
            onEditOrder?.(updated, clearedDueOrderIds, revertedClearedOrderIds, updatedProducts);
            setSelectedOrderDetails((prev) => (prev?.id === updated.id ? updated : prev));
            setOrderToEdit(null);
          }}
        />
      )}

      {/* Change Replacement Date Modal */}
      <ChangeReplacementDateModal
        replacement={selectedReplacementToChangeDate}
        isOpen={Boolean(selectedReplacementToChangeDate)}
        onClose={() => setSelectedReplacementToChangeDate(null)}
        salonName={salonName}
        onSuccess={(updated) => {
          setReplacementsList((prev) =>
            prev.map((item) => (item.id === updated.id ? updated : item))
          );
          onUpdateReplacement?.(updated);
          setSelectedReplacementToChangeDate(null);
        }}
      />
    </div>
  );
}
