# UK Ingestion Pipeline (`pipelines/uk-ingest`)

UK polling, parliamentary metadata, and Hansard/Commons Votes ingestion currently lives in the repository's `scripts/` directory and runs twice daily via `.github/workflows/update.yml`:

- `scripts/run_pipeline.py` — BPC polls, multi-model projections, `data/output/seats/{slug}.json`, `index.json`, `sim.json`, `national.json`, `archive.json`, `voter_breakdown.json`.
- `scripts/fetch_parliament_activity.py` — Incremental Commons divisions, party rebellion flags, Hansard debate contributions, and weekly MP contacts (`data/output/mp/{slug}.json`).
- `scripts/enrich_parliament.py` — Current MP profiles, roles, portraits, and constituency boundaries.
- `scripts/build_history.py` — 1964–2024 General Election per-year archives (`data/output/history/{year}.json`).

Future country pipelines (e.g. `pipelines/us-ingest`) will follow the same contract, writing JSON matching `@pollingdata/schema`.
