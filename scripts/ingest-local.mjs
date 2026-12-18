import fs from "node:fs";
import path from "node:path";

const INPUT_DIR = "data/input/local";
const OUT_DIR = "data/output/local";
fs.mkdirSync(OUT_DIR, { recursive: true });

function slugify(str) {
  return String(str || "")
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

// Simple CSV parser that handles quoted fields
function parseCsv(text) {
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (!lines.length) return [];
  const parseLine = (line) => {
    const out = [];
    let cur = "", inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') { cur += '"'; i++; }
        else inQuotes = !inQuotes;
      } else if (ch === "," && !inQuotes) {
        out.push(cur.trim()); cur = "";
      } else {
        cur += ch;
      }
    }
    out.push(cur.trim());
    return out;
  };
  const headers = parseLine(lines[0]);
  return lines.slice(1).map((line) => {
    const cols = parseLine(line);
    const row = {};
    headers.forEach((h, i) => { row[h] = cols[i] ?? ""; });
    return row;
  });
}

// 1. Load optional 2024 GE ward MRP estimates (jackobailey/ward_mrp)
// Place CSV at data/input/local/ward_mrp.csv
const mrpPath = path.join(INPUT_DIR, "ward_mrp.csv");
const mrpByWard = new Map();
if (fs.existsSync(mrpPath)) {
  const rows = parseCsv(fs.readFileSync(mrpPath, "utf8"));
  for (const r of rows) {
    const code = r.ward;
    if (!code) continue;
    if (!mrpByWard.has(code)) {
      mrpByWard.set(code, {
        ward_code: code,
        ward_name: r.ward_name,
        pcon_code: r.pcon,
        pcon_name: r.pcon_name,
        region: r.region,
        shares: {},
      });
    }
    const entry = mrpByWard.get(code);
    const pct = Number(r.est);
    if (r.party && Number.isFinite(pct)) {
      entry.shares[r.party.toUpperCase()] = Number((pct * 100).toFixed(1));
    }
  }
  console.log(`Loaded GE 2024 MRP estimates for ${mrpByWard.size} wards`);
} else {
  console.log("No data/input/local/ward_mrp.csv found (skipping GE estimates for now)");
}

// 2. Load optional local election ward results CSV
// Expected columns: borough_code, borough_name, ward_code, ward_name, date, winner, gain_hold, turnout_pct, source_url
const localPath = path.join(INPUT_DIR, "local_elections.csv");
const wardsMap = new Map();

function ensureWard(obj) {
  const bSlug = slugify(obj.borough_name);
  const wSlug = slugify(obj.ward_name);
  const key = `${bSlug}/${wSlug}`;
  if (!wardsMap.has(key)) {
    const mrp = mrpByWard.get(obj.ward_code) || null;
    wardsMap.set(key, {
      borough_code: obj.borough_code || "",
      borough_name: obj.borough_name,
      borough_slug: bSlug,
      ward_code: obj.ward_code || "",
      ward_name: obj.ward_name,
      ward_slug: wSlug,
      constituency_name: mrp?.pcon_name || obj.constituency_name || "",
      constituency_slug: slugify(mrp?.pcon_name || obj.constituency_name || ""),
      latest_local_election: null,
      byelections: [],
      ge_2024_estimate: mrp ? { source: "jackobailey/ward_mrp", shares: mrp.shares } : null,
    });
  }
  return wardsMap.get(key);
}

if (fs.existsSync(localPath)) {
  const rows = parseCsv(fs.readFileSync(localPath, "utf8"));
  for (const r of rows) {
    if (!r.borough_name || !r.ward_name) continue;
    const w = ensureWard(r);
    w.latest_local_election = {
      date: r.date || "",
      turnout_pct: r.turnout_pct ? Number(r.turnout_pct) : null,
      winner: r.winner || "",
      gain_hold: r.gain_hold || "",
      source_url: r.source_url || "",
      results: r.results_json ? JSON.parse(r.results_json) : [],
    };
  }
  console.log(`Loaded local election rows: ${rows.length}`);
}

// 3. Load optional weekly by-elections CSV
// Expected columns: date, borough_name, ward_code, ward_name, winner, gain_hold, source_url
const byPath = path.join(INPUT_DIR, "byelections.csv");
if (fs.existsSync(byPath)) {
  const rows = parseCsv(fs.readFileSync(byPath, "utf8"));
  for (const r of rows) {
    if (!r.borough_name || !r.ward_name) continue;
    const w = ensureWard(r);
    w.byelections.push({
      date: r.date || "",
      winner: r.winner || "",
      gain_hold: r.gain_hold || "",
      source_url: r.source_url || "",
    });
  }
  console.log(`Loaded by-election rows: ${rows.length}`);
}

// If local_elections.csv / byelections.csv aren't loaded yet, emit all wards from ward_mrp.csv
if (wardsMap.size === 0 && mrpByWard.size > 0) {
  for (const mrp of mrpByWard.values()) {
    ensureWard({
      borough_code: mrp.pcon_code || "",
      borough_name: mrp.pcon_name || mrp.region || "Unknown",
      ward_code: mrp.ward_code,
      ward_name: mrp.ward_name,
      constituency_name: mrp.pcon_name || "",
    });
  }
}

// Seed Tameside / Hyde Werneth placeholder if no CSVs are present yet
if (wardsMap.size === 0) {
  ensureWard({
    borough_code: "E08000008",
    borough_name: "Tameside",
    ward_code: "E05014174",
    ward_name: "Hyde Werneth",
    constituency_name: "Stalybridge and Hyde",
  });
}

// Group into boroughs
const boroughsMap = new Map();
for (const w of wardsMap.values()) {
  if (!boroughsMap.has(w.borough_slug)) {
    boroughsMap.set(w.borough_slug, {
      borough_code: w.borough_code,
      borough_name: w.borough_name,
      borough_slug: w.borough_slug,
      ward_count: 0,
      byelection_count: 0,
      party_wins: {},
    });
  }
  const b = boroughsMap.get(w.borough_slug);
  b.ward_count++;
  b.byelection_count += w.byelections.length;
  const winner = w.latest_local_election?.winner;
  if (winner) b.party_wins[winner] = (b.party_wins[winner] || 0) + 1;
}

const wards = [...wardsMap.values()].sort((a, b) =>
  a.borough_slug.localeCompare(b.borough_slug) || a.ward_slug.localeCompare(b.ward_slug)
);
const boroughs = [...boroughsMap.values()].sort((a, b) =>
  a.borough_slug.localeCompare(b.borough_slug)
);

fs.writeFileSync(
  path.join(OUT_DIR, "wards.json"),
  JSON.stringify({ updated_at: new Date().toISOString(), total_wards: wards.length, wards }, null, 2)
);
fs.writeFileSync(
  path.join(OUT_DIR, "boroughs.json"),
  JSON.stringify({ updated_at: new Date().toISOString(), total_boroughs: boroughs.length, boroughs }, null, 2)
);
console.log(`Wrote ${boroughs.length} boroughs and ${wards.length} wards to ${OUT_DIR}/`);
