import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CHANNEL_ADAPTERS,
  CrawlRefused,
  createLead,
  createPoliteFetcher,
  dedupSignatures,
  discoverChannels,
  extractBibliographyLeads,
  inferMachineReadability,
  inferRights,
  mergeLeads,
  parseCkanLeads,
  parseDigitalArchiveLeads,
  parseLeadsJsonl,
  parseLegislationGazetteLeads,
  parseParliamentLeads,
  parsePxstatLeads,
  scoreLead,
  serializeLeadsJsonl,
} from '@civgraph/intake/discovery.mjs';
import { archiveCitations, extractCitationUrls } from '../../scripts/intake/archive-citations-wayback.mjs';

test('scoreLead computes deterministic composite score: gapCoverage * rightsOpennessWeight * machineReadabilityWeight', () => {
  assert.equal(scoreLead({ gapCoverage: 100, rights: 'open-public', machineReadability: 'structured-api' }), 100);
  assert.equal(scoreLead({ gapCoverage: 100, rights: 'facts-only', machineReadability: 'searchable-pdf' }), 35.75);
  assert.equal(scoreLead({ gapCount: 20, rights: 'crown-expired', machineReadability: 'tabular-bulk' }), 17.1);
  assert.equal(scoreLead({ gapCoverage: 0, rights: 'open-public', machineReadability: 'structured-api' }), 0);
  assert.ok(
    scoreLead({ gapCoverage: 10, rights: 'open-public', machineReadability: 'structured-api' })
    > scoreLead({ gapCoverage: 10, rights: 'restricted', machineReadability: 'print-only' }),
  );
});

test('inferRights and inferMachineReadability map licences and formats cleanly', () => {
  assert.equal(inferRights('CC BY 4.0'), 'open-public');
  assert.equal(inferRights('UK Open Government Licence (OGL-3.0)'), 'open-public');
  assert.equal(inferRights('Crown copyright expired'), 'crown-expired');
  assert.equal(inferRights('All rights reserved'), 'facts-only');
  assert.equal(inferRights('Confidential personal archive'), 'restricted');

  assert.equal(inferMachineReadability(['JSON', 'CSV']), 'structured-api');
  assert.equal(inferMachineReadability(['GeoJSON', 'SHP']), 'geospatial-vector');
  assert.equal(inferMachineReadability(['CSV', 'XLSX']), 'tabular-bulk');
  assert.equal(inferMachineReadability(['PDF']), 'searchable-pdf');
  assert.equal(inferMachineReadability([]), 'html-scrape');
});

test('mergeLeads deduplicates by id, kind:key, DOI, ISBN, URL, and site domain while preserving held state', () => {
  const existing = [
    {
      id: 'site:oireachtas.ie',
      kind: 'site',
      key: 'oireachtas.ie',
      domain: 'oireachtas.ie',
      stage: 'held',
      channel: 'inline-citation',
      score: 2925,
      gap_articles: 412,
      held: ['oireachtas-debates-fulltext'],
      promoted: ['oireachtas-debates-fulltext'],
      dedupKeys: { kind: 'site', key: 'oireachtas.ie', domain: 'oireachtas.ie' },
      seenIn: ['1922 Irish general election'],
    },
    createLead({
      id: 'doi:10.1234/irish-hist-1',
      kind: 'paper',
      key: '10.1234/irish-hist-1',
      dedupKeys: { kind: 'paper', key: '10.1234/irish-hist-1', doi: '10.1234/irish-hist-1' },
      channel: 'digital-archives',
      rights: 'open-public',
      machineReadability: 'searchable-pdf',
      gapCount: 3,
    }),
  ];

  const incoming = [
    createLead({
      id: 'site:oireachtas.ie',
      kind: 'site',
      key: 'oireachtas.ie',
      channel: 'bibliography',
      url: 'https://www.oireachtas.ie/',
      rights: 'open-public',
      machineReadability: 'structured-api',
      gapCount: 5,
      seenIn: ['1923 Irish general election'],
    }),
    createLead({
      id: 'bib:duplicate-by-doi',
      kind: 'paper',
      key: 'dup-paper',
      dedupKeys: { kind: 'paper', key: 'dup-paper', doi: '10.1234/IRISH-HIST-1' },
      channel: 'bibliography',
      rights: 'open-public',
      machineReadability: 'searchable-pdf',
      gapCount: 10,
      title: 'Irish Electoral History',
    }),
    createLead({
      id: 'pxstat:cso:fy003a',
      kind: 'table',
      key: 'cso:FY003A',
      channel: 'pxstat-nisra',
      rights: 'open-public',
      machineReadability: 'structured-api',
      gapCount: 25,
    }),
  ];

  const res = mergeLeads(existing, incoming);
  assert.equal(res.added, 1);
  assert.equal(res.merged, 2);
  assert.equal(res.total, 3);

  const oir = res.leads.find((l) => l['id'] === 'site:oireachtas.ie');
  assert.ok(oir);
  assert.equal(oir['stage'], 'held');
  assert.deepEqual(oir['promoted'], ['oireachtas-debates-fulltext']);
  assert.deepEqual(oir['seenIn'], ['1922 Irish general election', '1923 Irish general election']);
  assert.deepEqual(oir['altChannels'], ['bibliography']);
  assert.equal(oir['gapCount'], 412);

  const paper = res.leads.find((l) => l['id'] === 'doi:10.1234/irish-hist-1');
  assert.ok(paper);
  assert.equal(paper['gapCount'], 10);
  assert.equal(paper['title'], 'Irish Electoral History');
  assert.ok(dedupSignatures(paper).includes('doi:10.1234/irish-hist-1'));

  const roundtrip = parseLeadsJsonl(serializeLeadsJsonl(res.leads));
  assert.equal(roundtrip.length, 3);
});

