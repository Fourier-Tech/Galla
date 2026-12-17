import type { Metadata } from "next";
import type { ReactNode } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getCachedAuth } from "@/auth";
import { getRoleSession } from "@/lib/auth/role-session";
import { connectToDatabase } from "@/lib/db/mongodb";
import Tenant, { resolveTenantModules } from "@/lib/db/models/tenant.model";
import {
  academyExternalPath,
  isAcademyHostname,
  resolveModuleOriginFromHost,
} from "@/lib/auth/hq-host";
import { createModuleSwitchToken } from "@/lib/auth/module-switch";
import { getAcademyInitialData } from "@/lib/academy/get-academy-data";
import { AcademyClient } from "@/components/academy/academy-client";
import type { AcademyRole, AcademyTabId } from "@/types/academy";

export const metadata: Metadata = {
  title: "Galla Academy",
  robots: {
    index: false,
    follow: false,
  },
};

const VALID_TABS: Record<string, AcademyTabId> = {
  overview: "overview",
  courses: "courses",
  batches: "batches",
  students: "students",
  tutors: "tutors",
  expenses: "expenses",
  analytics: "analytics",
  profile: "profile",
};

export default async function AcademyLayout({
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
  const hostHeader = headerList.get("x-galla-host") || headerList.get("host");
  const protoHeader = headerList.get("x-forwarded-proto");
  const isAcademySubdomain = isAcademyHostname(hostHeader);

  const pathname = headerList.get("x-galla-pathname") || "/academy";
  const rawSection =
    pathname.replace(/^\/academy\/?/, "").split("/")[0] || "overview";
  const initialTab = VALID_TABS[rawSection] || "overview";

  const roleSessionResult = await getRoleSession(session);
  const isAdmin = roleSessionResult?.role === "admin";
  const isRoleLocked = !isAdmin && (!roleSessionResult || !roleSessionResult.role);
  const isEvicted = !isAdmin && roleSessionResult?.evicted === true;
  const initialRole: AcademyRole = isAdmin
    ? "admin"
    : roleSessionResult?.role || "staff";

  if (
    initialRole !== "owner" &&
    initialRole !== "admin" &&
    (initialTab === "analytics" || initialTab === "profile")
  ) {
    redirect(academyExternalPath("/academy", hostHeader));
  }

  await connectToDatabase();
  const tenantModuleDoc = await Tenant.findById(userTenantId)
    .select("enabledModules status")
    .lean();
  const tenantModules = resolveTenantModules(tenantModuleDoc);

  if (!tenantModules.academy) {
    if (tenantModules.shop) {
      const switchToken = await createModuleSwitchToken({
        tenantId: userTenantId,
        userId: session.user.id || "",
        role: isRoleLocked || isEvicted ? null : initialRole,
        activeSessionId: roleSessionResult?.activeSessionId,
        targetModule: "shop",
        targetPath: "/dashboard",
      });
      const shopOrigin = resolveModuleOriginFromHost(
        hostHeader,
        protoHeader,
        "shop",
      );
      redirect(
        `${shopOrigin}/api/auth/handoff?token=${encodeURIComponent(switchToken)}`,
      );
    }
    redirect("/login?module_denied=1");
  }

  const data = await getAcademyInitialData(
    session.user.id || "",
    userTenantId,
    session.user.email || undefined,
    isRoleLocked || isEvicted ? null : initialRole,
  );

  if (!data) {
    redirect("/login?error=AccessDenied");
  }

  if (data.tenantStatus === "suspended" && initialRole !== "admin") {
    redirect("/login?suspended=1");
  }

  return (
    <>
      <AcademyClient
        initialData={data}
        initialRole={initialRole}
        initialActiveSessionId={roleSessionResult?.activeSessionId}
        isRoleLocked={isRoleLocked}
        isEvicted={isEvicted}
        initialTab={initialTab}
        isAcademySubdomain={isAcademySubdomain}
      />
      {children}
    </>
  );
}
