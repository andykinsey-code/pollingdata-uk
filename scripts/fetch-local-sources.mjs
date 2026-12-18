import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";

const INPUT_DIR = "data/input/local";
const CENSUS_DIR = "data/input/census";
fs.mkdirSync(INPUT_DIR, { recursive: true });
fs.mkdirSync(CENSUS_DIR, { recursive: true });

const forceRefresh = process.argv.includes("--refresh");

async function downloadFile(url, dest, onlyIfMissing = false) {
  if (onlyIfMissing && !forceRefresh && fs.existsSync(dest)) {
    console.log(`Skipping ${path.basename(dest)} (already exists)`);
    return true;
  }
  try {
    console.log(`Fetching ${path.basename(dest)}...`);
    const res = await fetch(url);
    if (!res.ok) {
      console.warn(`Warning: ${path.basename(dest)} returned HTTP ${res.status} — keeping existing file if present.`);
      return false;
    }
    const buf = Buffer.from(await res.arrayBuffer());
    fs.writeFileSync(dest, buf);
    console.log(`Saved ${dest} (${(buf.length / 1024).toFixed(1)} KB)`);
    return true;
  } catch (err) {
    console.warn(`Warning: Failed to fetch ${path.basename(dest)}: ${err.message}`);
    return false;
  }
}

// 1. Static 2024 GE ward MRP estimates (skip if already downloaded)
const mrpDest = path.join(INPUT_DIR, "ward_mrp.csv");
if (!fs.existsSync(mrpDest) || forceRefresh) {
  try {
    const rel = await fetch("https://api.github.com/repos/jackobailey/ward_mrp/releases/latest").then((r) => r.json());
    const asset = (rel.assets || []).find((a) => a.name.endsWith(".csv"));
    if (asset?.browser_download_url) {
      await downloadFile(asset.browser_download_url, mrpDest, true);
    }
  } catch (err) {
    console.warn("Could not check ward_mrp release:", err.message);
  }
} else {
  console.log("Skipping ward_mrp.csv (already exists)");
}

// 2. Democracy Club free open-data CSVs (elected councillors, candidates & results)
// These update frequently during election periods and weekly runs keep winners fresh.
await downloadFile(
  "https://candidates.democracyclub.org.uk/data/export_csv/?election_date__gte=2022-01-01",
  path.join(INPUT_DIR, "dc_candidates.csv"),
  false
);

// 3. ONS Census 2021 Bulk Ward & Borough ZIPs from Nomis (England & Wales)
// Extra zips include 2021 ward CSVs; standard zips include local authority (ltla) CSVs.
const CENSUS_TABLES = [
  { id: "ts001", url: "https://www.nomisweb.co.uk/output/census/2021/census2021-ts001-extra.zip" }, // Usual residents (wards)
  { id: "ts054", url: "https://www.nomisweb.co.uk/output/census/2021/census2021-ts054-extra.zip" }, // Tenure (wards)
  { id: "ts067", url: "https://www.nomisweb.co.uk/output/census/2021/census2021-ts067-extra.zip" }, // Highest qualification (wards)
];

for (const tbl of CENSUS_TABLES) {
  const zipPath = path.join(CENSUS_DIR, `census2021-${tbl.id}-extra.zip`);
  const outCsv = path.join(CENSUS_DIR, `${tbl.id}-ward.csv`);
  if (!forceRefresh && fs.existsSync(outCsv)) {
    console.log(`Skipping Census ${tbl.id} ward CSV (already extracted)`);
    continue;
  }
  const ok = await downloadFile(tbl.url, zipPath, true);
  if (ok && fs.existsSync(zipPath)) {
    try {
      // Extract only the ward CSV (*-wd.csv) from the zip
      const list = execSync(`unzip -Z1 "${zipPath}"`).toString().split(/\r?\n/);
      const wdFile = list.find((f) => f.toLowerCase().includes("wd.csv") || f.toLowerCase().includes("ward"));
      if (wdFile) {
        execSync(`unzip -p "${zipPath}" "${wdFile}" > "${outCsv}"`);
        console.log(`Extracted ${wdFile} -> ${outCsv}`);
      } else {
        console.warn(`No ward CSV found inside ${zipPath}`);
      }
      fs.unlinkSync(zipPath); // keep repo/disk clean
    } catch (err) {
      console.warn(`Could not extract ${zipPath}: ${err.message}`);
    }
  }
}


// 4. Sitting UK Councillors via Local Democracy UK (CC BY 4.0, no API key required)
const cllrOut = path.join(INPUT_DIR, "councillors.json");
if (forceRefresh || !fs.existsSync(cllrOut)) {
  try {
    console.log("Fetching sitting councillors from local-democracy.uk...");
    const all = [];
    const limit = 1000;
    let offset = 0;
    while (true) {
      const url = `https://www.local-democracy.uk/api/councillors?limit=${limit}&offset=${offset}`;
      const res = await fetch(url);
      if (!res.ok) {
        console.warn(`local-democracy.uk returned HTTP ${res.status} at offset ${offset}`);
        break;
      }
      const data = await res.json();
      const rows = Array.isArray(data) ? data : (data.councillors || data.results || data.data || []);
      if (!rows.length) break;
      all.push(...rows);
      if (rows.length < limit) break;
      offset += limit;
    }
    if (all.length) {
      fs.writeFileSync(cllrOut, JSON.stringify(all, null, 2));
      console.log(`Saved ${all.length} sitting councillors to ${cllrOut}`);
    }
  } catch (err) {
    console.warn("Warning: Failed to fetch councillors from local-democracy.uk:", err.message);
  }
} else {
  console.log("Skipping councillors.json (already exists)");
}

// 6. Council seat composition history (1973-2026) from Open Council Data UK
for (const [remote, local] of [
  ["https://opencouncildata.co.uk/history1973-2015.csv", "council_history_1973_2015.csv"],
  ["https://opencouncildata.co.uk/history2016-26.csv", "council_history_2016_2026.csv"],
]) {
  const dest = path.join(INPUT_DIR, local);
  if (forceRefresh || !fs.existsSync(dest)) {
    try {
      const res = await fetch(remote);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      fs.writeFileSync(dest, await res.text());
      console.log(`Updated ${dest}`);
    } catch (err) {
      console.warn(`Warning: Could not fetch ${local}:`, err.message);
    }
  } else {
    console.log(`Skipping ${local} (already exists)`);
  }
}
