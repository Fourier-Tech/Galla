import { NextRequest, NextResponse } from "next/server";
import { processPlanExpirations } from "@/lib/services/plan-expiry-service";
import { verifyCronSecretRequest } from "@/lib/auth/admin-auth";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const authCheck = verifyCronSecretRequest(request);
    if (!authCheck.ok) {
      return NextResponse.json({ error: authCheck.error }, { status: authCheck.status });
    }

    const result = await processPlanExpirations();
    return NextResponse.json({
      success: true,
      timestamp: new Date().toISOString(),
      result,
    });
  } catch (error: any) {
    console.error("[Cron/PlanExpiry] Failure running plan expiry check:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to process plan expirations" },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  return GET(request);
}
