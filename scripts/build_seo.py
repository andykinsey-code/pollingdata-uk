import json, os
from datetime import datetime, timezone

# 1. Create crisp SVG Favicon
favicon_svg = """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" role="img" aria-label="PollingData.uk icon">
  <title>PollingData.uk</title>
  <rect width="64" height="64" rx="14" fill="#0f172a"/>
  <rect x="10" y="34" width="9" height="18" rx="2" fill="#dc2626"/>
  <rect x="23" y="24" width="9" height="28" rx="2" fill="#1d4ed8"/>
  <rect x="36" y="16" width="9" height="36" rx="2" fill="#06b6d4"/>
  <rect x="49" y="28" width="9" height="24" rx="2" fill="#f59e0b"/>
  <circle cx="52" cy="14" r="5" fill="#38bdf8"/>
</svg>
"""
with open("favicon.svg", "w", encoding="utf-8") as f:
    f.write(favicon_svg)

# 2. Create Homepage Default OpenGraph Card (1200x630 SVG)
og_default_svg = """<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630" role="img" aria-label="PollingData.uk — UK General Election Projections across all 650 Westminster constituencies">
  <title>PollingData.uk — UK General Election Projections</title>
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#0f172a"/>
      <stop offset="100%" stop-color="#1e293b"/>
    </linearGradient>
  </defs>
  <rect width="1200" height="630" fill="url(#bg)"/>
  <rect x="0" y="0" width="1200" height="10" fill="#38bdf8"/>
  <rect x="80" y="75" width="68" height="68" rx="14" fill="#1e293b" stroke="#38bdf8" stroke-width="2.5"/>
  <rect x="93" y="108" width="9" height="22" rx="2" fill="#dc2626"/>
  <rect x="106" y="96" width="9" height="34" rx="2" fill="#1d4ed8"/>
  <rect x="119" y="88" width="9" height="42" rx="2" fill="#06b6d4"/>
  <rect x="132" y="100" width="9" height="30" rx="2" fill="#f59e0b"/>
  <text x="168" y="123" fill="#ffffff" font-family="system-ui, -apple-system, sans-serif" font-size="48" font-weight="800">
    PollingData<tspan fill="#38bdf8">.uk</tspan>
  </text>
  <text x="80" y="220" fill="#ffffff" font-family="system-ui, -apple-system, sans-serif" font-size="52" font-weight="800">
    UK General Election Projections
  </text>
  <text x="80" y="280" fill="#cbd5e1" font-family="system-ui, -apple-system, sans-serif" font-size="30">
    All 650 Westminster Constituencies • Multi-Model Ranges • 1964–2026 Archive
  </text>
  <rect x="80" y="340" width="230" height="64" rx="10" fill="#dc2626"/>
  <text x="195" y="380" text-anchor="middle" fill="#ffffff" font-family="system-ui, sans-serif" font-size="24" font-weight="700">Labour</text>
  <rect x="330" y="340" width="230" height="64" rx="10" fill="#1d4ed8"/>
  <text x="445" y="380" text-anchor="middle" fill="#ffffff" font-family="system-ui, sans-serif" font-size="24" font-weight="700">Conservatives</text>
  <rect x="580" y="340" width="230" height="64" rx="10" fill="#06b6d4"/>
  <text x="695" y="380" text-anchor="middle" fill="#0f172a" font-family="system-ui, sans-serif" font-size="24" font-weight="700">Reform UK</text>
  <rect x="830" y="340" width="230" height="64" rx="10" fill="#f59e0b"/>
  <text x="945" y="380" text-anchor="middle" fill="#0f172a" font-family="system-ui, sans-serif" font-size="24" font-weight="700">Lib Dems</text>
  <text x="80" y="555" fill="#94a3b8" font-family="monospace" font-size="22">
    pollingdata.uk • Open Data &amp; Electoral Modelling (CC BY 4.0)
  </text>
</svg>
"""
with open("og-default.svg", "w", encoding="utf-8") as f:
    f.write(og_default_svg)

# 3. Create _redirects for extensionless /constituency/* fallback
redirects = """/constituency/* /constituency.html 200
"""
with open("_redirects", "w", encoding="utf-8") as f:
    f.write(redirects)

# 4. Generate sitemap.xml and robots.txt for all core tools and 650 constituencies
today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
urls = [
    f"  <url><loc>https://pollingdata.uk/</loc><lastmod>{today}</lastmod><changefreq>daily</changefreq><priority>1.0</priority></url>",
    f"  <url><loc>https://pollingdata.uk/simulator</loc><lastmod>{today}</lastmod><changefreq>daily</changefreq><priority>0.95</priority></url>",
    f"  <url><loc>https://pollingdata.uk/maps</loc><lastmod>{today}</lastmod><changefreq>daily</changefreq><priority>0.95</priority></url>",
    f"  <url><loc>https://pollingdata.uk/voter-breakdown</loc><lastmod>{today}</lastmod><changefreq>daily</changefreq><priority>0.9</priority></url>",
    f"  <url><loc>https://pollingdata.uk/poll-archive</loc><lastmod>{today}</lastmod><changefreq>daily</changefreq><priority>0.85</priority></url>",
    f"  <url><loc>https://pollingdata.uk/feed/national.xml</loc><lastmod>{today}</lastmod><changefreq>daily</changefreq><priority>0.8</priority></url>"
]

if os.path.exists("data/output/seats.json"):
    with open("data/output/seats.json", "r", encoding="utf-8") as f:
        seats = json.load(f)
    for s in seats:
        slug = s.get("slug", "")
        if slug:
            urls.append(
                f"  <url><loc>https://pollingdata.uk/constituency/{slug}</loc><lastmod>{today}</lastmod><changefreq>daily</changefreq><priority>0.8</priority></url>"
            )

sitemap_xml = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + "\n".join(urls) + "\n</urlset>\n"
with open("sitemap.xml", "w", encoding="utf-8") as f:
    f.write(sitemap_xml)

robots_txt = """User-agent: *
Disallow: /cards/
Disallow: /api/
Allow: /

User-agent: Googlebot
Allow: /

User-agent: Bingbot
Allow: /

User-agent: OAI-SearchBot
Allow: /

User-agent: GPTBot
Allow: /

User-agent: ClaudeBot
Allow: /

User-agent: PerplexityBot
Allow: /

User-agent: Google-Extended
Allow: /

Sitemap: https://pollingdata.uk/sitemap.xml
# LLMs.txt: https://pollingdata.uk/llms.txt
"""
with open("robots.txt", "w", encoding="utf-8") as f:
    f.write(robots_txt)

print(f"SUCCESS: Generated favicon.svg, og-default.svg, _redirects, robots.txt, and sitemap.xml ({len(urls)} URLs).")
