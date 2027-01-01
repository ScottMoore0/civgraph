// @ts-check
/**
 * Factory 3 — Statutory & Gazette Parser Factory.
 *
 * Parses structured CLML XML (`legislation.gov.uk` NI Acts / SRs / S.R.&O.s:
 * `<Legislation>`, `<ukm:Metadata>`, `<P1>`, `<Schedule>`, `<Tabular>`) and
 * Belfast Gazette / Dublin Gazette / Iris Oifigiúil text notices into normalized
 * structured records:
 *   - Statutory metadata (`type`, `year`, `number`, `title`, `commencementDate`,
 *     `extent`, `url`, `licence: "OGL v3.0"`)
 *   - Appointment notices (office, person name, institution, date, Gazette issue/page citation)
 *   - Boundary / townland transfer schedules (source district, target district,
 *     townland/parish list, effective date, S.R.&O. citation).
 */
import {
  buildBatchManifest,
  isoDate,
  loadCheckpoint,
  parseDateToIso,
  saveCheckpoint,
  validateManifestSchema,
  writeBatchDirectory,
} from './common.mjs';

/**
 * @typedef {object} ClmlSection
 * @property {string} id
 * @property {string} number
 * @property {string} title
 * @property {string} text
 *
 * @typedef {object} ClmlTable
 * @property {string[]} headers
 * @property {Record<string, string>[]} rows
 *
 * @typedef {object} ClmlSchedule
 * @property {string} id
 * @property {string} number
 * @property {string} title
 * @property {ClmlTable[]} tables
 *
 * @typedef {object} BoundaryTransferRecord
 * @property {'boundary-transfer'} kind
 * @property {string} sourceDistrict
 * @property {string} targetDistrict
 * @property {string[]} townlands
 * @property {string[]} parishes
 * @property {string | null} effectiveDate
 * @property {string} sroCitation
 * @property {string | null} gazetteIssue
 * @property {string | null} gazettePage
 * @property {string | null} url
 *
 * @typedef {object} AppointmentNoticeRecord
 * @property {'appointment'} kind
 * @property {string} office
 * @property {string} personName
 * @property {string} institution
 * @property {string | null} date
 * @property {string | null} gazetteIssue
 * @property {string | null} gazettePage
 * @property {string} citation
 * @property {string | null} url
 *
 * @typedef {object} ParsedClmlDocument
 * @property {string} type
 * @property {number | null} year
 * @property {number | null} number
 * @property {string} title
 * @property {string | null} commencementDate
 * @property {string} extent
 * @property {string} url
 * @property {'OGL v3.0'} licence
 * @property {ClmlSection[]} sections
 * @property {ClmlSchedule[]} schedules
 * @property {BoundaryTransferRecord[]} boundaryTransfers
 *
 * @typedef {object} GazetteNoticeInput
 * @property {string} id
 * @property {string} text
 * @property {string} [publication]
 * @property {string} [issue]
 * @property {string} [page]
 * @property {string} [date]
 * @property {string} [url]
 *
 * @typedef {object} StatutoryGazetteSpec
 * @property {string} batchId
 * @property {string} title
 * @property {string} [date]
 * @property {Array<{ id: string, xml: string, url?: string }>} [clmlDocuments]
 * @property {GazetteNoticeInput[]} [gazetteNotices]
 * @property {import('./common.mjs').BatchSource[]} sources
 * @property {import('./common.mjs').PersonalDataDecl} [personalData]
 * @property {{ statutesRepoPath: string, appointmentsRepoPath?: string, transfersRepoPath?: string }} output
 * @property {string} [preparedBy]
 */

