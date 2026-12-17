import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getCachedAuth } from "@/auth";
import { getRoleSession } from "@/lib/auth/role-session";
import { academyExternalPath } from "@/lib/auth/hq-host";

export default async function AcademySectionPage({
  params,
}: {
  params: Promise<{ section?: string[] }>;
}) {
  const { section } = await params;
  const activeTab = section?.[0] || "overview";

  if (activeTab === "analytics" || activeTab === "profile") {
    const session = await getCachedAuth();
    const roleSessionResult = await getRoleSession(session);
    const hdrs = await headers();
    const hostHeader = hdrs.get("x-galla-host") || hdrs.get("host");
    if (
      roleSessionResult?.role !== "owner" &&
      roleSessionResult?.role !== "admin"
    ) {
      redirect(academyExternalPath("/academy", hostHeader));
    }
  }

  return null;
}
