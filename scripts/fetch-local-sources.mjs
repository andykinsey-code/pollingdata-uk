import fs from "node:fs";
import path from "node:path";

const INPUT_DIR = "data/input/local";
fs.mkdirSync(INPUT_DIR, { recursive: true });

const forceRefresh = process.argv.includes("--refresh");

const SOURCES = [
  {
    name: "ward_mrp.csv",
    url: "https://github.com/jackobailey/ward_mrp/releases/download/v1.0.0/ward_ge2024_results.csv",
    onlyIfMissing: true, // Static 2024 GE estimate; no need to re-download weekly
  },
  // Add direct CSV URLs below when available:
  // { name: "byelections.csv", url: "https://...", onlyIfMissing: false },
  // { name: "local_elections.csv", url: "https://...", onlyIfMissing: false },
];

for (const src of SOURCES) {
  const dest = path.join(INPUT_DIR, src.name);
  if (src.onlyIfMissing && !forceRefresh && fs.existsSync(dest)) {
    console.log(`Skipping ${src.name} (already exists)`);
    continue;
  }
  try {
    console.log(`Fetching ${src.name}...`);
    const res = await fetch(src.url);
    if (!res.ok) {
      console.warn(`Warning: ${src.name} returned HTTP ${res.status} — keeping existing file if present.`);
      continue;
    }
    const text = await res.text();
    fs.writeFileSync(dest, text);
    console.log(`Saved ${dest} (${(text.length / 1024).toFixed(1)} KB)`);
  } catch (err) {
    console.warn(`Warning: Failed to fetch ${src.name}: ${err.message}`);
  }
}
