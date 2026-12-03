/**
 * The shape of ./polls.data.js (built by scripts/build/elections-app/polls-data.mjs from
 * data/elections/polls/), for JSDoc only: nothing imports this file at run time.
 */
export {};

export interface PollRow {
  id: string; jurisdiction: string; pollster: string; client: string | null; fieldworkStart: string | null;
  fieldworkEnd: string; published: string | null; sample: number | null; method: string | null;
  figures: Record<string, number> | null; figuresFrom: string | null; citations: Array<{ url: string; host: string | null }>;
  foundVia: string | null; note: string | null;
}
export interface Jurisdiction { body: string; baseElection: string; since: string; seats: number; parties: string[] }
export interface SourceRow { id: string; name: string; url: string; covers: string; termsUrl: string | null; termsClass: string; termsQuote: string | null }
export interface PollsModule {
  checked: string;
  jurisdictions: Record<string, Jurisdiction>;
  datasets: Record<string, { name: string; url: string; accessed: string }>;
  sources: SourceRow[];
  polls: PollRow[];
}
