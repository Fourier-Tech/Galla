import Tenant, {
  resolveTenantModules,
  type ITenantModuleAccess,
  type ITenantTelegramBot,
} from "@/lib/db/models/tenant.model";
import { PlanCatalog } from "@/lib/db/models/plan-catalog.model";
import { FeatureCatalog } from "@/lib/db/models/feature-catalog.model";
import { ensureCatalogSeeded, TELEGRAM_BOT_FEATURE_KEY } from "@/lib/features/feature-registry";
import { resolveEffectivePlanKey, resolveTenantFeatures } from "@/lib/features/feature-gate";
import {
  TELEGRAM_BYOK_AI_DAILY_LIMIT,
  TELEGRAM_TRIAL_AI_DAILY_LIMIT,
  checkTelegramAiRateLimitAsync,
  recordTelegramAiRequestAsync,
} from "@/lib/auth/rate-limiter";
import { decryptSecretToken } from "@/lib/security/token-crypto";
import { getISTDateKey } from "@/lib/utils";
import {
  callFreeLlmWithFallback,
  getSharedPoolCredentials,
  type AiFailureReason,
  type AiProviderCredential,
  type ChatMessage,
  type SlotHealthOutcome,
} from "./client";
import {
  getAllowedAiTools,
  queryAcademyTool,
  queryBookingsAndDuesTool,
  queryCounterAndOrdersTool,
  queryInventoryAndSuppliersTool,
} from "./tools";

export type FastPresetKind = "counter" | "stock" | "advance" | "dues" | "academy";

export function matchFastPreset(rawText: string): FastPresetKind | null {
  const normalized = rawText.trim().toLowerCase();
  if (normalized === "📊 today's counter" || normalized === "/counter") return "counter";
  if (normalized === "📦 low stock" || normalized === "/stock") return "stock";
  if (normalized === "📅 advance orders" || normalized === "/advance") return "advance";
  if (normalized === "💰 pending dues" || normalized === "/dues") return "dues";
  if (normalized === "🎓 academy" || normalized === "/academy") return "academy";
  return null;
}

export function sanitizeAssistantText(text?: string | null): string {
  if (!text) return "";
  return text
    .replace(/<toolcall>[\s\S]*?<\/toolcall>/gi, "")
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/<\/?(toolcall|function|parameter)[^>]*>/gi, "")
    .trim();
}

function inr(n: number): string {
  return `₹${Math.round(n).toLocaleString("en-IN")}`;
}

