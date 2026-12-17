#!/usr/bin/env python3
"""
1. Merge data/output/context/<slug>.json directly into data/output/seats/<slug>.json
   under the `context` key (single source of truth per constituency).
2. With --check, query the UK Parliament Members API and ONLY update a constituency
   JSON if its sitting MP (member_id) or official_roles changed.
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
CTX_DIR = ROOT / "data" / "output" / "context"
USER_AGENT = "pollingdata-uk-sync/1.3 (+https://pollingdata.uk)"


def fetch_json(url: str, timeout: int = 12):
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as exc:
        print(f"  ! WARN: {url} -> {exc}", file=sys.stderr)
        return None


def merge_context_into_seats():
    merged = 0
    for seat_path in sorted(SEATS_DIR.glob("*.json")):
        slug = seat_path.stem
        ctx_path = CTX_DIR / f"{slug}.json"
        if not ctx_path.exists():
            continue
        seat = json.loads(seat_path.read_text(encoding="utf-8"))
        ctx = json.loads(ctx_path.read_text(encoding="utf-8"))
        if seat.get("context") != ctx:
            seat["context"] = ctx
            seat_path.write_text(json.dumps(seat, separators=(",", ":")) + "\n", encoding="utf-8")
            merged += 1
    print(f"✓ Merged context into {merged} seat JSON file(s).")


def check_parliament_deltas(limit: int = 0):
    updated = 0
    checked = 0
    for seat_path in sorted(SEATS_DIR.glob("*.json")):
        if limit and checked >= limit:
            break
        seat = json.loads(seat_path.read_text(encoding="utf-8"))
        mp = seat.get("mp") or {}
        const_id = mp.get("constituency_id")
        if not const_id:
            continue

        checked += 1
        data = fetch_json(f"https://members-api.parliament.uk/api/Location/Constituency/{const_id}")
        val = (data or {}).get("value") or {}
        current = (val.get("currentRepresentation") or {}).get("member", {}).get("value") or {}
        new_id = current.get("id")
        new_name = current.get("nameDisplayAs")
        new_party = (current.get("latestParty") or {}).get("name")

        if not new_id or new_id == mp.get("mp_id"):
            time.sleep(0.1)
            continue

        # MP changed -> record old MP as predecessor and update ONLY this seat JSON
        old_name = mp.get("mp_name")
        old_party = mp.get("mp_party")
        ctx = seat.get("context") or {"slug": seat["slug"], "ons_code": seat.get("id", "")}
        if old_name:
            ctx["predecessor"] = f"{old_name} ({old_party})" if old_party else old_name

        mp["mp_id"] = new_id
        mp["mp_name"] = new_name or old_name
        mp["mp_party"] = new_party or old_party
        mp["mp_since"] = (current.get("latestHouseMembership") or {}).get("membershipStartDate", "")[:10]
        seat["mp"] = mp
        seat["context"] = ctx

        seat_path.write_text(json.dumps(seat, separators=(",", ":")) + "\n", encoding="utf-8")
        print(f"↻ UPDATED {seat['slug']}: {old_name} -> {new_name}")
        updated += 1
        time.sleep(0.15)

    print(f"Done! Checked {checked} seat(s), updated {updated} changed seat(s).")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--check", action="store_true", help="Check Parliament API and update only changed seats")
    parser.add_argument("--limit", type=int, default=0, help="Limit number of seats checked (for testing)")
    args = parser.parse_args()

    merge_context_into_seats()
    if args.check:
        check_parliament_deltas(limit=args.limit)


if __name__ == "__main__":
    main()
