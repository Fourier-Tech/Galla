import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowRight,
  CheckCircle2,
  ChevronRight,
  HelpCircle,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import {
  MarketingFooter,
  MarketingHeader,
} from "@/components/marketing/marketing-shell";
import { ContactModalButton } from "@/components/marketing/contact-modal-button";
import { FaqAccordion } from "@/components/marketing/interactive-counter-showcase";
import { buildLandingMetadata } from "@/lib/seo/metadata";
import {
  buildBreadcrumbJsonLd,
  buildFaqJsonLd,
  buildSoftwareAppJsonLd,
  ORGANIZATION_JSONLD,
  SOLUTION_LINKS,
  WEBSITE_JSONLD,
} from "@/lib/seo/marketing-data";

export async function generateMetadata(): Promise<Metadata> {
  return buildLandingMetadata({
    title: "Free Salon Software Trial Before Onboarding — Book a Guided Demo",
    description:
      "Try Galla at your salon or beauty parlour before full onboarding. Test counter billing, Dual-PIN staff privacy, split inventory, digital receipts & WhatsApp reminders in a guided trial workspace.",
    path: "/free-trial",
    keywords: [
      "salon software free trial",
      "beauty parlour software demo India",
      "try salon billing software free",
      "Galla salon trial",
    ],
  });
}

const TRIAL_STEPS = [
  {
    step: "01",
    title: "Quick 15-Minute Walkthrough",
    summary:
      "Send a demo request with your salon name and contact details. We show you Galla live on phone, tablet, or desktop matching your actual counter flow.",
  },
  {
    step: "02",
    title: "Dedicated Trial Workspace Created",
    summary:
      "We provision an isolated trial workspace for your salon with your shop login and 6-digit Owner & Staff PINs—no generic shared sandbox clutter.",
  },
  {
    step: "03",
    title: "Test Live Bills & Team Comfort Before Onboarding",
    summary:
      "Add your real services, packages, and sealed vs. in-use products. Run actual daily counter checkouts and test WhatsApp alerts before committing to a plan.",
  },
];

const INCLUDED_IN_TRIAL = [
  "Counter billing with Cash, UPI & Card split settlements",
  "Advance booking deposits, due alerts & customer khata register",
  "Sealed retail vs. backbar in-use stock tracking (piece-wise)",
  "GST supplier purchase bills, dealer balances & replacements",
  "Dual-PIN security isolating Owner financial analytics from Staff",
  "One-tap WhatsApp reminders & PWA mobile/tablet/desktop access",
];

const TRIAL_FAQS = [
  {
    question: "Can we test Galla at our salon before purchasing a full plan?",
    answer:
      "Yes. Galla offers a guided trial before full onboarding so you and your reception team can run real counter workflows in an isolated workspace before deciding.",
  },
  {
    question: "Do I need a credit card or long-term contract to book a trial?",
    answer:
      "No. Simply share your salon details through Book Free Trial or email galla.contact@fouriertech.in and our team sets up your walkthrough and trial access.",
  },
  {
    question: "What happens if we want custom add-ons like Digital Client Bills or WhatsApp Offer Broadcasts?",
    answer:
      "During onboarding, your workspace is tailored strictly to the base setup and add-ons your salon chooses—so you never pay for unused bloat.",
  },
];

