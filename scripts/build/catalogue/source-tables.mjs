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
 *   - a printed census volume's table by its census, volume and number (1936 Volume 1 Table 11; 1936 Volume 3 Part 1 Table 12);
 *   - a table of the Northern Ireland censuses' general volume by its census and number (1951 General Report Table 11; 1981 Summary Report Table 4),
 *     and one the six county reports share by its census and number (1926 County Reports Table 5);
 *   - a parliamentary return by its volume and page in the House of Commons Papers (HC 1901 vol. LXIV p. 413), or a
 *     paper that is one table throughout by its session and number (HC 1824 (577), the census of 1821; Return 126 of
 *     1894, whose columns are of two years);
 *   - a paper of returns on parliamentary electors or a constituency's people, once by its session and number (H.C. 1844 (435)),
 *     whichever of its years or columns is drawn; a Command paper by its volume and page, which the source's title gives;
 *   - a report's table by its author, year and first page (Harrison 1972 p. xvi);
 *   - a table of the census county books of 1851 to 1911 by its census, which the source's title
 *     names: the townland table (1851 townland table) or a numbered one (Table XXIX of 1901).
 * A spreadsheet that is not a publisher's table (irish.xlsx, Phelim Birch's own from the census
 * reports) is not one, nor are the census household returns of 1901, 1911 and 1926, which Civgraph
 * totalled from the forms (w64-returns), nor the returns of about 1659, printed place by place. Anything else is a problem the catalogue check reports, never a guess. Pure.
 */

/** @typedef {{ id: string, table?: string, source?: { title?: string, url?: string } }} SourcedEntry */

/** Sources that are a file of figures gathered from tables, not a table. */
const NOT_TABLES = new Set(['irish.xlsx']);
/** Sources, by address, that are returns rather than tables: the National Archives' 1901, 1911 and 1926 household returns, and the returns of about 1659. */
const NOT_TABLE_SOURCES = new Set(['https://nationalarchives.ie/collections/search-the-census/', 'https://nationalarchives.ie/collections/search-the-1926-census/', 'https://archive.org/details/censusofirelandc0000seam']);
/** The censuses a county-book source names: "Census of Ireland, 1851 and 1911, county books: ...". */
const COUNTY_BOOK_YEARS = /^Census of Ireland, (\d{4})(?: and (\d{4}))?, county books/;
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
  for (const part of listed.split(/; | and |, (?!\d+\*\))/)) {
    const code = part.trim();
    // No table named is not a table of no name: the count below reports such an entry unless its source is listed.
    if (!code || NOT_TABLES.has(code)) continue;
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
    else if (/^HC \d{4} (vol\. [IVXLC]+ p\. \d+|\(\d+\))$/.test(code)) tables.push(code);
    else if (/^H\.C\. \d{4}(-\d{1,2})? \(\d+[^()]*\)$/.test(code)) tables.push(code.replace('H.C.', 'HC'));
    else if (/^Command paper \d{4}$/.test(code)) {
      const place = title.slice(title.indexOf(`(${code}, `) + 1).match(/^Command paper \d{4}, [ivxlc]+, \d+/);
      if (place) tables.push(place[0]);
      else unknown.push(code);
    }
    else if (/^\d{4} Return \d+ of \d{4}$/.test(code)) tables.push(code.slice(5)); // one return, whichever year's column is drawn
    // A table of a printed census volume (the CSO's scanned reports of 1936 to 1981).
    else if (/^\d{4} Volume \d+( Part \d+)? Table \d+$/.test(code)) tables.push(code);
    // A table of the Registrar General for Northern Ireland's general volume (the constituencies of 1926 to 1966).
    // or of its county reports, the same table in each (the county electoral divisions of 1926 and 1937).
    else if (/^\d{4} (County Reports|Summary Report|General (Report|Summary)) Table (\d+|[IVXLC]+)$/.test(code)) tables.push(code);
    // The Local Government Boundaries Commissioner's report of 1972, by the page its table starts on.
    else if (/^Harrison 1972 p\. [ivxlc]+$/.test(code)) tables.push(code);
    // The census county books of 1851 to 1911 (w64-townlands): a census's townland table, or a
    // numbered table of the census the title names (Table XXIX is in 1901 and in 1911).
    else if (/^\d{4} townland table$/.test(code)) tables.push(code);
    else if (code === 'Townland tables' || /^Table [IVXLC]+$/.test(code)) {
      const years = (COUNTY_BOOK_YEARS.exec(title) || []).slice(1).filter(Boolean);
      if (code === 'Townland tables' && years.length) for (const year of years) tables.push(`${year} townland table`);
      else if (years.length === 1) tables.push(`${years[0]} ${code}`);
      else unknown.push(code);
    }
    else if (/^(MS-)?[A-Z]+\d+[A-Za-z\d]*$|^COUNTY_NI$|^[A-Z]{5,}$/.test(code)) tables.push(code);
    else if (/^Pobal HP \d{4}$|^NI Census \d{4} Religion Report$|^1991 Irish Language & Summary Reports$|^HC \d{4}$/.test(code)) tables.push(code);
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
    const forms = !entry.table && NOT_TABLE_SOURCES.has(String(entry.source?.url || ''));
    if (unknown.length || (!tables.length && !forms && !NOT_TABLES.has(String(entry.table)))) problems.push(`${entry.id}: its source table "${entry.table || ''}" is not one the count knows (scripts/build/catalogue/source-tables.mjs)`);
  }
  return { count: all.size, problems };
}
