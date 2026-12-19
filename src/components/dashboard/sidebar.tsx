"use client";

import React, { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useUiLayer } from "@/lib/ui/layer-stack";
import { performShopSignOut } from "@/lib/utils";
import { switchWorkspaceModule } from "@/lib/ui/switch-module-client";
import {
  Home,
  Receipt,
  Package,
  Users,
  Wallet,
  BarChart3,
  LogOut,
  LucideIcon,
  Store,
  Sparkles,
  Truck,
  Lock,
  KeyRound,
  X,
  Loader2,
  GraduationCap,
} from "lucide-react";
import { TabId, UserRole } from "@/types/dashboard";

interface NavItem {
  id: TabId;
  label: string;
  icon: LucideIcon;
  ownerOnly: boolean;
}

const NAV_ITEMS: NavItem[] = [
  { id: "overview", label: "Overview", icon: Home, ownerOnly: false },
  { id: "orders", label: "Orders", icon: Receipt, ownerOnly: false },
  { id: "services", label: "Services & Packages", icon: Sparkles, ownerOnly: false },
  { id: "inventory", label: "Inventory", icon: Package, ownerOnly: false },
  { id: "suppliers", label: "Suppliers & Bills", icon: Truck, ownerOnly: false },
  { id: "customers", label: "Customers", icon: Users, ownerOnly: false },
  { id: "expenses", label: "Expenses", icon: Wallet, ownerOnly: false },
  { id: "analytics", label: "Analytics", icon: BarChart3, ownerOnly: true },
  { id: "profile", label: "Salon Profile", icon: Store, ownerOnly: true },
];

interface SidebarProps {
  activeTab?: TabId;
  onSelectTab?: (tab: TabId) => void;
  role: UserRole;
  onRoleChange?: (role: UserRole) => void;
  salonName?: string;
  profileImageUrl?: string;
  onLockCounter?: () => void;
  onOpenChangePins?: () => void;
  isOpenMobile?: boolean;
  onCloseMobile?: () => void;
  hasAcademyAccess?: boolean;
}

