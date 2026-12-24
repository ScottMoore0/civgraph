/**
 * The source tables behind the statistics, for the Statistics section's count line (Phelim Birch,
 * 21 Dec 2026: "the amount of tables from NISRA etc that are listed as sources").
 *
 * Each entry of data/database/data-entries.json names its table or tables by their publishers' own
 * codes (`table`: "KS402NI and MS-E15", "KS102NI; T1_1"). A table is counted once however many maps are made from it:
 *   - by its code, which one publisher uses once (KS402NI, CT0129, HPA02, MYE01T04);
 *   - a CSO Small Area Population Statistics table by its code and census, as each census uses the
 *     same codes again (T1_1 of 2011, 2016 and 2022 are three tables);
 *   - a Census 2021 Flexible Table Builder table by the variable it was made for;
 *   - a deprivation measure's published results once for each measure (NIMDM2005, 2010 and 2017);
 *   - the census figures the Belfast and Ulster street directories repeat, once for every year they are drawn;
 *   - a printed census volume's table by its census, volume and number (1936 Volume 1 Table 11);
 *   - a parliamentary return by its volume and page in the House of Commons Papers (HC 1901 vol. LXIV p. 413);
 *   - a report's table by its author, year and first page (Harrison 1972 p. xvi).
 * A spreadsheet that is not a publisher's table (irish.xlsx, Phelim Birch's own from the census
 * reports) is not one. Anything else is a problem the catalogue check reports, never a guess. Pure.
 */

/** @typedef {{ id: string, table?: string, source?: { title?: string } }} SourcedEntry */

/** Sources that are a file of figures gathered from tables, not a table. */
const NOT_TABLES = new Set(['irish.xlsx']);
/** The builder's variables an all-island entry gives by name (scripts/ingest/census/build_island_stats.py). @type {Record<string, string>} */
const BUILDER_NAMES = { 'Ethnic Group': 'ETHNIC_GROUP_INTERMEDIATE', Religion: 'RELIGION_BELONG_TO_DVO', Tenure: 'HH_TENURE_AGG7' };

/**
 * The tables an entry was made from, each as a key that is the same wherever the table is used.
 * @param {SourcedEntry} entry
 * @returns {{ tables: string[], unknown: string[] }}
 */
export function sourceTables(entry) {
  /** @type {string[]} */
  const tables = [];
  /** @type {string[]} */
  const unknown = [];
  const title = entry.source?.title || '';
  const listed = String(entry.table || '').replace(/^Tables (\d+) and (\d+)$/, 'Table $1; Table $2').replaceAll('Flexible Table Builder, ', 'Flexible Table Builder:');
  for (const part of listed.split(/; | and |, /)) {
    const code = part.trim();
    if (NOT_TABLES.has(code)) continue;
    const builder = /^Flexible Table Builder(?::(\w+)| \(([^)]+)\))?$/.exec(code);
    if (builder) {
      const variable = builder[1] || BUILDER_NAMES[String(builder[2])];
      if (variable) tables.push(`builder ${variable}`);
      // Beside a Main Statistics table: the same question's variable, which the Northern Ireland entries name.
      else if (builder[2]) unknown.push(code);
      continue;
    }
    if (/^T\d+_\d+$/.test(code)) {
      const years = /CSO, Census (\d{4})(?: and Census (\d{4}))?, Small Area/.exec(title);
      for (const year of years ? years.slice(1).filter(Boolean) : []) tables.push(`${year} ${code}`);
      if (!years) unknown.push(code);
    } else if (/^(1971 )?Table \d+$/.test(code)) tables.push(code.startsWith('1971') ? code : `1981 ${code}`);
    // The 2011 Key Statistics for Small Areas go by their codes without the ending.
    else if (/^KS\d{3}$/.test(code)) tables.push(`${code}NI`);
    // A parliamentary return by its place in the House of Commons Papers (the 1901 return of local
    // government electors, HC 1901 vol. LXIV p. 413, whose sessional number is not known).
    else if (/^HC \d{4} vol\. [IVXLC]+ p\. \d+$/.test(code)) tables.push(code);
    // A table of a printed census volume (the CSO's scanned reports of 1936 to 1981).
    else if (/^\d{4} Volume \d+ Table \d+$/.test(code)) tables.push(code);
    // The Local Government Boundaries Commissioner's report of 1972, by the page its table starts on.
    else if (/^Harrison 1972 p\. [ivxlc]+$/.test(code)) tables.push(code);
    // The town figures of the censuses of 1851 to 1891, as the street directories repeat them (history_town_populations.py).
    else if (code === 'Ulster street directories') tables.push(code);
    else if (/^(MS-)?[A-Z]+\d+[A-Z\d]*$|^COUNTY_NI$|^[A-Z]{5,}$/.test(code)) tables.push(code);
    else unknown.push(code);
  }
  return { tables, unknown };
}

/**
 * How many tables a set of entries was made from, and the entries whose table is not recognised.
 * @param {SourcedEntry[]} entries
 * @returns {{ count: number, problems: string[] }}
 */
export function countSourceTables(entries) {
  /** @type {Set<string>} */
  const all = new Set();
  /** @type {string[]} */
  const problems = [];
  for (const entry of entries) {
    const { tables, unknown } = sourceTables(entry);
    for (const t of tables) all.add(t);
    if (unknown.length || (!tables.length && !NOT_TABLES.has(String(entry.table)))) problems.push(`${entry.id}: its source table "${entry.table || ''}" is not one the count knows (scripts/build/catalogue/source-tables.mjs)`);
  }
  return { count: all.size, problems };
}
