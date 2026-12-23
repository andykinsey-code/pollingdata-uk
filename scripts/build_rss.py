#!/usr/bin/env python3
"""
scripts/build_rss.py

Generates valid RSS 2.0 feeds with Atom self-links and rich HTML content:
1. /feed/national.xml (and /feed/rss.xml) - National polls, rolling average, and macro projection
2. /feed/national/<slug>.xml - 650 Westminster constituency feeds with multi-model ranges & tactical metrics
3. /feed/local/<borough-slug>.xml - 361 UK local council/borough feeds with ward projections & council composition

Outputs directly into apps/uk/public/feed/ so Astro statically serves them with 0s build overhead.
"""

import os
import sys
import json
import time
import re
from datetime import datetime, timezone
from email.utils import format_datetime
from xml.sax.saxutils import escape

SITE_URL = "https://pollingdata.uk"
OUTPUT_DIR = os.path.join(os.path.dirname(__file__), "..", "apps", "uk", "public", "feed")
DATA_DIR = os.path.join(os.path.dirname(__file__), "..", "data")

def xml_escape(s: str) -> str:
    if s is None:
        return ""
    return escape(str(s), entities={'"': "&quot;", "'": "&apos;"})

def cdata(s: str) -> str:
    if not s:
        return "<![CDATA[]]>"
    cleaned = str(s).replace("]]>", "]]]]><![CDATA[>")
    return f"<![CDATA[{cleaned}]]>"

def parse_date(date_str: str, default_dt: datetime) -> datetime:
    if not date_str:
        return default_dt
    try:
        if "UTC" in date_str:
            cleaned = date_str.replace(" UTC", "").strip()
            return datetime.strptime(cleaned, "%Y-%m-%d %H:%M").replace(tzinfo=timezone.utc)
        if len(date_str) == 10:
            return datetime.strptime(date_str, "%Y-%m-%d").replace(tzinfo=timezone.utc)
        if "T" in date_str:
            return datetime.fromisoformat(date_str.replace("Z", "+00:00"))
    except Exception:
        pass
    return default_dt

def estimate_poll_date(raw_date: str, base_dt: datetime) -> datetime:
    """Extract day/month from e.g. '16–17 Dec' or '17 Dec' and combine with base year."""
    if not raw_date:
        return base_dt
    try:
        # Match e.g. 17 Dec
        m = re.search(r'(\d{1,2})\s+([A-Za-z]{3,4})', raw_date)
        if m:
            day = int(m.group(1))
            month_str = m.group(2)[:3].capitalize()
            dt_str = f"{day} {month_str} {base_dt.year} 12:00:00"
            return datetime.strptime(dt_str, "%d %b %Y %H:%M:%S").replace(tzinfo=timezone.utc)
    except Exception:
        pass
    return base_dt

def format_rfc822(dt: datetime) -> str:
    return format_datetime(dt)

def build_rss_channel(title: str, link: str, feed_url: str, description: str, pub_date: str, items_xml: str) -> str:
    return f"""<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:content="http://purl.org/rss/1.0/modules/content/">
  <channel>
    <title>{xml_escape(title)}</title>
    <link>{xml_escape(link)}</link>
    <description>{xml_escape(description)}</description>
    <language>en-GB</language>
    <lastBuildDate>{pub_date}</lastBuildDate>
    <atom:link href="{xml_escape(feed_url)}" rel="self" type="application/rss+xml" />
{items_xml}
  </channel>
</rss>
"""

