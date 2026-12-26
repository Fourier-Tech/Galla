import type { TelegramAiProvider, TelegramApiSlotStatus } from "@/lib/db/models/tenant.model";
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

export interface AiProviderCredential {
  slotId?: string;
  provider: TelegramAiProvider;
  apiKey: string;
  model?: string | null;
}

export type AiFailureReason =
  | "no_keys"
  | "rate_limit"
  | "auth_error"
  | "timeout_or_network"
  | "malformed_output"
  | "unknown";

export interface SlotHealthOutcome {
  slotId: string;
  status: Exclude<TelegramApiSlotStatus, "untested">;
  error?: string;
}

interface LlmProviderTarget {
  slotId?: string;
  provider: TelegramAiProvider;
  name: string;
  url: string;
  apiKey: string;
  model: string;
}

const PROVIDER_DEFAULTS: Record<
  TelegramAiProvider,
  { url: string; defaultModel: string }
> = {
  groq: {
    url: "https://api.groq.com/openai/v1/chat/completions",
    defaultModel: "openai/gpt-oss-120b",
  },
  gemini: {
    url: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
    defaultModel: "gemini-3.5-flash-lite",
  },
  cerebras: {
    url: "https://api.cerebras.ai/v1/chat/completions",
    defaultModel: "llama-3.3-70b",
  },
  mistral: {
    url: "https://api.mistral.ai/v1/chat/completions",
    defaultModel: "mistral-small-latest",
  },
  openrouter: {
    url: "https://openrouter.ai/api/v1/chat/completions",
    defaultModel: "openai/gpt-oss-120b:free",
  },
};

function expandCredentialTargets(cred: AiProviderCredential): LlmProviderTarget[] {
  const key = cred.apiKey.trim();
  if (!key) return [];
  const cfg = PROVIDER_DEFAULTS[cred.provider];
  const customModel = cred.model?.trim() || "";

  if (cred.provider === "groq") {
    const primaryModel = customModel || process.env.GROQ_MODEL?.trim() || cfg.defaultModel;
    const out: LlmProviderTarget[] = [
      {
        slotId: cred.slotId,
        provider: "groq",
        name: `groq:${primaryModel}`,
        url: cfg.url,
        apiKey: key,
        model: primaryModel,
      },
    ];
    if (!customModel && primaryModel !== "openai/gpt-oss-20b") {
      out.push({
        slotId: cred.slotId,
        provider: "groq",
        name: "groq:openai/gpt-oss-20b",
        url: cfg.url,
        apiKey: key,
        model: "openai/gpt-oss-20b",
      });
    }
    return out;
  }

  const resolvedModel =
    customModel ||
    (cred.provider === "gemini" ? process.env.GEMINI_MODEL?.trim() || cfg.defaultModel : cfg.defaultModel);

  return [
    {
      slotId: cred.slotId,
      provider: cred.provider,
      name: `${cred.provider}:${resolvedModel}`,
      url: cfg.url,
      apiKey: key,
      model: resolvedModel,
    },
  ];
}

export function getSharedPoolCredentials(): AiProviderCredential[] {
  const creds: AiProviderCredential[] = [];
  const groqKey = process.env.GROQ_API_KEY?.trim();
  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  if (groqKey) creds.push({ provider: "groq", apiKey: groqKey });
  if (geminiKey) creds.push({ provider: "gemini", apiKey: geminiKey });
  return creds;
}

function classifyHttpFailure(status: number, bodyText: string): AiFailureReason {
  if (status === 429 || /rate[_ ]?limit|quota|resource_exhausted|too many requests/i.test(bodyText)) {
    return "rate_limit";
  }
  if (status === 401 || status === 403 || /invalid[_ ]?api[_ ]?key|unauthorized|permission/i.test(bodyText)) {
    return "auth_error";
  }
  if (status >= 500 || status === 408) {
    return "timeout_or_network";
  }
  return "unknown";
}

function mapReasonToSlotStatus(
  reason: AiFailureReason,
): Exclude<TelegramApiSlotStatus, "untested"> {
  if (reason === "rate_limit") return "rate_limited";
  if (reason === "auth_error") return "invalid";
  return "ok";
}

function buildProviderTargets(credentials?: AiProviderCredential[]): LlmProviderTarget[] {
  const list = credentials ?? getSharedPoolCredentials();
  const targets: LlmProviderTarget[] = [];
  for (const cred of list) {
    targets.push(...expandCredentialTargets(cred));
  }
  return targets.slice(0, 6);
}

export async function callFreeLlmWithFallback(
  messages: ChatMessage[],
  tools: OpenAiToolSchema[],
  credentials?: AiProviderCredential[],
): Promise<
  | {
      ok: true;
      provider: string;
      message: ChatMessage;
      slotOutcomes: SlotHealthOutcome[];
    }
  | {
      ok: false;
      reason: AiFailureReason;
      error: string;
      slotOutcomes: SlotHealthOutcome[];
    }
