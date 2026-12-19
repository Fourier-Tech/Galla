"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  LayoutDashboard,
  Users,
  CreditCard,
  Settings,
  LogOut,
  ChevronRight,
  Menu,
  X,
  Loader2,
  Search,
  Plus,
  KeyRound,
} from "lucide-react";
import {
  checkHqSessionAction,
  getHqQuickSearchClientsAction,
  hqLogoutAction,
} from "@/app/hq/actions";
import { useUiLayer } from "@/lib/ui/layer-stack";
import { formatWorkspaceScopeLabel } from "@/lib/features/feature-compatibility";

const NAV = [
  { label: "Overview", href: "/" as const, icon: LayoutDashboard, exact: true },
  { label: "Clients", href: "/salons" as const, icon: Users, exact: false },
  { label: "Plans & Billing", href: "/subscriptions" as const, icon: CreditCard, exact: false },
  { label: "Settings", href: "/settings" as const, icon: Settings, exact: false },
];

interface QuickClientHit {
  _id: string;
  slug?: string;
  name: string;
  tenantCode: string;
  phone: string;
  ownerEmail: string;
  status: string;
  enabledModules?: { shop: boolean; academy: boolean };
}

function isNavActive(pathname: string, href: string, exact: boolean): boolean {
  if (exact) {
    return pathname === href || pathname === "/hq";
  }
  return (
    pathname === href ||
    pathname.startsWith(`${href}/`) ||
    pathname === `/hq${href}` ||
    pathname.startsWith(`/hq${href}/`)
  );
}

function resolveBreadcrumbs(pathname: string): Array<{ label: string; href?: string }> {
  const clean = pathname.startsWith("/hq")
    ? pathname === "/hq"
      ? "/"
      : pathname.slice(3)
    : pathname;

  if (clean === "/" || clean === "") return [{ label: "Overview" }];
  if (clean === "/salons") return [{ label: "Clients" }];
  if (clean === "/salons/new") {
    return [{ label: "Clients", href: "/salons" }, { label: "Add Client" }];
  }
  if (clean.startsWith("/salons/")) {
    const parts = clean.split("/").filter(Boolean);
    const clientId = parts[1];
    const sub = parts[2];
    const base = [
      { label: "Clients", href: "/salons" },
      { label: "Client Profile", href: sub ? `/salons/${clientId}` : undefined },
    ];
    if (sub === "renew") return [...base, { label: "Renew Plan" }];
    if (sub === "documents") return [...base, { label: "Documents & Bills" }];
    return base;
  }
  if (clean === "/subscriptions") return [{ label: "Plans & Billing" }];
  if (clean.startsWith("/subscriptions/plans/")) {
    const key = clean.split("/")[3];
    return [
      { label: "Plans & Billing", href: "/subscriptions?tab=plans" },
      { label: key === "new" ? "New Plan Tier" : "Edit Plan Tier" },
    ];
  }
  if (clean.startsWith("/subscriptions/features/")) {
    return [
      { label: "Plans & Billing", href: "/subscriptions?tab=features" },
      { label: "Edit Add-On" },
    ];
  }
  if (clean === "/settings") return [{ label: "Settings" }];
  return [{ label: "Galla HQ" }];
}

export interface HqAdminUserSummary {
  adminId?: string;
  name: string;
  email: string;
  mustChangePassword: boolean;
}

