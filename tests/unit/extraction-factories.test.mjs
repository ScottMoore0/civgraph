// @ts-check
/**
 * End-to-end unit tests for all 6 reusable, resumable, `intake.mjs`-compatible extraction factories
 * and the unified `scripts/intake/factory.mjs` CLI dispatcher.
 *
 *   node --test tests/unit/extraction-factories.test.mjs
 */
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { SCHEMA_PATH, loadBatch, validateBatch } from '@civgraph/intake/batch.mjs';
import { validateAgainstSchema } from '@civgraph/intake/schema.mjs';
import {
  buildIaIdentifier,
  buildIaMetadata,
  checkOwnerAccountDuplicates,
  decodeJsonStat,
  evaluateAcreageCrossCheck,
  generatePhelimSubmission,
  matchScheduleToTownlands,
  parseClmlXml,
  parseGazetteNotice,
  planPages,
  runCartographicDissolveFactory,
  runEntityResolutionFactory,
  runIaMirrorFactory,
  runOpenDataStatsFactory,
  runPrintedTablesFactory,
  runStatutoryGazetteFactory,
  scoreCandidateMatch,
  validateCrossFoot,
} from '@civgraph/intake/factories/index.mjs';
import { main as factoryCliMain } from '../../scripts/intake/factory.mjs';

const SCHEMA = JSON.parse(readFileSync(SCHEMA_PATH, 'utf8'));

/** @param {string} prefix */
function makeTempDir(prefix) {
  return mkdtempSync(path.join(tmpdir(), prefix));
}

/**
 * Validate a generated batch directory with both the raw JSON schema validator
 * and the full `intake.mjs` `validateBatch` pipeline (including SHA-256, figureSources,
 * personalData & address scans, rights checks).
 * @param {string} batchDir
 * @param {string} repoDir
 */
function assertBatchValidates(batchDir, repoDir) {
  const manifest = JSON.parse(readFileSync(path.join(batchDir, 'batch.json'), 'utf8'));
  const schemaErrors = validateAgainstSchema(manifest, SCHEMA);
  assert.deepEqual(schemaErrors, [], `batch.schema.json errors: ${schemaErrors.join('; ')}`);
  const batch = loadBatch(batchDir, { repo: repoDir });
  const result = validateBatch(batch, { checkPublicationGate: false });
  assert.deepEqual(result.errors, [], `validateBatch errors: ${result.errors.join('; ')}`);
}

// ============================================================================
// Factory 1 — Config-Driven Open-Data Statistics Factory
// ============================================================================

