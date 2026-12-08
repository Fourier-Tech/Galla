"use client";

import React, { useState, useEffect, useCallback, useRef } from "react";
import {
  Plus,
  Search,
  X,
  Calendar,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Loader2,
} from "lucide-react";
import {
  DashboardExpense,
  DashboardOrder,
  DashboardPurchaseOrder,
} from "@/types/dashboard";
import {
  formatRupee,
  getLocalDateString,
  getFirstDayOfCurrentMonth,
  formatDisplayDate,
  formatDisplayNumber,
  formatNoteDisplay,
  handleUnauthorizedResponse,
} from "@/lib/utils";
import { ExpenseDetailsModal } from "@/components/dashboard/modals/expense-details-modal";
import { ListRowSkeleton, MobileCardSkeleton } from "@/components/ui/skeleton";
import { PurchaseBillDetailsModal } from "@/components/dashboard/modals/purchase-bill-details-modal";
import { OrderDetailsModal } from "@/components/dashboard/modals/order-details-modal";
import {
  getPurchaseOrderByIdAction,
  getOrderByIdAction,
} from "@/app/dashboard/actions";

interface ExpensesTabProps {
  expenses: DashboardExpense[];
  initialTotalCount?: number;
  initialCategoryCounts?: Record<string, number>;
  initialTotalAmount?: number;
  onOpenNewExpense: () => void;
  orders?: DashboardOrder[];
  purchaseOrders?: DashboardPurchaseOrder[];
  salonName?: string;
  isStaff?: boolean;
  isRefreshing?: boolean;
}

const CATEGORY_BADGE_CLASSES: Record<DashboardExpense["category"], string> = {
  Refund: "bg-red-50 text-red-800 border-red-200",
  "Inventory purchase": "bg-blue-50 text-blue-800 border-blue-200",
  Salary: "bg-purple-50 text-purple-800 border-purple-200",
  Rent: "bg-indigo-50 text-indigo-800 border-indigo-200",
  "Day-to-day": "bg-galla-paper text-galla-ink-soft border-galla-line",
};

const FILTER_OPTIONS: {
  id: "all" | DashboardExpense["category"];
  label: string;
}[] = [
  { id: "all", label: "All Expenses" },
  { id: "Day-to-day", label: "Day-to-day" },
  { id: "Inventory purchase", label: "Inventory" },
  { id: "Salary", label: "Salary" },
  { id: "Rent", label: "Rent" },
  { id: "Refund", label: "Refunds" },
];

