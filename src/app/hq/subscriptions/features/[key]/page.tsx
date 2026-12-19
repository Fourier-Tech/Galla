"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, Loader2, Save } from "lucide-react";
import {
  getHqFeatureCatalogItemAction,
  upsertFeatureCatalogAction,
} from "@/app/hq/actions";
import { formatFeatureCompatibilityLabel } from "@/lib/features/feature-compatibility";
import { HqToast, type HqToastState } from "@/components/hq/hq-toast";
import { useUiLayer } from "@/lib/ui/layer-stack";

export default function AddonFeatureEditorPage() {
  const params = useParams<{ key: string }>();
  const router = useRouter();
  const featureKey = params?.key || "";

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<HqToastState | null>(null);

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [pricingType, setPricingType] = useState<"free" | "paid">("paid");
  const [defaultAddonPriceInr, setDefaultAddonPriceInr] = useState("0");
  const [billingCycle, setBillingCycle] = useState<
    "monthly" | "yearly" | "one_time" | "included"
  >("yearly");
  const [rolloutStage, setRolloutStage] = useState<"disabled" | "beta" | "live">("live");
  const [compatLabel, setCompatLabel] = useState("Shop & Academy");
  const [enabledCount, setEnabledCount] = useState(0);

  useUiLayer(true, () => router.push("/subscriptions?tab=features"), {
    disabled: loading || saving,
    pushHistory: false,
  });

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    getHqFeatureCatalogItemAction(featureKey)
      .then((res) => {
        if (cancelled) return;
        if (!res.success || !res.feature) {
          setError(res.error || "Add-on not found.");
          return;
        }
        const f = res.feature;
        setName(f.name);
        setDescription(f.description || "");
        setPricingType((f.defaultAddonPriceInr || 0) === 0 ? "free" : "paid");
        setDefaultAddonPriceInr(String(f.defaultAddonPriceInr ?? 0));
        setBillingCycle(f.billingCycle);
        setRolloutStage(f.rolloutStage);
        setCompatLabel(formatFeatureCompatibilityLabel(f));
        setEnabledCount(f.enabledSalonsCount || 0);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [featureKey]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const res = await upsertFeatureCatalogAction({
        key: decodeURIComponent(featureKey).toLowerCase(),
        name,
        description,
        defaultAddonPriceInr:
          pricingType === "free" ? 0 : Math.max(0, Number(defaultAddonPriceInr) || 0),
        billingCycle:
          pricingType === "free" && billingCycle === "included" ? "yearly" : billingCycle,
        rolloutStage,
      });
      if (res.success) {
        setToast({ message: `Saved "${name}".`, tone: "success" });
        router.push("/subscriptions?tab=features");
      } else {
        setError(res.error || "Failed to save add-on.");
      }
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-24 text-[13px] text-galla-ink-soft gap-2">
        <Loader2 className="h-4 w-4 animate-spin" />
        Loading add-on settings...
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-2xl mx-auto space-y-5">
      <HqToast toast={toast} onClose={() => setToast(null)} />

      <div>
        <Link
          href="/subscriptions?tab=features"
          className="inline-flex items-center gap-1 text-[12px] font-medium text-galla-ink-soft hover:text-galla-ink mb-1"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Add-Ons
        </Link>
        <h1 className="text-[22px] sm:text-[24px] font-bold text-galla-ink tracking-tight">
          Edit Add-On — {name || featureKey}
        </h1>
        <p className="text-[12.5px] text-galla-ink-soft mt-0.5">
          Compatibility: <strong className="text-galla-ink">{compatLabel}</strong> · Currently active on{" "}
          <strong className="text-galla-ink">{enabledCount}</strong> client{enabledCount === 1 ? "" : "s"}
        </p>
      </div>

      {error && (
        <div className="rounded-[8px] border border-galla-brick/30 bg-galla-brick-soft px-4 py-3 text-[13px] text-galla-brick">
          {error}
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className="rounded-[10px] border border-galla-line bg-white p-5 sm:p-6 space-y-4"
      >
        <div>
          <label className="block text-[11.5px] font-semibold uppercase text-galla-ink-soft mb-1">
            Add-On Display Name <span className="text-red-500">*</span>
          </label>
          <input
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-3.5 py-2 text-[14px]"
          />
        </div>

        <div>
          <label className="block text-[11.5px] font-semibold uppercase text-galla-ink-soft mb-1">
            Description
          </label>
          <textarea
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-3.5 py-2 text-[13.5px]"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => setPricingType("free")}
            className={`rounded-[6px] border py-2 text-[13px] font-semibold cursor-pointer ${
              pricingType === "free"
                ? "border-galla-teal bg-galla-teal-soft text-galla-teal"
                : "border-galla-line bg-galla-paper text-galla-ink-soft"
            }`}
          >
            Free Add-On (₹0)
          </button>
          <button
            type="button"
            onClick={() => setPricingType("paid")}
            className={`rounded-[6px] border py-2 text-[13px] font-semibold cursor-pointer ${
              pricingType === "paid"
                ? "border-galla-teal bg-galla-teal-soft text-galla-teal"
                : "border-galla-line bg-galla-paper text-galla-ink-soft"
            }`}
          >
            Paid Add-On
          </button>
        </div>

        {pricingType === "paid" && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11.5px] font-semibold uppercase text-galla-ink-soft mb-1">
                Default Fee (₹)
              </label>
              <input
                type="number"
                min={0}
                required
                value={defaultAddonPriceInr}
                onChange={(e) => setDefaultAddonPriceInr(e.target.value)}
                className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-3 py-2 font-mono text-[14px] font-bold"
              />
            </div>
            <div>
              <label className="block text-[11.5px] font-semibold uppercase text-galla-ink-soft mb-1">
                Billing Cycle
              </label>
              <select
                value={billingCycle}
                onChange={(e) =>
                  setBillingCycle(
                    e.target.value as "monthly" | "yearly" | "one_time" | "included",
                  )
                }
                className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-3 py-2 text-[13.5px]"
              >
                <option value="yearly">Yearly</option>
                <option value="monthly">Monthly</option>
                <option value="one_time">One-Time</option>
              </select>
            </div>
          </div>
        )}

        <div>
          <label className="block text-[11.5px] font-semibold uppercase text-galla-ink-soft mb-1">
            Availability Status
          </label>
          <select
            value={rolloutStage}
            onChange={(e) =>
              setRolloutStage(e.target.value as "disabled" | "beta" | "live")
            }
            className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-3 py-2 text-[13.5px]"
          >
            <option value="live">Active (Available everywhere compatible)</option>
            <option value="beta">Beta</option>
            <option value="disabled">Disabled (Hidden from new sales)</option>
          </select>
        </div>

        <div className="flex justify-end gap-2.5 pt-3 border-t border-galla-line">
          <Link
            href="/subscriptions?tab=features"
            className="rounded-[6px] border border-galla-line px-4 py-2 text-[13px] font-medium text-galla-ink-soft hover:bg-galla-paper"
          >
            Cancel
          </Link>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-[6px] bg-galla-teal hover:bg-galla-teal/90 px-5 py-2 text-[13px] font-semibold text-white cursor-pointer disabled:opacity-60"
          >
            <Save className="h-3.5 w-3.5" />
            {saving ? "Saving..." : "Save Add-On"}
          </button>
        </div>
      </form>
    </div>
  );
}
