import type { Metadata } from "next";
import React from "react";
import { getHqSession } from "@/lib/auth/admin-auth";
import { HqShell } from "@/components/hq/hq-shell";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  robots: {
    index: false,
    follow: false,
  },
};

export default async function HqLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await getHqSession();
  const adminUser = session
    ? {
        adminId: session.adminId,
        name: session.name || session.email,
        email: session.email,
        mustChangePassword: Boolean(session.mustChangePassword),
      }
    : null;

  return <HqShell adminUser={adminUser}>{children}</HqShell>;
}
