export interface LegalSection {
  id: string;
  title: string;
  paragraphs?: string[];
  bullets?: Array<{
    label?: string;
    text: string;
  }>;
  callout?: {
    title: string;
    text: string;
  };
}

export interface LegalDocumentDefinition {
  slug: "/privacy" | "/terms" | "/refund-policy";
  eyebrow: string;
  title: string;
  highlight: string;
  subtitle: string;
  effectiveDate: string;
  lastUpdated: string;
  summaryPoints: string[];
  sections: LegalSection[];
}

export interface ProviderLegalEntityConfig {
  brandName: string;
  firmName: string;
  legalForm: string;
  udyamNumber: string;
  registeredAddress: string;
  authorisedPartnerName: string;
  grievanceOfficerName: string;
  jurisdictionCity: string;
  contactEmail: string;
  isGstRegistered: boolean;
  gstin: string;
  websiteUrl: string;
  appUrl: string;
  parentUrl: string;
}

export const DEFAULT_PROVIDER_LEGAL_ENTITY: ProviderLegalEntityConfig = {
  brandName: "Galla",
  firmName: "FourierTech",
  legalForm: "Partnership Firm (MSME Udyam Registered)",
  udyamNumber: "UDYAM-GJ-01-0703853",
  registeredAddress: "[Registered Office Address, Gujarat, India]",
  authorisedPartnerName: "[Partner Name]",
  grievanceOfficerName: "[Authorised Partner / Grievance Officer Name]",
  jurisdictionCity: "[City, Gujarat]",
  contactEmail: "galla.contact@fouriertech.in",
  isGstRegistered: false,
  gstin: "",
  websiteUrl: "https://galla.fouriertech.in",
  appUrl: "https://app.galla.fouriertech.in",
  parentUrl: "https://fouriertech.in",
};

export const GALLA_LEGAL_ENTITY = {
  ...DEFAULT_PROVIDER_LEGAL_ENTITY,
  gstNote:
    "FourierTech is currently not registered under GST; therefore, commercial subscription bills/receipts do not charge GST or carry a GSTIN until applicable registration.",
} as const;

export function getProviderGstNote(entity: ProviderLegalEntityConfig): string {
  if (entity.isGstRegistered && entity.gstin.trim()) {
    return `${entity.firmName} is GST-registered (${entity.gstin.trim()}); applicable GST is reflected on issued commercial tax invoices.`;
  }
  return `${entity.firmName} is currently not registered under GST; therefore, commercial subscription bills/receipts do not charge GST or carry a GSTIN until applicable registration.`;
}

