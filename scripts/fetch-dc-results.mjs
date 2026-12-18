import fs from "node:fs";
import path from "node:path";

const TOKEN = process.env.DC_API_TOKEN;
const CACHE_PATH = "data/input/local/dc_results_cache.json";
const WARDS_PATH = "data/output/local/wards.json";

async function fetchAllResults() {
  if (fs.existsSync(CACHE_PATH)) {
    console.log(`Using cached results from ${CACHE_PATH}`);
    return JSON.parse(fs.readFileSync(CACHE_PATH, "utf8"));
  }
  if (!TOKEN) {
    throw new Error("DC_API_TOKEN is not set and no cache file exists.");
  }

  const all = [];
  let url = "https://candidates.democracyclub.org.uk/api/next/results/?limit=200";
  let page = 1;

  while (url) {
    const res = await fetch(url, {
      headers: { Authorization: `Token ${TOKEN}` },
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} on page ${page}: ${await res.text()}`);
    }
    const data = await res.json();
    const rows = data.results || [];
    for (const r of rows) {
      const ballotId = r.ballot?.ballot_paper_id || "";
      if (!ballotId.startsWith("local.")) continue;
      const candResults = (r.candidate_results || []).map((cr) => ({
        person_id: cr.person?.id ?? null,
        name: cr.person?.name || "",
        party_name: cr.party?.name || "",
        party_id: cr.party?.ec_id || "",
        num_ballots: cr.num_ballots ?? null,
        elected: Boolean(cr.elected),
      }));
      const totalVotes = candResults.reduce((acc, c) => acc + Number(c.num_ballots || 0), 0);
      all.push({
        ballot_paper_id: ballotId,
        election_date: (ballotId.match(/\d{4}-\d{2}-\d{2}$/) || [""])[0],
        turnout_percentage: r.turnout_percentage ? Number(r.turnout_percentage) : null,
        source: r.source || null,
        total_votes: totalVotes,
        candidate_results: candResults.map((c) => ({
          ...c,
          share_pct:
            totalVotes > 0 && c.num_ballots != null
              ? Number(((c.num_ballots / totalVotes) * 100).toFixed(1))
              : null,
        })),
      });
    }
    if (page % 10 === 0 || !data.next) {
      console.log(`Fetched page ${page} (${all.length} local results collected)...`);
    }
    url = data.next;
    page++;
  }

  fs.mkdirSync(path.dirname(CACHE_PATH), { recursive: true });
  fs.writeFileSync(CACHE_PATH, JSON.stringify(all));
  console.log(`Saved ${all.length} local election results to ${CACHE_PATH}`);
  return all;
}

function norm(s) {
  return String(s || "")
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/\b(borough|district|city|metropolitan|county|council|of|the)\b/g, " ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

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

const results = await fetchAllResults();

// Keep the latest local result per (borough_slug, ward_slug)
const latestByWard = new Map();
for (const r of results) {
  // ballot_paper_id format: local.<council>.<ward>[.by].<YYYY-MM-DD>
  const parts = r.ballot_paper_id.split(".");
  if (parts.length < 4) continue;
  const councilSlug = norm(parts[1]);
  const wardSlug = norm(parts[2]);
  const key = `${councilSlug}||${wardSlug}`;
  const prev = latestByWard.get(key);
  if (!prev || (r.election_date || "") > (prev.election_date || "")) {
    latestByWard.set(key, r);
  }
}

const wData = JSON.parse(fs.readFileSync(WARDS_PATH, "utf8"));
let matched = 0;

for (const w of wData.wards || []) {
  const key = `${norm(w.borough_slug)}||${norm(w.ward_slug)}`;
  const res = latestByWard.get(key);
  if (!res) continue;

  const partyVotes = {};
  let total = 0;
  for (const cr of res.candidate_results) {
    const p = normPartyKey(cr.party_name);
    const v = Number(cr.num_ballots || 0);
    partyVotes[p] = (partyVotes[p] || 0) + v;
    total += v;
  }
  const shares = {};
  if (total > 0) {
    for (const [p, v] of Object.entries(partyVotes)) {
      const pct = Number(((v / total) * 100).toFixed(1));
      if (pct > 0) shares[p] = pct;
    }
  }

  w.latest_local_result = {
    election_date: res.election_date,
    ballot_paper_id: res.ballot_paper_id,
    turnout_percentage: res.turnout_percentage,
    total_votes: res.total_votes,
    source: res.source,
    shares,
  };

  // Update ward.candidates with exact votes, share %, and elected flag
  w.candidates = res.candidate_results
    .slice()
    .sort((a, b) => Number(b.num_ballots || 0) - Number(a.num_ballots || 0))
    .map((cr) => ({
      name: cr.name,
      party: cr.party_name,
      party_id: cr.party_id,
      election_date: res.election_date,
      votes: cr.num_ballots,
      share_pct: cr.share_pct,
      elected: cr.elected,
    }));

  matched++;
}

fs.writeFileSync(WARDS_PATH, JSON.stringify(wData));
console.log(`Attached actual local election results to ${matched} / ${wData.wards.length} wards.`);
