"use client";

import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Search,
  RefreshCw,
  AlertTriangle,
  ExternalLink,
  Loader2,
  ShieldAlert,
  ShieldCheck,
  Zap,
  Send,
  MoreHorizontal,
  FileSignature,
  Trash2,
  UserCheck,
} from "lucide-react";
import {
  checkHqSessionAction,
  getSalonsAction,
  runPlanExpiryCheckAction,
  toggleTenantStatusAction,
} from "@/app/hq/actions";
import { getCalendarDaysRemaining } from "@/lib/subscriptions/recharge-calc";
import {
  formatWorkspaceScopeLabel,
  workspaceModulesToMode,
} from "@/lib/features/feature-compatibility";
import { ImpersonateReasonModal } from "@/components/hq/modals/impersonate-reason-modal";
import { useUiLayer } from "@/lib/ui/layer-stack";
import { HqToast } from "@/components/hq/hq-toast";

export type PlanType = "trial" | "active";

interface PlanOption {
  key: string;
  name: string;
  tenantPlanType: PlanType;
}

interface FeatureOption {
  key: string;
  name: string;
}

export interface ClientRow {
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
  enabledModules?: { shop: boolean; academy: boolean };
  activeAddonsCount: number;
  enabledAddonKeys: string[];
  allEnabledFeatureKeys?: string[];
  createdAt: string;
  updatedAt: string;
}

type StatusFilter =
  | "all"
  | "active"
  | "trial"
  | "near_expiry"
  | "suspended";
type WorkspaceFilter = "all" | "shop" | "academy" | "both";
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

function isNearExpiryClient(status: string, planExpiresAt: string | null): boolean {
  if (status === "suspended" || !planExpiresAt) return false;
  const expMs = new Date(planExpiresAt).getTime();
  if (Number.isNaN(expMs) || expMs <= Date.now()) return false;
  const days = getCalendarDaysRemaining(planExpiresAt);
  return days !== null && days >= 0 && days <= 10;
}

