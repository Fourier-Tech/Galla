import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getRoleSession } from "@/lib/auth/role-session";

export const metadata: Metadata = {
  title: "Counter Dashboard — Galla",
  description: "Live parlour counter operations, orders, split inventory & owner analytics",
};

export default async function DashboardPage({
  params,
}: {
  params: Promise<{ section?: string[] }>;
}) {
  const { section } = await params;
  const rawSection = section?.[0] || "overview";

  if (rawSection === "analytics" || rawSection === "profile") {
    const roleSessionResult = await getRoleSession();
    const role = roleSessionResult?.role;
    if (role !== "owner" && role !== "admin") {
      redirect("/dashboard/orders");
    }
  }

  // DashboardClient is mounted persistently in dashboard/layout.tsx so Server Action
  // revalidations keep active tabs, open detail views, and client filters intact.
  return null;
}
