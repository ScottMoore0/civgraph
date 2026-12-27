// The National Library of Ireland's open map data: the Catholic parishes of its parish register films.
import { definePlugin } from '@civgraph/intake/plugins.mjs';

export default definePlugin({
  id: 'nli',
  title: "National Library of Ireland: Catholic parishes",
  kinds: ['maps'],
  personalData: { contains: false, handling: 'none' },
  sources: [{
    id: 'nli-parish-geodata', title: 'Catholic Parish Registers Geodata', publisher: 'National Library of Ireland', url: 'https://data.gov.ie/dataset/catholic-parish-registers-geodata', rights: 'CC-BY', licence: 'CC BY 4.0',
    note: 'Files at https://bitbucket.org/nlireland/parish_registers_geo_data, commit a4045a18 (17 Sep 2020). Its README traces the lines from map images of the Irish Times; the Library states no date for them.',
  }],
  inputs: {
    parishes: { description: 'parishes_ecc.geojson, as downloaded (sha256 df7b17d2...)' },
    cities: { description: 'city_parishes.geojson, as downloaded (sha256 d7e1c461...)' },
  },
  steps: {
    'catholic-parishes': {
      title: 'Write the Catholic parishes FlatGeobuf (1,066 areas), its broken rings mended and no line moved',
      argv: ['python', 'scripts/ingest/nli/catholic_parishes.py', '--parishes', '{input:parishes}', '--cities', '{input:cities}',
        '--out', '{out:render/source-cache/vector-intake/Catholic_Parishes_NLI_2026-12-23.fgb}'],
    },
  },
});
