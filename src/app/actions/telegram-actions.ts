"use server";

import crypto from "node:crypto";
import { revalidatePath } from "next/cache";
import { requireRoleSession } from "@/lib/auth/role-session";
import { connectToDatabase } from "@/lib/db/mongodb";
import Tenant from "@/lib/db/models/tenant.model";
import { hasTenantFeature } from "@/lib/features/feature-gate";
import { TELEGRAM_BOT_FEATURE_KEY } from "@/lib/features/feature-registry";
import { hashTelegramToken } from "@/lib/telegram/bot";

export interface TelegramLinkStatus {
  configured: boolean;
  entitled: boolean;
  aiSetupPending: boolean;
  linked: boolean;
  username?: string | null;
  linkedAt?: string | null;
  botUsername?: string | null;
}

export async function getTelegramLinkStatusAction(): Promise<{
  success: boolean;
  status?: TelegramLinkStatus;
  error?: string;
}> {
  try {
    const authRes = await requireRoleSession({ allowedRoles: ["owner", "admin"] });
    if (!authRes.ok) {
      return { success: false, error: authRes.error };
    }

    const botUsername = process.env.TELEGRAM_BOT_USERNAME?.trim().replace(/^@/, "") || null;
    const configured = Boolean(
      process.env.TELEGRAM_BOT_TOKEN?.trim() &&
        botUsername &&
        process.env.TELEGRAM_WEBHOOK_SECRET?.trim(),
    );

    await connectToDatabase();
    const [tenant, entitled] = await Promise.all([
      Tenant.findById(authRes.tenantObjectId)
        .select(
          "planType telegramBot.chatId telegramBot.username telegramBot.linkedAt telegramBot.aiMode +telegramBot.apiSlots",
        )
        .lean(),
      hasTenantFeature(authRes.tenantId, TELEGRAM_BOT_FEATURE_KEY),
    ]);

    if (!tenant) {
      return { success: false, error: "Tenant not found" };
    }

    const hasSlots = (tenant.telegramBot?.apiSlots?.length ?? 0) > 0;
    const aiSetupPending =
      entitled && tenant.planType !== "trial" && !hasSlots;

    return {
      success: true,
      status: {
        configured,
        entitled,
        aiSetupPending,
        linked: Boolean(tenant.telegramBot?.chatId),
        username: tenant.telegramBot?.username || null,
        linkedAt: tenant.telegramBot?.linkedAt
          ? new Date(tenant.telegramBot.linkedAt).toISOString()
          : null,
        botUsername,
      },
    };
  } catch (err) {
    console.error("Failed to fetch Telegram link status:", err);
    return { success: false, error: "Failed to load Telegram assistant status" };
  }
}

export async function createTelegramLinkAction(): Promise<{
  success: boolean;
  deepLink?: string;
  botUsername?: string;
  error?: string;
}> {
  try {
    const authRes = await requireRoleSession({ allowedRoles: ["owner", "admin"] });
    if (!authRes.ok) {
      return { success: false, error: authRes.error };
    }

    const entitled = await hasTenantFeature(authRes.tenantId, TELEGRAM_BOT_FEATURE_KEY);
    if (!entitled) {
      return {
        success: false,
        error: "Telegram Owner Assistant add-on is not active on this plan.",
      };
    }

    const botUsername = process.env.TELEGRAM_BOT_USERNAME?.trim().replace(/^@/, "");
    if (!botUsername || !process.env.TELEGRAM_BOT_TOKEN?.trim()) {
      return {
        success: false,
        error: "Telegram bot is not configured on the server yet.",
      };
    }

    const rawToken = crypto.randomBytes(24).toString("hex");
    const tokenHash = hashTelegramToken(rawToken);
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);

    await connectToDatabase();
    await Tenant.findByIdAndUpdate(authRes.tenantObjectId, {
      $set: {
        "telegramBot.linkTokenHash": tokenHash,
        "telegramBot.linkTokenExpiresAt": expiresAt,
      },
    });

    return {
      success: true,
      botUsername,
      deepLink: `https://t.me/${botUsername}?start=${rawToken}`,
    };
  } catch (err) {
    console.error("Failed to create Telegram link:", err);
    return { success: false, error: "Could not generate Telegram connect link" };
  }
}

export async function disconnectTelegramAction(): Promise<{
  success: boolean;
  error?: string;
}> {
  try {
    const authRes = await requireRoleSession({ allowedRoles: ["owner", "admin"] });
    if (!authRes.ok) {
      return { success: false, error: authRes.error };
    }

    await connectToDatabase();
    await Tenant.findByIdAndUpdate(authRes.tenantObjectId, {
      $set: {
        "telegramBot.chatId": null,
        "telegramBot.username": null,
        "telegramBot.linkedAt": null,
        "telegramBot.linkTokenHash": null,
        "telegramBot.linkTokenExpiresAt": null,
      },
    });

    revalidatePath("/dashboard");
    revalidatePath("/academy");

    return { success: true };
  } catch (err) {
    console.error("Failed to disconnect Telegram:", err);
    return { success: false, error: "Could not disconnect Telegram assistant" };
  }
}
