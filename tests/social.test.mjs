import test from "node:test";
import assert from "node:assert/strict";
import {
  slugify,
  truncateForX,
  londonTimeToUtc,
  getLondonParts,
  getNextWakingSlots,
  getConstituencyHashtags,
  formatNationalPollPost,
  formatConstituencyPost,
  runSocialSync
} from "../src/lib/socialSync.ts";
import { BufferApiError } from "../src/lib/buffer.ts";

test("BufferApiError captures statusCode and retryAfterSeconds correctly", () => {
  const err = new BufferApiError("Rate limit exceeded", 429, 60);
  assert.equal(err.message, "Rate limit exceeded");
  assert.equal(err.statusCode, 429);
  assert.equal(err.retryAfterSeconds, 60);
  assert.equal(err.name, "BufferApiError");
});

test("slugify produces clean URL-safe slugs", () => {
  assert.equal(slugify("Survation"), "survation");
  assert.equal(slugify("18–22 Dec"), "18-22-dec");
  assert.equal(slugify("Find Out Now / Electoral Calculus"), "find-out-now-electoral-calculus");
});

test("truncateForX preserves URL and enforces <= 280 characters", () => {
  const shortText = "Headline poll: LAB 29%, CON 21%\nhttps://pollingdata.uk";
  assert.equal(truncateForX(shortText, 280), shortText);

  const longBody = "A".repeat(350);
  const targetUrl = "https://pollingdata.uk/constituency/manchester-central";
  const longText = `${longBody}\n\nExplore all seat projections:\n${targetUrl}`;

  const truncated = truncateForX(longText, 280);
  assert.ok(truncated.length <= 280, `Length ${truncated.length} must be <= 280`);
  assert.ok(truncated.includes(targetUrl), "Truncated text must keep the original URL intact");
  assert.ok(truncated.endsWith(targetUrl), "Truncated text should end with the URL");

  const longNoUrl = "B".repeat(350);
  const truncatedNoUrl = truncateForX(longNoUrl, 280);
  assert.ok(truncatedNoUrl.length <= 280);
  assert.ok(truncatedNoUrl.endsWith("…"));
});

test("londonTimeToUtc correctly handles GMT and BST daylight saving time", () => {
  // Winter: GMT (UTC+0)
  const gmtDate = londonTimeToUtc(2026, 12, 24, 8, 30);
  assert.equal(gmtDate.toISOString(), "2026-12-24T08:30:00.000Z");

  // Summer: BST (UTC+1, so 08:30 London is 07:30 UTC)
  const bstDate = londonTimeToUtc(2026, 7, 24, 8, 30);
  assert.equal(bstDate.toISOString(), "2026-07-24T07:30:00.000Z");
});

test("getNextWakingSlots schedules starting ~1h after poll with ~30m intervals", () => {
  const fromDate = new Date("2026-12-23T15:00:00.000Z"); // 3:00pm London
  const existingPost = new Date("2026-12-23T16:00:00.000Z"); // clash with 16:00 slot

  const slots = getNextWakingSlots(3, [existingPost], fromDate);
  assert.equal(slots.length, 3);

  // 16:00 collided with existingPost, so the next available slots should be:
  // 1. 16:30 London (16:30 UTC)
  // 2. 17:00 London (17:00 UTC)
  // 3. 17:30 London (17:30 UTC)
  assert.equal(slots[0].toISOString(), "2026-12-23T16:30:00.000Z");
  assert.equal(slots[1].toISOString(), "2026-12-23T17:00:00.000Z");
  assert.equal(slots[2].toISOString(), "2026-12-23T17:30:00.000Z");
});

test("getNextWakingSlots rolls over to next morning when scheduled past 21:30", () => {
  const lateNight = new Date("2026-12-23T21:00:00.000Z"); // 9:00pm London -> +1h is 22:00 (past 21:30)
  const slots = getNextWakingSlots(2, [], lateNight);

  assert.equal(slots.length, 2);
  // Rolls to next day 08:30 London time
  assert.equal(slots[0].toISOString(), "2026-12-24T08:30:00.000Z");
  assert.equal(slots[1].toISOString(), "2026-12-24T09:00:00.000Z");
});

test("getConstituencyHashtags extracts relevant party and location hashtags", () => {
  const tags = getConstituencyHashtags("Heywood and Middleton North", "REF", "LAB", true);
  assert.deepEqual(tags, ["#Labour", "#Reform", "#Heywood", "#Middleton"]);

  const bristolTags = getConstituencyHashtags("Bristol East", "GRN", "LAB", true);
  assert.deepEqual(bristolTags, ["#Labour", "#Greens", "#Bristol"]);
});