export default function FreeTrialPage() {
  const structuredData = [
    WEBSITE_JSONLD,
    ORGANIZATION_JSONLD,
    buildSoftwareAppJsonLd(INCLUDED_IN_TRIAL),
    buildBreadcrumbJsonLd([
      { name: "Home", path: "/" },
      { name: "Free Trial", path: "/free-trial" },
    ]),
    buildFaqJsonLd(TRIAL_FAQS),
  ];

  return (
    <div className="min-h-screen overflow-x-clip bg-galla-paper text-galla-ink flex flex-col selection:bg-galla-teal/15 selection:text-galla-ink">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }}
      />

      <MarketingHeader activeHref="/free-trial" />

      <main id="top" className="flex-1">
        <section className="relative overflow-hidden border-b border-galla-line">
          <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 pt-8 pb-12 sm:pt-14 sm:pb-16 space-y-6">
            <nav
              aria-label="Breadcrumb"
              className="flex items-center gap-1.5 text-[12px] text-galla-ink-soft"
            >
              <Link href="/" className="hover:text-galla-teal transition-colors">
                Home
              </Link>
              <ChevronRight className="h-3.5 w-3.5 opacity-60" />
              <span className="font-medium text-galla-ink">Free Trial</span>
            </nav>

            <div className="space-y-4 max-w-3xl">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-galla-surface border border-galla-line text-galla-teal text-[11.5px] font-semibold uppercase tracking-wide">
                <Sparkles className="h-3.5 w-3.5" />
                <span>Try Before Full Onboarding</span>
              </div>

              <h1 className="text-[32px] sm:text-[46px] font-bold tracking-[-0.03em] leading-[1.08] text-galla-ink">
                Test Galla at your counter{" "}
                <span className="font-display italic font-normal text-galla-teal">
                  before onboarding.
                </span>
              </h1>

              <p className="text-[15.5px] sm:text-[18px] leading-relaxed text-galla-ink-soft">
                Every salon runs differently. Instead of locking you into complex software upfront, FourierTech provisions a clean trial workspace for your shop so your staff and you can verify daily billing, inventory, and Dual-PIN privacy firsthand.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <ContactModalButton
                subject="Request Free Trial Workspace for My Salon"
                className="group inline-flex items-center gap-2 bg-galla-teal hover:opacity-95 text-white text-[14px] font-semibold px-6 py-3 rounded-full shadow-sm transition-all"
              >
                <span>Request Guided Trial</span>
                <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5" />
              </ContactModalButton>
              <span className="inline-flex items-center gap-1.5 text-[13px] text-galla-ink-soft">
                <ShieldCheck className="h-4 w-4 text-galla-sage" />
                <span>Isolated tenant setup · Zero hardware lock-in</span>
              </span>
            </div>
          </div>
        </section>

        {/* 3-Step Trial Process */}
        <section className="py-12 sm:py-16">
          <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
            <h2 className="text-[24px] sm:text-[30px] font-bold tracking-tight text-galla-ink">
              How your pre-onboarding trial works
            </h2>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-5">
              {TRIAL_STEPS.map((item) => (
                <article
                  key={item.step}
                  className="rounded-[12px] border border-galla-line bg-galla-surface p-5 sm:p-6 space-y-2.5"
                >
                  <div className="font-display italic text-[28px] leading-none text-galla-teal">
                    {item.step}
                  </div>
                  <h3 className="text-[16px] font-bold text-galla-ink">
                    {item.title}
                  </h3>
                  <p className="text-[13.5px] leading-relaxed text-galla-ink-soft">
                    {item.summary}
                  </p>
                </article>
              ))}
            </div>

            <div className="rounded-[12px] border border-galla-line bg-galla-surface p-6 space-y-4">
              <h3 className="text-[17px] font-bold text-galla-ink">
                Included to evaluate during your salon trial
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {INCLUDED_IN_TRIAL.map((point) => (
                  <div
                    key={point}
                    className="flex items-start gap-2.5 text-[13.5px] text-galla-ink"
                  >
                    <CheckCircle2 className="h-4 w-4 text-galla-sage shrink-0 mt-0.5" />
                    <span>{point}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* Trial FAQs */}
        <section className="border-y border-galla-line bg-galla-surface py-12 sm:py-16">
          <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 grid grid-cols-1 lg:grid-cols-[0.75fr_1.25fr] gap-6 lg:gap-10 items-start">
            <div className="space-y-2">
              <span className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold uppercase tracking-wider text-galla-teal">
                <HelpCircle className="h-3.5 w-3.5" />
                <span>Trial FAQ</span>
              </span>
              <h2 className="text-[22px] sm:text-[28px] font-bold tracking-tight text-galla-ink">
                Before you request a trial
              </h2>
            </div>

            <FaqAccordion items={TRIAL_FAQS} />
          </div>
        </section>

        {/* Solution Links */}
        <section className="py-12 sm:py-14">
          <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 space-y-4">
            <h2 className="text-[18px] font-bold text-galla-ink">
              Explore what Galla replaces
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
        </section>
      </main>

      <MarketingFooter />
    </div>
  );
}
