import { getScheduledPosts, uploadPngToBuffer, createBufferPost } from "./buffer.ts";
import { renderCardPng } from "./renderCard.ts";

export interface PublishedSeatRecord {
  winner: string;
  publishedAt: string;
}

export interface SocialState {
  last_poll_id?: string;
  published_seats: Record<string, PublishedSeatRecord>;
}

export interface SocialSyncOptions {
  dryRun?: boolean;
}

export interface SocialSyncResult {
  success: boolean;
  pollProcessed: boolean;
  pollId?: string;
  seatsScheduled: number;
  scheduledSeats: string[];
  slotsRemaining: number;
  errors: string[];
  dryRun: boolean;
}

export interface SocialEnv {
  SOCIAL_STATE_KV?: {
    get: (key: string, type?: string) => Promise<any>;
    put: (key: string, value: string) => Promise<any>;
  };
  BUFFER_API_KEY?: string;
  BUFFER_ORG_ID?: string;
  BUFFER_X_CHANNEL_ID?: string;
  BUFFER_FB_CHANNEL_ID?: string;
  BROWSER?: any;
  SITE_ORIGIN?: string;
  CARD_RENDER_SECRET?: string;
  ASSETS?: {
    fetch: (request: Request) => Promise<Response>;
  };
}

const PARTY_NAMES: Record<string, string> = {
  LAB: "Labour",
  CON: "Conservatives",
  REF: "Reform UK",
  LD: "Lib Dems",
  GRN: "Greens",
  SNP: "SNP",
  PC: "Plaid Cymru",
  OTH: "Others"
};

const PARTY_EMOJIS: Record<string, string> = {
  LAB: "🔴",
  CON: "🔵",
  REF: "🩵",
  LD: "🟠",
  GRN: "🟢",
  SNP: "🟡",
  PC: "🟢",
  OTH: "⚪"
};

export function slugify(text: string): string {
  return String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * Validates and safely truncates text to fit within X (Twitter) character limit,
 * ensuring link is preserved at the end.
 */
export function truncateForX(text: string, maxLen: number = 280): string {
  if (text.length <= maxLen) return text;

  const urlMatch = text.match(/https?:\/\/[^\s]+/);
  if (!urlMatch) return text.slice(0, maxLen - 1) + "…";

  const url = urlMatch[0];
  const urlIndex = text.indexOf(url);
  const beforeUrl = text.slice(0, urlIndex);
  const afterUrl = text.slice(urlIndex + url.length);

  const budget = maxLen - url.length - afterUrl.length - 2;
  const truncatedBefore = beforeUrl.slice(0, Math.max(0, budget)).trimEnd() + "…\n";
  return truncatedBefore + url + afterUrl;
}

/**
 * Converts Europe/London local date/time parts to a UTC Date object,
 * correctly accounting for daylight saving time (GMT vs BST).
 */
export function londonTimeToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number
): Date {
  const tentativeUtc = new Date(Date.UTC(year, month - 1, day, hour, minute, 0));
  const formatter = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London",
    timeZoneName: "shortOffset"
  });
  const parts = formatter.formatToParts(tentativeUtc);
  const tzPart = parts.find((p) => p.type === "timeZoneName")?.value || "GMT";
  let offsetHours = 0;
  const match = tzPart.match(/GMT([+-]\d+)/);
  if (match) {
    offsetHours = parseInt(match[1], 10);
  }
  return new Date(tentativeUtc.getTime() - offsetHours * 60 * 60 * 1000);
}

/**
 * Extracts year, month, day, hour, minute of a Date in Europe/London timezone.
 */
export function getLondonParts(date: Date): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
} {
  const formatter = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    hour12: false
  });
  const parts = formatter.formatToParts(date);
  const get = (type: string) => parseInt(parts.find((p) => p.type === type)?.value || "0", 10);
  return {
    year: get("year"),
    month: get("month"),
    day: get("day"),
    hour: get("hour"),
    minute: get("minute")
  };
}

