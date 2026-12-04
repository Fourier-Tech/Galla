"use client";

import React, {
  useState,
  useEffect,
  useRef,
  useMemo,
  useCallback,
} from "react";
import {
  X,
  Plus,
  Trash2,
  AlertCircle,
  Loader2,
  PackagePlus,
  Building2,
  Check,
  Calendar,
  Sparkles,
  ArrowLeft,
  IndianRupee,
  CheckCircle2,
  Clock,
  ShoppingBag,
  ChevronDown,
} from "lucide-react";
import {
  DashboardProduct,
  DashboardSupplier,
  DashboardPurchaseOrder,
  DashboardExpense,
} from "@/types/dashboard";
import {
  createPurchaseOrderAction,
  completeAdvancePurchaseOrderAction,
  getSuppliersAction,
  getSupplierPendingReplacementsAction,
} from "@/app/dashboard/actions";
import {
  formatRupee,
  formatPhoneNumber,
  formatPhoneInput,
  formatBookingDate,
  formatAppointmentTime,
  formatOrderTime,
  getLocalDateString,
  formatDisplayNumber,
  isFutureTimestamp,
  computeGstPurchasePricing,
  extractGstStateCode,
  getGstStateInfo,
  resolveGstSupplyContext,
  computeGstItemBreakdown,
  round2,
} from "@/lib/utils";
import { ConfirmModal } from "./confirm-modal";
import { DateTimeAutoField } from "./date-time-auto-field";
import { PaymentModeSelect } from "../payment-mode-select";
import { GstBreakdownCard } from "../gst-breakdown-card";

const SETTLEMENT_MODE_OPTIONS = [
  {
    value: "completed",
    label: "Complete",
    sublabel: "Receive stock & pay dealer immediately",
    icon: CheckCircle2,
    badge: "Instant",
  },
  {
    value: "pending",
    label: "Pay Later / Credit",
    sublabel: "Receive stock now, pay balance later",
    icon: Clock,
    badge: "Credit",
  },
  {
    value: "advance",
    label: "Advance Order",
    sublabel: "Partial deposit now, stock arrives later",
    icon: Calendar,
    badge: "Deposit",
  },
] as const;

