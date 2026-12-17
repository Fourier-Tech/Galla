"use client";

import React, { useState, useEffect, useRef, useCallback, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  DashboardOrder,
  DashboardProduct,
  DashboardCustomer,
  DashboardExpense,
  TabId,
  UserRole,
  DashboardSalonProfile,
  DashboardService,
  DashboardPackage,
  DashboardSupplier,
  DashboardPurchaseOrder,
  DashboardCustomerReplacement,
  DashboardWhatsappOffersConfig,
  OrderStatus,
} from "@/types/dashboard";
import { Sidebar } from "@/components/dashboard/sidebar";
import { Menu, Clock, AlertTriangle } from "lucide-react";
import { OverviewTab } from "@/components/dashboard/tabs/overview-tab";
import { OrdersTab } from "@/components/dashboard/tabs/orders-tab";
import { InventoryTab } from "@/components/dashboard/tabs/inventory-tab";
import { SuppliersTab } from "@/components/dashboard/tabs/suppliers-tab";
import { CustomersTab } from "@/components/dashboard/tabs/customers-tab";
import { ExpensesTab } from "@/components/dashboard/tabs/expenses-tab";
import { AnalyticsTab } from "@/components/dashboard/tabs/analytics-tab";
import { ProfileTab } from "@/components/dashboard/tabs/profile-tab";
import { ServicesTab } from "@/components/dashboard/tabs/services-tab";
import { NewOrderModal } from "@/components/dashboard/modals/new-order-modal";
import { AdvanceBookingsModal } from "@/components/dashboard/modals/advance-bookings-modal";
import { NewExpenseModal } from "@/components/dashboard/modals/new-expense-modal";
import { RefundOrderModal } from "@/components/dashboard/modals/refund-order-modal";
import { SettleOrderModal } from "@/components/dashboard/modals/settle-order-modal";
import { RescheduleOrderModal } from "@/components/dashboard/modals/reschedule-order-modal";
import { RoleKeypadModal } from "@/components/auth/role-keypad-modal";
import { ChangePinModal } from "@/components/dashboard/modals/change-pin-modal";
import { lockRoleSessionAction } from "@/app/actions/auth-actions";
import { completeOrderAction } from "@/app/dashboard/actions";
import { formatPhoneNumber, getPhoneDigits, BillStatusKey, formatDisplayNumber, getOrderPendingDue, applyClearedDueOrderUpdate, performShopSignOut, getOrderEffectiveStatus, getBookingUrgency } from "@/lib/utils";
import { useTenantSubscription } from "@/lib/realtime/pusher-client";
import { markLocalMutation, isRecentLocalMutation } from "@/lib/realtime/mutation-guard";
import { registerTabPopStateHandler } from "@/lib/ui/layer-stack";
import { getCalendarDaysRemaining } from "@/lib/subscriptions/recharge-calc";
import { SalonMetaProvider } from "@/lib/ui/salon-meta-context";
import { MobileBottomNav } from "@/components/dashboard/mobile-bottom-nav";
import {
  MobileMoreDrawer,
  getPromotedMoreCount,
  getVisibleSecondaryItems,
} from "@/components/dashboard/mobile-more-drawer";
import { MobileSpeedDialFab } from "@/components/dashboard/mobile-speed-dial-fab";

interface DashboardClientProps {
  tenantId?: string;
  salonName?: string;
  initialRole?: UserRole;
  initialActiveSessionId?: string;
  isRoleLocked?: boolean;
  isEvicted?: boolean;
  initialTab?: TabId;
  initialUrlFilter?: string;
  initialOrders?: DashboardOrder[];
  initialTotalOrdersCount?: number;
  initialProducts?: DashboardProduct[];
  initialSuppliers?: DashboardSupplier[];
  initialPurchaseOrders?: DashboardPurchaseOrder[];
  initialCustomers?: DashboardCustomer[];
  initialExpenses?: DashboardExpense[];
  initialSalonProfile?: DashboardSalonProfile;
  initialServices?: DashboardService[];
  initialPackages?: DashboardPackage[];
  initialCustomerReplacements?: DashboardCustomerReplacement[];
  initialOrderStatusCounts?: Record<string, number>;
  initialTotalExpensesCount?: number;
  initialExpenseCategoryCounts?: Record<string, number>;
  initialExpensesTotalAmount?: number;
  initialTodayIncome?: number;
  initialTodayExpense?: number;
  initialTodayAdvance?: number;
  initialTodayNetProfit?: number;
  initialCustomerDues?: number;
  planType?: "trial" | "active";
  planExpiresAt?: string | null;
  pendingPlan?: {
    planKey: string;
    planName: string;
    startsAt: string;
    expiresAt: string;
  } | null;
  isGracePeriodActive?: boolean;
  gracePeriodRemainingMs?: number;
  whatsappOffersConfig?: DashboardWhatsappOffersConfig;
  digitalBillsReviewsEnabled?: boolean;
  enabledModules?: { shop: boolean; academy: boolean };
}

function resolveTabFromPathname(pathname: string): TabId {
  if (pathname.includes("/dashboard/orders")) return "orders";
  if (pathname.includes("/dashboard/services")) return "services";
  if (pathname.includes("/dashboard/inventory")) return "inventory";
  if (pathname.includes("/dashboard/suppliers")) return "suppliers";
  if (pathname.includes("/dashboard/customers")) return "customers";
  if (pathname.includes("/dashboard/expenses")) return "expenses";
  if (pathname.includes("/dashboard/analytics")) return "analytics";
  if (pathname.includes("/dashboard/profile")) return "profile";
  return "overview";
}

