"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  X,
  Loader2,
  Wallet,
  AlertCircle,
  Calculator,
  PackageOpen,
  Sparkles,
  Layers,
  UserCheck,
} from "lucide-react";
import { useUiLayer } from "@/lib/ui/layer-stack";
import { createAcademyExpenseAction } from "@/app/academy/actions";
import { calculateSuggestedTutorPayout } from "@/lib/academy/schedule";
import { formatRupee, getLocalDateString } from "@/lib/utils";
import type {
  AcademyBatchRow,
  AcademyEnrollmentRow,
  AcademyRole,
  AcademySalonProductOption,
  AcademyTutorRow,
} from "@/types/academy";

type ExpenseTopOption = "Tutor Salary" | "Salon Product Usage" | "other";

const DESCRIPTION_PLACEHOLDERS: Record<ExpenseTopOption, string> = {
  "Tutor Salary": "e.g., Monthly salary / batch payout — Nidhi Deshmukh",
  "Salon Product Usage": "Auto-filled from selected product if left blank",
  other: "e.g., December studio rent, flyers, or supplies",
};

interface Props {
  isOpen: boolean;
  role: AcademyRole;
  hasShopAccess: boolean;
  tutors: AcademyTutorRow[];
  batches: AcademyBatchRow[];
  enrollments: AcademyEnrollmentRow[];
  salonProducts: AcademySalonProductOption[];
  existingCategories?: string[];
  onClose: () => void;
  onSaved: () => void;
}

const DEFAULT_CUSTOM_CATEGORIES = [
  "Academy Supplies",
  "Marketing",
  "Rent & Utilities",
  "Miscellaneous",
];

