import fs from "node:fs";
import path from "node:path";

const BASE = "https://pollingdata.uk";
const DIST = "apps/uk/dist";
const TODAY = new Date().toISOString().slice(0, 10);
const SKIP_EMPTY = new Set(["/poll-archive/focaldata", "/poll-archive/savanta"]);

function walk(dir) {
  let out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name.startsWith(".") || e.name === "_astro" || e.name === "images") continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) out = out.concat(walk(full));
    else if (e.name.endsWith(".html") && e.name !== "404.html") out.push(full);
  }
  return out;
}

if (!fs.existsSync(DIST)) {
  console.error(`Build output directory ${DIST} not found. Run pnpm --filter uk build first.`);
  process.exit(1);
}

const routes = walk(DIST)
  .map((f) => {
    const rel = path.relative(DIST, f).replace(/\\/g, "/");
    let route = "/" + rel.replace(/index\.html$/, "").replace(/\.html$/, "");
    return route === "" ? "/" : route;
  })
  .filter((r) => !SKIP_EMPTY.has(r) && !r.startsWith("/cards") && !r.startsWith("/api"));

const unique = [...new Set(routes)].sort();

const xml = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
  ...unique.map(
    (r) => `  <url>\n    <loc>${BASE}${r}</loc>\n    <lastmod>${TODAY}</lastmod>\n  </url>`
  ),
  "</urlset>",
  "",
].join("\n");

fs.writeFileSync("apps/uk/public/sitemap.xml", xml);
console.log(`Wrote ${unique.length} URLs to apps/uk/public/sitemap.xml`);