> {
  const providers = buildProviderTargets(credentials);
  if (providers.length === 0) {
    return {
      ok: false,
      reason: "no_keys",
      error: "No AI API keys configured.",
      slotOutcomes: [],
    };
  }

  let lastErr = "All AI providers failed.";
  const failureReasons: AiFailureReason[] = [];
  const slotOutcomes: SlotHealthOutcome[] = [];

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
        signal: AbortSignal.timeout(10000),
      });

      if (!res.ok) {
        const errBody = await res.text().catch(() => "");
        const reason = classifyHttpFailure(res.status, errBody);
        failureReasons.push(reason);
        lastErr = `${target.name} HTTP ${res.status}: ${errBody.slice(0, 180)}`;
        console.warn("[ai/client] provider failed:", lastErr);
        if (target.slotId && (reason === "rate_limit" || reason === "auth_error")) {
          slotOutcomes.push({
            slotId: target.slotId,
            status: mapReasonToSlotStatus(reason),
            error:
              reason === "rate_limit"
                ? "Rate or daily quota limit reached"
                : "API key rejected or inactive",
          });
        }
        continue;
      }

      const data = (await res.json()) as {
        choices?: Array<{ message?: ChatMessage }>;
      };
      const msg = data.choices?.[0]?.message;
      if (!msg) {
        failureReasons.push("unknown");
        lastErr = `${target.name}: empty completion`;
        console.warn("[ai/client] provider failed:", lastErr);
        continue;
      }

      if (
        !msg.tool_calls?.length &&
        msg.content &&
        /<toolcall>|<function=|<\/parameter>/i.test(msg.content)
      ) {
        failureReasons.push("malformed_output");
        lastErr = `${target.name}: leaked raw XML toolcall text`;
        console.warn("[ai/client] provider failed:", lastErr);
        continue;
      }

      if (target.slotId) {
        slotOutcomes.push({ slotId: target.slotId, status: "ok" });
      }
      return { ok: true, provider: target.name, message: msg, slotOutcomes };
    } catch (err) {
      failureReasons.push("timeout_or_network");
      lastErr = `${target.name}: ${err instanceof Error ? err.message : "network error"}`;
      console.warn("[ai/client] provider error:", lastErr);
    }
  }

  let summaryReason: AiFailureReason = "unknown";
  if (failureReasons.length > 0 && failureReasons.every((r) => r === "auth_error")) {
    summaryReason = "auth_error";
  } else if (failureReasons.some((r) => r === "rate_limit")) {
    summaryReason = "rate_limit";
  } else if (failureReasons.includes("auth_error")) {
    summaryReason = "auth_error";
  } else if (failureReasons.includes("timeout_or_network")) {
    summaryReason = "timeout_or_network";
  } else if (failureReasons.includes("malformed_output")) {
    summaryReason = "malformed_output";
  }

  return { ok: false, reason: summaryReason, error: lastErr, slotOutcomes };
}

/**
 * Transcribes short Telegram voice notes (.ogg) via Groq Whisper keys first,
 * falling back to Gemini multimodal audio across provided/env credentials.
 */
