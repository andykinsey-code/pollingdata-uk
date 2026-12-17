import fs from "node:fs";
import path from "node:path";
import type {
  NationalSummary,
  PollRecord,
  RepresentativeActivity,
  SeatIndexRow,
  SeatProjection
} from "@pollingdata/schema";

const DATA_ROOT = path.resolve(process.cwd(), "../../data/output");

function readJson<T>(relPath: string): T {
  const full = path.join(DATA_ROOT, relPath);
  return JSON.parse(fs.readFileSync(full, "utf-8")) as T;
}

export function loadNational(): NationalSummary {
  return readJson<NationalSummary>("national.json");
}

export function loadSeatIndex(): SeatIndexRow[] {
  return readJson<SeatIndexRow[]>("index.json");
}

export function loadSimSeats(): SeatProjection[] {
  return readJson<SeatProjection[]>("sim.json");
}

export function loadFullSeats(): SeatProjection[] {
  return readJson<SeatProjection[]>("seats.json");
}

export function loadSeatBySlug(slug: string): SeatProjection {
  return readJson<SeatProjection>(`seats/${slug}.json`);
}

export function loadMpActivityBySlug(slug: string): RepresentativeActivity | null {
  const full = path.join(DATA_ROOT, `mp/${slug}.json`);
  if (!fs.existsSync(full)) return null;
  return JSON.parse(fs.readFileSync(full, "utf-8")) as RepresentativeActivity;
}

export function loadArchive(): { updated_at: string; total_polls: number; polls: PollRecord[] } {
  return readJson("archive.json");
}

export function loadVoterBreakdown(): {
  updated_at: string;
  headline_average: Record<string, number>;
  top_pollsters: string[];
  categories: Record<
    string,
    {
      label: string;
      groups: Record<
        string,
        {
          average: Record<string, number>;
          pollsters: { pollster: string; raw_date: string; sample_size: number; shares: Record<string, number> }[];
        }
      >;
    }
  >;
} {
  return readJson("voter_breakdown.json");
}