export function buildPrivacyPolicyDoc(
  entity: ProviderLegalEntityConfig = DEFAULT_PROVIDER_LEGAL_ENTITY,
): LegalDocumentDefinition {
  return {
    slug: "/privacy",
    eyebrow: "Privacy & DPDP Compliance",
    title: "Privacy",
    highlight: "Policy",
    subtitle: `How ${entity.firmName} collects, processes, protects, and retains data across the Galla website, salon counter portal, and support workflows.`,
    effectiveDate: "December 8, 2026",
    lastUpdated: "December 8, 2026",
    summaryPoints: [
      "Each salon is an isolated tenant; operational records are strictly scoped per shop account.",
      `For walk-in client data entered into Galla, the Salon is the Data Fiduciary and ${entity.firmName} acts as Data Processor.`,
      "Only essential authentication and role-session cookies are used—zero third-party advertising trackers.",
    ],
    sections: [
      {
        id: "who-we-are",
        title: "1. Who We Are & Scope",
        paragraphs: [
          `Galla (${entity.websiteUrl} and ${entity.appUrl}) is a B2B salon and beauty parlour management software platform owned and operated by ${entity.firmName}, a ${entity.legalForm} (${entity.udyamNumber}) with its registered office at ${entity.registeredAddress}.`,
          "This Privacy Policy applies to visitors browsing our marketing website, prospective salon owners requesting demos, and subscribed salons (\"Clients\", \"Salons\") using the Galla counter portal.",
        ],
      },
      {
        id: "data-roles",
        title: "2. Roles Under India's DPDP Act, 2023",
        paragraphs: [
          "Galla serves business-to-business clients. Because salons enter records of their own walk-in customers and vendors into Galla, privacy responsibilities are divided clearly:",
        ],
        bullets: [
          {
            label: `${entity.firmName} as Data Fiduciary (Account & Website Data)`,
            text: `For demo inquiries, salon onboarding credentials, subscription records, billing receipts, and portal security logs, ${entity.firmName} determines the purpose and means of processing.`,
          },
          {
            label: `Salon as Data Fiduciary / ${entity.firmName} as Data Processor (Client & Vendor Data)`,
            text: `For end-customer names, phone numbers, addresses, service bookings, purchase histories, and supplier records uploaded into a salon's counter account, the Salon is the Data Fiduciary responsible for obtaining client consent, and ${entity.firmName} processes that data strictly on the Salon's behalf to deliver software functionality.`,
          },
        ],
      },
      {
        id: "information-collected",
        title: "3. Information We Collect",
        bullets: [
          {
            label: "Demo & Support Inquiries",
            text: "Your name, salon/parlour name, phone/WhatsApp number, optional email address, and callback notes submitted via the Book Demo / Contact modal.",
          },
          {
            label: "Salon Account & Role Access Data",
            text: "Shop email address, bcrypt-hashed account password, bcrypt-hashed 6-digit Owner PIN and Staff PIN, tenant code, salon profile details (business name, address, state, optional GSTIN), and subscription plan/expiry dates.",
          },
          {
            label: "Operational Counter Records",
            text: "Catalog services, packages, retail/internal-use inventory counts, stock-in supplier bills, orders, refunds, customer khata/dues balances, and shop expenses entered by your Owner or Staff session.",
          },
          {
            label: "Technical, Security & Audit Logs",
            text: `IP addresses used for login/PIN rate-limiting, session identifiers for single-device counter displacement, and mandatory reason logs when ${entity.firmName} support accesses a tenant via time-limited support impersonation.`,
          },
        ],
      },
      {
        id: "cookies-storage",
        title: "4. Cookies & Browser Storage",
        paragraphs: [
          "Galla uses strictly necessary cookies and local browser session storage to keep authentication and role boundaries secure:",
        ],
        bullets: [
          {
            label: "Shop Session Cookies",
            text: "Authentication tokens (30-day session maximum with 7-day inactivity protection) keep the shop terminal signed in across counter shifts.",
          },
          {
            label: "Role Gate Cookies & Session Sync",
            text: "Ephemeral role session tokens (`galla_role_session` / admin session cookies) verify whether the current terminal is unlocked with an Owner PIN or Staff PIN and enforce single-device session control.",
          },
          {
            label: "No Ad Tracking",
            text: "Galla does not run third-party ad pixels, behavioural profiling cookies, or cross-site marketing trackers.",
          },
        ],
      },
      {
        id: "subprocessors-sharing",
        title: "5. Infrastructure, Sub-Processors & Messaging",
        paragraphs: [
          "We never sell, rent, or trade your salon's customer list or financial figures to third parties or competing salons. We rely only on vetted technical infrastructure providers strictly required to operate Galla:",
        ],
        bullets: [
          {
            label: "Cloud Database & Hosting",
            text: "MongoDB Atlas (database storage with per-tenant isolation) and Vercel (application hosting and scheduled plan-expiry/reminder jobs).",
          },
          {
            label: "Realtime Sync & Transactional Email",
            text: "Pusher Channels (live multi-device counter refresh events) and Brevo (password/PIN reset OTPs, onboarding credentials, expiry reminders, and demo alerts).",
          },
          {
            label: "Client-Side WhatsApp Links",
            text: `WhatsApp reminder/bill buttons open \`wa.me\` links directly on the salon user's device. Galla does not upload or broadcast your customer contacts through an automated bulk WhatsApp server.`,
          },
        ],
      },
      {
        id: "security-support-access",
        title: "6. Security Controls & Audited Support Access",
        paragraphs: [
          `All traffic is encrypted over HTTPS/TLS. Passwords and 6-digit Owner/Staff PINs are stored as one-way cryptographic hashes (bcrypt) and are never readable in plain text by staff or ${entity.firmName} administrators.`,
          `Every database query is scoped server-side to the authenticated \`tenantId\`. If you request troubleshooting assistance, authorised ${entity.firmName} administrators may initiate a short-lived (60-second token) support impersonation session, which requires entering an explicit support reason and is recorded in our internal audit trail.`,
        ],
      },
      {
        id: "retention-rights",
        title: "7. Data Retention & Your Rights",
        bullets: [
          {
            label: "Active Period & 30-Day Post-Expiry Window",
            text: "Operational data remains accessible while your subscription is active. Upon plan expiry, account access locks automatically, and salon data is retained for 30 calendar days to allow renewal or export before permanent deletion.",
          },
          {
            label: "Access, Correction & Deletion Requests",
            text: "Salons can update profile, service, product, and customer records directly inside Galla, or email our Grievance Officer to request account closure, data export, or correction/erasure of personal account contact details.",
          },
          {
            label: "End-Customer Requests",
            text: "Walk-in clients seeking correction or deletion of records maintained by a salon should contact that salon directly as the Data Fiduciary; we assist salons in fulfilling verified requests.",
          },
        ],
      },
      {
        id: "grievance-contact",
        title: "8. Grievance Officer & Contact",
        paragraphs: [
          `For privacy questions, DPDP notices, or data deletion requests, contact our Grievance Officer (${entity.grievanceOfficerName}) at ${entity.contactEmail} or by post at ${entity.registeredAddress}. We acknowledge complaints promptly and aim to resolve them within 15 business days.`,
        ],
      },
    ],
  };
}