async function runFastPreset(
  preset: FastPresetKind,
  tenantId: string,
  salonName: string,
  modules: ITenantModuleAccess,
): Promise<string> {
  if (preset === "counter" && modules.shop) {
    const c = await queryCounterAndOrdersTool(tenantId, { range: "today" });
    if ("order" in c || "found" in c) return "No counter summary available.";
    return [
      `📊 *${salonName} — Today's Counter*`,
      `• Orders today: ${c.totalOrdersCreated} (${c.completedOrdersCreated} completed)`,
      `• Collections: *${inr(c.collectionsInr.grossTotal)}*`,
      `  – Cash: ${inr(c.collectionsInr.cash)} | UPI: ${inr(c.collectionsInr.upi)} | Card: ${inr(c.collectionsInr.card)}`,
      `• Expenses: ${inr(c.expensesInr.total)} (Cash: ${inr(c.expensesInr.cash)})`,
      `• Refunds: ${inr(c.refundsInr)}`,
      `• *Net Counter Cash (Galla): ${inr(c.netCounterCashInr)}*`,
    ].join("\n");
  }

  if (preset === "stock" && modules.shop) {
    const s = await queryInventoryAndSuppliersTool(tenantId, { section: "low" });
    if ("suppliers" in s || "purchaseOrders" in s) return "No stock data available.";
    const lines = [
      `📦 *${salonName} — Inventory Snapshot*`,
      `• Active SKUs: ${s.totalActiveProducts} | Open in-use units: ${s.totalOpenInUseUnits}`,
      `• Out of stock: ${s.outOfStockCount} | Low stock: ${s.lowStockCount}`,
    ];
    if (s.lowStockItems?.length) {
      lines.push("", "*Low-Stock Alerts:*");
      for (const item of s.lowStockItems.slice(0, 8)) {
        lines.push(`• ${item.name}: ${item.sealedStock} sealed (${item.inUseUnits} in use)`);
      }
    } else {
      lines.push("", "All products are comfortably stocked.");
    }
    return lines.join("\n");
  }

  if (preset === "advance" && modules.shop) {
    const b = await queryBookingsAndDuesTool(tenantId, { section: "all", daysAhead: 14 });
    const overdue = b.overdueBookings || [];
    const upcoming = b.upcomingBookings || [];
    const lines = [`📅 *${salonName} — Advance Bookings*`];
    if (!overdue.length && !upcoming.length) {
      lines.push("No overdue or upcoming advance bookings in the next 14 days.");
      return lines.join("\n");
    }
    if (overdue.length) {
      lines.push("", `*⚠️ Overdue (${overdue.length}):*`);
      for (const row of overdue.slice(0, 6)) {
        lines.push(
          `• *${row.dateIST}* (${row.time}) — ${row.client} (${row.orderNumber}) · Pending: ${inr(row.pendingInr)}`,
        );
      }
    }
    if (upcoming.length) {
      lines.push("", `*Upcoming Next 14 Days (${upcoming.length}):*`);
      for (const row of upcoming.slice(0, 6)) {
        lines.push(
          `• *${row.dateIST}* (${row.time}) — ${row.client} (${row.orderNumber}) · Pending: ${inr(row.pendingInr)}`,
        );
      }
    }
    return lines.join("\n");
  }

  if (preset === "dues" && modules.shop) {
    const d = await queryBookingsAndDuesTool(tenantId, { section: "dues" });
    const lines = [
      `💰 *${salonName} — Pending Customer Dues*`,
      `• Total pending: *${inr(d.totalPendingDuesInr || 0)}* across ${d.pendingDuesCount || 0} orders`,
    ];
    if (d.topDues?.length) {
      lines.push("");
      for (const row of d.topDues.slice(0, 8)) {
        lines.push(`• ${row.client} (${row.orderNumber}): *${inr(row.pendingInr)}*`);
      }
    }
    return lines.join("\n");
  }

  if (preset === "academy" && modules.academy) {
    const a = await queryAcademyTool(tenantId, { section: "overview", range: "month" });
    if (!("activeEnrollments" in a) || a.activeEnrollments === undefined) {
      return "No academy overview available.";
    }
    const batches = a.activeBatches || [];
    const lines = [
      `🎓 *${salonName} — Academy Summary*`,
      `• Active enrollments: ${a.activeEnrollments}`,
      `• Fees collected this month: *${inr(a.feesCollectedInPeriodInr ?? 0)}*`,
      `• Academy expenses this month: ${inr(a.academyExpensesInPeriodInr ?? 0)}`,
      `• Pending student tuition dues: *${inr(a.pendingTuitionDuesInr ?? 0)}*`,
    ];
    if (batches.length) {
      lines.push("", "*Active Batches:*");
      for (const batch of batches.slice(0, 5)) {
        const seatTxt =
          batch.seatsLeft !== null ? `${batch.enrolled}/${batch.maxSeats} seats` : `${batch.enrolled} enrolled`;
        lines.push(`• ${batch.batch} (${batch.course}): ${seatTxt}`);
      }
    }
    return lines.join("\n");
  }

  return "That module is not enabled on this account.";
}

export const SHARED_TRIAL_POOL_DAILY_BUDGET = 60;
export const MIN_AUTO_TRIAL_DAILY_CAP = 2;

export function calculateAutoTrialPoolDailyCap(activeTrialBotPoolCount: number): number {
  const count = Math.max(1, Math.floor(activeTrialBotPoolCount));
  const perTenant = Math.floor(SHARED_TRIAL_POOL_DAILY_BUDGET / count);
  return Math.max(
    MIN_AUTO_TRIAL_DAILY_CAP,
    Math.min(TELEGRAM_TRIAL_AI_DAILY_LIMIT, perTenant),
  );
}

/**
 * Counts active Trial accounts that currently have the Telegram Bot add-on enabled
 * and do NOT have client BYOK keys (so they draw from the shared Trial Pool),
 * then computes each shop's dynamic daily AI question cap.
 */
