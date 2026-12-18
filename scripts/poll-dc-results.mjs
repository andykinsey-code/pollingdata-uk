import fs from "node:fs";
import path from "node:path";

// Lightweight .env loader (no extra dependency needed)
if (fs.existsSync(".env")) {
  for (const line of fs.readFileSync(".env", "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}

const TOKEN = process.env.DC_API_TOKEN;
const CACHE_PATH = "data/input/local/dc_results_cache.json";
const MAX_PAGES = Number(process.env.DC_POLL_MAX_PAGES || 3);

if (!TOKEN) {
  throw new Error("Missing DC_API_TOKEN in environment or .env file.");
}

const existing = fs.existsSync(CACHE_PATH)
  ? JSON.parse(fs.readFileSync(CACHE_PATH, "utf8"))
  : [];
const seen = new Set(existing.map((r) => r.ballot_paper_id));

let url = "https://candidates.democracyclub.org.uk/api/next/results/?page_size=200";
let added = 0;

for (let page = 1; page <= MAX_PAGES && url; page++) {
  const res = await fetch(url, {
    headers: {
      Authorization: `Token ${TOKEN}`,
      "User-Agent": "pollingdata-uk-daily-poll/1.0",
    },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} on page ${page}`);
  const data = await res.json();
  let newOnPage = 0;

  for (const r of data.results || []) {
    const ballotId = r.ballot?.ballot_paper_id || "";
    if (!ballotId.startsWith("local.") || seen.has(ballotId)) continue;
    seen.add(ballotId);

    const candResults = (r.candidate_results || []).map((cr) => ({
      person_id: cr.person?.id ?? null,
      name: cr.person?.name || "",
      party_name: cr.party?.name || "",
      party_id: cr.party?.ec_id || "",
      num_ballots: cr.num_ballots ?? null,
      elected: Boolean(cr.elected),
    }));
    const totalVotes = candResults.reduce((acc, c) => acc + Number(c.num_ballots || 0), 0);

    existing.push({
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
    newOnPage++;
    added++;
  }

  console.log(`Page ${page}: ${newOnPage} new local result(s).`);
  if (newOnPage === 0) break; // Already caught up
  url = data.next;
  await new Promise((r) => setTimeout(r, 1500));
}

if (added > 0) {
  fs.mkdirSync(path.dirname(CACHE_PATH), { recursive: true });
  fs.writeFileSync(CACHE_PATH, JSON.stringify(existing));
  console.log(`Added ${added} new results (total cached: ${existing.length}).`);
} else {
  console.log("No new local election results found.");
}
