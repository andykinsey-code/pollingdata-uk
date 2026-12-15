const PARTIES = ["LAB", "CON", "REF", "LD", "GRN", "SNP", "PC", "OTH"];

const PARTY_META = {
  LAB: { name: "Labour", shortName: "Labour", color: "#dc2626" },
  CON: { name: "Conservatives", shortName: "Conservatives", color: "#1d4ed8" },
  REF: { name: "Reform UK", shortName: "Reform UK", color: "#06b6d4" },
  LD:  { name: "Liberal Democrats", shortName: "Lib Dems", color: "#f59e0b" },
  GRN: { name: "Green Party", shortName: "Greens", color: "#059669" },
  SNP: { name: "SNP", shortName: "SNP", color: "#eab308" },
  PC:  { name: "Plaid Cymru", shortName: "Plaid Cymru", color: "#15803d" },
  OTH: { name: "Others", shortName: "Others", color: "#64748b" }
};

const NAT_2024 = {
  LAB: 33.7, CON: 23.7, REF: 14.3, LD: 12.2,
  GRN: 6.4, SNP: 2.5, PC: 0.7, OTH: 6.5
};

const PAGE_CSP =
  "default-src 'self'; " +
  "script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net https://unpkg.com https://www.googletagmanager.com https://*.googletagmanager.com https://static.cloudflareinsights.com; " +
  "style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net https://unpkg.com; " +
  "font-src 'self' data:; " +
  "img-src 'self' data: blob: https://members-api.parliament.uk https://tiles.openfreemap.org https://*.openfreemap.org https://*.basemaps.cartocdn.com https://www.google-analytics.com https://*.google-analytics.com https://*.googletagmanager.com; " +
  "connect-src 'self' https://tiles.openfreemap.org https://*.openfreemap.org https://*.basemaps.cartocdn.com https://cdn.jsdelivr.net https://unpkg.com https://members-api.parliament.uk https://hansard-api.parliament.uk https://commonsvotes-api.parliament.uk https://www.google-analytics.com https://*.google-analytics.com https://*.analytics.google.com https://*.googletagmanager.com https://cloudflareinsights.com https://*.cloudflareinsights.com; " +
  "worker-src 'self' blob:; " +
  "object-src 'none'; " +
  "base-uri 'self'; " +
  "frame-ancestors 'none';";

const SVG_CSP = "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none';";

const FAVICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" role="img" aria-label="PollingData.uk icon">
  <title>PollingData.uk</title>
  <rect width="64" height="64" rx="14" fill="#0f172a"/>
  <rect x="10" y="34" width="9" height="18" rx="2" fill="#dc2626"/>
  <rect x="23" y="24" width="9" height="28" rx="2" fill="#1d4ed8"/>
  <rect x="36" y="16" width="9" height="36" rx="2" fill="#06b6d4"/>
  <rect x="49" y="28" width="9" height="24" rx="2" fill="#f59e0b"/>
  <circle cx="52" cy="14" r="5" fill="#38bdf8"/>