def build_national_feed(nat_data: dict, byelections_data: dict, now: datetime) -> str:
    updated_at_str = nat_data.get("updated_at", "")
    pub_dt = parse_date(updated_at_str, now)
    pub_rfc = format_rfc822(pub_dt)

    items = []

    # 1. Macro Outcome & Rolling Average Item
    macro_outcome = nat_data.get("macro_outcome", "Projected Outcome: UK General Election Forecast")
    macro_commentary = nat_data.get("macro_commentary", "")
    avg = nat_data.get("polling_average", {})
    seats = nat_data.get("seat_projections", {})

    outcome_html = f"<p><strong>{xml_escape(macro_outcome)}</strong></p>"
    if macro_commentary:
        outcome_html += f"<p>{xml_escape(macro_commentary)}</p>"

    if avg or seats:
        outcome_html += "<h3>Polling Average &amp; Projected Seats</h3>"
        outcome_html += "<table border='1' cellpadding='5' cellspacing='0' style='border-collapse:collapse;'>"
        outcome_html += "<tr><th>Party</th><th>Vote Share</th><th>Projected Seats</th></tr>"
        for p in ["LAB", "CON", "REF", "LD", "GRN", "SNP", "PC", "OTH"]:
            share = avg.get(p, 0.0)
            seat_count = seats.get(p, 0)
            if share > 0 or seat_count > 0:
                outcome_html += f"<tr><td><strong>{p}</strong></td><td>{share:.1f}%</td><td>{seat_count}</td></tr>"
        outcome_html += "</table>"
        outcome_html += f"<p><a href='{SITE_URL}'>View interactive constituency maps, multi-model ranges, and seat simulator on PollingData.uk</a></p>"

    items.append(f"""    <item>
      <title>{xml_escape(macro_outcome)}</title>
      <link>{SITE_URL}/</link>
      <guid isPermaLink="false">{SITE_URL}/#macro-{pub_dt.strftime('%Y%m%d%H%M')}</guid>
      <pubDate>{pub_rfc}</pubDate>
      <description>{xml_escape(macro_commentary or macro_outcome)}</description>
      <content:encoded>{cdata(outcome_html)}</content:encoded>
    </item>""")

    # 2. Recent Polls (up to 20)
    recent_polls = nat_data.get("recent_polls", [])
    for idx, poll in enumerate(recent_polls[:20]):
        pollster = poll.get("pollster", "Pollster")
        raw_date = poll.get("raw_date", "")
        sample = poll.get("sample_size", "")
        shares = [f"{k} {v:.0f}%" for k, v in [
            ("LAB", poll.get("LAB")),
            ("CON", poll.get("CON")),
            ("REF", poll.get("REF")),
            ("LD", poll.get("LD")),
            ("GRN", poll.get("GRN")),
        ] if v is not None and v > 0]
        shares_summary = ", ".join(shares)
        sample_str = f" (n={sample:,})" if isinstance(sample, int) and sample > 0 else ""
        poll_title = f"{pollster} ({raw_date}): {shares_summary}{sample_str}"
        poll_dt = estimate_poll_date(raw_date, pub_dt)

        poll_html = f"<p><strong>{xml_escape(pollster)}</strong> field survey ({xml_escape(raw_date)}){sample_str}:</p>"
        poll_html += "<ul>"
        for p, name in [("LAB", "Labour"), ("CON", "Conservative"), ("REF", "Reform UK"), ("LD", "Liberal Democrat"), ("GRN", "Green Party"), ("SNP", "SNP"), ("PC", "Plaid Cymru"), ("OTH", "Other")]:
            v = poll.get(p)
            if v is not None:
                poll_html += f"<li><strong>{name} ({p}):</strong> {v:.1f}%</li>"
        poll_html += "</ul>"
        if poll.get("source_url"):
            poll_html += f"<p><a href='{xml_escape(poll['source_url'])}'>View Source Data</a> | <a href='{SITE_URL}/poll-archive'>Historical UK Poll Archive</a></p>"

        items.append(f"""    <item>
      <title>{xml_escape(poll_title)}</title>
      <link>{SITE_URL}/poll-archive</link>
      <guid isPermaLink="false">{SITE_URL}/poll-archive#{xml_escape(pollster.lower().replace(' ', '-'))}-{idx}-{poll_dt.strftime('%Y%m%d')}</guid>
      <pubDate>{format_rfc822(poll_dt)}</pubDate>
      <description>{xml_escape(f"{pollster} survey {raw_date}: {shares_summary}")}</description>
      <content:encoded>{cdata(poll_html)}</content:encoded>
    </item>""")

    # 3. By-elections
    if isinstance(byelections_data, dict):
        for slug, be in list(byelections_data.items())[:5]:
            seat_title = be.get("year", "By-election") + f": {slug.replace('-', ' ').title()}"
            winner = be.get("winner", "")
            shares_str = ", ".join([f"{k} {v:.1f}%" for k, v in be.get("shares", {}).items() if v > 0])
            be_desc = f"Result/Update: Winner {winner}. Vote shares: {shares_str}."
            items.append(f"""    <item>
      <title>{xml_escape(seat_title)}</title>
      <link>{SITE_URL}/constituency/{xml_escape(slug)}</link>
      <guid isPermaLink="false">{SITE_URL}/byelection/{xml_escape(slug)}</guid>
      <pubDate>{pub_rfc}</pubDate>
      <description>{xml_escape(be_desc)}</description>
      <content:encoded>{cdata(f"<p>{be_desc}</p><p><a href='{SITE_URL}/constituency/{slug}'>View Constituency Breakdown</a></p>")}</content:encoded>
    </item>""")

    feed_url = f"{SITE_URL}/feed/national.xml"
    title = "PollingData.uk - UK National Polling & Projections"
    desc = "Daily rolling polling average, seat projections across all 650 Westminster constituencies, latest opinion polls, and macro election commentary."
    return build_rss_channel(title, SITE_URL, feed_url, desc, pub_rfc, "\n".join(items))

