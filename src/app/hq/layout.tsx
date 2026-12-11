import type { Metadata } from "next";
import React from "react";
import { HqShell } from "@/components/hq/hq-shell";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  robots: {
    index: false,
    follow: false,
  },
};

export default function HqLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <HqShell>{children}</HqShell>;
}
