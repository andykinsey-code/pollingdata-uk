import fs from "node:fs";
import path from "node:path";

const INPUT_DIR = "data/input/local";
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

// 1. Load ONS Ward -> Constituency -> LAD (Borough) lookup
const lookupByWard = new Map();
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
  console.log(`Loaded ONS lookup for ${lookupByWard.size} wards`);
} else {
  console.warn(`Warning: ${LOOKUP_PATH} not found.`);
}

// 2. Load 2024 GE ward MRP estimates (jackobailey/ward_mrp)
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
        voters: Number(r.voters) || 0,
        shares: {},
        details: {},
      });
    }
    const entry = mrpByWard.get(code);
    const party = String(r.party || "").toUpperCase();
    const est = Number(r.est);
    const lci = Number(r.lci);
    const uci = Number(r.uci);
    const votes = Number(r.votes);
    if (party && Number.isFinite(est)) {
      entry.shares[party] = Number((est * 100).toFixed(1));
      entry.details[party] = {
        share_pct: Number((est * 100).toFixed(1)),
        lci_pct: Number.isFinite(lci) ? Number((lci * 100).toFixed(1)) : null,
        uci_pct: Number.isFinite(uci) ? Number((uci * 100).toFixed(1)) : null,
        votes: Number.isFinite(votes) ? Math.round(votes) : 0,
      };
    }
    if (!entry.voters && Number(r.voters) > 0) entry.voters = Number(r.voters);
  }
  console.log(`Loaded GE 2024 MRP estimates for ${mrpByWard.size} wards`);
}

// 3. Build unified ward records keyed by real Borough (LAD) slug / Ward slug
const wardsMap = new Map();

function ensureWard({ ward_code, ward_name, borough_code, borough_name, constituencies }) {
  const lookup = lookupByWard.get(ward_code);
  const mrp = mrpByWard.get(ward_code);

  const bName = borough_name || lookup?.lad_name || "";
  const bCode = borough_code || lookup?.lad_code || "";
  const wName = ward_name || lookup?.ward_name || mrp?.ward_name || "";

  if (!bName || !wName) return null;

  const bSlug = slugify(bName);
  const wSlug = slugify(wName);
  const key = `${bSlug}/${wSlug}`;

  if (!wardsMap.has(key)) {
    const pcons =
      constituencies?.length
        ? constituencies
        : lookup?.constituencies?.length
          ? lookup.constituencies
          : mrp?.pcon_name
            ? [{ code: mrp.pcon_code || "", name: mrp.pcon_name, slug: slugify(mrp.pcon_name) }]
            : [];

    wardsMap.set(key, {
      borough_code: bCode,
      borough_name: bName,
      borough_slug: bSlug,
      ward_code: ward_code || "",
      ward_name: wName,
      ward_slug: wSlug,
      region: mrp?.region || "",
      constituencies: pcons,
      constituency_name: pcons[0]?.name || "",
      constituency_slug: pcons[0]?.slug || "",
      latest_local_election: null,
      byelections: [],
      ge_2024_estimate: mrp
        ? {
            source: "jackobailey/ward_mrp",
            voters: Math.round(mrp.voters),
            shares: mrp.shares,
            details: mrp.details,
          }
        : null,
    });
  }
  return wardsMap.get(key);
}

// Emit all wards from ward_mrp.csv joined to their real ONS borough
for (const mrp of mrpByWard.values()) {
  ensureWard({ ward_code: mrp.ward_code, ward_name: mrp.ward_name });
}

// Merge local_elections.csv if present
const localPath = path.join(INPUT_DIR, "local_elections.csv");
if (fs.existsSync(localPath)) {
  const rows = parseCsv(fs.readFileSync(localPath, "utf8"));
  for (const r of rows) {
    const w = ensureWard({
      ward_code: r.ward_code,
      ward_name: r.ward_name,
      borough_code: r.borough_code,
      borough_name: r.borough_name,
    });
    if (!w) continue;
    w.latest_local_election = {
      date: r.date || "",
      turnout_pct: r.turnout_pct ? Number(r.turnout_pct) : null,
      winner: r.winner || "",
      gain_hold: r.gain_hold || "",
      source_url: r.source_url || "",
    };
  }
}

// Merge byelections.csv if present
const byPath = path.join(INPUT_DIR, "byelections.csv");
if (fs.existsSync(byPath)) {
  const rows = parseCsv(fs.readFileSync(byPath, "utf8"));
  for (const r of rows) {
    const w = ensureWard({
      ward_code: r.ward_code,
      ward_name: r.ward_name,
      borough_code: r.borough_code,
      borough_name: r.borough_name,
    });
    if (!w) continue;
    w.byelections.push({
      date: r.date || "",
      winner: r.winner || "",
      gain_hold: r.gain_hold || "",
      source_url: r.source_url || "",
    });
  }
}

// 3b. Merge ONS Census 2021 Ward Demographics (if present in data/input/census/)
const CENSUS_DIR = "data/input/census";
const ts001Path = path.join(CENSUS_DIR, "ts001-ward.csv");
if (fs.existsSync(ts001Path)) {
  const rows = parseCsv(fs.readFileSync(ts001Path, "utf8"));
  const popByCode = new Map();
  for (const r of rows) {
    const code = r["geography code"];
    const totalKey = Object.keys(r).find((k) => k.toLowerCase().includes("total: all usual residents"));
    if (code && totalKey) popByCode.set(code, Number(r[totalKey]) || 0);
  }
  for (const w of wardsMap.values()) {
    const pop = popByCode.get(w.ward_code);
    if (pop) {
      w.demographics = { ...(w.demographics || {}), population: pop };
    }
  }
  console.log(`Merged Census 2021 population for ${popByCode.size} wards`);
}

// 3c. Merge Democracy Club elected councillors (if present)
const dcPath = path.join(INPUT_DIR, "dc_candidates.csv");
if (fs.existsSync(dcPath)) {
  const rows = parseCsv(fs.readFileSync(dcPath, "utf8"));
  let matched = 0;
  const byWardName = new Map();
  for (const w of wardsMap.values()) {
    byWardName.set(slugify(w.ward_name), w);
  }
  for (const r of rows) {
    const isElected = String(r.elected || "").toLowerCase() === "true";
    if (!isElected) continue;
    const postLabel = r.post_label || "";
    const w = byWardName.get(slugify(postLabel));
    if (!w) continue;
    if (!w.councillors) w.councillors = [];
    const name = r.name || r.person_name || "";
    const date = r.election_date || "";
    if (name && !w.councillors.some((c) => c.name === name && c.election_date === date)) {
      w.councillors.push({
        name,
        party: r.party_name || "",
        election_date: date,
      });
      matched++;
    }
  }
  console.log(`Merged ${matched} elected councillor records from Democracy Club`);
}

// 4. Aggregate into boroughs with constituencies list and vote-weighted GE 2024 totals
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
      constituencies: [],
      ge_2024_votes: {},
      ge_2024_shares: {},
    });
  }
  const b = boroughsMap.get(w.borough_slug);
  b.ward_count++;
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