def build_constituency_feed(seat: dict, now: datetime) -> str:
    slug = seat.get("slug", "")
    name = seat.get("name", slug.replace("-", " ").title())
    commentary = seat.get("commentary", "")
    region = seat.get("region", "UK")
    winner = seat.get("winner_2024", "")
    models = seat.get("models", {})
    combo = models.get("COMBO", {})
    shares = combo.get("shares", {})
    ranges = combo.get("ranges", {})
    mp = seat.get("mp", {})

    pub_rfc = format_rfc822(now)
    seat_url = f"{SITE_URL}/constituency/{slug}"
    feed_url = f"{SITE_URL}/feed/national/{slug}.xml"

    items = []

    # Item 1: Multi-model Projection & Commentary
    desc_text = commentary or f"Projections and vote share estimates for {name} ({region})."
    combo_html = f"<p><strong>{xml_escape(commentary)}</strong></p>"
    if shares:
        combo_html += "<h3>Consensus Model Vote Shares &amp; Uncertainty Ranges</h3>"
        combo_html += "<table border='1' cellpadding='5' cellspacing='0' style='border-collapse:collapse;'>"
        combo_html += "<tr><th>Party</th><th>Projected Share</th><th>Range</th></tr>"
        for p, share in sorted(shares.items(), key=lambda x: x[1], reverse=True):
            r = ranges.get(p, [])
            r_str = f"{r[0]:.1f}% – {r[1]:.1f}%" if len(r) == 2 else "—"
            combo_html += f"<tr><td><strong>{p}</strong></td><td>{share:.1f}%</td><td>{r_str}</td></tr>"
        combo_html += "</table>"

    combo_html += f"<p><a href='{seat_url}'>View interactive constituency forecast, historical results (1964–2024), and MP profile on PollingData.uk</a></p>"

    items.append(f"""    <item>
      <title>{xml_escape(f"{name}: {commentary or 'Latest Projection'}")}</title>
      <link>{seat_url}</link>
      <guid isPermaLink="false">{seat_url}#projection-{now.strftime('%Y%m%d')}</guid>
      <pubDate>{pub_rfc}</pubDate>
      <description>{xml_escape(desc_text)}</description>
      <content:encoded>{cdata(combo_html)}</content:encoded>
    </item>""")

    # Item 2: Tactical voting context
    ranked = sorted(shares.items(), key=lambda x: x[1], reverse=True)
    if len(ranked) >= 2:
        p1, s1 = ranked[0]
        p2, s2 = ranked[1]
        swing = max(0, (s1 - s2) / 2)
        tactical_title = f"Tactical Focus: {p2} needs a {swing:.1f}% swing to challenge {p1} in {name}"
        tactical_desc = f"In {name}, {p1} leads on {s1:.1f}% followed by {p2} on {s2:.1f}%. A swing of {swing:.1f}% is needed to change the outcome."
        tactical_html = f"<p>{xml_escape(tactical_desc)}</p><p><a href='{seat_url}'>Explore the full multi-model simulator and tactical breakdown</a></p>"
        items.append(f"""    <item>
      <title>{xml_escape(tactical_title)}</title>
      <link>{seat_url}</link>
      <guid isPermaLink="false">{seat_url}#tactical-{now.strftime('%Y%m%d')}</guid>
      <pubDate>{pub_rfc}</pubDate>
      <description>{xml_escape(tactical_desc)}</description>
      <content:encoded>{cdata(tactical_html)}</content:encoded>
    </item>""")

    # Item 3: Sitting MP Info (if present)
    if mp and mp.get("name"):
        mp_name = mp.get("name")
        mp_party = mp.get("party", "")
        mp_since = mp.get("mp_since", "")
        mp_title = f"Sitting MP: {mp_name} ({mp_party}) — {name}"
        mp_desc = f"{mp_name} represents {name} in the House of Commons ({mp_party})" + (f", elected in {mp_since}." if mp_since else ".")
        mp_html = f"<p>{xml_escape(mp_desc)}</p><p><a href='{seat_url}'>View MP voting record, recent speeches, and contact details</a></p>"
        items.append(f"""    <item>
      <title>{xml_escape(mp_title)}</title>
      <link>{seat_url}</link>
      <guid isPermaLink="false">{seat_url}#mp-{xml_escape(mp_name.lower().replace(' ', '-'))}</guid>
      <pubDate>{pub_rfc}</pubDate>
      <description>{xml_escape(mp_desc)}</description>
      <content:encoded>{cdata(mp_html)}</content:encoded>
    </item>""")

    feed_title = f"PollingData.uk - {name} Forecast & Election Updates"
    feed_desc = f"Electoral projections, multi-model vote share ranges, tactical voting metrics, and MP profile for {name} ({region})."
    return build_rss_channel(feed_title, seat_url, feed_url, feed_desc, pub_rfc, "\n".join(items))

