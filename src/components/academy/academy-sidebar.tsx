"use client";

import React, { useState } from "react";
import Image from "next/image";
import {
  Home,
  BookOpen,
  CalendarClock,
  GraduationCap,
  UserCheck,
  Wallet,
  BarChart3,
  Store,
  Lock,
  KeyRound,
  LogOut,
  X,
  Loader2,
  ArrowRightLeft,
  type LucideIcon,
} from "lucide-react";
import { useUiLayer } from "@/lib/ui/layer-stack";
import { performShopSignOut } from "@/lib/utils";
import { switchWorkspaceModule } from "@/lib/ui/switch-module-client";
import type { AcademyRole, AcademyTabId } from "@/types/academy";

interface NavItem {
  id: AcademyTabId;
  label: string;
  icon: LucideIcon;
  ownerOnly: boolean;
}

export const ACADEMY_NAV_ITEMS: NavItem[] = [
  { id: "overview", label: "Overview", icon: Home, ownerOnly: false },
  { id: "courses", label: "Courses", icon: BookOpen, ownerOnly: false },
  { id: "batches", label: "Batches & Slots", icon: CalendarClock, ownerOnly: false },
  { id: "students", label: "Students & Fees", icon: GraduationCap, ownerOnly: false },
  { id: "tutors", label: "Tutors", icon: UserCheck, ownerOnly: false },
  { id: "expenses", label: "Expenses", icon: Wallet, ownerOnly: false },
  { id: "analytics", label: "Analytics", icon: BarChart3, ownerOnly: true },
  { id: "profile", label: "Academy Profile", icon: Store, ownerOnly: true },
];

interface AcademySidebarProps {
  activeTab: AcademyTabId;
  onSelectTab: (tab: AcademyTabId) => void;
  role: AcademyRole;
  academyName: string;
  profileImageUrl?: string;
  hasShopAccess: boolean;
  isAcademySubdomain: boolean;
  onLockCounter: () => void;
  onOpenChangePins: () => void;
  isOpenMobile: boolean;
  onCloseMobile: () => void;
}