export async function getAutoTrialPoolQuotaContext(): Promise<{
  activeTrialBotPoolCount: number;
  autoDailyCap: number;
}> {
  await ensureCatalogSeeded();
  const now = new Date();
  const [plansCatalog, featuresCatalog, trialTenants] = await Promise.all([
    PlanCatalog.find().select("key bundledFeatures").lean(),
    FeatureCatalog.find({ key: TELEGRAM_BOT_FEATURE_KEY })
      .select("key accessType rolloutStage supportedModules")
      .lean(),
    Tenant.find({ planType: "trial", status: { $ne: "suspended" } })
      .select("planType planKey planExpiresAt features enabledModules telegramBot.aiMode +telegramBot.apiSlots")
      .lean(),
  ]);

  const planMap = new Map(plansCatalog.map((p) => [p.key, p]));
  const planKeys = Array.from(planMap.keys());
  let eligibleCount = 0;

  for (const t of trialTenants) {
    if (t.planExpiresAt && new Date(t.planExpiresAt).getTime() <= now.getTime()) {
      continue;
    }
    const usesByok =
      t.telegramBot?.aiMode === "client_byok" ||
      (t.telegramBot?.apiSlots?.length ?? 0) > 0;
    if (usesByok) continue;

    const effectiveKey = resolveEffectivePlanKey({
      planType: t.planType,
      planKey: t.planKey,
      availablePlanKeys: planKeys,
    });
    const resolved = resolveTenantFeatures({
      tenant: t,
      catalogFeatures: featuresCatalog,
      planBundledKeys: planMap.get(effectiveKey)?.bundledFeatures ?? [],
      now,
    });
    if (resolved[TELEGRAM_BOT_FEATURE_KEY]?.enabled) {
      eligibleCount += 1;
    }
  }

  return {
    activeTrialBotPoolCount: eligibleCount,
    autoDailyCap: calculateAutoTrialPoolDailyCap(eligibleCount),
  };
}

export interface ResolvedTenantAiExecution {
  effectiveMode: "trial_pool" | "client_byok" | "missing_byok";
  dailyLimit: number;
  credentials: AiProviderCredential[];
}

export function resolveTenantAiExecution(params: {
  planType?: string | null;
  telegramBot?: ITenantTelegramBot | null;
}): ResolvedTenantAiExecution {
  const bot = params.telegramBot;
  const configuredMode = bot?.aiMode === "client_byok" ? "client_byok" : "trial_pool";
  const slots = bot?.apiSlots || [];

  const decryptedClientCreds: AiProviderCredential[] = [];
  for (const slot of slots) {
    if (!slot.apiKeyEncrypted) continue;
    try {
      const apiKey = decryptSecretToken(slot.apiKeyEncrypted).trim();
      if (apiKey) {
        decryptedClientCreds.push({
          slotId: slot.slotId,
          provider: slot.provider,
          apiKey,
          model: slot.model || null,
        });
      }
    } catch {
      // Skip corrupted encrypted slot cleanly; health updater marks invalid if tested
    }
  }

  if (configuredMode === "client_byok" || decryptedClientCreds.length > 0) {
    if (decryptedClientCreds.length === 0) {
      return {
        effectiveMode: "missing_byok",
        dailyLimit: bot?.aiDailyLimit || TELEGRAM_BYOK_AI_DAILY_LIMIT,
        credentials: [],
      };
    }
    return {
      effectiveMode: "client_byok",
      dailyLimit: bot?.aiDailyLimit || TELEGRAM_BYOK_AI_DAILY_LIMIT,
      credentials: decryptedClientCreds,
    };
  }

  // Shared free trial pool applies strictly to trial tenants without custom keys
  if (params.planType !== "trial") {
    return {
      effectiveMode: "missing_byok",
      dailyLimit: bot?.aiDailyLimit || TELEGRAM_BYOK_AI_DAILY_LIMIT,
      credentials: [],
    };
  }

  return {
    effectiveMode: "trial_pool",
    dailyLimit: bot?.aiDailyLimit || TELEGRAM_TRIAL_AI_DAILY_LIMIT,
    credentials: getSharedPoolCredentials(),
  };
}

export async function recordSlotHealthOutcomes(
  tenantId: string,
  outcomes: SlotHealthOutcome[],
): Promise<void> {
  if (!outcomes.length) return;
  const now = new Date();
  const deduped = new Map<string, SlotHealthOutcome>();
  for (const o of outcomes) {
    if (o.slotId) deduped.set(o.slotId, o);
  }
  await Promise.all(
    Array.from(deduped.values()).map((o) =>
      Tenant.updateOne(
        { _id: tenantId, "telegramBot.apiSlots.slotId": o.slotId },
        {
          $set: {
            "telegramBot.apiSlots.$.lastStatus": o.status,
            "telegramBot.apiSlots.$.lastError": o.status === "ok" ? null : o.error || null,
            "telegramBot.apiSlots.$.lastCheckedAt": now,
          },
        },
      ).catch(() => {}),
    ),
  );
}