def build_borough_feed(borough: dict, by_borough_dir: str, now: datetime) -> str:
    b_slug = borough.get("borough_slug", "")
    b_name = borough.get("borough_name", b_slug.replace("-", " ").title())
    region = borough.get("region", "UK")
    ward_count = borough.get("ward_count", 0)
    history = borough.get("council_history", [])
    latest_council = history[0] if history else {}
    majority = latest_council.get("majority", "No overall control")
    total_seats = latest_council.get("total", 0)

    pub_rfc = format_rfc822(now)
    borough_url = f"{SITE_URL}/local/{b_slug}"
    feed_url = f"{SITE_URL}/feed/local/{b_slug}.xml"

    items = []

    # Item 1: Council Control & Makeup
    council_title = f"{b_name} Council: {majority} ({total_seats} Seats)"
    party_seats = []
    for p_key, p_label in [("lab", "Labour"), ("con", "Conservative"), ("ld", "Lib Dem"), ("snp", "SNP"), ("green", "Green"), ("ref", "Reform UK"), ("pc", "Plaid Cymru"), ("other", "Other")]:
        cnt = latest_council.get(p_key, 0)
        if cnt > 0:
            party_seats.append(f"{p_label}: {cnt}")
    party_seats_str = ", ".join(party_seats)
    council_desc = f"{b_name} Council status: {majority}. Composition ({total_seats} total seats): {party_seats_str}."

    council_html = f"<p><strong>{xml_escape(b_name)} Council ({region})</strong></p>"
    council_html += f"<p><strong>Political Control:</strong> {xml_escape(majority)}</p>"
    council_html += f"<p><strong>Seat Distribution ({total_seats} seats):</strong> {xml_escape(party_seats_str)}</p>"
    council_html += f"<p><a href='{borough_url}'>View full borough demographics, ward maps, and upcoming local elections</a></p>"

    items.append(f"""    <item>
      <title>{xml_escape(council_title)}</title>
      <link>{borough_url}</link>
      <guid isPermaLink="false">{borough_url}#control-{now.strftime('%Y%m%d')}</guid>
      <pubDate>{pub_rfc}</pubDate>
      <description>{xml_escape(council_desc)}</description>
      <content:encoded>{cdata(council_html)}</content:encoded>
    </item>""")

    # Items from by-borough ward file (up to 8 wards with projections or by-elections)
    borough_file = os.path.join(by_borough_dir, f"{b_slug}.json")
    if os.path.exists(borough_file):
        try:
            with open(borough_file, "r", encoding="utf-8") as bf:
                b_detail = json.load(bf)
            wards = b_detail.get("wards", [])
            for w in wards[:10]:
                w_name = w.get("ward_name", "Ward")
                w_slug = w.get("ward_slug", "")
                w_url = f"{SITE_URL}/local/{b_slug}/{w_slug}" if w_slug else borough_url
                proj = w.get("may5_projection", {})
                last_res = w.get("latest_local_result", {})

                w_title = f"{w_name} Ward: Local Election Forecast"
                w_shares = proj.get("shares", {}) or last_res.get("shares", {})
                w_shares_str = ", ".join([f"{k} {v:.1f}%" for k, v in sorted(w_shares.items(), key=lambda x: x[1], reverse=True)[:4]]) if w_shares else "Modelled ward estimates"
                w_desc = f"{w_name} ward projected shares: {w_shares_str}."

                w_html = f"<p><strong>{xml_escape(w_name)} Ward ({xml_escape(b_name)})</strong></p>"
                if w_shares:
                    w_html += "<table border='1' cellpadding='4' cellspacing='0' style='border-collapse:collapse;'>"
                    w_html += "<tr><th>Party</th><th>Share</th></tr>"
                    for pk, pv in sorted(w_shares.items(), key=lambda x: x[1], reverse=True):
                        w_html += f"<tr><td>{pk}</td><td>{pv:.1f}%</td></tr>"
                    w_html += "</table>"
                w_html += f"<p><a href='{w_url}'>View complete ward demographic profile, history, and candidates</a></p>"

                items.append(f"""    <item>
      <title>{xml_escape(w_title)}</title>
      <link>{w_url}</link>
      <guid isPermaLink="false">{w_url}#projection</guid>
      <pubDate>{pub_rfc}</pubDate>
      <category>Ward: {xml_escape(w_name)}</category>
      <description>{xml_escape(w_desc)}</description>
      <content:encoded>{cdata(w_html)}</content:encoded>
    </item>""")
        except Exception:
            pass

    feed_title = f"PollingData.uk - {b_name} Council & Ward Local Election Updates"
    feed_desc = f"Local council majority status, ward projections, by-election results, and May local election updates for {b_name} ({ward_count} wards)."
    return build_rss_channel(feed_title, borough_url, feed_url, feed_desc, pub_rfc, "\n".join(items))

