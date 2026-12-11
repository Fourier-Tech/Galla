import { CANONICAL_LANDING_ORIGIN } from "@/lib/auth/hq-host";

export type SolutionSlug =
  | "salon-billing-software"
  | "beauty-parlour-software"
  | "salon-inventory-software"
  | "whatsapp-salon-software";

export interface FaqItem {
  question: string;
  answer: string;
}

export interface SolutionPageConfig {
  slug: SolutionSlug;
  navLabel: string;
  eyebrow: string;
  metaTitle: string;
  metaDescription: string;
  keywords: string[];
  headline: string;
  headlineAccent: string;
  heroSummary: string;
  idealFor: string[];
  highlights: Array<{
    title: string;
    summary: string;
  }>;
  painVsGalla: Array<{
    pain: string;
    solution: string;
  }>;
  faqs: FaqItem[];
}

export interface SalonGuide {
  slug: string;
  title: string;
  metaTitle: string;
  metaDescription: string;
  keywords: string[];
  publishedAt: string;
  readTime: string;
  category: string;
  intro: string;
  sections: Array<{
    heading: string;
    paragraphs: string[];
    bullets?: string[];
  }>;
  relatedSolution: SolutionSlug;
}

export const WEBSITE_JSONLD = {
  "@context": "https://schema.org",
  "@type": "WebSite",
  "@id": `${CANONICAL_LANDING_ORIGIN}/#website`,
  name: "Galla",
  alternateName: ["Galla Salon Software", "Galla by FourierTech"],
  url: CANONICAL_LANDING_ORIGIN,
  inLanguage: "en-IN",
};

export const ORGANIZATION_JSONLD = {
  "@context": "https://schema.org",
  "@type": "Organization",
  "@id": "https://fouriertech.in/#organization",
  name: "FourierTech",
  url: "https://fouriertech.in",
  logo: `${CANONICAL_LANDING_ORIGIN}/logo.png`,
  email: "galla.contact@fouriertech.in",
  areaServed: "IN",
};

export function buildSoftwareAppJsonLd(featureList: string[]) {
  return {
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
      "Cloud salon & beauty parlour management software in India for counter billing, advance bookings, customer khata dues, sealed vs in-use inventory, digital receipts, Google review links, WhatsApp alerts, and Dual-PIN owner analytics.",
    featureList,
    publisher: {
      "@id": "https://fouriertech.in/#organization",
    },
    offers: {
      "@type": "Offer",
      priceCurrency: "INR",
      availability: "https://schema.org/InStock",
      description: "Guided trial available before full salon onboarding.",
    },
  };
}

export function buildBreadcrumbJsonLd(
  items: Array<{ name: string; path: string }>,
) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, idx) => ({
      "@type": "ListItem",
      position: idx + 1,
      name: item.name,
      item: `${CANONICAL_LANDING_ORIGIN}${item.path}`,
    })),
  };
}

export function buildFaqJsonLd(faqs: FaqItem[]) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faqs.map((item) => ({
      "@type": "Question",
      name: item.question,
      acceptedAnswer: {
        "@type": "Answer",
        text: item.answer,
      },
    })),
  };
}

export const SOLUTION_LINKS: Array<{
  slug: SolutionSlug;
  href: `/${SolutionSlug}`;
  label: string;
  shortDesc: string;
}> = [
  {
    slug: "salon-billing-software",
    href: "/salon-billing-software",
    label: "Salon Billing & Khata",
    shortDesc: "Split Cash/UPI/Card bills, advance deposits, digital receipts & dues.",
  },
  {
    slug: "beauty-parlour-software",
    href: "/beauty-parlour-software",
    label: "Beauty Parlour Software",
    shortDesc: "Bridal packages, per-client flexibility, mobile counter & Dual-PIN.",
  },
  {
    slug: "salon-inventory-software",
    href: "/salon-inventory-software",
    label: "Split Inventory & Suppliers",
    shortDesc: "Sealed retail boxes vs backbar in-use stock, GST POs & replacements.",
  },
  {
    slug: "whatsapp-salon-software",
    href: "/whatsapp-salon-software",
    label: "WhatsApp & Digital Bills",
    shortDesc: "One-tap booking alerts, digital bills, Google review links & offers.",
  },
];

