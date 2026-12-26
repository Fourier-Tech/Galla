import Link from "next/link";
import {
  ArrowRight,
  Check,
  GraduationCap,
  HelpCircle,
  Layers,
  MessageSquareText,
  ReceiptIndianRupee,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Store,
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
  WEBSITE_JSONLD,
} from "@/lib/seo/marketing-data";

const MARQUEE_ITEMS = [
  "Counter Billing (Cash · UPI · Card)",
  "Advance Bookings & Customer Dues",
  "Retail vs In-Use Stock",
  "Galla Academy & Batches",
  "Telegram AI Owner Bot",
  "Digital Client Bills & Reviews",
  "WhatsApp Offer Broadcasts",
  "Dual-PIN Owner Privacy",
];

const CORE_WORKSPACES = [
  {
    icon: Store,
    badge: "Workspace 01",
    title: "Salon Shop",
    subtitle: "Everything your reception desk & owner need daily.",
    points: [
      "Fast billing for services, retail products & packages (Cash, UPI, Card splits)",
      "Advance bookings, overdue alerts & customer khata dues",
      "Separate retail boxes from in-use salon stock + supplier GST bills",
      "Dual-PIN privacy: staff bill freely while profits stay locked for the owner",
    ],
  },
  {
    icon: GraduationCap,
    badge: "Workspace 02",
    title: "Galla Academy",
    subtitle: "Use Academy on its own, or alongside your Salon Shop.",
    points: [
      "Create courses, batches & daily class schedules cleanly",
      "Manage student admissions across multiple batches",
      "Track fee installments, collected totals & pending student dues",
      "Separate tutors, academy expenses & batch P&L with 1-click Shop switch",
    ],
  },
];

const ADDONS = [
  {
    num: "01",
    badge: "New Feature",
    icon: Send,
    title: "Telegram Owner AI Bot",
    summary:
      "Ask questions by text or voice note anytime on Telegram—get instant live numbers for today's counter, low stock, advance bookings, dues & academy. Strictly read-only.",
  },
  {
    num: "02",
    badge: "Marketing",
    icon: MessageSquareText,
    title: "WhatsApp Broadcasts",
    summary:
      "Send festival greetings, posters & promotional offers to Favourites or Top Spenders using your own WhatsApp Business Account, plus 1-tap client reminders.",
  },
  {
    num: "03",
    badge: "Customer Experience",
    icon: ReceiptIndianRupee,
    title: "Digital Bills & Google Reviews",
    summary:
      "Share clean digital receipts on WhatsApp for advances and completed orders—alongside a direct Google Review link to grow 5-star reviews.",
  },
];

const WORKFLOW_STEPS = [
  {
    step: "01",
    icon: SlidersHorizontal,
    title: "Choose Your Setup",
    summary:
      "Start with a guided trial for Salon Shop only, Academy only, or both together.",
  },
  {
    step: "02",
    icon: ReceiptIndianRupee,
    title: "Run Daily Operations",
    summary:
      "Manage counter bills, stock & student batches cleanly on phone, tablet, or desktop.",
  },
  {
    step: "03",
    icon: Send,
    title: "Stay Updated Anywhere",
    summary:
      "Check closed accounts behind your Owner PIN or ask your Telegram Bot on the go.",
  },
];

