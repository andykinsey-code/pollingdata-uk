# PollingData.uk

An independent, open-data UK political polling and election intelligence platform. PollingData.uk aggregates British Polling Council (BPC) voting intention polls, runs four transparent seat projection models (UNS, RPS, Demographic/MRP-Lite, and Consensus), and pairs live polling with historical General Election results (1964–present) and Parliament activity.

Built as a static-first **Astro monorepo** on Cloudflare Pages and Workers to deliver fast, accessible, crawlable HTML alongside structured JSON datasets—designed as a reusable blueprint for future international rollouts (including `pollingdata.us`).

## Key Principles
- **Open & Attributable:** Derived averages, projections, and historical compilations are published under **CC BY 4.0** (please cite `pollingdata.uk`). Original poll wording and source tables remain the copyright of the respective polling organisations.
- **Transparent Modelling:** Raw published data, normalised figures, and modelled estimates are kept strictly separate with documented sources and methodologies.
- **Accessible by Default:** Data pages prioritise plain-HTML tables and clear takeaways alongside interactive visualisations.

---

# PollingData.uk

Automated UK constituency-level polling projections, multi-model comparison engine (Uniform National Swing, Regional Proportional Swing, Demographic/MRP-Lite, and Combo Consensus), parliamentary activity tracker, and 1964–present historical archive.

## Data Pipeline (Twice Daily)

GitHub Actions (`.github/workflows/update.yml`) runs twice a day at `00:07` and `12:07` UTC:

1. `python scripts/run_pipeline.py` — updates national polling averages, lightweight seat indexes (`data/output/index.json`, `data/output/sim.json`), per-constituency bundles (`data/output/seats/{slug}.json` with embedded MP profile & 1964–2024 timeline), compact `seats.json`, poll archive, and voter breakdowns.
2. `python scripts/build_seo.py` — regenerates `sitemap.xml`, `robots.txt`, `_redirects`, and default OG assets.
3. `python scripts/fetch_parliament_activity.py` — incrementally ingests new Commons divisions and Hansard spoken contributions since the last cursor in `data/state/parliament_activity.json` (plus weekly MP contact refreshes) and writes static per-constituency bundles to `data/output/mp/{slug}.json`.

Historical 1964–2024 General Election datasets are split per election year in `data/output/history/{year}.json` (`scripts/build_history.py`).

## Changelog (1.0.0 → 1.2.0)

### 1.2.0
- Merged the Astro monorepo migration (`astro-monorepo` into `main`)

### 1.1.0 – 1.1.1
- **1.1.1:** Added styling tokens, reusable site components, and modular Worker structure
- **1.1.0:** Split data into per-constituency static JSON, added twice-daily Parliament activity ingestion, and removed KV dependency

### 1.0.4 – 1.0.14
- **1.0.14:** Workers config, streaming SSR, Open Graph (OG) cards, and SEO updates
- **1.0.13:** Alt text and simulator constituency UI improvements
- **1.0.12:** Release `1.0.12`
- **1.0.11:** Fallback handling
- **1.0.9:** 30-day KV cache
- **1.0.8:** Constituency updates and fallback
- **1.0.7:** Worker constituency updates
- **1.0.4 – 1.0.6:** Minor Worker and caching updates