export function buildTermsOfServiceDoc(
  entity: ProviderLegalEntityConfig = DEFAULT_PROVIDER_LEGAL_ENTITY,
): LegalDocumentDefinition {
  const gstNote = getProviderGstNote(entity);
  return {
    slug: "/terms",
    eyebrow: "Service & Subscription Terms",
    title: "Terms of",
    highlight: "Service",
    subtitle:
      "Commercial and operational rules governing salon accounts, dual-PIN staff access, billing accuracy, software availability, and liability.",
    effectiveDate: "December 8, 2026",
    lastUpdated: "December 8, 2026",
    summaryPoints: [
      "Provisioned B2B software for single-branch salon operations; Owner & Staff PIN hygiene rests with the Salon.",
      "Galla aids billing, stock, and GST calculations, but final tax/statutory compliance remains the Salon's responsibility.",
      "Non-refundable once activated; subscriptions suspend automatically at expiry with 30-day data retention.",
    ],
    sections: [
      {
        id: "acceptance-scope",
        title: "1. Agreement & Invite-Only Provisioning",
        paragraphs: [
          `These Terms of Service ("Terms") form a legally binding contract between ${entity.firmName} (${entity.legalForm}, ${entity.udyamNumber}) ("${entity.firmName}", "we", "us") and the salon or business entity onboarded onto Galla ("Client", "Salon", "you").`,
          `Galla has no public self-registration. Accounts are provisioned by ${entity.firmName} after onboarding confirmation, and accessing or unlocking the counter portal constitutes acceptance of these Terms alongside any executed B2B Subscription Agreement.`,
        ],
      },
      {
        id: "license-single-branch",
        title: "2. License Scope & Permitted Use",
        bullets: [
          {
            label: "Single-Branch Usage",
            text: `Unless explicitly agreed in writing by ${entity.firmName}, each provisioned tenant account licenses one physical salon/parlour branch to use Galla for internal counter billing, bookings, inventory, supplier bills, customer khata, expenses, and analytics.`,
          },
          {
            label: "Acceptable Use & Suspension Without Refund",
            text: `You may not resell, white-label, reverse-engineer, scrape, share credentials across unrelated businesses, probe tenant isolation boundaries, or upload unlawful, fraudulent, or illegal data. ${entity.firmName} reserves the right to immediately suspend or terminate violating accounts without refund.`,
          },
        ],
      },
      {
        id: "pin-account-security",
        title: "3. Dual-PIN Access & Counter Security",
        paragraphs: [
          "Galla enforces two-tier security: a shared shop login plus a 6-digit Owner PIN (full financial analytics and PIN settings) and Staff PIN (counter operations and Today's summary only).",
        ],
        bullets: [
          {
            label: "Your Credential Responsibility",
            text: "You are solely responsible for setting strong, distinct Owner and Staff PINs, rotating the Staff PIN when employees leave, and safeguarding shop email credentials.",
          },
          {
            label: "No Liability for Internal Actions",
            text: `${entity.firmName} is not responsible for unauthorised discounts, refunds, inventory adjustments, stock transfers, or cash drawer shortages carried out using a valid or shared Owner/Staff PIN on your counter.`,
          },
        ],
      },
      {
        id: "billing-tax-disclaimer",
        title: "4. Operational Data, Accounting & GST Disclaimer",
        callout: {
          title: "Software Tool — Not Tax or Legal Advice",
          text: "Galla provides GST breakdown helpers, HSN fields, inventory valuations, and transaction P&L summaries to assist salon bookkeeping. Your Salon remains 100% responsible for verifying tax percentages, invoice sequences, GST returns, and statutory compliance with a qualified accountant.",
        },
        paragraphs: [
          "Similarly, all customer phone numbers, consent for WhatsApp follow-ups, supplier terms, and service pricing entered into Galla are controlled solely by the Salon.",
        ],
      },
      {
        id: "plans-payment-expiry",
        title: "5. Subscriptions, Billing & Expiry",
        bullets: [
          {
            label: "Supported Plans & Add-Ons",
            text: `Galla offers Trial, Monthly, Quarterly, and Yearly subscription plans plus optional paid feature add-ons managed via out-of-band commercial billing and activated by ${entity.firmName} HQ.`,
          },
          {
            label: "Commercial Receipts & Cash Limit",
            text: `${gstNote} In accordance with Section 269ST of the Income-tax Act, 1961, cash payments are accepted strictly below ₹2,00,000; higher amounts must be settled via UPI or bank transfer.`,
          },
          {
            label: "Advance Renewal Reminders & Automatic Expiry Lock",
            text: "Automated renewal reminder emails are sent ahead of subscription expiry so your salon is alerted before peak operating hours. Plans automatically suspend portal access upon reaching their expiry timestamp unless renewed beforehand, and operational data is retained for 30 calendar days under our Refund & Cancellation Policy.",
          },
        ],
      },
      {
        id: "availability-ip",
        title: "6. Service Availability & Intellectual Property",
        paragraphs: [
          "We strive for reliable counter uptime but provide Galla on an \"AS IS\" and \"AS AVAILABLE\" basis. Temporary interruptions for maintenance, internet connectivity issues at the salon, or upstream cloud outages (MongoDB Atlas, Vercel, Pusher, Brevo) do not constitute breach or entitle refunds.",
          `All source code, UI design systems, trademarks (\`Galla\`, \`${entity.firmName}\`), and software workflows remain ${entity.firmName}'s exclusive intellectual property. You retain complete ownership of all salon, customer, and transaction records you enter.`,
        ],
      },
      {
        id: "liability-indemnity-law",
        title: "7. Limitation of Liability, Indemnity & Governing Law",
        bullets: [
          {
            label: "Liability Cap",
            text: `To the maximum extent permitted by Indian law, ${entity.firmName} and its partners shall not be liable for indirect, incidental, lost-profit, or business-interruption damages. Our total aggregate liability under any claim is strictly capped at the subscription fees actually paid by your Salon to ${entity.firmName} during the preceding three (3) months.`,
          },
          {
            label: "Client Indemnification",
            text: `You agree to indemnify ${entity.firmName} against third-party claims (including claims from your walk-in clients, suppliers, employees, or tax authorities) arising out of your data, pricing, GST filings, or unlawful messaging.`,
          },
          {
            label: "Governing Law & Jurisdiction",
            text: `These Terms are governed by the laws of India, with exclusive jurisdiction vested in the competent courts at ${entity.jurisdictionCity}, India.`,
          },
        ],
      },
    ],
  };
}