test("formatNationalPollPost generates compliant British English copy <= 280 chars", () => {
  const mockPoll = {
    pollster: "Survation",
    raw_date: "18–22 Dec",
    sample_size: 2006,
    LAB: 29.0,
    CON: 21.0,
    REF: 22.0,
    LD: 10.0,
    GRN: 8.0
  };

  const { xText, fbText } = formatNationalPollPost(mockPoll, "https://pollingdata.uk");
  assert.ok(xText.length <= 280, `X text length ${xText.length} must be <= 280`);
  assert.ok(xText.includes("New UK General Election Poll — Survation (18–22 Dec)"));
  assert.ok(xText.includes("🔴 LAB: 29%"));
  assert.ok(xText.includes("Labour lead +7%"));
  assert.ok(xText.includes("https://pollingdata.uk"));

  assert.ok(fbText.includes("Headline party shares:"));
  assert.ok(fbText.includes("Labour: 29%"));
});

test("formatConstituencyPost generates valid copy for gains and holds <= 280 chars", () => {
  const gainSeat = {
    name: "Whitehaven and Workington",
    slug: "whitehaven-and-workington",
    region: "North West",
    winner_2024: "CON",
    baseline_2024: { LAB: 32.0, CON: 41.5, REF: 18.0 },
    models: {
      COMBO: {
        shares: { LAB: 40.5, CON: 28.0, REF: 22.5 }
      }
    }
  };

  const { xText: gainX, fbText: gainFb } = formatConstituencyPost(gainSeat);
  assert.ok(gainX.length <= 280, `Gain text length ${gainX.length} must be <= 280`);
  assert.ok(gainX.includes("Westminster Forecast: Whitehaven and Workington"));
  assert.ok(gainX.includes("Projected: Labour GAIN FROM Conservatives"));
  assert.ok(gainX.includes("https://pollingdata.uk/constituency/whitehaven-and-workington"));

  assert.ok(gainFb.includes("North West"));
  assert.ok(gainFb.includes("GAIN FROM Conservatives"));

  const holdSeat = {
    name: "Manchester Central",
    slug: "manchester-central",
    region: "North West",
    winner_2024: "LAB",
    baseline_2024: { LAB: 52.0, CON: 12.0, GRN: 14.0 },
    models: {
      COMBO: {
        shares: { LAB: 48.0, CON: 10.0, GRN: 18.0 }
      }
    }
  };

  const { xText: holdX } = formatConstituencyPost(holdSeat);
  assert.ok(holdX.length <= 280);
  assert.ok(holdX.includes("Projected: Labour HOLD"));
});

test("runSocialSync executes clean dry-run and respects deduplication cooldown", async () => {
  const mockKvStore = new Map();
  const mockKv = {
    async get(key) {
      return mockKvStore.get(key) || null;
    },
    async put(key, val) {
      mockKvStore.set(key, JSON.parse(val));
    }
  };

  const mockEnv = {
    SOCIAL_STATE_KV: mockKv,
    SITE_ORIGIN: "https://pollingdata.uk"
  };

  // Run 1 in dryRun
  const result1 = await runSocialSync(mockEnv, { dryRun: true });
  assert.equal(result1.dryRun, true);
  assert.equal(result1.success, true);
  assert.equal(result1.pollProcessed, true);
  assert.ok(result1.seatsScheduled > 0);
  assert.ok(result1.seatsScheduled <= 5);

  // Simulate storing state
  // Find actual winners of scheduled seats from sim.json
  const sim = (await import("../data/output/sim.json", { with: { type: "json" } })).default;
  const winnerMap = Object.fromEntries(sim.map(s => {
    const shares = Object.entries(s.models?.COMBO?.shares || {}).sort((a, b) => b[1] - a[1]);
    return [s.slug, shares[0]?.[0] || s.winner_2024];
  }));

  mockKvStore.set("social:published_state", {
    last_poll_id: result1.pollId,
    published_seats: Object.fromEntries(
      result1.scheduledSeats.map((s) => [s, { winner: winnerMap[s] || "OTH", publishedAt: new Date().toISOString() }])
    )
  });

  // Run 2 in dryRun - poll should now be marked processed (already published)
  const result2 = await runSocialSync(mockEnv, { dryRun: true });
  assert.equal(result2.pollProcessed, false, "Already-published poll should not re-trigger");

  // Scheduled seats should exclude seats that were just scheduled (within 7-day cooldown)
  for (const seat of result1.scheduledSeats) {
    assert.ok(
      !result2.scheduledSeats.includes(seat),
      `Seat ${seat} should be cooled down and not immediately re-scheduled`
    );
  }

  // Run 3 with manual target and specific constituencySlugs
  const result3 = await runSocialSync(mockEnv, {
    dryRun: true,
    target: "constituencies",
    constituencySlugs: ["manchester-central"]
  });
  assert.equal(result3.pollProcessed, false);
  assert.equal(result3.seatsScheduled, 1);
  assert.deepEqual(result3.scheduledSeats, ["manchester-central"]);

  // Run 4 with force on national poll
  const result4 = await runSocialSync(mockEnv, {
    dryRun: true,
    target: "national",
    force: true
  });
  assert.equal(result4.pollProcessed, true, "force=true should re-trigger already published national poll");
  assert.equal(result4.seatsScheduled, 0);
});
