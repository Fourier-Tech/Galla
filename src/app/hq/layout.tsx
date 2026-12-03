import React from "react";
import { HqShell } from "@/components/hq/hq-shell";

export const dynamic = "force-dynamic";

export default function HqLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <HqShell>{children}</HqShell>;
}
