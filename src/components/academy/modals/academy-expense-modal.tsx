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
} from "lucide-react";
import { useUiLayer } from "@/lib/ui/layer-stack";
import { createAcademyExpenseAction } from "@/app/academy/actions";
import {
  ACADEMY_EXPENSE_CATEGORIES,
  calculateSuggestedTutorPayout,
} from "@/lib/academy/schedule";
import { formatRupee, getLocalDateString } from "@/lib/utils";
import type {
  AcademyBatchRow,
  AcademyEnrollmentRow,
  AcademyRole,
  AcademySalonProductOption,
  AcademyTutorRow,
} from "@/types/academy";

interface Props {
  isOpen: boolean;
  role: AcademyRole;
  hasShopAccess: boolean;
  tutors: AcademyTutorRow[];
  batches: AcademyBatchRow[];
  enrollments: AcademyEnrollmentRow[];
  salonProducts: AcademySalonProductOption[];
  onClose: () => void;
  onSaved: () => void;
}

export function AcademyExpenseModal({
  isOpen,
  role,
  hasShopAccess,
  tutors,
  batches,
  enrollments,
  salonProducts,
  onClose,
  onSaved,
}: Props) {
  const isOwner = role === "owner" || role === "admin";

  const availableCategories = useMemo(() => {
    return ACADEMY_EXPENSE_CATEGORIES.filter((cat) => {
      if (!isOwner && (cat === "Tutor Salary" || cat === "Tutor Commission")) {
        return false;
      }
      if (!hasShopAccess && cat === "Salon Product Usage") {
        return false;
      }
      return true;
    });
  }, [isOwner, hasShopAccess]);

  const [category, setCategory] = useState<string>("Academy Supplies");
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
    setCategory(availableCategories[0] || "Academy Supplies");
    setAmount("");
    setDescription("");
    setExpenseDate(getLocalDateString());
    setTutorId(tutors[0]?.id || "");
    setBatchId("");
    setSourceProductId(salonProducts[0]?.id || "");
    setSourceQuantity("1");
    setProductSearch("");
    setPaymentMode("upi");
    setNotes("");
    setError(null);
  }, [isOpen, availableCategories, tutors, salonProducts]);

  const isTutorPayout =
    category === "Tutor Salary" || category === "Tutor Commission";
  const isSalonTransfer = category === "Salon Product Usage";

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

  const handleApplySuggestion = () => {
    if (!payoutSuggestion || !selectedTutor) return;
    setAmount(String(payoutSuggestion.suggestedAmount));
    if (!description.trim()) {
      const batchLabel = batchId
        ? batches.find((b) => b.id === batchId)?.name
        : "";
      setDescription(
        batchLabel
          ? `${category} — ${selectedTutor.name} (${batchLabel})`
          : `${category} — ${selectedTutor.name}`,
      );
    }
  };

  const handleCategoryChange = (nextCategory: string) => {
    setCategory(nextCategory);
    setError(null);
    if (nextCategory === "Salon Product Usage") {
      setPaymentMode("internal_transfer");
    } else if (paymentMode === "internal_transfer") {
      setPaymentMode("upi");
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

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
      category,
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
      onClick={() => !loading && onClose()}
    >
      <div
        className="flex max-h-[92vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-galla-line bg-galla-surface shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-galla-line px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-galla-teal/10 text-galla-teal">
              <Wallet className="h-5 w-5" />
            </div>
            <div>
              <h3 className="font-heading text-lg font-bold text-galla-ink">
                Record Academy Expense
              </h3>
              <p className="text-xs text-galla-ink-soft">
                {hasShopAccess
                  ? "Supports operational costs, Tutor payouts & cross-shop stock transfer."
                  : "Standalone Academy expense ledger."}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={loading}
            className="rounded-lg p-1.5 text-galla-ink-soft transition hover:bg-galla-paper hover:text-galla-ink"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 overflow-y-auto px-6 py-5">
          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-600">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Category */}
          <div>
            <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-galla-ink-soft">
              Expense Category
            </label>
            <div className="flex flex-wrap gap-2">
              {availableCategories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => handleCategoryChange(cat)}
                  className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                    category === cat
                      ? "border-galla-teal bg-galla-teal text-white"
                      : "border-galla-line bg-galla-paper text-galla-ink-soft hover:text-galla-ink"
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          {/* Option B Tutor Auto-Calculator */}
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
                    className="inline-flex items-center gap-1 rounded-lg bg-galla-teal px-3 py-1.5 font-semibold text-white hover:bg-galla-teal/90"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    Use {formatRupee(payoutSuggestion.suggestedAmount)}
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Cross-Module Salon Product Usage */}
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

          {/* Amount & Date */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-galla-ink-soft">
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
                className="w-full rounded-xl border border-galla-line bg-galla-paper px-3.5 py-2.5 text-sm font-semibold text-galla-ink outline-none focus:border-galla-teal read-only:opacity-80"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-galla-ink-soft">
                Expense Date
              </label>
              <input
                type="date"
                value={expenseDate}
                onChange={(e) => setExpenseDate(e.target.value)}
                className="w-full rounded-xl border border-galla-line bg-galla-paper px-3.5 py-2.5 text-sm text-galla-ink outline-none focus:border-galla-teal"
              />
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-galla-ink-soft">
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
                  : "e.g., Practice mannequins & brush kits"
              }
              className="w-full rounded-xl border border-galla-line bg-galla-paper px-3.5 py-2.5 text-sm text-galla-ink outline-none focus:border-galla-teal"
            />
          </div>

          {!isSalonTransfer && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-galla-ink-soft">
                  Payment Mode
                </label>
                <select
                  value={paymentMode}
                  onChange={(e) =>
                    setPaymentMode(
                      e.target.value as
                        | "cash"
                        | "upi"
                        | "card"
                        | "bank_transfer",
                    )
                  }
                  className="w-full rounded-xl border border-galla-line bg-galla-paper px-3.5 py-2.5 text-sm text-galla-ink outline-none focus:border-galla-teal"
                >
                  <option value="upi">UPI</option>
                  <option value="cash">Cash</option>
                  <option value="card">Card</option>
                  <option value="bank_transfer">Bank Transfer</option>
                </select>
              </div>
              {!isTutorPayout && batches.length > 0 && (
                <div>
                  <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-galla-ink-soft">
                    Tag Batch (Optional)
                  </label>
                  <select
                    value={batchId}
                    onChange={(e) => setBatchId(e.target.value)}
                    className="w-full rounded-xl border border-galla-line bg-galla-paper px-3.5 py-2.5 text-sm text-galla-ink outline-none focus:border-galla-teal"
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
          )}

          <div>
            <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-galla-ink-soft">
              Notes
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional reference or bill number..."
              className="w-full rounded-xl border border-galla-line bg-galla-paper px-3.5 py-2.5 text-sm text-galla-ink outline-none focus:border-galla-teal"
            />
          </div>

          <div className="flex items-center justify-end gap-3 border-t border-galla-line pt-4">
            <button
              type="button"
              onClick={onClose}
              disabled={loading}
              className="rounded-xl border border-galla-line px-4 py-2 text-sm font-semibold text-galla-ink-soft transition hover:bg-galla-paper hover:text-galla-ink"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading || (isSalonTransfer && salonProducts.length === 0)}
              className="inline-flex items-center gap-2 rounded-xl bg-galla-teal px-5 py-2 text-sm font-semibold text-white transition hover:bg-galla-teal/90 disabled:opacity-50"
            >
              {loading && <Loader2 className="h-4 w-4 animate-spin" />}
              Save Expense
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
