import type { OpenAiToolSchema } from "./tools";

export interface ChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  tool_call_id?: string;
  tool_calls?: Array<{
    id: string;
    type: "function";
    function: { name: string; arguments: string };
  }>;
}

interface LlmProviderTarget {
  name: string;
  url: string;
  apiKey: string;
  model: string;
}

function getProviderChain(): LlmProviderTarget[] {
  const targets: LlmProviderTarget[] = [];
  const groqKey = process.env.GROQ_API_KEY?.trim();
  const geminiKey = process.env.GEMINI_API_KEY?.trim();

  if (groqKey) {
    const primaryGroqModel = process.env.GROQ_MODEL?.trim() || "openai/gpt-oss-120b";
    targets.push({
      name: `groq:${primaryGroqModel}`,
      url: "https://api.groq.com/openai/v1/chat/completions",
      apiKey: groqKey,
      model: primaryGroqModel,
    });
    if (primaryGroqModel !== "openai/gpt-oss-20b") {
      targets.push({
        name: "groq:openai/gpt-oss-20b",
        url: "https://api.groq.com/openai/v1/chat/completions",
        apiKey: groqKey,
        model: "openai/gpt-oss-20b",
      });
    }
  }

  if (geminiKey) {
    const geminiModel = process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite";
    targets.push({
      name: `gemini:${geminiModel}`,
      url: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
      apiKey: geminiKey,
      model: geminiModel,
    });
  }

  return targets;
}

export async function callFreeLlmWithFallback(
  messages: ChatMessage[],
  tools: OpenAiToolSchema[],
): Promise<{
  ok: true;
  provider: string;
  message: ChatMessage;
} | {
  ok: false;
  error: string;
}> {
  const providers = getProviderChain();
  if (providers.length === 0) {
    return {
      ok: false,
      error: "No AI API keys configured (GROQ_API_KEY or GEMINI_API_KEY).",
    };
  }

  let lastErr = "All AI providers failed.";

  for (const target of providers) {
    try {
      const payload: Record<string, unknown> = {
        model: target.model,
        messages,
        temperature: 0.2,
        max_tokens: 1200,
      };
      if (tools.length > 0) {
        payload.tools = tools;
        payload.tool_choice = "auto";
      }

      const res = await fetch(target.url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${target.apiKey}`,
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(15000),
      });

      if (!res.ok) {
        const errBody = await res.text().catch(() => "");
        lastErr = `${target.name} HTTP ${res.status}: ${errBody.slice(0, 220)}`;
        console.warn("[ai/client] provider failed:", lastErr);
        continue;
      }

      const data = (await res.json()) as {
        choices?: Array<{ message?: ChatMessage }>;
      };
      const msg = data.choices?.[0]?.message;
      if (!msg) {
        lastErr = `${target.name}: empty completion`;
        console.warn("[ai/client] provider failed:", lastErr);
        continue;
      }

      // Reject models that hallucinate raw XML <toolcall> blocks inside plain text instead of structured tool_calls
      if (
        !msg.tool_calls?.length &&
        msg.content &&
        /<toolcall>|<function=|<\/parameter>/i.test(msg.content)
      ) {
        lastErr = `${target.name}: leaked raw XML toolcall text`;
        console.warn("[ai/client] provider failed:", lastErr);
        continue;
      }

      return { ok: true, provider: target.name, message: msg };
    } catch (err) {
      lastErr = `${target.name}: ${err instanceof Error ? err.message : "network error"}`;
      console.warn("[ai/client] provider error:", lastErr);
    }
  }

  return { ok: false, error: lastErr };
}

/** Transcribes short Telegram voice notes (.ogg) via Groq free Whisper tier. */
export async function transcribeVoiceWithGroq(
  audioBuffer: ArrayBuffer,
  filename = "voice.ogg",
): Promise<string | null> {
  const groqKey = process.env.GROQ_API_KEY?.trim();
  if (!groqKey) return null;

  try {
    const form = new FormData();
    form.append("file", new Blob([audioBuffer], { type: "audio/ogg" }), filename);
    form.append("model", "whisper-large-v3-turbo");
    form.append("response_format", "json");

    const res = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
      method: "POST",
      headers: { Authorization: `Bearer ${groqKey}` },
      body: form,
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) return null;

    const json = (await res.json()) as { text?: string };
    return json.text?.trim() || null;
  } catch {
    return null;
  }
}
