import React from "react";
import Image from "next/image";
import Link from "next/link";
import Script from "next/script";
import { ArrowUp, ArrowUpRight, Mail } from "lucide-react";
import { LEGAL_NAV_LINKS } from "@/lib/legal/policies";
import { SOLUTION_LINKS } from "@/lib/seo/marketing-data";
import { ContactModalButton } from "@/components/marketing/contact-modal-button";

export function MarketingHeader({
  activeHref,
}: {
  activeHref?: string;
}) {
  return (
    <>
      <Script
        id="gtm-datalayer"
        strategy="afterInteractive"
      >{`window.dataLayer = window.dataLayer || [];
window.dataLayer.push({ 'gtm.start': new Date().getTime(), event: 'gtm.js' });
function gtag(){dataLayer.push(arguments);}`}</Script>
      <Script
        id="gtm-script"
        src="https://www.googletagmanager.com/gtm.js?id=GTM-PC57PP3J"
        strategy="afterInteractive"
      />
      <header className="sticky top-0 z-30 bg-galla-paper/85 backdrop-blur-md border-b border-galla-line">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 h-14 sm:h-16 flex items-center justify-between gap-2 sm:gap-4">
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
          aria-label="Primary"
          className="hidden lg:flex items-center gap-1 p-1 rounded-full bg-galla-surface/80 border border-galla-line text-[13.5px] font-medium text-galla-ink-soft"
        >
          {[
            { href: "/salon-billing-software", label: "Billing" },
            { href: "/beauty-parlour-software", label: "Parlours" },
            { href: "/salon-inventory-software", label: "Inventory" },
            { href: "/whatsapp-salon-software", label: "WhatsApp" },
            { href: "/free-trial", label: "Free Trial" },
            { href: "/guides", label: "Guides" },
          ].map((item) => {
            const active = activeHref === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`px-3 py-1 rounded-full transition-colors whitespace-nowrap ${
                  active
                    ? "bg-galla-teal-soft text-galla-teal font-semibold"
                    : "hover:text-galla-ink hover:bg-galla-paper"
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        <ContactModalButton
          subject="Galla Salon Software Free Trial & Demo Request"
          className="group inline-flex items-center gap-1 sm:gap-1.5 bg-galla-ink hover:bg-galla-teal text-white text-[12px] sm:text-[13.5px] font-semibold px-3 py-1.5 sm:px-4 sm:py-2 rounded-full shadow-xs transition-all duration-200 shrink-0 whitespace-nowrap"
        >
          <span>Book Free Trial</span>
          <ArrowUpRight className="h-3.5 w-3.5 sm:h-4 sm:w-4 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
        </ContactModalButton>
      </div>
    </header>
    </>
  );
}

export function MarketingFooter() {
  return (
    <footer className="relative overflow-hidden border-t border-galla-line bg-galla-surface">
      <div
        aria-hidden="true"
        className="h-[2px] w-full bg-gradient-to-r from-transparent via-galla-teal/45 to-transparent"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none -top-24 right-[-10%] absolute h-72 w-72 rounded-full bg-galla-teal/5 blur-3xl"
      />

      <div className="relative max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-10 pb-7 sm:pt-14 sm:pb-9 space-y-8 sm:space-y-12">
        {/* Editorial Closing Statement Row */}
        <div className="pb-7 sm:pb-10 border-b border-galla-line flex flex-col md:flex-row md:items-end justify-between gap-4 sm:gap-6">
          <div className="space-y-1.5 sm:space-y-2 max-w-xl">
            <span className="text-[11px] sm:text-[12px] font-semibold text-galla-teal">
              Try Galla before full onboarding
            </span>
            <h2 className="text-[22px] sm:text-[30px] font-bold tracking-tight leading-tight text-galla-ink">
              Give your salon counter{" "}
              <span className="font-display italic font-normal text-galla-teal">
                effortless clarity.
              </span>
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 self-start md:self-auto">
            <Link
              href="/free-trial"
              className="inline-flex items-center gap-1.5 rounded-full border border-galla-line bg-galla-paper hover:bg-white text-galla-ink text-[13px] sm:text-[14px] font-semibold px-4 py-2.5 sm:px-5 sm:py-3 transition-colors"
            >
              <span>How Trial Works</span>
            </Link>
            <ContactModalButton
              subject="Galla Salon Software Trial & Walkthrough Request"
              className="group inline-flex items-center gap-2 bg-galla-ink hover:bg-galla-teal text-white text-[13px] sm:text-[14px] font-semibold px-5 py-2.5 sm:px-6 sm:py-3 rounded-full shadow-xs transition-all duration-300 shrink-0"
            >
              <span>Book Free Trial</span>
              <ArrowUpRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
            </ContactModalButton>
          </div>
        </div>

        {/* Architectural Footer Grid */}
        <div className="grid grid-cols-1 md:grid-cols-[1.2fr_1fr_1fr_1.15fr] gap-6 md:gap-8 items-start">
          {/* Brand Column */}
          <div className="space-y-2 sm:space-y-3">
            <Link href="/" className="inline-flex items-end gap-1.5 sm:gap-2 group">
              <Image
                src="/logo.png"
                alt="Galla Salon Management Software"
                width={120}
                height={40}
                className="h-6 sm:h-8 w-auto object-contain transition-transform duration-300 group-hover:scale-[1.03]"
              />
              <span className="text-[11px] sm:text-[12px] font-medium text-galla-ink-soft leading-none">
                by FourierTech
              </span>
            </Link>

            <p className="text-[13px] leading-relaxed text-galla-ink-soft max-w-xs">
              Built for modern Indian salons &amp; beauty parlours. Try your workspace before full onboarding.
            </p>
          </div>

          {/* Solutions */}
          <div className="space-y-2 sm:space-y-2.5">
            <span className="text-[12px] font-semibold text-galla-ink block">
              Solutions
            </span>
            <ul className="space-y-2 text-[13px] text-galla-ink-soft">
              {SOLUTION_LINKS.map((item) => (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    className="hover:text-galla-teal hover:underline transition-colors"
                  >
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          {/* Resources */}
          <div className="space-y-2 sm:space-y-2.5">
            <span className="text-[12px] font-semibold text-galla-ink block">
              Resources
            </span>
            <ul className="space-y-2 text-[13px] text-galla-ink-soft">
              <li>
                <Link href="/free-trial" className="hover:text-galla-teal hover:underline">
                  Free Trial &amp; Walkthrough
                </Link>
              </li>
              <li>
                <Link href="/guides" className="hover:text-galla-teal hover:underline">
                  Salon Owner Guides
                </Link>
              </li>
              <li>
                <Link href="/#faq" className="hover:text-galla-teal hover:underline">
                  Frequently Asked Questions
                </Link>
              </li>
            </ul>
          </div>

          {/* Direct Contact */}
          <div className="space-y-2 sm:space-y-3">
            <span className="text-[12px] font-semibold text-galla-ink block">
              Connect
            </span>

            <ContactModalButton
              subject="Galla Salon Software Inquiry"
              className="group w-full text-left flex items-center justify-between gap-3 p-3 sm:p-3.5 rounded-[12px] bg-galla-paper/70 border border-galla-line hover:border-galla-teal/40 hover:bg-galla-teal-soft/45 hover:-translate-y-0.5 hover:shadow-xs transition-all duration-200"
            >
              <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                <span className="h-8 w-8 sm:h-9 sm:w-9 rounded-[8px] bg-galla-teal text-white flex items-center justify-center shrink-0 transition-transform duration-200 group-hover:scale-105">
                  <Mail className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <div className="text-[13px] sm:text-[13.5px] font-semibold text-galla-ink truncate">
                    galla.contact@fouriertech.in
                  </div>
                  <div className="text-[11px] sm:text-[12px] text-galla-ink-soft">
                    Direct trial &amp; demo inquiries
                  </div>
                </div>
              </div>
              <ArrowUpRight className="h-4 w-4 text-galla-teal shrink-0 transition-transform duration-200 group-hover:translate-x-0.5" />
            </ContactModalButton>
          </div>
        </div>

        {/* Bottom Bar */}
        <div className="pt-5 sm:pt-6 border-t border-galla-line/80 flex flex-col sm:flex-row items-center justify-between gap-3 sm:gap-4">
          <div className="flex flex-col sm:flex-row items-center gap-2 sm:gap-4 text-[12px] text-galla-ink-soft text-center sm:text-left">
            <span>
              &copy; {new Date().getFullYear()} GALLA. All rights reserved |{" "}
              <a
                href="https://fouriertech.in"
                target="_blank"
                rel="noopener noreferrer"
                className="hover:text-galla-teal hover:underline transition-colors"
              >
                Built by FourierTech
              </a>
            </span>

            <nav aria-label="Legal" className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1">
              {LEGAL_NAV_LINKS.map((link) => (
                <Link
                  key={link.href}
                  href={link.href}
                  className="hover:text-galla-ink hover:underline transition-colors"
                >
                  {link.label}
                </Link>
              ))}
            </nav>
          </div>

          <a
            href="#top"
            className="group inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-galla-paper border border-galla-line text-[12px] text-galla-ink-soft hover:text-galla-ink hover:border-galla-teal/40 transition-all duration-200"
          >
            <span>Back to top</span>
            <ArrowUp className="h-3.5 w-3.5 text-galla-teal transition-transform duration-200 group-hover:-translate-y-0.5" />
          </a>
        </div>
      </div>
    </footer>
  );
}
