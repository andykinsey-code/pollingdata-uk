#!/usr/bin/env python3
"""
Generate a read-only static JSON API under apps/uk/public/api/v1/
from data/output/seats/*.json.

Every payload includes a `meta` attribution block linking back to
pollingdata.uk, methodology, and editorial standards.
"""
import json
from datetime import datetime, timezone
from pathlib import Path


def _timeline_with_byelection(seat):
    tl = list(seat.get("timeline") or [])
    mp = seat.get("mp") or {}
    since = mp.get("mp_since") or ""
    if since > "2024-07-04":
        label = since[:4] + " By-election"
        if not any(r.get("year") == label for r in tl):
            party = (mp.get("mp_party") or "").lower()
            if "labour" in party:
                winner = "LAB"
            elif "conservative" in party:
                winner = "CON"
            elif "liberal democrat" in party:
                winner = "LD"
            elif "green" in party:
                winner = "GRN"
            elif "reform" in party:
                winner = "REF"
            elif "scottish national" in party:
                winner = "SNP"
            elif "plaid" in party:
                winner = "PC"
            else:
                winner = seat.get("winner_2024", "")
            tl.append({
                "year": label,
                "seat_name": seat.get("name", seat.get("slug", "")),
                "region": seat.get("region", ""),
                "winner": winner,
                "shares": (json.loads(Path("data/byelections.json").read_text(encoding="utf-8")).get(seat.get("slug", ""), {}).get("shares") if Path("data/byelections.json").exists() else None) or {"LAB": 0.0, "CON": 0.0, "REF": 0.0, "LD": 0.0, "GRN": 0.0, "SNP": 0.0, "PC": 0.0, "OTH": 0.0},
            })
    return tl


ROOT = Path(__file__).resolve().parent.parent
SEATS_DIR = ROOT / "data" / "output" / "seats"
OUT_DIR = ROOT / "apps" / "uk" / "public" / "api" / "v1"
SEATS_OUT = OUT_DIR / "seats"
SEATS_OUT.mkdir(parents=True, exist_ok=True)

GENERATED_AT = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

META = {
    "source": "pollingdata.uk",
    "version": "v1",
    "generated_at": GENERATED_AT,
    "license": "CC BY 4.0 — Attribution required with a link to https://pollingdata.uk",
    "methodology": "https://pollingdata.uk/methodology",
    "editorial_standards": "https://pollingdata.uk/editorial-standards",
    "sources": [
        "UK Parliament Members API (data.parliament.uk)",
        "ONS Open Geography Portal (Ward to PCON to LAD, July 2024)",
        "Publicly published UK polling datasets",
    ],
}


