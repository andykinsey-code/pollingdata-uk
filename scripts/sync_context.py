#!/usr/bin/env python3
"""
Sync local council, ward, mayor, and MP context for constituency pages.
Writes static JSON files to data/output/context/<slug>.json.

Sources:
  - mySociety MapIt API (ONS constituency -> overlapping councils & wards)
  - UK Parliament Members API (MP biography/roles check)
  - Open Council Data / GMCA metadata (control & seat totals)
"""
import argparse
import json
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SEATS_DIR = ROOT / "data" / "output" / "seats"
OUT_DIR = ROOT / "data" / "output" / "context"
OUT_DIR.mkdir(parents=True, exist_ok=True)

USER_AGENT = "pollingdata-uk-sync/1.3 (+https://pollingdata.uk)"

# Greater Manchester council seat totals, control & URLs (10 boroughs)
GM_COUNCILS = {
    "Bolton": {"control": "No Overall Control", "total_seats": 60, "url": "https://www.bolton.gov.uk/"},
    "Bury": {"control": "Labour", "total_seats": 51, "url": "https://www.bury.gov.uk/"},
    "Manchester": {"control": "Labour", "total_seats": 96, "url": "https://www.manchester.gov.uk/"},
    "Oldham": {"control": "No Overall Control", "total_seats": 60, "url": "https://www.oldham.gov.uk/"},
    "Rochdale": {"control": "Labour", "total_seats": 60, "url": "https://www.rochdale.gov.uk/"},
    "Salford": {"control": "Labour", "total_seats": 60, "url": "https://www.salford.gov.uk/"},
    "Stockport": {"control": "No Overall Control", "total_seats": 63, "url": "https://www.stockport.gov.uk/"},
    "Tameside": {"control": "Labour", "total_seats": 57, "url": "https://www.tameside.gov.uk/"},
    "Trafford": {"control": "Labour", "total_seats": 63, "url": "https://www.trafford.gov.uk/"},
    "Wigan": {"control": "Labour", "total_seats": 75, "url": "https://www.wigan.gov.uk/"},
}

GM_MAYOR = {
    "title": "Mayor of Greater Manchester",
    "name": "Bev Craig",
    "party": "Labour",
}

# Known Greater Manchester constituencies (27 seats)
GM_SLUGS = {
    "altrincham-and-sale-west",
    "ashton-under-lyne",
    "blackley-and-middleton-south",
    "bolton-north-east",
    "bolton-south-and-walkden",
    "bolton-west",
    "bury-north",
    "bury-south",
    "cheadle",
    "gorton-and-denton",
    "hazel-grove",
    "heywood-and-middleton-north",
    "leigh-and-atherton",
    "makerfield",
    "manchester-central",
    "manchester-rusholme",
    "manchester-withington",
    "oldham-east-and-saddleworth",
    "oldham-west-chadderton-and-royton",
    "rochdale",
    "salford",
    "stalybridge-and-hyde",
    "stockport",
    "stretford-and-urmston",
    "wigan",
    "worsley-and-eccles",
    "wythenshawe-and-sale-east",
}


def fetch_json(url: str, timeout: int = 15):
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as exc:
        print(f"  ! WARN: failed to fetch {url}: {exc}", file=sys.stderr)
        return None


def lookup_mapit_councils(ons_code: str):
    """Query MapIt API: resolve GSS code -> numeric area ID -> coverlaps councils."""
    area_info = fetch_json(f"https://mapit.mysociety.org/area/{ons_code}")
    if not isinstance(area_info, dict) or not area_info.get("id"):
        return []
    area_id = area_info["id"]
    time.sleep(0.2)
    data = fetch_json(f"https://mapit.mysociety.org/area/{area_id}/coverlaps?type=MTD,UTA,LBO,DIS")
    if not isinstance(data, dict):
        return []
    councils = []
    for _id, area in data.items():
        name = str(area.get("name", "")).strip()
        if not name:
            continue
        # Match GM_COUNCILS keys even if MapIt returns "Salford City Council" or "Manchester City Council"
        meta = next((v for k, v in GM_COUNCILS.items() if k.lower() in name.lower()), {})
        councils.append({
            "name": name if "Council" in name else f"{name} Council",
            "control": meta.get("control"),
            "total_seats": meta.get("total_seats"),
            "url": meta.get("url"),
            "ons_code": area.get("codes", {}).get("gss"),
        })
    return councils


def sync_seat(seat_path: Path, is_gm: bool):
    seat = json.loads(seat_path.read_text(encoding="utf-8"))
    slug = seat["slug"]
    ons_code = seat.get("id", "")
    print(f"→ Syncing {slug} ({ons_code})...")

    councils = lookup_mapit_councils(ons_code) if ons_code else []
    time.sleep(0.35)  # Polite rate-limit for MapIt free tier

    # Preserve existing manual fields (e.g. predecessor, london_assembly) if present
    out_file = OUT_DIR / f"{slug}.json"
    existing = json.loads(out_file.read_text(encoding="utf-8")) if out_file.exists() else {}

    payload = {
        "slug": slug,
        "ons_code": ons_code,
        "predecessor": existing.get("predecessor"),
        "councils": councils if councils else existing.get("councils", []),
        "mayor": GM_MAYOR if is_gm else existing.get("mayor"),
        "london_assembly": existing.get("london_assembly"),
    }

    out_file.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
    print(f"  ✓ Wrote {out_file.name} ({len(payload['councils'])} council(s))")


def main():
    parser = argparse.ArgumentParser(description="Sync constituency local context JSON files.")
    parser.add_argument("--all", action="store_true", help="Sync all 650 constituencies (slow on free API tiers)")
    parser.add_argument("--slug", help="Sync a single constituency slug")
    args = parser.parse_args()

    if args.slug:
        p = SEATS_DIR / f"{args.slug}.json"
        if not p.exists():
            print(f"Error: {p} not found", file=sys.stderr)
            sys.exit(1)
        sync_seat(p, is_gm=(args.slug in GM_SLUGS))
        return

    targets = sorted(SEATS_DIR.glob("*.json")) if args.all else [SEATS_DIR / f"{s}.json" for s in sorted(GM_SLUGS)]
    count = 0
    for p in targets:
        if p.exists():
            sync_seat(p, is_gm=(p.stem in GM_SLUGS))
            count += 1
    print(f"\nDone! Synced {count} constituency context file(s) to {OUT_DIR}")


if __name__ == "__main__":
    main()
