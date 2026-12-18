import fs from "node:fs";
import path from "node:path";

const INPUT_DIR = "data/input/local";
const CENSUS_DIR = "data/input/census";
const OUT_DIR = "data/output/local";
const LOOKUP_PATH = "data/raw/ons_ward_pcon_lad_2024.csv";
fs.mkdirSync(OUT_DIR, { recursive: true });

function slugify(str) {
  return String(str || "")
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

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

// 1. Load ONS Ward -> Constituency -> LAD (Borough) lookup (SOURCE OF TRUTH for all boroughs & wards)
const lookupByWard = new Map();
const wardsMap = new Map();

function ensureWard({ ward_code, ward_name, borough_code, borough_name, constituencies }) {
  const bName = borough_name || "";
  const wName = ward_name || "";
  if (!bName || !wName) return null;

  const bSlug = slugify(bName);
  const wSlug = slugify(wName);
  const key = `${bSlug}/${wSlug}`;

  if (!wardsMap.has(key)) {
    const pcons = constituencies || [];
    wardsMap.set(key, {
      borough_code: borough_code || "",
      borough_name: bName,
      borough_slug: bSlug,
      ward_code: ward_code || "",
      ward_name: wName,
      ward_slug: wSlug,
      region: "",
      constituencies: pcons,
      constituency_name: pcons[0]?.name || "",
      constituency_slug: pcons[0]?.slug || "",
      demographics: null,
      latest_local_election: null,
      byelections: [],
      councillors: [],
      candidates: [],
      ge_2024_estimate: null,
    });
  }
  return wardsMap.get(key);
}

if (fs.existsSync(LOOKUP_PATH)) {
  const rows = parseCsv(fs.readFileSync(LOOKUP_PATH, "utf8"));
  for (const r of rows) {
    const wd = r.WD24CD;
    if (!wd) continue;
    if (!lookupByWard.has(wd)) {
      lookupByWard.set(wd, {
        ward_code: wd,
        ward_name: r.WD24NM,
        lad_code: r.LAD24CD,
        lad_name: r.LAD24NM,
        constituencies: [],
      });
    }
    const entry = lookupByWard.get(wd);
    if (r.PCON24NM && !entry.constituencies.some((c) => c.code === r.PCON24CD)) {
      entry.constituencies.push({
        code: r.PCON24CD,
        name: r.PCON24NM,
        slug: slugify(r.PCON24NM),
      });
    }
  }
  for (const entry of lookupByWard.values()) {
    ensureWard({
      ward_code: entry.ward_code,
      ward_name: entry.ward_name,
      borough_code: entry.lad_code,
      borough_name: entry.lad_name,
      constituencies: entry.constituencies,
    });
  }
  console.log(`Seeded ${wardsMap.size} wards from ONS lookup (${lookupByWard.size} unique ward codes)`);
}

// Fast lookup by ward_code
const wardByCode = new Map();
const wardsBySlug = new Map();
for (const w of wardsMap.values()) {
  if (w.ward_code) wardByCode.set(w.ward_code, w);
  if (!wardsBySlug.has(w.ward_slug)) wardsBySlug.set(w.ward_slug, []);
  wardsBySlug.get(w.ward_slug).push(w);
}


function resolveWard(code, name, pconName) {
  if (code && wardByCode.has(code)) return wardByCode.get(code);
  const wSlug = slugify(name || "");
  if (!wSlug) return null;
  const matches = wardsBySlug.get(wSlug);
  if (!matches?.length) return null;
  if (matches.length === 1) return matches[0];
  if (pconName) {
    const pSlug = slugify(pconName);
    const byPcon = matches.find((w) => (w.constituencies || []).some((c) => c.slug === pSlug));
    if (byPcon) return byPcon;
  }
  return null;
}

// 2. Merge 2024 GE ward MRP estimates (jackobailey/ward_mrp)
const mrpPath = path.join(INPUT_DIR, "ward_mrp.csv");
if (fs.existsSync(mrpPath)) {
  const rows = parseCsv(fs.readFileSync(mrpPath, "utf8"));
  let mrpCount = 0;
  const mrpSeen = new Set();
  for (const r of rows) {
    const code = r.ward;
    const w = resolveWard(code, r.ward_name, r.pcon_name);
    if (!w) continue;
    if (!w.ge_2024_estimate) {
      w.ge_2024_estimate = {
        source: "jackobailey/ward_mrp",
        voters: Math.round(Number(r.voters) || 0),
        shares: {},
        details: {},
      };
      mrpSeen.add(code);
      mrpCount++;
    }
    if (!w.region && r.region) w.region = r.region;
    const party = String(r.party || "").toUpperCase();
    const est = Number(r.est);
    const lci = Number(r.lci);
    const uci = Number(r.uci);
    const votes = Number(r.votes);
    if (party && Number.isFinite(est)) {
      w.ge_2024_estimate.shares[party] = Number((est * 100).toFixed(1));
      w.ge_2024_estimate.details[party] = {
        share_pct: Number((est * 100).toFixed(1)),
        lci_pct: Number.isFinite(lci) ? Number((lci * 100).toFixed(1)) : null,
        uci_pct: Number.isFinite(uci) ? Number((uci * 100).toFixed(1)) : null,
        votes: Number.isFinite(votes) ? Math.round(votes) : 0,
      };
    }
  }
  console.log(`Merged GE 2024 MRP estimates for ${mrpCount} wards`);
}

// 3. Merge ONS Census 2021 Ward Demographics (TS001, TS054, TS067)
const ts001Path = path.join(CENSUS_DIR, "ts001-ward.csv");
if (fs.existsSync(ts001Path)) {
  const rows = parseCsv(fs.readFileSync(ts001Path, "utf8"));
  let merged = 0;
  for (const r of rows) {
    const w = resolveWard(r["geography code"], r["geography"], "");
    if (!w) continue;
    const totalKey = Object.keys(r).find((k) => k.toLowerCase().includes("total: all usual residents"));
    const pop = totalKey ? Number(r[totalKey]) || 0 : 0;
    if (pop > 0) {
      w.demographics = { ...(w.demographics || {}), population: pop };
      merged++;
    }
  }
  console.log(`Merged Census 2021 population for ${merged} wards`);
}

const ts054Path = path.join(CENSUS_DIR, "ts054-ward.csv");
if (fs.existsSync(ts054Path)) {
  const rows = parseCsv(fs.readFileSync(ts054Path, "utf8"));
  let merged = 0;
  for (const r of rows) {
    const w = resolveWard(r["geography code"], r["geography"], "");
    if (!w) continue;
    const totalKey = Object.keys(r).find((k) => k.toLowerCase().includes("total: all households"));
    const ownedKey = Object.keys(r).find((k) => k.toLowerCase().endsWith("tenure of household: owned"));
    const total = totalKey ? Number(r[totalKey]) || 0 : 0;
    const owned = ownedKey ? Number(r[ownedKey]) || 0 : 0;
    if (total > 0) {
      w.demographics = {
        ...(w.demographics || {}),
        owner_occupied_pct: Number(((owned / total) * 100).toFixed(1)),
      };
      merged++;
    }
  }
  console.log(`Merged Census 2021 housing tenure for ${merged} wards`);
}

const ts067Path = path.join(CENSUS_DIR, "ts067-ward.csv");
if (fs.existsSync(ts067Path)) {
  const rows = parseCsv(fs.readFileSync(ts067Path, "utf8"));
  let merged = 0;
  for (const r of rows) {
    const w = resolveWard(r["geography code"], r["geography"], "");
    if (!w) continue;
    const totalKey = Object.keys(r).find((k) => k.toLowerCase().includes("total: all usual residents aged 16"));
    const l4Key = Object.keys(r).find((k) => k.toLowerCase().includes("level 4 qualifications"));
    const total = totalKey ? Number(r[totalKey]) || 0 : 0;
    const l4 = l4Key ? Number(r[l4Key]) || 0 : 0;
    if (total > 0) {
      w.demographics = {
        ...(w.demographics || {}),
        degree_pct: Number(((l4 / total) * 100).toFixed(1)),
      };
      merged++;
    }
  }
  console.log(`Merged Census 2021 qualifications for ${merged} wards`);
}


// 3b. Optional Census 2021 Local Authority (ltla) population fallback
const ts001LtlaPath = path.join(CENSUS_DIR, "ts001-ltla.csv");
const ltlaPopByCode = new Map();
if (fs.existsSync(ts001LtlaPath)) {
  const rows = parseCsv(fs.readFileSync(ts001LtlaPath, "utf8"));
  for (const r of rows) {
    const code = r["geography code"];
    const totalKey = Object.keys(r).find((k) => k.toLowerCase().includes("total: all usual residents"));
    if (code && totalKey) ltlaPopByCode.set(code, Number(r[totalKey]) || 0);
  }
}

// 3c. Optional devolved nation census CSVs (Scotland NRS 2022 & NI NISRA 2021)
// Expected columns: geography_code, population, owner_occupied_pct, degree_pct
for (const file of ["scotland_wards.csv", "ni_wards.csv"]) {
  const p = path.join(CENSUS_DIR, file);
  if (!fs.existsSync(p)) continue;
  const rows = parseCsv(fs.readFileSync(p, "utf8"));
  let merged = 0;
  for (const r of rows) {
    const code = r.geography_code || r["geography code"] || "";
    const w = resolveWard(code, r.ward_name || r.geography || "", "");
    if (!w) continue;
    const pop = Number(r.population) || 0;
    const owned = r.owner_occupied_pct !== "" && r.owner_occupied_pct != null ? Number(r.owner_occupied_pct) : null;
    const degree = r.degree_pct !== "" && r.degree_pct != null ? Number(r.degree_pct) : null;
    if (pop > 0 || owned != null || degree != null) {
      w.demographics = {
        ...(w.demographics || {}),
        ...(pop > 0 ? { population: pop } : {}),
        ...(owned != null ? { owner_occupied_pct: owned } : {}),
        ...(degree != null ? { degree_pct: degree } : {}),
      };
      merged++;
    }
  }
  console.log(`Merged ${merged} devolved census rows from ${file}`);
}

// 4. Merge Democracy Club recent local candidates (2022+ local.* ballots)
const dcPath = path.join(INPUT_DIR, "dc_candidates.csv");
if (fs.existsSync(dcPath)) {
  const rows = parseCsv(fs.readFileSync(dcPath, "utf8"));
  let matched = 0;
  for (const r of rows) {
    const eid = String(r.election_id || "");
    const date = String(r.election_date || "");
    if (!eid.startsWith("local.") || date < "2022-01-01") continue;
    const postSlug = slugify(r.post_label || "");
    const matches = wardsBySlug.get(postSlug);
    if (!matches?.length) continue;
    const ballot = String(r.ballot_paper_id || "").toLowerCase();
    const target =
      matches.length === 1
        ? matches[0]
        : matches.find((w) => ballot.includes(w.borough_slug)) || null;
    if (!target) continue;
    const name = r.person_name || "";
    if (!name) continue;
    target.candidates.push({
      name,
      party: r.party_name || "",
      election_date: date,
    });
    matched++;
  }
  // Keep only the latest election date's candidates per ward to keep JSON lean
  for (const w of wardsMap.values()) {
    if (w.candidates.length) {
      const latestDate = w.candidates.reduce((m, c) => (c.election_date > m ? c.election_date : m), "");
      w.candidates = w.candidates
        .filter((c) => c.election_date === latestDate)
        .sort((a, b) => a.name.localeCompare(b.name));
    }
  }
  console.log(`Matched ${matched} local candidate rows (2022+) from Democracy Club`);
}

// 4b. Merge sitting councillors from data/input/local/councillors.json
const cllrPath = path.join(INPUT_DIR, "councillors.json");
if (fs.existsSync(cllrPath)) {
  const rows = JSON.parse(fs.readFileSync(cllrPath, "utf8"));
  let matched = 0;
  for (const r of rows) {
    const wardRaw = r.ward || r.ward_name || "";
    const councilRaw = r.council || r.council_name || r.council_key || "";
    const name = r.name || r.full_name || "";
    if (!wardRaw || !name) continue;
    const wSlug = slugify(wardRaw);
    const cSlug = slugify(councilRaw);
    const matches = wardsBySlug.get(wSlug);
    if (!matches?.length) continue;
    const target =
      matches.length === 1
        ? matches[0]
        : matches.find((w) => cSlug && (w.borough_slug.includes(cSlug) || cSlug.includes(w.borough_slug))) || null;
    if (!target) continue;
    if (!target.councillors.some((c) => c.name === name)) {
      target.councillors.push({
        name,
        party: r.party || r.party_name || "",
      });
      matched++;
    }
  }
  for (const w of wardsMap.values()) {
    w.councillors.sort((a, b) => a.name.localeCompare(b.name));
  }
  console.log(`Merged ${matched} sitting councillors into wards`);
}

// 4c. Merge council seat composition history (1973-2026) from Open Council Data UK
const histBySlug = new Map();
for (const fname of ["council_history_1973_2015.csv", "council_history_2016_2026.csv"]) {
  const p = path.join(INPUT_DIR, fname);
  if (!fs.existsSync(p)) continue;
  const rows = parseCsv(fs.readFileSync(p, "utf8"));
  for (const r of rows) {
    const auth = (r.authority || "").trim();
    const year = Number(r.year) || 0;
    if (!auth || !year) continue;
    const key = slugify(auth);
    if (!histBySlug.has(key)) histBySlug.set(key, []);
    histBySlug.get(key).push({
      year,
      total: Number(r.total) || 0,
      con: Number(r.con) || 0,
      lab: Number(r.lab) || 0,
      ld: Number(r.ld) || 0,
      green: Number(r.green) || 0,
      ukip: Number(r.ukip) || 0,
      ref: Number(r.ref) || 0,
      pc: Number(r.pc) || 0,
      snp: Number(r.snp) || 0,
      other: Number(r.other) || 0,
      majority: (r.majority || "").trim(),
    });
  }
}

// 5. Aggregate into boroughs
const boroughsMap = new Map();
for (const w of wardsMap.values()) {
  if (!boroughsMap.has(w.borough_slug)) {
    boroughsMap.set(w.borough_slug, {
      borough_code: w.borough_code,
      borough_name: w.borough_name,
      borough_slug: w.borough_slug,
      region: w.region || "",
      ward_count: 0,
      byelection_count: 0,
      total_voters: 0,
      population: 0,
      constituencies: [],
      ge_2024_votes: {},
      ge_2024_shares: {},
      council_history: [],
    });
  }
  const b = boroughsMap.get(w.borough_slug);
  b.ward_count++;
  if (!b.region && w.region) b.region = w.region;
  if (w.demographics?.population) b.population += w.demographics.population;
  b.byelection_count += w.byelections.length;

  for (const c of w.constituencies || []) {
    if (!b.constituencies.some((x) => x.slug === c.slug)) {
      b.constituencies.push(c);
    }
  }

  if (w.ge_2024_estimate?.details) {
    b.total_voters += w.ge_2024_estimate.voters || 0;
    for (const [party, d] of Object.entries(w.ge_2024_estimate.details)) {
      b.ge_2024_votes[party] = (b.ge_2024_votes[party] || 0) + (d.votes || 0);
    }
  }
}

for (const b of boroughsMap.values()) {
  b.constituencies.sort((a, c) => a.name.localeCompare(c.name));
  if (!b.population && ltlaPopByCode.has(b.borough_code)) {
    b.population = ltlaPopByCode.get(b.borough_code);
  }
  const hList = histBySlug.get(b.borough_slug) || [];
  if (hList.length) {
    // Deduplicate by year and sort newest first
    const byYr = new Map();
    for (const h of hList) byYr.set(h.year, h);
    b.council_history = [...byYr.values()].sort((a, c) => c.year - a.year);
  }
  const totalVotes = Object.values(b.ge_2024_votes).reduce((a, c) => a + c, 0);
  if (totalVotes > 0) {
    for (const [party, votes] of Object.entries(b.ge_2024_votes)) {
      b.ge_2024_shares[party] = Number(((votes / totalVotes) * 100).toFixed(1));
    }
  }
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
