import { NextResponse } from "next/server";
import { Types } from "mongoose";
import { requireRoleSession } from "@/lib/auth/role-session";
import { connectToDatabase } from "@/lib/db/mongodb";
import Tenant from "@/lib/db/models/tenant.model";
import { Customer } from "@/lib/db/models/customer.model";
import { AcademyStudent } from "@/lib/db/models/academy-student.model";
import {
  WhatsappCampaign,
  type IWhatsappFailedRecipient,
} from "@/lib/db/models/whatsapp-campaign.model";
import { hasTenantFeature } from "@/lib/features/feature-gate";
import { WHATSAPP_OFFERS_FEATURE_KEY } from "@/lib/features/feature-registry";
import { decryptSecretToken } from "@/lib/security/token-crypto";
import {
  DEFAULT_FESTIVAL_WISH_TEXT,
  normalizeWhatsAppPhone,
  sanitizeMetaTemplateText,
  sendMetaTemplateMessage,
} from "@/lib/whatsapp/meta-cloud";
import { whatsappBroadcastSchema } from "@/lib/validations/dashboard";

const META_BATCH_CONCURRENCY = 10;

async function authorizeBroadcastTenant() {
  const authRes = await requireRoleSession({ allowedRoles: ["owner", "admin"] });
  if (!authRes.ok) {
    return { ok: false as const, status: authRes.status, error: authRes.error };
  }

  await connectToDatabase();
  const [hasFeature, tenant] = await Promise.all([
    hasTenantFeature(authRes.tenantId, WHATSAPP_OFFERS_FEATURE_KEY),
    Tenant.findById(authRes.tenantObjectId)
      .select("+whatsappConfig.encryptedAccessToken")
      .lean(),
  ]);

  if (!hasFeature) {
    return {
      ok: false as const,
      status: 403,
      error: "WhatsApp Offer Broadcasts add-on is not active on this salon plan.",
    };
  }

  const wc = tenant?.whatsappConfig;
  if (!wc?.enabled || !wc.phoneNumberId || !wc.encryptedAccessToken) {
    return {
      ok: false as const,
      status: 400,
      error: "Salon Meta WhatsApp Business credentials are not connected yet. Contact support.",
    };
  }

  let accessToken = "";
  try {
    accessToken = decryptSecretToken(wc.encryptedAccessToken);
  } catch {
    return {
      ok: false as const,
      status: 500,
      error: "Stored WhatsApp credentials could not be decrypted. Please re-save token in HQ.",
    };
  }

  return {
    ok: true as const,
    tenantId: authRes.tenantId,
    tenantObjectId: authRes.tenantObjectId,
    salonName: tenant?.name?.trim() || "Our Salon",
    role: authRes.role,
    accessToken,
    whatsappConfig: {
      phoneNumberId: wc.phoneNumberId,
      textTemplateName: wc.textTemplateName || "salon_offer_text",
      imageTemplateName: wc.imageTemplateName || "salon_offer_image",
      festivalTextTemplateName:
        wc.festivalTextTemplateName || "salon_festival_greeting",
      festivalImageTemplateName:
        wc.festivalImageTemplateName || "salon_festival_poster",
      templateLanguage: wc.templateLanguage || "en",
    },
  };
}

