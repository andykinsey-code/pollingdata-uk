import { PARTIES, NAT_2024 } from "./parties.js";

export function seatMatchesRegion(seat, regVal) {
  if (regVal === "England") {
    return !["Scotland", "Wales", "Northern Ireland"].includes(seat.region);
  }
  return seat.region === regVal;
}

export function simulateSeatShares(seat, targetShares, isRightPact) {
  const out = {};
  for (const p of PARTIES) {
    const base = seat.baseline_2024?.[p] || 0;
    const natBase = NAT_2024[p] || 1;
    const natTarget = targetShares[p] ?? 0;
    const uns = Math.max(0, base + (natTarget - natBase));
    const rps = natTarget >= natBase && natBase > 0
      ? base * (natTarget / natBase)
      : base * (1 - ((natBase - natTarget) / Math.max(natBase, 1)));
    out[p] = (uns + rps) / 2;
  }
  if (isRightPact) {
    out.REF = (out.REF || 0) + (out.CON || 0);
    out.CON = 0;
  }
  const sum = PARTIES.reduce((a, p) => a + out[p], 0) || 1;
  for (const p of PARTIES) {
    out[p] = Number(((out[p] / sum) * 100).toFixed(1));
  }
  return out;
}