/**
 * Calculates upcoming waking-hours slots (08:30, 11:30, 14:30, 17:30, 20:00 Europe/London)
 * avoiding collisions with existing scheduled posts.
 */
export function getNextWakingSlots(
  count: number,
  existingDueAtDates: Date[] = [],
  fromDate: Date = new Date()
): Date[] {
  const slotDefinitions: Array<[number, number]> = [
    [8, 30],
    [11, 30],
    [14, 30],
    [17, 30],
    [20, 0]
  ];
  const occupied = [...existingDueAtDates];
  const result: Date[] = [];
  const minLeadMs = 15 * 60 * 1000; // at least 15 mins into the future
  const separationMs = 30 * 60 * 1000; // 30 min separation

  for (let dayOffset = 0; dayOffset < 10 && result.length < count; dayOffset++) {
    const refDate = new Date(fromDate.getTime() + dayOffset * 24 * 60 * 60 * 1000);
    const { year, month, day } = getLondonParts(refDate);

    for (const [h, m] of slotDefinitions) {
      if (result.length >= count) break;
      const slotUtc = londonTimeToUtc(year, month, day, h, m);
      if (slotUtc.getTime() <= fromDate.getTime() + minLeadMs) continue;

      const hasCollision = occupied.some(
        (d) => Math.abs(d.getTime() - slotUtc.getTime()) < separationMs
      );
      if (hasCollision) continue;

      result.push(slotUtc);
      occupied.push(slotUtc);
    }
  }

  return result;
}

/**
 * Formats X and Facebook post content for a national poll.
 */
export function formatNationalPollPost(
  poll: any,
  origin: string = "https://pollingdata.uk"
): { xText: string; fbText: string } {
  const pollster = poll.pollster || "Opinion Poll";
  const rawDate = poll.raw_date || "";
  const lab = Number(poll.LAB ?? 0).toFixed(0);
  const con = Number(poll.CON ?? 0).toFixed(0);
  const ref = Number(poll.REF ?? 0).toFixed(0);
  const ld = Number(poll.LD ?? 0).toFixed(0);
  const grn = Number(poll.GRN ?? 0).toFixed(0);

  const shares: Array<{ code: string; val: number }> = [
    { code: "LAB", val: Number(poll.LAB ?? 0) },
    { code: "CON", val: Number(poll.CON ?? 0) },
    { code: "REF", val: Number(poll.REF ?? 0) },
    { code: "LD", val: Number(poll.LD ?? 0) },
    { code: "GRN", val: Number(poll.GRN ?? 0) }
  ].sort((a, b) => b.val - a.val);

  const top1 = shares[0];
  const top2 = shares[1];
  const leadVal = Number((top1.val - top2.val).toFixed(0));
  const leadName = PARTY_NAMES[top1.code] || top1.code;
  const leadText = leadVal > 0 ? `${leadName} lead +${leadVal}%` : "Level tie";

  const xRaw =
    `New UK General Election Poll — ${pollster} (${rawDate}):\n\n` +
    `🔴 LAB: ${lab}%\n` +
    `🔵 CON: ${con}%\n` +
    `🩵 REF: ${ref}%\n` +
    `🟠 LD: ${ld}%\n` +
    `🟢 GRN: ${grn}%\n\n` +
    `${leadText}.\n\n` +
    `Explore all 650 seat projections:\n` +
    `${origin}`;

  const xText = truncateForX(xRaw, 280);

  const fbText =
    `New UK General Election Poll — ${pollster} (${rawDate})\n\n` +
    `Headline party shares:\n` +
    `• Labour: ${lab}%\n` +
    `• Conservatives: ${con}%\n` +
    `• Reform UK: ${ref}%\n` +
    `• Liberal Democrats: ${ld}%\n` +
    `• Greens: ${grn}%\n\n` +
    `Outcome: ${leadText}.\n\n` +
    `View our full rolling polling average and model consensus across all 650 constituencies:\n` +
    `${origin}`;

  return { xText, fbText };
}

/**
 * Formats X and Facebook post content for a constituency projection.
 */
