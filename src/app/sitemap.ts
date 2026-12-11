import type { MetadataRoute } from "next";
import { CANONICAL_LANDING_ORIGIN } from "@/lib/auth/hq-host";
import { SALON_GUIDES, SOLUTION_LINKS } from "@/lib/seo/marketing-data";

export default function sitemap(): MetadataRoute.Sitemap {
  const now = new Date();

  const solutionEntries: MetadataRoute.Sitemap = SOLUTION_LINKS.map((item) => ({
    url: `${CANONICAL_LANDING_ORIGIN}${item.href}`,
    lastModified: now,
    changeFrequency: "weekly",
    priority: 0.9,
  }));

  const guideEntries: MetadataRoute.Sitemap = SALON_GUIDES.map((guide) => ({
    url: `${CANONICAL_LANDING_ORIGIN}/guides/${guide.slug}`,
    lastModified: new Date(guide.publishedAt),
    changeFrequency: "monthly",
    priority: 0.75,
  }));

  return [
    {
      url: CANONICAL_LANDING_ORIGIN,
      lastModified: now,
      changeFrequency: "weekly",
      priority: 1,
    },
    ...solutionEntries,
    {
      url: `${CANONICAL_LANDING_ORIGIN}/free-trial`,
      lastModified: now,
      changeFrequency: "weekly",
      priority: 0.85,
    },
    {
      url: `${CANONICAL_LANDING_ORIGIN}/guides`,
      lastModified: now,
      changeFrequency: "weekly",
      priority: 0.8,
    },
    ...guideEntries,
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