DEVOLVED_REGIONS = [
    {
        "slug": "greater-manchester",
        "name": "Greater Manchester",
        "authority_name": "Greater Manchester Combined Authority",
        "authority_short": "GMCA",
        "region": "North West",
        "mayor": {
            "name": "Bev Craig",
            "party": "Labour & Co-operative",
            "title": "Mayor of Greater Manchester",
            "last_elected": "July 2026",
            "next_election": "May 2028",
            "notes": "Elected at by-election in July 2026 after Andy Burnham was elected MP for Makerfield",
        },
        "powers": [
            "Transport (Bee Network bus franchising, Metrolink tram network, active travel)",
            "Policing and Fire oversight",
            "Spatial Development Strategy and housing investment",
            "Adult Education Budget and regional workforce skills",
            "Trailblazer single departmental capital funding settlement",
        ],
        "borough_slugs": ["bolton", "bury", "manchester", "oldham", "rochdale", "salford", "stockport", "tameside", "trafford", "wigan"],
    },
    {
        "slug": "liverpool-city-region",
        "name": "Liverpool City Region",
        "authority_name": "Liverpool City Region Combined Authority",
        "authority_short": "LCRCA",
        "region": "North West",
        "mayor": {
            "name": "Steve Rotheram",
            "party": "Labour",
            "title": "Metro Mayor of Liverpool City Region",
            "last_elected": "May 2024",
            "next_election": "May 2028",
        },
        "powers": [
            "Transport (Merseyrail network, public bus franchising, Mersey Ferries & Tunnels)",
            "Economic Development and Freeport",
            "Spatial Development Strategy",
            "Adult Education Budget",
            "Devolved capital investment",
        ],
        "borough_slugs": ["halton", "knowsley", "liverpool", "sefton", "st-helens", "wirral"],
    },
    {
        "slug": "west-midlands",
        "name": "West Midlands",
        "authority_name": "West Midlands Combined Authority",
        "authority_short": "WMCA",
        "region": "West Midlands",
        "mayor": {
            "name": "Richard Parker",
            "party": "Labour",
            "title": "Mayor of the West Midlands",
            "last_elected": "May 2024",
            "next_election": "May 2028",
        },
        "powers": [
            "Transport for West Midlands (West Midlands Metro, bus franchising)",
            "Housing Delivery and spatial investment",
            "Adult Education Budget",
            "Devolved single funding settlement",
        ],
        "borough_slugs": ["birmingham", "coventry", "dudley", "sandwell", "solihull", "walsall", "wolverhampton"],
    },
    {
        "slug": "greater-london",
        "name": "Greater London",
        "authority_name": "Greater London Authority",
        "authority_short": "GLA",
        "region": "London",
        "mayor": {
            "name": "Sadiq Khan",
            "party": "Labour",
            "title": "Mayor of London",
            "last_elected": "May 2024",
            "next_election": "May 2028",
        },
        "powers": [
            "Transport for London (TfL: Tube, Elizabeth Line, buses, Overground)",
            "Policing and Crime (MOPAC oversight)",
            "London Fire Brigade strategic direction",
            "Statutory London Plan and housing targets",
        ],
        "borough_slugs": [
            "barking-and-dagenham", "barnet", "bexley", "brent", "bromley", "camden", "city-of-london",
            "croydon", "ealing", "enfield", "greenwich", "hackney", "hammersmith-and-fulham",
            "haringey", "harrow", "havering", "hillingdon", "hounslow", "islington",
            "kensington-and-chelsea", "kingston-upon-thames", "lambeth", "lewisham", "merton",
            "newham", "redbridge", "richmond-upon-thames", "southwark", "sutton", "tower-hamlets",
            "waltham-forest", "wandsworth", "westminster"
        ],
    },
    {
        "slug": "west-yorkshire",
        "name": "West Yorkshire",
        "authority_name": "West Yorkshire Combined Authority",
        "authority_short": "WYCA",
        "region": "Yorkshire and The Humber",
        "mayor": {
            "name": "Tracy Brabin",
            "party": "Labour",
            "title": "Mayor of West Yorkshire",
            "last_elected": "May 2024",
            "next_election": "May 2028",
        },
        "powers": [
            "Transport (West Yorkshire bus franchising, West Yorkshire Mass Transit)",
            "Policing and Crime Commissioner functions",
            "Adult Education Budget and regional skills",
        ],
        "borough_slugs": ["bradford", "calderdale", "kirklees", "leeds", "wakefield"],
    },
    {
        "slug": "south-yorkshire",
        "name": "South Yorkshire",
        "authority_name": "South Yorkshire Mayoral Combined Authority",
        "authority_short": "SYMCA",
        "region": "Yorkshire and The Humber",
        "mayor": {
            "name": "Oliver Coppard",
            "party": "Labour",
            "title": "Mayor of South Yorkshire",
            "last_elected": "May 2024",
            "next_election": "May 2028",
        },
        "powers": [
            "Public transit (South Yorkshire Supertram municipal ownership, buses)",
            "Policing and Crime Commissioner oversight",
            "Economic regeneration and South Yorkshire Investment Zone",
        ],
        "borough_slugs": ["barnsley", "doncaster", "rotherham", "sheffield"],
    },
    {
        "slug": "north-east",
        "name": "North East",
        "authority_name": "North East Mayoral Combined Authority",
        "authority_short": "NEMCA",
        "region": "North East",
        "mayor": {
            "name": "Kim McGuinness",
            "party": "Labour",
            "title": "North East Mayor",
            "last_elected": "May 2024",
            "next_election": "May 2028",
        },
        "powers": [
            "Integrated regional transit (Tyne and Wear Metro, bus franchising)",
            "Strategic economic investment and clean energy",
            "Devolved housing and skills funding",
        ],
        "borough_slugs": ["county-durham", "gateshead", "newcastle-upon-tyne", "north-tyneside", "northumberland", "south-tyneside", "sunderland"],
    },
    {
        "slug": "tees-valley",
        "name": "Tees Valley",
        "authority_name": "Tees Valley Combined Authority",
        "authority_short": "TVCA",
        "region": "North East",
        "mayor": {
            "name": "Ben Houchen",
            "party": "Conservative",
            "title": "Tees Valley Mayor",
            "last_elected": "May 2024",
            "next_election": "May 2028",
        },
        "powers": [
            "Teesside International Airport ownership and operations",
            "Teesside Freeport and clean-tech investment",
            "Adult Education Budget and transport connectivity",
        ],
        "borough_slugs": ["darlington", "hartlepool", "middlesbrough", "redcar-and-cleveland", "stockton-on-tees"],
    },
    {
        "slug": "east-midlands",
        "name": "East Midlands",
        "authority_name": "East Midlands Combined County Authority",
        "authority_short": "EMCCA",
        "region": "East Midlands",
        "mayor": {
            "name": "Claire Ward",
            "party": "Labour",
            "title": "Mayor of the East Midlands",
            "last_elected": "May 2024",
            "next_election": "May 2028",
        },
        "powers": [
            "Devolved regional transport network and bus franchising",
            "Strategic economic development and clean tech manufacturing",
            "Devolved adult education and skills funding",
        ],
        "borough_slugs": [
            "amber-valley", "ashfield", "bassetlaw", "bolsover", "broxtowe", "chesterfield",
            "derby", "derbyshire-dales", "erewash", "gedling", "high-peak", "mansfield",
            "newark-and-sherwood", "north-east-derbyshire", "nottingham", "rushcliffe", "south-derbyshire"
        ],
    },
    {
        "slug": "york-and-north-yorkshire",
        "name": "York and North Yorkshire",
        "authority_name": "York and North Yorkshire Combined Authority",
        "authority_short": "YNYCA",
        "region": "Yorkshire and The Humber",
        "mayor": {
            "name": "David Skaith",
            "party": "Labour",
            "title": "Mayor of York and North Yorkshire",
            "last_elected": "May 2024",
            "next_election": "May 2028",
        },
        "powers": [
            "Net Zero and bioeconomy innovation fund",
            "Housing and spatial investment strategy",
            "Police, Fire and Crime Commissioner oversight",
        ],
        "borough_slugs": ["north-yorkshire", "york"],
    },
    {
        "slug": "west-of-england",
        "name": "West of England",
        "authority_name": "West of England Combined Authority",
        "authority_short": "WECA",
        "region": "South West",
        "mayor": {
            "name": "Dan Norris",
            "party": "Labour",
            "title": "Mayor of the West of England",
            "last_elected": "May 2021",
            "next_election": "May 2028",
        },
        "powers": [
            "Regional bus network and WESTlink demand-responsive transit",
            "Adult Education Budget and green skills academy",
            "Spatial development and infrastructure strategy",
        ],
        "borough_slugs": ["bath-and-north-east-somerset", "bristol-city-of", "south-gloucestershire"],
    },
]