function SidebarContent({
  pathname,
  adminUser,
  onNavigate,
}: {
  pathname: string;
  adminUser?: HqAdminUserSummary | null;
  onNavigate?: () => void;
}) {
  const [isSigningOut, setIsSigningOut] = useState(false);

  const handleSignOut = async () => {
    if (isSigningOut) return;
    setIsSigningOut(true);
    try {
      await hqLogoutAction();
    } catch {
      setIsSigningOut(false);
    }
  };

  return (
    <div className="flex h-full flex-col bg-white border-r border-galla-line">
      <div className="h-14 flex items-center gap-2.5 px-4 border-b border-galla-line shrink-0">
        <div className="h-7 w-7 rounded-[6px] bg-white border border-galla-line flex items-center justify-center shrink-0 overflow-hidden p-0.5">
          <Image
            src="/logo.png"
            alt="Galla"
            width={28}
            height={28}
            className="object-contain w-full h-full"
          />
        </div>
        <div className="leading-tight">
          <p className="text-[13px] font-bold text-galla-ink tracking-tight">
            Galla HQ
          </p>
          <p className="text-[10.5px] text-galla-ink-soft">Partner Admin</p>
        </div>
      </div>

      <nav className="flex-1 px-2.5 py-3.5 space-y-1 overflow-y-auto">
        {NAV.map(({ label, href, icon: Icon, exact }) => {
          const active = isNavActive(pathname, href, exact);
          return (
            <Link
              key={href}
              href={href}
              onClick={() => {
                if (typeof window !== "undefined") {
                  window.scrollTo({ top: 0 });
                }
                onNavigate?.();
              }}
              className={[
                "flex items-center gap-2.5 px-3 py-2 rounded-[6px] text-[13px] font-medium transition-colors",
                active
                  ? "bg-galla-teal/10 text-galla-teal font-semibold"
                  : "text-galla-ink-soft hover:text-galla-ink hover:bg-galla-paper",
              ].join(" ")}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span className="flex-1">{label}</span>
              {active && <ChevronRight className="h-3.5 w-3.5 opacity-60" />}
            </Link>
          );
        })}
      </nav>

      <div className="px-2.5 py-3 border-t border-galla-line shrink-0 space-y-1.5">
        {adminUser && (
          <div className="px-3 py-2 rounded-[6px] bg-galla-paper/70 border border-galla-line/70">
            <p className="text-[12px] font-semibold text-galla-ink truncate">
              {adminUser.name}
            </p>
            <p className="text-[11px] text-galla-ink-soft truncate">
              {adminUser.email}
            </p>
          </div>
        )}
        <Link
          href="/settings?tab=security"
          onClick={() => onNavigate?.()}
          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-[6px] text-[12.5px] font-medium text-galla-ink-soft hover:text-galla-ink hover:bg-galla-paper transition-colors"
        >
          <KeyRound className="h-4 w-4 shrink-0" />
          <span>Reset Password</span>
        </Link>
        <button
          type="button"
          disabled={isSigningOut}
          onClick={handleSignOut}
          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-[6px] text-[13px] font-medium text-galla-ink-soft hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
        >
          {isSigningOut ? (
            <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
          ) : (
            <LogOut className="h-4 w-4 shrink-0" />
          )}
          <span>{isSigningOut ? "Signing Out..." : "Sign Out"}</span>
        </button>
      </div>
    </div>
  );
}

