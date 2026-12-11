import type { Metadata } from "next";
import { SolutionPage } from "@/components/marketing/solution-page";
import { buildLandingMetadata } from "@/lib/seo/metadata";
import { SOLUTION_PAGES } from "@/lib/seo/marketing-data";

const config = SOLUTION_PAGES["whatsapp-salon-software"];

export async function generateMetadata(): Promise<Metadata> {
  return buildLandingMetadata({
    title: config.metaTitle,
    description: config.metaDescription,
    path: `/${config.slug}`,
    keywords: config.keywords,
  });
}

export default function WhatsappSalonSoftwarePage() {
  return <SolutionPage slug="whatsapp-salon-software" />;
}
