import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/auth";
import { getPusherServer } from "@/lib/realtime/pusher-server";
import { getRoleSession } from "@/lib/auth/role-session";

const realtimeAuthSchema = z.object({
  socketId: z.string().trim().min(1).max(128),
  channelName: z.string().trim().min(1).max(160),
});

export async function POST(request: Request) {
  const session = await auth();

  if (!session?.user?.tenantId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const pusher = getPusherServer();
  if (!pusher) {
    return NextResponse.json({ error: "Realtime service unavailable" }, { status: 503 });
  }

  try {
    const bodyText = await request.text();
    const params = new URLSearchParams(bodyText);
    const parsed = realtimeAuthSchema.safeParse({
      socketId: params.get("socket_id") ?? "",
      channelName: params.get("channel_name") ?? "",
    });

    if (!parsed.success) {
      return NextResponse.json({ error: "Missing or invalid socket_id / channel_name" }, { status: 400 });
    }

    const { socketId, channelName } = parsed.data;

    // Zero-Tolerance Tenancy: Validate that the requested channel matches the user's tenantId
    const expectedChannel = `private-tenant-${session.user.tenantId}`;
    if (channelName !== expectedChannel) {
      return NextResponse.json(
        { error: "Forbidden: Cannot subscribe to another tenant's channel" },
        { status: 403 }
      );
    }

    const roleSession = await getRoleSession();

    const authResponse = pusher.authorizeChannel(socketId, channelName, {
      user_id: session.user.id || session.user.tenantId,
      user_info: {
        role: roleSession.role,
        tenantId: session.user.tenantId,
      },
    });

    return NextResponse.json(authResponse);
  } catch (error) {
    console.error("[Pusher Auth] Error authorizing channel:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
