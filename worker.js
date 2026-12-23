import { PARTIES, NAT_2024, foldAscii, escXml } from "./js/parties.js";
import { FAVICON_SVG, renderConstituencyOgSvg, renderSimOgSvg } from "./js/og.js";
import { renderEmbedSvg, computeSnapshotHash } from "./js/embed.js";
import { runSocialSync } from "./src/lib/socialSync.ts";

function sanitizeKey(k) {
  return String(k || "").trim().replace(/^["']|["']$/g, "").trim();
}

function timingSafeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

const PAGE_CSP =
  "default-src 'self'; " +
  "script-src 'self' 'unsafe-inline' https://termly.io https://*.termly.io https://jsdelivr.net https://*.jsdelivr.net https://unpkg.com https://*.googletagmanager.com https://cloudflareinsights.com https://*.cloudflareinsights.com https://googleadservices.com https://*.googleadservices.com https://doubleclick.net https://*.doubleclick.net; " +
  "style-src 'self' 'unsafe-inline' https://*.termly.io https://jsdelivr.net https://*.jsdelivr.net https://unpkg.com; " +
  "font-src 'self' data: https://*.termly.io https://jsdelivr.net https://*.jsdelivr.net https://unpkg.com; " +
  "img-src 'self' data: blob: https://*.termly.io https://members-api.parliament.uk https://*.openfreemap.org https://*.basemaps.cartocdn.com https://*.google-analytics.com https://*.googletagmanager.com https://*.g.doubleclick.net https://google.com https://google.co.uk https://googleadservices.com https://*.tile.openstreetmap.org https://openstreetmap.org https://mapbox.com https://*.tiles.mapbox.com https://stadiamaps.com https://jawg.io; " +
  "connect-src 'self' https://api.postcodes.io https://termly.io https://*.termly.io https://*.api.termly.io https://*.openfreemap.org https://*.basemaps.cartocdn.com https://jsdelivr.net https://*.jsdelivr.net https://unpkg.com https://*.google-analytics.com https://*.analytics.google.com https://*.googletagmanager.com https://*.g.doubleclick.net https://google.com https://google.co.uk https://cloudflareinsights.com https://*.cloudflareinsights.com https://*.tile.openstreetmap.org https://openstreetmap.org https://mapbox.com https://*.tiles.mapbox.com https://stadiamaps.com https://jawg.io; " +
  "worker-src 'self' blob:; " +
  "frame-src 'self' https://termly.io https://*.termly.io https://*.googletagmanager.com https://doubleclick.net https://*.doubleclick.net https://openstreetmap.org; " +
  "object-src 'none'; " +
  "base-uri 'self'; " +
  "frame-ancestors 'none';";

const SVG_CSP = "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none';";

function logError(context, err, extra = {}) {
  console.error(JSON.stringify({
    level: "error",
    context,
    message: err instanceof Error ? err.message : String(err),
    ...extra
  }));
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

async function fetchAssetJson(env, origin, assetPath, context) {
  try {
    const res = await env.ASSETS.fetch(new Request(`${origin}${assetPath}`));
    if (res.ok) return await res.json();
  } catch (err) {
    logError(context, err, { assetPath });
  }
  return null;
}

async function getSeatBySlug(env, origin, rawSlug) {
  const clean = String(rawSlug || "").trim();
  if (!clean || /[\/\\]/.test(clean)) return null;

  const directSlug = clean.toLowerCase();
  const direct = await fetchAssetJson(
    env,
    origin,
    `/data/output/seats/${encodeURIComponent(directSlug)}.json`,
    "fetch_seat_bundle"
  );
  if (direct) return direct;

  // Fallback for ONS IDs (e.g. W07000081) or ASCII-folded slugs (e.g. ynys-mon)
  const index = await fetchAssetJson(env, origin, "/data/output/index.json", "fetch_seat_index");
  if (!Array.isArray(index)) return null;
  const folded = foldAscii(clean);
  const match = index.find(
    s => s.slug === directSlug || String(s.id).toLowerCase() === directSlug || foldAscii(s.slug) === folded
  );
  if (!match) return null;
  return fetchAssetJson(
    env,
    origin,
    `/data/output/seats/${encodeURIComponent(match.slug)}.json`,
    "fetch_seat_bundle_fallback"
  );
}

async function getSimSeats(env, origin) {
  return (await fetchAssetJson(env, origin, "/data/output/sim.json", "fetch_sim_json")) || [];
}

async function handleSimOgSvg(env, url) {
  const sp = url.searchParams;
  const rawScope = (sp.get("scope") || "NATIONAL").toUpperCase();
  const scope = ["NATIONAL", "REGION", "CONSTITUENCY"].includes(rawScope) ? rawScope : "NATIONAL";
  const isRightPact = sp.get("pact") === "1";

  let defaultShares = { ...NAT_2024 };
  const nat = await fetchAssetJson(env, url.origin, "/data/output/national.json", "sim_og_national_fetch");
  if (nat?.polling_average) defaultShares = { ...defaultShares, ...nat.polling_average };

  const seatSlug = sp.get("seat") || "";
  let seats = [];
  let selectedSeat = null;
  if (scope === "CONSTITUENCY") {
    selectedSeat = seatSlug ? await getSeatBySlug(env, url.origin, seatSlug) : null;
    if (!selectedSeat) {
      seats = await getSimSeats(env, url.origin);
      selectedSeat = seats[0] || null;
    }
  } else {
    seats = await getSimSeats(env, url.origin);
  }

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

  return renderSimOgSvg({
    scope,
    regVal: sp.get("region") || "England",
    isRightPact,
    shares,
    seats,
    selectedSeat
  });
}

export default {
  async fetch(request, env) {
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
      const nat = await fetchAssetJson(env, url.origin, "/data/output/national.json", "llms_txt_national_fetch");
      const summaryLine = nat?.macro_commentary || "Live UK constituency polling projections across 650 seats.";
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
- Lightweight 650-Seat Index JSON: https://pollingdata.uk/data/output/index.json
- Per-Constituency Projection, MP & History JSON: https://pollingdata.uk/data/output/seats/{slug}.json
- Constituency MP Contacts, Votes & Speeches JSON: https://pollingdata.uk/data/output/mp/{slug}.json
- All 650 Constituencies Full JSON: https://pollingdata.uk/data/output/seats.json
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

    if (path.startsWith("/cards/")) {
      const reqKey = sanitizeKey(url.searchParams.get("key"));
      const expectedKey = sanitizeKey(env.CARD_RENDER_SECRET);
      if (!expectedKey || !timingSafeEqual(reqKey, expectedKey)) {
        return new Response("Unauthorized", {
          status: 401,
          headers: {
            "Content-Type": "text/plain; charset=utf-8",
            "X-Robots-Tag": "noindex, nofollow"
          }
        });
      }

      const assetRes = await env.ASSETS.fetch(request);
      const headers = new Headers(assetRes.headers);
      headers.set("X-Robots-Tag", "noindex, nofollow");
      headers.set("Cache-Control", "private, no-cache, no-store, must-revalidate");
      headers.set(
        "Content-Security-Policy",
        "default-src 'self' 'unsafe-inline' data:; script-src 'none'; frame-src 'none'; connect-src 'none';"
      );

      const transformed = new HTMLRewriter()
        .on("script", {
          element(el) {
            el.remove();
          }
        })
        .on("head", {
          element(el) {
            el.append(
              `\n<style>
                #termly-code-snippet-support,
                div[id*="termly"],
                iframe[src*="termly"],
                .termly-modal,
                .termly-styles,
                [class*="termly"],
                #termly-consent-banner,
                .termly-consent-banner {
                  display: none !important;
                  visibility: hidden !important;
                  opacity: 0 !important;
                  pointer-events: none !important;
                  width: 0 !important;
                  height: 0 !important;
                  position: absolute !important;
                  top: -99999px !important;
                }
              </style>\n`,
              { html: true }
            );
          }
        })
        .transform(new Response(assetRes.body, { status: assetRes.status, headers }));

      return transformed;
    }

    if (path === "/api/social-sync") {
      if (request.method !== "POST") {
        return new Response(JSON.stringify({ error: "Method Not Allowed" }), {
          status: 405,
          headers: { "Content-Type": "application/json", "Allow": "POST" }
        });
      }

      const authHeader = request.headers.get("Authorization") || "";
      const queryKey = url.searchParams.get("key") || "";
      const match = authHeader.match(/^Bearer\s+(.+)$/i);
      const token = sanitizeKey(match ? match[1] : (authHeader || queryKey));
      const expectedKey = sanitizeKey(env.CARD_RENDER_SECRET);

      if (!expectedKey || !timingSafeEqual(token, expectedKey)) {
        return new Response(JSON.stringify({
          error: "Unauthorized",
          detail: {
            keyConfigured: Boolean(expectedKey),
            tokenLength: token.length,
            expectedKeyLength: expectedKey.length
          }
        }), {
          status: 401,
          headers: { "Content-Type": "application/json" }
        });
      }

      let bodyOpts = {};
      if (request.headers.get("content-type")?.includes("application/json")) {
        try {
          bodyOpts = (await request.json()) || {};
        } catch {
          // ignore
        }
      }

      const dryRun = bodyOpts.dryRun ?? (url.searchParams.get("dryRun") === "true");
      const force = bodyOpts.force ?? (url.searchParams.get("force") === "true");
      const immediate = bodyOpts.immediate ?? (url.searchParams.get("immediate") === "true");
      const target = bodyOpts.target || url.searchParams.get("target") || "all";
      const rawSlugs =
        bodyOpts.constituencySlugs ||
        (url.searchParams.get("slugs") ? url.searchParams.get("slugs").split(",") : undefined);
      const constituencySlugs = Array.isArray(rawSlugs)
        ? rawSlugs.map((s) => String(s).trim().toLowerCase()).filter(Boolean)
        : undefined;
      const maxSeats = bodyOpts.maxSeats
        ? Number(bodyOpts.maxSeats)
        : url.searchParams.get("maxSeats")
        ? Number(url.searchParams.get("maxSeats"))
        : undefined;

      try {
        const result = await runSocialSync(env, {
          dryRun,
          force,
          immediate,
          target,
          constituencySlugs,
          maxSeats
        });
        return new Response(JSON.stringify(result, null, 2), {
          status: result.success ? 200 : 500,
          headers: { "Content-Type": "application/json; charset=utf-8" }
        });
      } catch (syncErr) {
        logError("social_sync_api_error", syncErr);
        return new Response(JSON.stringify({
          success: false,
          error: syncErr instanceof Error ? syncErr.message : String(syncErr)
        }), {
          status: 500,
          headers: { "Content-Type": "application/json" }
        });
      }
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

    if (path === "/api/embed/snapshot") {
      if (request.method === "OPTIONS") {
        return new Response(null, {
          status: 204,
          headers: {
            "Access-Control-Allow-Origin": "*",
            "Access-Control-Allow-Methods": "POST, OPTIONS",
            "Access-Control-Allow-Headers": "Content-Type",
            "Access-Control-Max-Age": "86400"
          }
        });
      }

      if (request.method !== "POST") {
        return new Response(JSON.stringify({ error: "Method Not Allowed" }), {
          status: 405,
          headers: { "Content-Type": "application/json", "Allow": "POST, OPTIONS" }
        });
      }

      try {
        const body = await request.json();
        const slug = String(body.slug || "").trim().toLowerCase().replace(/[^a-z0-9-]/g, "");
        const constituency = String(body.constituency || slug.replace(/-/g, " ").replace(/\b\w/g, c => c.toUpperCase())).trim();
        const nowStr = new Date().toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
        const dateLabel = String(body.dateLabel || nowStr).trim();
        const rawProjections = Array.isArray(body.projections) ? body.projections : [];

        if (!slug) {
          return new Response(JSON.stringify({ error: "Missing or invalid slug" }), {
            status: 400,
            headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" }
          });
        }

        const sortedProjections = rawProjections
          .map(p => ({
            party: String(p.party || "OTH").toUpperCase(),
            name: String(p.name || ""),
            share: typeof p.share === "number" ? p.share : parseFloat(p.share) || 0
          }))
          .filter(p => !Number.isNaN(p.share))
          .sort((a, b) => b.share - a.share)
          .slice(0, 6);

        const dateKey = dateLabel.replace(/\s+/g, "-").toLowerCase();
        const hash = await computeSnapshotHash(slug, dateKey, sortedProjections);
        const filename = `${slug}-${hash}.svg`;
        const key = `embeds/${filename}`;

        const svgContent = renderEmbedSvg({
          constituency,
          dateLabel,
          projections: sortedProjections
        });

        // Store in Cloudflare R2 if binding is present
        if (env.EMBEDS_BUCKET) {
          try {
            await env.EMBEDS_BUCKET.put(key, svgContent, {
              httpMetadata: {
                contentType: "image/svg+xml",
                cacheControl: "public, max-age=31536000, immutable"
              }
            });
          } catch (r2Err) {
            logError("r2_embed_put", r2Err, { key });
          }
        }

        // In-memory fallback cache for local dev / unconfigured bucket
        globalThis.__EMBED_CACHE__ = globalThis.__EMBED_CACHE__ || new Map();
        globalThis.__EMBED_CACHE__.set(key, svgContent);

        const embedUrl = `${url.origin}/embeds/${filename}`;
        const constUrl = `${url.origin}/constituency/${encodeURIComponent(slug)}`;
        const htmlSnippet = `<a href="${constUrl}" target="_blank" rel="noopener"><img src="${embedUrl}" alt="${escXml(constituency)} Projected Vote Share (${escXml(dateLabel)})" width="800" height="450" style="max-width:100%;height:auto;" /></a>`;
        const markdownSnippet = `[![${constituency} Projected Vote Share (${dateLabel})](${embedUrl})](${constUrl})`;

        return new Response(JSON.stringify({
          url: embedUrl,
          html: htmlSnippet,
          markdown: markdownSnippet,
          hash
        }), {
          status: 200,
          headers: {
            "Content-Type": "application/json; charset=utf-8",
            "Access-Control-Allow-Origin": "*",
            "Cache-Control": "no-cache"
          }
        });
      } catch (err) {
        logError("embed_snapshot_error", err);
        return new Response(JSON.stringify({ error: "Failed to generate snapshot" }), {
          status: 500,
          headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" }
        });
      }
    }

    if (path.startsWith("/embeds/")) {
      const cleanPath = path.replace(/^\/embeds\/?/, "").trim();
      if (!cleanPath || cleanPath.includes("..") || cleanPath.includes("/")) {
        return new Response("Not Found", { status: 404 });
      }

      const key = `embeds/${cleanPath}`;

      if (env.EMBEDS_BUCKET) {
        try {
          const object = await env.EMBEDS_BUCKET.get(key);
          if (object) {
            const headers = new Headers();
            if (typeof object.writeHttpMetadata === "function") {
              object.writeHttpMetadata(headers);
            }
            headers.set("Content-Type", "image/svg+xml; charset=utf-8");
            headers.set("Cache-Control", "public, max-age=31536000, immutable");
            headers.set("Access-Control-Allow-Origin", "*");
            return withSecurityHeaders(new Response(object.body, { headers }), true);
          }
        } catch (r2Err) {
          logError("r2_embed_get", r2Err, { key });
        }
      }

      // Check fallback cache
      const cached = globalThis.__EMBED_CACHE__?.get(key);
      if (cached) {
        return withSecurityHeaders(new Response(cached, {
          headers: {
            "Content-Type": "image/svg+xml; charset=utf-8",
            "Cache-Control": "public, max-age=31536000, immutable",
            "Access-Control-Allow-Origin": "*"
          }
        }), true);
      }

      return new Response("Snapshot not found", {
        status: 404,
        headers: { "Content-Type": "text/plain; charset=utf-8" }
      });
    }

    if (path.startsWith("/og/")) {
      const rawSlug = decodeURIComponent(path.slice(4)).replace(/\.svg$|\.png$/i, "");
      if (rawSlug.toLowerCase() === "sim") {
        const simSvg = await handleSimOgSvg(env, url);
        return withSecurityHeaders(new Response(simSvg, {
          headers: {
            "Content-Type": "image/svg+xml; charset=utf-8",
            "Cache-Control": "public, max-age=1800"
          }
        }), true);
      }

      const seat = await getSeatBySlug(env, url.origin, rawSlug);
      const svg = renderConstituencyOgSvg(seat, rawSlug);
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

      const seat = await getSeatBySlug(env, url.origin, slug);
      const resolvedMp = seat?.mp || null;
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
      runSocialSync(env, { dryRun: false }).catch(err => {
        logError("social_sync_cron_error", err);
      })
    );
  }
};
