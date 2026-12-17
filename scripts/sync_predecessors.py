#!/usr/bin/env python3
"""
Fetch previous MP names from the UK Parliament Members API for seats
where the current MP was first elected in the 2024 General Election (or later).
Updates `predecessor` in data/output/context/<slug>.json without overwriting councils/mayor.
"""
import json
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SEATS_DIR = ROOT / "data" / "output" / "seats"
CTX_DIR = ROOT / "data" / "output" / "context"
CTX_DIR.mkdir(parents=True, exist_ok=True)

USER_AGENT = "pollingdata-uk-sync/1.3 (+https://pollingdata.uk)"


def fetch_json(url: str, timeout: int = 12):
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as exc:
        print(f"  ! WARN: {url} -> {exc}", file=sys.stderr)
        return None


def find_predecessor(constituency_id: int, current_mp_id: int):
    url = (
        f"https://members-api.parliament.uk/api/Location/Constituency/{constituency_id}"
        f"/Representations"
    )
    data = fetch_json(url)
    if not isinstance(data, dict):
        return None
    items = data.get("value") or []
    for entry in items:
        member = (entry.get("member") or {}).get("value") or {}
        mid = member.get("id")
        if mid and mid != current_mp_id:
            name = member.get("nameDisplayAs") or member.get("nameListAs")
            party = (member.get("latestParty") or {}).get("name")
            if name:
                return f"{name} ({party})" if party else name
    return None


def main():
    updated = 0
    for seat_path in sorted(SEATS_DIR.glob("*.json")):
        seat = json.loads(seat_path.read_text(encoding="utf-8"))
        mp = seat.get("mp") or {}
        mp_since = str(mp.get("mp_since") or "")
        if not mp_since or int(mp_since[:4]) < 2024:
            continue

        slug = seat["slug"]
        ctx_file = CTX_DIR / f"{slug}.json"
        ctx = json.loads(ctx_file.read_text(encoding="utf-8")) if ctx_file.exists() else {"slug": slug}

        # Skip if already populated
        if ctx.get("predecessor"):
            continue

        const_id = mp.get("constituency_id")
        mp_id = mp.get("mp_id")
        if not const_id or not mp_id:
            continue

        pred = find_predecessor(int(const_id), int(mp_id))
        if pred:
            ctx["predecessor"] = pred
            ctx_file.write_text(json.dumps(ctx, indent=2) + "\n", encoding="utf-8")
            print(f"✓ {slug}: predecessor -> {pred}")
            updated += 1
        time.sleep(0.15)  # Polite delay for Parliament API

    print(f"\nDone! Populated {updated} predecessor record(s).")


if __name__ == "__main__":
    main()
