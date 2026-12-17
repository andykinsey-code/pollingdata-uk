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
                "timeline": seat.get("timeline") or [],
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

    # 5. Write /api/v1/manifest.json
    manifest = {
        "meta": META,
        "endpoints": {
            "manifest": "https://pollingdata.uk/api/v1/manifest.json",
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
