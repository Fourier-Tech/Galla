import type { ProviderLegalEntityConfig } from "@/lib/legal/policies";

export interface ClientDocumentInput {
  salonName: string;
  tenantCode: string;
  ownerName: string;
  phone: string;
  ownerEmail: string;
  branchAddress: string;
  salonGstin: string;
}

export interface CommercialDocumentInput {
  docRef: string;
  effectiveDate: string;
  agreementRef?: string;
  planName: string;
  addonsSummary: string;
  periodStart: string;
  periodEnd: string;
  amountInr: number;
  paymentModeLabel: string;
  transactionRef: string;
  paymentDate: string;
}

function escapeHtml(raw: string): string {
  return String(raw || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatField(value: string, fallback: string): string {
  const trimmed = value.trim();
  if (!trimmed || (trimmed.startsWith("[") && trimmed.endsWith("]"))) {
    return `<span class="placeholder">${escapeHtml(trimmed || fallback)}</span>`;
  }
  return escapeHtml(trimmed);
}

function formatAmount(amount: number): string {
  const safe = Number.isFinite(amount) && amount >= 0 ? amount : 0;
  return safe.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function getGstSummary(provider: ProviderLegalEntityConfig) {
  if (provider.isGstRegistered && provider.gstin.trim()) {
    return {
      supplierTag: `GSTIN: ${escapeHtml(provider.gstin.trim())}`,
      badgeLabel: "COMMERCIAL TAX RECEIPT",
      agreementTaxBullet: `<strong>GST Billing &amp; Cash Limit:</strong> Applicable GST applies under GSTIN <strong>${escapeHtml(provider.gstin.trim())}</strong>. Per Section 269ST of the Income-tax Act, 1961, cash payments are accepted strictly below &#8377;2,00,000; higher amounts must be paid via UPI or bank transfer.`,
      receiptTotalLabel: "Total Amount Received",
      receiptNotice: `<strong>Tax &amp; Payment Compliance:</strong> Issued under GSTIN <strong>${escapeHtml(provider.gstin.trim())}</strong>. Per Section 269ST of the Income-tax Act, 1961, cash payments are accepted strictly below &#8377;2,00,000; amounts of &#8377;2,00,000+ require UPI/bank transfer.`,
      feeSuffix: `GSTIN ${escapeHtml(provider.gstin.trim())}`,
    };
  }
  return {
    supplierTag: "Non-GST Registered Commercial Supplier",
    badgeLabel: "NON-GST COMMERCIAL RECEIPT",
    agreementTaxBullet: `<strong>Non-GST Billing &amp; Cash Limit:</strong> As an unregistered supplier under the GST Act, ${escapeHtml(provider.firmName)} issues commercial bills and payment receipts without GST or Input Tax Credit. Per Section 269ST of the Income-tax Act, 1961, cash payments are accepted strictly below &#8377;2,00,000; higher amounts must be paid via UPI or bank transfer.`,
    receiptTotalLabel: "Total Amount Received (Inclusive &mdash; No GST Charged)",
    receiptNotice: `<strong>Tax &amp; Payment Compliance:</strong> ${escapeHtml(provider.firmName)} is currently an unregistered supplier under the Goods and Services Tax (GST) Act (no GST charged; no Input Tax Credit claimable). Per Section 269ST of the Income-tax Act, 1961, cash payments are accepted strictly below &#8377;2,00,000; amounts of &#8377;2,00,000+ require UPI/bank transfer.`,
    feeSuffix: `Non-GST Commercial Fee &mdash; ${escapeHtml(provider.firmName)} is not currently GST-registered`,
  };
}

export function buildSafeDocumentTitle(
  salonName: string,
  docType: "agreement" | "receipt",
  docRef?: string,
): string {
  const cleanSalon = (salonName || "Salon").replace(/[\\/:*?"<>|]/g, "").trim() || "Salon";
  const kind = docType === "agreement" ? "Agreement" : "Bill";
  const cleanRef = (docRef || "").replace(/[\\/:*?"<>|]/g, "").trim();
  return cleanRef ? `${cleanSalon} - ${kind} (${cleanRef})` : `${cleanSalon} - ${kind}`;
}

export function renderClientAgreementHtml(params: {
  provider: ProviderLegalEntityConfig;
  client: ClientDocumentInput;
  commercial: CommercialDocumentInput;
}): string {
  const { provider, client, commercial } = params;
  const gst = getGstSummary(provider);
  const docTitle = buildSafeDocumentTitle(client.salonName, "agreement", commercial.docRef);

  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title>${escapeHtml(docTitle)}</title>
    <style>
      @page { size: A4; margin: 0; }
      * { box-sizing: border-box; }
      body {
        margin: 0; padding: 0;
        font-family: "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        color: #18141a; background: #ffffff;
        font-size: 9.6pt; line-height: 1.4;
      }
      .print-frame { width: 100%; border-collapse: collapse; }
      .print-head, .print-foot { display: none; }
      .print-body { padding: 18px 22px; }
      .doc-shell { max-width: 780px; margin: 0 auto; }
      @media print {
        .print-head { display: table-header-group; }
        .print-foot { display: table-footer-group; }
        .print-head td, .print-foot td { height: 12mm; padding: 0; border: none; }
        .print-body { padding: 0 15mm; }
        .doc-shell { max-width: none; }
      }
      h2 {
        font-size: 10.2pt; margin: 11px 0 4px 0; padding-bottom: 2px;
        border-bottom: 1px solid #e6dfe4; color: #0f766e;
        break-after: avoid; page-break-after: avoid;
      }
      li { margin-bottom: 3.5px; break-inside: avoid; page-break-inside: avoid; }
      .header {
        display: flex; justify-content: space-between; align-items: flex-start; gap: 16px;
        border-bottom: 2px solid #0f766e; padding-bottom: 10px; margin-bottom: 12px;
      }
      .brand-title { font-size: 16.5pt; font-weight: 700; letter-spacing: -0.02em; margin: 0; }
      .brand-sub { font-size: 8.8pt; color: #5b535e; margin-top: 2px; }
      .doc-meta { text-align: right; font-size: 8.8pt; color: #5b535e; }
      .doc-meta strong { color: #18141a; }
      h1 { font-size: 13pt; margin: 0 0 5px 0; }
      p { margin: 4px 0; }
      ul { margin: 4px 0 4px 18px; padding: 0; }
      .placeholder {
        background: #fef3c7; color: #78350f; padding: 0 4px; border-radius: 3px; font-weight: 600;
      }
      .data-table { width: 100%; border-collapse: collapse; margin: 7px 0; font-size: 9.2pt; }
      .data-table th, .data-table td { border: 1px solid #dcd4da; padding: 5.5px 8px; text-align: left; vertical-align: top; }
      .data-table th { background: #f6f3f5; font-weight: 600; width: 27%; }
      .callout {
        border: 1px solid #99d5cf; background: #f0faf9; border-radius: 6px;
        padding: 7px 10px; margin: 7px 0; font-size: 9.1pt; break-inside: avoid;
      }
      .signature-grid {
        display: grid; grid-template-columns: 1fr 1fr; gap: 18px;
        margin-top: 16px; break-inside: avoid;
      }
      .sig-box {
        border: 1px solid #dcd4da; border-radius: 6px; padding: 11px 13px;
        min-height: 158px; display: flex; flex-direction: column; justify-content: space-between;
      }
      .sig-heading {
        font-size: 9.2pt; font-weight: 700; border-bottom: 1px solid #ede7ec; padding-bottom: 4px;
      }
      .sig-line {
        border-top: 1px dashed #8a808d; padding-top: 6px; margin-top: 68px;
        font-size: 8.8pt; color: #5b535e;
      }
      .footer-note {
        margin-top: 14px; padding-top: 8px; border-top: 1px solid #e6dfe4;
        font-size: 8.5pt; color: #6b626e; text-align: center;
      }
    </style>
  </head>
  <body>
    <table class="print-frame">
      <thead class="print-head"><tr><td></td></tr></thead>
      <tfoot class="print-foot"><tr><td></td></tr></tfoot>
      <tbody>
        <tr>
          <td class="print-body">
    <div class="doc-shell">
      <header class="header">
        <div>
          <p class="brand-title">${escapeHtml(provider.brandName)} &mdash; Salon Operating Software</p>
          <div class="brand-sub">
            Operated by <strong>${escapeHtml(provider.firmName)}</strong> &middot; ${escapeHtml(provider.legalForm)}
          </div>
          <div class="brand-sub">
            Udyam No: <strong>${escapeHtml(provider.udyamNumber)}</strong> &middot; ${gst.supplierTag}
          </div>
        </div>
        <div class="doc-meta">
          <div><strong>Agreement Ref:</strong> ${formatField(commercial.docRef, "[AGR-YYYY-0001]")}</div>
          <div><strong>Effective Date:</strong> ${formatField(commercial.effectiveDate, "[DD/MM/YYYY]")}</div>
          <div><strong>Support:</strong> ${escapeHtml(provider.contactEmail)}</div>
        </div>
      </header>

      <h1>Master B2B Salon Subscription &amp; Service Agreement</h1>
      <p>
        This Agreement governs the commercial software subscription, operational use, and data processing between
        <strong>${escapeHtml(provider.firmName)}</strong> (&ldquo;Provider&rdquo;, &ldquo;we&rdquo;, &ldquo;us&rdquo;) and the Salon / Parlour
        Client identified below (&ldquo;Client&rdquo;, &ldquo;Salon&rdquo;, &ldquo;you&rdquo;).
      </p>

      <h2>1. Contracting Parties &amp; Commercial Schedule</h2>
      <table class="data-table">
        <tr>
          <th>Service Provider</th>
          <td>
            <strong>${escapeHtml(provider.firmName)}</strong> (${escapeHtml(provider.legalForm)}, Udyam No:
            <strong>${escapeHtml(provider.udyamNumber)}</strong>)<br />
            Registered Office: ${formatField(provider.registeredAddress, "[Registered Office Address]")}<br />
            Authorised Partner: ${formatField(provider.authorisedPartnerName, "[Partner Name]")} &middot; Email: ${escapeHtml(provider.contactEmail)}
          </td>
        </tr>
        <tr>
          <th>Client (Salon / Parlour)</th>
          <td>
            Business Name: <strong>${formatField(client.salonName, "[Client Salon Name]")}</strong> &middot; Tenant Code:
            <strong>${formatField(client.tenantCode, "[000X]")}</strong><br />
            Owner / Authorised Signatory: ${formatField(client.ownerName, "[Client Owner Name]")} &middot; Phone:
            ${formatField(client.phone, "[+91 XXXXX XXXXX]")}<br />
            Salon Email (Login ID): ${formatField(client.ownerEmail, "[owner@salon.com]")}<br />
            Branch Address: ${formatField(client.branchAddress, "[Salon Branch Address]")} &middot; Salon GSTIN:
            ${escapeHtml(client.salonGstin.trim() || "N/A")}
          </td>
        </tr>
        <tr>
          <th>Subscription &amp; Scope</th>
          <td>
            Plan Tier: <strong>${formatField(commercial.planName, "[Plan Name]")}</strong><br />
            Enabled Add-Ons: ${escapeHtml(commercial.addonsSummary.trim() || "None")}<br />
            Term Start: ${formatField(commercial.periodStart, "[DD/MM/YYYY]")} &middot; Term Expiry:
            ${formatField(commercial.periodEnd, "[DD/MM/YYYY]")}<br />
            Fee Agreed: <strong>&#8377;${formatAmount(commercial.amountInr)}</strong> (${gst.feeSuffix})
          </td>
        </tr>
      </table>

      <h2>2. Grant of License, Acceptable Use &amp; Single-Branch Scope</h2>
      <ul>
        <li>
          Provider grants Client a non-exclusive, non-transferable, revocable right to access and use the
          <strong>${escapeHtml(provider.brandName)}</strong> counter portal (<code>app.galla.fouriertech.in</code>) for the single physical salon branch
          listed above during the active subscription term.
        </li>
        <li>
          <strong>Acceptable Use:</strong> Client shall not sublicense, resell, white-label, share login access with
          unrelated third parties, reverse-engineer, scrape, attempt to bypass tenant isolation boundaries, or upload
          illegal or unlawful data. Provider reserves the right to immediately suspend or terminate accounts
          <strong>without refund</strong> for portal abuse, scraping, or unlawful data uploads.
        </li>
      </ul>

      <h2>3. Subscription Fees, Refunds &amp; Account Expiry</h2>
      <ul>
        <li>
          <strong>Non-Refundable Activation:</strong> All subscription and add-on fees are strictly
          <strong>non-refundable once activated</strong>, except verified duplicate payments or billing/technical non-activation
          errors reported within 7 calendar days with UTR proof.
        </li>
        <li>${gst.agreementTaxBullet}</li>
        <li>
          <strong>Renewal Reminders, Expiry &amp; 30-Day Data Retention:</strong> Automated reminder emails are dispatched
          ahead of plan expiry so Client is alerted before an automatic lockout during peak counter hours. Access suspends
          automatically upon expiry if not renewed, and operational data is retained safely for <strong>30 calendar days
          post-expiry</strong> for renewal or export before permanent purge.
        </li>
      </ul>

      <h2>4. Counter PIN Hygiene &amp; Financial / Tax Responsibility</h2>
      <div class="callout">
        <strong>Important Operational &amp; GST Disclaimer:</strong> ${escapeHtml(provider.brandName)} is a counter management software tool&mdash;not
        tax, legal, or chartered accounting advice. Client is solely responsible for verifying invoice sequences, HSN/GST rates, expense
        categories, and statutory filings.
      </div>
      <ul>
        <li>
          <strong>Owner PIN &amp; Staff PIN:</strong> Client controls its shop password and 6-digit Owner/Staff PINs and must rotate
          the Staff PIN whenever personnel change. ${escapeHtml(provider.firmName)} is not liable for internal employee misuse, cash
          drawer discrepancies, discounts, refunds, or stock adjustments recorded via valid PIN access.
        </li>
        <li>
          <strong>Customer WhatsApp Links:</strong> ${escapeHtml(provider.brandName)} opens client-side <code>wa.me</code> links on Client&rsquo;s device; Client warrants it holds
          customer consent before sending messages.
        </li>
      </ul>

      <h2>5. Annex A &mdash; Data Processing &amp; DPDP Act, 2023 Compliance</h2>
      <ul>
        <li>
          <strong>Roles:</strong> Client is the <strong>Data Fiduciary</strong> for all walk-in customer, supplier, and
          bill records uploaded to its tenant; ${escapeHtml(provider.firmName)} acts solely as <strong>Data Processor</strong> on Client&rsquo;s behalf.
        </li>
        <li>
          <strong>Tenant Isolation &amp; Sub-Processors:</strong> Data is logically isolated by <code>tenantId</code> on cloud
          infrastructure (MongoDB Atlas, Vercel, Pusher Channels, Brevo). Provider never sells or shares Client&rsquo;s customer lists with
          third parties or competing salons.
        </li>
        <li>
          <strong>Audited Support Access:</strong> Upon Client support request, authorised Provider admins may access the account via
          time-limited (60-second token) support impersonation logged with an explicit support reason.
        </li>
      </ul>

      <h2>6. Limitation of Liability, Indemnity &amp; Governing Law</h2>
      <ul>
        <li>
          Software is provided &ldquo;AS IS&rdquo; and &ldquo;AS AVAILABLE&rdquo;. Neither party is liable for indirect, incidental, or
          consequential lost-profit damages.
        </li>
        <li>
          <strong>Maximum Liability Cap:</strong> ${escapeHtml(provider.firmName)}&rsquo;s total aggregate liability for any claim arising from
          this Agreement is capped at the subscription fees actually paid by Client in the preceding <strong>three (3) months</strong>.
        </li>
        <li>
          <strong>Indemnity:</strong> Client agrees to indemnify ${escapeHtml(provider.firmName)} against claims by Client&rsquo;s customers, staff, suppliers, or
          tax authorities arising from Client&rsquo;s entered data, pricing, or statutory filings.
        </li>
        <li>
          <strong>Jurisdiction:</strong> Governed by the laws of India, subject to the exclusive jurisdiction of competent courts at
          ${formatField(provider.jurisdictionCity, "[City, Gujarat]")}, India. The online Terms of Service
          (<code>galla.fouriertech.in/terms</code>), Privacy Policy (<code>galla.fouriertech.in/privacy</code>), and Refund Policy
          (<code>galla.fouriertech.in/refund-policy</code>) are incorporated by reference.
        </li>
      </ul>

      <section class="signature-grid">
        <div class="sig-box">
          <div class="sig-heading">For Client (Salon / Parlour Owner)</div>
          <div class="sig-line">
            Signature &amp; Salon Stamp (if applicable)<br />
            Name: ${formatField(client.ownerName, "[Client Owner Name]")}<br />
            Date: ${formatField(commercial.effectiveDate, "[DD/MM/YYYY]")}
          </div>
        </div>
        <div class="sig-box">
          <div class="sig-heading">For Provider (${escapeHtml(provider.firmName)})</div>
          <div class="sig-line">
            Authorised Signatory / Partner<br />
            Name: ${formatField(provider.authorisedPartnerName, "[Partner Name]")}<br />
            Date: ${formatField(commercial.effectiveDate, "[DD/MM/YYYY]")}
          </div>
        </div>
      </section>

      <div class="footer-note">
        ${escapeHtml(provider.brandName)} by ${escapeHtml(provider.firmName)} &middot; ${escapeHtml(provider.legalForm)} &middot; galla.fouriertech.in &middot;
        ${escapeHtml(provider.contactEmail)}
      </div>
    </div>
          </td>
        </tr>
      </tbody>
    </table>
  </body>
</html>`;
}

export function renderCommercialReceiptHtml(params: {
  provider: ProviderLegalEntityConfig;
  client: ClientDocumentInput;
  commercial: CommercialDocumentInput;
}): string {
  const { provider, client, commercial } = params;
  const gst = getGstSummary(provider);
  const docTitle = buildSafeDocumentTitle(client.salonName, "receipt", commercial.docRef);

  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title>${escapeHtml(docTitle)}</title>
    <style>
      @page { size: A4; margin: 0; }
      * { box-sizing: border-box; }
      body {
        margin: 0; padding: 0;
        font-family: "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        color: #18141a; background: #ffffff;
        font-size: 10pt; line-height: 1.44;
      }
      .print-frame { width: 100%; border-collapse: collapse; }
      .print-head, .print-foot { display: none; }
      .print-body { padding: 18px 22px; }
      .sheet {
        max-width: 760px; margin: 0 auto; padding: 18px 22px;
        border: 1px solid #e6dfe4; border-radius: 8px;
      }
      @media print {
        .print-head { display: table-header-group; }
        .print-foot { display: table-footer-group; }
        .print-head td, .print-foot td { height: 12mm; padding: 0; border: none; }
        .print-body { padding: 0 15mm; }
        .sheet { max-width: none; padding: 0; border: none; }
      }
      .top-bar {
        display: flex; justify-content: space-between; align-items: flex-start; gap: 16px;
        border-bottom: 2px solid #0f766e; padding-bottom: 12px; margin-bottom: 14px;
      }
      .firm-name { font-size: 17pt; font-weight: 700; margin: 0; letter-spacing: -0.02em; }
      .muted { color: #5b535e; font-size: 9pt; }
      .badge {
        display: inline-block; padding: 3px 9px; border-radius: 999px;
        background: #f0faf9; border: 1px solid #99d5cf; color: #0f766e;
        font-size: 8.5pt; font-weight: 700; margin-bottom: 4px;
      }
      .placeholder {
        background: #fef3c7; color: #78350f; padding: 0 4px; border-radius: 3px; font-weight: 600;
      }
      .two-col { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin: 12px 0; }
      .info-card {
        border: 1px solid #e2dade; border-radius: 6px; padding: 10px 12px;
        background: #faf8f9; font-size: 9.4pt;
      }
      .info-label {
        font-size: 8pt; text-transform: uppercase; letter-spacing: 0.05em;
        color: #6b626e; font-weight: 700; margin-bottom: 4px;
      }
      .bill-table { width: 100%; border-collapse: collapse; margin: 14px 0; font-size: 9.6pt; }
      .bill-table th, .bill-table td { border: 1px solid #dcd4da; padding: 8px 10px; text-align: left; }
      .bill-table th { background: #f6f3f5; font-weight: 600; }
      .num { text-align: right; font-variant-numeric: tabular-nums; }
      .total-row td { font-weight: 700; background: #f0faf9; font-size: 10.3pt; }
      .notice-box {
        border: 1px solid #e5d4b3; background: #fffbeb; border-radius: 6px;
        padding: 10px 12px; font-size: 9pt; color: #5b4312; margin: 12px 0;
      }
      .ack-box {
        border: 1px solid #dcd4da; border-radius: 6px; padding: 12px 14px;
        font-size: 9.1pt; background: #faf8f9; margin-top: 12px; break-inside: avoid;
      }
      .sig-row {
        display: grid; grid-template-columns: 1fr 1fr; gap: 18px;
        margin-top: 22px; break-inside: avoid;
      }
      .sig-block {
        border-top: 1px dashed #8a808d; padding-top: 6px; margin-top: 64px;
        font-size: 8.9pt; color: #5b535e;
      }
      .footer {
        margin-top: 16px; padding-top: 8px; border-top: 1px solid #e6dfe4;
        font-size: 8.5pt; color: #6b626e; text-align: center;
      }
    </style>
  </head>
  <body>
    <table class="print-frame">
      <thead class="print-head"><tr><td></td></tr></thead>
      <tfoot class="print-foot"><tr><td></td></tr></tfoot>
      <tbody>
        <tr>
          <td class="print-body">
    <div class="sheet">
      <div class="top-bar">
        <div>
          <p class="firm-name">${escapeHtml(provider.firmName)} &middot; ${escapeHtml(provider.brandName)} Software</p>
          <div class="muted">
            ${escapeHtml(provider.legalForm)} &middot; Udyam No: <strong>${escapeHtml(provider.udyamNumber)}</strong>
          </div>
          <div class="muted">
            Office: ${formatField(provider.registeredAddress, "[Registered Office Address]")}
          </div>
          <div class="muted">Email: ${escapeHtml(provider.contactEmail)} &middot; Website: galla.fouriertech.in</div>
        </div>
        <div style="text-align: right">
          <div class="badge">${gst.badgeLabel}</div>
          <div style="font-size: 10pt"><strong>Receipt No:</strong> ${formatField(commercial.docRef, "[REC-YYYY-0001]")}</div>
          <div class="muted"><strong>Receipt Date:</strong> ${formatField(commercial.effectiveDate, "[DD/MM/YYYY]")}</div>
          <div class="muted"><strong>Agreement Ref:</strong> ${escapeHtml(commercial.agreementRef?.trim() || "Per Terms of Service")}</div>
        </div>
      </div>

      <div class="two-col">
        <div class="info-card">
          <div class="info-label">Billed To (Client Salon)</div>
          <strong>${formatField(client.salonName, "[Client Salon Name]")}</strong><br />
          Owner / Signatory: ${formatField(client.ownerName, "[Client Owner Name]")}<br />
          Tenant Code: <strong>${formatField(client.tenantCode, "[000X]")}</strong> &middot; Phone:
          ${formatField(client.phone, "[+91 XXXXX XXXXX]")}<br />
          Address: ${formatField(client.branchAddress, "[Salon Branch Address]")}${client.salonGstin.trim() ? `<br />Salon GSTIN: ${escapeHtml(client.salonGstin.trim())}` : ""}
        </div>

        <div class="info-card">
          <div class="info-label">Payment Details</div>
          <strong>Mode:</strong> ${escapeHtml(commercial.paymentModeLabel || "UPI")}<br />
          <strong>Transaction / UTR Ref:</strong> ${escapeHtml(commercial.transactionRef.trim() || "Confirmed")}<br />
          <strong>Payment Date:</strong> ${formatField(commercial.paymentDate, "[DD/MM/YYYY]")}<br />
          <strong>Status:</strong> Paid in Full
        </div>
      </div>

      <table class="bill-table">
        <thead>
          <tr>
            <th>Description</th>
            <th>Subscription Period</th>
            <th class="num">Amount (&#8377;)</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>
              <strong>${escapeHtml(provider.brandName)} Salon Management Software &mdash; ${formatField(commercial.planName, "[Plan Name]")}</strong><br />
              <span class="muted">Single-branch salon counter access (<code>app.galla.fouriertech.in</code>)</span>
            </td>
            <td>
              ${formatField(commercial.periodStart, "[DD/MM/YYYY]")} to ${formatField(commercial.periodEnd, "[DD/MM/YYYY]")}
            </td>
            <td class="num">${formatAmount(commercial.amountInr)}</td>
          </tr>
          <tr>
            <td>
              <strong>Enabled Feature Add-Ons</strong><br />
              <span class="muted">${escapeHtml(commercial.addonsSummary.trim() || "None")}</span>
            </td>
            <td>Aligned with active plan</td>
            <td class="num">Included</td>
          </tr>
          <tr class="total-row">
            <td colspan="2">${gst.receiptTotalLabel}</td>
            <td class="num">&#8377;${formatAmount(commercial.amountInr)}</td>
          </tr>
        </tbody>
      </table>

      <div class="notice-box">${gst.receiptNotice}</div>

      <div class="ack-box">
        <strong>Client Confirmation &amp; Policy Acknowledgement:</strong>
        <p style="margin: 5px 0 0 0">
          I confirm activation/renewal of the above <strong>${escapeHtml(provider.brandName)}</strong> subscription under the executed B2B
          Subscription Agreement, Terms of Service (<code>galla.fouriertech.in/terms</code>), Privacy Policy
          (<code>galla.fouriertech.in/privacy</code>), and Refund Policy
          (<code>galla.fouriertech.in/refund-policy</code>). I acknowledge that
          <strong>subscription fees are strictly non-refundable once activated</strong> (except verified duplicate/billing
          errors) and that upon expiry, access locks and operational data is retained for <strong>30 calendar days</strong>
          before permanent purge.
        </p>

        <div class="sig-row">
          <div>
            <div class="sig-block">
              <strong>Client Signature &amp; Stamp</strong><br />
              Name: ${formatField(client.ownerName, "[Client Owner Name]")} &middot; Date:
              ${formatField(commercial.effectiveDate, "[DD/MM/YYYY]")}
            </div>
          </div>
          <div>
            <div class="sig-block">
              <strong>For ${escapeHtml(provider.firmName)} (Authorised Signatory)</strong><br />
              Name: ${formatField(provider.authorisedPartnerName, "[Partner Name]")} &middot; Date:
              ${formatField(commercial.effectiveDate, "[DD/MM/YYYY]")}
            </div>
          </div>
        </div>
      </div>

      <div class="footer">
        Thank you for choosing ${escapeHtml(provider.brandName)} &middot; Support: ${escapeHtml(provider.contactEmail)} &middot; Disputes subject to
        ${formatField(provider.jurisdictionCity, "[City, Gujarat]")} jurisdiction.
      </div>
    </div>
          </td>
        </tr>
      </tbody>
    </table>
  </body>
</html>`;
}
