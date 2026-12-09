"use client";

import React, { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  Plus,
  Search,
  RefreshCw,
  Loader2,
  CheckCircle,
  XCircle,
  Clock,
  SlidersHorizontal,
  ExternalLink,
  History,
  ShieldAlert,
  ShieldCheck,
  Send,
  AlertTriangle,
  Zap,
  X,
} from "lucide-react";
import {
  checkHqSessionAction,
  getSalonsAction,
  runPlanExpiryCheckAction,
  toggleTenantStatusAction,
  type PlanType,
} from "@/app/hq/actions";
import { ProvisionSalonModal } from "@/components/hq/modals/provision-salon-modal";
import { ManagePlanModal } from "@/components/hq/modals/manage-plan-modal";
import { ImpersonateReasonModal } from "@/components/hq/modals/impersonate-reason-modal";
import { SalonDetailsDrawer } from "@/components/hq/modals/salon-details-drawer";
import {
  RechargeModal,
  type FeatureCatalogOption,
  type PlanCatalogOption,
} from "@/components/hq/modals/recharge-modal";
import {
  SalonDocumentGeneratorModal,
  type DocumentKind,
} from "@/components/hq/modals/salon-document-generator-modal";
import { useUiLayer } from "@/lib/ui/layer-stack";
import { getCalendarDaysRemaining } from "@/lib/subscriptions/recharge-calc";

interface SalonRow {
  _id: string;
  name: string;
  slug: string;
  tenantCode: string;
  phone: string;
  address: string;
  gstin: string;
  hasGstin: boolean;
  googleReviewUrl?: string;
  ownerEmail: string;
  lastRoleLoginAt: string | null;
  status: "active" | "suspended" | "trial";
  suspendedReason: string | null;
  planType: PlanType;
  planKey: string;
  planName?: string;
  planExpiresAt: string | null;
  pendingPlan?: {
    planType: "trial" | "active";
    planKey: string;
    planName: string;
    startsAt: string;
    expiresAt: string;
  } | null;
  expiredDays?: number | null;
  isEligibleForHardDelete?: boolean;
  currency: string;
  activeAddonsCount: number;
  enabledAddonKeys: string[];
  createdAt: string;
  updatedAt: string;
}

type StatusFilter =
  | "all"
  | "active"
  | "trial"
  | "near_expiry"
  | "suspended"
  | "expired_30d";
type SortOption = "newest" | "oldest" | "expiring" | "name";

function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function getDaysRemaining(iso: string | null): number | null {
  return getCalendarDaysRemaining(iso);
}

function isNearExpirySalon(status: string, planExpiresAt: string | null): boolean {
  if (status === "suspended" || !planExpiresAt) return false;
  const expMs = new Date(planExpiresAt).getTime();
  if (Number.isNaN(expMs) || expMs <= Date.now()) return false;
  const days = getDaysRemaining(planExpiresAt);
  return days !== null && days >= 0 && days <= 10;
}

function StatusBadge({
  status,
  suspendedReason,
}: {
  status: SalonRow["status"];
  suspendedReason?: string | null;
}) {
  const map = {
    active: {
      label: "Active",
      icon: CheckCircle,
      cls: "bg-galla-sage-soft text-galla-sage",
    },
    trial: {
      label: "Trial",
      icon: Clock,
      cls: "bg-galla-brass-soft text-galla-brass",
    },
    suspended: {
      label: suspendedReason === "plan_expired" ? "Suspended (Expired)" : "Suspended",
      icon: XCircle,
      cls: "bg-galla-brick-soft text-galla-brick",
    },
  };
  const badge = map[status] || map.active;
  const Icon = badge.icon;
  return (
    <span
      className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${badge.cls}`}
    >
      <Icon className="h-3 w-3 shrink-0" />
      {badge.label}
    </span>
  );
}

function PlanBadge({
  plan,
  planKey,
  planName,
}: {
  plan: SalonRow["planType"];
  planKey?: string;
  planName?: string;
}) {
  const map = {
    trial: "bg-galla-paper text-galla-ink-soft border border-galla-line",
    active: "bg-galla-teal/10 text-galla-teal font-semibold",
  };
  const label =
    planName ||
    (planKey && planKey !== "active"
      ? planKey
      : plan === "active"
        ? "Base Plan"
        : "Trial");
  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] ${map[plan] || map.trial}`}
    >
      {label}
    </span>
  );
}