export function HqShell({
  adminUser = null,
  children,
}: {
  adminUser?: HqAdminUserSummary | null;
  children: React.ReactNode;
}) {
  const pathname = usePathname() || "/";
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);

  // Global quick search state
  const [searchTerm, setSearchTerm] = useState("");
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<QuickClientHit[]>([]);
  const [searchFocused, setSearchFocused] = useState(false);
  const searchBoxRef = useRef<HTMLDivElement>(null);

  const isLoginRoute =
    !pathname || pathname === "/login" || pathname === "/hq/login";
  const isSettingsRoute =
    pathname === "/settings" || pathname.startsWith("/settings/") || pathname === "/hq/settings" || pathname.startsWith("/hq/settings/");
  const sessionMissing = !isLoginRoute && !adminUser;
  const mustChangePasswordLock =
    !isLoginRoute && Boolean(adminUser?.mustChangePassword) && !isSettingsRoute;
  const breadcrumbs = useMemo(() => resolveBreadcrumbs(pathname), [pathname]);
  const isNewClientPage =
    pathname === "/salons/new" || pathname === "/hq/salons/new";

  useEffect(() => {
    if (sessionMissing) {
      window.location.replace("/login?evicted=1");
    }
  }, [sessionMissing]);

  // Enforce 1 active device/session per HQ partner account across every HQ page
  useEffect(() => {
    if (isLoginRoute || !adminUser) return;
    let cancelled = false;
    let checking = false;

    const verifySession = async () => {
      if (cancelled || checking) return;
      checking = true;
      try {
        const res = await checkHqSessionAction();
        if (cancelled) return;
        if (!res.valid) {
          window.location.replace("/login?evicted=1");
        } else if (
          adminUser.adminId &&
          res.adminId &&
          res.adminId !== adminUser.adminId
        ) {
          window.location.reload();
        }
      } catch {
        // ignore transient network glitches
      } finally {
        checking = false;
      }
    };

    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        void verifySession();
      }
    };

    const interval = setInterval(() => void verifySession(), 10000);
    window.addEventListener("focus", verifySession);
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      cancelled = true;
      clearInterval(interval);
      window.removeEventListener("focus", verifySession);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [isLoginRoute, adminUser]);

  useEffect(() => {
    if (mustChangePasswordLock) {
      router.replace("/settings?tab=security&firstLogin=1");
    }
  }, [mustChangePasswordLock, router]);

  useUiLayer(!isLoginRoute && mobileOpen, () => setMobileOpen(false));
  useUiLayer(
    !isLoginRoute && searchFocused,
    () => {
      setSearchFocused(false);
      if (
        typeof document !== "undefined" &&
        document.activeElement instanceof HTMLElement
      ) {
        document.activeElement.blur();
      }
    },
    { pushHistory: false },
  );

  useEffect(() => {
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0 });
    }
    setSearchFocused(false);
    setSearchTerm("");
    setSearchResults([]);
  }, [pathname]);

  useEffect(() => {
    const trimmed = searchTerm.trim();
    if (!trimmed) {
      setSearchResults([]);
      setSearching(false);
      return;
    }
    let cancelled = false;
    setSearching(true);
    const timer = setTimeout(async () => {
      try {
        const res = await getHqQuickSearchClientsAction(trimmed);
        if (!cancelled) {
          setSearchResults((res.clients || []) as QuickClientHit[]);
        }
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 220);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [searchTerm]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        searchBoxRef.current &&
        !searchBoxRef.current.contains(e.target as Node)
      ) {
        setSearchFocused(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  if (isLoginRoute) {
    return <>{children}</>;
  }

  return (
    <div className="min-h-screen bg-galla-paper text-galla-ink flex flex-col md:flex-row font-sans">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex md:w-56 md:flex-col md:fixed md:inset-y-0 z-30">
        <SidebarContent pathname={pathname} adminUser={adminUser} />
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 md:hidden">
          <div
            className="fixed inset-0 bg-galla-ink/40 backdrop-blur-xs"
            onClick={() => setMobileOpen(false)}
          />
          <div className="relative flex w-64 max-w-[80vw] h-full shadow-xl">
            <div className="w-full h-full relative">
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                aria-label="Close navigation menu"
                className="absolute right-2.5 top-3.5 z-10 rounded-[6px] p-1.5 text-galla-ink-soft hover:bg-galla-paper"
              >
                <X className="h-4 w-4" />
              </button>
              <SidebarContent
                pathname={pathname}
                adminUser={adminUser}
                onNavigate={() => setMobileOpen(false)}
              />
            </div>
          </div>
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 md:ml-56 min-w-0 min-h-screen flex flex-col">
        {/* Global Sticky Utility Bar */}
        <header className="sticky top-0 z-20 h-14 bg-white border-b border-galla-line px-4 sm:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open HQ navigation menu"
              className="md:hidden rounded-[6px] p-1.5 text-galla-ink-soft hover:text-galla-ink hover:bg-galla-paper"
            >
              <Menu className="h-5 w-5" />
            </button>

            <nav
              aria-label="Breadcrumb"
              className="flex items-center gap-1.5 text-[12.5px] min-w-0 truncate"
            >
              {breadcrumbs.map((crumb, idx) => (
                <React.Fragment key={`${crumb.label}-${idx}`}>
                  {idx > 0 && (
                    <ChevronRight className="h-3.5 w-3.5 text-galla-ink-soft/60 shrink-0" />
                  )}
                  {crumb.href ? (
                    <Link
                      href={crumb.href}
                      className="font-medium text-galla-ink-soft hover:text-galla-ink truncate"
                    >
                      {crumb.label}
                    </Link>
                  ) : (
                    <span className="font-semibold text-galla-ink truncate">
                      {crumb.label}
                    </span>
                  )}
                </React.Fragment>
              ))}
            </nav>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <div ref={searchBoxRef} className="relative hidden sm:block w-56 md:w-72">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-galla-ink-soft pointer-events-none" />
              <input
                type="text"
                value={searchTerm}
                onFocus={() => setSearchFocused(true)}
                onChange={(e) => {
                  setSearchTerm(e.target.value);
                  setSearchFocused(true);
                }}
                placeholder="Jump to client by name, phone, code..."
                className="w-full rounded-[6px] border border-galla-line bg-galla-paper/70 pl-8 pr-7 py-1.5 text-[12.5px] text-galla-ink placeholder:text-galla-ink-soft/70 focus:bg-white focus:border-galla-teal focus:outline-none"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchTerm("");
                    setSearchResults([]);
                  }}
                  aria-label="Clear quick search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-galla-ink-soft hover:text-galla-ink cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}

              {searchFocused && searchTerm.trim() !== "" && (
                <div className="absolute right-0 mt-1.5 w-80 rounded-[8px] border border-galla-line bg-white shadow-lg overflow-hidden z-40">
                  {searching ? (
                    <div className="flex items-center gap-2 px-3.5 py-3 text-[12px] text-galla-ink-soft">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Searching clients...
                    </div>
                  ) : searchResults.length === 0 ? (
                    <div className="px-3.5 py-3 text-[12px] text-galla-ink-soft">
                      No matching clients found.
                    </div>
                  ) : (
                    <div className="divide-y divide-galla-line/70 max-h-72 overflow-y-auto">
                      {searchResults.map((hit) => (
                        <button
                          key={hit._id}
                          type="button"
                          onClick={() => {
                            setSearchFocused(false);
                            setSearchTerm("");
                            router.push(`/salons/${hit.slug || hit._id}`);
                          }}
                          className="w-full text-left px-3.5 py-2.5 hover:bg-galla-paper transition-colors cursor-pointer"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-[12.5px] text-galla-ink truncate">
                              {hit.name}
                            </span>
                            <span className="rounded bg-galla-paper border border-galla-line px-1.5 py-0.2 text-[10px] font-medium text-galla-ink-soft shrink-0">
                              {formatWorkspaceScopeLabel(hit.enabledModules)}
                            </span>
                          </div>
                          <p className="text-[11px] text-galla-ink-soft truncate mt-0.5">
                            {hit.tenantCode ? `${hit.tenantCode} · ` : ""}
                            {hit.phone || hit.ownerEmail}
                          </p>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {!isNewClientPage && (
              <Link
                href="/salons/new"
                className="inline-flex items-center gap-1.5 rounded-[6px] bg-galla-teal hover:bg-galla-teal/90 text-white px-3.5 py-1.5 text-[12.5px] font-semibold transition-colors shadow-2xs whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add Client</span>
              </Link>
            )}
          </div>
        </header>

        <main data-bg-scroll="true" className="flex-1 min-w-0">
          {sessionMissing ? (
            <div className="flex items-center justify-center py-20 text-[13px] text-galla-ink-soft gap-2">
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>Redirecting to sign in...</span>
            </div>
          ) : mustChangePasswordLock ? (
            <div className="flex items-center justify-center py-20 text-[13px] text-galla-ink-soft gap-2">
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>Redirecting to password setup...</span>
            </div>
          ) : (
            children
          )}
        </main>
      </div>
    </div>
  );
}