export function formatFriendlyAiFailureReply(params: {
  reason: AiFailureReason;
  mode: "trial_pool" | "client_byok" | "missing_byok";
  salonName: string;
  isVoice?: boolean;
}): string {
  const { reason, mode, salonName, isVoice } = params;

  if (mode === "missing_byok" || reason === "no_keys") {
    if (isVoice) {
      return `Voice assistant setup is pending for *${salonName}*. You can still tap any quick button below anytime, or contact Galla Support to finish setting up your AI keys.`;
    }
    return `Custom AI chat setup is pending for *${salonName}*. Quick buttons below still work anytime — please contact Galla Support to connect your AI key.`;
  }

  if (reason === "auth_error") {
    return `Your assistant needs a quick key refresh to answer custom questions. Quick buttons below still work anytime — please contact Galla Support to update your setup.`;
  }

  if (reason === "rate_limit") {
    if (mode === "trial_pool") {
      return `Today's trial AI questions limit is complete for *${salonName}*. You can still tap any quick button below anytime, or ask Galla Support to connect your own free API key for higher daily usage.`;
    }
    if (isVoice) {
      return `Your daily voice AI limit is reached for now. Please type your question or tap any quick button below anytime!`;
    }
    return `Your assistant's daily AI question limit has been reached for now. Quick buttons below still work anytime — or try asking again a little later.`;
  }

  if (isVoice) {
    return `I couldn't catch that voice note clearly. Please try speaking again in a quiet spot (under 60 seconds), or type your question / tap a quick button below.`;
  }

  if (reason === "timeout_or_network") {
    return `Your assistant is taking a little too long right now. Please tap a quick button below or retry your question in a moment.`;
  }

  return `I couldn't understand that clearly. Try asking something like *"Today's counter"*, *"Low stock"*, or *"Pending dues"*, or tap a quick button below.`;
}

