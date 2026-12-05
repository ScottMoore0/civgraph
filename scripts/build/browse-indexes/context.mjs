// The Browse index build's settings: the repository root, output folders, build time, limits and shard sizes.
import path from 'node:path';
import { BROWSE_DIR } from '@civgraph/loader/paths.mjs';

export const ROOT = process.cwd();
export const OUT_DIR = BROWSE_DIR;
export const DETAILS_DIR = path.join(OUT_DIR, 'details');

export const GENERATED_AT = new Date().toISOString();
export const SAMPLE_RELATED_LIMIT = 40;
export const FEATURE_SAMPLE_LIMIT = 600;
export const PERSON_RELATED_LIMIT = Number.POSITIVE_INFINITY;
export const PARTY_RELATED_LIMIT = Number.POSITIVE_INFINITY;
export const SOURCE_DETAIL_SHARD_DIR = 'source-shards';
export const SOURCE_DETAIL_SHARD_SIZE = 200;
export const REGISTER_INTEREST_INDEX_SHARD_DIR = 'register-interest-shards';
export const REGISTER_INTEREST_INDEX_SHARD_SIZE = 5000;
export const SOURCE_INDEX_SHARD_DIR = 'source-index-shards';
export const SOURCE_INDEX_SHARD_SIZE = 5000;
export const PERSON_INDEX_SHARD_DIR = 'person-shards';
export const PERSON_INDEX_SHARD_SIZE = 5000;
// election-contest-parents/<bucket>.json: contest slug -> election slug, in this many pieces.
export const CONTEST_PARENT_BUCKETS = 64;
// A party label with fewer appearances than this, in no election's party table and not in the
// party registry, is a ballot-paper label: listed only when the reader asks (buildParties).
export const BALLOT_LABEL_MAX_OCCURRENCES = 10;
