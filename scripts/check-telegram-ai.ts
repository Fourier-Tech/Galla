import assert from "node:assert/strict";
import { escapeRegexLiteral, getAllowedAiTools, getISTBounds } from "@/lib/ai/tools";
import { matchFastPreset } from "@/lib/ai/owner-assistant";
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

  // 3. Regex escaping prevents ReDoS/pattern injection on product search
  assert.equal(escapeRegexLiteral("Hair.Spa+(Pro)"), "Hair\\.Spa\\+\\(Pro\\)");

  // 4. Fast preset matching works for keyboard taps & commands
  assert.equal(matchFastPreset("📊 Today's Counter"), "counter");
  assert.equal(matchFastPreset("/stock"), "stock");
  assert.equal(matchFastPreset("What is today's cash total?"), null);

  // 5. Module isolation on AI tools & Telegram keyboard
  const shopOnlyTools = getAllowedAiTools({ shop: true, academy: false });
  assert.ok(!("get_academy_summary" in shopOnlyTools.handlers));
  assert.ok("get_counter_summary" in shopOnlyTools.handlers);

  const academyOnlyTools = getAllowedAiTools({ shop: false, academy: true });
  assert.ok("get_academy_summary" in academyOnlyTools.handlers);
  assert.ok(!("get_counter_summary" in academyOnlyTools.handlers));

  const kbBoth = buildOwnerTelegramKeyboard({ shop: true, academy: true });
  assert.equal(kbBoth.keyboard.length, 3);
  assert.equal(kbBoth.keyboard[2][0].text, "🎓 Academy");

  console.log("All Telegram AI self-checks passed.");
}

runChecks();