</svg>`;

function logError(context, err, extra = {}) {
  console.error(JSON.stringify({
    level: "error",
    context,
    message: err instanceof Error ? err.message : String(err),
    ...extra
  }));
}

function escXml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function withSecurityHeaders(response, isSvg = false) {
  const headers = new Headers(response.headers);
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("X-Frame-Options", "DENY");
  headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  headers.set("Content-Security-Policy", isSvg ? SVG_CSP : PAGE_CSP);
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers
  });
}

async function resolveSecretValue(secretBinding) {
  if (!secretBinding) return "";
  if (typeof secretBinding === "string") return secretBinding;
  if (typeof secretBinding.get === "function") {
    try {
      return (await secretBinding.get()) || "";
    } catch (err) {
      logError("secrets_store_get", err);
      return "";
    }
  }
  return "";
}

async function verifySecretToken(provided, expectedSecret) {
  if (!provided || !expectedSecret) return false;
  const cleanProvided = String(provided).trim();
  if (!cleanProvided) return false;
  const enc = new TextEncoder();
  const [aHash, bHash] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(cleanProvided)),
    crypto.subtle.digest("SHA-256", enc.encode(String(expectedSecret)))
  ]);
  return crypto.subtle.timingSafeEqual(aHash, bHash);
}

async function verifyWarmRequest(request, url, secretBinding) {
  const expectedSecret = await resolveSecretValue(secretBinding);
  if (!expectedSecret) return false;
  const queryKey = url.searchParams.get("key");
  if (queryKey && await verifySecretToken(queryKey, expectedSecret)) {
    return true;
  }
  const authHeader = request.headers.get("Authorization") || "";
  if (authHeader.startsWith("Bearer ")) {
    return verifySecretToken(authHeader.slice(7), expectedSecret);
  }
  return false;
}

function hasMpData(b) {
  return Boolean(b && ((b.contacts && b.contacts.length) || (b.speeches && b.speeches.length) || (b.votes && b.votes.length)));
}

function hasMpChanged(prev, next) {
  if (!hasMpData(next)) return false;
  if (!hasMpData(prev)) return true;
  return (
    JSON.stringify(prev.contacts || []) !== JSON.stringify(next.contacts || []) ||
    JSON.stringify(prev.speeches || []) !== JSON.stringify(next.speeches || []) ||
    JSON.stringify(prev.votes || []) !== JSON.stringify(next.votes || [])
  );
}

async function fetchSingleMpBundle(memberId) {
  const id = String(memberId).replace(/[^0-9]/g, "");
  if (!id) return null;

  const headers = {
    "User-Agent": "Mozilla/5.0 (compatible; PollingDataUK/1.0)",
    "Accept": "application/json"
  };

  const [contactRes, speechRes, voteRes] = await Promise.all([
    fetch(`https://members-api.parliament.uk/api/Members/${id}/Contact`, { headers })
      .then(r => (r.ok ? r.json() : null))
      .catch(err => { logError("parliament_contact_fetch", err, { memberId: id }); return null; }),
    fetch(`https://hansard-api.parliament.uk/search/contributions/Spoken.json?memberId=${id}&take=5`, { headers })
      .then(r => (r.ok ? r.json() : null))
      .catch(err => { logError("hansard_fetch", err, { memberId: id }); return null; }),
    fetch(`https://commonsvotes-api.parliament.uk/data/divisions.json/membervoting?queryParameters.memberId=${id}&queryParameters.take=5`, { headers })
      .then(r => (r.ok ? r.json() : null))
      .catch(err => { logError("commonsvotes_fetch", err, { memberId: id }); return null; })
  ]);

  const rawContacts = contactRes && Array.isArray(contactRes.value) ? contactRes.value : [];
  const contacts = rawContacts.map(c => {
    const rawLines = [c.line1, c.line2, c.line3, c.line4, c.line5].filter(Boolean).map(l => String(l).trim());
    const urlLine = rawLines.find(l => /^(https?:\/\/|www\.)/i.test(l));
    let site = c.website ? String(c.website).trim() : (c.isWebAddress && rawLines[0] ? rawLines[0] : (urlLine || ""));
    if (site && !/^https?:\/\//i.test(site)) {
      site = "https://" + site;
    }
    const addressLines = c.isWebAddress
      ? []
      : rawLines.filter(l => !/^(https?:\/\/|www\.)/i.test(l));
    if (c.postcode && !c.isWebAddress) addressLines.push(String(c.postcode).trim());
    return {
      type: c.type || "Office",
      email: c.email || "",
      phone: c.phone || "",
      website: site,
      address: addressLines.join(", ")
    };
  });

  const rawSpeeches = speechRes && Array.isArray(speechRes.Results) ? speechRes.Results : [];
  const speeches = rawSpeeches.slice(0, 5).map(s => ({
    title: s.DebateSection || s.Title || (s.ContributionText ? String(s.ContributionText).slice(0, 90) + "…" : "Commons Debate"),
    date: s.SittingDate ? String(s.SittingDate).slice(0, 10) : "",
    extId: s.ContributionExtId || ""
  }));

  const rawVotes = Array.isArray(voteRes) ? voteRes : [];
  const votes = rawVotes.slice(0, 5).map(v => {
    const d = v.PublishedDivision || {};
    return {
      divisionId: d.DivisionId || "",
      title: d.Title || "Commons Division",
      date: d.Date ? String(d.Date).slice(0, 10) : "",
      aye: Boolean(v.MemberVotedAye)
    };
  });

  return {
    memberId: id,
    updatedAt: new Date().toISOString(),
    contacts,
    speeches,
    votes
  };
}