const FAQS = [
  {
    question: "Can we use Salon Shop only, Academy only, or both together?",
    answer:
      "Yes. Galla offers Salon Shop, Galla Academy, or a combined Shop + Academy workspace with a single login and 1-click switch—so you only pay for what you use.",
  },
  {
    question: "How does the Telegram Owner AI Bot work?",
    answer:
      "Owners link their private Telegram account in 10 seconds from Galla Profile. You can send text or voice notes anytime for today's counter, stock, advance orders, customer dues, or academy batches. It is strictly read-only and never adds, edits, or deletes data.",
  },
  {
    question: "Can staff run billing without seeing owner profits?",
    answer:
      "Yes. Staff can handle daily billing, bookings, stock, and customers smoothly while profit margins, historical analytics, and settings remain locked behind your 6-digit Owner PIN.",
  },
  {
    question: "How does split retail and in-use stock work?",
    answer:
      "Galla keeps sealed retail products (for customer sales) separate from opened bottles used inside treatments, preventing stock mix-ups and tracking real product costs.",
  },
  {
    question: "How do Digital Client Bills, Google Reviews & WhatsApp Broadcasts work?",
    answer:
      "These optional add-ons let you share tokenized digital bill links on WhatsApp, collect Google reviews automatically after completed orders, and send festival or offer campaigns via your own WhatsApp Business Account.",
  },
  {
    question: "Can we test Galla on a free trial before paying?",
    answer:
      "Yes. Book a free trial via the button above or email galla.contact@fouriertech.in and we will set up a trial workspace tailored to your salon or academy.",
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
        {/* Clean Editorial Hero */}
        <section className="relative overflow-hidden">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-28 right-[-8%] h-[300px] w-[300px] sm:h-[380px] sm:w-[380px] rounded-full bg-galla-teal/7 blur-3xl"
          />

          <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-8 pb-10 sm:pt-14 sm:pb-16 lg:pt-20 lg:pb-20 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center">
            <div className="lg:col-span-6 space-y-4 sm:space-y-6">
              <div className="inline-flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-3 py-1 rounded-full bg-galla-surface border border-galla-line text-galla-ink-soft text-[11px] sm:text-[12px] font-semibold shadow-2xs">
                <Sparkles className="h-3 w-3 sm:h-3.5 sm:w-3.5 text-galla-teal" />
                <span>Salon Shop · Academy · Telegram AI</span>
              </div>

              <h1 className="text-[30px] sm:text-[46px] lg:text-[50px] font-bold tracking-[-0.03em] leading-[1.08] text-galla-ink">
                Simple, complete software for your{" "}
                <span className="font-display italic font-normal text-galla-teal">
                  salon &amp; academy.
                </span>
              </h1>

              <p className="text-[15px] sm:text-[17px] leading-relaxed text-galla-ink-soft max-w-md">
                Manage counter billing, stock, academy batches, WhatsApp outreach, and instant Telegram AI reports—without any clutter.
              </p>

              <div className="flex flex-wrap items-center gap-2.5 sm:gap-3 pt-1">
                <ContactModalButton
                  subject="Start Free Trial — Galla Salon & Academy Software"
                  className="group inline-flex items-center gap-2 bg-galla-teal hover:opacity-95 text-white text-[13px] sm:text-[14px] font-semibold px-5 py-2.5 sm:px-6 sm:py-3 rounded-full shadow-sm transition-all"
                >
                  <span>Start Free Trial</span>
                  <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5" />
                </ContactModalButton>
                <Link
                  href="/free-trial"
                  className="inline-flex items-center gap-2 bg-galla-surface hover:bg-galla-paper border border-galla-line text-galla-ink text-[13px] sm:text-[14px] font-semibold px-4 py-2.5 sm:px-5 sm:py-3 rounded-full shadow-2xs transition-colors"
                >
                  <span>How Trial Works</span>
                </Link>
              </div>

              <div className="pt-3 sm:pt-4 border-t border-galla-line/80 flex flex-wrap items-center gap-x-4 sm:gap-x-6 gap-y-1.5 text-[12px] sm:text-[13.5px] text-galla-ink-soft">
                <span className="inline-flex items-center gap-1.5">
                  <Smartphone className="h-3.5 w-3.5 sm:h-4 sm:w-4 text-galla-sage" />
                  <span>Phone · Tablet · Desktop</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <ShieldCheck className="h-3.5 w-3.5 sm:h-4 sm:w-4 text-galla-sage" />
                  <span>Dual-PIN Privacy</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Send className="h-3.5 w-3.5 sm:h-4 sm:w-4 text-galla-sage" />
                  <span>Telegram Owner AI</span>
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

        {/* Section 1: Core Workspaces (Salon + Academy) */}
        <section id="features" className="scroll-mt-14 sm:scroll-mt-16 py-10 sm:py-16 lg:py-20">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6 sm:space-y-10">
            <div className="max-w-xl space-y-1.5">
              <span className="inline-flex items-center gap-1.5 text-[11px] sm:text-[12px] font-semibold uppercase tracking-wider text-galla-teal">
                <Sparkles className="h-3.5 w-3.5" />
                <span>What Galla Provides</span>
              </span>
              <h2 className="text-[22px] sm:text-[30px] font-bold tracking-tight text-galla-ink">
                Two dedicated workspaces, one simple app
              </h2>
              <p className="text-[13.5px] sm:text-[15px] text-galla-ink-soft">
                Choose Salon Shop only, Galla Academy only, or run both together seamlessly.
              </p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6">
              {CORE_WORKSPACES.map((ws) => {
                const Icon = ws.icon;
                return (
                  <article
                    key={ws.title}
                    className="bg-galla-surface border border-galla-line rounded-[12px] sm:rounded-[14px] p-5 sm:p-7 space-y-4 shadow-2xs hover:border-galla-teal/35 transition-colors"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="space-y-1">
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-galla-teal">
                          {ws.badge}
                        </span>
                        <h3 className="text-[19px] sm:text-[22px] font-bold text-galla-ink">
                          {ws.title}
                        </h3>
                        <p className="text-[13px] sm:text-[14px] text-galla-ink-soft">
                          {ws.subtitle}
                        </p>
                      </div>
                      <span className="h-10 w-10 rounded-[8px] bg-galla-teal-soft border border-galla-teal/15 text-galla-teal flex items-center justify-center shrink-0">
                        <Icon className="h-5 w-5" />
                      </span>
                    </div>

                    <ul className="space-y-2.5 pt-3 border-t border-galla-line/80">
                      {ws.points.map((point) => (
                        <li
                          key={point}
                          className="flex items-start gap-2.5 text-[13px] sm:text-[14px] text-galla-ink-soft leading-snug"
                        >
                          <Check className="h-4 w-4 text-galla-sage shrink-0 mt-0.5" />
                          <span>{point}</span>
                        </li>
                      ))}
                    </ul>
                  </article>
                );
              })}
            </div>

            {/* Section 2: Clear Smart Add-Ons */}
            <div className="pt-4 sm:pt-6 space-y-4 sm:space-y-5">
              <div className="space-y-1">
                <span className="text-[11px] sm:text-[12px] font-semibold uppercase tracking-wider text-galla-teal">
                  Smart Add-Ons
                </span>
                <h3 className="text-[20px] sm:text-[24px] font-bold tracking-tight text-galla-ink">
                  Powerful extras when you want them
                </h3>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-5">
                {ADDONS.map((addon) => {
                  const Icon = addon.icon;
                  return (
                    <article
                      key={addon.title}
                      className="bg-galla-surface border border-galla-line rounded-[12px] sm:rounded-[14px] p-5 sm:p-6 space-y-3 shadow-2xs hover:border-galla-teal/35 transition-colors"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-galla-teal-soft border border-galla-teal/15 px-2.5 py-0.5 text-[11px] font-semibold text-galla-teal">
                          {addon.badge}
                        </span>
                        <span className="h-8 w-8 rounded-[8px] bg-galla-paper border border-galla-line text-galla-teal flex items-center justify-center">
                          <Icon className="h-4 w-4" />
                        </span>
                      </div>

                      <div className="space-y-1.5">
                        <h4 className="text-[16px] sm:text-[17px] font-bold text-galla-ink">
                          {addon.title}
                        </h4>
                        <p className="text-[13px] sm:text-[13.5px] leading-relaxed text-galla-ink-soft">
                          {addon.summary}
                        </p>
                      </div>
                    </article>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        {/* Simple 3-Step Workflow */}
        <section id="workflow" className="scroll-mt-14 sm:scroll-mt-16 border-t border-galla-line bg-galla-surface py-10 sm:py-16 lg:py-20">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6 sm:space-y-8">
            <div className="max-w-xl space-y-1">
              <span className="inline-flex items-center gap-1.5 text-[11px] sm:text-[12px] font-semibold uppercase tracking-wider text-galla-teal">
                <Layers className="h-3.5 w-3.5" />
                <span>How It Works</span>
              </span>
              <h2 className="text-[22px] sm:text-[28px] font-bold tracking-tight text-galla-ink">
                Start fast, stay organized every day
              </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 sm:gap-5">
              {WORKFLOW_STEPS.map((item) => {
                const Icon = item.icon;
                return (
                  <div
                    key={item.step}
                    className="bg-galla-paper/50 border border-galla-line rounded-[12px] p-4 sm:p-6 flex md:flex-col items-start md:items-stretch gap-3.5 md:gap-4"
                  >
                    <div className="flex items-center md:justify-between gap-2.5 shrink-0">
                      <span className="font-display italic text-[24px] sm:text-[28px] leading-none text-galla-teal">
                        {item.step}
                      </span>
                      <span className="h-8 w-8 sm:h-9 sm:w-9 rounded-[8px] bg-galla-surface border border-galla-line text-galla-ink flex items-center justify-center">
                        <Icon className="h-4 w-4" />
                      </span>
                    </div>
                    <div className="space-y-1 min-w-0">
                      <h3 className="text-[15px] sm:text-[16px] font-bold text-galla-ink leading-snug">
                        {item.title}
                      </h3>
                      <p className="text-[13px] sm:text-[13.5px] leading-snug sm:leading-relaxed text-galla-ink-soft">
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
        <section id="faq" className="scroll-mt-14 sm:scroll-mt-16 border-t border-galla-line py-10 sm:py-16 lg:py-20">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 grid grid-cols-1 lg:grid-cols-[0.75fr_1.25fr] gap-6 lg:gap-10 items-start">
            <div className="lg:sticky lg:top-24 space-y-1.5 sm:space-y-2.5">
              <span className="inline-flex items-center gap-1.5 text-[11px] sm:text-[12px] font-semibold uppercase tracking-wider text-galla-teal">
                <HelpCircle className="h-3.5 w-3.5" />
                <span>FAQ</span>
              </span>
              <h2 className="text-[22px] sm:text-[28px] font-bold tracking-tight text-galla-ink">
                Quick answers
              </h2>
              <p className="text-[13px] sm:text-[14px] leading-relaxed text-galla-ink-soft max-w-xs">
                Salon Shop, Galla Academy, Telegram AI Bot &amp; add-ons explained simply.
              </p>
            </div>

            <FaqAccordion items={FAQS} />
          </div>
        </section>
      </main>

      <MarketingFooter />
    </div>
  );
}
