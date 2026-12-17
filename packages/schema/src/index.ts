export * from "./config";
export * from "./jsonld";

export interface PollRecord {
  pollster: string;
  raw_date: string;
  sample_size: number;
  model_weight_pct?: number;
  in_active_window?: boolean;
  source_url?: string;
  [partyCode: string]: string | number | boolean | undefined;
}

export interface ModelSeatOutput {
  winner: string;
  shares: Record<string, number>;
  ranges: Record<string, [number, number]>;
}

export interface RepresentativeMeta {
  mp_id: number;
  mp_name: string;
  mp_party: string;
  mp_party_abbr?: string;
  mp_since?: string;
  portrait_url?: string;
  parliament_url?: string;
  constituency_id?: number;
  official_roles?: string[];
}

export interface HistoricalRecord {
  year: string;
  seat_name: string;
  region: string;
  winner: string;
  shares: Record<string, number>;
}

export interface SeatProjection {
  id: string;
  slug: string;
  name: string;
  region: string;
  winner_2024: string;
  baseline_2024: Record<string, number>;
  is_tossup: boolean;
  models: Record<string, ModelSeatOutput>;
  commentary: string;
  mp?: RepresentativeMeta | null;
  timeline?: HistoricalRecord[];
}

export interface SeatIndexRow {
  id: string;
  slug: string;
  name: string;
  region: string;
  winner_2024: string;
  is_tossup: boolean;
  models: Record<string, { winner: string; top_share: number; top_range: [number, number] }>;
}

export interface NationalSummary {
  updated_at: string;
  total_constituencies: number;
  history_years?: string[];
  latest_poll: PollRecord;
  polling_average: Record<string, number>;
  seat_projections: Record<string, Record<string, number>>;
  macro_body: string;
  macro_outcome: string;
  macro_commentary: string;
  recent_polls: PollRecord[];
}

export interface RepContact {
  type: string;
  email: string;
  phone: string;
  website: string;
  address: string;
}

export interface RepVote {
  division_id: number;
  number?: number;
  title: string;
  date: string;
  time?: string;
  ayes: number;
  noes: number;
  passed: boolean;
  vote: "Aye" | "No";
  teller?: boolean;
  proxy?: boolean;
  party_majority?: string | null;
  rebel?: boolean | null;
}

export interface RepSpeech {
  debate_id: string;
  title: string;
  date: string;
  section?: string;
  contributions: number;
  snippet?: string;
  url?: string;
}

export interface RepresentativeActivity {
  slug: string;
  member_id: number;
  member_name: string;
  updated_at: string;
  votes_through?: string | null;
  speeches_through?: string | null;
  contacts: RepContact[];
  votes: RepVote[];
  speeches: RepSpeech[];
}
