"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  X,
  Zap,
  Calendar,
  Loader2,
  CheckCircle2,
  FileSignature,
  ReceiptIndianRupee,
} from "lucide-react";
import { rechargeTenantPlanAction } from "@/app/hq/actions";
import { useUiLayer } from "@/lib/ui/layer-stack";
import {
  calculateRechargeExpiry,
  calculateSuggestedRechargeTotal,
} from "@/lib/subscriptions/recharge-calc";
import { FieldLabel } from "@/components/hq/field-label";

export interface PlanCatalogOption {
  key: string;
  name: string;
  tenantPlanType: "trial" | "active" | "lifetime";
  durationDays: number | null;
  defaultPriceInr: number;
  bundledFeatures: string[];
  isActive: boolean;
}

export interface FeatureCatalogOption {
  key: string;
  name: string;
  defaultAddonPriceInr: number;
  billingCycle: "monthly" | "yearly" | "one_time" | "included";
}

export interface RechargeSalonTarget {
  _id: string;
  name: string;
  tenantCode?: string;
  planType: string;
  planKey?: string;
  planExpiresAt: string | null;
  status: string;
  enabledAddonKeys?: string[];
}

interface Props {
  isOpen: boolean;
  salon: RechargeSalonTarget | null;
  salonsList?: RechargeSalonTarget[];
  plansCatalog: PlanCatalogOption[];
  featuresCatalog: FeatureCatalogOption[];
  onClose: () => void;
  onSuccess?: (message: string) => void;
  onGenerateDocument?: (
    tenantId: string,
    docType: "agreement" | "receipt",
    eventId?: string | null,
  ) => void;
}

const PAYMENT_MODES = [
  { id: "upi" as const, label: "UPI" },
  { id: "bank_transfer" as const, label: "Bank" },
  { id: "card" as const, label: "Card" },
  { id: "cash" as const, label: "Cash" },
  { id: "complimentary" as const, label: "Free" },
];

