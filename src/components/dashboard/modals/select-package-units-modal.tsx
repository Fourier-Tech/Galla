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
  Scissors,
} from "lucide-react";
import {
  DashboardService,
  DashboardProduct,
  DashboardOpenUnit,
  DashboardPackage,
} from "@/types/dashboard";
import { openProductUnitAction } from "@/app/dashboard/actions";
import { markLocalMutation } from "@/lib/realtime/mutation-guard";
import { useUiLayer } from "@/lib/ui/layer-stack";
import { SelectedPartialUnit } from "./select-partial-units-modal";

export interface ServiceUnitsItem {
  key: string;
  serviceId: string;
  name: string;
  quantity?: number;
  service?: DashboardService;
  initialStaffName?: string;
  initialUnits?: SelectedPartialUnit[];
}

interface ResolvedServiceEntry {
  key: string;
  serviceId: string;
  name: string;
  quantity: number;
  fullService?: DashboardService;
  partialProducts: Array<{
    productId: string;
    name: string;
    usageType?: "one_time" | "partial";
  }>;
}

interface InternalSelectedUnit {
  entryKey: string;
  unit: SelectedPartialUnit;
}

interface StaffNameInputProps {
  value: string;
  onChange: (val: string) => void;
  placeholder: string;
  suggestions: string[];
  showLeadingIcon?: boolean;
  inputClassName: string;
  wrapperClassName?: string;
}

