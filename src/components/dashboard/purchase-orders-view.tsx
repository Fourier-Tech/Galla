"use client";

import React, { useState, useEffect, useMemo } from "react";
import {
  ArrowLeft,
  FileText,
  Clock,
  CheckCircle2,
  Building2,
  Phone,
  Search,
  PackagePlus,
  X,
  ChevronLeft,
  ChevronRight,
  MessageSquare,
  Calendar,
  ArrowUpDown,
  Undo2,
  Truck,
} from "lucide-react";
import { DashboardPurchaseOrder, DashboardSupplier, DashboardExpense, DashboardProduct, DashboardPurchaseOrderReturn } from "@/types/dashboard";
import {
  formatRupee,
  formatBookingDate,
  formatAppointmentTime,
  formatOrderTime,
  getBookingUrgency,
  getSupplierWhatsAppReminderUrl,
  getBillStatus,
  getBillLastUpdatedTime,
  getLocalDateString,
  getFirstDayOfCurrentMonth,
  formatDisplayNumber,
  formatNoteDisplay,
  type BillStatusKey,
} from "@/lib/utils";
import {
  getPurchaseOrdersAction,
} from "@/app/dashboard/actions";
import { PurchaseBillDetailsModal } from "./modals/purchase-bill-details-modal";
import { SettlePurchaseBillModal } from "./modals/settle-purchase-bill-modal";
import { ReschedulePurchaseOrderModal } from "./modals/reschedule-purchase-order-modal";
import { StatusPill } from "@/components/dashboard/status-pill";
import { ThemedFilterDropdown } from "@/components/dashboard/themed-filter-dropdown";
import { ListRowSkeleton, MobileCardSkeleton } from "@/components/ui/skeleton";



export type PurchaseBillFilterKey = "all" | BillStatusKey | "returns";

const BILL_FILTER_OPTIONS: { id: PurchaseBillFilterKey; label: string }[] = [
  { id: "all", label: "All Bills" },
  { id: "pending", label: "Pending" },
  { id: "advance", label: "Advance" },
  { id: "completed", label: "Completed" },
  { id: "returns", label: "Returns" },
];

interface PurchaseOrdersViewProps {
  onBack?: () => void;
  onOpenStockIn?: () => void;
  onOpenCompleteAdvance?: (po: DashboardPurchaseOrder) => void;
  onPaymentRecorded?: (
    updatedPO: DashboardPurchaseOrder,
    supplier?: DashboardSupplier,
    expense?: DashboardExpense,
    updatedProducts?: DashboardProduct[]
  ) => void;
  onStockDelivered?: (
    updatedPO: DashboardPurchaseOrder,
    updatedProducts?: DashboardProduct[]
  ) => void;
  onReschedulePurchaseOrder?: (updatedPO: DashboardPurchaseOrder) => void;
  showHeader?: boolean;
  searchQuery?: string;
  suppliers?: DashboardSupplier[];
  purchaseOrders?: DashboardPurchaseOrder[];
  salonName?: string;
  initialFilter?: PurchaseBillFilterKey;
}

interface ReturnEntryItem {
  id: string;
  po: DashboardPurchaseOrder;
  returnItem: DashboardPurchaseOrderReturn;
  returnedAtDate: string;
}

