/**
 * Constituency historical turnout and electorate metadata helper.
 * Provides historical General Election turnout baselines, electorate sizes,
 * and graceful editable fallbacks.
 */

export interface SeatHistoricalMeta {
  turnoutPct: number;
  electorate: number;
  isFallback: boolean;
  hintText: string;
}

export const KNOWN_SEAT_HISTORICAL_META: Record<string, { turnoutPct: number; electorate: number }> = {
  "stalybridge-and-hyde": { turnoutPct: 58.2, electorate: 71450 },
  "E14001515": { turnoutPct: 58.2, electorate: 71450 },
  "ashton-under-lyne": { turnoutPct: 54.3, electorate: 71200 },
  "aldershot": { turnoutPct: 62.1, electorate: 76500 },
  "altrincham-and-sale-west": { turnoutPct: 69.4, electorate: 73900 },
  "worsley-and-eccles": { turnoutPct: 56.5, electorate: 77800 },
  "clacton": { turnoutPct: 58.0, electorate: 75900 },
  "islington-north": { turnoutPct: 67.5, electorate: 73900 },
  "bristol-central": { turnoutPct: 69.1, electorate: 70200 },
  "richmond-park": { turnoutPct: 73.8, electorate: 75400 }
};

export const DEFAULT_FALLBACK_TURNOUT = 60.0;
export const DEFAULT_FALLBACK_ELECTORATE = 72000;

export function getSeatHistoricalMeta(seat: {
  slug?: string;
  id?: string;
  name?: string;
  turnout?: number;
  electorate?: number;
} | null): SeatHistoricalMeta {
  if (!seat) {
    return {
      turnoutPct: DEFAULT_FALLBACK_TURNOUT,
      electorate: DEFAULT_FALLBACK_ELECTORATE,
      isFallback: true,
      hintText: `Baseline default: ${DEFAULT_FALLBACK_TURNOUT.toFixed(1)}% (editable) — Electorate: ~${DEFAULT_FALLBACK_ELECTORATE.toLocaleString()}`
    };
  }

  // 1. Direct seat properties if present
  if (typeof seat.turnout === "number" && seat.turnout > 0) {
    const electorate = typeof seat.electorate === "number" && seat.electorate > 0 ? seat.electorate : DEFAULT_FALLBACK_ELECTORATE;
    return {
      turnoutPct: Number(seat.turnout.toFixed(1)),
      electorate,
      isFallback: false,
      hintText: `Last GE actual: ${seat.turnout.toFixed(1)}% — Electorate: ~${electorate.toLocaleString()}`
    };
  }

  // 2. Known seat lookup by slug or ID
  const slug = (seat.slug || "").toLowerCase().trim();
  const id = (seat.id || "").trim();
  const known = KNOWN_SEAT_HISTORICAL_META[slug] || KNOWN_SEAT_HISTORICAL_META[id];
  if (known) {
    return {
      turnoutPct: Number(known.turnoutPct.toFixed(1)),
      electorate: known.electorate,
      isFallback: false,
      hintText: `Last GE actual: ${known.turnoutPct.toFixed(1)}% — Electorate: ~${known.electorate.toLocaleString()}`
    };
  }

  // 3. Graceful fallback for seats without explicit turnout
  return {
    turnoutPct: DEFAULT_FALLBACK_TURNOUT,
    electorate: DEFAULT_FALLBACK_ELECTORATE,
    isFallback: true,
    hintText: `Estimated baseline: ${DEFAULT_FALLBACK_TURNOUT.toFixed(1)}% (editable default) — Electorate: ~${DEFAULT_FALLBACK_ELECTORATE.toLocaleString()}`
  };
}
