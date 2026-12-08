"use client";

import React, { useState, useMemo, useCallback, useEffect, useRef } from "react";
import {
  PackagePlus,
  Search,
  X,
  Plus,
  Tag,
  Pencil,
  Trash2,
  Loader2,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  ArrowRightLeft,
  TrendingUp,
  Calendar,
  Truck,
  ShoppingBag,
  Scissors,
  Wallet,
} from "lucide-react";
import { DashboardProduct, DashboardExpense, DashboardSupplier, DashboardPurchaseOrder } from "@/types/dashboard";
import {
  formatRupee,
  formatBookingDate,
  formatDisplayNumber,
  getBillStatus,
  computeInventoryValuation,
  handleUnauthorizedResponse,
} from "@/lib/utils";
import { ProductDetailsView } from "@/components/dashboard/product-details-view";
import { TableRowSkeleton, MobileCardSkeleton } from "@/components/ui/skeleton";
import { StockInModal } from "@/components/dashboard/modals/stock-in-modal";
import { ProductModal } from "@/components/dashboard/modals/product-modal";
import { ConfirmModal } from "@/components/dashboard/modals/confirm-modal";
import { SettleReplacementModal } from "@/components/dashboard/modals/settle-replacement-modal";
import { PurchaseBillDetailsModal } from "@/components/dashboard/modals/purchase-bill-details-modal";
import { ThemedFilterDropdown } from "@/components/dashboard/themed-filter-dropdown";
import { deleteProductAction, openProductUnitAction, markProductUnitEmptyAction } from "@/app/dashboard/actions";
import { markLocalMutation } from "@/lib/realtime/mutation-guard";

interface InventoryTabProps {
  products: DashboardProduct[];
  suppliers?: DashboardSupplier[];
  purchaseOrders?: DashboardPurchaseOrder[];
  salonGstin?: string;
  salonStateCode?: string;
  onNavigateToDeliveries?: () => void;
  onStockInSuccess?: (
    updatedProducts: DashboardProduct[],
    createdPO?: DashboardPurchaseOrder,
    newExpense?: DashboardExpense,
    updatedSupplier?: DashboardSupplier
  ) => void;
  onAddProduct?: (newProduct: DashboardProduct) => void;
  onUpdateProduct?: (
    updatedProduct: DashboardProduct,
    updatedSupplier?: DashboardSupplier,
    refundAmount?: number,
    updatedPO?: DashboardPurchaseOrder
  ) => void;
  onDeleteProduct?: (productId: string | number) => void;
  isRefreshing?: boolean;
}

