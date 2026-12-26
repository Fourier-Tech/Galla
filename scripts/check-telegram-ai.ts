import assert from "node:assert/strict";
import {
  escapeRegexLiteral,
  fullDisplayName,
  getAllowedAiTools,
  getISTBounds,
  getTodayISTWeekday,
} from "@/lib/ai/tools";
import {
  calculateAutoTrialPoolDailyCap,
  formatFriendlyAiFailureReply,
  matchFastPreset,
  resolveTenantAiExecution,
  sanitizeAssistantText,
} from "@/lib/ai/owner-assistant";
import { isFeatureCompatibleWithModules } from "@/lib/features/feature-compatibility";
import { TELEGRAM_BOT_FEATURE_KEY } from "@/lib/features/feature-registry";
import { encryptSecretToken } from "@/lib/security/token-crypto";
import { buildOwnerTelegramKeyboard, hashTelegramToken } from "@/lib/telegram/bot";

function runChecks() {
  // 1. Token hashing is deterministic 64-char SHA-256 hex and hides raw value
  const raw = "test-secret-link-token";
  const h1 = hashTelegramToken(raw);
  const h2 = hashTelegramToken(raw);
  assert.equal(h1, h2);
  assert.equal(h1.length, 64);
  assert.notEqual(h1, raw);

  // 2. IST day boundaries span 24h cleanly (2026-12-25 18:45 UTC = 2026-12-26 00:15 IST)
  const rolloverUtc = new Date("2026-12-25T18:45:00.000Z");
  const todayBounds = getISTBounds("today", rolloverUtc);
  assert.equal(todayBounds.start.toISOString(), "2026-12-25T18:30:00.000Z");
  assert.equal(todayBounds.end.getTime() - todayBounds.start.getTime(), 24 * 60 * 60 * 1000 - 1);
  assert.equal(getTodayISTWeekday(rolloverUtc), "Sat");

  const customBounds = getISTBounds("today", rolloverUtc, "2026-12-20", "2026-12-22");
  assert.equal(customBounds.label, "2026-12-20 to 2026-12-22 (IST)");

  // 3. Regex escaping prevents pattern injection on search
  assert.equal(escapeRegexLiteral("Hair.Spa+(Pro)"), "Hair\\.Spa\\+\\(Pro\\)");
  assert.equal(fullDisplayName("Patel Keyan"), "Patel Keyan");
  assert.equal(fullDisplayName("   "), "Client");

  // 4. Fast preset matching works for keyboard taps & commands
  assert.equal(matchFastPreset("📊 Today's Counter"), "counter");
  assert.equal(matchFastPreset("/stock"), "stock");
  assert.equal(matchFastPreset("What is today's cash total?"), null);

  // 5. Module isolation on full grouped read-only AI tools
  const shopOnlyTools = getAllowedAiTools({ shop: true, academy: false });
  assert.equal(shopOnlyTools.schemas.length, 6);
  assert.ok(!("query_academy" in shopOnlyTools.handlers));
  assert.ok("query_counter_and_orders" in shopOnlyTools.handlers);
  assert.ok("query_bookings_and_dues" in shopOnlyTools.handlers);
  assert.ok("query_inventory_and_suppliers" in shopOnlyTools.handlers);
  assert.ok("query_expenses" in shopOnlyTools.handlers);
  assert.ok("query_services_and_customers" in shopOnlyTools.handlers);
  assert.ok("query_analytics_and_account" in shopOnlyTools.handlers);

  const academyOnlyTools = getAllowedAiTools({ shop: false, academy: true });
  assert.equal(academyOnlyTools.schemas.length, 2);
  assert.ok("query_academy" in academyOnlyTools.handlers);
  assert.ok("query_analytics_and_account" in academyOnlyTools.handlers);
  assert.ok(!("query_counter_and_orders" in academyOnlyTools.handlers));

  const bothTools = getAllowedAiTools({ shop: true, academy: true });
  assert.equal(bothTools.schemas.length, 7);

  // 6. Sanitizer strips leaked XML toolcall/think markup
  assert.equal(
    sanitizeAssistantText("Hello <toolcall><function=foo></function></toolcall> world"),
    "Hello  world",
  );
  assert.equal(sanitizeAssistantText("<toolcall><function=x></toolcall>"), "");

  const kbBoth = buildOwnerTelegramKeyboard({ shop: true, academy: true });
  assert.equal(kbBoth.keyboard.length, 3);
  assert.equal(kbBoth.keyboard[2][0].text, "🎓 Academy");

  // 7. Add-on key & module compatibility across Shop, Academy, and Shop+Academy
  assert.equal(TELEGRAM_BOT_FEATURE_KEY, "telegram_bot");
  const tgFeature = {
    key: TELEGRAM_BOT_FEATURE_KEY,
    supportedModules: { shop: true, academy: true },
  };
  assert.equal(isFeatureCompatibleWithModules(tgFeature, { shop: true, academy: false }), true);
  assert.equal(isFeatureCompatibleWithModules(tgFeature, { shop: false, academy: true }), true);
  assert.equal(isFeatureCompatibleWithModules(tgFeature, { shop: true, academy: true }), true);

  // 8. AI Mode resolution (Trial Pool vs Paid Client BYOK vs Missing BYOK) & friendly messages
  const trialPoolExec = resolveTenantAiExecution({
    planType: "trial",
    telegramBot: { aiMode: "trial_pool", apiSlots: [] },
  });
  assert.equal(trialPoolExec.effectiveMode, "trial_pool");
  assert.equal(trialPoolExec.dailyLimit, 10);

  const paidNoKeysExec = resolveTenantAiExecution({
    planType: "active",
    telegramBot: { aiMode: "trial_pool", apiSlots: [] },
  });
  assert.equal(paidNoKeysExec.effectiveMode, "missing_byok");
  assert.equal(paidNoKeysExec.credentials.length, 0);

  const byokEncrypted = encryptSecretToken("gsk_test_secret_12345678");
  const byokExec = resolveTenantAiExecution({
    planType: "active",
    telegramBot: {
      aiMode: "client_byok",
      apiSlots: [
        {
          slotId: "s1",
          provider: "groq",
          apiKeyEncrypted: byokEncrypted,
          keyPreview: "gsk_••••5678",
        },
      ],
    },
  });
  assert.equal(byokExec.effectiveMode, "client_byok");
  assert.equal(byokExec.dailyLimit, 200);
  assert.equal(byokExec.credentials.length, 1);
  assert.equal(byokExec.credentials[0].apiKey, "gsk_test_secret_12345678");

  const msgLimit = formatFriendlyAiFailureReply({
    reason: "rate_limit",
    mode: "client_byok",
    salonName: "Test Salon",
  });
  assert.ok(!/\b(429|401|403|TPD|RPM)\b/i.test(msgLimit));

  // 9. Auto Trial Pool daily cap scales inversely across active trial-bot shops
  assert.equal(calculateAutoTrialPoolDailyCap(0), 10);
  assert.equal(calculateAutoTrialPoolDailyCap(1), 10);
  assert.equal(calculateAutoTrialPoolDailyCap(6), 10);
  assert.equal(calculateAutoTrialPoolDailyCap(7), 8);
  assert.equal(calculateAutoTrialPoolDailyCap(10), 6);
  assert.equal(calculateAutoTrialPoolDailyCap(15), 4);
  assert.equal(calculateAutoTrialPoolDailyCap(20), 3);
  assert.equal(calculateAutoTrialPoolDailyCap(50), 2);

  console.log("All Telegram AI self-checks passed.");
}

runChecks();
