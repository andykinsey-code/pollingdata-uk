/**
 * Pure statistical blending module for constituency doorknocking (canvass) data.
 * Implements a Bayesian Dirichlet-Multinomial conjugate update blending
 * prior model predictions with local canvassing tallies.
 */

export const CANVASS_PARTIES = ["LAB", "CON", "REF", "LD", "GRN", "SNP", "PC", "OTH"] as const;
export type CanvassParty = (typeof CANVASS_PARTIES)[number];

export type BiasMode = "representative" | "target_area" | "random_sample";

export interface BiasConfig {
  priorStrength: number;
  canvassWeight: number;
  label: string;
  description: string;
}

export const BIAS_MODES: Record<BiasMode, BiasConfig> = {
  representative: {
    priorStrength: 500,
    canvassWeight: 0.6,
    label: "Representative mix (default)",
    description: "priorStrength = 500, canvassWeight = 0.6"
  },
  target_area: {
    priorStrength: 800,
    canvassWeight: 0.45,
    label: "Mostly strong/target area",
    description: "priorStrength = 800, canvassWeight = 0.45"
  },
  random_sample: {
    priorStrength: 350,
    canvassWeight: 0.75,
    label: "Full-seat / large random canvass",
    description: "priorStrength = 350, canvassWeight = 0.75"
  }
};

export interface CanvassSettings {
  turnoutPct: number;
  priorStrength: number;
  canvassWeight: number;
  biasMode: BiasMode;
}

export type CanvassTotals = Record<CanvassParty, number> & { UNDECIDED: number };

export interface CanvassStorageRecord {
  version: 1;
  updatedAt: string;
  settings: CanvassSettings;
  totals: CanvassTotals;
  wards: Record<string, unknown>;
}

export interface CanvassBlendInput {
  modelPct: Record<string, number>;
  totals: CanvassTotals;
  settings: CanvassSettings;
  electorate: number;
  winner2024?: string;
}

export interface BlendedModelOutput {
  decidedCount: number;
  undecidedCount: number;
  totalTallies: number;
  effectiveCanvass: number;
  priorStrength: number;
  canvassWeight: number;
  totalDenominator: number;
  canvassInfluencePct: number;
  rawCanvassPct: Record<CanvassParty, number | null>;
  blendedPct: Record<CanvassParty, number>;
  deltaPct: Record<CanvassParty, number>;
  projectedTotalVotes: number;
  projectedVotes: Record<CanvassParty, number>;
  projectedWinner: CanvassParty;
  projectedRunnerUp: CanvassParty;
  projectedMajorityVotes: number;
  projectedLeadPct: number;
  isProjectedGain: boolean;
  baselineWinner: string;
}

export const DEFAULT_CANVASS_TOTALS: CanvassTotals = {
  LAB: 0,
  CON: 0,
  REF: 0,
  LD: 0,
  GRN: 0,
  SNP: 0,
  PC: 0,
  OTH: 0,
  UNDECIDED: 0
};

export function getDefaultCanvassSettings(turnoutPct = 60.0): CanvassSettings {
  return {
    turnoutPct: Number(turnoutPct.toFixed(1)),
    priorStrength: BIAS_MODES.representative.priorStrength,
    canvassWeight: BIAS_MODES.representative.canvassWeight,
    biasMode: "representative"
  };
}

export function createEmptyCanvassRecord(turnoutPct = 60.0): CanvassStorageRecord {
  return {
    version: 1,
    updatedAt: new Date().toISOString(),
    settings: getDefaultCanvassSettings(turnoutPct),
    totals: { ...DEFAULT_CANVASS_TOTALS },
    wards: {}
  };
}

export function getCanvassStorageKey(seatSlug: string): string {
  const clean = String(seatSlug || "").trim().toLowerCase();
  return `pollingdata:canvass:v1:${clean}`;
}