export function InventoryTab({
  products,
  suppliers = [],
  purchaseOrders = [],
  salonGstin,
  salonStateCode,
  onNavigateToDeliveries,
  onStockInSuccess,
  onAddProduct,
  onUpdateProduct,
  onDeleteProduct,
  isRefreshing = false,
}: InventoryTabProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [filterLowStockOnly, setFilterLowStockOnly] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<string>("all");
  const [isFetching, setIsFetching] = useState(false);
  const abortControllerRef = useRef<AbortController | null>(null);
  const isInitialMount = useRef(true);

  // Pagination state (20 per page, matching Orders logic)
  const pageSize = 20;
  const [page, setPage] = useState(1);
  const [totalCount, setTotalCount] = useState<number>(() =>
    products.filter((p) => p.isActive !== false).length
  );
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

  // Modals & View state
  const [selectedProductDetails, setSelectedProductDetails] = useState<DashboardProduct | null>(null);
  const [settleTargetProduct, setSettleTargetProduct] = useState<DashboardProduct | null>(null);
  const [isStockInModalOpen, setIsStockInModalOpen] = useState(false);
  const [advancePOToComplete, setAdvancePOToComplete] = useState<DashboardPurchaseOrder | null>(null);
  const [isProductModalOpen, setIsProductModalOpen] = useState(false);
  const [productToEdit, setProductToEdit] = useState<DashboardProduct | null>(null);
  const [productToDelete, setProductToDelete] = useState<DashboardProduct | null>(null);
  const [deleteProductError, setDeleteProductError] = useState<string | null>(null);
  const [selectedIncomingPO, setSelectedIncomingPO] = useState<DashboardPurchaseOrder | null>(null);
  const [expandedProductId, setExpandedProductId] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [unitToMarkEmpty, setUnitToMarkEmpty] = useState<{ unitId: string; unitNumber: number; productName: string } | null>(null);
  const [isMarkingEmpty, setIsMarkingEmpty] = useState(false);
  const [isOpeningUnitId, setIsOpeningUnitId] = useState<string | null>(null);

  const handleOpenUnit = async (product: DashboardProduct) => {
    const prodId = String(product.id);
    if (isOpeningUnitId === prodId) return;
    markLocalMutation();
    setIsOpeningUnitId(prodId);
    try {
      const res = await openProductUnitAction({ productId: prodId });
      if (res.success && res.updatedProduct) {
        markLocalMutation();
        if (onUpdateProduct) {
          onUpdateProduct(res.updatedProduct);
        } else {
          setDisplayedProducts((prev: DashboardProduct[]) =>
            prev.map((p: DashboardProduct) => (String(p.id) === prodId ? { ...p, ...res.updatedProduct! } : p))
          );
        }
      } else {
        alert(res.error || "Failed to open new unit");
      }
    } catch {
      alert("An unexpected error occurred");
    } finally {
      setIsOpeningUnitId(null);
    }
  };

  const handleConfirmMarkEmpty = async () => {
    if (!unitToMarkEmpty) return;
    markLocalMutation();
    setIsMarkingEmpty(true);
    try {
      const res = await markProductUnitEmptyAction({ unitId: unitToMarkEmpty.unitId });
      if (res.success && res.updatedProduct) {
        markLocalMutation();
        if (onUpdateProduct) {
          onUpdateProduct(res.updatedProduct);
        } else {
          setDisplayedProducts((prev: DashboardProduct[]) =>
            prev.map((p: DashboardProduct) => (String(p.id) === String(res.updatedProduct!.id) ? { ...p, ...res.updatedProduct! } : p))
          );
        }
        setUnitToMarkEmpty(null);
      } else {
        alert(res.error || "Failed to mark unit as empty");
      }
    } catch {
      alert("An unexpected error occurred");
    } finally {
      setIsMarkingEmpty(false);
    }
  };

  // Collapse expanded descriptions whenever filter, search, or pagination changes
  useEffect(() => {
    setExpandedProductId(null);
  }, [selectedCategory, searchQuery, page, filterLowStockOnly]);

  // Map each product to active registered purchase orders awaiting delivery
  const productIncomingOrderMap = useMemo(() => {
    const map = new Map<string, { po: DashboardPurchaseOrder; qty: number; arrivalDate?: string }>();
    (purchaseOrders || []).forEach((po) => {
      const isCompleted = getBillStatus(po).statusKey === "completed";
      const hasPendingDelivery = !isCompleted && po.stockAllocated === false;
      if (!hasPendingDelivery) return;

      const targetDate = po.expectedDeliveryDate || po.dueDate;
      const dateStr = targetDate ? formatBookingDate(targetDate) : undefined;

      (po.items || []).forEach((item) => {
        const pId = String(item.productId);
        const itemQty = (item.quantityForSell || 0) + (item.quantityForUse || 0);
        if (!map.has(pId)) {
          map.set(pId, { po, qty: itemQty, arrivalDate: dateStr });
        } else {
          const existing = map.get(pId)!;
          existing.qty += itemQty;
        }
      });
    });
    return map;
  }, [purchaseOrders]);

  // Lock background scrolling when any inventory modal is open
  const isAnyModalOpen = Boolean(
    settleTargetProduct || isStockInModalOpen || isProductModalOpen || productToDelete || selectedIncomingPO
  );

  useEffect(() => {
    if (!isAnyModalOpen) return;

    const originalBodyOverflow = document.body.style.overflow;
    const originalHtmlOverflow = document.documentElement.style.overflow;
    const originalPaddingRight = document.body.style.paddingRight;
    const scrollbarWidth = window.innerWidth - document.documentElement.clientWidth;

    document.body.style.overflow = "hidden";
    document.documentElement.style.overflow = "hidden";
    if (scrollbarWidth > 0) {
      document.body.style.paddingRight = `${scrollbarWidth}px`;
    }

    return () => {
      document.body.style.overflow = originalBodyOverflow;
      document.documentElement.style.overflow = originalHtmlOverflow;
      document.body.style.paddingRight = originalPaddingRight;
    };
  }, [isAnyModalOpen]);

  // In-memory filter helper for 0ms instant UI feedback (low stock products on top by default)
  const filterInMemory = useCallback(
    (cat: string, query: string, lowStock: boolean) => {
      const filtered = products.filter((p) => {
        if (p.isActive === false) return false;
        const q = query.trim().toLowerCase();
        const matchesSearch =
          !q ||
          p.name.toLowerCase().includes(q) ||
          (p.category && p.category.toLowerCase().includes(q));
        const matchesLowStock = !lowStock || p.sell <= (p.lowStockThreshold ?? 2);
        const matchesCategory =
          cat === "all" || (p.category && p.category.toLowerCase() === cat.toLowerCase());
        return matchesSearch && matchesLowStock && matchesCategory;
      });

      return filtered.sort((a, b) => {
        const aLow = a.sell <= (a.lowStockThreshold ?? 2);
        const bLow = b.sell <= (b.lowStockThreshold ?? 2);

        if (aLow && !bLow) return -1;
        if (!aLow && bLow) return 1;

        if (aLow && bLow) {
          if (a.sell !== b.sell) return (a.sell ?? 0) - (b.sell ?? 0);
          return (a.name || "").localeCompare(b.name || "", undefined, { sensitivity: "base" });
        }

        return (a.name || "").localeCompare(b.name || "", undefined, { sensitivity: "base" });
      });
    },
    [products]
  );

  // Sync displayed products state with prop changes
  const [prevProducts, setPrevProducts] = useState(products);
  const [displayedProducts, setDisplayedProducts] = useState<DashboardProduct[]>(() => {
    const initial = filterInMemory("all", "", false);
    return initial.slice(0, pageSize);
  });

  // Extract unique categories from active products
  const existingCategories = useMemo(() => {
    const cats = Array.from(
      new Set(
        products
          .filter((p) => p.isActive !== false)
          .map((p) => p.category?.trim())
          .filter(Boolean)
      )
    ) as string[];
    return cats.sort();
  }, [products]);

  // Base inventory filtered by search & low-stock (before category selection)
  const baseInventoryProducts = useMemo(
    () => filterInMemory("all", searchQuery, filterLowStockOnly),
    [filterInMemory, searchQuery, filterLowStockOnly],
  );

  // Options for themed category dropdown scoped to active search & low-stock filter
  const inventoryCategoryOptions = useMemo(() => {
    return existingCategories.map((cat) => ({
      value: cat,
      label: cat,
      count: baseInventoryProducts.filter((p) => p.category === cat).length,
    }));
  }, [existingCategories, baseInventoryProducts]);

  // Identify products with higher profit among old/new batches or price variants
  const higherProfitProductIds = useMemo(() => {
    // ponytail: Regex grouping assumes standard salon batch naming conventions (Old/New/Batch #). Upgrade path: explicit parentProductId or productFamilyId field in schema for multi-batch tracking.
    const groups: Record<string, DashboardProduct[]> = {};

    for (const p of products) {
      if (!p.name) continue;
      const baseName = p.name
        .replace(/\s*\((?:old|new)(?:\s+batch)?\)$/i, "")
        .replace(/\s*\(batch[^\)]*\)$/i, "")
        .trim()
        .toLowerCase();

      if (!groups[baseName]) {
        groups[baseName] = [];
      }
      groups[baseName].push(p);
    }

    const bestIds = new Set<string>();

    for (const group of Object.values(groups)) {
      if (group.length < 2) continue;

      const variants = group
        .filter((p) => typeof p.price === "number")
        .map((p) => {
          const profit =
            typeof p.purchaseCost === "number"
              ? p.price - p.purchaseCost
              : p.price;
          return {
            id: String(p.id),
            profit,
          };
        });

      if (variants.length < 2) continue;

      const profits = variants.map((v) => v.profit);
      const maxProfit = Math.max(...profits);
      const minProfit = Math.min(...profits);

      if (maxProfit > minProfit) {
        for (const v of variants) {
          if (v.profit === maxProfit) {
            bestIds.add(v.id);
          }
        }
      }
    }

    return bestIds;
  }, [products]);

  // ponytail: Identifies 0-stock old batches by stripping suffix notation to group siblings. Upgrade path: query by shared parentProductId.
  const zeroStockOldBatchProductIds = useMemo(() => {
    const groups: Record<string, DashboardProduct[]> = {};

    for (const p of products) {
      if (!p.name || p.isActive === false) continue;
      const baseName = p.name
        .replace(/\s*\((?:old|new)(?:\s+batch)?\)$/i, "")
        .replace(/\s*\(batch[^\)]*\)$/i, "")
        .trim()
        .toLowerCase();

      if (!groups[baseName]) {
        groups[baseName] = [];
      }
      groups[baseName].push(p);
    }

    const obsoleteOldBatchIds = new Set<string>();

    for (const group of Object.values(groups)) {
      if (group.length < 2) continue;

      // Group must have at least one sibling with active stock or labeled as (New)
      const hasSiblingWithStockOrNew = group.some(
        (p) => p.sell > 0 || p.use > 0 || p.name.includes("(New)")
      );
      if (!hasSiblingWithStockOrNew) continue;

      for (const p of group) {
        const isZeroStock = p.sell <= 0 && p.use <= 0;
        if (!isZeroStock) continue;

        const isExplicitOld =
          p.name.includes("(Old)") ||
          p.name.toLowerCase().includes("old batch");

        const isPriceOlder = group.some(
          (other) =>
            other.id !== p.id &&
            (other.name.includes("(New)") ||
              (typeof other.price === "number" &&
                typeof p.price === "number" &&
                other.price > p.price))
        );

        if (isExplicitOld || isPriceOlder) {
          obsoleteOldBatchIds.add(String(p.id));
        }
      }
    }

    return obsoleteOldBatchIds;
  }, [products]);


  // Keep displayed products in sync when products prop changes
  if (products !== prevProducts) {
    setPrevProducts(products);
    const updated = filterInMemory(selectedCategory, searchQuery, filterLowStockOnly);
    setTotalCount(updated.length);
    const maxPage = Math.max(1, Math.ceil(updated.length / pageSize));
    const targetPage = Math.min(page, maxPage);
    if (targetPage !== page) setPage(targetPage);
    setDisplayedProducts(updated.slice((targetPage - 1) * pageSize, targetPage * pageSize));
  }

  // On-demand fast GET fetch for pagination and filters (matching Orders tab logic)
  const fetchPage = useCallback(
    async (
      targetPage: number,
      currentCategory: string,
      currentSearch: string,
      currentLowStock: boolean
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
        if (currentCategory !== "all") params.set("category", currentCategory);
        if (currentSearch.trim()) params.set("search", currentSearch.trim());
        if (currentLowStock) params.set("lowStockOnly", "true");

        const res = await fetch(`/api/products?${params.toString()}`, {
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
        if (data.success && Array.isArray(data.products)) {
          setDisplayedProducts(data.products);
          setTotalCount(data.totalCount);
          setPage(data.page || targetPage);
        }
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === "AbortError") {
          return;
        }
        console.error("Failed to load page of products:", err);
        // Seamless fallback to in-memory slicing
        const inMem = filterInMemory(currentCategory, currentSearch, currentLowStock);
        setTotalCount(inMem.length);
        setPage(targetPage);
        setDisplayedProducts(inMem.slice((targetPage - 1) * pageSize, targetPage * pageSize));
      } finally {
        if (abortControllerRef.current === controller) {
          setIsFetching(false);
        }
      }
    },
    [pageSize, filterInMemory]
  );

  // Debounce search input (300ms) to prevent excessive requests while typing
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchQuery);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  // Execute GET fetch on category/lowStock change or debounced search
  useEffect(() => {
    if (isInitialMount.current) {
      isInitialMount.current = false;
      return;
    }
    setPage(1);
    fetchPage(1, selectedCategory, debouncedSearch, filterLowStockOnly);
  }, [selectedCategory, debouncedSearch, filterLowStockOnly, fetchPage]);

  // Instant in-memory filter on button click (0ms visual feedback)
  const handleFilterClick = (newCategory: string) => {
    setSelectedCategory(newCategory);
    setPage(1);
    const inMem = filterInMemory(newCategory, searchQuery, filterLowStockOnly);
    setTotalCount(inMem.length);
    setDisplayedProducts(inMem.slice(0, pageSize));
  };


  const inventoryValuation = useMemo(
    () => computeInventoryValuation(products),
    [products],
  );

  const filteredProducts = useMemo(
    () => filterInMemory(selectedCategory, searchQuery, filterLowStockOnly),
    [filterInMemory, selectedCategory, searchQuery, filterLowStockOnly],
  );

  const isFilteredView = Boolean(
    searchQuery.trim() || selectedCategory !== "all" || filterLowStockOnly,
  );
  const showSkeleton = isFetching || Boolean(isOpeningUnitId) || isMarkingEmpty || isRefreshing;
  const filteredValuation = useMemo(
    () => (isFilteredView ? computeInventoryValuation(filteredProducts) : inventoryValuation),
    [isFilteredView, filteredProducts, inventoryValuation],
  );

  const handleResetFilters = () => {
    setSelectedCategory("all");
    setSearchQuery("");
    setDebouncedSearch("");
    setFilterLowStockOnly(false);
    setPage(1);
    const inMem = filterInMemory("all", "", false);
    setTotalCount(inMem.length);
    setDisplayedProducts(inMem.slice(0, pageSize));
  };

  const handleOpenCreate = () => {
    setProductToEdit(null);
    setIsProductModalOpen(true);
  };

  const handleOpenEdit = (product: DashboardProduct) => {
    setProductToEdit(product);
    setIsProductModalOpen(true);
  };

  const executeDeleteProduct = async () => {
    if (!productToDelete) return;

    setDeleteProductError(null);
    setIsDeleting(true);
    try {
      const res = await deleteProductAction({ id: String(productToDelete.id) });
      if (res.success) {
        onDeleteProduct?.(productToDelete.id);
        setProductToDelete(null);
        setDeleteProductError(null);
      } else {
        setDeleteProductError(res.error || "Failed to delete product");
      }
    } catch {
      setDeleteProductError("A network error occurred while deleting product");
    } finally {
      setIsDeleting(false);
    }
  };

  // Sub-view: Product Detail View (Units ledger, usage economics, margin analytics & defective handling)
  if (selectedProductDetails) {
    return (
      <>
        <ProductDetailsView
          product={selectedProductDetails}
          onBack={() => setSelectedProductDetails(null)}
          onUpdateProduct={(updated) => {
            setSelectedProductDetails(updated);
            onUpdateProduct?.(updated);
            setDisplayedProducts((prev: DashboardProduct[]) =>
              prev.map((p: DashboardProduct) => (String(p.id) === String(updated.id) ? { ...p, ...updated } : p))
            );
          }}
          onOpenEditProduct={(prod) => {
            setProductToEdit(prod);
            setIsProductModalOpen(true);
          }}
          onOpenSettleReplacement={(prod) => {
            setSettleTargetProduct(prod);
          }}
        />

        {/* Product Modal (Create & Edit) */}
        <ProductModal
          isOpen={isProductModalOpen}
          zIndex="z-[70]"
          onClose={() => {
            setIsProductModalOpen(false);
            setProductToEdit(null);
          }}
          productToEdit={productToEdit}
          existingProducts={products}
          onSaveProduct={(savedProduct) => {
            setSelectedProductDetails(savedProduct);
            onUpdateProduct?.(savedProduct);
            setDisplayedProducts((prev: DashboardProduct[]) =>
              prev.map((p: DashboardProduct) => (String(p.id) === String(savedProduct.id) ? { ...p, ...savedProduct } : p))
            );
            setIsProductModalOpen(false);
            setProductToEdit(null);
          }}
        />

        {/* Settle Replacement Modal */}
        <SettleReplacementModal
          product={settleTargetProduct}
          isOpen={Boolean(settleTargetProduct)}
          zIndex="z-[70]"
          onClose={() => setSettleTargetProduct(null)}
          onSuccess={(updatedProduct, updatedSupplier, refundAmount, updatedPO) => {
            setSelectedProductDetails(updatedProduct);
            onUpdateProduct?.(updatedProduct, updatedSupplier, refundAmount, updatedPO);
            setSettleTargetProduct(null);
          }}
        />
      </>
    );
  }

  return (
    <div className="space-y-6 w-full">
      {/* Header & Main Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-[24px] font-bold tracking-[-0.01em] text-galla-ink">
            Retail &amp; Salon Inventory
          </h2>
          <p className="text-[13px] font-normal text-galla-ink-soft mt-0.5">
            Sealed stock for retail sale &bull; Open units in use for salon treatments
          </p>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto shrink-0">
          <button
            type="button"
            onClick={handleOpenCreate}
            className="inline-flex items-center gap-1.5 bg-galla-teal hover:opacity-95 text-white font-sans text-[13px] font-medium px-[13px] py-[8px] rounded-[5px] shadow-sm transition-all cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            <span>Add Product</span>
          </button>
          <button
            type="button"
            onClick={() => setIsStockInModalOpen(true)}
            className="inline-flex items-center gap-1.5 bg-galla-surface border border-galla-line hover:bg-galla-paper text-galla-ink font-sans text-[13px] font-medium px-[13px] py-[8px] rounded-[5px] shadow-2xs transition-all cursor-pointer"
          >
            <PackagePlus className="h-4 w-4 text-galla-teal" />
            <span>Stock In (PO)</span>
          </button>
        </div>
      </div>

      {/* Live Inventory Valuation Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-px bg-galla-line border border-galla-line rounded-[6px] overflow-hidden shadow-2xs">
        <div className="bg-galla-surface p-4 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="font-sans text-[12px] font-medium text-galla-ink-soft">
                Current Inventory Value (At Cost)
              </span>
              <Wallet className="h-3.5 w-3.5 text-galla-teal shrink-0" />
            </div>
            <div className="mt-1 font-bold text-[22px] tracking-tight text-galla-teal tabular-nums">
              {formatRupee(inventoryValuation.totalPurchaseValue)}
            </div>
          </div>
          <div className="mt-2 pt-2 border-t border-galla-line/70 flex flex-wrap items-center justify-between gap-1 font-sans text-[11px] text-galla-ink-soft tabular-nums">
            <span>
              {inventoryValuation.totalSealedUnits} sealed pcs across {inventoryValuation.activeSkuCount} products
            </span>
            {isFilteredView && (
              <span className="font-semibold text-galla-ink">
                Filtered: {formatRupee(filteredValuation.totalPurchaseValue)} ({filteredValuation.totalSealedUnits} pcs)
              </span>
            )}
          </div>
        </div>

        <div className="bg-galla-surface p-4 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="font-sans text-[12px] font-medium text-galla-ink-soft">
                Expected Retail Value
              </span>
              <TrendingUp className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
            </div>
            <div className="mt-1 font-bold text-[22px] tracking-tight text-galla-ink tabular-nums">
              {formatRupee(inventoryValuation.totalRetailValue)}
            </div>
          </div>
          <div className="mt-2 pt-2 border-t border-galla-line/70 font-sans text-[11px] text-emerald-700 font-medium tabular-nums">
            Potential retail margin: +{formatRupee(inventoryValuation.potentialMarginValue)}
          </div>
        </div>
      </div>

      {/* 1. Search Bar & Filter Controls (Top Row) */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 flex-1">
          {/* Search Bar */}
          <div className="flex items-center gap-2 px-3 py-2 rounded-[5px] bg-galla-surface border border-galla-line w-full sm:w-64 lg:w-72 focus-within:border-galla-teal focus-within:ring-1 focus-within:ring-galla-teal transition-all shadow-xs">
            <Search className="h-4 w-4 text-galla-ink-soft shrink-0" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                const val = e.target.value;
                setSearchQuery(val);
                setPage(1);
                const inMem = filterInMemory(selectedCategory, val, filterLowStockOnly);
                setTotalCount(inMem.length);
                setDisplayedProducts(inMem.slice(0, pageSize));
              }}
              placeholder="Search products by name or category..."
              className="w-full bg-transparent font-sans text-[13px] text-galla-ink placeholder:text-galla-ink-soft/50 outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery("");
                  setDebouncedSearch("");
                  setPage(1);
                  const inMem = filterInMemory(selectedCategory, "", filterLowStockOnly);
                  setTotalCount(inMem.length);
                  setDisplayedProducts(inMem.slice(0, pageSize));
                }}
                className="text-galla-ink-soft hover:text-galla-ink cursor-pointer p-0.5"
                title="Clear search"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {/* Category Dropdown */}
          {existingCategories.length > 0 && (
            <ThemedFilterDropdown
              value={selectedCategory}
              onChange={handleFilterClick}
              options={inventoryCategoryOptions}
              allLabel="All Categories"
              totalCount={baseInventoryProducts.length}
              className="sm:w-56 lg:w-64 shrink-0"
            />
          )}

          {/* Reset Action */}
          {(searchQuery || selectedCategory !== "all" || filterLowStockOnly) && (
            <button
              type="button"
              onClick={handleResetFilters}
              className="text-[12.5px] font-sans text-galla-teal hover:underline font-medium cursor-pointer whitespace-nowrap py-1 sm:ml-1"
            >
              Reset filters
            </button>
          )}
        </div>
      </div>

      {/* Inventory Table */}
      <div className="xl:bg-galla-surface xl:border xl:border-galla-line xl:rounded-[6px] xl:overflow-hidden xl:shadow-2xs bg-transparent border-0 rounded-none overflow-visible shadow-none">
        {/* Desktop Table View (Visible on 1280px+ wide screens where full 7 columns fit cleanly) */}
        <div className="hidden xl:block overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-galla-line bg-galla-paper/70 text-[12px] font-medium text-galla-ink-soft">
                <th className="py-3.5 pl-4 pr-2 2xl:pl-5 2xl:pr-3 text-left font-medium min-w-[170px] 2xl:min-w-[210px]">Product</th>
                <th className="py-3.5 px-2 2xl:px-3 text-left font-semibold whitespace-nowrap">Category</th>
                <th className="py-3.5 px-2 2xl:px-3 text-right font-semibold whitespace-nowrap">Purchase Price</th>
                <th className="py-3.5 px-2 2xl:px-3 text-right font-semibold whitespace-nowrap">Sell Price</th>
                <th className="py-3.5 px-2 2xl:px-3 text-center font-semibold whitespace-nowrap">Stock (Sealed)</th>
                <th className="py-3.5 px-2 2xl:px-3 text-center font-semibold whitespace-nowrap">In-Use</th>
                <th className="py-3.5 pl-2 pr-4 2xl:pl-3 2xl:pr-5 text-right font-semibold whitespace-nowrap">Actions</th>
              </tr>
            </thead>

            <tbody className="divide-y divide-galla-line">
              {showSkeleton ? (
                <TableRowSkeleton rows={Math.min(Math.max(displayedProducts.length, 4), 6)} cols={7} />
              ) : displayedProducts.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    className="py-16 text-center text-galla-ink-soft text-[14px] font-sans"
                  >
                    <div className="space-y-2">
                      <p>
                        {filterLowStockOnly
                          ? "No low-stock products found."
                          : searchQuery.trim()
                          ? `No products matching "${searchQuery}".`
                          : selectedCategory !== "all"
                          ? `No products found in "${selectedCategory}" category.`
                          : "No products added to inventory yet."}
                      </p>
                      {(searchQuery || selectedCategory !== "all" || filterLowStockOnly) && (
                        <button
                          type="button"
                          onClick={() => {
                            setSearchQuery("");
                            setDebouncedSearch("");
                            setSelectedCategory("all");
                            setFilterLowStockOnly(false);
                          }}
                          className="text-galla-teal hover:underline text-[12.5px] font-medium cursor-pointer"
                        >
                          Reset all filters
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ) : (
                displayedProducts.map((product) => {
                  const isLowStock =
                    product.isActive !== false &&
                    product.sell <= (product.lowStockThreshold ?? 2);
                  const isInactive = product.isActive === false;
                  const incomingInfo = productIncomingOrderMap.get(String(product.id));
                  const isExpanded = expandedProductId === String(product.id);
                  const hasDesc = Boolean(product.description?.trim());

                  return (
                    <tr
                      key={product.id}
                      onClick={() => {
                        setSelectedProductDetails(product);
                      }}
                      className={`transition-colors select-none cursor-pointer group ${isInactive ? "opacity-60 bg-gray-50/50" : ""} hover:bg-galla-paper/40`}
                      title="Click to view product details & unit history"
                    >
                      {/* Product Name */}
                      <td className="py-3.5 pl-4 pr-2 2xl:pl-5 2xl:pr-3 align-top">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span
                            className="font-sans font-semibold text-[14px] text-galla-ink group-hover:text-galla-teal group-hover:underline text-left transition-colors"
                          >
                            {product.name}
                          </span>
                          {product.name.includes("(Old)") && (
                            <span className="text-[11px] font-normal px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200">
                              Old Batch
                            </span>
                          )}
                          {product.name.includes("(New)") && (
                            <span className="text-[11px] font-normal px-1.5 py-0.5 rounded bg-blue-50 text-blue-800 border border-blue-200">
                              New Batch
                            </span>
                          )}
                          {higherProfitProductIds.has(String(product.id)) && (
                            <span
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-300 shadow-2xs"
                              title="This product variant yields higher margin for the salon"
                            >
                              <TrendingUp className="h-3 w-3 text-emerald-600 shrink-0" />
                              <span>More Margin &bull; Best to Sell</span>
                            </span>
                          )}
                        </div>

                        {hasDesc && (
                          <div className="mt-1">
                            <p className="font-sans text-[12px] text-galla-ink-soft truncate max-w-full">
                              {product.description}
                            </p>
                          </div>
                        )}

                        <div className="mt-1 flex items-center gap-2 flex-wrap">
                          {product.hsnCode && (
                            <span className="inline-flex items-center text-[10.5px] font-mono text-galla-teal bg-galla-teal-soft/70 border border-galla-teal/20 px-1.5 py-0.5 rounded-[3px]">
                              HSN: {product.hsnCode}
                            </span>
                          )}
                          {product.expiryDate && (
                            <span className="inline-flex items-center gap-1 text-[10.5px] font-sans text-amber-800 bg-amber-50/90 border border-amber-200/80 px-1.5 py-0.5 rounded-[3px]">
                              <Calendar className="h-3 w-3 text-amber-600 shrink-0" />
                              <span>
                                Exp: {new Date(product.expiryDate).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}
                              </span>
                            </span>
                          )}
                          {incomingInfo && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedIncomingPO(incomingInfo.po);
                              }}
                              className="inline-flex items-center gap-1 text-[10.5px] font-sans text-amber-900 bg-amber-50 hover:bg-amber-100 border border-amber-300 px-1.5 py-0.5 rounded-[3px] cursor-pointer transition-colors shadow-2xs group"
                              title="Click to view registered purchase order and supplier delivery details"
                            >
                              <Truck className="h-3 w-3 text-amber-700 shrink-0" />
                              <span className="font-medium">+{incomingInfo.qty} pcs incoming</span>
                              {incomingInfo.arrivalDate && (
                                <span className="text-amber-700 text-[10px]">&bull; {incomingInfo.arrivalDate}</span>
                              )}
                              <span className="text-amber-800 text-[9.5px] font-bold group-hover:underline">&bull; View Bill</span>
                            </button>
                          )}
                        </div>
                      </td>

                      {/* Category Badge */}
                      <td className="py-3.5 px-2 2xl:px-3 align-top">
                        <span
                          className="inline-flex items-center gap-1.5 px-2 2xl:px-2.5 py-1 rounded-[4px] bg-galla-paper border border-galla-line text-[12px] font-sans text-galla-ink max-w-[130px] 2xl:max-w-[180px] overflow-hidden"
                          title={product.category || "General Supplies"}
                        >
                          <Tag className="h-3.5 w-3.5 text-galla-ink-soft shrink-0" />
                          <span className="truncate">{product.category || "General Supplies"}</span>
                        </span>
                      </td>

                      {/* Purchase Price */}
                      <td className="py-3.5 px-2 2xl:px-3 text-right align-top font-normal text-[14px] text-galla-ink-soft tabular-nums whitespace-nowrap">
                        {formatRupee(product.purchaseCost || 0)}
                      </td>

                      {/* Sell Price & Margin */}
                      <td className="py-3.5 px-2 2xl:px-3 text-right align-top whitespace-nowrap">
                        <div className="font-semibold text-[15px] text-galla-ink tabular-nums">
                          {formatRupee(product.price)}
                        </div>
                        {product.purchaseCost !== undefined && (
                          <div className="text-[11px] text-emerald-700 font-medium tabular-nums mt-0.5">
                            +{formatRupee(Math.max(0, product.price - (product.purchaseCost || 0)))} (
                            {product.price > 0
                              ? Math.round(
                                ((product.price - (product.purchaseCost || 0)) / product.price) * 100
                              )
                              : 0}
                            % margin)
                          </div>
                        )}
                      </td>

                      {/* Sealed Stock */}
                      <td className="py-3.5 px-2 2xl:px-3 text-center align-top whitespace-nowrap">
                        <div className="flex flex-col items-center justify-center gap-1.5">
                          <div className="inline-flex items-center justify-center gap-2">
                            <span
                              className={`font-sans text-[13.5px] tabular-nums ${isLowStock ? "text-red-700 font-bold" : "text-galla-ink font-medium"
                                }`}
                            >
                              {product.stock ?? product.sell} pcs
                            </span>
                            {isLowStock && (
                              <span className="bg-red-50 text-red-800 border border-red-200 text-[10px] font-medium px-1.5 py-0.5 rounded-[3px]">
                                Low
                              </span>
                            )}
                          </div>
                          {product.defectiveStock > 0 && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSettleTargetProduct(product);
                              }}
                              className="inline-flex items-center gap-1 text-[10px] font-sans text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 hover:border-rose-300 px-1.5 py-0.5 rounded font-medium whitespace-nowrap cursor-pointer transition-colors shadow-2xs group"
                              title="Click to settle / receive replacement from dealer"
                            >
                              <span>+ {product.defectiveStock} defective</span>
                              <span className="text-[9px] text-rose-500 font-bold group-hover:underline">&bull; Settle</span>
                            </button>
                          )}
                        </div>
                      </td>

                      {/* In-Use (Open Units) */}
                      <td className="py-3.5 px-2 2xl:px-3 text-center align-top whitespace-nowrap">
                        <span className="font-sans text-[13.5px] tabular-nums text-galla-ink font-medium">
                          {product.openUnits?.length || 0} pcs
                        </span>
                      </td>

                      {/* Actions */}
                      <td className="py-3.5 pl-2 pr-4 2xl:pl-3 2xl:pr-5 text-right align-top whitespace-nowrap">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleOpenUnit(product);
                            }}
                            disabled={((product.stock ?? product.sell) <= 0) || isOpeningUnitId === String(product.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11.5px] font-semibold rounded-[4px] bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300 transition-colors disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer shadow-2xs"
                            title="Open new unit: Stock -1, In-Use +1"
                          >
                            {isOpeningUnitId === String(product.id) ? (
                              <Loader2 className="h-3 w-3 animate-spin text-emerald-800" />
                            ) : (
                              <Plus className="h-3 w-3 text-emerald-800" />
                            )}
                            <span>Open Unit</span>
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleOpenEdit(product);
                            }}
                            className="p-1.5 text-galla-ink-soft hover:text-galla-teal hover:bg-galla-paper rounded transition-colors cursor-pointer"
                            title="Edit product details"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedProductDetails(product);
                            }}
                            className="p-1.5 text-galla-ink-soft hover:text-galla-teal hover:bg-galla-paper rounded transition-colors cursor-pointer"
                            title="View dedicated product page & unit ledger"
                          >
                            <ChevronRight className="h-4 w-4" />
                          </button>

                          {zeroStockOldBatchProductIds.has(String(product.id)) ? (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setProductToDelete(product);
                              }}
                              disabled={isDeleting}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-sans font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-300 rounded-[4px] shadow-2xs transition-all cursor-pointer ring-1 ring-rose-400/50 group"
                              title="This old batch has 0 stock while a new batch exists. Click to delete if this old price batch will not return."
                            >
                              <Trash2 className="h-3 w-3 text-rose-600 group-hover:scale-110 transition-transform" />
                              <span>Delete (0 qty)</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setProductToDelete(product);
                              }}
                              disabled={isDeleting}
                              className="p-1.5 text-galla-ink-soft hover:text-red-600 hover:bg-red-50 rounded transition-colors cursor-pointer disabled:opacity-50"
                              title="Delete product permanently"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Mobile & Compact Laptop Cards (Visible below 1280px so 7 columns never clip or overlap) */}
        <div
          className={`xl:hidden p-1 pb-8 ${
            !showSkeleton && displayedProducts.length > 0
              ? "grid grid-cols-1 md:grid-cols-2 gap-3"
              : "space-y-3"
          }`}
        >
          {showSkeleton ? (
            <MobileCardSkeleton cards={4} className="grid grid-cols-1 md:grid-cols-2 gap-3 space-y-0" />
          ) : displayedProducts.length === 0 ? (
            <div className="py-12 text-center text-galla-ink-soft text-[13px] font-sans space-y-2">
              <p>
                {filterLowStockOnly
                  ? "No low-stock products found."
                  : searchQuery.trim()
                  ? `No products matching "${searchQuery}".`
                  : selectedCategory !== "all"
                  ? `No products found in "${selectedCategory}" category.`
                  : "No products added to inventory yet."}
              </p>
              {(searchQuery || selectedCategory !== "all" || filterLowStockOnly) && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery("");
                    setDebouncedSearch("");
                    setSelectedCategory("all");
                    setFilterLowStockOnly(false);
                  }}
                  className="text-galla-teal hover:underline text-[12.5px] font-medium cursor-pointer"
                >
                  Reset all filters
                </button>
              )}
            </div>
          ) : (
            displayedProducts.map((product) => {
              const isLowStock =
                product.isActive !== false &&
                product.sell <= (product.lowStockThreshold ?? 2);
              const isInactive = product.isActive === false;
              const totalPieces = (product.sell || 0) + (product.use || 0);
              const incomingInfo = productIncomingOrderMap.get(String(product.id));
              const isExpanded = expandedProductId === String(product.id);
              const hasDesc = Boolean(product.description?.trim());

              return (
                <div
                  key={`m-prod-${product.id}`}
                  onClick={() => {
                    setSelectedProductDetails(product);
                  }}
                  className={`bg-galla-surface border rounded-[12px] p-4 shadow-xs space-y-3 transition-all cursor-pointer select-none ${
                    isInactive ? "opacity-60 bg-gray-50/50" : ""
                  } border-galla-line/80 hover:border-galla-teal/40`}
                >
                  {/* Top Row: Name, Category & Immediate Stock Status Badge */}
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-bold text-[15.5px] text-galla-ink leading-tight">
                          {product.name}
                        </span>
                        {product.name.includes("(Old)") && (
                          <span className="text-[10px] font-normal px-1.5 py-0.2 rounded bg-amber-50 text-amber-800 border border-amber-200 shrink-0">
                            Old Batch
                          </span>
                        )}
                        {product.name.includes("(New)") && (
                          <span className="text-[10px] font-normal px-1.5 py-0.2 rounded bg-blue-50 text-blue-800 border border-blue-200 shrink-0">
                            New Batch
                          </span>
                        )}
                        {higherProfitProductIds.has(String(product.id)) && (
                          <span
                            className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded text-[10px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-300 shadow-2xs shrink-0"
                            title="Higher profit margin"
                          >
                            <TrendingUp className="h-2.5 w-2.5 text-emerald-600 shrink-0" />
                            <span>More Margin</span>
                          </span>
                        )}
                      </div>

                      {hasDesc && (
                        <div className="mt-1">
                          {isExpanded ? (
                            <div className="text-[12px] font-sans text-galla-ink leading-relaxed bg-galla-paper/90 p-2.5 rounded-[6px] border border-galla-line/80 whitespace-normal break-words shadow-2xs">
                              <p>{product.description}</p>
                              <span className="text-[10.5px] text-galla-teal font-medium mt-1 inline-flex items-center gap-1">
                                <ChevronUp className="h-3 w-3" />
                                <span>Tap to collapse</span>
                              </span>
                            </div>
                          ) : (
                            <div className="flex items-center gap-1 text-[12px] font-sans text-galla-ink-soft">
                              <p className="line-clamp-1">{product.description}</p>
                              <ChevronDown className="h-3 w-3 shrink-0 text-galla-ink-soft/60" />
                            </div>
                          )}
                        </div>
                      )}

                      {(product.category || product.hsnCode) && (
                        <div className="flex items-center gap-2 flex-wrap text-[11px] font-sans text-galla-ink-soft mt-1">
                          {product.category && (
                            <span className="inline-flex items-center gap-1">
                              <Tag className="h-3 w-3 text-galla-ink-soft shrink-0" />
                              <span>{product.category}</span>
                            </span>
                          )}
                          {product.hsnCode && (
                            <span className="inline-flex items-center text-[10.5px] font-mono text-galla-teal bg-galla-teal-soft/70 border border-galla-teal/20 px-1.5 py-0.2 rounded-[3px]">
                              HSN: {product.hsnCode}
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Stock Status Badge (Human POV: Instantly tells if you have it) */}
                    <div className="shrink-0 text-right">
                      {totalPieces > 0 ? (
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold border shadow-2xs ${
                            isLowStock
                              ? "bg-amber-50 text-amber-900 border-amber-300"
                              : "bg-emerald-50 text-emerald-800 border-emerald-300"
                          }`}
                        >
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${
                              isLowStock ? "bg-amber-500 animate-pulse" : "bg-emerald-500"
                            }`}
                          />
                          <span>{totalPieces} in stock</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-rose-50 text-rose-800 border border-rose-300 shadow-2xs">
                          <span className="h-1.5 w-1.5 rounded-full bg-rose-500" />
                          <span>Out of Stock</span>
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Registered Incoming Order Banner (Direct 1-tap PO navigation) */}
                  {incomingInfo && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedIncomingPO(incomingInfo.po);
                      }}
                      className="w-full flex items-center justify-between px-3 py-2 rounded-[8px] bg-amber-50/90 border border-amber-300 text-amber-950 text-[12px] font-sans hover:bg-amber-100 transition-all text-left shadow-2xs group cursor-pointer"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <Truck className="h-3.5 w-3.5 text-amber-700 shrink-0" />
                        <span className="font-semibold text-amber-900 truncate">
                          Incoming: +{incomingInfo.qty} pcs
                        </span>
                        {incomingInfo.arrivalDate && (
                          <span className="text-amber-800 text-[11px] shrink-0 font-normal">
                            &bull; Due {incomingInfo.arrivalDate}
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] font-semibold text-amber-900 group-hover:underline shrink-0 ml-1">
                        View Order &rarr;
                      </span>
                    </button>
                  )}

                  {/* Stock Indicators Box */}
                  <div className="space-y-2 p-2.5 rounded-[8px] bg-galla-paper/70 border border-galla-line/70 text-[12px]">
                    <div className="grid grid-cols-2 gap-2">
                      {/* Sealed Stock */}
                      <div className="flex items-center justify-between border-r border-galla-line/60 pr-2.5">
                        <span className="inline-flex items-center gap-1.5 text-galla-ink-soft text-[11.5px] font-medium">
                          <ShoppingBag className="h-3.5 w-3.5 text-galla-ink-soft shrink-0" />
                          <span>Sealed Stock</span>
                        </span>
                        <span
                          className={`font-bold tabular-nums text-[13px] ${
                            isLowStock ? "text-rose-700" : "text-galla-ink"
                          }`}
                        >
                          {product.stock ?? product.sell} pcs
                        </span>
                      </div>

                      {/* In-Use Open Units */}
                      <div className="flex items-center justify-between pl-1">
                        <span className="inline-flex items-center gap-1.5 text-galla-ink-soft text-[11.5px] font-medium">
                          <Scissors className="h-3.5 w-3.5 text-galla-ink-soft shrink-0" />
                          <span>In-Use</span>
                        </span>
                        <span className="font-bold text-galla-ink text-[12.5px] tabular-nums">
                          {product.openUnits?.length || 0} pcs
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Defective Stock Notice */}
                  {product.defectiveStock > 0 && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSettleTargetProduct(product);
                      }}
                      className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-[6px] bg-rose-50 border border-rose-200 text-rose-800 text-[11.5px] font-medium hover:bg-rose-100 transition-colors shadow-2xs group cursor-pointer"
                    >
                      <span className="font-sans">Defective / Return Stock: {product.defectiveStock} pcs</span>
                      <span className="text-[11px] font-bold text-rose-700 group-hover:underline">Settle with Dealer &rarr;</span>
                    </button>
                  )}

                  {/* Pricing & Expiry Line */}
                  <div className="flex items-center justify-between text-[12px] pt-0.5">
                    <div className="flex items-center gap-3">
                      <div>
                        <span className="text-galla-ink-soft text-[10.5px] block font-medium">Selling Price</span>
                        <span className="font-bold text-galla-ink tabular-nums text-[13.5px]">
                          {formatRupee(product.price)}
                        </span>
                      </div>
                      {typeof product.purchaseCost === "number" && (
                        <div>
                          <span className="text-galla-ink-soft text-[10.5px] block font-medium">Purchase Cost</span>
                          <span className="font-medium text-galla-ink-soft tabular-nums text-[12.5px]">
                            {formatRupee(product.purchaseCost)}
                          </span>
                        </div>
                      )}
                    </div>

                    {product.expiryDate && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-sans text-amber-800 bg-amber-50/90 border border-amber-200/80 px-2 py-0.5 rounded-[4px] shrink-0">
                        <Calendar className="h-3 w-3 text-amber-600 shrink-0" />
                        <span>Exp: {new Date(product.expiryDate).toLocaleDateString("en-IN", { month: "short", year: "numeric" })}</span>
                      </span>
                    )}
                  </div>

                  {/* Actions Row */}
                  <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-galla-line/50">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleOpenUnit(product);
                      }}
                      disabled={((product.stock ?? product.sell) <= 0) || isInactive || isOpeningUnitId === String(product.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[5px] bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300 font-sans text-[12px] font-semibold transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shadow-2xs active:scale-95"
                    >
                      {isOpeningUnitId === String(product.id) ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-800" />
                      ) : (
                        <Plus className="h-3.5 w-3.5 text-emerald-800" />
                      )}
                      <span>Open Unit</span>
                    </button>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleOpenEdit(product);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-galla-ink-soft hover:text-galla-teal hover:bg-galla-paper rounded-[5px] text-[12px] font-medium border border-galla-line transition-colors cursor-pointer"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        <span>Edit</span>
                      </button>

                      {isInactive ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleOpenEdit(product);
                          }}
                          className="px-2 py-1 text-[11px] font-medium text-emerald-700 bg-emerald-50 rounded border border-emerald-200 cursor-pointer"
                        >
                          Reactivate
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setProductToDelete(product);
                          }}
                          disabled={isDeleting}
                          className="p-1.5 text-galla-ink-soft hover:text-red-600 hover:bg-red-50 rounded-[5px] transition-colors cursor-pointer disabled:opacity-50"
                          title="Delete product"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Pagination Footer (20 per page on-demand, matching Orders tab) */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-3 bg-galla-paper/50 border-t border-galla-line">
          <div className="font-sans text-[12.5px] text-galla-ink-soft">
            {totalCount > 0 ? (
              <>
                Showing <span className="font-medium text-galla-ink">{(page - 1) * pageSize + 1}</span> to{" "}
                <span className="font-medium text-galla-ink">{Math.min(page * pageSize, totalCount)}</span> of{" "}
                <span className="font-medium text-galla-ink">{totalCount}</span> products
              </>
            ) : (
              "0 products to display"
            )}
          </div>

          <div className="flex items-center gap-2 self-end sm:self-auto">
            <button
              type="button"
              onClick={() => fetchPage(page - 1, selectedCategory, searchQuery, filterLowStockOnly)}
              disabled={page <= 1 || isFetching}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-[12px] font-sans font-medium rounded-[5px] bg-galla-surface border border-galla-line text-galla-ink hover:bg-galla-paper transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shadow-2xs"
              title="Load previous 20 products"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              <span>Previous</span>
            </button>

            <div className="flex items-center px-2 font-sans text-[12px] text-galla-ink font-medium">
              Page {page} of {totalPages}
            </div>

            <button
              type="button"
              onClick={() => fetchPage(page + 1, selectedCategory, searchQuery, filterLowStockOnly)}
              disabled={page >= totalPages || isFetching}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-[12px] font-sans font-medium rounded-[5px] bg-galla-surface border border-galla-line text-galla-ink hover:bg-galla-paper transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shadow-2xs"
              title="Load next 20 products"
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

      {/* Settle Dealer Replacement Modal */}
      <SettleReplacementModal
        product={settleTargetProduct}
        isOpen={Boolean(settleTargetProduct)}
        onClose={() => setSettleTargetProduct(null)}
        onSuccess={(updatedProduct, updatedSupplier, refundAmount, updatedPO) => {
          onUpdateProduct?.(updatedProduct, updatedSupplier, refundAmount, updatedPO);
          setSettleTargetProduct(null);
        }}
      />

      {/* Stock In Modal (Pillar 1: Purchase Order Entry & Advance Delivery Completion) */}
      <StockInModal
        isOpen={isStockInModalOpen}
        onClose={() => {
          setIsStockInModalOpen(false);
          setAdvancePOToComplete(null);
        }}
        products={products}
        suppliers={suppliers}
        salonGstin={salonGstin}
        salonStateCode={salonStateCode}
        advancePO={advancePOToComplete}
        onStockInSuccess={(updatedBatch, newPO, newExpense, updatedSupplier) => {
          onStockInSuccess?.(updatedBatch, newPO, newExpense, updatedSupplier);
        }}
      />

      {/* Product Modal (Create & Edit) */}
      <ProductModal
        isOpen={isProductModalOpen}
        onClose={() => {
          setIsProductModalOpen(false);
          setProductToEdit(null);
        }}
        productToEdit={productToEdit}
        existingProducts={products}
        onSaveProduct={(savedProduct) => {
          if (productToEdit) {
            onUpdateProduct?.(savedProduct);
          } else {
            onAddProduct?.(savedProduct);
          }
        }}
      />

      {/* Permanent Delete Confirmation Modal */}
      <ConfirmModal
        isOpen={Boolean(productToDelete)}
        title={
          productToDelete && zeroStockOldBatchProductIds.has(String(productToDelete.id))
            ? "Delete 0-Stock Old Batch"
            : "Confirm Delete Product"
        }
        isDestructive={true}
        description={
          productToDelete ? (
            <div className="space-y-2 text-left">
              <p>
                Are you sure you want to permanently delete{" "}
                <strong className="font-semibold text-galla-ink">&ldquo;{productToDelete.name}&rdquo;</strong>{" "}
                from your inventory?
              </p>
              {zeroStockOldBatchProductIds.has(String(productToDelete.id)) && (
                <p className="text-[12px] text-amber-800 bg-amber-50 border border-amber-200 p-2.5 rounded-[4px] leading-relaxed">
                  Note: This old batch has 0 stock. Deleting it will keep your inventory clean and automatically restore the active new batch to its clean original product name.
                </p>
              )}
              {deleteProductError && (
                <div
                  role="alert"
                  className="p-2.5 rounded-[5px] bg-red-50 border border-red-200 text-red-900 text-[12px] font-medium leading-relaxed"
                >
                  {deleteProductError}
                </div>
              )}
            </div>
          ) : null
        }
        confirmLabel="Yes, Delete Permanently"
        cancelLabel="Cancel"
        isLoading={isDeleting}
        onConfirm={executeDeleteProduct}
        onClose={() => {
          if (!isDeleting) {
            setProductToDelete(null);
            setDeleteProductError(null);
          }
        }}
      />

      {/* Mark Unit Empty Confirmation Modal */}
      <ConfirmModal
        isOpen={Boolean(unitToMarkEmpty)}
        title="Mark Unit as Empty"
        isDestructive={false}
        description={
          unitToMarkEmpty ? (
            <div className="space-y-2 text-left">
              <p>
                Are you sure you want to mark Unit{" "}
                <strong className="font-semibold text-galla-ink">#{unitToMarkEmpty.unitNumber}</strong> of{" "}
                <strong className="font-semibold text-galla-ink">&ldquo;{unitToMarkEmpty.productName}&rdquo;</strong> as empty?
              </p>
              <p className="text-[12px] text-galla-ink-soft">
                This unit will be closed, stamped with the current date/time, and removed from In-Use stock. Its complete history will be preserved for margin and customer analytics.
              </p>
            </div>
          ) : null
        }
        confirmLabel="Yes, Mark as Empty"
        cancelLabel="Cancel"
        isLoading={isMarkingEmpty}
        onConfirm={handleConfirmMarkEmpty}
        onClose={() => {
          if (!isMarkingEmpty) setUnitToMarkEmpty(null);
        }}
      />

      {/* Incoming Purchase Bill Details Modal */}
      <PurchaseBillDetailsModal
        bill={selectedIncomingPO}
        isOpen={Boolean(selectedIncomingPO)}
        onClose={() => setSelectedIncomingPO(null)}
        onOpenPayNow={(bill) => {
          if (bill.stockAllocated === false) {
            setSelectedIncomingPO(null);
            setAdvancePOToComplete(bill);
            setIsStockInModalOpen(true);
          }
        }}
      />
    </div>
  );
}
