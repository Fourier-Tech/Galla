import { NextResponse } from "next/server";
import { requireRoleSession } from "@/lib/auth/role-session";
import { connectToDatabase } from "@/lib/db/mongodb";
import Tenant from "@/lib/db/models/tenant.model";
import { hasTenantFeature } from "@/lib/features/feature-gate";
import { WHATSAPP_OFFERS_FEATURE_KEY } from "@/lib/features/feature-registry";
import { uploadOfferPoster } from "@/lib/cloudinary";

const ALLOWED_MIME_TYPES = new Set(["image/jpeg", "image/jpg", "image/png"]);
const MAX_POSTER_BYTES = 5 * 1024 * 1024;

export async function POST(req: Request) {
  try {
    const authRes = await requireRoleSession({ allowedRoles: ["owner", "admin"] });
    if (!authRes.ok) {
      return NextResponse.json({ error: authRes.error }, { status: authRes.status });
    }

    await connectToDatabase();
    const [hasFeature, tenant] = await Promise.all([
      hasTenantFeature(authRes.tenantId, WHATSAPP_OFFERS_FEATURE_KEY),
      Tenant.findById(authRes.tenantObjectId)
        .select("whatsappConfig.enabled whatsappConfig.imageTemplateName")
        .lean(),
    ]);

    if (!hasFeature || !tenant?.whatsappConfig?.enabled) {
      return NextResponse.json(
        { error: "WhatsApp Offer Broadcasts is not enabled for this salon." },
        { status: 403 },
      );
    }

    if (!tenant.whatsappConfig.imageTemplateName) {
      return NextResponse.json(
        { error: "Image offer template is not configured in HQ for this salon." },
        { status: 400 },
      );
    }

    const formData = await req.formData().catch(() => null);
    const file = formData?.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Poster image file is required." }, { status: 400 });
    }

    if (!ALLOWED_MIME_TYPES.has(file.type.toLowerCase())) {
      return NextResponse.json(
        { error: "Only JPEG and PNG poster images are accepted by WhatsApp." },
        { status: 400 },
      );
    }

    if (file.size <= 0 || file.size > MAX_POSTER_BYTES) {
      return NextResponse.json(
        { error: "Poster image must be 5 MB or smaller." },
        { status: 400 },
      );
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const base64Uri = `data:${file.type};base64,${buffer.toString("base64")}`;
    const uploaded = await uploadOfferPoster(base64Uri);

    return NextResponse.json({
      success: true,
      url: uploaded.url,
      publicId: uploaded.publicId,
    });
  } catch (err) {
    console.error("[POST /api/whatsapp/upload-poster] Error:", err);
    return NextResponse.json(
      { error: "Failed to upload offer poster." },
      { status: 500 },
    );
  }
}