def build_devolved_feed(reg: dict, borough_map: dict, now: datetime) -> str:
    slug = reg["slug"]
    name = reg["name"]
    auth_name = reg["authority_name"]
    auth_short = reg["authority_short"]
    mayor = reg["mayor"]
    pub_rfc = format_rfc822(now)
    reg_url = f"{SITE_URL}/devolved/{slug}"
    feed_url = f"{SITE_URL}/feed/devolved/{slug}.xml"

    councils = [borough_map.get(s) for s in reg["borough_slugs"] if borough_map.get(s)]
    total_pop = sum(c.get("population", 0) for c in councils)
    total_wards = sum(c.get("ward_count", 0) for c in councils)

    items = []

    m_name = mayor["name"]
    m_party = mayor["party"]
    m_title = mayor["title"]
    m_last = mayor["last_elected"]
    m_next = mayor["next_election"]
    m_notes = mayor.get("notes", "")

    m_item_title = f"{name}: {m_title} {m_name} ({m_party})"
    m_desc = f"{m_title} {m_name} ({m_party}). Mandate: {m_last}, next election: {m_next}."
    if m_notes:
        m_desc += f" {m_notes}."

    m_html = f"<p><strong>{xml_escape(auth_name)} ({auth_short})</strong></p>"
    m_html += f"<p><strong>Democratic Executive:</strong> {xml_escape(m_title)} {xml_escape(m_name)} ({xml_escape(m_party)})</p>"
    m_html += f"<p><strong>Elected:</strong> {xml_escape(m_last)} · <strong>Next Election:</strong> {xml_escape(m_next)}</p>"
    if m_notes:
        m_html += f"<p><em>{xml_escape(m_notes)}</em></p>"
    m_html += f"<p><strong>Devolved Powers:</strong></p><ul>"
    for p in reg.get("powers", []):
        m_html += f"<li>{xml_escape(p)}</li>"
    m_html += f"</ul>"
    m_html += f"<p><a href='{reg_url}'>View full devolved regional forecast and council breakdown</a></p>"

    items.append(f"""    <item>
      <title>{xml_escape(m_item_title)}</title>
      <link>{reg_url}</link>
      <guid isPermaLink="false">{reg_url}#mayor-{now.strftime('%Y%m%d')}</guid>
      <pubDate>{pub_rfc}</pubDate>
      <description>{xml_escape(m_desc)}</description>
      <content:encoded>{cdata(m_html)}</content:encoded>
    </item>""")

    council_summaries = []
    for c in councils:
        b_name = c.get("borough_name", "")
        hist = c.get("council_history", [])
        ctrl = hist[0].get("majority", "NOC") if hist else "NOC"
        council_summaries.append(f"{b_name} ({ctrl})")
    
    c_title = f"{name}: {len(councils)} Constituent Councils & Local Control"
    c_desc = f"{name} Combined Authority encompasses {len(councils)} councils and {total_wards} wards (pop. {total_pop:,}): {', '.join(council_summaries)}."
    
    c_html = f"<p><strong>Constituent Local Authorities ({len(councils)} councils, {total_wards} wards):</strong></p><ul>"
    for c in councils:
        b_name = c.get("borough_name", "")
        b_slug = c.get("borough_slug", "")
        hist = c.get("council_history", [])
        ctrl = hist[0].get("majority", "NOC") if hist else "NOC"
        c_html += f"<li><a href='{SITE_URL}/local/{b_slug}'>{xml_escape(b_name)}</a> — Control: {xml_escape(ctrl)}</li>"
    c_html += "</ul>"
    c_html += f"<p><a href='{reg_url}'>View complete regional election forecast</a></p>"

    items.append(f"""    <item>
      <title>{xml_escape(c_title)}</title>
      <link>{reg_url}</link>
      <guid isPermaLink="false">{reg_url}#councils</guid>
      <pubDate>{pub_rfc}</pubDate>
      <description>{xml_escape(c_desc)}</description>
      <content:encoded>{cdata(c_html)}</content:encoded>
    </item>""")

    feed_title = f"PollingData.uk - {name} Mayoral & Regional Election Updates"
    feed_desc = f"Mayoral democratic leadership, constituent council forecasts, and devolved policy updates for {name} ({auth_short})."
    return build_rss_channel(feed_title, reg_url, feed_url, feed_desc, pub_rfc, "\n".join(items))