test('Factory 1 (open-data-stats): CSV recipe joins >=95%, checks component-sum & percent-sum invariants, emits CSV + data-entries + valid batch.json', () => {
  const work = makeTempDir('civgraph-f1-');
  try {
    const batchDir = path.join(work, 'batch');
    const checkpointPath = path.join(work, 'state', 'checkpoint.json');
    const sampleCsv = [
      'area_code,area_name,male,female,total,pct_male,pct_female',
      'ANTRIM,Antrim,520,480,1000,52.0,48.0',
      'ARMAGH,Armagh,410,390,800,51.25,48.75',
      'DOWN,Down,615,585,1200,51.25,48.75',
      'FERMANAGH,Fermanagh,250,250,500,50.0,50.0',
      'LONDONDERRY,Londonderry,460,440,900,51.11,48.89',
      'TYRONE-OLD,Tyrone,310,290,600,51.67,48.33',
    ].join('\n');

    /** @type {import('@civgraph/intake/factories/open-data-stats.mjs').OpenDataStatsRecipe} */
    const recipe = {
      batchId: 'ni-census-sex-sample-2021',
      title: 'NI 2021 sample county sex breakdown',
      date: '2026-12-30',
      cubeId: 'NISRA-SAMPLE-SEX-2021',
      inputFormat: 'csv',
      inputText: sampleCsv,
      geographyLayerId: 'counties-ni-2021',
      geographyKeys: ['ANTRIM', 'ARMAGH', 'DOWN', 'FERMANAGH', 'LONDONDERRY', 'TYRONE'],
      sourceKeyColumn: 'area_code',
      csvKeyColumn: 'civ_fid',
      crosswalk: { 'TYRONE-OLD': 'TYRONE' },
      columnMappings: {
        Area: { from: 'area_name', transform: 'string' },
        Male: { from: 'male', transform: 'integer' },
        Female: { from: 'female', transform: 'integer' },
        Total: { from: 'total', transform: 'integer' },
        Pct_Male: { from: 'pct_male', transform: 'percent', decimals: 2 },
        Pct_Female: { from: 'pct_female', transform: 'percent', decimals: 2 },
      },
      valueColumn: 'Total',
      valueLabel: 'Total population',
      unit: 'persons',
      category: 'data-population',
      year: 2021,
      minJoinRate: 0.95,
      invariants: [
        { type: 'component-sum', parts: ['Male', 'Female'], total: 'Total' },
        { type: 'percent-sum', parts: ['Pct_Male', 'Pct_Female'], target: 100, tolerance: 0.1 },
        { type: 'non-negative', columns: ['Male', 'Female', 'Total'] },
      ],
      source: {
        id: 'nisra-census-2021',
        title: 'NISRA Census 2021 County Summary',
        publisher: 'NISRA',
        url: 'https://www.nisra.gov.uk/statistics/census/2021-census',
        licence: 'Open Government Licence v3.0',
        licenceShort: 'OGL v3.0',
        licenceUrl: 'https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/',
        rights: 'OGL',
      },
      output: {
        csvRepoPath: 'data/census/derived/ni-2021-sample-sex.csv',
        dataEntriesRepoPath: 'data/database/data-entries/ni-2021-sample-sex.json',
        entryId: 'ni-2021-sample-sex',
      },
    };

    const res = runOpenDataStatsFactory(recipe, { batchDir, checkpointPath });
    assert.equal(res.ok, true, `Expected ok, got errors: ${res.errors.join('; ')}`);
    assert.equal(res.joinReport.matchedKeys, 6);
    assert.equal(res.joinReport.rawJoinRate, 1);
    assert.deepEqual(res.invariantViolations, []);
    assert.match(res.csvText, /^civ_fid,Area,Male,Female,Total,Pct_Male,Pct_Female\n/);
    assert.match(res.csvText, /TYRONE,Tyrone,310,290,600,51\.67,48\.33/);
    assert.equal(res.dataEntriesPatch.dataEntries.length, 1);
    assert.equal(res.dataEntriesPatch.dataEntries[0]?.['id'], 'ni-2021-sample-sex');
    assert.ok(existsSync(checkpointPath));
    assertBatchValidates(batchDir, work);

    // Resumable run re-uses checkpoint cleanly
    const resumed = runOpenDataStatsFactory(recipe, { batchDir, checkpointPath, resume: true });
    assert.equal(resumed.ok, true);
    assert.equal(resumed.csvText, res.csvText);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

test('Factory 1 (open-data-stats): supports JSON-stat 2.0 decoding and flags join-rate / invariant violations', () => {
  /** @type {import('@civgraph/intake/factories/open-data-stats.mjs').JsonStatCube} */
  const cube = {
    id: ['area', 'metric'],
    size: [2, 3],
    dimension: {
      area: {
        category: {
          index: ['A1', 'A2'],
          label: { A1: 'District One', A2: 'District Two' },
        },
      },
      metric: {
        category: {
          index: { male: 0, female: 1, total: 2 },
          label: { male: 'Male', female: 'Female', total: 'Total' },
        },
      },
    },
    value: [100, 105, 205, 50, 60, 120], // A2 total=120 != 50+60=110
  };

  const decoded = decodeJsonStat(cube, { keyDimension: 'area', measureDimension: 'metric' });
  assert.equal(decoded.length, 2);
  assert.equal(decoded[0]?.['total'], '205');

  const res = runOpenDataStatsFactory({
    batchId: 'jsonstat-invariant-check',
    title: 'JSON-stat invariant test',
    date: '2026-12-30',
    inputFormat: 'json-stat',
    jsonStat: cube,
    jsonStatKeyDimension: 'area',
    jsonStatMeasureDimension: 'metric',
    geographyLayerId: 'sample-districts',
    geographyKeys: ['A1', 'A2', 'A3', 'A4'],
    sourceKeyColumn: 'area',
    documentedBlanks: { A3: 'Uninhabited island' }, // A4 remains undocumented -> 2/3 = 66.7% < 95%
    columnMappings: {
      Male: { from: 'male', transform: 'integer' },
      Female: { from: 'female', transform: 'integer' },
      Total: { from: 'total', transform: 'integer' },
    },
    valueColumn: 'Total',
    valueLabel: 'Total',
    unit: 'persons',
    category: 'data-population',
    invariants: [{ type: 'component-sum', parts: ['Male', 'Female'], total: 'Total' }],
    source: { id: 'cso-pxstat-sample', title: 'CSO PxStat Sample', rights: 'CC-BY' },
    output: {
      csvRepoPath: 'data/census/derived/sample-jsonstat.csv',
      dataEntriesRepoPath: 'data/database/data-entries/sample-jsonstat.json',
      entryId: 'sample-jsonstat',
    },
  });

  assert.equal(res.ok, false);
  assert.deepEqual(res.joinReport.documentedBlankKeys, ['A3']);
  assert.deepEqual(res.joinReport.undocumentedMissingKeys, ['A4']);
  assert.equal(res.invariantViolations.length, 1);
  assert.equal(res.invariantViolations[0]?.key, 'A2');
  assert.equal(res.invariantViolations[0]?.diff, 10);
});

// ============================================================================
// Factory 2 — Hybrid Printed Table & Directory Factory
// ============================================================================

test('Factory 2 (printed-tables): plans resumable pages and routes cross-foot & schema mismatches into review-queue.json', () => {
  const work = makeTempDir('civgraph-f2-');
  try {
    const batchDir = path.join(work, 'batch');
    const checkpointPath = path.join(work, 'state', 'pages.json');

    const initialPlan = planPages({
      bookId: 'census-1926-antrim',
      edition: '1926',
      pageRanges: [{ start: 10, end: 12, section: 'Table 5', columns: 2, dpi: 400 }],
    });
    assert.equal(initialPlan.items.length, 3);
    assert.equal(initialPlan.pendingCount, 3);
    assert.equal(initialPlan.items[0]?.dpi, 400);

    const rows = [
      {
        rowId: 'antrim-1',
        values: { district: 'Ballycastle', male: 100, female: 110, total: 210, acres: 500 },
        provenance: { book: 'census-1926-antrim', edition: '1926', page: 10, column: 1 },
      },
      {
        // Corrupt OCR: 200 + 250 = 450 != printed 460
        rowId: 'antrim-2',
        values: { district: 'Ballymena', male: 200, female: 250, total: 460, acres: 700 },
        provenance: { book: 'census-1926-antrim', edition: '1926', page: 11, column: 2 },
      },
      {
        rowId: 'antrim-3',
        values: { district: 'Larne', male: 150, female: 150, total: 300, acres: 800 },
        provenance: { book: 'census-1926-antrim', edition: '1926', page: 12, column: 1 },
      },
    ];

    const cf = validateCrossFoot(rows, {
      book: 'census-1926-antrim',
      edition: '1926',
      rowSumRules: [{ parts: ['male', 'female'], total: 'total', label: 'male + female == total' }],
      columnTotalRules: [{ column: 'acres', printedTotal: 2050, label: 'County printed acreage', page: 12, columnIndex: 1 }],
    });
    assert.equal(cf.passedRows.length, 2);
    assert.equal(cf.failedRows.length, 1);
    assert.equal(cf.reviewQueue.length, 2); // 1 row mismatch + 1 column total mismatch
    assert.equal(cf.reviewQueue[0]?.page, 11);
    assert.equal(cf.reviewQueue[0]?.column, 2);
    assert.equal(cf.reviewQueue[1]?.checkType, 'column-cross-foot');
    assert.equal(cf.reviewQueue[1]?.diff, 50);

    const res = runPrintedTablesFactory({
      batchId: 'census-1926-antrim-table5',
      title: 'Census of NI 1926 County Antrim Table 5',
      date: '2026-12-30',
      bookId: 'census-1926-antrim',
      bookTitle: 'Census of Population of Northern Ireland 1926: County of Antrim',
      edition: '1926',
      pageRanges: [{ start: 10, end: 12, section: 'Table 5', columns: 2, dpi: 400 }],
      rowSchema: {
        district: { type: 'string', required: true },
        male: { type: 'integer', required: true, min: 0 },
        female: { type: 'integer', required: true, min: 0 },
        total: { type: 'integer', required: true, min: 0 },
        acres: { type: 'number', required: true, min: 0 },
      },
      extractedRows: rows,
      rowSumRules: [{ parts: ['male', 'female'], total: 'total' }],
      columnTotalRules: [{ column: 'acres', printedTotal: 2050, page: 12, columnIndex: 1 }],
      figureSources: { all: 1 },
      source: {
        id: 'rgni-census-1926-antrim',
        title: 'Registrar General for Northern Ireland, Census 1926 County of Antrim',
        publisher: 'HMSO Belfast',
        rights: 'OGL',
        licence: 'OGL v3.0',
      },
      output: {
        verifiedRepoPath: 'data/census/extracted/census-1926-antrim-t5.json',
      },
    }, { batchDir, checkpointPath });

    assert.equal(res.hasReviewItems, true);
    assert.equal(res.verifiedPayload.rows.length, 2);
    assert.deepEqual(res.verifiedPayload.rows[0]?.provenance, {
      book: 'census-1926-antrim',
      edition: '1926',
      page: 10,
      column: 1,
    });
    assert.ok(existsSync(path.join(batchDir, 'review-queue.json')));
    assertBatchValidates(batchDir, work);

    // Resume reads persisted checkpoint statuses
    const savedCheckpoint = JSON.parse(readFileSync(checkpointPath, 'utf8'));
    const resumedPlan = planPages({
      bookId: 'census-1926-antrim',
      edition: '1926',
      pageRanges: [{ start: 10, end: 13, section: 'Table 5' }],
    }, savedCheckpoint);
    assert.equal(resumedPlan.resumedCount, 3);
    assert.equal(resumedPlan.pendingCount, 1);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

// ============================================================================
// Factory 3 — Statutory & Gazette Parser Factory
// ============================================================================

test('Factory 3 (statutory-gazette): parses CLML XML + Gazette appointment & boundary transfer notices and emits valid batch.json', () => {
  const work = makeTempDir('civgraph-f3-');
  try {
    const batchDir = path.join(work, 'batch');
    const sampleClml = `<?xml version="1.0" encoding="UTF-8"?>
<Legislation xmlns="http://www.legislation.gov.uk/namespaces/legislation"
             xmlns:ukm="http://www.legislation.gov.uk/namespaces/metadata"
             xmlns:dc="http://purl.org/dc/elements/1.1/"
             DocumentURI="https://www.legislation.gov.uk/nisr/1973/251/made"
             RestrictExtent="N.I.">
  <ukm:Metadata>
    <dc:title>The Local Government (Boundaries) Order (Northern Ireland) 1973</dc:title>
    <dc:identifier>https://www.legislation.gov.uk/nisr/1973/251/made</dc:identifier>
    <ukm:PrimaryMetadata/>
    <ukm:SecondaryMetadata>
      <ukm:DocumentClassification>
        <ukm:DocumentMainType Value="NorthernIrelandStatutoryRule"/>
      </ukm:DocumentClassification>
      <ukm:Year Value="1973"/>
      <ukm:Number Value="251"/>
      <ukm:ComingIntoForce>
        <ukm:DateTime Date="1973-10-01"/>
      </ukm:ComingIntoForce>
    </ukm:SecondaryMetadata>
  </ukm:Metadata>
  <Body>
    <P1 id="article-1">
      <Pnumber>1</Pnumber>
      <Title>Citation and commencement</Title>
      <P1para><Text>This Order may be cited as the Local Government (Boundaries) Order (Northern Ireland) 1973.</Text></P1para>
    </P1>
  </Body>
  <Schedules>
    <Schedule id="schedule-1">
      <Number>SCHEDULE 1</Number>
      <TitleBlock><Title>Townland Transfers</Title></TitleBlock>
      <Tabular>
        <table>
          <thead>
            <tr><th>Source District</th><th>Target District</th><th>Parish</th><th>Townlands</th></tr>
          </thead>
          <tbody>
            <tr><td>Antrim Rural District</td><td>Newtownabbey Urban District</td><td>Carnmoney</td><td>Ballyduff, Ballyhenry</td></tr>
          </tbody>
        </table>
      </Tabular>
    </Schedule>
  </Schedules>
</Legislation>`;

    const clml = parseClmlXml(sampleClml);
    assert.equal(clml.type, 'NorthernIrelandStatutoryRule');
    assert.equal(clml.year, 1973);
    assert.equal(clml.number, 251);
    assert.equal(clml.commencementDate, '1973-10-01');
    assert.equal(clml.extent, 'N.I.');
    assert.equal(clml.licence, 'OGL v3.0');
    assert.equal(clml.sections.length, 1);
    assert.equal(clml.schedules.length, 1);
    assert.equal(clml.boundaryTransfers.length, 1);
    assert.deepEqual(clml.boundaryTransfers[0]?.townlands, ['Ballyduff', 'Ballyhenry']);

    const gazetteAppointment = parseGazetteNotice(
      'The Governor of Northern Ireland has been pleased to appoint James Alexander Hanna, Esq., to be Resident Magistrate for County Down, with effect from 14 March 1924.',
      { publication: 'Belfast Gazette', issue: '142', page: '87', date: '1924-03-21', url: 'https://www.thegazette.co.uk/Belfast/issue/142/page/87' },
    );
    assert.equal(gazetteAppointment.appointments.length, 1);
    assert.equal(gazetteAppointment.appointments[0]?.personName, 'James Alexander Hanna');
    assert.equal(gazetteAppointment.appointments[0]?.office, 'Resident Magistrate for County Down');
    assert.equal(gazetteAppointment.appointments[0]?.date, '1924-03-14');
    assert.equal(gazetteAppointment.appointments[0]?.gazetteIssue, '142');
    assert.equal(gazetteAppointment.appointments[0]?.gazettePage, '87');

    const gazetteTransfer = parseGazetteNotice(
      'Under S.R.&O. (N.I.) 1935, No. 48, the townlands of Tullymore and Drumlough in the parish of Dromore are hereby transferred from the Banbridge Rural District to the Dromore Urban District with effect from 1 April 1935.',
      { publication: 'Belfast Gazette', issue: '720', page: '112', date: '1935-04-05' },
    );
    assert.equal(gazetteTransfer.boundaryTransfers.length, 1);
    assert.deepEqual(gazetteTransfer.boundaryTransfers[0]?.townlands, ['Tullymore', 'Drumlough']);
    assert.deepEqual(gazetteTransfer.boundaryTransfers[0]?.parishes, ['Dromore']);
    assert.equal(gazetteTransfer.boundaryTransfers[0]?.sourceDistrict, 'Banbridge Rural District');
    assert.equal(gazetteTransfer.boundaryTransfers[0]?.targetDistrict, 'Dromore Urban District');
    assert.equal(gazetteTransfer.boundaryTransfers[0]?.effectiveDate, '1935-04-01');
    assert.match(gazetteTransfer.boundaryTransfers[0]?.sroCitation ?? '', /S\.R\.&O\./);

    const res = runStatutoryGazetteFactory({
      batchId: 'ni-statutory-gazette-sample',
      title: 'NI CLML & Belfast Gazette sample batch',
      date: '2026-12-30',
      clmlDocuments: [{ id: 'nisr-1973-251', xml: sampleClml }],
      gazetteNotices: [
        {
          id: 'bg-142-87',
          text: 'The Governor of Northern Ireland has been pleased to appoint James Alexander Hanna, Esq., to be Resident Magistrate for County Down, with effect from 14 March 1924.',
          publication: 'Belfast Gazette',
          issue: '142',
          page: '87',
          date: '1924-03-21',
        },
        {
          id: 'bg-720-112',
          text: 'Under S.R.&O. (N.I.) 1935, No. 48, the townlands of Tullymore and Drumlough in the parish of Dromore are hereby transferred from the Banbridge Rural District to the Dromore Urban District with effect from 1 April 1935.',
          publication: 'Belfast Gazette',
          issue: '720',
          page: '112',
          date: '1935-04-05',
        },
      ],
      sources: [
        { id: 'legislation-gov-uk', title: 'legislation.gov.uk CLML', rights: 'OGL', licence: 'OGL v3.0' },
        { id: 'belfast-gazette', title: 'The Belfast Gazette', rights: 'OGL', licence: 'OGL v3.0' },
      ],
      output: {
        statutesRepoPath: 'data/sources/statutory-sample.json',
        appointmentsRepoPath: 'data/sources/appointments-sample.json',
        transfersRepoPath: 'data/sources/transfers-sample.json',
      },
    }, { batchDir });

    assert.equal(res.ok, true);
    assert.equal(res.statutes.length, 1);
    assert.equal(res.appointments.length, 1);
    assert.equal(res.boundaryTransfers.length, 2);
    assertBatchValidates(batchDir, work);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

// ============================================================================
// Factory 4 — Deterministic Cartographic Townland-Dissolve + QA Factory
// ============================================================================

test('Factory 4 (cartographic-dissolve): isolates dual-claims & homonym collisions, flags acreage QA, enforces Rule #51 Phelim submission gate', () => {
  const work = makeTempDir('civgraph-f4-');
  try {
    const batchDir = path.join(work, 'batch');
    const referenceTownlands = [
      { id: 'TL-001', county: 'Antrim', parish: 'Carnmoney', townland: 'Ballyduff', acres: 300 },
      { id: 'TL-002', county: 'Antrim', parish: 'Carnmoney', townland: 'Ballyhenry', acres: 200 },
      { id: 'TL-003', county: 'Antrim', parish: 'Shankill', townland: 'Ballysillan', acres: 400 },
      { id: 'TL-004', county: 'Antrim', parish: 'Ballymoney', townland: 'Ballymore', acres: 250 },
      { id: 'TL-005', county: 'Antrim', parish: 'Ahoghill', townland: 'Ballymore', acres: 260 },
    ];

    const scheduleRows = [
      { unitId: 'ps-1', unitName: 'Newtownabbey PS', county: 'Antrim', parish: 'Carnmoney', townland: 'Ballyduff' },
      { unitId: 'ps-1', unitName: 'Newtownabbey PS', county: 'Antrim', parish: 'Carnmoney', townland: 'Ballyhenry' },
      // Dual-claim: TL-003 claimed by BOTH ps-1 and ps-2
      { unitId: 'ps-1', unitName: 'Newtownabbey PS', county: 'Antrim', parish: 'Shankill', townland: 'Ballysillan' },
      { unitId: 'ps-2', unitName: 'Belfast PS', county: 'Antrim', parish: 'Shankill', townland: 'Ballysillan' },
      // Collision: parish omitted and "Ballymore" exists twice in County Antrim -> must NEVER guess!
      { unitId: 'ps-2', unitName: 'Belfast PS', county: 'Antrim', townland: 'Ballymore' },
    ];

    const match = matchScheduleToTownlands(scheduleRows, referenceTownlands);
    assert.equal(match.matched.length, 2);
    assert.equal(match.dualClaims.length, 1);
    assert.equal(match.dualClaims[0]?.townlandId, 'TL-003');
    assert.equal(match.collisions.length, 1);
    assert.deepEqual(match.collisions[0]?.candidateTownlandIds, ['TL-004', 'TL-005']);

    const acreage = evaluateAcreageCrossCheck([
      { unitId: 'ps-1', unitName: 'Newtownabbey PS', dissolvedAcres: 505, printedAcres: 500 }, // +1% -> pass
      { unitId: 'ps-2', unitName: 'Belfast PS', dissolvedAcres: 1035, printedAcres: 1000 }, // +3.5% -> warn (>2%)
      { unitId: 'ps-3', unitName: 'Lisburn PS', dissolvedAcres: 1100, printedAcres: 1000 }, // +10% -> fail (>5%)
    ], { warnThresholdPct: 2, failThresholdPct: 5 });
    assert.equal(acreage.summary.passCount, 1);
    assert.equal(acreage.summary.warnCount, 1);
    assert.equal(acreage.summary.failCount, 1);
    assert.equal(acreage.flagged.length, 2);

    // Rule #51 gate rejects missing tracing disclosure
    const badSub = generatePhelimSubmission({
      title: 'NI Petty Sessions 1922',
      dates: '1922-1935',
      licence: 'OGL v3.0',
      primaryStatutorySources: [],
      tracingDisclosure: '',
      coveragePct: 98.5,
      knownGaps: [],
    });
    assert.equal(badSub.ok, false);
    assert.ok(badSub.errors.length >= 2);

    // Clean run with 0% AI tracing + clean schedule emits valid batch.json & Submission - Civgraph markdown
    const cleanRes = runCartographicDissolveFactory({
      batchId: 'ni-petty-sessions-sample',
      title: 'NI Petty Sessions 1922 (Sample)',
      date: '2026-12-30',
      scheduleRows: [
        { unitId: 'ps-1', unitName: 'Newtownabbey PS', county: 'Antrim', parish: 'Carnmoney', townland: 'Ballyduff' },
        { unitId: 'ps-1', unitName: 'Newtownabbey PS', county: 'Antrim', parish: 'Carnmoney', townland: 'Ballyhenry' },
      ],
      referenceTownlands,
      acreageUnits: [{ unitId: 'ps-1', unitName: 'Newtownabbey PS', dissolvedAcres: 500, printedAcres: 502 }],
      submission: {
        title: 'Northern Ireland Petty Sessions Districts (1922)',
        dates: '1922–1935',
        licence: 'OGL v3.0 (OSNI Townlands base)',
        primaryStatutorySources: ['S.R.&O. (N.I.) 1922, No. 17', 'Belfast Gazette, 1922'],
        tracingDisclosure: '0% AI tracing (100% deterministic OSNI townland dissolve)',
        coveragePct: 100,
        knownGaps: ['None in sample subset'],
      },
      sources: [{ id: 'osni-townlands', title: 'OSNI Open Data Townlands', rights: 'OGL', licence: 'OGL v3.0' }],
      output: {
        dissolvePlanRepoPath: 'data/maps/qa/ni-ps-dissolve.json',
        qaReportRepoPath: 'data/maps/qa/ni-ps-acreage.json',
        submissionRepoPath: 'data/maps/qa/ni-ps-submission.md',
      },
    }, { batchDir });

    assert.equal(cleanRes.ok, true);
    assert.match(cleanRes.submission.subject, /^Submission - Civgraph:/);
    assert.match(cleanRes.submission.markdown, /0% AI tracing/);
    assertBatchValidates(batchDir, work);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

// ============================================================================
// Factory 5 — Conservative Entity Resolution & Biographical Enrichment Workbench
// ============================================================================

test('Factory 5 (entity-resolution): auto-links ONLY verified deterministic IDs, queues biographical overlaps, rejects conflations', () => {
  const work = makeTempDir('civgraph-f5-');
  try {
    const batchDir = path.join(work, 'batch');

    // 1. Verified deterministic ID -> auto-link
    const autoEval = scoreCandidateMatch(
      { id: 'in-1', name: 'Seán Lemass', oireachtasId: 'Sean-Lemass.D.1924-11-18', birthYear: 1899 },
      { id: 'ex-1', name: 'Sean Lemass', oireachtasId: 'Sean-Lemass.D.1924-11-18', birthYear: 1899, deathYear: 1971 },
    );
    assert.equal(autoEval.band, 'auto-link');
    assert.deepEqual(autoEval.matchedDeterministicIds, ['oireachtasId:Sean-Lemass.D.1924-11-18']);

    // 2. Identical name + high biographical overlap WITHOUT deterministic ID -> MUST be review-queue (NEVER auto-link!)
    const reviewEval = scoreCandidateMatch(
      { id: 'in-2', name: 'John Murphy', birthYear: 1920, party: 'Labour', constituency: 'Cork South', activeSpan: [1951, 1965] },
      { id: 'ex-2', name: 'John Murphy', birthYear: 1920, party: 'Labour', constituency: 'Cork South', activeSpan: [1954, 1969] },
    );
    assert.equal(reviewEval.band, 'review-queue');
    assert.ok(reviewEval.score >= 80);

    // 3. Hard anti-conflation guards: lifespan / death-before-activity, gender, conflicting ID, Sr/Jr -> MUST reject-conflation!
    const lifespanReject = scoreCandidateMatch(
      { id: 'in-3', name: 'Patrick Gallagher', activeSpan: [1982, 1997], constituency: 'Donegal' },
      { id: 'ex-3', name: 'Patrick Gallagher', birthYear: 1871, deathYear: 1964, constituency: 'Donegal' },
    );
    assert.equal(lifespanReject.band, 'reject-conflation');
    assert.ok(lifespanReject.conflictReasons.some((r) => /after death year/i.test(r)));

    const genderReject = scoreCandidateMatch(
      { id: 'in-4', name: 'Alex Kelly', gender: 'female', county: 'Dublin' },
      { id: 'ex-4', name: 'Alex Kelly', gender: 'male', county: 'Dublin' },
    );
    assert.equal(genderReject.band, 'reject-conflation');
    assert.ok(genderReject.conflictReasons.some((r) => /gender conflict/i.test(r)));

    const idConflictReject = scoreCandidateMatch(
      { id: 'in-5', name: 'William Craig', wikidataId: 'Q999999' },
      { id: 'ex-5', name: 'William Craig', wikidataId: 'Q335220' },
    );
    assert.equal(idConflictReject.band, 'reject-conflation');

    const res = runEntityResolutionFactory({
      batchId: 'entity-res-sample',
      title: 'Conservative entity resolution sample',
      date: '2026-12-30',
      incoming: [
        { id: 'in-1', name: 'Seán Lemass', oireachtasId: 'Sean-Lemass.D.1924-11-18', birthYear: 1899 },
        { id: 'in-2', name: 'John Murphy', birthYear: 1920, party: 'Labour', constituency: 'Cork South', activeSpan: [1951, 1965] },
        { id: 'in-3', name: 'Patrick Gallagher', activeSpan: [1982, 1997], constituency: 'Donegal' },
      ],
      existing: [
        { id: 'ex-1', name: 'Sean Lemass', oireachtasId: 'Sean-Lemass.D.1924-11-18', birthYear: 1899, deathYear: 1971 },
        { id: 'ex-2', name: 'John Murphy', birthYear: 1920, party: 'Labour', constituency: 'Cork South', activeSpan: [1954, 1969] },
        { id: 'ex-3', name: 'Patrick Gallagher', birthYear: 1871, deathYear: 1964, constituency: 'Donegal' },
      ],
      sources: [{ id: 'oireachtas-members', title: 'Oireachtas Members Open Data', rights: 'CC-BY' }],
      output: {
        autoLinksRepoPath: 'data/persons/resolution/sample-auto-links.json',
        reviewQueueRepoPath: 'data/persons/resolution/sample-review-queue.json',
        rejectionsRepoPath: 'data/persons/resolution/sample-rejections.json',
      },
    }, { batchDir });

    assert.equal(res.ok, true);
    assert.equal(res.autoLinks.length, 1);
    assert.equal(res.reviewQueue.length, 1);
    assert.equal(res.rejectedConflations.length, 1);
    assertBatchValidates(batchDir, work);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

// ============================================================================
// Factory 6 — Internet Archive Mirroring & Link-Out Factory
// ============================================================================

test('Factory 6 (ia-mirror): blocks ScottMoore0 duplicates by identifier and source URL, dry-run by default, emits upload plan + source-ledger patch + valid batch.json', async () => {
  const work = makeTempDir('civgraph-f6-');
  try {
    const batchDir = path.join(work, 'batch');
    /** @type {string[]} */
    const queriedUrls = [];

    /** @type {import('@civgraph/intake/factories/ia-mirror.mjs').IaFetcher} */
    const mockFetcher = async (url) => {
      queriedUrls.push(url);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          response: {
            docs: [
              {
                identifier: 'civgraph-census-ni-1926-antrim-1926',
                title: 'Census NI 1926 Antrim',
                source: 'https://www.nisra.gov.uk/publications/1926-antrim.pdf',
              },
              {
                identifier: 'civgraph-existing-url-mirror',
                title: 'Boundary Report 1972',
                originalurl: 'https://www.example.gov.uk/reports/boundary-1972.pdf',
              },
            ],
          },
        }),
      };
    };

    assert.equal(buildIaIdentifier({ sourceId: 'Census NI 1926 Antrim', date: '1926-04-18' }), 'civgraph-census-ni-1926-antrim-1926');
    const sampleMeta = buildIaMetadata({
      sourceId: 'ni-boundary-1984',
      title: 'NI Local Government Boundaries Report 1984',
      mediatype: 'texts',
      licenseurl: 'https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/',
      source: 'https://www.example.gov.uk/reports/boundary-1984.pdf',
      creator: 'Local Government Boundaries Commissioner',
      date: '1984-06-01',
      subject: ['northern-ireland', 'boundaries'],
      description: 'Official boundary review report',
      localFiles: ['D:/sources/boundary-1984.pdf'],
    });
    assert.equal(sampleMeta.identifier, 'civgraph-ni-boundary-1984-1984');
    assert.ok(sampleMeta.subject.includes('civgraph'));

    const dupStandalone = await checkOwnerAccountDuplicates([sampleMeta], { fetcher: mockFetcher });
    assert.equal(dupStandalone.existingCount, 2);
    assert.equal(dupStandalone.duplicatesByIdentifier.size, 0);
    assert.match(queriedUrls[0] ?? '', /uploader%3AScottMoore0|uploader:ScottMoore0/);

    const res = await runIaMirrorFactory({
      batchId: 'ia-mirror-sample-2026',
      title: 'IA Mirror Sample Batch',
      date: '2026-12-30',
      items: [
        {
          // Duplicate by identifier
          sourceId: 'census-ni-1926-antrim',
          title: 'Census NI 1926 Antrim',
          mediatype: 'texts',
          licenseurl: 'https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/',
          source: 'https://www.nisra.gov.uk/publications/1926-antrim-copy.pdf',
          creator: 'RGNI',
          date: '1926',
          subject: ['census'],
          description: '1926 Antrim county report',
          localFiles: ['D:/sources/1926-antrim.pdf'],
        },
        {
          // Duplicate by source URL (even with different identifier!)
          sourceId: 'boundary-report-1972-alt',
          title: 'Boundary Report 1972',
          mediatype: 'texts',
          licenseurl: 'https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/',
          source: 'https://www.example.gov.uk/reports/boundary-1972.pdf',
          creator: 'LGBC',
          date: '1972',
          subject: ['boundaries'],
          description: '1972 report',
          localFiles: ['D:/sources/boundary-1972.pdf'],
        },
        {
          // Fresh item -> planned upload
          sourceId: 'ni-boundary-1984',
          title: 'NI Local Government Boundaries Report 1984',
          mediatype: 'texts',
          licenseurl: 'https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/',
          source: 'https://www.example.gov.uk/reports/boundary-1984.pdf',
          creator: 'LGBC',
          date: '1984',
          subject: ['boundaries'],
          description: '1984 boundary review report',
          localFiles: ['D:/sources/boundary-1984.pdf'],
        },
      ],
      sources: [{ id: 'lgbc-ni-reports', title: 'LGBC NI Reports', rights: 'OGL', licence: 'OGL v3.0' }],
      output: {
        uploadPlanRepoPath: 'data/sources/ia-mirror-plan-sample.json',
        sourceLedgerPatchRepoPath: 'data/sources/ia-source-ledger-patch-sample.json',
      },
    }, { batchDir, fetcher: mockFetcher });

    assert.equal(res.ok, true);
    assert.equal(res.dryRun, true);
    assert.equal(res.duplicateCount, 2);
    assert.equal(res.plannedUploadCount, 1);
    assert.equal(res.entries[0]?.action, 'skip-duplicate');
    assert.equal(res.entries[0]?.iaUploadArgv, null);
    assert.equal(res.entries[1]?.action, 'skip-duplicate');
    assert.equal(res.entries[1]?.identifier, 'civgraph-existing-url-mirror');
    assert.equal(res.entries[2]?.action, 'plan-upload');
    assert.ok(Array.isArray(res.entries[2]?.iaUploadArgv));
    assert.equal(res.entries[2]?.iaUploadArgv?.[0], 'ia');
    assert.equal(res.entries[2]?.iaUploadArgv?.[1], 'upload');
    assert.equal(res.sourceLedgerPatchPayload.updates.length, 3);
    assert.equal(res.sourceLedgerPatchPayload.updates[2]?.mirror.status, 'planned-dry-run');
    assertBatchValidates(batchDir, work);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

// ============================================================================
// Unified CLI Dispatcher (`scripts/intake/factory.mjs`)
// ============================================================================

test('CLI dispatcher lists all 6 factories and executes a recipe end-to-end', async () => {
  const work = makeTempDir('civgraph-cli-');
  try {
    /** @type {string[]} */
    const lines = [];
    const listCode = await factoryCliMain(['--list'], { log: (l) => lines.push(l) });
    assert.equal(listCode, 0);
    assert.equal(lines.length, 6);

    const recipePath = path.join(work, 'recipe.json');
    const batchDir = path.join(work, 'out-batch');
    writeFileSync(recipePath, JSON.stringify({
      batchId: 'cli-open-data-smoke',
      title: 'CLI smoke recipe',
      date: '2026-12-30',
      inputText: 'code,pop\nK1,100\nK2,200\n',
      geographyLayerId: 'smoke-layer',
      geographyKeys: ['K1', 'K2'],
      sourceKeyColumn: 'code',
      columnMappings: { Pop: { from: 'pop', transform: 'integer' } },
      valueColumn: 'Pop',
      valueLabel: 'Population',
      unit: 'persons',
      category: 'data-population',
      source: { id: 'smoke-src', title: 'Smoke Source', rights: 'OGL', licence: 'OGL v3.0' },
      output: {
        csvRepoPath: 'data/census/derived/smoke.csv',
        dataEntriesRepoPath: 'data/database/data-entries/smoke.json',
        entryId: 'smoke-stat',
      },
    }, null, 2));

    /** @type {string[]} */
    const out = [];
    const runCode = await factoryCliMain(['open-data-stats', '--config', recipePath, '--out', batchDir], {
      log: (l) => out.push(l),
      err: (l) => out.push(l),
    });
    assert.equal(runCode, 0, out.join('\n'));
    assertBatchValidates(batchDir, work);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});