export function buildRefundPolicyDoc(
  entity: ProviderLegalEntityConfig = DEFAULT_PROVIDER_LEGAL_ENTITY,
): LegalDocumentDefinition {
  const gstNote = getProviderGstNote(entity);
  return {
    slug: "/refund-policy",
    eyebrow: "Billing, Expiry & Refunds",
    title: "Refund &",
    highlight: "Cancellation Policy",
    subtitle:
      "Clear rules on subscription activation, non-refundable fees, billing error corrections, account suspension, and post-expiry data retention.",
    effectiveDate: "December 8, 2026",
    lastUpdated: "December 8, 2026",
    summaryPoints: [
      "All paid subscription plans and feature add-ons are non-refundable once activated.",
      "Verified duplicate payments or billing/technical non-activation errors are refunded within 7–14 business days.",
      "Expired accounts retain operational data for 30 calendar days before permanent purge.",
    ],
    sections: [
      {
        id: "no-refund-rule",
        title: "1. Non-Refundable Once Activated",
        paragraphs: [
          "Because Galla is provisioned directly for each salon with dedicated onboarding, database tenancy setup, and optional trial evaluation prior to payment, all subscription charges (Monthly, Quarterly, Yearly, and Feature Add-ons) are strictly non-refundable once the plan or add-on is activated on your tenant account.",
          "No partial, pro-rata, or unused-period refunds are provided for mid-cycle cancellations, lower counter usage, staff turnover, or voluntary closure of a salon.",
        ],
      },
      {
        id: "billing-errors",
        title: "2. Exceptions: Duplicate Charges & Billing Errors",
        paragraphs: ["Refunds are granted solely in verifiable error situations:"],
        bullets: [
          {
            label: "Duplicate Payment",
            text: "If you accidentally transfer the same subscription invoice twice via UPI or bank transfer.",
          },
          {
            label: "Over-Collection / Unactivated Payment",
            text: "If an amount higher than the agreed commercial bill was collected, or payment was received without the corresponding plan ever being activated.",
          },
          {
            label: "Claim Window & Timeline",
            text: `Email payment proof (UTR/transaction reference, receipt number, and registered salon name) to ${entity.contactEmail} within 7 calendar days of payment. Verified refunds are processed back to the original payment source within 7–14 business days.`,
          },
        ],
      },
      {
        id: "gst-commercial-bills",
        title: "3. Commercial Bills, Tax Status & Cash Limit",
        paragraphs: [
          gstNote,
          "Amounts stated on your signed Commercial Bill / Payment Receipt are the final net payable fees. Per Section 269ST of the Income-tax Act, 1961, cash payments are accepted strictly below ₹2,00,000; any amount of ₹2,00,000 or more must be paid electronically (UPI/NEFT/IMPS/RTGS).",
        ],
      },
      {
        id: "cancellation-suspension",
        title: "4. Renewal Reminders, Cancellation & Expiry Behaviour",
        bullets: [
          {
            label: "Advance Renewal Reminders",
            text: "Automated email reminders are sent before your subscription expiry date so salons are not caught off guard by an automatic lockout during peak counter hours.",
          },
          {
            label: "Stopping Future Renewals",
            text: "Since subscriptions are renewed manually upon confirmation rather than via hidden auto-debit, you may decline renewal at any time before your expiry date. Your account stays active until the end of the already-paid term.",
          },
          {
            label: "Suspension on Expiry or Abuse",
            text: "Upon reaching the plan expiry timestamp without renewal, the salon account is automatically locked (`suspended`) until renewed. Accounts may also be suspended or terminated without refund in cases of portal abuse, scraping, or unlawful data uploads.",
          },
        ],
      },
      {
        id: "post-expiry-data",
        title: "5. 30-Day Post-Expiry Data Retention",
        callout: {
          title: "30-Day Recovery & Export Window",
          text: `After plan expiry or voluntary cancellation, your salon's database records (orders, customers, inventory, expenses) are preserved safely for 30 calendar days. Renewing within 30 days restores full access immediately; after 30 days, ${entity.firmName} may permanently delete or anonymise operational records.`,
        },
        paragraphs: [
          `To request assistance with renewal or data export during the 30-day window, contact ${entity.contactEmail}.`,
        ],
      },
    ],
  };
}

export const PRIVACY_POLICY_DOC = buildPrivacyPolicyDoc(DEFAULT_PROVIDER_LEGAL_ENTITY);
export const TERMS_OF_SERVICE_DOC = buildTermsOfServiceDoc(DEFAULT_PROVIDER_LEGAL_ENTITY);
export const REFUND_POLICY_DOC = buildRefundPolicyDoc(DEFAULT_PROVIDER_LEGAL_ENTITY);

export const LEGAL_DOCUMENTS: Record<
  LegalDocumentDefinition["slug"],
  LegalDocumentDefinition
> = {
  "/privacy": PRIVACY_POLICY_DOC,
  "/terms": TERMS_OF_SERVICE_DOC,
  "/refund-policy": REFUND_POLICY_DOC,
};

export const LEGAL_NAV_LINKS = [
  { href: "/privacy" as const, label: "Privacy Policy" },
  { href: "/terms" as const, label: "Terms of Service" },
  { href: "/refund-policy" as const, label: "Refund Policy" },
];
