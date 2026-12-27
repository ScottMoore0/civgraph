// The returns of about 1659 ("census" or poll-tax returns), from Séamus Pender's edition of 1939, read from the page
// images: four statistics, the box a townland, parish, barony or county shows, and the full tables. Facts only.
import { definePlugin } from '@civgraph/intake/plugins.mjs';

export default definePlugin({
  id: 'census-1659',
  title: 'The returns of about 1659 (Pender)',
  kinds: ['sources'],
  personalData: { contains: true, handling: 'names-only', note: 'The principal people the returns name in about 1659, as printed. None is joined to a person on Civgraph.' },
  sources: [
    { id: 'pender-census-of-ireland-1659', title: 'Séamus Pender (ed.), A Census of Ireland, circa 1659 (Dublin, Stationery Office for the Irish Manuscripts Commission, 1939)', publisher: 'Irish Manuscripts Commission', url: 'https://archive.org/details/censusofirelandc0000seam', rights: 'facts-with-citation', note: 'Figures, names and places only; one phrase of the introduction is quoted.' },
  ],
  inputs: {
    tables: { description: 'the folder of tables read from the page images and matched to today’s townlands, parishes and baronies (places-1659.csv and eight more), 18 Dec 2026' },
    parishes: { description: 'the civil parishes map with its area ids (civil-parishes-area-ids-2026-12-08.fgb)' },
  },
  helpers: ['names_as_printed.py'],
  data: ['readings.txt', 'commissioners.txt', 'surnames.txt', 'matches.txt'],
  steps: {
    returns: {
      title: 'The map tables, the four statistics, and a file a county for the box',
      argv: ['python', 'scripts/ingest/census-1659/build_census_1659.py', '--tables', '{input:tables}', '--parishes', '{input:parishes}'],
      outputs: ['data/census/derived/ireland-1659-barony.csv', 'data/census/derived/ireland-1659-parish-2026-12-26-2.csv', 'data/database/data-entries/history-1659.json', 'data/census/derived/1659-2026-12-26-2/'],
    },
  },
});