export function RechargeModal({
  isOpen,
  salon,
  salonsList = [],
  plansCatalog,
  featuresCatalog,
  onClose,
  onSuccess,
  onGenerateDocument,
}: Props) {
  const [selectedTenantId, setSelectedTenantId] = useState("");
  const [planKey, setPlanKey] = useState("yearly");
  const [durationDays, setDurationDays] = useState<number | null>(365);
  const [amountPaid, setAmountPaid] = useState("4999");
  const [paymentMode, setPaymentMode] = useState<
    "upi" | "bank_transfer" | "cash" | "card" | "complimentary"
  >("upi");
  const [paymentNote, setPaymentNote] = useState("");
  const [sendEmailNotice, setSendEmailNotice] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [completedTarget, setCompletedTarget] = useState<{
    tenantId: string;
    salonName: string;
    planName: string;
    amount: number;
    eventId: string | null;
  } | null>(null);

  useUiLayer(isOpen, onClose, { disabled: loading });

  const activePlans = useMemo(
    () => plansCatalog.filter((p) => p.isActive),
    [plansCatalog],
  );

  const resolvedSalon = useMemo(() => {
    if (salon) return salon;
    return salonsList.find((s) => s._id === selectedTenantId) || salonsList[0] || null;
  }, [salon, salonsList, selectedTenantId]);

  const selectedPlan = useMemo(
    () => activePlans.find((p) => p.key === planKey) || activePlans[0] || null,
    [activePlans, planKey],
  );

  const enabledAddons = useMemo(() => {
    if (!resolvedSalon?.enabledAddonKeys?.length) return [];
    const keySet = new Set(resolvedSalon.enabledAddonKeys);
    return featuresCatalog.filter((f) => keySet.has(f.key));
  }, [resolvedSalon, featuresCatalog]);

  // Initialize when modal opens or target salon changes
  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    setPaymentNote("");
    setCompletedTarget(null);
    const target = salon || salonsList[0] || null;
    if (target) {
      setSelectedTenantId(target._id);
      const resolvedInitialKey =
        target.planKey && activePlans.some((p) => p.key === target.planKey)
          ? target.planKey
          : target.planKey === "yearly" && activePlans.some((p) => p.key === "active")
            ? "active"
            : activePlans.find((p) => p.key === "active" || p.key === "yearly")?.key ||
              activePlans[0]?.key ||
              "active";
      const planObj =
        activePlans.find((p) => p.key === resolvedInitialKey) || activePlans[0];
      if (planObj) {
        setPlanKey(planObj.key);
        setDurationDays(planObj.durationDays);
        const targetAddonKeys = new Set(target.enabledAddonKeys || []);
        const targetAddons = featuresCatalog.filter(
          (f) => targetAddonKeys.has(f.key) && f.defaultAddonPriceInr > 0,
        );
        const suggested = calculateSuggestedRechargeTotal({
          planPriceInr: planObj.defaultPriceInr,
          durationDays: planObj.durationDays,
          enabledAddons: targetAddons.map((a) => ({
            addonPriceInr: a.defaultAddonPriceInr,
            billingCycle: a.billingCycle,
          })),
        });
        setAmountPaid(String(suggested));
      }
    }
  }, [isOpen, salon, salonsList, activePlans, featuresCatalog]);

  if (!isOpen) return null;

  const handlePlanSelect = (key: string) => {
    setPlanKey(key);
    const planObj = activePlans.find((p) => p.key === key);
    if (!planObj) return;
    setDurationDays(planObj.durationDays);
    if (planObj.defaultPriceInr === 0 && planObj.tenantPlanType === "trial") {
      setAmountPaid("0");
      setPaymentMode("complimentary");
    } else {
      const suggested = calculateSuggestedRechargeTotal({
        planPriceInr: planObj.defaultPriceInr,
        durationDays: planObj.durationDays,
        enabledAddons: enabledAddons.map((a) => ({
          addonPriceInr: a.defaultAddonPriceInr,
          billingCycle: a.billingCycle,
        })),
      });
      setAmountPaid(String(suggested));
      if (paymentMode === "complimentary") setPaymentMode("upi");
    }
  };

  const newExpiryPreview = selectedPlan
    ? calculateRechargeExpiry({
        currentExpiresAt: resolvedSalon?.planExpiresAt,
        durationDays: selectedPlan.tenantPlanType === "lifetime" ? null : durationDays,
        isLifetime: selectedPlan.tenantPlanType === "lifetime",
      })
    : null;

  const isExtendingFromFuture = Boolean(
    resolvedSalon?.planExpiresAt &&
      new Date(resolvedSalon.planExpiresAt).getTime() > Date.now(),
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resolvedSalon || !selectedPlan) return;

    const numericAmount = Number(amountPaid);
    if (Number.isNaN(numericAmount) || numericAmount < 0) {
      setError("Please enter a valid recharge amount (₹0 or above).");
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const res = await rechargeTenantPlanAction({
        tenantId: resolvedSalon._id,
        planKey: selectedPlan.key,
        durationDays: selectedPlan.tenantPlanType === "lifetime" ? null : durationDays,
        amountPaid: numericAmount,
        paymentMode,
        paymentNote: paymentNote.trim() || undefined,
        sendEmailNotice,
      });

      if (res.success) {
        onSuccess?.(
          `Recharged ${resolvedSalon.name} (${selectedPlan.name}) for ₹${numericAmount.toLocaleString("en-IN")}.`,
        );
        if (selectedPlan.tenantPlanType !== "trial" && onGenerateDocument) {
          setCompletedTarget({
            tenantId: resolvedSalon._id,
            salonName: resolvedSalon.name,
            planName: selectedPlan.name,
            amount: numericAmount,
            eventId: res.eventId || null,
          });
        } else {
          onClose();
        }
      } else {
        setError(res.error || "Failed to record recharge.");
      }
    } catch {
      setError("Network error while recording recharge.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      onClick={() => {
        if (!loading) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-galla-ink/50 p-3 sm:p-4 backdrop-blur-xs font-sans"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg max-h-[90dvh] flex flex-col rounded-[10px] bg-white shadow-2xl border border-galla-line overflow-hidden"
      >
        {/* Sticky Header */}
        <div className="flex items-center justify-between gap-3 border-b border-galla-line px-5 py-4 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <div className="h-8 w-8 rounded-[6px] bg-galla-teal-soft text-galla-teal flex items-center justify-center shrink-0">
              <Zap className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-[16px] font-bold text-galla-ink truncate">
                Recharge Subscription
              </h2>
              {resolvedSalon && (
                <p className="text-[12px] text-galla-ink-soft truncate">
                  {resolvedSalon.name}{" "}
                  {resolvedSalon.tenantCode ? `(${resolvedSalon.tenantCode})` : ""}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-[6px] p-1.5 text-galla-ink-soft hover:bg-galla-paper"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body / Completion Card */}
        {completedTarget ? (
          <div className="p-6 space-y-4 text-center">
            <div className="h-11 w-11 rounded-full bg-galla-sage text-white flex items-center justify-center mx-auto">
              <CheckCircle2 className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-[15.5px] font-bold text-galla-ink">
                Subscription Recorded for {completedTarget.salonName}
              </h3>
              <p className="text-[12.5px] text-galla-ink-soft mt-1">
                {completedTarget.planName} &middot; ₹
                {completedTarget.amount.toLocaleString("en-IN")}. Generate their Commercial Bill or B2B Agreement now, or skip and generate anytime from Salon Details.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  const target = completedTarget;
                  onClose();
                  onGenerateDocument?.(target.tenantId, "receipt", target.eventId);
                }}
                className="inline-flex items-center gap-1.5 rounded-[6px] bg-galla-teal px-4 py-2 text-[12.5px] font-semibold text-white hover:bg-galla-teal/90 cursor-pointer shadow-xs"
              >
                <ReceiptIndianRupee className="h-3.5 w-3.5" />
                Generate Bill / Receipt
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = completedTarget;
                  onClose();
                  onGenerateDocument?.(target.tenantId, "agreement", target.eventId);
                }}
                className="inline-flex items-center gap-1.5 rounded-[6px] border border-galla-line bg-white px-3.5 py-2 text-[12.5px] font-semibold text-galla-ink hover:bg-galla-paper cursor-pointer"
              >
                <FileSignature className="h-3.5 w-3.5 text-galla-teal" />
                Generate Agreement
              </button>
            </div>
          </div>
        ) : (
          <form
            id="hq-recharge-form"
            onSubmit={handleSubmit}
            className="flex-1 overflow-y-auto p-5 space-y-4"
          >
          {error && (
            <div className="rounded-[6px] border border-red-200 bg-red-50 px-3 py-2 text-[12.5px] font-medium text-red-800">
              {error}
            </div>
          )}

          {!salon && salonsList.length > 0 && (
            <div>
              <FieldLabel
                label="Select Salon"
                htmlFor="recharge-salon-select"
                details="Choose the salon whose subscription you want to extend or renew."
              />
              <select
                id="recharge-salon-select"
                value={selectedTenantId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setSelectedTenantId(nextId);
                  const nextSalon = salonsList.find((s) => s._id === nextId);
                  if (nextSalon && selectedPlan) {
                    const nextAddonSet = new Set(nextSalon.enabledAddonKeys || []);
                    const nextAddons = featuresCatalog.filter(
                      (f) => nextAddonSet.has(f.key) && f.defaultAddonPriceInr > 0,
                    );
                    const suggested = calculateSuggestedRechargeTotal({
                      planPriceInr: selectedPlan.defaultPriceInr,
                      durationDays: selectedPlan.durationDays,
                      enabledAddons: nextAddons.map((a) => ({
                        addonPriceInr: a.defaultAddonPriceInr,
                        billingCycle: a.billingCycle,
                      })),
                    });
                    setAmountPaid(String(suggested));
                  }
                }}
                className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-3 py-2 text-[13.5px] font-medium text-galla-ink focus:border-galla-teal focus:outline-none"
              >
                {salonsList.map((s) => (
                  <option key={s._id} value={s._id}>
                    {s.name} {s.tenantCode ? `(${s.tenantCode})` : ""}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Plan Selection */}
          <div>
            <FieldLabel
              label="Select Recharge Tier"
              details="Pick a plan tier from your Plan Catalog. Duration and total price (including this salon's enabled paid add-ons) auto-fill below."
              className="block text-[11px] font-semibold uppercase tracking-wide text-galla-ink-soft mb-1.5"
            />
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {activePlans.map((p) => {
                const active = selectedPlan?.key === p.key;
                return (
                  <button
                    key={p.key}
                    type="button"
                    onClick={() => handlePlanSelect(p.key)}
                    className={`rounded-[6px] border px-3 py-2 text-left transition-colors cursor-pointer ${
                      active
                        ? "border-galla-teal bg-galla-teal-soft text-galla-teal"
                        : "border-galla-line bg-white hover:bg-galla-paper text-galla-ink"
                    }`}
                  >
                    <p className="text-[12.5px] font-bold truncate">{p.name}</p>
                    <p className="text-[11px] opacity-80 font-mono mt-0.5">
                      ₹{p.defaultPriceInr.toLocaleString("en-IN")}
                      {p.durationDays ? ` · ${p.durationDays}d` : " · Forever"}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Custom Days + Expiry Preview */}
          {selectedPlan && selectedPlan.tenantPlanType !== "lifetime" && (
            <div className="rounded-[8px] border border-galla-line bg-galla-paper p-3.5 space-y-2.5">
              <div className="flex items-start justify-between gap-3">
                <div className="flex-1 min-w-0">
                  <FieldLabel
                    label="Duration (Days)"
                    htmlFor="recharge-duration-days"
                    details="Total days added from today (or added onto their existing future expiry date). All active add-ons also renew for the same date."
                    className="text-[11.5px] font-semibold text-galla-ink-soft"
                  />
                </div>
                <input
                  id="recharge-duration-days"
                  type="number"
                  min={1}
                  max={3650}
                  value={durationDays || ""}
                  onChange={(e) => setDurationDays(parseInt(e.target.value) || 30)}
                  className="w-24 rounded-[6px] border border-galla-line bg-white px-2.5 py-1 text-right font-mono text-[13px] font-semibold text-galla-ink focus:border-galla-teal focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-between gap-2 text-[12px] pt-1 border-t border-galla-line/70">
                <span className="flex items-center gap-1.5 text-galla-ink-soft">
                  <Calendar className="h-3.5 w-3.5 text-galla-teal" />
                  {isExtendingFromFuture ? "Extends current expiry:" : "Valid until:"}
                </span>
                <span className="font-mono font-bold text-galla-teal">
                  {newExpiryPreview
                    ? newExpiryPreview.toLocaleDateString("en-IN", {
                        day: "2-digit",
                        month: "short",
                        year: "numeric",
                      })
                    : "Lifetime"}
                </span>
              </div>
            </div>
          )}

          {/* Breakdown if Add-ons exist */}
          {enabledAddons.length > 0 && selectedPlan && (
            <div className="rounded-[6px] border border-galla-line bg-white px-3 py-2 text-[11.5px] text-galla-ink-soft space-y-1">
              <p className="font-semibold text-galla-ink">
                Included Active Add-Ons ({enabledAddons.length}):
              </p>
              <p>
                Base ₹{selectedPlan.defaultPriceInr.toLocaleString("en-IN")} +{" "}
                {enabledAddons.map((a) => `${a.name} (₹${a.defaultAddonPriceInr})`).join(", ")}
              </p>
            </div>
          )}

          {/* Payment Details */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <FieldLabel
                label="Amount Received (₹)"
                htmlFor="recharge-amount-paid"
                details="Pre-filled from base plan + any paid add-ons on this salon. Edit to override with a negotiated or custom amount."
              />
              <input
                id="recharge-amount-paid"
                type="number"
                min={0}
                required
                value={amountPaid}
                onChange={(e) => setAmountPaid(e.target.value)}
                className="w-full rounded-[6px] border border-galla-line bg-white px-3 py-2 font-mono text-[14px] font-bold text-galla-ink focus:border-galla-teal focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wide text-galla-ink-soft mb-1">
                Payment Mode
              </label>
              <div className="grid grid-cols-5 gap-1">
                {PAYMENT_MODES.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setPaymentMode(m.id)}
                    className={`rounded-[5px] border py-2 text-[11px] font-semibold cursor-pointer transition-colors ${
                      paymentMode === m.id
                        ? "border-galla-ink bg-galla-ink text-white"
                        : "border-galla-line bg-white text-galla-ink-soft hover:bg-galla-paper"
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div>
            <input
              type="text"
              maxLength={300}
              value={paymentNote}
              onChange={(e) => setPaymentNote(e.target.value)}
              placeholder="UPI transaction ID / invoice reference (optional)"
              className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-3 py-2 text-[13px] text-galla-ink focus:border-galla-teal focus:outline-none"
            />
          </div>

          <label className="flex items-center gap-2 text-[12px] text-galla-ink-soft cursor-pointer select-none">
            <input
              type="checkbox"
              checked={sendEmailNotice}
              onChange={(e) => setSendEmailNotice(e.target.checked)}
              className="accent-galla-teal h-3.5 w-3.5"
            />
            Send recharge confirmation email to shop owner
          </label>
        </form>
        )}

        {/* Sticky Footer */}
        <div className="flex items-center justify-end gap-2 border-t border-galla-line bg-galla-paper/60 px-5 py-3.5 shrink-0">
          {completedTarget ? (
            <button
              type="button"
              onClick={onClose}
              className="rounded-[6px] border border-galla-line bg-white px-4 py-2 text-[12.5px] font-semibold text-galla-ink hover:bg-galla-paper cursor-pointer"
            >
              Skip / Done
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={onClose}
                className="rounded-[6px] border border-galla-line bg-white px-4 py-2 text-[12.5px] font-medium text-galla-ink-soft hover:bg-galla-paper cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                form="hq-recharge-form"
                disabled={loading || !resolvedSalon}
                className="inline-flex items-center gap-1.5 rounded-[6px] bg-galla-teal px-4 py-2 text-[12.5px] font-semibold text-white hover:bg-galla-teal/90 disabled:opacity-50 cursor-pointer shadow-sm"
              >
                {loading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-3.5 w-3.5" />
                )}
                Confirm Recharge
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
