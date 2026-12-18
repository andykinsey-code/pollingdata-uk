import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";
import XLSX from "xlsx";

const CENSUS_DIR = "data/input/census";
fs.mkdirSync(CENSUS_DIR, { recursive: true });
const forceRefresh = process.argv.includes("--refresh");

async function downloadFile(url, dest) {
  console.log(`Downloading ${path.basename(dest)}...`);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(dest, buf);
  console.log(`Saved ${dest} (${(buf.length / 1024 / 1024).toFixed(1)} MB)`);
}

// 1. Northern Ireland: NISRA Census 2021 ms-a01 (Usual Residents) from Part 1 ZIP
const niOut = path.join(CENSUS_DIR, "ni_wards.csv");
if (forceRefresh || !fs.existsSync(niOut)) {
  try {
    const pageUrl = "https://www.nisra.gov.uk/publications/census-2021-main-statistics-settlements-and-wards-northern-ireland";
    const html = await fetch(pageUrl).then((r) => r.text());
    const zips = [...new Set([...html.matchAll(/href="([^"]+part-1\.zip)"/gi)].map((m) => (m[1].startsWith("http") ? m[1] : `https://www.nisra.gov.uk${m[1]}`)))];
    if (!zips.length) throw new Error("Could not find NISRA part-1.zip link");

    const zipPath = path.join(CENSUS_DIR, "nisra-part-1.zip");
    await downloadFile(zips[0], zipPath);

    const tmpXlsx = path.join(CENSUS_DIR, "census-2021-ms-a01.xlsx");
    execSync(`unzip -p "${zipPath}" "census-2021-ms-a01.xlsx" > "${tmpXlsx}"`);

    const wb = XLSX.readFile(tmpXlsx);
    // Find the sheet containing Ward data (or fall back to the last/data sheet)
    const sheetName =
      wb.SheetNames.find((n) => /ms-a01|ward/i.test(n) && !/note|content|info/i.test(n)) ||
      wb.SheetNames[wb.SheetNames.length - 1];
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], { header: 1, defval: "" });

    // Locate header row containing Geography code / Code
    let headerIdx = -1;
    let codeCol = -1;
    let nameCol = -1;
    let popCol = -1;

    for (let i = 0; i < Math.min(rows.length, 30); i++) {
      const r = rows[i].map((c) => String(c || "").toLowerCase().trim());
      const cIdx = r.findIndex((h) => h.includes("code"));
      const pIdx = r.findIndex((h) => h.includes("all usual residents") || h.includes("total population") || h === "all residents");
      if (cIdx >= 0 && pIdx >= 0) {
        headerIdx = i;
        codeCol = cIdx;
        popCol = pIdx;
        nameCol = r.findIndex((h) => h.includes("name") || h.includes("geography") || h.includes("label"));
        break;
      }
    }

    const outRows = ["geography_code,ward_name,population,owner_occupied_pct,degree_pct"];
    let count = 0;
    if (headerIdx >= 0) {
      for (const r of rows.slice(headerIdx + 1)) {
        const code = String(r[codeCol] || "").trim();
        const pop = Number(String(r[popCol] || "").replace(/,/g, ""));
        const name = nameCol >= 0 ? String(r[nameCol] || "").trim() : "";
        if (code.startsWith("N") && Number.isFinite(pop) && pop > 0) {
          outRows.push(`${code},"${name.replace(/"/g, '""')}",${Math.round(pop)},,`);
          count++;
        }
      }
    }

    if (count > 0) {
      fs.writeFileSync(niOut, outRows.join("\n") + "\n");
      console.log(`Wrote ${count} Northern Ireland ward/area rows to ${niOut}`);
    } else {
      console.warn(`Could not locate header/population columns in sheet "${sheetName}". Sheets:`, wb.SheetNames);
    }

    fs.unlinkSync(tmpXlsx);
    fs.unlinkSync(zipPath);
  } catch (err) {
    console.warn("Warning: Failed to parse NISRA ms-a01.xlsx:", err.message);
  }
} else {
  console.log("Skipping ni_wards.csv (already exists)");
}


// 2. Scotland: NRS Electoral Ward Population Estimates (.xlsx)
const scOut = path.join(CENSUS_DIR, "scotland_wards.csv");
if (forceRefresh || !fs.existsSync(scOut)) {
  try {
    const pageUrl = "https://www.nrscotland.gov.uk/publications/electoral-ward-population-estimates/";
    const html = await fetch(pageUrl).then((r) => r.text());
    const match = html.match(/href="([^"]+\.xlsx[^"]*)"/i);
    if (!match) throw new Error("Could not find .xlsx download link on NRS electoral ward page");

    const xlsxUrl = match[1].startsWith("http")
      ? match[1]
      : `https://www.nrscotland.gov.uk${match[1]}`;
    const tmpXlsx = path.join(CENSUS_DIR, "scotland-wards.xlsx");
    await downloadFile(xlsxUrl, tmpXlsx);

    const wb = XLSX.readFile(tmpXlsx);
    // Pick the most recent year sheet (e.g. "2021") or last numeric sheet
    const yearSheets = wb.SheetNames.filter((n) => /^20\d{2}$/.test(n.trim())).sort();
    const sheetName = yearSheets.length
      ? yearSheets[yearSheets.length - 1]
      : wb.SheetNames[wb.SheetNames.length - 1];
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], { header: 1, defval: "" });

    let headerIdx = -1;
    let codeCol = -1;
    let nameCol = -1;
    let popCol = -1;

    for (let i = 0; i < Math.min(rows.length, 30); i++) {
      const r = rows[i].map((c) => String(c || "").toLowerCase().trim());
      const cIdx = r.findIndex((h) => h.includes("code"));
      const pIdx = r.findIndex((h) => h === "all ages" || h.includes("total") || h.includes("all persons"));
      if (cIdx >= 0 && pIdx >= 0) {
        headerIdx = i;
        codeCol = cIdx;
        popCol = pIdx;
        nameCol = r.findIndex((h) => h.includes("ward name") || h.includes("electoral ward") || h.includes("area name") || h.includes("name"));
        break;
      }
    }

    const byCode = new Map();
    if (headerIdx >= 0) {
      for (const r of rows.slice(headerIdx + 1)) {
        const code = String(r[codeCol] || "").trim();
        if (!code.startsWith("S13")) continue;
        // If there is a Sex column, keep only "Persons" / "All" rows (or sum if already totalled)
        const pop = Number(String(r[popCol] || "").replace(/,/g, ""));
        const name = nameCol >= 0 ? String(r[nameCol] || "").trim() : "";
        if (Number.isFinite(pop) && pop > 0 && !byCode.has(code)) {
          byCode.set(code, { ward_name: name, population: Math.round(pop) });
        }
      }
    }

    if (byCode.size > 0) {
      const outRows = ["geography_code,ward_name,population,owner_occupied_pct,degree_pct"];
      for (const [code, d] of byCode.entries()) {
        outRows.push(`${code},"${d.ward_name.replace(/"/g, '""')}",${d.population},,`);
      }
      fs.writeFileSync(scOut, outRows.join("\n") + "\n");
      console.log(`Wrote ${byCode.size} Scotland ward rows (sheet "${sheetName}") to ${scOut}`);
    } else {
      console.warn(`Could not parse Scotland ward rows from sheet "${sheetName}". Sheets:`, wb.SheetNames);
    }

    fs.unlinkSync(tmpXlsx);
  } catch (err) {
    console.warn("Warning: Failed to fetch/parse NRS Scotland ward population:", err.message);
  }
} else {
  console.log("Skipping scotland_wards.csv (already exists)");
}