function SalonsDirectoryContent() {
  const searchParams = useSearchParams();
  const initialParam = (searchParams.get("filter") ||
    searchParams.get("status") ||
    "all") as StatusFilter;

  const [salons, setSalons] = useState<SalonRow[]>([]);
  const [plansCatalog, setPlansCatalog] = useState<PlanCatalogOption[]>([]);
  const [featuresCatalog, setFeaturesCatalog] = useState<FeatureCatalogOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [runningCron, setRunningCron] = useState(false);
  const [docGeneratorTarget, setDocGeneratorTarget] = useState<{
    tenantId: string;
    docType: DocumentKind;
    eventId?: string | null;
  } | null>(null);

  const [searchQuery, setSearchQuery] = useState("");
  const [filterStatus, setFilterStatus] = useState<StatusFilter>(
    ["all", "active", "trial", "near_expiry", "suspended", "expired_30d"].includes(
      initialParam,
    )
      ? initialParam
      : "all",
  );
  const [sortBy, setSortBy] = useState<SortOption>("newest");

  const [toast, setToast] = useState<{
    message: string;
    tone: "success" | "error";
  } | null>(null);

  const [showProvisionModal, setShowProvisionModal] = useState(false);
  const [editingSalon, setEditingSalon] = useState<SalonRow | null>(null);
  const [rechargingSalon, setRechargingSalon] = useState<SalonRow | null>(null);
  const [detailsTenantId, setDetailsTenantId] = useState<string | null>(null);
  const [impersonatingSalon, setImpersonatingSalon] = useState<SalonRow | null>(null);
  const [statusDialog, setStatusDialog] = useState<{
    salon: SalonRow;
    suspend: boolean;
  } | null>(null);
  const [statusReason, setStatusReason] = useState("");
  const [statusUpdating, setStatusUpdating] = useState(false);

  useUiLayer(
    Boolean(statusDialog),
    () => {
      setStatusDialog(null);
      setStatusReason("");
    },
    { disabled: statusUpdating },
  );

  useEffect(() => {
    const f = searchParams.get("filter") || searchParams.get("status");
    if (
      f &&
      ["all", "active", "trial", "near_expiry", "suspended", "expired_30d"].includes(
        f,
      )
    ) {
      setFilterStatus(f as StatusFilter);
    } else if (!f) {
      setFilterStatus("all");
    }

    const openId = searchParams.get("open");
    if (openId) {
      setDetailsTenantId(openId);
    }
  }, [searchParams]);

  const handleSelectFilter = (nextFilter: StatusFilter) => {
    setFilterStatus(nextFilter);
    if (typeof window !== "undefined") {
      const url = nextFilter === "all" ? "/salons" : `/salons?filter=${nextFilter}`;
      if (window.location.pathname + window.location.search !== url) {
        window.history.replaceState(window.history.state, "", url);
      }
    }
  };

  const showToast = useCallback(
    (message: string, tone: "success" | "error" = "success") => {
      setToast({ message, tone });
    },
    [],
  );

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(t);
  }, [toast]);

  const fetchSalons = useCallback(async () => {
    setLoading(true);
    try {
      const res = await getSalonsAction();
      if (!res.success && res.error?.includes("Unauthorized")) {
        window.location.replace("/login?evicted=1");
        return;
      }
      if (res.success && res.salons) {
        setSalons(res.salons as SalonRow[]);
        if (res.plansCatalog) setPlansCatalog(res.plansCatalog);
        if (res.featuresCatalog) setFeaturesCatalog(res.featuresCatalog);
      } else {
        showToast(res.error || "Failed to load salons.", "error");
      }
    } catch {
      showToast("Network error loading salons.", "error");
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    fetchSalons();
  }, [fetchSalons]);

  useEffect(() => {
    const interval = setInterval(async () => {
      try {
        const res = await checkHqSessionAction();
        if (!res.valid) {
          window.location.replace("/login?evicted=1");
        }
      } catch {
        // ignore transient errors
      }
    }, 30000);
    return () => clearInterval(interval);
  }, []);

  const planNameMap = useMemo(
    () => new Map(plansCatalog.map((p) => [p.key, p.name])),
    [plansCatalog],
  );

  const nearExpiryCount = useMemo(
    () => salons.filter((s) => isNearExpirySalon(s.status, s.planExpiresAt)).length,
    [salons],
  );

  const expired30dCount = useMemo(
    () => salons.filter((s) => Boolean(s.isEligibleForHardDelete)).length,
    [salons],
  );

  const filteredSalons = useMemo(() => {
    let list = [...salons];

    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      list = list.filter(
        (s) =>
          s.name.toLowerCase().includes(q) ||
          s.tenantCode.toLowerCase().includes(q) ||
          s.ownerEmail.toLowerCase().includes(q) ||
          s.phone.toLowerCase().includes(q) ||
          s.gstin.toLowerCase().includes(q),
      );
    }

    if (filterStatus !== "all") {
      if (filterStatus === "near_expiry") {
        list = list.filter((s) => isNearExpirySalon(s.status, s.planExpiresAt));
      } else if (filterStatus === "expired_30d") {
        list = list.filter((s) => Boolean(s.isEligibleForHardDelete));
      } else {
        list = list.filter((s) => s.status === filterStatus);
      }
    }

    if (sortBy === "oldest") {
      list.sort(
        (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
      );
    } else if (sortBy === "name") {
      list.sort((a, b) => a.name.localeCompare(b.name));
    } else if (sortBy === "expiring") {
      list.sort((a, b) => {
        const aTime = a.planExpiresAt
          ? new Date(a.planExpiresAt).getTime()
          : Number.MAX_SAFE_INTEGER;
        const bTime = b.planExpiresAt
          ? new Date(b.planExpiresAt).getTime()
          : Number.MAX_SAFE_INTEGER;
        return aTime - bTime;
      });
    } else {
      list.sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      );
    }

    return list;
  }, [salons, searchQuery, filterStatus, sortBy]);

  const handleRunExpiryCheck = async () => {
    setRunningCron(true);
    try {
      const res = await runPlanExpiryCheckAction();
      if (res.success && res.result) {
        showToast(
          `Expiry check completed — ${res.result.emailsSent} email(s) dispatched, ${res.result.autoSuspended} expired salon(s) suspended.`,
        );
        fetchSalons();
      } else {
        showToast(res.error || "Expiry check failed.", "error");
      }
    } catch {
      showToast("Network error running expiry check.", "error");
    } finally {
      setRunningCron(false);
    }
  };

  const handleConfirmToggleStatus = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!statusDialog) return;
    setStatusUpdating(true);
    try {
      const res = await toggleTenantStatusAction(
        statusDialog.salon._id,
        statusDialog.suspend,
        statusReason.trim() || undefined,
      );
      if (res.success) {
        showToast(
          `${statusDialog.salon.name} has been ${statusDialog.suspend ? "suspended" : "reactivated"}.`,
        );
        setStatusDialog(null);
        setStatusReason("");
        fetchSalons();
      } else {
        showToast(res.error || "Failed to update salon status.", "error");
      }
    } catch {
      showToast("Network error updating salon status.", "error");
    } finally {
      setStatusUpdating(false);
    }
  };

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-5">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-[24px] font-bold text-galla-ink">Manage Salons</h1>
          <p className="text-[13px] text-galla-ink-soft mt-0.5">
            {salons.length} salon{salons.length !== 1 ? "s" : ""} registered on Galla
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={handleRunExpiryCheck}
            disabled={runningCron}
            className="flex items-center gap-1.5 px-3 py-2 border border-amber-300 bg-amber-50 hover:bg-amber-100 rounded-[6px] text-[12px] font-semibold text-amber-900 transition-colors cursor-pointer disabled:opacity-40 shadow-2xs"
          >
            <Send className={`h-3.5 w-3.5 ${runningCron ? "animate-spin" : ""}`} />
            <span>{runningCron ? "Running Check..." : "Run Expiry Automation"}</span>
          </button>
          <button
            type="button"
            onClick={fetchSalons}
            disabled={loading}
            className="flex items-center gap-1.5 px-3 py-2 border border-galla-line rounded-[6px] text-[12px] font-medium text-galla-ink-soft hover:bg-galla-paper transition-colors cursor-pointer disabled:opacity-40 bg-white"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => setShowProvisionModal(true)}
            className="flex items-center gap-1.5 bg-galla-teal hover:bg-galla-teal/90 text-white px-4 py-2 rounded-[6px] text-[13px] font-semibold transition-colors cursor-pointer shadow-sm"
          >
            <Plus className="h-4 w-4" />
            Provision Salon
          </button>
        </div>
      </div>

      {/* Inline Toast Notice */}
      {toast && (
        <div
          className={`flex items-center justify-between gap-3 rounded-[8px] border px-4 py-2.5 text-[13px] shadow-2xs ${
            toast.tone === "error"
              ? "border-red-300 bg-red-50 text-red-900"
              : "border-emerald-300 bg-emerald-50 text-emerald-900"
          }`}
        >
          <span>{toast.message}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="rounded p-0.5 hover:bg-black/5 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Near Expiry Alert Banner */}
      {nearExpiryCount > 0 && filterStatus !== "near_expiry" && (
        <div className="bg-gradient-to-r from-amber-50 via-orange-50 to-amber-50 border border-amber-300 rounded-[10px] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-full bg-amber-100 border border-amber-300 text-amber-800 flex items-center justify-center shrink-0">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-[14px] font-bold text-amber-950">
                Action Needed: {nearExpiryCount} Salon Plan
                {nearExpiryCount !== 1 ? "s" : ""} Near Expiration
              </h3>
              <p className="text-[12.5px] text-amber-800 mt-0.5">
                Automated email reminders run at 10d, 3d, and 1d intervals before
                expiration.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => handleSelectFilter("near_expiry")}
            className="px-3.5 py-1.5 bg-amber-700 hover:bg-amber-800 text-white text-[12px] font-bold rounded-[6px] transition-colors shrink-0 shadow-xs cursor-pointer"
          >
            Filter Near Expiry ({nearExpiryCount})
          </button>
        </div>
      )}

      {/* Search, Sort & Filter Bar */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {[
            { id: "all" as const, label: `All (${salons.length})` },
            { id: "near_expiry" as const, label: `Near Expiry (${nearExpiryCount})` },
            { id: "active" as const, label: "Active" },
            { id: "trial" as const, label: "Trial" },
            { id: "suspended" as const, label: "Suspended" },
            ...(expired30dCount > 0
              ? [{ id: "expired_30d" as const, label: `Expired 30d+ (${expired30dCount})` }]
              : []),
          ].map((tab) => {
            const active = filterStatus === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleSelectFilter(tab.id)}
                className={`px-3 py-1.5 rounded-[6px] text-[12.5px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  active
                    ? tab.id === "near_expiry"
                      ? "bg-amber-700 text-white font-semibold shadow-xs"
                      : "bg-galla-ink text-white font-semibold shadow-xs"
                    : "bg-white text-galla-ink-soft hover:bg-galla-paper border border-galla-line"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap">
          <div className="relative flex-1 sm:w-64">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-galla-ink-soft" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search name, code, email, phone..."
              className="w-full rounded-[6px] border border-galla-line bg-white pl-8 pr-3 py-1.5 text-[12.5px] text-galla-ink placeholder:text-galla-ink-soft/60 focus:border-galla-teal focus:outline-none"
            />
          </div>
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as SortOption)}
            className="rounded-[6px] border border-galla-line bg-white px-2.5 py-1.5 text-[12.5px] font-medium text-galla-ink focus:border-galla-teal focus:outline-none"
          >
            <option value="newest">Newest First</option>
            <option value="oldest">Oldest First</option>
            <option value="expiring">Expiring Soonest</option>
            <option value="name">Name A–Z</option>
          </select>
        </div>
      </div>

      {/* Content */}
      {loading ? (
        <div className="flex items-center justify-center rounded-[10px] border border-galla-line bg-white py-20 text-[13px] text-galla-ink-soft gap-2">
          <Loader2 className="h-4 w-4 animate-spin" />
          Loading salons...
        </div>
      ) : filteredSalons.length === 0 ? (
        <div className="rounded-[10px] border border-galla-line bg-white p-12 text-center text-[13px] text-galla-ink-soft">
          No salons match the current filter.
        </div>
      ) : (
        <>
          {/* Desktop Table */}
          <div className="hidden lg:block overflow-hidden rounded-[10px] border border-galla-line bg-white shadow-2xs">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-galla-line bg-galla-paper/60 text-[11px] font-semibold uppercase tracking-wider text-galla-ink-soft">
                  <th className="px-4 py-3">Salon &amp; Owner</th>
                  <th className="px-4 py-3">Registered</th>
                  <th className="px-4 py-3">Plan &amp; Add-Ons</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-galla-line text-[13px]">
                {filteredSalons.map((salon) => {
                  const daysLeft = getDaysRemaining(salon.planExpiresAt);
                  const isNearExpiry = isNearExpirySalon(salon.status, salon.planExpiresAt);

                  return (
                    <tr
                      key={salon._id}
                      className="hover:bg-galla-paper/40 transition-colors"
                    >
                      <td className="px-4 py-3.5">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setDetailsTenantId(salon._id)}
                            className="font-semibold text-galla-ink hover:text-galla-teal text-left cursor-pointer"
                          >
                            {salon.name}
                          </button>
                          {salon.tenantCode && (
                            <span className="rounded-[4px] bg-galla-paper border border-galla-line px-1.5 py-0.5 font-mono text-[11px] font-semibold text-galla-ink-soft">
                              {salon.tenantCode}
                            </span>
                          )}
                        </div>
                        <p className="text-[12px] text-galla-ink-soft mt-0.5">
                          {salon.ownerEmail || "No owner email"}
                          {salon.phone ? ` • ${salon.phone}` : ""}
                        </p>
                      </td>

                      <td className="px-4 py-3.5 text-[12px] text-galla-ink-soft whitespace-nowrap">
                        {formatShortDate(salon.createdAt)}
                      </td>

                      <td className="px-4 py-3.5 text-[12px]">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <PlanBadge
                            plan={salon.planType}
                            planKey={salon.planKey}
                            planName={planNameMap.get(salon.planKey)}
                          />
                          {salon.activeAddonsCount > 0 && (
                            <span className="rounded-full bg-galla-sage-soft px-2 py-0.5 text-[10.5px] font-semibold text-galla-sage">
                              +{salon.activeAddonsCount} add-on
                              {salon.activeAddonsCount === 1 ? "" : "s"}
                            </span>
                          )}
                          {isNearExpiry && (
                            <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10.5px] font-semibold text-amber-800">
                              {daysLeft === 0 ? "Expires today" : `${daysLeft}d left`}
                            </span>
                          )}
                        </div>
                        <p className="text-galla-ink-soft mt-1">
                          {formatShortDate(salon.planExpiresAt)}
                        </p>
                        {salon.pendingPlan && (
                          <p className="mt-1 inline-flex items-center gap-1 rounded bg-galla-teal-soft px-1.5 py-0.5 text-[10.5px] font-semibold text-galla-teal">
                            Next: {salon.pendingPlan.planName} ({formatShortDate(salon.pendingPlan.startsAt)} →{" "}
                            {formatShortDate(salon.pendingPlan.expiresAt)})
                          </p>
                        )}
                      </td>

                      <td className="px-4 py-3.5">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <StatusBadge
                            status={salon.status}
                            suspendedReason={salon.suspendedReason}
                          />
                          {salon.isEligibleForHardDelete && (
                            <span className="rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-semibold text-red-800">
                              30d+ Expired
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="px-4 py-3.5">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setRechargingSalon(salon)}
                            className="inline-flex items-center gap-1 rounded-[6px] bg-galla-teal px-2.5 py-1.5 text-[12px] font-semibold text-white hover:bg-galla-teal/90 cursor-pointer"
                          >
                            <Zap className="h-3.5 w-3.5" />
                            Recharge
                          </button>
                          <button
                            type="button"
                            onClick={() => setDetailsTenantId(salon._id)}
                            className="inline-flex items-center gap-1 rounded-[6px] border border-galla-line bg-white px-2.5 py-1.5 text-[12px] font-medium text-galla-ink hover:bg-galla-paper cursor-pointer"
                          >
                            <History className="h-3.5 w-3.5 text-galla-teal" />
                            Details
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingSalon(salon)}
                            title="Edit Profile & PINs"
                            className="inline-flex items-center gap-1 rounded-[6px] border border-galla-line bg-white px-2.5 py-1.5 text-[12px] font-medium text-galla-ink hover:bg-galla-paper cursor-pointer"
                          >
                            <SlidersHorizontal className="h-3.5 w-3.5 text-galla-ink-soft" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setImpersonatingSalon(salon)}
                            title="Login as Shop (Support)"
                            className="inline-flex items-center gap-1 rounded-[6px] border border-galla-line bg-white px-2.5 py-1.5 text-[12px] font-medium text-galla-ink hover:bg-galla-paper cursor-pointer"
                          >
                            <ExternalLink className="h-3.5 w-3.5 text-galla-ink-soft" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setStatusDialog({
                                salon,
                                suspend: salon.status !== "suspended",
                              })
                            }
                            title={
                              salon.status === "suspended"
                                ? "Reactivate Salon"
                                : "Suspend Salon"
                            }
                            className={`inline-flex items-center gap-1 rounded-[6px] px-2.5 py-1.5 text-[12px] font-semibold cursor-pointer ${
                              salon.status === "suspended"
                                ? "bg-galla-sage text-white hover:bg-galla-sage/90"
                                : "border border-galla-brick/30 bg-galla-brick-soft text-galla-brick hover:bg-galla-brick/15"
                            }`}
                          >
                            {salon.status === "suspended" ? (
                              <ShieldCheck className="h-3.5 w-3.5" />
                            ) : (
                              <ShieldAlert className="h-3.5 w-3.5" />
                            )}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile & Tablet Card Grid */}
          <div className="grid grid-cols-1 gap-3 lg:hidden sm:grid-cols-2">
            {filteredSalons.map((salon) => {
              const daysLeft = getDaysRemaining(salon.planExpiresAt);
              const isNearExpiry = isNearExpirySalon(salon.status, salon.planExpiresAt);

              return (
              <div
                key={salon._id}
                className="rounded-[10px] border border-galla-line bg-white p-4 shadow-2xs space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <button
                      type="button"
                      onClick={() => setDetailsTenantId(salon._id)}
                      className="text-[15px] font-bold text-galla-ink hover:text-galla-teal truncate block text-left"
                    >
                      {salon.name}
                    </button>
                    <p className="text-[12px] text-galla-ink-soft mt-0.5 truncate">
                      <span className="font-mono font-semibold">
                        {salon.tenantCode || "NO-CODE"}
                      </span>{" "}
                      • {salon.ownerEmail || "—"}
                    </p>
                  </div>
                  <StatusBadge
                    status={salon.status}
                    suspendedReason={salon.suspendedReason}
                  />
                </div>

                <div className="grid grid-cols-2 gap-2 rounded-[6px] bg-galla-paper p-2.5 text-[12px]">
                  <div>
                    <p className="text-galla-ink-soft text-[11px]">Registered</p>
                    <p className="font-semibold text-galla-ink">
                      {formatShortDate(salon.createdAt)}
                    </p>
                  </div>
                  <div>
                    <p className="text-galla-ink-soft text-[11px]">Plan &amp; Expiry</p>
                    <p className="font-semibold text-galla-ink">
                      {planNameMap.get(salon.planKey) ||
                        (salon.planKey === "active" ? "Base Plan" : salon.planKey || salon.planType)}{" "}
                      • {formatShortDate(salon.planExpiresAt)}
                    </p>
                    {(isNearExpiry || salon.activeAddonsCount > 0) && (
                      <div className="flex flex-wrap gap-1 mt-1">
                        {isNearExpiry && (
                          <span className="rounded bg-amber-100 px-1.5 py-0.2 text-[10px] font-semibold text-amber-800">
                            {daysLeft === 0 ? "Expires today" : `${daysLeft}d left`}
                          </span>
                        )}
                        {salon.activeAddonsCount > 0 && (
                          <span className="rounded bg-galla-sage-soft px-1.5 py-0.2 text-[10px] font-semibold text-galla-sage">
                            +{salon.activeAddonsCount} add-on{salon.activeAddonsCount === 1 ? "" : "s"}
                          </span>
                        )}
                      </div>
                    )}
                    {salon.pendingPlan && (
                      <p className="mt-1 text-[10.5px] font-semibold text-galla-teal">
                        Next: {salon.pendingPlan.planName} ({formatShortDate(salon.pendingPlan.startsAt)} →{" "}
                        {formatShortDate(salon.pendingPlan.expiresAt)})
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex gap-1.5 pt-0.5">
                  <button
                    type="button"
                    onClick={() => setRechargingSalon(salon)}
                    className="flex-1 inline-flex items-center justify-center gap-1 rounded-[6px] bg-galla-teal px-2.5 py-2 text-[12px] font-semibold text-white cursor-pointer"
                  >
                    <Zap className="h-3.5 w-3.5" />
                    Recharge
                  </button>
                  <button
                    type="button"
                    onClick={() => setDetailsTenantId(salon._id)}
                    className="flex-1 inline-flex items-center justify-center gap-1 rounded-[6px] border border-galla-line px-2.5 py-2 text-[12px] font-semibold text-galla-ink cursor-pointer"
                  >
                    <History className="h-3.5 w-3.5 text-galla-teal" />
                    Details
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingSalon(salon)}
                    aria-label="Edit Profile & PINs"
                    className="inline-flex items-center justify-center rounded-[6px] border border-galla-line px-2.5 py-2 text-[12px] font-semibold text-galla-ink cursor-pointer"
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setImpersonatingSalon(salon)}
                    className="inline-flex items-center justify-center rounded-[6px] border border-galla-line px-2.5 py-2 text-[12px] font-semibold text-galla-ink cursor-pointer"
                    aria-label="Support Access"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setStatusDialog({
                        salon,
                        suspend: salon.status !== "suspended",
                      })
                    }
                    aria-label={salon.status === "suspended" ? "Reactivate Salon" : "Suspend Salon"}
                    className={`inline-flex items-center justify-center rounded-[6px] px-2.5 py-2 text-[12px] font-semibold cursor-pointer ${
                      salon.status === "suspended"
                        ? "bg-galla-sage text-white"
                        : "border border-galla-brick/30 bg-galla-brick-soft text-galla-brick"
                    }`}
                  >
                    {salon.status === "suspended" ? (
                      <ShieldCheck className="h-3.5 w-3.5" />
                    ) : (
                      <ShieldAlert className="h-3.5 w-3.5" />
                    )}
                  </button>
                </div>
              </div>
              );
            })}
          </div>
        </>
      )}

      {/* Modals & Drawers */}
      <ProvisionSalonModal
        isOpen={showProvisionModal}
        plansCatalog={plansCatalog}
        featuresCatalog={featuresCatalog}
        existingSalons={salons}
        onClose={() => {
          setShowProvisionModal(false);
          fetchSalons();
        }}
        onSuccess={(msg, tone) => {
          showToast(msg, tone || "success");
          fetchSalons();
        }}
        onGenerateDocument={(tenantId, docType, eventId) =>
          setDocGeneratorTarget({ tenantId, docType, eventId })
        }
      />

      {editingSalon && (
        <ManagePlanModal
          salon={editingSalon}
          onClose={() => {
            setEditingSalon(null);
            fetchSalons();
          }}
        />
      )}

      <RechargeModal
        isOpen={Boolean(rechargingSalon)}
        salon={rechargingSalon}
        plansCatalog={plansCatalog}
        featuresCatalog={featuresCatalog}
        onClose={() => setRechargingSalon(null)}
        onSuccess={(msg) => {
          showToast(msg, "success");
          fetchSalons();
        }}
        onGenerateDocument={(tenantId, docType, eventId) =>
          setDocGeneratorTarget({ tenantId, docType, eventId })
        }
      />

      <ImpersonateReasonModal
        isOpen={Boolean(impersonatingSalon)}
        salon={impersonatingSalon}
        onClose={() => setImpersonatingSalon(null)}
        onSuccess={(msg) => showToast(msg, "success")}
      />

      <SalonDetailsDrawer
        tenantId={detailsTenantId}
        onClose={() => setDetailsTenantId(null)}
        onRecharge={(id) => {
          const found = salons.find((s) => s._id === id);
          if (found) {
            setDetailsTenantId(null);
            setRechargingSalon(found);
          }
        }}
        onManagePlan={(id) => {
          const found = salons.find((s) => s._id === id);
          if (found) {
            setDetailsTenantId(null);
            setEditingSalon(found);
          }
        }}
        onImpersonate={(id) => {
          const found = salons.find((s) => s._id === id);
          if (found) {
            setDetailsTenantId(null);
            setImpersonatingSalon(found);
          }
        }}
        onToggleStatus={(id, suspend) => {
          const found = salons.find((s) => s._id === id);
          if (found) {
            setDetailsTenantId(null);
            setStatusDialog({ salon: found, suspend });
          }
        }}
        onGenerateDocument={(tenantId, docType, eventId) => {
          setDetailsTenantId(null);
          setDocGeneratorTarget({ tenantId, docType, eventId });
        }}
        onToast={showToast}
        onMutated={fetchSalons}
      />

      <SalonDocumentGeneratorModal
        isOpen={Boolean(docGeneratorTarget)}
        tenantId={docGeneratorTarget?.tenantId || null}
        initialDocType={docGeneratorTarget?.docType}
        initialEventId={docGeneratorTarget?.eventId}
        onClose={() => setDocGeneratorTarget(null)}
        onToast={showToast}
      />

      {statusDialog && (
        <div
          onClick={() => {
            if (!statusUpdating) {
              setStatusDialog(null);
              setStatusReason("");
            }
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-galla-ink/50 p-4 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-[10px] bg-white p-6 shadow-xl border border-galla-line space-y-4"
          >
            <h2 className="text-[17px] font-bold text-galla-ink">
              {statusDialog.suspend
                ? "Suspend Salon Access?"
                : "Reactivate Salon Access?"}
            </h2>
            <p className="text-[12.5px] text-galla-ink-soft leading-relaxed">
              {statusDialog.suspend
                ? `Suspending ${statusDialog.salon.name} immediately ends active sessions and blocks counter sign-in.`
                : `Reactivating ${statusDialog.salon.name} restores salon login and dashboard access.`}
            </p>
            <form onSubmit={handleConfirmToggleStatus} className="space-y-3">
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wide text-galla-ink-soft mb-1">
                  Reason (Optional)
                </label>
                <input
                  type="text"
                  maxLength={300}
                  value={statusReason}
                  onChange={(e) => setStatusReason(e.target.value)}
                  placeholder={
                    statusDialog.suspend
                      ? "e.g. Unpaid renewal / Owner requested pause"
                      : "e.g. Renewal payment confirmed"
                  }
                  className="w-full rounded-[6px] border border-galla-line bg-galla-paper px-3 py-2 text-[13.5px] text-galla-ink focus:border-galla-teal focus:outline-none"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setStatusDialog(null);
                    setStatusReason("");
                  }}
                  className="rounded-[6px] border border-galla-line px-4 py-2 text-[12.5px] font-medium text-galla-ink-soft hover:bg-galla-paper cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={statusUpdating}
                  className={`inline-flex items-center gap-1.5 rounded-[6px] px-4 py-2 text-[12.5px] font-semibold text-white cursor-pointer disabled:opacity-60 ${
                    statusDialog.suspend
                      ? "bg-galla-brick hover:bg-galla-brick/90"
                      : "bg-galla-sage hover:bg-galla-sage/90"
                  }`}
                >
                  {statusUpdating && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  {statusDialog.suspend ? "Confirm Suspend" : "Confirm Reactivate"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export default function HqSalonsPage() {
  return (
    <Suspense
      fallback={
        <div className="flex items-center justify-center py-20 text-[13px] text-galla-ink-soft">
          Loading salons...
        </div>
      }
    >
      <SalonsDirectoryContent />
    </Suspense>
  );
}