export const SOLUTION_PAGES: Record<SolutionSlug, SolutionPageConfig> = {
  "salon-billing-software": {
    slug: "salon-billing-software",
    navLabel: "Salon Billing & Khata",
    eyebrow: "Counter POS & Dues Register",
    metaTitle: "Salon Billing Software India — Counter POS, Split Pay & Customer Khata",
    metaDescription:
      "Fast salon billing software built for Indian counters. Mix services, retail products & packages in one bill with Cash/UPI/Card splits, advance deposits, customer khata dues, and digital receipts.",
    keywords: [
      "salon billing software",
      "salon billing software India",
      "salon POS software",
      "salon khata software",
      "digital receipt for salon",
      "salon advance booking software",
    ],
    headline: "Fast salon billing without",
    headlineAccent: "register headaches.",
    heroSummary:
      "Create itemized bills across services, retail products, and custom packages in seconds—with Cash, UPI & Card split payments, clear customer dues, advance deposits, and shareable digital receipts.",
    idealFor: [
      "Unisex salons & busy weekend reception counters",
      "Salons handling regular clients on partial or khata dues",
      "Owners wanting clean refund, adjustment & settlement logs",
    ],
    highlights: [
      {
        title: "Mixed Services, Retail & Packages",
        summary:
          "Add haircuts, treatments, take-home shampoos, and combo packages into a single bill. Customizing a customer’s package price or items never alters your master template.",
      },
      {
        title: "Cash + UPI + Card Split Tracking",
        summary:
          "Customers often pay half in UPI and half in cash. Galla tracks every tender mode cleanly so your evening cash drawer and UPI tally match to the rupee.",
      },
      {
        title: "Advance Bookings & Product Holds",
        summary:
          "Collect booking advances for appointments or out-of-stock retail orders with scheduled dates, today/overdue alerts, and instant settlement at checkout.",
      },
      {
        title: "Tokenized Digital Client Bills",
        summary:
          "Share a clean, mobile-friendly digital receipt link over WhatsApp—showing payment history for both advance deposits and final settled bills.",
      },
      {
        title: "Customer Dues (Khata) Register",
        summary:
          "Never lose track of pending balances. Filter payment-due orders in one tap and send polite WhatsApp settlement reminders directly from the customer's record.",
      },
      {
        title: "Clean Refunds & Item Returns",
        summary:
          "Handle service adjustments, retail product returns, or supplier replacement claims with full audit trails rather than messy register scratch-outs.",
      },
    ],
    painVsGalla: [
      {
        pain: "Paper bill books lose track of split Cash/UPI totals at closing time.",
        solution: "Daily ledger automatically breaks down Cash, UPI, Card, advances, and pending dues.",
      },
      {
        pain: "Customizing a bridal or VIP package confuses front-desk staff pricing.",
        solution: "Each order creates an isolated package snapshot—your master package prices stay untouched.",
      },
      {
        pain: "Verbal customer balances get forgotten after busy Saturdays.",
        solution: "Due balances roll onto each customer's phone-indexed profile with one-tap payment settlement.",
      },
    ],
    faqs: [
      {
        question: "Can a single customer bill combine services, retail products, and packages?",
        answer:
          "Yes. Galla lets reception add services, sealed retail products, and multi-service packages into the same order, with flat or percentage discounts and split Cash/UPI/Card payments.",
      },
      {
        question: "Can we share digital bills without printing thermal paper?",
        answer:
          "Yes. Every order can generate a clean tokenized digital bill link you can open, print/save as PDF, or share with the client over WhatsApp along with payment breakdown.",
      },
      {
        question: "What happens if an out-of-stock product is booked in advance?",
        answer:
          "Galla never blocks the sale—staff can create an advance order so you collect the booking amount upfront and fulfill inventory as soon as stock arrives.",
      },
    ],
  },
  "beauty-parlour-software": {
    slug: "beauty-parlour-software",
    navLabel: "Beauty Parlour Software",
    eyebrow: "Built for Parlours & Studios",
    metaTitle: "Beauty Parlour Management Software — Packages, Bookings & Dual-PIN Privacy",
    metaDescription:
      "Easy beauty parlour software in India designed for bridal bookings, customizable combo packages, VIP customer favourites, phone/tablet billing, and Dual-PIN owner privacy.",
    keywords: [
      "beauty parlour software",
      "beauty parlour management software",
      "parlour billing software",
      "bridal booking software India",
      "ladies parlour software",
      "salon dual PIN software",
    ],
    headline: "Tailored for modern",
    headlineAccent: "beauty parlours.",
    heroSummary:
      "From pre-bridal combo deposits and regular customer favourites to Dual-PIN security that lets your staff run the counter without ever viewing owner margins.",
    idealFor: [
      "Ladies beauty parlours & makeup/bridal studios",
      "Owner-run salons where reception or beauticians take daily bills",
      "Boutique studios wanting phone, tablet & counter access",
    ],
    highlights: [
      {
        title: "Bridal & Custom Package Flexibility",
        summary:
          "Save reusable facial, grooming, or bridal packages—and freely swap or discount items on a client’s specific order without breaking the global menu.",
      },
      {
        title: "Dual-PIN Staff & Owner Privacy",
        summary:
          "Unlock the counter with a 6-digit Staff PIN so reception sees orders, stock, and today’s counter only—while analytics, profits, and settings stay behind your Owner PIN.",
      },
      {
        title: "Customer History & Favourites Grouping",
        summary:
          "Search clients by phone number in seconds, inspect every past visit and pending due, add notes, and star favourite clients for easy grouping.",
      },
      {
        title: "Designed for Phone, iPad & Desktop",
        summary:
          "Run the reception desk on a laptop or bill right beside the chair from a phone or tablet with dedicated touch layouts and installable PWA mode.",
      },
    ],
    painVsGalla: [
      {
        pain: "Beauticians or receptionists see full monthly profit charts on a shared laptop.",
        solution: "6-digit Staff PIN isolates daily billing from Owner financial analytics cleanly.",
      },
      {
        pain: "Complicated desktop POS software slows down rush-hour checkouts.",
        solution: "Clean, high-speed interface opens in any browser with zero desktop installation.",
      },
      {
        pain: "Pre-bridal advance payments and pending installments get scattered across WhatsApp chats.",
        solution: "Dedicated Advance Bookings view tracks deposits, appointment slots, and balance due.",
      },
    ],
    faqs: [
      {
        question: "Does Galla require expensive billing hardware or Windows installation?",
        answer:
          "No. Galla runs directly in modern browsers on Android phones, iPhones, tablets, Macs, and Windows PCs, and supports home-screen PWA installation.",
      },
      {
        question: "How does Dual-PIN keep owner financials private on a shared counter device?",
        answer:
          "The shop stays signed in, while a 6-digit PIN gate switches between Staff mode (today's counter, orders, inventory, customers) and Owner mode (full historical analytics & settings).",
      },
      {
        question: "Can we try Galla at our parlour before full onboarding?",
        answer:
          "Yes. Book a guided walkthrough and start with a trial workspace so your team can test real services, packages, and counter bills before committing.",
      },
    ],
  },
  "salon-inventory-software": {
    slug: "salon-inventory-software",
    navLabel: "Split Inventory & Suppliers",
    eyebrow: "Stock & Dealer Control",
    metaTitle: "Salon Inventory Software — Sealed Retail vs Backbar In-Use Stock & Supplier Bills",
    metaDescription:
      "Track sealed retail bottles separate from opened backbar in-use salon stock. Piece-wise inventory control with automatic internal transfer costs, GST supplier POs, and defective replacements.",
    keywords: [
      "salon inventory software",
      "beauty parlour inventory software",
      "salon stock management software",
      "salon backbar inventory tracking",
      "salon supplier bill software",
    ],
    headline: "Stop losing track of",
    headlineAccent: "backbar salon stock.",
    heroSummary:
      "Separate sellable retail boxes from opened backbar units used in treatments—with one-tap transfers that automatically record internal consumption cost, plus full GST supplier purchase tracking.",
    idealFor: [
      "Salons selling retail hair & skin care alongside treatments",
      "Owners tired of missing kits, unopened vs opened confusion, or dead stock",
      "Teams settling wholesale credit balances and defective dealer returns",
    ],
    highlights: [
      {
        title: "Sealed vs. Backbar In-Use Stock",
        summary:
          "Every product maintains separate retail sellStock and internal useStock in exact pieces. Staff see clearly which boxes are for sale and which are open for service rooms.",
      },
      {
        title: "Auto-Logged Internal Usage Expense",
        summary:
          "Moving 1 bottle from retail shelf to salon use takes one tap and automatically logs an Expense entry at purchase cost—keeping P&L accurate without manual math.",
      },
      {
        title: "GST Supplier Purchase Bills",
        summary:
          "Record wholesale bills with CGST/SGST/IGST splits, route incoming quantities directly into retail or in-use bins, and track pending credit balances per dealer.",
      },
      {
        title: "Defective Stock & Replacement Claims",
        summary:
          "When damaged units arrive or return from customers, hold them cleanly under defectiveStock and settle via fresh replacement pieces or dealer credit deduction.",
      },
    ],
    painVsGalla: [
      {
        pain: "Retail boxes get opened for facials or spas without anyone updating the stock sheet.",
        solution: "One-tap Move to Use updates both stock buckets and records the cost expense immediately.",
      },
      {
        pain: "Damaged supplier bottles get forgotten after delivery without a credit adjustment.",
        solution: "Pending replacement badges remind staff to claim fresh pieces or deduct dealer dues.",
      },
      {
        pain: "Complex ml/gram formulas make staff skip inventory entry completely.",
        solution: "Strict piece-wise integer tracking keeps inventory practical for real Indian salon counters.",
      },
    ],
    faqs: [
      {
        question: "Why does Galla track stock in pieces instead of millilitres?",
        answer:
          "Counter teams rarely weigh bottles during busy appointments. Counting sealed retail units vs. opened in-use bottles keeps daily stock tracking 100% realistic and reliable.",
      },
      {
        question: "Does transferring retail stock to salon use affect expense reports?",
        answer:
          "Yes. Moving pieces from retail sellStock to backbar useStock automatically generates an internal consumption expense at purchase cost for owner analytics.",
      },
      {
        question: "Can we track multiple beauty suppliers and partial bill payments?",
        answer:
          "Yes. Maintain a supplier directory, log wholesale purchase bills with GST details, pay in installments, and track return credits.",
      },
    ],
  },
  "whatsapp-salon-software": {
    slug: "whatsapp-salon-software",
    navLabel: "WhatsApp & Digital Bills",
    eyebrow: "WhatsApp Automation & Reviews",
    metaTitle: "WhatsApp Salon Software — Reminders, Digital Bills, Google Reviews & Offers",
    metaDescription:
      "Send one-tap WhatsApp reminders for salon appointments, out-of-stock pickup reschedules, dues, digital bills with Google Review links, and owner-controlled offer broadcasts.",
    keywords: [
      "WhatsApp salon software",
      "salon appointment reminder WhatsApp",
      "salon WhatsApp marketing India",
      "salon Google review tool",
      "digital salon receipt WhatsApp",
    ],
    headline: "WhatsApp built right",
    headlineAccent: "into your counter.",
    heroSummary:
      "No awkward copy-pasting. Send context-accurate WhatsApp alerts for bookings, product pickups, customer dues, shareable digital bills with Google Review invites, and owner offer broadcasts.",
    idealFor: [
      "Salons relying on WhatsApp to confirm appointments and chase dues",
      "Owners wanting genuine post-service Google reviews without chasing clients",
      "Shops running festive or seasonal promo offers directly from their own WhatsApp Business account",
    ],
    highlights: [
      {
        title: "Purpose-Specific Prewritten Chats",
        summary:
          "Whether reminding an appointment, informing a client an advance product hasn't arrived yet, or asking for a pending due—every WhatsApp button opens with accurate order context.",
      },
      {
        title: "Digital Bill + Google Review Invite",
        summary:
          "Send a client’s itemized digital receipt link in one tap. For completed orders, Galla can automatically include a friendly review message linked straight to your Google Maps listing.",
      },
      {
        title: "Out-of-Stock Advance Order Care",
        summary:
          "Booked retail item still in transit on pickup day? Send an instant polite apology asking the client not to travel until notified, or confirm the rescheduled pickup date.",
      },
      {
        title: "Owner Offer Broadcasts (Optional Add-On)",
        summary:
          "Connect your own Meta WhatsApp Business Account (WABA) so the salon owner can send approved text or poster offers to selected customers or VIP segments directly.",
      },
    ],
    painVsGalla: [
      {
        pain: "Front desk types repetitive booking & balance messages manually from personal phones.",
        solution: "Pre-filled, context-aware WhatsApp messages open in 1 tap straight from any order or due.",
      },
      {
        pain: "Clients forget to leave Google reviews after great haircuts or treatments.",
        solution: "Digital bills for completed orders naturally follow up with your verified Google Review link.",
      },
      {
        pain: "Staff accidentally blast promotional messages to the entire customer database.",
        solution: "Bulk offer broadcasts are strictly owner-only behind your Owner PIN.",
      },
    ],
    faqs: [
      {
        question: "Do free WhatsApp reminders require paid Meta API fees?",
        answer:
          "No. Daily appointment reminders, due alerts, pickup updates, and digital bill shares use fast one-tap WhatsApp links at zero per-message cost from Galla.",
      },
      {
        question: "How do Promotional Offer Broadcasts work?",
        answer:
          "As an optional owner-only add-on, Galla connects to your salon's own Meta WhatsApp Business Account so you can send approved text or poster templates directly with transparent Meta billing.",
      },
      {
        question: "Can we control which Google Review link is shared on completed bills?",
        answer:
          "Yes. Your Google Place ID is safely configured in admin settings so completed-order messages always link accurately without accidental counter edits.",
      },
    ],
  },
};

