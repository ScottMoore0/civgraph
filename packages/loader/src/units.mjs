/**
 * Units of a transform (wave 45, owner's approval of 6 Dec 2026, "Do 1-5", item 5): the generator's
 * side of a step that builds its output one part at a time, an election at a time, and keeps the
 * parts whose inputs have not changed since the last build.
 *
 * records:build (build-records-db.mjs) runs such a step with two variables:
 *   CIVGRAPH_UNIT_PLAN  a JSON file (UnitPlan): the run whose unit caches may be read (readRun),
 *                       the run this one writes (writeRun), the units the last run built (known),
 *                       and those whose own paths changed since (stale): incremental.mjs unitPlan
 *   CIVGRAPH_UNIT_MODE  'units' when this command may keep units (nothing else it read changed),
 *                       else 'all'
 * Without CIVGRAPH_UNIT_PLAN (any run outside records:build) a generator builds everything, as before.
 *
 * Under the read tracer (trace-reads.cjs), the generator marks the unit it is building (inUnit), so
 * each path touched there belongs to that unit; declares the roots under which a path belongs to a
 * unit (declareRoot), the inputs whose effect reaches a unit only through the arguments the generator
 * compares itself (declareKeyed), and the outputs it writes whole every run (declareOutput); and says
 * which units it kept unbuilt (carry), so their paths stay in the step's record. Without the tracer
 * these do nothing.
 *
 * A unit is kept only when: the plan allows units for this command, the last run built it (known),
 * none of its paths changed (not stale), and the generator's own record of it (its arguments, in the
 * unit cache of readRun) is the same. The unit caches are files tmp/records/units-<name>-<run>.json,
 * never a step's input in the trace (build-records-db.mjs ownFile); a build removes those of runs no
 * step record names any more.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';

/**
 * @typedef {{ step: string, readRun: string | null, writeRun: string, known: string[], stale: string[] }} UnitPlanFile
 * @typedef {UnitPlanFile & { mode: 'units' | 'all', dir: string, knownSet: Set<string>, staleSet: Set<string> }} UnitPlan
 * @typedef {{ unit: (id: string | null) => void, declare: (kind: 'root' | 'keyed' | 'output', p: string) => void, carry: (id: string) => void }} TracerUnits
 */

const API = Symbol.for('civgraph.recordsReadTracer.units');

/** The tracer's unit API, when the process is traced. @returns {TracerUnits | null} */
function tracer() {
  return /** @type {TracerUnits | undefined} */ (/** @type {Record<symbol, unknown>} */ (/** @type {unknown} */ (globalThis))[API]) || null;
}

/**
 * Write a step's plan (records:build's side) and answer its file. A build's first write: a fresh
 * checkout has no build folder yet, and GitHub's test run stopped here from 30 November 2026.
 * @param {string} dir the build folder
 * @param {UnitPlanFile} plan
 */
export function writeUnitPlan(dir, plan) {
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `units-plan-${plan.step}.json`);
  writeFileSync(file, `${JSON.stringify(plan)}\n`);
  return file;
}

/**
 * This command's plan, or null outside records:build.
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {UnitPlan | null}
 */
export function unitPlan(env = process.env) {
  const file = env['CIVGRAPH_UNIT_PLAN'];
  if (!file) return null;
  /** @type {UnitPlanFile} */
  const plan = JSON.parse(readFileSync(file, 'utf8'));
  const mode = env['CIVGRAPH_UNIT_MODE'] === 'units' && plan.readRun ? 'units' : 'all';
  return { ...plan, mode, dir: path.dirname(path.resolve(file)), knownSet: new Set(plan.known), staleSet: new Set(plan.stale) };
}

/**
 * Whether unit `id` may be kept as the last run left it (its own record still to be compared by the caller).
 * @param {UnitPlan | null} plan
 * @param {string} id
 */
export function mayKeep(plan, id) {
  return Boolean(plan && plan.mode === 'units' && plan.knownSet.has(id) && !plan.staleSet.has(id));
}

/** @param {UnitPlan} plan @param {string} name @param {string} run */
const cacheFile = (plan, name, run) => path.join(plan.dir, `units-${name}-${run}.json`);

/**
 * The unit cache `name` of the run the plan reads, or null (no plan, mode 'all', or none written).
 * @template T
 * @param {UnitPlan | null} plan
 * @param {string} name
 * @returns {T | null}
 */
export function readUnitCache(plan, name) {
  if (!plan || plan.mode !== 'units' || !plan.readRun) return null;
  const file = cacheFile(plan, name, plan.readRun);
  if (!existsSync(file)) return null;
  try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return null; }
}

/**
 * The unit cache `name` this run has written already (an earlier command of the step), or null.
 * @template T
 * @param {UnitPlan | null} plan
 * @param {string} name
 * @returns {T | null}
 */
export function readThisRunCache(plan, name) {
  if (!plan) return null;
  const file = cacheFile(plan, name, plan.writeRun);
  if (!existsSync(file)) return null;
  return JSON.parse(readFileSync(file, 'utf8'));
}

/**
 * Write this run's unit cache `name` (through a rename: a crash leaves none or the whole file).
 * @param {UnitPlan | null} plan
 * @param {string} name
 * @param {unknown} data
 */
export function writeUnitCache(plan, name, data) {
  if (!plan) return;
  const file = cacheFile(plan, name, plan.writeRun);
  writeFileSync(`${file}.next`, `${JSON.stringify(data)}\n`);
  renameSync(`${file}.next`, file);
}

/**
 * Run fn as unit `id`: every path it touches, under a declared root, belongs to the unit.
 * @template T
 * @param {string} id
 * @param {() => T} fn
 * @returns {T}
 */
export function inUnit(id, fn) {
  const t = tracer();
  if (!t) return fn();
  t.unit(id);
  try {
    const out = fn();
    if (out instanceof Promise) return /** @type {T} */ (/** @type {unknown} */ (out.finally(() => t.unit(null))));
    t.unit(null);
    return out;
  } catch (error) {
    t.unit(null);
    throw error;
  }
}

/** A root under which the paths a unit touches are its own. @param {string} root */
export function declareRoot(root) { tracer()?.declare('root', root); }
/** An input whose effect on a unit reaches it only through the unit's arguments. @param {string} file */
export function declareKeyed(file) { tracer()?.declare('keyed', file); }
/** An output written whole every run. @param {string} file */
export function declareOutput(file) { tracer()?.declare('output', file); }
/** Unit `id` was kept unbuilt: its paths are carried into the step's record. @param {string} id */
export function carry(id) { tracer()?.carry(id); }