export function ExpensesTab({
  expenses,
  initialTotalCount,
  initialCategoryCounts,
  initialTotalAmount,
  onOpenNewExpense,
  orders = [],
  purchaseOrders = [],
  salonName,
  isStaff = false,
  isRefreshing = false,
}: ExpensesTabProps) {
  const [filter, setFilter] = useState<"all" | DashboardExpense["category"]>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [sortOrder, setSortOrder] = useState<"newest" | "oldest">("newest");

  // Detail Modals state
  const [selectedExpense, setSelectedExpense] = useState<DashboardExpense | null>(null);
  const [selectedPO, setSelectedPO] = useState<DashboardPurchaseOrder | null>(null);
  const [selectedOrder, setSelectedOrder] = useState<DashboardOrder | null>(null);
  const [loadingDetailsId, setLoadingDetailsId] = useState<string | null>(null);

  // Pagination state (20 per page standard)
  const pageSize = 20;
  const [page, setPage] = useState(1);
  const [displayedExpenses, setDisplayedExpenses] = useState<DashboardExpense[]>(expenses);
  const [totalCount, setTotalCount] = useState<number>(
    initialTotalCount !== undefined ? initialTotalCount : expenses.length
  );
  const [filteredTotal, setFilteredTotal] = useState<number>(
    initialTotalAmount !== undefined
      ? initialTotalAmount
      : expenses.reduce((sum, e) => sum + e.amount, 0)
  );
  const [categoryCounts, setCategoryCounts] = useState<Record<string, number>>(
    initialCategoryCounts || {
      all: initialTotalCount !== undefined ? initialTotalCount : expenses.length,
      "Day-to-day": expenses.filter((e) => e.category === "Day-to-day").length,
      "Inventory purchase": expenses.filter((e) => e.category === "Inventory purchase").length,
      Salary: expenses.filter((e) => e.category === "Salary").length,
      Rent: expenses.filter((e) => e.category === "Rent").length,
      Refund: expenses.filter((e) => e.category === "Refund").length,
    }
  );
  const [isFetching, setIsFetching] = useState(false);
  const isInitialMount = useRef(true);
  const abortControllerRef = useRef<AbortController | null>(null);

  // Sync state during render when props change (avoid cascading renders)
  const [prevExpenses, setPrevExpenses] = useState(expenses);
  const [prevInitialTotalCount, setPrevInitialTotalCount] = useState(initialTotalCount);
  const [prevInitialCategoryCounts, setPrevInitialCategoryCounts] = useState(initialCategoryCounts);
  const [prevInitialTotalAmount, setPrevInitialTotalAmount] = useState(initialTotalAmount);

  const isDefaultView =
    page === 1 && !searchQuery && !startDate && !endDate && filter === "all" && sortOrder === "newest";

  if (expenses !== prevExpenses) {
    const prevIds = new Set(prevExpenses.map((e) => e.id));
    const newExpenses = expenses.filter((e) => !prevIds.has(e.id));
    setPrevExpenses(expenses);

    if (newExpenses.length > 0) {
      const matchingNew = newExpenses.filter((ne) => {
        if (filter === "all") return true;
        return ne.category === filter;
      });

      if (matchingNew.length > 0) {
        setTotalCount((prev) => prev + matchingNew.length);
      }

      if (isDefaultView) {
        setDisplayedExpenses(expenses);
      } else {
        setDisplayedExpenses((prev) => {
          const updatedExisting = prev.map((disp) => expenses.find((e) => e.id === disp.id) || disp);
          if (page === 1 && !searchQuery && !startDate && !endDate && matchingNew.length > 0) {
            return [...matchingNew, ...updatedExisting];
          }
          return updatedExisting;
        });
      }
    } else {
      if (isDefaultView) {
        setDisplayedExpenses(expenses);
      } else {
        setDisplayedExpenses((prev) =>
          prev.map((disp) => expenses.find((e) => e.id === disp.id) || disp)
        );
      }
    }
  }

  if (initialTotalCount !== undefined && initialTotalCount !== prevInitialTotalCount) {
    setPrevInitialTotalCount(initialTotalCount);
    if (isDefaultView) setTotalCount(initialTotalCount);
  }

  if (initialCategoryCounts !== undefined && initialCategoryCounts !== prevInitialCategoryCounts) {
    setPrevInitialCategoryCounts(initialCategoryCounts);
    if (!searchQuery && !startDate && !endDate) {
      setCategoryCounts(initialCategoryCounts);
    }
  }

  if (initialTotalAmount !== undefined && initialTotalAmount !== prevInitialTotalAmount) {
    setPrevInitialTotalAmount(initialTotalAmount);
    if (isDefaultView) setFilteredTotal(initialTotalAmount);
  }

  // Fast GET fetch for expenses pagination & filters (auto-abort stale queries)
  const fetchPage = useCallback(
    async (
      targetPage: number,
      currentFilter: "all" | DashboardExpense["category"],
      currentSearch: string,
      currentStart: string,
      currentEnd: string,
      currentSort: "newest" | "oldest"
    ) => {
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
        if (currentFilter !== "all") params.set("category", currentFilter);
        if (currentSearch.trim()) params.set("search", currentSearch.trim());
        if (currentStart) params.set("startDate", currentStart);
        if (currentEnd) params.set("endDate", currentEnd);
        params.set("sortOrder", currentSort);

        const res = await fetch(`/api/expenses?${params.toString()}`, {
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
          setDisplayedExpenses(data.expenses);
          setTotalCount(data.totalCount);
          setPage(data.page);
          if (data.categoryCounts) {
            setCategoryCounts(data.categoryCounts);
          }
          if (data.totalFilteredAmount !== undefined) {
            setFilteredTotal(data.totalFilteredAmount);
          }
        }
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === "AbortError") {
          return;
        }
        console.error("Failed to load page of expenses:", err);
      } finally {
        if (abortControllerRef.current === controller) {
          setIsFetching(false);
        }
      }
    },
    [pageSize]
  );

  // Debounce ONLY text-based search (300ms) to prevent excessive requests while typing
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchQuery);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  // Execute immediately (0ms delay) on button clicks (category, dates, sort), or when debounced search resolves
  useEffect(() => {
    if (isInitialMount.current) {
      isInitialMount.current = false;
      return;
    }

    fetchPage(1, filter, debouncedSearch, startDate, endDate, sortOrder);
  }, [filter, debouncedSearch, startDate, endDate, sortOrder, fetchPage]);

  // Instant in-memory filter on button click (0ms visual feedback)
  const handleCategoryClick = (newCategory: "all" | DashboardExpense["category"]) => {
    setFilter(newCategory);
    if (!searchQuery && !startDate && !endDate) {
      if (newCategory === "all") {
        setDisplayedExpenses(expenses);
        setFilteredTotal(expenses.reduce((sum, e) => sum + e.amount, 0));
      } else {
        const inMemory = expenses.filter((e) => e.category === newCategory);
        setDisplayedExpenses(inMemory);
        setFilteredTotal(inMemory.reduce((sum, e) => sum + e.amount, 0));
      }
    }
  };

  const handleExpenseClick = async (expense: DashboardExpense) => {
    // 1. Check if it's a Purchase Order expense
    const isPOCategory = expense.category === "Inventory purchase";
    const hasPOLink = Boolean(expense.linkedPurchaseOrderId);
    const poNumberInDesc = expense.desc.match(/PO-\d{4}-\d{4}/i)?.[0];
    const poNumberInNotes = expense.notes?.match(/PO-\d{4}-\d{4}/i)?.[0];
    const poNumber = poNumberInDesc || poNumberInNotes;

    if (isPOCategory || hasPOLink || poNumber) {
      // Check in-memory purchaseOrders
      let foundPO: DashboardPurchaseOrder | undefined;
      if (purchaseOrders && purchaseOrders.length > 0) {
        if (expense.linkedPurchaseOrderId) {
          foundPO = purchaseOrders.find((p) => p.id === expense.linkedPurchaseOrderId);
        }
        if (!foundPO && poNumber) {
          const upperPo = poNumber.toUpperCase();
          foundPO = purchaseOrders.find((p) => {
            const num = (p.purchaseOrderNumber || "").toUpperCase();
            return num === upperPo || num.includes(upperPo) || num.endsWith(upperPo);
          });
        }
      }

      if (foundPO) {
        setSelectedPO(foundPO);
        return;
      }

      // If not in-memory, fetch dynamically
      const poIdentifier = expense.linkedPurchaseOrderId || poNumber;
      if (poIdentifier) {
        setLoadingDetailsId(expense.id || null);
        try {
          const res = await getPurchaseOrderByIdAction(poIdentifier);
          if (res.success && res.purchaseOrder) {
            setSelectedPO(res.purchaseOrder);
            return;
          }
        } catch (err) {
          console.error("Failed to fetch PO details:", err);
        } finally {
          setLoadingDetailsId(null);
        }
      }
    }

    // 2. Check if it's a Refund expense
    const isRefundCategory = expense.category === "Refund";
    const hasOrderLink = Boolean(expense.linkedOrderId);
    const orderNumInDesc = expense.desc.match(/Order\s*#?(\d+)/i)?.[1];
    const orderNumInNotes = expense.notes?.match(/Order\s*#?(\d+)/i)?.[1];
    const orderNumber = orderNumInDesc || orderNumInNotes;

    if (isRefundCategory && (hasOrderLink || orderNumber)) {
      // Check in-memory orders
      let foundOrder: DashboardOrder | undefined;
      if (orders && orders.length > 0) {
        if (expense.linkedOrderId) {
          foundOrder = orders.find((o) => o.id === expense.linkedOrderId);
        }
        if (!foundOrder && orderNumber) {
          foundOrder = orders.find((o) => {
            const rawId = String(o.id).replace(/^#/, "");
            return rawId === orderNumber || rawId.endsWith(orderNumber) || rawId.includes(orderNumber);
          });
        }
      }

      if (foundOrder) {
        setSelectedOrder(foundOrder);
        return;
      }

      // If not in-memory, fetch dynamically
      const orderIdentifier = expense.linkedOrderId || orderNumber;
      if (orderIdentifier) {
        setLoadingDetailsId(expense.id || null);
        try {
          const res = await getOrderByIdAction(orderIdentifier);
          if (res.success && res.order) {
            setSelectedOrder(res.order);
            return;
          }
        } catch (err) {
          console.error("Failed to fetch order details for refund:", err);
        } finally {
          setLoadingDetailsId(null);
        }
      }
    }

    // 3. Fallback / Standard expense (Day-to-day, Salary, Rent, or manual entry)
    setSelectedExpense(expense);
  };

  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

  return (
    <div className="space-y-6 w-full">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-[24px] font-bold tracking-[-0.01em] text-galla-ink">
            Expenses &amp; Petty Cash Outflows
          </h2>
          <p className="text-[13px] font-normal text-galla-ink-soft mt-0.5">
            Operational shop overhead, stock purchases, salon day-to-day &amp; staff advances
          </p>
        </div>

        <button
          onClick={onOpenNewExpense}
          className="inline-flex items-center gap-1.5 bg-galla-teal hover:opacity-95 text-white font-sans text-[13px] font-medium px-[13px] py-[7px] rounded-[5px] shadow-sm transition-all cursor-pointer self-start sm:self-auto"
        >
          <Plus className="h-4 w-4" />
          <span>Add Expense</span>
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
            placeholder="Search expense, vendor, note..."
            className="w-full bg-transparent font-sans text-[13px] text-galla-ink placeholder:text-galla-ink-soft/50 outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery("");
                setDebouncedSearch("");
              }}
              className="text-galla-ink-soft hover:text-galla-ink cursor-pointer p-0.5"
              title="Clear search"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {/* Date Range & Sort Controls */}
        <div className="flex flex-wrap items-center gap-2.5">
          {isStaff ? (
            <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-[5px] bg-galla-surface border border-galla-line text-galla-ink-soft text-[12px] shadow-xs">
              <Calendar className="h-3.5 w-3.5 text-galla-teal shrink-0" />
              <span className="font-medium text-galla-ink">Today&apos;s Expenses Only</span>
            </div>
          ) : (
            <>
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
                  className={`px-2.5 py-1.5 rounded-[5px] text-[12px] font-sans font-medium transition-all cursor-pointer border ${
                    startDate === getLocalDateString(new Date()) && endDate === getLocalDateString(new Date())
                      ? "bg-galla-teal text-white border-galla-teal shadow-xs"
                      : "bg-galla-surface text-galla-ink-soft border-galla-line hover:text-galla-ink hover:border-galla-ink-soft/40"
                  }`}
                  title="Filter expenses for today only"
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
                  className={`px-2.5 py-1.5 rounded-[5px] text-[12px] font-sans font-medium transition-all cursor-pointer border ${
                    startDate === getFirstDayOfCurrentMonth() && endDate === getLocalDateString(new Date())
                      ? "bg-galla-teal text-white border-galla-teal shadow-xs"
                      : "bg-galla-surface text-galla-ink-soft border-galla-line hover:text-galla-ink hover:border-galla-ink-soft/40"
                  }`}
                  title="Filter expenses from the 1st of this month to today"
                >
                  This Month
                </button>
              </div>
            </>
          )}

          {/* Sort By Date */}
          <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-[5px] bg-galla-surface border border-galla-line text-galla-ink shadow-xs">
            <ArrowUpDown className="h-3.5 w-3.5 text-galla-ink-soft shrink-0" />
            <select
              value={sortOrder}
              onChange={(e) => setSortOrder(e.target.value as "newest" | "oldest")}
              className="bg-transparent font-sans text-[12px] text-galla-ink outline-none cursor-pointer"
              title="Sort expenses by date"
            >
              <option value="newest">Newest First</option>
              <option value="oldest">Oldest First</option>
            </select>
          </div>
        </div>
      </div>

      {/* Filter Pills & Reset Action */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar flex-nowrap lg:flex-wrap pb-1 max-w-full">
          {FILTER_OPTIONS.map((opt) => {
            const isActive = filter === opt.id;
            const count = categoryCounts[opt.id] ?? 0;
            return (
              <button
                key={opt.id}
                onClick={() => handleCategoryClick(opt.id)}
                className={`px-[13px] py-[6px] rounded-[5px] text-[13px] font-sans font-medium transition-all cursor-pointer border shrink-0 ${
                  isActive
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
              setDisplayedExpenses(expenses);
              if (initialCategoryCounts) {
                setCategoryCounts(initialCategoryCounts);
              }
              if (initialTotalCount !== undefined) {
                setTotalCount(initialTotalCount);
              }
              setFilteredTotal(
                initialTotalAmount !== undefined
                  ? initialTotalAmount
                  : expenses.reduce((sum, e) => sum + e.amount, 0)
              );
            }}
            className="ml-auto text-[12.5px] font-sans text-galla-teal hover:underline font-medium cursor-pointer"
          >
            Reset all filters
          </button>
        )}
      </div>

      {/* Filter Summary Counter */}
      {(searchQuery || startDate || endDate || filter !== "all") && (
        <div className="flex items-center justify-between text-[12px] font-sans text-galla-ink-soft px-1">
          <span>
            Showing {totalCount > 0 ? Math.min(displayedExpenses.length, totalCount) : 0} of {totalCount} matching expense{totalCount !== 1 ? "s" : ""}
          </span>
          <span className="font-medium text-galla-ink">
            Filtered Outflow:{" "}
            <span className="font-semibold text-galla-brick tabular-nums">
              {formatRupee(filteredTotal)}
            </span>
          </span>
        </div>
      )}

      {/* Expenses List */}
      <div className="xl:bg-galla-surface xl:border xl:border-galla-line xl:rounded-[6px] xl:overflow-hidden xl:shadow-2xs bg-transparent border-0 rounded-none overflow-visible shadow-none">
        <div className="overflow-x-auto">
          {/* Desktop Table View (Visible on 1280px+) */}
          <div className="hidden xl:block">
            {/* Table Header */}
            <div className="grid grid-cols-[105px_minmax(220px,1fr)_145px_145px_125px] gap-x-4 items-center px-[21px] py-[12px] bg-galla-paper/60 border-b border-galla-line text-[12px] font-medium text-galla-ink-soft">
              <span>Expense</span>
              <span>Description</span>
              <span>Category</span>
              <span>Date &amp; Time</span>
              <span className="text-right">Amount</span>
            </div>

            {isFetching || isRefreshing ? (
              <ListRowSkeleton rows={6} />
            ) : (
              <div className="divide-y divide-galla-line">
                {displayedExpenses.map((expense) => {
                const isLoading = loadingDetailsId === expense.id;
                const badgeClass = CATEGORY_BADGE_CLASSES[expense.category] || CATEGORY_BADGE_CLASSES["Day-to-day"];

                return (
                  <div
                    key={expense.id || expense.desc + expense.time + expense.amount}
                    onClick={() => handleExpenseClick(expense)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        handleExpenseClick(expense);
                      }
                    }}
                    className="grid grid-cols-[105px_minmax(220px,1fr)_145px_145px_125px] gap-x-4 items-center px-[21px] py-[16px] hover:bg-galla-paper/50 transition-colors cursor-pointer group select-none"
                    title="Click to view details"
                  >
                    {/* Column 1: Expense No */}
                    <span className="tabular-nums text-[13px] font-normal text-galla-ink-soft">
                      {expense.expenseNumber ? formatDisplayNumber(expense.expenseNumber) : "—"}
                    </span>

                    {/* Column 2: Description & Note */}
                    <div className="min-w-0 pr-2">
                      <div className="flex items-center gap-2">
                        <span className="font-sans font-semibold text-[15px] text-galla-ink group-hover:text-galla-teal transition-colors leading-snug truncate">
                          {expense.desc}
                        </span>
                        {isLoading && (
                          <Loader2 className="h-3.5 w-3.5 animate-spin text-galla-teal shrink-0" />
                        )}
                      </div>
                      {expense.notes && (
                        <div
                          className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[4px] bg-amber-50/90 border border-amber-200 text-amber-950 font-sans text-[11.5px] mt-1 max-w-full shadow-2xs"
                          title={`Note: ${formatNoteDisplay(expense.notes)}`}
                        >
                          <span className="font-semibold not-italic text-[10px] bg-amber-200 text-amber-950 px-1.5 py-0.5 rounded shrink-0">
                            Note
                          </span>
                          <span className="truncate font-medium">{formatNoteDisplay(expense.notes)}</span>
                        </div>
                      )}
                    </div>

                    {/* Column 3: Category */}
                    <div>
                      <span
                        className={`inline-block px-2 py-0.5 rounded-[3px] border text-[11.5px] font-medium ${badgeClass}`}
                      >
                        {expense.category}
                      </span>
                      {expense.isSameDay && (
                        <div className="text-[10.5px] text-galla-ink-soft/80 mt-0.5">
                          Same-day &bull; adjusted in income
                        </div>
                      )}
                    </div>

                    {/* Column 4: Date & Time */}
                    <span className="font-sans text-[12.5px] text-galla-ink-soft truncate">
                      {expense.time}
                    </span>

                    {/* Column 5: Amount */}
                    <div className="flex items-center justify-end gap-2.5">
                      <div className="text-right">
                        <div className="font-semibold text-[15px] text-galla-brick tabular-nums">
                          &minus;{formatRupee(expense.amount)}
                        </div>
                        {expense.paymentMode && (
                          <div className="font-sans text-[11px] text-galla-ink-soft mt-0.5 capitalize">
                            {expense.paymentMode === "upi" ? "UPI" : expense.paymentMode.replace(/_/g, " ")}
                          </div>
                        )}
                      </div>
                      <ChevronRight className="h-4 w-4 text-galla-ink-soft/40 group-hover:text-galla-teal group-hover:translate-x-0.5 transition-all shrink-0" />
                    </div>
                  </div>
                );
              })}
              </div>
            )}
          </div>
        </div>

        {/* Mobile & Compact Laptop Card View (Visible below 1280px) */}
        <div
          className={`xl:hidden ${
            !(isFetching || isRefreshing) && displayedExpenses.length > 0
              ? "grid grid-cols-1 md:grid-cols-2 gap-3"
              : "space-y-2.5"
          }`}
        >
          {isFetching || isRefreshing ? (
            <MobileCardSkeleton cards={4} className="grid grid-cols-1 md:grid-cols-2 gap-3 space-y-0" />
          ) : (
            displayedExpenses.map((expense) => {
            const isLoading = loadingDetailsId === expense.id;
            const badgeClass = CATEGORY_BADGE_CLASSES[expense.category] || CATEGORY_BADGE_CLASSES["Day-to-day"];

            return (
              <div
                key={`m-${expense.id || expense.desc + expense.time + expense.amount}`}
                onClick={() => handleExpenseClick(expense)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    handleExpenseClick(expense);
                  }
                }}
                className="flex items-center justify-between px-[16px] py-[14px] hover:bg-galla-paper/60 transition-colors cursor-pointer group select-none bg-galla-surface border border-galla-line/80 rounded-[10px] shadow-xs"
                title="Click to view details"
              >
                <div className="min-w-0 flex-1 pr-3">
                  <div className="flex items-center gap-2">
                    <span className="font-sans font-semibold text-[15px] text-galla-ink group-hover:text-galla-teal transition-colors">
                      {expense.desc}
                    </span>
                    {isLoading && (
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-galla-teal shrink-0" />
                    )}
                  </div>
                  <div className="font-sans text-[12px] text-galla-ink-soft mt-0.5 flex items-center gap-1.5 flex-wrap">
                    {expense.expenseNumber && (
                      <span className="tabular-nums text-[13px] font-normal text-galla-ink-soft mr-1">
                        {formatDisplayNumber(expense.expenseNumber)}
                      </span>
                    )}
                    <span
                      className={`inline-block px-2 py-0.5 rounded-[3px] border mr-1 text-[11.5px] font-medium ${badgeClass}`}
                    >
                      {expense.category}
                    </span>
                    {expense.isSameDay && (
                      <span className="text-[10.5px] text-galla-ink-soft/80">
                        Same-day &bull; adjusted in income
                      </span>
                    )}
                    <span>{expense.time}</span>
                  </div>
                  {expense.notes && (
                    <div
                      className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[4px] bg-amber-50/90 border border-amber-200 text-amber-950 font-sans text-[11.5px] mt-1 max-w-full shadow-2xs"
                      title={`Note: ${formatNoteDisplay(expense.notes)}`}
                    >
                      <span className="font-semibold not-italic text-[10px] bg-amber-200 text-amber-950 px-1.5 py-0.5 rounded shrink-0">
                        Note
                      </span>
                      <span className="truncate font-medium">{formatNoteDisplay(expense.notes)}</span>
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2.5 shrink-0">
                  <div className="font-semibold text-[15px] text-galla-brick tabular-nums">
                    &minus;{formatRupee(expense.amount)}
                  </div>
                  <ChevronRight className="h-4 w-4 text-galla-ink-soft/40 group-hover:text-galla-teal group-hover:translate-x-0.5 transition-all shrink-0" />
                </div>
              </div>
            );
          })
          )}
        </div>

        {!(isFetching || isRefreshing) && displayedExpenses.length === 0 && (
            <div className="p-12 text-center font-sans text-[13px] text-galla-ink-soft space-y-2">
              <p>
                {startDate && endDate
                  ? startDate === endDate
                    ? `No expenses recorded for ${formatDisplayDate(startDate)}.`
                    : `No expenses recorded between ${formatDisplayDate(startDate)} and ${formatDisplayDate(endDate)}.`
                  : startDate
                  ? `No expenses recorded from ${formatDisplayDate(startDate)} onwards.`
                  : endDate
                  ? `No expenses recorded up to ${formatDisplayDate(endDate)}.`
                  : searchQuery
                  ? `No expenses matching "${searchQuery}".`
                  : filter !== "all"
                  ? `No expenses found in "${filter}" category.`
                  : "No expenses recorded yet."}
              </p>
              {(searchQuery || startDate || endDate || filter !== "all") && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery("");
                    setDebouncedSearch("");
                    setStartDate("");
                    setEndDate("");
                    setFilter("all");
                    setDisplayedExpenses(expenses);
                  }}
                  className="text-galla-teal hover:underline text-[12.5px] font-medium cursor-pointer"
                >
                  Reset all filters
                </button>
              )}
            </div>
          )}

        {/* Standard Pagination Footer */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-[21px] py-3 bg-galla-paper/30 border-t border-galla-line">
          <div className="text-[12px] font-sans text-galla-ink-soft">
            {totalCount > 0 ? (
              <>
                Showing <span className="font-medium text-galla-ink">{Math.min((page - 1) * pageSize + 1, totalCount)}</span> to{" "}
                <span className="font-medium text-galla-ink">{Math.min(page * pageSize, totalCount)}</span> of{" "}
                <span className="font-medium text-galla-ink">{totalCount}</span> expenses
              </>
            ) : (
              "0 expenses to display"
            )}
          </div>

          <div className="flex items-center gap-2 self-end sm:self-auto">
            <button
              type="button"
              onClick={() => fetchPage(page - 1, filter, debouncedSearch, startDate, endDate, sortOrder)}
              disabled={page <= 1 || isFetching}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-[12px] font-sans font-medium rounded-[5px] bg-galla-surface border border-galla-line text-galla-ink hover:bg-galla-paper transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shadow-2xs"
              title="Load previous 20 expenses"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              <span>Previous</span>
            </button>

            <div className="flex items-center px-2 font-sans text-[12px] text-galla-ink font-medium">
              Page {page} of {totalPages}
            </div>

            <button
              type="button"
              onClick={() => fetchPage(page + 1, filter, debouncedSearch, startDate, endDate, sortOrder)}
              disabled={page >= totalPages || isFetching}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-[12px] font-sans font-medium rounded-[5px] bg-galla-surface border border-galla-line text-galla-ink hover:bg-galla-paper transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shadow-2xs"
              title="Load next 20 expenses"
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

      {/* Expense Detail Modals */}
      <ExpenseDetailsModal
        expense={selectedExpense}
        isOpen={Boolean(selectedExpense)}
        onClose={() => setSelectedExpense(null)}
      />

      <PurchaseBillDetailsModal
        bill={selectedPO}
        isOpen={Boolean(selectedPO)}
        onClose={() => setSelectedPO(null)}
        salonName={salonName}
      />

      <OrderDetailsModal
        order={selectedOrder}
        isOpen={Boolean(selectedOrder)}
        onClose={() => setSelectedOrder(null)}
        salonName={salonName}
      />
    </div>
  );
}
