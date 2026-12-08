"use client";

import React, { useState, useEffect } from "react";
import { X, Sparkles, Plus, AlertCircle, Check, Loader2, ArrowRight, ArrowLeft, User } from "lucide-react";
import { DashboardService, DashboardProduct, DashboardOpenUnit } from "@/types/dashboard";
import { openProductUnitAction } from "@/app/dashboard/actions";
import { markLocalMutation } from "@/lib/realtime/mutation-guard";
import { useUiLayer } from "@/lib/ui/layer-stack";

export interface SelectedPartialUnit {
  qtyIndex: number;
  productId: string;
  productName: string;
  unitId: string;
  unitNumber: number;
  staffName?: string;
  serviceId?: string;
  serviceName?: string;
}

interface SelectPartialUnitsModalProps {
  isOpen: boolean;
  onClose: () => void;
  service: DashboardService;
  quantity: number;
  initialSelection?: SelectedPartialUnit[];
  initialStaffName?: string;
  availableProducts: DashboardProduct[];
  staffOnly?: boolean;
  onConfirm: (selectedUnits: SelectedPartialUnit[], staffName?: string) => void;
  onRefreshProducts: () => Promise<void>;
}

const EMPTY_SELECTION: SelectedPartialUnit[] = [];

export function SelectPartialUnitsModal({
  isOpen,
  onClose,
  service,
  quantity,
  initialSelection = EMPTY_SELECTION,
  initialStaffName = "",
  availableProducts,
  staffOnly = false,
  onConfirm,
  onRefreshProducts,
}: SelectPartialUnitsModalProps) {
  const partialProducts = (service.products || []).filter(
    (p) => p.usageType === "partial"
  );
  const skipUnitsStep = staffOnly || partialProducts.length === 0;

  const [step, setStep] = useState<"units" | "staff">(skipUnitsStep ? "staff" : "units");
  const [staffName, setStaffName] = useState(initialStaffName);
  const [applySameToAll, setApplySameToAll] = useState(true);
  const [activeQtyIndex, setActiveQtyIndex] = useState(0);
  const [selectedUnits, setSelectedUnits] = useState<SelectedPartialUnit[]>(() => initialSelection || EMPTY_SELECTION);
  const [openingProductId, setOpeningProductId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const prevInitialRef = React.useRef(initialSelection);
  useEffect(() => {
    if (initialSelection !== prevInitialRef.current) {
      prevInitialRef.current = initialSelection;
      setSelectedUnits(initialSelection || EMPTY_SELECTION);
    }
  }, [initialSelection]);

  useEffect(() => {
    if (isOpen) {
      setStep(skipUnitsStep ? "staff" : "units");
      setStaffName(initialStaffName || "");
      setErrorMsg(null);
    }
  }, [isOpen, initialStaffName, skipUnitsStep]);

  useUiLayer(isOpen, onClose);

  if (!isOpen) return null;

  const isUnitSelected = (qtyIdx: number, productId: string, unitId: string) => {
    if (applySameToAll) {
      return selectedUnits.some(
        (u) => u.productId === productId && u.unitId === unitId
      );
    }
    return selectedUnits.some(
      (u) => u.qtyIndex === qtyIdx && u.productId === productId && u.unitId === unitId
    );
  };

  const handleToggleUnit = (
    qtyIdx: number,
    prod: DashboardProduct,
    unit: DashboardOpenUnit
  ) => {
    setErrorMsg(null);
    const prodId = String(prod.id);
    const unitId = unit.id;

    if (applySameToAll) {
      const alreadySelected = selectedUnits.some(
        (u) => u.productId === prodId && u.unitId === unitId
      );

      if (alreadySelected) {
        setSelectedUnits((prev) =>
          prev.filter((u) => !(u.productId === prodId && u.unitId === unitId))
        );
      } else {
        // Add for all qty indices
        const additions: SelectedPartialUnit[] = [];
        for (let i = 0; i < quantity; i++) {
          additions.push({
            qtyIndex: i,
            productId: prodId,
            productName: prod.name,
            unitId,
            unitNumber: unit.unitNumber,
          });
        }
        setSelectedUnits((prev) => [...prev, ...additions]);
      }
    } else {
      const alreadySelected = selectedUnits.some(
        (u) => u.qtyIndex === qtyIdx && u.productId === prodId && u.unitId === unitId
      );

      if (alreadySelected) {
        setSelectedUnits((prev) =>
          prev.filter(
            (u) =>
              !(
                u.qtyIndex === qtyIdx &&
                u.productId === prodId &&
                u.unitId === unitId
              )
          )
        );
      } else {
        setSelectedUnits((prev) => [
          ...prev,
          {
            qtyIndex: qtyIdx,
            productId: prodId,
            productName: prod.name,
            unitId,
            unitNumber: unit.unitNumber,
          },
        ]);
      }
    }
  };

  const handleOpenNewUnit = async (product: DashboardProduct) => {
    const prodId = String(product.id);
    const sealedStock = product.stock ?? product.sell ?? 0;
    if (sealedStock <= 0) {
      setErrorMsg(`No sealed stock available to open for ${product.name}`);
      return;
    }

    markLocalMutation();
    setOpeningProductId(prodId);
    setErrorMsg(null);

    try {
      const res = await openProductUnitAction({
        productId: prodId,
        purchaseCost: product.purchaseCost || 0,
      });

      if (res.success && res.newUnit) {
        markLocalMutation();
        await onRefreshProducts();
        // Automatically select newly opened unit
        const newUnitId = res.newUnit.id;
        const newUnitNum = res.newUnit.unitNumber;
        if (applySameToAll) {
          const additions: SelectedPartialUnit[] = [];
          for (let i = 0; i < quantity; i++) {
            additions.push({
              qtyIndex: i,
              productId: prodId,
              productName: product.name,
              unitId: newUnitId,
              unitNumber: newUnitNum,
            });
          }
          setSelectedUnits((prev) => [...prev, ...additions]);
        } else {
          setSelectedUnits((prev) => [
            ...prev,
            {
              qtyIndex: activeQtyIndex,
              productId: prodId,
              productName: product.name,
              unitId: newUnitId,
              unitNumber: newUnitNum,
            },
          ]);
        }
      } else {
        setErrorMsg(res.error || "Failed to open new unit");
      }
    } catch {
      setErrorMsg("Network error when opening new unit.");
    } finally {
      setOpeningProductId(null);
    }
  };

  const handleNextToStaff = () => {
    setErrorMsg(null);
    setStep("staff");
  };

  const handleFinalConfirm = () => {
    const trimmedStaff = staffName.trim();
    const finalUnits = staffOnly
      ? []
      : selectedUnits.map((u) => ({
          ...u,
          staffName: trimmedStaff || undefined,
        }));
    onConfirm(finalUnits, trimmedStaff || undefined);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[85] flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in-50">
      <div className="w-full max-w-lg bg-galla-surface border border-galla-line rounded-[8px] shadow-2xl flex flex-col max-h-[90dvh] overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3.5 border-b border-galla-line bg-galla-paper/50">
          <div className="flex items-center gap-2">
            <div className="h-7 w-7 rounded-[5px] bg-purple-50 text-purple-700 border border-purple-200 flex items-center justify-center">
              <Sparkles className="h-4 w-4" />
            </div>
            <div>
              <h3 className="font-semibold text-[14px] text-galla-ink">
                {step === "units"
                  ? "Select Product Units (Optional)"
                  : staffOnly
                    ? "Preferred Staff / Stylist (Optional)"
                    : "Assign Staff / Stylist (Optional)"}
              </h3>
              <p className="text-[11px] text-galla-ink-soft">
                Service: <span className="font-medium text-galla-ink">{service.name}</span>
                {quantity > 1 && ` (Qty: ${quantity})`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="h-9 w-9 rounded-[6px] bg-galla-surface border border-galla-line hover:bg-galla-paper flex items-center justify-center text-galla-ink shadow-2xs transition-all cursor-pointer shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Content */}
        <div className="p-4 overflow-y-auto space-y-4 text-[13px] flex-1">
          {errorMsg && (
            <div className="p-2.5 rounded-[5px] bg-rose-50 border border-rose-200 text-rose-800 text-[12px] flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
              <span>{errorMsg}</span>
            </div>
          )}

          {step === "units" ? (
            <>
              {/* Quantity multi-select toggle if qty > 1 */}
              {quantity > 1 && (
                <div className="p-3 bg-galla-paper/40 border border-galla-line rounded-[6px] space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[12px] font-medium text-galla-ink">
                      Apply same unit to all {quantity} services
                    </span>
                    <input
                      type="checkbox"
                      checked={applySameToAll}
                      onChange={(e) => setApplySameToAll(e.target.checked)}
                      className="h-4 w-4 rounded-[4px] border-galla-line text-galla-teal focus:ring-galla-teal cursor-pointer"
                    />
                  </div>

                  {!applySameToAll && (
                    <div className="flex items-center gap-1.5 pt-1 overflow-x-auto pb-1">
                      {Array.from({ length: quantity }).map((_, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => setActiveQtyIndex(idx)}
                          className={`px-2.5 py-1 rounded-[4px] text-[11.5px] font-medium border transition-colors cursor-pointer shrink-0 ${
                            activeQtyIndex === idx
                              ? "bg-galla-teal text-white border-galla-teal"
                              : "bg-galla-surface text-galla-ink-soft border-galla-line hover:text-galla-ink"
                          }`}
                        >
                          Service #{idx + 1}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Linked Partial Products List */}
              <div className="space-y-3">
                {partialProducts.map((pItem) => {
                  const prod = availableProducts.find(
                    (p) => String(p.id) === pItem.productId || p.name.toLowerCase() === pItem.name.toLowerCase()
                  );
                  const sealedStock = prod?.stock ?? prod?.sell ?? 0;
                  const openUnits = prod?.openUnits || [];
                  const isOpening = openingProductId === String(prod?.id);

                  return (
                    <div
                      key={pItem.productId}
                      className="p-3 bg-galla-surface border border-galla-line rounded-[6px] space-y-2"
                    >
                      <div className="flex items-center justify-between flex-wrap gap-1">
                        <span className="font-semibold text-galla-ink text-[13px]">
                          {pItem.name}
                        </span>
                        <div className="flex items-center gap-1.5 text-[11px] text-galla-ink-soft">
                          <span className="bg-purple-50 text-purple-800 px-1.5 py-0.5 rounded-[3px] border border-purple-200 font-medium">
                            Open: {openUnits.length}
                          </span>
                          <span>&bull;</span>
                          <span className="bg-gray-100 text-gray-700 px-1.5 py-0.5 rounded-[3px] border border-gray-200 font-medium">
                            Sealed: {sealedStock}
                          </span>
                        </div>
                      </div>

                      {/* Units display */}
                      {openUnits.length > 0 ? (
                        <div className="flex flex-wrap gap-2 pt-1">
                          {openUnits.map((unit) => {
                            const selected = isUnitSelected(
                              activeQtyIndex,
                              String(prod?.id),
                              unit.id
                            );
                            return (
                              <button
                                key={unit.id}
                                type="button"
                                onClick={() => prod && handleToggleUnit(activeQtyIndex, prod, unit)}
                                className={`px-3 py-1.5 rounded-[5px] text-[12px] font-medium border flex items-center gap-1.5 transition-all cursor-pointer ${
                                  selected
                                    ? "bg-purple-100/80 text-purple-900 border-purple-400 ring-1 ring-purple-400 font-semibold"
                                    : "bg-galla-paper/50 text-galla-ink border-galla-line hover:border-purple-300"
                                }`}
                              >
                                <span className="truncate">
                                  {prod?.name || pItem.name} #{unit.unitNumber}
                                </span>
                                <span className="text-[10px] text-galla-ink-soft font-normal">
                                  ({unit.customerCount || 0} clients)
                                </span>
                                {selected && <Check className="h-3 w-3 text-purple-700 shrink-0" />}
                              </button>
                            );
                          })}

                          {/* Button to open another unit if sealed stock available */}
                          {sealedStock > 0 && prod && (
                            <button
                              type="button"
                              onClick={() => handleOpenNewUnit(prod)}
                              disabled={isOpening}
                              className="px-2.5 py-1.5 rounded-[5px] text-[11.5px] font-medium border border-dashed border-purple-300 text-purple-700 hover:bg-purple-50 transition-colors flex items-center gap-1 cursor-pointer disabled:opacity-50"
                            >
                              {isOpening ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : (
                                <Plus className="h-3 w-3" />
                              )}
                              <span>Open Unit</span>
                            </button>
                          )}
                        </div>
                      ) : sealedStock > 0 && prod ? (
                        <div className="flex items-center justify-between p-2.5 bg-amber-50/60 border border-amber-200/80 rounded-[5px]">
                          <div className="text-[11.5px] text-amber-900">
                            No units open currently ({sealedStock} sealed in stock)
                          </div>
                          <button
                            type="button"
                            onClick={() => handleOpenNewUnit(prod)}
                            disabled={isOpening}
                            className="px-2.5 py-1 bg-galla-teal text-white rounded-[4px] text-[11.5px] font-medium hover:opacity-95 transition-opacity flex items-center gap-1 cursor-pointer disabled:opacity-50 shrink-0"
                          >
                            {isOpening ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <Plus className="h-3 w-3" />
                            )}
                            <span>Open New Unit</span>
                          </button>
                        </div>
                      ) : (
                        <div className="p-2 bg-rose-50 border border-rose-200 rounded-[5px] text-[11.5px] text-rose-800 font-medium flex items-center gap-1.5">
                          <AlertCircle className="h-3.5 w-3.5 text-rose-600 shrink-0" />
                          <span>Out of stock (0 open units, 0 sealed stock)</span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          ) : (
            <div className="space-y-4 animate-in fade-in-50">
              {/* Selected Units Summary */}
              {!staffOnly && selectedUnits.length > 0 && (
                <div className="p-3 bg-purple-50/60 border border-purple-200/80 rounded-[6px] space-y-2">
                  <div className="text-[12px] font-semibold text-purple-950 flex items-center gap-1.5">
                    <Sparkles className="h-3.5 w-3.5 text-purple-700" />
                    <span>Selected Product Units ({selectedUnits.length})</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {selectedUnits.map((u, i) => (
                      <span
                        key={`${u.productId}-${u.unitNumber}-${i}`}
                        className="px-2.5 py-1 rounded-[4px] bg-white border border-purple-200 text-purple-900 font-medium text-[11.5px]"
                      >
                        {u.productName} #{u.unitNumber}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {staffOnly && (
                <div className="p-2.5 rounded-[6px] bg-amber-50/70 border border-amber-200 text-[12px] text-amber-900">
                  Product units will be selected and deducted when this advance booking is completed.
                </div>
              )}

              {/* Staff Name Input */}
              <div className="space-y-1.5 pt-1">
                <label className="block text-[12.5px] font-semibold text-galla-ink">
                  {staffOnly ? "Preferred Staff / Stylist (Optional)" : "Staff / Stylist Name (Optional)"}
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-galla-ink-soft">
                    <User className="h-4 w-4" />
                  </div>
                  <input
                    type="text"
                    value={staffName}
                    onChange={(e) => setStaffName(e.target.value)}
                    placeholder="e.g. Rahul, Priya, Sneha..."
                    autoFocus
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        handleFinalConfirm();
                      }
                    }}
                    className="w-full pl-9 pr-3 py-2 text-[13px] rounded-[6px] border border-galla-line bg-galla-surface text-galla-ink placeholder:text-galla-ink-soft focus:outline-none focus:ring-1.5 focus:ring-galla-teal focus:border-galla-teal transition-all"
                  />
                </div>
                <p className="text-[11.5px] text-galla-ink-soft">
                  Enter the name of the staff member or stylist who performs this service.
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-4 py-3 border-t border-galla-line bg-galla-paper/30 shrink-0">
          {step === "units" ? (
            <>
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-1.5 border border-galla-line rounded-[5px] text-[12.5px] font-medium text-galla-ink hover:bg-galla-paper transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleNextToStaff}
                className="px-4 py-1.5 bg-galla-teal text-white rounded-[5px] text-[12.5px] font-semibold hover:opacity-95 transition-opacity cursor-pointer shadow-2xs flex items-center gap-1.5 ml-auto"
              >
                <span>{selectedUnits.length > 0 ? "Next" : "Skip Units / Next"}</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </>
          ) : (
            <>
              {skipUnitsStep ? (
                <button
                  type="button"
                  onClick={onClose}
                  className="px-3.5 py-1.5 border border-galla-line rounded-[5px] text-[12.5px] font-medium text-galla-ink hover:bg-galla-paper transition-colors cursor-pointer"
                >
                  Cancel
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setStep("units")}
                  className="px-3.5 py-1.5 border border-galla-line rounded-[5px] text-[12.5px] font-medium text-galla-ink hover:bg-galla-paper transition-colors cursor-pointer flex items-center gap-1.5"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  <span>Back</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleFinalConfirm}
                className="px-4 py-1.5 bg-galla-teal text-white rounded-[5px] text-[12.5px] font-semibold hover:opacity-95 transition-opacity cursor-pointer shadow-2xs ml-auto"
              >
                Save Selection
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