export function formatConstituencyPost(
  seat: any,
  origin: string = "https://pollingdata.uk"
): { xText: string; fbText: string } {
  const name = seat.name || "Constituency";
  const slug = seat.slug || "";
  const comboShares = seat.models?.COMBO?.shares || {};
  const baselineShares = seat.baseline_2024 || {};

  const sortedShares = Object.entries(comboShares)
    .map(([code, val]) => ({ code, val: Number(val ?? 0) }))
    .sort((a, b) => b.val - a.val);

  const projWinnerCode = sortedShares[0]?.code || "OTH";
  const runnerUpCode = sortedShares[1]?.code || "OTH";
  const prevWinnerCode = seat.winner_2024 || "OTH";

  const projWinnerName = PARTY_NAMES[projWinnerCode] || projWinnerCode;
  const prevWinnerName = PARTY_NAMES[prevWinnerCode] || prevWinnerCode;
  const emoji = PARTY_EMOJIS[projWinnerCode] || "⚪";

  const isGain = projWinnerCode !== prevWinnerCode;
  const outcomeText = isGain ? `GAIN FROM ${prevWinnerName}` : "HOLD";

  let swingSummary = "";
  if (isGain && prevWinnerCode in comboShares && projWinnerCode in comboShares) {
    const chgProj = (comboShares[projWinnerCode] ?? 0) - (baselineShares[projWinnerCode] ?? 0);
    const chgPrev = (comboShares[prevWinnerCode] ?? 0) - (baselineShares[prevWinnerCode] ?? 0);
    const rawSwing = Math.abs(Number(((chgProj - chgPrev) / 2).toFixed(1)));
    swingSummary = `${rawSwing}% swing: ${prevWinnerName} → ${projWinnerName}`;
  } else {
    const margin = Number(((sortedShares[0]?.val ?? 0) - (sortedShares[1]?.val ?? 0)).toFixed(1));
    swingSummary = `${projWinnerName} +${margin}% lead`;
  }

  const url = `${origin}/constituency/${slug}`;

  const xRaw =
    `Westminster Forecast: ${name}\n\n` +
    `${emoji} Projected: ${projWinnerName} ${outcomeText}\n` +
    `📊 Swing: ${swingSummary}\n\n` +
    `Full seat breakdown & demographic shift:\n` +
    `${url}`;

  const xText = truncateForX(xRaw, 280);

  const fbText =
    `Westminster Forecast: ${name} (${seat.region || "UK"})\n\n` +
    `Projected Outcome: ${projWinnerName} ${outcomeText}\n` +
    `Swing Analysis: ${swingSummary}\n\n` +
    `Explore the full 2024 baseline comparison, demographic crosstabs, and historical voting record:\n` +
    `${url}`;

  return { xText, fbText };
}

/**
 * Loads JSON data from ASSETS fetch or filesystem.
 */
