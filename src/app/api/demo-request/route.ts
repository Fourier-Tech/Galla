import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { GALLA_EMAIL_IDENTITIES, sendEmail } from "@/lib/email/email-service";
import { escapeHtml, renderBaseLayout } from "@/lib/email/templates/base-layout";
import {
  checkDemoRequestRateLimitAsync,
  recordDemoRequestAsync,
} from "@/lib/auth/rate-limiter";

const demoRequestSchema = z.object({
  name: z.string().trim().min(2, "Please enter your name.").max(80),
  salonName: z.string().trim().min(2, "Please enter your salon or parlour name.").max(120),
  phone: z
    .string()
    .trim()
    .min(7, "Please enter a valid phone or WhatsApp number.")
    .max(20)
    .refine((val) => val.replace(/\D/g, "").length >= 10, {
      message: "Please enter at least 10 digits for phone/WhatsApp.",
    }),
  email: z
    .union([
      z.string().trim().email("Please enter a valid email address.").max(160),
      z.literal(""),
    ])
    .optional(),
  notes: z.string().trim().max(400).optional(),
  source: z.string().trim().max(120).optional(),
});

function resolveClientIp(request: NextRequest): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  return request.headers.get("x-real-ip")?.trim() || "unknown";
}

export async function POST(request: NextRequest) {
  try {
    const clientIp = resolveClientIp(request);
    const rate = await checkDemoRequestRateLimitAsync(clientIp);
    if (!rate.allowed) {
      return NextResponse.json(
        {
          success: false,
          error: `Too many demo requests. Please try again in ${Math.max(1, Math.ceil(rate.retryAfterSeconds / 60))} minute(s).`,
        },
        { status: 429 },
      );
    }

    const body = await request.json().catch(() => null);
    const parsed = demoRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: parsed.error.issues[0]?.message || "Please check the details and try again.",
        },
        { status: 400 },
      );
    }

    void recordDemoRequestAsync(clientIp).catch(() => {});

    const { name, salonName, phone, email, notes, source } = parsed.data;
    const cleanEmail = email?.trim() || "";
    const safeName = escapeHtml(name);
    const safeSalon = escapeHtml(salonName);
    const safePhone = escapeHtml(phone);
    const safeEmail = cleanEmail ? escapeHtml(cleanEmail) : "";
    const safeNotes = notes ? escapeHtml(notes) : "—";
    const safeSource = source ? escapeHtml(source) : "Landing Page";

    const contentHtml = `
      <h2 style="margin: 0 0 12px 0; font-size: 18px; font-weight: 700; color: #1c1917;">
        New Galla Demo Request
      </h2>
      <p style="margin: 0 0 16px 0; font-size: 14px; color: #44403c;">
        A salon owner requested a demo via <strong>galla.fouriertech.in</strong>.
      </p>
      <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #fafaf7; border: 1px solid #e5e4de; border-radius: 6px; padding: 14px 18px; font-size: 13.5px; line-height: 1.7; color: #1c1917;">
        <tr>
          <td style="width: 130px; color: #78716c;">Name:</td>
          <td><strong>${safeName}</strong></td>
        </tr>
        <tr>
          <td style="color: #78716c;">Salon Name:</td>
          <td><strong>${safeSalon}</strong></td>
        </tr>
        <tr>
          <td style="color: #78716c;">Phone / WhatsApp:</td>
          <td><strong>${safePhone}</strong></td>
        </tr>
        <tr>
          <td style="color: #78716c;">Email:</td>
          <td>${
            safeEmail
              ? `<a href="mailto:${safeEmail}" style="color: #8B4A5E;">${safeEmail}</a>`
              : "—"
          }</td>
        </tr>
        <tr>
          <td style="color: #78716c;">Source:</td>
          <td>${safeSource}</td>
        </tr>
        <tr>
          <td style="color: #78716c; vertical-align: top;">Notes:</td>
          <td style="white-space: pre-wrap;">${safeNotes}</td>
        </tr>
      </table>
    `;

    const html = renderBaseLayout({
      title: `Demo Request — ${salonName}`,
      previewText: `${name} (${salonName}) requested a live Galla demo.`,
      salonName,
      contentHtml,
    });

    const text = [
      "New Galla Demo Request",
      `Name: ${name}`,
      `Salon Name: ${salonName}`,
      `Phone / WhatsApp: ${phone}`,
      `Email: ${cleanEmail || "—"}`,
      `Source: ${source || "Landing Page"}`,
      `Notes: ${notes || "—"}`,
    ].join("\n");

    // ponytail: Dispatches leads directly by email without persisting to MongoDB. Upgrade path: save to a DemoLead collection for HQ CRM tracking.
    const emailResult = await sendEmail({
      to: GALLA_EMAIL_IDENTITIES.CONTACT.email,
      subject: `Demo Request: ${salonName} (${name})`,
      html,
      text,
      ...(cleanEmail ? { replyTo: { email: cleanEmail, name } } : {}),
      tags: ["demo-request", "marketing"],
    });

    if (!emailResult.success) {
      return NextResponse.json(
        {
          success: false,
          error: "Could not send request right now. Please use the direct email option below.",
        },
        { status: 502 },
      );
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("[POST /api/demo-request] Error:", err);
    return NextResponse.json(
      { success: false, error: "Unexpected error. Please try again." },
      { status: 500 },
    );
  }
}
