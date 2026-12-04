import type { MetadataRoute } from "next";
import { CANONICAL_LANDING_ORIGIN } from "@/lib/auth/hq-host";

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    {
      url: CANONICAL_LANDING_ORIGIN,
      lastModified: new Date(),
      changeFrequency: "weekly",
      priority: 1,
    },
  ];
}
