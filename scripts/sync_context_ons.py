#!/usr/bin/env python3
import csv
import json
from collections import defaultdict
from pathlib import Path

CSV_PATH = Path("data/raw/ons_ward_pcon_lad_2024.csv")
SEATS_DIR = Path("data/output/seats")
OUT_DIR = Path("data/output/context")
OUT_DIR.mkdir(parents=True, exist_ok=True)

if not CSV_PATH.exists():
    print(f"Missing {CSV_PATH}. Download the ONS Ward -> PCON (July 2024) -> LAD CSV and save it there first.")
    raise SystemExit(1)

pcon_councils = defaultdict(dict)
pcon_wards = defaultdict(int)

with CSV_PATH.open(encoding="utf-8-sig") as f:
    for row in csv.DictReader(f):
        pcon = row.get("PCON24CD", "").strip()
        lad_code = row.get("LAD24CD", "").strip()
        lad_name = row.get("LAD24NM", "").strip()
        if pcon and lad_code:
            pcon_councils[pcon][lad_code] = {"name": lad_name, "ons_code": lad_code}
            pcon_wards[pcon] += 1

for seat_path in sorted(SEATS_DIR.glob("*.json")):
    seat = json.loads(seat_path.read_text(encoding="utf-8"))
    slug, ons_code = seat["slug"], seat.get("id", "")
    out_file = OUT_DIR / f"{slug}.json"
    existing = json.loads(out_file.read_text(encoding="utf-8")) if out_file.exists() else {}

    payload = {
        "slug": slug,
        "ons_code": ons_code,
        "ward_count": pcon_wards.get(ons_code, 0),
        "predecessor": existing.get("predecessor"),
        "councils": list(pcon_councils.get(ons_code, {}).values()),
        "mayor": existing.get("mayor"),
        "london_assembly": existing.get("london_assembly"),
    }
    out_file.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")

print(f"Done! Updated {len(list(OUT_DIR.glob('*.json')))} context files with zero rate limits.")
