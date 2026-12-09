import Image from "next/image";
import Link from "next/link";
import { LEGAL_NAV_LINKS } from "@/lib/legal/policies";
import {
  ArrowRight,
  ArrowUp,
  ArrowUpRight,
  BarChart3,
  CalendarClock,
  Check,
  HelpCircle,
  Layers,
  Mail,
  MessageSquareText,
  PackageCheck,
  ReceiptIndianRupee,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Truck,
} from "lucide-react";
import { CANONICAL_LANDING_ORIGIN } from "@/lib/auth/hq-host";
import { ContactModalButton } from "@/components/marketing/contact-modal-button";
import {
  FaqAccordion,
  InteractiveCounterShowcase,
} from "@/components/marketing/interactive-counter-showcase";

const MARQUEE_ITEMS = [
  "Counter Billing",
  "Advance Deposits",
  "Customer Khata",
  "Sealed vs In-Use Stock",
  "GST Purchase Bills",
  "WhatsApp Alerts",
  "Dual-PIN Privacy",
  "Refund & Replacement Ledger",
];

const SECONDARY_CAPABILITIES = [
  {
    num: "01",
    icon: MessageSquareText,
    title: "WhatsApp Alerts",
    summary: "One-tap appointment and due reminders ready to send.",
  },
  {
    num: "02",
    icon: Truck,
    title: "Supplier Bills",
    summary: "Track wholesale POs, GST, deliveries, and dealer dues.",
  },
  {
    num: "03",
    icon: ShieldCheck,
    title: "Dual-PIN Access",
    summary: "Staff bill smoothly while margins stay behind owner PIN.",
  },
  {
    num: "04",
    icon: Smartphone,
    title: "Any Screen Size",
    summary: "Crafted views for phone, tablet, and counter desktop.",
  },
];

const WORKFLOW_STEPS = [
  {
    step: "01",
    icon: SlidersHorizontal,
    title: "Set Your Menu",
    summary: "Services, packages, retail boxes & supplier rates.",
  },
  {
    step: "02",
    icon: ReceiptIndianRupee,
    title: "Run the Counter",
    summary: "Bill splits, advance deposits & one-tap WhatsApp nudges.",
  },
  {
    step: "03",
    icon: BarChart3,
    title: "Close With Clarity",
    summary: "Daily register balance, product cost & client retention.",
  },
];

const FAQS = [
  {
    question: "What is Galla salon management software?",
    answer:
      "Galla by FourierTech is cloud salon and parlour software for counter billing, advance bookings, customer dues tracking, sealed vs in-use inventory, supplier bills, and owner analytics.",
  },
  {
    question: "Can staff run billing without seeing owner profits?",
    answer:
      "Yes. Dual-PIN access lets staff create bills and manage bookings while analytics, margins, and salon settings remain locked behind the owner PIN.",
  },
  {
    question: "How does split retail and backbar stock work?",
    answer:
      "Galla separates sealed boxes for sale from opened in-use units consumed during services, preventing untracked stock leakage.",
  },
  {
    question: "Does Galla work on mobile phones and tablets?",
    answer:
      "Yes. Galla adapts cleanly to phones, tablets, and desktops with dedicated touch card layouts and PWA home-screen support.",
  },
  {
    question: "Does Galla track supplier GST purchase bills and expenses?",
    answer:
      "Yes. Record dealer stock-in invoices with CGST, SGST, or IGST breakdowns, manage supplier credit and pending bills, and track salon expenses alongside product margins.",
  },
  {
    question: "How do salons get onboarded?",
    answer:
      "Click Book Demo to send your salon details or email galla.contact@fouriertech.in. Our team provisions your workspace directly after a quick walkthrough.",
  },
];

const STRUCTURED_DATA = [
  {
    "@context": "https://schema.org",
    "@type": "WebSite",
    "@id": `${CANONICAL_LANDING_ORIGIN}/#website`,
    name: "Galla",
    alternateName: ["Galla Salon Software", "Galla by FourierTech"],
    url: CANONICAL_LANDING_ORIGIN,
    inLanguage: "en-IN",
  },
  {
    "@context": "https://schema.org",
    "@type": "Organization",
    "@id": "https://fouriertech.in/#organization",
    name: "FourierTech",
    url: "https://fouriertech.in",
    logo: `${CANONICAL_LANDING_ORIGIN}/logo.png`,
    email: "galla.contact@fouriertech.in",
    areaServed: "IN",
  },
  {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    "@id": `${CANONICAL_LANDING_ORIGIN}/#software`,
    name: "Galla",
    alternateName: "Galla Salon & Parlour Management Software",
    applicationCategory: "BusinessApplication",
    applicationSubCategory: "Salon & Beauty Parlour Management Software",
    operatingSystem: "Web, Android, iOS, Windows, macOS",
    inLanguage: "en-IN",
    url: CANONICAL_LANDING_ORIGIN,
    screenshot: `${CANONICAL_LANDING_ORIGIN}/opengraph-image`,
    description:
      "Salon and beauty parlour management software in India for counter billing, advance bookings, customer khata dues, sealed vs in-use inventory tracking, WhatsApp alerts, supplier GST bills, and owner financial analytics.",
    featureList: MARQUEE_ITEMS,
    publisher: {
      "@id": "https://fouriertech.in/#organization",
    },
    offers: {
      "@type": "Offer",
      priceCurrency: "INR",
      availability: "https://schema.org/InStock",
    },
  },
  {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: FAQS.map((item) => ({
      "@type": "Question",
      name: item.question,
      acceptedAnswer: {
        "@type": "Answer",
        text: item.answer,
      },
    })),
  },
];