function SettlementModeSelect({
  value,
  onChange,
  allowAdvance = true,
}: {
  value: "completed" | "pending" | "advance";
  onChange: (val: "completed" | "pending" | "advance") => void;
  allowAdvance?: boolean;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const visibleOptions = allowAdvance
    ? SETTLEMENT_MODE_OPTIONS
    : SETTLEMENT_MODE_OPTIONS.filter((opt) => opt.value !== "advance");

  const selectedOption =
    visibleOptions.find((opt) => opt.value === value) ||
    visibleOptions[0];
  const SelectedIcon = selectedOption.icon;

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setIsOpen(false);
    }
    if (isOpen) {
      document.addEventListener("mousedown", handleClickOutside);
      document.addEventListener("keydown", handleKeyDown);
    }
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen]);

  return (
    <div className="space-y-1.5 w-full relative" ref={containerRef}>
      <label className="block text-[12px] font-medium text-galla-ink">
        Settlement Mode <span className="text-red-500">*</span>
      </label>

      <div className="relative">
        <button
          type="button"
          onClick={() => setIsOpen((prev) => !prev)}
          className={`w-full bg-galla-surface border rounded-[5px] px-3 py-2 text-[13px] font-sans flex items-center justify-between gap-2 transition-all cursor-pointer shadow-2xs select-none ${
            isOpen
              ? "border-galla-teal ring-1 ring-galla-teal"
              : "border-galla-line hover:border-galla-ink-soft/40"
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="h-6 w-6 rounded-[4px] bg-galla-teal-soft/80 border border-galla-teal/20 text-galla-teal flex items-center justify-center shrink-0">
              <SelectedIcon className="h-3.5 w-3.5" />
            </div>
            <div className="flex items-center gap-2 min-w-0 text-left">
              <span className="font-semibold text-galla-ink text-[13px] shrink-0 whitespace-nowrap">
                {selectedOption.label}
              </span>
              <span className="text-[11.5px] text-galla-ink-soft hidden sm:inline truncate min-w-0">
                &bull; {selectedOption.sublabel}
              </span>
            </div>
          </div>
          <ChevronDown
            className={`h-4 w-4 text-galla-ink-soft shrink-0 transition-transform duration-200 ${
              isOpen ? "rotate-180 text-galla-teal" : ""
            }`}
          />
        </button>

        {isOpen && (
          <div className="absolute top-full left-0 right-0 mt-1 bg-galla-surface border border-galla-line rounded-[6px] shadow-xl z-30 overflow-hidden py-1 animate-in fade-in-50 zoom-in-95 duration-100">
            <div className="divide-y divide-galla-line/40">
              {visibleOptions.map((opt) => {
                const Icon = opt.icon;
                const isSelected = opt.value === value;

                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => {
                      onChange(opt.value);
                      setIsOpen(false);
                    }}
                    className={`w-full text-left px-3.5 py-2.5 flex items-center justify-between gap-3 text-[12.5px] transition-colors cursor-pointer ${
                      isSelected
                        ? "bg-galla-teal/10"
                        : "hover:bg-galla-paper/70"
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className={`h-6 w-6 rounded-[4px] flex items-center justify-center shrink-0 ${
                          isSelected
                            ? "bg-galla-teal text-white"
                            : "bg-galla-paper text-galla-ink-soft border border-galla-line"
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span
                            className={`font-semibold text-[13px] ${
                              isSelected ? "text-galla-teal" : "text-galla-ink"
                            }`}
                          >
                            {opt.label}
                          </span>
                          <span className="text-[10.5px] px-1.5 py-0.2 rounded-[4px] font-medium bg-galla-paper border border-galla-line text-galla-ink-soft">
                            {opt.badge}
                          </span>
                        </div>
                        <div className="text-[11px] text-galla-ink-soft truncate">
                          {opt.sublabel}
                        </div>
                      </div>
                    </div>
                    {isSelected && (
                      <Check className="h-4 w-4 text-galla-teal shrink-0 stroke-[2.5]" />
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

interface StockInModalProps {
  isOpen: boolean;
  onClose: () => void;
  products: DashboardProduct[];
  suppliers?: DashboardSupplier[];
  salonGstin?: string;
  salonStateCode?: string;
  advancePO?: DashboardPurchaseOrder | null;
  onStockInSuccess: (
    updatedProducts: DashboardProduct[],
    createdPO?: DashboardPurchaseOrder,
    newExpense?: DashboardExpense,
    updatedSupplier?: DashboardSupplier,
  ) => void;
}

interface StockInItemDraft {
  productId: string;
  productName: string;
  isNewProduct: boolean;
  category: string;
  customCategory: string;
  hsnCode: string;
  quantity: string;
  purchaseCost: string;
  gstPercent: string;
  gstIncluded: boolean;
  expectedSellPrice: string;
  isReplacement?: boolean;
  originalPoId?: string;
}

export function StockInModal({
  isOpen,
  onClose,
  products,
  suppliers = [],
  salonGstin,
  salonStateCode,
  advancePO = null,
  onStockInSuccess,
}: StockInModalProps) {
  const isFulfillingAdvance = Boolean(advancePO && advancePO.stockAllocated === false);
  const wasOpenRef = useRef(false);
  const prevAdvancePoIdRef = useRef<string | null>(null);
  const [supplierName, setSupplierName] = useState("");
  const [supplierPhone, setSupplierPhone] = useState("");
  const [supplierGstin, setSupplierGstin] = useState("");
  const [selectedSupplierId, setSelectedSupplierId] = useState<string | null>(
    null,
  );
  const [internalSuppliers, setInternalSuppliers] = useState<
    DashboardSupplier[]
  >([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const dropdownRef = useRef<HTMLDivElement | null>(null);
  const supplierInputRef = useRef<HTMLInputElement | null>(null);
  const [dealerInvoiceNumber, setDealerInvoiceNumber] = useState("");
  const [isCustomBillDate, setIsCustomBillDate] = useState(false);
  const [customBillDateTime, setCustomBillDateTime] = useState("");

  // Settlement Mode & Payment states
  const [settlementMode, setSettlementMode] = useState<
    "completed" | "pending" | "advance"
  >("completed");
  const [payLaterPaid, setPayLaterPaid] = useState("");
  const [advance, setAdvance] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [expectedDeliveryDate, setExpectedDeliveryDate] = useState("");
  const [deliveryTime, setDeliveryTime] = useState("");
  const [paymentMode, setPaymentMode] = useState<
    "cash" | "upi" | "card" | "bank_transfer"
  >("cash");
  const [notes, setNotes] = useState("");
  const [useSupplierCredit, setUseSupplierCredit] = useState(false);
  const [applyOldDues, setApplyOldDues] = useState(false);
  const [customPayable, setCustomPayable] = useState("");
  const [isEditingPayable, setIsEditingPayable] = useState(false);

  // Preload suppliers once if not passed in props (fallback)
  useEffect(() => {
    if (suppliers.length > 0) return;
    let ignore = false;
    getSuppliersAction()
      .then((res) => {
        if (!ignore && res.success && res.suppliers) {
          setInternalSuppliers(res.suppliers);
        }
      })
      .catch(() => {});
    return () => {
      ignore = true;
    };
  }, [suppliers]);

  const allSuppliers = suppliers.length > 0 ? suppliers : internalSuppliers;

  // Filter suppliers in-memory by name query — identical to customer search in NewOrderModal (0ms, 0 network requests)
  const filteredSuppliers = useMemo(() => {
    const query = supplierName.trim().toLowerCase();
    if (!query || allSuppliers.length === 0) return [];

    return allSuppliers
      .filter(
        (s) =>
          s &&
          s.name &&
          (s.name.toLowerCase().includes(query) ||
            (s.companyName && s.companyName.toLowerCase().includes(query))),
      )
      .slice(0, 5);
  }, [supplierName, allSuppliers]);

  // Warn if phone matches an existing supplier with a different name
  const phoneConflictSupplier = useMemo(() => {
    const digits = supplierPhone.replace(/\D/g, "").slice(-10);
    if (digits.length < 10 || !supplierName.trim()) return null;
    return (
      allSuppliers.find((s) => {
        const sDigits = (s.phone || "").replace(/\D/g, "").slice(-10);
        return (
          sDigits === digits &&
          s.name.trim().toLowerCase() !== supplierName.trim().toLowerCase()
        );
      }) || null
    );
  }, [supplierPhone, supplierName, allSuppliers]);

  // Unique list of categories from active database products
  const availableCategories = useMemo(() => {
    const cats = new Set<string>();
    products.forEach((p) => {
      if (p.category && p.category.trim()) cats.add(p.category.trim());
    });
    return Array.from(cats).sort();
  }, [products]);

  // Click outside listener for suggestions dropdown
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(event.target as Node) &&
        supplierInputRef.current &&
        !supplierInputRef.current.contains(event.target as Node)
      ) {
        setShowSuggestions(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const createInitialDraftItem = useCallback(
    (prodList: DashboardProduct[]): StockInItemDraft => {
      const firstActive = prodList.find((p) => p.isActive !== false);
      if (firstActive) {
        return {
          productId: String(firstActive.id),
          productName: firstActive.name || "",
          isNewProduct: false,
          category: firstActive.category || (availableCategories[0] ?? "General"),
          customCategory: "",
          hsnCode: firstActive.hsnCode || "",
          quantity: "0",
          purchaseCost:
            firstActive.purchaseCost !== undefined &&
            firstActive.purchaseCost !== null
              ? String(firstActive.purchaseCost)
              : "0",
          gstPercent: "0",
          gstIncluded: false,
          expectedSellPrice: firstActive.price ? String(firstActive.price) : "0",
        };
      }
      return {
        productId: "__new__",
        productName: "",
        isNewProduct: true,
        category: availableCategories[0] ?? "General",
        customCategory: "",
        hsnCode: "",
        quantity: "0",
        purchaseCost: "0",
        gstPercent: "0",
        gstIncluded: false,
        expectedSellPrice: "0",
      };
    },
    [availableCategories],
  );

  const [items, setItems] = useState<StockInItemDraft[]>([
    createInitialDraftItem(products),
  ]);

  // Alphabetically sorted catalog products (exclude inactive placeholders unless selected in this PO)
  const sortedProducts = useMemo(() => {
    const selectedIds = new Set(items.map((it) => it.productId));
    return products
      .filter((p) => p.isActive !== false || selectedIds.has(String(p.id)))
      .sort((a, b) =>
        (a.name || "").localeCompare(b.name || "", undefined, {
          sensitivity: "base",
        }),
      );
  }, [products, items]);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const isSubmittingRef = React.useRef(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [pendingDealerReplacements, setPendingDealerReplacements] = useState<
    Array<{
      poId: string;
      purchaseOrderNumber: string;
      productId: string;
      productName: string;
      quantity: number;
      purchaseCost: number;
      returnedAt: string;
    }>
  >([]);
  const [_isLoadingReplacements, setIsLoadingReplacements] = useState(false);

  // Fetch pending dealer replacements when supplier is identified
  useEffect(() => {
    const trimmed = supplierName.trim();
    if (!isOpen || (!trimmed && !selectedSupplierId)) {
      setPendingDealerReplacements([]);
      return;
    }

    let ignore = false;
    setIsLoadingReplacements(true);
    getSupplierPendingReplacementsAction(
      selectedSupplierId || undefined,
      trimmed || undefined,
    )
      .then((res) => {
        if (!ignore && res.success && res.pendingReplacements) {
          setPendingDealerReplacements(res.pendingReplacements);
        } else if (!ignore) {
          setPendingDealerReplacements([]);
        }
      })
      .catch(() => {
        if (!ignore) setPendingDealerReplacements([]);
      })
      .finally(() => {
        if (!ignore) setIsLoadingReplacements(false);
      });

    return () => {
      ignore = true;
    };
  }, [isOpen, selectedSupplierId, supplierName]);

  const handleFillReplacement = (rep: {
    poId: string;
    purchaseOrderNumber: string;
    productId: string;
    productName: string;
    quantity: number;
    purchaseCost: number;
  }) => {
    setErrorMsg(null);
    const matched = products.find(
      (p) =>
        (rep.productId && String(p.id) === rep.productId) ||
        (p.name &&
          p.name.trim().toLowerCase() === rep.productName.trim().toLowerCase()),
    );

    const existingIndex = items.findIndex(
      (it) =>
        (matched && it.productId === String(matched.id)) ||
        it.productName.trim().toLowerCase() ===
          rep.productName.trim().toLowerCase(),
    );

    if (existingIndex >= 0) {
      setItems((prev) =>
        prev.map((it, i) =>
          i === existingIndex
            ? {
                ...it,
                quantity: String(rep.quantity),
                purchaseCost: "0",
                gstPercent: "0",
                gstIncluded: false,
                isReplacement: true,
                originalPoId: rep.poId,
              }
            : it,
        ),
      );
    } else {
      const isFirstItemBlank =
        items.length === 1 &&
        Number(items[0].quantity) === 0 &&
        !items[0].isReplacement;

      const newDraftItem: StockInItemDraft = {
        productId: matched ? String(matched.id) : rep.productId || "__new__",
        productName: matched ? matched.name : rep.productName,
        isNewProduct: !matched,
        category: matched?.category || (availableCategories[0] ?? "General"),
        customCategory: "",
        hsnCode: matched?.hsnCode || "",
        quantity: String(rep.quantity),
        purchaseCost: "0",
        gstPercent: "0",
        gstIncluded: false,
        expectedSellPrice: matched?.price ? String(matched.price) : "0",
        isReplacement: true,
        originalPoId: rep.poId,
      };

      if (isFirstItemBlank) {
        setItems([newDraftItem]);
      } else {
        setItems((prev) => [...prev, newDraftItem]);
      }
    }
  };

  // Reset or prefill form when modal opens (or advancePO changes)
  useEffect(() => {
    if (!isOpen) {
      wasOpenRef.current = false;
      prevAdvancePoIdRef.current = null;
      return;
    }

    const currentAdvanceId = advancePO?.id || null;
    if (wasOpenRef.current && prevAdvancePoIdRef.current === currentAdvanceId) {
      return;
    }
    wasOpenRef.current = true;
    prevAdvancePoIdRef.current = currentAdvanceId;

    setPendingDealerReplacements([]);
    setPayLaterPaid("");
    setAdvance("");
    setPaymentMode("cash");
    setUseSupplierCredit(false);
    setApplyOldDues(false);
    setCustomPayable("");
    setIsEditingPayable(false);
    setErrorMsg(null);
    setShowConfirm(false);

    if (advancePO && advancePO.stockAllocated === false) {
      const matchedSup = advancePO.supplierId
        ? allSuppliers.find((s) => s.id === advancePO.supplierId)
        : undefined;
      setSupplierName(advancePO.supplierName || matchedSup?.name || "");
      setSupplierPhone(advancePO.supplierPhone || matchedSup?.phone || "");
      setSupplierGstin(advancePO.supplierGstin || matchedSup?.gstin || "");
      setSelectedSupplierId(advancePO.supplierId || null);
      setDealerInvoiceNumber(advancePO.dealerInvoiceNumber || "");
      setIsCustomBillDate(false);
      setCustomBillDateTime("");
      setSettlementMode("completed");
      setDueDate(
        advancePO.dueDate ? String(advancePO.dueDate).slice(0, 10) : "",
      );
      setExpectedDeliveryDate(advancePO.expectedDeliveryDate || "");
      setDeliveryTime(advancePO.deliveryTime || "");
      setNotes(advancePO.notes || "");

      const prefilledItems: StockInItemDraft[] = (advancePO.items || []).map(
        (poItem) => {
          const matchedProd = products.find(
            (p) => String(p.id) === String(poItem.productId),
          );
          const qty =
            (poItem.quantityForSell || 0) + (poItem.quantityForUse || 0);
          const gstPct = poItem.gstPercent || 0;
          const gstIncl = Boolean(poItem.gstIncluded);
          const rawInputCost =
            poItem.purchaseCost > 0
              ? gstIncl || gstPct <= 0
                ? poItem.purchaseCost
                : poItem.basePurchaseCost && poItem.basePurchaseCost > 0
                  ? poItem.basePurchaseCost
                  : round2(poItem.purchaseCost / (1 + gstPct / 100))
              : 0;

          return {
            productId: matchedProd ? String(matchedProd.id) : "__new__",
            productName: matchedProd?.name || poItem.productName || "",
            isNewProduct: !matchedProd,
            category:
              matchedProd?.category || (availableCategories[0] ?? "General"),
            customCategory: "",
            hsnCode: poItem.hsnCode || matchedProd?.hsnCode || "",
            quantity: String(qty > 0 ? qty : 1),
            purchaseCost: String(rawInputCost),
            gstPercent: String(gstPct),
            gstIncluded: gstIncl,
            expectedSellPrice: matchedProd?.price
              ? String(matchedProd.price)
              : "0",
            isReplacement: Boolean(poItem.isReplacement),
            originalPoId: poItem.originalPoId,
          };
        },
      );

      setItems(
        prefilledItems.length > 0
          ? prefilledItems
          : [createInitialDraftItem(products)],
      );
    } else {
      setSupplierName("");
      setSupplierPhone("");
      setSupplierGstin("");
      setSelectedSupplierId(null);
      setDealerInvoiceNumber("");
      setIsCustomBillDate(false);
      setCustomBillDateTime("");
      setSettlementMode("completed");
      setDueDate("");
      setExpectedDeliveryDate("");
      setDeliveryTime("");
      setNotes("");
      setItems([createInitialDraftItem(products)]);
    }
  }, [
    isOpen,
    advancePO,
    products,
    allSuppliers,
    availableCategories,
    createInitialDraftItem,
  ]);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && isOpen && !showConfirm) {
        onClose();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, showConfirm, onClose]);

  const handleProductSelect = (index: number, selectedId: string) => {
    if (selectedId === "__new__") {
      setItems((prev) =>
        prev.map((it, i) =>
          i === index
            ? {
                ...it,
                productId: "__new__",
                productName: "",
                isNewProduct: true,
                category: availableCategories[0] ?? "General",
                customCategory: "",
                hsnCode: "",
                expectedSellPrice: "0",
                purchaseCost: "0",
                gstPercent: "0",
                gstIncluded: false,
              }
            : it,
        ),
      );
      return;
    }

    if (selectedId !== "__new__") {
      const alreadySelected = items.some(
        (it, i) => i !== index && it.productId === selectedId,
      );
      if (alreadySelected) {
        setErrorMsg(
          "This product is already added to this purchase order. Please increase its quantity instead.",
        );
        return;
      }
      setErrorMsg(null);
    }

    const matched = products.find((p) => String(p.id) === selectedId);
    if (!matched) return;

    setItems((prev) =>
      prev.map((it, i) =>
        i === index
          ? {
              ...it,
              productId: String(matched.id),
              productName: matched.name,
              isNewProduct: false,
              category:
                matched.category || (availableCategories[0] ?? "General"),
              customCategory: "",
              hsnCode: matched.hsnCode || "",
              expectedSellPrice: matched.price ? String(matched.price) : "0",
              purchaseCost:
                matched.purchaseCost !== undefined &&
                matched.purchaseCost !== null
                  ? String(matched.purchaseCost)
                  : "0",
              gstPercent: "0",
              gstIncluded: false,
            }
          : it,
      ),
    );
  };

  const handleItemFieldChange = <K extends keyof StockInItemDraft>(
    index: number,
    field: K,
    value: StockInItemDraft[K],
  ) => {
    setItems((prev) =>
      prev.map((it, i) => (i === index ? { ...it, [field]: value } : it)),
    );
  };

  const getItemPricing = (it: StockInItemDraft) =>
    computeGstPurchasePricing(
      Number(it.purchaseCost) || 0,
      Number(it.gstPercent) || 0,
      it.gstIncluded,
    );

  const handleAddItem = () => {
    setErrorMsg(null);
    const selectedIds = new Set(
      items.map((it) => it.productId).filter((id) => id && id !== "__new__"),
    );
    const unselectedProd = products.find(
      (p) => p.isActive !== false && !selectedIds.has(String(p.id)),
    );

    if (unselectedProd) {
      setItems((prev) => [
        ...prev,
        {
          productId: String(unselectedProd.id),
          productName: unselectedProd.name || "",
          isNewProduct: false,
          category:
            unselectedProd.category || (availableCategories[0] ?? "General"),
          customCategory: "",
          hsnCode: unselectedProd.hsnCode || "",
          quantity: "0",
          purchaseCost:
            unselectedProd.purchaseCost !== undefined &&
            unselectedProd.purchaseCost !== null
              ? String(unselectedProd.purchaseCost)
              : "0",
          gstPercent: "0",
          gstIncluded: false,
          expectedSellPrice: unselectedProd.price
            ? String(unselectedProd.price)
            : "0",
        },
      ]);
    } else {
      setItems((prev) => [
        ...prev,
        {
          productId: "__new__",
          productName: "",
          isNewProduct: true,
          category: availableCategories[0] ?? "General",
          customCategory: "",
          hsnCode: "",
          quantity: "0",
          purchaseCost: "0",
          gstPercent: "0",
          gstIncluded: false,
          expectedSellPrice: "0",
        },
      ]);
    }
  };

  const handleRemoveItem = (index: number) => {
    if (items.length <= 1) return;
    setItems((prev) => prev.filter((_, i) => i !== index));
  };

  const totalUnits = useMemo(() => {
    return items.reduce((acc, it) => {
      const q = Number(it.quantity) || 0;
      return acc + q;
    }, 0);
  }, [items]);

  const { totalBaseCost, totalGstAmount, totalCalculatedCost } = useMemo(() => {
    let baseSum = 0;
    let totalSum = 0;
    for (const it of items) {
      const q = Number(it.quantity) || 0;
      const pricing = computeGstPurchasePricing(
        Number(it.purchaseCost) || 0,
        Number(it.gstPercent) || 0,
        it.gstIncluded,
      );
      baseSum += q * pricing.baseUnitCost;
      totalSum += q * pricing.effectivePurchaseCost;
    }
    const baseRounded = round2(baseSum);
    const totalRounded = round2(totalSum);
    return {
      totalBaseCost: baseRounded,
      totalGstAmount: Math.max(0, round2(totalRounded - baseRounded)),
      totalCalculatedCost: totalRounded,
    };
  }, [items]);

  const enteredPayLaterPaid = Number(payLaterPaid) || 0;
  const enteredAdvance = Number(advance) || 0;

  const advanceSupplierId = advancePO?.supplierId;
  const matchedSupplier = useMemo(() => {
    if (isFulfillingAdvance && advanceSupplierId) {
      const byId = allSuppliers.find((s) => s.id === advanceSupplierId);
      if (byId) return byId;
    }
    const queryName = supplierName.trim().toLowerCase();
    const queryPhone = supplierPhone.trim();
    if (!queryName) return null;
    return (
      allSuppliers.find(
        (s) =>
          s.name.trim().toLowerCase() === queryName &&
          (!queryPhone ||
            s.phone === queryPhone ||
            s.phone === formatPhoneNumber(queryPhone)),
      ) || null
    );
  }, [
    isFulfillingAdvance,
    advanceSupplierId,
    supplierName,
    supplierPhone,
    allSuppliers,
  ]);

  const gstSummaryBreakdown = useMemo(() => {
    const context = resolveGstSupplyContext({
      supplierGstin: supplierGstin.trim() || matchedSupplier?.gstin,
      salonGstin,
      salonStateCode,
    });

    let cgstTotal = 0;
    let sgstTotal = 0;
    let igstTotal = 0;
    for (const it of items) {
      const q = Number(it.quantity) || 0;
      const pricing = computeGstPurchasePricing(
        Number(it.purchaseCost) || 0,
        Number(it.gstPercent) || 0,
        it.gstIncluded,
      );
      const bd = computeGstItemBreakdown({
        baseUnitCost: pricing.baseUnitCost,
        gstPercent: pricing.gstPercent,
        effectivePurchaseCost: pricing.effectivePurchaseCost,
        quantity: q,
        supplyType: context.supplyType,
      });
      cgstTotal += bd.cgstAmount;
      sgstTotal += bd.sgstAmount;
      igstTotal += bd.igstAmount;
    }

    return {
      context,
      totalCgstAmount: round2(cgstTotal),
      totalSgstAmount: round2(sgstTotal),
      totalIgstAmount: round2(igstTotal),
    };
  }, [items, supplierGstin, matchedSupplier?.gstin, salonGstin, salonStateCode]);

  const supplierDues = Math.max(0, matchedSupplier?.totalPending || 0);
  const supplierCredit = Math.max(
    0,
    (matchedSupplier as any)?.totalCredit || 0,
  );

  // Past dues can only be paid when completing order
  const isOldDuesApplicable =
    settlementMode === "completed" && supplierDues > 0;
  const effectiveApplyOldDues = applyOldDues && isOldDuesApplicable;

  // Supplier credit can be used across ALL settlement modes
  const isSupplierCreditApplicable = supplierCredit > 0;
  const effectiveUseCredit = useSupplierCredit && isSupplierCreditApplicable;

  // Base order total (price of order stays the same)
  const defaultPayable = totalCalculatedCost;
  const effectivePayable =
    customPayable.trim() !== "" && !isNaN(Number(customPayable))
      ? Math.max(0, Number(customPayable))
      : defaultPayable;

  // When completing an advance PO, deduct what was already paid/credited at advance booking
  const advanceAlreadyCovered = isFulfillingAdvance
    ? round2((advancePO?.amountPaid || 0) + (advancePO?.ledgerAdjustment || 0))
    : 0;
  const remainingAfterAdvance = isFulfillingAdvance
    ? Math.max(0, round2(effectivePayable - advanceAlreadyCovered))
    : effectivePayable;
  const overpaidAdvanceCredit = isFulfillingAdvance
    ? Math.max(0, round2(advanceAlreadyCovered - effectivePayable))
    : 0;

  // Credit applies to remaining payable for this order, reducing out-of-pocket payment
  const creditUsed = effectiveUseCredit
    ? round2(Math.min(supplierCredit, remainingAfterAdvance))
    : 0;

  // Balance left to pay for this specific order after advance covered + credit
  const orderRemainingAfterCredit = Math.max(
    0,
    round2(remainingAfterAdvance - creditUsed),
  );

  // Out-of-pocket cash paid right now for this order
  const currentAmountPaid =
    settlementMode === "completed"
      ? orderRemainingAfterCredit
      : settlementMode === "pending"
        ? Math.min(orderRemainingAfterCredit, enteredPayLaterPaid)
        : settlementMode === "advance"
          ? enteredAdvance
          : 0;

  // Past dues to pay alongside this bill
  const oldDuesToPay = effectiveApplyOldDues ? supplierDues : 0;

  // Total cash/UPI to pay right now (this order cash + old dues cash)
  const totalCashToPayNow = round2(currentAmountPaid + oldDuesToPay);

  // Remaining pending amount on THIS bill after advance + credit + cash paid now
  const amountPending = Math.max(
    0,
    round2(remainingAfterAdvance - currentAmountPaid - creditUsed),
  );

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e && e.preventDefault) e.preventDefault();
    setErrorMsg(null);

    const trimmedSupplier = supplierName.trim();
    if (!trimmedSupplier) {
      setErrorMsg("Please enter supplier or distributor name");
      return;
    }

    if (items.length === 0) {
      setErrorMsg("Please add at least one item to this purchase order");
      return;
    }

    // Guard: Prevent duplicate products in the purchase order
    const seenProductKeys = new Map<string, string>();
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      let key = "";
      const displayName = it.productName.trim() || `Item #${i + 1}`;

      if (!it.isNewProduct && it.productId && it.productId !== "__new__") {
        key = `id:${it.productId}`;
      } else if (it.productName.trim()) {
        key = `name:${it.productName.trim().toLowerCase()}`;
      }

      if (key) {
        if (seenProductKeys.has(key)) {
          setErrorMsg(
            `Duplicate product "${displayName}": You cannot enter the same product multiple times in a single PO. Please adjust the quantities in a single row instead.`,
          );
          return;
        }
        seenProductKeys.set(key, displayName);
      }

      // If new product has the same name as an existing active catalog product
      if (it.isNewProduct) {
        if (!it.productName.trim()) {
          setErrorMsg(
            `Item #${i + 1}: Please enter a product name or choose one from Catalog Products`,
          );
          return;
        }
        const matchingExisting = products.find(
          (p) =>
            p.isActive !== false &&
            p.name.trim().toLowerCase() === it.productName.trim().toLowerCase(),
        );
        if (matchingExisting) {
          const existingKey = `id:${matchingExisting.id}`;
          if (seenProductKeys.has(existingKey)) {
            setErrorMsg(
              `Duplicate product "${it.productName.trim()}": Already selected from catalog in another row. Please adjust its quantities instead.`,
            );
            return;
          }
          seenProductKeys.set(existingKey, matchingExisting.name);
        }
      }
    }

    // Validate all items
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (it.isNewProduct) {
        if (!it.productName.trim()) {
          setErrorMsg(
            `Item #${i + 1}: Please enter the name for the new product`,
          );
          return;
        }

        // Check if new product name already exists in inventory (matching Add New Product modal)
        const matchingExisting = products.find(
          (p) =>
            p.isActive !== false &&
            p.name.trim().toLowerCase() === it.productName.trim().toLowerCase(),
        );
        if (matchingExisting) {
          setErrorMsg(
            `Item #${i + 1}: A product with this name already exists ("${matchingExisting.name}"). Please select it from the Catalog Products dropdown instead of adding as new.`,
          );
          return;
        }

        const resolvedCategory =
          it.category === "custom"
            ? it.customCategory.trim()
            : it.category.trim();
        if (!resolvedCategory) {
          setErrorMsg(
            `Item #${i + 1} (${it.productName || "New Product"}): Please select or specify a category`,
          );
          return;
        }
      } else if (!it.productId) {
        setErrorMsg(`Item #${i + 1} has no product selected`);
        return;
      }

      const qty = Number(it.quantity);
      const cost = Number(it.purchaseCost);
      const gstPct = Number(it.gstPercent) || 0;
      const sellPrice = Number(it.expectedSellPrice);

      if (isNaN(qty) || qty <= 0 || !Number.isInteger(qty)) {
        setErrorMsg(
          `Item #${i + 1} (${it.productName || "Product"}): quantity must be at least 1 whole unit`,
        );
        return;
      }

      if (isNaN(cost) || cost < 0) {
        setErrorMsg(
          `Item #${i + 1} (${it.productName || "Product"}): invalid purchase cost`,
        );
        return;
      }

      if (isFulfillingAdvance && !it.isReplacement && cost <= 0) {
        setErrorMsg(
          `Item #${i + 1} (${it.productName || "Product"}): please enter the final purchase price before completing this advance order`,
        );
        return;
      }

      if (isNaN(gstPct) || gstPct < 0 || gstPct > 100) {
        setErrorMsg(
          `Item #${i + 1} (${it.productName || "Product"}): GST % must be between 0 and 100`,
        );
        return;
      }

      if (isNaN(sellPrice) || sellPrice < 0) {
        setErrorMsg(
          `Item #${i + 1} (${it.productName || "Product"}): invalid expected sell price`,
        );
        return;
      }
    }

    // Settlement validations
    if (!isFulfillingAdvance && settlementMode === "advance") {
      if (!expectedDeliveryDate) {
        setErrorMsg(
          "Please select expected arrival date for this advance order",
        );
        return;
      }
    }

    if (
      settlementMode === "pending" &&
      enteredPayLaterPaid > orderRemainingAfterCredit
    ) {
      setErrorMsg(
        `Amount paid now cannot exceed remaining payable amount of ${formatRupee(orderRemainingAfterCredit)}`,
      );
      return;
    }

    if (
      isCustomBillDate &&
      customBillDateTime &&
      isFutureTimestamp(customBillDateTime)
    ) {
      setErrorMsg("Bill date & time cannot be in the future.");
      return;
    }

    setShowConfirm(true);
  };

  const executeStockIn = async () => {
    setShowConfirm(false);
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setIsSubmitting(true);
    setErrorMsg(null);

    try {
      // Use user-entered supplier name; fallback to conflict supplier or empty
      const trimmedSupplier =
        supplierName.trim() || phoneConflictSupplier?.name || "";
      const parsedItems = items.map((it) => {
        const pricing = getItemPricing(it);
        return {
          productId: it.isNewProduct ? undefined : it.productId,
          isNewProduct: it.isNewProduct,
          productName: it.productName.trim(),
          category: it.isNewProduct
            ? (it.category === "custom"
                ? it.customCategory.trim()
                : it.category.trim()) || "General"
            : it.category,
          hsnCode: it.hsnCode.trim().toUpperCase() || undefined,
          quantity: Number(it.quantity),
          quantityForSell: Number(it.quantity),
          quantityForUse: 0,
          purchaseCost: pricing.effectivePurchaseCost,
          basePurchaseCost: pricing.baseUnitCost,
          gstPercent: pricing.gstPercent,
          gstIncluded: it.gstIncluded,
          expectedSellPrice: Number(it.expectedSellPrice),
          isReplacement: it.isReplacement,
          originalPoId: it.originalPoId,
        };
      });

      const invoiceDateIso =
        isCustomBillDate && customBillDateTime
          ? new Date(customBillDateTime).toISOString()
          : new Date().toISOString();

      const res =
        isFulfillingAdvance && advancePO
          ? await completeAdvancePurchaseOrderAction({
              purchaseOrderId: advancePO.id,
              supplierPhone: supplierPhone.trim()
                ? formatPhoneNumber(supplierPhone)
                : undefined,
              supplierGstin: supplierGstin.trim().toUpperCase() || undefined,
              dealerInvoiceNumber: dealerInvoiceNumber.trim() || undefined,
              invoiceDate: invoiceDateIso,
              items: parsedItems,
              settlementMode:
                settlementMode === "pending" ? "pending" : "completed",
              dueDate:
                settlementMode === "pending" && dueDate ? dueDate : undefined,
              paymentMode:
                totalCashToPayNow > 0
                  ? paymentMode
                  : creditUsed > 0 || advanceAlreadyCovered > 0
                    ? "cash"
                    : "credit",
              amountPaid: currentAmountPaid,
              creditUsed: creditUsed > 0 ? creditUsed : undefined,
              oldDuesPaid: oldDuesToPay > 0 ? oldDuesToPay : undefined,
              customTotalAmount:
                customPayable.trim() !== "" ? effectivePayable : undefined,
              notes: notes.trim() || undefined,
            })
          : await createPurchaseOrderAction({
              supplierId: phoneConflictSupplier
                ? phoneConflictSupplier.id
                : selectedSupplierId || undefined,
              supplierName: trimmedSupplier,
              supplierPhone: supplierPhone.trim()
                ? formatPhoneNumber(supplierPhone)
                : undefined,
              supplierGstin: supplierGstin.trim().toUpperCase() || undefined,
              dealerInvoiceNumber: dealerInvoiceNumber.trim() || undefined,
              invoiceDate: invoiceDateIso,
              items: parsedItems,
              settlementMode,
              dueDate:
                settlementMode === "pending" && dueDate ? dueDate : undefined,
              expectedDeliveryDate:
                settlementMode === "advance" && expectedDeliveryDate
                  ? expectedDeliveryDate
                  : undefined,
              deliveryTime:
                settlementMode === "advance" && deliveryTime
                  ? deliveryTime
                  : undefined,
              paymentMode:
                totalCashToPayNow > 0
                  ? paymentMode
                  : creditUsed > 0
                    ? "cash"
                    : "credit",
              amountPaid: currentAmountPaid,
              creditUsed: creditUsed > 0 ? creditUsed : undefined,
              oldDuesPaid: oldDuesToPay > 0 ? oldDuesToPay : undefined,
              customTotalAmount:
                customPayable.trim() !== "" ? effectivePayable : undefined,
              ledgerAdjustment: creditUsed > 0 ? creditUsed : undefined,
              notes: notes.trim() || undefined,
            });

      if (res.success && res.updatedProducts) {
        onStockInSuccess(
          res.updatedProducts,
          res.purchaseOrder,
          res.newExpense,
          res.updatedSupplier,
        );
        onClose();
      } else {
        setErrorMsg(res.error || "Failed to record purchase entry");
      }
    } catch {
      setErrorMsg("Network error occurred during purchase entry");
    } finally {
      isSubmittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  if (!isOpen) return null;
  return (
    <div
      role="region"
      aria-label="Stock In (Purchase Order)"
      className="fixed inset-0 z-50 bg-galla-paper flex flex-col overflow-y-auto"
    >
      {/* Top Header (Sticky) */}
      <header className="sticky top-0 z-30 bg-galla-surface border-b border-galla-line px-5 sm:px-8 py-3.5 flex items-center justify-between shadow-2xs shrink-0">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="h-9 w-9 rounded-[6px] bg-galla-surface border border-galla-line hover:bg-galla-paper flex items-center justify-center text-galla-ink shadow-2xs transition-all cursor-pointer shrink-0 disabled:opacity-50"
            title="Back to inventory"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div className="flex items-center gap-2">
            <div className="p-1.5 rounded-[5px] bg-galla-teal-soft text-galla-teal">
              <PackagePlus className="h-4 w-4" />
            </div>
            <h1 className="text-[16px] font-bold text-galla-ink">
              {isFulfillingAdvance && advancePO
                ? `Complete Advance Order #${formatDisplayNumber(advancePO.purchaseOrderNumber)}`
                : "Stock In (Purchase Order)"}
            </h1>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          disabled={isSubmitting}
          className="h-9 w-9 rounded-[6px] bg-galla-surface border border-galla-line hover:bg-galla-paper flex items-center justify-center text-galla-ink shadow-2xs transition-all cursor-pointer shrink-0 disabled:opacity-50"
          title="Close"
        >
          <X className="h-4 w-4" />
        </button>
      </header>

      {/* Global Error Banner */}
      {errorMsg && (
        <div className="max-w-7xl w-full mx-auto px-4 sm:px-6 pt-4">
          <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-[12.5px] rounded-[6px] flex items-center justify-between gap-2 shadow-2xs">
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
            <button
              type="button"
              onClick={() => setErrorMsg(null)}
              className="text-red-600 hover:text-red-800 p-0.5 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* Bill-Like Vertical Flow: Sections 1 & 2 Full Width, Section 3 + PO Summary Side-by-Side Below */}
      <div className="max-w-7xl w-full mx-auto p-4 sm:p-6 space-y-6 pb-20 flex-1">
        {/* Expected Advance Order Banner (When Receiving Delivery) */}
        {isFulfillingAdvance && advancePO && (
          <div className="p-4 rounded-[8px] border border-galla-brass/40 bg-galla-brass-soft/40 space-y-2.5 shadow-2xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Calendar className="h-4 w-4 text-galla-brass shrink-0" />
                <span className="font-bold text-[13.5px] text-galla-ink">
                  Expected Advance Order #{formatDisplayNumber(advancePO.purchaseOrderNumber)}
                </span>
                <span className="text-[11px] font-semibold px-2 py-0.5 rounded-[4px] bg-galla-surface border border-galla-brass/30 text-galla-brass">
                  Advance Paid: {formatRupee(advanceAlreadyCovered)}
                </span>
              </div>
              <div className="text-[12px] text-galla-ink-soft flex flex-wrap items-center gap-2">
                {advancePO.expectedDeliveryDate && (
                  <span>
                    Expected:{" "}
                    <strong className="text-galla-ink">
                      {formatBookingDate(advancePO.expectedDeliveryDate)}
                      {advancePO.deliveryTime
                        ? ` at ${formatAppointmentTime(advancePO.deliveryTime)}`
                        : ""}
                    </strong>
                  </span>
                )}
              </div>
            </div>

            {advancePO.items && advancePO.items.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11.5px] font-medium text-galla-ink-soft mr-1">
                  Originally ordered:
                </span>
                {advancePO.items.map((orig, oIdx) => {
                  const origQty =
                    (orig.quantityForSell || 0) + (orig.quantityForUse || 0);
                  return (
                    <span
                      key={oIdx}
                      className="inline-flex items-center gap-1 text-[11.5px] px-2 py-0.5 rounded-[4px] bg-galla-surface border border-galla-line text-galla-ink"
                    >
                      <span className="font-semibold">{orig.productName}</span>
                      <span className="text-galla-ink-soft tabular-nums">
                        &times;{origQty}
                      </span>
                      <span className="text-[10.5px] text-galla-ink-soft tabular-nums">
                        ({orig.purchaseCost > 0 ? `${formatRupee(orig.purchaseCost)}/pc` : "Price TBD"})
                      </span>
                    </span>
                  );
                })}
              </div>
            )}

            <p className="text-[11.5px] text-galla-ink-soft leading-snug">
              Review what arrived below — you can add/remove items, update quantities, and enter final invoice prices, GST, and bill number before confirming stock arrival.
            </p>
          </div>
        )}

        {/* ====================================================== */}
        {/* SECTION 1 (FULL WIDTH): SUPPLIER & INVOICE DETAILS     */}
        {/* ====================================================== */}
        <section className="bg-galla-surface border border-galla-line rounded-[8px] p-5 shadow-xs space-y-4">
          <div className="flex items-center gap-2">
            <Building2 className="h-4 w-4 text-galla-teal" />
            <h2 className="text-[14px] font-bold text-galla-ink uppercase tracking-wider">
              1. Supplier &amp; Invoice Details
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3.5">
            {/* Supplier Name with Autocomplete */}
            <div className="relative lg:col-span-3">
              <label className="block text-[12px] font-medium text-galla-ink mb-1.5">
                Supplier Name <span className="text-red-600">*</span>
              </label>
              <input
                ref={supplierInputRef}
                type="text"
                autoFocus={!isFulfillingAdvance}
                required
                disabled={isFulfillingAdvance}
                value={supplierName}
                onChange={(e) => {
                  setSupplierName(e.target.value);
                  setSelectedSupplierId(null);
                  setShowSuggestions(true);
                }}
                onFocus={() => {
                  if (!isFulfillingAdvance && supplierName.trim().length > 0)
                    setShowSuggestions(true);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Escape") setShowSuggestions(false);
                }}
                placeholder="Type supplier or distributor..."
                className="w-full bg-galla-surface border border-galla-line rounded-[5px] px-3 py-2 text-[13px] font-medium text-galla-ink placeholder:text-galla-ink-soft/60 focus:outline-none focus:border-galla-teal transition-all shadow-2xs disabled:opacity-70 disabled:bg-galla-paper/60 disabled:cursor-not-allowed"
                autoComplete="off"
              />
              {isFulfillingAdvance && (
                <p className="text-[10.5px] text-galla-ink-soft mt-1">
                  Supplier locked to original advance order
                </p>
              )}

              {/* Suggestions Dropdown */}
              {showSuggestions && filteredSuppliers.length > 0 && (
                <div
                  ref={dropdownRef}
                  className="absolute top-full left-0 z-50 mt-1 w-full sm:w-[320px] min-w-full max-h-56 overflow-y-auto bg-galla-surface border border-galla-line rounded-[5px] shadow-lg divide-y divide-galla-line/60 animate-in fade-in zoom-in-95 duration-100 pb-2.5"
                >
                  <div className="px-3 py-1.5 bg-galla-paper/60 text-[11px] font-semibold text-galla-ink-soft">
                    Existing Suppliers ({filteredSuppliers.length})
                  </div>
                  {filteredSuppliers.map((s) => (
                    <button
                      type="button"
                      key={s.id}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        setSupplierName(s.name);
                        if (s.phone) setSupplierPhone(s.phone);
                        setSupplierGstin(s.gstin || "");
                        setSelectedSupplierId(s.id);
                        setShowSuggestions(false);
                      }}
                      className="w-full text-left px-3.5 py-2.5 hover:bg-galla-paper/80 flex flex-col gap-0.5 cursor-pointer transition-colors group"
                    >
                      <div className="flex items-center gap-1.5 w-full">
                        <Building2 className="h-3.5 w-3.5 text-galla-teal shrink-0" />
                        <span className="text-[13px] font-semibold text-galla-ink group-hover:text-galla-teal transition-colors">
                          {s.name}
                        </span>
                        {s.companyName && (
                          <span className="text-[11.5px] text-galla-ink-soft font-normal">
                            ({s.companyName})
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2 flex-wrap pl-5 text-[12px] text-galla-ink-soft tabular-nums">
                        {s.phone && <span>{s.phone}</span>}
                        {s.gstin && (
                          <span className="font-mono text-[11px] text-galla-teal">
                            GST: {s.gstin}
                          </span>
                        )}
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Dealer Phone */}
            <div className="lg:col-span-2">
              <label className="block text-[12px] font-medium text-galla-ink mb-1.5">
                Dealer Phone
              </label>
              <input
                type="tel"
                autoComplete="off"
                maxLength={15}
                value={supplierPhone}
                onChange={(e) => setSupplierPhone(formatPhoneInput(e.target.value))}
                onBlur={() => {
                  if (supplierPhone.trim())
                    setSupplierPhone(formatPhoneInput(supplierPhone));
                }}
                placeholder="+91 98250 00000"
                className={`w-full bg-galla-surface border rounded-[5px] px-3 py-2 text-[13px] font-medium text-galla-ink placeholder:text-galla-ink-soft/60 focus:outline-none transition-all shadow-2xs ${
                  phoneConflictSupplier
                    ? "border-amber-400 focus:border-amber-500"
                    : "border-galla-line focus:border-galla-teal"
                }`}
              />
              {phoneConflictSupplier && (
                <div className="flex items-start gap-1.5 mt-1.5 p-2 bg-amber-50 border border-amber-200 text-amber-900 text-[11.5px] rounded-[6px] font-sans">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5 text-amber-600" />
                  <div className="leading-tight">
                    <span>This number belongs to </span>
                    <strong>{phoneConflictSupplier.name}</strong>
                    {phoneConflictSupplier.companyName
                      ? ` (${phoneConflictSupplier.companyName})`
                      : ""}
                    . Creating will associate with this supplier.
                    <button
                      type="button"
                      onClick={() => {
                        setSupplierName(phoneConflictSupplier.name);
                        setSupplierGstin(phoneConflictSupplier.gstin || "");
                        setSelectedSupplierId(phoneConflictSupplier.id);
                      }}
                      className="ml-1.5 underline font-semibold text-amber-800 hover:text-amber-950 cursor-pointer"
                    >
                      Keep {phoneConflictSupplier.name}
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Supplier GSTIN (Optional) */}
            <div className="lg:col-span-2">
              <label className="block text-[12px] font-medium text-galla-ink mb-1.5">
                Supplier GSTIN{" "}
                <span className="text-galla-ink-soft/70 font-normal">
                  (Optional)
                </span>
              </label>
              <input
                type="text"
                maxLength={15}
                value={supplierGstin}
                onChange={(e) => setSupplierGstin(e.target.value.toUpperCase())}
                placeholder="e.g. 24AABCU9603R1ZM"
                className="w-full bg-galla-surface border border-galla-line rounded-[5px] px-3 py-2 text-[13px] font-medium text-galla-ink placeholder:text-galla-ink-soft/60 focus:outline-none focus:border-galla-teal transition-all shadow-2xs font-mono uppercase"
              />
              {extractGstStateCode(supplierGstin) && (
                <p className="text-[11px] text-galla-teal font-sans mt-1">
                  State detected:{" "}
                  {getGstStateInfo(extractGstStateCode(supplierGstin))?.name} (
                  {extractGstStateCode(supplierGstin)})
                </p>
              )}
            </div>

            {/* Invoice / Bill Number */}
            <div className="lg:col-span-2">
              <label className="block text-[12px] font-medium text-galla-ink mb-1.5">
                Invoice / Bill #
              </label>
              <input
                type="text"
                value={dealerInvoiceNumber}
                onChange={(e) => setDealerInvoiceNumber(e.target.value)}
                placeholder="e.g. INV-2026-89"
                className="w-full bg-galla-surface border border-galla-line rounded-[5px] px-3 py-2 text-[13px] font-medium text-galla-ink placeholder:text-galla-ink-soft/60 focus:outline-none focus:border-galla-teal transition-all shadow-2xs font-mono"
              />
            </div>

            {/* Bill Date & Time (Editable via Edit button, auto current time by default) */}
            <DateTimeAutoField
              className="sm:col-span-2 lg:col-span-3"
              label="Bill Date & Time"
              autoLabel="Current Date & Time (at entry)"
              resetTitle="Reset to current time at entry"
              isCustom={isCustomBillDate}
              value={customBillDateTime}
              onChange={(custom, val) => {
                setIsCustomBillDate(custom);
                setCustomBillDateTime(val);
              }}
            />
          </div>

          {/* Pending Dealer Replacements Card */}
          {pendingDealerReplacements.length > 0 && (
            <div className="p-3.5 bg-amber-50/80 border border-amber-300 rounded-[6px] space-y-2.5 animate-in fade-in duration-100">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <Sparkles className="h-4 w-4 text-amber-700" />
                  <span className="font-semibold text-[13px] text-amber-900">
                    Pending Dealer Replacements (
                    {pendingDealerReplacements.length})
                  </span>
                </div>
                <span className="text-[11.5px] font-sans text-amber-800">
                  Claim defective pieces back at ₹0 cost
                </span>
              </div>

              <div className="space-y-2">
                {pendingDealerReplacements.map((rep, rIdx) => {
                  const isAlreadyAdded = items.some(
                    (it) =>
                      it.isReplacement &&
                      ((it.productId && it.productId === rep.productId) ||
                        it.productName.trim().toLowerCase() ===
                          rep.productName.trim().toLowerCase()),
                  );

                  return (
                    <div
                      key={rIdx}
                      className="flex items-center justify-between p-2.5 rounded-[6px] bg-white border border-amber-200/80 gap-3"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-sans font-semibold text-[13px] text-galla-ink">
                            {rep.productName}
                          </span>
                          <span className="text-[11px] tabular-nums px-2 py-0.5 rounded-[4px] bg-amber-100 text-amber-900 border border-amber-300 font-medium">
                            {rep.quantity} pcs defective
                          </span>
                          <span className="text-[11.5px] tabular-nums text-galla-ink-soft">
                            From PO #
                            {formatDisplayNumber(rep.purchaseOrderNumber)}
                          </span>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleFillReplacement(rep)}
                        disabled={isAlreadyAdded}
                        className={`shrink-0 px-3 py-1.5 rounded-[5px] font-sans text-[12px] font-semibold transition-all cursor-pointer ${
                          isAlreadyAdded
                            ? "bg-emerald-50 text-emerald-700 border border-emerald-200 cursor-default"
                            : "bg-amber-600 hover:bg-amber-700 text-white shadow-2xs"
                        }`}
                      >
                        {isAlreadyAdded ? (
                          <span className="inline-flex items-center gap-1">
                            <Check className="h-3.5 w-3.5" /> Added (@ ₹0)
                          </span>
                        ) : (
                          <span>+ Fill Replacement (@ ₹0)</span>
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </section>

        {/* ====================================================== */}
        {/* SECTION 2 (FULL WIDTH): BILL-STYLE ITEMS TABLE         */}
        {/* ====================================================== */}
        <section className="bg-galla-surface border border-galla-line rounded-[8px] p-5 shadow-xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <PackagePlus className="h-4 w-4 text-galla-teal" />
              <h2 className="text-[14px] font-bold text-galla-ink uppercase tracking-wider">
                2. Purchase Items &amp; Stock ({items.length})
              </h2>
            </div>
            <span className="text-[12px] text-galla-ink-soft">
              {settlementMode === "advance"
                ? "Pricing & GST are optional for advance orders — leave ₹0 if TBD until delivery arrives"
                : isFulfillingAdvance
                  ? "Confirm arrived items & fill mandatory final purchase prices before completing"
                  : "Enter purchase price & optional GST % (toggle \"GST incl.\" if rate already includes GST)"}
            </span>
          </div>

          <div className="border border-galla-line rounded-[6px] overflow-x-auto">
            <table className="w-full min-w-[960px] lg:table-fixed text-left border-collapse">
              <thead>
                <tr className="bg-galla-paper/80 border-b border-galla-line text-[11px] font-bold text-galla-ink-soft uppercase tracking-wider">
                  <th className="py-2.5 px-2 w-10 text-center">#</th>
                  <th className="py-2.5 px-3 w-auto">Product / Particulars</th>
                  <th className="py-2.5 px-2 w-[84px] whitespace-nowrap">Qty *</th>
                  <th className="py-2.5 px-2 w-[125px] whitespace-nowrap">
                    {settlementMode === "advance"
                      ? "Est. Price (Opt.)"
                      : isFulfillingAdvance
                        ? "Final Price *"
                        : "Purchase Price"}
                  </th>
                  <th className="py-2.5 px-2 w-[78px] whitespace-nowrap">GST %</th>
                  <th className="py-2.5 px-2 w-[110px] whitespace-nowrap">Eff. Cost</th>
                  <th className="py-2.5 px-2 w-[95px] whitespace-nowrap">Sell Price</th>
                  <th className="py-2.5 px-2.5 w-[104px] text-right whitespace-nowrap">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-galla-line/70 bg-galla-surface">
                {items.map((item, idx) => {
                  const qty = Number(item.quantity) || 0;
                  const pricing = getItemPricing(item);
                  const itemTotal = Math.round(qty * pricing.effectivePurchaseCost * 100) / 100;

                  const isDuplicate = items.some(
                    (other, otherIdx) =>
                      otherIdx !== idx &&
                      ((!item.isNewProduct &&
                        !other.isNewProduct &&
                        item.productId === other.productId) ||
                        (Boolean(item.productName.trim()) &&
                          Boolean(other.productName.trim()) &&
                          item.productName.trim().toLowerCase() ===
                            other.productName.trim().toLowerCase())),
                  );

                  const trimmedNewName = item.productName.trim().toLowerCase();
                  const existingInventoryProduct =
                    item.isNewProduct && trimmedNewName && products.length > 0
                      ? products.find(
                          (p) =>
                            p.isActive !== false &&
                            p.name.trim().toLowerCase() === trimmedNewName,
                        )
                      : null;
                  const duplicateWarning = existingInventoryProduct
                    ? "A product with this name already exists."
                    : null;

                  const matched = products.find(
                    (p) => String(p.id) === item.productId,
                  );
                  const isPriceChanged =
                    settlementMode !== "advance" &&
                    !item.isReplacement &&
                    matched &&
                    matched.isActive !== false &&
                    ((matched.price !== undefined &&
                      Number(item.expectedSellPrice) !== matched.price) ||
                      (Number(item.purchaseCost) > 0 &&
                        matched.purchaseCost !== undefined &&
                        pricing.effectivePurchaseCost !== matched.purchaseCost));

                  return (
                    <tr
                      key={idx}
                      className={`align-top transition-colors ${
                        isDuplicate
                          ? "bg-red-50/20"
                          : "hover:bg-galla-paper/20"
                      }`}
                    >
                      {/* # */}
                      <td className="py-3 px-2 text-center">
                        <span className="inline-flex items-center justify-center h-6 w-6 rounded-[4px] bg-galla-paper text-[11.5px] font-bold text-galla-ink-soft border border-galla-line">
                          {idx + 1}
                        </span>
                      </td>

                      {/* Product Selection + Inline Specs / Alerts */}
                      <td className="py-3 px-3 space-y-2">
                        <select
                          value={item.isNewProduct ? "__new__" : item.productId}
                          onChange={(e) =>
                            handleProductSelect(idx, e.target.value)
                          }
                          className={`w-full bg-galla-surface border rounded-[5px] px-2.5 py-1.5 text-[13px] font-medium text-galla-ink focus:outline-none focus:border-galla-teal transition-all cursor-pointer shadow-2xs ${
                            isDuplicate ? "border-red-400" : "border-galla-line"
                          }`}
                        >
                          {sortedProducts.length > 0 && (
                            <optgroup label="Catalog Products">
                              {sortedProducts.map((p) => {
                                const isSelectedElsewhere = items.some(
                                  (other, otherIdx) =>
                                    otherIdx !== idx &&
                                    other.productId === String(p.id),
                                );
                                return (
                                  <option
                                    key={p.id}
                                    value={p.id}
                                    disabled={isSelectedElsewhere}
                                    className={
                                      isSelectedElsewhere
                                        ? "text-galla-ink-soft/40 italic bg-gray-50"
                                        : ""
                                    }
                                  >
                                    {p.name}{" "}
                                    {isSelectedElsewhere
                                      ? "(Already added)"
                                      : `(Stock: ${p.stock ?? p.sell ?? 0} pcs)`}
                                  </option>
                                );
                              })}
                            </optgroup>
                          )}
                          <optgroup label="New Product Entry">
                            <option value="__new__">+ Add New Product...</option>
                          </optgroup>
                        </select>

                        {isDuplicate && (
                          <div className="flex items-center gap-1.5 p-1.5 bg-red-50 border border-red-200 text-red-700 text-[11px] rounded-[5px] font-sans">
                            <AlertCircle className="h-3.5 w-3.5 shrink-0 text-red-600" />
                            <span>Duplicate product: adjust quantity in one row.</span>
                          </div>
                        )}

                        {item.isReplacement && (
                          <div className="flex items-center gap-1.5 px-2 py-1 bg-amber-50 border border-amber-300 rounded-[5px] text-[11px] font-sans text-amber-900 font-semibold">
                            <Sparkles className="h-3.5 w-3.5 text-amber-700 shrink-0" />
                            <span>Dealer Replacement (@ ₹0) — clears defective stock</span>
                          </div>
                        )}

                        {!item.isNewProduct && (
                          <div className="flex items-center gap-2">
                            <span className="text-[11px] font-medium text-galla-ink-soft shrink-0">
                              HSN:
                            </span>
                            <input
                              type="text"
                              maxLength={12}
                              value={item.hsnCode}
                              onChange={(e) =>
                                handleItemFieldChange(
                                  idx,
                                  "hsnCode",
                                  e.target.value.toUpperCase(),
                                )
                              }
                              placeholder="Optional (e.g. 3305)"
                              className="w-36 bg-galla-surface border border-galla-line rounded-[4px] px-2 py-1 text-[11.5px] font-mono uppercase text-galla-ink placeholder:text-galla-ink-soft/50 focus:outline-none focus:border-galla-teal"
                            />
                          </div>
                        )}

                        {item.isNewProduct && (
                          <div className="p-2.5 bg-galla-teal-soft/20 border border-galla-teal/30 rounded-[5px] space-y-2">
                            <div className="flex flex-col sm:flex-row sm:items-start gap-2">
                              <div className="flex-1 min-w-0">
                                <input
                                  type="text"
                                  autoFocus
                                  value={item.productName}
                                  onChange={(e) =>
                                    handleItemFieldChange(
                                      idx,
                                      "productName",
                                      e.target.value,
                                    )
                                  }
                                  placeholder="New product name *"
                                  className={`w-full bg-galla-surface border rounded-[5px] px-2.5 py-1.5 text-[12.5px] text-galla-ink focus:outline-none ${
                                    duplicateWarning
                                      ? "border-amber-400"
                                      : "border-galla-line focus:border-galla-teal"
                                  }`}
                                />
                                {duplicateWarning && (
                                  <div className="font-sans text-[11px] text-amber-800 mt-1 flex items-center justify-between gap-1">
                                    <span>{duplicateWarning}</span>
                                    {existingInventoryProduct && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          handleProductSelect(
                                            idx,
                                            String(existingInventoryProduct.id),
                                          )
                                        }
                                        className="font-semibold underline cursor-pointer shrink-0"
                                      >
                                        Select
                                      </button>
                                    )}
                                  </div>
                                )}
                              </div>

                              <select
                                value={item.category}
                                onChange={(e) =>
                                  handleItemFieldChange(
                                    idx,
                                    "category",
                                    e.target.value,
                                  )
                                }
                                className="w-full sm:w-[168px] shrink-0 bg-galla-surface border border-galla-line rounded-[5px] px-2.5 py-1.5 text-[12.5px] text-galla-ink focus:outline-none focus:border-galla-teal cursor-pointer"
                              >
                                {availableCategories.map((cat) => (
                                  <option key={cat} value={cat}>
                                    {cat}
                                  </option>
                                ))}
                                <option value="custom">+ New Category...</option>
                              </select>
                            </div>

                            <div className="flex flex-col sm:flex-row gap-2">
                              {item.category === "custom" && (
                                <input
                                  type="text"
                                  autoFocus
                                  value={item.customCategory}
                                  onChange={(e) =>
                                    handleItemFieldChange(
                                      idx,
                                      "customCategory",
                                      e.target.value,
                                    )
                                  }
                                  placeholder="Enter new category name *"
                                  className="flex-1 min-w-0 bg-galla-surface border border-galla-line rounded-[5px] px-2.5 py-1.5 text-[12.5px] text-galla-ink focus:outline-none focus:border-galla-teal"
                                />
                              )}
                              <input
                                type="text"
                                maxLength={12}
                                value={item.hsnCode}
                                onChange={(e) =>
                                  handleItemFieldChange(
                                    idx,
                                    "hsnCode",
                                    e.target.value.toUpperCase(),
                                  )
                                }
                                placeholder="HSN code (optional, e.g. 3305)"
                                className={`${
                                  item.category === "custom"
                                    ? "w-full sm:w-[168px] shrink-0"
                                    : "w-full sm:w-52"
                                } bg-galla-surface border border-galla-line rounded-[5px] px-2.5 py-1.5 text-[12px] font-mono uppercase text-galla-ink placeholder:text-galla-ink-soft/60 focus:outline-none focus:border-galla-teal`}
                              />
                            </div>
                          </div>
                        )}

                        {isPriceChanged && (
                          <div className="text-[11px] font-sans text-blue-800 bg-blue-50/80 border border-blue-200/80 px-2 py-1 rounded-[5px]">
                            New price detected — will save as a separate <em>(New)</em> batch.
                          </div>
                        )}
                      </td>

                      {/* Qty */}
                      <td className="py-3 px-2">
                        <div className="relative flex items-center">
                          <input
                            type="number"
                            min="1"
                            step="1"
                            value={item.quantity}
                            onChange={(e) =>
                              handleItemFieldChange(idx, "quantity", e.target.value)
                            }
                            className="w-full bg-galla-surface border border-galla-line rounded-[5px] pl-2 pr-6 py-1.5 text-[13px] font-medium text-galla-ink focus:outline-none focus:border-galla-teal tabular-nums shadow-2xs"
                            placeholder="0"
                          />
                          <span className="absolute right-1.5 text-[10.5px] font-sans text-galla-ink-soft pointer-events-none">
                            pcs
                          </span>
                        </div>
                      </td>

                      {/* Purchase Price + GST Included Checkbox */}
                      <td className="py-3 px-2 space-y-1.5">
                        <div className="relative flex items-center">
                          <IndianRupee className="absolute left-2 h-3.5 w-3.5 text-galla-ink-soft/60 pointer-events-none" />
                          <input
                            type="number"
                            min="0"
                            step="any"
                            value={item.purchaseCost}
                            onChange={(e) =>
                              handleItemFieldChange(
                                idx,
                                "purchaseCost",
                                e.target.value,
                              )
                            }
                            className="w-full bg-galla-surface border border-galla-line rounded-[5px] pl-6 pr-2 py-1.5 text-[13px] font-medium text-galla-ink focus:outline-none focus:border-galla-teal tabular-nums shadow-2xs"
                            placeholder="0"
                          />
                        </div>
                        <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-galla-ink-soft cursor-pointer select-none whitespace-nowrap">
                          <input
                            type="checkbox"
                            checked={item.gstIncluded}
                            onChange={(e) =>
                              handleItemFieldChange(
                                idx,
                                "gstIncluded",
                                e.target.checked,
                              )
                            }
                            className="h-3.5 w-3.5 rounded-[3px] border-galla-line text-galla-teal focus:ring-galla-teal cursor-pointer shrink-0"
                          />
                          <span>GST already incl.</span>
                        </label>
                      </td>

                      {/* GST % */}
                      <td className="py-3 px-2">
                        <div className="relative flex items-center">
                          <input
                            type="number"
                            min="0"
                            max="100"
                            step="any"
                            value={item.gstPercent}
                            onChange={(e) =>
                              handleItemFieldChange(
                                idx,
                                "gstPercent",
                                e.target.value,
                              )
                            }
                            className="w-full bg-galla-surface border border-galla-line rounded-[5px] pl-2 pr-5 py-1.5 text-[13px] font-medium text-galla-ink focus:outline-none focus:border-galla-teal tabular-nums shadow-2xs"
                            placeholder="0"
                          />
                          <span className="absolute right-2 text-[11px] font-sans text-galla-ink-soft pointer-events-none">
                            %
                          </span>
                        </div>
                        {pricing.gstPercent > 0 && (
                          <span className="text-[10px] text-galla-ink-soft block mt-1 tabular-nums whitespace-nowrap">
                            {item.gstIncluded
                              ? `${100 + pricing.gstPercent}% incl.`
                              : `+${pricing.gstPercent}% excl.`}
                          </span>
                        )}
                      </td>

                      {/* Effective Unit Cost */}
                      <td className="py-3 px-2">
                        <div className="px-2 py-1.5 rounded-[5px] bg-galla-paper/60 border border-galla-line/70 text-[13px] font-semibold text-galla-teal tabular-nums">
                          {formatRupee(pricing.effectivePurchaseCost)}
                        </div>
                        {pricing.gstPercent > 0 ? (
                          <span className="text-[10px] leading-tight text-galla-ink-soft block mt-1 tabular-nums">
                            Base {formatRupee(pricing.baseUnitCost)} + {formatRupee(pricing.gstAmountPerUnit)} GST
                          </span>
                        ) : (
                          <span className="text-[10.5px] text-galla-ink-soft block mt-1">
                            Unit landed cost
                          </span>
                        )}
                      </td>

                      {/* Expected Sell Price */}
                      <td className="py-3 px-2">
                        <div className="relative flex items-center">
                          <IndianRupee className="absolute left-2 h-3.5 w-3.5 text-galla-ink-soft/60 pointer-events-none" />
                          <input
                            type="number"
                            min="0"
                            step="any"
                            value={item.expectedSellPrice}
                            onChange={(e) =>
                              handleItemFieldChange(
                                idx,
                                "expectedSellPrice",
                                e.target.value,
                              )
                            }
                            className="w-full bg-galla-surface border border-galla-line rounded-[5px] pl-6 pr-2 py-1.5 text-[13px] font-medium text-galla-ink focus:outline-none focus:border-galla-teal tabular-nums shadow-2xs"
                            placeholder="0"
                          />
                        </div>
                      </td>

                      {/* Amount & Remove */}
                      <td className="py-3 px-2.5 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <span className="font-bold text-[13px] text-galla-ink tabular-nums">
                            {formatRupee(itemTotal)}
                          </span>
                          {items.length > 1 && (
                            <button
                              type="button"
                              onClick={() => handleRemoveItem(idx)}
                              className="p-1 text-galla-ink-soft hover:text-rose-600 transition-colors cursor-pointer shrink-0"
                              title="Remove item"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Bill Table Footer Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <button
              type="button"
              onClick={handleAddItem}
              className="px-4 py-2 rounded-[5px] border border-dashed border-galla-line hover:border-galla-teal text-galla-ink-soft hover:text-galla-teal text-[13px] font-semibold transition-all inline-flex items-center gap-1.5 cursor-pointer bg-galla-paper/20 hover:bg-galla-paper/50"
            >
              <Plus className="h-4 w-4" />
              <span>Add Another Item</span>
            </button>

            <div className="flex flex-wrap items-center gap-4 text-[12.5px]">
              <span className="text-galla-ink-soft">
                Total Units:{" "}
                <strong className="text-galla-ink font-semibold tabular-nums">
                  {totalUnits} pcs
                </strong>
              </span>
              {totalGstAmount > 0 && (
                <>
                  <span className="text-galla-ink-soft">
                    Base:{" "}
                    <strong className="text-galla-ink font-semibold tabular-nums">
                      {formatRupee(totalBaseCost)}
                    </strong>
                  </span>
                  <span className="text-galla-ink-soft">
                    GST:{" "}
                    <strong className="text-amber-800 font-semibold tabular-nums">
                      +{formatRupee(totalGstAmount)}
                    </strong>
                  </span>
                </>
              )}
              <span className="font-bold text-[14px] text-galla-teal tabular-nums">
                Items Total: {formatRupee(totalCalculatedCost)}
              </span>
            </div>
          </div>
        </section>

        {/* ====================================================== */}
        {/* BOTTOM TWO-COLUMN ROW: SECTION 3 + PO SUMMARY          */}
        {/* ====================================================== */}
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_420px] gap-6 items-start">
          {/* Card 3: Settlement Terms & Payment */}
          <section className="bg-galla-surface border border-galla-line rounded-[8px] p-5 shadow-xs space-y-4">
            <h2 className="text-[14px] font-bold text-galla-ink uppercase tracking-wider">
              3. Settlement Terms &amp; Payment
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <SettlementModeSelect
                value={settlementMode}
                onChange={setSettlementMode}
                allowAdvance={!isFulfillingAdvance}
              />

              <PaymentModeSelect
                label={
                  settlementMode === "pending"
                    ? enteredPayLaterPaid > 0
                      ? `Mode of Upfront Payment (${formatRupee(enteredPayLaterPaid)})`
                      : "Mode of Upfront Payment"
                    : settlementMode === "advance"
                      ? `Mode of Advance Payment (${formatRupee(enteredAdvance)})`
                      : "Mode of Payment"
                }
                value={paymentMode}
                onChange={setPaymentMode}
                allowedModes={["cash", "upi", "card", "bank_transfer"]}
              />
            </div>

            {/* Pending / Pay Later Card */}
            {settlementMode === "pending" && (
              <div className="p-4 rounded-[6px] space-y-3 border bg-amber-50/40 border-amber-300/50">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="block text-[12px] font-medium text-galla-ink">
                        Amount Paid Now (₹){" "}
                        <span className="text-galla-ink-soft/70 font-normal">
                          (Optional)
                        </span>
                      </label>
                      <span className="text-[11.5px] font-sans text-galla-ink-soft">
                        Pending:{" "}
                        <strong className="text-rose-700 font-semibold">
                          {formatRupee(amountPending)}
                        </strong>
                      </span>
                    </div>
                    <input
                      type="text"
                      value={payLaterPaid}
                      onChange={(e) =>
                        setPayLaterPaid(e.target.value.replace(/\D/g, ""))
                      }
                      placeholder={`0 (Full ${formatRupee(orderRemainingAfterCredit)} due later)`}
                      className="w-full bg-galla-surface border border-galla-line rounded-[5px] px-3 py-2 text-[13px] font-medium tabular-nums text-galla-ink placeholder:text-galla-ink-soft/50 focus:outline-none focus:border-amber-500 transition-all shadow-2xs"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="block text-[12px] font-medium text-galla-ink">
                        Expected Payment Due Date{" "}
                        <span className="text-galla-ink-soft/70 font-normal">
                          (Optional)
                        </span>
                      </label>
                      {dueDate && (
                        <button
                          type="button"
                          onClick={() => setDueDate("")}
                          className="text-[11px] text-galla-ink-soft hover:text-red-600 transition-colors cursor-pointer"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                    <input
                      type="date"
                      value={dueDate}
                      min={getLocalDateString()}
                      onChange={(e) => setDueDate(e.target.value)}
                      className="w-full bg-galla-surface border border-galla-line rounded-[5px] px-3 py-2 text-[12.5px] font-sans text-galla-ink focus:outline-none focus:border-amber-500 transition-all cursor-pointer shadow-2xs"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* Advance Details Card */}
            {settlementMode === "advance" && (
              <div className="p-4 rounded-[6px] space-y-3 border bg-galla-brass-soft/40 border-galla-brass/30">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {settlementMode === "advance" && (
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="block text-[12px] font-medium text-galla-ink">
                          Advance Paid (₹){" "}
                          <span className="text-galla-ink-soft/70 font-normal">
                            (Optional)
                          </span>
                        </label>
                        {effectivePayable > 0 && (
                          <span className="text-[11px] font-sans text-galla-ink-soft">
                            Pending:{" "}
                            <strong className="text-red-700">
                              {formatRupee(amountPending)}
                            </strong>
                          </span>
                        )}
                      </div>
                      <input
                        type="text"
                        value={advance}
                        onChange={(e) =>
                          setAdvance(e.target.value.replace(/\D/g, ""))
                        }
                        placeholder={
                          effectivePayable > 0
                            ? `0 (treat as ₹0, full ${formatRupee(orderRemainingAfterCredit)} pending)`
                            : "0 (Optional)"
                        }
                        className="w-full bg-galla-surface border border-galla-line rounded-[5px] px-3 py-2 text-[13px] font-medium tabular-nums text-galla-ink placeholder:text-galla-ink-soft/50 focus:outline-none focus:border-galla-brass transition-all shadow-2xs"
                      />
                    </div>
                  )}

                  <div
                    className={
                      settlementMode === "advance"
                        ? "sm:col-span-1"
                        : "sm:col-span-2"
                    }
                  >
                    <label className="block text-[12px] font-medium text-galla-ink mb-1.5">
                      Expected Arrival Date{" "}
                      <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="date"
                      value={expectedDeliveryDate}
                      min={getLocalDateString()}
                      onChange={(e) => setExpectedDeliveryDate(e.target.value)}
                      className={`w-full bg-galla-surface border border-galla-line rounded-[5px] px-3 py-2 text-[12.5px] font-sans text-galla-ink focus:outline-none transition-all cursor-pointer shadow-2xs ${
                        settlementMode === "advance"
                          ? "focus:border-galla-brass"
                          : "focus:border-galla-teal"
                      }`}
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="block text-[12px] font-medium text-galla-ink">
                        Expected Time{" "}
                        <span className="text-galla-ink-soft/70 font-normal">
                          (Optional)
                        </span>
                      </label>
                      {deliveryTime && (
                        <button
                          type="button"
                          onClick={() => setDeliveryTime("")}
                          className="text-[11px] text-galla-ink-soft hover:text-red-600 transition-colors cursor-pointer"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                    <input
                      type="time"
                      value={deliveryTime}
                      onChange={(e) => setDeliveryTime(e.target.value)}
                      className={`w-full bg-galla-surface border border-galla-line rounded-[5px] px-3 py-2 text-[12.5px] font-sans text-galla-ink focus:outline-none transition-all cursor-pointer shadow-2xs ${
                        settlementMode === "advance"
                          ? "focus:border-galla-brass"
                          : "focus:border-galla-teal"
                      }`}
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between text-[12px] pt-1.5 border-t border-galla-line/40 text-galla-ink-soft">
                  <span className="inline-flex items-center gap-1.5">
                    <Calendar className="h-3.5 w-3.5 text-galla-teal" />
                    <span>
                      Expected delivery:{" "}
                      <strong className="text-galla-ink font-semibold">
                        {formatBookingDate(expectedDeliveryDate) ||
                          "Not scheduled"}
                        {deliveryTime
                          ? ` at ${formatAppointmentTime(deliveryTime)}`
                          : ""}
                      </strong>
                    </span>
                  </span>
                  {settlementMode === "advance" ? (
                    effectivePayable > 0 ? (
                      <span>
                        Est. remaining due:{" "}
                        <strong className="text-rose-700 font-semibold">
                          {formatRupee(amountPending)}
                        </strong>
                      </span>
                    ) : (
                      <span className="text-galla-ink-soft font-medium">
                        Final prices &amp; GST will be entered on delivery
                      </span>
                    )
                  ) : (
                    <span className="text-galla-teal font-semibold">
                      Paid in Full ({formatRupee(totalCalculatedCost)})
                    </span>
                  )}
                </div>
              </div>
            )}

            {/* Notes / Memo (Optional) */}
            <div>
              <label className="block text-[12px] font-medium text-galla-ink mb-1.5">
                PO Notes / Memo{" "}
                <span className="text-galla-ink-soft/70 font-normal">
                  (Optional)
                </span>
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g. Batch notes, vendor payment conditions, delivery instructions..."
                className="w-full bg-galla-surface border border-galla-line rounded-[5px] px-3 py-2 text-[13px] font-medium text-galla-ink placeholder:text-galla-ink-soft/50 focus:outline-none focus:border-galla-teal transition-all shadow-2xs"
              />
            </div>
          </section>

        {/* ====================================================== */}
        {/* BOTTOM RIGHT: PO SUMMARY & SETTLEMENT                   */}
        {/* ====================================================== */}
        <aside className="bg-galla-surface border border-galla-line rounded-[8px] shadow-xs overflow-hidden flex flex-col">
          {/* Summary Header */}
          <div className="p-4 border-b border-galla-line/60 flex items-center justify-between shrink-0">
            <div className="flex items-center gap-2">
              <h2 className="text-[15px] font-bold text-galla-ink">
                PO Summary
              </h2>
              {items.length > 0 && (
                <span className="text-[11.5px] font-medium px-2 py-0.5 rounded-[4px] bg-galla-teal-soft text-galla-teal">
                  {items.length} {items.length === 1 ? "product" : "products"}
                </span>
              )}
            </div>
            <span className="text-[12px] font-semibold text-galla-ink-soft tabular-nums">
              {totalUnits} pcs total
            </span>
          </div>

          {/* Items Breakdown List */}
          <div className="flex-1 overflow-y-auto p-4 divide-y divide-galla-line/40 min-h-[120px] max-h-[280px]">
            {items.length === 0 ? (
              <div className="py-10 text-center text-galla-ink-soft border border-dashed border-galla-line rounded-[6px] bg-galla-paper/30">
                <p className="text-[13px] font-medium">
                  No items in this purchase order
                </p>
                <p className="text-[11.5px] mt-0.5">Add products above</p>
              </div>
            ) : (
              items.map((item, idx) => {
                const qty = Number(item.quantity) || 0;
                const pricing = getItemPricing(item);
                const itemTotal = Math.round(qty * pricing.effectivePurchaseCost * 100) / 100;
                const displayName =
                  item.productName.trim() || `Item #${idx + 1}`;

                return (
                  <div
                    key={idx}
                    className="py-2.5 flex items-center justify-between gap-3 text-[12.5px]"
                  >
                    <div className="min-w-0 flex-1">
                      <div
                        className="font-medium text-galla-ink truncate"
                        title={displayName}
                      >
                        {displayName}
                      </div>
                      <div className="text-[11px] text-galla-ink-soft flex items-center gap-1.5 flex-wrap mt-0.5">
                        <span className="tabular-nums font-medium">
                          {qty} pcs
                        </span>
                        <span>&bull;</span>
                        <span className="tabular-nums">
                          {formatRupee(pricing.effectivePurchaseCost)}/pc
                        </span>
                        {pricing.gstPercent > 0 && (
                          <span className="text-amber-800 font-medium">
                            &bull; GST {pricing.gstPercent}%
                          </span>
                        )}
                        {item.isReplacement && (
                          <span className="text-amber-800 font-medium">
                            &bull; Replacement
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="font-bold text-[13px] text-galla-ink tabular-nums shrink-0 text-right">
                      {formatRupee(itemTotal)}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Financial Breakdown & Actions */}
          <div className="p-4 border-t border-galla-line/60 bg-galla-surface space-y-3.5 shrink-0">
            {/* Supplier Credit Option (Available across all settlement modes) */}
            {matchedSupplier && isSupplierCreditApplicable && (
              <div className="p-2.5 bg-emerald-50/70 border border-emerald-200/80 rounded-[6px] text-[12px]">
                <label className="flex items-start gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={useSupplierCredit}
                    onChange={(e) => setUseSupplierCredit(e.target.checked)}
                    className="h-4 w-4 mt-0.5 rounded-[4px] border-emerald-400 text-emerald-600 focus:ring-emerald-500 cursor-pointer shrink-0"
                  />
                  <div className="flex-1 min-w-0">
                    <div className="font-semibold text-galla-ink flex items-center justify-between">
                      <span>Use Supplier Credit</span>
                      <span className="text-emerald-700 font-bold tabular-nums">
                        -
                        {formatRupee(
                          remainingAfterAdvance > 0
                            ? Math.min(supplierCredit, remainingAfterAdvance)
                            : 0,
                        )}
                      </span>
                    </div>
                    <p className="text-[11px] text-galla-ink-soft mt-0.5 leading-snug">
                      {formatRupee(supplierCredit)} available from past returns.
                      {remainingAfterAdvance > 0 && remainingAfterAdvance < supplierCredit
                        ? ` Applies ${formatRupee(remainingAfterAdvance)} to this bill (${formatRupee(supplierCredit - remainingAfterAdvance)} remains).`
                        : " Deducts from order payment without changing bill price."}
                    </p>
                  </div>
                </label>
              </div>
            )}

            {/* Settle Past Dues Checkbox (Only for Completed and Paid in Full) */}
            {matchedSupplier && isOldDuesApplicable && (
              <div className="p-2.5 bg-amber-50/70 border border-amber-200/80 rounded-[6px] text-[12px]">
                <label className="flex items-start gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={applyOldDues}
                    onChange={(e) => setApplyOldDues(e.target.checked)}
                    className="h-4 w-4 mt-0.5 rounded-[4px] border-amber-400 text-galla-teal focus:ring-galla-teal cursor-pointer shrink-0"
                  />
                  <div className="flex-1 min-w-0">
                    <div className="font-semibold text-galla-ink flex items-center justify-between">
                      <span>Pay Past Dues With Bill</span>
                      <span className="text-rose-700 font-bold tabular-nums">
                        +{formatRupee(supplierDues)}
                      </span>
                    </div>
                    <p className="text-[11px] text-galla-ink-soft mt-0.5 leading-snug">
                      Clear outstanding supplier dues (
                      {formatRupee(supplierDues)}) alongside this bill payment.
                    </p>
                  </div>
                </label>
              </div>
            )}

            {/* Calculations Breakdown */}
            <div className="space-y-1 text-[12.5px]">
              {totalGstAmount > 0 && (
                <GstBreakdownCard
                  supplyType={gstSummaryBreakdown.context.supplyType}
                  usesUtgst={gstSummaryBreakdown.context.usesUtgst}
                  totalTaxableAmount={totalBaseCost}
                  totalCgstAmount={gstSummaryBreakdown.totalCgstAmount}
                  totalSgstAmount={gstSummaryBreakdown.totalSgstAmount}
                  totalIgstAmount={gstSummaryBreakdown.totalIgstAmount}
                  showMissingSalonStateHint={!gstSummaryBreakdown.context.salonStateCode}
                  className="mb-2"
                />
              )}
              <div className="flex justify-between text-galla-ink-soft">
                <span>Products Subtotal</span>
                <span className="tabular-nums font-medium text-galla-ink">
                  {formatRupee(totalCalculatedCost)}
                </span>
              </div>

              {customPayable.trim() !== "" &&
                !isNaN(Number(customPayable)) &&
                Number(customPayable) !== defaultPayable &&
                (effectivePayable < defaultPayable ? (
                  <div className="flex justify-between text-emerald-700 font-medium">
                    <span>Discount</span>
                    <span className="tabular-nums font-semibold">
                      -{formatRupee(defaultPayable - effectivePayable)}
                    </span>
                  </div>
                ) : (
                  <div className="flex justify-between text-amber-700 font-medium">
                    <span>Extra Charge</span>
                    <span className="tabular-nums font-semibold">
                      +{formatRupee(effectivePayable - defaultPayable)}
                    </span>
                  </div>
                ))}

              {effectiveUseCredit && creditUsed > 0 && (
                <div className="flex justify-between text-emerald-700 font-medium">
                  <span>Supplier Credit Applied</span>
                  <span className="tabular-nums font-semibold">
                    -{formatRupee(creditUsed)}
                  </span>
                </div>
              )}

              {effectiveApplyOldDues && oldDuesToPay > 0 && (
                <div className="flex justify-between text-rose-700 font-medium">
                  <span>Past Dues Added</span>
                  <span className="tabular-nums font-semibold">
                    +{formatRupee(oldDuesToPay)}
                  </span>
                </div>
              )}

              <div className="flex justify-between items-center pt-2 border-t border-galla-line">
                <div className="flex flex-col">
                  <span className="text-[16px] font-bold text-galla-ink">
                    Total Bill
                  </span>
                  {customPayable.trim() !== "" &&
                    Number(customPayable) !== defaultPayable && (
                      <button
                        type="button"
                        onClick={() => setCustomPayable("")}
                        className="text-[11px] text-galla-teal hover:underline text-left cursor-pointer"
                      >
                        Reset to {formatRupee(defaultPayable)}
                      </button>
                    )}
                </div>
                <div className="relative flex items-center w-36">
                  <span className="absolute left-2.5 text-[15px] font-bold text-galla-teal select-none pointer-events-none">
                    ₹
                  </span>
                  <input
                    type="text"
                    value={
                      isEditingPayable
                        ? customPayable
                        : customPayable.trim() !== ""
                          ? customPayable
                          : defaultPayable > 0
                            ? String(defaultPayable)
                            : "0"
                    }
                    onFocus={() => {
                      setIsEditingPayable(true);
                      if (customPayable.trim() === "") {
                        setCustomPayable(
                          defaultPayable > 0 ? String(defaultPayable) : "0",
                        );
                      }
                    }}
                    onChange={(e) => {
                      const raw = e.target.value.replace(/\D/g, "");
                      setCustomPayable(raw);
                    }}
                    onBlur={() => {
                      setIsEditingPayable(false);
                    }}
                    placeholder={String(defaultPayable)}
                    disabled={items.length === 0}
                    className="w-full pl-6 pr-2.5 py-1.5 text-right text-[17px] font-bold tabular-nums rounded-[5px] border border-galla-line bg-galla-surface text-galla-teal focus:border-galla-teal focus:ring-1 focus:ring-galla-teal focus:outline-none shadow-2xs cursor-text disabled:opacity-50"
                  />
                </div>
              </div>

              {isFulfillingAdvance && advanceAlreadyCovered > 0 && (
                <div className="flex justify-between text-teal-800 font-medium">
                  <span>Advance Already Paid</span>
                  <span className="tabular-nums font-semibold">
                    -{formatRupee(advanceAlreadyCovered)}
                  </span>
                </div>
              )}

              {isFulfillingAdvance && overpaidAdvanceCredit > 0 && (
                <div className="flex justify-between text-emerald-700 font-medium bg-emerald-50/70 px-2 py-1 rounded-[4px] border border-emerald-200/70">
                  <span>Excess Advance &rarr; Supplier Credit</span>
                  <span className="tabular-nums font-semibold">
                    +{formatRupee(overpaidAdvanceCredit)}
                  </span>
                </div>
              )}

              {(effectiveUseCredit || effectiveApplyOldDues || isFulfillingAdvance) && (
                <div className="flex justify-between items-center text-[12px] font-semibold text-galla-ink pt-1 border-t border-galla-line/60">
                  <span>
                    {isFulfillingAdvance ? "Balance Payable Now:" : "Out-of-Pocket Payment:"}
                  </span>
                  <span className="tabular-nums font-bold text-galla-teal text-[15px]">
                    {formatRupee(totalCashToPayNow)}
                  </span>
                </div>
              )}

              {/* Settlement specifics */}
              {settlementMode === "pending" && (
                <div className="pt-1.5 text-[11.5px] space-y-0.5 border-t border-galla-line/40">
                  <div className="flex justify-between text-galla-ink font-medium">
                    <span>Paid Now</span>
                    <span className="tabular-nums">
                      {formatRupee(enteredPayLaterPaid)}
                    </span>
                  </div>
                  <div className="flex justify-between text-rose-700 font-semibold">
                    <span>Pending Due Later</span>
                    <span className="tabular-nums">
                      {formatRupee(amountPending)}
                    </span>
                  </div>
                </div>
              )}

              {settlementMode === "advance" && (
                <div className="pt-1.5 text-[11.5px] space-y-0.5 border-t border-galla-line/40">
                  <div className="flex justify-between text-teal-800 font-medium">
                    <span>Advance Paid Now</span>
                    <span className="tabular-nums">
                      {formatRupee(enteredAdvance)}
                    </span>
                  </div>
                  <div className="flex justify-between text-rose-700 font-semibold">
                    <span>Balance Due Upon Delivery</span>
                    <span className="tabular-nums">
                      {effectivePayable > 0
                        ? formatRupee(amountPending)
                        : "TBD on delivery"}
                    </span>
                  </div>
                </div>
              )}
            </div>

            {/* Create / Complete PO CTA Button */}
            <div className="pt-1">
              <button
                type="button"
                onClick={() => handleSubmit()}
                disabled={
                  isSubmitting || items.length === 0 || !supplierName.trim()
                }
                className="w-full py-3 rounded-[5px] bg-galla-teal hover:opacity-95 text-white font-semibold text-[14px] shadow-sm disabled:opacity-40 cursor-pointer flex items-center justify-center gap-2 transition-all"
              >
                {isSubmitting ? (
                  <span className="inline-flex items-center gap-2">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>
                      {isFulfillingAdvance
                        ? "Completing Advance Order..."
                        : "Recording Purchase..."}
                    </span>
                  </span>
                ) : (
                  <span>
                    {isFulfillingAdvance
                      ? settlementMode === "pending"
                        ? enteredPayLaterPaid > 0
                          ? `Complete Delivery (Paid: ${formatRupee(enteredPayLaterPaid)}, Due: ${formatRupee(amountPending)})`
                          : `Complete Delivery (Due: ${formatRupee(amountPending)})`
                        : `Complete Delivery & Receive Stock (${formatRupee(totalCashToPayNow)})`
                      : settlementMode === "pending"
                        ? enteredPayLaterPaid > 0
                          ? `Confirm Stock In (Paid: ${formatRupee(enteredPayLaterPaid)}, Due: ${formatRupee(amountPending)})`
                          : `Confirm Stock In (Due: ${formatRupee(amountPending)})`
                        : settlementMode === "advance"
                          ? effectivePayable > 0
                            ? `Confirm Advance Order (Adv: ${formatRupee(enteredAdvance)}, Due: ${formatRupee(amountPending)})`
                            : `Confirm Advance Order (Adv: ${formatRupee(enteredAdvance)})`
                          : `Confirm Stock In (${formatRupee(totalCashToPayNow)})`}
                  </span>
                )}
              </button>

              {!supplierName.trim() && items.length > 0 && (
                <p className="text-[11.5px] text-galla-ink-soft text-center mt-1.5">
                  Enter supplier name above to complete purchase order
                </p>
              )}
            </div>
          </div>
        </aside>
        </div>
      </div>

      <ConfirmModal
        isOpen={showConfirm}
        title={
          isFulfillingAdvance
            ? "Confirm Advance Order Delivery"
            : settlementMode === "pending"
              ? "Confirm Pay Later Stock In"
              : settlementMode === "advance"
                ? "Confirm Advance Stock In"
                : "Confirm Stock In"
        }
        description={
          isFulfillingAdvance && advancePO ? (
            <span>
              Complete Advance Order{" "}
              <strong className="font-semibold text-galla-ink">
                #{formatDisplayNumber(advancePO.purchaseOrderNumber)}
              </strong>{" "}
              from{" "}
              <strong className="font-semibold text-galla-ink">
                &ldquo;{supplierName.trim()}&rdquo;
              </strong>{" "}
              for{" "}
              <strong className="font-semibold text-galla-ink">
                {items.length} item(s)
              </strong>{" "}
              totalling{" "}
              <strong className="font-semibold text-galla-ink">
                {formatRupee(effectivePayable)}
              </strong>{" "}
              (less{" "}
              <strong className="font-semibold text-teal-800">
                {formatRupee(advanceAlreadyCovered)}
              </strong>{" "}
              advance already paid
              {creditUsed > 0 ? `, plus ${formatRupee(creditUsed)} credit` : ""})
              {settlementMode === "pending" ? (
                <>
                  {" "}
                  with {totalCashToPayNow > 0 ? `payment of ${formatRupee(totalCashToPayNow)} and ` : ""}
                  remaining due{" "}
                  <strong className="font-semibold text-rose-700">
                    {formatRupee(amountPending)}
                  </strong>
                </>
              ) : totalCashToPayNow > 0 ? (
                <>
                  {" "}
                  paying balance{" "}
                  <strong className="font-semibold text-galla-ink">
                    {formatRupee(totalCashToPayNow)}
                  </strong>{" "}
                  via{" "}
                  <strong className="font-semibold text-galla-ink">
                    {paymentMode.toUpperCase().replace("_", " ")}
                  </strong>
                </>
              ) : overpaidAdvanceCredit > 0 ? (
                <>
                  {" "}
                  — adding excess{" "}
                  <strong className="font-semibold text-emerald-700">
                    {formatRupee(overpaidAdvanceCredit)}
                  </strong>{" "}
                  to supplier credit
                </>
              ) : (
                " — fully covered"
              )}
              ? Inventory stock levels will be added atomically.
            </span>
          ) : settlementMode === "pending" ? (
            <span>
              Record purchase order from{" "}
              <strong className="font-semibold text-galla-ink">
                &ldquo;{supplierName.trim()}&rdquo;
              </strong>{" "}
              for{" "}
              <strong className="font-semibold text-galla-ink">
                {items.length} item(s)
              </strong>{" "}
              totalling{" "}
              <strong className="font-semibold text-galla-ink">
                {formatRupee(effectivePayable)}
              </strong>{" "}
              {totalGstAmount > 0
                ? `(incl. ${
                    gstSummaryBreakdown.context.supplyType === "inter_state"
                      ? `IGST ${formatRupee(gstSummaryBreakdown.totalIgstAmount)}`
                      : `CGST ${formatRupee(gstSummaryBreakdown.totalCgstAmount)} + ${
                          gstSummaryBreakdown.context.usesUtgst ? "UTGST" : "SGST"
                        } ${formatRupee(gstSummaryBreakdown.totalSgstAmount)}`
                  }) `
                : ""}
              {isCustomBillDate && customBillDateTime
                ? `dated ${formatOrderTime(customBillDateTime)} `
                : ""}
              with{" "}
              {enteredPayLaterPaid > 0 ? (
                <>
                  upfront payment of{" "}
                  <strong className="font-semibold text-galla-ink">
                    {formatRupee(enteredPayLaterPaid)}
                  </strong>{" "}
                  via{" "}
                  <strong className="font-semibold text-galla-ink">
                    {paymentMode.toUpperCase().replace("_", " ")}
                  </strong>{" "}
                  and{" "}
                </>
              ) : null}
              remaining due balance of{" "}
              <strong className="font-semibold text-rose-700">
                {formatRupee(amountPending)}
              </strong>
              {dueDate ? ` due by ${formatBookingDate(dueDate)}` : ""}?
            </span>
          ) : settlementMode === "advance" ? (
            <span>
              Record advance purchase order from{" "}
              <strong className="font-semibold text-galla-ink">
                &ldquo;{supplierName.trim()}&rdquo;
              </strong>{" "}
              with deposit of{" "}
              <strong className="font-semibold text-galla-ink">
                {formatRupee(enteredAdvance)}
              </strong>{" "}
              via{" "}
              <strong className="font-semibold text-galla-ink">
                {paymentMode.toUpperCase().replace("_", " ")}
              </strong>
              {effectivePayable > 0 ? (
                <>
                  {" "}
                  and pending balance of{" "}
                  <strong className="font-semibold text-rose-700">
                    {formatRupee(amountPending)}
                  </strong>
                </>
              ) : (
                " (final pricing to be entered upon delivery)"
              )}
              {expectedDeliveryDate
                ? ` (Expected arrival: ${formatBookingDate(expectedDeliveryDate)}${deliveryTime ? ` at ${formatAppointmentTime(deliveryTime)}` : ""})`
                : ""}
              ?
            </span>
          ) : (
            <span>
              Record purchase order from{" "}
              <strong className="font-semibold text-galla-ink">
                &ldquo;{supplierName.trim()}&rdquo;
              </strong>{" "}
              for{" "}
              <strong className="font-semibold text-galla-ink">
                {items.length} item(s)
              </strong>{" "}
              totalling{" "}
              <strong className="font-semibold text-galla-ink">
                {formatRupee(effectivePayable)}
              </strong>{" "}
              {totalGstAmount > 0
                ? `(incl. ${
                    gstSummaryBreakdown.context.supplyType === "inter_state"
                      ? `IGST ${formatRupee(gstSummaryBreakdown.totalIgstAmount)}`
                      : `CGST ${formatRupee(gstSummaryBreakdown.totalCgstAmount)} + ${
                          gstSummaryBreakdown.context.usesUtgst ? "UTGST" : "SGST"
                        } ${formatRupee(gstSummaryBreakdown.totalSgstAmount)}`
                  }) `
                : ""}
              {isCustomBillDate && customBillDateTime
                ? `dated ${formatOrderTime(customBillDateTime)} `
                : ""}
              {creditUsed > 0 && (
                <>
                  using{" "}
                  <strong className="font-semibold text-emerald-700">
                    {formatRupee(creditUsed)}
                  </strong>{" "}
                  supplier credit,{" "}
                </>
              )}
              {totalCashToPayNow > 0 ? (
                <>
                  paying{" "}
                  <strong className="font-semibold text-galla-ink">
                    {formatRupee(totalCashToPayNow)}
                  </strong>{" "}
                  via{" "}
                  <strong className="font-semibold text-galla-ink">
                    {paymentMode.toUpperCase().replace("_", " ")}
                  </strong>
                  {oldDuesToPay > 0 && (
                    <span className="text-amber-800">
                      {" "}
                      (including {formatRupee(oldDuesToPay)} past dues settled)
                    </span>
                  )}
                </>
              ) : (
                <strong className="text-emerald-700">
                  fully covered by supplier credit
                </strong>
              )}
              ? Inventory stock levels will be updated atomically.
            </span>
          )
        }
        confirmLabel="Confirm & Record"
        isLoading={isSubmitting}
        onConfirm={executeStockIn}
        onClose={() => setShowConfirm(false)}
      />
    </div>
  );
}
