import json, os
from datetime import datetime, timezone

# 1. Create crisp SVG Favicon
favicon_svg = """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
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
og_default_svg = """<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#0f172a"/>
      <stop offset="100%" stop-color="#1e293b"/>
    </linearGradient>
  </defs>
  <rect width="1200" height="630" fill="url(#bg)"/>
  <rect x="0" y="0" width="1200" height="8" fill="#38bdf8"/>
  <text x="80" y="135" fill="#ffffff" font-family="system-ui, -apple-system, sans-serif" font-size="64" font-weight="800">
    PollingData<tspan fill="#38bdf8">.uk</tspan>
  </text>
  <text x="80" y="210" fill="#cbd5e1" font-family="system-ui, -apple-system, sans-serif" font-size="32" font-weight="500">
    UK Constituency Polling Projections, Multi-Model Ranges
  </text>
  <text x="80" y="255" fill="#cbd5e1" font-family="system-ui, -apple-system, sans-serif" font-size="32" font-weight="500">
    &amp; General Election Archive (1964–Present)
  </text>
  <!-- Party Accent Bars -->
  <rect x="80" y="340" width="220" height="16" rx="8" fill="#dc2626"/>
  <rect x="320" y="340" width="170" height="16" rx="8" fill="#1d4ed8"/>
  <rect x="510" y="340" width="165" height="16" rx="8" fill="#06b6d4"/>
  <rect x="695" y="340" width="110" height="16" rx="8" fill="#f59e0b"/>
  <rect x="825" y="340" width="85" height="16" rx="8" fill="#059669"/>
  <text x="80" y="545" fill="#94a3b8" font-family="monospace" font-size="24">
    650 Constituencies • Updated Automatically Every 6 Hours • pollingdata.uk
  </text>
</svg>
"""
with open("og-default.svg", "w", encoding="utf-8") as f:
    f.write(og_default_svg)

# 3. Create Cloudflare Pages _redirects for SEO-friendly URLs
redirects = """/constituency/* /constituency.html 200
"""
with open("_redirects", "w", encoding="utf-8") as f:
    f.write(redirects)

# 4. Generate sitemap.xml and robots.txt for all 650 constituencies
today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
urls = [
    f"  <url><loc>https://pollingdata.uk/</loc><lastmod>{today}</lastmod><changefreq>daily</changefreq><priority>1.0</priority></url>",
    f"  <url><loc>https://pollingdata.uk/voter-breakdown</loc><lastmod>{today}</lastmod><changefreq>daily</changefreq><priority>0.9</priority></url>",
    f"  <url><loc>https://pollingdata.uk/poll-archive</loc><lastmod>{today}</lastmod><changefreq>daily</changefreq><priority>0.85</priority></url>"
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

robots_txt = "User-agent: *\nAllow: /\nSitemap: https://pollingdata.uk/sitemap.xml\n"
with open("robots.txt", "w", encoding="utf-8") as f:
    f.write(robots_txt)

print(f"SUCCESS: Generated favicon.svg, og-default.svg, _redirects, robots.txt, and sitemap.xml ({len(urls)} URLs).")
