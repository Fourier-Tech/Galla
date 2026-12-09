"use client";

import React, { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  Store,
  CreditCard,
  Settings,
  LogOut,
  ChevronRight,
  Menu,
  X,
  Loader2,
} from "lucide-react";
import { hqLogoutAction } from "@/app/hq/actions";
import { useUiLayer } from "@/lib/ui/layer-stack";

const NAV = [
  { label: "Dashboard", href: "/" as const, icon: LayoutDashboard, exact: true },
  { label: "Salons", href: "/salons" as const, icon: Store, exact: false },
  { label: "Subscriptions", href: "/subscriptions" as const, icon: CreditCard, exact: false },
  { label: "Settings", href: "/settings" as const, icon: Settings, exact: false },
];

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

function SidebarContent({
  pathname,
  onNavigate,
}: {
  pathname: string;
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
      {/* Brand */}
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
          <p className="text-[10px] text-galla-ink-soft">Admin Portal</p>
        </div>
      </div>

      {/* Nav */}
      <nav className="flex-1 px-2 py-3 space-y-0.5 overflow-y-auto">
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
                "flex items-center gap-2.5 px-3 py-2 rounded-[6px] text-[13px] font-medium transition-colors group",
                active
                  ? "bg-galla-teal/10 text-galla-teal"
                  : "text-galla-ink-soft hover:text-galla-ink hover:bg-galla-paper",
              ].join(" ")}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span className="flex-1">{label}</span>
              {active && <ChevronRight className="h-3 w-3 opacity-60" />}
            </Link>
          );
        })}
      </nav>

      {/* Sign out */}
      <div className="px-2 py-3 border-t border-galla-line shrink-0">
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

export function HqShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() || "/";
  const [mobileOpen, setMobileOpen] = useState(false);

  const isLoginRoute = pathname === "/login" || pathname === "/hq/login";

  useUiLayer(!isLoginRoute && mobileOpen, () => setMobileOpen(false));

  useEffect(() => {
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0 });
    }
  }, [pathname]);

  if (isLoginRoute) {
    return <>{children}</>;
  }

  return (
    <div className="min-h-screen bg-galla-paper text-galla-ink flex flex-col md:flex-row font-sans">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex md:w-56 md:flex-col md:fixed md:inset-y-0 z-30">
        <SidebarContent pathname={pathname} />
      </aside>

      {/* Mobile Top Bar */}
      <header className="md:hidden sticky top-0 z-30 flex items-center justify-between bg-white border-b border-galla-line px-4 h-14">
        <div className="flex items-center gap-2.5">
          <div className="h-7 w-7 rounded-[6px] bg-white border border-galla-line flex items-center justify-center overflow-hidden p-0.5">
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
            <p className="text-[10px] text-galla-ink-soft">Admin Portal</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setMobileOpen(true)}
          aria-label="Open HQ navigation menu"
          className="rounded-[6px] p-2 text-galla-ink-soft hover:text-galla-ink hover:bg-galla-paper"
        >
          <Menu className="h-5 w-5" />
        </button>
      </header>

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
                onNavigate={() => setMobileOpen(false)}
              />
            </div>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main data-bg-scroll="true" className="flex-1 md:ml-56 min-w-0 min-h-screen">
        {children}
      </main>
    </div>
  );
}