export async function GET() {
  try {
    const authRes = await requireRoleSession({ allowedRoles: ["owner", "admin"] });
    if (!authRes.ok) {
      return NextResponse.json({ error: authRes.error }, { status: authRes.status });
    }

    await connectToDatabase();
    const campaigns = await WhatsappCampaign.find({
      tenantId: authRes.tenantObjectId,
    })
      .sort({ createdAt: -1 })
      .limit(10)
      .lean();

    return NextResponse.json({
      success: true,
      campaigns: campaigns.map((c) => ({
        id: c._id.toString(),
        campaignType: c.campaignType || "offer",
        festivalGreeting: c.festivalGreeting || null,
        templateType: c.templateType,
        offerText: c.offerText,
        imageUrl: c.imageUrl || null,
        targetCount: c.targetCount,
        sentCount: c.sentCount,
        failedCount: c.failedCount,
        status: c.status,
        haltReason: c.haltReason || null,
        failedRecipients: c.failedRecipients || [],
        createdAt: c.createdAt ? new Date(c.createdAt).toISOString() : "",
      })),
    });
  } catch (err) {
    console.error("[GET /api/whatsapp/broadcast] Error:", err);
    return NextResponse.json(
      { error: "Failed to load broadcast history." },
      { status: 500 },
    );
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => null);
    const parsed = whatsappBroadcastSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid broadcast request." },
        { status: 400 },
      );
    }

    const authCtx = await authorizeBroadcastTenant();
    if (!authCtx.ok) {
      return NextResponse.json({ error: authCtx.error }, { status: authCtx.status });
    }

    const data = parsed.data;

    if (data.action === "start") {
      const hasImage = Boolean(data.imageUrl);
      const isFestival = data.campaignType === "festival";
      const templateName = isFestival
        ? hasImage
          ? authCtx.whatsappConfig.festivalImageTemplateName
          : authCtx.whatsappConfig.festivalTextTemplateName
        : hasImage
          ? authCtx.whatsappConfig.imageTemplateName
          : authCtx.whatsappConfig.textTemplateName;

      if (!templateName) {
        return NextResponse.json(
          { error: `Missing ${hasImage ? "image" : "text"} template configuration.` },
          { status: 400 },
        );
      }

      const cleanedOfferText = isFestival
        ? sanitizeMetaTemplateText(data.offerText || "", DEFAULT_FESTIVAL_WISH_TEXT)
        : sanitizeMetaTemplateText(data.offerText || "");
      if (!isFestival && cleanedOfferText.length < 3) {
        return NextResponse.json(
          { error: "Message text is too short." },
          { status: 400 },
        );
      }
      const cleanedFestivalGreeting = isFestival
        ? sanitizeMetaTemplateText(data.festivalGreeting || "")
        : "";
      if (isFestival && cleanedFestivalGreeting.length < 2) {
        return NextResponse.json(
          { error: "Festival greeting is required." },
          { status: 400 },
        );
      }

      const campaign = await WhatsappCampaign.create({
        tenantId: authCtx.tenantObjectId,
        createdBy: authCtx.role === "admin" ? "admin" : "owner",
        campaignType: isFestival ? "festival" : "offer",
        festivalGreeting: isFestival ? cleanedFestivalGreeting : null,
        templateType: hasImage ? "image" : "text",
        templateName,
        offerText: cleanedOfferText,
        imageUrl: data.imageUrl || null,
        imagePublicId: data.imagePublicId || null,
        targetCount: data.targetCount,
        sentCount: 0,
        failedCount: 0,
        attemptedPhones: [],
        failedRecipients: [],
        status: "sending",
      });

      return NextResponse.json({
        success: true,
        campaignId: campaign._id.toString(),
      });
    }

    if (!Types.ObjectId.isValid(data.campaignId)) {
      return NextResponse.json({ error: "Invalid campaign ID." }, { status: 400 });
    }

    if (data.action === "finish") {
      const campaign = await WhatsappCampaign.findOne({
        _id: data.campaignId,
        tenantId: authCtx.tenantObjectId,
      });
      if (!campaign) {
        return NextResponse.json({ error: "Campaign not found." }, { status: 404 });
      }

      if (campaign.status === "sending") {
        if (data.halted) {
          campaign.status = "halted";
          campaign.haltReason = data.haltReason || campaign.haltReason || "Stopped early";
        } else if (campaign.sentCount === 0 && campaign.failedCount > 0) {
          campaign.status = "failed";
        } else {
          campaign.status = "completed";
        }
        await campaign.save();
      }

      return NextResponse.json({
        success: true,
        status: campaign.status,
      });
    }

    // action === "chunk"
    const campaign = await WhatsappCampaign.findOne({
      _id: data.campaignId,
      tenantId: authCtx.tenantObjectId,
    })
      .select("+attemptedPhones")
      .lean();

    if (!campaign) {
      return NextResponse.json({ error: "Campaign not found." }, { status: 404 });
    }
    if (campaign.status === "halted") {
      return NextResponse.json(
        {
          success: false,
          halted: true,
          haltReason: campaign.haltReason || "Broadcast halted due to Meta account error.",
        },
        { status: 400 },
      );
    }

    const validIds = data.customerIds
      .filter((id) => Types.ObjectId.isValid(id))
      .map((id) => new Types.ObjectId(id));

    const customers =
      validIds.length === 0
        ? []
        : data.audienceType === "students"
          ? await AcademyStudent.find({
              _id: { $in: validIds },
              tenantId: authCtx.tenantObjectId,
            })
              .select("name phone")
              .lean()
          : await Customer.find({
              _id: { $in: validIds },
              tenantId: authCtx.tenantObjectId,
              isActive: true,
            })
              .select("name phone")
              .lean();

    const seenPhones = new Set<string>(campaign.attemptedPhones || []);
    const deliverables: Array<{ customerId: string; name: string; phoneDigits: string }> = [];
    const failedRecipients: IWhatsappFailedRecipient[] = [];
    const newAttemptedPhones: string[] = [];
    let skippedCount = 0;

    for (const c of customers) {
      const phoneDigits = normalizeWhatsAppPhone(c.phone);
      if (!phoneDigits) {
        failedRecipients.push({
          customerId: c._id.toString(),
          name: c.name || "Customer",
          phone: c.phone || "—",
          error: "Invalid or incomplete phone number",
        });
        continue;
      }

      if (seenPhones.has(phoneDigits)) {
        skippedCount++;
        continue;
      }

      seenPhones.add(phoneDigits);
      newAttemptedPhones.push(phoneDigits);
      deliverables.push({
        customerId: c._id.toString(),
        name: c.name || "there",
        phoneDigits,
      });
    }

    let sentCount = 0;
    let halted = false;
    let haltReason: string | null = null;

    for (let i = 0; i < deliverables.length; i += META_BATCH_CONCURRENCY) {
      if (halted) break;
      const batch = deliverables.slice(i, i + META_BATCH_CONCURRENCY);
      const results = await Promise.allSettled(
        batch.map((recipient) =>
          sendMetaTemplateMessage({
            phoneNumberId: authCtx.whatsappConfig.phoneNumberId,
            accessToken: authCtx.accessToken,
            toPhoneDigits: recipient.phoneDigits,
            templateName: campaign.templateName,
            templateLanguage: authCtx.whatsappConfig.templateLanguage,
            ...(campaign.campaignType === "festival"
              ? {
                  bodyParams: [
                    recipient.name,
                    campaign.festivalGreeting || "Warm Wishes",
                    authCtx.salonName,
                    campaign.offerText,
                  ],
                }
              : {
                  customerName: recipient.name,
                  offerText: campaign.offerText,
                }),
            imageUrl: campaign.imageUrl || undefined,
          }),
        ),
      );

      results.forEach((settled, idx) => {
        const recipient = batch[idx];
        if (settled.status === "fulfilled") {
          const res = settled.value;
          if (res.ok) {
            sentCount++;
          } else {
            failedRecipients.push({
              customerId: recipient.customerId,
              name: recipient.name,
              phone: recipient.phoneDigits,
              error: res.message,
            });
            if (res.isFatalAccountError && !halted) {
              halted = true;
              haltReason = res.message;
            }
          }
        } else {
          failedRecipients.push({
            customerId: recipient.customerId,
            name: recipient.name,
            phone: recipient.phoneDigits,
            error: "Unexpected send failure.",
          });
        }
      });
    }

    const failedCount = failedRecipients.length;
    await WhatsappCampaign.updateOne(
      { _id: campaign._id, tenantId: authCtx.tenantObjectId },
      {
        $inc: { sentCount, failedCount },
        ...(newAttemptedPhones.length > 0
          ? { $addToSet: { attemptedPhones: { $each: newAttemptedPhones } } }
          : {}),
        ...(failedRecipients.length > 0
          ? { $push: { failedRecipients: { $each: failedRecipients } } }
          : {}),
        ...(halted
          ? {
              $set: {
                status: "halted",
                haltReason: haltReason || "Meta account-level failure",
              },
            }
          : {}),
      },
    );

    return NextResponse.json({
      success: !halted,
      sentCount,
      failedCount,
      skippedCount,
      failedRecipients,
      halted,
      haltReason,
    });
  } catch (err) {
    console.error("[POST /api/whatsapp/broadcast] Error:", err);
    return NextResponse.json(
      { error: "Failed to process WhatsApp broadcast batch." },
      { status: 500 },
    );
  }
}