async function refreshMpShard(env, scheduledTime, explicitShard = null) {
  if (!env.MP_CACHE || !env.ASSETS) return 0;
  const parlResp = await env.ASSETS.fetch(new Request("https://pollingdata.uk/data/parliament_meta.json"));
  if (!parlResp.ok) return 0;
  const parlData = await parlResp.json();

  const records = Array.isArray(parlData) ? parlData : Object.values(parlData);
  const memberIds = [];
  const seen = new Set();
  for (const mp of records) {
    if (!mp) continue;
    let mid = mp.mp_id || mp.member_id ? String(mp.mp_id || mp.member_id) : "";
    if (!mid && mp.parliament_url) {
      const match = String(mp.parliament_url).match(/\/member\/(\d+)/i);
      if (match) mid = match[1];
    }
    if (mid && !seen.has(mid)) {
      seen.add(mid);
      memberIds.push(mid);
    }
  }

  const hourBucket = explicitShard !== null
    ? (Number(explicitShard) % 4)
    : (Math.floor(new Date(scheduledTime || Date.now()).getUTCHours() / 6) % 4);
  const shard = memberIds.filter((_, idx) => idx % 4 === hourBucket);

  for (let i = 0; i < shard.length; i += 5) {
    const batch = shard.slice(i, i + 5);
    await Promise.all(batch.map(async mid => {
      const bundle = await fetchSingleMpBundle(mid);
      if (hasMpData(bundle)) {
        let prev = null;
        try {
          const rawPrev = await env.MP_CACHE.get(`mp:${mid}`);
          if (rawPrev) prev = JSON.parse(rawPrev);
        } catch (err) {
          logError("mp_cache_parse", err, { memberId: mid });
        }
        if (hasMpChanged(prev, bundle)) {
          await env.MP_CACHE.put(`mp:${mid}`, JSON.stringify(bundle), { expirationTtl: 2592000 });
        }
      }
    }));
  }
  return shard.length;
}

async function getAllSeats(env, origin) {
  try {
    const res = await env.ASSETS.fetch(new Request(`${origin}/data/output/seats.json`));
    if (res.ok) return await res.json();
  } catch (err) {
    logError("fetch_seats_json", err);
  }
  return [];
}

async function getSeatBySlug(env, origin, slug) {
  const seats = await getAllSeats(env, origin);
  return seats.find(s => s.slug === slug || s.id === slug) || null;
}

async function getParliamentMetaBySlug(env, origin, slug) {
  try {
    const res = await env.ASSETS.fetch(new Request(`${origin}/data/parliament_meta.json`));
    if (res.ok) {
      const meta = await res.json();
      return meta[slug] || null;
    }
  } catch (err) {
    logError("fetch_parliament_meta", err, { slug });
  }
  return null;
}

function seatMatchesRegion(s, regVal) {
  if (regVal === "England") return !["Scotland", "Wales", "Northern Ireland"].includes(s.region);
  return s.region === regVal;
}

function simulateSeatShares(seat, targetShares, isRightPact) {
  const out = {};
  for (const p of PARTIES) {
    const base = seat.baseline_2024?.[p] || 0;
    const natBase = NAT_2024[p] || 1;
    const natTarget = targetShares[p] ?? 0;
    const uns = Math.max(0, base + (natTarget - natBase));
    const rps = natTarget >= natBase && natBase > 0
      ? base * (natTarget / natBase)
      : base * (1 - ((natBase - natTarget) / Math.max(natBase, 1)));
    out[p] = (uns + rps) / 2;
  }
  if (isRightPact) {
    out.REF = (out.REF || 0) + (out.CON || 0);
    out.CON = 0;
  }
  const sum = PARTIES.reduce((a, p) => a + out[p], 0) || 1;
  for (const p of PARTIES) {
    out[p] = Number(((out[p] / sum) * 100).toFixed(1));
  }
  return out;
}

