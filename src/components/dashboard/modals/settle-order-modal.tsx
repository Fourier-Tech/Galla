"use client";

import React, { useState, useEffect, useCallback } from "react";
import { X, AlertCircle, Check, CheckCircle2, Loader2, Clock, Scissors, Layers } from "lucide-react";
import {
  DashboardOrder,
  DashboardService,
  DashboardPackage,
  DashboardProduct,
} from "@/types/dashboard";
import { completeOrderAction, getLiveProductsAction } from "@/app/dashboard/actions";
import { formatRupee, formatBookingDate, formatDisplayNumber, getLocalDateString } from "@/lib/utils";
import { ConfirmModal } from "./confirm-modal";
import { PaymentModeSelect } from "../payment-mode-select";
import { type SelectedPartialUnit } from "./select-partial-units-modal";
import {
  SelectPackageUnitsModal,
  SelectServicesUnitsModal,
} from "./select-package-units-modal";

interface SettleOrderModalProps {
  order: DashboardOrder | null;
  isOpen: boolean;
  onClose: () => void;
  onSettleSuccess: (updatedOrder: DashboardOrder) => void;
  services?: DashboardService[];
  packages?: DashboardPackage[];
  initialProducts?: DashboardProduct[];
}

export function SettleOrderModal({
  order,
  isOpen,
  onClose,
  onSettleSuccess,
  services = [],
  packages = [],
  initialProducts = [],
}: SettleOrderModalProps) {
  if (!isOpen || !order) return null;

  return (
    <SettleOrderModalContent
      key={order.id}
      order={order}
      onClose={onClose}
      onSettleSuccess={onSettleSuccess}
      services={services}
      packages={packages}
      initialProducts={initialProducts}
    />
  );
}

interface LineItemFulfillmentDraft {
  staffName?: string;
  packageStaffAssignments?: Record<string, string>;
  selectedUnits?: SelectedPartialUnit[];
}