/** @param {string} raw @returns {string} */
function decodeXmlEntities(raw) {
  return raw
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(Number(dec)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
}

/** @param {string} xml @returns {string} */
function stripTags(xml) {
  return decodeXmlEntities(xml.replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Extract the text content of the first matching element (with optional namespace prefix).
 * @param {string} xml
 * @param {string} tagName
 * @returns {string | null}
 */
function firstTagText(xml, tagName) {
  const escaped = tagName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`<(?:[A-Za-z0-9_-]+:)?${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/(?:[A-Za-z0-9_-]+:)?${escaped}>`, 'i');
  const match = xml.match(re);
  return match && match[1] !== undefined ? stripTags(match[1]) : null;
}

/**
 * Extract an attribute value from the first matching opening tag.
 * @param {string} xml
 * @param {string} tagName
 * @param {string} attrName
 * @returns {string | null}
 */
function firstTagAttr(xml, tagName, attrName) {
  const escapedTag = tagName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const escapedAttr = attrName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const tagRe = new RegExp(`<(?:[A-Za-z0-9_-]+:)?${escapedTag}\\b([^>]*)>`, 'i');
  const tagMatch = xml.match(tagRe);
  if (!tagMatch || !tagMatch[1]) return null;
  const attrRe = new RegExp(`\\b${escapedAttr}\\s*=\\s*["']([^"']*)["']`, 'i');
  const attrMatch = tagMatch[1].match(attrRe);
  return attrMatch && attrMatch[1] !== undefined ? decodeXmlEntities(attrMatch[1]) : null;
}

/**
 * Return all matching blocks `<tag ...>...</tag>`.
 * @param {string} xml
 * @param {string} tagName
 * @returns {Array<{ attrs: string, inner: string }>}
 */
function allTagBlocks(xml, tagName) {
  const escaped = tagName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`<(?:[A-Za-z0-9_-]+:)?${escaped}\\b([^>]*)>([\\s\\S]*?)<\\/(?:[A-Za-z0-9_-]+:)?${escaped}>`, 'gi');
  /** @type {Array<{ attrs: string, inner: string }>} */
  const out = [];
  for (const m of xml.matchAll(re)) {
    out.push({ attrs: m[1] ?? '', inner: m[2] ?? '' });
  }
  return out;
}

/** @param {string} attrs @param {string} name @returns {string | null} */
function attrFrom(attrs, name) {
  const re = new RegExp(`\\b${name}\\s*=\\s*["']([^"']*)["']`, 'i');
  const m = attrs.match(re);
  return m && m[1] !== undefined ? decodeXmlEntities(m[1]) : null;
}

/**
 * Parse all `<Tabular>` blocks inside a CLML `<Schedule>` into structured tables.
 * @param {string} scheduleXml
 * @returns {ClmlTable[]}
 */
function parseClmlTables(scheduleXml) {
  /** @type {ClmlTable[]} */
  const tables = [];
  for (const tab of allTagBlocks(scheduleXml, 'Tabular')) {
    const thead = allTagBlocks(tab.inner, 'thead')[0]?.inner ?? '';
    const headerCells = allTagBlocks(thead, 'th').map((c) => stripTags(c.inner));
    const tbody = allTagBlocks(tab.inner, 'tbody')[0]?.inner ?? tab.inner;
    /** @type {Record<string, string>[]} */
    const rows = [];
    for (const tr of allTagBlocks(tbody, 'tr')) {
      const cells = allTagBlocks(tr.inner, 'td').map((c) => stripTags(c.inner));
      if (!cells.length) continue;
      /** @type {Record<string, string>} */
      const rowObj = {};
      for (let i = 0; i < cells.length; i += 1) {
        const key = headerCells[i] || `col_${i + 1}`;
        rowObj[key] = cells[i] ?? '';
      }
      rows.push(rowObj);
    }
    tables.push({ headers: headerCells, rows });
  }
  return tables;
}

/**
 * Split a comma/semicolon/"and"-separated list of townlands or parishes.
 * @param {string | undefined} raw
 * @returns {string[]}
 */
function splitPlaceList(raw) {
  if (!raw) return [];
  return raw
    .split(/(?:\s*;\s*|\s*,\s*|\s+\band\b\s+)/i)
    .map((s) => s.replace(/\.$/, '').trim())
    .filter(Boolean);
}

/**
 * Extract boundary/townland transfer rows from parsed CLML schedule tables.
 * @param {ClmlSchedule[]} schedules
 * @param {{ citation: string, effectiveDate: string | null, url: string }} meta
 * @returns {BoundaryTransferRecord[]}
 */
function extractTransfersFromSchedules(schedules, meta) {
  /** @type {BoundaryTransferRecord[]} */
  const transfers = [];
  for (const sched of schedules) {
    for (const table of sched.tables) {
      const findCol = (/** @type {RegExp} */ re) => table.headers.find((h) => re.test(h));
      const fromCol = findCol(/\b(?:from|source|existing|former)\b/i);
      const toCol = findCol(/\b(?:to|target|transferred to|new|receiving)\b/i);
      const townlandCol = findCol(/\btownland/i);
      const parishCol = findCol(/\bparish/i);
      if (!fromCol || !toCol || (!townlandCol && !parishCol)) continue;

      for (const row of table.rows) {
        const sourceDistrict = (row[fromCol] ?? '').trim();
        const targetDistrict = (row[toCol] ?? '').trim();
        if (!sourceDistrict || !targetDistrict) continue;
        transfers.push({
          kind: 'boundary-transfer',
          sourceDistrict,
          targetDistrict,
          townlands: townlandCol ? splitPlaceList(row[townlandCol]) : [],
          parishes: parishCol ? splitPlaceList(row[parishCol]) : [],
          effectiveDate: meta.effectiveDate,
          sroCitation: meta.citation,
          gazetteIssue: null,
          gazettePage: null,
          url: meta.url || null,
        });
      }
    }
  }
  return transfers;
}

/**
 * Parse a `legislation.gov.uk` CLML XML document into normalized statutory metadata,
 * sections (`<P1>`), schedules (`<Schedule>` / `<Tabular>`), and any townland transfer schedules.
 * @param {string} xmlText
 * @param {{ fallbackUrl?: string | undefined }} [options]
 * @returns {ParsedClmlDocument}
 */
export function parseClmlXml(xmlText, options = {}) {
  const type = firstTagAttr(xmlText, 'DocumentMainType', 'Value') ?? 'Unknown';
  const yearRaw = firstTagAttr(xmlText, 'Year', 'Value');
  const numRaw = firstTagAttr(xmlText, 'Number', 'Value');
  const year = yearRaw && /^\d{4}$/.test(yearRaw) ? Number(yearRaw) : null;
  const number = numRaw && /^\d+$/.test(numRaw) ? Number(numRaw) : null;
  const title = firstTagText(xmlText, 'title') ?? '';
  const extent = firstTagAttr(xmlText, 'Legislation', 'RestrictExtent') ?? '';
  const url = firstTagText(xmlText, 'identifier')
    ?? firstTagAttr(xmlText, 'Legislation', 'DocumentURI')
    ?? options.fallbackUrl
    ?? '';

  const cifBlock = allTagBlocks(xmlText, 'ComingIntoForce')[0]?.inner ?? '';
  const commencementDate = firstTagAttr(cifBlock, 'DateTime', 'Date')
    ?? firstTagAttr(xmlText, 'Made', 'Date')
    ?? firstTagAttr(xmlText, 'EnactmentDate', 'Date')
    ?? null;

  /** @type {ClmlSection[]} */
  const sections = allTagBlocks(xmlText, 'P1').map((block, idx) => ({
    id: attrFrom(block.attrs, 'id') ?? `section-${idx + 1}`,
    number: firstTagText(block.inner, 'Pnumber') ?? String(idx + 1),
    title: firstTagText(block.inner, 'Title') ?? '',
    text: stripTags(block.inner),
  }));

  /** @type {ClmlSchedule[]} */
  const schedules = allTagBlocks(xmlText, 'Schedule').map((block, idx) => ({
    id: attrFrom(block.attrs, 'id') ?? `schedule-${idx + 1}`,
    number: firstTagText(block.inner, 'Number') ?? `Schedule ${idx + 1}`,
    title: firstTagText(block.inner, 'Title') ?? '',
    tables: parseClmlTables(block.inner),
  }));

  const citation = [
    title || type,
    year && number !== null ? `(${year} No. ${number})` : year ? `(${year})` : '',
  ].filter(Boolean).join(' ');

  const boundaryTransfers = extractTransfersFromSchedules(schedules, {
    citation,
    effectiveDate: commencementDate,
    url,
  });

  return {
    type,
    year,
    number,
    title,
    commencementDate,
    extent,
    url,
    licence: 'OGL v3.0',
    sections,
    schedules,
    boundaryTransfers,
  };
}

/**
 * Parse a Belfast Gazette, Dublin Gazette, or Iris Oifigiúil text notice into
 * normalized appointment and/or boundary-transfer records.
 * @param {string} noticeText
 * @param {{ publication?: string | undefined, issue?: string | undefined, page?: string | undefined, date?: string | undefined, url?: string | undefined }} [meta]
 * @returns {{ appointments: AppointmentNoticeRecord[], boundaryTransfers: BoundaryTransferRecord[] }}
 */
export function parseGazetteNotice(noticeText, meta = {}) {
  const flat = noticeText.replace(/\r?\n+/g, ' ').replace(/\s+/g, ' ').trim();
  const publication = meta.publication ?? 'Belfast Gazette';
  const issue = meta.issue ?? null;
  const page = meta.page ?? null;
  const citation = [
    publication,
    issue ? `issue ${issue}` : null,
    meta.date ?? null,
    page ? `p. ${page}` : null,
  ].filter(Boolean).join(', ');

  /** @type {AppointmentNoticeRecord[]} */
  const appointments = [];
  /** @type {BoundaryTransferRecord[]} */
  const boundaryTransfers = [];

  // 1. Appointment notices (e.g. "The Governor of Northern Ireland has been pleased to appoint John Smith, Esq., to be Resident Magistrate for County Antrim, with effect from 14 March 1924.")
  const appointPatterns = [
    /(?:(?<inst>[A-Z][A-Za-z'’&\s,-]{2,80}?)\s+)?(?:has been pleased to appoint|hereby appoints?|appointed)\s+(?<person>[A-Z][A-Za-z.'’\- ]{2,70}?)(?:,\s*(?:Esq\.?|K\.?C\.?|Q\.?C\.?|M\.?P\.?|O\.?B\.?E\.?|C\.?B\.?E\.?),?)?\s+(?:to be|as)\s+(?<office>[A-Za-z0-9'’\-\s,()]{3,120}?)(?=(?:\s+(?:with effect from|from|on|dated|vice|in place of)\b|[.;]|$))/gi,
  ];

  const dateMatch = flat.match(/(?:with effect from|dated|on|from)\s+(?:the\s+)?(\d{1,2}(?:st|nd|rd|th)?\s+[A-Za-z]+\s+\d{4}|\d{4}-\d{2}-\d{2})/i);
  const noticeIsoDate = parseDateToIso(dateMatch?.[1] ?? meta.date ?? null);

  for (const re of appointPatterns) {
    for (const m of flat.matchAll(re)) {
      const g = m.groups;
      if (!g) continue;
      const personName = (g['person'] ?? '').replace(/,\s*$/, '').trim();
      const office = (g['office'] ?? '').replace(/[.,;:\s]+$/, '').trim();
      const institution = (g['inst'] ?? publication).replace(/^(?:the|that)\s+/i, '').trim();
      if (!personName || !office) continue;
      appointments.push({
        kind: 'appointment',
        office,
        personName,
        institution,
        date: noticeIsoDate,
        gazetteIssue: issue,
        gazettePage: page,
        citation,
        url: meta.url ?? null,
      });
    }
  }

  // 2. Boundary / townland transfer notices
  const sroMatch = flat.match(/\b(S\.?\s*R\.?\s*(?:&\s*O\.?)?\s*(?:\(N\.?I\.?\))?\s*(?:No\.?\s*\d+\s*of\s*\d{4}|\d{4}\s*,?\s*No\.?\s*\d+)|S\.?\s*I\.?\s*No\.?\s*\d+\s*of\s*\d{4})/i);
  const sroCitation = sroMatch?.[1]?.replace(/\s+/g, ' ').trim() ?? citation;

  const transferRe = /townlands?\s+of\s+(?<townlands>[^.;]+?)(?:\s+in\s+the\s+parish(?:es)?\s+of\s+(?<parishes>[^.;]+?))?\s+(?:are\s+hereby\s+|shall\s+be\s+)?transferred\s+from\s+(?:the\s+)?(?<from>[^.;]+?)\s+to\s+(?:the\s+)?(?<to>[^.;]+?)(?=(?:\s+(?:with effect from|from|on|as from)\b|[.;]|$))/gi;

  for (const m of flat.matchAll(transferRe)) {
    const g = m.groups;
    if (!g) continue;
    const townlands = splitPlaceList(g['townlands']);
    const parishes = splitPlaceList(g['parishes']);
    const sourceDistrict = (g['from'] ?? '').trim();
    const targetDistrict = (g['to'] ?? '').trim();
    if (!sourceDistrict || !targetDistrict || !townlands.length) continue;
    boundaryTransfers.push({
      kind: 'boundary-transfer',
      sourceDistrict,
      targetDistrict,
      townlands,
      parishes,
      effectiveDate: noticeIsoDate,
      sroCitation,
      gazetteIssue: issue,
      gazettePage: page,
      url: meta.url ?? null,
    });
  }

  return { appointments, boundaryTransfers };
}

/**
 * Run Factory 3 end-to-end across CLML XML documents and Gazette text notices.
 * @param {StatutoryGazetteSpec} spec
 * @param {{ batchDir?: string, checkpointPath?: string, resume?: boolean }} [options]
 */
export function runStatutoryGazetteFactory(spec, options = {}) {
  /** @type {{ processedIds?: string[] } | null} */
  const prior = options.resume ? loadCheckpoint(options.checkpointPath) : null;
  const processedSet = new Set(prior?.processedIds ?? []);

  /** @type {Array<{ id: string } & ParsedClmlDocument>} */
  const statutes = [];
  /** @type {AppointmentNoticeRecord[]} */
  const appointments = [];
  /** @type {BoundaryTransferRecord[]} */
  const boundaryTransfers = [];
  let resumedCount = 0;

  for (const doc of spec.clmlDocuments ?? []) {
    if (processedSet.has(`clml:${doc.id}`)) {
      resumedCount += 1;
      continue;
    }
    const parsed = parseClmlXml(doc.xml, { fallbackUrl: doc.url });
    statutes.push({ id: doc.id, ...parsed });
    boundaryTransfers.push(...parsed.boundaryTransfers);
    processedSet.add(`clml:${doc.id}`);
  }

  for (const notice of spec.gazetteNotices ?? []) {
    if (processedSet.has(`gazette:${notice.id}`)) {
      resumedCount += 1;
      continue;
    }
    const parsed = parseGazetteNotice(notice.text, {
      publication: notice.publication,
      issue: notice.issue,
      page: notice.page,
      date: notice.date,
      url: notice.url,
    });
    appointments.push(...parsed.appointments);
    boundaryTransfers.push(...parsed.boundaryTransfers);
    processedSet.add(`gazette:${notice.id}`);
  }

  saveCheckpoint(options.checkpointPath, {
    factory: 'statutory-gazette',
    batchId: spec.batchId,
    processedIds: [...processedSet],
    updatedAt: new Date().toISOString(),
  });

  const statutesJson = `${JSON.stringify({ schemaVersion: 1, statutes }, null, 2)}\n`;
  /** @type {import('./common.mjs').StagedFileSpec[]} */
  const stagedFiles = [
    {
      batchRelPath: `staged/${spec.output.statutesRepoPath}`,
      repoRelPath: spec.output.statutesRepoPath,
      content: statutesJson,
    },
  ];

  if (spec.output.appointmentsRepoPath) {
    stagedFiles.push({
      batchRelPath: `staged/${spec.output.appointmentsRepoPath}`,
      repoRelPath: spec.output.appointmentsRepoPath,
      content: `${JSON.stringify({ schemaVersion: 1, appointments }, null, 2)}\n`,
    });
  }
  if (spec.output.transfersRepoPath) {
    stagedFiles.push({
      batchRelPath: `staged/${spec.output.transfersRepoPath}`,
      repoRelPath: spec.output.transfersRepoPath,
      content: `${JSON.stringify({ schemaVersion: 1, boundaryTransfers }, null, 2)}\n`,
    });
  }

  const containsPersonalNames = appointments.length > 0;
  const manifest = buildBatchManifest({
    id: spec.batchId,
    title: spec.title,
    date: isoDate(spec.date),
    summary: `Statutory & Gazette extract: ${statutes.length} statute(s), ${appointments.length} appointment(s), ${boundaryTransfers.length} boundary transfer(s).`,
    preparedBy: spec.preparedBy ?? 'factory:statutory-gazette',
    kinds: containsPersonalNames ? ['sources', 'persons'] : ['sources', 'maps'],
    sources: spec.sources,
    personalData: spec.personalData ?? (containsPersonalNames
      ? { contains: true, handling: 'names-only', note: 'Public office appointments published in official gazettes; names only, no addresses.' }
      : { contains: false, handling: 'none' }),
    stagedFiles,
    operationId: 'stage-statutory-gazette',
    operationNote: 'Normalized CLML legislation metadata, appointments, and boundary transfer schedules',
  });

  const schemaErrors = validateManifestSchema(manifest);
  const written = options.batchDir
    ? writeBatchDirectory(options.batchDir, manifest, stagedFiles)
    : null;

  return {
    ok: schemaErrors.length === 0,
    resumedCount,
    statutes,
    appointments,
    boundaryTransfers,
    manifest,
    schemaErrors,
    written,
  };
}