def build_all_devolved_feed(regions: list, borough_map: dict, now: datetime) -> str:
    pub_rfc = format_rfc822(now)
    feed_url = f"{SITE_URL}/feed/devolved.xml"
    master_url = f"{SITE_URL}/devolved"
    items = []

    for reg in regions:
        slug = reg["slug"]
        name = reg["name"]
        auth_name = reg["authority_name"]
        auth_short = reg["authority_short"]
        mayor = reg["mayor"]
        reg_url = f"{SITE_URL}/devolved/{slug}"
        councils = [borough_map.get(s) for s in reg["borough_slugs"] if borough_map.get(s)]

        it_title = f"{name} ({auth_short}): {mayor['title']} {mayor['name']} ({mayor['party']})"
        it_desc = f"{name} Combined Authority: {len(councils)} councils. Mayor: {mayor['name']} ({mayor['party']}). Next election: {mayor['next_election']}."
        it_html = f"<p><strong>{xml_escape(auth_name)}</strong></p>"
        it_html += f"<p>Mayor: <strong>{xml_escape(mayor['name'])}</strong> ({xml_escape(mayor['party'])})</p>"
        it_html += f"<p>Constituent authorities: {len(councils)} councils.</p>"
        it_html += f"<p><a href='{reg_url}'>View full {xml_escape(name)} regional profile and projections</a></p>"

        items.append(f"""    <item>
      <title>{xml_escape(it_title)}</title>
      <link>{reg_url}</link>
      <guid isPermaLink="false">{reg_url}#update-{now.strftime('%Y%m%d')}</guid>
      <pubDate>{pub_rfc}</pubDate>
      <description>{xml_escape(it_desc)}</description>
      <content:encoded>{cdata(it_html)}</content:encoded>
    </item>""")

    feed_title = "PollingData.uk - UK Devolved Mayoral Regions & Combined Authorities"
    feed_desc = "Mayoral leadership, democratic mandates, and aggregated voting projections across England's Mayoral Combined Authorities."
    return build_rss_channel(feed_title, master_url, feed_url, feed_desc, pub_rfc, "\n".join(items))

