"use client";

import React, { useState, useEffect, useCallback, useRef, useMemo } from "react";
import {
  Plus,
  Check,
  Loader2,
  Search,
  X,
  Calendar,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Phone,
  MessageSquare,
} from "lucide-react";
import { DashboardOrder, DashboardProduct, DashboardService, DashboardPackage, DashboardCustomer, OrderStatus } from "@/types/dashboard";
import { StatusPill } from "@/components/dashboard/status-pill";
import { ThemedFilterDropdown } from "@/components/dashboard/themed-filter-dropdown";
import { OrderScheduleBadge } from "@/components/dashboard/order-schedule-badge";
import { ListRowSkeleton, MobileCardSkeleton } from "@/components/ui/skeleton";
import { RescheduleOrderModal } from "@/components/dashboard/modals/reschedule-order-modal";
import { OrderDetailsModal } from "@/components/dashboard/modals/order-details-modal";
import { DeleteOrderModal } from "@/components/dashboard/modals/delete-order-modal";
import { NewOrderModal } from "@/components/dashboard/modals/new-order-modal";
import {
  formatRupee,
  getLocalDateString,
  getFirstDayOfCurrentMonth,
  formatDisplayDate,
  formatBookingDate,
  formatAppointmentTime,
  getBookingUrgency,
  getWhatsAppReminderUrl,
  formatDisplayNumber,
  formatNoteDisplay,
  canOrderBeRefunded,
  getOrderRefundBreakdown,
  getOrderPendingDue,
  getOrderEffectiveStatus,
  getOrderEffectiveBilling,
  checkOrderProductStockAvailability,
  applyClearedDueOrderUpdate,
  handleUnauthorizedResponse,
} from "@/lib/utils";

interface OrdersTabProps {
  orders: DashboardOrder[];
  services?: DashboardService[];
  packages?: DashboardPackage[];
  customers?: DashboardCustomer[];
  products?: DashboardProduct[];
  initialTotalCount?: number;
  initialStatusCounts?: Record<string, number>;
  initialFilter?: OrderStatus | "all" | "replacement";
  salonName?: string;
  onOpenNewOrder: () => void;
  onCompleteOrder?: (orderId: string) => Promise<void> | void;
  onOpenRefund?: (order: DashboardOrder) => void;
  onRescheduleOrder?: (updatedOrder: DashboardOrder) => void;
  onOpenSettle?: (order: DashboardOrder) => void;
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
  isRefreshing?: boolean;
}

const FILTER_OPTIONS: { id: "all" | OrderStatus | "replacement"; label: string }[] = [
  { id: "all", label: "All Orders" },
  { id: "created", label: "Payment Due" },
  { id: "advance_paid", label: "Advance Bookings" },
  { id: "replacement", label: "Replacements" },
  { id: "completed", label: "Completed" },
  { id: "cancelled_refunded", label: "Refunded" },
];

function filterOrdersInMemory(
  list: DashboardOrder[],
  targetFilter: "all" | OrderStatus | "replacement"
): DashboardOrder[] {
  if (targetFilter === "all") return list;
  if (targetFilter === "advance_paid") {
    return list.filter((o) => o.status === "advance_paid");
  }
  if (targetFilter === "replacement") {
    return list.filter(
      (o) =>
        o.status === "replacement" ||
        o.status === "replacement_pending" ||
        o.status === "replacement_completed" ||
        Boolean(o.returns?.some((r) => r.customerResolution === "replacement"))
    );
  }
  return list.filter((o) => o.status === targetFilter);
}


