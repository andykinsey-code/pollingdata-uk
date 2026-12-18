import fs from "node:fs";
import path from "node:path";

const INPUT_DIR = "data/input/local";
const WARDS_PATH = "data/output/local/wards.json";
const YEARS = [2021, 2022, 2023, 2024, 2025, 2026];

function parseCsvLine(line) {
  const out = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      out.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out.map((s) => s.trim());
}

function norm(s) {
  return (s || "")
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/\b(borough|district|city|metropolitan|county|council|of|the)\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const byKey = new Map();

for (const year of YEARS) {
  const file = path.join(INPUT_DIR, `councillors_${year}.csv`);
  if (!fs.existsSync(file)) continue;
  const lines = fs.readFileSync(file, "utf8").split(/\r?\n/).filter(Boolean);
  if (lines.length < 2) continue;

  const header = parseCsvLine(lines[0]).map((h) => h.toLowerCase());
  const iCouncil = header.indexOf("council");
  const iWard = header.indexOf("ward name");
  const iName = header.indexOf("councillor name");
  const iNext = header.indexOf("next election");
  const iParty = header.indexOf("party name");
  const iCode = header.indexOf("electoral commission party code");

  for (let i = 1; i < lines.length; i++) {
    const cols = parseCsvLine(lines[i]);
    const council = cols[iCouncil] || "";
    const ward = cols[iWard] || "";
    const name = cols[iName] || "";
    if (!council || !ward || !name) continue;

    const key = `${norm(council)}||${norm(ward)}`;
    if (!byKey.has(key)) byKey.set(key, {});
    const rec = byKey.get(key);
    if (!rec[year]) rec[year] = [];
    rec[year].push({
      name,
      party: cols[iParty] || "",
      party_code: cols[iCode] || "",
      next_election: cols[iNext] || "",
    });
  }
}

const wData = JSON.parse(fs.readFileSync(WARDS_PATH, "utf8"));
let matchedWards = 0;
let totalCurrent = 0;

for (const w of wData.wards || []) {
  const key = `${norm(w.borough_name)}||${norm(w.ward_name)}`;
  const rec = byKey.get(key);
  if (rec) {
    if (rec[2026]?.length) {
      w.councillors = rec[2026];
      totalCurrent += rec[2026].length;
    } else {
      // Fallback to most recent year available if 2026 had no row for this ward
      const latestYear = Object.keys(rec).map(Number).sort((a, b) => b - a)[0];
      if (latestYear) {
        w.councillors = rec[latestYear];
        totalCurrent += rec[latestYear].length;
      }
    }
    w.councillor_history = rec;
    matchedWards++;
  }
}

fs.writeFileSync(WARDS_PATH, JSON.stringify(wData));
console.log(`Matched ${matchedWards} / ${wData.wards.length} wards (${totalCurrent} sitting councillors attached).`);