function StatusBadge({
  status,
  suspendedReason,
}: {
  status: ClientRow["status"];
  suspendedReason?: string | null;
}) {
  const map = {
    active: {
      bg: "bg-galla-sage-soft text-galla-sage",
      label: "Active",
    },
    trial: {
      bg: "bg-galla-brass-soft text-galla-brass",
      label: "Trial",
    },
    suspended: {
      bg: "bg-galla-brick-soft text-galla-brick",
      label: suspendedReason === "plan_expired" ? "Expired" : "Paused",
    },
  };
  const cfg = map[status] ?? map.trial;
  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${cfg.bg}`}
    >
      {cfg.label}
    </span>
  );
}

function ClientsDirectoryContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialParam = searchParams.get("filter") || searchParams.get("status") || "all";

  const [clients, setClients] = useState<ClientRow[]>([]);
  const [plansCatalog, setPlansCatalog] = useState<PlanOption[]>([]);
  const [featuresCatalog, setFeaturesCatalog] = useState<FeatureOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [runningCron, setRunningCron] = useState(false);

  const [searchQuery, setSearchQuery] = useState("");
  const [filterStatus, setFilterStatus] = useState<StatusFilter>(
    ["all", "active", "trial", "near_expiry", "suspended"].includes(initialParam)
      ? (initialParam as StatusFilter)
      : initialParam === "expired_30d"
        ? "suspended"
        : "all",
  );
  const [workspaceFilter, setWorkspaceFilter] = useState<WorkspaceFilter>("all");
  const [sortBy, setSortBy] = useState<SortOption>("newest");

  const [toast, setToast] = useState<{
    message: string;
    tone: "success" | "error";
  } | null>(null);

  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const menuContainerRef = useRef<HTMLDivElement | null>(null);

  const [impersonatingClient, setImpersonatingClient] = useState<ClientRow | null>(null);
  const [statusDialog, setStatusDialog] = useState<{
    client: ClientRow;
    suspend: boolean;
  } | null>(null);
  const [statusReason, setStatusReason] = useState("");
  const [statusUpdating, setStatusUpdating] = useState(false);

  useUiLayer(Boolean(openMenuId), () => setOpenMenuId(null), {
    pushHistory: false,
  });

  useUiLayer(
    Boolean(statusDialog),
    () => {
      setStatusDialog(null);
      setStatusReason("");
    },
    { disabled: statusUpdating },
  );

  // Backward-compatible redirect if anything still opens `/salons?open=<id>`
  useEffect(() => {
    const openId = searchParams.get("open");
    if (openId) {
      router.replace(`/salons/${openId}`);
      return;
    }

    const f = searchParams.get("filter") || searchParams.get("status");
    if (f && ["all", "active", "trial", "near_expiry", "suspended"].includes(f)) {
      setFilterStatus(f as StatusFilter);
    } else if (f === "expired_30d") {
      setFilterStatus("suspended");
    } else if (!f) {
      setFilterStatus("all");
    }
  }, [searchParams, router]);

  useEffect(() => {
    if (!openMenuId) return;
    const handleOutside = (e: MouseEvent) => {
      if (
        menuContainerRef.current &&
        !menuContainerRef.current.contains(e.target as Node)
      ) {
        setOpenMenuId(null);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [openMenuId]);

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

  const fetchClients = useCallback(async () => {
    setLoading(true);
    try {
      const res = await getSalonsAction();
      if (!res.success && res.error?.includes("Unauthorized")) {
        window.location.replace("/login?evicted=1");
        return;
      }
      if (res.success && res.salons) {
        setClients(res.salons as ClientRow[]);
        if (res.plansCatalog) setPlansCatalog(res.plansCatalog);
        if (res.featuresCatalog) setFeaturesCatalog(res.featuresCatalog);
      } else {
        showToast(res.error || "Failed to load clients.", "error");
      }
    } catch {
      showToast("Network error loading clients.", "error");
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    fetchClients();
  }, [fetchClients]);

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
  const featureNameMap = useMemo(
    () => new Map(featuresCatalog.map((f) => [f.key, f.name])),
    [featuresCatalog],
  );

  const nearExpiryCount = useMemo(
    () => clients.filter((s) => isNearExpiryClient(s.status, s.planExpiresAt)).length,
    [clients],
  );

  const pausedCount = useMemo(
    () => clients.filter((s) => s.status === "suspended").length,
    [clients],
  );

  const filteredClients = useMemo(() => {
    let list = [...clients];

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

    if (workspaceFilter !== "all") {
      list = list.filter(
        (s) => workspaceModulesToMode(s.enabledModules) === workspaceFilter,
      );
    }

    if (filterStatus !== "all") {
      if (filterStatus === "near_expiry") {
        list = list.filter((s) => isNearExpiryClient(s.status, s.planExpiresAt));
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
  }, [clients, searchQuery, workspaceFilter, filterStatus, sortBy]);

  const handleRunExpiryCheck = async () => {
    setRunningCron(true);
    try {
      const res = await runPlanExpiryCheckAction();
      if (res.success && res.result) {
        showToast(
          `Expiry check finished — ${res.result.emailsSent} email(s) sent, ${res.result.autoSuspended} expired account(s) paused.`,
        );
        fetchClients();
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
        statusDialog.client._id,
        statusDialog.suspend,
        statusReason.trim() || undefined,
      );
      if (res.success) {
        showToast(
          `${statusDialog.client.name} has been ${statusDialog.suspend ? "paused" : "reactivated"}.`,
        );
        setStatusDialog(null);
        setStatusReason("");
        fetchClients();
      } else {
        showToast(res.error || "Failed to update account status.", "error");
      }
    } catch {
      showToast("Network error updating account status.", "error");
    } finally {
      setStatusUpdating(false);
    }
  };

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-5 max-w-7xl mx-auto">
      {/* Header (Add Client button lives once in the global Top Bar) */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-[22px] sm:text-[24px] font-bold text-galla-ink tracking-tight">
            Clients
          </h1>
          <p className="text-[13px] text-galla-ink-soft mt-0.5">
            {clients.length} registered business{clients.length === 1 ? "" : "es"} — click any row to open its full workspace
          </p>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto">
          <button
            type="button"
            onClick={handleRunExpiryCheck}
            disabled={runningCron}
            className="inline-flex items-center gap-1.5 px-3 py-2 border border-amber-300 bg-amber-50 hover:bg-amber-100 rounded-[6px] text-[12px] font-semibold text-amber-900 transition-colors cursor-pointer disabled:opacity-40"
          >
            <Send className={`h-3.5 w-3.5 ${runningCron ? "animate-spin" : ""}`} />
            <span>{runningCron ? "Checking..." : "Run Expiry Check"}</span>
          </button>
          <button
            type="button"
            onClick={fetchClients}
            disabled={loading}
            aria-label="Refresh clients"
            className="inline-flex items-center gap-1.5 px-3 py-2 border border-galla-line rounded-[6px] text-[12px] font-medium text-galla-ink-soft hover:bg-white transition-colors cursor-pointer disabled:opacity-40 bg-white"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      <HqToast toast={toast} onClose={() => setToast(null)} />

      {/* Near Expiry Alert Banner */}
      {nearExpiryCount > 0 && filterStatus !== "near_expiry" && (
        <div className="bg-amber-50 border border-amber-300 rounded-[10px] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-full bg-amber-100 border border-amber-300 text-amber-800 flex items-center justify-center shrink-0">
              <AlertTriangle className="h-4.5 w-4.5" />
            </div>
            <div>
              <h3 className="text-[13.5px] font-bold text-amber-950">
                {nearExpiryCount} account{nearExpiryCount === 1 ? "" : "s"} expiring within 10 days
              </h3>
              <p className="text-[12px] text-amber-800 mt-0.5">
                Reminder emails run automatically at 10d, 3d, and 1d before expiry.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => handleSelectFilter("near_expiry")}
            className="px-3.5 py-1.5 bg-amber-700 hover:bg-amber-800 text-white text-[12px] font-semibold rounded-[6px] transition-colors shrink-0 cursor-pointer"
          >
            Show Expiring ({nearExpiryCount})
          </button>
        </div>
      )}

      {/* Search, Workspace & Status Filter Bar */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {[
            { id: "all" as const, label: `All (${clients.length})` },
            { id: "near_expiry" as const, label: `Expiring Soon (${nearExpiryCount})` },
            { id: "active" as const, label: "Active" },
            { id: "trial" as const, label: "Trials" },
            { id: "suspended" as const, label: `Paused (${pausedCount})` },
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
                      ? "bg-amber-700 text-white font-semibold"
                      : "bg-galla-ink text-white font-semibold"
                    : "bg-white text-galla-ink-soft hover:bg-galla-paper border border-galla-line"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap">
          <div className="relative flex-1 sm:w-56">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-galla-ink-soft" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter list..."
              className="w-full rounded-[6px] border border-galla-line bg-white pl-8 pr-3 py-1.5 text-[12.5px] text-galla-ink placeholder:text-galla-ink-soft/60 focus:border-galla-teal focus:outline-none"
            />
          </div>
          <select
            aria-label="Filter by workspace"
            value={workspaceFilter}
            onChange={(e) => setWorkspaceFilter(e.target.value as WorkspaceFilter)}
            className="rounded-[6px] border border-galla-line bg-white px-2.5 py-1.5 text-[12.5px] font-medium text-galla-ink focus:border-galla-teal focus:outline-none"
          >
            <option value="all">All Workspaces</option>
            <option value="shop">Salon Shop</option>
            <option value="academy">Academy Only</option>
            <option value="both">Shop + Academy</option>
          </select>
          <select
            aria-label="Sort clients"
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

      {/* Table / Cards */}
      {loading ? (
        <div className="flex items-center justify-center rounded-[10px] border border-galla-line bg-white py-20 text-[13px] text-galla-ink-soft gap-2">
          <Loader2 className="h-4 w-4 animate-spin" />
          Loading clients...
        </div>
      ) : filteredClients.length === 0 ? (
        <div className="rounded-[10px] border border-galla-line bg-white p-12 text-center text-[13px] text-galla-ink-soft">
          No clients match the current filter.
        </div>
      ) : (
        <>
          {/* Clean 5-Column Desktop Table */}
          <div className="hidden lg:block overflow-visible rounded-[10px] border border-galla-line bg-white">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-galla-line bg-galla-paper/60 text-[11px] font-semibold uppercase tracking-wider text-galla-ink-soft">
                  <th className="px-4 py-3">Client &amp; Contact</th>
                  <th className="px-4 py-3">Plan &amp; Renewal</th>
                  <th className="px-4 py-3">Enabled Add-Ons</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-galla-line text-[13px]">
                {filteredClients.map((client) => {
                  const daysLeft = getCalendarDaysRemaining(client.planExpiresAt);
                  const isNearExpiry = isNearExpiryClient(
                    client.status,
                    client.planExpiresAt,
                  );
                  const featureList = client.allEnabledFeatureKeys || client.enabledAddonKeys || [];
                  const menuOpen = openMenuId === client._id;

                  return (
                    <tr
                      key={client._id}
                      onClick={() => router.push(`/salons/${client._id}`)}
                      className="hover:bg-galla-paper/50 transition-colors cursor-pointer"
                    >
                      <td className="px-4 py-3.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-semibold text-galla-ink">
                            {client.name}
                          </span>
                          <span className="rounded bg-galla-teal-soft border border-galla-teal/20 px-1.5 py-0.2 text-[10.5px] font-semibold text-galla-teal">
                            {formatWorkspaceScopeLabel(client.enabledModules)}
                          </span>
                        </div>
                        <p className="text-[12px] text-galla-ink-soft mt-0.5">
                          {client.ownerEmail || "No email"}
                          {client.phone ? ` · ${client.phone}` : ""}
                          {client.tenantCode ? (
                            <span className="ml-1.5 font-mono text-[11px] text-galla-ink-soft/80">
                              ({client.tenantCode})
                            </span>
                          ) : null}
                        </p>
                      </td>

                      <td className="px-4 py-3.5">
                        <div className="font-medium text-galla-ink">
                          {planNameMap.get(client.planKey) ||
                            client.planName ||
                            (client.planType === "trial" ? "Free Trial" : "Paid Plan")}
                        </div>
                        <div className="flex items-center gap-1.5 mt-0.5 text-[12px] text-galla-ink-soft">
                          <span>Expires {formatShortDate(client.planExpiresAt)}</span>
                          {isNearExpiry && (
                            <span className="rounded bg-amber-100 px-1.5 py-0.2 text-[10px] font-semibold text-amber-800">
                              {daysLeft === 0 ? "Today" : `${daysLeft}d left`}
                            </span>
                          )}
                        </div>
                        {client.pendingPlan && (
                          <p className="text-[11px] font-medium text-galla-teal mt-0.5">
                            Queued: {client.pendingPlan.planName}
                          </p>
                        )}
                      </td>

                      <td className="px-4 py-3.5">
                        {featureList.length === 0 ? (
                          <span className="text-[12px] text-galla-ink-soft">
                            Base plan only
                          </span>
                        ) : (
                          <div className="flex flex-wrap gap-1">
                            {featureList.map((k) => (
                              <span
                                key={k}
                                className="rounded-full bg-galla-sage-soft px-2 py-0.5 text-[11px] font-medium text-galla-sage"
                              >
                                {featureNameMap.get(k) || k}
                              </span>
                            ))}
                          </div>
                        )}
                      </td>

                      <td className="px-4 py-3.5">
                        <StatusBadge
                          status={client.status}
                          suspendedReason={client.suspendedReason}
                        />
                      </td>

                      <td
                        className="px-4 py-3.5 text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center justify-end gap-1.5 relative">
                          <Link
                            href={`/salons/${client._id}/renew`}
                            className="inline-flex items-center gap-1 rounded-[6px] bg-galla-teal hover:bg-galla-teal/90 text-white px-2.5 py-1.5 text-[11.5px] font-semibold"
                          >
                            <Zap className="h-3 w-3" />
                            <span>Renew</span>
                          </Link>

                          <div
                            className="relative"
                            ref={menuOpen ? menuContainerRef : undefined}
                          >
                            <button
                              type="button"
                              aria-label={`More actions for ${client.name}`}
                              onClick={() =>
                                setOpenMenuId(menuOpen ? null : client._id)
                              }
                              className="inline-flex items-center justify-center rounded-[6px] border border-galla-line bg-white hover:bg-galla-paper p-1.5 text-galla-ink-soft hover:text-galla-ink cursor-pointer"
                            >
                              <MoreHorizontal className="h-4 w-4" />
                            </button>

                            {menuOpen && (
                              <div className="absolute right-0 mt-1 w-48 rounded-[8px] border border-galla-line bg-white py-1 shadow-lg z-30 text-left">
                                <Link
                                  href={`/salons/${client._id}`}
                                  onClick={() => setOpenMenuId(null)}
                                  className="flex items-center gap-2 px-3 py-2 text-[12.5px] text-galla-ink hover:bg-galla-paper"
                                >
                                  <UserCheck className="h-3.5 w-3.5 text-galla-teal" />
                                  Open Profile
                                </Link>
                                <Link
                                  href={`/salons/${client._id}/documents`}
                                  onClick={() => setOpenMenuId(null)}
                                  className="flex items-center gap-2 px-3 py-2 text-[12.5px] text-galla-ink hover:bg-galla-paper"
                                >
                                  <FileSignature className="h-3.5 w-3.5 text-galla-teal" />
                                  Bills &amp; Agreement
                                </Link>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenMenuId(null);
                                    setImpersonatingClient(client);
                                  }}
                                  className="w-full flex items-center gap-2 px-3 py-2 text-[12.5px] text-galla-ink hover:bg-galla-paper cursor-pointer"
                                >
                                  <ExternalLink className="h-3.5 w-3.5 text-galla-ink-soft" />
                                  Support Access
                                </button>
                                <div className="my-1 border-t border-galla-line" />
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenMenuId(null);
                                    setStatusDialog({
                                      client,
                                      suspend: client.status !== "suspended",
                                    });
                                  }}
                                  className={`w-full flex items-center gap-2 px-3 py-2 text-[12.5px] font-medium cursor-pointer ${
                                    client.status === "suspended"
                                      ? "text-galla-sage hover:bg-galla-sage-soft/50"
                                      : "text-galla-brick hover:bg-galla-brick-soft/50"
                                  }`}
                                >
                                  {client.status === "suspended" ? (
                                    <>
                                      <ShieldCheck className="h-3.5 w-3.5" />
                                      Reactivate Account
                                    </>
                                  ) : (
                                    <>
                                      <ShieldAlert className="h-3.5 w-3.5" />
                                      Pause Account
                                    </>
                                  )}
                                </button>
                                {client.status === "suspended" && (
                                  <Link
                                    href={`/salons/${client._id}?action=delete`}
                                    onClick={() => setOpenMenuId(null)}
                                    className="flex items-center gap-2 px-3 py-2 text-[12.5px] font-medium text-red-600 hover:bg-red-50"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                    Delete Client Data
                                  </Link>
                                )}
                              </div>
                            )}
                          </div>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile Cards */}
          <div className="space-y-3 lg:hidden">
            {filteredClients.map((client) => {
              const daysLeft = getCalendarDaysRemaining(client.planExpiresAt);
              const isNearExpiry = isNearExpiryClient(
                client.status,
                client.planExpiresAt,
              );
              return (
                <div
                  key={client._id}
                  onClick={() => router.push(`/salons/${client._id}`)}
                  className="rounded-[10px] border border-galla-line bg-white p-4 space-y-3 cursor-pointer"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-bold text-[15px] text-galla-ink truncate">
                        {client.name}
                      </p>
                      <p className="text-[11.5px] font-medium text-galla-teal mt-0.5">
                        {formatWorkspaceScopeLabel(client.enabledModules)}
                      </p>
                      <p className="text-[12px] text-galla-ink-soft mt-0.5 truncate">
                        {client.ownerEmail || client.phone || "—"}
                      </p>
                    </div>
                    <StatusBadge
                      status={client.status}
                      suspendedReason={client.suspendedReason}
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 rounded-[6px] bg-galla-paper px-3 py-2 text-[12px]">
                    <span className="font-medium text-galla-ink">
                      {planNameMap.get(client.planKey) || client.planName || client.planKey}
                    </span>
                    <span className="text-galla-ink-soft">
                      {formatShortDate(client.planExpiresAt)}
                      {isNearExpiry && (
                        <span className="ml-1.5 rounded bg-amber-100 px-1.5 py-0.2 text-[10px] font-semibold text-amber-800">
                          {daysLeft === 0 ? "Today" : `${daysLeft}d`}
                        </span>
                      )}
                    </span>
                  </div>

                  <div
                    className="flex gap-2"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <Link
                      href={`/salons/${client._id}/renew`}
                      className="flex-1 inline-flex items-center justify-center gap-1 rounded-[6px] bg-galla-teal px-3 py-2 text-[12px] font-semibold text-white"
                    >
                      <Zap className="h-3.5 w-3.5" />
                      Renew
                    </Link>
                    <Link
                      href={`/salons/${client._id}`}
                      className="flex-1 inline-flex items-center justify-center rounded-[6px] border border-galla-line px-3 py-2 text-[12px] font-semibold text-galla-ink"
                    >
                      Open Profile
                    </Link>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      {/* Small Action Dialogs Only */}
      <ImpersonateReasonModal
        isOpen={Boolean(impersonatingClient)}
        salon={impersonatingClient}
        onClose={() => setImpersonatingClient(null)}
        onSuccess={(msg) => showToast(msg, "success")}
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
                ? "Pause Client Access?"
                : "Reactivate Client Access?"}
            </h2>
            <p className="text-[12.5px] text-galla-ink-soft leading-relaxed">
              {statusDialog.suspend
                ? `Pausing ${statusDialog.client.name} ends active counter/academy sessions immediately.`
                : `Reactivating ${statusDialog.client.name} restores account login immediately.`}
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
                      ? "e.g. Pending renewal / Owner request"
                      : "e.g. Payment received"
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
                  {statusDialog.suspend ? "Confirm Pause" : "Confirm Reactivate"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export default function HqClientsPage() {
  return (
    <Suspense
      fallback={
        <div className="flex items-center justify-center py-20 text-[13px] text-galla-ink-soft">
          Loading clients...
        </div>
      }
    >
      <ClientsDirectoryContent />
    </Suspense>
  );
}
