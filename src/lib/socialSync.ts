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
  target?: "all" | "national" | "constituencies";
  constituencySlugs?: string[];
  force?: boolean;
  immediate?: boolean;
  maxSeats?: number;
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
  BUFFER_APP?: string;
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
 * Calculates scheduled constituency post slots:
 * Starts ~1 hour after the poll, spaced ~30 minutes apart,
 * strictly within UK waking hours (08:30–21:30 Europe/London)
 * and avoiding collisions with existing scheduled posts.
 */
export function getNextWakingSlots(
  count: number,
  existingDueAtDates: Date[] = [],
  fromDate: Date = new Date()
): Date[] {
  const occupied = [...existingDueAtDates];
  const result: Date[] = [];
  const separationMs = 25 * 60 * 1000; // at least 25-30 min separation

  // Initial candidate time: ~60 minutes after fromDate, rounded up to next 5 minutes
  let currentMs = fromDate.getTime() + 60 * 60 * 1000;
  const remainderMs = currentMs % (5 * 60 * 1000);
  if (remainderMs > 0) {
    currentMs += 5 * 60 * 1000 - remainderMs;
  }

  const advanceToMorning = (date: Date): Date => {
    // If night (e.g. 21:30 - 23:59), move to tomorrow at 08:30 London time
    // If early morning (00:00 - 08:30), move to today at 08:30 London time
    const { year, month, day, hour, minute } = getLondonParts(date);
    const totalMinutes = hour * 60 + minute;
    if (totalMinutes > 21 * 60 + 30) {
      // Past 21:30 -> next day 08:30
      const tomorrow = new Date(date.getTime() + 24 * 60 * 60 * 1000);
      const tParts = getLondonParts(tomorrow);
      return londonTimeToUtc(tParts.year, tParts.month, tParts.day, 8, 30);
    } else if (totalMinutes < 8 * 60 + 30) {
      // Before 08:30 -> today 08:30
      return londonTimeToUtc(year, month, day, 8, 30);
    }
    return date;
  };

  let candidateDate = advanceToMorning(new Date(currentMs));

  for (let i = 0; i < count; i++) {
    // Check collision and adjust candidateDate
    let attempts = 0;
    while (attempts < 50) {
      // Ensure candidateDate is inside waking hours
      candidateDate = advanceToMorning(candidateDate);

      const hasCollision = occupied.some(
        (d) => Math.abs(d.getTime() - candidateDate.getTime()) < separationMs
      );

      if (!hasCollision) {
        break;
      }

      // If collision, step forward by 30 mins
      candidateDate = new Date(candidateDate.getTime() + 30 * 60 * 1000);
      attempts++;
    }

    result.push(candidateDate);
    occupied.push(candidateDate);

    // Next slot: 30 minutes later
    candidateDate = new Date(candidateDate.getTime() + 30 * 60 * 1000);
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
 * Extracts party and location hashtags for a constituency post.
 * Examples:
 *   "Heywood and Middleton North" -> ["#Labour", "#Reform", "#Heywood", "#Middleton"]
 *   "Bristol East" -> ["#Labour", "#Greens", "#Bristol"]
 */
export function getConstituencyHashtags(
  seatName: string,
  projWinnerCode: string,
  prevWinnerCode: string,
  isGain: boolean
): string[] {
  const partyMap: Record<string, string[]> = {
    LAB: ["#Labour"],
    CON: ["#Conservatives"],
    REF: ["#Reform"],
    LD: ["#LibDems"],
    GRN: ["#Greens"],
    SNP: ["#SNP"],
    PC: ["#PlaidCymru"]
  };

  const hashtags: string[] = [];

  // 1. Party hashtags (both parties if a gain/flip)
  if (isGain && partyMap[prevWinnerCode]) {
    for (const t of partyMap[prevWinnerCode]) {
      if (!hashtags.includes(t)) hashtags.push(t);
    }
  }
  if (partyMap[projWinnerCode]) {
    for (const t of partyMap[projWinnerCode]) {
      if (!hashtags.includes(t)) hashtags.push(t);
    }
  }

  // 2. Location hashtags
  const stopWords = new Set([
    "and", "with", "upon", "under", "on", "the", "of", "in", "at",
    "north", "south", "east", "west", "central", "mid", "middle",
    "great", "greater", "little", "city", "cities", "county", "borough",
    "district", "vale", "islands", "isle"
  ]);

  const words = seatName
    .replace(/[^\w\s-]/g, "")
    .split(/[\s-]+/)
    .filter(Boolean);

  for (const raw of words) {
    const lower = raw.toLowerCase();
    if (stopWords.has(lower) || raw.length < 3) continue;

    const capitalized = raw.charAt(0).toUpperCase() + raw.slice(1).toLowerCase();
    const tag = `#${capitalized}`;
    if (!hashtags.includes(tag)) {
      hashtags.push(tag);
    }
  }

  return hashtags;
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
  const hashtags = getConstituencyHashtags(name, projWinnerCode, prevWinnerCode, isGain);

  const baseHeaders =
    `Westminster Forecast: ${name}\n\n` +
    `${emoji} Projected: ${projWinnerName} ${outcomeText}\n` +
    `📊 Swing: ${swingSummary}\n\n` +
    `Full seat breakdown & demographic shift:\n` +
    `${url}`;

  // Greedily append hashtags that fit within X 280 character limit
  const fittedHashtags: string[] = [];
  for (const tag of hashtags) {
    const candidateTags = [...fittedHashtags, tag].join(" ");
    const candidateText = `${baseHeaders}\n\n${candidateTags}`;
    if (candidateText.length <= 280) {
      fittedHashtags.push(tag);
    }
  }

  const xRaw = fittedHashtags.length > 0
    ? `${baseHeaders}\n\n${fittedHashtags.join(" ")}`
    : baseHeaders;
  const xText = truncateForX(xRaw, 280);

  const fbHashtags = hashtags.join(" ");
  const fbText =
    `Westminster Forecast: ${name} (${seat.region || "UK"})\n\n` +
    `Projected Outcome: ${projWinnerName} ${outcomeText}\n` +
    `Swing Analysis: ${swingSummary}\n\n` +
    `Explore the full 2024 baseline comparison, demographic crosstabs, and historical voting record:\n` +
    `${url}` +
    (fbHashtags ? `\n\n${fbHashtags}` : "");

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
  const target = options.target || "all";
  const force = Boolean(options.force);
  const immediate = Boolean(options.immediate);
  const constituencySlugs = options.constituencySlugs?.map((s) => s.trim().toLowerCase());

  const errors: string[] = [];
  const scheduledSeats: string[] = [];
  let pollProcessed = false;
  let activePollId: string | undefined;

  const origin = (env.SITE_ORIGIN || "https://pollingdata.uk").replace(/\/+$/, "");
  const bufferApiKey = env.BUFFER_API_KEY || env.BUFFER_APP;
  const hasBufferKeys = Boolean(
    bufferApiKey &&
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
  if (target === "all" || target === "national") {
    const nationalData = await loadJsonData(env, origin, "/data/output/national.json");
    if (nationalData && (nationalData.latest_poll || nationalData.recent_polls?.[0])) {
      const latestPoll = nationalData.latest_poll || nationalData.recent_polls[0];
      const pollId = `${slugify(latestPoll.pollster)}-${slugify(latestPoll.raw_date)}`;
      activePollId = pollId;

      if (pollId && (force || pollId !== state.last_poll_id)) {
        try {
          const { xText, fbText } = formatNationalPollPost(latestPoll, origin);

          if (!dryRun) {
            // Render PNG card
            const cardBytes = await renderCardPng(env, { path: `poll/${pollId}`, origin });
            const assetId = await uploadPngToBuffer(
              cardBytes,
              `poll-${pollId}.png`,
              env.BUFFER_ORG_ID!,
              bufferApiKey!
            );

            // Post immediately to X
            await createBufferPost({
              channelId: env.BUFFER_X_CHANNEL_ID!,
              text: xText,
              mode: "shareNow",
              assetId,
              service: "twitter",
              apiKey: bufferApiKey!
            });

            // Post immediately to Facebook
            await createBufferPost({
              channelId: env.BUFFER_FB_CHANNEL_ID!,
              text: fbText,
              mode: "shareNow",
              assetId,
              service: "facebook",
              apiKey: bufferApiKey!
            });

            state.last_poll_id = pollId;
          }

          pollProcessed = true;
        } catch (err) {
          errors.push(`National poll publish failed: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
    }
  }

  // 3. Constituency Swings Check & Scheduling
  let slotsRemaining = 8;
  if (target === "all" || target === "constituencies") {
    const simData = await loadJsonData(env, origin, "/data/output/sim.json");

    if (Array.isArray(simData) && simData.length > 0) {
      let existingDueAtDates: Date[] = [];

      if (!dryRun && bufferApiKey) {
        try {
          const [resX, resFB] = await Promise.all([
            getScheduledPosts(env.BUFFER_ORG_ID!, env.BUFFER_X_CHANNEL_ID!, bufferApiKey),
            getScheduledPosts(env.BUFFER_ORG_ID!, env.BUFFER_FB_CHANNEL_ID!, bufferApiKey)
          ]);
          const maxCurrent = Math.max(resX.count, resFB.count);
          slotsRemaining = Math.max(0, 8 - maxCurrent);

          existingDueAtDates = [...resX.dueAts, ...resFB.dueAts]
            .map((dueAtStr) => new Date(dueAtStr))
            .filter((d) => !isNaN(d.getTime()));
        } catch (err) {
          errors.push(`Failed to fetch Buffer queue: ${err instanceof Error ? err.message : String(err)}`);
          slotsRemaining = 0;
        }
      } else {
        slotsRemaining = 8;
      }

      if (slotsRemaining > 0 || immediate) {
        const effectiveSlots = immediate ? 8 : slotsRemaining;
        const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
        const isManualSlugs = Array.isArray(constituencySlugs) && constituencySlugs.length > 0;

        // Filter and score candidate seats
        const candidates: Array<{
          seat: any;
          projWinner: string;
          isGain: boolean;
          isMarginal: boolean;
          maxShift: number;
        }> = [];

        for (const seat of simData) {
          if (isManualSlugs) {
            if (!constituencySlugs.includes(seat.slug.toLowerCase())) {
              continue;
            }
          }

          const comboShares: Record<string, number> = seat.models?.COMBO?.shares || {};
          const baselineShares: Record<string, number> = seat.baseline_2024 || {};

          let maxShift = 0;
          for (const [code, share] of Object.entries(comboShares)) {
            const shift = Math.abs((Number(share) || 0) - (Number(baselineShares[code]) || 0));
            if (shift > maxShift) maxShift = shift;
          }

          // If not manual selection, shift in any party must be >= 1.0 pt
          if (!isManualSlugs && maxShift < 1.0) continue;

          const sorted = Object.entries(comboShares)
            .map(([code, val]) => ({ code, val: Number(val || 0) }))
            .sort((a, b) => b.val - a.val);

          const projWinner = sorted[0]?.code || "OTH";
          const margin = (sorted[0]?.val ?? 0) - (sorted[1]?.val ?? 0);
          const isGain = projWinner !== seat.winner_2024;
          const isMarginal = margin < 5.0;

          // 7-day cooldown check (bypassed if force or specific manual slugs)
          if (!force && !isManualSlugs) {
            const hist = state.published_seats[seat.slug];
            if (hist) {
              const lastTime = new Date(hist.publishedAt).getTime();
              const inCooldown = lastTime > sevenDaysAgo;
              const flippedSince = hist.winner !== projWinner;
              if (inCooldown && !flippedSince) {
                continue;
              }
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

        // Ordering: if manual slugs, preserve requested order; otherwise flips -> marginals -> max shift
        if (!isManualSlugs) {
          candidates.sort((a, b) => {
            if (a.isGain !== b.isGain) return a.isGain ? -1 : 1;
            if (a.isMarginal !== b.isMarginal) return a.isMarginal ? -1 : 1;
            return b.maxShift - a.maxShift;
          });
        } else {
          candidates.sort((a, b) => {
            return (
              constituencySlugs.indexOf(a.seat.slug.toLowerCase()) -
              constituencySlugs.indexOf(b.seat.slug.toLowerCase())
            );
          });
        }

        const seatLimit = options.maxSeats || (isManualSlugs ? candidates.length : 5);
        const seatsToSchedule = candidates.slice(0, Math.min(seatLimit, effectiveSlots));
        const slots = getNextWakingSlots(seatsToSchedule.length, existingDueAtDates);

        for (let i = 0; i < seatsToSchedule.length; i++) {
          const item = seatsToSchedule[i];
          const slot = slots[i];
          if (!slot && !immediate) break;

          if (i > 0 && !dryRun) {
            // 3.5s pacing to allow Browser Run sessions to tear down cleanly and avoid 429 burst limits
            await new Promise((r) => setTimeout(r, 3500));
          }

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
                `seat-${seat.slug}.png`,
                env.BUFFER_ORG_ID!,
                bufferApiKey!
              );

              const mode = immediate ? "shareNow" : "customScheduled";

              // Post or schedule for X
              await createBufferPost({
                channelId: env.BUFFER_X_CHANNEL_ID!,
                text: xText,
                mode,
                dueAt: !immediate && slot ? slot.toISOString() : undefined,
                assetId,
                service: "twitter",
                apiKey: bufferApiKey!
              });

              // Post or schedule for Facebook
              await createBufferPost({
                channelId: env.BUFFER_FB_CHANNEL_ID!,
                text: fbText,
                mode,
                dueAt: !immediate && slot ? slot.toISOString() : undefined,
                assetId,
                service: "facebook",
                apiKey: bufferApiKey!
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