async function loadJsonData(env: SocialEnv, origin: string, assetPath: string): Promise<any> {
  if (env.ASSETS && typeof env.ASSETS.fetch === "function") {
    try {
      const res = await env.ASSETS.fetch(new Request(`${origin}${assetPath}`));
      if (res.ok) return await res.json();
    } catch {
      // ignore
    }
  }

  // Fallback if running in Node / tests
  try {
    const fs = await import("node:fs");
    const pathMod = await import("node:path");
    const full = pathMod.resolve(process.cwd(), assetPath.replace(/^\//, ""));
    if (fs.existsSync(full)) {
      return JSON.parse(fs.readFileSync(full, "utf-8"));
    }
  } catch {
    // ignore
  }
  return null;
}

/**
 * Main social sync engine: executes national poll checks and scheduled constituency swings.
 */
export async function runSocialSync(
  env: SocialEnv,
  options: SocialSyncOptions = {}
): Promise<SocialSyncResult> {
  const dryRun = Boolean(options.dryRun);
  const errors: string[] = [];
  const scheduledSeats: string[] = [];
  let pollProcessed = false;
  let activePollId: string | undefined;

  const origin = (env.SITE_ORIGIN || "https://pollingdata.uk").replace(/\/+$/, "");
  const hasBufferKeys = Boolean(
    env.BUFFER_API_KEY &&
      env.BUFFER_ORG_ID &&
      env.BUFFER_X_CHANNEL_ID &&
      env.BUFFER_FB_CHANNEL_ID
  );

  if (!hasBufferKeys && !dryRun) {
    errors.push("Missing Buffer credentials or channel IDs in environment.");
    return {
      success: false,
      pollProcessed: false,
      seatsScheduled: 0,
      scheduledSeats: [],
      slotsRemaining: 0,
      errors,
      dryRun
    };
  }

  // 1. Load deduplication state
  let state: SocialState = { last_poll_id: "", published_seats: {} };
  if (env.SOCIAL_STATE_KV) {
    try {
      const stored = await env.SOCIAL_STATE_KV.get("social:published_state", "json");
      if (stored && typeof stored === "object") {
        state = {
          last_poll_id: stored.last_poll_id || "",
          published_seats: stored.published_seats || {}
        };
      }
    } catch (err) {
      errors.push(`KV state read error: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // 2. National Poll Check
  const nationalData = await loadJsonData(env, origin, "/data/output/national.json");
  if (nationalData && (nationalData.latest_poll || nationalData.recent_polls?.[0])) {
    const latestPoll = nationalData.latest_poll || nationalData.recent_polls[0];
    const pollId = `${slugify(latestPoll.pollster)}-${slugify(latestPoll.raw_date)}`;
    activePollId = pollId;

    if (pollId && pollId !== state.last_poll_id) {
      try {
        const { xText, fbText } = formatNationalPollPost(latestPoll, origin);

        if (!dryRun) {
          // Render PNG card
          const cardBytes = await renderCardPng(env, { path: `poll/${pollId}`, origin });
          const assetId = await uploadPngToBuffer(
            cardBytes,
            env.BUFFER_API_KEY!,
            env.BUFFER_ORG_ID!
          );

          // Post immediately to X
          await createBufferPost(env.BUFFER_API_KEY!, {
            channelId: env.BUFFER_X_CHANNEL_ID!,
            text: xText,
            mode: "shareNow",
            assets: [{ id: assetId }]
          });

          // Post immediately to Facebook
          await createBufferPost(env.BUFFER_API_KEY!, {
            channelId: env.BUFFER_FB_CHANNEL_ID!,
            text: fbText,
            mode: "shareNow",
            assets: [{ id: assetId }],
            metadata: { facebook: { type: "post" } }
          });

          state.last_poll_id = pollId;
        }

        pollProcessed = true;
      } catch (err) {
        errors.push(`National poll publish failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }

  // 3. Constituency Swings Check & Scheduling
  let slotsRemaining = 8;
  const simData = await loadJsonData(env, origin, "/data/output/sim.json");

  if (Array.isArray(simData) && simData.length > 0) {
    let existingDueAtDates: Date[] = [];

    if (!dryRun && env.BUFFER_API_KEY) {
      try {
        const [postsX, postsFB] = await Promise.all([
          getScheduledPosts(env.BUFFER_API_KEY, env.BUFFER_X_CHANNEL_ID!),
          getScheduledPosts(env.BUFFER_API_KEY, env.BUFFER_FB_CHANNEL_ID!)
        ]);
        const maxCurrent = Math.max(postsX.length, postsFB.length);
        slotsRemaining = Math.max(0, 8 - maxCurrent);

        existingDueAtDates = [...postsX, ...postsFB]
          .map((p) => new Date(p.dueAt))
          .filter((d) => !isNaN(d.getTime()));
      } catch (err) {
        errors.push(`Failed to fetch Buffer queue: ${err instanceof Error ? err.message : String(err)}`);
        slotsRemaining = 0;
      }
    } else {
      // In dry-run, assume 8 slots are available
      slotsRemaining = 8;
    }

    if (slotsRemaining > 0) {
      const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;

      // Filter and score candidate seats
      const candidates: Array<{
        seat: any;
        projWinner: string;
        isGain: boolean;
        isMarginal: boolean;
        maxShift: number;
      }> = [];

      for (const seat of simData) {
        const comboShares: Record<string, number> = seat.models?.COMBO?.shares || {};
        const baselineShares: Record<string, number> = seat.baseline_2024 || {};

        let maxShift = 0;
        for (const [code, share] of Object.entries(comboShares)) {
          const shift = Math.abs((Number(share) || 0) - (Number(baselineShares[code]) || 0));
          if (shift > maxShift) maxShift = shift;
        }

        // Shift in any party >= 1.0 pt
        if (maxShift < 1.0) continue;

        const sorted = Object.entries(comboShares)
          .map(([code, val]) => ({ code, val: Number(val || 0) }))
          .sort((a, b) => b.val - a.val);

        const projWinner = sorted[0]?.code || "OTH";
        const margin = (sorted[0]?.val ?? 0) - (sorted[1]?.val ?? 0);
        const isGain = projWinner !== seat.winner_2024;
        const isMarginal = margin < 5.0;

        // 7-day cooldown check
        const hist = state.published_seats[seat.slug];
        if (hist) {
          const lastTime = new Date(hist.publishedAt).getTime();
          const inCooldown = lastTime > sevenDaysAgo;
          const flippedSince = hist.winner !== projWinner;
          if (inCooldown && !flippedSince) {
            continue;
          }
        }

        candidates.push({
          seat,
          projWinner,
          isGain,
          isMarginal,
          maxShift
        });
      }

      // Prioritise: 1. Flips, 2. Marginals, 3. Max shift
      candidates.sort((a, b) => {
        if (a.isGain !== b.isGain) return a.isGain ? -1 : 1;
        if (a.isMarginal !== b.isMarginal) return a.isMarginal ? -1 : 1;
        return b.maxShift - a.maxShift;
      });

      const seatsToSchedule = candidates.slice(0, Math.min(5, slotsRemaining));
      const slots = getNextWakingSlots(seatsToSchedule.length, existingDueAtDates);

      for (let i = 0; i < seatsToSchedule.length; i++) {
        const item = seatsToSchedule[i];
        const slot = slots[i];
        if (!slot) break;

        const seat = item.seat;
        try {
          const { xText, fbText } = formatConstituencyPost(seat, origin);

          if (!dryRun) {
            const cardBytes = await renderCardPng(env, {
              path: `constituency/${seat.slug}`,
              origin
            });
            const assetId = await uploadPngToBuffer(
              cardBytes,
              env.BUFFER_API_KEY!,
              env.BUFFER_ORG_ID!
            );

            // Schedule for X
            await createBufferPost(env.BUFFER_API_KEY!, {
              channelId: env.BUFFER_X_CHANNEL_ID!,
              text: xText,
              mode: "customScheduled",
              dueAt: slot.toISOString(),
              assets: [{ id: assetId }]
            });

            // Schedule for Facebook
            await createBufferPost(env.BUFFER_API_KEY!, {
              channelId: env.BUFFER_FB_CHANNEL_ID!,
              text: fbText,
              mode: "customScheduled",
              dueAt: slot.toISOString(),
              assets: [{ id: assetId }],
              metadata: { facebook: { type: "post" } }
            });

            state.published_seats[seat.slug] = {
              winner: item.projWinner,
              publishedAt: new Date().toISOString()
            };
          }

          scheduledSeats.push(seat.slug);
        } catch (err) {
          errors.push(
            `Failed to schedule seat ${seat.slug}: ${err instanceof Error ? err.message : String(err)}`
          );
        }
      }
    }
  }

  // 4. Persist updated state to KV
  if (!dryRun && env.SOCIAL_STATE_KV) {
    try {
      await env.SOCIAL_STATE_KV.put("social:published_state", JSON.stringify(state));
    } catch (err) {
      errors.push(`KV state write error: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  return {
    success: errors.length === 0,
    pollProcessed,
    pollId: activePollId,
    seatsScheduled: scheduledSeats.length,
    scheduledSeats,
    slotsRemaining: Math.max(0, slotsRemaining - scheduledSeats.length),
    errors,
    dryRun
  };
}