function StaffNameInput({
  value,
  onChange,
  placeholder,
  suggestions,
  showLeadingIcon = false,
  inputClassName,
  wrapperClassName = "",
}: StaffNameInputProps) {
  const [isFocused, setIsFocused] = useState(false);

  const normalizedQuery = value.trim().toLowerCase();
  const filteredSuggestions = suggestions.filter((name) =>
    normalizedQuery ? name.toLowerCase().includes(normalizedQuery) : true
  );
  const isExactSingleMatch =
    filteredSuggestions.length === 1 &&
    filteredSuggestions[0].toLowerCase() === normalizedQuery;
  const showDropdown =
    isFocused && filteredSuggestions.length > 0 && !isExactSingleMatch;

  return (
    <div className={`relative ${wrapperClassName}`}>
      {showLeadingIcon && (
        <div className="absolute inset-y-0 left-0 pl-2.5 flex items-center pointer-events-none text-galla-ink-soft">
          <User className="h-3.5 w-3.5" />
        </div>
      )}
      <input
        type="text"
        value={value}
        onFocus={() => setIsFocused(true)}
        onBlur={() => setIsFocused(false)}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            setIsFocused(false);
          }
        }}
        onChange={(e) => {
          onChange(e.target.value);
          setIsFocused(true);
        }}
        placeholder={placeholder}
        autoComplete="off"
        className={inputClassName}
      />

      {showDropdown && (
        <div className="absolute left-0 right-0 top-full mt-1 z-30 bg-galla-surface border border-galla-line rounded-[5px] shadow-lg max-h-40 overflow-y-auto py-1">
          <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-galla-ink-soft border-b border-galla-line/50">
            Saved Staff Suggestions
          </div>
          {filteredSuggestions.map((name) => (
            <button
              key={name}
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                onChange(name);
                setIsFocused(false);
              }}
              className="w-full px-2.5 py-1.5 text-left text-[12px] text-galla-ink hover:bg-galla-teal-soft/60 hover:text-galla-teal flex items-center gap-2 transition-colors cursor-pointer"
            >
              <User className="h-3 w-3 text-galla-ink-soft shrink-0" />
              <span className="truncate font-medium">{name}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

interface ServiceGroupUnitsCoreProps {
  isOpen: boolean;
  onClose: () => void;
  mode: "package" | "services";
  title: string;
  badgeLabel: string;
  subtitle: React.ReactNode;
  confirmLabel: string;
  entries: ResolvedServiceEntry[];
  initialEntries: InternalSelectedUnit[];
  initialAssignments: Record<string, string>;
  initialCommonStaffName: string;
  initialApplySameStaff: boolean;
  resetTriggerKey: string;
  availableProducts: DashboardProduct[];
  staffSuggestions?: string[];
  staffOnly?: boolean;
  onConfirmResult: (result: {
    finalUnits: SelectedPartialUnit[];
    unitsByKey: Record<string, SelectedPartialUnit[]>;
    staffAssignments: Record<string, string>;
    primaryStaff: string;
  }) => void;
  onRefreshProducts: () => Promise<void>;
}

function ServiceGroupUnitsModalCore({
  isOpen,
  onClose,
  mode,
  title,
  badgeLabel,
  subtitle,
  confirmLabel,
  entries,
  initialEntries,
  initialAssignments,
  initialCommonStaffName,
  initialApplySameStaff,
  resetTriggerKey,
  availableProducts,
  staffSuggestions = [],
  staffOnly = false,
  onConfirmResult,
  onRefreshProducts,
}: ServiceGroupUnitsCoreProps) {
  const uniqueSuggestions = Array.from(
    new Set(staffSuggestions.map((s) => s.trim()).filter(Boolean))
  );
  const [commonStaffName, setCommonStaffName] = useState(initialCommonStaffName);
  const [applySameStaff, setApplySameStaff] = useState(initialApplySameStaff);
  const [staffAssignments, setStaffAssignments] =
    useState<Record<string, string>>(initialAssignments);
  const [selectedEntries, setSelectedEntries] =
    useState<InternalSelectedUnit[]>(initialEntries);
  const [openingProductId, setOpeningProductId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const prevOpenRef = React.useRef(isOpen);
  useEffect(() => {
    if (isOpen && !prevOpenRef.current) {
      setCommonStaffName(initialCommonStaffName);
      setApplySameStaff(initialApplySameStaff);
      setStaffAssignments(initialAssignments);
      setSelectedEntries(initialEntries);
      setErrorMsg(null);
    }
    prevOpenRef.current = isOpen;
  }, [
    isOpen,
    resetTriggerKey,
    initialCommonStaffName,
    initialApplySameStaff,
    initialAssignments,
    initialEntries,
  ]);

  useUiLayer(isOpen, onClose);

  if (!isOpen) return null;

  const handleToggleSameStaff = (checked: boolean) => {
    if (!checked && commonStaffName.trim()) {
      const trimmed = commonStaffName.trim();
      setStaffAssignments((prev) => {
        const next = { ...prev };
        for (const entry of entries) {
          if (!next[entry.key]?.trim()) {
            next[entry.key] = trimmed;
          }
        }
        return next;
      });
    } else if (checked && !commonStaffName.trim()) {
      const firstAssigned = entries
        .map((entry) => staffAssignments[entry.key]?.trim())
        .find(Boolean);
      if (firstAssigned) {
        setCommonStaffName(firstAssigned);
      }
    }
    setApplySameStaff(checked);
  };

  const getEffectiveStaff = (entryKey: string) => {
    if (applySameStaff) {
      return commonStaffName.trim();
    }
    return (staffAssignments[entryKey] || "").trim();
  };

  const handleStaffChangeForService = (entryKey: string, val: string) => {
    setStaffAssignments((prev) => ({
      ...prev,
      [entryKey]: val,
    }));
  };

  const isUnitSelected = (
    entryKey: string,
    productId: string,
    unitId: string
  ) => {
    return selectedEntries.some(
      (item) =>
        item.entryKey === entryKey &&
        item.unit.productId === productId &&
        item.unit.unitId === unitId
    );
  };

  const handleToggleUnit = (
    entry: ResolvedServiceEntry,
    prod: DashboardProduct,
    unit: DashboardOpenUnit
  ) => {
    setErrorMsg(null);
    const prodId = String(prod.id);
    const unitId = unit.id;

    setSelectedEntries((prev) => {
      const exists = prev.some(
        (item) =>
          item.entryKey === entry.key &&
          item.unit.productId === prodId &&
          item.unit.unitId === unitId
      );

      if (exists) {
        return prev.filter(
          (item) =>
            !(
              item.entryKey === entry.key &&
              item.unit.productId === prodId &&
              item.unit.unitId === unitId
            )
        );
      }
      const staff = getEffectiveStaff(entry.key);
      return [
        ...prev,
        {
          entryKey: entry.key,
          unit: {
            qtyIndex: 0,
            serviceId: entry.serviceId,
            serviceName: entry.name,
            productId: prodId,
            productName: prod.name,
            unitId,
            unitNumber: unit.unitNumber,
            staffName: staff || undefined,
          },
        },
      ];
    });
  };

  const handleOpenNewUnit = async (
    entry: ResolvedServiceEntry,
    product: DashboardProduct
  ) => {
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
        const staff = getEffectiveStaff(entry.key);
        setSelectedEntries((prev) => [
          ...prev,
          {
            entryKey: entry.key,
            unit: {
              qtyIndex: 0,
              serviceId: entry.serviceId,
              serviceName: entry.name,
              productId: prodId,
              productName: product.name,
              unitId: res.newUnit!.id,
              unitNumber: res.newUnit!.unitNumber,
              staffName: staff || undefined,
            },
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
    setErrorMsg(null);

    const finalAssignments: Record<string, string> = {};
    for (const entry of entries) {
      const staff = getEffectiveStaff(entry.key);
      if (staff) {
        finalAssignments[entry.key] = staff;
      }
    }

    const trimmedCommonStaff = commonStaffName.trim();
    const unitsByKey: Record<string, SelectedPartialUnit[]> = {};
    const finalUnits: SelectedPartialUnit[] = [];

    if (!staffOnly) {
      for (const item of selectedEntries) {
        const unitStaff =
          finalAssignments[item.entryKey] || trimmedCommonStaff || undefined;
        const cleanUnit: SelectedPartialUnit = {
          ...item.unit,
          staffName: unitStaff,
        };
        finalUnits.push(cleanUnit);
        if (!unitsByKey[item.entryKey]) {
          unitsByKey[item.entryKey] = [];
        }
        unitsByKey[item.entryKey].push(cleanUnit);
      }
    }

    const uniqueStaff = Array.from(
      new Set(Object.values(finalAssignments).filter(Boolean))
    );
    const primaryStaff =
      trimmedCommonStaff ||
      (uniqueStaff.length > 0 ? uniqueStaff.join(", ") : "");

    onConfirmResult({
      finalUnits,
      unitsByKey,
      staffAssignments: finalAssignments,
      primaryStaff,
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[85] flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in-50">
      <div className="w-full max-w-xl bg-galla-surface border border-galla-line rounded-[8px] shadow-2xl flex flex-col max-h-[90dvh] overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-galla-line bg-galla-paper/50">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className={`h-8 w-8 rounded-[6px] border flex items-center justify-center shadow-2xs shrink-0 ${
                mode === "package"
                  ? "bg-amber-50 text-amber-800 border-amber-200"
                  : "bg-galla-teal-soft text-galla-teal border-galla-teal/25"
              }`}
            >
              {mode === "package" ? (
                <Layers className="h-4.5 w-4.5" />
              ) : (
                <Scissors className="h-4 w-4" />
              )}
            </div>
            <div className="min-w-0">
              <h3 className="font-semibold text-[14.5px] text-galla-ink flex items-center gap-2 flex-wrap">
                <span>{title}</span>
                <span
                  className={`text-[10px] uppercase font-bold tracking-wider px-1.5 py-0.2 rounded-[4px] border ${
                    mode === "package"
                      ? "bg-amber-100 text-amber-900 border-amber-300"
                      : "bg-galla-teal-soft text-galla-teal border-galla-teal/30"
                  }`}
                >
                  {badgeLabel}
                </span>
              </h3>
              <p className="text-[11.5px] text-galla-ink-soft truncate">
                {subtitle}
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
        <div className="px-5 py-3 bg-galla-paper/30 border-b border-galla-line space-y-2 shrink-0 relative z-20">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <label className="text-[12px] font-semibold text-galla-ink flex items-center gap-1.5">
              <User className="h-3.5 w-3.5 text-galla-teal" />
              <span>Staff / Stylist Attribution</span>
            </label>
            <label className="flex items-center gap-1.5 text-[11.5px] text-galla-ink-soft cursor-pointer select-none">
              <input
                type="checkbox"
                checked={applySameStaff}
                onChange={(e) => handleToggleSameStaff(e.target.checked)}
                className="h-3.5 w-3.5 rounded-[3px] border-galla-line text-galla-teal focus:ring-galla-teal"
              />
              <span>Same staff for all services</span>
            </label>
          </div>

          {applySameStaff && (
            <StaffNameInput
              value={commonStaffName}
              onChange={setCommonStaffName}
              placeholder="e.g. Pooja, Sneha (applies to all services)..."
              suggestions={uniqueSuggestions}
              showLeadingIcon={true}
              wrapperClassName="animate-in fade-in-50"
              inputClassName="w-full pl-8 pr-3 py-1.5 text-[12.5px] rounded-[5px] border border-galla-line bg-galla-surface text-galla-ink placeholder:text-galla-ink-soft focus:outline-none focus:ring-1.5 focus:ring-galla-teal focus:border-galla-teal transition-all"
            />
          )}
        </div>

        {/* Scrollable Services & Products Body */}
        <div className="p-5 pb-12 overflow-y-auto space-y-5 text-[13px] flex-1">
          {errorMsg && (
            <div className="p-2.5 rounded-[5px] bg-rose-50 border border-rose-200 text-rose-800 text-[12px] flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
              <span>{errorMsg}</span>
            </div>
          )}

          {staffOnly && (
            <div className="p-2.5 rounded-[5px] bg-amber-50/70 border border-amber-200 text-[12px] text-amber-900">
              Product units will be selected and deducted when this advance booking is completed.
            </div>
          )}

          <div className="space-y-4">
            {entries.map((bSvc, sIdx) => {
              const hasPartial = bSvc.partialProducts.length > 0;
              const currentStaff = applySameStaff
                ? commonStaffName
                : staffAssignments[bSvc.key] || "";

              return (
                <div
                  key={bSvc.key || sIdx}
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
                      {bSvc.quantity > 1 && (
                        <span className="text-[11px] font-semibold px-1.5 py-0.2 rounded-[4px] bg-galla-paper border border-galla-line text-galla-ink shrink-0">
                          ×{bSvc.quantity}
                        </span>
                      )}
                    </div>

                    {bSvc.fullService?.category && (
                      <span className="text-[10.5px] font-medium px-2 py-0.5 rounded-[4px] bg-galla-paper border border-galla-line text-galla-ink-soft shrink-0">
                        {bSvc.fullService.category}
                      </span>
                    )}
                  </div>

                  {/* Partial Products for this Service */}
                  {!staffOnly && hasPartial ? (
                    <div className="space-y-2.5 pt-0.5">
                      <div className="text-[11.5px] font-medium text-galla-ink-soft flex items-center gap-1">
                        <Sparkles className="h-3 w-3 text-purple-600" />
                        <span>Select In-Salon Product Unit (Optional):</span>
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

                            {openUnits.length > 0 ? (
                              <div className="flex flex-wrap gap-1.5 pt-0.5">
                                {openUnits.map((unit) => {
                                  const selected = isUnitSelected(
                                    bSvc.key,
                                    String(prod?.id),
                                    unit.id
                                  );
                                  return (
                                    <button
                                      key={unit.id}
                                      type="button"
                                      onClick={() =>
                                        prod && handleToggleUnit(bSvc, prod, unit)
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
                                    onClick={() => handleOpenNewUnit(bSvc, prod)}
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
                                  onClick={() => handleOpenNewUnit(bSvc, prod)}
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
                  ) : !staffOnly ? (
                    <div className="py-1 text-[11.5px] text-galla-ink-soft italic">
                      No salon-use product units required for this service.
                    </div>
                  ) : null}

                  {/* Individual Staff Input when applying per-service staff */}
                  {!applySameStaff && (
                    <div className="pt-1 border-t border-galla-line/50 flex items-center gap-2 animate-in fade-in-50">
                      <span className="text-[11.5px] font-medium text-galla-ink-soft shrink-0">
                        Staff for this service:
                      </span>
                      <StaffNameInput
                        value={currentStaff}
                        onChange={(val) =>
                          handleStaffChangeForService(bSvc.key, val)
                        }
                        placeholder="e.g. Pooja, Sneha..."
                        suggestions={uniqueSuggestions}
                        wrapperClassName="flex-1"
                        inputClassName="w-full px-2.5 py-1 text-[12px] rounded-[4px] border border-galla-line bg-galla-surface text-galla-ink placeholder:text-galla-ink-soft focus:outline-none focus:ring-1 focus:ring-galla-teal"
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-2 px-5 py-3 border-t border-galla-line bg-galla-paper/30 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 border border-galla-line rounded-[5px] text-[12.5px] font-medium text-galla-ink hover:bg-galla-paper transition-colors cursor-pointer"
          >
            Cancel
          </button>

          <div className="flex items-center gap-3">
            {selectedEntries.length > 0 && (
              <span className="text-[11.5px] text-galla-ink-soft">
                {selectedEntries.length}{" "}
                {selectedEntries.length === 1 ? "unit" : "units"} selected
              </span>
            )}
            <button
              type="button"
              onClick={handleConfirm}
              className="px-4 py-1.5 bg-galla-teal text-white rounded-[5px] text-[12.5px] font-semibold hover:opacity-95 transition-opacity cursor-pointer shadow-2xs"
            >
              {confirmLabel}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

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
  staffSuggestions?: string[];
  staffOnly?: boolean;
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
  staffSuggestions,
  staffOnly = false,
  onConfirm,
  onRefreshProducts,
}: SelectPackageUnitsModalProps) {
  const entries: ResolvedServiceEntry[] = (pkg.services || []).map((sItem, index) => {
    const full = services.find((s) => s.id === sItem.serviceId);
    const partialProducts = (full?.products || []).filter(
      (p) => p.usageType === "partial"
    );
    return {
      key: sItem.serviceId || String(index),
      serviceId: sItem.serviceId,
      name: sItem.name || full?.name || `Service #${index + 1}`,
      quantity,
      fullService: full,
      partialProducts,
    };
  });

  const initialUniqueStaff = Array.from(
    new Set(Object.values(initialStaffAssignments || {}).filter(Boolean))
  );
  const initialHasComma = Boolean(initialStaffName && initialStaffName.includes(","));
  const initialHasMultiple = initialUniqueStaff.length > 1 || initialHasComma;

  const initAssignments = (() => {
    if (initialStaffAssignments && Object.keys(initialStaffAssignments).length > 0) {
      return initialStaffAssignments;
    }
    if (initialHasComma && initialStaffName) {
      const parts = initialStaffName.split(",").map((s) => s.trim()).filter(Boolean);
      const res: Record<string, string> = {};
      entries.forEach((s, idx) => {
        if (parts[idx]) res[s.key] = parts[idx];
      });
      return res;
    }
    return EMPTY_ASSIGNMENTS;
  })();

  const defaultEntryKey = entries[0]?.key || "";
  const initialEntries: InternalSelectedUnit[] = (initialSelection || EMPTY_SELECTION).map(
    (unit) => {
      const matchingEntry = entries.find((e) => e.serviceId === unit.serviceId);
      return {
        entryKey: matchingEntry?.key || unit.serviceId || defaultEntryKey,
        unit,
      };
    }
  );

  return (
    <ServiceGroupUnitsModalCore
      isOpen={isOpen}
      onClose={onClose}
      mode="package"
      title={
        staffOnly
          ? "Package Services & Staff (Optional)"
          : "Configure Package Services, Units & Staff (Optional)"
      }
      badgeLabel="Package"
      subtitle={
        <>
          <span className="font-medium text-galla-ink">{pkg.name}</span>
          <span> &bull; {entries.length} Bundled Services</span>
          {quantity > 1 && ` (Qty: ${quantity})`}
        </>
      }
      confirmLabel="Confirm Package Selection"
      entries={entries}
      initialEntries={initialEntries}
      initialAssignments={initAssignments}
      initialCommonStaffName={
        initialHasComma
          ? ""
          : initialStaffName ||
            (initialUniqueStaff.length === 1 ? initialUniqueStaff[0] : "")
      }
      initialApplySameStaff={!initialHasMultiple}
      resetTriggerKey={`pkg-${pkg.id}`}
      availableProducts={availableProducts}
      staffSuggestions={staffSuggestions}
      staffOnly={staffOnly}
      onConfirmResult={({ finalUnits, primaryStaff, staffAssignments }) => {
        onConfirm(finalUnits, primaryStaff, staffAssignments);
      }}
      onRefreshProducts={onRefreshProducts}
    />
  );
}

interface SelectServicesUnitsModalProps {
  isOpen: boolean;
  onClose: () => void;
  items: ServiceUnitsItem[];
  availableProducts: DashboardProduct[];
  staffSuggestions?: string[];
  staffOnly?: boolean;
  onConfirm: (
    unitsByKey: Record<string, SelectedPartialUnit[]>,
    staffByKey: Record<string, string>
  ) => void;
  onRefreshProducts: () => Promise<void>;
}

export function SelectServicesUnitsModal({
  isOpen,
  onClose,
  items,
  availableProducts,
  staffSuggestions,
  staffOnly = false,
  onConfirm,
  onRefreshProducts,
}: SelectServicesUnitsModalProps) {
  const entries: ResolvedServiceEntry[] = items.map((item) => {
    const partialProducts = (item.service?.products || []).filter(
      (p) => p.usageType === "partial"
    );
    return {
      key: item.key,
      serviceId: item.serviceId,
      name: item.name,
      quantity: item.quantity || 1,
      fullService: item.service,
      partialProducts,
    };
  });

  const initAssignments: Record<string, string> = {};
  for (const item of items) {
    if (item.initialStaffName?.trim()) {
      initAssignments[item.key] = item.initialStaffName.trim();
    }
  }

  const assignedValues = items
    .map((item) => item.initialStaffName?.trim() || "")
    .filter(Boolean);
  const uniqueStaff = Array.from(new Set(assignedValues));
  const everyServiceSharesOneStaff =
    entries.length > 0 &&
    assignedValues.length === entries.length &&
    uniqueStaff.length === 1;
  const anyServiceUnassignedWithDifferent =
    uniqueStaff.length > 1 ||
    (assignedValues.length > 0 && assignedValues.length < entries.length);

  const initialCommonStaff = everyServiceSharesOneStaff ? uniqueStaff[0] : "";
  const initialApplySameStaff =
    assignedValues.length === 0 ? true : !anyServiceUnassignedWithDifferent;

  const initialEntries: InternalSelectedUnit[] = items.flatMap((item) =>
    (item.initialUnits || []).map((unit) => ({
      entryKey: item.key,
      unit: {
        ...unit,
        serviceId: unit.serviceId || item.serviceId,
        serviceName: unit.serviceName || item.name,
      },
    }))
  );

  return (
    <ServiceGroupUnitsModalCore
      isOpen={isOpen}
      onClose={onClose}
      mode="services"
      title={
        staffOnly
          ? "Services & Staff (Optional)"
          : "Configure Services, Units & Staff (Optional)"
      }
      badgeLabel="Services"
      subtitle={
        <>
          <span className="font-medium text-galla-ink">
            {entries.length} {entries.length === 1 ? "Service" : "Services"}
          </span>
          <span> on bill &bull; Assign staff together or individually</span>
        </>
      }
      confirmLabel="Confirm Services Selection"
      entries={entries}
      initialEntries={initialEntries}
      initialAssignments={initAssignments}
      initialCommonStaffName={initialCommonStaff}
      initialApplySameStaff={initialApplySameStaff}
      resetTriggerKey={`services-${items.map((i) => i.key).join(",")}`}
      availableProducts={availableProducts}
      staffSuggestions={staffSuggestions}
      staffOnly={staffOnly}
      onConfirmResult={({ unitsByKey, staffAssignments }) => {
        onConfirm(unitsByKey, staffAssignments);
      }}
      onRefreshProducts={onRefreshProducts}
    />
  );
}
