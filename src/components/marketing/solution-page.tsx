import Link from "next/link";
import {
  ArrowRight,
  CheckCircle2,
  ChevronRight,
  HelpCircle,
  Sparkles,
  XCircle,
} from "lucide-react";
import {
  MarketingFooter,
  MarketingHeader,
} from "@/components/marketing/marketing-shell";
import { ContactModalButton } from "@/components/marketing/contact-modal-button";
import { FaqAccordion } from "@/components/marketing/interactive-counter-showcase";
import {
  buildBreadcrumbJsonLd,
  buildFaqJsonLd,
  buildSoftwareAppJsonLd,
  ORGANIZATION_JSONLD,
  SOLUTION_LINKS,
  SOLUTION_PAGES,
  type SolutionSlug,
  WEBSITE_JSONLD,
} from "@/lib/seo/marketing-data";

export function SolutionPage({ slug }: { slug: SolutionSlug }) {
  const page = SOLUTION_PAGES[slug];
  const otherSolutions = SOLUTION_LINKS.filter((s) => s.slug !== slug);

  const structuredData = [
    WEBSITE_JSONLD,
    ORGANIZATION_JSONLD,
    buildSoftwareAppJsonLd(page.highlights.map((h) => h.title)),
    buildBreadcrumbJsonLd([
      { name: "Home", path: "/" },
      { name: page.navLabel, path: `/${page.slug}` },
    ]),
    buildFaqJsonLd(page.faqs),
  ];

  return (
    <div className="min-h-screen overflow-x-clip bg-galla-paper text-galla-ink flex flex-col selection:bg-galla-teal/15 selection:text-galla-ink">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }}
      />

      <MarketingHeader activeHref={`/${page.slug}`} />

      <main id="top" className="flex-1">
        {/* Hero */}
        <section className="relative overflow-hidden border-b border-galla-line">
          <div
            aria-hidden="true"
            className="pointer-events-none -top-24 right-[-10%] absolute h-80 w-80 rounded-full bg-galla-teal/7 blur-3xl"
          />

          <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 pt-8 pb-12 sm:pt-14 sm:pb-16 space-y-6">
            <nav
              aria-label="Breadcrumb"
              className="flex items-center gap-1.5 text-[12px] text-galla-ink-soft"
            >
              <Link href="/" className="hover:text-galla-teal transition-colors">
                Home
              </Link>
              <ChevronRight className="h-3.5 w-3.5 opacity-60" />
              <span className="font-medium text-galla-ink">{page.navLabel}</span>
            </nav>

            <div className="space-y-4 max-w-3xl">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-galla-surface border border-galla-line text-galla-teal text-[11.5px] font-semibold uppercase tracking-wide">
                <Sparkles className="h-3.5 w-3.5" />
                <span>{page.eyebrow}</span>
              </div>

              <h1 className="text-[32px] sm:text-[46px] font-bold tracking-[-0.03em] leading-[1.08] text-galla-ink">
                {page.headline}{" "}
                <span className="font-display italic font-normal text-galla-teal">
                  {page.headlineAccent}
                </span>
              </h1>

              <p className="text-[15.5px] sm:text-[18px] leading-relaxed text-galla-ink-soft">
                {page.heroSummary}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <ContactModalButton
                subject={`${page.navLabel} — Trial & Demo Request`}
                className="group inline-flex items-center gap-2 bg-galla-teal hover:opacity-95 text-white text-[13.5px] sm:text-[14px] font-semibold px-5 py-2.5 sm:px-6 sm:py-3 rounded-full shadow-sm transition-all"
              >
                <span>Start Free Trial Before Onboarding</span>
                <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5" />
              </ContactModalButton>
              <Link
                href="/free-trial"
                className="inline-flex items-center gap-2 bg-galla-surface hover:bg-white border border-galla-line text-galla-ink text-[13.5px] font-semibold px-4 py-2.5 sm:px-5 sm:py-3 rounded-full shadow-2xs transition-colors"
              >
                <span>See How Onboarding Trial Works</span>
              </Link>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-4 border-t border-galla-line/80">
              {page.idealFor.map((audience) => (
                <div
                  key={audience}
                  className="flex items-start gap-2 rounded-[8px] bg-galla-surface/80 border border-galla-line px-3.5 py-2.5 text-[12.5px] text-galla-ink"
                >
                  <CheckCircle2 className="h-4 w-4 text-galla-sage shrink-0 mt-0.5" />
                  <span>{audience}</span>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Detailed Capabilities Grid */}
        <section className="py-12 sm:py-16">
          <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
            <div className="max-w-xl space-y-1.5">
              <span className="text-[11.5px] font-semibold uppercase tracking-wider text-galla-teal">
                Built Into Galla
              </span>
              <h2 className="text-[24px] sm:text-[30px] font-bold tracking-tight text-galla-ink">
                Practical workflows designed for daily salon speed
              </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5">
              {page.highlights.map((item, idx) => (
                <article
                  key={item.title}
                  className="rounded-[12px] border border-galla-line bg-galla-surface p-5 sm:p-6 space-y-2 hover:border-galla-teal/35 transition-colors shadow-2xs"
                >
                  <div className="text-[11px] font-mono font-semibold text-galla-teal">
                    0{idx + 1}
                  </div>
                  <h3 className="text-[16.5px] font-bold text-galla-ink">
                    {item.title}
                  </h3>
                  <p className="text-[13.5px] leading-relaxed text-galla-ink-soft">
                    {item.summary}
                  </p>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* Pain vs Galla Comparison */}
        <section className="border-y border-galla-line bg-galla-surface py-12 sm:py-16">
          <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
            <div className="max-w-xl space-y-1">
              <span className="text-[11.5px] font-semibold uppercase tracking-wider text-galla-teal">
                Why Salons Switch
              </span>
              <h2 className="text-[22px] sm:text-[28px] font-bold tracking-tight text-galla-ink">
                Paper registers vs. Galla counter clarity
              </h2>
            </div>

            <div className="space-y-3">
              {page.painVsGalla.map((row) => (
                <div
                  key={row.pain}
                  className="grid grid-cols-1 md:grid-cols-2 gap-3 rounded-[10px] border border-galla-line bg-galla-paper/60 p-4 sm:p-5"
                >
                  <div className="flex items-start gap-2.5 text-[13px] text-galla-ink-soft">
                    <XCircle className="h-4 w-4 text-galla-brick shrink-0 mt-0.5" />
                    <div>
                      <span className="font-semibold text-galla-ink block text-[11.5px] uppercase tracking-wide mb-0.5">
                        Common Problem
                      </span>
                      {row.pain}
                    </div>
                  </div>
                  <div className="flex items-start gap-2.5 text-[13px] text-galla-ink">
                    <CheckCircle2 className="h-4 w-4 text-galla-sage shrink-0 mt-0.5" />
                    <div>
                      <span className="font-semibold text-galla-sage block text-[11.5px] uppercase tracking-wide mb-0.5">
                        With Galla
                      </span>
                      {row.solution}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Page FAQ */}
        <section className="py-12 sm:py-16 border-b border-galla-line">
          <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 grid grid-cols-1 lg:grid-cols-[0.75fr_1.25fr] gap-6 lg:gap-10 items-start">
            <div className="space-y-2">
              <span className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold uppercase tracking-wider text-galla-teal">
                <HelpCircle className="h-3.5 w-3.5" />
                <span>Common Questions</span>
              </span>
              <h2 className="text-[22px] sm:text-[28px] font-bold tracking-tight text-galla-ink">
                Answers for salon owners
              </h2>
              <p className="text-[13.5px] text-galla-ink-soft">
                Test everything inside a guided trial workspace before deciding on onboarding.
              </p>
            </div>

            <FaqAccordion items={page.faqs} />
          </div>
        </section>

        {/* Cross-linking Related Capabilities */}
        <section className="py-12 sm:py-14">
          <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 space-y-5">
            <h2 className="text-[18px] sm:text-[20px] font-bold text-galla-ink">
              Explore more Galla capabilities
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              {otherSolutions.map((rel) => (
                <Link
                  key={rel.href}
                  href={rel.href}
                  className="group rounded-[10px] border border-galla-line bg-galla-surface p-4 space-y-1.5 hover:border-galla-teal/40 transition-colors"
                >
                  <div className="flex items-center justify-between gap-2 text-[14px] font-bold text-galla-ink group-hover:text-galla-teal">
                    <span>{rel.label}</span>
                    <ArrowRight className="h-3.5 w-3.5 shrink-0" />
                  </div>
                  <p className="text-[12.5px] text-galla-ink-soft leading-relaxed">
                    {rel.shortDesc}
                  </p>
                </Link>
              ))}
            </div>
          </div>
        </section>
      </main>

      <MarketingFooter />
    </div>
  );
}
