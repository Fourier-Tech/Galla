"use client";

import React, { useState, useEffect } from "react";
import {
  X,
  Sparkles,
  Plus,
  AlertCircle,
  Check,
  Loader2,
  User,
  Layers,
} from "lucide-react";
import {
  DashboardService,
  DashboardProduct,
  DashboardOpenUnit,
  DashboardPackage,
} from "@/types/dashboard";
import { openProductUnitAction } from "@/app/dashboard/actions";
import { SelectedPartialUnit } from "./select-partial-units-modal";

interface SelectPackageUnitsModalProps {
  isOpen: boolean;
  onClose: () => void;
  pkg: DashboardPackage;
  services: DashboardService[];
  quantity: number;
  initialSelection?: SelectedPartialUnit[];
  initialStaffName?: string;
  initialStaffAssignments?: Record<string, string>;
  availableProducts: DashboardProduct[];
  onConfirm: (
    selectedUnits: SelectedPartialUnit[],
    primaryStaffName: string,
    staffAssignments: Record<string, string>
  ) => void;
  onRefreshProducts: () => Promise<void>;
}

const EMPTY_SELECTION: SelectedPartialUnit[] = [];
const EMPTY_ASSIGNMENTS: Record<string, string> = {};

export function SelectPackageUnitsModal({
  isOpen,
  onClose,
  pkg,
  services,
  quantity,
  initialSelection = EMPTY_SELECTION,
  initialStaffName = "",
  initialStaffAssignments = EMPTY_ASSIGNMENTS,
  availableProducts,
  onConfirm,
  onRefreshProducts,
}: SelectPackageUnitsModalProps) {
  const initialUniqueStaff = Array.from(
    new Set(Object.values(initialStaffAssignments || {}).filter(Boolean))
  );
  const initialHasComma = Boolean(initialStaffName && initialStaffName.includes(","));
  const initialHasMultiple = initialUniqueStaff.length > 1 || initialHasComma;

  const buildInitialAssignments = () => {
    if (initialStaffAssignments && Object.keys(initialStaffAssignments).length > 0) {
      return initialStaffAssignments;
    }
    if (initialStaffName && initialStaffName.includes(",")) {
      const parts = initialStaffName.split(",").map((s) => s.trim()).filter(Boolean);
      const res: Record<string, string> = {};
      (pkg.services || []).forEach((s, idx) => {
        if (parts[idx]) res[s.serviceId] = parts[idx];
      });
      return res;
    }
    return EMPTY_ASSIGNMENTS;
  };

  const [commonStaffName, setCommonStaffName] = useState(
    () => (initialHasComma ? "" : (initialStaffName || (initialUniqueStaff.length === 1 ? initialUniqueStaff[0] : "")))
  );
  const [applySameStaff, setApplySameStaff] = useState(!initialHasMultiple);
  const [staffAssignments, setStaffAssignments] = useState<Record<string, string>>(
    buildInitialAssignments
  );
  const [selectedUnits, setSelectedUnits] = useState<SelectedPartialUnit[]>(
    () => initialSelection || EMPTY_SELECTION
  );
  const [openingProductId, setOpeningProductId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Sync state if modal reopens
  const prevOpenRef = React.useRef(isOpen);
  useEffect(() => {
    if (isOpen && !prevOpenRef.current) {
      const hasComma = Boolean(initialStaffName && initialStaffName.includes(","));
      const unique = Array.from(
        new Set(Object.values(initialStaffAssignments || {}).filter(Boolean))
      );
      const hasMultiple = unique.length > 1 || hasComma;
      setCommonStaffName(hasComma ? "" : (initialStaffName || (unique.length === 1 ? unique[0] : "")));
      
      let initAssignments = initialStaffAssignments || EMPTY_ASSIGNMENTS;
      if (hasComma && Object.keys(initAssignments).length === 0) {
        const parts = (initialStaffName || "").split(",").map((s) => s.trim()).filter(Boolean);
        const map: Record<string, string> = {};
        (pkg.services || []).forEach((s, idx) => {
          if (parts[idx]) map[s.serviceId] = parts[idx];
        });
        initAssignments = map;
      }
      setStaffAssignments(initAssignments);
      setSelectedUnits(initialSelection || EMPTY_SELECTION);
      setApplySameStaff(!hasMultiple);
      setErrorMsg(null);
    }
    prevOpenRef.current = isOpen;
  }, [isOpen, initialStaffName, initialStaffAssignments, initialSelection, pkg.services]);

  if (!isOpen) return null;

  // Resolve bundled full services from catalog
  const bundledServices = (pkg.services || []).map((sItem, index) => {
    const full = services.find((s) => s.id === sItem.serviceId);
    const partialProducts = (full?.products || []).filter(
      (p) => p.usageType === "partial"
    );
    return {
      index,
      serviceId: sItem.serviceId,
      name: sItem.name || full?.name || `Service #${index + 1}`,
      fullService: full,
      partialProducts,
    };
  });

  const getEffectiveStaff = (serviceId: string) => {
    if (applySameStaff) {
      return commonStaffName.trim();
    }
    return (staffAssignments[serviceId] || "").trim();
  };

  const handleStaffChangeForService = (serviceId: string, val: string) => {
    setStaffAssignments((prev) => ({
      ...prev,
      [serviceId]: val,
    }));
  };

  const isUnitSelected = (
    serviceId: string,
    productId: string,
    unitId: string
  ) => {
    return selectedUnits.some(
      (u) =>
        u.productId === productId &&
        u.unitId === unitId &&
        (!u.serviceId || u.serviceId === serviceId)
    );
  };

  const handleToggleUnit = (
    serviceId: string,
    serviceName: string,
    prod: DashboardProduct,
    unit: DashboardOpenUnit
  ) => {
    setErrorMsg(null);
    const prodId = String(prod.id);
    const unitId = unit.id;

    setSelectedUnits((prev) => {
      const exists = prev.some(
        (u) =>
          u.productId === prodId &&
          u.unitId === unitId &&
          u.serviceId === serviceId
      );

      if (exists) {
        return prev.filter(
          (u) =>
            !(
              u.productId === prodId &&
              u.unitId === unitId &&
              u.serviceId === serviceId
            )
        );
      } else {
        const staff = getEffectiveStaff(serviceId);
        return [
          ...prev,
          {
            qtyIndex: 0,
            serviceId,
            serviceName,
            productId: prodId,
            productName: prod.name,
            unitId,
            unitNumber: unit.unitNumber,
            staffName: staff || undefined,
          },
        ];
      }
    });
  };

  const handleOpenNewUnit = async (
    serviceId: string,
    serviceName: string,
    product: DashboardProduct
  ) => {
    const prodId = String(product.id);
    const sealedStock = product.stock ?? product.sell ?? 0;
    if (sealedStock <= 0) {
      setErrorMsg(`No sealed stock available to open for ${product.name}`);
      return;
    }

    setOpeningProductId(prodId);
    setErrorMsg(null);

    try {
      const res = await openProductUnitAction({
        productId: prodId,
        purchaseCost: product.purchaseCost || 0,
      });

      if (res.success && res.newUnit) {
        await onRefreshProducts();
        const newUnitId = res.newUnit.id;
        const newUnitNum = res.newUnit.unitNumber;
        const staff = getEffectiveStaff(serviceId);

        setSelectedUnits((prev) => [
          ...prev,
          {
            qtyIndex: 0,
            serviceId,
            serviceName,
            productId: prodId,
            productName: product.name,
            unitId: newUnitId,
            unitNumber: newUnitNum,
            staffName: staff || undefined,
          },
        ]);
      } else {
        setErrorMsg(res.error || "Failed to open new unit");
      }
    } catch {
      setErrorMsg("Network error when opening new unit.");
    } finally {
      setOpeningProductId(null);
    }
  };

  const handleConfirm = () => {
    // Validate: each service with partial products must have at least one unit selected
    for (const bSvc of bundledServices) {
      if (bSvc.partialProducts.length > 0) {
        const hasSelection = selectedUnits.some(
          (u) => u.serviceId === bSvc.serviceId
        );
        if (!hasSelection) {
          setErrorMsg(
            `Please select an open product unit for service "${bSvc.name}".`
          );
          return;
        }
      }
    }

    setErrorMsg(null);

    // Build finalized assignments and attach staff to each unit
    const finalAssignments: Record<string, string> = {};
    for (const bSvc of bundledServices) {
      const staff = getEffectiveStaff(bSvc.serviceId);
      if (staff) {
        finalAssignments[bSvc.serviceId] = staff;
      }
    }

    const trimmedCommonStaff = commonStaffName.trim();
    const finalUnits = selectedUnits.map((u) => {
      const sId = u.serviceId || "";
      const unitStaff = finalAssignments[sId] || trimmedCommonStaff || undefined;
      return {
        ...u,
        staffName: unitStaff,
      };
    });

    // Primary staff label: if common staff entered, use it; otherwise join unique staff
    const uniqueStaff = Array.from(
      new Set(Object.values(finalAssignments).filter(Boolean))
    );
    const primaryStaff =
      trimmedCommonStaff ||
      (uniqueStaff.length > 0 ? uniqueStaff.join(", ") : "");

    onConfirm(finalUnits, primaryStaff, finalAssignments);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[85] flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in-50">
      <div className="w-full max-w-xl bg-galla-surface border border-galla-line rounded-[8px] shadow-2xl flex flex-col max-h-[90vh] overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-galla-line bg-galla-paper/50">
          <div className="flex items-center gap-2.5">
            <div className="h-8 w-8 rounded-[6px] bg-amber-50 text-amber-800 border border-amber-200 flex items-center justify-center shadow-2xs">
              <Layers className="h-4.5 w-4.5" />
            </div>
            <div>
              <h3 className="font-semibold text-[14.5px] text-galla-ink flex items-center gap-2">
                <span>Configure Package Units & Staff</span>
                <span className="text-[10px] uppercase font-bold tracking-wider px-1.5 py-0.2 rounded-[4px] bg-amber-100 text-amber-900 border border-amber-300">
                  Package
                </span>
              </h3>
              <p className="text-[11.5px] text-galla-ink-soft">
                <span className="font-medium text-galla-ink">{pkg.name}</span>
                <span> &bull; {bundledServices.length} Bundled Services</span>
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

        {/* Global Staff Assignment Bar */}
        <div className="px-5 py-3 bg-galla-paper/30 border-b border-galla-line space-y-2 shrink-0">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <label className="text-[12px] font-semibold text-galla-ink flex items-center gap-1.5">
              <User className="h-3.5 w-3.5 text-galla-teal" />
              <span>Staff / Stylist Attribution</span>
            </label>
            <label className="flex items-center gap-1.5 text-[11.5px] text-galla-ink-soft cursor-pointer select-none">
              <input
                type="checkbox"
                checked={applySameStaff}
                onChange={(e) => setApplySameStaff(e.target.checked)}
                className="h-3.5 w-3.5 rounded-[3px] border-galla-line text-galla-teal focus:ring-galla-teal"
              />
              <span>Same staff for all services</span>
            </label>
          </div>

          {applySameStaff && (
            <div className="relative animate-in fade-in-50">
              <div className="absolute inset-y-0 left-0 pl-2.5 flex items-center pointer-events-none text-galla-ink-soft">
                <User className="h-3.5 w-3.5" />
              </div>
              <input
                type="text"
                value={commonStaffName}
                onChange={(e) => setCommonStaffName(e.target.value)}
                placeholder="e.g. Pooja, Sneha (applies to all services)..."
                className="w-full pl-8 pr-3 py-1.5 text-[12.5px] rounded-[5px] border border-galla-line bg-galla-surface text-galla-ink placeholder:text-galla-ink-soft focus:outline-none focus:ring-1.5 focus:ring-galla-teal focus:border-galla-teal transition-all"
              />
            </div>
          )}
        </div>

        {/* Scrollable Services & Products Body */}
        <div className="p-5 overflow-y-auto space-y-5 text-[13px] flex-1">
          {errorMsg && (
            <div className="p-2.5 rounded-[5px] bg-rose-50 border border-rose-200 text-rose-800 text-[12px] flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div className="space-y-4">
            {bundledServices.map((bSvc, sIdx) => {
              const hasPartial = bSvc.partialProducts.length > 0;
              const currentStaff = applySameStaff
                ? commonStaffName
                : staffAssignments[bSvc.serviceId] || "";

              return (
                <div
                  key={bSvc.serviceId || sIdx}
                  className="p-3.5 bg-galla-surface border border-galla-line rounded-[7px] space-y-3 shadow-2xs"
                >
                  {/* Service Header */}
                  <div className="flex items-center justify-between gap-2 border-b border-galla-line/60 pb-2.5">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="h-5 w-5 rounded-full bg-galla-paper border border-galla-line flex items-center justify-center text-[10.5px] font-bold text-galla-ink-soft shrink-0">
                        {sIdx + 1}
                      </span>
                      <span className="font-semibold text-galla-ink text-[13.5px] truncate">
                        {bSvc.name}
                      </span>
                    </div>

                    {bSvc.fullService?.category && (
                      <span className="text-[10.5px] font-medium px-2 py-0.5 rounded-[4px] bg-galla-paper border border-galla-line text-galla-ink-soft shrink-0">
                        {bSvc.fullService.category}
                      </span>
                    )}
                  </div>

                  {/* Partial Products for this Service */}
                  {hasPartial ? (
                    <div className="space-y-2.5 pt-0.5">
                      <div className="text-[11.5px] font-medium text-galla-ink-soft flex items-center gap-1">
                        <Sparkles className="h-3 w-3 text-purple-600" />
                        <span>Select In-Salon Product Unit:</span>
                      </div>

                      {bSvc.partialProducts.map((pItem) => {
                        const prod = availableProducts.find(
                          (p) =>
                            String(p.id) === pItem.productId ||
                            p.name.toLowerCase() === pItem.name.toLowerCase()
                        );
                        const sealedStock = prod?.stock ?? prod?.sell ?? 0;
                        const openUnits = prod?.openUnits || [];
                        const isOpening = openingProductId === String(prod?.id);

                        return (
                          <div
                            key={pItem.productId}
                            className="p-2.5 bg-galla-paper/30 border border-galla-line/80 rounded-[5px] space-y-2"
                          >
                            <div className="flex items-center justify-between flex-wrap gap-1">
                              <span className="font-medium text-galla-ink text-[12.5px]">
                                {pItem.name}
                              </span>
                              <div className="flex items-center gap-1.5 text-[10.5px] text-galla-ink-soft">
                                <span className="bg-purple-50 text-purple-800 px-1.5 py-0.2 rounded-[3px] border border-purple-200 font-medium">
                                  Open: {openUnits.length}
                                </span>
                                <span>&bull;</span>
                                <span className="bg-gray-100 text-gray-700 px-1.5 py-0.2 rounded-[3px] border border-gray-200 font-medium">
                                  Sealed: {sealedStock}
                                </span>
                              </div>
                            </div>

                            {/* Open Units Buttons */}
                            {openUnits.length > 0 ? (
                              <div className="flex flex-wrap gap-1.5 pt-0.5">
                                {openUnits.map((unit) => {
                                  const selected = isUnitSelected(
                                    bSvc.serviceId,
                                    String(prod?.id),
                                    unit.id
                                  );
                                  return (
                                    <button
                                      key={unit.id}
                                      type="button"
                                      onClick={() =>
                                        prod &&
                                        handleToggleUnit(
                                          bSvc.serviceId,
                                          bSvc.name,
                                          prod,
                                          unit
                                        )
                                      }
                                      className={`px-2.5 py-1 rounded-[4px] text-[11.5px] font-medium border flex items-center gap-1.5 transition-all cursor-pointer ${
                                        selected
                                          ? "bg-purple-100/90 text-purple-900 border-purple-400 ring-1 ring-purple-400 font-semibold"
                                          : "bg-galla-surface text-galla-ink border-galla-line hover:border-purple-300"
                                      }`}
                                    >
                                      <span>
                                        {prod?.name || pItem.name} #{unit.unitNumber}
                                      </span>
                                      <span className="text-[10px] text-galla-ink-soft font-normal">
                                        ({unit.customerCount || 0} clients)
                                      </span>
                                      {selected && (
                                        <Check className="h-3 w-3 text-purple-700 shrink-0" />
                                      )}
                                    </button>
                                  );
                                })}

                                {sealedStock > 0 && prod && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleOpenNewUnit(
                                        bSvc.serviceId,
                                        bSvc.name,
                                        prod
                                      )
                                    }
                                    disabled={isOpening}
                                    className="px-2 py-1 rounded-[4px] text-[11px] font-medium border border-dashed border-purple-300 text-purple-700 hover:bg-purple-50 transition-colors flex items-center gap-1 cursor-pointer disabled:opacity-50"
                                  >
                                    {isOpening ? (
                                      <Loader2 className="h-2.5 w-2.5 animate-spin" />
                                    ) : (
                                      <Plus className="h-2.5 w-2.5" />
                                    )}
                                    <span>Open Unit</span>
                                  </button>
                                )}
                              </div>
                            ) : sealedStock > 0 && prod ? (
                              <div className="flex items-center justify-between p-2 bg-amber-50/70 border border-amber-200/80 rounded-[4px]">
                                <span className="text-[11px] text-amber-900">
                                  No units open ({sealedStock} sealed in stock)
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleOpenNewUnit(
                                      bSvc.serviceId,
                                      bSvc.name,
                                      prod
                                    )
                                  }
                                  disabled={isOpening}
                                  className="px-2 py-0.5 bg-galla-teal text-white rounded-[3px] text-[11px] font-medium hover:opacity-95 transition-opacity flex items-center gap-1 cursor-pointer disabled:opacity-50 shrink-0"
                                >
                                  {isOpening ? (
                                    <Loader2 className="h-2.5 w-2.5 animate-spin" />
                                  ) : (
                                    <Plus className="h-2.5 w-2.5" />
                                  )}
                                  <span>Open New Unit</span>
                                </button>
                              </div>
                            ) : (
                              <div className="p-1.5 bg-rose-50 border border-rose-200 rounded-[4px] text-[11px] text-rose-800 font-medium flex items-center gap-1.5">
                                <AlertCircle className="h-3 w-3 text-rose-600 shrink-0" />
                                <span>Out of stock (0 open units, 0 sealed stock)</span>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="py-1 text-[11.5px] text-galla-ink-soft italic">
                      No salon-use product units required for this service.
                    </div>
                  )}

                  {/* Individual Staff Input if applySameStaff is false and (not a partial product service OR product unit is checked) */}
                  {!applySameStaff &&
                    (!hasPartial ||
                      selectedUnits.some(
                        (u) => u.serviceId === bSvc.serviceId
                      )) && (
                      <div className="pt-1 border-t border-galla-line/50 flex items-center gap-2 animate-in fade-in-50">
                        <span className="text-[11.5px] font-medium text-galla-ink-soft shrink-0">
                          Staff for this service:
                        </span>
                        <input
                          type="text"
                          value={currentStaff}
                          onChange={(e) =>
                            handleStaffChangeForService(
                              bSvc.serviceId,
                              e.target.value
                            )
                          }
                          placeholder="e.g. Pooja, Sneha..."
                          className="flex-1 px-2.5 py-1 text-[12px] rounded-[4px] border border-galla-line bg-galla-surface text-galla-ink placeholder:text-galla-ink-soft focus:outline-none focus:ring-1 focus:ring-galla-teal"
                        />
                      </div>
                    )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-5 py-3 border-t border-galla-line bg-galla-paper/30 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 border border-galla-line rounded-[5px] text-[12.5px] font-medium text-galla-ink hover:bg-galla-paper transition-colors cursor-pointer"
          >
            Cancel
          </button>

          <div className="flex items-center gap-3">
            {selectedUnits.length > 0 && (
              <span className="text-[11.5px] text-galla-ink-soft">
                {selectedUnits.length}{" "}
                {selectedUnits.length === 1 ? "unit" : "units"} selected
              </span>
            )}
            <button
              type="button"
              onClick={handleConfirm}
              className="px-4 py-1.5 bg-galla-teal text-white rounded-[5px] text-[12.5px] font-semibold hover:opacity-95 transition-opacity cursor-pointer shadow-2xs"
            >
              Confirm Package Selection
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
