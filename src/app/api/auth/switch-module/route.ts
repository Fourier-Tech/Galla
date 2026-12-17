import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/auth";
import { getRoleSession } from "@/lib/auth/role-session";
import { connectToDatabase } from "@/lib/db/mongodb";
import Tenant, { resolveTenantModules } from "@/lib/db/models/tenant.model";
import {
  isHqHostname,
  resolveModuleOriginFromHost,
} from "@/lib/auth/hq-host";
import { createModuleSwitchToken } from "@/lib/auth/module-switch";

const switchSchema = z.object({
  targetModule: z.enum(["shop", "academy"]),
  targetPath: z.string().trim().max(100).optional(),
});

export async function POST(request: NextRequest) {
  try {
    if (isHqHostname(request.headers.get("host"))) {
      return NextResponse.json({ error: "Not available on HQ" }, { status: 404 });
    }

    const session = await auth();
    if (!session?.user?.id || !session.user.tenantId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json().catch(() => ({}));
    const parsed = switchSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid switch target" }, { status: 400 });
    }

    const { targetModule, targetPath } = parsed.data;
    await connectToDatabase();

    const tenant = await Tenant.findById(session.user.tenantId)
      .select("status enabledModules")
      .lean();
    if (!tenant || tenant.status === "suspended") {
      return NextResponse.json({ error: "Account unavailable" }, { status: 403 });
    }

    const modules = resolveTenantModules(tenant);
    if (!modules[targetModule]) {
      return NextResponse.json(
        {
          error:
            targetModule === "academy"
              ? "Galla Academy is not enabled for this account."
              : "Salon Shop is not enabled for this account.",
        },
        { status: 403 },
      );
    }

    const roleSession = await getRoleSession(session);
    const token = await createModuleSwitchToken({
      tenantId: session.user.tenantId,
      userId: session.user.id,
      role: roleSession.role,
      activeSessionId: roleSession.activeSessionId,
      targetModule,
      targetPath,
    });

    const targetOrigin = resolveModuleOriginFromHost(
      request.headers.get("host"),
      request.headers.get("x-forwarded-proto"),
      targetModule,
    );

    const redirectUrl = `${targetOrigin}/api/auth/handoff?token=${encodeURIComponent(token)}`;
    return NextResponse.json({ success: true, redirectUrl });
  } catch (err) {
    console.error("[Switch Module Error]:", err);
    return NextResponse.json(
      { error: "Unable to switch workspace" },
      { status: 500 },
    );
  }
}