export function OrdersTab({
  orders,
  services = [],
  packages = [],
  customers = [],
  products = [],
  initialTotalCount,
  initialStatusCounts,
  initialFilter,
  salonName,
  onOpenNewOrder,
  onCompleteOrder,
  onOpenRefund,
  onRescheduleOrder,
  onOpenSettle,
  onDeleteOrder,
  onEditOrder,
  isRefreshing = false,
}: OrdersTabProps) {
  const effectiveInitialFilter = initialFilter || "all";
  const [filter, setFilter] = useState<"all" | OrderStatus | "replacement">(effectiveInitialFilter);
  const [prevInitialFilter, setPrevInitialFilter] = useState(initialFilter);
  const [reschedulingOrder, setReschedulingOrder] = useState<DashboardOrder | null>(null);
  const [selectedOrderDetails, setSelectedOrderDetails] = useState<DashboardOrder | null>(null);
  const [orderToEdit, setOrderToEdit] = useState<DashboardOrder | null>(null);
  const [orderToDelete, setOrderToDelete] = useState<DashboardOrder | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [sortOrder, setSortOrder] = useState<"newest" | "oldest">("newest");
  const [loadingId, setLoadingId] = useState<string | null>(null);

  // Pagination state (20 per page)
  const pageSize = 20;
  const [page, setPage] = useState(1);
  const [displayedOrders, setDisplayedOrders] = useState<DashboardOrder[]>(() =>
    filterOrdersInMemory(orders, effectiveInitialFilter)
  );
  const [totalCount, setTotalCount] = useState<number>(() => {
    if (effectiveInitialFilter !== "all") {
      return (
        initialStatusCounts?.[effectiveInitialFilter] ??
        filterOrdersInMemory(orders, effectiveInitialFilter).length
      );
    }
    return initialTotalCount !== undefined ? initialTotalCount : orders.length;
  });
  const [statusCounts, setStatusCounts] = useState<Record<string, number>>(
    initialStatusCounts || {
      all: initialTotalCount !== undefined ? initialTotalCount : orders.length,
      created: orders.filter((o) => o.status === "created").length,
      advance_paid: orders.filter((o) => o.status === "advance_paid").length,
      completed: orders.filter((o) => o.status === "completed").length,
      cancelled_refunded: orders.filter((o) => o.status === "cancelled_refunded").length,
    }
  );
  const [isFetching, setIsFetching] = useState(false);
  const isInitialMount = useRef(true);
  const abortControllerRef = useRef<AbortController | null>(null);

  // Sync with initial orders during render when props change (avoid cascading renders)
  const [prevOrders, setPrevOrders] = useState(orders);
  const [prevInitialTotalCount, setPrevInitialTotalCount] = useState(initialTotalCount);
  const [prevInitialStatusCounts, setPrevInitialStatusCounts] = useState(initialStatusCounts);

  // Sync with initialFilter prop when navigated from Dashboard
  if (initialFilter !== undefined && initialFilter !== prevInitialFilter) {
    setPrevInitialFilter(initialFilter);
    setFilter(initialFilter);
    if (!searchQuery && !startDate && !endDate) {
      setDisplayedOrders(filterOrdersInMemory(orders, initialFilter));
    }
  }

  const isDefaultView =
    page === 1 && !searchQuery && !startDate && !endDate && filter === "all" && sortOrder === "newest";

  if (orders !== prevOrders) {
    const prevMap = new Map(prevOrders.map((o) => [o.id, o]));
    const newOrders = orders.filter((o) => !prevMap.has(o.id));
    setPrevOrders(orders);

    if (newOrders.length > 0) {
      const matchingNew = filterOrdersInMemory(newOrders, filter);

      if (matchingNew.length > 0) {
        setTotalCount((prev) => prev + matchingNew.length);
      }

      // Only increment unfiltered statusCounts directly when no date/search filters are active
      if (!searchQuery && !startDate && !endDate) {
        setStatusCounts((prevCounts) => {
          const next = { ...prevCounts };
          for (const no of newOrders) {
            next.all = (next.all || 0) + 1;
            if (no.status === "advance_paid") {
              next.advance_paid = (next.advance_paid || 0) + 1;
            } else if (no.status in next) {
              next[no.status] = (next[no.status] || 0) + 1;
            }
          }
          return next;
        });
      }

      if (isDefaultView) {
        setDisplayedOrders(orders);
      } else {
        setDisplayedOrders((prev) => {
          const updatedExisting = prev.map((disp) => orders.find((o) => o.id === disp.id) || disp);
          if (page === 1 && !searchQuery && !startDate && !endDate && matchingNew.length > 0) {
            const existingIds = new Set(updatedExisting.map((o) => o.id));
            const trulyNew = matchingNew.filter((no) => !existingIds.has(no.id));
            return trulyNew.length > 0 ? [...trulyNew, ...updatedExisting] : updatedExisting;
          }
          return updatedExisting;
        });
      }
    } else {
      // Existing orders were updated (e.g. status change, settlement, refund)
      if (isDefaultView) {
        setDisplayedOrders(orders);
      } else {
        setDisplayedOrders((prev) =>
          prev.map((disp) => orders.find((o) => o.id === disp.id) || disp)
        );
      }
    }
  }

  if (initialTotalCount !== undefined && initialTotalCount !== prevInitialTotalCount) {
    setPrevInitialTotalCount(initialTotalCount);
    if (isDefaultView) setTotalCount(initialTotalCount);
  }

  if (initialStatusCounts !== undefined && initialStatusCounts !== prevInitialStatusCounts) {
    setPrevInitialStatusCounts(initialStatusCounts);
    if (!searchQuery && !startDate && !endDate) {
      setStatusCounts(initialStatusCounts);
    }
  }

  const handleComplete = async (id: string) => {
    if (!onCompleteOrder) return;
    setLoadingId(id);
    try {
      await onCompleteOrder(id);
      if (!orders.some((o) => o.id === id)) {
        setDisplayedOrders((prev) =>
          prev.map((o) =>
            o.id === id ? { ...o, status: "completed", paid: o.amount } : o
          )
        );
      }
      setStatusCounts((prev) => {
        const order = displayedOrders.find((o) => o.id === id);
        const prevStatus = order?.status;
        const isAdvance = prevStatus === "advance_paid";
        return {
          ...prev,
          ...(isAdvance
            ? { advance_paid: Math.max(0, (prev.advance_paid || 1) - 1) }
            : prevStatus && prev[prevStatus] !== undefined
              ? { [prevStatus]: Math.max(0, prev[prevStatus] - 1) }
              : {}),
          completed: (prev.completed || 0) + 1,
        };
      });
    } finally {
      setLoadingId(null);
    }
  };

  const handleRescheduleSuccess = (updatedOrder: DashboardOrder) => {
    setDisplayedOrders((prev) =>
      prev.map((o) => (o.id === updatedOrder.id ? updatedOrder : o))
    );
    setSelectedOrderDetails((prev) =>
      prev && prev.id === updatedOrder.id ? updatedOrder : prev
    );
    onRescheduleOrder?.(updatedOrder);
  };

  useEffect(() => {
    if (selectedOrderDetails) {
      const refreshed = orders.find((o) => o.id === selectedOrderDetails.id);
      if (refreshed && refreshed !== selectedOrderDetails) {
        setSelectedOrderDetails(refreshed);
      }
    }
  }, [orders, selectedOrderDetails]);

  // On-demand fast GET fetch for pagination and filters (with auto-abort of previous in-flight queries)
  const fetchPage = useCallback(
    async (
      targetPage: number,
      currentFilter: "all" | OrderStatus | "replacement",
      currentSearch: string,
      currentStart: string,
      currentEnd: string,
      currentSort: "newest" | "oldest"
    ) => {
      // Abort any previous pending request to eliminate queue lag and race conditions
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
      const controller = new AbortController();
      abortControllerRef.current = controller;

      setIsFetching(true);
      try {
        const params = new URLSearchParams();
        params.set("page", String(targetPage));
        params.set("pageSize", String(pageSize));
        if (currentFilter !== "all") params.set("status", currentFilter);
        if (currentSearch.trim()) params.set("search", currentSearch.trim());
        if (currentStart) params.set("startDate", currentStart);
        if (currentEnd) params.set("endDate", currentEnd);
        params.set("sortOrder", currentSort);

        const res = await fetch(`/api/orders?${params.toString()}`, {
          method: "GET",
          signal: controller.signal,
        });

        if (await handleUnauthorizedResponse(res)) {
          return;
        }
        if (!res.ok) {
          throw new Error(`HTTP error ${res.status}`);
        }

        const data = await res.json();
        if (data.success) {
          setDisplayedOrders(data.orders);
          setTotalCount(data.totalCount);
          setPage(data.page);
          if (data.statusCounts) {
            setStatusCounts(data.statusCounts);
          }
        }
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === "AbortError") {
          return;
        }
        console.error("Failed to load page of orders:", err);
      } finally {
        if (abortControllerRef.current === controller) {
          setIsFetching(false);
        }
      }
    },
    [pageSize]
  );

  // Debounce ONLY text-based search input (300ms) to prevent excessive requests while typing
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchQuery);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  // Execute immediately (0ms delay) on button clicks (status, dates, sort), or when debounced search resolves
  useEffect(() => {
    if (isInitialMount.current) {
      isInitialMount.current = false;
      if (
        filter === "all" &&
        !debouncedSearch &&
        !startDate &&
        !endDate &&
        sortOrder === "newest"
      ) {
        return;
      }
    }

    fetchPage(1, filter, debouncedSearch, startDate, endDate, sortOrder);
  }, [filter, debouncedSearch, startDate, endDate, sortOrder, fetchPage]);

  // Instant in-memory filter on button click (0ms visual feedback)
  const handleFilterClick = (newFilter: "all" | OrderStatus | "replacement") => {
    setFilter(newFilter);
    if (!searchQuery && !startDate && !endDate) {
      setDisplayedOrders(filterOrdersInMemory(orders, newFilter));
    }
  };

  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

  // Priority urgency sorting for Advance Booking & Payment Due: nearest date to today first
  const sortedOrders = useMemo(() => {
    const seen = new Set<string>();
    const uniqueOrders = displayedOrders.filter((o) => {
      if (!o.id || seen.has(o.id)) return false;
      seen.add(o.id);
      return true;
    });

    if (
      (filter !== "advance_paid" && filter !== "created" && filter !== "replacement") ||
      searchQuery ||
      startDate ||
      endDate
    ) {
      return uniqueOrders;
    }

    return [...uniqueOrders].sort((a, b) => {
      const isDueA = a.status === "created" || (a.paid < a.amount && a.status !== "advance_paid" && a.status !== "cancelled_refunded" && a.status !== "cancelled_converted");
      const isDueB = b.status === "created" || (b.paid < b.amount && b.status !== "advance_paid" && b.status !== "cancelled_refunded" && b.status !== "cancelled_converted");
      const isReplacementA = a.status === "replacement_pending" || a.status === "replacement";
      const isReplacementB = b.status === "replacement_pending" || b.status === "replacement";
      const isPendingA = a.status === "advance_paid" || isDueA || isReplacementA;
      const isPendingB = b.status === "advance_paid" || isDueB || isReplacementB;
      const urgencyA = isPendingA && a.scheduledFor ? getBookingUrgency(a.scheduledFor) : null;
      const urgencyB = isPendingB && b.scheduledFor ? getBookingUrgency(b.scheduledFor) : null;

      // 1. Orders with scheduled dates appear before unscheduled orders
      if (!urgencyA && urgencyB) return 1;
      if (urgencyA && !urgencyB) return -1;
      if (!urgencyA && !urgencyB) {
        const dateA = a.latestActivityAt ? new Date(a.latestActivityAt).getTime() : (a.createdAt ? new Date(a.createdAt).getTime() : 0);
        const dateB = b.latestActivityAt ? new Date(b.latestActivityAt).getTime() : (b.createdAt ? new Date(b.createdAt).getTime() : 0);
        if (Math.abs(dateB - dateA) < 5000) {
          if (a.id && b.id) {
            return b.id.localeCompare(a.id, undefined, { numeric: true });
          }
        }
        return dateB - dateA;
      }

      // 2. Sort by nearest distance to today (distance = 0 is Today, then 1 day away, 2 days away, etc.)
      const distA = Math.abs(urgencyA!.daysAway);
      const distB = Math.abs(urgencyB!.daysAway);

      if (distA !== distB) {
        return distA - distB;
      }

      // 3. Tie-breaking when distances are equal (e.g. -1 day overdue vs +1 day upcoming)
      if (urgencyA!.daysAway !== urgencyB!.daysAway) {
        if (filter === "created") {
          // For Payment Due: Overdue (daysAway < 0) has higher urgency than future
          return urgencyA!.daysAway - urgencyB!.daysAway;
        } else {
          // For Advance Booking: Tomorrow's appointment (daysAway > 0) has preparation priority
          return urgencyB!.daysAway - urgencyA!.daysAway;
        }
      }

      // 4. Secondary sort for identical dates: newest activity/creation first
      const dateA = a.latestActivityAt ? new Date(a.latestActivityAt).getTime() : (a.createdAt ? new Date(a.createdAt).getTime() : 0);
      const dateB = b.latestActivityAt ? new Date(b.latestActivityAt).getTime() : (b.createdAt ? new Date(b.createdAt).getTime() : 0);
      if (Math.abs(dateB - dateA) < 5000) {
        if (a.id && b.id) {
          return b.id.localeCompare(a.id, undefined, { numeric: true });
        }
      }
      return dateB - dateA;
    });
  }, [displayedOrders, filter, searchQuery, startDate, endDate]);

  return (
    <div className="space-y-6 w-full">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-[24px] font-bold tracking-[-0.01em] text-galla-ink">
            Orders &amp; Service Transactions
          </h2>
          <p className="text-[13px] font-normal text-galla-ink-soft mt-0.5">
            Full ledger of counter sales, advance deposits &amp; settlements
          </p>
        </div>

        <button
          onClick={onOpenNewOrder}
          className="inline-flex items-center gap-1.5 bg-galla-teal hover:opacity-95 text-white text-[15px] font-normal px-[13px] py-[8px] rounded-[5px] shadow-sm transition-all cursor-pointer shrink-0"
        >
          <Plus className="h-4 w-4" />
          <span>New Order</span>
        </button>
      </div>

      {/* Search, Date Picker & Sort Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        {/* Search Bar */}
        <div className="flex items-center gap-2 px-3 py-2 rounded-[5px] bg-galla-surface border border-galla-line w-full lg:w-72 focus-within:border-galla-teal focus-within:ring-1 focus-within:ring-galla-teal transition-all shadow-xs">
          <Search className="h-4 w-4 text-galla-ink-soft shrink-0" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search order, customer, service..."
            className="w-full bg-transparent text-[13px] text-galla-ink placeholder:text-galla-ink-soft/50 outline-none"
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

        {/* Date Range & Sort Controls */}
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Date Range Inputs */}
          <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-[5px] bg-galla-surface border border-galla-line text-galla-ink text-[12px] shadow-xs focus-within:border-galla-teal focus-within:ring-1 focus-within:ring-galla-teal transition-all">
            <Calendar className="h-3.5 w-3.5 text-galla-ink-soft shrink-0" />
            <span className="text-[11px] font-medium text-galla-ink-soft">From</span>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="bg-transparent text-galla-ink text-[12px] outline-none cursor-pointer tabular-nums"
              title="Filter from date (e.g. 1st September)"
            />
            <span className="text-[11px] font-medium text-galla-ink-soft/70">&ndash;</span>
            <span className="text-[11px] font-medium text-galla-ink-soft">To</span>
            <input
              type="date"
              value={endDate}
              min={startDate || undefined}
              onChange={(e) => setEndDate(e.target.value)}
              className="bg-transparent text-galla-ink text-[12px] outline-none cursor-pointer tabular-nums"
              title="Filter to date (e.g. 15th September)"
            />
            {(startDate || endDate) && (
              <button
                type="button"
                onClick={() => {
                  setStartDate("");
                  setEndDate("");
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
              }}
              className={`px-2.5 py-1.5 rounded-[5px] text-[12px] font-sans font-medium transition-all cursor-pointer border ${startDate === getLocalDateString(new Date()) && endDate === getLocalDateString(new Date())
                  ? "bg-galla-teal text-white border-galla-teal shadow-xs"
                  : "bg-galla-surface text-galla-ink-soft border-galla-line hover:text-galla-ink hover:border-galla-ink-soft/40"
                }`}
              title="Filter orders for today only"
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
              }}
              className={`px-2.5 py-1.5 rounded-[5px] text-[12px] font-sans font-medium transition-all cursor-pointer border ${startDate === getFirstDayOfCurrentMonth() && endDate === getLocalDateString(new Date())
                  ? "bg-galla-teal text-white border-galla-teal shadow-xs"
                  : "bg-galla-surface text-galla-ink-soft border-galla-line hover:text-galla-ink hover:border-galla-ink-soft/40"
                }`}
              title="Filter orders from the 1st of this month to today"
            >
              This Month
            </button>
          </div>

          {/* Sort By Date */}
          <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-[5px] bg-galla-surface border border-galla-line text-galla-ink shadow-xs">
            <ArrowUpDown className="h-3.5 w-3.5 text-galla-ink-soft shrink-0" />
            <select
              value={sortOrder}
              onChange={(e) => setSortOrder(e.target.value as "newest" | "oldest")}
              className="bg-transparent font-sans text-[12px] text-galla-ink outline-none cursor-pointer"
              title="Sort orders by date"
            >
              <option value="newest">Newest First</option>
              <option value="oldest">Oldest First</option>
            </select>
          </div>
        </div>
      </div>

      {/* Order Status Filter (Dropdown on Mobile, Pills on Tablet/Laptop) & Reset Action */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <ThemedFilterDropdown
          value={filter}
          onChange={(val) => handleFilterClick(val as "all" | OrderStatus | "replacement")}
          allLabel="All Orders"
          totalCount={statusCounts.all ?? totalCount}
          options={FILTER_OPTIONS.filter((opt) => opt.id !== "all").map((opt) => ({
            value: opt.id,
            label: opt.label,
            count:
              opt.id === "replacement"
                ? (statusCounts.replacement ?? 0)
                : (statusCounts[opt.id] ?? 0),
          }))}
          className="lg:hidden"
        />

        <div className="hidden lg:flex items-center gap-2 flex-wrap">
          {FILTER_OPTIONS.map((opt) => {
            const isActive = filter === opt.id;
            const count =
              opt.id === "all"
                ? (statusCounts.all ?? totalCount)
                : opt.id === "replacement"
                ? (statusCounts.replacement ?? 0)
                : (statusCounts[opt.id] ?? 0);

            return (
              <button
                key={opt.id}
                onClick={() => handleFilterClick(opt.id)}
                className={`px-[13px] py-[6px] rounded-[5px] text-[13px] font-sans font-medium transition-all cursor-pointer border ${isActive
                    ? "bg-galla-teal text-white border-galla-teal shadow-xs"
                    : "bg-galla-surface text-galla-ink-soft border-galla-line hover:text-galla-ink hover:border-galla-ink-soft/40"
                  }`}
              >
                {opt.label} ({count})
              </button>
            );
          })}
        </div>

        {(searchQuery || startDate || endDate || filter !== "all") && (
          <button
            type="button"
            onClick={() => {
              setSearchQuery("");
              setDebouncedSearch("");
              setStartDate("");
              setEndDate("");
              setFilter("all");
              setDisplayedOrders(orders);
              if (initialStatusCounts) {
                setStatusCounts(initialStatusCounts);
              }
              if (initialTotalCount !== undefined) {
                setTotalCount(initialTotalCount);
              }
            }}
            className="ml-auto text-[12.5px] font-sans text-galla-teal hover:underline font-medium cursor-pointer"
          >
            Reset all filters
          </button>
        )}
      </div>

      {/* Order List */}
      <div className="xl:bg-galla-surface xl:border xl:border-galla-line xl:rounded-[6px] xl:overflow-hidden xl:shadow-2xs bg-transparent border-0 rounded-none overflow-visible shadow-none">
        <div className="overflow-x-auto">
          {/* Desktop Table View (Visible on 1280px+) */}
          <div className="hidden xl:block">
            {/* Table Header */}
            <div className="grid grid-cols-[95px_minmax(175px,1fr)_185px_125px_210px] gap-x-4 items-center px-[21px] py-[12px] bg-galla-paper/60 border-b border-galla-line text-[12px] font-medium text-galla-ink-soft">
              <span>Order</span>
              <span>Customer &amp; Service</span>
              <span className="text-right">Settlement</span>
              <span className="text-center">Status</span>
              <span className="text-right">Action</span>
            </div>

            {isFetching || isRefreshing ? (
              <ListRowSkeleton rows={6} />
            ) : (
              <div className="divide-y divide-galla-line">
                {sortedOrders.map((order) => {
                const refundBreakdown = getOrderRefundBreakdown(order);
                const isPartialRefund = refundBreakdown.isPartialRefund;
                const { effectiveOrderAmount, effectivePaid, effectiveDue } = getOrderEffectiveBilling(order);
                const effectiveStatus = getOrderEffectiveStatus(order) as OrderStatus;
                const isReplacementOrder = effectiveStatus === "replacement_pending" || effectiveStatus === "replacement";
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
                    className="grid grid-cols-[95px_minmax(175px,1fr)_185px_125px_210px] gap-x-4 items-center px-[21px] py-[16px] hover:bg-galla-paper/50 transition-colors cursor-pointer"
                  >
                    <span className="tabular-nums text-[13px] font-normal text-galla-ink-soft">
                      {formatDisplayNumber(order.id)}
                    </span>

                    <div className="min-w-0 pr-4">
                      <div className="font-semibold text-[15px] text-galla-ink leading-snug truncate">
                        {order.customer}
                      </div>
                      <div className="font-sans text-[12px] text-galla-ink-soft mt-0.5 truncate">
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
                            className="inline-flex items-center gap-1 font-sans text-[11px] text-amber-800 bg-amber-50/90 border border-amber-200/80 px-2 py-0.5 rounded-[4px] font-medium hover:bg-amber-100 transition-all cursor-pointer group"
                            title="Click to set replacement delivery date"
                          >
                            <Calendar className="h-3 w-3 text-amber-700 shrink-0" />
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
                            ? "text-red-900 bg-red-100 border-red-300 font-semibold"
                            : isToday
                            ? "text-rose-800 bg-rose-50 border-rose-300 font-semibold"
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
                                  className={`inline-flex items-center gap-1 font-sans text-[11.5px] border px-2 py-0.5 rounded-[4px] shadow-2xs hover:opacity-85 hover:shadow-xs transition-all cursor-pointer group ${badgeStyle}`}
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

                        // Show Call & Msg on:
                        // - Replacement order: on delivery day (isToday) or overdue
                        // - Product sale: on scheduled pickup day (isToday) or overdue
                        // - Service or Package advance booking: on appointment day (isToday) or 1 day before (isTomorrow)
                        const showContactOptions = isReplacementOrder
                          ? (isToday || isOverdue)
                          : isProductSale
                          ? (isToday || isOverdue)
                          : (isToday || isTomorrow || isOverdue);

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
                                title={isReplacementOrder ? "Click to reschedule replacement delivery date" : "Click to reschedule appointment date"}
                              >
                                <Calendar className="h-3 w-3 shrink-0" />
                                <span>{badgeLabel}</span>
                                <span className="text-[10px] opacity-75 underline ml-0.5 group-hover:opacity-100 font-normal">
                                  Reschedule
                                </span>
                              </button>
                            </div>

                            {/* Direct Call & WhatsApp Action Buttons */}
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
                      {(effectiveStatus === "cancelled_refunded" || order.status === "cancelled_refunded") &&
                        (order.refundReason || (order.returns || []).find((r) => r.notes)?.notes) &&
                        order.refundReason !== "Customer requested refund" &&
                        order.refundReason !== "Customer refund at counter" && (
                          <div
                            className="inline-flex items-center gap-1 font-sans text-[11.5px] text-red-700/90 mt-1 bg-red-50/80 border border-red-200/80 px-1.5 py-0.5 rounded-[4px] max-w-full truncate"
                            title={`Refund Reason: ${order.refundReason || (order.returns || []).find((r) => r.notes)?.notes}`}
                          >
                            <span className="font-semibold text-red-800 shrink-0">Reason:</span>
                            <span className="truncate">{order.refundReason || (order.returns || []).find((r) => r.notes)?.notes}</span>
                          </div>
                        )}
                    </div>

                      <div className="text-right">
                          <div className="font-semibold text-[15px] text-galla-ink tabular-nums">
                            {formatRupee(effectiveOrderAmount)}
                          </div>
                          {effectiveStatus === "cancelled_refunded" || order.status === "cancelled_refunded" ? (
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
                                  {refundBreakdown.totalRefunded > 0
                                    ? `${formatRupee(refundBreakdown.totalRefunded)} refunded`
                                    : order.refundAmount
                                      ? `${formatRupee(order.refundAmount)} refunded`
                                      : "Refunded"}
                                </span>
                                {(order.refundMode || (order.returns || []).find((r) => r.refundMode)?.refundMode || order.paymentMode) && (
                                  <span className="capitalize text-[11px] font-normal px-1.5 py-0.5 rounded bg-galla-paper text-galla-ink-soft border border-galla-line/60">
                                    {order.refundMode || (order.returns || []).find((r) => r.refundMode)?.refundMode || order.paymentMode}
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
                    </div>
                  </div>
                );
              })}
              </div>
            )}
          </div>
        </div>

        {/* Mobile & Compact Laptop Order Cards (Visible below 1280px) */}
        <div
          className={`xl:hidden p-1 pb-8 ${
            !(isFetching || isRefreshing) && sortedOrders.length > 0
              ? "grid grid-cols-1 md:grid-cols-2 gap-3"
              : "space-y-3"
          }`}
        >
          {isFetching || isRefreshing ? (
            <MobileCardSkeleton cards={4} className="grid grid-cols-1 md:grid-cols-2 gap-3 space-y-0" />
          ) : (
            sortedOrders.map((order) => {
            const refundBreakdown = getOrderRefundBreakdown(order);
            const isPartialRefund = refundBreakdown.isPartialRefund;
            const { effectiveOrderAmount, effectivePaid, effectiveDue } = getOrderEffectiveBilling(order);
            const effectiveStatus = getOrderEffectiveStatus(order) as OrderStatus;
            const isReplacementOrder = effectiveStatus === "replacement_pending" || effectiveStatus === "replacement";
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
                key={`m-ord-${order.id}`}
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
                    title={order.refundReason ? `Reason: ${order.refundReason}` : undefined}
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
                  const hasContactBtns = Boolean(showContactOptions && order.customerPhone);
                  if (!hasContactBtns && !canShowComplete && !canShowSettle && !canShowRefund) {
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
                            <Check className="h-3 w-3 text-green-700" />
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
                  </div>
                </div>
                  );
                })()}
              </div>
            );
          })
          )}
        </div>

        {!(isFetching || isRefreshing) && displayedOrders.length === 0 && (
          <div className="p-12 text-center font-sans text-[13px] text-galla-ink-soft space-y-2">
            <p>
              {startDate && endDate
                ? startDate === endDate
                  ? `No orders found for ${formatDisplayDate(startDate)}.`
                  : `No orders found between ${formatDisplayDate(startDate)} and ${formatDisplayDate(endDate)}.`
                : startDate
                  ? `No orders found from ${formatDisplayDate(startDate)} onwards.`
                  : endDate
                    ? `No orders found up to ${formatDisplayDate(endDate)}.`
                    : searchQuery
                      ? `No orders matching "${searchQuery}".`
                      : filter !== "all"
                        ? "No orders found in this status category."
                        : "No orders recorded yet."}
            </p>
            {(searchQuery || startDate || endDate || filter !== "all") && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery("");
                  setStartDate("");
                  setEndDate("");
                  setFilter("all");
                }}
                className="text-galla-teal hover:underline text-[12.5px] font-medium cursor-pointer"
              >
                Reset all filters
              </button>
            )}
          </div>
        )}

        {/* Pagination Footer (20 per page on-demand) */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-3 bg-galla-paper/50 border-t border-galla-line">
          <div className="font-sans text-[12.5px] text-galla-ink-soft">
            {totalCount > 0 ? (
              <>
                Showing <span className="font-medium text-galla-ink">{(page - 1) * pageSize + 1}</span> to{" "}
                <span className="font-medium text-galla-ink">{Math.min(page * pageSize, totalCount)}</span> of{" "}
                <span className="font-medium text-galla-ink">{totalCount}</span> orders
              </>
            ) : (
              "0 orders to display"
            )}
          </div>

          <div className="flex items-center gap-2 self-end sm:self-auto">
            <button
              type="button"
              onClick={() => fetchPage(page - 1, filter, searchQuery, startDate, endDate, sortOrder)}
              disabled={page <= 1 || isFetching}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-[12px] font-sans font-medium rounded-[5px] bg-galla-surface border border-galla-line text-galla-ink hover:bg-galla-paper transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shadow-2xs"
              title="Load previous 20 orders"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              <span>Previous</span>
            </button>

            <div className="flex items-center px-2 font-sans text-[12px] text-galla-ink font-medium">
              Page {page} of {totalPages}
            </div>

            <button
              type="button"
              onClick={() => fetchPage(page + 1, filter, searchQuery, startDate, endDate, sortOrder)}
              disabled={page >= totalPages || isFetching}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-[12px] font-sans font-medium rounded-[5px] bg-galla-surface border border-galla-line text-galla-ink hover:bg-galla-paper transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shadow-2xs"
              title="Load next 20 orders"
            >
              <span>Next</span>
              {isFetching ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-galla-teal" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5" />
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Reschedule Booking Modal */}
      <RescheduleOrderModal
        order={reschedulingOrder}
        isOpen={Boolean(reschedulingOrder)}
        onClose={() => setReschedulingOrder(null)}
        onRescheduleSuccess={handleRescheduleSuccess}
        salonName={salonName}
        products={products}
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
            const revertedSet = new Set(revertedClearedOrderIds || []);
            setDisplayedOrders((prev) =>
              prev
                .filter((o) => o.id !== deletedId)
                .map((o) => {
                  if (!revertedSet.has(o.id)) return o;
                  const clearedAmt =
                    orderToDelete.clearedDues?.find((cd) => cd.id === o.id)?.amount || 0;
                  return applyClearedDueOrderUpdate(o, { revertAmount: clearedAmt });
                })
            );
            setTotalCount((prev) => Math.max(0, prev - 1));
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
          orders={orders}
          customers={customers}
          onClose={() => setOrderToEdit(null)}
          onEditOrder={(updated, clearedDueOrderIds, revertedClearedOrderIds, updatedProducts) => {
            const oldClearedMap = new Map((orderToEdit.clearedDues || []).map((cd) => [cd.id, cd.amount]));
            const newClearedMap = new Map((updated.clearedDues || []).map((cd) => [cd.id, cd.amount]));
            const clearedSet = new Set(clearedDueOrderIds || []);
            const revertedSet = new Set(revertedClearedOrderIds || []);
            setDisplayedOrders((prev) =>
              prev.map((o) => {
                if (o.id === updated.id) return updated;
                if (clearedSet.has(o.id)) {
                  const settledAmt =
                    (newClearedMap.get(o.id) ?? Math.max(0, (o.amount || 0) - (o.paid || 0))) -
                    (oldClearedMap.get(o.id) || 0);
                  return settledAmt > 0 ? applyClearedDueOrderUpdate(o, { settleAmount: settledAmt }) : o;
                }
                if (revertedSet.has(o.id)) {
                  return applyClearedDueOrderUpdate(o, { revertAmount: oldClearedMap.get(o.id) || 0 });
                }
                return o;
              })
            );
            onEditOrder?.(updated, clearedDueOrderIds, revertedClearedOrderIds, updatedProducts);
            setSelectedOrderDetails((prev) => (prev?.id === updated.id ? updated : prev));
            setOrderToEdit(null);
          }}
        />
      )}
    </div>
  );
}