export async function transcribeVoiceWithFallback(
  audioBuffer: ArrayBuffer,
  filename = "voice.ogg",
  credentials?: AiProviderCredential[],
): Promise<{
  transcript: string | null;
  failureReason?: AiFailureReason;
  slotOutcomes: SlotHealthOutcome[];
}> {
  const list = credentials ?? getSharedPoolCredentials();
  const groqCreds = list.filter((c) => c.provider === "groq" && c.apiKey.trim());
  const geminiCreds = list.filter((c) => c.provider === "gemini" && c.apiKey.trim());
  const slotOutcomes: SlotHealthOutcome[] = [];
  const reasons: AiFailureReason[] = [];

  if (groqCreds.length === 0 && geminiCreds.length === 0) {
    return { transcript: null, failureReason: "no_keys", slotOutcomes };
  }

  for (const cred of groqCreds) {
    try {
      const form = new FormData();
      form.append("file", new Blob([audioBuffer], { type: "audio/ogg" }), filename);
      form.append("model", "whisper-large-v3-turbo");
      form.append("response_format", "json");

      const res = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
        method: "POST",
        headers: { Authorization: `Bearer ${cred.apiKey.trim()}` },
        body: form,
        signal: AbortSignal.timeout(12000),
      });
      if (res.ok) {
        const json = (await res.json()) as { text?: string };
        const text = json.text?.trim();
        if (cred.slotId) slotOutcomes.push({ slotId: cred.slotId, status: "ok" });
        if (text) return { transcript: text, slotOutcomes };
        reasons.push("unknown");
      } else {
        const errBody = await res.text().catch(() => "");
        const reason = classifyHttpFailure(res.status, errBody);
        reasons.push(reason);
        if (cred.slotId && (reason === "rate_limit" || reason === "auth_error")) {
          slotOutcomes.push({
            slotId: cred.slotId,
            status: mapReasonToSlotStatus(reason),
            error:
              reason === "rate_limit"
                ? "Voice transcription rate limit reached"
                : "API key rejected or inactive",
          });
        }
        console.warn("[ai/client] Groq voice failed HTTP", res.status);
      }
    } catch (err) {
      reasons.push("timeout_or_network");
      console.warn(
        "[ai/client] Groq voice error:",
        err instanceof Error ? err.message : "network error",
      );
    }
  }

  const base64Audio = geminiCreds.length > 0 ? Buffer.from(audioBuffer).toString("base64") : "";
  for (const cred of geminiCreds) {
    try {
      const geminiModel =
        cred.model?.trim() || process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite";
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(geminiModel)}:generateContent`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": cred.apiKey.trim(),
          },
          body: JSON.stringify({
            contents: [
              {
                parts: [
                  {
                    inline_data: {
                      mime_type: "audio/ogg",
                      data: base64Audio,
                    },
                  },
                  {
                    text: "Transcribe this voice note verbatim in its spoken English or Hindi/Hinglish words. Return only the spoken text, nothing else.",
                  },
                ],
              },
            ],
            generationConfig: {
              temperature: 0,
              maxOutputTokens: 300,
            },
          }),
          signal: AbortSignal.timeout(12000),
        },
      );
      if (res.ok) {
        const json = (await res.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        const transcript = json.candidates?.[0]?.content?.parts
          ?.map((p) => p.text || "")
          .join(" ")
          .trim();
        if (cred.slotId) slotOutcomes.push({ slotId: cred.slotId, status: "ok" });
        if (transcript) return { transcript, slotOutcomes };
        reasons.push("unknown");
      } else {
        const errBody = await res.text().catch(() => "");
        const reason = classifyHttpFailure(res.status, errBody);
        reasons.push(reason);
        if (cred.slotId && (reason === "rate_limit" || reason === "auth_error")) {
          slotOutcomes.push({
            slotId: cred.slotId,
            status: mapReasonToSlotStatus(reason),
            error:
              reason === "rate_limit"
                ? "Voice transcription rate limit reached"
                : "API key rejected or inactive",
          });
        }
        console.warn("[ai/client] Gemini voice fallback failed HTTP", res.status);
      }
    } catch (err) {
      reasons.push("timeout_or_network");
      console.warn(
        "[ai/client] Gemini voice fallback error:",
        err instanceof Error ? err.message : "network error",
      );
    }
  }

  let failureReason: AiFailureReason = "unknown";
  if (reasons.length > 0 && reasons.every((r) => r === "auth_error")) failureReason = "auth_error";
  else if (reasons.some((r) => r === "rate_limit")) failureReason = "rate_limit";
  else if (reasons.includes("auth_error")) failureReason = "auth_error";
  else if (reasons.includes("timeout_or_network")) failureReason = "timeout_or_network";

  return { transcript: null, failureReason, slotOutcomes };
}

/**
 * Live connectivity & auth check used inside Galla HQ before saving client BYOK slots.
 */
export async function testSingleAiApiKey(params: {
  provider: TelegramAiProvider;
  apiKey: string;
  model?: string | null;
}): Promise<{
  ok: boolean;
  status: Exclude<TelegramApiSlotStatus, "untested">;
  message: string;
}> {
  const key = params.apiKey.trim();
  if (!key) {
    return { ok: false, status: "invalid", message: "API key is empty." };
  }

  const res = await callFreeLlmWithFallback(
    [{ role: "user", content: "Reply with OK only." }],
    [],
    [{ slotId: "test", provider: params.provider, apiKey: key, model: params.model }],
  );

  if (res.ok) {
    return { ok: true, status: "ok", message: `Verified (${res.provider}).` };
  }
  const failReason = "reason" in res ? res.reason : "unknown";
  const failError = "error" in res ? res.error : undefined;
  if (failReason === "rate_limit") {
    return {
      ok: false,
      status: "rate_limited",
      message: "Key is valid but currently rate-limited on provider free tier.",
    };
  }
  if (failReason === "auth_error") {
    return {
      ok: false,
      status: "invalid",
      message: "API key was rejected by provider. Double-check the copied key.",
    };
  }
  return {
    ok: false,
    status: "invalid",
    message: failError || "Could not verify API key right now.",
  };
}