async function renderDynamicSimOgSvg(env, url) {
  const sp = url.searchParams;
  const rawScope = (sp.get("scope") || "NATIONAL").toUpperCase();
  const scope = ["NATIONAL", "REGION", "CONSTITUENCY"].includes(rawScope) ? rawScope : "NATIONAL";
  const isRightPact = sp.get("pact") === "1";

  let defaultShares = { ...NAT_2024 };
  try {
    const natRes = await env.ASSETS.fetch(new Request(`${url.origin}/data/output/national.json`));
    if (natRes.ok) {
      const nat = await natRes.json();
      if (nat?.polling_average) defaultShares = { ...defaultShares, ...nat.polling_average };
    }
  } catch (err) {
    logError("sim_og_national_fetch", err);
  }

  const seats = await getAllSeats(env, url.origin);
  const seatSlug = sp.get("seat") || "";
  const selectedSeat = scope === "CONSTITUENCY"
    ? (seats.find(s => s.slug === seatSlug || s.id === seatSlug) || seats[0] || null)
    : null;

  const shares = scope === "CONSTITUENCY" && selectedSeat?.models?.COMBO?.shares
    ? { ...selectedSeat.models.COMBO.shares }
    : { ...defaultShares };

  for (const p of PARTIES) {
    if (sp.has(p)) {
      const val = parseFloat(sp.get(p));
      if (!Number.isNaN(val)) {
        shares[p] = Math.max(0, Math.min(100, val));
      }
    }
  }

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
    const regVal = sp.get("region") || "England";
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
  const topAccent = isConstMode ? (PARTY_META[winPartyCode]?.color || "#38bdf8") : "#38bdf8";
  const svgAriaLabel = `${scopeTitle} custom UK General Election prediction: ${headline}`;
  const barStartY = isConstMode ? 248 : 258;
  const barStepY = isConstMode ? 60 : 56;

  const barsSvg = rows.map((r, i) => {
    const y = barStartY + i * barStepY;
    const barW = Math.max(16, Math.round((r.pct / 100) * barMaxW));
    const col = PARTY_META[r.party]?.color || "#38bdf8";
    return `
      <text x="65" y="${y + 24}" fill="#f8fafc" font-family="system-ui, -apple-system, sans-serif" font-size="21" font-weight="700">${escXml(r.label)}</text>
      <rect x="245" y="${y}" width="${barMaxW}" height="34" rx="6" fill="#1e293b"/>
      <rect x="245" y="${y}" width="${barW}" height="34" rx="6" fill="${col}"/>
      <text x="${valTextX}" y="${y + 24}" fill="#ffffff" font-family="monospace" font-size="21" font-weight="800">${escXml(r.valueText)}</text>
    `;
  }).join("");

  let headerSvg = "";
  if (isConstMode) {
    const seatName = selectedSeat.name || "";
    const seatFontSize = seatName.length > 36 ? 34 : seatName.length > 26 ? 42 : 50;
    headerSvg = `
      <text x="65" y="60" fill="#38bdf8" font-family="system-ui, -apple-system, sans-serif" font-size="20" font-weight="800" letter-spacing="1">
        POLLINGDATA.UK • CONSTITUENCY PREDICTION
      </text>
      <text x="1135" y="60" text-anchor="end" fill="#cbd5e1" font-family="system-ui, -apple-system, sans-serif" font-size="20" font-weight="700">
        ${escXml((selectedSeat.region || "United Kingdom").toUpperCase())}
      </text>
      <text x="65" y="124" fill="#ffffff" font-family="system-ui, -apple-system, sans-serif" font-size="${seatFontSize}" font-weight="800">
        ${escXml(seatName)}
      </text>
      <rect x="65" y="148" width="12" height="38" rx="4" fill="${topAccent}"/>
      <text x="92" y="176" fill="#e2e8f0" font-family="system-ui, -apple-system, sans-serif" font-size="28" font-weight="700">
        ${escXml(headline)}
      </text>
      <line x1="65" y1="214" x2="1150" y2="214" stroke="#334155" stroke-width="2"/>`;
  } else {
    headerSvg = `
      <text x="65" y="78" fill="#38bdf8" font-family="system-ui, -apple-system, sans-serif" font-size="23" font-weight="800">
        POLLINGDATA.UK • CUSTOM ELECTION SIMULATION (${escXml(scopeTitle.toUpperCase())})
      </text>
      <text x="65" y="148" fill="#ffffff" font-family="system-ui, -apple-system, sans-serif" font-size="41" font-weight="800">
        ${escXml(headline)}
      </text>
      <line x1="65" y1="206" x2="1150" y2="206" stroke="#334155" stroke-width="2"/>`;
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630" role="img" aria-label="${escXml(svgAriaLabel)}">
    <title>${escXml(svgAriaLabel)}</title>
    <defs>
      <linearGradient id="simBg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#0f172a"/>
        <stop offset="100%" stop-color="#1e293b"/>
      </linearGradient>
    </defs>
    <rect width="1200" height="630" fill="url(#simBg)"/>
    <rect x="0" y="0" width="1200" height="10" fill="${topAccent}"/>
    ${headerSvg}
    ${barsSvg}
    <text x="65" y="592" fill="#94a3b8" font-family="monospace" font-size="19">
      Simulate your own UK General Election result at pollingdata.uk/simulator (CC BY 4.0)
    </text>
  </svg>`;
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (path === "/favicon.svg" || path === "/favicon.ico") {
      return withSecurityHeaders(new Response(FAVICON_SVG, {
        headers: {
          "Content-Type": "image/svg+xml; charset=utf-8",
          "Cache-Control": "public, max-age=86400"
        }
      }), true);
    }

    if (path === "/llms.txt") {
      let summaryLine = "Live UK constituency polling projections across 650 seats.";
      try {
        const natRes = await env.ASSETS.fetch(new Request(`${url.origin}/data/output/national.json`));
        if (natRes.ok) {
          const nat = await natRes.json();
          summaryLine = nat.macro_commentary || summaryLine;
        }
      } catch (err) {
        logError("llms_txt_national_fetch", err);
      }
      const llms = `# PollingData.uk
> UK Constituency Polling Projections, Multi-Model Confidence Ranges & General Election Archive (1964–Present)

## Latest National Projection Summary
${summaryLine}

## Core Pages & Machine-Readable Endpoints
- Homepage & 650-Seat Explorer: https://pollingdata.uk/
- Interactive Seat Simulator & Swingometer: https://pollingdata.uk/simulator
- Interactive 650-Seat Hex & Boundary Maps: https://pollingdata.uk/maps
- Voter Breakdown (Gender, Age, 2024 Vote, Social Grade, Region): https://pollingdata.uk/voter-breakdown
- Full BPC Poll Archive & Source Weights: https://pollingdata.uk/poll-archive
- Constituency Profile Template: https://pollingdata.uk/constituency/{slug}
- National Projection JSON: https://pollingdata.uk/data/output/national.json
- All 650 Constituencies JSON: https://pollingdata.uk/data/output/seats.json
- Sitemap: https://pollingdata.uk/sitemap.xml
`;
      return withSecurityHeaders(new Response(llms, {
        headers: {
          "Content-Type": "text/plain; charset=utf-8",
          "Cache-Control": "public, max-age=1800"
        }
      }));
    }

    if (path === "/voter-breakdown" || path === "/voter-breakdown/") {
      const res = await env.ASSETS.fetch(new Request(`${url.origin}/voter-breakdown.html`));
      return withSecurityHeaders(new Response(res.body, {
        status: res.status,
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "public, max-age=600"
        }
      }));
    }

    if (path === "/poll-archive" || path === "/poll-archive/") {
      const res = await env.ASSETS.fetch(new Request(`${url.origin}/poll-archive.html`));
      return withSecurityHeaders(new Response(res.body, {
        status: res.status,
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "public, max-age=600"
        }
      }));
    }

    if (path === "/api/mp-warm") {
      const isLocalDev = url.hostname === "localhost" || url.hostname === "127.0.0.1";
      const isAuthorized = isLocalDev || await verifyWarmRequest(request, url, env.WARM_TOKEN);
      if (!isAuthorized) {
        return withSecurityHeaders(new Response(JSON.stringify({ error: "Unauthorized" }), {
          status: 401,
          headers: {
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": "no-store"
          }
        }));
      }
      const shardParam = url.searchParams.get("shard");
      const shardIdx = shardParam !== null ? Math.max(0, Math.min(3, parseInt(shardParam, 10) || 0)) : 0;
      const warmedCount = await refreshMpShard(env, Date.now(), shardIdx);
      return withSecurityHeaders(new Response(JSON.stringify({ ok: true, warmedShard: shardIdx, warmedCount, totalShards: 4 }), {
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store"
        }
      }));
    }

    if (path.startsWith("/api/mp/")) {
      const mid = path.replace("/api/mp/", "").replace(/[^0-9]/g, "");
      if (!mid) {
        return withSecurityHeaders(new Response(JSON.stringify({ error: "Invalid member ID" }), {
          status: 400,
          headers: { "Content-Type": "application/json; charset=utf-8" }
        }));
      }
      let parsedCached = null;
      if (env.MP_CACHE) {
        const cached = await env.MP_CACHE.get(`mp:${mid}`);
        if (cached) {
          try {
            parsedCached = JSON.parse(cached);
          } catch (err) {
            logError("mp_api_cache_parse", err, { memberId: mid });
          }
        }
        if (parsedCached && (parsedCached.contacts?.length || parsedCached.speeches?.length || parsedCached.votes?.length)) {
          return withSecurityHeaders(new Response(cached, {
            headers: {
              "Content-Type": "application/json; charset=utf-8",
              "Cache-Control": "public, max-age=3600",
              "X-Cache": "HIT"
            }
          }));
        }
      }
      const fresh = await fetchSingleMpBundle(mid);
      const bodyStr = JSON.stringify(fresh || { memberId: mid, contacts: [], speeches: [], votes: [] });
      if (env.MP_CACHE && hasMpData(fresh) && hasMpChanged(parsedCached, fresh) && ctx && typeof ctx.waitUntil === "function") {
        ctx.waitUntil(env.MP_CACHE.put(`mp:${mid}`, bodyStr, { expirationTtl: 2592000 }));
      }
      return withSecurityHeaders(new Response(bodyStr, {
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "public, max-age=3600",
          "X-Cache": "MISS-POPULATED"
        }
      }));
    }

    if (path.startsWith("/og/")) {
      const rawSlug = decodeURIComponent(path.slice(4)).replace(/\.svg$|\.png$/i, "");
      if (rawSlug.toLowerCase() === "sim") {
        const simSvg = await renderDynamicSimOgSvg(env, url);
        return withSecurityHeaders(new Response(simSvg, {
          headers: {
            "Content-Type": "image/svg+xml; charset=utf-8",
            "Cache-Control": "public, max-age=1800"
          }
        }), true);
      }

      const seat = await getSeatBySlug(env, url.origin, rawSlug);
      const title = seat ? seat.name : rawSlug.replace(/-/g, " ").replace(/\b\w/g, c => c.toUpperCase());
      const region = seat ? seat.region : "United Kingdom Constituency";
      const inc = seat ? (PARTY_META[seat.winner_2024]?.name || seat.winner_2024) : "—";
      const projCode = seat ? seat.models.COMBO.winner : "OTH";
      const projMeta = PARTY_META[projCode] || PARTY_META.OTH;
      const projShare = seat ? `${seat.models.COMBO.shares[projCode]}%` : "";
      const statusLine = seat
        ? (seat.models.COMBO.winner === seat.winner_2024
            ? `Projected ${projMeta.name} Hold (${projShare})`
            : `Projected ${projMeta.name} Gain from ${inc} (${projShare})`)
        : "Live Polling Projections & 1964–2024 Electoral Archive";
      const ogAriaLabel = `${title} (${region}) — ${statusLine}`;

      let barsSvg = "";
      if (seat && seat.models?.COMBO?.shares) {
        const sorted = Object.entries(seat.models.COMBO.shares).sort((a, b) => b[1] - a[1]).slice(0, 4);
        sorted.forEach(([p, pct], idx) => {
          const y = 355 + idx * 44;
          const w = Math.max(12, Math.round(pct * 8.5));
          const col = PARTY_META[p]?.color || "#64748b";
          barsSvg += `
            <text x="80" y="${y + 20}" fill="#e2e8f0" font-family="monospace" font-size="22" font-weight="700">${escXml(p)}</text>
            <rect x="160" y="${y}" width="${w}" height="26" rx="5" fill="${col}"/>
            <text x="${175 + w}" y="${y + 20}" fill="#cbd5e1" font-family="monospace" font-size="22">${pct}%</text>
          `;
        });
      }

      const fontSize = title.length > 34 ? 44 : title.length > 24 ? 54 : 64;
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630" role="img" aria-label="${escXml(ogAriaLabel)}">
        <title>${escXml(ogAriaLabel)}</title>
        <defs>
          <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#0f172a"/>
            <stop offset="100%" stop-color="#1e293b"/>
          </linearGradient>
        </defs>
        <rect width="1200" height="630" fill="url(#bg)"/>
        <rect x="0" y="0" width="1200" height="10" fill="${projMeta.color}"/>
        <rect x="80" y="54" width="38" height="38" rx="8" fill="#1e293b" stroke="#38bdf8" stroke-width="2"/>
        <rect x="88" y="72" width="5" height="12" rx="1" fill="#dc2626"/>
        <rect x="96" y="65" width="5" height="19" rx="1" fill="#06b6d4"/>
        <rect x="104" y="69" width="5" height="15" rx="1" fill="#f59e0b"/>
        <text x="132" y="83" fill="#ffffff" font-family="system-ui, -apple-system, sans-serif" font-size="30" font-weight="800">
          PollingData<tspan fill="#38bdf8">.uk</tspan>
        </text>
        <text x="1120" y="82" text-anchor="end" fill="#94a3b8" font-family="system-ui, -apple-system, sans-serif" font-size="22">
          ${escXml(region)}
        </text>
        <text x="80" y="185" fill="#ffffff" font-family="system-ui, -apple-system, sans-serif" font-size="${fontSize}" font-weight="800">
          ${escXml(title)}
        </text>
        <rect x="80" y="220" width="16" height="44" rx="4" fill="${projMeta.color}"/>
        <text x="112" y="251" fill="#38bdf8" font-family="system-ui, -apple-system, sans-serif" font-size="30" font-weight="700">
          ${escXml(statusLine)}
        </text>
        <text x="112" y="288" fill="#94a3b8" font-family="system-ui, -apple-system, sans-serif" font-size="22">
          2024 General Election Winner: ${escXml(inc)}
        </text>
        ${barsSvg}
        <text x="80" y="585" fill="#64748b" font-family="monospace" font-size="20">
          pollingdata.uk/constituency/${escXml(rawSlug)} • Multi-Model Forecast &amp; 1964–2024 Archive
        </text>
      </svg>`;

      return withSecurityHeaders(new Response(svg, {
        headers: {
          "Content-Type": "image/svg+xml; charset=utf-8",
          "Cache-Control": "public, max-age=3600"
        }
      }), true);
    }

    if (path === "/constituency" || path.startsWith("/constituency/")) {
      const slug = decodeURIComponent(path.replace(/^\/constituency\/?/, "").split("/")[0] || "").trim();
      const assetRes = await env.ASSETS.fetch(new Request(`${url.origin}/constituency.html`));

      if (!slug) {
        return withSecurityHeaders(new Response(assetRes.body, {
          status: assetRes.status,
          headers: {
            "Content-Type": "text/html; charset=utf-8",
            "Cache-Control": "public, max-age=600"
          }
        }));
      }

      const [seat, mpInfo] = await Promise.all([
        getSeatBySlug(env, url.origin, slug),
        getParliamentMetaBySlug(env, url.origin, slug)
      ]);
      const resolvedMp = mpInfo || (seat && seat.slug !== slug ? await getParliamentMetaBySlug(env, url.origin, seat.slug) : null);
      const displayName = seat ? seat.name : slug.replace(/-/g, " ").replace(/\b\w/g, c => c.toUpperCase());
      const canonicalSlug = seat ? seat.slug : slug;
      const pageTitle = `${displayName} Polling Projection & Election History (1964–2026) | PollingData.uk`;
      const pageDesc = seat
        ? `${seat.commentary} View multi-model vote share ranges, MP profile, boundary map, and 1964–2024 General Election history for ${displayName}.`
        : `Live UK polling projections, confidence ranges, and 1964–2024 General Election results for ${displayName}.`;
      const canonical = `${url.origin}/constituency/${encodeURIComponent(canonicalSlug)}`;
      const ogImage = `${url.origin}/og/${encodeURIComponent(canonicalSlug)}.svg`;
      const ogImageAlt = `${displayName} UK General Election polling projection summary card`;
      const mpPortraitSrc = resolvedMp?.portrait_url || "/favicon.svg";
      const mpPortraitAlt = resolvedMp?.mp_name
        ? `Official portrait of ${resolvedMp.mp_name}, MP for ${displayName}`
        : `Official MP portrait for ${displayName}`;

      const safeJsonLd = JSON.stringify({
        "@context": "https://schema.org",
        "@graph": [
          {
            "@type": "BreadcrumbList",
            "itemListElement": [
              { "@type": "ListItem", "position": 1, "name": "Home", "item": `${url.origin}/` },
              { "@type": "ListItem", "position": 2, "name": displayName, "item": canonical }
            ]
          },
          {
            "@type": "Dataset",
            "name": `${displayName} UK Parliamentary Constituency Polling Projection & Election History`,
            "description": pageDesc,
            "url": canonical,
            "spatialCoverage": { "@type": "Place", "name": `${displayName}, ${seat ? seat.region : "United Kingdom"}` }
          }
        ]
      }).replace(/</g, "\\u003c");

      const baseResponse = new Response(assetRes.body, {
        status: assetRes.status,
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "public, max-age=600"
        }
      });

      const transformed = new HTMLRewriter()
        .on("title", { element(el) { el.setInnerContent(pageTitle); } })
        .on('meta[name="description"]', { element(el) { el.setAttribute("content", pageDesc); } })
        .on('link[rel="canonical"]', { element(el) { el.setAttribute("href", canonical); } })
        .on('meta[property="og:type"]', { element(el) { el.setAttribute("content", "website"); } })
        .on('meta[property="og:title"]', { element(el) { el.setAttribute("content", pageTitle); } })
        .on('meta[property="og:description"]', { element(el) { el.setAttribute("content", pageDesc); } })
        .on('meta[property="og:url"]', { element(el) { el.setAttribute("content", canonical); } })
        .on('meta[property="og:image"]', { element(el) { el.setAttribute("content", ogImage); } })
        .on('meta[property="og:image:alt"]', { element(el) { el.setAttribute("content", ogImageAlt); } })
        .on('meta[name="twitter:title"]', { element(el) { el.setAttribute("content", pageTitle); } })
        .on('meta[name="twitter:description"]', { element(el) { el.setAttribute("content", pageDesc); } })
        .on('meta[name="twitter:image"]', { element(el) { el.setAttribute("content", ogImage); } })
        .on('meta[name="twitter:image:alt"]', { element(el) { el.setAttribute("content", ogImageAlt); } })
        .on("head", {
          element(el) {
            el.append(`\n  <script type="application/ld+json">${safeJsonLd}</script>\n`, { html: true });
          }
        })
        .on("img#mpPortrait", {
          element(el) {
            el.setAttribute("src", mpPortraitSrc);
            el.setAttribute("alt", mpPortraitAlt);
          }
        })
        .transform(baseResponse);

      return withSecurityHeaders(transformed);
    }

    const assetResp = await env.ASSETS.fetch(request);
    const isSvgAsset = path.toLowerCase().endsWith(".svg");
    return withSecurityHeaders(assetResp, isSvgAsset);
  },

  async scheduled(event, env, ctx) {
    ctx.waitUntil(
      refreshMpShard(env, event.scheduledTime).catch(err => {
        logError("scheduled_mp_refresh", err);
      })
    );
  }
};