export function Sidebar({
  activeTab,
  onSelectTab,
  role,
  salonName = "Salon",
  profileImageUrl,
  onLockCounter,
  onOpenChangePins,
  isOpenMobile = false,
  onCloseMobile,
  hasAcademyAccess = false,
}: SidebarProps) {
  const pathname = usePathname();
  const [isSwitchingModule, setIsSwitchingModule] = useState(false);

  const handleSwitchToAcademy = async () => {
    if (isSwitchingModule) return;
    setIsSwitchingModule(true);
    const ok = await switchWorkspaceModule("academy");
    if (!ok) setIsSwitchingModule(false);
  };

  // Close mobile drawer on Escape / mobile Back press
  useUiLayer(isOpenMobile, () => onCloseMobile?.());

  // Lock body scroll when mobile drawer is open
  React.useEffect(() => {
    if (isOpenMobile) {
      document.body.style.overflow = "hidden";
    } else {
      document.body.style.overflow = "";
    }
    return () => {
      document.body.style.overflow = "";
    };
  }, [isOpenMobile]);

  // Gated navigation: Staff cannot see Analytics tab or Profile tab
  const visibleNav = NAV_ITEMS.filter(
    (item) => !item.ownerOnly || role === "owner" || role === "admin"
  );

  const getHref = (id: TabId) => {
    if (id === "overview") return "/dashboard";
    return `/dashboard/${id}`;
  };

  const getIsActive = (id: TabId) => {
    if (activeTab) {
      return activeTab === id;
    }
    if (id === "overview") {
      return pathname === "/dashboard" || pathname === "/dashboard/overview";
    }
    return pathname.startsWith(`/dashboard/${id}`);
  };

  const [isSigningOut, setIsSigningOut] = useState(false);

  const handleSignOut = () => {
    if (isSigningOut) return;
    setIsSigningOut(true);
    performShopSignOut();
  };

  const renderNavContent = (isMobile = false) => (
    <div className="flex flex-col justify-between h-full overflow-y-auto">
      <div>
        {/* Brand Header */}
        <div className="px-5 mb-6">
          {/* Galla Platform Logo */}
          <div
            className={`relative h-8 mb-3.5 flex items-center ${
              isMobile ? "justify-between" : "justify-center"
            }`}
          >
            <div className="relative h-8 w-24">
              <Image
                src="/logo.png"
                alt="Galla"
                fill
                className="object-contain"
                priority
                sizes="96px"
              />
            </div>
            {isMobile && (
              <button
                type="button"
                onClick={onCloseMobile}
                aria-label="Close navigation"
                className="h-9 w-9 rounded-[6px] bg-galla-surface border border-galla-line hover:bg-galla-paper flex items-center justify-center text-galla-ink shadow-2xs transition-all cursor-pointer shrink-0"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          {/* Shop Identity: Salon Image + Shop Name */}
          <div className="flex items-center gap-3 py-1 border border-galla-line rounded-[5px] px-3 mt-6">
            {profileImageUrl ? (
              <div className="h-11 w-11 rounded-[8px] overflow-hidden shrink-0 bg-galla-paper shadow-xs flex items-center justify-center">
                <Image
                  src={profileImageUrl}
                  alt={salonName}
                  width={44}
                  height={44}
                  className="h-full w-full object-cover"
                  unoptimized
                />
              </div>
            ) : (
              <div className="h-11 w-11 rounded-[8px] shrink-0 bg-galla-paper flex items-center justify-center text-galla-ink-soft">
                <Store className="h-5 w-5" />
              </div>
            )}
            <div className="min-w-0 flex-1">
              <div className="text-[16px] font-semibold text-galla-ink tracking-tight truncate">
                {salonName}
              </div>
            </div>
          </div>
        </div>

        {/* Navigation Items */}
        <nav className="flex flex-col gap-1 px-3">
          {visibleNav.map((item) => {
            const Icon = item.icon;
            const isActive = getIsActive(item.id);
            const href = getHref(item.id);

            return (
              <a
                key={item.id}
                href={href}
                onClick={(e) => {
                  e.preventDefault();
                  if (onSelectTab) onSelectTab(item.id);
                  if (isMobile && onCloseMobile) onCloseMobile();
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

      {/* Footer Area: Account Role, Screen Lock & Sign Out */}
      <div className="px-3.5 space-y-2 pt-4">
        <div className="bg-galla-paper/80 border border-galla-line rounded-[5px] px-3 py-1.5 flex items-center justify-between shadow-2xs">
          <span className="text-[12px] font-normal text-galla-ink-soft">
            Counter Role
          </span>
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

        {/* Lock Counter */}
        {hasAcademyAccess && (
          <button
            type="button"
            disabled={isSwitchingModule}
            onClick={handleSwitchToAcademy}
            className="w-full flex items-center justify-between gap-2 px-[11px] py-[7px] rounded-[5px] bg-galla-teal-soft border border-galla-teal/25 text-[12.5px] font-sans font-semibold text-galla-teal hover:bg-galla-teal hover:text-white transition-colors cursor-pointer disabled:opacity-60"
          >
            <span className="flex items-center gap-2">
              {isSwitchingModule ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <GraduationCap className="h-3.5 w-3.5" />
              )}
              <span>{isSwitchingModule ? "Switching..." : "Switch to Academy"}</span>
            </span>
            <span className="text-[10px] font-bold uppercase opacity-80">→</span>
          </button>
        )}

        {/* Lock Counter */}
        {onLockCounter && (
          <button
            type="button"
            onClick={() => {
              if (isMobile && onCloseMobile) onCloseMobile();
              onLockCounter();
            }}
            className="w-full flex items-center gap-2 px-[11px] py-[6px] rounded-[5px] text-[12.5px] font-sans font-medium text-galla-ink-soft hover:text-galla-ink hover:bg-galla-paper/60 transition-colors cursor-pointer"
          >
            <Lock className="h-3.5 w-3.5" />
            <span>Lock Counter</span>
          </button>
        )}

        {/* Manage Password & PINs (Owner & Admin) */}
        {(role === "owner" || role === "admin") && onOpenChangePins && (
          <button
            type="button"
            onClick={() => {
              if (isMobile && onCloseMobile) onCloseMobile();
              onOpenChangePins();
            }}
            className="w-full flex items-center gap-2 px-[11px] py-[6px] rounded-[5px] text-[12.5px] font-sans font-medium text-galla-ink-soft hover:text-galla-ink hover:bg-galla-paper/60 transition-colors cursor-pointer"
          >
            <KeyRound className="h-3.5 w-3.5" />
            <span>Manage Password &amp; PINs</span>
          </button>
        )}

        <button
          type="button"
          disabled={isSigningOut}
          onClick={() => {
            if (isSigningOut) return;
            handleSignOut();
          }}
          className="w-full flex items-center gap-2 px-[11px] py-[6px] rounded-[5px] text-[12.5px] font-sans font-medium text-galla-ink-soft hover:text-red-700 hover:bg-red-50/60 transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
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
      {/* Desktop Sticky Sidebar (Hidden on mobile & tablet) */}
      <aside className="hidden lg:flex flex-col w-[233px] shrink-0 h-screen sticky top-0 bg-galla-surface border-r border-galla-sidebar-border py-6 z-20">
        {renderNavContent(false)}
      </aside>

      {/* Mobile Drawer Backdrop */}
      <div
        className={`fixed inset-0 z-40 bg-black/40 backdrop-blur-xs transition-opacity duration-200 lg:hidden ${
          isOpenMobile
            ? "opacity-100 pointer-events-auto"
            : "opacity-0 pointer-events-none"
        }`}
        onClick={onCloseMobile}
        aria-hidden="true"
      />

      {/* Mobile Drawer Panel */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 w-[270px] max-w-[85vw] bg-galla-surface border-r border-galla-sidebar-border py-6 shadow-2xl flex flex-col transition-transform duration-250 ease-in-out lg:hidden ${
          isOpenMobile ? "translate-x-0" : "-translate-x-full"
        }`}
        aria-label="Navigation Menu"
      >
        {renderNavContent(true)}
      </aside>
    </>
  );
}