export async function answerOwnerQuestion(params: {
  tenantId: string;
  tenantName: string;
  planType?: string | null;
  telegramBot?: ITenantTelegramBot | null;
  enabledModules?: Partial<ITenantModuleAccess> | null;
  question: string;
  history?: Array<{ role: "user" | "assistant"; content: string }>;
}): Promise<{ reply: string; usedPreset?: FastPresetKind }> {
  const cleanQuestion = params.question.trim().slice(0, 600);
  if (!cleanQuestion) {
    return {
      reply: `Please send a question about *${params.tenantName}*, or tap a quick button below.`,
    };
  }

  const modules = resolveTenantModules({ enabledModules: params.enabledModules });

  // Zero-token fast path for 1-tap Telegram keyboard shortcuts
  const preset = matchFastPreset(cleanQuestion);
  if (preset) {
    const reply = await runFastPreset(preset, params.tenantId, params.tenantName, modules);
    return { reply, usedPreset: preset };
  }

  const aiExec = resolveTenantAiExecution({
    planType: params.planType,
    telegramBot: params.telegramBot,
  });

  if (aiExec.effectiveMode === "missing_byok" || aiExec.credentials.length === 0) {
    return {
      reply: formatFriendlyAiFailureReply({
        reason: "no_keys",
        mode: aiExec.effectiveMode,
        salonName: params.tenantName,
      }),
    };
  }

  const effectiveDailyLimit =
    aiExec.effectiveMode === "trial_pool" && !params.telegramBot?.aiDailyLimit
      ? (await getAutoTrialPoolQuotaContext()).autoDailyCap
      : aiExec.dailyLimit;

  // Enforce per-tenant daily quota (auto-scaled cap on shared trial pool, high ceiling on BYOK)
  const rate = await checkTelegramAiRateLimitAsync(params.tenantId, effectiveDailyLimit);
  if (!rate.allowed) {
    return {
      reply: formatFriendlyAiFailureReply({
        reason: "rate_limit",
        mode: aiExec.effectiveMode,
        salonName: params.tenantName,
      }),
    };
  }
  await recordTelegramAiRequestAsync(params.tenantId, effectiveDailyLimit);

  const todayIST = getISTDateKey(new Date()) || "today";
  const { schemas, handlers } = getAllowedAiTools(modules);

  const systemPrompt = [
    `You are Galla AI, the read-only business assistant for the owner of "${params.tenantName}".`,
    `Today's IST date is ${todayIST}. Currency is INR (₹).`,
    `Enabled workspaces: Salon Shop=${modules.shop}, Galla Academy=${modules.academy}.`,
    `RULES:`,
    `1. You can read, search, compare, and summarize ANY business data using your tools (orders, counter, overdue/upcoming advance bookings, staff billing, inventory, suppliers, POs, expenses, services, packages, customers, P&L, campaigns, plan details, and academy schedule/fees/students/tutors).`,
    `2. NEVER refuse a read/check question without checking the relevant tool(s) first.`,
    `3. ONLY say no if the owner asks you to ADD, UPDATE, EDIT, SETTLE, or DELETE data (or send WhatsApp broadcasts): clarify you are read-only and those actions happen inside the Galla app.`,
    `4. When calling a tool, omit optional parameters you do not need (never pass null).`,
    `5. NEVER invent numbers, counts, dates, or names. Report ONLY exact figures returned by tools, and always display full client/student names as returned (never shorten to first name only).`,
    `6. If the owner's message is unclear or asks something outside your business tools, respond politely in plain language telling them what they can ask.`,
    `7. Reply concisely in clean Telegram bullet points (*bold* with single asterisks, no markdown tables). Match the user's language (English or Hinglish).`,
  ].join("\n");

  const recentHistory: ChatMessage[] = (params.history || [])
    .slice(-6)
    .map((h) => ({ role: h.role, content: h.content.slice(0, 600) }));

  const messages: ChatMessage[] = [
    { role: "system", content: systemPrompt },
    ...recentHistory,
    { role: "user", content: cleanQuestion },
  ];

  // Max 2 tool rounds to fit cleanly inside Telegram webhook latency & limits
  for (let round = 0; round < 2; round++) {
    const res = await callFreeLlmWithFallback(messages, schemas, aiExec.credentials);
    if (res.slotOutcomes.length > 0 && aiExec.effectiveMode === "client_byok") {
      await recordSlotHealthOutcomes(params.tenantId, res.slotOutcomes);
    }
    if (!res.ok) {
      return {
        reply: formatFriendlyAiFailureReply({
          reason: "reason" in res ? res.reason : "unknown",
          mode: aiExec.effectiveMode,
          salonName: params.tenantName,
        }),
      };
    }

    const assistantMsg = res.message;
    messages.push(assistantMsg);

    const toolCalls = assistantMsg.tool_calls;
    if (!toolCalls || toolCalls.length === 0) {
      const content = sanitizeAssistantText(assistantMsg.content);
      return {
        reply:
          content ||
          formatFriendlyAiFailureReply({
            reason: "unknown",
            mode: aiExec.effectiveMode,
            salonName: params.tenantName,
          }),
      };
    }

    for (const tc of toolCalls.slice(0, 4)) {
      const fnName = tc.function?.name;
      const handler = fnName ? handlers[fnName] : undefined;
      let resultPayload: unknown;
      if (!handler) {
        resultPayload = { error: `Tool "${fnName}" is unavailable for this account.` };
      } else {
        try {
          const parsedArgs = tc.function.arguments
            ? (JSON.parse(tc.function.arguments) as Record<string, unknown>)
            : {};
          resultPayload = await handler(params.tenantId, parsedArgs);
        } catch (err) {
          resultPayload = {
            error: err instanceof Error ? err.message : "Failed to query account data",
          };
        }
      }

      messages.push({
        role: "tool",
        tool_call_id: tc.id,
        content: JSON.stringify(resultPayload),
      });
    }
  }

  const finalRes = await callFreeLlmWithFallback(messages, [], aiExec.credentials);
  if (finalRes.slotOutcomes.length > 0 && aiExec.effectiveMode === "client_byok") {
    await recordSlotHealthOutcomes(params.tenantId, finalRes.slotOutcomes);
  }
  if (!finalRes.ok) {
    return {
      reply: formatFriendlyAiFailureReply({
        reason: "reason" in finalRes ? finalRes.reason : "unknown",
        mode: aiExec.effectiveMode,
        salonName: params.tenantName,
      }),
    };
  }

  return {
    reply:
      sanitizeAssistantText(finalRes.message.content) ||
      formatFriendlyAiFailureReply({
        reason: "unknown",
        mode: aiExec.effectiveMode,
        salonName: params.tenantName,
      }),
  };
}
