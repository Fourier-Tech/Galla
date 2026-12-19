import crypto from "crypto";
import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import {
  getHqSession,
  recordAdminAuditLog,
  setHqSessionCookie,
  signHqSession,
} from "@/lib/auth/admin-auth";
import { isHqHostname } from "@/lib/auth/hq-host";
import { connectToDatabase } from "@/lib/db/mongodb";
import SuperAdmin from "@/lib/db/models/super-admin.model";
import { hqPasswordChangeSchema } from "@/lib/validations/auth";

export async function POST(req: Request) {
  try {
    if (!isHqHostname(req.headers.get("host"))) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const session = await getHqSession();
    if (!session) {
      return NextResponse.json(
        { error: "Unauthorized or session evicted" },
        { status: 401 },
      );
    }

    const body = await req.json();
    const parsed = hqPasswordChangeSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid input" },
        { status: 400 },
      );
    }

    const { currentPassword, newPassword } = parsed.data;

    await connectToDatabase();
    const admin = await SuperAdmin.findById(session.adminId);
    if (!admin || !admin.isActive) {
      return NextResponse.json({ error: "Admin account not found" }, { status: 404 });
    }

    const isMatch = await bcrypt.compare(currentPassword, admin.passwordHash);
    if (!isMatch) {
      return NextResponse.json(
        { error: "Current password is incorrect" },
        { status: 400 },
      );
    }

    const isSamePassword = await bcrypt.compare(newPassword, admin.passwordHash);
    if (isSamePassword) {
      return NextResponse.json(
        { error: "New password must be different from your current password" },
        { status: 400 },
      );
    }

    const newSessionId = crypto.randomUUID();
    admin.passwordHash = await bcrypt.hash(newPassword, 12);
    admin.passwordChangedAt = new Date();
    admin.mustChangePassword = false;
    admin.activeSessionId = newSessionId;
    await admin.save();

    const freshToken = await signHqSession({
      adminId: admin._id.toString(),
      email: admin.email,
      name: admin.name,
      role: admin.role,
      activeSessionId: newSessionId,
      mustChangePassword: false,
    });
    await setHqSessionCookie(freshToken);

    await recordAdminAuditLog({
      adminId: admin._id.toString(),
      adminEmail: admin.email,
      action: "change_hq_password",
    });

    return NextResponse.json({
      success: true,
      message: "Password updated and other active HQ sessions invalidated.",
    });
  } catch (err: unknown) {
    console.error("[HQ Settings Password] Error:", err);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}