def build():
    index_items = []
    for seat_path in sorted(SEATS_DIR.glob("*.json")):
        seat = json.loads(seat_path.read_text(encoding="utf-8"))
        slug = seat["slug"]
        mp = seat.get("mp") or {}
        ctx = seat.get("context") or {}

        # 1. Compact index row for /api/v1/seats.json
        index_items.append({
            "slug": slug,
            "name": seat.get("name"),
            "ons_code": seat.get("id"),
            "region": seat.get("region"),
            "winner_2024": seat.get("winner_2024"),
            "projected_winner": (
                (seat.get("models") or {}).get("COMBO", {}).get("winner")
                or seat.get("projected_winner")
            ),
            "mp": {
                "name": mp.get("mp_name"),
                "party": mp.get("mp_party"),
                "since": mp.get("mp_since"),
            } if mp else None,
            "councils": [c.get("name") for c in (ctx.get("councils") or []) if c.get("name")],
            "ward_count": ctx.get("ward_count", 0),
            "url": f"https://pollingdata.uk/constituency/{slug}",
            "api_url": f"https://pollingdata.uk/api/v1/seats/{slug}.json",
            "history_url": f"https://pollingdata.uk/api/v1/seats/{slug}/history.json",
        })

        # 2. Full seat endpoint: /api/v1/seats/<slug>.json
        seat_payload = {
            "meta": {
                **META,
                "canonical_url": f"https://pollingdata.uk/constituency/{slug}",
            },
            "data": {
                "slug": slug,
                "name": seat.get("name"),
                "ons_code": seat.get("id"),
                "region": seat.get("region"),
                "winner_2024": seat.get("winner_2024"),
                "projection": seat.get("models") or {},
                "mp": mp,
                "context": ctx,
            },
        }
        (SEATS_OUT / f"{slug}.json").write_text(
            json.dumps(seat_payload, separators=(",", ":")) + "\n", encoding="utf-8"
        )

        # 3. Optional historic series: /api/v1/seats/<slug>/history.json
        hist_dir = SEATS_OUT / slug
        hist_dir.mkdir(parents=True, exist_ok=True)
        history_payload = {
            "meta": {
                **META,
                "canonical_url": f"https://pollingdata.uk/constituency/{slug}",
            },
            "data": {
                "slug": slug,
                "name": seat.get("name"),
                "timeline": _timeline_with_byelection(seat),
            },
        }
        (hist_dir / "history.json").write_text(
            json.dumps(history_payload, separators=(",", ":")) + "\n", encoding="utf-8"
        )

    # 4. Write /api/v1/seats.json index
    index_payload = {
        "meta": {**META, "count": len(index_items)},
        "data": index_items,
    }
    (OUT_DIR / "seats.json").write_text(
        json.dumps(index_payload, separators=(",", ":")) + "\n", encoding="utf-8"
    )

    # 4b. Write /api/v1/national.json (aggregate headline forecast)
    from collections import Counter, defaultdict
    proj_counts = Counter()
    base_counts = Counter()
    region_proj = defaultdict(Counter)

    for item in index_items:
        w_proj = item.get("projected_winner") or "Unknown"
        w_2024 = item.get("winner_2024") or "Unknown"
        reg = item.get("region") or "Unknown"
        proj_counts[w_proj] += 1
        base_counts[w_2024] += 1
        region_proj[reg][w_proj] += 1

    all_parties = sorted(set(proj_counts.keys()) | set(base_counts.keys()), key=lambda k: -proj_counts[k])
    net_change = {party: proj_counts[party] - base_counts[party] for party in all_parties}

    largest_party, largest_seats = proj_counts.most_common(1)[0] if proj_counts else ("Unknown", 0)
    majority_threshold = 326
    diff = largest_seats - majority_threshold
    outcome = f"{largest_party} majority of {largest_seats - (len(index_items) - largest_seats)}" if diff >= 0 else f"Hung Parliament ({largest_party} short by {abs(diff)})"

    national_payload = {
        "meta": {**META, "canonical_url": "https://pollingdata.uk/"},
        "data": {
            "total_seats": len(index_items),
            "majority_threshold": majority_threshold,
            "largest_party": largest_party,
            "largest_party_seats": largest_seats,
            "outcome_summary": outcome,
            "projected_seats": dict(proj_counts.most_common()),
            "baseline_2024_seats": dict(base_counts.most_common()),
            "net_change_vs_2024": net_change,
            "by_region": {r: dict(c.most_common()) for r, c in sorted(region_proj.items())},
        },
    }
    (OUT_DIR / "national.json").write_text(
        json.dumps(national_payload, indent=2) + "\n", encoding="utf-8"
    )

    # 5. Write /api/v1/manifest.json
    manifest = {
        "meta": META,
        "endpoints": {
            "manifest": "https://pollingdata.uk/api/v1/manifest.json",
            "national_forecast": "https://pollingdata.uk/api/v1/national.json",
            "seats_index": "https://pollingdata.uk/api/v1/seats.json",
            "seat_detail": "https://pollingdata.uk/api/v1/seats/{slug}.json",
            "seat_history": "https://pollingdata.uk/api/v1/seats/{slug}/history.json",
        },
        "seat_count": len(index_items),
    }
    (OUT_DIR / "manifest.json").write_text(
        json.dumps(manifest, indent=2) + "\n", encoding="utf-8"
    )

    print(f"✓ Built static JSON API v1: {len(index_items)} seats + history + manifest -> {OUT_DIR}")


if __name__ == "__main__":
    build()
