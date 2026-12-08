import type { MetadataRoute } from "next";
import { headers } from "next/headers";
import { CANONICAL_LANDING_ORIGIN, isProductionLandingHostname } from "@/lib/auth/hq-host";

export const dynamic = "force-dynamic";

export default async function robots(): Promise<MetadataRoute.Robots> {
  const hdrs = await headers();
  const isProdLanding = isProductionLandingHostname(hdrs.get("host"));

  if (!isProdLanding) {
    return {
      rules: [
        {
          userAgent: "*",
          disallow: "/",
        },
      ],
    };
  }

  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: ["/api/", "/dashboard", "/login", "/register", "/hq"],
      },
      {
        userAgent: ["GPTBot", "OAI-SearchBot", "PerplexityBot", "Google-Extended", "ClaudeBot"],
        allow: ["/", "/llms.txt"],
        disallow: ["/api/", "/dashboard", "/login", "/register", "/hq"],
      },
    ],
    sitemap: `${CANONICAL_LANDING_ORIGIN}/sitemap.xml`,
  };
}
