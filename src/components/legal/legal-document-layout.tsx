import Image from "next/image";
import Link from "next/link";
import { ArrowLeft, ArrowUpRight, CheckCircle2, Mail, ShieldCheck } from "lucide-react";
import {
  GALLA_LEGAL_ENTITY,
  LEGAL_NAV_LINKS,
  type LegalDocumentDefinition,
} from "@/lib/legal/policies";

interface LegalDocumentLayoutProps {
  document: LegalDocumentDefinition;
}

export function LegalDocumentLayout({ document }: LegalDocumentLayoutProps) {
  return (
    <div className="min-h-screen overflow-x-clip bg-galla-paper text-galla-ink flex flex-col selection:bg-galla-teal/15 selection:text-galla-ink">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 bg-galla-paper/85 backdrop-blur-md border-b border-galla-line">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 h-14 sm:h-16 flex items-center justify-between gap-3">
          <Link href="/" className="flex items-end gap-1.5 sm:gap-2 min-w-0 shrink group">
            <Image
              src="/logo.png"
              alt="Galla Salon Management Software"
              width={120}
              height={40}
              className="h-6 sm:h-8 w-auto object-contain transition-transform duration-300 group-hover:scale-[1.03]"
              priority
            />
            <span className="text-[11px] sm:text-[12px] font-medium text-galla-ink-soft leading-none whitespace-nowrap">
              by FourierTech
            </span>
          </Link>

          <nav
            aria-label="Legal documents"
            className="hidden md:flex items-center gap-1 p-1 rounded-full bg-galla-surface/80 border border-galla-line text-[13px] font-medium text-galla-ink-soft"
          >
            {LEGAL_NAV_LINKS.map((link) => {
              const isActive = link.href === document.slug;
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  className={`px-3.5 py-1 rounded-full transition-colors whitespace-nowrap ${
                    isActive
                      ? "bg-galla-ink text-white"
                      : "hover:text-galla-ink hover:bg-galla-paper"
                  }`}
                >
                  {link.label}
                </Link>
              );
            })}
          </nav>

          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-[12px] sm:text-[13px] font-semibold px-3 py-1.5 rounded-full bg-galla-surface border border-galla-line text-galla-ink hover:border-galla-teal/40 hover:text-galla-teal transition-colors shrink-0"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back</span>
          </Link>
        </div>
      </header>

      <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12 space-y-8">
        {/* Hero Header */}
        <section className="space-y-4 border-b border-galla-line pb-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-galla-surface border border-galla-line text-[12px] font-semibold text-galla-teal">
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>{document.eyebrow}</span>
            </span>

            <span className="text-[12px] font-mono text-galla-ink-soft">
              Effective: {document.effectiveDate} &middot; Updated: {document.lastUpdated}
            </span>
          </div>

          <h1 className="text-[32px] sm:text-[44px] font-bold tracking-[-0.03em] leading-[1.08] text-galla-ink">
            {document.title}{" "}
            <span className="font-display italic font-normal text-galla-teal">
              {document.highlight}
            </span>
          </h1>

          <p className="text-[15px] sm:text-[16px] leading-relaxed text-galla-ink-soft max-w-3xl">
            {document.subtitle}
          </p>

          {/* Mobile Quick Tabs */}
          <div className="flex md:hidden flex-wrap gap-1.5 pt-1">
            {LEGAL_NAV_LINKS.map((link) => {
              const isActive = link.href === document.slug;
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  className={`px-3 py-1.5 rounded-full text-[12px] font-medium border transition-colors ${
                    isActive
                      ? "bg-galla-ink text-white border-galla-ink"
                      : "bg-galla-surface text-galla-ink-soft border-galla-line hover:text-galla-ink"
                  }`}
                >
                  {link.label}
                </Link>
              );
            })}
          </div>
        </section>

        {/* Key Takeaways Card */}
        <section className="rounded-[12px] bg-galla-surface border border-galla-line p-5 sm:p-6 shadow-2xs space-y-3">
          <div className="text-[12px] font-semibold uppercase tracking-wider text-galla-ink-soft">
            At a Glance
          </div>
          <ul className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {document.summaryPoints.map((point) => (
              <li
                key={point}
                className="flex items-start gap-2 rounded-[8px] bg-galla-paper/70 border border-galla-line/70 p-3 text-[13px] leading-snug text-galla-ink"
              >
                <CheckCircle2 className="h-4 w-4 text-galla-teal shrink-0 mt-0.5" />
                <span>{point}</span>
              </li>
            ))}
          </ul>
        </section>

        {/* Table of Contents + Legal Body */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <aside className="lg:col-span-4 lg:sticky lg:top-24 rounded-[12px] bg-galla-surface border border-galla-line p-4 sm:p-5 space-y-3">
            <div className="text-[12px] font-semibold text-galla-ink">Contents</div>
            <nav aria-label="Section links" className="space-y-1">
              {document.sections.map((section) => (
                <a
                  key={section.id}
                  href={`#${section.id}`}
                  className="block rounded-[6px] px-2.5 py-1.5 text-[13px] text-galla-ink-soft hover:text-galla-ink hover:bg-galla-paper transition-colors"
                >
                  {section.title}
                </a>
              ))}
            </nav>

            <div className="pt-3 border-t border-galla-line/80 space-y-1.5 text-[12px] text-galla-ink-soft">
              <div className="font-semibold text-galla-ink">
                {GALLA_LEGAL_ENTITY.firmName}
              </div>
              <div>{GALLA_LEGAL_ENTITY.legalForm}</div>
              <a
                href={`mailto:${GALLA_LEGAL_ENTITY.contactEmail}`}
                className="inline-flex items-center gap-1.5 text-galla-teal hover:underline font-medium pt-0.5"
              >
                <Mail className="h-3.5 w-3.5" />
                <span>{GALLA_LEGAL_ENTITY.contactEmail}</span>
              </a>
            </div>
          </aside>

          <article className="lg:col-span-8 space-y-6">
            {document.sections.map((section) => (
              <section
                key={section.id}
                id={section.id}
                className="scroll-mt-20 rounded-[12px] bg-galla-surface border border-galla-line p-5 sm:p-6 space-y-3.5 shadow-2xs"
              >
                <h2 className="text-[18px] sm:text-[20px] font-bold tracking-[-0.015em] text-galla-ink">
                  {section.title}
                </h2>

                {section.callout && (
                  <div className="rounded-[8px] bg-galla-teal-soft/50 border border-galla-teal/25 p-3.5 space-y-1">
                    <div className="text-[13px] font-semibold text-galla-ink">
                      {section.callout.title}
                    </div>
                    <p className="text-[13.5px] leading-relaxed text-galla-ink-soft">
                      {section.callout.text}
                    </p>
                  </div>
                )}

                {section.paragraphs?.map((para, idx) => (
                  <p
                    key={idx}
                    className="text-[14px] sm:text-[14.5px] leading-relaxed text-galla-ink-soft"
                  >
                    {para}
                  </p>
                ))}

                {section.bullets && (
                  <ul className="space-y-2.5 pt-0.5">
                    {section.bullets.map((bullet, idx) => (
                      <li
                        key={idx}
                        className="flex items-start gap-2.5 text-[14px] leading-relaxed text-galla-ink-soft"
                      >
                        <span className="h-1.5 w-1.5 rounded-full bg-galla-teal shrink-0 mt-2" />
                        <span>
                          {bullet.label && (
                            <strong className="font-semibold text-galla-ink">
                              {bullet.label}:{" "}
                            </strong>
                          )}
                          {bullet.text}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            ))}
          </article>
        </div>
      </main>

      {/* Footer */}
      <footer className="border-t border-galla-line bg-galla-surface/70 mt-8">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-6 flex flex-col sm:flex-row items-center justify-between gap-3 text-[12px] text-galla-ink-soft">
          <span>
            &copy; {new Date().getFullYear()} {GALLA_LEGAL_ENTITY.brandName} &middot;{" "}
            <a
              href={GALLA_LEGAL_ENTITY.parentUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-galla-teal hover:underline"
            >
              {GALLA_LEGAL_ENTITY.firmName} ({GALLA_LEGAL_ENTITY.legalForm})
            </a>
          </span>

          <div className="flex flex-wrap items-center gap-4">
            {LEGAL_NAV_LINKS.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                className={`hover:text-galla-ink transition-colors inline-flex items-center gap-1 ${
                  link.href === document.slug ? "font-semibold text-galla-ink" : ""
                }`}
              >
                <span>{link.label}</span>
              </Link>
            ))}
            <a
              href={`mailto:${GALLA_LEGAL_ENTITY.contactEmail}`}
              className="inline-flex items-center gap-1 text-galla-teal hover:underline font-medium"
            >
              <span>Contact</span>
              <ArrowUpRight className="h-3 w-3" />
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
