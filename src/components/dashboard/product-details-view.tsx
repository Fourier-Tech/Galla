"use client";

import React, { useState, useEffect, useMemo } from "react";
import {
  ArrowLeft,
  Package,
  Store,
  Sparkles,
  AlertTriangle,
  TrendingUp,
  CheckCircle2,
  Clock,
  Plus,
  Check,
  X,
  Loader2,
  Calendar,
  Users,
  ShieldAlert,
  Search,
  Filter,
  Pencil,
} from "lucide-react";
import { DashboardProduct, DashboardProductUnitRecord } from "@/types/dashboard";
import { ConfirmModal } from "@/components/dashboard/modals/confirm-modal";
import { TableRowSkeleton } from "@/components/ui/skeleton";
import { formatRupee, round2 } from "@/lib/utils";
import {
  getProductUnitsAction,
  openProductUnitAction,
  markProductUnitEmptyAction,
  markProductUnitDefectiveAction,
  markSealedProductDefectiveAction,
} from "@/app/dashboard/actions";
import { markLocalMutation } from "@/lib/realtime/mutation-guard";
import { useUiLayer } from "@/lib/ui/layer-stack";

interface ProductDetailsViewProps {
  product: DashboardProduct;
  onBack: () => void;
  onUpdateProduct?: (updatedProduct: DashboardProduct) => void;
  onOpenEditProduct?: (product: DashboardProduct) => void;
  onOpenSettleReplacement?: (product: DashboardProduct) => void;
}

