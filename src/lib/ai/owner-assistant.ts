import { resolveTenantModules, type ITenantModuleAccess } from "@/lib/db/models/tenant.model";
import { checkTelegramAiRateLimitAsync, recordTelegramAiRequestAsync } from "@/lib/auth/rate-limiter";
import { getISTDateKey } from "@/lib/utils";
import { callFreeLlmWithFallback, type ChatMessage } from "./client";
import {
  getAcademySummaryTool,
  getAdvanceBookingsTool,
  getAllowedAiTools,
  getCounterSummaryTool,
  getPendingDuesTool,
  getStockSummaryTool,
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
    const c = await getCounterSummaryTool(tenantId, { range: "today" });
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
    const s = await getStockSummaryTool(tenantId, { filter: "low" });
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
    const b = await getAdvanceBookingsTool(tenantId, { daysAhead: 7 });
    const lines = [`📅 *${salonName} — Advance Bookings (Next 7 Days)*`];
    if (!b.bookings.length) {
      lines.push("No upcoming advance bookings in the next 7 days.");
      return lines.join("\n");
    }
    for (const row of b.bookings.slice(0, 8)) {
      lines.push(
        `• *${row.dateIST}* (${row.time}) — ${row.client} (${row.orderNumber}) · Pending: ${inr(row.pendingInr)}`,
      );
    }
    return lines.join("\n");
  }

  if (preset === "dues" && modules.shop) {
    const d = await getPendingDuesTool(tenantId);
    const lines = [
      `💰 *${salonName} — Pending Customer Dues*`,
      `• Total pending: *${inr(d.totalPendingInr)}* across ${d.pendingOrdersCount} orders`,
    ];
    if (d.topDues.length) {
      lines.push("");
      for (const row of d.topDues.slice(0, 8)) {
        lines.push(`• ${row.client} (${row.orderNumber}): *${inr(row.pendingInr)}*`);
      }
    }
    return lines.join("\n");
  }

  if (preset === "academy" && modules.academy) {
    const a = await getAcademySummaryTool(tenantId);
    const lines = [
      `🎓 *${salonName} — Academy Summary*`,
      `• Active enrollments: ${a.activeEnrollments}`,
      `• Fees collected this month: *${inr(a.feesCollectedThisMonthInr)}*`,
      `• Academy expenses this month: ${inr(a.academyExpensesThisMonthInr)}`,
      `• Pending student tuition dues: *${inr(a.pendingTuitionDuesInr)}*`,
    ];
    if (a.activeBatches.length) {
      lines.push("", "*Active Batches:*");
      for (const batch of a.activeBatches.slice(0, 5)) {
        const seatTxt =
          batch.seatsLeft !== null ? `${batch.enrolled}/${batch.maxSeats} seats` : `${batch.enrolled} enrolled`;
        lines.push(`• ${batch.batch} (${batch.course}): ${seatTxt}`);
      }
    }
    return lines.join("\n");
  }

  return "That module is not enabled on this account.";
}

export async function answerOwnerQuestion(params: {
  tenantId: string;
  tenantName: string;
  enabledModules?: Partial<ITenantModuleAccess> | null;
  question: string;
}): Promise<{ reply: string; usedPreset?: FastPresetKind }> {
  const cleanQuestion = params.question.trim().slice(0, 600);
  if (!cleanQuestion) {
    return { reply: "Please send a question about your salon or academy." };
  }

  const modules = resolveTenantModules({ enabledModules: params.enabledModules });

  // Zero-token fast path for 1-tap Telegram keyboard shortcuts
  const preset = matchFastPreset(cleanQuestion);
  if (preset) {
    const reply = await runFastPreset(preset, params.tenantId, params.tenantName, modules);
    return { reply, usedPreset: preset };
  }

  // Enforce per-tenant daily quota before invoking external free-tier LLM APIs
  const rate = await checkTelegramAiRateLimitAsync(params.tenantId);
  if (!rate.allowed) {
    const mins = Math.max(1, Math.ceil(rate.retryAfterSeconds / 60));
    return {
      reply: `Daily AI question limit reached for ${params.tenantName}. Try the quick buttons (📊 Today's Counter, 📦 Low Stock, 📅 Advance Orders, 💰 Pending Dues) anytime, or ask a custom question again in ~${mins} min.`,
    };
  }
  await recordTelegramAiRequestAsync(params.tenantId);

  const todayIST = getISTDateKey(new Date()) || "today";
  const { schemas, handlers } = getAllowedAiTools(modules);

  const systemPrompt = [
    `You are Galla AI, the private business assistant for the owner of "${params.tenantName}".`,
    `Today's IST date is ${todayIST}. Currency is INR (₹).`,
    `Enabled workspaces: Salon Shop=${modules.shop}, Galla Academy=${modules.academy}.`,
    `RULES:`,
    `1. ALWAYS call the appropriate read-only tool(s) before stating any business numbers, stock levels, bookings, or dues.`,
    `2. NEVER invent, guess, or estimate amounts, counts, or client names. State ONLY facts returned by tools.`,
    `3. If asked to change, delete, or create orders/stock/settings, politely clarify you are read-only and tell the owner to do that inside the Galla app.`,
    `4. Reply concisely in crisp bullet points formatted cleanly for Telegram (*bold* with single asterisks, never markdown tables). Match the owner's language (English or Hinglish).`,
  ].join("\n");

  const messages: ChatMessage[] = [
    { role: "system", content: systemPrompt },
    { role: "user", content: cleanQuestion },
  ];

  // Max 2 tool rounds so latency stays crisp inside Telegram webhook limits
  for (let round = 0; round < 2; round++) {
    const res = await callFreeLlmWithFallback(messages, schemas);
    if (!res.ok) {
      return {
        reply: "AI service is temporarily busy on the free tier. Please tap a quick button below or retry in a few seconds.",
      };
    }

    const assistantMsg = res.message;
    messages.push(assistantMsg);

    const toolCalls = assistantMsg.tool_calls;
    if (!toolCalls || toolCalls.length === 0) {
      const content = assistantMsg.content?.trim();
      return {
        reply: content || "I couldn't generate an answer for that. Please try rephrasing your question.",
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

  // Final synthesis pass without further tools
  const finalRes = await callFreeLlmWithFallback(messages, []);
  if (!finalRes.ok) {
    return {
      reply: "AI service hit a temporary limit. Try one of the quick buttons below.",
    };
  }

  return {
    reply:
      finalRes.message.content?.trim() ||
      "Done checking your account, please try a more specific question.",
  };
}
