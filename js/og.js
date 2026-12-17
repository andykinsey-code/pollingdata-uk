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
  muted: "#64748b"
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

export function renderSimOgSvg({ scope, regVal, isRightPact, shares, seats, selectedSeat }) {
  let scopeTitle = "";
  let headline = "";
  let rows = [];
  let winPartyCode = "LAB";

  if (scope === "CONSTITUENCY" && selectedSeat) {
    scopeTitle = `${selectedSeat.name} (${selectedSeat.region})`;
    const localShares = { ...shares };
    if (isRightPact) {
      localShares.REF = Number(((localShares.REF || 0) + (localShares.CON || 0)).toFixed(1));
      localShares.CON = 0;
    }
    const sorted = PARTIES.map(p => [p, localShares[p] || 0]).sort((a, b) => b[1] - a[1]);
    winPartyCode = sorted[0][0];
    const margin = (sorted[0][1] - sorted[1][1]).toFixed(1);
    const isGain = winPartyCode !== selectedSeat.winner_2024;
    const winName = PARTY_META[winPartyCode]?.shortName || winPartyCode;
    const prevName = PARTY_META[selectedSeat.winner_2024]?.shortName || selectedSeat.winner_2024;
    headline = isGain
      ? `${winName} GAIN from ${prevName} (+${margin} pts)`
      : `${winName} HOLD (+${margin} pts)`;
    rows = sorted.slice(0, 5).map(([p, v]) => ({
      party: p,
      label: PARTY_META[p]?.shortName || p,
      valueText: `${v.toFixed(1)}%`,
      pct: v
    }));
  } else {
    const subset = scope === "REGION" ? seats.filter(s => seatMatchesRegion(s, regVal)) : seats;
    scopeTitle = scope === "REGION" ? `${regVal} (${subset.length} Seats)` : `UK National (${subset.length} Seats)`;
    const seatTally = Object.fromEntries(PARTIES.map(p => [p, 0]));
    for (const s of subset) {
      const simShares = simulateSeatShares(s, shares, isRightPact);
      const winP = PARTIES.reduce((best, p) => (simShares[p] > simShares[best] ? p : best), "LAB");
      seatTally[winP] += 1;
    }
    const sorted = PARTIES.map(p => [p, seatTally[p]]).sort((a, b) => b[1] - a[1]);
    winPartyCode = sorted[0][0];
    const topName = PARTY_META[winPartyCode]?.shortName || winPartyCode;
    const topSeats = sorted[0][1];
    if (scope === "NATIONAL") {
      const maj = topSeats - 325;
      headline = maj > 0
        ? `${topName} Majority (${topSeats} Seats, +${maj})`
        : `Hung Parliament — ${topName} Largest (${topSeats} Seats)`;
    } else {
      headline = `${topName} Largest in ${regVal} (${topSeats} of ${subset.length} Seats)`;
    }
    rows = sorted.slice(0, 5).map(([p, cnt]) => ({
      party: p,
      label: PARTY_META[p]?.shortName || p,
      valueText: `${cnt} seats`,
      pct: Math.min(100, (cnt / Math.max(1, subset.length)) * 140)
    }));
  }

  const isConstMode = scope === "CONSTITUENCY" && Boolean(selectedSeat);
  const barMaxW = 620;
  const valTextX = 915;
  const topAccent = isConstMode ? (PARTY_META[winPartyCode]?.color || THEME.accentBright) : THEME.accentBright;
  const svgAriaLabel = `${scopeTitle} custom UK General Election prediction: ${headline}`;
  const barStartY = isConstMode ? 248 : 258;
  const barStepY = isConstMode ? 60 : 56;

  const barsSvg = rows.map((r, i) => {
    const y = barStartY + i * barStepY;
    const barW = Math.max(16, Math.round((r.pct / 100) * barMaxW));
    const col = PARTY_META[r.party]?.color || THEME.accentBright;
    return `
      <text x="65" y="${y + 24}" fill="${THEME.onDark}" font-family="system-ui, -apple-system, sans-serif" font-size="21" font-weight="700">${escXml(r.label)}</text>
      <rect x="245" y="${y}" width="${barMaxW}" height="34" rx="6" fill="${THEME.navyMid}"/>
      <rect x="245" y="${y}" width="${barW}" height="34" rx="6" fill="${col}"/>
      <text x="${valTextX}" y="${y + 24}" fill="${THEME.white}" font-family="monospace" font-size="21" font-weight="800">${escXml(r.valueText)}</text>
    `;
  }).join("");

  let headerSvg = "";
  if (isConstMode) {
    const seatName = selectedSeat.name || "";
    const seatFontSize = seatName.length > 36 ? 34 : seatName.length > 26 ? 42 : 50;
    headerSvg = `
      <text x="65" y="60" fill="${THEME.accentBright}" font-family="system-ui, -apple-system, sans-serif" font-size="20" font-weight="800" letter-spacing="1">
        POLLINGDATA.UK • CONSTITUENCY PREDICTION
      </text>
      <text x="1135" y="60" text-anchor="end" fill="${THEME.onDarkLabel}" font-family="system-ui, -apple-system, sans-serif" font-size="20" font-weight="700">
        ${escXml((selectedSeat.region || "United Kingdom").toUpperCase())}
      </text>
      <text x="65" y="124" fill="${THEME.white}" font-family="system-ui, -apple-system, sans-serif" font-size="${seatFontSize}" font-weight="800">
        ${escXml(seatName)}
      </text>
      <rect x="65" y="148" width="12" height="38" rx="4" fill="${topAccent}"/>
      <text x="92" y="176" fill="${THEME.onDarkMuted}" font-family="system-ui, -apple-system, sans-serif" font-size="28" font-weight="700">
        ${escXml(headline)}
      </text>
      <line x1="65" y1="214" x2="1150" y2="214" stroke="${THEME.navyBorder}" stroke-width="2"/>`;
  } else {
    headerSvg = `
      <text x="65" y="78" fill="${THEME.accentBright}" font-family="system-ui, -apple-system, sans-serif" font-size="23" font-weight="800">
        POLLINGDATA.UK • CUSTOM ELECTION SIMULATION (${escXml(scopeTitle.toUpperCase())})
      </text>
      <text x="65" y="148" fill="${THEME.white}" font-family="system-ui, -apple-system, sans-serif" font-size="41" font-weight="800">
        ${escXml(headline)}
      </text>
      <line x1="65" y1="206" x2="1150" y2="206" stroke="${THEME.navyBorder}" stroke-width="2"/>`;
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630" role="img" aria-label="${escXml(svgAriaLabel)}">
    <title>${escXml(svgAriaLabel)}</title>
    <defs>
      <linearGradient id="simBg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${THEME.navy}"/>
        <stop offset="100%" stop-color="${THEME.navyMid}"/>
      </linearGradient>
    </defs>
    <rect width="1200" height="630" fill="url(#simBg)"/>
    <rect x="0" y="0" width="1200" height="10" fill="${topAccent}"/>
    ${headerSvg}
    ${barsSvg}
    <text x="65" y="592" fill="${THEME.subtle}" font-family="monospace" font-size="19">
      Simulate your own UK General Election result at pollingdata.uk/simulator (CC BY 4.0)
    </text>
  </svg>`;
}

export function renderConstituencyOgSvg(seat, rawSlug) {
  const title = seat ? seat.name : rawSlug.replace(/-/g, " ").replace(/\b\w/g, c => c.toUpperCase());
  const region = seat ? seat.region : "United Kingdom Constituency";
  const incMeta = seat ? PARTY_META[seat.winner_2024] : null;
  const inc = seat ? (incMeta?.pluralName || incMeta?.name || seat.winner_2024) : "—";
  const projCode = seat ? seat.models.COMBO.winner : "OTH";
  const projMeta = PARTY_META[projCode] || PARTY_META.OTH;
  const projDisplay = projMeta.pluralName || projMeta.name;
  const projShare = seat ? `${seat.models.COMBO.shares[projCode]}%` : "";
  const statusLine = seat
    ? (seat.models.COMBO.winner === seat.winner_2024
        ? `Projected ${projDisplay} Hold (${projShare})`
        : `Projected ${projDisplay} Gain from ${inc} (${projShare})`)
    : "Live Polling Projections & 1964–2024 Electoral Archive";
  const ogAriaLabel = `${title} (${region}) — ${statusLine}`;

  let barsSvg = "";
  if (seat && seat.models?.COMBO?.shares) {
    const sorted = Object.entries(seat.models.COMBO.shares).sort((a, b) => b[1] - a[1]).slice(0, 4);
    sorted.forEach(([p, pct], idx) => {
      const y = 355 + idx * 44;
      const w = Math.max(12, Math.round(pct * 8.5));
      const col = PARTY_META[p]?.color || THEME.muted;
      barsSvg += `
        <text x="80" y="${y + 20}" fill="${THEME.onDarkMuted}" font-family="monospace" font-size="22" font-weight="700">${escXml(p)}</text>
        <rect x="160" y="${y}" width="${w}" height="26" rx="5" fill="${col}"/>
        <text x="${175 + w}" y="${y + 20}" fill="${THEME.onDarkLabel}" font-family="monospace" font-size="22">${pct}%</text>
      `;
    });
  }

  const fontSize = title.length > 34 ? 44 : title.length > 24 ? 54 : 64;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630" role="img" aria-label="${escXml(ogAriaLabel)}">
    <title>${escXml(ogAriaLabel)}</title>
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${THEME.navy}"/>
        <stop offset="100%" stop-color="${THEME.navyMid}"/>
      </linearGradient>
    </defs>
    <rect width="1200" height="630" fill="url(#bg)"/>
    <rect x="0" y="0" width="1200" height="10" fill="${projMeta.color}"/>
    <rect x="80" y="54" width="38" height="38" rx="8" fill="${THEME.navyMid}" stroke="${THEME.accentBright}" stroke-width="2"/>
    <rect x="88" y="72" width="5" height="12" rx="1" fill="${PARTY_META.LAB.color}"/>
    <rect x="96" y="65" width="5" height="19" rx="1" fill="${PARTY_META.REF.color}"/>
    <rect x="104" y="69" width="5" height="15" rx="1" fill="${PARTY_META.LD.color}"/>
    <text x="132" y="83" fill="${THEME.white}" font-family="system-ui, -apple-system, sans-serif" font-size="30" font-weight="800">
      PollingData<tspan fill="${THEME.accentBright}">.uk</tspan>
    </text>
    <text x="1120" y="82" text-anchor="end" fill="${THEME.subtle}" font-family="system-ui, -apple-system, sans-serif" font-size="22">
      ${escXml(region)}
    </text>
    <text x="80" y="185" fill="${THEME.white}" font-family="system-ui, -apple-system, sans-serif" font-size="${fontSize}" font-weight="800">
      ${escXml(title)}
    </text>
    <rect x="80" y="220" width="16" height="44" rx="4" fill="${projMeta.color}"/>
    <text x="112" y="251" fill="${THEME.accentBright}" font-family="system-ui, -apple-system, sans-serif" font-size="30" font-weight="700">
      ${escXml(statusLine)}
    </text>
    <text x="112" y="288" fill="${THEME.subtle}" font-family="system-ui, -apple-system, sans-serif" font-size="22">
      2024 General Election Winner: ${escXml(inc)}
    </text>
    ${barsSvg}
    <text x="80" y="585" fill="${THEME.muted}" font-family="monospace" font-size="20">
      pollingdata.uk/constituency/${escXml(rawSlug)} • Multi-Model Forecast &amp; 1964–2024 Archive
    </text>
  </svg>`;
}
