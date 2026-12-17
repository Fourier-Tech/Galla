import type { Metadata } from "next";
import type { ReactNode } from "react";

import { getDashboardInitialData } from "@/lib/dashboard/get-dashboard-data";

export const metadata: Metadata = {
  robots: {
    index: false,
    follow: false,
  },
};
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getCachedAuth } from "@/auth";
import { getRoleSession } from "@/lib/auth/role-session";
import { connectToDatabase } from "@/lib/db/mongodb";
import Tenant, { resolveTenantModules } from "@/lib/db/models/tenant.model";
import { resolveModuleOriginFromHost } from "@/lib/auth/hq-host";
import { createModuleSwitchToken } from "@/lib/auth/module-switch";
import { DashboardClient } from "@/components/dashboard/dashboard-client";
import { TabId, UserRole } from "@/types/dashboard";

const VALID_TABS: Record<string, TabId> = {
  overview: "overview",
  orders: "orders",
  services: "services",
  inventory: "inventory",
  suppliers: "suppliers",
  customers: "customers",
  expenses: "expenses",
  analytics: "analytics",
  profile: "profile",
};

export default async function DashboardLayout({
  children,
}: {
  children: ReactNode;
}) {
  const session = await getCachedAuth();
  const userTenantId = session?.user?.tenantId;

  if (!session?.user || !userTenantId) {
    redirect("/login?error=session_expired");
  }

  const headerList = await headers();
  const pathname = headerList.get("x-galla-pathname") || "/dashboard";
  const rawSection = pathname.replace(/^\/dashboard\/?/, "").split("/")[0] || "overview";
  const initialTab = VALID_TABS[rawSection] || "overview";
  const initialFilter = headerList.get("x-galla-filter") || undefined;

  // Check ephemeral role session (window / tab state) passing verified shop session to avoid duplicate auth() call
  const roleSessionResult = await getRoleSession(session);
  const isAdmin = roleSessionResult?.role === "admin";
  const isRoleLocked = !isAdmin && (!roleSessionResult || !roleSessionResult.role);
  const isEvicted = !isAdmin && roleSessionResult?.evicted === true;
  const initialRole: UserRole = isAdmin ? "admin" : (roleSessionResult?.role || "staff");

  // Role gating: staff and locked sessions cannot view owner-only tabs
  if (initialRole !== "owner" && initialRole !== "admin" && (initialTab === "analytics" || initialTab === "profile")) {
    redirect("/dashboard/orders");
  }

  // Enforce Shop module access: Academy-only tenants are routed straight to academy.*
  await connectToDatabase();
  const tenantModuleDoc = await Tenant.findById(userTenantId)
    .select("enabledModules status")
    .lean();
  const tenantModules = resolveTenantModules(tenantModuleDoc);
  if (!tenantModules.shop && tenantModules.academy) {
    const switchToken = await createModuleSwitchToken({
      tenantId: userTenantId,
      userId: session.user.id || "",
      role: isRoleLocked || isEvicted ? null : initialRole,
      activeSessionId: roleSessionResult?.activeSessionId,
      targetModule: "academy",
      targetPath: "/",
    });
    const academyOrigin = resolveModuleOriginFromHost(
      headerList.get("host"),
      headerList.get("x-forwarded-proto"),
      "academy",
    );
    redirect(`${academyOrigin}/api/auth/handoff?token=${encodeURIComponent(switchToken)}`);
  }

  const data = await getDashboardInitialData(
    session.user.id || "",
    session.user.tenantId,
    session.user.email || undefined,
    session.user.name || undefined,
    isRoleLocked || isEvicted ? null : initialRole
  );

  if (!data) {
    redirect("/login?error=AccessDenied");
  }

  // Non-admin users are strictly blocked if salon account is suspended
  if (data.tenantStatus === "suspended" && initialRole !== "admin") {
    redirect("/login?suspended=1");
  }

  return (
    <>
      <DashboardClient
        tenantId={data.resolvedTenantId}
        salonName={data.salonName}
        initialRole={initialRole}
        initialActiveSessionId={roleSessionResult?.activeSessionId}
        isRoleLocked={isRoleLocked}
        isEvicted={isEvicted}
        initialTab={initialTab}
        initialUrlFilter={initialFilter}
        initialOrders={data.initialOrders}
        initialTotalOrdersCount={data.initialTotalOrdersCount}
        initialProducts={data.initialProducts}
        initialSuppliers={data.initialSuppliers}
        initialPurchaseOrders={data.initialPurchaseOrders}
        initialCustomers={data.initialCustomers}
        initialExpenses={data.initialExpenses}
        initialTotalExpensesCount={data.initialTotalExpensesCount}
        initialExpenseCategoryCounts={data.initialExpenseCategoryCounts}
        initialExpensesTotalAmount={data.initialExpensesTotalAmount}
        initialSalonProfile={data.initialSalonProfile}
        initialServices={data.initialServices}
        initialPackages={data.initialPackages}
        initialCustomerReplacements={data.initialCustomerReplacements}
        initialOrderStatusCounts={data.initialOrderStatusCounts}
        initialTodayIncome={data.initialTodayIncome}
        initialTodayExpense={data.initialTodayExpense}
        initialTodayAdvance={data.initialTodayAdvance}
        initialTodayNetProfit={data.initialTodayNetProfit}
        initialCustomerDues={data.initialCustomerDues}
        planType={data.planType}
        planExpiresAt={data.planExpiresAt}
        pendingPlan={data.pendingPlan}
        enabledModules={data.enabledModules}
        isGracePeriodActive={data.isGracePeriodActive}
        gracePeriodRemainingMs={data.gracePeriodRemainingMs}
        whatsappOffersConfig={data.whatsappOffersConfig}
        digitalBillsReviewsEnabled={data.digitalBillsReviewsEnabled}
      />
      {children}
    </>
  );
}
