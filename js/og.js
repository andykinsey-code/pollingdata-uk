import { PARTIES, PARTY_META, escXml } from "./parties.js";
import { seatMatchesRegion, simulateSeatShares } from "./simulate.js";

const THEME = {
  navy: "#0f172a",
  navyMid: "#1e293b",
  navyBorder: "#334155",
  accentBright: "#38bdf8",
  white: "#ffffff",
  onDark: "#f8fafc",
  onDarkMuted: "#e2e8f0",
  onDarkLabel: "#cbd5e1",
  subtle: "#94a3b8",
  muted: "#64748b",
  ink: "#0f172a",
  inkSub: "#1e293b",
  inkMuted: "#475569",
  rule: "#cbd5e1",
  ruleLight: "#e2e8f0"
};

export const FAVICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" role="img" aria-label="PollingData.uk icon">
  <title>PollingData.uk</title>
  <rect width="64" height="64" rx="14" fill="${THEME.navy}"/>
  <rect x="10" y="34" width="9" height="18" rx="2" fill="${PARTY_META.LAB.color}"/>
  <rect x="23" y="24" width="9" height="28" rx="2" fill="${PARTY_META.CON.color}"/>
  <rect x="36" y="16" width="9" height="36" rx="2" fill="${PARTY_META.REF.color}"/>
  <rect x="49" y="28" width="9" height="24" rx="2" fill="${PARTY_META.LD.color}"/>
  <circle cx="52" cy="14" r="5" fill="${THEME.accentBright}"/>
