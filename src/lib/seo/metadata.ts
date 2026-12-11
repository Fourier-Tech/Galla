import type { Metadata } from "next";
import { headers } from "next/headers";
import {
  CANONICAL_LANDING_ORIGIN,
  isProductionLandingHostname,
} from "@/lib/auth/hq-host";

interface LandingMetaOptions {
  title: string;
  description: string;
  path: string;
  keywords?: string[];
  type?: "website" | "article";
  publishedTime?: string;
}

/**
 * Generates canonical & production-host-only indexation metadata for every
 * public SEO page so preview/staging subdomains remain safely noindexed.
 */
export async function buildLandingMetadata({
  title,
  description,
  path,
  keywords,
  type = "website",
  publishedTime,
}: LandingMetaOptions): Promise<Metadata> {
  const hdrs = await headers();
  const isProdLanding = isProductionLandingHostname(hdrs.get("host"));
  const canonicalUrl = `${CANONICAL_LANDING_ORIGIN}${path}`;

  return {
    title,
    description,
    ...(keywords?.length ? { keywords } : {}),
    alternates: {
      canonical: canonicalUrl,
    },
    openGraph: {
      type,
      locale: "en_IN",
      url: canonicalUrl,
      siteName: "Galla",
      title,
      description,
      ...(type === "article" && publishedTime ? { publishedTime } : {}),
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
    },
    robots: isProdLanding
      ? {
          index: true,
          follow: true,
          googleBot: {
            index: true,
            follow: true,
            "max-image-preview": "large",
            "max-snippet": -1,
            "max-video-preview": -1,
          },
        }
      : {
          index: false,
          follow: false,
        },
  };
}
