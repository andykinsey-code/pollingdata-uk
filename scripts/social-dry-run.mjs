#!/usr/bin/env node
import {
  runSocialSync,
  formatNationalPollPost,
  formatConstituencyPost,
  getNextWakingSlots
} from "../src/lib/socialSync.ts";
import fs from "node:fs";
import path from "node:path";

async function executeDryRun() {
  console.log("============================================================");
  console.log("🇬🇧 PollingData UK — Social Media Pipeline Dry-Run Audit");
  console.log("============================================================\n");

  const cwd = process.cwd();
  const nationalPath = path.resolve(cwd, "data/output/national.json");
  const simPath = path.resolve(cwd, "data/output/sim.json");

  const national = JSON.parse(fs.readFileSync(nationalPath, "utf-8"));
  const sim = JSON.parse(fs.readFileSync(simPath, "utf-8"));

  const mockKvStore = new Map();
  const mockKv = {
    async get(key) {
      return mockKvStore.get(key) || null;
    },
    async put(key, val) {
      mockKvStore.set(key, JSON.parse(val));
    }
  };

  const env = {
    SOCIAL_STATE_KV: mockKv,
    SITE_ORIGIN: "https://pollingdata.uk",
    BUFFER_ORG_ID: "6b2bdea25548b295160eb317",
    BUFFER_X_CHANNEL_ID: "6b2bdf2e01be4a856cc8df0f",
    BUFFER_FB_CHANNEL_ID: "6b2bdeca01be4a856cc8db1a"
  };

  const args = process.argv.slice(2);
  const getArg = (name) => {
    const prefix = `--${name}=`;
    const found = args.find((a) => a.startsWith(prefix));
    return found ? found.slice(prefix.length) : undefined;
  };
  const hasFlag = (name) => args.includes(`--${name}`);

  const target = getArg("target") || "all";
  const rawSlugs = getArg("slugs");
  const constituencySlugs = rawSlugs ? rawSlugs.split(",").map((s) => s.trim().toLowerCase()) : undefined;
  const force = hasFlag("force");
  const immediate = hasFlag("immediate");

  console.log("1. EXECUTING DRY-RUN VIA runSocialSync(env, { dryRun: true, target, slugs, force, immediate })...");
  const result = await runSocialSync(env, {
    dryRun: true,
    target,
    constituencySlugs,
    force,
    immediate
  });

  console.log("\n📊 Dry-Run Execution Summary:");
  console.log(`   - Success: ${result.success ? "✅ Yes" : "❌ No"}`);
  console.log(`   - National Poll Processed: ${result.pollProcessed ? "✅ Yes" : "❌ No"}`);
  console.log(`   - Active Poll ID: ${result.pollId}`);
  console.log(`   - Scheduled Seats Count: ${result.seatsScheduled} (Capped at 5 per cycle)`);
  console.log(`   - Scheduled Seat Slugs: ${result.scheduledSeats.join(", ")}`);
  console.log(`   - Buffer Slots Remaining: ${result.slotsRemaining} (Target reserve: 2 slots kept free for breaking polls)`);
  if (result.errors.length > 0) {
    console.log(`   - Errors Encountered: ${result.errors.join("; ")}`);
  }

  console.log("\n------------------------------------------------------------");
  console.log("2. NATIONAL POLL CARD & SOCIAL COPY PREVIEW");
  console.log("------------------------------------------------------------");
  const latestPoll = national.latest_poll || national.recent_polls?.[0];
  if (latestPoll) {
    const { xText, fbText } = formatNationalPollPost(latestPoll, env.SITE_ORIGIN);
    console.log(`📌 Pollster: ${latestPoll.pollster} (${latestPoll.raw_date})`);
    console.log(`🔗 Target Card URL: ${env.SITE_ORIGIN}/cards/poll/${result.pollId}.html`);
    console.log(`\n🐦 [X / Twitter Post - ${xText.length}/280 chars]:`);
    console.log(xText);
    console.log(`\n📘 [Facebook Post - ${fbText.length} chars]:`);
    console.log(fbText);
  }

  console.log("\n------------------------------------------------------------");
  console.log("3. CONSTITUENCY SWING CARDS & SCHEDULED TIMESTAMPS");
  console.log("------------------------------------------------------------");

  const now = new Date();
  const wakingSlots = getNextWakingSlots(result.scheduledSeats.length, []);

  for (let i = 0; i < result.scheduledSeats.length; i++) {
    const slug = result.scheduledSeats[i];
    const seat = sim.find((s) => s.slug === slug);
    if (!seat) continue;

    const { xText, fbText } = formatConstituencyPost(seat, env.SITE_ORIGIN);
    const slot = wakingSlots[i];
    const londonTimeStr = slot.toLocaleString("en-GB", {
      timeZone: "Europe/London",
      dateStyle: "full",
      timeStyle: "short"
    });

    console.log(`\n📍 Seat ${i + 1}/${result.scheduledSeats.length}: ${seat.name} (${seat.region})`);
    console.log(`   - 2024 Result: ${seat.winner_2024}`);
    console.log(`   - Scheduled Queue Slot: ${londonTimeStr} [UTC: ${slot.toISOString()}]`);
    console.log(`   - Target Card URL: ${env.SITE_ORIGIN}/cards/constituency/${seat.slug}.html`);
    console.log(`   - 🐦 X Post (${xText.length}/280 chars):`);
    console.log(`     ${xText.replace(/\n/g, "\n     ")}`);
    console.log(`   - 📘 Facebook Post (${fbText.length} chars):`);
    console.log(`     ${fbText.replace(/\n/g, "\n     ")}`);
  }

  console.log("\n------------------------------------------------------------");
  console.log("4. DEDUPLICATION & 7-DAY COOLDOWN SIMULATION");
  console.log("------------------------------------------------------------");
  // Simulate KV state persistence as would happen in a live run
  const simWinnerMap = Object.fromEntries(
    sim.map((s) => {
      const shares = Object.entries(s.models?.COMBO?.shares || {}).sort((a, b) => b[1] - a[1]);
      return [s.slug, shares[0]?.[0] || s.winner_2024];
    })
  );

  mockKvStore.set("social:published_state", {
    last_poll_id: result.pollId,
    published_seats: Object.fromEntries(
      result.scheduledSeats.map((s) => [
        s,
        { winner: simWinnerMap[s] || "OTH", publishedAt: new Date().toISOString() }
      ])
    )
  });

  const rerunResult = await runSocialSync(env, { dryRun: true });
  console.log(`   - Re-run poll processed: ${rerunResult.pollProcessed ? "⚠️ Triggered again" : "✅ Skipped (deduplicated)"}`);
  console.log(`   - Re-run scheduled seats: ${rerunResult.scheduledSeats.join(", ")}`);
  const overlapping = rerunResult.scheduledSeats.filter((s) => result.scheduledSeats.includes(s));
  if (overlapping.length === 0) {
    console.log("   - Cooldown verification: ✅ No seats from cycle 1 repeated in cycle 2.");
  } else {
    console.log(`   - Cooldown verification: ❌ Overlapping seats found: ${overlapping.join(", ")}`);
  }

  console.log("\n============================================================");
  console.log("✅ Social Media Pipeline Dry-Run Complete");
  console.log("============================================================\n");
}

executeDryRun().catch((err) => {
  console.error("Dry run error:", err);
  process.exit(1);
});