export function LandingPage() {
  return (
    <div className="min-h-screen overflow-x-clip bg-galla-paper text-galla-ink flex flex-col selection:bg-galla-teal/15 selection:text-galla-ink">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(STRUCTURED_DATA) }}
      />

      {/* Sticky Editorial Top Bar */}
      <header className="sticky top-0 z-30 bg-galla-paper/85 backdrop-blur-md border-b border-galla-line">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 h-14 sm:h-16 flex items-center justify-between gap-2 sm:gap-4">
          <a href="#top" className="flex items-end gap-1.5 sm:gap-2 min-w-0 shrink group">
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
          </a>

          <nav className="hidden md:flex items-center gap-1 p-1 rounded-full bg-galla-surface/80 border border-galla-line text-[14px] font-medium text-galla-ink-soft">
            <a
              href="#features"
              className="px-3.5 py-1 rounded-full hover:text-galla-ink hover:bg-galla-paper transition-colors"
            >
              Capabilities
            </a>
            <a
              href="#workflow"
              className="px-3.5 py-1 rounded-full hover:text-galla-ink hover:bg-galla-paper transition-colors"
            >
              Workflow
            </a>
            <a
              href="#faq"
              className="px-3.5 py-1 rounded-full hover:text-galla-ink hover:bg-galla-paper transition-colors"
            >
              FAQ
            </a>
          </nav>

          <ContactModalButton
            subject="Galla Salon Software Demo Request"
            className="group inline-flex items-center gap-1 sm:gap-1.5 bg-galla-ink hover:bg-galla-teal text-white text-[12px] sm:text-[14px] font-semibold px-3 py-1.5 sm:px-4 sm:py-2 rounded-full shadow-xs transition-all duration-200 shrink-0 whitespace-nowrap"
          >
            <span>Book Demo</span>
            <ArrowUpRight className="h-3.5 w-3.5 sm:h-4 sm:w-4 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
          </ContactModalButton>
        </div>
      </header>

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
                  subject="Get Started with Galla Salon Software"
                  className="group inline-flex items-center gap-2 bg-galla-teal hover:opacity-95 text-white text-[13px] sm:text-[14px] font-semibold px-5 py-2.5 sm:px-6 sm:py-3 rounded-full shadow-sm transition-all"
                >
                  <span>Book Demo</span>
                  <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5" />
                </ContactModalButton>
                <a
                  href="#features"
                  className="inline-flex items-center gap-2 bg-galla-surface hover:bg-galla-paper border border-galla-line text-galla-ink text-[13px] sm:text-[14px] font-semibold px-4 py-2.5 sm:px-5 sm:py-3 rounded-full shadow-2xs transition-colors"
                >
                  <span>Explore Platform</span>
                </a>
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
      </main>

      {/* Light Editorial Signature Footer */}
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
                Ready for a walkthrough?
              </span>
              <h2 className="text-[22px] sm:text-[30px] font-bold tracking-tight leading-tight text-galla-ink">
                Give your salon counter{" "}
                <span className="font-display italic font-normal text-galla-teal">
                  effortless clarity.
                </span>
              </h2>
            </div>

            <ContactModalButton
              subject="Galla Salon Software Demo Request"
              className="group inline-flex items-center gap-2 bg-galla-ink hover:bg-galla-teal text-white text-[13px] sm:text-[14px] font-semibold px-5 py-2.5 sm:px-6 sm:py-3.5 rounded-full shadow-xs transition-all duration-300 shrink-0 self-start md:self-auto"
            >
              <span>Book Demo</span>
              <ArrowUpRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
            </ContactModalButton>
          </div>

          {/* Architectural Footer Grid */}
          <div className="grid grid-cols-1 md:grid-cols-[1.4fr_0.85fr_1.15fr] gap-6 md:gap-10 items-start">
            {/* Brand Column */}
            <div className="space-y-2 sm:space-y-3.5">
              <a href="#top" className="inline-flex items-end gap-1.5 sm:gap-2 group">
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
              </a>

              <p className="text-[13px] sm:text-[14px] leading-relaxed text-galla-ink-soft max-w-xs">
                Built for modern salons &amp; beauty parlours.
              </p>
            </div>

            {/* Minimal Navigation */}
            <div className="space-y-2 sm:space-y-3">
              <span className="text-[12px] font-semibold text-galla-ink block">
                Navigate
              </span>
              <ul className="flex flex-wrap gap-x-5 gap-y-2 md:block md:space-y-2.5 text-[13px] sm:text-[14px] text-galla-ink-soft">
                {[
                  { href: "#features", label: "Capabilities" },
                  { href: "#workflow", label: "Workflow" },
                  { href: "#faq", label: "FAQ" },
                ].map((link) => (
                  <li key={link.href}>
                    <a
                      href={link.href}
                      className="group inline-flex items-center gap-1.5 hover:text-galla-ink transition-colors"
                    >
                      <span className="transition-transform duration-200 group-hover:translate-x-1">
                        {link.label}
                      </span>
                      <ArrowUpRight className="hidden md:inline-block h-3.5 w-3.5 text-galla-teal opacity-0 -translate-x-1 transition-all duration-200 group-hover:opacity-100 group-hover:translate-x-0" />
                    </a>
                  </li>
                ))}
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
                    <div className="text-[13px] sm:text-[14px] font-semibold text-galla-ink truncate">
                      galla.contact@fouriertech.in
                    </div>
                    <div className="text-[11px] sm:text-[12px] text-galla-ink-soft">
                      Direct team &amp; demo inquiries
                    </div>
                  </div>
                </div>
                <ArrowRight className="h-4 w-4 text-galla-teal shrink-0 transition-transform duration-200 group-hover:translate-x-1" />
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
    </div>
  );
}