export function AcademyExpenseModal({
  isOpen,
  role,
  hasShopAccess,
  tutors,
  batches,
  enrollments,
  salonProducts,
  existingCategories = [],
  onClose,
  onSaved,
}: Props) {
  const isOwner = role === "owner" || role === "admin";

  const suggestedCategories = useMemo(() => {
    const blocked = new Set([
      "Tutor Salary",
      "Tutor Commission",
      "Salon Product Usage",
    ]);
    const unique = new Set<string>();
    for (const c of existingCategories) {
      const trimmed = c.trim();
      if (trimmed && !blocked.has(trimmed)) unique.add(trimmed);
    }
    for (const d of DEFAULT_CUSTOM_CATEGORIES) {
      unique.add(d);
    }
    return Array.from(unique);
  }, [existingCategories]);

  const topOptions = useMemo(() => {
    const items: Array<{
      id: ExpenseTopOption;
      label: string;
      hint: string;
      icon: typeof UserCheck;
    }> = [];
    if (isOwner) {
      items.push({
        id: "Tutor Salary",
        label: "Tutor Salary",
        hint: "Trainer salary & payout",
        icon: UserCheck,
      });
    }
    if (hasShopAccess) {
      items.push({
        id: "Salon Product Usage",
        label: "Salon Stock",
        hint: "Transfer shop product",
        icon: PackageOpen,
      });
    }
    items.push({
      id: "other",
      label: "General & Other",
      hint: "Rent, supplies, custom",
      icon: Layers,
    });
    return items;
  }, [isOwner, hasShopAccess]);

  const [expenseType, setExpenseType] = useState<ExpenseTopOption>("other");
  const [customCategory, setCustomCategory] = useState("");
  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState("");
  const [expenseDate, setExpenseDate] = useState("");
  const [tutorId, setTutorId] = useState("");
  const [batchId, setBatchId] = useState("");
  const [sourceProductId, setSourceProductId] = useState("");
  const [sourceQuantity, setSourceQuantity] = useState("1");
  const [productSearch, setProductSearch] = useState("");
  const [paymentMode, setPaymentMode] = useState<
    "cash" | "upi" | "card" | "bank_transfer" | "internal_transfer"
  >("upi");
  const [notes, setNotes] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useUiLayer(isOpen, onClose, { disabled: loading });

  useEffect(() => {
    if (!isOpen) return;
    const first = topOptions[0]?.id || "other";
    setExpenseType(first);
    setCustomCategory("");
    setAmount("");
    setDescription("");
    setExpenseDate(getLocalDateString());
    setTutorId(tutors[0]?.id || "");
    setBatchId("");
    setSourceProductId(salonProducts[0]?.id || "");
    setSourceQuantity("1");
    setProductSearch("");
    setPaymentMode(first === "Salon Product Usage" ? "internal_transfer" : "upi");
    setNotes("");
    setError(null);
  }, [isOpen, topOptions, tutors, salonProducts]);

  const isTutorPayout = expenseType === "Tutor Salary";
  const isSalonTransfer = expenseType === "Salon Product Usage";
  const isOperationalOther = expenseType === "other";

  const selectedTutor = useMemo(
    () => tutors.find((t) => t.id === tutorId) || null,
    [tutors, tutorId],
  );

  const tutorBatches = useMemo(() => {
    if (!tutorId) return batches;
    return batches.filter((b) => b.tutorId === tutorId);
  }, [batches, tutorId]);

  const payoutSuggestion = useMemo(() => {
    if (!isTutorPayout || !selectedTutor) return null;
    const relevantBatchIds = batchId
      ? new Set([batchId])
      : new Set(tutorBatches.map((b) => b.id));
    const matchedEnrollments = enrollments.filter(
      (e) => relevantBatchIds.has(e.batchId) && e.status !== "dropped",
    );
    const totalNetFeesInr = matchedEnrollments.reduce((s, e) => s + e.netFee, 0);
    const totalCollectedInr = matchedEnrollments.reduce(
      (s, e) => s + e.amountPaid,
      0,
    );

    return calculateSuggestedTutorPayout({
      payType: selectedTutor.payType,
      payRate: selectedTutor.payRate,
      enrolledCount: matchedEnrollments.length,
      totalNetFeesInr,
      totalCollectedInr,
    });
  }, [isTutorPayout, selectedTutor, batchId, tutorBatches, enrollments]);

  const selectedProduct = useMemo(
    () => salonProducts.find((p) => p.id === sourceProductId) || null,
    [salonProducts, sourceProductId],
  );

  const filteredProducts = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    if (!q) return salonProducts;
    return salonProducts.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q),
    );
  }, [salonProducts, productSearch]);

  const qtyInt = Math.max(1, Math.floor(Number(sourceQuantity) || 1));
  const computedTransferTotal = selectedProduct
    ? Math.round(selectedProduct.purchaseCost * qtyInt)
    : 0;

  if (!isOpen) return null;

  const resolvedCategory = isTutorPayout
    ? selectedTutor?.payType === "commission_pct"
      ? "Tutor Commission"
      : "Tutor Salary"
    : isSalonTransfer
      ? "Salon Product Usage"
      : customCategory.trim();

  const handleApplySuggestion = () => {
    if (!payoutSuggestion || !selectedTutor) return;
    setAmount(String(payoutSuggestion.suggestedAmount));
    if (!description.trim()) {
      const batchLabel = batchId
        ? batches.find((b) => b.id === batchId)?.name
        : "";
      setDescription(
        batchLabel
          ? `${resolvedCategory} — ${selectedTutor.name} (${batchLabel})`
          : `${resolvedCategory} — ${selectedTutor.name}`,
      );
    }
  };

  const handleTopOptionSelect = (optionId: ExpenseTopOption) => {
    setExpenseType(optionId);
    setError(null);
    if (optionId === "Salon Product Usage") {
      setPaymentMode("internal_transfer");
    } else if (paymentMode === "internal_transfer") {
      setPaymentMode("upi");
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (isOperationalOther && !resolvedCategory) {
      setError("Please enter an expense category.");
      return;
    }

    if (isSalonTransfer) {
      if (!selectedProduct) {
        setError("Select a Salon Shop product to transfer.");
        return;
      }
      if (qtyInt > selectedProduct.stock) {
        setError(
          `Only ${selectedProduct.stock} sealed pcs available in Salon Shop.`,
        );
        return;
      }
    }

    const numericAmount = isSalonTransfer
      ? computedTransferTotal
      : Number(amount);

    if (!Number.isFinite(numericAmount) || numericAmount < 0) {
      setError("Enter a valid expense amount.");
      return;
    }

    const finalDescription =
      description.trim() ||
      (isSalonTransfer && selectedProduct
        ? `Salon Stock Used: ${selectedProduct.name} × ${qtyInt}`
        : "");

    if (finalDescription.length < 2) {
      setError("Please enter an expense description.");
      return;
    }

    setLoading(true);
    setError(null);

    const res = await createAcademyExpenseAction({
      category: resolvedCategory,
      amount: numericAmount,
      description: finalDescription,
      expenseDate,
      tutorId: isTutorPayout ? tutorId || null : null,
      batchId: batchId || null,
      sourceProductId: isSalonTransfer ? sourceProductId : null,
      sourceQuantity: isSalonTransfer ? qtyInt : null,
      paymentMode: isSalonTransfer ? "internal_transfer" : paymentMode,
      notes: notes.trim(),
    });

    setLoading(false);
    if (!res.success) {
      setError(res.error || "Failed to record Academy expense");
      return;
    }
    onSaved();
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
    >
      <div
        className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-galla-line bg-galla-surface shadow-2xl"
      >
        <div className="flex shrink-0 items-center justify-between border-b border-galla-line bg-galla-paper/50 px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-galla-teal/10 text-galla-teal">
              <Wallet className="h-5 w-5" />
            </div>
            <div>
              <h3 className="font-heading text-lg font-bold text-galla-ink">
                Record Academy Expense
              </h3>
              <p className="text-xs text-galla-ink-soft">
                {hasShopAccess
                  ? "Log tutor payouts, shop stock transfers, or general academy expenses."
                  : "Track tutor payouts and operational academy expenses."}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={loading}
            className="rounded-lg p-1.5 text-galla-ink-soft transition hover:bg-galla-paper hover:text-galla-ink cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-1 flex-col min-h-0">
          <div className="flex-1 space-y-4 overflow-y-auto px-6 py-5">
            {error && (
              <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-600">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {/* 1. Clean 4-Option Expense Type Selector */}
            <div className="space-y-2">
              <label className="block text-[11px] font-bold uppercase tracking-wider text-galla-ink-soft">
                1. Expense Type
              </label>
              <div
                className={`grid grid-cols-1 gap-2.5 ${
                  topOptions.length === 3
                    ? "sm:grid-cols-3"
                    : topOptions.length === 2
                      ? "sm:grid-cols-2"
                      : ""
                }`}
              >
                {topOptions.map((opt) => {
                  const Icon = opt.icon;
                  const active = expenseType === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handleTopOptionSelect(opt.id)}
                      className={`flex flex-col items-start gap-1 rounded-xl border p-3 text-left transition cursor-pointer ${
                        active
                          ? "border-galla-teal bg-galla-teal/8 shadow-2xs ring-1 ring-galla-teal/20"
                          : "border-galla-line bg-galla-surface hover:border-galla-teal/50 hover:bg-galla-paper/50"
                      }`}
                    >
                      <div className="flex w-full items-center justify-between">
                        <span
                          className={`flex h-7 w-7 items-center justify-center rounded-lg ${
                            active
                              ? "bg-galla-teal text-white"
                              : "bg-galla-paper text-galla-ink-soft"
                          }`}
                        >
                          <Icon className="h-3.5 w-3.5" />
                        </span>
                      </div>
                      <div
                        className={`mt-1 text-xs font-bold leading-tight ${
                          active ? "text-galla-teal" : "text-galla-ink"
                        }`}
                      >
                        {opt.label}
                      </div>
                      <div className="text-[10.5px] leading-tight text-galla-ink-soft">
                        {opt.hint}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 2A. Tutor Payout Calculator */}
            {isTutorPayout && (
              <div className="rounded-2xl border border-galla-teal/25 bg-galla-teal/5 p-4 space-y-3">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-galla-teal">
                  <Calculator className="h-4 w-4" />
                  Tutor Payout Calculator (Editable)
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-galla-ink-soft">
                      Tutor
                    </label>
                    <select
                      value={tutorId}
                      onChange={(e) => {
                        setTutorId(e.target.value);
                        setBatchId("");
                      }}
                      className="w-full rounded-xl border border-galla-line bg-galla-surface px-3 py-2 text-sm text-galla-ink outline-none focus:border-galla-teal"
                    >
                      <option value="">Select tutor...</option>
                      {tutors.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-galla-ink-soft">
                      Batch (Optional Scope)
                    </label>
                    <select
                      value={batchId}
                      onChange={(e) => setBatchId(e.target.value)}
                      className="w-full rounded-xl border border-galla-line bg-galla-surface px-3 py-2 text-sm text-galla-ink outline-none focus:border-galla-teal"
                    >
                      <option value="">All tutor batches</option>
                      {tutorBatches.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {payoutSuggestion && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-galla-line bg-galla-surface px-3.5 py-2.5 text-xs">
                    <div>
                      <div className="font-semibold text-galla-ink">
                        Suggested: {formatRupee(payoutSuggestion.suggestedAmount)}
                      </div>
                      <div className="text-galla-ink-soft">
                        {payoutSuggestion.basisLabel}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={handleApplySuggestion}
                      className="inline-flex items-center gap-1 rounded-lg bg-galla-teal px-3 py-1.5 font-semibold text-white hover:bg-galla-teal/90 cursor-pointer"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      Use {formatRupee(payoutSuggestion.suggestedAmount)}
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* 2B. Cross-Module Salon Product Usage */}
            {isSalonTransfer && (
              <div className="rounded-2xl border border-amber-500/30 bg-amber-500/5 p-4 space-y-3">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-amber-800">
                  <PackageOpen className="h-4 w-4" />
                  Transfer Stock from Salon Shop (At Purchase Cost)
                </div>

                {salonProducts.length === 0 ? (
                  <p className="text-xs text-amber-800">
                    No sealed products with stock &gt; 0 found in your Salon Inventory.
                  </p>
                ) : (
                  <>
                    <input
                      type="text"
                      value={productSearch}
                      onChange={(e) => setProductSearch(e.target.value)}
                      placeholder="Filter salon product..."
                      className="w-full rounded-xl border border-galla-line bg-galla-surface px-3.5 py-2 text-sm text-galla-ink outline-none focus:border-galla-teal"
                    />
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <div className="sm:col-span-2">
                        <label className="mb-1 block text-xs font-semibold text-galla-ink-soft">
                          Salon Product
                        </label>
                        <select
                          value={sourceProductId}
                          onChange={(e) => setSourceProductId(e.target.value)}
                          className="w-full rounded-xl border border-galla-line bg-galla-surface px-3 py-2 text-sm text-galla-ink outline-none focus:border-galla-teal"
                        >
                          {filteredProducts.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name} ({p.stock} pcs · {formatRupee(p.purchaseCost)} cost)
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-galla-ink-soft">
                          Quantity (pcs)
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={selectedProduct?.stock || 999}
                          value={sourceQuantity}
                          onChange={(e) => setSourceQuantity(e.target.value)}
                          className="w-full rounded-xl border border-galla-line bg-galla-surface px-3 py-2 text-sm text-galla-ink outline-none focus:border-galla-teal"
                        />
                      </div>
                    </div>
                    {selectedProduct && (
                      <div className="rounded-xl border border-galla-line bg-galla-surface px-3.5 py-2.5 text-xs text-galla-ink-soft">
                        Deducts <strong>{qtyInt} pc</strong> from Salon Stock, logs{" "}
                        <strong className="text-emerald-700">
                          {formatRupee(computedTransferTotal)} Shop Income
                        </strong>{" "}
                        and{" "}
                        <strong className="text-red-600">
                          {formatRupee(computedTransferTotal)} Academy Expense
                        </strong>
                        .
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            {/* 2C. General & Other Expense Details */}
            <div className="rounded-2xl border border-galla-line bg-galla-paper/40 p-4 space-y-3.5">
              <div className="text-[11px] font-bold uppercase tracking-wider text-galla-ink-soft">
                2. Expense Details
              </div>

              {isOperationalOther && (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className={batches.length > 0 ? "" : "sm:col-span-2"}>
                      <label className="mb-1 block text-xs font-semibold text-galla-ink-soft">
                        Category <span className="text-red-600">*</span>
                      </label>
                      <input
                        type="text"
                        required
                        maxLength={80}
                        value={customCategory}
                        onChange={(e) => setCustomCategory(e.target.value)}
                        placeholder="e.g., Studio Rent, Supplies, Marketing"
                        className="w-full rounded-xl border border-galla-line bg-galla-surface px-3.5 py-2.5 text-sm font-medium text-galla-ink outline-none focus:border-galla-teal"
                      />
                    </div>
                    {batches.length > 0 && (
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-galla-ink-soft">
                          Tag Batch (Optional)
                        </label>
                        <select
                          value={batchId}
                          onChange={(e) => setBatchId(e.target.value)}
                          className="w-full rounded-xl border border-galla-line bg-galla-surface px-3.5 py-2.5 text-sm text-galla-ink outline-none focus:border-galla-teal"
                        >
                          <option value="">General Academy</option>
                          {batches.map((b) => (
                            <option key={b.id} value={b.id}>
                              {b.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] font-medium text-galla-ink-soft mr-1">
                      Quick pick:
                    </span>
                    {suggestedCategories.map((cat) => {
                      const active = customCategory.trim() === cat;
                      return (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => setCustomCategory(cat)}
                          className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold transition cursor-pointer ${
                            active
                              ? "border-galla-teal bg-galla-teal text-white"
                              : "border-galla-line bg-galla-surface text-galla-ink-soft hover:border-galla-teal hover:text-galla-ink"
                          }`}
                        >
                          {cat}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-galla-ink-soft">
                    Amount (₹) <span className="text-red-600">*</span>
                  </label>
                  <input
                    type="number"
                    min={0}
                    required
                    readOnly={isSalonTransfer}
                    value={isSalonTransfer ? String(computedTransferTotal) : amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="e.g., 15000"
                    className="w-full rounded-xl border border-galla-line bg-galla-surface px-3.5 py-2.5 text-sm font-semibold text-galla-ink outline-none focus:border-galla-teal read-only:bg-galla-paper read-only:opacity-80"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-galla-ink-soft">
                    Expense Date
                  </label>
                  <input
                    type="date"
                    value={expenseDate}
                    onChange={(e) => setExpenseDate(e.target.value)}
                    className="w-full rounded-xl border border-galla-line bg-galla-surface px-3.5 py-2.5 text-sm text-galla-ink outline-none focus:border-galla-teal"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-galla-ink-soft">
                  Description {!isSalonTransfer && <span className="text-red-600">*</span>}
                </label>
                <input
                  type="text"
                  required={!isSalonTransfer}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder={
                    isSalonTransfer && selectedProduct
                      ? `Salon Stock Used: ${selectedProduct.name} × ${qtyInt}`
                      : DESCRIPTION_PLACEHOLDERS[expenseType]
                  }
                  className="w-full rounded-xl border border-galla-line bg-galla-surface px-3.5 py-2.5 text-sm text-galla-ink outline-none focus:border-galla-teal"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {!isSalonTransfer && (
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-galla-ink-soft">
                      Payment Mode
                    </label>
                    <div className="grid grid-cols-4 gap-1.5">
                      {(
                        [
                          { id: "upi", label: "UPI" },
                          { id: "cash", label: "Cash" },
                          { id: "card", label: "Card" },
                          { id: "bank_transfer", label: "Bank" },
                        ] as const
                      ).map((mode) => (
                        <button
                          key={mode.id}
                          type="button"
                          onClick={() => setPaymentMode(mode.id)}
                          className={`rounded-xl border py-2 text-xs font-bold transition cursor-pointer ${
                            paymentMode === mode.id
                              ? "border-galla-teal bg-galla-teal text-white"
                              : "border-galla-line bg-galla-surface text-galla-ink-soft hover:text-galla-ink"
                          }`}
                        >
                          {mode.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className={isSalonTransfer ? "sm:col-span-2" : ""}>
                  <label className="mb-1 block text-xs font-semibold text-galla-ink-soft">
                    Notes / Bill Ref
                  </label>
                  <input
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Optional reference or bill number..."
                    className="w-full rounded-xl border border-galla-line bg-galla-surface px-3.5 py-2 text-sm text-galla-ink outline-none focus:border-galla-teal"
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="flex shrink-0 items-center justify-between gap-3 border-t border-galla-line bg-galla-paper/50 px-6 py-4">
            <span className="text-xs font-medium text-galla-ink-soft">
              Category:{" "}
              <strong className="text-galla-ink">
                {resolvedCategory || "Enter category"}
              </strong>
            </span>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={onClose}
                disabled={loading}
                className="rounded-xl border border-galla-line bg-galla-surface px-4 py-2 text-sm font-semibold text-galla-ink-soft transition hover:bg-galla-paper hover:text-galla-ink cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={loading || (isSalonTransfer && salonProducts.length === 0)}
                className="inline-flex items-center gap-2 rounded-xl bg-galla-teal px-5 py-2 text-sm font-semibold text-white transition hover:bg-galla-teal/90 disabled:opacity-50 cursor-pointer"
              >
                {loading && <Loader2 className="h-4 w-4 animate-spin" />}
                Save Expense
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