test('channel parsers normalize CKAN, PxStat, Legislation/Gazettes, Digital Archives, Parliaments, and Bibliography', () => {
  const ckan = parseCkanLeads(JSON.stringify({
    success: true,
    result: {
      results: [{
        name: 'ni-ward-boundaries',
        title: 'NI Ward Boundaries',
        license_title: 'UK Open Government Licence',
        organization: { title: 'OSNI' },
        resources: [{ format: 'GeoJSON', url: 'https://opendatani.gov.uk/wards.geojson' }],
      }],
    },
  }), 'opendatani.gov.uk', '2027-01-01');
  assert.equal(ckan.length, 1);
  assert.equal(ckan[0]?.id, 'ckan:opendatani.gov.uk:ni-ward-boundaries');
  assert.equal(ckan[0]?.rights, 'open-public');
  assert.equal(ckan[0]?.machineReadability, 'geospatial-vector');

  const px = parsePxstatLeads(JSON.stringify({
    link: { item: [{ label: 'Population by Electoral Division', href: 'https://ws.cso.ie/FY003A', extension: { matrix: 'FY003A' } }] },
  }), 'cso', 'ws.cso.ie');
  assert.equal(px[0]?.id, 'pxstat:cso:fy003a');
  assert.equal(px[0]?.channel, 'pxstat-nisra');

  const gaz = parseLegislationGazetteLeads(
    '<feed><entry><title>Representation of the People Act 1918</title><link href="https://www.legislation.gov.uk/ukpga/1918/64"/></entry></feed>',
    'uk-leg',
    'www.legislation.gov.uk',
  );
  assert.equal(gaz.length, 1);
  assert.equal(gaz[0]?.kind, 'statute');
  assert.equal(gaz[0]?.url, 'https://legislation.gov.uk/ukpga/1918/64');

  const ia = parseDigitalArchiveLeads(JSON.stringify({
    response: { docs: [{ identifier: 'thoms1921', title: "Thom's Directory 1921", publisher: 'Alex Thom', licenseurl: 'public domain' }] },
  }), 'ia');
  assert.equal(ia[0]?.id, 'archive:ia:thoms1921');

  const oa = parseDigitalArchiveLeads(JSON.stringify({
    results: [{ id: 'https://openalex.org/W1', doi: 'https://doi.org/10.5555/test.1', title: 'Irish Local Elections', open_access: { is_oa: true, oa_url: 'https://example.org/paper.pdf' } }],
  }), 'openalex');
  assert.equal(oa[0]?.id, 'doi:10.5555/test.1');
  assert.equal(oa[0]?.rights, 'open-public');

  const parl = parseParliamentLeads(JSON.stringify({
    results: [{ bill: { uri: 'https://data.oireachtas.ie/akn/ie/bill/2026/1', shortTitleEn: 'Electoral Reform Bill' } }],
  }), 'oireachtas', 'api.oireachtas.ie');
  assert.equal(parl[0]?.kind, 'parliament');

  const bibMd = [
    '# References',
    '- Walker, B. M. (1978). Parliamentary Election Results in Ireland, 1801-1922. Royal Irish Academy.',
    '- See DOI 10.1017/S0021121400012345 and ISBN 978-0-901714-12-1',
    '- Official site: https://www.cso.ie/en/census/',
  ].join('\n');
  const bibLeads = extractBibliographyLeads(bibMd, { seenIn: 'test-book' });
  assert.ok(bibLeads.some((l) => l.id === 'doi:10.1017/s0021121400012345'));
  assert.ok(bibLeads.some((l) => l.id === 'isbn:9780901714121'));
  assert.ok(bibLeads.some((l) => l.id === 'site:cso.ie'));
  assert.ok(bibLeads.some((l) => l.kind === 'book' && l.title?.includes('Parliamentary Election Results')));

  // Recursive JSON bibliography extraction
  const nestedJson = JSON.stringify({
    title: 'Primary Monograph',
    citations: [{ title: 'Nested Cited Book', isbn: '0-19-821737-4', references: [{ doi: '10.9999/deep.2' }] }],
  });
  const nestedLeads = extractBibliographyLeads(nestedJson, { maxDepth: 3 });
  assert.ok(nestedLeads.some((l) => l.id === 'isbn:0198217374'));
  assert.ok(nestedLeads.some((l) => l.id === 'doi:10.9999/deep.2'));
});

