-- Country-agnostic D1 / SQLite relational schema for future dynamic queries,
-- vote rebellion analytics, and multi-country polling ingestion.

CREATE TABLE IF NOT EXISTS polls (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  country_code TEXT NOT NULL,
  pollster TEXT NOT NULL,
  fieldwork_date TEXT NOT NULL,
  sample_size INTEGER NOT NULL,
  shares_json TEXT NOT NULL,
  source_url TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_polls_country_date ON polls(country_code, fieldwork_date DESC);

CREATE TABLE IF NOT EXISTS electoral_units (
  id TEXT PRIMARY KEY,
  country_code TEXT NOT NULL,
  slug TEXT NOT NULL,
  name TEXT NOT NULL,
  region TEXT NOT NULL,
  baseline_year INTEGER NOT NULL,
  baseline_winner TEXT NOT NULL,
  baseline_shares_json TEXT NOT NULL,
  UNIQUE(country_code, slug)
);

CREATE TABLE IF NOT EXISTS representatives (
  id TEXT PRIMARY KEY,
  country_code TEXT NOT NULL,
  unit_id TEXT NOT NULL REFERENCES electoral_units(id),
  name TEXT NOT NULL,
  party_code TEXT NOT NULL,
  since_date TEXT,
  portrait_url TEXT,
  official_url TEXT,
  roles_json TEXT NOT NULL DEFAULT '[]'
);

CREATE TABLE IF NOT EXISTS legislative_votes (
  id TEXT PRIMARY KEY,
  country_code TEXT NOT NULL,
  vote_date TEXT NOT NULL,
  title TEXT NOT NULL,
  ayes INTEGER NOT NULL,
  noes INTEGER NOT NULL,
  passed INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS representative_votes (
  rep_id TEXT NOT NULL REFERENCES representatives(id),
  vote_id TEXT NOT NULL REFERENCES legislative_votes(id),
  position TEXT NOT NULL CHECK (position IN ('Aye', 'No', 'Abstain')),
  rebel INTEGER,
  PRIMARY KEY (rep_id, vote_id)
);
