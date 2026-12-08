"use client";

import React, { useState, useEffect, useMemo } from "react";
import {
  ArrowLeft,
  Phone,
  Building2,
  Wallet,
  AlertCircle,
  CheckCircle2,
  MessageSquare,
  Package,
  Search,
  Receipt,
  TrendingUp,
  CreditCard,
  Pencil,
  Calendar,
  Clock,
} from "lucide-react";
import { DashboardSupplier, DashboardPurchaseOrder } from "@/types/dashboard";
import {
  getPurchaseOrdersAction,
  getSuppliersAction,
} from "@/app/dashboard/actions";
import {
  formatRupee,
  formatBookingDate,
  formatAppointmentTime,
  formatOrderTime,
  getBookingUrgency,
  getSupplierWhatsAppReminderUrl,
  getWhatsAppUrl,
  getBillStatus,
  getBillLastUpdatedTime,
  formatDisplayNumber,
  formatNoteDisplay,
  extractGstStateCode,
  getGstStateInfo,
} from "@/lib/utils";
import { PurchaseBillDetailsModal } from "@/components/dashboard/modals/purchase-bill-details-modal";
import { ReschedulePurchaseOrderModal } from "@/components/dashboard/modals/reschedule-purchase-order-modal";
import { SettlePurchaseBillModal } from "@/components/dashboard/modals/settle-purchase-bill-modal";
import { StatusPill } from "@/components/dashboard/status-pill";
import { ListRowSkeleton } from "@/components/ui/skeleton";
import { useUiLayer } from "@/lib/ui/layer-stack";


interface SupplierDetailsViewProps {
  supplier: DashboardSupplier;
  initialBills?: DashboardPurchaseOrder[];
  onBack: () => void;
  onOpenEditSupplier?: (supplier: DashboardSupplier) => void;
  onOpenCompleteAdvance?: (po: DashboardPurchaseOrder) => void;
  onSupplierUpdated?: (updatedSupplier: DashboardSupplier) => void;
  salonName?: string;
}