test('politeFetcher respects NEVER_ASKED, robots.txt, rate limit, and stops immediately on 403/429/challenge', async () => {
  const sleeps = [];
  const calls = [];
  const fetcher = createPoliteFetcher({
    minDelayMs: 2000,
    sleep: async (ms) => { sleeps.push(ms); },
    fetch: async (url) => {
      calls.push(url);
      if (url.endsWith('/robots.txt')) {
        return { status: 200, ok: true, text: async () => 'User-agent: *\nDisallow: /private/\nCrawl-delay: 4\n' };
      }
      if (url.includes('/challenge')) {
        return { status: 200, ok: true, text: async () => '<title>Just a moment...</title>cf-chl' };
      }
      if (url.includes('/rate-limit')) {
        return { status: 429, ok: false, text: async () => 'Too Many Requests' };
      }
      return { status: 200, ok: true, text: async () => '{"ok":true}' };
    },
  });

  // NEVER_ASKED host is skipped without calling fetch
  const barred = await fetcher.politeGet('https://data.gov.ie/api/3/action/package_search');
  assert.equal(barred.barred, true);
  assert.equal(calls.length, 0);

  // robots.txt Disallow blocks /private/
  const disallowed = await fetcher.politeGet('https://example.org/private/secret');
  assert.equal(disallowed.barred, true);
  assert.equal(calls.length, 1); // only robots.txt fetched

  // Allowed path waits Crawl-delay (4000 ms)
  const ok = await fetcher.politeGet('https://example.org/public/data.json');
  assert.equal(ok.ok, true);
  assert.ok(sleeps.includes(4000));

  // 429 and bot challenge throw CrawlRefused immediately
  await assert.rejects(() => fetcher.politeGet('https://example.org/rate-limit'), CrawlRefused);
  await assert.rejects(() => fetcher.politeGet('https://example.org/challenge'), CrawlRefused);
});

test('discoverChannels dry-run plans all 6 channels with zero network calls', async () => {
  let networkCalls = 0;
  const fetcher = createPoliteFetcher({
    fetch: async () => { networkCalls += 1; return { status: 200, ok: true, text: async () => '{}' }; },
    sleep: async () => {},
  });
  const allNames = [...CHANNEL_ADAPTERS.keys()];
  assert.deepEqual(allNames.sort(), ['bibliography', 'ckan', 'digital-archives', 'legislation-gazettes', 'parliaments', 'pxstat-nisra']);

  const out = await discoverChannels(allNames, {
    live: false,
    sources: ['See https://www.cso.ie/en/census/'],
    politeGet: fetcher.politeGet,
  });
  assert.equal(networkCalls, 0);
  assert.equal(out.results.length, 6);
  assert.equal(out.leads.length, 1);
});

test('archiveCitations dry-run and live availability/save respect politeness and NEVER_ASKED', async () => {
  const urls = extractCitationUrls('Ref 1: https://example.org/doc.pdf\nRef 2: https://web.archive.org/web/2020/https://example.org/old\nRef 3: https://data.gov.ie/x');
  assert.deepEqual(urls, ['https://data.gov.ie/x', 'https://example.org/doc.pdf']);

  const dry = await archiveCitations(urls, { live: false }, {
    fetch: async () => { throw new Error('must not fetch in dry-run'); },
    sleep: async () => {},
  });
  assert.equal(dry.barred, 1);
  assert.equal(dry.entries.find((e) => e.url === 'https://example.org/doc.pdf')?.status, 'dry-run');

  const sleeps = [];
  const live = await archiveCitations(['https://example.org/hit', 'https://example.org/miss'], { live: true, save: true }, {
    sleep: async (ms) => { sleeps.push(ms); },
    fetch: async (u) => {
      if (u.includes('available?url=https%3A%2F%2Fexample.org%2Fhit')) {
        return { status: 200, ok: true, text: async () => JSON.stringify({ archived_snapshots: { closest: { available: true, url: 'https://web.archive.org/web/20260101/https://example.org/hit', timestamp: '20260101' } } }) };
      }
      if (u.includes('available?url=https%3A%2F%2Fexample.org%2Fmiss')) {
        return { status: 200, ok: true, text: async () => JSON.stringify({ archived_snapshots: {} }) };
      }
      return { status: 200, ok: true, headers: { get: (k) => (k === 'content-location' ? '/web/20270101/https://example.org/miss' : null) }, text: async () => 'saved' };
    },
  });
  assert.equal(live.available, 1);
  assert.equal(live.saved, 1);
  assert.ok(sleeps.length >= 2);
});
