import fs from "node:fs";
import path from "node:path";

const BOROUGH_DIR = "data/output/local/by-borough";
const OUT_DIR = "apps/uk/public/data/local/geo";
// ONS Wards (May 2024) BGC (Generalised Clipped) — light enough for crisp web maps
const ONS_WARD_LAYER =
  "https://services1.arcgis.com/ESMARspQHYMw9BZ9/arcgis/rest/services/Wards_May_2024_Boundaries_UK_BGC/FeatureServer/0/query";

function roundCoords(coords) {
  if (typeof coords[0] === "number") {
    return [Number(coords[0].toFixed(4)), Number(coords[1].toFixed(4))];
  }
  return coords.map(roundCoords);
}

async function fetchWardsByCodes(codes) {
  const features = [];
  const chunkSize = 80;
  for (let i = 0; i < codes.length; i += chunkSize) {
    const chunk = codes.slice(i, i + chunkSize);
    const where = `WD24CD IN (${chunk.map((c) => `'${c}'`).join(",")})`;
    const url = `${ONS_WARD_LAYER}?where=${encodeURIComponent(where)}&outFields=WD24CD,WD24NM&f=geojson&outSR=4326`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`ONS fetch failed: ${res.status} ${res.statusText}`);
    const json = await res.json();
    if (Array.isArray(json.features)) {
      for (const f of json.features) {
        if (f.geometry?.coordinates) {
          f.geometry.coordinates = roundCoords(f.geometry.coordinates);
        }
        features.push(f);
      }
    }
  }
  return features;
}

fs.mkdirSync(OUT_DIR, { recursive: true });
const files = fs.readdirSync(BOROUGH_DIR).filter((f) => f.endsWith(".json")).sort();
let built = 0;
let skipped = 0;

for (const file of files) {
  const slug = file.replace(/\.json$/, "");
  const outPath = path.join(OUT_DIR, `${slug}.geojson`);
  if (fs.existsSync(outPath)) {
    skipped++;
    continue;
  }
  const { wards = [] } = JSON.parse(fs.readFileSync(path.join(BOROUGH_DIR, file), "utf8"));
  const codes = [...new Set(wards.map((w) => w.ward_code).filter(Boolean))];
  if (!codes.length) continue;

  try {
    const features = await fetchWardsByCodes(codes);
    if (features.length) {
      fs.writeFileSync(outPath, JSON.stringify({ type: "FeatureCollection", features }));
      built++;
      if (built % 25 === 0) console.log(`Built ${built} borough maps...`);
    }
  } catch (err) {
    console.warn(`Skipped ${slug}: ${err.message}`);
  }
}

console.log(`Done. Built ${built} new borough maps (${skipped} already cached).`);
