import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { connectToDatabase } from "@/lib/db/mongodb";
import Tenant from "@/lib/db/models/tenant.model";
import { hasTenantFeature } from "@/lib/features/feature-gate";
import { TELEGRAM_BOT_FEATURE_KEY } from "@/lib/features/feature-registry";
import { transcribeVoiceWithFallback } from "@/lib/ai/client";
import {
  answerOwnerQuestion,
  formatFriendlyAiFailureReply,
  recordSlotHealthOutcomes,
  resolveTenantAiExecution,
} from "@/lib/ai/owner-assistant";
import {
  buildOwnerTelegramKeyboard,
  downloadTelegramFile,
  hashTelegramToken,
  sendTelegramChatAction,
  sendTelegramMessage,
} from "@/lib/telegram/bot";

interface TelegramUpdate {
  message?: {
    message_id?: number;
    text?: string;
    voice?: { file_id?: string; duration?: number };
    chat?: { id?: number | string; type?: string };
    from?: { username?: string; first_name?: string; last_name?: string };
  };
}

function formatTelegramDisplayName(from?: {
  username?: string;
  first_name?: string;
  last_name?: string;
}): string {
  const fullName = [from?.first_name, from?.last_name]
    .map((s) => s?.trim())
    .filter(Boolean)
    .join(" ");
  const handle = from?.username?.trim() ? `@${from.username.trim()}` : "";
  if (fullName && handle) return `${fullName} (${handle})`;
  if (fullName) return fullName;
  if (handle) return handle;
  return "Telegram Owner";
}

function formatAddonInactiveMessage(tenantName: string): string {
  return `The *Telegram Owner Assistant* add-on is currently inactive for *${tenantName}*. Please enable or renew it in Galla HQ or contact Galla Support.`;
}

