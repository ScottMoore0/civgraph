/**
 * The shapes of the private polls files (polls.json, sources.json in CIVGRAPH_POLLS_DIR, served
 * through the ELECTIONS_POLLS store) and of the answer ./polls.js builds from them, for JSDoc
 * only: nothing imports this file at run time.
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
export type Datasets = Record<string, { name: string; url: string; accessed: string }>;
/** polls.json */
export interface PollsFile {
  schemaVersion: number;
  checked: string;
  jurisdictions: Record<string, Jurisdiction>;
  datasets: Datasets;
  polls: PollRow[];
}
/** sources.json */
export interface SourcesFile { schemaVersion: number; checked: string; sources: SourceRow[] }
/** What /_api/elections-preview/polls answers. */
export interface PollsAnswer {
  ok: true;
  checked: string;
  jurisdictions: Record<string, Jurisdiction>;
  datasets: Datasets;
  sources: SourceRow[];
  polls: PollRow[];
}