export function DashboardClient({
  tenantId,
  salonName = "Salon",
  initialRole = "owner",
  initialActiveSessionId,
  isRoleLocked: initialIsRoleLocked = false,
  isEvicted: initialIsEvicted = false,
  initialTab = "overview",
  initialUrlFilter,
  initialOrders = [],
  initialTotalOrdersCount = 0,
  initialProducts = [],
  initialSuppliers = [],
  initialPurchaseOrders = [],
  initialCustomers = [],
  initialExpenses = [],
  initialSalonProfile,
  initialServices = [],
  initialPackages = [],
  initialCustomerReplacements = [],
  initialOrderStatusCounts,
  initialTotalExpensesCount,
  initialExpenseCategoryCounts,
  initialExpensesTotalAmount,
  initialTodayIncome = 0,
  initialTodayExpense = 0,
  initialTodayAdvance = 0,
  initialCustomerDues = 0,
  planType = "trial",
  planExpiresAt,
  pendingPlan = null,
  isGracePeriodActive: initialIsGracePeriodActive = false,
  gracePeriodRemainingMs: initialGracePeriodRemainingMs = 0,
  whatsappOffersConfig,
  digitalBillsReviewsEnabled = false,
  enabledModules = { shop: true, academy: false },
}: DashboardClientProps) {
  const router = useRouter();
  const [isRefreshing, startRefreshTransition] = useTransition();

  const [role, setRole] = useState<UserRole>(initialRole);
  const [isRoleLocked, setIsRoleLocked] = useState<boolean>(initialRole === "admin" ? false : initialIsRoleLocked);
  const [isEvicted, setIsEvicted] = useState<boolean>(initialRole === "admin" ? false : initialIsEvicted);
  const [isRoleSessionChecked, setIsRoleSessionChecked] = useState<boolean>(
    initialRole === "admin" || initialIsRoleLocked || initialIsEvicted
  );
  const [currentSessionId, setCurrentSessionId] = useState<string | undefined>(initialActiveSessionId);
  const [isChangePinOpen, setIsChangePinOpen] = useState(false);
  const [isMobileNavOpen, setIsMobileNavOpen] = useState(false);
  const [isMobileMoreOpen, setIsMobileMoreOpen] = useState(false);

  // Sync refs so realtime websocket subscriptions always see current values without re-subscribing
  const roleRef = useRef(role);
  useEffect(() => {
    roleRef.current = role;
  }, [role]);

  const currentSessionIdRef = useRef(currentSessionId);
  useEffect(() => {
    currentSessionIdRef.current = currentSessionId;
  }, [currentSessionId]);

  const isRoleLockedRef = useRef(isRoleLocked);
  useEffect(() => {
    isRoleLockedRef.current = isRoleLocked;
  }, [isRoleLocked]);

  // Synchronize window-level role session from sessionStorage across in-place refreshes and new tab openings
  useEffect(() => {
    if (typeof window === "undefined") return;

    try {
      // HQ Admin impersonation: ALWAYS enforce admin role, never lock counter, and sync sessionStorage
      if (initialRole === "admin") {
        setRole("admin");
        roleRef.current = "admin";
        setIsRoleLocked(false);
        isRoleLockedRef.current = false;
        setIsEvicted(false);
        sessionStorage.setItem(
          "galla_role_session",
          JSON.stringify({
            role: "admin",
            activeSessionId: initialActiveSessionId || "admin_session",
          })
        );
        return;
      }

      if (initialIsEvicted) {
        sessionStorage.removeItem("galla_role_session");
        setIsRoleLocked(true);
        isRoleLockedRef.current = true;
        setIsEvicted(true);
        return;
      }

      // If server determined role session is locked, any client-side sessionStorage is stale
      if (initialIsRoleLocked) {
        sessionStorage.removeItem("galla_role_session");
        setIsRoleLocked(true);
        isRoleLockedRef.current = true;
        return;
      }

      const rawStored = sessionStorage.getItem("galla_role_session");
      if (rawStored) {
        const parsed = JSON.parse(rawStored);
        if (parsed?.activeSessionId && parsed.activeSessionId === initialActiveSessionId) {
          // Keep window unlocked using ONLY server-verified role (never trust client-stored role)
          setRole(initialRole);
          roleRef.current = initialRole;
          setCurrentSessionId(initialActiveSessionId);
          currentSessionIdRef.current = initialActiveSessionId;
          setIsRoleLocked(false);
          isRoleLockedRef.current = false;
          return;
        }
      }

      // If sessionStorage has no matching activeSessionId, this window was closed & reopened -> lock counter
      sessionStorage.removeItem("galla_role_session");
      setIsRoleLocked(true);
      isRoleLockedRef.current = true;
      lockRoleSessionAction().catch(() => {});
    } catch {
      // Fallback to server props
    } finally {
      setIsRoleSessionChecked(true);
    }
  }, [initialIsEvicted, initialIsRoleLocked, initialRole, initialActiveSessionId]);

  // Gracefully lock counter (or redirect if shop login expired) when any API route responds 401
  useEffect(() => {
    if (typeof window === "undefined") return;
    const handleRoleUnauthorized = (event: Event) => {
      const detail = (event as CustomEvent<{ error?: string }>).detail;
      const errMsg = detail?.error || "";
      sessionStorage.removeItem("galla_role_session");
      if (errMsg === "Unauthorized session") {
        window.location.assign("/login?error=session_expired");
        return;
      }
      if (errMsg.toLowerCase().includes("displaced")) {
        setIsEvicted(true);
      }
      setIsRoleLocked(true);
      isRoleLockedRef.current = true;
    };
    window.addEventListener("galla:role-unauthorized", handleRoleUnauthorized);
    return () => {
      window.removeEventListener("galla:role-unauthorized", handleRoleUnauthorized);
    };
  }, []);

  const handleLockCounter = async () => {
    if (roleRef.current === "admin") {
      router.push("/hq/salons");
      return;
    }
    if (typeof window !== "undefined") {
      sessionStorage.removeItem("galla_role_session");
      try {
        const bc = new BroadcastChannel("galla_role_channel");
        bc.postMessage({ type: "ROLE_LOCK" });
        bc.close();
      } catch { }
    }
    await lockRoleSessionAction();
    setIsRoleLocked(true);
    isRoleLockedRef.current = true;
  };

  const [isSigningOut, setIsSigningOut] = useState(false);
  const [viewportWidth, setViewportWidth] = useState(0);

  useEffect(() => {
    const syncWidth = () => setViewportWidth(window.innerWidth);
    syncWidth();
    window.addEventListener("resize", syncWidth);
    return () => window.removeEventListener("resize", syncWidth);
  }, []);

  const visibleMoreItems = getVisibleSecondaryItems(role);
  const promotedMoreCount = getPromotedMoreCount(viewportWidth, visibleMoreItems.length);
  const promotedTabIds = visibleMoreItems.slice(0, promotedMoreCount).map((item) => item.id);

  const handleSignOut = () => {
    if (isSigningOut) return;
    setIsSigningOut(true);
    performShopSignOut();
  };

  const handleRoleVerified = (newRole: UserRole, newActiveSessionId?: string) => {
    setRole(newRole);
    roleRef.current = newRole;
    if (newActiveSessionId) {
      setCurrentSessionId(newActiveSessionId);
      currentSessionIdRef.current = newActiveSessionId;
    }
    setIsRoleLocked(false);
    isRoleLockedRef.current = false;
    setIsEvicted(false);

    // If staff role unlocks while on an owner-only tab, redirect to orders
    if (newRole !== "owner" && (activeTab === "analytics" || activeTab === "profile")) {
      setActiveTab("orders");
      router.push("/dashboard/orders");
    }

    // Save to window sessionStorage so in-place page refreshes never lock
    if (typeof window !== "undefined") {
      try {
        sessionStorage.setItem(
          "galla_role_session",
          JSON.stringify({
            role: newRole,
            activeSessionId: newActiveSessionId,
          })
        );
      } catch {
        // Ignore sessionStorage errors
      }
    }

    // Cross-tab broadcast to displace any open tabs with this role in the same browser instantly
    try {
      if (typeof window !== "undefined" && "BroadcastChannel" in window) {
        const bc = new BroadcastChannel("galla_role_channel");
        bc.postMessage({
          type: "ROLE_LOGIN",
          role: newRole,
          workspace: "shop",
          newSessionId: newActiveSessionId,
        });
        bc.close();
      }
    } catch {
      // Ignore broadcast errors
    }

    // Hydrate full dashboard data from the server now that role cookie is verified
    startRefreshTransition(() => {
      router.refresh();
    });
  };

  // Instant in-memory tab state initialized directly from server props or URL path
  const [activeTab, setActiveTab] = useState<TabId>(() => {
    if (typeof window !== "undefined") {
      return resolveTabFromPathname(window.location.pathname);
    }
    return initialTab;
  });

  const [ordersFilter, setOrdersFilter] = useState<OrderStatus | "all" | "replacement">(() => {
    if (initialTab === "orders" && initialUrlFilter) {
      return initialUrlFilter as any;
    }
    return "all";
  });
  const [ordersNavKey, setOrdersNavKey] = useState(0);

  const [billsFilter, setBillsFilter] = useState<BillStatusKey | "all" | "returns">(() => {
    if (initialTab === "suppliers" && initialUrlFilter) {
      return initialUrlFilter as any;
    }
    return "all";
  });
  const [billsNavKey, setBillsNavKey] = useState(0);
  const [isAdvanceBookingsOpen, setIsAdvanceBookingsOpen] = useState(false);

  // Handle browser Back / Forward buttons without server round trips
  const mainContainerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const handlePopState = () => {
      const matchedTab = resolveTabFromPathname(window.location.pathname);
      const params = new URLSearchParams(window.location.search);
      const filterParam = params.get("filter");
      const viewParam = params.get("view");

      setIsAdvanceBookingsOpen(viewParam === "advance_bookings");
      setActiveTab(matchedTab);
      if (matchedTab === "orders") {
        setOrdersFilter((filterParam as any) || "all");
        setOrdersNavKey((k) => k + 1);
      }
      if (matchedTab === "suppliers") {
        setBillsFilter((filterParam as any) || "all");
        setBillsNavKey((k) => k + 1);
      }
    };

    // Check initial view param on load
    const params = new URLSearchParams(window.location.search);
    if (params.get("view") === "advance_bookings") {
      setIsAdvanceBookingsOpen(true);
    }

    return registerTabPopStateHandler(handlePopState);
  }, []);

  // Instant 0ms tab navigation handler: updates state immediately and syncs URL with pushState
  const handleSelectTab = useCallback((tab: TabId, targetFilter?: string) => {
    if (tab === "analytics" && roleRef.current !== "owner" && roleRef.current !== "admin") {
      tab = "orders";
    }
    if (tab === "profile" && roleRef.current !== "owner" && roleRef.current !== "admin") {
      tab = "orders";
    }

    setActiveTab(tab);
    setIsMobileNavOpen(false);
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0 });
      mainContainerRef.current?.scrollTo({ top: 0 });
    }

    if (tab === "orders") {
      setOrdersFilter((targetFilter as any) || "all");
      setOrdersNavKey((k) => k + 1);
    }
    if (tab === "suppliers") {
      setBillsFilter((targetFilter as any) || "all");
      setBillsNavKey((k) => k + 1);
    }

    const basePath = tab === "overview" ? "/dashboard" : `/dashboard/${tab}`;
    const fullUrl = targetFilter ? `${basePath}?filter=${targetFilter}` : basePath;

    if (typeof window !== "undefined") {
      const currentFull = window.location.pathname + window.location.search;
      if (currentFull !== fullUrl) {
        window.history.pushState({ tab, filter: targetFilter }, "", fullUrl);
      }
    }
  }, []);

  const handleNavigateToAdvanceOrders = useCallback(() => {
    setIsAdvanceBookingsOpen(true);
  }, []);

  const handleNavigateToReplacementOrders = useCallback(() => {
    handleSelectTab("orders", "replacement");
  }, [handleSelectTab]);

  const handleNavigateToDueOrders = useCallback(() => {
    handleSelectTab("orders", "created");
  }, [handleSelectTab]);

  const handleNavigateToStockDeliveries = useCallback((filter: "pending" | "advance" = "pending") => {
    handleSelectTab("suppliers", filter);
  }, [handleSelectTab]);

  const [orders, setOrders] = useState<DashboardOrder[]>(initialOrders);
  const [totalOrdersCount, setTotalOrdersCount] = useState<number>(initialTotalOrdersCount);
  const [orderStatusCounts, setOrderStatusCounts] = useState<Record<string, number> | undefined>(initialOrderStatusCounts);

  const [products, setProducts] = useState<DashboardProduct[]>(initialProducts);
  const [suppliers, setSuppliers] = useState<DashboardSupplier[]>(initialSuppliers);
  const [purchaseOrders, setPurchaseOrders] = useState<DashboardPurchaseOrder[]>(initialPurchaseOrders);
  const [customers, setCustomers] = useState<DashboardCustomer[]>(initialCustomers);
  const [expenses, setExpenses] = useState<DashboardExpense[]>(initialExpenses);
  const [totalExpensesCount, setTotalExpensesCount] = useState<number>(initialTotalExpensesCount || 0);
  const [expenseCategoryCounts, setExpenseCategoryCounts] = useState<Record<string, number> | undefined>(initialExpenseCategoryCounts);
  const [expensesTotalAmount, setExpensesTotalAmount] = useState<number>(initialExpensesTotalAmount || 0);
  const [todayIncome, setTodayIncome] = useState<number>(initialTodayIncome || 0);
  const [todayExpense, setTodayExpense] = useState<number>(initialTodayExpense || 0);
  const [todayAdvance, setTodayAdvance] = useState<number>(initialTodayAdvance || 0);
  const [customerDues, setCustomerDues] = useState<number>(initialCustomerDues || 0);

  const [services, setServices] = useState<DashboardService[]>(initialServices);
  const [packages, setPackages] = useState<DashboardPackage[]>(initialPackages);
  const [customerReplacements, setCustomerReplacements] = useState<DashboardCustomerReplacement[]>(initialCustomerReplacements);

  // Urgent counts for mobile bottom navigation badges (mirrors top Advance Bookings & Dues to Clear highlight conditions)
  const urgentOrdersCount = React.useMemo(() => {
    return orders.filter((o) => {
      if (!o.scheduledFor) return false;
      const effStatus = getOrderEffectiveStatus(o);
      if (
        effStatus === "completed" ||
        effStatus === "replacement_completed" ||
        effStatus === "fulfilled" ||
        effStatus === "cancelled_refunded" ||
        effStatus === "cancelled_converted"
      ) {
        return false;
      }
      const urgency = getBookingUrgency(o.scheduledFor);
      if (!urgency || urgency.daysAway > 0) return false;

      const isAdvanceUrgent =
        effStatus === "advance_paid" ||
        effStatus === "replacement" ||
        effStatus === "replacement_pending";
      const isDueUrgent = getOrderPendingDue(o) > 0 && o.status !== "advance_paid";

      return isAdvanceUrgent || isDueUrgent;
    }).length;
  }, [orders]);
  const [salonProfile, setSalonProfile] = useState<DashboardSalonProfile>(
    initialSalonProfile || {
      id: "",
      name: salonName || "",
      slug: "",
      email: "",
      phone: "",
      address: "",
      profileImageUrl: "",
      status: "active",
      currency: "INR",
      ownerName: "",
    }
  );

  // Synchronize state during render when server sends fresh data without cascading effects
  const [prevInitialOrders, setPrevInitialOrders] = useState(initialOrders);
  if (initialOrders !== prevInitialOrders) {
    setPrevInitialOrders(initialOrders);
    setOrders(initialOrders);
  }

  const [prevInitialTotalOrdersCount, setPrevInitialTotalOrdersCount] = useState(initialTotalOrdersCount);
  if (initialTotalOrdersCount !== prevInitialTotalOrdersCount) {
    setPrevInitialTotalOrdersCount(initialTotalOrdersCount);
    setTotalOrdersCount(initialTotalOrdersCount);
  }

  const [prevInitialOrderStatusCounts, setPrevInitialOrderStatusCounts] = useState(initialOrderStatusCounts);
  if (initialOrderStatusCounts !== prevInitialOrderStatusCounts) {
    setPrevInitialOrderStatusCounts(initialOrderStatusCounts);
    setOrderStatusCounts(initialOrderStatusCounts);
  }

  const [prevInitialProducts, setPrevInitialProducts] = useState(initialProducts);
  if (initialProducts !== prevInitialProducts) {
    setPrevInitialProducts(initialProducts);
    setProducts(initialProducts);
  }

  const [prevInitialExpenses, setPrevInitialExpenses] = useState(initialExpenses);
  if (initialExpenses !== prevInitialExpenses) {
    setPrevInitialExpenses(initialExpenses);
    setExpenses(initialExpenses);
  }

  const [prevInitialTotalExpensesCount, setPrevInitialTotalExpensesCount] = useState(initialTotalExpensesCount);
  if (initialTotalExpensesCount !== prevInitialTotalExpensesCount) {
    setPrevInitialTotalExpensesCount(initialTotalExpensesCount);
    setTotalExpensesCount(initialTotalExpensesCount || 0);
  }

  const [prevInitialExpenseCategoryCounts, setPrevInitialExpenseCategoryCounts] = useState(initialExpenseCategoryCounts);
  if (initialExpenseCategoryCounts !== prevInitialExpenseCategoryCounts) {
    setPrevInitialExpenseCategoryCounts(initialExpenseCategoryCounts);
    setExpenseCategoryCounts(initialExpenseCategoryCounts);
  }

  const [prevInitialExpensesTotalAmount, setPrevInitialExpensesTotalAmount] = useState(initialExpensesTotalAmount);
  if (initialExpensesTotalAmount !== prevInitialExpensesTotalAmount) {
    setPrevInitialExpensesTotalAmount(initialExpensesTotalAmount);
    setExpensesTotalAmount(initialExpensesTotalAmount || 0);
  }

  const [prevInitialCustomers, setPrevInitialCustomers] = useState(initialCustomers);
  if (initialCustomers !== prevInitialCustomers) {
    setPrevInitialCustomers(initialCustomers);
    setCustomers(initialCustomers);
  }

  const [prevInitialSuppliers, setPrevInitialSuppliers] = useState(initialSuppliers);
  if (initialSuppliers !== prevInitialSuppliers) {
    setPrevInitialSuppliers(initialSuppliers);
    setSuppliers(initialSuppliers);
  }

  const [prevInitialPurchaseOrders, setPrevInitialPurchaseOrders] = useState(initialPurchaseOrders);
  if (initialPurchaseOrders !== prevInitialPurchaseOrders) {
    setPrevInitialPurchaseOrders(initialPurchaseOrders);
    setPurchaseOrders(initialPurchaseOrders);
  }

  const [prevInitialServices, setPrevInitialServices] = useState(initialServices);
  if (initialServices !== prevInitialServices) {
    setPrevInitialServices(initialServices);
    setServices(initialServices);
  }

  const [prevInitialPackages, setPrevInitialPackages] = useState(initialPackages);
  if (initialPackages !== prevInitialPackages) {
    setPrevInitialPackages(initialPackages);
    setPackages(initialPackages);
  }

  const [prevInitialCustomerReplacements, setPrevInitialCustomerReplacements] = useState(initialCustomerReplacements);
  if (initialCustomerReplacements !== prevInitialCustomerReplacements) {
    setPrevInitialCustomerReplacements(initialCustomerReplacements);
    setCustomerReplacements(initialCustomerReplacements);
  }

  const [prevInitialProfile, setPrevInitialProfile] = useState(initialSalonProfile);
  if (initialSalonProfile !== prevInitialProfile) {
    setPrevInitialProfile(initialSalonProfile);
    if (initialSalonProfile) {
      setSalonProfile(initialSalonProfile);
    }
  }

  const [prevInitialTodayIncome, setPrevInitialTodayIncome] = useState(initialTodayIncome);
  if (initialTodayIncome !== prevInitialTodayIncome) {
    setPrevInitialTodayIncome(initialTodayIncome);
    setTodayIncome(initialTodayIncome || 0);
  }

  const [prevInitialTodayExpense, setPrevInitialTodayExpense] = useState(initialTodayExpense);
  if (initialTodayExpense !== prevInitialTodayExpense) {
    setPrevInitialTodayExpense(initialTodayExpense);
    setTodayExpense(initialTodayExpense || 0);
  }

  const [prevInitialTodayAdvance, setPrevInitialTodayAdvance] = useState(initialTodayAdvance);
  if (initialTodayAdvance !== prevInitialTodayAdvance) {
    setPrevInitialTodayAdvance(initialTodayAdvance);
    setTodayAdvance(initialTodayAdvance || 0);
  }

  const [prevInitialCustomerDues, setPrevInitialCustomerDues] = useState(initialCustomerDues);
  if (initialCustomerDues !== prevInitialCustomerDues) {
    setPrevInitialCustomerDues(initialCustomerDues);
    setCustomerDues(initialCustomerDues || 0);
  }

  // Debounced real-time Pusher updates from remote devices (ignore self-echoes and defer while modal is active)
  const refreshTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const pendingRemoteRefreshRef = useRef(false);
  const isInteractiveModalOpenRef = useRef(false);

  useTenantSubscription({
    tenantId,
    event: "data_updated",
    onEvent: () => {
      if (isRecentLocalMutation()) return;
      if (refreshTimeoutRef.current) clearTimeout(refreshTimeoutRef.current);
      refreshTimeoutRef.current = setTimeout(() => {
        if (isRecentLocalMutation()) return;
        if (isInteractiveModalOpenRef.current) {
          pendingRemoteRefreshRef.current = true;
          return;
        }
        startRefreshTransition(() => {
          router.refresh();
        });
      }, 2000);
    },
  });

  useTenantSubscription({
    tenantId,
    event: "features_updated",
    onEvent: () => {
      startRefreshTransition(() => {
        router.refresh();
      });
    },
  });

  // Real-time instant displacement: only lock Shop if another device logs into this role on Shop
  useTenantSubscription<{ role: UserRole; workspace?: "shop" | "academy"; newSessionId: string }>({
    tenantId,
    event: "role_session_displaced",
    onEvent: (data) => {
      // HQ Admin impersonation sessions have full access without concurrency displacement
      if (roleRef.current === "admin") return;
      if (!data || !data.role || !data.newSessionId) return;
      if (data.workspace && data.workspace !== "shop") return;
      if (
        !isRoleLockedRef.current &&
        data.role === roleRef.current &&
        Boolean(currentSessionIdRef.current) &&
        data.newSessionId !== currentSessionIdRef.current
      ) {
        console.warn(
          `[Realtime] Session for role "${data.role}" displaced by a new login on another device. Instantly locking.`
        );
        if (typeof window !== "undefined") {
          sessionStorage.removeItem("galla_role_session");
        }
        setIsRoleLocked(true);
        isRoleLockedRef.current = true;
        setIsEvicted(true);
        lockRoleSessionAction().catch(console.error);
      }
    },
  });

  // Real-time shop password change: instantly log out all active sessions
  useTenantSubscription<{ message?: string }>({
    tenantId,
    event: "shop_password_changed",
    onEvent: () => {
      console.warn("[Realtime] Shop password was changed. Logging out all active sessions.");
      if (typeof window !== "undefined") {
        sessionStorage.removeItem("galla_role_session");
        try {
          const bc = new BroadcastChannel("galla_role_channel");
          bc.postMessage({ type: "PASSWORD_CHANGED" });
          bc.close();
        } catch { }
        window.location.href = "/login?password_changed=1";
      }
    },
  });

  // Real-time salon suspension: instantly log out all active non-admin sessions
  useTenantSubscription<{ reason?: string; message?: string }>({
    tenantId,
    event: "tenant_suspended",
    onEvent: () => {
      if (roleRef.current === "admin") return;
      console.warn("[Realtime] Salon account suspended. Logging out active session.");
      if (typeof window !== "undefined") {
        sessionStorage.removeItem("galla_role_session");
        try {
          const bc = new BroadcastChannel("galla_role_channel");
          bc.postMessage({ type: "TENANT_SUSPENDED" });
          bc.close();
        } catch { }
        window.location.href = "/login?suspended=1";
      }
    },
  });

  // Same-browser cross-tab listener for instant multi-tab displacement
  useEffect(() => {
    if (typeof window === "undefined" || !("BroadcastChannel" in window)) return;
    const bc = new BroadcastChannel("galla_role_channel");
    bc.onmessage = (event) => {
      // HQ Admin impersonation sessions are immune to counter cross-tab locks
      if (roleRef.current === "admin") return;
      const data = event.data;

      if (data?.type === "TENANT_SUSPENDED") {
        if (typeof window !== "undefined") {
          sessionStorage.removeItem("galla_role_session");
          window.location.href = "/login?suspended=1";
        }
        return;
      }

      if (data?.type === "PASSWORD_CHANGED") {
        if (typeof window !== "undefined") {
          sessionStorage.removeItem("galla_role_session");
          window.location.href = "/login?password_changed=1";
        }
        return;
      }

      if (data?.type === "ROLE_LOCK" || data?.type === "ROLE_LOGOUT") {
        if (typeof window !== "undefined") {
          sessionStorage.removeItem("galla_role_session");
        }
        setIsRoleLocked(true);
        isRoleLockedRef.current = true;
        return;
      }

      if (
        !isRoleLockedRef.current &&
        data?.type === "ROLE_LOGIN" &&
        (!data.workspace || data.workspace === "shop") &&
        data.role === roleRef.current &&
        Boolean(currentSessionIdRef.current) &&
        Boolean(data.newSessionId) &&
        data.newSessionId !== currentSessionIdRef.current
      ) {
        console.warn(
          `[Cross-Tab] Session for role "${data.role}" displaced by a new login in another tab. Instantly locking.`
        );
        if (typeof window !== "undefined") {
          sessionStorage.removeItem("galla_role_session");
        }
        setIsRoleLocked(true);
        isRoleLockedRef.current = true;
        setIsEvicted(true);
        lockRoleSessionAction().catch(console.error);
      }
    };
    return () => {
      bc.close();
    };
  }, []);

  const [isNewOrderOpen, setIsNewOrderOpen] = useState(false);
  const [newOrderDefaults, setNewOrderDefaults] = useState<{
    settlementMode?: "completed" | "pay_later" | "advance";
    bookingDate?: string;
  }>({});
  const [lastCreatedAdvanceOrder, setLastCreatedAdvanceOrder] = useState<DashboardOrder | null>(null);
  const [isNewExpenseOpen, setIsNewExpenseOpen] = useState(false);
  const [refundOrder, setRefundOrder] = useState<DashboardOrder | null>(null);
  const [settleOrder, setSettleOrder] = useState<DashboardOrder | null>(null);
  const [rescheduleOrder, setRescheduleOrder] = useState<DashboardOrder | null>(null);
  const [lastSettledOrder, setLastSettledOrder] = useState<DashboardOrder | null>(null);

  const isInteractiveModalOpen =
    isNewOrderOpen ||
    isNewExpenseOpen ||
    Boolean(settleOrder) ||
    Boolean(refundOrder) ||
    Boolean(rescheduleOrder);

  useEffect(() => {
    isInteractiveModalOpenRef.current = isInteractiveModalOpen;
    if (!isInteractiveModalOpen && pendingRemoteRefreshRef.current) {
      pendingRemoteRefreshRef.current = false;
      startRefreshTransition(() => {
        router.refresh();
      });
    }
  }, [isInteractiveModalOpen, router]);

  // Directly use pre-saved O(1) persisted metrics (no client-side recomputation)
  const expensesTotal = todayExpense;
  const pendingAmount = customerDues;

  const mergeProducts = useCallback((updatedProducts?: DashboardProduct[]) => {
    if (!updatedProducts || updatedProducts.length === 0) return;
    setProducts((prev) => {
      const map = new Map(prev.map((p) => [String(p.id), p]));
      for (const up of updatedProducts) {
        const existing = map.get(String(up.id));
        map.set(String(up.id), existing ? { ...existing, ...up } : up);
      }
      return Array.from(map.values());
    });
  }, []);

  const handleAddOrder = (
    order: DashboardOrder,
    customerPhone?: string,
    clearedDueOrderIds?: string[],
    updatedProducts?: DashboardProduct[]
  ) => {
    markLocalMutation();
    const enrichedOrder = customerPhone && !order.customerPhone ? { ...order, customerPhone } : order;
    const phoneDigits = customerPhone ? getPhoneDigits(customerPhone) : "";
    const clearedAmountMap = new Map((order.clearedDues || []).map((cd) => [cd.id, cd.amount]));
    const statusDeltas: Record<string, number> = {};

    if (clearedDueOrderIds && clearedDueOrderIds.length > 0) {
      for (const o of orders) {
        if (!clearedDueOrderIds.includes(o.id)) continue;
        const settledAmt = clearedAmountMap.get(o.id) ?? Math.max(0, (o.amount || 0) - (o.paid || 0));
        const nextStatus = applyClearedDueOrderUpdate(o, { settleAmount: settledAmt }).status;
        if (nextStatus !== o.status) {
          statusDeltas[o.status] = (statusDeltas[o.status] || 0) - 1;
          statusDeltas[nextStatus] = (statusDeltas[nextStatus] || 0) + 1;
        }
      }
    }

    setOrders((prev) => {
      const updated = prev.map((o) => {
        let mod = o;
        if (clearedDueOrderIds && clearedDueOrderIds.includes(o.id)) {
          const settledAmt = clearedAmountMap.get(o.id) ?? Math.max(0, (o.amount || 0) - (o.paid || 0));
          mod = applyClearedDueOrderUpdate(mod, { settleAmount: settledAmt });
        }
        if (
          phoneDigits &&
          mod.customerPhone &&
          getPhoneDigits(mod.customerPhone) === phoneDigits &&
          order.customer &&
          order.customer !== "Walk-in Guest"
        ) {
          mod = {
            ...mod,
            customer: order.customer,
          };
        }
        return mod;
      });
      return [enrichedOrder, ...updated];
    });

    const todayCollected =
      typeof order.todayPaid === "number"
        ? order.todayPaid
        : order.isToday
          ? (order.paid || 0)
          : 0;
    if (todayCollected > 0) {
      setTodayIncome((prev) => prev + todayCollected);
    }
    if (order.status === "advance_paid") {
      if (order.isToday) {
        setTodayAdvance((prev) => prev + (order.advanceAmount ?? order.paid));
      }
      setLastCreatedAdvanceOrder(enrichedOrder);
    }
    const orderDue = Math.max(0, order.amount - order.paid);
    const clearedDuesTotal = (order.clearedDues || []).reduce(
      (s, cd) => s + (cd.amount || 0),
      0,
    );
    const addDueDelta = orderDue - clearedDuesTotal;
    if (addDueDelta !== 0) {
      setCustomerDues((prev) => Math.max(0, prev + addDueDelta));
    }

    setTotalOrdersCount((prev) => prev + 1);
    setOrderStatusCounts((prev) => {
      const counts = { ...(prev || {}) };
      counts.all = (counts.all || 0) + 1;
      counts[order.status] = (counts[order.status] || 0) + 1;
      for (const [k, d] of Object.entries(statusDeltas)) {
        counts[k] = Math.max(0, (counts[k] || 0) + d);
      }
      return counts;
    });

    mergeProducts(updatedProducts);

    if (order.customer && order.customer !== "Walk-in Guest") {
      const formatted = customerPhone ? formatPhoneNumber(customerPhone) : "";
      setCustomers((prev) => {
        const idx = prev.findIndex((c) => {
          if (phoneDigits && c.phone) {
            return getPhoneDigits(c.phone) === phoneDigits;
          }
          return c.name.toLowerCase() === order.customer.toLowerCase();
        });
        if (idx >= 0) {
          const updated = [...prev];
          updated[idx] = {
            ...updated[idx],
            name: order.customer,
            phone: formatted || updated[idx].phone,
            visits: (updated[idx].visits || 0) + 1,
            lastVisit: "Today",
          };
          return updated;
        } else {
          return [
            {
              id: `cust-${Date.now()}`,
              name: order.customer,
              phone: formatted,
              visits: 1,
              lastVisit: "Today",
            },
            ...prev,
          ];
        }
      });
    }
  };

  const handleAddExpense = (expense: DashboardExpense) => {
    markLocalMutation();
    setExpenses((prev) => [expense, ...prev]);
    setTotalExpensesCount((prev) => prev + 1);
    setExpensesTotalAmount((prev) => prev + (expense.amount || 0));
    setTodayExpense((prev) => prev + (expense.amount || 0));
    setExpenseCategoryCounts((prev) => {
      const counts = { ...(prev || {}) };
      counts.all = (counts.all || 0) + 1;
      const cat = expense.category || "Day-to-day";
      counts[cat] = (counts[cat] || 0) + 1;
      return counts;
    });
  };

  const handleRefundSuccess = (
    updatedOrder: DashboardOrder,
    newExpense?: DashboardExpense,
    updatedProducts?: DashboardProduct[],
    linkedOrders?: DashboardOrder[]
  ) => {
    markLocalMutation();
    const prevOrder = orders.find((o) => o.id === updatedOrder.id);
    if (prevOrder) {
      const prevTodayPaid = prevOrder.todayPaid ?? (prevOrder.isToday ? prevOrder.paid : 0);
      const nextTodayPaid = updatedOrder.todayPaid ?? 0;
      const incomeDelta = prevTodayPaid - nextTodayPaid;
      if (incomeDelta !== 0) {
        setTodayIncome((prev) => Math.max(0, prev - incomeDelta));
      }
      const clearedPending = getOrderPendingDue(prevOrder);
      if (clearedPending > 0) {
        setCustomerDues((prev) => Math.max(0, prev - clearedPending));
      }
    }

    const linkedIds = new Set(
      (linkedOrders || []).flatMap((lo) => [lo.id, formatDisplayNumber(lo.id)].filter(Boolean))
    );
    const linkedMap = new Map<string, DashboardOrder>();
    for (const lo of (linkedOrders || [])) {
      if (lo.id) {
        linkedMap.set(lo.id, lo);
        const disp = formatDisplayNumber(lo.id);
        if (disp) linkedMap.set(disp, lo);
      }
    }

    setOrders((prev) =>
      prev.map((o) => {
        if (o.id === updatedOrder.id) {
          return { ...o, ...updatedOrder };
        }
        if (linkedIds.has(o.id) || linkedIds.has(formatDisplayNumber(o.id))) {
          const match = linkedMap.get(o.id) || linkedMap.get(formatDisplayNumber(o.id));
          return match ? { ...o, ...match } : o;
        }
        return o;
      })
    );
    setOrderStatusCounts((prev) => {
      if (!prev) return prev;
      const next = { ...prev };
      if (prevOrder?.status && next[prevOrder.status] !== undefined) {
        next[prevOrder.status] = Math.max(0, (next[prevOrder.status] || 0) - 1);
      }
      next.cancelled_refunded = (next.cancelled_refunded || 0) + 1 + (linkedOrders?.length || 0);
      next.replacement = Math.max(0, (next.replacement || 0) - (linkedOrders?.length || 0));
      return next;
    });
    if (updatedProducts && updatedProducts.length > 0) {
      setProducts((prev) => {
        const prodMap = new Map(prev.map((p) => [String(p.id), p]));
        for (const up of updatedProducts) {
          prodMap.set(String(up.id), up);
        }
        return Array.from(prodMap.values());
      });
    }
    if (newExpense) {
      const shouldShowInList = role !== "staff" || Boolean(newExpense.isToday);
      if (shouldShowInList) {
        setExpenses((prev) => [newExpense, ...prev]);
        setTotalExpensesCount((prev) => prev + 1);
        setExpensesTotalAmount((prev) => prev + (newExpense.amount || 0));
        setExpenseCategoryCounts((prev) => {
          const counts = { ...(prev || {}) };
          counts.all = (counts.all || 0) + 1;
          const cat = newExpense.category || "Refund";
          counts[cat] = (counts[cat] || 0) + 1;
          return counts;
        });
      }
      // Same-day refunds reduce purchase-day income directly instead of double-counting into Today's Expense.
      if (newExpense.isToday && !newExpense.isSameDay) {
        setTodayExpense((prev) => prev + (newExpense.amount || 0));
      }
    }
  };

  const handleRescheduleOrder = (updatedOrder: DashboardOrder) => {
    markLocalMutation();
    setOrders((prev) =>
      prev.map((o) => (o.id === updatedOrder.id ? updatedOrder : o))
    );
    setRescheduleOrder(null);
  };

  const handleDeleteOrder = useCallback(
    (
      deletedId: string,
      updatedProducts?: DashboardProduct[],
      revertedClearedOrderIds?: string[],
      deletedExpenseIds?: string[],
    ) => {
      markLocalMutation();
      const targetOrder = orders.find((o) => o.id === deletedId);
      const clearedByDeleted = new Map(
        (targetOrder?.clearedDues || []).map((cd) => [cd.id, cd.amount]),
      );
      const revertedSet = new Set(revertedClearedOrderIds || []);
      const statusDeltas: Record<string, number> = {};
      for (const o of orders) {
        if (!revertedSet.has(o.id)) continue;
        const nextStatus = applyClearedDueOrderUpdate(o, { revertAmount: clearedByDeleted.get(o.id) || 0 }).status;
        if (nextStatus !== o.status) {
          statusDeltas[o.status] = (statusDeltas[o.status] || 0) - 1;
          statusDeltas[nextStatus] = (statusDeltas[nextStatus] || 0) + 1;
        }
      }

      setOrders((prev) =>
        prev
          .filter((o) => o.id !== deletedId)
          .map((o) =>
            revertedSet.has(o.id)
              ? applyClearedDueOrderUpdate(o, { revertAmount: clearedByDeleted.get(o.id) || 0 })
              : o,
          ),
      );
      setTotalOrdersCount((prev) => Math.max(0, prev - 1));

      if (targetOrder) {
        if (targetOrder.isToday && (targetOrder.todayPaid ?? targetOrder.paid) > 0) {
          setTodayIncome((prev) =>
            Math.max(0, prev - (targetOrder.todayPaid ?? targetOrder.paid ?? 0)),
          );
        }
        if (targetOrder.isToday && targetOrder.status === "advance_paid") {
          setTodayAdvance((prev) =>
            Math.max(0, prev - (targetOrder.advanceAmount ?? targetOrder.paid ?? 0)),
          );
        }
        const ownDue = Math.max(0, (targetOrder.amount || 0) - (targetOrder.paid || 0));
        const restoredDue = (revertedClearedOrderIds || []).reduce(
          (s, id) => s + (clearedByDeleted.get(id) || 0),
          0,
        );
        if (ownDue !== 0 || restoredDue !== 0) {
          setCustomerDues((prev) => Math.max(0, prev - ownDue + restoredDue));
        }

        setOrderStatusCounts((prev) => {
          if (!prev) return prev;
          const next = { ...prev };
          next.all = Math.max(0, (next.all || 0) - 1);
          if (targetOrder.status && next[targetOrder.status] !== undefined) {
            next[targetOrder.status] = Math.max(0, (next[targetOrder.status] || 0) - 1);
          }
          for (const [k, d] of Object.entries(statusDeltas)) {
            next[k] = Math.max(0, (next[k] || 0) + d);
          }
          return next;
        });
      }

      if (deletedExpenseIds && deletedExpenseIds.length > 0) {
        const delSet = new Set(deletedExpenseIds.map(String));
        const removed = expenses.filter((e) => delSet.has(String(e.id)));
        setExpenses((prev) => prev.filter((e) => !delSet.has(String(e.id))));
        if (removed.length > 0) {
          const todayStr = new Date().toDateString();
          const removedTotal = removed.reduce((s, e) => s + (e.amount || 0), 0);
          const removedToday = removed.reduce(
            (s, e) =>
              s +
              (!e.isSameDay &&
              (e.isToday ||
                (e.createdAt ? new Date(e.createdAt).toDateString() === todayStr : false))
                ? e.amount || 0
                : 0),
            0,
          );
          setTotalExpensesCount((prev) => Math.max(0, prev - removed.length));
          setExpensesTotalAmount((prev) => Math.max(0, prev - removedTotal));
          if (removedToday > 0) {
            setTodayExpense((prev) => Math.max(0, prev - removedToday));
          }
          setExpenseCategoryCounts((prev) => {
            if (!prev) return prev;
            const next = { ...prev };
            next.all = Math.max(0, (next.all || 0) - removed.length);
            for (const e of removed) {
              const cat = e.category || "Day-to-day";
              if (next[cat] !== undefined) {
                next[cat] = Math.max(0, (next[cat] || 0) - 1);
              }
            }
            return next;
          });
        }
      }

      mergeProducts(updatedProducts);
    },
    [orders, expenses],
  );

  const handleEditOrder = useCallback(
    (
      updatedOrder: DashboardOrder,
      clearedDueOrderIds?: string[],
      revertedClearedOrderIds?: string[],
      updatedProducts?: DashboardProduct[],
    ) => {
      markLocalMutation();
      const oldOrder = orders.find((o) => o.id === updatedOrder.id);
      const oldClearedMap = new Map(
        (oldOrder?.clearedDues || []).map((cd) => [cd.id, cd.amount]),
      );
      const newClearedMap = new Map(
        (updatedOrder.clearedDues || []).map((cd) => [cd.id, cd.amount]),
      );
      const clearedSet = new Set(clearedDueOrderIds || []);
      const revertedSet = new Set(revertedClearedOrderIds || []);

      const statusDeltas: Record<string, number> = {};
      if (oldOrder && oldOrder.status !== updatedOrder.status) {
        statusDeltas[oldOrder.status] = (statusDeltas[oldOrder.status] || 0) - 1;
        statusDeltas[updatedOrder.status] = (statusDeltas[updatedOrder.status] || 0) + 1;
      }

      const transformOrder = (o: DashboardOrder) => {
        if (o.id === updatedOrder.id) return updatedOrder;
        if (clearedSet.has(o.id)) {
          // Only add net delta if o wasn't already holding oldClearedAmt in client state
          const settledAmt =
            (newClearedMap.get(o.id) ?? Math.max(0, (o.amount || 0) - (o.paid || 0))) -
            (oldClearedMap.get(o.id) || 0);
          return settledAmt > 0 ? applyClearedDueOrderUpdate(o, { settleAmount: settledAmt }) : o;
        }
        if (revertedSet.has(o.id)) {
          return applyClearedDueOrderUpdate(o, { revertAmount: oldClearedMap.get(o.id) || 0 });
        }
        return o;
      };

      for (const o of orders) {
        if (o.id === updatedOrder.id) continue;
        const nextStatus = transformOrder(o).status;
        if (nextStatus !== o.status) {
          statusDeltas[o.status] = (statusDeltas[o.status] || 0) - 1;
          statusDeltas[nextStatus] = (statusDeltas[nextStatus] || 0) + 1;
        }
      }

      setOrders((prev) => prev.map(transformOrder));

      if (oldOrder) {
        const oldTodayPaid = oldOrder.isToday ? (oldOrder.todayPaid ?? oldOrder.paid ?? 0) : 0;
        const newTodayPaid = updatedOrder.isToday ? (updatedOrder.todayPaid ?? updatedOrder.paid ?? 0) : 0;
        if (newTodayPaid !== oldTodayPaid) {
          setTodayIncome((prev) => Math.max(0, prev + (newTodayPaid - oldTodayPaid)));
        }

        const oldTodayAdv =
          oldOrder.isToday && oldOrder.status === "advance_paid"
            ? (oldOrder.advanceAmount ?? oldOrder.paid ?? 0)
            : 0;
        const newTodayAdv =
          updatedOrder.isToday && updatedOrder.status === "advance_paid"
            ? (updatedOrder.advanceAmount ?? updatedOrder.paid ?? 0)
            : 0;
        if (newTodayAdv !== oldTodayAdv) {
          setTodayAdvance((prev) => Math.max(0, prev + (newTodayAdv - oldTodayAdv)));
        }

        const oldDue = Math.max(0, (oldOrder.amount || 0) - (oldOrder.paid || 0));
        const newDue = Math.max(0, (updatedOrder.amount || 0) - (updatedOrder.paid || 0));
        const newlyClearedDues = (updatedOrder.clearedDues || []).reduce(
          (s, cd) => s + (cd.amount || 0),
          0,
        );
        const oldAlreadyCleared = (oldOrder.clearedDues || []).reduce(
          (s, cd) => s + (cd.amount || 0),
          0,
        );
        // clearedDues changes cancel symmetrically on cleared orders, so net change across shop dues excludes separate restoredOldDues addition
        const dueDelta =
          newDue - oldDue - (newlyClearedDues - oldAlreadyCleared);
        if (dueDelta !== 0) {
          setCustomerDues((prev) => Math.max(0, prev + dueDelta));
        }
      }

      setOrderStatusCounts((prev) => {
        if (!prev) return prev;
        const counts = { ...prev };
        for (const [k, d] of Object.entries(statusDeltas)) {
          if (d !== 0) counts[k] = Math.max(0, (counts[k] || 0) + d);
        }
        return counts;
      });

      mergeProducts(updatedProducts);
    },
    [orders],
  );

  const handleSettleSuccess = (updatedOrder: DashboardOrder) => {
    markLocalMutation();
    const oldOrder = orders.find((o) => o.id === updatedOrder.id);
    setLastSettledOrder(updatedOrder);
    setOrders((prev) =>
      prev.map((o) => (o.id === updatedOrder.id ? { ...o, ...updatedOrder } : o))
    );

    if (oldOrder) {
      const oldTodayPaid = oldOrder.isToday ? (oldOrder.todayPaid ?? oldOrder.paid ?? 0) : 0;
      const newTodayPaid = updatedOrder.isToday ? (updatedOrder.todayPaid ?? updatedOrder.paid ?? 0) : 0;
      if (newTodayPaid !== oldTodayPaid) {
        setTodayIncome((prev) => Math.max(0, prev + (newTodayPaid - oldTodayPaid)));
      }

      const oldTodayAdv =
        oldOrder.isToday && oldOrder.status === "advance_paid"
          ? (oldOrder.advanceAmount ?? oldOrder.paid ?? 0)
          : 0;
      const newTodayAdv =
        updatedOrder.isToday && updatedOrder.status === "advance_paid"
          ? (updatedOrder.advanceAmount ?? updatedOrder.paid ?? 0)
          : 0;
      if (newTodayAdv !== oldTodayAdv) {
        setTodayAdvance((prev) => Math.max(0, prev + (newTodayAdv - oldTodayAdv)));
      }

      const oldDue = getOrderPendingDue(oldOrder);
      const newDue = getOrderPendingDue(updatedOrder);
      const dueDelta = newDue - oldDue;
      if (dueDelta !== 0) {
        setCustomerDues((prev) => Math.max(0, prev + dueDelta));
      }

      const collectedDelta = (updatedOrder.paid || 0) - (oldOrder.paid || 0);
      if (collectedDelta !== 0 || dueDelta !== 0) {
        const targetPhoneDigits = updatedOrder.customerPhone
          ? getPhoneDigits(updatedOrder.customerPhone)
          : oldOrder.customerPhone
            ? getPhoneDigits(oldOrder.customerPhone)
            : "";
        setCustomers((prev) =>
          prev.map((c) => {
            const cDigits = c.phone ? getPhoneDigits(c.phone) : "";
            const isMatch = targetPhoneDigits
              ? cDigits === targetPhoneDigits
              : c.name.toLowerCase() === updatedOrder.customer.toLowerCase();
            if (!isMatch) return c;
            return {
              ...c,
              totalSpent: Math.max(0, (c.totalSpent || 0) + collectedDelta),
              outstandingDue: Math.max(0, (c.outstandingDue || 0) + dueDelta),
            };
          }),
        );
      }
    }

    setOrderStatusCounts((prev) => {
      if (!prev || !oldOrder || oldOrder.status === updatedOrder.status) return prev;
      const mapCountKey = (s?: string) => {
        if (!s) return "";
        if (s === "paid_full") return "completed";
        if (s === "replacement_pending" || s === "replacement_completed") return "replacement";
        return s;
      };
      const oldKey = mapCountKey(oldOrder.status);
      const newKey = mapCountKey(updatedOrder.status);
      if (!oldKey || !newKey || oldKey === newKey) return prev;
      return {
        ...prev,
        ...(prev[oldKey] !== undefined ? { [oldKey]: Math.max(0, prev[oldKey] - 1) } : {}),
        ...(prev[newKey] !== undefined ? { [newKey]: (prev[newKey] || 0) + 1 } : {}),
      };
    });
  };

  const handleStockInSuccess = (
    updatedBatch: DashboardProduct[],
    newPO?: DashboardPurchaseOrder,
    newExpense?: DashboardExpense,
    updatedSupplier?: DashboardSupplier
  ) => {
    markLocalMutation();
    setProducts((prev) => {
      const map = new Map(updatedBatch.map((p) => [p.id, p]));
      const updatedExisting = prev.map((p) => (map.has(p.id) ? map.get(p.id)! : p));
      const existingIds = new Set(prev.map((p) => p.id));
      const newlyAdded = updatedBatch.filter((p) => !existingIds.has(p.id));
      return newlyAdded.length > 0
        ? [...newlyAdded, ...updatedExisting]
        : updatedExisting;
    });
    if (newPO) {
      setPurchaseOrders((prev) =>
        prev.some((po) => po.id === newPO.id)
          ? prev.map((po) => (po.id === newPO.id ? newPO : po))
          : [newPO, ...prev]
      );
    }
    if (newExpense) {
      setExpenses((prev) => [newExpense, ...prev]);
      setTotalExpensesCount((prev) => prev + 1);
      setExpensesTotalAmount((prev) => prev + (newExpense.amount || 0));
      setTodayExpense((prev) => prev + (newExpense.amount || 0));
      setExpenseCategoryCounts((prev) => {
        const counts = { ...(prev || {}) };
        counts.all = (counts.all || 0) + 1;
        const cat = newExpense.category || "Inventory purchase";
        counts[cat] = (counts[cat] || 0) + 1;
        return counts;
      });
    }
    if (updatedSupplier) {
      setSuppliers((prev) =>
        prev.some((s) => s.id === updatedSupplier.id)
          ? prev.map((s) => (s.id === updatedSupplier.id ? updatedSupplier : s))
          : [updatedSupplier, ...prev]
      );
      const supplierPhoneDigits = updatedSupplier.phone ? getPhoneDigits(updatedSupplier.phone) : "";
      setPurchaseOrders((prev) =>
        prev.map((po) => {
          const matchId = po.supplierId === updatedSupplier.id;
          const matchPhone = Boolean(
            supplierPhoneDigits && po.supplierPhone && getPhoneDigits(po.supplierPhone) === supplierPhoneDigits
          );
          if (matchId || matchPhone) {
            return {
              ...po,
              supplierName: updatedSupplier.name,
              supplierCompany: updatedSupplier.companyName || po.supplierCompany,
            };
          }
          return po;
        })
      );
    }
  };

  const handlePurchaseOrderPaymentRecorded = (
    updatedPO: DashboardPurchaseOrder,
    updatedSupplier?: DashboardSupplier,
    newExpense?: DashboardExpense,
    updatedProducts?: DashboardProduct[]
  ) => {
    setPurchaseOrders((prev) =>
      prev.map((po) => (po.id === updatedPO.id ? updatedPO : po))
    );
    if (updatedProducts && updatedProducts.length > 0) {
      setProducts((prev) => {
        const prodMap = new Map(prev.map((p) => [String(p.id), p]));
        for (const up of updatedProducts) {
          prodMap.set(String(up.id), up);
        }
        return Array.from(prodMap.values());
      });
    }
    if (updatedSupplier) {
      setSuppliers((prev) =>
        prev.map((s) => (s.id === updatedSupplier.id ? updatedSupplier : s))
      );
    }
    if (newExpense) {
      setExpenses((prev) => [newExpense, ...prev]);
      setTotalExpensesCount((prev) => prev + 1);
      setExpensesTotalAmount((prev) => prev + (newExpense.amount || 0));
      setTodayExpense((prev) => prev + (newExpense.amount || 0));
      setExpenseCategoryCounts((prev) => {
        const counts = { ...(prev || {}) };
        counts.all = (counts.all || 0) + 1;
        const cat = newExpense.category || "Inventory purchase";
        counts[cat] = (counts[cat] || 0) + 1;
        return counts;
      });
    }
  };

  const handlePurchaseOrderDelivered = (
    updatedPO: DashboardPurchaseOrder,
    updatedProducts?: DashboardProduct[]
  ) => {
    markLocalMutation();
    setPurchaseOrders((prev) =>
      prev.map((po) => (po.id === updatedPO.id ? updatedPO : po))
    );
    if (updatedProducts && updatedProducts.length > 0) {
      setProducts((prev) => {
        const prodMap = new Map(prev.map((p) => [String(p.id), p]));
        for (const up of updatedProducts) {
          prodMap.set(String(up.id), up);
        }
        return Array.from(prodMap.values());
      });
    }
  };

  const handleReschedulePurchaseOrder = (updatedPO: DashboardPurchaseOrder) => {
    markLocalMutation();
    setPurchaseOrders((prev) =>
      prev.map((po) => (po.id === updatedPO.id ? updatedPO : po))
    );
  };

  const handleAddProduct = (newProduct: DashboardProduct) => {
    markLocalMutation();
    setProducts((prev) => [newProduct, ...prev]);
  };

  const handleUpdateProduct = (
    updatedProduct: DashboardProduct,
    updatedSupplier?: DashboardSupplier,
    refundAmount?: number,
    updatedPO?: DashboardPurchaseOrder
  ) => {
    markLocalMutation();
    setProducts((prev) =>
      prev.map((p) => (String(p.id) === String(updatedProduct.id) ? { ...p, ...updatedProduct } : p))
    );
    if (updatedSupplier) {
      setSuppliers((prev) =>
        prev.map((s) => (s.id === updatedSupplier.id ? updatedSupplier : s))
      );
    }
    if (updatedPO) {
      setPurchaseOrders((prev) =>
        prev.map((po) => (po.id === updatedPO.id ? updatedPO : po))
      );
    }
    if (refundAmount && refundAmount > 0) {
      setTodayIncome((prev) => prev + refundAmount);
    }
  };

  const handleDeleteProduct = (productId: string | number) => {
    markLocalMutation();
    setProducts((prev) => prev.filter((p) => String(p.id) !== String(productId)));
  };

  const handleCompleteOrder = async (orderId: string) => {
    markLocalMutation();
    try {
      const res = await completeOrderAction({ orderId });
      if (res.success && res.order) {
        handleSettleSuccess(res.order);
      }
    } catch (err) {
      console.error("Failed to complete order:", err);
    }
  };

  const handleAddService = (newService: DashboardService) => {
    markLocalMutation();
    setServices((prev) => [newService, ...prev]);
  };

  const handleUpdateService = (updatedService: DashboardService) => {
    markLocalMutation();
    setServices((prev) =>
      prev.map((s) => (s.id === updatedService.id ? updatedService : s))
    );
  };

  const handleDeleteService = (serviceId: string) => {
    markLocalMutation();
    setServices((prev) => prev.filter((s) => s.id !== serviceId));
  };

  const handleAddPackage = (newPkg: DashboardPackage) => {
    markLocalMutation();
    setPackages((prev) => [newPkg, ...prev]);
  };

  const handleUpdatePackage = (updatedPkg: DashboardPackage) => {
    markLocalMutation();
    setPackages((prev) =>
      prev.map((p) => (p.id === updatedPkg.id ? updatedPkg : p))
    );
  };

  const handleDeletePackage = (packageId: string) => {
    markLocalMutation();
    setPackages((prev) => prev.filter((p) => p.id !== packageId));
  };

  const handleAddSupplier = (newSupplier: DashboardSupplier) => {
    markLocalMutation();
    const newDigits = newSupplier.phone ? getPhoneDigits(newSupplier.phone) : "";
    setSuppliers((prev) => {
      const existingIdx = prev.findIndex((s) => {
        if (s.id === newSupplier.id) return true;
        if (newDigits && s.phone) {
          return getPhoneDigits(s.phone) === newDigits;
        }
        return false;
      });
      if (existingIdx >= 0) {
        const updated = [...prev];
        updated[existingIdx] = newSupplier;
        return updated;
      }
      return [newSupplier, ...prev];
    });
    setPurchaseOrders((prev) =>
      prev.map((po) => {
        const matchId = po.supplierId === newSupplier.id;
        const matchPhone = Boolean(
          newDigits && po.supplierPhone && getPhoneDigits(po.supplierPhone) === newDigits
        );
        if (matchId || matchPhone) {
          return {
            ...po,
            supplierName: newSupplier.name,
            supplierCompany: newSupplier.companyName || po.supplierCompany,
          };
        }
        return po;
      })
    );
  };

  const handleUpdateSupplier = (updatedSupplier: DashboardSupplier) => {
    markLocalMutation();
    setSuppliers((prev) =>
      prev.map((s) => (s.id === updatedSupplier.id ? updatedSupplier : s))
    );
    const supplierPhoneDigits = updatedSupplier.phone ? getPhoneDigits(updatedSupplier.phone) : "";
    setPurchaseOrders((prev) =>
      prev.map((po) => {
        const matchId = po.supplierId === updatedSupplier.id;
        const matchPhone = Boolean(
          supplierPhoneDigits && po.supplierPhone && getPhoneDigits(po.supplierPhone) === supplierPhoneDigits
        );
        if (matchId || matchPhone) {
          return {
            ...po,
            supplierName: updatedSupplier.name,
            supplierCompany: updatedSupplier.companyName || po.supplierCompany,
          };
        }
        return po;
      })
    );
  };

  const handleAddCustomer = (newCustomer: DashboardCustomer) => {
    markLocalMutation();
    setCustomers((prev) => {
      if (prev.some((c) => c.id === newCustomer.id || c.phone === newCustomer.phone)) {
        return prev;
      }
      return [newCustomer, ...prev];
    });
  };

  const handleUpdateCustomer = (updatedCustomer: DashboardCustomer) => {
    markLocalMutation();
    setCustomers((prev) =>
      prev.map((c) =>
        c.id === updatedCustomer.id || c.phone === updatedCustomer.phone
          ? { ...c, ...updatedCustomer }
          : c
      )
    );
  };

  // Calculate expiry warning state (10 calendar days or fewer)
  const expiryBannerData = React.useMemo(() => {
    if (!planExpiresAt) return null;
    const expiresAtMs = new Date(planExpiresAt).getTime();
    if (Number.isNaN(expiresAtMs) || expiresAtMs <= Date.now()) return null;

    const daysLeft = getCalendarDaysRemaining(planExpiresAt);
    if (daysLeft !== null && daysLeft >= 0 && daysLeft <= 10) {
      return {
        type: "near_expiry" as const,
        daysLeft,
      };
    }

    return null;
  }, [planExpiresAt]);

  const salonMetaValue = React.useMemo(
    () => ({
      salonName: salonProfile.name || salonName,
      googleReviewUrl: salonProfile.googleReviewUrl || "",
      digitalBillsReviewsEnabled: Boolean(digitalBillsReviewsEnabled),
    }),
    [
      salonProfile.name,
      salonName,
      salonProfile.googleReviewUrl,
      digitalBillsReviewsEnabled,
    ],
  );

  return (
    <SalonMetaProvider value={salonMetaValue}>
    <div className="flex w-full min-h-screen bg-galla-paper text-galla-ink">
      {/* Sidebar Navigation */}
      <Sidebar
        activeTab={activeTab}
        onSelectTab={handleSelectTab}
        role={role}
        salonName={salonProfile.name || salonName}
        profileImageUrl={salonProfile.profileImageUrl}
        onLockCounter={handleLockCounter}
        onOpenChangePins={() => setIsChangePinOpen(true)}
        isOpenMobile={isMobileNavOpen}
        onCloseMobile={() => setIsMobileNavOpen(false)}
        hasAcademyAccess={Boolean(enabledModules.academy)}
      />

      {/* Main Tab Canvas (Full screen on mobile, table scrollable on overview, full scroll on other tabs) */}
      <main
        ref={mainContainerRef}
        data-bg-scroll="true"
        className={`flex-1 min-w-0 min-h-screen lg:h-screen px-3 sm:px-6 lg:px-12 pt-3 sm:pt-5 lg:pt-6 pb-24 lg:pb-6 ${activeTab === "overview"
            ? "overflow-y-auto lg:overflow-hidden flex flex-col"
            : "overflow-y-auto"
          }`}
      >
        {/* Mobile & Tablet Header Bar (burger button to toggle left panel, shop name, active tab & role) */}
        <div className="lg:hidden flex items-center justify-between bg-galla-surface border border-galla-line rounded-[8px] px-3.5 py-2.5 mb-3 shadow-2xs">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setIsMobileMoreOpen(true)}
              aria-label="Toggle navigation menu"
              className="p-1.5 -ml-1 text-galla-ink hover:text-galla-teal hover:bg-galla-paper rounded-[6px] transition-colors cursor-pointer shrink-0"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-[14.5px] font-bold text-galla-ink tracking-tight truncate">
                {salonProfile.name || salonName}
              </span>
              <span className="text-[11px] font-medium text-galla-ink-soft bg-galla-paper border border-galla-line px-1.5 py-0.5 rounded-[4px] capitalize shrink-0">
                {activeTab}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span
              className={`text-[10.5px] font-semibold px-2 py-0.5 rounded-[4px] ${role === "admin"
                  ? "bg-purple-100 text-purple-800 border border-purple-300 font-bold"
                  : role === "owner"
                    ? "bg-galla-teal-soft text-galla-teal border border-galla-teal/20"
                    : "bg-galla-brass-soft text-galla-brass border border-galla-brass/20"
                }`}
            >
              {role === "admin" ? "Admin" : role === "owner" ? "Owner" : "Staff"}
            </span>
          </div>
        </div>
        {/* FourierTech Support / Impersonation Top Banner */}
        {role === "admin" && (
          <div className="mb-4 bg-gradient-to-r from-purple-950 via-indigo-950 to-purple-950 text-white px-4 py-2.5 rounded-[8px] text-[13px] flex flex-wrap items-center justify-between gap-2 shadow-sm border border-purple-800/80 shrink-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="bg-purple-500/30 text-purple-200 border border-purple-400/40 px-2 py-0.5 rounded text-[11px] font-bold tracking-wider uppercase">
                FourierTech Support Session
              </span>
              <span className="text-purple-100">
                Viewing <strong>{salonProfile.name || salonName}</strong> in support mode.
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                const h = window.location.host;
                window.location.href = h.startsWith("hq.")
                  ? "/salons"
                  : `${window.location.protocol}//hq.${h}/salons`;
              }}
              className="text-[12px] bg-white/10 hover:bg-white/20 text-white font-medium px-3 py-1 rounded-[5px] transition-colors border border-white/20 shrink-0 cursor-pointer"
            >
              Return to HQ
            </button>
          </div>
        )}


        {/* Upcoming Queued Plan OR Near Expiry Warning Banner (<= 10 days) */}
        {pendingPlan ? (
          <div className="mb-4 bg-galla-teal-soft/60 border border-galla-teal/25 text-galla-ink px-4 py-2.5 rounded-[8px] flex items-center justify-between shadow-2xs shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <Clock className="h-4 w-4 text-galla-teal shrink-0" />
              <span className="text-[13px]">
                <strong>Upcoming Plan Scheduled:</strong> Your <strong>{pendingPlan.planName}</strong> will activate automatically on{" "}
                <strong>
                  {new Date(pendingPlan.startsAt).toLocaleDateString("en-IN", {
                    day: "2-digit",
                    month: "short",
                    year: "numeric",
                  })}
                </strong>{" "}
                once your current {planType === "trial" ? "trial" : "plan"} completes.
              </span>
            </div>
          </div>
        ) : (
          expiryBannerData?.type === "near_expiry" && (
            <div className="mb-4 bg-amber-50 border border-amber-200 text-amber-900 px-4 py-2.5 rounded-[8px] flex items-center justify-between shadow-2xs shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <Clock className="h-4 w-4 text-amber-700 shrink-0" />
                <span className="text-[13px]">
                  <strong>Plan Notice:</strong> Your {planType === "trial" ? "free trial" : "subscription plan"}{" "}
                  {expiryBannerData.daysLeft === 0 ? (
                    <>expires <strong>today</strong></>
                  ) : (
                    <>expires in <strong>{expiryBannerData.daysLeft} {expiryBannerData.daysLeft === 1 ? "day" : "days"}</strong></>
                  )}
                  . Please coordinate renewal to avoid counter service interruption.
                </span>
              </div>
            </div>
          )
        )}

        <div
          className={`w-full max-w-7xl mx-auto ${activeTab === "overview" ? "h-full flex flex-col min-h-0" : "space-y-6"
            }`}
        >
          {!isRoleLocked && isRoleSessionChecked && (
            <>
              {activeTab === "overview" && (
            <OverviewTab
              orders={orders}
              products={products}
              services={services}
              packages={packages}
              customers={customers}
              suppliers={suppliers}
              purchaseOrders={purchaseOrders}
              expensesTotal={expensesTotal}
              todayIncome={todayIncome}
              advancePayment={todayAdvance}
              pendingAmount={customerDues}
              salonName={salonProfile.name || salonName}
              customerReplacements={customerReplacements}
              onOpenNewOrder={() => {
                setNewOrderDefaults({});
                setIsNewOrderOpen(true);
              }}
              onOpenNewExpense={() => setIsNewExpenseOpen(true)}
              onNavigateToAdvanceOrders={handleNavigateToAdvanceOrders}
              onNavigateToDueOrders={handleNavigateToDueOrders}
              onNavigateToStockDeliveries={handleNavigateToStockDeliveries}
              onCompleteOrder={handleCompleteOrder}
              onOpenRefund={(order) => setRefundOrder(order)}
              onOpenSettle={(order) => setSettleOrder(order)}
              onRescheduleOrder={handleRescheduleOrder}
              onNavigateToInventory={() => handleSelectTab("inventory")}
              onNavigateToReplacementOrders={handleNavigateToReplacementOrders}
              onUpdateReplacement={(updated) => {
                setCustomerReplacements((prev) =>
                  prev.map((c) => (c.id === updated.id ? updated : c))
                );
              }}
              onRemoveReplacement={(id) => {
                setCustomerReplacements((prev) => prev.filter((c) => c.id !== id));
              }}
              onDeleteOrder={handleDeleteOrder}
              onEditOrder={handleEditOrder}
            />
          )}

          {activeTab === "orders" && (
            <OrdersTab
              key={`orders-${ordersNavKey}`}
              orders={orders}
              services={services}
              packages={packages}
              customers={customers}
              products={products}
              initialTotalCount={totalOrdersCount}
              initialStatusCounts={orderStatusCounts}
              initialFilter={ordersFilter}
              salonName={salonProfile.name}
              onOpenNewOrder={() => {
                setNewOrderDefaults({});
                setIsNewOrderOpen(true);
              }}
              onCompleteOrder={handleCompleteOrder}
              onOpenRefund={(order) => setRefundOrder(order)}
              onRescheduleOrder={handleRescheduleOrder}
              onOpenSettle={(order) => setSettleOrder(order)}
              onDeleteOrder={handleDeleteOrder}
              onEditOrder={handleEditOrder}
              isRefreshing={isRefreshing}
            />
          )}

          {activeTab === "services" && (
            <ServicesTab
              services={services}
              packages={packages}
              products={products}
              isReadOnly={role !== "owner" && role !== "admin"}
              onAddService={handleAddService}
              onUpdateService={handleUpdateService}
              onDeleteService={handleDeleteService}
              onAddPackage={handleAddPackage}
              onUpdatePackage={handleUpdatePackage}
              onDeletePackage={handleDeletePackage}
            />
          )}

          {activeTab === "inventory" && (
            <InventoryTab
              products={products}
              suppliers={suppliers}
              purchaseOrders={purchaseOrders}
              salonGstin={salonProfile?.gstin}
              salonStateCode={salonProfile?.stateCode}
              onNavigateToDeliveries={() => handleNavigateToStockDeliveries("advance")}
              onStockInSuccess={handleStockInSuccess}
              onAddProduct={handleAddProduct}
              onUpdateProduct={handleUpdateProduct}
              onDeleteProduct={handleDeleteProduct}
              isRefreshing={isRefreshing}
            />
          )}

          {activeTab === "suppliers" && (
            <SuppliersTab
              key={`suppliers-${billsNavKey}`}
              suppliers={suppliers}
              products={products}
              purchaseOrders={purchaseOrders}
              salonName={salonProfile?.name || salonName}
              salonGstin={salonProfile?.gstin}
              salonStateCode={salonProfile?.stateCode}
              initialFilter={billsFilter}
              onAddSupplier={handleAddSupplier}
              onUpdateSupplier={handleUpdateSupplier}
              onStockInSuccess={handleStockInSuccess}
              onPaymentRecorded={handlePurchaseOrderPaymentRecorded}
              onStockDelivered={handlePurchaseOrderDelivered}
              onReschedulePurchaseOrder={handleReschedulePurchaseOrder}
            />
          )}

          {activeTab === "customers" && (
            <CustomersTab
              customers={customers}
              orders={orders}
              products={products}
              salonName={salonProfile?.name || salonName}
              isOwner={role === "owner" || role === "admin"}
              whatsappOffersConfig={whatsappOffersConfig}
              onOpenSettle={(order) => setSettleOrder(order)}
              onOpenRefund={(order) => setRefundOrder(order)}
              onOpenReschedule={handleRescheduleOrder}
              onAddCustomer={handleAddCustomer}
              onUpdateCustomer={handleUpdateCustomer}
            />
          )}

          {activeTab === "expenses" && (
            <ExpensesTab
              expenses={expenses}
              initialTotalCount={totalExpensesCount}
              initialCategoryCounts={expenseCategoryCounts}
              initialTotalAmount={expensesTotalAmount}
              onOpenNewExpense={() => setIsNewExpenseOpen(true)}
              orders={orders}
              purchaseOrders={purchaseOrders}
              salonName={salonName}
              isStaff={role === "staff"}
              isRefreshing={isRefreshing}
            />
          )}

          {activeTab === "analytics" && (role === "owner" || role === "admin") && (
            <AnalyticsTab
              orders={orders}
              expenses={expenses}
              products={products}
              pendingAmount={pendingAmount}
            />
          )}

          {activeTab === "profile" && (role === "owner" || role === "admin") && (
            <ProfileTab
              salonProfile={salonProfile}
              onUpdateProfile={setSalonProfile}
            />
          )}
            </>
          )}
        </div>
      </main>

      {/* Action Modals */}
      {!isRoleLocked && isRoleSessionChecked && (
        <AdvanceBookingsModal
          isOpen={isAdvanceBookingsOpen}
          onClose={() => setIsAdvanceBookingsOpen(false)}
          salonName={salonProfile.name || salonName}
          products={products}
          onOpenSettle={(order) => setSettleOrder(order)}
          onOpenReschedule={(order) => setRescheduleOrder(order)}
          onOpenRefund={(order) => setRefundOrder(order)}
          onOpenNewAdvanceOrder={(dateStr) => {
            setNewOrderDefaults({
              settlementMode: "advance",
              bookingDate: dateStr,
            });
            setIsNewOrderOpen(true);
          }}
          lastSettledOrder={lastSettledOrder}
          lastCreatedAdvanceOrder={lastCreatedAdvanceOrder}
        />
      )}

      <NewOrderModal
        isOpen={isNewOrderOpen}
        onClose={() => {
          setIsNewOrderOpen(false);
          setNewOrderDefaults({});
        }}
        onAddOrder={handleAddOrder}
        customers={customers}
        services={services}
        packages={packages}
        initialProducts={products}
        orders={orders}
        defaultSettlementMode={newOrderDefaults.settlementMode}
        defaultBookingDate={newOrderDefaults.bookingDate}
        onProductsSync={mergeProducts}
      />

      <NewExpenseModal
        isOpen={isNewExpenseOpen}
        onClose={() => setIsNewExpenseOpen(false)}
        onAddExpense={handleAddExpense}
      />

      <RefundOrderModal
        key={refundOrder?.id || "refund-modal"}
        order={refundOrder}
        isOpen={Boolean(refundOrder)}
        onClose={() => setRefundOrder(null)}
        onRefundSuccess={handleRefundSuccess}
      />

      <SettleOrderModal
        key={settleOrder?.id || "settle-modal"}
        order={settleOrder}
        isOpen={Boolean(settleOrder)}
        onClose={() => setSettleOrder(null)}
        onSettleSuccess={handleSettleSuccess}
        services={services}
        packages={packages}
        initialProducts={products}
      />

      <RescheduleOrderModal
        key={rescheduleOrder?.id || "reschedule-modal"}
        order={rescheduleOrder}
        isOpen={Boolean(rescheduleOrder)}
        onClose={() => setRescheduleOrder(null)}
        salonName={salonProfile.name || salonName}
        products={products}
        onRescheduleSuccess={handleRescheduleOrder}
        zIndex="z-[80]"
      />

      {/* Role PIN Gate Keypad (Session / Window Lock) */}
      <RoleKeypadModal
        isOpen={isRoleLocked}
        salonName={salonProfile.name || salonName}
        profileImageUrl={salonProfile.profileImageUrl}
        isEvicted={isEvicted}
        onRoleVerified={handleRoleVerified}
      />

      {/* Owner PIN Management Modal */}
      <ChangePinModal
        isOpen={isChangePinOpen}
        onClose={() => setIsChangePinOpen(false)}
      />

      {/* Mobile Bottom Navigation Deck */}
      <MobileBottomNav
        activeTab={activeTab}
        onSelectTab={handleSelectTab}
        onOpenMore={() => setIsMobileMoreOpen(true)}
        role={role}
        promotedCount={promotedMoreCount}
        urgentOrdersCount={urgentOrdersCount}
      />

      {/* Mobile More Navigation Drawer (Bottom Sheet) */}
      <MobileMoreDrawer
        isOpen={isMobileMoreOpen}
        onClose={() => setIsMobileMoreOpen(false)}
        activeTab={activeTab}
        onSelectTab={handleSelectTab}
        role={role}
        salonName={salonProfile.name || salonName}
        profileImageUrl={salonProfile.profileImageUrl}
        promotedTabIds={promotedTabIds}
        onLockCounter={handleLockCounter}
        onOpenChangePins={() => setIsChangePinOpen(true)}
        onSignOut={handleSignOut}
        isSigningOut={isSigningOut}
        hasAcademyAccess={Boolean(enabledModules.academy)}
      />

      {/* Mobile Context-Aware Speed Dial FAB */}
      <MobileSpeedDialFab
        onOpenNewOrder={() => {
          setNewOrderDefaults({});
          setIsNewOrderOpen(true);
        }}
        onOpenNewExpense={() => setIsNewExpenseOpen(true)}
        onOpenStockIn={() => {
          handleSelectTab("inventory");
        }}
      />
    </div>
    </SalonMetaProvider>
  );
}
