"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  GraduationCap,
  Layers,
  Loader2,
  Save,
  Store,
} from "lucide-react";
import {
  getHqPlanCatalogItemAction,
  upsertPlanCatalogAction,
} from "@/app/hq/actions";
import {
  formatFeatureCompatibilityLabel,
  isFeatureCompatibleWithModules,
  modeToWorkspaceModules,
  workspaceModulesToMode,
  type WorkspaceModuleMode,
} from "@/lib/features/feature-compatibility";
import type { FeatureCatalogOption } from "@/lib/subscriptions/recharge-calc";
import { HqToast, type HqToastState } from "@/components/hq/hq-toast";
import { useUiLayer } from "@/lib/ui/layer-stack";

export default function PlanCatalogEditorPage() {
  const params = useParams<{ key: string }>();
  const router = useRouter();
  const routeKey = params?.key || "new";
  const isCreateMode = decodeURIComponent(routeKey).toLowerCase() === "new";

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<HqToastState | null>(null);

  const [planKey, setPlanKey] = useState("");
  const [keyManuallyEdited, setKeyManuallyEdited] = useState(false);
  const [showAdvancedKey, setShowAdvancedKey] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [tenantPlanType, setTenantPlanType] = useState<"trial" | "active">("active");
  const [durationDays, setDurationDays] = useState("365");
  const [defaultPriceInr, setDefaultPriceInr] = useState("0");
  const [moduleMode, setModuleMode] = useState<WorkspaceModuleMode>("shop");
  const [bundledFeatures, setBundledFeatures] = useState<string[]>([]);
  const [isActive, setIsActive] = useState(true);
  const [featuresCatalog, setFeaturesCatalog] = useState<FeatureCatalogOption[]>([]);

  useUiLayer(true, () => router.push("/subscriptions?tab=plans"), {
    disabled: loading || saving,
    pushHistory: false,
  });
  useUiLayer(
    isCreateMode && showAdvancedKey,
    () => setShowAdvancedKey(false),
    { disabled: saving, pushHistory: false },
  );

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    getHqPlanCatalogItemAction(routeKey)
      .then((res) => {
        if (cancelled) return;
        if (!res.success) {
          setError(res.error || "Unable to load plan.");
          return;
        }
        setFeaturesCatalog((res.featuresCatalog || []) as FeatureCatalogOption[]);
        if (res.plan) {
          setPlanKey(res.plan.key);
          setName(res.plan.name);
          setDescription(res.plan.description || "");
          setTenantPlanType(res.plan.tenantPlanType);
          setDurationDays(String(res.plan.durationDays ?? 365));
          setDefaultPriceInr(String(res.plan.defaultPriceInr ?? 0));
          setModuleMode(workspaceModulesToMode(res.plan.enabledModules));
          setBundledFeatures(res.plan.bundledFeatures || []);
          setIsActive(Boolean(res.plan.isActive));
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [routeKey]);

  const planModules = modeToWorkspaceModules(moduleMode);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const res = await upsertPlanCatalogAction({
        key: planKey,
        name,
        description,
        tenantPlanType,
        durationDays: Number(durationDays) || 30,
        defaultPriceInr: Number(defaultPriceInr) || 0,
        bundledFeatures,
        enabledModules: planModules,
        isActive,
      });
      if (res.success) {
        setToast({ message: `Saved plan "${name}".`, tone: "success" });
        router.push("/subscriptions?tab=plans");
      } else {
        setError(res.error || "Failed to save plan.");
      }
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-24 text-[13px] text-galla-ink-soft gap-2">
        <Loader2 className="h-4 w-4 animate-spin" />
        Loading plan tier...
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-3xl mx-auto space-y-5">
      <HqToast toast={toast} onClose={() => setToast(null)} />

      <div>
        <Link
          href="/subscriptions?tab=plans"
          className="inline-flex items-center gap-1 text-[12px] font-medium text-galla-ink-soft hover:text-galla-ink mb-1"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Plans
        </Link>
        <h1 className="text-[22px] sm:text-[24px] font-bold text-galla-ink tracking-tight">
          {isCreateMode ? "Create New Plan Tier" : `Edit Plan — ${name || planKey}`}
        </h1>
      </div>

      {error && (
        <div className="rounded-[8px] border border-galla-brick/30 bg-galla-brick-soft px-4 py-3 text-[13px] text-galla-brick">
          {error}
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className="rounded-[10px] border border-galla-line bg-white p-5 sm:p-6 space-y-5"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="sm:col-span-2">
            <label className="block text-[11.5px] font-semibold uppercase text-galla-ink-soft mb-1">
              Plan Name <span className="text-red-500">*</span>
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => {
                const nextName = e.target.value;
                if (isCreateMode && !keyManuallyEdited) {
                  const slug = nextName
                    .toLowerCase()
                    .replace(/[^a-z0-9]+/g, "_")
                    .replace(/^_+|_+$/g, "")
                    .slice(0, 32);
                  setPlanKey(slug || "");
                }
                setName(nextName);
              }}
              placeholder="e.g. Academy Annual Plan"
              className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-3.5 py-2 text-[14px]"
            />
          </div>

          <div className="sm:col-span-2">
            <label className="block text-[11.5px] font-semibold uppercase text-galla-ink-soft mb-1">
              Short Description
            </label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Shown in provisioning and renewal selectors"
              className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-3.5 py-2 text-[13.5px]"
            />
          </div>

          <div>
            <label className="block text-[11.5px] font-semibold uppercase text-galla-ink-soft mb-1">
              Billing Type
            </label>
            <select
              value={tenantPlanType}
              onChange={(e) => setTenantPlanType(e.target.value as "trial" | "active")}
              className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-3 py-2 text-[13.5px]"
            >
              <option value="active">Paid Subscription</option>
              <option value="trial">Free Trial</option>
            </select>
          </div>

          <div>
            <label className="block text-[11.5px] font-semibold uppercase text-galla-ink-soft mb-1">
              Validity Duration (Days)
            </label>
            <input
              type="number"
              min={1}
              required
              value={durationDays}
              onChange={(e) => setDurationDays(e.target.value)}
              className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-3 py-2 font-mono text-[13.5px]"
            />
          </div>

          <div className="sm:col-span-2">
            <label className="block text-[11.5px] font-semibold uppercase text-galla-ink-soft mb-1">
              Base Price (₹)
            </label>
            <input
              type="number"
              min={0}
              required
              value={defaultPriceInr}
              onChange={(e) => setDefaultPriceInr(e.target.value)}
              className="w-full sm:w-64 rounded-[6px] border border-galla-line bg-galla-paper px-3 py-2 font-mono text-[14px] font-bold"
            />
          </div>
        </div>

        {/* Workspace Access */}
        <div className="border-t border-galla-line pt-4 space-y-2.5">
          <label className="block text-[11.5px] font-semibold uppercase text-galla-ink-soft">
            Workspace Access
          </label>
          <div className="grid grid-cols-3 gap-2">
            {[
              { id: "shop" as const, label: "Salon Shop", icon: Store },
              { id: "academy" as const, label: "Academy Only", icon: GraduationCap },
              { id: "both" as const, label: "Shop + Academy", icon: Layers },
            ].map((opt) => {
              const Icon = opt.icon;
              const active = moduleMode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setModuleMode(opt.id);
                    const nextMods = modeToWorkspaceModules(opt.id);
                    setBundledFeatures((prev) =>
                      prev.filter((k) => {
                        const feat = featuresCatalog.find((f) => f.key === k);
                        return feat ? isFeatureCompatibleWithModules(feat, nextMods) : true;
                      }),
                    );
                  }}
                  className={`rounded-[6px] border p-3 text-center space-y-1 cursor-pointer ${
                    active
                      ? "border-galla-ink bg-galla-ink text-white"
                      : "border-galla-line bg-galla-paper/50 text-galla-ink-soft hover:bg-galla-paper"
                  }`}
                >
                  <Icon className="h-4 w-4 mx-auto" />
                  <span className="block text-[12px] font-semibold">{opt.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Compatible Bundled Add-Ons */}
        {featuresCatalog.length > 0 && (
          <div className="border-t border-galla-line pt-4 space-y-2.5">
            <label className="block text-[11.5px] font-semibold uppercase text-galla-ink-soft">
              Included Bundled Add-Ons (Optional)
            </label>
            <div className="space-y-2">
              {featuresCatalog.map((f) => {
                const compatible = isFeatureCompatibleWithModules(f, planModules);
                const checked = compatible && bundledFeatures.includes(f.key);
                const compatLabel = formatFeatureCompatibilityLabel(f);
                return (
                  <label
                    key={f.key}
                    className={`flex items-center justify-between gap-3 rounded-[6px] border p-3 text-[12.5px] ${
                      compatible
                        ? "border-galla-line bg-galla-paper/40 cursor-pointer"
                        : "border-galla-line/60 bg-galla-paper/30 opacity-60 cursor-not-allowed"
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <input
                        type="checkbox"
                        disabled={!compatible}
                        checked={checked}
                        onChange={(e) => {
                          if (!compatible) return;
                          setBundledFeatures((prev) =>
                            e.target.checked
                              ? [...prev, f.key]
                              : prev.filter((k) => k !== f.key),
                          );
                        }}
                        className="accent-galla-teal"
                      />
                      <span className="font-medium text-galla-ink">{f.name}</span>
                    </span>
                    <span
                      className={`rounded px-2 py-0.5 text-[10.5px] font-semibold ${
                        !compatible
                          ? "bg-amber-100 text-amber-800"
                          : "bg-white border border-galla-line text-galla-ink-soft"
                      }`}
                    >
                      {!compatible ? `${compatLabel} only` : compatLabel}
                    </span>
                  </label>
                );
              })}
            </div>
          </div>
        )}

        <label className="flex items-center gap-2 text-[13px] text-galla-ink cursor-pointer">
          <input
            type="checkbox"
            checked={isActive}
            onChange={(e) => setIsActive(e.target.checked)}
            className="accent-galla-teal"
          />
          <span>Show this tier in Add Client &amp; Renew selectors</span>
        </label>

        {/* Advanced Internal Key Collapsed */}
        <div className="border-t border-galla-line pt-3">
          <button
            type="button"
            onClick={() => setShowAdvancedKey((v) => !v)}
            className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-galla-ink-soft hover:text-galla-ink cursor-pointer"
          >
            {showAdvancedKey ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            Advanced Plan Key ({planKey || "auto-generated"})
          </button>
          {showAdvancedKey && (
            <input
              type="text"
              disabled={!isCreateMode}
              value={planKey}
              onChange={(e) => {
                setKeyManuallyEdited(true);
                setPlanKey(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ""));
              }}
              className="mt-2 w-full sm:w-64 rounded-[6px] border border-galla-line bg-galla-paper px-3 py-1.5 font-mono text-[12.5px] disabled:opacity-60"
            />
          )}
        </div>

        <div className="flex justify-end gap-2.5 pt-2 border-t border-galla-line">
          <Link
            href="/subscriptions?tab=plans"
            className="rounded-[6px] border border-galla-line px-4 py-2 text-[13px] font-medium text-galla-ink-soft hover:bg-galla-paper"
          >
            Cancel
          </Link>
          <button
            type="submit"
            disabled={saving || !planKey.trim()}
            className="inline-flex items-center gap-1.5 rounded-[6px] bg-galla-teal hover:bg-galla-teal/90 px-5 py-2 text-[13px] font-semibold text-white cursor-pointer disabled:opacity-60"
          >
            <Save className="h-3.5 w-3.5" />
            {saving ? "Saving..." : "Save Plan"}
          </button>
        </div>
      </form>
    </div>
  );
}