</svg>`;

function readablePartyColor(hex) {
  const h = String(hex || "").toUpperCase();
  if (h === "#FDF38E" || h === "#FEF08A") return "#854d0e";
  return hex || THEME.muted;
}

export function renderSimOgSvg({ scope, regVal, isRightPact, shares, seats, selectedSeat }) {
  const isConstMode = scope === "CONSTITUENCY" && Boolean(selectedSeat);

  if (isConstMode) {
    const localShares = { ...shares };
    if (isRightPact) {
      localShares.REF = Number(((localShares.REF || 0) + (localShares.CON || 0)).toFixed(1));
      localShares.CON = 0;
    }
    const sorted = PARTIES.map((p) => [p, localShares[p] || 0]).sort((a, b) => b[1] - a[1]);
    const topBars = sorted.slice(0, 4);
    const winCode = sorted[0][0];
    const winMeta = PARTY_META[winCode] || PARTY_META.OTH;
    const winShort = (winMeta.shortName || winCode).toUpperCase();
    const prevCode = selectedSeat.winner_2024;
    const prevShort = (PARTY_META[prevCode]?.shortName || prevCode || "").toUpperCase();
    const margin = (sorted[0][1] - (sorted[1]?.[1] || 0)).toFixed(1);
    const isGain = winCode !== prevCode;
    const calloutTop = isGain ? `${winShort} GAIN` : `${winShort} HOLD`;
    const calloutBot = isGain ? `FROM ${prevShort}` : `+${margin}% LEAD`;
    const calloutCol = readablePartyColor(winMeta.color);

    const chartLeft = 48;
    const chartRight = 1152;
    const chartW = chartRight - chartLeft;
    const baseY = 472;
    const maxBarH = 260;
    const maxPct = Math.max(50, ...topBars.map(([, v]) => v));
    const n = Math.max(1, topBars.length);
    const gap = 10;
    const barW = Math.floor((chartW - (n - 1) * gap) / n);

    const barsSvg = topBars.map(([p, v], i) => {
      const h = Math.max(12, Math.round((v / maxPct) * maxBarH));
      const x = chartLeft + i * (barW + gap);
      const y = baseY - h;
      const col = PARTY_META[p]?.color || THEME.muted;
      const textCol = readablePartyColor(col);
      const label = PARTY_META[p]?.shortName || p;
      const cx = x + barW / 2;
      return `
        <rect x="${x}" y="${y}" width="${barW}" height="${h}" fill="${col}"/>
        <text x="${cx}" y="${baseY + 48}" text-anchor="middle" fill="${textCol}" font-family="Impact, Haettenschweiler, Arial Narrow Bold, system-ui, sans-serif" font-size="40" font-weight="800">${v.toFixed(1)}%</text>
        <text x="${cx}" y="${baseY + 96}" text-anchor="middle" fill="${THEME.inkSub}" font-family="system-ui, -apple-system, sans-serif" font-size="26" font-weight="600">${escXml(label)}</text>
      `;
    }).join("");

    const seatName = selectedSeat.name || "Constituency";
    const seatFontSize = seatName.length > 34 ? 38 : seatName.length > 24 ? 46 : 54;
    const svgAriaLabel = `${seatName} custom projection: ${calloutTop} ${calloutBot}`;

    return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630" role="img" aria-label="${escXml(svgAriaLabel)}">
      <title>${escXml(svgAriaLabel)}</title>
      <rect width="1200" height="630" fill="${THEME.white}"/>
      <text x="48" y="84" fill="${THEME.ink}" font-family="Impact, Haettenschweiler, Arial Narrow Bold, system-ui, sans-serif" font-size="${seatFontSize}" font-weight="800">${escXml(seatName.toUpperCase())}</text>
      <text x="1152" y="72" text-anchor="end" fill="${THEME.ink}" font-family="system-ui, -apple-system, sans-serif" font-size="24" font-weight="500">Source: pollingdata.uk</text>
      <line x1="48" y1="108" x2="1152" y2="108" stroke="${THEME.ruleLight}" stroke-width="2"/>
      <text x="1152" y="170" text-anchor="end" fill="${calloutCol}" font-family="Impact, Haettenschweiler, Arial Narrow Bold, system-ui, sans-serif" font-size="44" font-weight="800">${escXml(calloutTop)}</text>
      <text x="1152" y="216" text-anchor="end" fill="${calloutCol}" font-family="Impact, Haettenschweiler, Arial Narrow Bold, system-ui, sans-serif" font-size="34" font-weight="800">${escXml(calloutBot)}</text>
      ${barsSvg}
      <line x1="${chartLeft}" y1="${baseY}" x2="${chartRight}" y2="${baseY}" stroke="${THEME.ink}" stroke-width="2.5"/>
      <line x1="${chartLeft}" y1="${baseY + 60}" x2="${chartRight}" y2="${baseY + 60}" stroke="${THEME.rule}" stroke-width="2"/>
    </svg>`;
  }

  // National or Region barchart style
  const subset = scope === "REGION" ? seats.filter((s) => seatMatchesRegion(s, regVal)) : seats;
  const seatTally = Object.fromEntries(PARTIES.map((p) => [p, 0]));
  for (const s of subset) {
    const simShares = simulateSeatShares(s, shares, isRightPact);
    const winP = PARTIES.reduce((best, p) => (simShares[p] > simShares[best] ? p : best), "LAB");
    seatTally[winP] += 1;
  }
  const sorted = PARTIES.map((p) => [p, seatTally[p]]).sort((a, b) => b[1] - a[1]);
  const top4 = sorted.slice(0, 4);
  const othersSeats = sorted.slice(4).reduce((acc, [, cnt]) => acc + cnt, 0);
  const bars = [...top4, ["OTH", othersSeats]];

  const winCode = sorted[0][0];
  const winMeta = PARTY_META[winCode] || PARTY_META.OTH;
  const winShort = (winMeta.shortName || winCode).toUpperCase();
  const topSeats = sorted[0][1];
  const calloutCol = readablePartyColor(winMeta.color);

  const isNational = scope === "NATIONAL";
  const headerTitle = isNational ? "HOUSE OF COMMONS PROJECTION" : `${String(regVal || "REGION").toUpperCase()} PROJECTION`;
  const majThreshold = isNational ? 326 : Math.floor(subset.length / 2) + 1;
  const diff = topSeats - majThreshold;
  const calloutTop = diff >= 0 ? `${winShort} MAJORITY` : `${winShort} ${Math.abs(diff)} SEATS`;
  const calloutBot = diff >= 0 ? `OF ${diff}` : "SHORT OF A MAJORITY";
  const svgAriaLabel = `${headerTitle}: ${calloutTop} ${calloutBot}`;

  const chartLeft = 48;
  const chartRight = 1152;
  const chartW = chartRight - chartLeft;
  const baseY = 472;
  const majY = 186;
  const maxRef = Math.max(majThreshold, topSeats);
  const pxPerSeat = (baseY - majY) / maxRef;
  const n = bars.length;
  const barW = Math.floor(chartW / n);

  const barsSvg = bars.map(([p, cnt], i) => {
    const h = Math.max(8, Math.round(cnt * pxPerSeat));
    const x = chartLeft + i * barW;
    const y = baseY - h;
    const col = p === "OTH" ? "#9CA3AF" : (PARTY_META[p]?.color || "#9CA3AF");
    const textCol = readablePartyColor(col);
    const label = p === "OTH" ? "Others" : (PARTY_META[p]?.shortName || p);
    const cx = x + barW / 2;
    return `
      <rect x="${x}" y="${y}" width="${barW}" height="${h}" fill="${col}"/>
      <text x="${cx}" y="${baseY + 48}" text-anchor="middle" fill="${textCol}" font-family="Impact, Haettenschweiler, Arial Narrow Bold, system-ui, sans-serif" font-size="42" font-weight="800">${cnt}</text>
      <text x="${cx}" y="${baseY + 96}" text-anchor="middle" fill="${THEME.inkSub}" font-family="system-ui, -apple-system, sans-serif" font-size="26" font-weight="600">${escXml(label)}</text>
    `;
  }).join("");

  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630" role="img" aria-label="${escXml(svgAriaLabel)}">
    <title>${escXml(svgAriaLabel)}</title>
    <rect width="1200" height="630" fill="${THEME.white}"/>
    <text x="48" y="84" fill="${THEME.ink}" font-family="Impact, Haettenschweiler, Arial Narrow Bold, system-ui, sans-serif" font-size="52" font-weight="800">${escXml(headerTitle)}</text>
    <text x="1152" y="72" text-anchor="end" fill="${THEME.ink}" font-family="system-ui, -apple-system, sans-serif" font-size="24" font-weight="500">Source: pollingdata.uk</text>
    <text x="48" y="${majY - 14}" fill="${THEME.ink}" font-family="system-ui, -apple-system, sans-serif" font-size="30" font-weight="500">majority (${majThreshold})</text>
    <line x1="48" y1="${majY}" x2="1152" y2="${majY}" stroke="${THEME.ink}" stroke-width="2" stroke-dasharray="10,10"/>
    <text x="1144" y="${majY + 62}" text-anchor="end" fill="${calloutCol}" font-family="Impact, Haettenschweiler, Arial Narrow Bold, system-ui, sans-serif" font-size="48" font-weight="800">${escXml(calloutTop)}</text>
    <text x="1144" y="${majY + 114}" text-anchor="end" fill="${calloutCol}" font-family="Impact, Haettenschweiler, Arial Narrow Bold, system-ui, sans-serif" font-size="48" font-weight="800">${escXml(calloutBot)}</text>
    ${barsSvg}
    <line x1="${chartLeft}" y1="${baseY}" x2="${chartRight}" y2="${baseY}" stroke="${THEME.ink}" stroke-width="2.5"/>
    <line x1="${chartLeft}" y1="${baseY + 60}" x2="${chartRight}" y2="${baseY + 60}" stroke="${THEME.rule}" stroke-width="2"/>
  </svg>`;
}

export function renderConstituencyOgSvg(seat, rawSlug) {
  const title = seat ? seat.name : rawSlug.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
  const incCode = seat ? seat.winner_2024 : "";
  const incMeta = seat ? PARTY_META[incCode] : null;
  const incShort = incMeta?.shortName || incCode || "";
  const projCode = seat ? seat.models.COMBO.winner : "OTH";
  const projMeta = PARTY_META[projCode] || PARTY_META.OTH;
  const projShort = (projMeta.shortName || projCode).toUpperCase();
  const projCol = readablePartyColor(projMeta.color);

  const sorted = seat && seat.models?.COMBO?.shares
    ? Object.entries(seat.models.COMBO.shares).sort((a, b) => b[1] - a[1]).slice(0, 4)
    : [];

  const margin = sorted.length >= 2 ? (sorted[0][1] - sorted[1][1]).toFixed(1) : "";
  const isGain = seat && projCode !== incCode;
  const calloutTop = seat ? (isGain ? `${projShort} GAIN` : `${projShort} HOLD`) : "CONSTITUENCY";
  const calloutBot = seat ? (isGain ? `FROM ${incShort.toUpperCase()}` : (margin ? `+${margin}% LEAD` : "")) : "PROJECTION";
  const ogAriaLabel = `${title} — ${calloutTop} ${calloutBot}`;

  const chartLeft = 48;
  const chartRight = 1152;
  const chartW = chartRight - chartLeft;
  const baseY = 472;
  const maxBarH = 260;
  const maxPct = Math.max(50, ...sorted.map(([, pct]) => pct));

  let barsSvg = "";
  if (sorted.length > 0) {
    const n = sorted.length;
    const gap = 10;
    const barW = Math.floor((chartW - (n - 1) * gap) / n);
    barsSvg = sorted.map(([p, pct], idx) => {
      const h = Math.max(12, Math.round((pct / maxPct) * maxBarH));
      const x = chartLeft + idx * (barW + gap);
      const y = baseY - h;
      const col = PARTY_META[p]?.color || THEME.muted;
      const textCol = readablePartyColor(col);
      const label = PARTY_META[p]?.shortName || p;
      const cx = x + barW / 2;
      return `
        <rect x="${x}" y="${y}" width="${barW}" height="${h}" fill="${col}"/>
        <text x="${cx}" y="${baseY + 48}" text-anchor="middle" fill="${textCol}" font-family="Impact, Haettenschweiler, Arial Narrow Bold, system-ui, sans-serif" font-size="40" font-weight="800">${Number(pct).toFixed(1)}%</text>
        <text x="${cx}" y="${baseY + 96}" text-anchor="middle" fill="${THEME.inkSub}" font-family="system-ui, -apple-system, sans-serif" font-size="26" font-weight="600">${escXml(label)}</text>
      `;
    }).join("");
  }

  const fontSize = title.length > 34 ? 38 : title.length > 24 ? 46 : 54;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630" role="img" aria-label="${escXml(ogAriaLabel)}">
    <title>${escXml(ogAriaLabel)}</title>
    <rect width="1200" height="630" fill="${THEME.white}"/>
    <text x="48" y="84" fill="${THEME.ink}" font-family="Impact, Haettenschweiler, Arial Narrow Bold, system-ui, sans-serif" font-size="${fontSize}" font-weight="800">${escXml(title.toUpperCase())}</text>
    <text x="1152" y="72" text-anchor="end" fill="${THEME.ink}" font-family="system-ui, -apple-system, sans-serif" font-size="24" font-weight="500">Source: pollingdata.uk</text>
    <line x1="48" y1="108" x2="1152" y2="108" stroke="${THEME.ruleLight}" stroke-width="2"/>
    <text x="1152" y="170" text-anchor="end" fill="${projCol}" font-family="Impact, Haettenschweiler, Arial Narrow Bold, system-ui, sans-serif" font-size="44" font-weight="800">${escXml(calloutTop)}</text>
    ${calloutBot ? `<text x="1152" y="216" text-anchor="end" fill="${projCol}" font-family="Impact, Haettenschweiler, Arial Narrow Bold, system-ui, sans-serif" font-size="34" font-weight="800">${escXml(calloutBot)}</text>` : ""}
    ${barsSvg}
    <line x1="${chartLeft}" y1="${baseY}" x2="${chartRight}" y2="${baseY}" stroke="${THEME.ink}" stroke-width="2.5"/>
    <line x1="${chartLeft}" y1="${baseY + 60}" x2="${chartRight}" y2="${baseY + 60}" stroke="${THEME.rule}" stroke-width="2"/>
  </svg>`;
}
