import { NextRequest, NextResponse } from "next/server";
import { processAllShopsExpiryReminders } from "@/lib/services/expiry-reminder-service";
import { verifyCronSecretRequest } from "@/lib/auth/admin-auth";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const authCheck = verifyCronSecretRequest(request);
    if (!authCheck.ok) {
      return NextResponse.json({ error: authCheck.error }, { status: authCheck.status });
    }

    const summary = await processAllShopsExpiryReminders();

    return NextResponse.json({
      success: true,
      timestamp: new Date().toISOString(),
      summary,
    });
  } catch (error: any) {
    console.error("[Cron/ExpiryReminders] Failure running expiry reminders cron:", error);
    return NextResponse.json(
      {
        success: false,
        error: error.message || "Failed to process expiry reminders",
      },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  return GET(request);
}
