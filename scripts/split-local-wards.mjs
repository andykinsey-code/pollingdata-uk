import fs from "node:fs";
import path from "node:path";

const LOCAL_DIR = "data/output/local";
const BY_BOROUGH_DIR = path.join(LOCAL_DIR, "by-borough");
const wData = JSON.parse(fs.readFileSync(path.join(LOCAL_DIR, "wards.json"), "utf8"));
const bData = JSON.parse(fs.readFileSync(path.join(LOCAL_DIR, "boroughs.json"), "utf8"));

fs.rmSync(BY_BOROUGH_DIR, { recursive: true, force: true });
fs.mkdirSync(BY_BOROUGH_DIR, { recursive: true });

const grouped = new Map();
for (const w of wData.wards || []) {
  if (!grouped.has(w.borough_slug)) grouped.set(w.borough_slug, []);
  // Strip bulky 2021-2025 councillor_history from runtime/page payloads
  const { councillor_history, ...slim } = w;
  grouped.get(w.borough_slug).push(slim);
}

for (const [slug, wards] of grouped.entries()) {
  fs.writeFileSync(path.join(BY_BOROUGH_DIR, `${slug}.json`), JSON.stringify({ wards }));
}

const searchIndex = [
  ...(bData.boroughs || []).map((b) => ({
    type: "Borough",
    name: b.borough_name,
    sub: `${b.ward_count} ward${b.ward_count === 1 ? "" : "s"}${b.region ? ` · ${b.region}` : ""}`,
    url: `/local/${b.borough_slug}`,
  })),
  ...(wData.wards || []).map((w) => ({
    type: "Ward",
    name: w.ward_name,
    sub: w.borough_name,
    url: `/local/${w.borough_slug}/${w.ward_slug}`,
  })),
];
fs.writeFileSync(path.join(LOCAL_DIR, "search-index.json"), JSON.stringify(searchIndex));

console.log(`Split into ${grouped.size} per-borough files and search-index.json (${(fs.statSync(path.join(LOCAL_DIR, "search-index.json")).size / 1024).toFixed(1)} KB).`);
