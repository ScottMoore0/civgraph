// @ts-check
/**
 * The words the fifth publish (26 Dec 2026) puts before readers outside the keyed lines, by place, for
 * the owner's sign-off (scripts/check/rules/owner-wording.mjs; the kinds are listed in
 * packages/core/src/owner-wording.mjs). A place that covers several texts gives them a line each, and
 * a "forms" place gives each wording once, its numbers as {n}. Unit test wording-places.test.mjs.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

/** @typedef {{ title?: string }} Source */

/** The words in the brackets that end a source's title, its numbers as {n}: "(electorate {n})". */
const TITLE_WORDS = /\(([^()]*[a-z]{3}[^()]*(?:\([^()]*\)[^()]*)*)\)$/;
/** @param {string} text */
const form = (text) => text.replace(/\d+(?:,\d{3})*/g, '{n}');
/** @param {Iterable<string>} texts @returns {string | null} */
const lines = (texts) => [...new Set(texts)].sort().join('\n') || null;

/** Every value at a dotted path, "*" for each member; a record gives its values in one line. @param {unknown} value @param {string[]} steps @returns {string[]} */
function valuesAt(value, steps) {
  if (value === undefined || value === null) return [];
  const [step, ...rest] = steps;
  if (step === undefined) return [typeof value === 'object' ? Object.values(value).join(' | ') : String(value)];
  if (typeof value !== 'object') return [];
  if (step === '*') return Object.values(value).flatMap((v) => valuesAt(v, rest));
  return valuesAt(/** @type {Record<string, unknown>} */ (value)[step], rest);
}

/**
 * The reader of these places, for one repository.
 * @param {string} root
 * @returns {(place: string) => string | null | undefined}  undefined for a kind this does not hold
 */
export function wordingPlaces(root) {
  /** @type {Map<string, any>} */
  const read = new Map();
  /** A JSON file of the repository, read once; null where there is none. @param {string} file */
  const json = (file) => {
    const full = path.join(root, file);
    if (!read.has(file)) read.set(file, existsSync(full) ? JSON.parse(readFileSync(full, 'utf8')) : null);
    return read.get(file);
  };
  const contests = 'data/elections-source/data/elections';
  /** @param {string} body @returns {any[]} every contest file of a body */
  const contestsOf = (body) => readdirSync(path.join(root, contests, body)).flatMap((date) => readdirSync(path.join(root, contests, body, date))
    .filter((f) => f.endsWith('.json') && f !== '_index.json').map((f) => json(`${contests}/${body}/${date}/${f}`)));
  /** @param {(Source | undefined)[]} sources */
  const titleForms = (sources) => lines(sources.flatMap((s) => { const m = TITLE_WORDS.exec(s?.title || ''); return m ? [form(String(m[1]))] : []; }));

  /** @type {Record<string, (rest: string[]) => string | null>} */
  const kinds = {
    'page-meta': ([page, field]) => {
      const file = path.join(root, 'site/pages', `${page}.html`);
      if (!existsSync(file)) return null;
      const html = readFileSync(file, 'utf8');
      const m = field === 'title' ? /<title>([^<]*)<\/title>/.exec(html) : new RegExp(`<meta name="${field}" content="([^"]*)">`).exec(html);
      return m?.[1] ?? null;
    },
    'page-heading': ([page, id]) => {
      const file = path.join(root, 'site/pages', `${page}.html`);
      return existsSync(file) ? new RegExp(`<h2 id="${id}">([^<]*)</h2>`).exec(readFileSync(file, 'utf8'))?.[1] ?? null : null;
    },
    'table-text': ([file, at]) => lines(valuesAt(json(`data/tables/${file}.json`), String(at).split('.'))),
    'table-forms': ([file, at]) => lines(valuesAt(json(`data/tables/${file}.json`), String(at).split('.')).map(form)),
    'body-facts': ([at]) => lines(valuesAt(json('data/offices/body-facts.json')?.facts, ['*', ...String(at).split('.')]).map(form)),
    'election-body': ([id, field]) => {
      const body = json('data/registries/election-bodies.json')?.bodies?.find((/** @type {{ id: string }} */ b) => b.id === id);
      return typeof body?.[String(field)] === 'string' ? body[String(field)] : null;
    },
    'office-name': ([id]) => json('data/offices/offices.json')?.offices?.find((/** @type {{ id: string }} */ o) => o.id === id)?.name ?? null,
    'institution-name': ([id]) => json('data/offices/offices.json')?.institutions?.find((/** @type {{ id: string }} */ i) => i.id === id)?.name ?? null,
    'tenure-title': ([file, ...words]) => json(`data/offices/tenures/${file}.json`)?.tenures?.find((/** @type {{ note?: string }} */ t) => t.note === words.join(':'))?.note ?? null,
    'tenure-text': ([file, field]) => lines((json(`data/offices/tenures/${file}.json`)?.tenures || []).flatMap((/** @type {any} */ t) => [t, ...(t.citations || [])].map((x) => x[String(field)]).filter(Boolean))),
    'person-fact': ([file, batch]) => lines(Object.values(json(`data/elections/persons/reference-${file}.json`)?.people || {}).flat()
      .filter((/** @type {any} */ f) => String(f.source?.fact || '').endsWith(`@${batch}`)).map((/** @type {any} */ f) => String(f.value))),
    'contest-note': ([contest, label]) => json(`${contests}/${contest}.json`)?.noteFields?.find((/** @type {string[]} */ n) => n[0] === label)?.[1] ?? null,
    'contest-source-forms': ([body]) => titleForms(contestsOf(String(body)).flatMap((c) => [c.source, ...(c.sources || [])])),
    'fix-source-forms': ([batch]) => titleForms((json('data/elections/corrections/source-checked-fixes.json')?.records || [])
      .filter((/** @type {any} */ r) => r.batch === batch || r.alsoBatches?.includes(batch)).flatMap((/** @type {any} */ r) => [r.source, ...(r.additionalSources || [])])),
  };
  return (place) => {
    const [kind, ...rest] = place.split(':');
    return kinds[String(kind)]?.(rest);
  };
}
