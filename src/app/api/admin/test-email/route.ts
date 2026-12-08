import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { verifyEmailConfig, sendEmail, GALLA_EMAIL_IDENTITIES } from "@/lib/email/email-service";
import { renderOtpEmail } from "@/lib/email/templates/otp-template";
import { renderWelcomeEmail } from "@/lib/email/templates/welcome-template";
import { renderOrderReceiptEmail } from "@/lib/email/templates/order-receipt-template";
import { verifyCronSecretRequest } from "@/lib/auth/admin-auth";
import { getCanonicalAppOrigin } from "@/lib/auth/hq-host";

export const dynamic = "force-dynamic";

const testEmailPayloadSchema = z.object({
  to: z.string().trim().email("Valid recipient email is required."),
  type: z.enum(["otp", "welcome", "receipt"]).default("otp"),
});

async function dispatchTestEmail(to: string, type: "otp" | "welcome" | "receipt") {
  let html = "";
  let text = "";
  let subject = "";

  if (type === "welcome") {
    const res = renderWelcomeEmail({
      salonName: "Aashika Beauty Care (Test)",
      ownerName: "Salon Owner",
      loginUrl: `${getCanonicalAppOrigin()}/login`,
      tempPassword: "demo-password-123",
    });
    html = res.html;
    text = res.text;
    subject = "[Test] Welcome to Galla Platform — FourierTech";
  } else if (type === "receipt") {
    const res = renderOrderReceiptEmail({
      customerName: "Priya Sharma",
      salonName: "Aashika Beauty Care",
      orderNumber: "ORD-9901",
      items: [
        { name: "Diamond Facial Treatment", type: "service", price: 1200, qty: 1 },
        { name: "Hair Spa & Conditioning", type: "service", price: 850, qty: 1 },
        { name: "Moroccan Argan Hair Serum", type: "product", price: 650, qty: 1 },
      ],
      subtotal: 2700,
      discountAmount: 200,
      totalAmount: 2500,
      advancePaid: 2500,
      dueAmount: 0,
      paymentMode: "UPI",
    });
    html = res.html;
    text = res.text;
    subject = "[Test] Receipt for ORD-9901 — Aashika Beauty Care";
  } else {
    const res = renderOtpEmail({
      salonName: "Aashika Beauty Care",
      otp: "849201",
      expiresInMinutes: 15,
      purpose: "System Diagnostic Test",
    });
    html = res.html;
    text = res.text;
    subject = "[Test] Your verification code is 849201 — Galla";
  }

  const replyTo =
    type === "receipt"
      ? GALLA_EMAIL_IDENTITIES.BILLING
      : type === "welcome"
      ? GALLA_EMAIL_IDENTITIES.CONTACT
      : GALLA_EMAIL_IDENTITIES.SUPPORT;

  const result = await sendEmail({
    to,
    subject,
    html,
    text,
    replyTo,
    tags: ["test", type],
  });

  return NextResponse.json({
    recipient: to,
    type,
    result,
  });
}

/**
 * GET /api/admin/test-email
 * Checks Brevo connection status or sends a test email if ?to=recipient@example.com is provided.
 */
export async function GET(request: NextRequest) {
  const authCheck = verifyCronSecretRequest(request, {
    allowDevBypass: true,
    extraHeaderName: "x-admin-secret",
  });
  if (!authCheck.ok) {
    return NextResponse.json({ error: authCheck.error }, { status: authCheck.status });
  }

  const to = request.nextUrl.searchParams.get("to");
  const typeParam = request.nextUrl.searchParams.get("type") || "otp";

  // If no recipient is provided, return connection status
  if (!to) {
    const status = await verifyEmailConfig();
    return NextResponse.json({
      service: "Brevo Transactional Email",
      domain: "fouriertech.in",
      identities: {
        sender: `${process.env.EMAIL_FROM_NAME || "Galla"} <${process.env.EMAIL_FROM_ADDRESS || "noreply@fouriertech.in"}>`,
        supportReplyTo: `${process.env.EMAIL_SUPPORT_ADDRESS || "galla.support@fouriertech.in"}`,
        billingReplyTo: `${process.env.EMAIL_BILLING_ADDRESS || "galla.billing@fouriertech.in"}`,
        contactReplyTo: `${process.env.EMAIL_CONTACT_ADDRESS || "galla.contact@fouriertech.in"}`,
      },
      status,
      help: "Provide ?to=your-email@example.com&type=otp|receipt|welcome to dispatch a live test email.",
    });
  }

  const parsed = testEmailPayloadSchema.safeParse({ to, type: typeParam });
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid query parameters" },
      { status: 400 }
    );
  }

  return dispatchTestEmail(parsed.data.to, parsed.data.type);
}

/**
 * POST /api/admin/test-email
 * Accepts JSON: { to: string, type?: "otp" | "welcome" | "receipt" }
 */
export async function POST(request: NextRequest) {
  const authCheck = verifyCronSecretRequest(request, {
    allowDevBypass: true,
    extraHeaderName: "x-admin-secret",
  });
  if (!authCheck.ok) {
    return NextResponse.json({ error: authCheck.error }, { status: authCheck.status });
  }

  try {
    const body = await request.json();
    const parsed = testEmailPayloadSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid request payload" },
        { status: 400 }
      );
    }

    return dispatchTestEmail(parsed.data.to, parsed.data.type);
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
}
