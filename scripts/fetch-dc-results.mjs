import fs from "node:fs";
import path from "node:path";

const TOKEN = process.env.DC_API_TOKEN;
const CACHE_PATH = "data/input/local/dc_results_cache.json";
const STATE_PATH = "data/input/local/dc_results_state.json";
const WARDS_PATH = "data/output/local/wards.json";
const MIN_DATE = process.env.DC_MIN_DATE || "2022-01-01"; // Stop once we have recent cycles
const DELAY_MS = Number(process.env.DC_DELAY_MS || 1500);

async function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function fetchWithRetry(url, headers, retries = 5) {
  for (let i = 0; i < retries; i++) {
    try {
      const res = await fetch(url, { headers });
      if (res.ok) return await res.json();
      if ([403, 429, 500, 502, 503, 504].includes(res.status) && i < retries - 1) {
        const wait = 5000 * Math.pow(2, i);
        console.warn(`HTTP ${res.status} — cooling off for ${wait / 1000}s...`);
        await sleep(wait);
        continue;
      }
      throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
    } catch (err) {
      if (i === retries - 1) throw err;
      const wait = 5000 * Math.pow(2, i);
      console.warn(`Error (${err.message.slice(0, 120)}) — retrying in ${wait / 1000}s...`);
      await sleep(wait);
    }
  }
}

async function fetchAllResults() {
  let all = [];
  let url = "https://candidates.democracyclub.org.uk/api/next/results/?page_size=200";
  let page = 1;
  let done = false;

  if (fs.existsSync(STATE_PATH)) {
    const state = JSON.parse(fs.readFileSync(STATE_PATH, "utf8"));
    url = state.next_url;
    page = state.next_page || 1;
    done = Boolean(state.done);
  }
  if (fs.existsSync(CACHE_PATH)) {
    all = JSON.parse(fs.readFileSync(CACHE_PATH, "utf8"));
  }
  if (done) {
    console.log(`Using completed cache from ${CACHE_PATH} (${all.length} results)`);
    return all;
  }
  if (!TOKEN) {
    throw new Error("DC_API_TOKEN is not set and fetch is not finished.");
  }

  const seen = new Set(all.map((r) => r.ballot_paper_id));
  const headers = {
    Authorization: `Token ${TOKEN}`,
    "User-Agent": "pollingdata-uk-local-pipeline/1.0",
  };

  fs.mkdirSync(path.dirname(CACHE_PATH), { recursive: true });

  while (url) {
    const data = await fetchWithRetry(url, headers);
    const rows = data.results || [];
    let oldestInPage = null;

    for (const r of rows) {
      const ballotId = r.ballot?.ballot_paper_id || "";
      if (!ballotId.startsWith("local.") || seen.has(ballotId)) continue;
      seen.add(ballotId);

      const electionDate = (ballotId.match(/\d{4}-\d{2}-\d{2}$/) || [""])[0];
      if (electionDate && (!oldestInPage || electionDate < oldestInPage)) {
        oldestInPage = electionDate;
      }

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
        election_date: electionDate,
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

    const reachedCutoff = oldestInPage && oldestInPage < MIN_DATE;
    const nextUrl = reachedCutoff ? null : data.next;

    fs.writeFileSync(CACHE_PATH, JSON.stringify(all));
    fs.writeFileSync(
      STATE_PATH,
      JSON.stringify({ next_url: nextUrl, next_page: page + 1, done: !nextUrl })
    );

    console.log(
      `Page ${page} (batch: ${rows.length}, oldest: ${oldestInPage || "?"}, total local: ${all.length})`
    );

    url = nextUrl;
    page++;
    if (url) await sleep(DELAY_MS);
  }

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

function normLoose(s) {
  return String(s || "")
    .toLowerCase()
    .replace(/&|\band\b/g, " ")
    .replace(/\b(borough|district|city|metropolitan|county|council|of|the|ward|division)\b/g, " ")
    .replace(/[^a-z0-9]+/g, "");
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

const latestByWard = new Map();
const latestByWardLoose = new Map();
for (const r of results) {
  const parts = r.ballot_paper_id.split(".");
  if (parts.length < 4) continue;
  const key = `${norm(parts[1])}||${norm(parts[2])}`;
  const prev = latestByWard.get(key);
  if (!prev || (r.election_date || "") > (prev.election_date || "")) {
    latestByWard.set(key, r);
  }
  const lkey = `${normLoose(parts[1])}||${normLoose(parts[2])}`;
  const prevL = latestByWardLoose.get(lkey);
  if (!prevL || (r.election_date || "") > (prevL.election_date || "")) {
    latestByWardLoose.set(lkey, r);
  }
}

const wData = JSON.parse(fs.readFileSync(WARDS_PATH, "utf8"));
let matched = 0;

for (const w of wData.wards || []) {
  const key = `${norm(w.borough_slug)}||${norm(w.ward_slug)}`;
  const lkey = `${normLoose(w.borough_slug)}||${normLoose(w.ward_slug)}`;
  const res = latestByWard.get(key) || latestByWardLoose.get(lkey);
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
