import fs from "node:fs";
import path from "node:path";

const SEATS_DIR = "data/output/seats";
const LOCAL_DIRS = ["data/output/local", "apps/uk/public/data/output/local"];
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

// Dampening factor to estimate ~5 May local election day from current national polling
const MAY5_DAMPEN = 0.9;

function normPartyKey(k) {
  const u = String(k || "").trim().toUpperCase();
  if (u === "LAB" || u === "LABOUR") return "LAB";
  if (u === "CON" || u === "CONSERVATIVE") return "CON";
  if (u === "REF" || u === "REFORM" || u === "REFORM UK") return "REF";
  if (u === "LD" || u === "LIB DEM" || u === "LIBERAL DEMOCRATS") return "LD";
  if (u === "GRN" || u === "GREEN") return "GRN";
  if (u === "SNP") return "SNP";
  if (u === "PC" || u === "PLAID CYMRU") return "PC";
  return "OTH";
}

function projectShares(baseShares, swing) {
  const raw = {};
  let sum = 0;
  for (const p of PARTIES) {
    const b = Number(baseShares[p] ?? 0);
    const sw = Number(swing[p] ?? 0) * MAY5_DAMPEN;
    const val = Math.max(0, b + sw);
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

  // Use average swing across overlapping constituencies (usually 1)
  const swings = (w.constituencies || [])
    .map((c) => seatSwing.get(c.slug))
    .filter(Boolean);
  if (!swings.length) continue;

  const avgSwing = {};
  for (const p of PARTIES) {
    avgSwing[p] = swings.reduce((acc, s) => acc + (s[p] || 0), 0) / swings.length;
  }

  const proj = projectShares(base, avgSwing);
  if (!proj) continue;

  w.may5_projection = {
    date: "5 May",
    method: "National polling swing (COMBO model) applied to 2024 ward MRP baseline",
    shares: proj,
  };
  projectedWards++;

  // Weight borough aggregation by total estimated votes in ward
  const details = w.ge_2024_estimate?.details || {};
  const wardVotes = Object.values(details).reduce((acc, d) => acc + Number(d?.votes || 0), 0) || 1000;
  if (!boroughAgg.has(w.borough_slug)) {
    boroughAgg.set(w.borough_slug, { votes: {}, total: 0 });
  }
  const agg = boroughAgg.get(w.borough_slug);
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
  b.may5_projection = {
    date: "5 May",
    method: "Vote-weighted average of ward projections from national polling (COMBO model)",
    shares,
  };
  projectedBoroughs++;
}

for (const dir of LOCAL_DIRS) {
  if (!fs.existsSync(dir)) continue;
  fs.writeFileSync(path.join(dir, "wards.json"), JSON.stringify(wData));
  fs.writeFileSync(path.join(dir, "boroughs.json"), JSON.stringify(bData));
}

console.log(`Projected ${projectedWards} wards and ${projectedBoroughs} boroughs for ~5 May.`);
