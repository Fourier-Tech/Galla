import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowRight, CheckCircle2, ChevronRight } from "lucide-react";
import {
  MarketingFooter,
  MarketingHeader,
} from "@/components/marketing/marketing-shell";
import { ContactModalButton } from "@/components/marketing/contact-modal-button";
import { buildLandingMetadata } from "@/lib/seo/metadata";
import {
  buildBreadcrumbJsonLd,
  ORGANIZATION_JSONLD,
  SALON_GUIDES,
  SOLUTION_PAGES,
  WEBSITE_JSONLD,
} from "@/lib/seo/marketing-data";
import { CANONICAL_LANDING_ORIGIN } from "@/lib/auth/hq-host";

export function generateStaticParams() {
  return SALON_GUIDES.map((g) => ({ slug: g.slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const guide = SALON_GUIDES.find((g) => g.slug === slug);
  if (!guide) return {};

  return buildLandingMetadata({
    title: guide.metaTitle,
    description: guide.metaDescription,
    path: `/guides/${guide.slug}`,
    keywords: guide.keywords,
    type: "article",
    publishedTime: guide.publishedAt,
  });
}

export default async function GuideDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const guide = SALON_GUIDES.find((g) => g.slug === slug);
  if (!guide) notFound();

  const related = SOLUTION_PAGES[guide.relatedSolution];

  const structuredData = [
    WEBSITE_JSONLD,
    ORGANIZATION_JSONLD,
    buildBreadcrumbJsonLd([
      { name: "Home", path: "/" },
      { name: "Guides", path: "/guides" },
      { name: guide.title, path: `/guides/${guide.slug}` },
    ]),
    {
      "@context": "https://schema.org",
      "@type": "Article",
      headline: guide.title,
      description: guide.metaDescription,
      datePublished: guide.publishedAt,
      author: {
        "@id": "https://fouriertech.in/#organization",
      },
      publisher: {
        "@id": "https://fouriertech.in/#organization",
      },
      mainEntityOfPage: `${CANONICAL_LANDING_ORIGIN}/guides/${guide.slug}`,
    },
  ];

  return (
    <div className="min-h-screen overflow-x-clip bg-galla-paper text-galla-ink flex flex-col">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }}
      />

      <MarketingHeader activeHref="/guides" />

      <main id="top" className="flex-1 py-10 sm:py-14">
        <article className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
          <nav
            aria-label="Breadcrumb"
            className="flex flex-wrap items-center gap-1.5 text-[12px] text-galla-ink-soft"
          >
            <Link href="/" className="hover:text-galla-teal">
              Home
            </Link>
            <ChevronRight className="h-3.5 w-3.5 opacity-60" />
            <Link href="/guides" className="hover:text-galla-teal">
              Guides
            </Link>
            <ChevronRight className="h-3.5 w-3.5 opacity-60" />
            <span className="font-medium text-galla-ink truncate">{guide.category}</span>
          </nav>

          <header className="space-y-4 border-b border-galla-line pb-7">
            <div className="flex items-center gap-2.5 text-[12px] font-semibold text-galla-teal uppercase tracking-wide">
              <span>{guide.category}</span>
              <span className="text-galla-ink-soft">•</span>
              <span className="text-galla-ink-soft font-normal normal-case">
                {guide.readTime}
              </span>
            </div>

            <h1 className="text-[28px] sm:text-[38px] font-bold tracking-[-0.02em] leading-[1.15] text-galla-ink">
              {guide.title}
            </h1>

            <p className="text-[16px] leading-relaxed text-galla-ink-soft">
              {guide.intro}
            </p>
          </header>

          <div className="space-y-8">
            {guide.sections.map((sec) => (
              <section key={sec.heading} className="space-y-3">
                <h2 className="text-[20px] sm:text-[23px] font-bold text-galla-ink">
                  {sec.heading}
                </h2>
                {sec.paragraphs.map((p) => (
                  <p
                    key={p}
                    className="text-[15px] leading-relaxed text-galla-ink-soft"
                  >
                    {p}
                  </p>
                ))}
                {sec.bullets && (
                  <ul className="space-y-2 pt-1">
                    {sec.bullets.map((b) => (
                      <li
                        key={b}
                        className="flex items-start gap-2.5 text-[14.5px] text-galla-ink"
                      >
                        <CheckCircle2 className="h-4 w-4 text-galla-sage shrink-0 mt-1" />
                        <span>{b}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            ))}
          </div>

          {/* Related Software Module CTA */}
          <div className="rounded-[12px] border border-galla-line bg-galla-surface p-6 space-y-4">
            <div className="space-y-1">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-galla-teal">
                Related Solution in Galla
              </span>
              <h2 className="text-[19px] font-bold text-galla-ink">
                {related.navLabel}
              </h2>
              <p className="text-[13.5px] text-galla-ink-soft leading-relaxed">
                {related.heroSummary}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <ContactModalButton
                subject={`Trial Request from Guide: ${guide.title}`}
                className="inline-flex items-center gap-2 rounded-full bg-galla-teal px-5 py-2.5 text-[13px] font-semibold text-white hover:opacity-95"
              >
                <span>Start Free Trial Before Onboarding</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </ContactModalButton>
              <Link
                href={`/${related.slug}`}
                className="inline-flex items-center gap-1.5 rounded-full border border-galla-line bg-galla-paper px-4 py-2.5 text-[13px] font-semibold text-galla-ink hover:bg-white"
              >
                <span>Explore {related.navLabel}</span>
              </Link>
            </div>
          </div>

          <div>
            <Link
              href="/guides"
              className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-galla-teal hover:underline"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>All Salon Owner Guides</span>
            </Link>
          </div>
        </article>
      </main>

      <MarketingFooter />
    </div>
  );
}
