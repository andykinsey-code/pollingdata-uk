import type { SeatProjection } from "@pollingdata/schema";

export const PARTY_SLUGS: Record<string, string> = {
  LAB: "labour",
  CON: "conservative",
  REF: "reform-uk",
  LD: "liberal-democrats",
  GRN: "green",
  SNP: "snp",
  PC: "plaid-cymru",
  OTH: "others",
};

// Typical UK constituency turnout is ~45,000–50,000 votes, so 50 votes ≈ 0.1 pts.
export const BORDERLINE_MARGIN_PTS = 0.1;

export interface ClassifiedSeat {
  seat: SeatProjection;
  winner2024: string;
  projWinner: string;
  partyShare: number;
  leaderShare: number;
  runnerUp: string;
  runnerUpShare: number;
  margin: number;
  status: "borderline" | "hold" | "gain" | "loss";
  bucket: "borderline" | "safe" | "ok" | "unsafe" | "target" | "out-of-reach";
}

export function classifyPartySeats(
  seats: SeatProjection[],
  partyCode: string,
  modelKey: "COMBO" | "UNS" | "RPS" | "DEM" = "COMBO"
) {
  const borderline: ClassifiedSeat[] = [];
  const safe: ClassifiedSeat[] = [];
  const ok: ClassifiedSeat[] = [];
  const unsafe: ClassifiedSeat[] = [];
  const targets: ClassifiedSeat[] = [];
  const gains: ClassifiedSeat[] = [];
  const losses: ClassifiedSeat[] = [];

  for (const seat of seats) {
    const model = seat.models?.[modelKey];
    if (!model) continue;

    const shares = model.shares || {};
    const ranked = Object.entries(shares).sort((a, b) => b[1] - a[1]);
    if (ranked.length < 2) continue;

    const [leaderCode, leaderShare] = ranked[0];
    const [secondCode, secondShare] = ranked[1];
    const partyShare = shares[partyCode] ?? 0;
    const isProjWinner = model.winner === partyCode;
    const isRunnerUp = secondCode === partyCode;
    const wasWinner2024 = seat.winner_2024 === partyCode;

    const margin = isProjWinner
      ? Number((leaderShare - secondShare).toFixed(1))
      : Number((partyShare - leaderShare).toFixed(1));

    const isBorderline =
      (isProjWinner || isRunnerUp) && Math.abs(margin) <= BORDERLINE_MARGIN_PTS;

    let status: ClassifiedSeat["status"] = "hold";
    if (isBorderline) {
      status = "borderline";
    } else if (isProjWinner && !wasWinner2024) {
      status = "gain";
    } else if (!isProjWinner && wasWinner2024) {
      status = "loss";
    }

    const row: ClassifiedSeat = {
      seat,
      winner2024: seat.winner_2024,
      projWinner: model.winner,
      partyShare,
      leaderShare,
      runnerUp: isProjWinner ? secondCode : leaderCode,
      runnerUpShare: isProjWinner ? secondShare : leaderShare,
      margin,
      status,
      bucket: "out-of-reach",
    };

    if (isBorderline) {
      row.bucket = "borderline";
      borderline.push(row);
    } else if (isProjWinner) {
      if (status === "gain") gains.push(row);
      if (margin >= 10) {
        row.bucket = "safe";
        safe.push(row);
      } else if (margin >= 5) {
        row.bucket = "ok";
        ok.push(row);
      } else {
        row.bucket = "unsafe";
        unsafe.push(row);
      }
    } else {
      if (status === "loss") losses.push(row);
      if (Math.abs(margin) <= 10) {
        row.bucket = "target";
        targets.push(row);
      }
    }
  }

  borderline.sort((a, b) => Math.abs(a.margin) - Math.abs(b.margin));
  safe.sort((a, b) => b.margin - a.margin);
  ok.sort((a, b) => a.margin - b.margin);
  unsafe.sort((a, b) => a.margin - b.margin);
  targets.sort((a, b) => b.margin - a.margin);
  gains.sort((a, b) => b.margin - a.margin);
  losses.sort((a, b) => b.margin - a.margin);

  const baselineCount = seats.filter((s) => s.winner_2024 === partyCode).length;
  const projectedCount = safe.length + ok.length + unsafe.length;

  return {
    partyCode,
    baselineCount,
    projectedCount,
    netChange: projectedCount - baselineCount,
    borderline,
    safe,
    ok,
    unsafe,
    targets,
    gains,
    losses,
  };
}
