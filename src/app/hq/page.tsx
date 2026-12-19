import React from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getHqSession } from "@/lib/auth/admin-auth";
import { hqExternalPath } from "@/lib/auth/hq-host";
import { getHqDashboardDataAction } from "@/app/hq/actions";
import { HqDashboardClient } from "@/components/hq/hq-dashboard-client";

export const dynamic = "force-dynamic";

export default async function HqDashboardPage() {
  const session = await getHqSession();
  if (!session) {
    const hdrs = await headers();
    redirect(hqExternalPath("/login?evicted=1", hdrs.get("host")));
  }

  const dashboardRes = await getHqDashboardDataAction();
  const salonsForQuickSelect =
    dashboardRes.success && dashboardRes.salonsForQuickSelect
      ? dashboardRes.salonsForQuickSelect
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
        workspaceMixCounts: dashboardRes.workspaceMixCounts ?? {
          shop: 0,
          academy: 0,
          both: 0,
        },
        recentSubscriptionEvents: dashboardRes.recentSubscriptionEvents ?? [],
        salonsForQuickSelect: salonsForQuickSelect.map((s) => ({
          _id: s._id,
          slug: s.slug,
          name: s.name,
          tenantCode: s.tenantCode,
          status: s.status,
          enabledModules: s.enabledModules,
        })),
      }}
    />
  );
}
