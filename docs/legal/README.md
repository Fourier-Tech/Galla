# Galla Legal & Commercial Documentation Pack

This folder holds the **client-facing printable templates and PDFs** used when onboarding and charging paying salons out-of-band, matching the public web pages published at:

- `/privacy` (`src/app/privacy/page.tsx`)
- `/terms` (`src/app/terms/page.tsx`)
- `/refund-policy` (`src/app/refund-policy/page.tsx`)

---

## Files in This Folder

| File | Purpose | When to Use |
| :--- | :--- | :--- |
| `B2B_SUBSCRIPTION_AGREEMENT.html` / `.pdf` | 2-page Master Salon Subscription Agreement + DPDP Act 2023 Annex | Sign **once** per salon before activating their paid plan |
| `COMMERCIAL_BILL_RECEIPT.html` / `.pdf` | 1-page Non-GST Commercial Bill & Payment Receipt | Issue & get confirmed on **every** initial payment, renewal, or add-on |

---

## Placeholders to Fill Before Sharing With Clients

Update both **`src/lib/legal/policies.ts`** (for the live website) and the highlighted placeholders in the HTML templates:

1. `[Registered Office Address, Gujarat, India]` — FourierTech Partnership Firm registered address
2. `[Partner Name]` / `[Authorised Partner / Grievance Officer Name]`
3. `[City, Gujarat]` — Competent court jurisdiction city (e.g. `Ahmedabad, Gujarat`)

---

## How to Export / Re-Generate PDFs From HTML

Open either `.html` file in Chrome/Edge and press **`Ctrl + P` -> Save as PDF** (Margins: Default, Headers and footers: Off), or run from PowerShell:

```powershell
& "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe" --headless --disable-gpu --no-pdf-header-footer --print-to-pdf="C:\Study\PN\Galla\docs\legal\B2B_SUBSCRIPTION_AGREEMENT.pdf" "file:///C:/Study/PN/Galla/docs/legal/B2B_SUBSCRIPTION_AGREEMENT.html"
& "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe" --headless --disable-gpu --no-pdf-header-footer --print-to-pdf="C:\Study\PN\Galla\docs\legal\COMMERCIAL_BILL_RECEIPT.pdf" "file:///C:/Study/PN/Galla/docs/legal/COMMERCIAL_BILL_RECEIPT.html"
```

---

## Prompt for Any External AI Tool (To Fill Per-Client Details & Generate Custom Agreement / Receipt)

Copy and paste this prompt into ChatGPT / Claude / Gemini (or an AI PDF/Docx generator) whenever onboarding a new salon:

```text
Act as an Indian B2B SaaS commercial legal drafter. Prepare two clean, A4 print-ready documents for a salon software subscription in India based strictly on these details:

[PROVIDER DETAILS — FOURIERTECH]
- Legal Entity: FourierTech (Partnership Firm, MSME Udyam Registered)
- Udyam Registration Number: UDYAM-GJ-01-0703853
- Registered Office Address: <INSERT ADDRESS>
- Authorised Partner & Grievance Officer: <INSERT PARTNER NAME>
- Support & Legal Email: galla.contact@fouriertech.in
- Court Jurisdiction: <INSERT CITY, GUJARAT>, India
- Tax & Cash Limit: Not registered under GST (Non-GST commercial bill/receipt; no GST charged, no ITC claimable); cash receipts strictly below ₹2,00,000 per Section 269ST of the Income-tax Act, 1961

[CLIENT SALON DETAILS]
- Salon Business Name: <INSERT SALON NAME>
- Owner / Authorised Signatory: <INSERT OWNER NAME>
- Phone: <INSERT +91 PHONE>
- Login Email: <INSERT SALON EMAIL>
- Tenant Code: <INSERT TENANT CODE>
- Branch Address: <INSERT SALON ADDRESS>
- Salon GSTIN (if any): <INSERT GSTIN OR "N/A">

[COMMERCIAL TERMS]
- Plan Tier: <Trial / Monthly / Quarterly / Yearly>
- Feature Add-Ons: <None / List Add-Ons>
- Term Dates: <DD/MM/YYYY> to <DD/MM/YYYY>
- Subscription Amount Paid: ₹<INSERT AMOUNT>
- Payment Mode & UTR/Ref No.: <UPI / Bank / Cash> — <INSERT REF>
- Agreement Ref / Receipt No.: <AGR-YYYY-XXXX> / <REC-YYYY-XXXX>

REQUIREMENTS:
1. Document 1 — Master B2B Salon Subscription & Service Agreement (max 2–3 pages, crisp legal English, clear Commercial Schedule table + dual signature blocks):
   - Single-branch B2B license for Galla (app.galla.fouriertech.in) plus Acceptable Use clause reserving immediate suspension without refund for portal abuse, scraping, credential sharing, or illegal data uploads.
   - Strict non-refundable once activated (only verified duplicate/billing-error refunds within 7 days).
   - Automated renewal reminder emails sent before expiry to avoid surprise lockouts during peak hours, immediate suspension on expiry, + 30-day post-expiry data retention before permanent deletion.
   - Dual-PIN disclaimer (Salon owns Owner/Staff PIN secrecy; Provider not liable for internal staff actions/cash loss).
   - GST & Accounting disclaimer (software bookkeeping helper only, not tax advice; Salon owns GST filing accuracy) + Section 269ST cash limit (< ₹2,00,000).
   - DPDP Act 2023 Annex (Salon = Data Fiduciary for walk-in customer data; FourierTech = Data Processor using isolated multi-tenant MongoDB Atlas, Vercel, Pusher, Brevo; client-side wa.me WhatsApp links only; audited 60-second support impersonation with reason logging).
   - Liability cap = subscription fees actually paid in preceding 3 months; governing law of India + <CITY, GUJARAT> courts; spell out full URLs galla.fouriertech.in/terms, galla.fouriertech.in/privacy, and galla.fouriertech.in/refund-policy.
2. Document 2 — 1-Page Non-GST Commercial Bill & Payment Receipt:
   - Shows FourierTech Udyam details, Non-GST + Section 269ST cash-limit declaration banner, Client & UTR payment table, plan amount, non-refundable & 30-day retention acknowledgement box referencing galla.fouriertech.in/terms, galla.fouriertech.in/privacy, and galla.fouriertech.in/refund-policy, and Client + Provider signature blocks.
```
