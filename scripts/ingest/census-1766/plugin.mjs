// The returns of families by religion made to the Irish House of Lords in 1766, for the 28 parishes four journal
// articles print. Facts only: the numbers of families, never the names.
import { definePlugin } from '@civgraph/intake/plugins.mjs';

export default definePlugin({
  id: 'census-1766',
  title: 'Families by religion in 1766',
  kinds: ['sources'],
  personalData: { contains: false, handling: 'none', note: 'Numbers of families only; the names in the returns are not taken.' },
  sources: [
    { id: 'murray-creggan-1766', title: "L. P. Murray, 'The History of the Parish of Creggan in the 17th and 18th Centuries', Journal of the County Louth Archaeological Society 8 (1934), pp. 156-162", publisher: 'County Louth Archaeological and Historical Society', url: 'https://doi.org/10.2307/27728408', rights: 'facts-with-citation' },
    { id: 'murray-ardee-1766', title: "L. P. Murray, 'A List of Families around Ardee, 1766', Journal of the County Louth Archaeological Society 10 (1941), pp. 72-76", publisher: 'County Louth Archaeological and Historical Society', url: 'https://doi.org/10.2307/27728536', rights: 'facts-with-citation' },
    { id: 'o-fiaich-louth-1766', title: "Tomás Ó Fiaich, 'The 1766 Religious Census for Some County Louth Parishes', Journal of the County Louth Archaeological Society 14 (1958), pp. 103-117", publisher: 'County Louth Archaeological and Historical Society', url: 'https://doi.org/10.2307/27728950', rights: 'facts-with-citation' },
    { id: 'o-fiaich-tyrone-1766', title: "Tomás Ó Fiaich, 'The 1766 Religious Census for Some County Tyrone Parishes', Seanchas Ardmhacha 4 (1960/1961), pp. 147-170", publisher: 'Cumann Seanchais Ard Mhacha', url: 'https://doi.org/10.2307/29740725', rights: 'facts-with-citation' },
  ],
  data: ['returns.txt'],
  steps: {
    returns: {
      title: 'The table and the statistic by civil parish, from returns.txt',
      argv: ['python', 'scripts/ingest/census-1766/build_returns_1766.py'],
      outputs: ['data/census/derived/ireland-1766-parish-2026-12-29.csv', 'data/database/data-entries/history-1766.json'],
    },
  },
});
