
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
  const id = String(memberId).replace(/[^0-9]/g, '');
  if (!id) return null;

  const headers = {
    'User-Agent': 'Mozilla/5.0 (compatible; PollingDataUK/1.0)',
    'Accept': 'application/json'
  };

  const [contactRes, speechRes, voteRes] = await Promise.all([
    fetch(`https://members-api.parliament.uk/api/Members/${id}/Contact`, { headers })
      .then(r => r.ok ? r.json() : null)
      .catch(() => null),
    fetch(`https://hansard-api.parliament.uk/search/contributions/Spoken.json?memberId=${id}&take=5`, { headers })
      .then(r => r.ok ? r.json() : null)
      .catch(() => null),
    fetch(`https://commonsvotes-api.parliament.uk/data/divisions.json/membervoting?queryParameters.memberId=${id}&queryParameters.take=5`, { headers })
      .then(r => r.ok ? r.json() : null)
      .catch(() => null)
  ]);

  const rawContacts = (contactRes && Array.isArray(contactRes.value)) ? contactRes.value : [];
  const contacts = rawContacts.map(c => {
    const rawLines = [c.line1, c.line2, c.line3, c.line4, c.line5].filter(Boolean).map(l => String(l).trim());
    const urlLine = rawLines.find(l => /^(https?:\/\/|www\.)/i.test(l));
    let site = c.website ? String(c.website).trim() : (c.isWebAddress && rawLines[0] ? rawLines[0] : (urlLine || ''));
    if (site && !/^https?:\/\//i.test(site)) {
      site = 'https://' + site;
    }
    const addressLines = c.isWebAddress
      ? []
      : rawLines.filter(l => !/^(https?:\/\/|www\.)/i.test(l));
    if (c.postcode && !c.isWebAddress) addressLines.push(String(c.postcode).trim());
    return {
      type: c.type || 'Office',
      email: c.email || '',
      phone: c.phone || '',
      website: site,
      address: addressLines.join(', ')
    };
  });

  const rawSpeeches = (speechRes && Array.isArray(speechRes.Results)) ? speechRes.Results : [];
  const speeches = rawSpeeches.slice(0, 5).map(s => ({
    title: s.DebateSection || s.Title || (s.ContributionText ? String(s.ContributionText).slice(0, 90) + '…' : 'Commons Debate'),
    date: s.SittingDate ? String(s.SittingDate).slice(0, 10) : '',
    extId: s.ContributionExtId || ''
  }));

  const rawVotes = Array.isArray(voteRes) ? voteRes : [];
  const votes = rawVotes.slice(0, 5).map(v => {
    const d = v.PublishedDivision || {};
    return {
      divisionId: d.DivisionId || '',
      title: d.Title || 'Commons Division',
      date: d.Date ? String(d.Date).slice(0, 10) : '',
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
  const parlResp = await env.ASSETS.fetch(new Request('https://pollingdata.uk/data/parliament_meta.json'));
  if (!parlResp.ok) return 0;
  const parlData = await parlResp.json();

  const records = Array.isArray(parlData) ? parlData : Object.values(parlData);
  const memberIds = [];
  const seen = new Set();
  for (const mp of records) {
    if (!mp) continue;
    let mid = (mp.mp_id || mp.member_id) ? String(mp.mp_id || mp.member_id) : '';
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
    await Promise.all(batch.map(async (mid) => {
      const bundle = await fetchSingleMpBundle(mid);
      if (hasMpData(bundle)) {
        let prev = null;
        try {
          const rawPrev = await env.MP_CACHE.get(`mp:${mid}`);
          if (rawPrev) prev = JSON.parse(rawPrev);
        } catch (_) {}
        if (hasMpChanged(prev, bundle)) {
          await env.MP_CACHE.put(`mp:${mid}`, JSON.stringify(bundle), { expirationTtl: 2592000 });
        }
      }
    }));
  }
  return shard.length;
}


function withSecurityHeaders(response, isSvg = false) {
  const headers = new Headers(response.headers);
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('X-Frame-Options', 'DENY');
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (isSvg) {
    headers.set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
  } else {
    headers.set(
      'Content-Security-Policy',
      "default-src 'self'; " +
      "script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net https://unpkg.com; " +
      "style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net https://unpkg.com; " +
      "img-src 'self' data: blob: https://members-api.parliament.uk https://tiles.openfreemap.org https://*.basemaps.cartocdn.com; " +
      "connect-src 'self' https://tiles.openfreemap.org https://*.openfreemap.org https://members-api.parliament.uk https://hansard-api.parliament.uk https://commonsvotes-api.parliament.uk; " +
      "worker-src 'self' blob:; " +
      "frame-ancestors 'none';"
    );
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers
  });
}

const PARTY_META = {
  LAB: { name: "Labour", color: "#dc2626" },
  CON: { name: "Conservatives", color: "#1d4ed8" },
  REF: { name: "Reform UK", color: "#06b6d4" },
  LD:  { name: "Liberal Democrats", color: "#f59e0b" },
  GRN: { name: "Green Party", color: "#059669" },
  SNP: { name: "SNP", color: "#eab308" },
  PC:  { name: "Plaid Cymru", color: "#15803d" },
  OTH: { name: "Others", color: "#64748b" }
};

const FAVICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <rect width="64" height="64" rx="14" fill="#0f172a"/>
  <rect x="10" y="34" width="9" height="18" rx="2" fill="#dc2626"/>
  <rect x="23" y="24" width="9" height="28" rx="2" fill="#1d4ed8"/>
  <rect x="36" y="16" width="9" height="36" rx="2" fill="#06b6d4"/>
  <rect x="49" y="28" width="9" height="24" rx="2" fill="#f59e0b"/>
  <circle cx="52" cy="14" r="5" fill="#38bdf8"/>
</svg>`;

function escXml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function getSeatBySlug(env, origin, slug) {
  try {
    const res = await env.ASSETS.fetch(new Request(`${origin}/data/output/seats.json`));
    if (res.ok) {
      const seats = await res.json();
      return seats.find(s => s.slug === slug || s.id === slug) || null;
    }
  } catch (e) {}
  return null;
}

async function getParliamentMetaBySlug(env, origin, slug) {
  try {
    const res = await env.ASSETS.fetch(new Request(`${origin}/data/parliament_meta.json`));
    if (res.ok) {
      const meta = await res.json();
      return meta[slug] || null;
    }
  } catch (e) {}
  return null;
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (path === "/favicon.svg" || path === "/favicon.ico") {
      return new Response(FAVICON_SVG, {
        headers: { "Content-Type": "image/svg+xml; charset=utf-8", "Cache-Control": "public, max-age=86400" }
      });
    }

    if (path === "/llms.txt") {
      let summaryLine = "Live UK constituency polling projections across 650 seats.";
      try {
        const natRes = await env.ASSETS.fetch(new Request(`${url.origin}/data/output/national.json`));
        if (natRes.ok) {
          const nat = await natRes.json();
          summaryLine = nat.macro_commentary || summaryLine;
        }
      } catch (e) {}
      const llms = `# PollingData.uk
> UK Constituency Polling Projections, Multi-Model Confidence Ranges & General Election Archive (1964–Present)

## Latest National Projection Summary
${summaryLine}

## Core Pages & Machine-Readable Endpoints
- Homepage & 650-Seat Explorer: https://pollingdata.uk/
- Voter Breakdown (Gender, Age, 2024 Vote, Social Grade, Region): https://pollingdata.uk/voter-breakdown
- Full BPC Poll Archive & Source Weights: https://pollingdata.uk/poll-archive
- Constituency Profile Template: https://pollingdata.uk/constituency/{slug}
- National Projection JSON: https://pollingdata.uk/data/output/national.json
- All 650 Constituencies JSON: https://pollingdata.uk/data/output/seats.json
- Sitemap: https://pollingdata.uk/sitemap.xml
`;
      return new Response(llms, { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=1800" } });
    }

    if (path === "/voter-breakdown" || path === "/voter-breakdown/") {
      const res = await env.ASSETS.fetch(new Request(`${url.origin}/voter-breakdown.html`));
      return new Response(await res.text(), { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=600" } });
    }

    if (path === "/poll-archive" || path === "/poll-archive/") {
      const res = await env.ASSETS.fetch(new Request(`${url.origin}/poll-archive.html`));
      return new Response(await res.text(), { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=600" } });
    }

    if (path === "/api/mp-warm") {
      const shardParam = url.searchParams.get("shard");
      const shardIdx = shardParam !== null ? Math.max(0, Math.min(3, parseInt(shardParam, 10) || 0)) : 0;
      const warmedCount = await refreshMpShard(env, Date.now(), shardIdx);
      return new Response(JSON.stringify({ ok: true, warmedShard: shardIdx, warmedCount, totalShards: 4 }), {
        headers: { "Content-Type": "application/json; charset=utf-8" }
      });
    }

    if (path.startsWith("/api/mp/")) {
      const mid = path.replace("/api/mp/", "").replace(/[^0-9]/g, "");
      if (!mid) {
        return new Response(JSON.stringify({ error: "Invalid member ID" }), {
          status: 400,
          headers: { "Content-Type": "application/json" }
        });
      }
      if (env.MP_CACHE) {
        const cached = await env.MP_CACHE.get(`mp:${mid}`);
        let parsedCached = null;
      if (cached) {
        try { parsedCached = JSON.parse(cached); } catch (_) {}
      }
      if (parsedCached && (parsedCached.contacts?.length || parsedCached.speeches?.length || parsedCached.votes?.length)) {
          return new Response(cached, {
            headers: {
              "Content-Type": "application/json; charset=utf-8",
              "Cache-Control": "public, max-age=3600",
              "X-Cache": "HIT"
            }
          });
        }
      }
      const fresh = await fetchSingleMpBundle(mid);
      const bodyStr = JSON.stringify(fresh || { memberId: mid, contacts: [], speeches: [], votes: [] });
      if (env.MP_CACHE && hasMpData(fresh) && hasMpChanged(parsedCached, fresh) && ctx && typeof ctx.waitUntil === "function") {
        ctx.waitUntil(env.MP_CACHE.put(`mp:${mid}`, bodyStr, { expirationTtl: 2592000 }));
      }
      return new Response(bodyStr, {
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "public, max-age=3600",
          "X-Cache": "MISS-POPULATED"
        }
      });
    }

    if (path.startsWith("/og/")) {
      const rawSlug = decodeURIComponent(path.slice(4)).replace(/\.svg$|\.png$/i, "");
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
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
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

      return new Response(svg, { headers: { "Content-Type": "image/svg+xml; charset=utf-8", "Cache-Control": "public, max-age=3600" } });
    }

    if (path === "/constituency" || path.startsWith("/constituency/")) {
      const slug = decodeURIComponent(path.replace(/^\/constituency\/?/, "").split("/")[0] || "").trim();
      const assetRes = await env.ASSETS.fetch(new Request(`${url.origin}/constituency.html`));
      let html = await assetRes.text();

      if (slug) {
        const [seat, mpInfo] = await Promise.all([
          getSeatBySlug(env, url.origin, slug),
          getParliamentMetaBySlug(env, url.origin, slug)
        ]);
        const resolvedMp = mpInfo || (seat && seat.slug !== slug ? await getParliamentMetaBySlug(env, url.origin, seat.slug) : null);
        const displayName = seat ? seat.name : slug.replace(/-/g, " ").replace(/\b\w/g, c => c.toUpperCase());
        const pageTitle = `${displayName} Polling Projection & Election History (1964–2026) | PollingData.uk`;
        const pageDesc = seat
          ? `${seat.commentary} View multi-model vote share ranges, MP profile, boundary map, and 1964–2024 General Election history for ${displayName}.`
          : `Live UK polling projections, confidence ranges, and 1964–2024 General Election results for ${displayName}.`;
        const canonical = `${url.origin}/constituency/${encodeURIComponent(slug)}`;
        const ogImage = `${url.origin}/og/${encodeURIComponent(slug)}.svg`;
        const ogImageAlt = `${displayName} UK General Election polling projection summary card`;

        const jsonLd = JSON.stringify({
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
        });

        const metaTags = `
  <title>${escXml(pageTitle)}</title>
  <meta name="description" content="${escXml(pageDesc)}" />
  <link rel="canonical" href="${escXml(canonical)}" />
  <meta property="og:type" content="website" />
  <meta property="og:site_name" content="PollingData.uk" />
  <meta property="og:title" content="${escXml(pageTitle)}" />
  <meta property="og:description" content="${escXml(pageDesc)}" />
  <meta property="og:url" content="${escXml(canonical)}" />
  <meta property="og:image" content="${escXml(ogImage)}" />
  <meta property="og:image:alt" content="${escXml(ogImageAlt)}" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${escXml(pageTitle)}" />
  <meta name="twitter:description" content="${escXml(pageDesc)}" />
  <meta name="twitter:image" content="${escXml(ogImage)}" />
  <meta name="twitter:image:alt" content="${escXml(ogImageAlt)}" />
  <script type="application/ld+json">${jsonLd}</script>`;

        html = html.replace(/<title>[\s\S]*?<\/title>/i, metaTags);

        const mpPortraitSrc = resolvedMp?.portrait_url || "/favicon.svg";
        const mpPortraitAlt = resolvedMp?.mp_name
          ? `Official portrait of ${resolvedMp.mp_name}, MP for ${displayName}`
          : `Official MP portrait for ${displayName}`;
        html = html.replace(
          /<img id="mpPortrait" src="[^"]*" alt="[^"]*"/i,
          `<img id="mpPortrait" src="${escXml(mpPortraitSrc)}" alt="${escXml(mpPortraitAlt)}"`
        );
      }

      return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=600" } });
    }

    return env.ASSETS.fetch(request);
  },
  async scheduled(event, env, ctx) {
    ctx.waitUntil(refreshMpShard(env, event.scheduledTime));
  }
};
