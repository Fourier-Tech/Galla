import { resolveTenantModules, type ITenantModuleAccess } from "@/lib/db/models/tenant.model";
import { checkTelegramAiRateLimitAsync, recordTelegramAiRequestAsync } from "@/lib/auth/rate-limiter";
import { getISTDateKey } from "@/lib/utils";
import { callFreeLlmWithFallback, type ChatMessage } from "./client";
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

export async function answerOwnerQuestion(params: {
  tenantId: string;
  tenantName: string;
  enabledModules?: Partial<ITenantModuleAccess> | null;
  question: string;
  history?: Array<{ role: "user" | "assistant"; content: string }>;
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

  // Enforce per-tenant daily quota before invoking free-tier cloud LLM APIs
  const rate = await checkTelegramAiRateLimitAsync(params.tenantId);
  if (!rate.allowed) {
    const mins = Math.max(1, Math.ceil(rate.retryAfterSeconds / 60));
    return {
      reply: `Daily AI question limit reached for ${params.tenantName}. Try the quick buttons anytime, or ask a custom question again in ~${mins} min.`,
    };
  }
  await recordTelegramAiRequestAsync(params.tenantId);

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
    `6. Reply concisely in clean Telegram bullet points (*bold* with single asterisks, no markdown tables). Match the user's language (English or Hinglish).`,
  ].join("\n");

  const recentHistory: ChatMessage[] = (params.history || [])
    .slice(-6)
    .map((h) => ({ role: h.role, content: h.content.slice(0, 600) }));

  const messages: ChatMessage[] = [
    { role: "system", content: systemPrompt },
    ...recentHistory,
    { role: "user", content: cleanQuestion },
  ];

  // Max 2 tool rounds to fit cleanly inside free-tier limits & Telegram webhook latency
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
      const content = sanitizeAssistantText(assistantMsg.content);
      return {
        reply: content || "Please tap one of the quick buttons below or ask your question again.",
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

  const finalRes = await callFreeLlmWithFallback(messages, []);
  if (!finalRes.ok) {
    return {
      reply: "AI service hit a temporary limit. Try one of the quick buttons below.",
    };
  }

  return {
    reply:
      sanitizeAssistantText(finalRes.message.content) ||
      "Done checking your account, please try a more specific question.",
  };
}
