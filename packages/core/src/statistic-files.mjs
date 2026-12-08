/**
 * The files the map reads its statistics from: data/database/statistics/000.json to 063.json, each
 * holding the entries of data/database/data-entries.json whose ids fall to it, so that opening one
 * statistic does not fetch them all. Written by scripts/build/data-entries.mjs, not committed.
 * Pure.
 */
import { shardFile, shardOf } from './place-lookup.mjs';

export const STATISTIC_FILES_DIR = 'data/database/statistics';
const FILES = 64;

/** The file a statistic is in, by its id. @param {string} id */
export const statisticFile = (id) => `${STATISTIC_FILES_DIR}/${shardFile(shardOf(id, FILES))}`;

/** Every such file. */
export const STATISTIC_FILES = Array.from({ length: FILES }, (_, i) => `${STATISTIC_FILES_DIR}/${shardFile(i)}`);
