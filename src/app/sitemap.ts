import type { MetadataRoute } from "next";
import { CANONICAL_LANDING_ORIGIN } from "@/lib/auth/hq-host";

export default function sitemap(): MetadataRoute.Sitemap {
  const now = new Date();
  return [
    {
      url: CANONICAL_LANDING_ORIGIN,
      lastModified: now,
      changeFrequency: "weekly",
      priority: 1,
    },
    {
      url: `${CANONICAL_LANDING_ORIGIN}/privacy`,
      lastModified: now,
      changeFrequency: "monthly",
      priority: 0.4,
    },
    {
      url: `${CANONICAL_LANDING_ORIGIN}/terms`,
      lastModified: now,
      changeFrequency: "monthly",
      priority: 0.4,
    },
    {
      url: `${CANONICAL_LANDING_ORIGIN}/refund-policy`,
      lastModified: now,
      changeFrequency: "monthly",
      priority: 0.4,
    },
  ];
}
