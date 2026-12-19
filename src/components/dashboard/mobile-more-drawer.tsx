"use client";

import React, { useEffect, useState } from "react";
import Image from "next/image";
import {
  Users,
  Wallet,
  Sparkles,
  Truck,
  BarChart3,
  Store,
  Lock,
  KeyRound,
  LogOut,
  X,
  ChevronRight,
  Loader2,
  LucideIcon,
  GraduationCap,
} from "lucide-react";
import { TabId, UserRole } from "@/types/dashboard";
import { useUiLayer } from "@/lib/ui/layer-stack";
import { switchWorkspaceModule } from "@/lib/ui/switch-module-client";

export interface MoreItem {
  id: TabId;
  label: string;
  shortLabel: string;
  subtext: string;
  icon: LucideIcon;
  ownerOnly: boolean;
}

export const SECONDARY_ITEMS: MoreItem[] = [
  {
    id: "customers",
    label: "Customers",
    shortLabel: "Customers",
    subtext: "Client profiles, visits & dues",
    icon: Users,
    ownerOnly: false,
  },
  {
    id: "expenses",
    label: "Expenses",
    shortLabel: "Expenses",
    subtext: "Petty cash, rent & salon supplies",
    icon: Wallet,
    ownerOnly: false,
  },
  {
    id: "services",
    label: "Services & Packages",
    shortLabel: "Services",
    subtext: "Menu rates & bundled packages",
    icon: Sparkles,
    ownerOnly: false,
  },
  {
    id: "suppliers",
    label: "Suppliers & Bills",
    shortLabel: "Suppliers",
    subtext: "Vendor ledgers & purchase orders",
    icon: Truck,
    ownerOnly: false,
  },
  {
    id: "analytics",
    label: "Analytics",
    shortLabel: "Analytics",
    subtext: "Cashflow, peak hours & retention",
    icon: BarChart3,
    ownerOnly: true,
  },
  {
    id: "profile",
    label: "Salon Profile",
    shortLabel: "Profile",
    subtext: "Shop identity, address & settings",
    icon: Store,
    ownerOnly: true,
  },
];

const PRIMARY_NAV_COUNT = 3; // Overview, Orders, Inventory
const MORE_BUTTON_COUNT = 1;
const MIN_BOTTOM_NAV_SLOT_PX = 88;
const BOTTOM_NAV_HORIZONTAL_PADDING_PX = 24; // px-3 on both sides

export function getVisibleSecondaryItems(role: UserRole): MoreItem[] {
  return SECONDARY_ITEMS.filter(
    (item) => !item.ownerOnly || role === "owner" || role === "admin"
  );
}

export function getPromotedMoreCount(
  viewportWidth: number,
  availableSecondaryCount: number
): number {
  // ponytail: Heuristic assumes uniform 88px slot width per bottom nav item. Upgrade path: measure rendered tab widths via ResizeObserver if longer custom labels are added.
  if (viewportWidth <= 0 || availableSecondaryCount <= 0) return 0;
  const maxSlots = Math.floor(
    (viewportWidth - BOTTOM_NAV_HORIZONTAL_PADDING_PX) / MIN_BOTTOM_NAV_SLOT_PX
  );
  const extraSlots = Math.max(0, maxSlots - (PRIMARY_NAV_COUNT + MORE_BUTTON_COUNT));
  return Math.min(availableSecondaryCount, extraSlots);
}

interface MobileMoreDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  activeTab: TabId;
  onSelectTab: (tab: TabId) => void;
  role: UserRole;
  salonName?: string;
  profileImageUrl?: string | null;
  promotedTabIds?: TabId[];
  onLockCounter?: () => void;
  onOpenChangePins?: () => void;
  onSignOut: () => void;
  isSigningOut?: boolean;
  hasAcademyAccess?: boolean;
}

