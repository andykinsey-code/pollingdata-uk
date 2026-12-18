import fs from "node:fs";
import path from "node:path";

const SEATS_DIR = "data/output/seats";
const WARDS_FILE = "data/output/local/wards.json";
const BOROUGHS_FILE = "data/output/local/boroughs.json";

const PARTIES = ["LAB", "CON", "REF", "LD", "GRN", "SNP", "PC", "OTH"];

// Load constituency COMBO swing (COMBO.shares - baseline_2024)
const seatSwing = new Map();
for (const f of fs.readdirSync(SEATS_DIR)) {
  if (!f.endsWith(".json")) continue;
  const s = JSON.parse(fs.readFileSync(path.join(SEATS_DIR, f), "utf8"));
  const base = s.baseline_2024 || {};
  const combo = s.models?.COMBO?.shares || {};
  const swing = {};
  for (const p of PARTIES) {
    swing[p] = Number(((combo[p] ?? 0) - (base[p] ?? 0)).toFixed(2));
  }
  seatSwing.set(s.slug, swing);
}

const DAMPEN = 0.9;
const LOCAL_BLEND_WEIGHT = 0.25; // Blend 25% of current sitting councillor party share if available

function normPartyKey(k) {
  const u = String(k || "").trim().toUpperCase();
  if (u.includes("LABOUR") || u === "LAB") return "LAB";
  if (u.includes("CONSERVATIVE") || u === "CON") return "CON";
  if (u.includes("REFORM") || u === "REF") return "REF";
  if (u.includes("LIBERAL DEM") || u === "LD" || u === "LIB DEM") return "LD";
  if (u.includes("GREEN") || u === "GRN") return "GRN";
  if (u.includes("SCOTTISH NATIONAL") || u === "SNP") return "SNP";
  if (u.includes("PLAID") || u === "PC") return "PC";
  return "OTH";
}

function getNextElectionDate(councillors) {
  const dates = (councillors || [])
    .map((c) => c.next_election)
    .filter((d) => d && /^\d{4}-\d{2}-\d{2}$/.test(d) && d >= "2027-01-01")
    .sort();
  if (dates.length) return dates[0];
  return "2027-05-06";
}

function formatElectionLabel(isoDate) {
  const d = new Date(`${isoDate}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return "May 2027";
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
}

function getCurrentCouncillorShares(councillors) {
  if (!councillors || !councillors.length) return null;
  const counts = {};
  for (const c of councillors) {
    const p = normPartyKey(c.party);
    counts[p] = (counts[p] || 0) + 1;
  }
  const total = councillors.length;
  const shares = {};
  for (const p of PARTIES) {
    shares[p] = ((counts[p] || 0) / total) * 100;
  }
  return shares;
}

function projectShares(baseShares, swing, localShares) {
  const raw = {};
  let sum = 0;
  for (const p of PARTIES) {
    const b = Number(baseShares[p] ?? 0);
    const sw = Number(swing[p] ?? 0) * DAMPEN;
    const natProj = Math.max(0, b + sw);
    const val = localShares
      ? natProj * (1 - LOCAL_BLEND_WEIGHT) + (localShares[p] || 0) * LOCAL_BLEND_WEIGHT
      : natProj;
    raw[p] = val;
    sum += val;
  }
  if (sum <= 0) return null;
  const out = {};
  for (const p of PARTIES) {
    const pct = Number(((raw[p] / sum) * 100).toFixed(1));
    if (pct > 0) out[p] = pct;
  }
  return out;
}

const wData = JSON.parse(fs.readFileSync(WARDS_FILE, "utf8"));
const bData = JSON.parse(fs.readFileSync(BOROUGHS_FILE, "utf8"));

const boroughAgg = new Map();
let projectedWards = 0;

for (const w of wData.wards || []) {
  const baseRaw = w.ge_2024_estimate?.shares || null;
  if (!baseRaw || !Object.keys(baseRaw).length) continue;

  const base = {};
  for (const [k, v] of Object.entries(baseRaw)) {
    const nk = normPartyKey(k);
    base[nk] = (base[nk] || 0) + Number(v || 0);
  }

  const swings = (w.constituencies || [])
    .map((c) => seatSwing.get(c.slug))
    .filter(Boolean);
  if (!swings.length) continue;

  const avgSwing = {};
  for (const p of PARTIES) {
    avgSwing[p] = swings.reduce((acc, s) => acc + (s[p] || 0), 0) / swings.length;
  }

  const localShares = getCurrentCouncillorShares(w.councillors);
  const proj = projectShares(base, avgSwing, localShares);
  if (!proj) continue;

  const nextDate = getNextElectionDate(w.councillors);
  w.may5_projection = {
    date: formatElectionLabel(nextDate),
    iso_date: nextDate,
    method: localShares
      ? "National polling swing (COMBO) on 2024 ward MRP baseline, blended 25% with current sitting councillors"
      : "National polling swing (COMBO) applied to 2024 ward MRP baseline",
    shares: proj,
  };
  projectedWards++;

  const details = w.ge_2024_estimate?.details || {};
  const wardVotes = Object.values(details).reduce((acc, d) => acc + Number(d?.votes || 0), 0) || 1000;
  if (!boroughAgg.has(w.borough_slug)) {
    boroughAgg.set(w.borough_slug, { votes: {}, total: 0, nextDates: [] });
  }
  const agg = boroughAgg.get(w.borough_slug);
  agg.nextDates.push(nextDate);
  for (const [p, pct] of Object.entries(proj)) {
    const v = (pct / 100) * wardVotes;
    agg.votes[p] = (agg.votes[p] || 0) + v;
    agg.total += v;
  }
}

let projectedBoroughs = 0;
for (const b of bData.boroughs || []) {
  const agg = boroughAgg.get(b.borough_slug);
  if (!agg || agg.total <= 0) continue;
  const shares = {};
  for (const [p, v] of Object.entries(agg.votes)) {
    const pct = Number(((v / agg.total) * 100).toFixed(1));
    if (pct > 0) shares[p] = pct;
  }
  const earliest = agg.nextDates.sort()[0] || "2027-05-06";
  b.may5_projection = {
    date: formatElectionLabel(earliest),
    iso_date: earliest,
    method: "Vote-weighted average of ward projections from national polling + current councillors",
    shares,
  };
  projectedBoroughs++;
}

fs.writeFileSync(WARDS_FILE, JSON.stringify(wData));
fs.writeFileSync(BOROUGHS_FILE, JSON.stringify(bData));
console.log(`Projected ${projectedWards} wards and ${projectedBoroughs} boroughs (next local election cycle: 2027).`);