export function loadCanvassRecord(seatSlug: string, fallbackTurnoutPct = 60.0): CanvassStorageRecord {
  const fallback = createEmptyCanvassRecord(fallbackTurnoutPct);
  if (typeof window === "undefined" || !window.localStorage) {
    return fallback;
  }
  try {
    const raw = window.localStorage.getItem(getCanvassStorageKey(seatSlug));
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return fallback;

    // Validate settings
    const biasMode: BiasMode =
      parsed.settings?.biasMode && parsed.settings.biasMode in BIAS_MODES
        ? (parsed.settings.biasMode as BiasMode)
        : "representative";

    const turnoutPct =
      typeof parsed.settings?.turnoutPct === "number" && !isNaN(parsed.settings.turnoutPct)
        ? Math.max(0, Math.min(100, parsed.settings.turnoutPct))
        : fallbackTurnoutPct;

    const priorStrength =
      typeof parsed.settings?.priorStrength === "number" && parsed.settings.priorStrength > 0
        ? parsed.settings.priorStrength
        : BIAS_MODES[biasMode].priorStrength;

    const canvassWeight =
      typeof parsed.settings?.canvassWeight === "number" && parsed.settings.canvassWeight > 0
        ? parsed.settings.canvassWeight
        : BIAS_MODES[biasMode].canvassWeight;

    // Validate totals
    const totals: CanvassTotals = { ...DEFAULT_CANVASS_TOTALS };
    if (parsed.totals && typeof parsed.totals === "object") {
      CANVASS_PARTIES.forEach((p) => {
        const val = Number(parsed.totals[p]);
        totals[p] = Number.isFinite(val) && val >= 0 ? Math.round(val) : 0;
      });
      const und = Number(parsed.totals.UNDECIDED);
      totals.UNDECIDED = Number.isFinite(und) && und >= 0 ? Math.round(und) : 0;
    }

    return {
      version: 1,
      updatedAt: parsed.updatedAt || new Date().toISOString(),
      settings: {
        turnoutPct,
        priorStrength,
        canvassWeight,
        biasMode
      },
      totals,
      wards: parsed.wards && typeof parsed.wards === "object" ? parsed.wards : {}
    };
  } catch (err) {
    console.warn("Could not read canvass data from localStorage:", err);
    return fallback;
  }
}

export function saveCanvassRecord(seatSlug: string, record: CanvassStorageRecord): boolean {
  if (typeof window === "undefined" || !window.localStorage) return false;
  try {
    const toSave: CanvassStorageRecord = {
      version: 1,
      updatedAt: new Date().toISOString(),
      settings: record.settings,
      totals: record.totals,
      wards: record.wards || {}
    };
    window.localStorage.setItem(getCanvassStorageKey(seatSlug), JSON.stringify(toSave));
    return true;
  } catch (err) {
    console.warn("Could not save canvass data to localStorage:", err);
    return false;
  }
}

export function clearCanvassRecord(seatSlug: string): boolean {
  if (typeof window === "undefined" || !window.localStorage) return false;
  try {
    window.localStorage.removeItem(getCanvassStorageKey(seatSlug));
    return true;
  } catch (err) {
    console.warn("Could not clear canvass data from localStorage:", err);
    return false;
  }
}

/**
 * Pure statistical calculation for Bayesian Dirichlet-Multinomial conjugate blending.
 */
