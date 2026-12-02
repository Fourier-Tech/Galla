import { NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/db/mongodb";
import { Tenant } from "@/lib/db/models/tenant.model";
import { requireRoleSession } from "@/lib/auth/role-session";

export async function GET() {
  const guard = await requireRoleSession();
  if (!guard.ok) {
    return NextResponse.json({ error: guard.error }, { status: guard.status });
  }

  try {
    await connectToDatabase();
    const tenant = await Tenant.findById(guard.tenantObjectId)
      .select(
        "tenantCode name slug status planType planExpiresAt phone address gstin stateCode profileImageUrl settings createdAt updatedAt"
      )
      .lean();

    if (!tenant) {
      return NextResponse.json({ error: "Tenant workspace not found" }, { status: 404 });
    }

    return NextResponse.json({ tenant });
  } catch (error) {
    console.error("Failed to fetch tenant:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
