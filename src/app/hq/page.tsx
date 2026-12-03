import React from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getHqSession } from "@/lib/auth/admin-auth";
import { hqExternalPath } from "@/lib/auth/hq-host";
import { getHqDashboardDataAction, getSalonsAction } from "@/app/hq/actions";
import { HqDashboardClient } from "@/components/hq/hq-dashboard-client";

export const dynamic = "force-dynamic";

export default async function HqDashboardPage() {
  const session = await getHqSession();
  if (!session) {
    const hdrs = await headers();
    redirect(hqExternalPath("/login?evicted=1", hdrs.get("host")));
  }

  const [dashboardRes, salonsRes] = await Promise.all([
    getHqDashboardDataAction(),
    getSalonsAction(),
  ]);

  const salonsForQuickSelect =
    salonsRes.success && salonsRes.salons
      ? salonsRes.salons.map((s) => ({
          _id: s._id,
          name: s.name,
          tenantCode: s.tenantCode,
          planType: s.planType,
          planKey: s.planKey,
          planExpiresAt: s.planExpiresAt,
          status: s.status,
          enabledAddonKeys: s.enabledAddonKeys || [],
        }))
      : [];

  return (
    <HqDashboardClient
      data={{
        kpis:
          dashboardRes.success && dashboardRes.kpis
            ? dashboardRes.kpis
            : {
                totalSalons: 0,
                activeSalons: 0,
                trialSalons: 0,
                suspendedSalons: 0,
                expiredSuspendedCount: 0,
                nearExpiryCount: 0,
                collectedThisMonthInr: 0,
                collectedLastMonthInr: 0,
                refundedThisMonthInr: 0,
                activePaidAddonsCount: 0,
              },
        renewalsQueue: dashboardRes.renewalsQueue ?? [],
        monthlyCollectionsChart: dashboardRes.monthlyCollectionsChart ?? [],
        planMixChart: dashboardRes.planMixChart ?? [],
        recentSubscriptionEvents: dashboardRes.recentSubscriptionEvents ?? [],
        plansCatalog: dashboardRes.plansCatalog ?? [],
        featuresCatalog: dashboardRes.featuresCatalog ?? [],
        salonsForQuickSelect,
      }}
    />
  );
}