export function SupplierDetailsView({
  supplier,
  initialBills,
  onBack,
  onOpenEditSupplier,
  onOpenCompleteAdvance,
  onSupplierUpdated,
  salonName,
}: SupplierDetailsViewProps) {
  const [bills, setBills] = useState<DashboardPurchaseOrder[]>(initialBills || []);
  const [isLoading, setIsLoading] = useState(!initialBills || initialBills.length === 0);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "settled" | "pending">("all");

  // Selected bill for detailed modal
  const [selectedBill, setSelectedBill] = useState<DashboardPurchaseOrder | null>(null);

  // Pay Now dialog state
  const [selectedPOForPayment, setSelectedPOForPayment] = useState<DashboardPurchaseOrder | null>(null);

  // Reschedule modal state
  const [reschedulingState, setReschedulingState] = useState<{
    po: DashboardPurchaseOrder;
    mode: "delivery" | "due_date";
  } | null>(null);

  useUiLayer(true, onBack);
  useEffect(() => {
    if (typeof window !== "undefined") window.scrollTo({ top: 0 });
  }, [supplier.id]);

  const handleOpenReschedule = (po: DashboardPurchaseOrder, mode: "delivery" | "due_date") => {
    setReschedulingState({ po, mode });
  };

  const handleRescheduleSuccess = (updatedPO: DashboardPurchaseOrder) => {
    const enrichedPO = {
      ...updatedPO,
      lastUpdatedTime: "Today, Just now",
      updatedAt: new Date().toISOString(),
    };
    setBills((prev) =>
      prev.map((b) => (b.id === enrichedPO.id ? enrichedPO : b))
    );
    if (selectedBill?.id === enrichedPO.id) {
      setSelectedBill(enrichedPO);
    }
  };

  // Fetch supplier purchase bills
  useEffect(() => {
    let ignore = false;
    setIsLoading(true);

    getPurchaseOrdersAction({ supplierId: supplier.id })
      .then((res) => {
        if (!ignore) {
          if (res.success && res.purchaseOrders) {
            setBills(res.purchaseOrders);
          }
          setIsLoading(false);
        }
      })
      .catch(() => {
        if (!ignore) setIsLoading(false);
      });

    getSuppliersAction()
      .then((sRes) => {
        if (!ignore && sRes.success && sRes.suppliers) {
          const fresh = sRes.suppliers.find((s) => s.id === supplier.id);
          if (fresh && onSupplierUpdated) {
            onSupplierUpdated(fresh);
          }
        }
      })
      .catch(() => {});

    return () => {
      ignore = true;
    };
  }, [supplier.id, supplier.phone, supplier.name]);

  // Sync changes when parent purchaseOrders updates (e.g. completing an advance PO in StockInModal)
  useEffect(() => {
    if (!initialBills) return;
    setBills((prev) => {
      const initialMap = new Map(initialBills.map((b) => [b.id, b]));
      let changed = false;
      const merged = prev.map((b) => {
        const fresh = initialMap.get(b.id);
        if (
          fresh &&
          fresh !== b &&
          (fresh.updatedAt !== b.updatedAt ||
            fresh.stockAllocated !== b.stockAllocated ||
            fresh.totalAmount !== b.totalAmount ||
            fresh.amountPaid !== b.amountPaid ||
            fresh.amountPending !== b.amountPending)
        ) {
          changed = true;
          return fresh;
        }
        return b;
      });
      const prevIds = new Set(prev.map((b) => b.id));
      const added = initialBills.filter((b) => !prevIds.has(b.id));
      if (added.length > 0) {
        return [...added, ...merged];
      }
      return changed ? merged : prev;
    });
  }, [initialBills]);

  // Keep bills synchronized whenever supplier contact info (phone, name, company) updates
  useEffect(() => {
    if (!supplier) return;
    setBills((prev) =>
      prev.map((b) => ({
        ...b,
        supplierName: supplier.name || b.supplierName,
        supplierPhone: supplier.phone || b.supplierPhone,
        supplierCompany: supplier.companyName !== undefined ? supplier.companyName : b.supplierCompany,
      }))
    );
  }, [supplier]);

  // Financial & Bill Metrics
  const metrics = useMemo(() => {
    const totalBills = bills.length;
    const totalPurchasesFromBills = bills.reduce((sum, b) => sum + (b.totalAmount || 0), 0);
    const totalPaidFromBills = bills.reduce((sum, b) => sum + (b.amountPaid || 0), 0);
    const totalPendingFromBills = bills.reduce((sum, b) => sum + (b.amountPending || 0), 0);
    const pendingCount = bills.filter((b) => b.paymentStatus !== "paid").length;

    const totalPurchases = supplier.totalPurchases || 0;
    const totalPaid = supplier.totalPaid || 0;
    const totalPending = Math.max(0, supplier.totalPending || 0);
    const totalCredit = Math.max(0, supplier.totalCredit ?? (supplier.totalPending < 0 ? Math.abs(supplier.totalPending) : 0));
    const netBalance = totalPending - totalCredit;

    const avgTicket = totalBills > 0 ? Math.round(totalPurchases / totalBills) : totalPurchases;

    return {
      totalBills,
      totalPurchases,
      totalPaid,
      totalPending,
      totalCredit,
      netBalance,
      avgTicket,
      pendingCount,
    };
  }, [bills, supplier]);

  // Supply Analysis: "What We Buy From Them" (Retail vs Salon Use)
  const analysis = useMemo(() => {
    let retailSpend = 0;
    let salonSpend = 0;
    let retailQty = 0;
    let salonQty = 0;

    const productFrequency: Record<string, { name: string; count: number; spend: number }> = {};
    const paymentModeFrequency: Record<string, number> = {};

    bills.forEach((b) => {
      if (b.items && Array.isArray(b.items)) {
        b.items.forEach((it) => {
          const rQty = it.quantityForSell || 0;
          const uQty = it.quantityForUse || 0;
          const cost = it.purchaseCost || 0;

          retailSpend += cost * rQty;
          salonSpend += cost * uQty;
          retailQty += rQty;
          salonQty += uQty;

          if (it.productName) {
            const key = it.productName.toLowerCase();
            if (!productFrequency[key]) {
              productFrequency[key] = { name: it.productName, count: 0, spend: 0 };
            }
            productFrequency[key].count += rQty + uQty;
            productFrequency[key].spend += it.itemTotalCost || cost * (rQty + uQty);
          }
        });
      } else {
        // Fallback if items not breakdown
        retailSpend += b.totalAmount || 0;
      }

      if (b.paymentMode && b.paymentMode !== "credit") {
        paymentModeFrequency[b.paymentMode] = (paymentModeFrequency[b.paymentMode] || 0) + 1;
      }
    });

    const totalCalculated = retailSpend + salonSpend;
    const retailPct = totalCalculated > 0 ? Math.round((retailSpend / totalCalculated) * 100) : 100;
    const salonPct = totalCalculated > 0 ? 100 - retailPct : 0;

    const topItems = Object.values(productFrequency)
      .sort((a, b) => b.count - a.count)
      .slice(0, 4);

    const preferredPaymentMode = Object.entries(paymentModeFrequency).sort(
      (a, b) => b[1] - a[1]
    )[0]?.[0];

    return {
      retailSpend,
      salonSpend,
      retailQty,
      salonQty,
      retailPct,
      salonPct,
      topItems,
      preferredPaymentMode,
    };
  }, [bills]);

  // Filtered Bills
  const filteredBills = useMemo(() => {
    return bills.filter((b) => {
      // Status filter
      if (statusFilter === "settled" && b.paymentStatus !== "paid") return false;
      if (statusFilter === "pending" && b.paymentStatus === "paid") return false;

      // Search filter
      const q = search.trim().toLowerCase();
      const poMatch =
        b.purchaseOrderNumber.toLowerCase().includes(q) ||
        formatDisplayNumber(b.purchaseOrderNumber).toLowerCase().includes(q);
      const invMatch = b.dealerInvoiceNumber && b.dealerInvoiceNumber.toLowerCase().includes(q);
      const notesMatch = b.notes && b.notes.toLowerCase().includes(q);
      const itemMatch = b.items?.some((it) => it.productName.toLowerCase().includes(q));

      return poMatch || invMatch || notesMatch || itemMatch;
    }).sort((a, b) => {
      const dateA = new Date(a.updatedAt || a.createdAt).getTime();
      const dateB = new Date(b.updatedAt || b.createdAt).getTime();
      return dateB - dateA;
    });
  }, [bills, statusFilter, search]);

  // Direct WhatsApp Link (Blank Chat)
  const directWaUrl = useMemo(() => {
    return getWhatsAppUrl(supplier.phone);
  }, [supplier.phone]);

  const handleOpenPayNow = (bill: DashboardPurchaseOrder) => {
    if (getBillStatus(bill).statusKey === "advance" && onOpenCompleteAdvance) {
      onOpenCompleteAdvance(bill);
      return;
    }
    setSelectedPOForPayment(bill);
  };

  const handlePaymentSuccess = (
    updatedPO: DashboardPurchaseOrder,
    updatedSupplier?: DashboardSupplier
  ) => {
    setBills((prev) =>
      prev.map((po) => (po.id === updatedPO.id ? updatedPO : po))
    );
    if (selectedBill && selectedBill.id === updatedPO.id) {
      setSelectedBill(updatedPO);
    }
    if (onSupplierUpdated) {
      if (updatedSupplier) {
        onSupplierUpdated(updatedSupplier);
      } else {
        const prevBillPending = selectedPOForPayment?.amountPending || 0;
        const newBillPending = updatedPO.amountPending || 0;
        const paidDiff = Math.max(0, prevBillPending - newBillPending);
        const newTotalPending = Math.max(0, (supplier.totalPending || 0) - paidDiff);
        onSupplierUpdated({
          ...supplier,
          totalPending: newTotalPending,
        });
      }
    }
    setSelectedPOForPayment(null);
  };

  return (
    <div className="space-y-6 w-full animate-in fade-in duration-200">
      {/* Top Bar: Back & Profile Header (Exact Layout as Customer Details View) */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-galla-line">
        <div className="flex items-center gap-3.5">
          <button
            type="button"
            onClick={onBack}
            className="h-9 w-9 rounded-[6px] bg-galla-surface border border-galla-line hover:bg-galla-paper flex items-center justify-center text-galla-ink shadow-2xs transition-all cursor-pointer shrink-0"
            title="Back to Suppliers"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-[24px] font-bold tracking-[-0.01em] text-galla-ink">
                {supplier.name}
              </h2>
              {supplier.phone && (
                <span className="text-[13px] tabular-nums font-normal px-2 py-0.5 rounded-[4px] bg-galla-paper border border-galla-line text-galla-ink-soft">
                  {supplier.phone}
                </span>
              )}
              {supplier.companyName && (
                <span className="inline-flex items-center gap-1 text-[11.5px] font-sans px-2 py-0.5 rounded-[4px] bg-galla-paper border border-galla-line text-galla-ink-soft">
                  <Building2 className="h-3 w-3" />
                  <span>{supplier.companyName}</span>
                </span>
              )}
              {metrics.totalPending > 0 && (
                <span className="inline-flex items-center gap-1 text-[11px] font-sans px-1.5 py-0.2 rounded bg-rose-50 text-rose-700 border border-rose-200 font-medium">
                  <AlertCircle className="h-3 w-3" />
                  <span>Due: {formatRupee(metrics.totalPending)}</span>
                </span>
              )}
              {metrics.totalCredit > 0 && (
                <span className="inline-flex items-center gap-1 text-[11px] font-sans px-1.5 py-0.2 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 font-medium">
                  <CheckCircle2 className="h-3 w-3" />
                  <span>Credit: {formatRupee(metrics.totalCredit)}</span>
                </span>
              )}
            </div>
            <p className="font-sans text-[12.5px] text-galla-ink-soft mt-0.5">
              Supplier profile &bull; Bills on record:{" "}
              <span className="text-galla-ink font-medium">{bills.length}</span>
              {supplier.gstin && (
                <>
                  {" "}
                  &bull; GSTIN:{" "}
                  <span className="tabular-nums font-mono text-galla-ink font-medium">
                    {supplier.gstin}
                  </span>
                  {(() => {
                    const st = getGstStateInfo(extractGstStateCode(supplier.gstin));
                    return st ? (
                      <span className="text-galla-teal font-medium"> ({st.name})</span>
                    ) : null;
                  })()}
                </>
              )}
              {supplier.address && (
                <>
                  {" "}
                  &bull; <span className="text-galla-ink-soft/90">{supplier.address}</span>
                </>
              )}
            </p>
          </div>
        </div>

        {/* Action Shortcuts (Call, WhatsApp, Edit - Exact Match with Customer Details View) */}
        <div className="flex items-center gap-2 self-start sm:self-auto shrink-0">
          {supplier.phone && (
            <a
              href={`tel:${supplier.phone.replace(/\s+/g, "")}`}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[5px] bg-galla-surface border border-galla-line hover:bg-galla-paper text-galla-ink font-sans text-[12.5px] font-medium shadow-2xs transition-all cursor-pointer"
              title={`Call ${supplier.name}`}
            >
              <Phone className="h-3.5 w-3.5 text-galla-teal" />
              <span>Call</span>
            </a>
          )}
          {directWaUrl && (
            <a
              href={directWaUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[5px] bg-emerald-50 border border-emerald-300 text-emerald-800 hover:bg-emerald-100 font-sans text-[12.5px] font-medium shadow-2xs transition-all cursor-pointer"
              title="Open WhatsApp chat"
            >
              <MessageSquare className="h-3.5 w-3.5 text-emerald-700" />
              <span>WhatsApp</span>
            </a>
          )}
          {onOpenEditSupplier && (
            <button
              type="button"
              onClick={() => onOpenEditSupplier(supplier)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[5px] bg-galla-surface border border-galla-line hover:bg-galla-paper text-galla-ink font-sans text-[12.5px] font-medium shadow-2xs transition-all cursor-pointer"
              title="Edit supplier details"
            >
              <Pencil className="h-3.5 w-3.5 text-galla-ink-soft" />
              <span>Edit</span>
            </button>
          )}
        </div>
      </div>

      {/* Supplier Notes & Terms Banner */}
      {supplier.notes && (
        <div className="p-3.5 rounded-[8px] bg-amber-50/70 border border-amber-200/80 text-amber-950 flex items-start gap-2.5 shadow-2xs">
          <MessageSquare className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
          <div className="min-w-0 flex-1">
            <span className="text-[12px] font-semibold text-amber-900 block">
              Supplier Notes &amp; Terms
            </span>
            <p className="text-[12.5px] text-amber-900/90 mt-0.5 whitespace-pre-wrap font-sans">
              {supplier.notes}
            </p>
          </div>
        </div>
      )}

      {/* KPI Cards Grid (3 Columns - Matching Customer Details View) */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
        {/* Total Purchases */}
        <div className="p-4 rounded-[8px] bg-galla-surface border border-galla-line shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-normal text-galla-ink-soft">
              Total Purchases
            </span>
            <div className="h-7 w-7 rounded-[5px] bg-galla-teal/10 border border-galla-teal/20 flex items-center justify-center text-galla-teal">
              <Wallet className="h-3.5 w-3.5" />
            </div>
          </div>
          <div className="text-[22px] font-bold text-galla-ink tabular-nums mt-2">
            {formatRupee(metrics.totalPurchases)}
          </div>
          <span className="text-[11.5px] text-galla-ink-soft mt-1 block">
            Avg: <span className="font-semibold text-galla-ink">{formatRupee(metrics.avgTicket)}</span> / bill
          </span>
        </div>

        {/* Total Settled */}
        <div className="p-4 rounded-[8px] bg-galla-surface border border-galla-line shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-normal text-galla-ink-soft">
              Total Settled
            </span>
            <div className="h-7 w-7 rounded-[5px] bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-700">
              <CheckCircle2 className="h-3.5 w-3.5" />
            </div>
          </div>
          <div className="text-[22px] font-bold text-emerald-700 tabular-nums mt-2">
            {formatRupee(metrics.totalPaid)}
          </div>
          <span className="text-[11px] font-medium mt-1 inline-flex items-center gap-1 px-1.5 py-0.2 rounded border bg-emerald-50 text-emerald-800 border-emerald-200">
            Settled to Date
          </span>
        </div>

        {/* Outstanding Dues */}
        {/* Outstanding Dues / Credit Balance */}
        <div className="p-4 rounded-[8px] bg-galla-surface border border-galla-line shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-normal text-galla-ink-soft">
              {metrics.netBalance < 0
                ? "Net Dealer Credit"
                : metrics.netBalance > 0
                ? "Net Dealer Dues"
                : "Dealer Balance"}
            </span>
            <div
              className={`h-7 w-7 rounded-[5px] flex items-center justify-center border ${metrics.netBalance > 0
                  ? "bg-rose-50 border-rose-200 text-rose-700"
                  : metrics.netBalance < 0
                  ? "bg-emerald-50 border-emerald-200 text-emerald-700"
                  : "bg-galla-paper border-galla-line text-galla-ink-soft"
                }`}
            >
              {metrics.netBalance > 0 ? (
                <AlertCircle className="h-3.5 w-3.5" />
              ) : (
                <CheckCircle2 className="h-3.5 w-3.5" />
              )}
            </div>
          </div>
          <div
            className={`text-[22px] font-bold tabular-nums mt-2 ${metrics.netBalance > 0
                ? "text-rose-700"
                : metrics.netBalance < 0
                ? "text-emerald-700"
                : "text-galla-ink"
              }`}
          >
            {formatRupee(Math.abs(metrics.netBalance))}
          </div>
          <span className="text-[11.5px] text-galla-ink-soft mt-1 block">
            {metrics.totalPending > 0 && metrics.totalCredit > 0
              ? `Dues: ${formatRupee(metrics.totalPending)} • Credit: ${formatRupee(metrics.totalCredit)}`
              : metrics.totalPending > 0
              ? `${metrics.pendingCount} unpaid / partial bill(s)`
              : metrics.totalCredit > 0
              ? "Credit balance (Owed to you)"
              : "Fully settled (₹0 balance)"}
          </span>
        </div>
      </div>

      {/* Supplier Supply Analysis: "What We Buy From Them" (Mirroring Customer Analysis) */}
      <div className="p-5 rounded-[8px] bg-galla-surface border border-galla-line shadow-2xs">
        <div className="flex items-center justify-between pb-3 border-b border-galla-line">
          <div>
            <h3 className="font-bold text-[15px] text-galla-ink flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-galla-teal" />
              <span>Supply Preference Analysis &bull; What We Buy From Them</span>
            </h3>
            <p className="font-sans text-[12.5px] text-galla-ink-soft mt-0.5">
              Breakdown of retail resale merchandise versus in-salon consumable supplies ordered over lifetime bills
            </p>
          </div>
          {analysis.preferredPaymentMode && (
            <div className="hidden sm:flex items-center gap-1.5 text-[12px] font-sans text-galla-ink-soft bg-galla-paper/60 px-2.5 py-1 rounded-[4px] border border-galla-line">
              <CreditCard className="h-3.5 w-3.5 text-galla-ink-soft" />
              <span>
                Preferred:{" "}
                <strong className="text-galla-ink capitalize">
                  {analysis.preferredPaymentMode}
                </strong>
              </span>
            </div>
          )}
        </div>

        {/* Visual Preference Meter */}
        <div className="mt-4 space-y-2">
          <div className="flex items-center justify-between text-[12px] font-sans font-medium text-galla-ink">
            <span className="flex items-center gap-1.5 text-blue-800">
              <span className="h-2 w-2 rounded-full bg-blue-600 inline-block" />
              Retail Stock ({analysis.retailPct}%) &bull; {formatRupee(analysis.retailSpend)}
            </span>
            <span className="flex items-center gap-1.5 text-purple-800">
              <span className="h-2 w-2 rounded-full bg-purple-600 inline-block" />
              Salon Consumables ({analysis.salonPct}%) &bull; {formatRupee(analysis.salonSpend)}
            </span>
          </div>

          {/* Meter Bar */}
          <div className="h-2.5 w-full bg-galla-paper rounded-full overflow-hidden flex border border-galla-line/60">
            <div
              style={{ width: `${analysis.retailPct}%` }}
              className="bg-blue-600 h-full transition-all duration-500"
              title={`Retail: ${analysis.retailPct}%`}
            />
            <div
              style={{ width: `${analysis.salonPct}%` }}
              className="bg-purple-600 h-full transition-all duration-500"
              title={`Salon Use: ${analysis.salonPct}%`}
            />
          </div>
        </div>

        {/* Top Items Supplied */}
        {analysis.topItems.length > 0 && (
          <div className="mt-4 pt-3 border-t border-galla-line/60 flex flex-wrap items-center gap-2">
            <span className="text-[12px] font-medium text-galla-ink-soft mr-1">
              Top Products Supplied:
            </span>
            {analysis.topItems.map((item, idx) => (
              <span
                key={idx}
                className="inline-flex items-center gap-1.5 text-[12px] font-sans px-2.5 py-1 rounded-[4px] bg-galla-paper border border-galla-line text-galla-ink"
              >
                <Package className="h-3 w-3 text-blue-600" />
                <span>{item.name}</span>
                <span className="font-bold text-galla-teal">({item.count}x)</span>
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Purchase Bills List Section: "All Purchase Bills Till Date" (Mirroring All Orders Till Date) */}
      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="font-bold text-[15px] text-galla-ink flex items-center gap-2">
              <Receipt className="h-4 w-4 text-galla-teal" />
              <span>All Purchase Bills Till Date ({filteredBills.length})</span>
            </h3>
            <p className="font-sans text-[12px] text-galla-ink-soft mt-0.5">
              Click any bill row to inspect full purchased items, bills, and payment receipts
            </p>
          </div>

          <div className="flex items-center gap-2">
            {/* Status Filters */}
            <div className="flex items-center bg-galla-paper/70 p-0.5 rounded-[5px] border border-galla-line text-[12px] font-sans">
              {(
                [
                  { key: "all", label: "All" },
                  { key: "settled", label: "Settled" },
                  { key: "pending", label: "Pending Due" },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setStatusFilter(tab.key)}
                  className={`px-2.5 py-1 rounded-[4px] transition-all cursor-pointer ${statusFilter === tab.key
                      ? "bg-galla-surface text-galla-ink font-semibold shadow-2xs"
                      : "text-galla-ink-soft hover:text-galla-ink"
                    }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* Search */}
            <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-[5px] bg-galla-surface border border-galla-line w-48 focus-within:border-galla-teal transition-all">
              <Search className="h-3.5 w-3.5 text-galla-ink-soft shrink-0" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search bills..."
                className="w-full bg-transparent font-sans text-[12px] text-galla-ink placeholder:text-galla-ink-soft/50 outline-none"
              />
            </div>
          </div>
        </div>

        {/* Bills Table / List */}
        <div className="lg:bg-galla-surface lg:border lg:border-galla-line lg:rounded-[8px] lg:overflow-hidden lg:shadow-2xs bg-transparent border-0 rounded-none shadow-none">
          {isLoading ? (
            <ListRowSkeleton rows={5} />
          ) : filteredBills.length > 0 ? (
            <div className="lg:divide-y lg:divide-galla-line space-y-3 lg:space-y-0">
              {filteredBills.map((bill) => {
                const isPaidFull = bill.paymentStatus === "paid" || bill.amountPending <= 0;
                const pendingBalance = Math.max(0, bill.amountPending);

                // Summary of items
                const itemsSummary =
                  bill.items && bill.items.length > 0
                    ? bill.items.map((it) => it.productName).join(", ")
                    : `Stock In (${bill.itemsCount || 1} item)`;

                const billStatus = getBillStatus(bill);
                const isBillCompleted = billStatus.statusKey === "completed";
                const isPendingBill = billStatus.statusKey === "pending";
                const hasPendingDelivery = !isBillCompleted && bill.stockAllocated === false;
                const isPendingPayment = !isBillCompleted && pendingBalance > 0;

                const isAdvance =
                  hasPendingDelivery &&
                  (bill.settlementMode === "advance" ||
                    Boolean(bill.expectedDeliveryDate) ||
                    Boolean(bill.notes && /advance/i.test(bill.notes)));
                const targetDelivery = hasPendingDelivery
                  ? bill.expectedDeliveryDate
                  : undefined;
                const dUrgency = targetDelivery ? getBookingUrgency(targetDelivery) : null;
                const isDelivToday = hasPendingDelivery && dUrgency?.tone === "today";
                const isDelivOverdue = hasPendingDelivery && dUrgency?.tone === "overdue";

                const dDateStr = targetDelivery ? formatBookingDate(targetDelivery) : "";
                const dTimeStr = bill.deliveryTime ? formatAppointmentTime(bill.deliveryTime) : "";
                const dFullSlot = dTimeStr ? `${dDateStr}, ${dTimeStr}` : dDateStr;

                const dBadgeStyle = isDelivToday
                  ? "text-rose-800 bg-rose-50 border-rose-300 font-semibold shadow-xs"
                  : isDelivOverdue
                    ? "text-red-900 bg-red-100 border-red-300 font-semibold"
                    : "text-galla-ink-soft bg-galla-paper border-galla-line/80 font-normal";

                const dBadgeLabel = isDelivToday
                  ? `Delivery Today (${dFullSlot})`
                  : isDelivOverdue
                    ? `Delivery Overdue (${dFullSlot})`
                    : `Expected: ${dFullSlot}`;

                // Payment Due Date & Urgency
                const targetDueDate = isPendingPayment
                  ? bill.dueDate
                  : undefined;
                const dueUrgency = (isPendingPayment && targetDueDate) ? getBookingUrgency(targetDueDate) : null;
                const isDueToday = isPendingPayment && dueUrgency?.tone === "today";
                const isDueOverdue = isPendingPayment && dueUrgency?.tone === "overdue";

                const dueDateStr = targetDueDate ? formatBookingDate(targetDueDate) : "";
                const dueBadgeStyle = isDueToday
                  ? "text-rose-800 bg-rose-50 border-rose-300 font-semibold shadow-xs"
                  : isDueOverdue
                    ? "text-red-900 bg-red-100 border-red-300 font-semibold"
                    : "text-galla-ink-soft bg-galla-paper border-galla-line/80 font-normal";

                const dueBadgeLabel = isDueToday
                  ? `Payment Due Today (${dueDateStr})`
                  : isDueOverdue
                    ? `Payment Overdue (${dueDateStr})`
                    : `Due: ${dueDateStr}`;

                const showContactOptions = Boolean(
                  isDelivToday || isDelivOverdue || isDueToday || isDueOverdue
                );

                const isDeliveryContact = Boolean(isDelivToday || isDelivOverdue);
                const billWaMode: "delivery" | "payment_due" | "advance" = isDeliveryContact
                  ? pendingBalance > 0
                    ? "advance"
                    : "delivery"
                  : "payment_due";
                const billWaTitle = isDeliveryContact
                  ? "Ask supplier for delivery / dispatch update via WhatsApp"
                  : "Message supplier about pending bill payment via WhatsApp";

                const billWaUrl = showContactOptions
                  ? getSupplierWhatsAppReminderUrl({
                      phone: supplier.phone,
                      supplierName: supplier.name,
                      salonName: salonName,
                      poNumber: bill.purchaseOrderNumber,
                      dealerInvoiceNumber: bill.dealerInvoiceNumber,
                      deliveryDate: targetDelivery,
                      deliveryTime: hasPendingDelivery ? bill.deliveryTime : undefined,
                      dueDate: isPendingPayment ? bill.dueDate : undefined,
                      totalAmount: bill.totalAmount,
                      amountPaid: bill.amountPaid,
                      amountPending: pendingBalance,
                      itemsSummary,
                      items: bill.items,
                      mode: billWaMode,
                      isAdvance: isDeliveryContact,
                    })
                  : null;

                return (
                  <div
                    key={bill.id}
                    onClick={() => setSelectedBill(bill)}
                    className="p-3.5 sm:p-4 hover:bg-galla-paper/40 transition-colors cursor-pointer flex flex-col sm:flex-row sm:items-center justify-between gap-3 group bg-galla-surface lg:bg-transparent border border-galla-line/80 lg:border-0 rounded-[10px] lg:rounded-none shadow-xs lg:shadow-none"
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="h-8 w-8 rounded-[6px] bg-galla-paper border border-galla-line flex items-center justify-center shrink-0 mt-0.5 group-hover:border-galla-teal/40 transition-colors">
                        <Package className="h-4 w-4 text-galla-teal" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="tabular-nums text-[13px] font-normal text-galla-ink-soft">
                            {formatDisplayNumber(bill.purchaseOrderNumber)}
                          </span>
                          {bill.dealerInvoiceNumber && (
                            <span className="text-[11px] tabular-nums px-1.5 py-0.2 rounded bg-galla-paper text-galla-ink-soft border border-galla-line">
                              Inv: #{bill.dealerInvoiceNumber}
                            </span>
                          )}
                          <span className="text-[11.5px] font-sans text-galla-ink-soft">
                            Stock Order &bull; {formatOrderTime(bill.invoiceDate || bill.createdAt)}
                          </span>
                        </div>
                        {getBillLastUpdatedTime(bill) && (
                          <div className="font-sans text-[11px] text-galla-ink-soft/75 mt-0.5 flex items-center gap-1 truncate">
                            <span className="text-galla-ink-soft/60">Last update:</span>
                            <span className="font-medium text-galla-ink-soft">{getBillLastUpdatedTime(bill)}</span>
                          </div>
                        )}
                        {bill.notes && (
                          <div
                            className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[4px] bg-amber-50/90 border border-amber-200 text-amber-950 font-sans text-[11.5px] mt-1 max-w-full shadow-2xs"
                            title={`Note: ${formatNoteDisplay(bill.notes)}`}
                          >
                            <span className="font-semibold not-italic text-[10px] bg-amber-200 text-amber-950 px-1.5 py-0.5 rounded shrink-0">
                              Note
                            </span>
                            <span className="truncate font-medium">{formatNoteDisplay(bill.notes)}</span>
                          </div>
                        )}

                        {/* Delivery Schedule & Due Urgency */}
                        {!isBillCompleted && (hasPendingDelivery || targetDelivery || isPendingPayment || targetDueDate || billWaUrl) && (
                          <div className="flex items-center gap-2 mt-1.5 flex-wrap">
                            {targetDelivery ? (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleOpenReschedule(bill, "delivery");
                                }}
                                className={`inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-[4px] border shadow-2xs hover:opacity-85 transition-all cursor-pointer group ${dBadgeStyle}`}
                                title="Click to reschedule delivery date & time"
                              >
                                <Calendar className="h-3 w-3 shrink-0" />
                                <span>{dBadgeLabel}</span>
                                <span className="text-[10px] opacity-75 underline ml-0.5 group-hover:opacity-100 font-normal">
                                  Reschedule
                                </span>
                              </button>
                            ) : hasPendingDelivery ? (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleOpenReschedule(bill, "delivery");
                                }}
                                className="inline-flex items-center gap-1 text-[11px] text-amber-800 bg-amber-50/90 border border-amber-200/80 px-2 py-0.5 rounded-[4px] font-medium hover:bg-amber-100 transition-all cursor-pointer group"
                                title="Click to set expected delivery date"
                              >
                                <Calendar className="h-3 w-3 text-amber-700 shrink-0" />
                                <span>Set Delivery Date</span>
                                <span className="text-[10px] opacity-75 underline ml-0.5 group-hover:opacity-100 font-normal">
                                  + Add
                                </span>
                              </button>
                            ) : null}

                            {isPendingPayment && (
                              bill.dueDate ? (
                                targetDueDate !== targetDelivery && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleOpenReschedule(bill, "due_date");
                                    }}
                                    className={`inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-[4px] border shadow-2xs hover:opacity-85 transition-all cursor-pointer group ${dueBadgeStyle}`}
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
                                    handleOpenReschedule(bill, "due_date");
                                  }}
                                  className="inline-flex items-center gap-1 text-[11px] text-amber-800 bg-amber-50/90 border border-amber-200/80 px-2 py-0.5 rounded-[4px] font-medium hover:bg-amber-100 transition-all cursor-pointer group"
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
                            {showContactOptions && billWaUrl && (
                              <a
                                href={billWaUrl}
                                onClick={(e) => e.stopPropagation()}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-[4px] bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300 transition-colors shadow-2xs cursor-pointer"
                                title={billWaTitle}
                              >
                                <MessageSquare className="h-3 w-3 text-emerald-700" />
                                <span>WhatsApp Msg</span>
                              </a>
                            )}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-between sm:justify-end gap-3.5 shrink-0">
                      <div className="text-right">
                        <div className="font-semibold text-[15px] text-galla-ink tabular-nums">
                          {billStatus.statusKey === "advance" && bill.totalAmount === 0 ? (
                            <span className="text-galla-brass font-semibold">Price TBD</span>
                          ) : (
                            formatRupee(
                              Math.max(
                                0,
                                bill.totalAmount -
                                  (Array.isArray(bill.returns)
                                    ? bill.returns.reduce(
                                        (sum, r) => sum + (r.amountDeductedFromDue || 0),
                                        0
                                      )
                                    : 0)
                              )
                            )
                          )}
                        </div>
                        <div className="text-[11px] font-sans text-galla-ink-soft">
                          {billStatus.statusKey === "advance" && isPaidFull ? (
                            <span className="text-amber-800 font-medium">
                              {formatRupee(bill.amountPaid)} adv. &bull; Delivery pending
                            </span>
                          ) : isPaidFull ? (
                            <span className="text-galla-ink-soft/80 font-medium">
                              Settled
                              {bill.paymentMode && ` • ${bill.paymentMode.toUpperCase()}`}
                            </span>
                          ) : (
                            <span className="text-rose-700 font-medium">
                              Due: {formatRupee(pendingBalance)}
                            </span>
                          )}
                        </div>
                      </div>

                      <StatusPill
                        status={billStatus.pillStatus}
                        customLabel={billStatus.label}
                      />

                      {!isBillCompleted && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleOpenPayNow(bill);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[12px] font-sans font-medium rounded-[4px] bg-galla-teal hover:opacity-95 text-white transition-all cursor-pointer shadow-2xs"
                        >
                          <CreditCard className="h-3.5 w-3.5" />
                          <span>{billStatus.statusKey === "advance" ? "Complete Order" : "Pay Now"}</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="p-12 text-center font-sans text-[13px] text-galla-ink-soft space-y-2">
              <p>
                {search.trim()
                  ? `No purchase bills matching "${search}" for this supplier.`
                  : statusFilter !== "all"
                  ? `No ${statusFilter} purchase bills found for this supplier.`
                  : "No purchase bills found for this supplier."}
              </p>
              {(search || statusFilter !== "all") && (
                <button
                  type="button"
                  onClick={() => {
                    setSearch("");
                    setStatusFilter("all");
                  }}
                  className="text-galla-teal hover:underline text-[12.5px] font-medium cursor-pointer"
                >
                  Reset filters
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Purchase Bill Details Modal (Reuse enhanced modal on bill click) */}
      <PurchaseBillDetailsModal
        bill={
          selectedBill
            ? {
              ...selectedBill,
              supplierName: supplier.name || selectedBill.supplierName,
              supplierPhone: supplier.phone || selectedBill.supplierPhone,
              supplierCompany: supplier.companyName !== undefined ? supplier.companyName : selectedBill.supplierCompany,
            }
            : null
        }
        isOpen={Boolean(selectedBill)}
        onClose={() => setSelectedBill(null)}
        salonName={salonName}
        onOpenPayNow={(bill) => {
          setSelectedBill(null);
          handleOpenPayNow(bill);
        }}
        onOpenReschedule={(bill, mode) => {
          handleOpenReschedule(bill, mode);
        }}
      />

      {/* Pay Now Settlement Dialog (Enriched to mirror SettleOrderModal) */}
      <SettlePurchaseBillModal
        bill={
          selectedPOForPayment
            ? {
              ...selectedPOForPayment,
              supplierName: supplier.name || selectedPOForPayment.supplierName,
              supplierPhone: supplier.phone || selectedPOForPayment.supplierPhone,
              supplierCompany: supplier.companyName !== undefined ? supplier.companyName : selectedPOForPayment.supplierCompany,
            }
            : null
        }
        supplier={supplier}
        isOpen={Boolean(selectedPOForPayment)}
        onClose={() => setSelectedPOForPayment(null)}
        onPaymentSuccess={handlePaymentSuccess}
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
