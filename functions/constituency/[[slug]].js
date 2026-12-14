function escAttr(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

export async function onRequestGet(context) {
  const url = new URL(context.request.url);
  const parts = Array.isArray(context.params.slug) ? context.params.slug : [context.params.slug];
  const slug = String(parts.filter(Boolean)[0] || "").trim();

  // Fetch base constituency.html from static assets
  const assetRes = await context.env.ASSETS.fetch(new Request(`${url.origin}/constituency.html`));
  let html = await assetRes.text();

  if (!slug) {
    return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8" } });
  }

  let seat = null;
  try {
    const seatsRes = await context.env.ASSETS.fetch(new Request(`${url.origin}/data/output/seats.json`));
    if (seatsRes.ok) {
      const seats = await seatsRes.json();
      seat = seats.find(s => s.slug === slug || s.id === slug);
    }
  } catch (e) {}

  const displayName = seat ? seat.name : slug.replace(/-/g, " ").replace(/\b\w/g, c => c.toUpperCase());
  const pageTitle = `${displayName} Polling Projection & Election History (1964–2026) | PollingData.uk`;
  const pageDesc = seat
    ? `${seat.commentary} View multi-model vote share ranges and 1964–2024 General Election history for ${displayName}.`
    : `Live UK polling projections, confidence ranges, and 1964–2024 General Election results for ${displayName}.`;
  const canonical = `${url.origin}/constituency/${encodeURIComponent(slug)}`;
  const ogImage = `${url.origin}/og/${encodeURIComponent(slug)}.svg`;

  const metaTags = `
  <title>${escAttr(pageTitle)}</title>
  <meta name="description" content="${escAttr(pageDesc)}" />
  <link rel="canonical" href="${escAttr(canonical)}" />
  <meta property="og:type" content="website" />
  <meta property="og:site_name" content="PollingData.uk" />
  <meta property="og:title" content="${escAttr(pageTitle)}" />
  <meta property="og:description" content="${escAttr(pageDesc)}" />
  <meta property="og:url" content="${escAttr(canonical)}" />
  <meta property="og:image" content="${escAttr(ogImage)}" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${escAttr(pageTitle)}" />
  <meta name="twitter:description" content="${escAttr(pageDesc)}" />
  <meta name="twitter:image" content="${escAttr(ogImage)}" />`;

  html = html.replace(/<title>[\s\S]*?<\/title>/i, metaTags);

  return new Response(html, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "public, max-age=600"
    }
  });
}