function SettleOrderModalContent({
  order,
  onClose,
  onSettleSuccess,
  services,
  packages,
  initialProducts,
}: {
  order: DashboardOrder;
  onClose: () => void;
  onSettleSuccess: (updatedOrder: DashboardOrder) => void;
  services: DashboardService[];
  packages: DashboardPackage[];
  initialProducts: DashboardProduct[];
}) {
  const isReplacement =
    order.status === "replacement_pending" || order.status === "replacement";
  const totalDueDeduction = (order.returns || []).reduce((sum, r) => {
    if (typeof r.dueDeduction === "number") return sum + r.dueDeduction;
    return sum + (r.refundMode === "reduce_due" ? (r.refundAmount || 0) : 0);
  }, 0);
  const defaultDue = isReplacement ? 0 : Math.max(0, order.amount - order.paid - totalDueDeduction);

  const [settlementType, setSettlementType] = useState<"complete" | "pending_due">("complete");
  const [dueDate, setDueDate] = useState("");
  const [dueTime, setDueTime] = useState("");
  const [isCustomCompletionDate, setIsCustomCompletionDate] = useState(false);
  const [customCompletionDateTime, setCustomCompletionDateTime] = useState("");
  const [remainingAmount, setRemainingAmount] = useState(String(defaultDue));
  const [paymentMode, setPaymentMode] = useState<"cash" | "upi" | "card">("cash");
  const [notes, setNotes] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const isSubmittingRef = React.useRef(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [liveProducts, setLiveProducts] = useState<DashboardProduct[]>(initialProducts);
  const [savedStaffNames, setSavedStaffNames] = useState<string[]>([]);
  useEffect(() => {
    if (initialProducts.length > 0) setLiveProducts(initialProducts);
  }, [initialProducts]);

  const fetchLiveProducts = useCallback(async () => {
    try {
      const res = await getLiveProductsAction();
      if (res.success && res.products) {
        setLiveProducts(res.products);
      }
      if (res.success && res.staffNames) {
        setSavedStaffNames(res.staffNames);
      }
    } catch {
      // ignore background product refresh errors
    }
  }, []);

  const isAdvanceOrder = order.status === "advance_paid";
  const unfulfilledServiceItems = React.useMemo(() => {
    if (!isAdvanceOrder || !order.lineItems) return [];
    return order.lineItems
      .map((item, idx) => ({ item, idx }))
      .filter(
        ({ item }) =>
          !item.fulfilled && (item.itemType === "service" || item.itemType === "package")
      );
  }, [isAdvanceOrder, order.lineItems]);

  useEffect(() => {
    if (unfulfilledServiceItems.length > 0) {
      fetchLiveProducts();
    }
  }, [unfulfilledServiceItems.length, fetchLiveProducts]);

  const [fulfillments, setFulfillments] = useState<Record<number, LineItemFulfillmentDraft>>(() => {
    const init: Record<number, LineItemFulfillmentDraft> = {};
    (order.lineItems || []).forEach((li, idx) => {
      if (!li.fulfilled && (li.itemType === "service" || li.itemType === "package")) {
        const staffAssignments: Record<string, string> = {};
        if (li.itemType === "package" && li.packageDetails?.components) {
          for (const comp of li.packageDetails.components) {
            if (comp.serviceId && comp.staffName) {
              staffAssignments[String(comp.serviceId)] = comp.staffName;
            }
          }
        }
        init[idx] = {
          staffName: li.staffName,
          packageStaffAssignments:
            Object.keys(staffAssignments).length > 0 ? staffAssignments : undefined,
          selectedUnits: li.selectedUnits?.map((u, uIdx) => ({
            qtyIndex: uIdx,
            productId: u.productId,
            productName: u.productName || "",
            unitId: u.unitId || `${u.productId}-${u.unitNumber}`,
            unitNumber: u.unitNumber,
            staffName: u.staffName,
            serviceId: u.serviceId,
            serviceName: u.serviceName,
          })),
        };
      }
    });
    return init;
  });

  const [isServicesModalOpen, setIsServicesModalOpen] = useState(false);

  const [packageModalTarget, setPackageModalTarget] = useState<{
    lineItemIndex: number;
    pkg: DashboardPackage;
    quantity: number;
  } | null>(null);

  const isPendingDue = settlementType === "pending_due";
  const enteredNum = remainingAmount === "" ? 0 : Number(remainingAmount);
  const remainingPendingDue = isPendingDue ? Math.max(0, defaultDue - enteredNum) : 0;
  const finalCalculatedTotal = isPendingDue ? order.amount : order.paid + enteredNum;

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (remainingAmount === "" || isNaN(enteredNum) || enteredNum < 0) {
      setErrorMsg("Please enter a valid amount (₹0 or more)");
      return;
    }

    if (isPendingDue && enteredNum > defaultDue) {
      setErrorMsg(`Payment collected today cannot exceed the balance due (${formatRupee(defaultDue)})`);
      return;
    }

    setShowConfirm(true);
  };

  const executeSettleOrder = async () => {
    setShowConfirm(false);
    if (isSubmittingRef.current) return; isSubmittingRef.current = true; setIsSubmitting(true);
    try {
      const lineItemFulfillments =
        unfulfilledServiceItems.length > 0
          ? unfulfilledServiceItems.map(({ idx }) => {
              const draft = fulfillments[idx] || {};
              return {
                lineItemIndex: idx,
                staffName: draft.staffName,
                packageStaffAssignments: draft.packageStaffAssignments,
                selectedUnits: draft.selectedUnits?.map((u) => ({
                  productId: u.productId,
                  productName: u.productName,
                  unitNumber: u.unitNumber,
                  unitId: u.unitId,
                  staffName: u.staffName,
                  serviceId: u.serviceId,
                  serviceName: u.serviceName,
                })),
              };
            })
          : undefined;

      const res = await completeOrderAction({
        orderId: order.id,
        remainingAmount: enteredNum,
        paymentMode,
        notes: notes.trim() || undefined,
        settlementType,
        dueDate: isPendingDue && dueDate ? dueDate : undefined,
        dueTime: isPendingDue && dueDate && dueTime ? dueTime : undefined,
        completionDateTime:
          isCustomCompletionDate && customCompletionDateTime
            ? new Date(customCompletionDateTime).toISOString()
            : undefined,
        lineItemFulfillments,
      });

      if (res.success && res.order) {
        onSettleSuccess(res.order);
        onClose();
      } else {
        setErrorMsg(res.error || "Failed to settle order");
      }
    } catch {
      setErrorMsg("Network error occurred while settling order");
    } finally {
      isSubmittingRef.current = false; setIsSubmitting(false);
    }
  };

  const settlementControlsSection = (
    <>
      {/* Settlement Status Dropdown (matches PaymentModeSelect everywhere else) */}
      {!isReplacement && defaultDue > 0 && (
        <PaymentModeSelect
          label="Settlement Status"
          value={settlementType}
          onChange={(nextVal) => {
            const next = nextVal as "complete" | "pending_due";
            setSettlementType(next);
            setRemainingAmount(next === "pending_due" ? "0" : String(defaultDue));
          }}
          allowedModes={[
            {
              value: "complete",
              label: "Complete",
              sublabel: "Payment Done & Settled",
              icon: CheckCircle2,
              tone: "emerald",
            },
            {
              value: "pending_due",
              label: "Pending Due",
              sublabel: "Service Done, Payment Pending",
              icon: Clock,
              tone: "amber",
            },
          ]}
        />
      )}

      {/* Editable Payment Input */}
      <div>
        <div className="flex items-center justify-between gap-2 mb-1.5">
          <label className="block text-[12px] font-medium text-galla-ink">
            {isPendingDue
              ? "Payment Collected Today (₹)"
              : isReplacement
                ? "Balance to Collect (₹0 - Free Warranty Swap)"
                : defaultDue === 0
                  ? "Payment to Collect (₹0 - Paid in full)"
                  : "Remaining Payment to Collect (₹)"}
          </label>
          <div className="flex items-center gap-2 shrink-0">
            {isPendingDue ? (
              <>
                <button
                  type="button"
                  onClick={() => setRemainingAmount("0")}
                  className="text-[11px] font-sans text-amber-800 hover:underline cursor-pointer font-medium"
                >
                  ₹0 (None today)
                </button>
                <button
                  type="button"
                  onClick={() => setRemainingAmount(String(defaultDue))}
                  className="text-[11px] font-sans text-galla-teal hover:underline cursor-pointer font-medium"
                >
                  Full ({formatRupee(defaultDue)})
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setRemainingAmount(String(defaultDue))}
                  className="text-[11px] font-sans text-galla-teal hover:underline cursor-pointer font-medium"
                >
                  Reset ({formatRupee(defaultDue)})
                </button>
                <button
                  type="button"
                  onClick={() => setRemainingAmount("0")}
                  className="text-[11px] font-sans text-amber-700 hover:underline cursor-pointer font-medium"
                >
                  Waive (₹0)
                </button>
              </>
            )}
          </div>
        </div>
        <input
          type="text"
          autoFocus
          required
          value={remainingAmount}
          onChange={(e) => setRemainingAmount(e.target.value.replace(/\D/g, ""))}
          placeholder={isPendingDue ? "Enter amount collected today (₹0 if none)" : "Enter remaining amount to collect"}
          className="w-full bg-galla-paper/50 border border-galla-line rounded-[5px] px-[13px] py-[8px] text-[14px] font-medium text-galla-ink placeholder:text-galla-ink-soft/50 focus:outline-none focus:border-galla-teal focus:ring-1 focus:ring-galla-teal transition-colors tabular-nums"
        />

        {/* Inline Financial Status */}
        <div className="mt-1.5 text-[11px] font-sans flex items-center justify-between text-galla-ink-soft">
          <span>
            Collecting <strong className="font-semibold text-galla-ink tabular-nums">{formatRupee(enteredNum)}</strong>
            {isPendingDue ? (
              <span className="text-amber-800 ml-1">
                (Remaining Due: <strong className="font-semibold">{formatRupee(remainingPendingDue)}</strong>)
              </span>
            ) : (
              <>
                {enteredNum < defaultDue && (
                  <span className="text-amber-800 ml-1">
                    ({formatRupee(defaultDue - enteredNum)} discount)
                  </span>
                )}
                {enteredNum > defaultDue && (
                  <span className="text-blue-800 ml-1">
                    (+{formatRupee(enteredNum - defaultDue)} extra)
                  </span>
                )}
              </>
            )}
          </span>
          <span>
            Total: <strong className="font-semibold text-galla-ink tabular-nums">{formatRupee(finalCalculatedTotal)}</strong>
          </span>
        </div>
      </div>

      {/* Payment Mode Selection - only when money is collected today */}
      {enteredNum > 0 && (
        <PaymentModeSelect
          label={isPendingDue ? "Payment Mode for Today's Collection" : "Payment Mode for Remaining Balance"}
          value={paymentMode}
          onChange={setPaymentMode}
          allowedModes={["cash", "upi", "card"]}
        />
      )}
    </>
  );

  const datesAndNotesSection = (
    <>
      {/* Settlement / Completion Date & Time (available for both Complete and Pending Due) */}
      <div>
        <div className="flex items-center justify-between mb-1.5">
          <label className="block text-[12px] font-medium text-galla-ink">
            {isPendingDue ? "Settlement Date & Time" : "Completion Date & Time"}
          </label>
          <div className="flex items-center gap-2">
            {isCustomCompletionDate && (
              <button
                type="button"
                onClick={() => {
                  setIsCustomCompletionDate(false);
                  setCustomCompletionDateTime("");
                }}
                className="text-[11px] text-galla-teal hover:underline font-medium cursor-pointer"
                title="Reset to current time at completion"
              >
                Reset to Auto
              </button>
            )}
            <span className="text-[10.5px] text-galla-teal font-medium">
              IST
            </span>
          </div>
        </div>

        {isCustomCompletionDate ? (
          <input
            type="datetime-local"
            value={customCompletionDateTime}
            onChange={(e) => setCustomCompletionDateTime(e.target.value)}
            className="w-full bg-galla-surface border border-galla-teal rounded-[5px] px-3 py-2 font-sans text-[13px] font-medium text-galla-ink focus:outline-none focus:ring-1 focus:ring-galla-teal transition-all shadow-2xs"
          />
        ) : (
          <div
            onClick={() => {
              const now = new Date();
              const tzOffset = now.getTimezoneOffset() * 60000;
              const currentIso = new Date(now.getTime() - tzOffset)
                .toISOString()
                .slice(0, 16);
              setCustomCompletionDateTime(currentIso);
              setIsCustomCompletionDate(true);
            }}
            className="w-full bg-galla-paper/60 border border-galla-line rounded-[5px] px-3 py-2 font-sans text-[13px] font-medium text-galla-ink flex items-center justify-between cursor-pointer hover:border-galla-teal/50 hover:bg-galla-paper transition-all shadow-2xs select-none"
            title="Click to edit date and time"
          >
            <span className="text-galla-ink">
              Current Date &amp; Time (at completion)
            </span>
            <span className="text-[11.5px] text-galla-teal font-medium hover:underline">
              Edit
            </span>
          </div>
        )}
      </div>

      {/* Payment Due Reminder Date & Time (When Pending Due) */}
      {isPendingDue && (
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label className="block text-[12px] font-medium text-galla-ink">
              Payment Due Date &amp; Time (Optional)
            </label>
            <div className="flex items-center gap-1.5">
              {[
                { label: "+3d", days: 3 },
                { label: "+7d", days: 7 },
                { label: "+15d", days: 15 },
              ].map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => {
                    const d = new Date();
                    d.setDate(d.getDate() + preset.days);
                    setDueDate(getLocalDateString(d));
                  }}
                  className="text-[10.5px] px-1.5 py-0.5 rounded bg-galla-paper hover:bg-galla-line/50 border border-galla-line text-galla-ink-soft transition-colors cursor-pointer"
                >
                  {preset.label}
                </button>
              ))}
              {(dueDate || dueTime) && (
                <button
                  type="button"
                  onClick={() => {
                    setDueDate("");
                    setDueTime("");
                  }}
                  className="text-[10.5px] text-rose-700 hover:underline cursor-pointer ml-1"
                >
                  Clear
                </button>
              )}
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-[1fr_130px] gap-2">
            <input
              type="date"
              min={getLocalDateString()}
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              className="w-full bg-galla-paper/50 border border-galla-line rounded-[5px] px-[13px] py-[7px] text-[13px] font-medium text-galla-ink focus:outline-none focus:border-galla-teal focus:ring-1 focus:ring-galla-teal transition-colors cursor-pointer"
            />
            <input
              type="time"
              value={dueTime}
              onChange={(e) => setDueTime(e.target.value)}
              disabled={!dueDate}
              title="Optional reminder time"
              className="w-full bg-galla-paper/50 border border-galla-line rounded-[5px] px-2.5 py-[7px] text-[13px] font-medium text-galla-ink focus:outline-none focus:border-galla-teal focus:ring-1 focus:ring-galla-teal transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            />
          </div>
          <p className="text-[11px] text-galla-ink-soft mt-1">
            {dueDate
              ? `Reminder will appear in "Dues to Clear" for ${formatBookingDate(dueDate)}${dueTime ? ` at ${dueTime}` : ""}`
              : "Date & optional time customer promised to clear the balance"}
          </p>
        </div>
      )}

      {/* Notes / Remarks */}
      <div>
        <label className="block text-[12px] font-medium text-galla-ink mb-1.5">
          Settlement Note (Optional)
        </label>
        <input
          type="text"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder={isPendingDue ? "e.g. Service completed, balance due next week" : "e.g. Settled at counter upon service completion"}
          className="w-full bg-galla-paper/50 border border-galla-line rounded-[5px] px-[13px] py-[8px] text-[13px] text-galla-ink placeholder:text-galla-ink-soft/50 focus:outline-none focus:border-galla-teal focus:ring-1 focus:ring-galla-teal transition-colors"
        />
      </div>
    </>
  );

  const unfulfilledOnlyServiceItems = unfulfilledServiceItems.filter(
    ({ item }) => item.itemType === "service"
  );

  const servicesProductsSection = unfulfilledServiceItems.length > 0 && (
    <div className="p-3.5 rounded-[6px] border border-galla-line bg-galla-paper/40 space-y-2.5 h-full">
      <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-galla-line/60">
        <span className="text-[12px] font-semibold text-galla-ink">
          Services &amp; Products Used (Optional)
        </span>
        <span className="text-[11px] text-galla-ink-soft shrink-0">
          Staff &amp; units used
        </span>
      </div>

      {unfulfilledOnlyServiceItems.length > 0 && (() => {
        const assignedStaffCount = unfulfilledOnlyServiceItems.filter(({ idx }) =>
          Boolean(fulfillments[idx]?.staffName?.trim())
        ).length;
        const uniqueStaff = Array.from(
          new Set(
            unfulfilledOnlyServiceItems
              .map(({ idx }) => fulfillments[idx]?.staffName?.trim())
              .filter(Boolean) as string[]
          )
        );
        const totalUnitsCount = unfulfilledOnlyServiceItems.reduce(
          (sum, { idx }) => sum + (fulfillments[idx]?.selectedUnits?.length || 0),
          0
        );
        const anyNeedsTracking = unfulfilledOnlyServiceItems.some(({ item, idx }) => {
          const matchedSvc = services.find(
            (s) =>
              s.id === item.itemId ||
              s.name.toLowerCase() === item.name.toLowerCase()
          );
          const hasPartial = Boolean(
            matchedSvc?.products?.some((p) => p.usageType === "partial")
          );
          return hasPartial && (fulfillments[idx]?.selectedUnits?.length || 0) === 0;
        });
        const staffSummary =
          uniqueStaff.length === 1 &&
          assignedStaffCount === unfulfilledOnlyServiceItems.length
            ? `Staff: ${uniqueStaff[0]}`
            : assignedStaffCount > 0
              ? `${assignedStaffCount}/${unfulfilledOnlyServiceItems.length} staff`
              : null;
        const unitSummary =
          totalUnitsCount > 0
            ? `${totalUnitsCount} ${totalUnitsCount === 1 ? "unit" : "units"}`
            : null;
        const combinedSummary = [staffSummary, unitSummary]
          .filter(Boolean)
          .join(" • ");
        const hasMeta = assignedStaffCount > 0 || totalUnitsCount > 0;

        return (
          <button
            type="button"
            onClick={() => setIsServicesModalOpen(true)}
            className={`w-full flex items-center justify-between gap-2 px-3 py-1.5 rounded-[5px] border text-[12px] font-medium transition-colors cursor-pointer text-left ${
              anyNeedsTracking
                ? "bg-amber-50 hover:bg-amber-100/80 border-amber-300 text-amber-900"
                : "bg-galla-teal-soft/50 hover:bg-galla-teal-soft border-galla-teal/25 text-galla-teal"
            }`}
          >
            <span className="flex items-center gap-1.5 min-w-0 truncate">
              <Scissors className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">
                {hasMeta
                  ? anyNeedsTracking && totalUnitsCount === 0
                    ? `${combinedSummary} • + Add Product Used`
                    : `${combinedSummary} (Edit)`
                  : anyNeedsTracking
                    ? `+ Services, Staff & Units (${unfulfilledOnlyServiceItems.length})`
                    : `+ Services & Staff (${unfulfilledOnlyServiceItems.length})`}
              </span>
            </span>
            <span className="text-[11px] font-semibold shrink-0">
              {hasMeta ? "Configure" : "Select"}
            </span>
          </button>
        );
      })()}

      <div className="space-y-2">
        {unfulfilledServiceItems.map(({ item, idx }) => {
          const draft = fulfillments[idx] || {};
          const unitCount = draft.selectedUnits?.length || 0;
          const assignedPkgCount = draft.packageStaffAssignments
            ? Object.values(draft.packageStaffAssignments).filter(Boolean).length
            : 0;

          const matchedService: DashboardService | null =
            item.itemType === "service"
              ? services.find(
                  (s) =>
                    s.id === item.itemId ||
                    s.name.toLowerCase() === item.name.toLowerCase()
                ) || {
                  id: item.itemId || String(idx),
                  name: item.name,
                  price: item.unitPrice || 0,
                  category: "",
                  products: [],
                  isActive: true,
                }
              : null;

          const matchedPkg: DashboardPackage | null =
            item.itemType === "package"
              ? packages.find(
                  (p) =>
                    p.id === item.itemId ||
                    p.name.toLowerCase() === item.name.toLowerCase()
                ) || {
                  id: item.itemId || String(idx),
                  name: item.name,
                  pricingType: "fixed",
                  packagePrice: item.unitPrice || 0,
                  products: [],
                  isActive: true,
                  services: (item.packageDetails?.components || []).map((c, cIdx) => ({
                    serviceId: c.serviceId ? String(c.serviceId) : String(cIdx),
                    name: c.name,
                    regularPrice: c.componentPrice || 0,
                    componentPrice: c.componentPrice || 0,
                  })),
                }
              : null;

          const hasPartialProducts =
            item.itemType === "package"
              ? Boolean(
                  matchedPkg?.services?.some((ps) => {
                    const svc = services.find(
                      (s) =>
                        s.id === ps.serviceId ||
                        s.name.toLowerCase() === ps.name.toLowerCase(),
                    );
                    return Boolean(svc?.products?.some((p) => p.usageType === "partial"));
                  }),
                )
              : Boolean(matchedService?.products?.some((p) => p.usageType === "partial"));

          const needsProductTracking = hasPartialProducts && unitCount === 0;
          const summaryText = [
            draft.staffName
              ? `Staff: ${draft.staffName}`
              : assignedPkgCount > 0
                ? `${assignedPkgCount} staff`
                : null,
            unitCount > 0 ? `${unitCount} ${unitCount === 1 ? "unit" : "units"}` : null,
          ]
            .filter(Boolean)
            .join(" • ");

          return (
            <div
              key={idx}
              className="flex items-center justify-between gap-2 bg-galla-surface border border-galla-line/80 rounded-[5px] px-3 py-2.5"
            >
              <div className="flex items-center gap-2 min-w-0">
                {item.itemType === "package" ? (
                  <Layers className="h-3.5 w-3.5 text-amber-700 shrink-0" />
                ) : (
                  <Scissors className="h-3.5 w-3.5 text-purple-600 shrink-0" />
                )}
                <div className="min-w-0">
                  <div className="text-[12.5px] font-medium text-galla-ink truncate">
                    {item.name}
                    {(item.quantity || 1) > 1 ? ` ×${item.quantity}` : ""}
                  </div>
                  {summaryText && (
                    <div className="text-[11px] text-galla-teal font-medium truncate">
                      {summaryText}
                    </div>
                  )}
                </div>
              </div>

              {item.itemType === "package" && matchedPkg && (
                <button
                  type="button"
                  onClick={() => {
                    setPackageModalTarget({
                      lineItemIndex: idx,
                      pkg: matchedPkg,
                      quantity: item.quantity || 1,
                    });
                  }}
                  className={`text-[11.5px] cursor-pointer shrink-0 transition-colors ${
                    needsProductTracking
                      ? "font-semibold text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-300 px-2 py-0.5 rounded-[4px]"
                      : "font-medium text-galla-teal hover:underline"
                  }`}
                >
                  {needsProductTracking
                    ? summaryText
                      ? "+ Add Product Used"
                      : `+ Services & Units (${matchedPkg?.services?.length || 0})`
                    : summaryText
                      ? "Edit"
                      : `+ Staff (${matchedPkg?.services?.length || 0})`}
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );

  const hasServicesSection = unfulfilledServiceItems.length > 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/40 backdrop-blur-[2px]"
    >
      <div
        className={`w-full ${
          hasServicesSection ? "max-w-[820px]" : "max-w-[460px]"
        } max-h-[90dvh] overflow-y-auto bg-galla-surface border border-galla-line rounded-[5px] p-[21px] shadow-xl`}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 mb-4">
          <div>
            <h3 className="text-[15px] font-bold text-galla-ink">
              {isReplacement
                ? "Deliver Replacement Product"
                : defaultDue === 0
                  ? "Deliver & Fulfill Order"
                  : "Settle Due & Complete Order"}
            </h3>
            <p className="font-sans text-[12px] text-galla-ink-soft">
              {formatDisplayNumber(order.id)} &bull; <strong className="text-galla-ink font-medium">{order.customer}</strong>
              {order.scheduledFor ? ` • ${isReplacement ? "Expected Delivery" : "Booked"}: ${formatBookingDate(order.scheduledFor)}` : ""}
            </p>
          </div>
          <button
            onClick={onClose}
            type="button"
            disabled={isSubmitting}
            className="h-9 w-9 rounded-[6px] bg-galla-surface border border-galla-line hover:bg-galla-paper flex items-center justify-center text-galla-ink shadow-2xs transition-all cursor-pointer shrink-0 disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Order Payment Snapshot */}
        <div className="mb-4 p-3 bg-galla-paper/50 border border-galla-line/70 rounded-[5px] text-[12px] font-sans">
          {isReplacement ? (
            <div className="flex items-center justify-between">
              <div>
                <span className="text-galla-ink-soft">Replacement: </span>
                <span className="font-medium text-galla-ink">{order.itemsSummary || order.type}</span>
              </div>
              <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200">
                Zero balance (Free swap)
              </span>
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-2 text-center divide-x divide-galla-line/60">
              <div>
                <div className="text-[10.5px] text-galla-ink-soft uppercase tracking-wider">Total Bill</div>
                <div className="text-[13px] font-semibold text-galla-ink tabular-nums mt-0.5">{formatRupee(order.amount)}</div>
              </div>
              <div className="pl-2">
                <div className="text-[10.5px] text-galla-ink-soft uppercase tracking-wider">Paid So Far</div>
                <div className="text-[13px] font-semibold text-galla-teal tabular-nums mt-0.5">{formatRupee(order.paid)}</div>
              </div>
              <div className="pl-2">
                <div className="text-[10.5px] text-galla-ink-soft uppercase tracking-wider">Balance Due</div>
                <div className={`text-[13px] font-semibold tabular-nums mt-0.5 ${defaultDue > 0 ? "text-amber-800" : "text-emerald-700"}`}>
                  {formatRupee(defaultDue)}
                </div>
              </div>
            </div>
          )}
        </div>

        {errorMsg && (
          <div className="mb-4 p-2.5 bg-red-50 border border-red-200 text-red-700 text-[12px] rounded-[4px] flex items-center gap-1.5">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        <form onSubmit={handleFormSubmit} className="space-y-4">
          {hasServicesSection ? (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
              <div className="space-y-4">{settlementControlsSection}{datesAndNotesSection}</div>
              <div className="space-y-4">{servicesProductsSection}</div>
            </div>
          ) : (
            <div className="space-y-4">
              {settlementControlsSection}
              {datesAndNotesSection}
            </div>
          )}

          {/* Action Buttons */}
          <div
            className={`${
              hasServicesSection
                ? "pt-3 border-t border-galla-line/60 flex items-center justify-end gap-2.5"
                : "pt-2 flex gap-2.5"
            }`}
          >
            <button
              type="button"
              disabled={isSubmitting}
              onClick={onClose}
              className={`${
                hasServicesSection ? "w-1/3 lg:w-36" : "w-1/3"
              } bg-galla-surface hover:bg-galla-paper border border-galla-line text-galla-ink font-sans text-[13px] font-medium py-[9px] rounded-[5px] transition-colors cursor-pointer disabled:opacity-50`}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting || remainingAmount === ""}
              className={`${
                hasServicesSection ? "w-2/3 lg:w-auto lg:min-w-[200px] lg:px-6" : "w-2/3"
              } text-white font-sans text-[13px] font-medium py-[9px] rounded-[5px] shadow-sm transition-colors cursor-pointer disabled:opacity-50 flex items-center justify-center gap-1.5 ${
                isPendingDue
                  ? "bg-amber-700 hover:bg-amber-800"
                  : "bg-emerald-700 hover:bg-emerald-800"
              }`}
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>{isPendingDue ? "Marking Due..." : defaultDue === 0 && enteredNum === 0 ? "Delivering..." : "Settling..."}</span>
                </>
              ) : (
                <>
                  <span>
                    {isPendingDue
                      ? `Mark Due (${formatRupee(remainingPendingDue)})`
                      : defaultDue === 0 && enteredNum === 0
                        ? "Deliver & Done"
                        : `Settle (${formatRupee(enteredNum)}) & Done`}
                  </span>
                  <Check className="h-4 w-4" />
                </>
              )}
            </button>
          </div>
        </form>

        <ConfirmModal
          isOpen={showConfirm}
          title={
            isReplacement
              ? "Confirm Replacement Delivery"
              : isPendingDue
                ? "Confirm Payment Due"
                : defaultDue === 0 && enteredNum === 0
                  ? "Confirm Product Delivery & Handover"
                  : "Confirm Order Settlement"
          }
          description={
            isReplacement || (!isPendingDue && defaultDue === 0 && enteredNum === 0) ? (
              <span>
                Confirm that the {isReplacement ? "replacement product" : "order items"} for Order{" "}
                <strong className="font-semibold text-galla-ink">{formatDisplayNumber(order.id)}</strong> have been handed over to{" "}
                <strong className="font-semibold text-galla-ink">&ldquo;{order.customer}&rdquo;</strong> with{" "}
                <strong className="font-semibold text-emerald-700">₹0 remaining balance</strong> to collect?
              </span>
            ) : isPendingDue ? (
              <span>
                Confirm marking Order <strong className="font-semibold text-galla-ink">{formatDisplayNumber(order.id)}</strong> for{" "}
                <strong className="font-semibold text-galla-ink">&ldquo;{order.customer}&rdquo;</strong> as{" "}
                <strong className="font-semibold text-amber-800">Payment Due</strong> with{" "}
                <strong className="font-semibold text-amber-900">{formatRupee(remainingPendingDue)}</strong> outstanding balance
                {enteredNum > 0 ? (
                  <span> (collecting <strong className="font-semibold text-galla-ink">{formatRupee(enteredNum)}</strong> via {paymentMode.toUpperCase()} today)</span>
                ) : ""}?
              </span>
            ) : (
              <span>
                Are you sure you want to collect <strong className="font-semibold text-galla-ink">{formatRupee(enteredNum)}</strong> via{" "}
                <strong className="font-semibold text-galla-ink">{paymentMode.toUpperCase()}</strong> from{" "}
                <strong className="font-semibold text-galla-ink">&ldquo;{order.customer}&rdquo;</strong> and mark Order{" "}
                <strong className="font-semibold text-galla-ink">{formatDisplayNumber(order.id)}</strong> as fully settled &amp; completed?
              </span>
            )
          }
          confirmLabel={
            isReplacement
              ? "Yes, Confirm Handover"
              : isPendingDue
                ? "Yes, Mark as Payment Due"
                : defaultDue === 0 && enteredNum === 0
                  ? "Yes, Confirm Delivery"
                  : "Yes, Settle Order"
          }
          cancelLabel="Cancel"
          isLoading={isSubmitting}
          onConfirm={executeSettleOrder}
          onClose={() => setShowConfirm(false)}
        />

        {isServicesModalOpen && unfulfilledOnlyServiceItems.length > 0 && (
          <SelectServicesUnitsModal
            key={`${order.id}-${unfulfilledOnlyServiceItems.map((s) => s.idx).join("-")}`}
            isOpen={true}
            onClose={() => setIsServicesModalOpen(false)}
            items={unfulfilledOnlyServiceItems.map(({ item, idx }) => {
              const matchedService =
                services.find(
                  (s) =>
                    s.id === item.itemId ||
                    s.name.toLowerCase() === item.name.toLowerCase()
                ) || {
                  id: item.itemId || String(idx),
                  name: item.name,
                  price: item.unitPrice || 0,
                  category: "",
                  products: [],
                  isActive: true,
                };
              return {
                key: String(idx),
                serviceId: matchedService.id,
                name: item.name,
                quantity: item.quantity || 1,
                service: matchedService,
                initialStaffName: fulfillments[idx]?.staffName,
                initialUnits: fulfillments[idx]?.selectedUnits,
              };
            })}
            availableProducts={liveProducts}
            staffSuggestions={savedStaffNames}
            onRefreshProducts={fetchLiveProducts}
            onConfirm={(unitsByKey, staffByKey) => {
              setFulfillments((prev) => {
                const next = { ...prev };
                for (const { idx } of unfulfilledOnlyServiceItems) {
                  const key = String(idx);
                  const staffName = staffByKey[key]?.trim();
                  const units = unitsByKey[key] || [];
                  next[idx] = {
                    ...next[idx],
                    selectedUnits: units,
                    staffName: staffName || undefined,
                  };
                }
                return next;
              });
              setIsServicesModalOpen(false);
            }}
          />
        )}

        {packageModalTarget && (
          <SelectPackageUnitsModal
            key={`${packageModalTarget.lineItemIndex}-${packageModalTarget.pkg.id}`}
            isOpen={true}
            onClose={() => setPackageModalTarget(null)}
            pkg={packageModalTarget.pkg}
            services={services}
            quantity={packageModalTarget.quantity}
            initialSelection={fulfillments[packageModalTarget.lineItemIndex]?.selectedUnits}
            initialStaffName={fulfillments[packageModalTarget.lineItemIndex]?.staffName}
            initialStaffAssignments={
              fulfillments[packageModalTarget.lineItemIndex]?.packageStaffAssignments
            }
            availableProducts={liveProducts}
            staffSuggestions={savedStaffNames}
            onRefreshProducts={fetchLiveProducts}
            onConfirm={(units, primaryStaff, assignments) => {
              const targetIdx = packageModalTarget.lineItemIndex;
              setFulfillments((prev) => ({
                ...prev,
                [targetIdx]: {
                  ...prev[targetIdx],
                  selectedUnits: units,
                  staffName: primaryStaff || undefined,
                  packageStaffAssignments: assignments,
                },
              }));
              setPackageModalTarget(null);
            }}
          />
        )}
      </div>
    </div>
  );
}
