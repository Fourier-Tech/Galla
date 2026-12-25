import crypto from "node:crypto";
import { resolveTenantModules, type ITenantModuleAccess } from "@/lib/db/models/tenant.model";

export function hashTelegramToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

export function buildOwnerTelegramKeyboard(modules?: Partial<ITenantModuleAccess> | null) {
  const m = resolveTenantModules({ enabledModules: modules });
  const rows: string[][] = [];
  if (m.shop) {
    rows.push(["📊 Today's Counter", "📦 Low Stock"]);
    rows.push(["📅 Advance Orders", "💰 Pending Dues"]);
  }
  if (m.academy) {
    rows.push(["🎓 Academy"]);
  }
  return {
    keyboard: rows.map((r) => r.map((text) => ({ text }))),
    resize_keyboard: true,
    is_persistent: true,
  };
}

function getBotToken(): string | null {
  return process.env.TELEGRAM_BOT_TOKEN?.trim() || null;
}

function chunkMessage(text: string, maxLen = 3900): string[] {
  if (text.length <= maxLen) return [text];
  const chunks: string[] = [];
  let rest = text;
  while (rest.length > 0) {
    if (rest.length <= maxLen) {
      chunks.push(rest);
      break;
    }
    let splitAt = rest.lastIndexOf("\n", maxLen);
    if (splitAt < maxLen * 0.5) splitAt = maxLen;
    chunks.push(rest.slice(0, splitAt));
    rest = rest.slice(splitAt).trimStart();
  }
  return chunks;
}

export async function sendTelegramMessage(
  chatId: string | number,
  text: string,
  replyMarkup?: Record<string, unknown>,
): Promise<boolean> {
  const token = getBotToken();
  if (!token) return false;

  const url = `https://api.telegram.org/bot${token}/sendMessage`;
  const parts = chunkMessage(text);

  for (let i = 0; i < parts.length; i++) {
    const isLast = i === parts.length - 1;
    const baseBody: Record<string, unknown> = {
      chat_id: chatId,
      text: parts[i],
      parse_mode: "Markdown",
    };
    if (isLast && replyMarkup) {
      baseBody.reply_markup = replyMarkup;
    }

    let res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(baseBody),
      signal: AbortSignal.timeout(10000),
    });

    // Retry once without parse_mode if LLM output contained unmatched Markdown symbols
    if (!res.ok) {
      const retryBody: Record<string, unknown> = {
        chat_id: chatId,
        text: parts[i].replace(/[*_`]/g, ""),
      };
      if (isLast && replyMarkup) {
        retryBody.reply_markup = replyMarkup;
      }
      res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(retryBody),
        signal: AbortSignal.timeout(10000),
      });
    }

    if (!res.ok) return false;
  }

  return true;
}

export async function sendTelegramChatAction(
  chatId: string | number,
  action: "typing" = "typing",
): Promise<void> {
  const token = getBotToken();
  if (!token) return;

  await fetch(`https://api.telegram.org/bot${token}/sendChatAction`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, action }),
    signal: AbortSignal.timeout(5000),
  }).catch(() => {});
}

export async function downloadTelegramFile(fileId: string): Promise<ArrayBuffer | null> {
  const token = getBotToken();
  if (!token) return null;

  try {
    const metaRes = await fetch(
      `https://api.telegram.org/bot${token}/getFile?file_id=${encodeURIComponent(fileId)}`,
      { signal: AbortSignal.timeout(8000) },
    );
    if (!metaRes.ok) return null;
    const metaJson = (await metaRes.json()) as {
      ok?: boolean;
      result?: { file_path?: string; file_size?: number };
    };
    const filePath = metaJson.result?.file_path;
    if (!metaJson.ok || !filePath) return null;
    if ((metaJson.result?.file_size ?? 0) > 4 * 1024 * 1024) return null;

    const fileRes = await fetch(
      `https://api.telegram.org/file/bot${token}/${filePath}`,
      { signal: AbortSignal.timeout(10000) },
    );
    if (!fileRes.ok) return null;
    return await fileRes.arrayBuffer();
  } catch {
    return null;
  }
}