export function calculateCanvassBlend(input: CanvassBlendInput): BlendedModelOutput {
  const { modelPct, totals, settings, winner2024 = "LAB" } = input;
  const electorate = Math.max(1000, Number.isFinite(input.electorate) ? input.electorate : 72000);
  const turnoutPct = Math.max(0, Math.min(100, Number.isFinite(settings.turnoutPct) ? settings.turnoutPct : 60.0));
  const priorStrength = Math.max(1, Number.isFinite(settings.priorStrength) ? settings.priorStrength : 500);
  const canvassWeight = Math.max(0.01, Number.isFinite(settings.canvassWeight) ? settings.canvassWeight : 0.6);

  // Sum decided counts (excluding UNDECIDED)
  let decidedCount = 0;
  CANVASS_PARTIES.forEach((p) => {
    const cnt = Math.max(0, Math.round(totals[p] || 0));
    decidedCount += cnt;
  });

  const undecidedCount = Math.max(0, Math.round(totals.UNDECIDED || 0));
  const totalTallies = decidedCount + undecidedCount;

  const rawCanvassPct = {} as Record<CanvassParty, number | null>;
  const blendedPct = {} as Record<CanvassParty, number>;
  const deltaPct = {} as Record<CanvassParty, number>;

  // Zero-count edge case: exact baseline model reproduction
  if (decidedCount === 0) {
    CANVASS_PARTIES.forEach((p) => {
      rawCanvassPct[p] = null;
      blendedPct[p] = Number((modelPct[p] || 0).toFixed(1));
      deltaPct[p] = 0.0;
    });

    const projectedTotalVotes = Math.round(electorate * (turnoutPct / 100));
    const projectedVotes = {} as Record<CanvassParty, number>;
    CANVASS_PARTIES.forEach((p) => {
      projectedVotes[p] = Math.round(((blendedPct[p] || 0) / 100) * projectedTotalVotes);
    });

    const sorted = [...CANVASS_PARTIES].sort((a, b) => (blendedPct[b] || 0) - (blendedPct[a] || 0));
    const projectedWinner = sorted[0] || "LAB";
    const projectedRunnerUp = sorted[1] || "CON";
    const projectedMajorityVotes = Math.max(0, (projectedVotes[projectedWinner] || 0) - (projectedVotes[projectedRunnerUp] || 0));
    const projectedLeadPct = Number(Math.max(0, (blendedPct[projectedWinner] || 0) - (blendedPct[projectedRunnerUp] || 0)).toFixed(1));

    return {
      decidedCount: 0,
      undecidedCount,
      totalTallies,
      effectiveCanvass: 0,
      priorStrength,
      canvassWeight,
      totalDenominator: priorStrength,
      canvassInfluencePct: 0.0,
      rawCanvassPct,
      blendedPct,
      deltaPct,
      projectedTotalVotes,
      projectedVotes,
      projectedWinner,
      projectedRunnerUp,
      projectedMajorityVotes,
      projectedLeadPct,
      isProjectedGain: projectedWinner !== winner2024,
      baselineWinner: winner2024
    };
  }

  // Posterior update with evidence
  const effectiveCanvass = decidedCount * canvassWeight;
  const totalDenominator = priorStrength + effectiveCanvass;
  const canvassInfluencePct = Number(((effectiveCanvass / totalDenominator) * 100).toFixed(1));

  CANVASS_PARTIES.forEach((p) => {
    const partyCount = Math.max(0, Math.round(totals[p] || 0));
    const basePct = Number(modelPct[p] || 0);

    // Raw canvass share
    rawCanvassPct[p] = Number(((partyCount / decidedCount) * 100).toFixed(1));

    // Bayesian blend: ((priorCount + evidence) / totalDenominator) * 100
    const priorCount = (basePct / 100) * priorStrength;
    const evidence = partyCount * canvassWeight;
    const blended = ((priorCount + evidence) / totalDenominator) * 100;

    blendedPct[p] = Number(blended.toFixed(1));
    deltaPct[p] = Number((blendedPct[p] - basePct).toFixed(1));
  });

  // Calculate projected raw vote counts using editable turnout
  const projectedTotalVotes = Math.round(electorate * (turnoutPct / 100));
  const projectedVotes = {} as Record<CanvassParty, number>;
  CANVASS_PARTIES.forEach((p) => {
    projectedVotes[p] = Math.round(((blendedPct[p] || 0) / 100) * projectedTotalVotes);
  });

  const sorted = [...CANVASS_PARTIES].sort((a, b) => (blendedPct[b] || 0) - (blendedPct[a] || 0));
  const projectedWinner = sorted[0] || "LAB";
  const projectedRunnerUp = sorted[1] || "CON";
  const projectedMajorityVotes = Math.max(0, (projectedVotes[projectedWinner] || 0) - (projectedVotes[projectedRunnerUp] || 0));
  const projectedLeadPct = Number(Math.max(0, (blendedPct[projectedWinner] || 0) - (blendedPct[projectedRunnerUp] || 0)).toFixed(1));

  return {
    decidedCount,
    undecidedCount,
    totalTallies,
    effectiveCanvass: Number(effectiveCanvass.toFixed(1)),
    priorStrength,
    canvassWeight,
    totalDenominator: Number(totalDenominator.toFixed(1)),
    canvassInfluencePct,
    rawCanvassPct,
    blendedPct,
    deltaPct,
    projectedTotalVotes,
    projectedVotes,
    projectedWinner,
    projectedRunnerUp,
    projectedMajorityVotes,
    projectedLeadPct,
    isProjectedGain: projectedWinner !== winner2024,
    baselineWinner: winner2024
  };
}