export function PurchaseOrdersView({
  onBack,
  onOpenStockIn,
  onOpenCompleteAdvance,
  onPaymentRecorded,
  onStockDelivered: _onStockDelivered,
  onReschedulePurchaseOrder,
  showHeader = true,
  searchQuery: externalSearchQuery,
  suppliers,
  purchaseOrders,
  salonName,
  initialFilter,
}: PurchaseOrdersViewProps) {
  const [orders, setOrders] = useState<DashboardPurchaseOrder[]>(purchaseOrders || []);
  const [prevPurchaseOrders, setPrevPurchaseOrders] = useState(purchaseOrders);
  const [isLoading, setIsLoading] = useState(!purchaseOrders || purchaseOrders.length === 0);

  if (purchaseOrders && purchaseOrders !== prevPurchaseOrders) {
    setPrevPurchaseOrders(purchaseOrders);
    setOrders(purchaseOrders);
    setIsLoading(false);
  }

  const [page, setPage] = useState(1);
  const pageSize = 20;
  const [activeFilter, setActiveFilter] = useState<PurchaseBillFilterKey>(initialFilter || "all");
  const [prevInitialFilter, setPrevInitialFilter] = useState(initialFilter);

  if (initialFilter !== undefined && initialFilter !== prevInitialFilter) {
    setPrevInitialFilter(initialFilter);
    setActiveFilter(initialFilter);
    setPage(1);
  }

  useEffect(() => {
    if (initialFilter) {
      setActiveFilter(initialFilter);
      setPage(1);
    }
  }, [initialFilter]);
  const [localSearchQuery, setLocalSearchQuery] = useState("");
  const activeSearchQuery = externalSearchQuery !== undefined ? externalSearchQuery : localSearchQuery;
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [sortOrder, setSortOrder] = useState<"newest" | "oldest">("newest");

  // Selected bill for view modal
  const [selectedBillForDetails, setSelectedBillForDetails] = useState<DashboardPurchaseOrder | null>(null);

  // "Pay Now" settlement dialog state
  const [selectedPOForPayment, setSelectedPOForPayment] = useState<DashboardPurchaseOrder | null>(null);

  // Reschedule delivery / payment due date modal state
  const [reschedulingState, setReschedulingState] = useState<{
    po: DashboardPurchaseOrder;
    mode: "delivery" | "due_date";
  } | null>(null);

  const handleOpenReschedule = (po: DashboardPurchaseOrder, mode: "delivery" | "due_date") => {
    setReschedulingState({ po, mode });
  };

  // Sync orders whenever suppliers prop is updated
  useEffect(() => {
    if (!suppliers || suppliers.length === 0) return;
    const supMap = new Map(suppliers.map((s) => [s.id, s]));
    setOrders((prev) =>
      prev.map((o) => {
        const s = supMap.get(o.supplierId);
        if (!s) return o;
        if (
          s.name !== o.supplierName ||
          s.phone !== o.supplierPhone ||
          s.companyName !== o.supplierCompany
        ) {
          return {
            ...o,
            supplierName: s.name || o.supplierName,
            supplierPhone: s.phone || o.supplierPhone,
            supplierCompany: s.companyName !== undefined ? s.companyName : o.supplierCompany,
          };
        }
        return o;
      })
    );
  }, [suppliers]);

  // Load orders on initial mount
  useEffect(() => {
    if (purchaseOrders && purchaseOrders.length > 0) {
      setIsLoading(false);
      return;
    }
    let ignore = false;
    setIsLoading(true);

    getPurchaseOrdersAction()
      .then((res) => {
        if (!ignore) {
          if (res.success && res.purchaseOrders) {
            setOrders(res.purchaseOrders);
          }
          setIsLoading(false);
        }
      })
      .catch(() => {
        if (!ignore) setIsLoading(false);
      });

    return () => {
      ignore = true;
    };
  }, [purchaseOrders]);

  // Orders filtered by active date range & search query (before status pill filter)
  const baseFilteredOrders = useMemo(() => {
    return orders.filter((o) => {
      if (startDate || endDate) {
        const candidateDates: string[] = [
          o.invoiceDate ? getLocalDateString(new Date(o.invoiceDate)) : "",
          o.createdAt ? getLocalDateString(new Date(o.createdAt)) : "",
          o.updatedAt ? getLocalDateString(new Date(o.updatedAt)) : "",
          ...(o.payments || []).map((p) => (p.recordedAt ? getLocalDateString(new Date(p.recordedAt)) : "")),
        ].filter((d): d is string => Boolean(d));

        const matchesDateRange = candidateDates.some((d) => {
          if (startDate && d < startDate) return false;
          if (endDate && d > endDate) return false;
          return true;
        });

        if (!matchesDateRange) return false;
      }

      const q = activeSearchQuery.trim().toLowerCase();
      if (!q) return true;

      const poNumMatch =
        o.purchaseOrderNumber?.toLowerCase().includes(q) ||
        formatDisplayNumber(o.purchaseOrderNumber)?.toLowerCase().includes(q);
      const supMatch = o.supplierName?.toLowerCase().includes(q);
      const invMatch = o.dealerInvoiceNumber?.toLowerCase().includes(q);
      const noteMatch = o.notes?.toLowerCase().includes(q);
      const itemMatch = o.items?.some((it) => it.productName.toLowerCase().includes(q));
      return Boolean(poNumMatch || supMatch || invMatch || noteMatch || itemMatch);
    });
  }, [orders, startDate, endDate, activeSearchQuery]);

  // ponytail: In-memory flatten of PO returns for ledger filtering. Ceiling: client-side memory if PO returns exceed thousands. Upgrade path: dedicated indexed server endpoint /api/purchase-orders/returns.
  const filteredReturnEntries = useMemo(() => {
    const list: ReturnEntryItem[] = [];

    for (const po of orders) {
      if (!po.returns || po.returns.length === 0) continue;

      for (let i = 0; i < po.returns.length; i++) {
        const ret = po.returns[i];
        const dateStr = ret.returnedAt
          ? getLocalDateString(new Date(ret.returnedAt))
          : po.createdAt
          ? getLocalDateString(new Date(po.createdAt))
          : "";

        if (startDate && dateStr && dateStr < startDate) continue;
        if (endDate && dateStr && dateStr > endDate) continue;

        const q = activeSearchQuery.trim().toLowerCase();
        if (q) {
          const matchProd = ret.productName?.toLowerCase().includes(q);
          const matchSup =
            po.supplierName?.toLowerCase().includes(q) ||
            po.supplierCompany?.toLowerCase().includes(q);
          const matchPO =
            po.purchaseOrderNumber?.toLowerCase().includes(q) ||
            formatDisplayNumber(po.purchaseOrderNumber)?.toLowerCase().includes(q);
          const matchInv = po.dealerInvoiceNumber?.toLowerCase().includes(q);
          const matchNote = ret.notes?.toLowerCase().includes(q) || po.notes?.toLowerCase().includes(q);
          if (!matchProd && !matchSup && !matchPO && !matchInv && !matchNote) continue;
        }

        list.push({
          id: `${po.id}-${ret.returnNumber || i}-${i}`,
          po,
          returnItem: ret,
          returnedAtDate: ret.returnedAt || po.createdAt || "",
        });
      }
    }

    return list.sort((a, b) => {
      const timeA = new Date(a.returnedAtDate).getTime() || 0;
      const timeB = new Date(b.returnedAtDate).getTime() || 0;
      return sortOrder === "newest" ? timeB - timeA : timeA - timeB;
    });
  }, [orders, startDate, endDate, activeSearchQuery, sortOrder]);

  // Live status counts scoped to active date range & search query (matching Orders Tab)
  const statusCounts = useMemo<Record<PurchaseBillFilterKey, number>>(() => {
    return {
      all: baseFilteredOrders.length,
      pending: baseFilteredOrders.filter((o) => getBillStatus(o).statusKey === "pending").length,
      advance: baseFilteredOrders.filter((o) => getBillStatus(o).statusKey === "advance").length,
      completed: baseFilteredOrders.filter((o) => getBillStatus(o).statusKey === "completed").length,
      returns: filteredReturnEntries.length,
    };
  }, [baseFilteredOrders, filteredReturnEntries.length]);

  // Highlight advance tab strictly when advance order triggers Overview urgency (Today or Overdue)
  const hasUrgentAdvance = useMemo(() => {
    return baseFilteredOrders.some((po) => {
      // Must be an active advance bill awaiting delivery
      if (getBillStatus(po).statusKey !== "advance") return false;
      const targetDate = po.expectedDeliveryDate || po.dueDate || po.invoiceDate;
      if (!targetDate) return false;
      const urgency = getBookingUrgency(targetDate);
      return urgency && (urgency.tone === "today" || urgency.tone === "overdue");
    });
  }, [baseFilteredOrders]);

  const stats = useMemo(() => {
    const totalPending = orders.reduce((sum, o) => sum + (o.amountPending || 0), 0);
    const pendingCount = orders.filter((o) => getBillStatus(o).statusKey === "pending").length;
    return { totalPending, pendingCount };
  }, [orders]);

  // Filtered and sorted orders (for all, pending, advance, completed)
  const filteredOrders = useMemo(() => {
    const result = baseFilteredOrders.filter((o) => {
      if (activeFilter === "returns") {
        if (!o.returns || o.returns.length === 0) return false;
      } else if (activeFilter !== "all") {
        const { statusKey } = getBillStatus(o);
        if (statusKey !== activeFilter) return false;
      }
      return true;
    });

    return result.sort((a, b) => {
      const getEffectiveTime = (item: DashboardPurchaseOrder) => {
        const tCreated = item.createdAt ? new Date(item.createdAt).getTime() : 0;
        const tInv = item.invoiceDate ? new Date(item.invoiceDate).getTime() : 0;
        const tUpdated = item.updatedAt ? new Date(item.updatedAt).getTime() : 0;
        const tPayments = (item.payments || []).map((p) => (p.recordedAt ? new Date(p.recordedAt).getTime() : 0));
        return Math.max(tCreated, tInv, tUpdated, ...tPayments);
      };
      const timeA = getEffectiveTime(a);
      const timeB = getEffectiveTime(b);
      return sortOrder === "newest" ? timeB - timeA : timeA - timeB;
    });
  }, [baseFilteredOrders, activeFilter, sortOrder]);

  const isReturnsFilter = activeFilter === "returns";
  const totalCount = isReturnsFilter ? filteredReturnEntries.length : filteredOrders.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const currentPage = Math.min(page, totalPages);

  const paginatedOrders = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredOrders.slice(start, start + pageSize);
  }, [filteredOrders, currentPage, pageSize]);

  const paginatedReturnEntries = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredReturnEntries.slice(start, start + pageSize);
  }, [filteredReturnEntries, currentPage, pageSize]);

  const handleOpenPayNow = (po: DashboardPurchaseOrder) => {
    if (getBillStatus(po).statusKey === "advance" && onOpenCompleteAdvance) {
      onOpenCompleteAdvance(po);
      return;
    }
    setSelectedPOForPayment(po);
  };

  const handlePaymentSuccess = (
    updatedPO: DashboardPurchaseOrder,
    supplier?: DashboardSupplier,
    expense?: DashboardExpense,
    updatedProducts?: DashboardProduct[]
  ) => {
    const enrichedPO = {
      ...updatedPO,
      lastUpdatedTime: "Today, Just now",
      updatedAt: new Date().toISOString(),
    };
    setOrders((prev) =>
      prev.map((o) => (o.id === enrichedPO.id ? enrichedPO : o))
    );
    if (selectedBillForDetails?.id === enrichedPO.id) {
      setSelectedBillForDetails(enrichedPO);
    }
    onPaymentRecorded?.(enrichedPO, supplier, expense, updatedProducts);
  };

  const handleRescheduleSuccess = (updatedPO: DashboardPurchaseOrder) => {
    const enrichedPO = {
      ...updatedPO,
      lastUpdatedTime: "Today, Just now",
      updatedAt: new Date().toISOString(),
    };
    setOrders((prev) =>
      prev.map((o) => (o.id === enrichedPO.id ? enrichedPO : o))
    );
    if (selectedBillForDetails?.id === enrichedPO.id) {
      setSelectedBillForDetails(enrichedPO);
    }
    onPaymentRecorded?.(enrichedPO);
    onReschedulePurchaseOrder?.(enrichedPO);
  };

  const handleResetFilters = () => {
    setActiveFilter("all");
    setLocalSearchQuery("");
    setStartDate("");
    setEndDate("");
    setSortOrder("newest");
    setPage(1);
  };

  const hasActiveFilters = Boolean(
    activeFilter !== "all" ||
    activeSearchQuery ||
    startDate ||
    endDate ||
    sortOrder !== "newest"
  );

  return (
    <div className="space-y-4 w-full animate-in fade-in duration-150">
      {/* Top Header with Back Button */}
      {showHeader && (
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="text-[24px] font-bold tracking-[-0.01em] text-galla-ink">
              Purchase Orders &amp; Bills
            </h2>
            <p className="font-sans text-[13px] text-galla-ink-soft mt-0.5">
              Track dealer stock-in orders, credit balances &bull; record later settlements
            </p>
            {onBack && (
              <div className="mt-1.5">
                <button
                  type="button"
                  onClick={onBack}
                  className="inline-flex items-center mt-3 gap-1 text-[12px] font-sans font-medium text-galla-teal hover:text-galla-teal/80 hover:underline cursor-pointer transition-colors group bg-transparent border-0 p-0"
                  title="Return to products and stock list"
                >
                  <ArrowLeft className="h-3.5 w-3.5 transition-transform group-hover:-translate-x-0.5" />
                  <span>Back to Inventory</span>
                </button>
              </div>
            )}
          </div>

          {onOpenStockIn && (
            <button
              type="button"
              onClick={onOpenStockIn}
              className="inline-flex items-center gap-1.5 bg-galla-teal hover:opacity-95 text-white font-sans text-[13px] font-medium px-[13px] py-[8px] rounded-[5px] shadow-sm transition-all cursor-pointer self-start sm:self-auto shrink-0"
            >
              <PackagePlus className="h-4 w-4" />
              <span>Stock In (PO)</span>
            </button>
          )}
        </div>
      )}

      {/* Top Search & Filter Bar (Matching Orders Tab) */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        {/* Search Input (Shown when not controlled externally) */}
        {externalSearchQuery === undefined ? (
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-[5px] bg-galla-surface border border-galla-line w-full lg:w-72 focus-within:border-galla-teal focus-within:ring-1 focus-within:ring-galla-teal transition-all shadow-2xs">
            <Search className="h-3.5 w-3.5 text-galla-ink-soft shrink-0" />
            <input
              type="text"
              value={localSearchQuery}
              onChange={(e) => {
                setLocalSearchQuery(e.target.value);
                setPage(1);
              }}
              placeholder="Search PO#, supplier, invoice, product..."
              className="w-full bg-transparent font-sans text-[12.5px] text-galla-ink placeholder:text-galla-ink-soft/60 outline-none"
            />
            {localSearchQuery && (
              <button
                type="button"
                onClick={() => {
                  setLocalSearchQuery("");
                  setPage(1);
                }}
                className="text-galla-ink-soft hover:text-galla-ink cursor-pointer p-0.5"
                title="Clear search"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        ) : (
          <div className="text-[13px] font-sans text-galla-ink-soft flex items-center gap-2">
            <FileText className="h-4 w-4 text-galla-teal shrink-0" />
            <span>Dealer Bills &amp; Deliveries Ledger</span>
          </div>
        )}

        {/* Date Range & Sort Controls (Matching Orders Tab) */}
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Date Range Inputs */}
          <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-[5px] bg-galla-surface border border-galla-line text-galla-ink text-[12px] shadow-xs focus-within:border-galla-teal focus-within:ring-1 focus-within:ring-galla-teal transition-all">
            <Calendar className="h-3.5 w-3.5 text-galla-ink-soft shrink-0" />
            <span className="text-[11px] font-medium text-galla-ink-soft">From</span>
            <input
              type="date"
              value={startDate}
              onChange={(e) => {
                setStartDate(e.target.value);
                setPage(1);
              }}
              className="bg-transparent text-galla-ink text-[12px] outline-none cursor-pointer tabular-nums"
              title="Filter from bill invoice date"
            />
            <span className="text-[11px] font-medium text-galla-ink-soft/70">&ndash;</span>
            <span className="text-[11px] font-medium text-galla-ink-soft">To</span>
            <input
              type="date"
              value={endDate}
              min={startDate || undefined}
              onChange={(e) => {
                setEndDate(e.target.value);
                setPage(1);
              }}
              className="bg-transparent text-galla-ink text-[12px] outline-none cursor-pointer tabular-nums"
              title="Filter to bill invoice date"
            />
            {(startDate || endDate) && (
              <button
                type="button"
                onClick={() => {
                  setStartDate("");
                  setEndDate("");
                  setPage(1);
                }}
                className="text-galla-ink-soft hover:text-galla-ink cursor-pointer p-0.5 ml-0.5"
                title="Clear date range"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {/* Quick Presets */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                const todayStr = getLocalDateString(new Date()) || "";
                if (startDate === todayStr && endDate === todayStr) {
                  setStartDate("");
                  setEndDate("");
                } else {
                  setStartDate(todayStr);
                  setEndDate(todayStr);
                }
                setPage(1);
              }}
              className={`px-2.5 py-1.5 rounded-[5px] text-[12px] font-sans font-medium transition-all cursor-pointer border ${
                startDate === getLocalDateString(new Date()) && endDate === getLocalDateString(new Date())
                  ? "bg-galla-teal text-white border-galla-teal shadow-xs"
                  : "bg-galla-surface text-galla-ink-soft border-galla-line hover:text-galla-ink hover:border-galla-ink-soft/40"
              }`}
              title="Filter bills for today only"
            >
              Today
            </button>

            <button
              type="button"
              onClick={() => {
                const firstDay = getFirstDayOfCurrentMonth();
                const todayStr = getLocalDateString(new Date()) || "";
                if (startDate === firstDay && endDate === todayStr) {
                  setStartDate("");
                  setEndDate("");
                } else {
                  setStartDate(firstDay);
                  setEndDate(todayStr);
                }
                setPage(1);
              }}
              className={`px-2.5 py-1.5 rounded-[5px] text-[12px] font-sans font-medium transition-all cursor-pointer border ${
                startDate === getFirstDayOfCurrentMonth() && endDate === getLocalDateString(new Date())
                  ? "bg-galla-teal text-white border-galla-teal shadow-xs"
                  : "bg-galla-surface text-galla-ink-soft border-galla-line hover:text-galla-ink hover:border-galla-ink-soft/40"
              }`}
              title="Filter bills from the 1st of this month to today"
            >
              This Month
            </button>
          </div>

          {/* Sort By Date */}
          <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-[5px] bg-galla-surface border border-galla-line text-galla-ink shadow-xs">
            <ArrowUpDown className="h-3.5 w-3.5 text-galla-ink-soft shrink-0" />
            <select
              value={sortOrder}
              onChange={(e) => {
                setSortOrder(e.target.value as "newest" | "oldest");
                setPage(1);
              }}
              className="bg-transparent font-sans text-[12px] text-galla-ink outline-none cursor-pointer"
              title="Sort bills by date"
            >
              <option value="newest">Newest First</option>
              <option value="oldest">Oldest First</option>
            </select>
          </div>
        </div>
      </div>

      {/* Filter Controls (Dropdown on Mobile & Tablet, Pills on Laptop) & Reset Action */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="w-full lg:w-auto flex flex-wrap items-center gap-2">
          <ThemedFilterDropdown
            value={activeFilter}
            onChange={(val) => {
              setActiveFilter(val as PurchaseBillFilterKey);
              setPage(1);
            }}
            allLabel="All Bills"
            totalCount={statusCounts.all ?? 0}
            options={BILL_FILTER_OPTIONS.filter((opt) => opt.id !== "all").map((opt) => ({
              value: opt.id,
              label: opt.label,
              count: statusCounts[opt.id] ?? 0,
            }))}
            className="lg:hidden"
          />

          <div className="hidden lg:flex flex-wrap items-center gap-2">
            {BILL_FILTER_OPTIONS.map((opt) => {
              const isActive = activeFilter === opt.id;
              const count = statusCounts[opt.id] ?? 0;
              const isAdvanceTab = opt.id === "advance";
              const showAdvanceNotification = isAdvanceTab && hasUrgentAdvance && count > 0;

              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setActiveFilter(opt.id);
                    setPage(1);
                  }}
                  className={`relative inline-flex items-center gap-1.5 px-[13px] py-[6px] rounded-[5px] text-[13px] font-sans font-medium transition-all cursor-pointer border ${
                    isActive
                      ? "bg-galla-teal text-white border-galla-teal shadow-xs"
                      : showAdvanceNotification
                      ? "bg-rose-50/90 hover:bg-rose-100 text-rose-900 border-rose-300 ring-2 ring-rose-400/40 shadow-xs"
                      : "bg-galla-surface text-galla-ink-soft border-galla-line hover:text-galla-ink hover:border-galla-ink-soft/40"
                  }`}
                  title={
                    showAdvanceNotification
                      ? `${count} advance order(s) scheduled for today or overdue`
                      : undefined
                  }
                >
                  <span>{opt.label} ({count})</span>
                  {showAdvanceNotification && (
                    <span className="relative flex h-2 w-2 ml-0.5">
                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-75"></span>
                      <span className="relative inline-flex rounded-full h-2 w-2 bg-rose-600"></span>
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Small Pending / Credit Balance Badge */}
          {stats.totalPending > 0 ? (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[4px] bg-amber-50/90 border border-amber-200 text-amber-900 font-sans text-[12px] font-medium shadow-2xs">
              <Clock className="h-3.5 w-3.5 text-amber-700 shrink-0" />
              <span>
                Pending: <strong className="tabular-nums font-semibold text-amber-950">{formatRupee(stats.totalPending)}</strong>
              </span>
            </span>
          ) : stats.totalPending < 0 ? (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[4px] bg-emerald-50/90 border border-emerald-200 text-emerald-900 font-sans text-[12px] font-medium shadow-2xs">
              <Clock className="h-3.5 w-3.5 text-emerald-700 shrink-0" />
              <span>
                Credit Balance: <strong className="tabular-nums font-semibold text-emerald-950">{formatRupee(Math.abs(stats.totalPending))}</strong>
              </span>
            </span>
          ) : null}
        </div>

        {hasActiveFilters && (
          <button
            type="button"
            onClick={handleResetFilters}
            className="ml-auto text-[12.5px] font-sans text-galla-teal hover:underline font-medium cursor-pointer"
          >
            Reset all filters
          </button>
        )}
      </div>

      {/* Bills / Returns Container */}
      <div
        className={
          isReturnsFilter
            ? "bg-galla-surface border border-galla-line rounded-[6px] overflow-hidden shadow-2xs"
            : "xl:bg-galla-surface xl:border xl:border-galla-line xl:rounded-[6px] xl:overflow-hidden xl:shadow-2xs bg-transparent border-0 rounded-none overflow-visible shadow-none"
        }
      >
        {isReturnsFilter ? (
          /* Returns List View - matching Expenses Tab style */
          <div className="divide-y divide-galla-line">
            {isLoading ? (
              <ListRowSkeleton rows={6} />
            ) : paginatedReturnEntries.length === 0 ? (
              <div className="py-20 text-center text-galla-ink-soft font-sans text-[13px]">
                No stock returns or replacements found matching your filter.
              </div>
            ) : (
              paginatedReturnEntries.map((entry) => {
                const ret = entry.returnItem;
                const po = entry.po;
                const isReplacement =
                  ret.refundMode === "replacement_pending" ||
                  Boolean(ret.replacementStatus) ||
                  (ret as any).customerResolution === "replacement";

                const isDefective = ret.stockType === "defective";
                const stockTypeBadge = isDefective
                  ? { label: "Defective Stock", style: "bg-rose-50 text-rose-800 border-rose-200" }
                  : ret.stockType === "use"
                  ? { label: "Salon In-Use", style: "bg-purple-50 text-purple-700 border-purple-200" }
                  : { label: "Retail Sell Stock", style: "bg-amber-50 text-amber-800 border-amber-200" };

                const formattedDate = entry.returnedAtDate ? formatOrderTime(entry.returnedAtDate) : "";
                const returnAmount = ret.totalRefundAmount || (ret.unitCost * ret.quantity) || 0;

                const modeLabel = isReplacement
                  ? ret.replacementStatus === "fulfilled"
                    ? "Replacement Arrived"
                    : "Awaiting Replacement"
                  : ret.amountDeductedFromDue > 0 && returnAmount === ret.amountDeductedFromDue
                  ? "Deducted from Due"
                  : (ret.refundMode as string) === "credit"
                  ? "Supplier Credit"
                  : ret.refundMode === "cash"
                  ? "Cash Refund"
                  : ret.refundMode === "upi"
                  ? "UPI Refund"
                  : ret.refundMode === "card"
                  ? "Card Refund"
                  : ret.refundMode === "bank_transfer"
                  ? "Bank Transfer"
                  : ret.amountDeductedFromDue > 0
                  ? `Deduction + ${ret.refundMode?.toUpperCase()}`
                  : "Refund";

                return (
                  <div
                    key={entry.id}
                    onClick={() => setSelectedBillForDetails(po)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setSelectedBillForDetails(po);
                      }
                    }}
                    className="flex items-center justify-between px-[21px] py-[16px] hover:bg-galla-paper/60 transition-colors cursor-pointer group select-none"
                    title="Click to view purchase order bill details"
                  >
                    <div className="min-w-0 flex-1 pr-4">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-sans font-semibold text-[15px] text-galla-ink group-hover:text-galla-teal transition-colors">
                          {ret.quantity}x {ret.productName}
                        </span>
                        <span
                          className={`inline-block px-2 py-0.5 rounded-[4px] border text-[11px] font-semibold ${
                            isReplacement
                              ? "bg-blue-50 text-blue-700 border-blue-200"
                              : "bg-rose-50 text-rose-700 border-rose-200"
                          }`}
                        >
                          {isReplacement ? "Replacement" : "Return"}
                        </span>
                        <span
                          className={`inline-block px-2 py-0.5 rounded-[4px] border text-[11px] font-medium ${stockTypeBadge.style}`}
                        >
                          {stockTypeBadge.label}
                        </span>
                      </div>

                      <div className="font-sans text-[12px] text-galla-ink-soft mt-1 flex items-center gap-1.5 flex-wrap">
                        <span className="tabular-nums text-[13px] font-normal text-galla-ink-soft">
                          {formatDisplayNumber(po.purchaseOrderNumber)}
                        </span>
                        <span>&bull;</span>
                        <span className="text-galla-ink font-medium">
                          {po.supplierName || po.supplierCompany || "Supplier"}
                        </span>
                        {formattedDate && (
                          <>
                            <span>&bull;</span>
                            <span>{formattedDate}</span>
                          </>
                        )}
                      </div>

                      {ret.notes && (
                        <div
                          className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[4px] bg-amber-50/90 border border-amber-200 text-amber-950 font-sans text-[11.5px] mt-1.5 max-w-full shadow-2xs"
                          title={`Note: ${formatNoteDisplay(ret.notes)}`}
                        >
                          <span className="font-semibold not-italic text-[10px] bg-amber-200 text-amber-950 px-1.5 py-0.5 rounded shrink-0">
                            Note
                          </span>
                          <span className="truncate font-medium">{formatNoteDisplay(ret.notes)}</span>
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <div className="text-right">
                        <div
                          className={`font-semibold text-[15px] tabular-nums ${
                            isReplacement ? "text-blue-800" : "text-emerald-700"
                          }`}
                        >
                          {isReplacement
                            ? `${ret.quantity} pcs replaced`
                            : `+${formatRupee(returnAmount)}`}
                        </div>
                        <div className="text-[11px] text-galla-ink-soft mt-0.5">
                          {modeLabel}
                        </div>
                      </div>
                      <ChevronRight className="h-4 w-4 text-galla-ink-soft/40 group-hover:text-galla-teal group-hover:translate-x-0.5 transition-all shrink-0" />
                    </div>
                  </div>
                );
              })
            )}
          </div>
        ) : (
          /* Desktop Table View - All Bills */
          <div className="overflow-x-auto">
            {/* Desktop Table View (Visible on 1280px+) */}
            <div className="hidden xl:block">
              {/* Desktop Table Header - Matching Orders Tab Layout */}
              <div className="grid grid-cols-[105px_minmax(210px,1.4fr)_165px_135px_135px] gap-x-4 items-center px-[21px] py-[12px] bg-galla-paper/60 border-b border-galla-line text-[12px] font-medium text-galla-ink-soft">
                <span>Order / Bill</span>
                <span>Supplier</span>
                <span className="text-right">Settlement</span>
                <span className="text-center">Status</span>
                <span className="text-right">Action</span>
              </div>

            {/* Table Rows */}
            <div className="divide-y divide-galla-line">
              {isLoading ? (
                <ListRowSkeleton rows={6} />
              ) : paginatedOrders.length === 0 ? (
                <div className="py-20 text-center text-galla-ink-soft font-sans text-[13px]">
                  No purchase orders found matching your filter.
                </div>
              ) : (
                paginatedOrders.map((po) => {
                  const billStatus = getBillStatus(po);
                  const isCompleted = billStatus.statusKey === "completed";
                  const isPendingBill = billStatus.statusKey === "pending";
                  const isPendingPayment = !isCompleted && po.amountPending > 0;
                  const hasPendingDelivery = !isCompleted && po.stockAllocated === false;

                  const isAdvancePurchase =
                    hasPendingDelivery &&
                    (po.settlementMode === "advance" ||
                      Boolean(po.expectedDeliveryDate) ||
                      Boolean(po.notes && /advance/i.test(po.notes)));

                  // Delivery Date & Urgency (Only if delivery is pending)
                  const targetDeliveryDate = hasPendingDelivery
                    ? po.expectedDeliveryDate
                    : undefined;

                  const deliveryUrgency = targetDeliveryDate ? getBookingUrgency(targetDeliveryDate) : null;
                  const isDeliveryToday = hasPendingDelivery && deliveryUrgency?.tone === "today";
                  const isDeliveryOverdue = hasPendingDelivery && deliveryUrgency?.tone === "overdue";

                  const deliveryDateStr = targetDeliveryDate ? formatBookingDate(targetDeliveryDate) : "";
                  const deliveryTimeStr = po.deliveryTime ? formatAppointmentTime(po.deliveryTime) : null;
                  const fullDeliverySlot = deliveryTimeStr ? `${deliveryDateStr}, ${deliveryTimeStr}` : deliveryDateStr;

                  // Urgency only on the selected date (Today) or Overdue
                  const deliveryBadgeStyle = isDeliveryToday
                    ? "text-rose-800 bg-rose-50 border-rose-300 font-semibold shadow-xs"
                    : isDeliveryOverdue
                    ? "text-red-900 bg-red-100 border-red-300 font-semibold"
                    : "text-galla-ink-soft bg-galla-paper border-galla-line/80 font-normal";

                  const deliveryBadgeLabel = isDeliveryToday
                    ? `Delivery Today (${fullDeliverySlot})`
                    : isDeliveryOverdue
                    ? `Delivery Overdue (${fullDeliverySlot})`
                    : `Expected: ${fullDeliverySlot}`;

                  // Payment Due Date & Urgency
                  const targetDueDate = isPendingPayment ? po.dueDate : undefined;
                  const dueUrgency = (isPendingPayment && targetDueDate) ? getBookingUrgency(targetDueDate) : null;
                  const isPaymentDueToday = isPendingPayment && dueUrgency?.tone === "today";
                  const isPaymentOverdue = isPendingPayment && dueUrgency?.tone === "overdue";

                  const dueDateStr = targetDueDate ? formatBookingDate(targetDueDate) : "";
                  const dueBadgeStyle = isPaymentDueToday
                    ? "text-rose-800 bg-rose-50 border-rose-300 font-semibold"
                    : isPaymentOverdue
                    ? "text-red-900 bg-red-100 border-red-300 font-semibold"
                    : "text-galla-ink-soft bg-galla-paper border-galla-line/80 font-normal";

                  const dueBadgeLabel = isPaymentDueToday
                    ? `Payment Due Today (${dueDateStr})`
                    : isPaymentOverdue
                    ? `Payment Overdue (${dueDateStr})`
                    : `Due: ${dueDateStr}`;

                  const showContactOptions = Boolean(
                    isDeliveryToday || isDeliveryOverdue || isPaymentDueToday || isPaymentOverdue
                  );

                  const itemsSummary =
                    po.items && po.items.length > 0
                      ? po.items
                          .map(
                            (it) =>
                              `${it.productName} (${(it.quantityForSell || 0) + (it.quantityForUse || 0)} pcs)`
                          )
                          .join(", ")
                      : undefined;

                  const isDeliveryContact = Boolean(isDeliveryToday || isDeliveryOverdue);
                  const waMode: "delivery" | "payment_due" | "advance" = isDeliveryContact
                    ? po.amountPending > 0
                      ? "advance"
                      : "delivery"
                    : "payment_due";
                  const waTitle = isDeliveryContact
                    ? "Ask supplier for delivery / dispatch update via WhatsApp"
                    : "Message supplier about pending bill payment via WhatsApp";

                  const waUrl = showContactOptions
                    ? getSupplierWhatsAppReminderUrl({
                        phone: po.supplierPhone,
                        supplierName: po.supplierName,
                        salonName: salonName,
                        poNumber: po.purchaseOrderNumber,
                        dealerInvoiceNumber: po.dealerInvoiceNumber,
                        deliveryDate: targetDeliveryDate,
                        deliveryTime: po.deliveryTime,
                        dueDate: targetDueDate,
                        totalAmount: po.totalAmount,
                        amountPaid: po.amountPaid,
                        amountPending: po.amountPending,
                        itemsSummary,
                        items: po.items,
                        mode: waMode,
                        isAdvance: isDeliveryContact,
                      })
                    : null;

                  const lastUpdatedTime = getBillLastUpdatedTime(po);

                  return (
                    <div
                      key={po.id}
                      onClick={() => setSelectedBillForDetails(po)}
                      className="grid grid-cols-[105px_minmax(210px,1.4fr)_165px_135px_135px] gap-x-4 items-center px-[21px] py-[16px] hover:bg-galla-paper/50 transition-colors cursor-pointer group"
                    >
                      {/* Column 1: Order / Bill */}
                      <div className="space-y-0.5">
                        <span className="tabular-nums text-[13px] font-normal text-galla-ink-soft block">
                          {formatDisplayNumber(po.purchaseOrderNumber)}
                        </span>
                        {po.dealerInvoiceNumber && (
                          <div className="mt-1">
                            <span
                              className="inline-flex items-center text-[11px] tabular-nums px-1.5 py-0.2 rounded bg-galla-paper text-galla-ink-soft border border-galla-line font-medium truncate max-w-full"
                              title={`Dealer Invoice Number: ${po.dealerInvoiceNumber}`}
                            >
                              Inv: #{po.dealerInvoiceNumber}
                            </span>
                          </div>
                        )}
                        {po.returns && po.returns.length > 0 && (
                          <div className="mt-1">
                            <span
                              className="inline-flex items-center gap-1 text-[11px] font-medium px-1.5 py-0.5 rounded bg-purple-50 text-purple-700 border border-purple-200"
                              title={`${po.returns.length} return / refund event(s)`}
                            >
                              <Undo2 className="h-3 w-3 shrink-0" />
                              <span>{po.returns.length} Return{po.returns.length > 1 ? "s" : ""}</span>
                            </span>
                          </div>
                        )}
                      </div>

                      {/* Column 2: Supplier */}
                      <div className="min-w-0 pr-4 space-y-0.5">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-sans font-semibold text-[15px] text-galla-ink leading-snug">
                            {po.supplierName}
                          </span>
                          {po.supplierCompany && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-sans px-1.5 py-0.2 rounded bg-galla-paper border border-galla-line text-galla-ink-soft">
                              <Building2 className="h-3 w-3" />
                              <span>{po.supplierCompany}</span>
                            </span>
                          )}
                        </div>

                        {po.supplierPhone && (
                          <div className="tabular-nums text-[13px] text-galla-ink-soft mt-0.5 truncate">
                            <a
                              href={`tel:${po.supplierPhone.replace(/\D/g, "")}`}
                              onClick={(e) => e.stopPropagation()}
                              className="hover:text-galla-teal hover:underline transition-colors inline-flex items-center gap-1"
                              title={`Call ${po.supplierName}: ${po.supplierPhone}`}
                            >
                              <Phone className="h-3 w-3 shrink-0" />
                              <span>{po.supplierPhone}</span>
                            </a>
                          </div>
                        )}

                        {/* Order and Date & Time (Matching Orders Tab) */}
                        <div className="font-sans text-[12px] text-galla-ink-soft mt-0.5 truncate">
                          Stock Purchase &bull; {formatOrderTime(po.invoiceDate || po.createdAt)}
                        </div>

                        {/* Last Update */}
                        {lastUpdatedTime && (
                          <div className="font-sans text-[11px] text-galla-ink-soft/75 mt-0.5 flex items-center gap-1 truncate">
                            <span className="text-galla-ink-soft/60">Last update:</span>
                            <span className="font-medium text-galla-ink-soft">{lastUpdatedTime}</span>
                          </div>
                        )}

                        {po.notes && (
                          <div
                            className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[4px] bg-amber-50/90 border border-amber-200 text-amber-950 font-sans text-[11.5px] mt-1 max-w-full shadow-2xs"
                            title={`Note: ${formatNoteDisplay(po.notes)}`}
                          >
                            <span className="font-semibold not-italic text-[10px] bg-amber-200 text-amber-950 px-1.5 py-0.5 rounded shrink-0">
                              Note
                            </span>
                            <span className="truncate font-medium">{formatNoteDisplay(po.notes)}</span>
                          </div>
                        )}

                        {/* Advance / Delivery Schedule & Due Urgency */}
                        {!isCompleted && (hasPendingDelivery || targetDeliveryDate || isPendingPayment || targetDueDate) && (
                          <div className="mt-1.5 space-y-1.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {targetDeliveryDate ? (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleOpenReschedule(po, "delivery");
                                  }}
                                  className={`inline-flex items-center gap-1 font-sans text-[11.5px] border px-2 py-0.5 rounded-[4px] shadow-2xs hover:opacity-85 hover:shadow-xs transition-all cursor-pointer group ${deliveryBadgeStyle}`}
                                  title="Click to reschedule delivery date & time"
                                >
                                  <Calendar className="h-3 w-3 shrink-0" />
                                  <span>{deliveryBadgeLabel}</span>
                                  <span className="text-[10px] opacity-75 underline ml-0.5 group-hover:opacity-100 font-normal">
                                    Reschedule
                                  </span>
                                </button>
                              ) : hasPendingDelivery ? (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleOpenReschedule(po, "delivery");
                                  }}
                                  className="inline-flex items-center gap-1 font-sans text-[11px] text-amber-800 bg-amber-50/90 border border-amber-200/80 px-2 py-0.5 rounded-[4px] font-medium hover:bg-amber-100 transition-all cursor-pointer group"
                                  title="Click to set expected delivery date"
                                >
                                  <Calendar className="h-3 w-3 text-amber-700 shrink-0" />
                                  <span>Set Delivery Date</span>
                                  <span className="text-[10px] opacity-75 underline ml-0.5 group-hover:opacity-100 font-normal">
                                    + Add
                                  </span>
                                </button>
                              ) : null}

                              {/* Payment Due Date badge */}
                              {isPendingPayment && (
                                po.dueDate ? (
                                  targetDueDate !== targetDeliveryDate && (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleOpenReschedule(po, "due_date");
                                      }}
                                      className={`inline-flex items-center gap-1 font-sans text-[11.5px] border px-2 py-0.5 rounded-[4px] shadow-2xs hover:opacity-85 hover:shadow-xs transition-all cursor-pointer group ${dueBadgeStyle}`}
                                      title="Click to reschedule payment due date"
                                    >
                                      <Clock className="h-3 w-3 shrink-0" />
                                      <span>{dueBadgeLabel}</span>
                                      <span className="text-[10px] opacity-75 underline ml-0.5 group-hover:opacity-100 font-normal">
                                        Reschedule
                                      </span>
                                    </button>
                                  )
                                ) : isPendingBill ? (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleOpenReschedule(po, "due_date");
                                    }}
                                    className="inline-flex items-center gap-1 font-sans text-[11px] text-amber-800 bg-amber-50/90 border border-amber-200/80 px-2 py-0.5 rounded-[4px] font-medium hover:bg-amber-100 transition-all cursor-pointer group"
                                    title="Click to set payment due date"
                                  >
                                    <Clock className="h-3 w-3 text-amber-700 shrink-0" />
                                    <span>Set Due Date</span>
                                    <span className="text-[10px] opacity-75 underline ml-0.5 group-hover:opacity-100 font-normal">
                                      + Add
                                    </span>
                                  </button>
                                ) : null
                              )}
                            </div>

                            {/* Call & WhatsApp & Reschedule Action Buttons */}
                            {showContactOptions && (
                              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                                {po.supplierPhone ? (
                                  <a
                                    href={`tel:${po.supplierPhone.replace(/\D/g, "")}`}
                                    onClick={(e) => e.stopPropagation()}
                                    className="inline-flex items-center gap-1 text-[11.5px] font-sans font-medium px-2 py-0.5 rounded-[4px] bg-amber-100/70 hover:bg-amber-100 text-amber-900 border border-amber-300 transition-colors shadow-2xs cursor-pointer"
                                    title={`Call supplier: ${po.supplierPhone}`}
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
                                    title={waTitle}
                                  >
                                    <MessageSquare className="h-3 w-3 text-emerald-700 shrink-0" />
                                    <span>WhatsApp Msg</span>
                                  </a>
                                ) : null}
                              </div>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Column 3: Settlement (Matching Orders Tab Pixel-for-Pixel) */}
                      {(() => {
                        const initialPayment = (po.payments || []).find((p) => p.type === "initial");
                        const settlementPayment = (po.payments || []).find((p) => p.type === "settlement");
                        const hasInitialAdvance = Boolean(
                          initialPayment &&
                          initialPayment.amount > 0 &&
                          initialPayment.amount < po.totalAmount &&
                          (settlementPayment || po.amountPending > 0)
                        );
                        const initialAdvanceAmount = initialPayment?.amount ?? 0;
                        const initialAdvanceMode = initialPayment?.paymentMode || po.paymentMode;
                        const settledMode = settlementPayment?.paymentMode || po.paymentMode;

                        return (
                          <div className="text-right">
                            {/* Final Order Total */}
                            <div className="font-semibold text-[15px] text-galla-ink tabular-nums">
                              {billStatus.statusKey === "advance" && po.totalAmount === 0 ? (
                                <span className="text-galla-brass font-semibold">Price TBD</span>
                              ) : (
                                formatRupee(po.totalAmount)
                              )}
                            </div>
                            {po.amountPending > 0 ? (
                              <div className="space-y-0.5 mt-0.5">
                                {po.amountPaid > 0 && (
                                  <div className="font-sans text-[12px] text-galla-teal font-medium flex items-center justify-end gap-1 tabular-nums">
                                    <span>{formatRupee(po.amountPaid)} adv.</span>
                                    {initialAdvanceMode && (
                                      <span className="capitalize text-[11px] font-normal px-1.5 py-0.5 rounded bg-galla-paper text-galla-ink-soft border border-galla-line/60">
                                        {initialAdvanceMode}
                                      </span>
                                    )}
                                  </div>
                                )}
                                <div className="font-sans text-[12px] text-galla-brass font-medium tabular-nums">
                                  {formatRupee(po.amountPending)} due
                                </div>
                              </div>
                            ) : hasInitialAdvance ? (
                              <div className="space-y-0.5 mt-0.5">
                                <div className="font-sans text-[12px] text-galla-ink-soft font-medium flex items-center justify-end gap-1 tabular-nums">
                                  <span>{formatRupee(initialAdvanceAmount)} adv.</span>
                                  {initialAdvanceMode && (
                                    <span className="capitalize text-[11px] font-normal px-1.5 py-0.5 rounded bg-galla-paper text-galla-ink-soft border border-galla-line/60">
                                      {initialAdvanceMode}
                                    </span>
                                  )}
                                </div>
                                <div className="font-sans text-[12px] text-galla-teal font-medium flex items-center justify-end gap-1 tabular-nums">
                                  <span>{formatRupee(po.totalAmount - initialAdvanceAmount)} settled</span>
                                  {settledMode && (
                                    <span className="capitalize text-[11px] font-normal px-1.5 py-0.5 rounded bg-galla-paper text-galla-ink-soft border border-galla-line/60">
                                      {settledMode}
                                    </span>
                                  )}
                                </div>
                              </div>
                            ) : billStatus.statusKey === "advance" ? (
                              <div className="space-y-0.5 mt-0.5">
                                <div className="font-sans text-[12px] text-galla-teal font-medium flex items-center justify-end gap-1 tabular-nums">
                                  <span>{formatRupee(po.amountPaid)} adv.</span>
                                  {(initialAdvanceMode || po.paymentMode) && (
                                    <span className="capitalize text-[11px] font-normal px-1.5 py-0.5 rounded bg-galla-paper text-galla-ink-soft border border-galla-line/60">
                                      {initialAdvanceMode || po.paymentMode}
                                    </span>
                                  )}
                                </div>
                                <div className="font-sans text-[11px] text-amber-800 font-medium">
                                  Delivery pending
                                </div>
                              </div>
                            ) : (
                              <div className="font-sans text-[12px] text-galla-ink-soft/80 mt-0.5 flex items-center justify-end gap-1">
                                <span>Settled</span>
                                {po.paymentMode && (
                                  <span className="capitalize text-[11px] font-normal px-1.5 py-0.5 rounded bg-galla-paper text-galla-ink-soft border border-galla-line/60">
                                    {po.paymentMode}
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })()}

                      {/* Column 4: Status (StatusPill: Advance, Paid in full, Completed, Pending) */}
                      <div className="flex justify-center">
                        <StatusPill
                          status={billStatus.pillStatus}
                          customLabel={billStatus.label}
                        />
                      </div>

                      {/* Column 5: Action (Matching Orders Tab) */}
                      <div className="text-right flex items-center justify-end gap-2">
                        {billStatus.statusKey !== "completed" ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleOpenPayNow(po);
                            }}
                            className="px-3.5 py-1.5 rounded-[4px] bg-galla-teal hover:opacity-95 text-white font-sans text-[12px] font-medium shadow-xs transition-all cursor-pointer text-center shrink-0"
                            title={
                              billStatus.statusKey === "advance"
                                ? "Confirm delivery, update items/prices, and receive stock"
                                : po.amountPending > 0
                                  ? `Settle ${formatRupee(po.amountPending)} remaining balance`
                                  : "Settle purchase order and receive stock"
                            }
                          >
                            {billStatus.statusKey === "advance" ? "Complete Order" : "Settle"}
                          </button>
                        ) : (
                          <span className="inline-flex items-center gap-1 font-sans text-[12px] text-emerald-700 font-medium px-2 py-1 shrink-0">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            <span>Settled</span>
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Mobile & Compact Laptop Purchase Bill Cards (Visible below 1280px) */}
          <div
            className={`xl:hidden p-1 pb-8 ${
              !isLoading && paginatedOrders.length > 0
                ? "grid grid-cols-1 md:grid-cols-2 gap-3"
                : "space-y-3"
            }`}
          >
            {isLoading ? (
              <MobileCardSkeleton cards={4} />
            ) : paginatedOrders.length === 0 ? (
              <div className="p-12 text-center font-sans text-[13px] text-galla-ink-soft">
                No purchase bills found matching current filter.
              </div>
            ) : (
              paginatedOrders.map((po) => {
                const billStatus = getBillStatus(po);
                const isCompleted = billStatus.statusKey === "completed";
                const isPendingPayment = !isCompleted && po.amountPending > 0;
                const hasPendingDelivery = !isCompleted && po.stockAllocated === false;

                const targetDeliveryDate = hasPendingDelivery ? po.expectedDeliveryDate : undefined;
                const targetDueDate = isPendingPayment ? po.dueDate : undefined;

                const deliveryUrgency = targetDeliveryDate ? getBookingUrgency(targetDeliveryDate) : null;
                const isDeliveryToday = hasPendingDelivery && deliveryUrgency?.tone === "today";
                const isDeliveryOverdue = hasPendingDelivery && deliveryUrgency?.tone === "overdue";

                const dueUrgency = isPendingPayment && targetDueDate ? getBookingUrgency(targetDueDate) : null;
                const isPaymentDueToday = isPendingPayment && dueUrgency?.tone === "today";
                const isPaymentOverdue = isPendingPayment && dueUrgency?.tone === "overdue";

                const showContactOptions = Boolean(
                  !isCompleted &&
                    (isDeliveryToday || isDeliveryOverdue || isPaymentDueToday || isPaymentOverdue)
                );

                const isAdvancePurchase =
                  hasPendingDelivery &&
                  (po.settlementMode === "advance" ||
                    Boolean(po.expectedDeliveryDate) ||
                    Boolean(po.notes && /advance/i.test(po.notes)));

                const itemsSummary =
                  po.items && po.items.length > 0
                    ? po.items
                        .map(
                          (it) =>
                            `${it.productName} (${(it.quantityForSell || 0) + (it.quantityForUse || 0)} pcs)`
                        )
                        .join(", ")
                    : undefined;

                const isDeliveryContact = Boolean(isDeliveryToday || isDeliveryOverdue);
                const waMode: "delivery" | "payment_due" | "advance" = isDeliveryContact
                  ? po.amountPending > 0
                    ? "advance"
                    : "delivery"
                  : "payment_due";
                const waTitle = isDeliveryContact
                  ? "Ask supplier for delivery / dispatch update via WhatsApp"
                  : "Message supplier about pending bill payment via WhatsApp";

                const waUrl = showContactOptions
                  ? getSupplierWhatsAppReminderUrl({
                      phone: po.supplierPhone,
                      supplierName: po.supplierName,
                      salonName: salonName,
                      poNumber: po.purchaseOrderNumber,
                      dealerInvoiceNumber: po.dealerInvoiceNumber,
                      deliveryDate: targetDeliveryDate,
                      deliveryTime: po.deliveryTime,
                      dueDate: targetDueDate,
                      totalAmount: po.totalAmount,
                      amountPaid: po.amountPaid,
                      amountPending: po.amountPending,
                      itemsSummary,
                      items: po.items,
                      mode: waMode,
                      isAdvance: isDeliveryContact,
                    })
                  : null;

                return (
                  <div
                    key={`m-po-${po.id}`}
                    onClick={() => setSelectedBillForDetails(po)}
                    className="bg-galla-surface border border-galla-line/80 rounded-[12px] p-4 shadow-xs space-y-3 hover:border-galla-teal/40 active:scale-[0.99] transition-all cursor-pointer"
                  >
                    {/* Top Row: PO Number, Date & Status */}
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="tabular-nums text-[12px] font-bold text-galla-ink bg-galla-paper px-2 py-0.5 rounded border border-galla-line shrink-0 shadow-2xs">
                          #{formatDisplayNumber(po.purchaseOrderNumber)}
                        </span>
                        <span className="text-[12px] text-galla-ink-soft truncate font-sans">
                          {formatOrderTime(po.invoiceDate || po.createdAt)}
                        </span>
                      </div>
                      <StatusPill status={billStatus.pillStatus} customLabel={billStatus.label} />
                    </div>

                    {/* Pending Delivery / Payment Due Date Interactive Badges */}
                    {!isCompleted && (hasPendingDelivery || targetDeliveryDate || isPendingPayment || targetDueDate) && (() => {
                      const isPendingBill = billStatus.statusKey === "pending";
                      const deliveryDateStr = targetDeliveryDate ? formatBookingDate(targetDeliveryDate) : "";
                      const deliveryTimeStr = po.deliveryTime ? formatAppointmentTime(po.deliveryTime) : null;
                      const fullDeliverySlot = deliveryTimeStr ? `${deliveryDateStr}, ${deliveryTimeStr}` : deliveryDateStr;
                      const deliveryBadgeStyle = isDeliveryToday
                        ? "text-rose-800 bg-rose-50 border-rose-300 font-semibold shadow-xs"
                        : isDeliveryOverdue
                          ? "text-red-900 bg-red-100 border-red-300 font-semibold"
                          : "text-galla-ink-soft bg-galla-paper border-galla-line/80 font-normal";
                      const deliveryBadgeLabel = isDeliveryToday
                        ? `Delivery Today (${fullDeliverySlot})`
                        : isDeliveryOverdue
                          ? `Delivery Overdue (${fullDeliverySlot})`
                          : `Expected: ${fullDeliverySlot}`;

                      const dueDateStr = targetDueDate ? formatBookingDate(targetDueDate) : "";
                      const dueBadgeStyle = isPaymentDueToday
                        ? "text-rose-800 bg-rose-50 border-rose-300 font-semibold"
                        : isPaymentOverdue
                          ? "text-red-900 bg-red-100 border-red-300 font-semibold"
                          : "text-galla-ink-soft bg-galla-paper border-galla-line/80 font-normal";
                      const dueBadgeLabel = isPaymentDueToday
                        ? `Payment Due Today (${dueDateStr})`
                        : isPaymentOverdue
                          ? `Payment Overdue (${dueDateStr})`
                          : `Due: ${dueDateStr}`;

                      return (
                        <div className="flex flex-wrap items-center gap-1.5">
                          {targetDeliveryDate ? (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleOpenReschedule(po, "delivery");
                              }}
                              className={`inline-flex items-center gap-1 font-sans text-[11px] border px-2 py-0.5 rounded-[4px] shadow-2xs hover:opacity-85 transition-all cursor-pointer group ${deliveryBadgeStyle}`}
                            >
                              <Calendar className="h-3 w-3 shrink-0" />
                              <span>{deliveryBadgeLabel}</span>
                              <span className="text-[10px] opacity-75 underline ml-0.5 font-normal">
                                Reschedule
                              </span>
                            </button>
                          ) : hasPendingDelivery ? (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleOpenReschedule(po, "delivery");
                              }}
                              className="inline-flex items-center gap-1 font-sans text-[11px] text-amber-800 bg-amber-50/90 border border-amber-200/80 px-2 py-0.5 rounded-[4px] font-medium hover:bg-amber-100 transition-all cursor-pointer group"
                            >
                              <Calendar className="h-3 w-3 text-amber-700 shrink-0" />
                              <span>Set Delivery Date</span>
                              <span className="text-[10px] opacity-75 underline ml-0.5 font-normal">
                                + Add
                              </span>
                            </button>
                          ) : null}

                          {isPendingPayment && (
                            po.dueDate ? (
                              targetDueDate !== targetDeliveryDate && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleOpenReschedule(po, "due_date");
                                  }}
                                  className={`inline-flex items-center gap-1 font-sans text-[11px] border px-2 py-0.5 rounded-[4px] shadow-2xs hover:opacity-85 transition-all cursor-pointer group ${dueBadgeStyle}`}
                                >
                                  <Clock className="h-3 w-3 shrink-0" />
                                  <span>{dueBadgeLabel}</span>
                                  <span className="text-[10px] opacity-75 underline ml-0.5 font-normal">
                                    Reschedule
                                  </span>
                                </button>
                              )
                            ) : isPendingBill ? (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleOpenReschedule(po, "due_date");
                                }}
                                className="inline-flex items-center gap-1 font-sans text-[11px] text-amber-800 bg-amber-50/90 border border-amber-200/80 px-2 py-0.5 rounded-[4px] font-medium hover:bg-amber-100 transition-all cursor-pointer group"
                              >
                                <Clock className="h-3 w-3 text-amber-700 shrink-0" />
                                <span>Set Due Date</span>
                                <span className="text-[10px] opacity-75 underline ml-0.5 font-normal">
                                  + Add
                                </span>
                              </button>
                            ) : null
                          )}
                        </div>
                      );
                    })()}

                    {/* Supplier & Items */}
                    <div className="min-w-0">
                      <div className="font-semibold text-[15px] text-galla-ink leading-tight truncate">
                        {po.supplierName}
                      </div>
                      {po.dealerInvoiceNumber && (
                        <div className="font-sans text-[11.5px] text-galla-ink-soft mt-0.5 truncate">
                          Dealer Invoice #{po.dealerInvoiceNumber}
                        </div>
                      )}
                      {itemsSummary && (
                        <div className="font-sans text-[12px] text-galla-ink-soft mt-0.5 truncate">
                          {itemsSummary}
                        </div>
                      )}
                    </div>

                    {/* Financials Bar */}
                    <div className="flex items-center justify-between py-2 px-3 rounded-[6px] bg-galla-paper/70 border border-galla-line/70 text-[12px]">
                      <div className="flex items-center gap-3.5">
                        <div>
                          <span className="text-galla-ink-soft text-[10.5px] block font-medium">Total Bill</span>
                          <span className="font-bold text-galla-ink tabular-nums text-[13px]">
                            {billStatus.statusKey === "advance" && po.totalAmount === 0
                              ? "Price TBD"
                              : formatRupee(po.totalAmount)}
                          </span>
                        </div>
                        <div>
                          <span className="text-galla-ink-soft text-[10.5px] block font-medium">
                            {billStatus.statusKey === "advance" ? "Advance Paid" : "Paid"}
                          </span>
                          <span className="font-semibold text-emerald-700 tabular-nums text-[13px]">{formatRupee(po.amountPaid)}</span>
                        </div>
                      </div>

                      {po.amountPending > 0 ? (
                        <div className="text-right">
                          <span className="text-rose-700 font-semibold text-[10.5px] block">Pending Due</span>
                          <span className="font-bold text-rose-700 tabular-nums text-[13px]">{formatRupee(po.amountPending)}</span>
                        </div>
                      ) : billStatus.statusKey === "advance" ? (
                        <div className="text-right">
                          <span className="text-amber-800 font-semibold text-[11px] block">Awaiting Delivery</span>
                        </div>
                      ) : (
                        <div className="text-right">
                          <span className="text-emerald-700 font-semibold text-[11px] block">Fully Settled</span>
                        </div>
                      )}
                    </div>

                    {/* Actions Row */}
                    <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-galla-line/50">
                      <div className="flex items-center gap-1.5">
                        {showContactOptions && po.supplierPhone && (
                          <a
                            href={`tel:${po.supplierPhone.replace(/\s+/g, "")}`}
                            onClick={(e) => e.stopPropagation()}
                            className="inline-flex items-center gap-1 text-[11.5px] font-sans font-medium px-2.5 py-1.5 rounded-[5px] bg-galla-surface hover:bg-galla-paper border border-galla-line text-galla-ink transition-colors shadow-2xs active:scale-95"
                            title={`Call ${po.supplierName}`}
                          >
                            <Phone className="h-3.5 w-3.5 text-galla-teal" />
                            <span>Call</span>
                          </a>
                        )}
                        {showContactOptions && waUrl && po.supplierPhone && (
                          <a
                            href={waUrl}
                            onClick={(e) => e.stopPropagation()}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[11.5px] font-sans font-medium px-2.5 py-1.5 rounded-[5px] bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 text-emerald-800 transition-colors shadow-2xs active:scale-95"
                            title={waTitle}
                          >
                            <MessageSquare className="h-3.5 w-3.5 text-emerald-700" />
                            <span>WhatsApp Msg</span>
                          </a>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5">
                        {billStatus.statusKey !== "completed" ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleOpenPayNow(po);
                            }}
                            className="inline-flex items-center gap-1 text-[11.5px] font-sans font-semibold px-3 py-1.5 rounded-[5px] bg-galla-teal text-white hover:opacity-95 transition-opacity shadow-xs active:scale-95"
                          >
                            {billStatus.statusKey === "advance" ? "Complete Order" : "Settle Bill"}
                          </button>
                        ) : (
                          <span className="inline-flex items-center gap-1 font-sans text-[12px] text-emerald-700 font-medium">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            <span>Settled</span>
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

        {/* Pagination Footer (Matching Orders Tab) */}
        {totalCount > 0 && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-3 bg-galla-paper/50 border-t border-galla-line">
            <div className="font-sans text-[12.5px] text-galla-ink-soft">
              Showing <span className="font-medium text-galla-ink">{(currentPage - 1) * pageSize + 1}</span> to{" "}
              <span className="font-medium text-galla-ink">{Math.min(currentPage * pageSize, totalCount)}</span> of{" "}
              <span className="font-medium text-galla-ink">{totalCount}</span> {isReturnsFilter ? "return entries" : "purchase orders"}
            </div>

            <div className="flex items-center gap-2 self-end sm:self-auto">
              <button
                type="button"
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={currentPage <= 1 || isLoading}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-[12px] font-sans font-medium rounded-[5px] bg-galla-surface border border-galla-line text-galla-ink hover:bg-galla-paper transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shadow-2xs"
                title="Load previous purchase orders"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                <span>Previous</span>
              </button>

              <div className="flex items-center px-2 font-sans text-[12px] text-galla-ink font-medium">
                Page {currentPage} of {totalPages}
              </div>

              <button
                type="button"
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                disabled={currentPage >= totalPages || isLoading}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-[12px] font-sans font-medium rounded-[5px] bg-galla-surface border border-galla-line text-galla-ink hover:bg-galla-paper transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shadow-2xs"
                title="Load next purchase orders"
              >
                <span>Next</span>
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Settle Purchase Bill Modal */}
      <SettlePurchaseBillModal
        bill={
          selectedPOForPayment
            ? (() => {
                const livePO = orders.find((o) => o.id === selectedPOForPayment.id);
                const base = livePO || selectedPOForPayment;
                const sup = suppliers?.find((s) => s.id === base.supplierId);
                return sup
                  ? {
                      ...base,
                      supplierName: sup.name || base.supplierName,
                      supplierPhone: sup.phone || base.supplierPhone,
                      supplierCompany: sup.companyName !== undefined ? sup.companyName : base.supplierCompany,
                    }
                  : base;
              })()
            : null
        }
        suppliers={suppliers}
        isOpen={Boolean(selectedPOForPayment)}
        onClose={() => setSelectedPOForPayment(null)}
        onPaymentSuccess={handlePaymentSuccess}
      />

      {/* Purchase Bill Details Modal */}
      <PurchaseBillDetailsModal
        bill={
          selectedBillForDetails
            ? (() => {
                const livePO = orders.find((o) => o.id === selectedBillForDetails.id);
                const base = livePO || selectedBillForDetails;
                const sup = suppliers?.find((s) => s.id === base.supplierId);
                return sup
                  ? {
                      ...base,
                      supplierName: sup.name || base.supplierName,
                      supplierPhone: sup.phone || base.supplierPhone,
                      supplierCompany: sup.companyName !== undefined ? sup.companyName : base.supplierCompany,
                    }
                  : base;
              })()
            : null
        }
        isOpen={Boolean(selectedBillForDetails)}
        onClose={() => setSelectedBillForDetails(null)}
        salonName={salonName}
        onOpenPayNow={(bill) => {
          setSelectedBillForDetails(null);
          handleOpenPayNow(bill);
        }}
        onOpenReschedule={(bill, mode) => {
          handleOpenReschedule(bill, mode);
        }}
      />

      {/* Reschedule PO Delivery / Due Date Modal */}
      <ReschedulePurchaseOrderModal
        po={reschedulingState?.po || null}
        mode={reschedulingState?.mode}
        salonName={salonName}
        isOpen={Boolean(reschedulingState)}
        onClose={() => setReschedulingState(null)}
        onRescheduleSuccess={handleRescheduleSuccess}
      />
    </div>
  );
}
