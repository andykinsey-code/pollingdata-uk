import { PARTIES, PARTY_META, PARTY_COLORS, PARTY_NAMES, escXml } from "./parties.js";

/**
 * Generate a clean, responsive, self-contained SVG bar chart representing
 * a frozen-in-time projection snapshot.
 */
export function renderEmbedSvg({ constituency, dateLabel, projections }) {
  const title = `${constituency} — Projected Vote Share`;
  const subtitle = `Snapshot captured ${dateLabel} · pollingdata.uk`;
  const footerNote = "Source: pollingdata.uk (Static snapshot — will not change if projections update)";

  const topProjections = (projections || []).slice(0, 6);
  const maxShare = Math.max(40, ...topProjections.map((p) => p.share || 0));
  const maxAxis = Math.min(100, Math.ceil(maxShare / 10) * 10);

  const width = 800;
  const height = 450;
  const chartLeft = 190;
  const chartRight = 700;
  const chartWidth = chartRight - chartLeft;
  const chartTop = 110;
  const chartBottom = 380;
  const availableHeight = chartBottom - chartTop;

  const rowCount = Math.max(1, topProjections.length);
  const rowHeight = availableHeight / rowCount;
  const barHeight = Math.min(26, Math.max(16, rowHeight * 0.55));

  // Generate grid ticks (e.g. 0%, 20%, 40%, ...)
  const tickStep = maxAxis >= 60 ? 20 : 10;
  const ticks = [];
  for (let t = 0; t <= maxAxis; t += tickStep) {
    const x = chartLeft + (t / maxAxis) * chartWidth;
    ticks.push({ val: t, x });
  }

  const gridLinesSvg = ticks.map((t) => `
    <line x1="${t.x.toFixed(1)}" y1="${chartTop - 10}" x2="${t.x.toFixed(1)}" y2="${chartBottom}" stroke="#f1f5f9" stroke-width="1.2" stroke-dasharray="3 3"/>
    <text x="${t.x.toFixed(1)}" y="${chartTop - 16}" text-anchor="middle" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-size="11" font-weight="500" fill="#94a3b8">${t.val}%</text>
  `).join("");

  const rowsSvg = topProjections.map((p, idx) => {
    const yCenter = chartTop + idx * rowHeight + rowHeight / 2;
    const yBar = yCenter - barHeight / 2;
    const share = typeof p.share === "number" ? p.share : Number(p.share || 0);
    const barW = Math.max(4, (Math.max(0, share) / maxAxis) * chartWidth);
    const code = (p.party || "OTH").toUpperCase();
    const meta = PARTY_META[code] || PARTY_META.OTH;
    const partyColor = PARTY_COLORS[code] || meta.color || "#64748b";
    const partyName = p.name || meta.name || code;
    const shareText = `${share.toFixed(1)}%`;
    const textX = chartLeft + barW + 10;

    return `
    <g class="chart-row">
      <!-- Party Swatch & Name -->
      <circle cx="44" cy="${yCenter.toFixed(1)}" r="5.5" fill="${partyColor}"/>
      <text x="58" y="${(yCenter + 4.5).toFixed(1)}" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-size="13.5" font-weight="600" fill="#1e293b">${escXml(partyName)}</text>
      <!-- Vote Share Bar -->
      <rect x="${chartLeft}" y="${yBar.toFixed(1)}" width="${barW.toFixed(1)}" height="${barHeight}" rx="4" fill="${partyColor}"/>
      <!-- Share Label -->
      <text x="${textX.toFixed(1)}" y="${(yCenter + 5).toFixed(1)}" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-size="13" font-weight="700" fill="#0f172a">${shareText}</text>
    </g>`;
  }).join("");

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${escXml(title)}">
  <defs>
    <style>
      text { text-rendering: geometricPrecision; -webkit-font-smoothing: antialiased; }
    </style>
  </defs>
  <!-- Background Card -->
  <rect width="${width}" height="${height}" rx="12" fill="#ffffff" stroke="#e2e8f0" stroke-width="1.5"/>
  <rect x="0" y="0" width="${width}" height="5" rx="2.5" fill="#0284c7"/>

  <!-- Header -->
  <text x="36" y="44" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-size="21" font-weight="700" fill="#0f172a">${escXml(title)}</text>
  <text x="36" y="68" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-size="13" font-weight="500" fill="#64748b">${escXml(subtitle)}</text>
  <line x1="36" y1="84" x2="764" y2="84" stroke="#e2e8f0" stroke-width="1"/>

  <!-- Grid & Axes -->
  ${gridLinesSvg}

  <!-- Bars & Labels -->
  ${rowsSvg}

  <!-- Footer -->
  <line x1="36" y1="395" x2="764" y2="395" stroke="#e2e8f0" stroke-width="1"/>
  <text x="36" y="423" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-size="11.5" font-weight="500" fill="#64748b">${escXml(footerNote)}</text>
  <text x="764" y="423" text-anchor="end" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-size="11.5" font-weight="600" fill="#0284c7">pollingdata.uk</text>
</svg>`;
}

/**
 * Generate a deterministic short hash from slug + dateKey + sortedProjections
 */
export async function computeSnapshotHash(slug, dateKey, sortedProjections) {
  const raw = `${slug}|${dateKey}|${JSON.stringify(sortedProjections)}`;
  const encoder = new TextEncoder();
  const data = encoder.encode(raw);
  const hashBuf = await crypto.subtle.digest("SHA-256", data);
  const hashArr = Array.from(new Uint8Array(hashBuf));
  const hex = hashArr.map((b) => b.toString(16).padStart(2, "0")).join("");
  return hex.slice(0, 12);
}