function isValidWebhookSecret(provided: string | null): boolean {
  const expected = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
  if (!expected || !provided) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export async function POST(request: NextRequest) {
  if (!isValidWebhookSecret(request.headers.get("x-telegram-bot-api-secret-token"))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let update: TelegramUpdate;
  try {
    update = (await request.json()) as TelegramUpdate;
  } catch {
    return NextResponse.json({ ok: true });
  }

  const msg = update.message;
  const chatId = msg?.chat?.id !== undefined ? String(msg.chat.id) : null;
  if (!msg || !chatId || msg.chat?.type !== "private") {
    return NextResponse.json({ ok: true });
  }

  try {
    await connectToDatabase();
    const rawText = msg.text?.trim() || "";

    // 1. Account linking flow: /start <one_time_token>
    if (rawText.startsWith("/start")) {
      const tokenPart = rawText.split(/\s+/)[1]?.trim();
      if (!tokenPart) {
        const existing = await Tenant.findOne({ "telegramBot.chatId": chatId })
          .select("name enabledModules")
          .lean();
        if (existing) {
          const entitled = await hasTenantFeature(existing._id.toString(), TELEGRAM_BOT_FEATURE_KEY);
          if (!entitled) {
            await sendTelegramMessage(
              chatId,
              formatAddonInactiveMessage(existing.name),
              { remove_keyboard: true },
            );
          } else {
            await sendTelegramMessage(
              chatId,
              `Connected to *${existing.name}*.\nAsk me anything about today's counter, low stock, advance orders, or dues.`,
              buildOwnerTelegramKeyboard(existing.enabledModules),
            );
          }
        } else {
          await sendTelegramMessage(
            chatId,
            "Welcome to *Galla AI*.\nTo link your salon or academy safely:\n1. Open Galla on your computer/phone as *Owner*\n2. Go to *Salon/Academy Profile* -> *Telegram Owner Assistant*\n3. Tap *Connect Telegram*.",
          );
        }
        return NextResponse.json({ ok: true });
      }

      const tokenHash = hashTelegramToken(tokenPart);
      const now = new Date();
      const matchedTenant = await Tenant.findOne({
        "telegramBot.linkTokenHash": tokenHash,
        "telegramBot.linkTokenExpiresAt": { $gt: now },
      })
        .select("_id name status enabledModules")
        .lean();

      if (!matchedTenant) {
        await sendTelegramMessage(
          chatId,
          "This connect link expired or was already used. Please generate a fresh link from *Galla Owner Profile -> Connect Telegram*.",
        );
        return NextResponse.json({ ok: true });
      }

      const entitled = await hasTenantFeature(
        matchedTenant._id.toString(),
        TELEGRAM_BOT_FEATURE_KEY,
      );
      if (!entitled) {
        await sendTelegramMessage(chatId, formatAddonInactiveMessage(matchedTenant.name));
        return NextResponse.json({ ok: true });
      }

      const tgUsername = formatTelegramDisplayName(msg.from);

      // Clear chatId from any previously linked tenant on the same chatId (unique constraint safety)
      await Tenant.updateMany(
        { "telegramBot.chatId": chatId, _id: { $ne: matchedTenant._id } },
        {
          $set: {
            "telegramBot.chatId": null,
            "telegramBot.username": null,
            "telegramBot.linkedAt": null,
          },
        },
      );

      await Tenant.findByIdAndUpdate(matchedTenant._id, {
        $set: {
          "telegramBot.chatId": chatId,
          "telegramBot.username": tgUsername,
          "telegramBot.linkedAt": now,
          "telegramBot.linkTokenHash": null,
          "telegramBot.linkTokenExpiresAt": null,
        },
      });

      await sendTelegramMessage(
        chatId,
        `Linked to *${matchedTenant.name}*!\nAsk anything naturally (e.g., *"Aaj ka galla kitna hua?"*, *"Low stock dikhao"*, *"Next 3 days advance bookings"*) or tap a shortcut below.`,
        buildOwnerTelegramKeyboard(matchedTenant.enabledModules),
      );
      return NextResponse.json({ ok: true });
    }

    // 2. Lookup tenant by verified linked chatId
    const tenant = await Tenant.findOne({ "telegramBot.chatId": chatId })
      .select(
        "_id name status planType enabledModules telegramBot.username telegramBot.aiMode telegramBot.aiDailyLimit +telegramBot.apiSlots +telegramBot.recentTurns",
      )
      .lean();

    if (!tenant) {
      await sendTelegramMessage(
        chatId,
        "This Telegram chat is not linked to any Galla account yet.\nOpen *Galla as Owner -> Profile -> Connect Telegram* to connect.",
      );
      return NextResponse.json({ ok: true });
    }

    const latestTgName = formatTelegramDisplayName(msg.from);
    if (latestTgName !== tenant.telegramBot?.username) {
      await Tenant.updateOne(
        { _id: tenant._id },
        { $set: { "telegramBot.username": latestTgName } },
      ).catch(() => {});
    }

    if (tenant.status === "suspended") {
      await sendTelegramMessage(
        chatId,
        `*${tenant.name}* is currently suspended. Please contact Galla Support.`,
      );
      return NextResponse.json({ ok: true });
    }

    if (rawText === "/unlink") {
      await Tenant.findByIdAndUpdate(tenant._id, {
        $set: {
          "telegramBot.chatId": null,
          "telegramBot.username": null,
          "telegramBot.linkedAt": null,
          "telegramBot.recentTurns": [],
        },
      });
      await sendTelegramMessage(
        chatId,
        `Disconnected from *${tenant.name}*. You can reconnect anytime from Galla Owner Profile.`,
        { remove_keyboard: true },
      );
      return NextResponse.json({ ok: true });
    }

    const entitled = await hasTenantFeature(tenant._id.toString(), TELEGRAM_BOT_FEATURE_KEY);
    if (!entitled) {
      await sendTelegramMessage(
        chatId,
        formatAddonInactiveMessage(tenant.name),
        { remove_keyboard: true },
      );
      return NextResponse.json({ ok: true });
    }

    if (rawText === "/help") {
      await sendTelegramMessage(
        chatId,
        [
          `*Galla AI — ${tenant.name}*`,
          `Ask anything about your account in English or Hinglish:`,
          `• "What is the counter today?"`,
          `• "Which products are low on stock?"`,
          `• "Upcoming advance orders this week"`,
          `• "Pending customer dues"`,
          `• "This month's profit & top services"`,
          ``,
          `You can also send a voice note or tap /unlink to disconnect.`,
        ].join("\n"),
        buildOwnerTelegramKeyboard(tenant.enabledModules),
      );
      return NextResponse.json({ ok: true });
    }

    // 3. Support text messages and short Telegram voice notes
    let questionText = rawText;
    if (!questionText && msg.voice?.file_id) {
      if ((msg.voice.duration ?? 0) > 60) {
        await sendTelegramMessage(
          chatId,
          "Please keep voice notes under 60 seconds so I can understand them clearly.",
        );
        return NextResponse.json({ ok: true });
      }
      await sendTelegramChatAction(chatId, "typing");
      const audioBuf = await downloadTelegramFile(msg.voice.file_id);
      if (!audioBuf) {
        await sendTelegramMessage(
          chatId,
          "Could not load that voice note. Please try sending it again or type your question.",
        );
        return NextResponse.json({ ok: true });
      }

      const aiExec = resolveTenantAiExecution({
        planType: tenant.planType,
        telegramBot: tenant.telegramBot,
      });

      if (aiExec.effectiveMode === "missing_byok" || aiExec.credentials.length === 0) {
        await sendTelegramMessage(
          chatId,
          formatFriendlyAiFailureReply({
            reason: "no_keys",
            mode: aiExec.effectiveMode,
            salonName: tenant.name,
            isVoice: true,
          }),
          buildOwnerTelegramKeyboard(tenant.enabledModules),
        );
        return NextResponse.json({ ok: true });
      }

      const voiceRes = await transcribeVoiceWithFallback(
        audioBuf,
        "voice.ogg",
        aiExec.credentials,
      );
      if (voiceRes.slotOutcomes.length > 0 && aiExec.effectiveMode === "client_byok") {
        await recordSlotHealthOutcomes(tenant._id.toString(), voiceRes.slotOutcomes);
      }

      if (voiceRes.transcript) {
        questionText = voiceRes.transcript;
      } else {
        await sendTelegramMessage(
          chatId,
          formatFriendlyAiFailureReply({
            reason: voiceRes.failureReason || "unknown",
            mode: aiExec.effectiveMode,
            salonName: tenant.name,
            isVoice: true,
          }),
          buildOwnerTelegramKeyboard(tenant.enabledModules),
        );
        return NextResponse.json({ ok: true });
      }
    }

    if (!questionText) {
      return NextResponse.json({ ok: true });
    }

    await sendTelegramChatAction(chatId, "typing");

    const nowMs = Date.now();
    const recentHistory = (tenant.telegramBot?.recentTurns || [])
      .filter((t) => t.at && nowMs - new Date(t.at).getTime() <= 30 * 60 * 1000)
      .slice(-6)
      .map((t) => ({ role: t.role, content: t.content }));

    const { reply } = await answerOwnerQuestion({
      tenantId: tenant._id.toString(),
      tenantName: tenant.name,
      planType: tenant.planType,
      telegramBot: tenant.telegramBot,
      enabledModules: tenant.enabledModules,
      question: questionText,
      history: recentHistory,
    });

    const nextAt = new Date();
    const updatedTurns = [
      ...recentHistory.map((h) => ({ role: h.role, content: h.content, at: nextAt })),
      { role: "user" as const, content: questionText.slice(0, 600), at: nextAt },
      { role: "assistant" as const, content: reply.slice(0, 1000), at: nextAt },
    ].slice(-6);

    await Tenant.updateOne(
      { _id: tenant._id },
      { $set: { "telegramBot.recentTurns": updatedTurns } },
    ).catch(() => {});

    await sendTelegramMessage(chatId, reply, buildOwnerTelegramKeyboard(tenant.enabledModules));
  } catch (err) {
    console.error("[telegram/webhook] Error handling update:", err);
  }

  return NextResponse.json({ ok: true });
}