def main():
    start_time = time.time()
    now = datetime.now(timezone.utc)
    os.makedirs(OUTPUT_DIR, exist_ok=True)
    os.makedirs(os.path.join(OUTPUT_DIR, "national"), exist_ok=True)
    os.makedirs(os.path.join(OUTPUT_DIR, "local"), exist_ok=True)
    os.makedirs(os.path.join(OUTPUT_DIR, "devolved"), exist_ok=True)

    count = 0

    # 1. National Feed
    nat_file = os.path.join(DATA_DIR, "output", "national.json")
    byelections_file = os.path.join(DATA_DIR, "byelections.json")
    nat_data = {}
    byelections_data = {}

    if os.path.exists(nat_file):
        with open(nat_file, "r", encoding="utf-8") as f:
            nat_data = json.load(f)
    if os.path.exists(byelections_file):
        with open(byelections_file, "r", encoding="utf-8") as f:
            byelections_data = json.load(f)

    nat_xml = build_national_feed(nat_data, byelections_data, now)
    with open(os.path.join(OUTPUT_DIR, "national.xml"), "w", encoding="utf-8") as f:
        f.write(nat_xml)
    with open(os.path.join(OUTPUT_DIR, "rss.xml"), "w", encoding="utf-8") as f:
        f.write(nat_xml)
    count += 2
    print("✓ Built /feed/national.xml and /feed/rss.xml")

    # 2. 650 Constituency Feeds
    seats_file = os.path.join(DATA_DIR, "output", "seats.json")
    if os.path.exists(seats_file):
        with open(seats_file, "r", encoding="utf-8") as f:
            seats = json.load(f)
        for s in seats:
            slug = s.get("slug")
            if not slug:
                continue
            seat_xml = build_constituency_feed(s, now)
            seat_path = os.path.join(OUTPUT_DIR, "national", f"{slug}.xml")
            with open(seat_path, "w", encoding="utf-8") as f:
                f.write(seat_xml)
            count += 1
        print(f"✓ Built {len(seats)} constituency feeds in /feed/national/<constituency>.xml")

    # 3. 361 Borough / Council Feeds
    boroughs_file = os.path.join(DATA_DIR, "output", "local", "boroughs.json")
    by_borough_dir = os.path.join(DATA_DIR, "output", "local", "by-borough")
    if os.path.exists(boroughs_file):
        with open(boroughs_file, "r", encoding="utf-8") as f:
            b_data = json.load(f)
        boroughs = b_data.get("boroughs", [])
        for b in boroughs:
            b_slug = b.get("borough_slug")
            if not b_slug:
                continue
            borough_xml = build_borough_feed(b, by_borough_dir, now)
            b_path = os.path.join(OUTPUT_DIR, "local", f"{b_slug}.xml")
            with open(b_path, "w", encoding="utf-8") as f:
                f.write(borough_xml)
            count += 1
        print(f"✓ Built {len(boroughs)} local council feeds in /feed/local/<borough>.xml")

    # 4. Devolved Mayoral Regional Feeds
    b_map = {b.get("borough_slug"): b for b in boroughs} if boroughs else {}
    for reg in DEVOLVED_REGIONS:
        r_slug = reg["slug"]
        r_xml = build_devolved_feed(reg, b_map, now)
        r_path = os.path.join(OUTPUT_DIR, "devolved", f"{r_slug}.xml")
        with open(r_path, "w", encoding="utf-8") as f:
            f.write(r_xml)
        count += 1
    
    # Master devolved feed
    all_dev_xml = build_all_devolved_feed(DEVOLVED_REGIONS, b_map, now)
    with open(os.path.join(OUTPUT_DIR, "devolved.xml"), "w", encoding="utf-8") as f:
        f.write(all_dev_xml)
    count += 1
    print(f"✓ Built {len(DEVOLVED_REGIONS)} regional feeds in /feed/devolved/<region>.xml + /feed/devolved.xml")

    elapsed = time.time() - start_time
    print(f"\nSUCCESS: Generated {count} total RSS XML feeds in {elapsed:.2f}s into {OUTPUT_DIR}")

if __name__ == "__main__":
    main()