export function AcademySidebar({
  activeTab,
  onSelectTab,
  role,
  academyName,
  profileImageUrl,
  hasShopAccess,
  isAcademySubdomain,
  onLockCounter,
  onOpenChangePins,
  isOpenMobile,
  onCloseMobile,
}: AcademySidebarProps) {
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [isSwitching, setIsSwitching] = useState(false);

  useUiLayer(isOpenMobile, onCloseMobile);

  const visibleNav = ACADEMY_NAV_ITEMS.filter(
    (item) => !item.ownerOnly || role === "owner" || role === "admin",
  );

  const getHref = (id: AcademyTabId) => {
    if (isAcademySubdomain) return id === "overview" ? "/" : `/${id}`;
    return id === "overview" ? "/academy" : `/academy/${id}`;
  };

  const handleSwitchToShop = async () => {
    if (isSwitching) return;
    setIsSwitching(true);
    const ok = await switchWorkspaceModule("shop");
    if (!ok) setIsSwitching(false);
  };

  const handleSignOut = () => {
    if (isSigningOut) return;
    setIsSigningOut(true);
    performShopSignOut();
  };

  const renderContent = (isMobile: boolean) => (
    <div className="flex flex-col h-full justify-between">
      <div className="space-y-4">
        <div className="px-4 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="h-9 w-9 rounded-[6px] border border-galla-line bg-galla-paper flex items-center justify-center overflow-hidden shrink-0">
              {profileImageUrl ? (
                <Image
                  src={profileImageUrl}
                  alt={academyName}
                  width={36}
                  height={36}
                  className="h-full w-full object-cover"
                />
              ) : (
                <GraduationCap className="h-4.5 w-4.5 text-galla-teal" />
              )}
            </div>
            <div className="min-w-0">
              <p className="text-[14px] font-bold text-galla-ink truncate font-heading">
                {academyName}
              </p>
              <p className="text-[10.5px] font-semibold uppercase tracking-wider text-galla-teal">
                Galla Academy
              </p>
            </div>
          </div>

          {isMobile && (
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label="Close navigation"
              className="p-1.5 rounded-[6px] text-galla-ink-soft hover:bg-galla-paper cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <nav className="flex flex-col gap-1 px-3">
          {visibleNav.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <a
                key={item.id}
                href={getHref(item.id)}
                onClick={(e) => {
                  e.preventDefault();
                  onSelectTab(item.id);
                  if (isMobile) onCloseMobile();
                }}
                className={`flex items-center gap-2.5 px-[13px] py-[8.5px] rounded-[5px] text-[14px] text-left transition-all cursor-pointer ${
                  isActive
                    ? "bg-galla-teal-soft text-galla-teal font-semibold border-l-[3px] border-galla-teal"
                    : "text-galla-ink-soft hover:text-galla-ink hover:bg-galla-paper/60 font-normal border-l-[3px] border-transparent"
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </a>
            );
          })}
        </nav>
      </div>

      <div className="px-3.5 space-y-2 pt-4">
        <div className="bg-galla-paper/80 border border-galla-line rounded-[5px] px-3 py-1.5 flex items-center justify-between shadow-2xs">
          <span className="text-[12px] text-galla-ink-soft">Counter Role</span>
          <span
            className={`text-[11.5px] font-semibold px-2 py-0.5 rounded-[3px] ${
              role === "admin"
                ? "bg-purple-100 text-purple-800 border border-purple-300 font-bold"
                : role === "owner"
                  ? "bg-galla-teal-soft text-galla-teal border border-galla-teal/20"
                  : "bg-galla-brass-soft text-galla-brass border border-galla-brass/20"
            }`}
          >
            {role === "admin" ? "Admin (HQ)" : role === "owner" ? "Owner" : "Staff"}
          </span>
        </div>

        {hasShopAccess && (
          <button
            type="button"
            disabled={isSwitching}
            onClick={handleSwitchToShop}
            className="w-full flex items-center justify-between gap-2 px-[11px] py-[7px] rounded-[5px] bg-galla-teal-soft border border-galla-teal/25 text-[12.5px] font-semibold text-galla-teal hover:bg-galla-teal hover:text-white transition-colors cursor-pointer disabled:opacity-60"
          >
            <span className="flex items-center gap-2">
              {isSwitching ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <ArrowRightLeft className="h-3.5 w-3.5" />
              )}
              <span>{isSwitching ? "Switching..." : "Switch to Salon Shop"}</span>
            </span>
          </button>
        )}

        <button
          type="button"
          onClick={() => {
            if (isMobile) onCloseMobile();
            onLockCounter();
          }}
          className="w-full flex items-center gap-2 px-[11px] py-[6px] rounded-[5px] text-[12.5px] font-medium text-galla-ink-soft hover:text-galla-ink hover:bg-galla-paper/60 transition-colors cursor-pointer"
        >
          <Lock className="h-3.5 w-3.5" />
          <span>Lock Counter</span>
        </button>

        {(role === "owner" || role === "admin") && (
          <button
            type="button"
            onClick={() => {
              if (isMobile) onCloseMobile();
              onOpenChangePins();
            }}
            className="w-full flex items-center gap-2 px-[11px] py-[6px] rounded-[5px] text-[12.5px] font-medium text-galla-ink-soft hover:text-galla-ink hover:bg-galla-paper/60 transition-colors cursor-pointer"
          >
            <KeyRound className="h-3.5 w-3.5" />
            <span>Manage Password &amp; PINs</span>
          </button>
        )}

        <button
          type="button"
          disabled={isSigningOut}
          onClick={handleSignOut}
          className="w-full flex items-center gap-2 px-[11px] py-[6px] rounded-[5px] text-[12.5px] font-medium text-galla-ink-soft hover:text-red-700 hover:bg-red-50/60 transition-colors cursor-pointer disabled:opacity-60"
        >
          {isSigningOut ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <LogOut className="h-3.5 w-3.5" />
          )}
          <span>{isSigningOut ? "Signing Out..." : "Sign Out"}</span>
        </button>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:flex flex-col w-[233px] shrink-0 h-screen sticky top-0 bg-galla-surface border-r border-galla-sidebar-border py-6 z-20">
        {renderContent(false)}
      </aside>

      <div
        className={`fixed inset-0 z-40 bg-black/40 backdrop-blur-xs transition-opacity duration-200 lg:hidden ${
          isOpenMobile ? "opacity-100 pointer-events-auto" : "opacity-0 pointer-events-none"
        }`}
        onClick={onCloseMobile}
        aria-hidden="true"
      />

      <aside
        className={`fixed inset-y-0 left-0 z-50 w-[270px] max-w-[85vw] bg-galla-surface border-r border-galla-sidebar-border py-6 shadow-2xl flex flex-col transition-transform duration-250 ease-in-out lg:hidden ${
          isOpenMobile ? "translate-x-0" : "-translate-x-full"
        }`}
        aria-label="Academy Navigation Menu"
      >
        {renderContent(true)}
      </aside>
    </>
  );
}
