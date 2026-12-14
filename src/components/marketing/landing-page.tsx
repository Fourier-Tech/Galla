import Link from "next/link";
import {
  ArrowRight,
  BookOpen,
  CalendarClock,
  Check,
  HelpCircle,
  Layers,
  MessageSquareText,
  PackageCheck,
  ReceiptIndianRupee,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Truck,
} from "lucide-react";
import { ContactModalButton } from "@/components/marketing/contact-modal-button";
import {
  FaqAccordion,
  InteractiveCounterShowcase,
} from "@/components/marketing/interactive-counter-showcase";
import {
  MarketingFooter,
  MarketingHeader,
} from "@/components/marketing/marketing-shell";
import {
  buildFaqJsonLd,
  buildSoftwareAppJsonLd,
  ORGANIZATION_JSONLD,
  SALON_GUIDES,
  SOLUTION_LINKS,
  WEBSITE_JSONLD,
} from "@/lib/seo/marketing-data";

const MARQUEE_ITEMS = [
  "Counter Billing",
  "Digital Client Bills",
  "Advance Deposits",
  "Customer Khata",
  "Sealed vs In-Use Stock",
  "GST Purchase Bills",
  "WhatsApp Alerts & Reviews",
  "Dual-PIN Privacy",
  "Refund & Replacement Ledger",
];

const SECONDARY_CAPABILITIES = [
  {
    num: "01",
    icon: MessageSquareText,
    title: "WhatsApp, Digital Bills & Reviews",
    summary:
      "One-tap booking & pickup alerts, shareable digital receipts with completed-order Google review links, plus optional WABA offer broadcasts.",
  },
  {
    num: "02",
    icon: Truck,
    title: "Supplier Bills & Replacements",
    summary:
      "Track wholesale POs with CGST/SGST/IGST, dealer credit balances, and defective stock replacement settlements.",
  },
  {
    num: "03",
    icon: ShieldCheck,
    title: "Dual-PIN Access",
    summary:
      "Staff run billing smoothly while margins and historical owner analytics stay behind a 6-digit Owner PIN.",
  },
  {
    num: "04",
    icon: Smartphone,
    title: "Any Screen Size + PWA",
    summary:
      "Crafted views for phone, tablet, and counter desktop with instant home-screen app support.",
  },
];

const WORKFLOW_STEPS = [
  {
    step: "01",
    icon: SlidersHorizontal,
    title: "Try Before Onboarding",
    summary:
      "Test services, combo packages, retail stock & PINs inside a guided trial workspace built for your shop.",
  },
  {
    step: "02",
    icon: ReceiptIndianRupee,
    title: "Run the Counter",
    summary:
      "Split Cash/UPI/Card bills, advance deposits, digital client receipts & one-tap WhatsApp nudges.",
  },
  {
    step: "03",
    icon: MessageSquareText,
    title: "Close With Clarity",
    summary:
      "Accurate daily cash tally, backbar product cost, dealer dues & repeat client insights.",
  },
];

const FAQS = [
  {
    question: "Why choose Galla as your salon management software?",
    answer:
      "Built as the best salon management software workflow for busy Indian beauty parlours and unisex salons, Galla by FourierTech handles counter billing, advance bookings, customer khata dues, sealed vs. in-use inventory, digital client receipts, supplier GST bills, WhatsApp alerts, and Dual-PIN owner analytics in one place.",
  },
  {
    question: "Can we test Galla on a trial before full onboarding?",
    answer:
      "Yes. Request a guided walkthrough via Book Free Trial or email galla.contact@fouriertech.in. We provision an isolated trial workspace so you and your staff can test real counter bills before full onboarding.",
  },
  {
    question: "Can staff run billing without seeing owner profits?",
    answer:
      "Yes. Dual-PIN access lets staff create bills, track customers, and manage stock while historical analytics, margins, and salon settings remain locked behind your 6-digit Owner PIN.",
  },
  {
    question: "How does split retail and backbar stock work?",
    answer:
      "Galla separates sealed retail units (for walk-in sales) from opened in-use backbar units consumed during salon treatments, automatically logging internal usage expenses at purchase cost.",
  },
  {
    question: "Does Galla generate digital customer bills and Google review links?",
    answer:
      "Yes. Salons enabled with the Digital Bills & Reviews add-on can generate tokenized digital receipts for advances or completed orders and send WhatsApp review invites linked straight to Google Maps.",
  },
  {
    question: "How do WhatsApp reminders and Offer Broadcasts work?",
    answer:
      "Daily booking reminders, out-of-stock pickup reschedules, and due alerts open prewritten WhatsApp chats in one tap at zero extra API fee. Owner-only promotional broadcasts connect optionally via your salon's own Meta WhatsApp Business Account.",
  },
  {
    question: "Does Galla track supplier GST purchase bills and expenses?",
    answer:
      "Yes. Record dealer stock-in invoices with CGST, SGST, or IGST breakdowns, manage supplier credit and pending bills, settle defective replacements, and track salon expenses alongside product margins.",
  },
  {
    question: "Does Galla work on mobile phones and tablets?",
    answer:
      "Yes. Galla adapts cleanly to Android phones, iPhones, iPads, Macs, and Windows PCs with dedicated touch card layouts and PWA home-screen installation.",
  },
];

