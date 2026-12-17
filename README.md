# PollingData.uk

Automated UK constituency-level polling projections, multi-model comparison engine (Uniform National Swing, Regional Proportional Swing, Demographic/MRP-Lite, and Combo Consensus), parliamentary activity tracker, and 1964–present historical archive.

## Data Pipeline (Twice Daily)

GitHub Actions (`.github/workflows/update.yml`) runs twice a day at `00:07` and `12:07` UTC:

1. `python scripts/run_pipeline.py` — updates national polling averages, lightweight seat indexes (`data/output/index.json`, `data/output/sim.json`), per-constituency bundles (`data/output/seats/{slug}.json` with embedded MP profile & 1964–2024 timeline), compact `seats.json`, poll archive, and voter breakdowns.
2. `python scripts/build_seo.py` — regenerates `sitemap.xml`, `robots.txt`, `_redirects`, and default OG assets.
3. `python scripts/fetch_parliament_activity.py` — incrementally ingests new Commons divisions and Hansard spoken contributions since the last cursor in `data/state/parliament_activity.json` (plus weekly MP contact refreshes) and writes static per-constituency bundles to `data/output/mp/{slug}.json`.

Historical 1964–2024 General Election datasets are split per election year in `data/output/history/{year}.json` (`scripts/build_history.py`).