export function ProductDetailsView({
  product: initialProduct,
  onBack,
  onUpdateProduct,
  onOpenEditProduct,
  onOpenSettleReplacement,
}: ProductDetailsViewProps) {
  const [product, setProduct] = useState<DashboardProduct>(initialProduct);
  const [units, setUnits] = useState<DashboardProductUnitRecord[]>([]);
  const [isLoadingUnits, setIsLoadingUnits] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "open" | "closed" | "defective">("all");

  // Action states
  const [isOpeningUnit, setIsOpeningUnit] = useState(false);
  const [unitToMarkEmpty, setUnitToMarkEmpty] = useState<DashboardProductUnitRecord | null>(null);
  const [isMarkingEmpty, setIsMarkingEmpty] = useState(false);

  const [unitToMarkDefective, setUnitToMarkDefective] = useState<DashboardProductUnitRecord | null>(null);
  const [unitDefectiveReason, setUnitDefectiveReason] = useState("");
  const [isMarkingUnitDefective, setIsMarkingUnitDefective] = useState(false);

  const [isSealedDefectiveModalOpen, setIsSealedDefectiveModalOpen] = useState(false);
  const [sealedDefectiveQty, setSealedDefectiveQty] = useState("1");
  const [sealedDefectiveReason, setSealedDefectiveReason] = useState("");
  const [isMarkingSealedDefective, setIsMarkingSealedDefective] = useState(false);

  const [actionError, setActionError] = useState<string | null>(null);

  useUiLayer(true, onBack);
  useUiLayer(Boolean(unitToMarkDefective), () => !isMarkingUnitDefective && setUnitToMarkDefective(null), {
    disabled: isMarkingUnitDefective,
  });
  useUiLayer(isSealedDefectiveModalOpen, () => !isMarkingSealedDefective && setIsSealedDefectiveModalOpen(false), {
    disabled: isMarkingSealedDefective,
  });
  useEffect(() => {
    if (typeof window !== "undefined") window.scrollTo({ top: 0 });
  }, [product.id]);

  // Sync state with prop if updated outside
  useEffect(() => {
    setProduct(initialProduct);
  }, [initialProduct]);

  // Load full units history
  const loadUnits = async () => {
    setIsLoadingUnits(true);
    try {
      const res = await getProductUnitsAction({ productId: String(product.id) });
      if (res.success && res.units) {
        setUnits(res.units);
      }
    } catch (err) {
      console.error("Failed to load units:", err);
    } finally {
      setIsLoadingUnits(false);
    }
  };

  useEffect(() => {
    loadUnits();
  }, [product.id]);

  // Open a new unit from sealed stock
  const handleOpenUnit = async () => {
    markLocalMutation();
    setIsOpeningUnit(true);
    setActionError(null);
    try {
      const res = await openProductUnitAction({ productId: String(product.id) });
      if (res.success && res.updatedProduct) {
        markLocalMutation();
        setProduct(res.updatedProduct);
        onUpdateProduct?.(res.updatedProduct);
        await loadUnits();
      } else {
        setActionError(res.error || "Failed to open unit");
      }
    } catch {
      setActionError("Failed to open unit from sealed stock");
    } finally {
      setIsOpeningUnit(false);
    }
  };

  // Mark container empty
  const handleConfirmMarkEmpty = async () => {
    if (!unitToMarkEmpty) return;
    markLocalMutation();
    setIsMarkingEmpty(true);
    setActionError(null);
    try {
      const res = await markProductUnitEmptyAction({ unitId: unitToMarkEmpty.id });
      if (res.success && res.updatedProduct) {
        markLocalMutation();
        setProduct(res.updatedProduct);
        onUpdateProduct?.(res.updatedProduct);
        setUnitToMarkEmpty(null);
        await loadUnits();
      } else {
        setActionError(res.error || "Failed to mark container empty");
      }
    } catch {
      setActionError("Failed to mark container empty");
    } finally {
      setIsMarkingEmpty(false);
    }
  };

  // Mark open unit as defective
  const handleConfirmUnitDefective = async () => {
    if (!unitToMarkDefective) return;
    markLocalMutation();
    setIsMarkingUnitDefective(true);
    setActionError(null);
    try {
      const res = await markProductUnitDefectiveAction({
        unitId: unitToMarkDefective.id,
        reason: unitDefectiveReason.trim() || undefined,
      });
      if (res.success && res.updatedProduct) {
        markLocalMutation();
        setProduct(res.updatedProduct);
        onUpdateProduct?.(res.updatedProduct);
        setUnitToMarkDefective(null);
        setUnitDefectiveReason("");
        await loadUnits();
      } else {
        setActionError(res.error || "Failed to mark unit defective");
      }
    } catch {
      setActionError("Failed to mark unit defective");
    } finally {
      setIsMarkingUnitDefective(false);
    }
  };

  // Mark sealed stock as defective
  const handleConfirmSealedDefective = async () => {
    const qty = parseInt(sealedDefectiveQty, 10);
    if (isNaN(qty) || qty <= 0) {
      setActionError("Please enter a valid positive quantity");
      return;
    }
    markLocalMutation();
    setIsMarkingSealedDefective(true);
    setActionError(null);
    try {
      const res = await markSealedProductDefectiveAction({
        productId: String(product.id),
        quantity: qty,
        reason: sealedDefectiveReason.trim() || undefined,
      });
      if (res.success && res.updatedProduct) {
        markLocalMutation();
        setProduct(res.updatedProduct);
        onUpdateProduct?.(res.updatedProduct);
        setIsSealedDefectiveModalOpen(false);
        setSealedDefectiveQty("1");
        setSealedDefectiveReason("");
      } else {
        setActionError(res.error || "Failed to mark sealed stock defective");
      }
    } catch {
      setActionError("Failed to mark sealed stock defective");
    } finally {
      setIsMarkingSealedDefective(false);
    }
  };

  // Lifetime metrics computation
  const metrics = useMemo(() => {
    const totalUnitsCount = units.length;
    const openUnitsCount = units.filter((u) => u.status === "open").length;
    const closedUnits = units
      .filter((u) => u.status === "closed")
      .sort((a, b) => {
        const aTime = a.closedAt ? new Date(a.closedAt).getTime() : 0;
        const bTime = b.closedAt ? new Date(b.closedAt).getTime() : 0;
        return bTime - aTime || b.unitNumber - a.unitNumber;
      });
    const last10ClosedUnits = closedUnits.slice(0, 10);
    const defectiveUnitsCount = units.filter((u) => u.status === "defective").length;

    const totalClientsTreated = units.reduce((acc, u) => acc + (u.customerCount || 0), 0);

    const avgClientsPerClosedUnit =
      last10ClosedUnits.length > 0
        ? Math.round(
            (last10ClosedUnits.reduce((acc, u) => acc + (u.customerCount || 0), 0) /
              last10ClosedUnits.length) *
              10,
          ) / 10
        : 0;

    const retailPrice = product.price || 0;
    const purchaseCost = product.purchaseCost || 0;
    const retailMarginPercent =
      retailPrice > 0 ? Math.round(((retailPrice - purchaseCost) / retailPrice) * 100) : 0;

    return {
      totalUnitsCount,
      openUnitsCount,
      closedUnitsCount: closedUnits.length,
      last10ClosedUnits,
      defectiveUnitsCount,
      totalClientsTreated,
      avgClientsPerClosedUnit,
      retailMarginPercent,
    };
  }, [units, product]);

  // Filtered units list
  const filteredUnits = useMemo(() => {
    let result = units;
    if (statusFilter !== "all") {
      result = result.filter((u) => u.status === statusFilter);
    }
    if (search.trim()) {
      const q = search.toLowerCase().trim();
      result = result.filter(
        (u) =>
          `unit #${u.unitNumber}`.toLowerCase().includes(q) ||
          (u.notes && u.notes.toLowerCase().includes(q))
      );
    }
    return result;
  }, [units, statusFilter, search]);

  const sealedStock = typeof product.stock === "number" ? product.stock : (product.sell || 0);

  return (
    <div className="space-y-6 pb-12 animate-in fade-in-50 duration-200">
      {/* Top Navigation & Action Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-galla-line pb-4">
        <div className="flex items-start sm:items-center gap-3 min-w-0 flex-1">
          <button
            type="button"
            onClick={onBack}
            className="h-9 w-9 rounded-[6px] bg-galla-surface border border-galla-line hover:bg-galla-paper flex items-center justify-center text-galla-ink shadow-2xs transition-all cursor-pointer shrink-0"
            title="Back to Inventory"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-[20px] sm:text-[22px] font-bold tracking-[-0.01em] text-galla-ink">
                {product.name}
              </h1>
              {product.category && (
                <span className="text-[11.5px] font-medium px-2 py-0.5 rounded-[4px] bg-galla-paper text-galla-ink-soft border border-galla-line/80 whitespace-nowrap">
                  {product.category}
                </span>
              )}
              {product.hsnCode && (
                <span className="text-[11.5px] font-mono px-2 py-0.5 rounded-[4px] bg-galla-teal-soft/70 text-galla-teal border border-galla-teal/20 whitespace-nowrap">
                  HSN: {product.hsnCode}
                </span>
              )}
              {product.isActive === false && (
                <span className="text-[11px] font-medium px-2 py-0.5 rounded-[4px] bg-rose-50 text-rose-800 border border-rose-200 whitespace-nowrap">
                  Inactive
                </span>
              )}
            </div>
            {product.description ? (
              <p className="font-sans text-[12.5px] text-galla-ink-soft mt-0.5 max-w-2xl">
                {product.description}
              </p>
            ) : (
              <p className="font-sans text-[12px] text-galla-ink-soft mt-0.5">
                Unit-level salon usage history, margin economics &amp; stock diagnostics
              </p>
            )}
          </div>
        </div>

        {/* Header Action Buttons */}
        <div className="flex items-center gap-2 flex-wrap lg:flex-nowrap shrink-0">
          <button
            type="button"
            onClick={() => onOpenEditProduct?.(product)}
            className="px-2.5 sm:px-3 py-1.5 text-[12px] sm:text-[12.5px] font-medium text-galla-ink bg-galla-surface hover:bg-galla-paper border border-galla-line rounded-[6px] transition-colors inline-flex items-center gap-1.5 cursor-pointer shadow-2xs whitespace-nowrap shrink-0"
          >
            <Pencil className="h-3.5 w-3.5 text-galla-ink-soft shrink-0" />
            <span>Edit Product</span>
          </button>

          {sealedStock > 0 && (
            <button
              type="button"
              disabled={isOpeningUnit}
              onClick={handleOpenUnit}
              className="px-2.5 sm:px-3 py-1.5 text-[12px] sm:text-[12.5px] font-medium text-white bg-galla-teal hover:bg-galla-teal/90 rounded-[6px] transition-colors inline-flex items-center gap-1.5 cursor-pointer shadow-2xs disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {isOpeningUnit ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
              ) : (
                <Plus className="h-3.5 w-3.5 shrink-0" />
              )}
              <span>Open New Unit</span>
            </button>
          )}

          {sealedStock > 0 && (
            <button
              type="button"
              onClick={() => setIsSealedDefectiveModalOpen(true)}
              className="px-2.5 sm:px-3 py-1.5 text-[12px] sm:text-[12.5px] font-medium text-amber-900 bg-amber-50 hover:bg-amber-100/80 border border-amber-300 rounded-[6px] transition-colors inline-flex items-center gap-1.5 cursor-pointer shadow-2xs whitespace-nowrap shrink-0"
              title="Move sealed pieces into defective inventory"
            >
              <AlertTriangle className="h-3.5 w-3.5 text-amber-700 shrink-0" />
              <span>Mark Sealed Defective</span>
            </button>
          )}

          {product.defectiveStock > 0 && onOpenSettleReplacement && (
            <button
              type="button"
              onClick={() => onOpenSettleReplacement(product)}
              className="px-2.5 sm:px-3 py-1.5 text-[12px] sm:text-[12.5px] font-medium text-rose-900 bg-rose-50 hover:bg-rose-100/80 border border-rose-300 rounded-[6px] transition-colors inline-flex items-center gap-1.5 cursor-pointer shadow-2xs whitespace-nowrap shrink-0"
            >
              <ShieldAlert className="h-3.5 w-3.5 text-rose-700 shrink-0" />
              <span>Settle Claim ({product.defectiveStock})</span>
            </button>
          )}
        </div>
      </div>

      {actionError && (
        <div className="p-3 bg-rose-50 border border-rose-200 rounded-[6px] text-[12.5px] text-rose-900 flex items-center justify-between">
          <span>{actionError}</span>
          <button
            type="button"
            onClick={() => setActionError(null)}
            className="text-rose-700 hover:text-rose-900"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* 4 Core Inventory KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {/* Card 1: Sealed Stock */}
        <div className="bg-galla-surface border border-galla-line rounded-[8px] p-4 shadow-2xs">
          <div className="flex items-center justify-between text-galla-ink-soft">
            <span className="text-[12px] font-medium">Sealed Shelf Stock</span>
            <Store className="h-4 w-4 text-galla-teal" />
          </div>
          <div className="mt-2 flex items-baseline gap-1.5">
            <span className="text-[22px] font-bold text-galla-ink tabular-nums">
              {sealedStock}
            </span>
            <span className="text-[12px] text-galla-ink-soft">pcs</span>
          </div>
          <p className="font-sans text-[11px] text-galla-ink-soft mt-1">
            {sealedStock === 0 ? (
              <span className="text-rose-700 font-semibold">Out of Stock</span>
            ) : sealedStock <= (product.lowStockThreshold || 2) ? (
              <span className="text-amber-700 font-semibold">Low Stock Warning</span>
            ) : (
              <span className="text-emerald-700 font-medium">Available for sale / opening</span>
            )}
          </p>
        </div>

        {/* Card 2: Salon In-Use Units */}
        <div className="bg-galla-surface border border-galla-line rounded-[8px] p-4 shadow-2xs">
          <div className="flex items-center justify-between text-galla-ink-soft">
            <span className="text-[12px] font-medium">In-Use Salon Containers</span>
            <Sparkles className="h-4 w-4 text-purple-600" />
          </div>
          <div className="mt-2 flex items-baseline gap-1.5">
            <span className="text-[22px] font-bold text-purple-950 tabular-nums">
              {metrics.openUnitsCount}
            </span>
            <span className="text-[12px] text-galla-ink-soft">tubs active</span>
          </div>
          <p className="font-sans text-[11px] text-galla-ink-soft mt-1">
            {metrics.openUnitsCount > 0
              ? `${metrics.openUnitsCount} containers currently in service`
              : "No units opened right now"}
          </p>
        </div>

        {/* Card 3: Defective Stock */}
        <div className="bg-galla-surface border border-galla-line rounded-[8px] p-4 shadow-2xs">
          <div className="flex items-center justify-between text-galla-ink-soft">
            <span className="text-[12px] font-medium">Defective Stock</span>
            <AlertTriangle className="h-4 w-4 text-rose-600" />
          </div>
          <div className="mt-2 flex items-baseline gap-1.5">
            <span className="text-[22px] font-bold text-rose-950 tabular-nums">
              {product.defectiveStock || 0}
            </span>
            <span className="text-[12px] text-galla-ink-soft">pcs</span>
          </div>
          <p className="font-sans text-[11px] text-galla-ink-soft mt-1">
            {product.defectiveStock > 0 ? (
              <span className="text-rose-700 font-semibold">Pending dealer replacement/refund</span>
            ) : (
              <span className="text-emerald-700">Zero defective items</span>
            )}
          </p>
        </div>

        {/* Card 4: Pricing & Retail Margin */}
        <div className="bg-galla-surface border border-galla-line rounded-[8px] p-4 shadow-2xs">
          <div className="flex items-center justify-between text-galla-ink-soft">
            <span className="text-[12px] font-medium">Retail Price &amp; Margin</span>
            <TrendingUp className="h-4 w-4 text-emerald-600" />
          </div>
          <div className="mt-2 flex items-baseline gap-1.5">
            <span className="text-[22px] font-bold text-galla-ink tabular-nums">
              {formatRupee(product.price)}
            </span>
            <span className="text-[11.5px] font-semibold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200">
              +{metrics.retailMarginPercent}%
            </span>
          </div>
          <div className="font-sans text-[11px] text-galla-ink-soft mt-1 space-y-0.5">
            <div>
              Cost:{" "}
              <span className="tabular-nums font-medium text-galla-ink">
                {formatRupee(product.purchaseCost || 0)}
              </span>
            </div>
            <div>
              Stock Value:{" "}
              <span className="tabular-nums font-semibold text-galla-teal">
                {formatRupee(round2(sealedStock * (product.purchaseCost || 0)))}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Salon Usage & Last 10 Emptied Units Client History */}
      {units.length > 0 && (
        <div className="bg-gradient-to-br from-teal-50/60 to-emerald-50/40 border border-teal-200/80 rounded-[8px] p-4 sm:p-5 shadow-2xs">
          <div className="flex items-center gap-2 mb-3">
            <Users className="h-4 w-4 text-galla-teal shrink-0" />
            <h2 className="text-[13.5px] font-bold text-teal-950 uppercase tracking-wider">
              Salon Usage &amp; Client History
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
            <div>
              <div className="text-[11px] font-medium text-teal-900/70">Total Clients Served</div>
              <div className="text-[18px] font-bold text-teal-950 mt-0.5 tabular-nums flex items-center gap-1.5">
                <Users className="h-4 w-4 text-teal-700" />
                <span>{metrics.totalClientsTreated}</span>
              </div>
              <div className="text-[11px] text-teal-900/60 mt-0.5">
                across {metrics.totalUnitsCount} containers
              </div>
            </div>

            <div>
              <div className="text-[11px] font-medium text-teal-900/70">Avg Clients Per Tub</div>
              <div className="text-[18px] font-bold text-teal-950 mt-0.5 tabular-nums">
                {metrics.last10ClosedUnits.length > 0 ? `~${metrics.avgClientsPerClosedUnit}` : "--"}
              </div>
              <div className="text-[11px] text-teal-900/60 mt-0.5">
                {metrics.last10ClosedUnits.length > 0
                  ? `based on last ${metrics.last10ClosedUnits.length} emptied ${metrics.last10ClosedUnits.length === 1 ? "tub" : "tubs"}`
                  : "based on emptied tubs"}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Units Ledger Card */}
      <div className="bg-galla-surface border border-galla-line rounded-[8px] shadow-2xs overflow-hidden">
        {/* Table Controls */}
        <div className="p-4 border-b border-galla-line flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-galla-paper/20">
          <div>
            <h3 className="text-[14px] font-bold text-galla-ink">
              Containers &amp; Units Ledger ({units.length})
            </h3>
            <p className="text-[11.5px] text-galla-ink-soft">
              Individual containers opened, usage lifecycle and client treatment attribution
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {/* Status Filter */}
            <div className="flex items-center gap-1 bg-galla-surface border border-galla-line rounded-[6px] p-0.5 shadow-2xs">
              {(
                [
                  { id: "all", label: "All" },
                  { id: "open", label: "In-Use" },
                  { id: "closed", label: "Finished" },
                  { id: "defective", label: "Defective" },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`px-2.5 py-1 text-[11.5px] font-medium rounded-[4px] transition-colors cursor-pointer ${
                    statusFilter === tab.id
                      ? "bg-galla-teal text-white shadow-xs"
                      : "text-galla-ink-soft hover:text-galla-ink hover:bg-galla-paper"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* Search */}
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-galla-ink-soft absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Search unit #..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-8 pr-3 py-1 bg-galla-surface border border-galla-line rounded-[6px] text-[12px] text-galla-ink placeholder:text-galla-ink-soft/60 focus:outline-none focus:ring-1 focus:ring-galla-teal"
              />
            </div>
          </div>
        </div>

        {/* Units Table */}
        {isLoadingUnits ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-galla-line bg-galla-paper/40 text-[11px] font-semibold text-galla-ink-soft uppercase tracking-wider">
                  <th className="py-2.5 px-4">Unit #</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4">Opened Date</th>
                  <th className="py-2.5 px-4">Closed Date</th>
                  <th className="py-2.5 px-4 text-center">Clients Treated</th>
                  <th className="py-2.5 px-4 text-right">Purchase Cost</th>
                  <th className="py-2.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-galla-line/60">
                <TableRowSkeleton rows={4} cols={7} />
              </tbody>
            </table>
          </div>
        ) : filteredUnits.length === 0 ? (
          <div className="p-12 text-center text-galla-ink-soft space-y-2">
            <Package className="h-8 w-8 mx-auto text-galla-line" />
            <p className="text-[13px] font-medium text-galla-ink">No units found</p>
            <p className="text-[12px] text-galla-ink-soft max-w-sm mx-auto">
              {units.length === 0
                ? "No containers have been opened yet for this product. Use '+ Open New Unit' when starting a new salon container for treatments."
                : "No units match your current filter."}
            </p>
            {units.length === 0 && sealedStock > 0 && (
              <button
                type="button"
                onClick={handleOpenUnit}
                className="mt-3 px-3 py-1.5 text-[12px] font-medium text-white bg-galla-teal hover:bg-galla-teal/90 rounded-[6px] inline-flex items-center gap-1.5 cursor-pointer shadow-2xs"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Open Unit #1 Now</span>
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-galla-line bg-galla-paper/40 text-[11px] font-semibold text-galla-ink-soft uppercase tracking-wider">
                  <th className="py-2.5 px-4">Unit #</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4">Opened Date</th>
                  <th className="py-2.5 px-4">Closed Date</th>
                  <th className="py-2.5 px-4 text-center">Clients Treated</th>
                  <th className="py-2.5 px-4 text-right">Purchase Cost</th>
                  <th className="py-2.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-galla-line/60 text-[12.5px] text-galla-ink font-sans">
                {filteredUnits.map((u) => {
                  const cost = u.purchaseCost || product.purchaseCost || 0;

                  return (
                    <tr
                      key={u.id}
                      className="hover:bg-galla-paper/30 transition-colors"
                    >
                      {/* Unit Number */}
                      <td className="py-3 px-4 font-bold text-galla-ink">
                        Unit #{u.unitNumber}
                        {u.notes && (
                          <div className="text-[11px] font-normal text-galla-ink-soft truncate max-w-[180px]">
                            {u.notes}
                          </div>
                        )}
                      </td>

                      {/* Status */}
                      <td className="py-3 px-4">
                        {u.status === "open" ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[4px] text-[11px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200">
                            <span className="h-1.5 w-1.5 rounded-full bg-emerald-600 animate-pulse" />
                            In-Use (Open)
                          </span>
                        ) : u.status === "defective" ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[4px] text-[11px] font-medium bg-rose-50 text-rose-800 border border-rose-200">
                            <AlertTriangle className="h-3 w-3 text-rose-600" />
                            Defective
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[4px] text-[11px] font-medium bg-slate-100 text-slate-800 border border-slate-300">
                            <Check className="h-3 w-3 text-slate-600" />
                            Emptied
                          </span>
                        )}
                      </td>

                      {/* Opened Date */}
                      <td className="py-3 px-4 text-galla-ink-soft text-[12px]">
                        {u.openedAt ? new Date(u.openedAt).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "-"}
                      </td>

                      {/* Closed Date */}
                      <td className="py-3 px-4 text-galla-ink-soft text-[12px]">
                        {u.closedAt
                          ? new Date(u.closedAt).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })
                          : <span className="text-emerald-700 font-medium">Currently active</span>}
                      </td>

                      {/* Clients Treated */}
                      <td className="py-3 px-4 text-center font-semibold text-galla-ink tabular-nums">
                        {u.customerCount || 0} clients
                      </td>

                      {/* Purchase Cost */}
                      <td className="py-3 px-4 text-right text-galla-ink-soft tabular-nums">
                        {formatRupee(cost)}
                      </td>

                      {/* Quick Actions */}
                      <td className="py-3 px-4 text-right">
                        {u.status === "open" ? (
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setUnitToMarkEmpty(u)}
                              className="px-2 py-1 text-[11px] font-medium text-purple-900 bg-purple-50 hover:bg-purple-100/80 border border-purple-200 rounded-[4px] transition-colors cursor-pointer"
                              title="Mark container finished / empty"
                            >
                              Mark Empty
                            </button>
                            <button
                              type="button"
                              onClick={() => setUnitToMarkDefective(u)}
                              className="px-2 py-1 text-[11px] font-medium text-rose-900 bg-rose-50 hover:bg-rose-100/80 border border-rose-200 rounded-[4px] transition-colors cursor-pointer"
                              title="Mark broken or contaminated unit defective"
                            >
                              Defective
                            </button>
                          </div>
                        ) : (
                          <span className="text-[11px] text-galla-ink-soft italic">Completed</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal: Mark Container Empty Confirmation */}
      <ConfirmModal
        isOpen={Boolean(unitToMarkEmpty)}
        title="Mark Container Empty?"
        description={
          unitToMarkEmpty ? (
            <>
              Confirm that{" "}
              <strong>
                {product.name} (Unit #{unitToMarkEmpty.unitNumber})
              </strong>{" "}
              has been fully emptied. It will be recorded into usage history with{" "}
              {unitToMarkEmpty.customerCount || 0} clients served.
            </>
          ) : null
        }
        confirmLabel="Confirm Finished"
        isLoading={isMarkingEmpty}
        zIndex="z-[60]"
        onConfirm={handleConfirmMarkEmpty}
        onClose={() => {
          if (!isMarkingEmpty) setUnitToMarkEmpty(null);
        }}
      />

      {/* Modal: Mark In-Use Unit Defective Confirmation */}
      {unitToMarkDefective && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/50 backdrop-blur-[2px] animate-in fade-in duration-100">
          <div className="w-full max-w-[400px] max-h-[90dvh] overflow-y-auto bg-galla-surface border border-galla-line rounded-[6px] p-5 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-full bg-red-50 text-red-600 border border-red-200 shrink-0">
                  <AlertTriangle className="h-4 w-4" />
                </div>
                <h3 className="font-bold text-[15px] text-galla-ink">Mark Unit Defective?</h3>
              </div>
              <button
                type="button"
                disabled={isMarkingUnitDefective}
                onClick={() => {
                  setUnitToMarkDefective(null);
                  setUnitDefectiveReason("");
                }}
                className="h-9 w-9 rounded-[6px] bg-galla-surface border border-galla-line hover:bg-galla-paper flex items-center justify-center text-galla-ink shadow-2xs transition-all cursor-pointer shrink-0 disabled:opacity-40"
                title="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-[13px] text-galla-ink-soft leading-relaxed">
              This will remove <strong>Unit #{unitToMarkDefective.unitNumber}</strong> from operational salon use and increment your <strong>Defective Pieces</strong> by 1 to claim replacement/refund from supplier.
            </p>
            <div>
              <label className="block text-[11.5px] font-medium text-galla-ink mb-1">
                Reason / Defect details (Optional)
              </label>
              <input
                type="text"
                placeholder="e.g. Broken pump dispenser, leaked, bad smell"
                value={unitDefectiveReason}
                onChange={(e) => setUnitDefectiveReason(e.target.value)}
                className="w-full px-3 py-1.5 bg-galla-surface border border-galla-line rounded-[5px] text-[12.5px] text-galla-ink placeholder:text-galla-ink-soft/60 focus:outline-none focus:ring-1 focus:ring-galla-teal"
              />
            </div>
            <div className="flex justify-end gap-2.5 pt-3 border-t border-galla-line">
              <button
                type="button"
                disabled={isMarkingUnitDefective}
                onClick={() => {
                  setUnitToMarkDefective(null);
                  setUnitDefectiveReason("");
                }}
                className="px-3.5 py-2 text-[13px] font-medium text-galla-ink hover:bg-galla-paper border border-galla-line rounded-[5px] transition-colors cursor-pointer disabled:opacity-40"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isMarkingUnitDefective}
                onClick={handleConfirmUnitDefective}
                className="px-4 py-2 text-[13px] font-medium text-white bg-red-600 hover:bg-red-700 rounded-[5px] transition-colors flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {isMarkingUnitDefective && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>Mark Defective</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Mark Sealed Stock Defective */}
      {isSealedDefectiveModalOpen && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/50 backdrop-blur-[2px] animate-in fade-in duration-100">
          <div className="w-full max-w-[400px] max-h-[90dvh] overflow-y-auto bg-galla-surface border border-galla-line rounded-[6px] p-5 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-full bg-red-50 text-red-600 border border-red-200 shrink-0">
                  <AlertTriangle className="h-4 w-4" />
                </div>
                <h3 className="font-bold text-[15px] text-galla-ink">Mark Sealed Stock Defective</h3>
              </div>
              <button
                type="button"
                disabled={isMarkingSealedDefective}
                onClick={() => {
                  setIsSealedDefectiveModalOpen(false);
                  setSealedDefectiveQty("1");
                  setSealedDefectiveReason("");
                }}
                className="h-9 w-9 rounded-[6px] bg-galla-surface border border-galla-line hover:bg-galla-paper flex items-center justify-center text-galla-ink shadow-2xs transition-all cursor-pointer shrink-0 disabled:opacity-40"
                title="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-[13px] text-galla-ink-soft leading-relaxed">
              Move unopened damaged or expired units from sealed stock into defective inventory for supplier claim.
            </p>
            <div className="space-y-3">
              <div>
                <label className="block text-[11.5px] font-medium text-galla-ink mb-1">
                  Quantity to Mark Defective (Max: {sealedStock} pcs)
                </label>
                <input
                  type="number"
                  min="1"
                  max={sealedStock}
                  value={sealedDefectiveQty}
                  onChange={(e) => setSealedDefectiveQty(e.target.value)}
                  className="w-full px-3 py-1.5 bg-galla-surface border border-galla-line rounded-[5px] text-[13px] font-semibold text-galla-ink tabular-nums focus:outline-none focus:ring-1 focus:ring-galla-teal"
                />
              </div>
              <div>
                <label className="block text-[11.5px] font-medium text-galla-ink mb-1">
                  Reason (Optional)
                </label>
                <input
                  type="text"
                  placeholder="e.g. Expired batch, bottle seal broken in carton"
                  value={sealedDefectiveReason}
                  onChange={(e) => setSealedDefectiveReason(e.target.value)}
                  className="w-full px-3 py-1.5 bg-galla-surface border border-galla-line rounded-[5px] text-[12.5px] text-galla-ink placeholder:text-galla-ink-soft/60 focus:outline-none focus:ring-1 focus:ring-galla-teal"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2.5 pt-3 border-t border-galla-line">
              <button
                type="button"
                disabled={isMarkingSealedDefective}
                onClick={() => {
                  setIsSealedDefectiveModalOpen(false);
                  setSealedDefectiveQty("1");
                  setSealedDefectiveReason("");
                }}
                className="px-3.5 py-2 text-[13px] font-medium text-galla-ink hover:bg-galla-paper border border-galla-line rounded-[5px] transition-colors cursor-pointer disabled:opacity-40"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isMarkingSealedDefective || parseInt(sealedDefectiveQty, 10) <= 0 || parseInt(sealedDefectiveQty, 10) > sealedStock}
                onClick={handleConfirmSealedDefective}
                className="px-4 py-2 text-[13px] font-medium text-white bg-red-600 hover:bg-red-700 rounded-[5px] transition-colors flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {isMarkingSealedDefective && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>Move to Defective</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
