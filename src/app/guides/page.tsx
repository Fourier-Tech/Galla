import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, BookOpen, ChevronRight } from "lucide-react";
import {
  MarketingFooter,
  MarketingHeader,
} from "@/components/marketing/marketing-shell";
import { buildLandingMetadata } from "@/lib/seo/metadata";
import {
  buildBreadcrumbJsonLd,
  ORGANIZATION_JSONLD,
  SALON_GUIDES,
  SOLUTION_LINKS,
  WEBSITE_JSONLD,
} from "@/lib/seo/marketing-data";
import { CANONICAL_LANDING_ORIGIN } from "@/lib/auth/hq-host";

export async function generateMetadata(): Promise<Metadata> {
  return buildLandingMetadata({
    title: "Salon & Beauty Parlour Owner Guides — Billing, Inventory & Reviews",
    description:
      "Practical playbooks for Indian salon and beauty parlour owners: stop backbar stock leakage, replace paper khata registers, and grow Google Maps reviews via digital bills.",
    path: "/guides",
    keywords: [
      "salon management guide India",
      "salon inventory tips",
      "beauty parlour billing guide",
      "salon google reviews guide",
    ],
  });
}

export default function GuidesIndexPage() {
  const structuredData = [
    WEBSITE_JSONLD,
    ORGANIZATION_JSONLD,
    buildBreadcrumbJsonLd([
      { name: "Home", path: "/" },
      { name: "Guides", path: "/guides" },
    ]),
    {
      "@context": "https://schema.org",
      "@type": "CollectionPage",
      name: "Galla Salon & Parlour Owner Guides",
      url: `${CANONICAL_LANDING_ORIGIN}/guides`,
      hasPart: SALON_GUIDES.map((g) => ({
        "@type": "Article",
        headline: g.title,
        url: `${CANONICAL_LANDING_ORIGIN}/guides/${g.slug}`,
        datePublished: g.publishedAt,
      })),
    },
  ];

  return (
    <div className="min-h-screen overflow-x-clip bg-galla-paper text-galla-ink flex flex-col">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }}
      />

      <MarketingHeader activeHref="/guides" />

      <main id="top" className="flex-1">
        <section className="border-b border-galla-line py-10 sm:py-16">
          <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 space-y-5">
            <nav
              aria-label="Breadcrumb"
              className="flex items-center gap-1.5 text-[12px] text-galla-ink-soft"
            >
              <Link href="/" className="hover:text-galla-teal">
                Home
              </Link>
              <ChevronRight className="h-3.5 w-3.5 opacity-60" />
              <span className="font-medium text-galla-ink">Guides</span>
            </nav>

            <div className="space-y-3 max-w-2xl">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-galla-surface border border-galla-line text-galla-teal text-[11.5px] font-semibold uppercase tracking-wide">
                <BookOpen className="h-3.5 w-3.5" />
                <span>Salon Playbooks</span>
              </div>
              <h1 className="text-[30px] sm:text-[44px] font-bold tracking-[-0.03em] leading-[1.1] text-galla-ink">
                Practical guides for{" "}
                <span className="font-display italic font-normal text-galla-teal">
                  calm salon operations.
                </span>
              </h1>
              <p className="text-[15px] sm:text-[17px] leading-relaxed text-galla-ink-soft">
                Real-world workflows built around Indian salons and beauty parlours—from sealed vs. backbar stock control to WhatsApp customer retention.
              </p>
            </div>
          </div>
        </section>

        <section className="py-12 sm:py-16">
          <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              {SALON_GUIDES.map((guide) => (
                <Link
                  key={guide.slug}
                  href={`/guides/${guide.slug}`}
                  className="group rounded-[12px] border border-galla-line bg-galla-surface p-6 flex flex-col justify-between gap-4 hover:border-galla-teal/40 transition-colors shadow-2xs"
                >
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wide text-galla-teal">
                      <span>{guide.category}</span>
                      <span className="text-galla-ink-soft font-normal normal-case">
                        {guide.readTime}
                      </span>
                    </div>
                    <h2 className="text-[17px] font-bold text-galla-ink leading-snug group-hover:text-galla-teal transition-colors">
                      {guide.title}
                    </h2>
                    <p className="text-[13px] leading-relaxed text-galla-ink-soft">
                      {guide.intro}
                    </p>
                  </div>
                  <span className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-galla-teal">
                    <span>Read Playbook</span>
                    <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                  </span>
                </Link>
              ))}
            </div>

            <div className="border-t border-galla-line pt-10 space-y-4">
              <h2 className="text-[18px] font-bold text-galla-ink">
                Explore Galla software modules
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {SOLUTION_LINKS.map((s) => (
                  <Link
                    key={s.href}
                    href={s.href}
                    className="rounded-[10px] border border-galla-line bg-galla-surface p-4 space-y-1 hover:border-galla-teal/40 transition-colors"
                  >
                    <div className="text-[13.5px] font-bold text-galla-ink">
                      {s.label}
                    </div>
                    <p className="text-[12px] text-galla-ink-soft leading-relaxed">
                      {s.shortDesc}
                    </p>
                  </Link>
                ))}
              </div>
            </div>
          </div>
        </section>
      </main>

      <MarketingFooter />
    </div>
  );
}