export function MobileMoreDrawer({
  isOpen,
  onClose,
  activeTab,
  onSelectTab,
  role,
  salonName = "Salon",
  profileImageUrl,
  promotedTabIds = [],
  onLockCounter,
  onOpenChangePins,
  onSignOut,
  isSigningOut = false,
  hasAcademyAccess = false,
}: MobileMoreDrawerProps) {
  const [isSwitchingModule, setIsSwitchingModule] = useState(false);
  // Lock body scroll when drawer is open
  useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = "hidden";
    } else {
      document.body.style.overflow = "";
    }
    return () => {
      document.body.style.overflow = "";
    };
  }, [isOpen]);

  // Close on Escape / mobile Back press
  useUiLayer(isOpen, onClose);

  const visibleItems = getVisibleSecondaryItems(role).filter(
    (item) => !promotedTabIds.includes(item.id)
  );

  return (
    <>
      {/* Backdrop */}
      <div
        className={`fixed inset-0 z-40 bg-black/45 backdrop-blur-xs transition-opacity duration-200 lg:hidden ${
          isOpen ? "opacity-100 pointer-events-auto" : "opacity-0 pointer-events-none"
        }`}
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Slide-Up Bottom Sheet */}
      <div
        role="dialog"
        aria-label="More Navigation Menu"
        className={`fixed inset-x-0 bottom-0 z-50 max-h-[88vh] bg-galla-surface rounded-t-[18px] border-t border-galla-line shadow-2xl flex flex-col transition-transform duration-250 ease-out lg:hidden ${
          isOpen ? "translate-y-0" : "translate-y-full"
        }`}
      >
        {/* Handle Bar */}
        <div className="pt-2.5 pb-1 flex justify-center shrink-0">
          <div className="w-10 h-1.5 rounded-full bg-galla-line" />
        </div>

        {/* Header: Shop Card + Close */}
        <div className="px-5 py-3 border-b border-galla-line/70 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            {profileImageUrl ? (
              <div className="h-10 w-10 rounded-[8px] overflow-hidden bg-galla-paper border border-galla-line shrink-0 flex items-center justify-center shadow-2xs">
                <Image
                  src={profileImageUrl}
                  alt={salonName}
                  width={40}
                  height={40}
                  className="h-full w-full object-cover"
                  unoptimized
                />
              </div>
            ) : (
              <div className="h-10 w-10 rounded-[8px] bg-galla-paper border border-galla-line shrink-0 flex items-center justify-center text-galla-ink-soft">
                <Store className="h-5 w-5 text-galla-teal" />
              </div>
            )}
            <div className="min-w-0">
              <h3 className="text-[15px] font-bold text-galla-ink tracking-tight truncate">
                {salonName}
              </h3>
              <div className="flex items-center gap-1.5 mt-0.5">
                <span className="text-[11px] text-galla-ink-soft">Role:</span>
                <span
                  className={`text-[10.5px] font-semibold px-1.5 py-0.2 rounded-[3px] ${
                    role === "admin"
                      ? "bg-purple-100 text-purple-800"
                      : role === "owner"
                      ? "bg-galla-teal-soft text-galla-teal"
                      : "bg-galla-brass-soft text-galla-brass"
                  }`}
                >
                  {role === "admin" ? "Admin (HQ)" : role === "owner" ? "Owner" : "Staff"}
                </span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close menu"
            className="h-9 w-9 rounded-[6px] bg-galla-surface border border-galla-line hover:bg-galla-paper flex items-center justify-center text-galla-ink shadow-2xs transition-all cursor-pointer shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Nav Grid */}
        <div className="flex-1 overflow-y-auto px-4 py-3">
          {visibleItems.length > 0 && (
            <div className="grid grid-cols-1 gap-1 pb-3 border-b border-galla-line/50">
              {visibleItems.map((item) => {
                const Icon = item.icon;
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onSelectTab(item.id);
                      onClose();
                    }}
                    className={`w-full flex items-center justify-between p-3 rounded-[8px] text-left transition-colors cursor-pointer active:scale-[0.99] ${
                      isActive
                        ? "bg-galla-teal-soft/90 text-galla-teal border border-galla-teal/30"
                        : "hover:bg-galla-paper/70 text-galla-ink"
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`h-9 w-9 rounded-[8px] flex items-center justify-center shrink-0 ${
                          isActive
                            ? "bg-galla-teal text-white"
                            : "bg-galla-paper border border-galla-line text-galla-ink-soft"
                        }`}
                      >
                        <Icon className="h-4 w-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-[14px] font-semibold tracking-tight truncate">
                          {item.label}
                        </div>
                        <div className="text-[11.5px] text-galla-ink-soft truncate">
                          {item.subtext}
                        </div>
                      </div>
                    </div>
                    <ChevronRight
                      className={`h-4 w-4 shrink-0 transition-transform ${
                        isActive ? "text-galla-teal translate-x-0.5" : "text-galla-ink-soft/40"
                      }`}
                    />
                  </button>
                );
              })}
            </div>
          )}

          {/* Quick Counter Management Buttons */}
          <div className={`${visibleItems.length > 0 ? "pt-3" : "pt-0.5"} pb-2 space-y-1.5`}>
            {hasAcademyAccess && (
              <button
                type="button"
                disabled={isSwitchingModule}
                onClick={async () => {
                  if (isSwitchingModule) return;
                  setIsSwitchingModule(true);
                  const ok = await switchWorkspaceModule("academy");
                  if (!ok) setIsSwitchingModule(false);
                }}
                className="w-full flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-[7px] bg-galla-teal-soft border border-galla-teal/25 text-[13px] font-semibold text-galla-teal hover:bg-galla-teal hover:text-white transition-colors cursor-pointer disabled:opacity-60"
              >
                <span className="flex items-center gap-2.5">
                  {isSwitchingModule ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <GraduationCap className="h-4 w-4" />
                  )}
                  <span>{isSwitchingModule ? "Switching..." : "Switch to Academy"}</span>
                </span>
                <ChevronRight className="h-4 w-4" />
              </button>
            )}
            {onLockCounter && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onLockCounter();
                }}
                className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-[7px] text-[13px] font-medium text-galla-ink hover:bg-galla-paper transition-colors cursor-pointer"
              >
                <Lock className="h-4 w-4 text-galla-ink-soft" />
                <span>Lock Counter (PIN Protect)</span>
              </button>
            )}

            {(role === "owner" || role === "admin") && onOpenChangePins && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenChangePins();
                }}
                className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-[7px] text-[13px] font-medium text-galla-ink hover:bg-galla-paper transition-colors cursor-pointer"
              >
                <KeyRound className="h-4 w-4 text-galla-ink-soft" />
                <span>Manage Password &amp; Role PINs</span>
              </button>
            )}

            <button
              type="button"
              disabled={isSigningOut}
              onClick={() => {
                if (isSigningOut) return;
                onSignOut();
              }}
              className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-[7px] text-[13px] font-medium text-red-600 hover:bg-red-50/70 transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {isSigningOut ? (
                <Loader2 className="h-4 w-4 text-red-500 animate-spin" />
              ) : (
                <LogOut className="h-4 w-4 text-red-500" />
              )}
              <span>{isSigningOut ? "Signing Out..." : "Sign Out of Salon Account"}</span>
            </button>
          </div>
        </div>

        {/* Safe Area Spacer */}
        <div className="h-[env(safe-area-inset-bottom)] shrink-0" />
      </div>
    </>
  );
}