const STRUCTURED_DATA = [
  WEBSITE_JSONLD,
  ORGANIZATION_JSONLD,
  buildSoftwareAppJsonLd(MARQUEE_ITEMS),
  buildFaqJsonLd(FAQS),
];

export function LandingPage() {
  return (
    <div className="min-h-screen overflow-x-clip bg-galla-paper text-galla-ink flex flex-col selection:bg-galla-teal/15 selection:text-galla-ink">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(STRUCTURED_DATA) }}
      />

      <MarketingHeader activeHref="/" />

      <main id="top" className="flex-1">
        {/* Breathable Editorial Hero */}
        <section className="relative overflow-hidden">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-28 right-[-8%] h-[300px] w-[300px] sm:h-[380px] sm:w-[380px] rounded-full bg-galla-teal/7 blur-3xl"
          />

          <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-8 pb-10 sm:pt-16 sm:pb-20 lg:pt-20 lg:pb-24 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center">
            <div className="lg:col-span-6 space-y-4 sm:space-y-6">
              <div className="inline-flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-3 py-1 rounded-full bg-galla-surface border border-galla-line text-galla-ink-soft text-[11px] sm:text-[12px] font-semibold shadow-2xs">
                <Sparkles className="h-3 w-3 sm:h-3.5 sm:w-3.5 text-galla-teal" />
                <span>Salon Operating System</span>
              </div>

              <h1 className="text-[30px] sm:text-[48px] lg:text-[52px] font-bold tracking-[-0.03em] leading-[1.08] text-galla-ink">
                Calm, complete control for your{" "}
                <span className="font-display italic font-normal text-galla-teal">
                  salon counter.
                </span>
              </h1>

              <p className="text-[15px] sm:text-[18px] leading-relaxed text-galla-ink-soft max-w-md">
                Salon &amp; beauty parlour management software for counter billing, advance bookings, customer khata dues, and split inventory.
              </p>

              <div className="flex flex-wrap items-center gap-2.5 sm:gap-3 pt-1">
                <ContactModalButton
                  subject="Start Free Trial Before Onboarding — Galla Salon Software"
                  className="group inline-flex items-center gap-2 bg-galla-teal hover:opacity-95 text-white text-[13px] sm:text-[14px] font-semibold px-5 py-2.5 sm:px-6 sm:py-3 rounded-full shadow-sm transition-all"
                >
                  <span>Start Free Trial</span>
                  <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5" />
                </ContactModalButton>
                <Link
                  href="/free-trial"
                  className="inline-flex items-center gap-2 bg-galla-surface hover:bg-galla-paper border border-galla-line text-galla-ink text-[13px] sm:text-[14px] font-semibold px-4 py-2.5 sm:px-5 sm:py-3 rounded-full shadow-2xs transition-colors"
                >
                  <span>Try Before Onboarding</span>
                </Link>
              </div>

              <div className="pt-3 sm:pt-4 border-t border-galla-line/80 flex flex-wrap items-center gap-x-4 sm:gap-x-6 gap-y-1.5 text-[12px] sm:text-[14px] text-galla-ink-soft">
                <span className="inline-flex items-center gap-1.5">
                  <Smartphone className="h-3.5 w-3.5 sm:h-4 sm:w-4 text-galla-sage" />
                  <span>Phone · Tablet · Desktop</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <ShieldCheck className="h-3.5 w-3.5 sm:h-4 sm:w-4 text-galla-sage" />
                  <span>Dual-PIN Privacy</span>
                </span>
              </div>
            </div>

            <div className="hidden lg:block lg:col-span-6">
              <InteractiveCounterShowcase />
            </div>
          </div>
        </section>

        {/* Minimal Capability Marquee */}
        <div className="galla-marquee-wrap border-y border-galla-line bg-galla-surface py-2.5 sm:py-3.5 overflow-hidden select-none">
          <div className="galla-marquee-track flex w-max items-center gap-5 sm:gap-8">
            {[...MARQUEE_ITEMS, ...MARQUEE_ITEMS].map((item, idx) => (
              <span
                key={`${item}-${idx}`}
                aria-hidden={idx >= MARQUEE_ITEMS.length}
                className="inline-flex items-center gap-2 sm:gap-3 text-[12px] sm:text-[14px] font-medium text-galla-ink-soft whitespace-nowrap"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-galla-teal/60" />
                <span>{item}</span>
              </span>
            ))}
          </div>
        </div>

        {/* Focused Editorial Bento */}
        <section id="features" className="scroll-mt-14 sm:scroll-mt-16 py-10 sm:py-20 lg:py-24">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6 sm:space-y-12">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-2 sm:gap-4">
              <div className="max-w-xl space-y-1 sm:space-y-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] sm:text-[12px] font-semibold uppercase tracking-wider text-galla-teal">
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>Capabilities</span>
                </span>
                <h2 className="text-[22px] sm:text-[30px] font-bold tracking-tight text-galla-ink">
                  Built around real parlour habits
                </h2>
              </div>
              <p className="text-[13px] sm:text-[14px] text-galla-ink-soft max-w-xs">
                Clutter-free tools that match how reception and owners work every day.
              </p>
            </div>

            {/* Row 1: Two Visual Spotlights */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5">
              <article className="lg:col-span-7 bg-galla-surface border border-galla-line rounded-[12px] sm:rounded-[14px] p-4 sm:p-8 flex flex-col justify-between gap-4 sm:gap-6 hover:border-galla-teal/35 transition-colors shadow-2xs">
                <div className="space-y-1.5 sm:space-y-2 max-w-md">
                  <div className="inline-flex items-center gap-1.5 sm:gap-2 text-[11px] sm:text-[12px] font-semibold text-galla-teal">
                    <ReceiptIndianRupee className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                    <span>Counter &amp; Khata</span>
                  </div>
                  <h3 className="text-[16px] sm:text-[18px] font-bold text-galla-ink">
                    Billing, Deposits &amp; Customer Dues
                  </h3>
                  <p className="text-[13px] sm:text-[14px] leading-relaxed text-galla-ink-soft">
                    Services, retail, and packages in one bill—with Cash, UPI &amp; Card splits and clear due dates.
                  </p>
                </div>

                <div className="grid grid-cols-3 gap-2 sm:gap-3">
                  {[
                    { icon: ReceiptIndianRupee, title: "Split Pay", sub: "Cash · UPI · Card" },
                    { icon: CalendarClock, title: "Bookings", sub: "Due alerts" },
                    { icon: Check, title: "Fast Settle", sub: "Clears dues" },
                  ].map((chip) => {
                    const Icon = chip.icon;
                    return (
                      <div
                        key={chip.title}
                        className="rounded-[8px] sm:rounded-[10px] border border-galla-line bg-galla-paper/60 p-2.5 sm:p-3.5 space-y-0.5 sm:space-y-1 min-w-0"
                      >
                        <Icon className="h-3.5 w-3.5 sm:h-4 sm:w-4 text-galla-teal" />
                        <div className="text-[12px] sm:text-[14px] font-semibold text-galla-ink leading-tight">
                          {chip.title}
                        </div>
                        <div className="text-[11px] sm:text-[12px] text-galla-ink-soft leading-snug">
                          {chip.sub}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </article>

              <article className="lg:col-span-5 bg-galla-surface border border-galla-line rounded-[12px] sm:rounded-[14px] p-4 sm:p-8 flex flex-col justify-between gap-4 sm:gap-6 hover:border-galla-teal/35 transition-colors shadow-2xs">
                <div className="space-y-1.5 sm:space-y-2">
                  <div className="inline-flex items-center gap-1.5 sm:gap-2 text-[11px] sm:text-[12px] font-semibold text-galla-teal">
                    <PackageCheck className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                    <span>Split Inventory</span>
                  </div>
                  <h3 className="text-[16px] sm:text-[18px] font-bold text-galla-ink">
                    Retail Boxes vs Backbar In-Use
                  </h3>
                  <p className="text-[13px] sm:text-[14px] leading-relaxed text-galla-ink-soft">
                    Keep sellable retail stock separate from opened units consumed in treatments.
                  </p>
                </div>

                <div className="rounded-[8px] sm:rounded-[10px] border border-galla-line bg-galla-paper/60 p-3 sm:p-4 space-y-2.5 sm:space-y-3">
                  <div className="flex items-center justify-between text-[11px] sm:text-[12px]">
                    <span className="font-medium text-galla-ink-soft">Retail Sealed</span>
                    <span className="font-semibold text-galla-ink">Batch Tracked</span>
                  </div>
                  <div className="h-1.5 sm:h-2 rounded-full bg-galla-line overflow-hidden">
                    <div className="h-full w-3/4 rounded-full bg-galla-teal" />
                  </div>
                  <div className="flex items-center justify-between text-[11px] sm:text-[12px]">
                    <span className="font-medium text-galla-ink-soft">In-Use Units</span>
                    <span className="font-semibold text-galla-sage">Auto Deducted</span>
                  </div>
                  <div className="h-1.5 sm:h-2 rounded-full bg-galla-line overflow-hidden">
                    <div className="h-full w-2/5 rounded-full bg-galla-sage" />
                  </div>
                </div>
              </article>
            </div>

            {/* Row 2: Clean 1px Architectural Grid */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-galla-line border border-galla-line rounded-[12px] sm:rounded-[14px] overflow-hidden shadow-2xs">
              {SECONDARY_CAPABILITIES.map((item) => {
                const Icon = item.icon;
                return (
                  <article
                    key={item.title}
                    className="bg-galla-surface p-3.5 sm:p-6 space-y-2.5 sm:space-y-4"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-display italic text-[22px] sm:text-[30px] leading-none text-galla-teal/85">
                        {item.num}
                      </span>
                      <span className="h-7 w-7 sm:h-9 sm:w-9 rounded-[6px] sm:rounded-[8px] bg-galla-teal-soft border border-galla-teal/15 text-galla-teal flex items-center justify-center">
                        <Icon className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                      </span>
                    </div>
                    <div className="space-y-1">
                      <h3 className="text-[14px] sm:text-[16px] font-bold text-galla-ink leading-snug">
                        {item.title}
                      </h3>
                      <p className="text-[12px] sm:text-[14px] leading-snug sm:leading-relaxed text-galla-ink-soft">
                        {item.summary}
                      </p>
                    </div>
                  </article>
                );
              })}
            </div>

            {/* Dedicated Solution Deep Dives */}
            <div className="pt-2 space-y-4">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <h3 className="text-[16px] sm:text-[18px] font-bold text-galla-ink">
                  Explore Galla by workflow
                </h3>
                <Link
                  href="/free-trial"
                  className="text-[13px] font-semibold text-galla-teal hover:underline inline-flex items-center gap-1"
                >
                  <span>Test in a Free Trial</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {SOLUTION_LINKS.map((sol) => (
                  <Link
                    key={sol.href}
                    href={sol.href}
                    className="group rounded-[10px] border border-galla-line bg-galla-surface p-4 space-y-1.5 hover:border-galla-teal/40 transition-colors shadow-2xs"
                  >
                    <div className="flex items-center justify-between gap-2 text-[14px] font-bold text-galla-ink group-hover:text-galla-teal">
                      <span>{sol.label}</span>
                      <ArrowRight className="h-3.5 w-3.5 shrink-0 transition-transform group-hover:translate-x-0.5" />
                    </div>
                    <p className="text-[12.5px] text-galla-ink-soft leading-relaxed">
                      {sol.shortDesc}
                    </p>
                  </Link>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* Minimal 3-Step Workflow */}
        <section id="workflow" className="scroll-mt-14 sm:scroll-mt-16 border-t border-galla-line bg-galla-surface py-10 sm:py-20 lg:py-24">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6 sm:space-y-10">
            <div className="max-w-xl space-y-1 sm:space-y-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] sm:text-[12px] font-semibold uppercase tracking-wider text-galla-teal">
                <Layers className="h-3.5 w-3.5" />
                <span>Workflow</span>
              </span>
              <h2 className="text-[22px] sm:text-[30px] font-bold tracking-tight text-galla-ink">
                Morning setup to{" "}
                <span className="font-display italic font-normal text-galla-teal">
                  clean closing
                </span>
              </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 sm:gap-6">
              {WORKFLOW_STEPS.map((item) => {
                const Icon = item.icon;
                return (
                  <div
                    key={item.step}
                    className="group bg-galla-paper/50 border border-galla-line rounded-[12px] sm:rounded-[14px] p-4 sm:p-6 flex md:flex-col items-start md:items-stretch gap-3.5 md:gap-4 hover:border-galla-teal/35 transition-all"
                  >
                    <div className="flex items-center md:justify-between gap-2.5 shrink-0">
                      <span className="font-display italic text-[24px] sm:text-[30px] leading-none text-galla-teal">
                        {item.step}
                      </span>
                      <span className="h-8 w-8 sm:h-10 sm:w-10 rounded-[7px] sm:rounded-[8px] bg-galla-surface border border-galla-line text-galla-ink flex items-center justify-center group-hover:border-galla-teal/30 group-hover:text-galla-teal transition-colors">
                        <Icon className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                      </span>
                    </div>
                    <div className="space-y-0.5 sm:space-y-1 min-w-0">
                      <h3 className="text-[15px] sm:text-[16px] font-bold text-galla-ink leading-snug">
                        {item.title}
                      </h3>
                      <p className="text-[13px] sm:text-[14px] leading-snug sm:leading-relaxed text-galla-ink-soft">
                        {item.summary}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Quiet Accordion FAQ */}
        <section id="faq" className="scroll-mt-14 sm:scroll-mt-16 border-t border-galla-line py-10 sm:py-20 lg:py-24">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 grid grid-cols-1 lg:grid-cols-[0.75fr_1.25fr] gap-6 lg:gap-10 items-start">
            <div className="lg:sticky lg:top-24 space-y-1.5 sm:space-y-3">
              <span className="inline-flex items-center gap-1.5 text-[11px] sm:text-[12px] font-semibold uppercase tracking-wider text-galla-teal">
                <HelpCircle className="h-3.5 w-3.5" />
                <span>FAQ</span>
              </span>
              <h2 className="text-[22px] sm:text-[30px] font-bold tracking-tight text-galla-ink">
                Quick answers
              </h2>
              <p className="text-[13px] sm:text-[14px] leading-relaxed text-galla-ink-soft max-w-xs">
                Dual-PIN privacy, split stock, and device compatibility.
              </p>
            </div>

            <FaqAccordion items={FAQS} />
          </div>
        </section>

        {/* Salon Owner Guides */}
        <section className="border-t border-galla-line bg-galla-surface py-10 sm:py-16">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
            <div className="flex items-end justify-between gap-3 flex-wrap">
              <div className="space-y-1">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-galla-teal">
                  <BookOpen className="h-3.5 w-3.5" />
                  <span>Playbooks</span>
                </span>
                <h2 className="text-[22px] sm:text-[26px] font-bold tracking-tight text-galla-ink">
                  Guides for Indian salon &amp; parlour owners
                </h2>
              </div>
              <Link
                href="/guides"
                className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-galla-teal hover:underline"
              >
                <span>All Guides</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {SALON_GUIDES.map((g) => (
                <Link
                  key={g.slug}
                  href={`/guides/${g.slug}`}
                  className="group rounded-[10px] border border-galla-line bg-galla-paper/50 p-5 flex flex-col justify-between gap-3 hover:border-galla-teal/40 transition-colors"
                >
                  <div className="space-y-1.5">
                    <span className="text-[11px] font-semibold uppercase tracking-wide text-galla-teal">
                      {g.category}
                    </span>
                    <h3 className="text-[15.5px] font-bold text-galla-ink leading-snug group-hover:text-galla-teal transition-colors">
                      {g.title}
                    </h3>
                  </div>
                  <span className="inline-flex items-center gap-1 text-[12.5px] font-semibold text-galla-ink-soft group-hover:text-galla-teal">
                    <span>Read {g.readTime}</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </span>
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