export const SALON_GUIDES: SalonGuide[] = [
  {
    slug: "stop-backbar-salon-product-leakage",
    title: "How Indian Salons Stop Backbar Product Leakage with Split Stock",
    metaTitle: "How to Stop Backbar Salon Product Leakage | Split Retail & In-Use Guide",
    metaDescription:
      "Learn why mixing retail shampoo boxes and salon treatment stock breaks inventory counts—and how separating sealed sellStock from backbar useStock fixes margins.",
    keywords: [
      "salon backbar inventory control",
      "stop salon product leakage",
      "salon stock tracking India",
    ],
    publishedAt: "2026-12-10",
    readTime: "4 min read",
    category: "Inventory Control",
    intro:
      "Most Indian salons buy serum bottles, keratin kits, and facial packs from wholesale dealers with two purposes: selling sealed boxes over the counter, and opening bottles inside treatment rooms. Mixing both counts in one column makes inventory numbers useless within two weeks.",
    sections: [
      {
        heading: "Why single-column inventory fails on busy weekends",
        paragraphs: [
          "When a stylist opens a sealed bottle for a hair spa, retail stock drops by one—but no customer bought it at reception. Either the shelf looks out of stock too late, or the owner assumes theft when stock doesn't match sales.",
        ],
        bullets: [
          "Retail items show wrong quantities when front-desk checks availability.",
          "Internal treatment product cost stays invisible in daily expense registers.",
          "Dead stock piles up silently because nobody separates fast sellers from backbar.",
        ],
      },
      {
        heading: "The 2-bucket rule: Sealed Retail vs. Backbar In-Use",
        paragraphs: [
          "Keep two explicit piece counts per product: Sealed Retail (sellStock) and Backbar In-Use (useStock). When a bottle is opened for treatments, move 1 piece from retail to in-use and record its wholesale cost automatically as an internal consumption expense.",
        ],
        bullets: [
          "Staff know immediately which boxes may be handed to walk-in buyers.",
          "Owners see exact monthly treatment product spend without manual spreadsheets.",
          "Piece-wise integer counts stay simple enough for any reception counter.",
        ],
      },
    ],
    relatedSolution: "salon-inventory-software",
  },
  {
    slug: "paper-khata-vs-digital-salon-billing",
    title: "Paper Khata vs. Digital Salon Billing & Customer Dues Tracking",
    metaTitle: "Paper Khata vs Digital Salon Billing Software for Indian Salons",
    metaDescription:
      "Compare paper bill books and WhatsApp notes against digital salon billing: Cash/UPI splits, partial advance deposits, customer due reminders, and staff privacy.",
    keywords: [
      "paper khata vs salon software",
      "salon dues register India",
      "beauty parlour billing system",
    ],
    publishedAt: "2026-12-10",
    readTime: "4 min read",
    category: "Counter Operations",
    intro:
      "A handwritten register feels free until Saturday evening—when three UPI transfers, two cash tips, a bridal advance deposit, and an unpaid balance leave a ₹2,000 gap nobody can trace.",
    sections: [
      {
        heading: "Where paper registers silently lose money",
        paragraphs: [
          "Walk-in parlours rarely stay cash-only anymore. Mixing PhonePe/GPay transfers with partial cash settlements, customized combo discounts, and pending balances quickly outgrows lined notebooks.",
        ],
        bullets: [
          "Uncollected partial dues buried across older notebook pages.",
          "No separation between counter sales and owner-only profit visibility.",
          "No verifiable digital bill to reassure advance-paying bridal or retail clients.",
        ],
      },
      {
        heading: "What changes with a counter-first ledger",
        paragraphs: [
          "Moving counter bills into a structured register like Galla keeps speed under 30 seconds per checkout while indexing every due, deposit, refund, and digital receipt by customer phone number.",
        ],
        bullets: [
          "Split Cash + UPI + Card receipts tallied automatically each evening.",
          "One-tap WhatsApp reminders for upcoming pickup dates or pending balances.",
          "Staff PIN handles daily billing while Owner PIN locks historical analytics.",
        ],
      },
    ],
    relatedSolution: "salon-billing-software",
  },
  {
    slug: "get-more-salon-google-reviews-whatsapp",
    title: "How to Get Genuine Google Reviews Automatically After Every Salon Bill",
    metaTitle: "Get More Salon Google Reviews Using Digital Bills & WhatsApp",
    metaDescription:
      "Practical workflow for Indian salons to turn satisfied walk-in clients into 5-star Google Maps reviews right after sending their digital receipt on WhatsApp.",
    keywords: [
      "get more salon google reviews",
      "salon digital receipt review link",
      "beauty parlour local SEO India",
    ],
    publishedAt: "2026-12-10",
    readTime: "3 min read",
    category: "Client Growth",
    intro:
      "Most walk-in customers leave happy—and completely forget to review your salon once they reach home. Asking two days later feels pushy; asking right inside their WhatsApp bill message feels natural.",
    sections: [
      {
        heading: "Timing is everything: completed counter checkout",
        paragraphs: [
          "When reception shares a tokenized digital receipt link right after completing a service or package, the client already opens WhatsApp to check their bill. Placing a polite review link directly below the bill link gets far higher response rates.",
        ],
        bullets: [
          "Only trigger review asks on completed bills—never on pending or refunded orders.",
          "Mention the service/bill naturally without begging or offering fake incentives.",
          "Lock your verified Google Place ID centrally so links never break from counter typos.",
        ],
      },
    ],
    relatedSolution: "whatsapp-salon-software",
  },
];
