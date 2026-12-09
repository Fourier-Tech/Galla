import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { isLandingHostname, isProductionLandingHostname } from "@/lib/auth/hq-host";
import { LandingPage } from "@/components/marketing/landing-page";

export async function generateMetadata(): Promise<Metadata> {
  const hdrs = await headers();
  const host = hdrs.get("host");
  if (!isLandingHostname(host)) {
    return {
      robots: {
        index: false,
        follow: false,
      },
    };
  }
  if (!isProductionLandingHostname(host)) {
    return {
      alternates: {
        canonical: "/",
      },
      robots: {
        index: false,
        follow: false,
      },
    };
  }
  return {
    alternates: {
      canonical: "/",
    },
    robots: {
      index: true,
      follow: true,
      googleBot: {
        index: true,
        follow: true,
        "max-image-preview": "large",
        "max-snippet": -1,
        "max-video-preview": -1,
      },
    },
  };
}

export default async function RootPage() {
  const hdrs = await headers();
  if (isLandingHostname(hdrs.get("host"))) {
    return <LandingPage />;
  }

  const session = await auth();

  if (session?.user) {
    redirect("/dashboard");
  }

  redirect("/login");
}
