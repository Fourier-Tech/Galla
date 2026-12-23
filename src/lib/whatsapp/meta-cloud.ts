export interface MetaSendTemplateParams {
  phoneNumberId: string;
  accessToken: string;
  toPhoneDigits: string;
  templateName: string;
  templateLanguage?: string;
  customerName?: string;
  offerText?: string;
  bodyParams?: string[];
  imageUrl?: string | null;
}

export type MetaSendResult =
  | {
      ok: true;
      messageId: string;
    }
  | {
      ok: false;
      code: number | null;
      message: string;
      isFatalAccountError: boolean;
    };

const FATAL_META_ERROR_CODES = new Set<number>([
  10,     // Application does not have permission
  100,    // Invalid parameter / template payload mismatch
  190,    // Invalid / expired OAuth access token
  200,    // Permissions error
  130429, // Throughput limit reached
  131042, // Business eligibility payment issue (billing card missing/declined)
  131048, // Spam rate limit hit
  131056, // Pair rate limit / account cooldown
  132001, // Template name does not exist in translation / not approved
  132012, // Template parameter format mismatch
]);

export const DEFAULT_FESTIVAL_WISH_TEXT =
  "May this celebration bring brightness, positivity, and new beginnings to your life.";

/**
 * Formats a stored customer/test phone string into digits-only E.164 (defaulting 10-digit numbers to India `91`).
 */
export function normalizeWhatsAppPhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let digits = raw.replace(/\D/g, "");
  if (!digits) return null;
  if (digits.length === 11 && digits.startsWith("0")) {
    digits = `91${digits.slice(1)}`;
  } else if (digits.length === 10) {
    digits = `91${digits}`;
  }
  if (digits.length < 10 || digits.length > 15) {
    return null;
  }
  return digits;
}

/**
 * Meta Cloud API rejects newlines, tabs, or >4 consecutive spaces inside template body parameters,
 * and stray `*` characters break WhatsApp bold markers around `*{{1}}*` / `*{{2}}*`.
 */
export function sanitizeMetaTemplateText(raw: string, fallback = ""): string {
  const cleaned = raw
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\*/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
  return cleaned || fallback;
}

export async function sendMetaTemplateMessage(
  params: MetaSendTemplateParams,
): Promise<MetaSendResult> {
  const version = "v21.0";
  const url = `https://graph.facebook.com/${version}/${encodeURIComponent(params.phoneNumberId)}/messages`;

  const components: Array<Record<string, unknown>> = [];
  if (params.imageUrl) {
    components.push({
      type: "header",
      parameters: [
        {
          type: "image",
          image: {
            link: params.imageUrl,
          },
        },
      ],
    });
  }

  const bodyParameters =
    params.bodyParams && params.bodyParams.length > 0
      ? params.bodyParams.map((value) => ({
          type: "text",
          text: sanitizeMetaTemplateText(value, "-").slice(0, 950),
        }))
      : [
          {
            type: "text",
            text: sanitizeMetaTemplateText(params.customerName || "", "there").slice(0, 80),
          },
          {
            type: "text",
            text: sanitizeMetaTemplateText(params.offerText || "", "Special offer for you").slice(0, 950),
          },
        ];

  components.push({
    type: "body",
    parameters: bodyParameters,
  });

  const payload = {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to: params.toPhoneDigits,
    type: "template",
    template: {
      name: params.templateName,
      language: {
        code: (params.templateLanguage || "en").trim() || "en",
      },
      components,
    },
  };

  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${params.accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(12000),
    });

    const data = (await res.json().catch(() => ({}))) as {
      messages?: Array<{ id?: string }>;
      error?: {
        code?: number;
        message?: string;
        error_data?: { details?: string };
      };
    };

    if (res.ok && data.messages?.[0]?.id) {
      return {
        ok: true,
        messageId: data.messages[0].id,
      };
    }

    const code = typeof data.error?.code === "number" ? data.error.code : null;
    const rawDetail =
      data.error?.error_data?.details ||
      data.error?.message ||
      `Meta API HTTP ${res.status}`;

    return {
      ok: false,
      code,
      message: formatMetaErrorMessage(code, rawDetail),
      isFatalAccountError: code !== null && FATAL_META_ERROR_CODES.has(code),
    };
  } catch (err) {
    const msg =
      err instanceof Error && err.name === "TimeoutError"
        ? "Meta Graph API timed out while sending."
        : err instanceof Error
          ? err.message
          : "Network error calling Meta Graph API.";
    return {
      ok: false,
      code: null,
      message: msg,
      isFatalAccountError: false,
    };
  }
}

export function formatMetaErrorMessage(code: number | null, fallbackDetail: string): string {
  switch (code) {
    case 190:
      return "Meta Access Token is invalid or expired (#190). Please update your salon token in HQ.";
    case 131042:
      return "Meta WhatsApp billing payment failed (#131042). Ask the salon owner to check their Meta billing card.";
    case 132001:
      return "WhatsApp template not found or not approved for this language (#132001). Verify template name & language.";
    case 130429:
    case 131048:
      return "Meta messaging rate/spam limit reached. Wait before sending another batch.";
    case 131026:
      return "Recipient phone number is not registered on WhatsApp (#131026).";
    default:
      return code ? `Meta error #${code}: ${fallbackDetail}` : fallbackDetail;
  }
}
