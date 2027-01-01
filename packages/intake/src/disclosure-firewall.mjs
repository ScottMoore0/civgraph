// @ts-check
/**
 * 4-Class Source Disclosure Firewall & Automated Leak Guard.
 *
 * Formalizes Civgraph's source disclosure classes:
 *   - `class-a-public-mirror`      Open-licence / public-domain sources that may be mirrored,
 *                                  extracted, cited, and named in `data/database/source-ledger.json`.
 *   - `class-b-citable-only`       Copyright / subscription / permission-limited sources whose
 *                                  facts may be cited publicly, but NEVER mirrored and NEVER named
 *                                  as held in `source-ledger.json`.
 *   - `class-c-private-reference`  Non-disclosable private reference sources (`disclosure: "never"` /
 *                                  `rights.class: "never-public"`). NEVER mirrored, NEVER cited,
 *                                  NEVER mentioned anywhere in tracked `site/`, `data/`, or `docs/`.
 *   - `class-d-personal-excluded`  Personal / off-limits files (`rights.class: "personal"`).
 *                                  Strictly excluded from all Civgraph pipelines and outputs.
 *
 * Zero sensitive personal data or private source names are hardcoded here: private tokens are
 * loaded dynamically at runtime from `.claude/holdings/sources.json` (when present) and
 * `.claude/holdings/private-words.json` (SHA-256 hashed entries), alongside built-in structural
 * leak guards that run identically in CI where `.claude/holdings/` is absent.
 */
import { createHash } from 'node:crypto';

/** @typedef {'class-a-public-mirror' | 'class-b-citable-only' | 'class-c-private-reference' | 'class-d-personal-excluded'} FirewallClass */

/**
 * @typedef {object} FirewallPolicy
 * @property {FirewallClass} id
 * @property {string} label
 * @property {boolean} allowMirror
 * @property {boolean} allowPublicExtract
 * @property {boolean} allowPublicCitation
 * @property {boolean} allowSourceLedger
 * @property {boolean} allowRepoMention
 */

/**
 * @typedef {object} SourceFirewallInput
 * @property {string} [id]
 * @property {string} [disclosure]
 * @property {{ class?: string }} [rights]
 * @property {string} [hosting]
 */

/** @typedef {{ sha256: string, words: number, length: number, whole?: boolean }} HashedWord */

/**
 * @typedef {object} PatternGuard
 * @property {string} id
 * @property {string} label
 * @property {RegExp} pattern
 */

/**
 * @typedef {object} LeakGuards
 * @property {PatternGuard[]} patterns
 * @property {HashedWord[]} hashedWords
 * @property {string[]} neverDiscloseIds
 * @property {boolean} hasPrivateHoldings
 * @property {boolean} hasPrivateWords
 */

/**
 * @typedef {object} LeakFinding
 * @property {string} file
 * @property {number} line
 * @property {'pattern' | 'never-disclose-id' | 'private-word'} kind
 * @property {string} rule
 * @property {string} detail
 */

/** Policy matrix for the 4 source firewall classes. */
export const FIREWALL_CLASSES = Object.freeze(/** @type {Record<FirewallClass, FirewallPolicy>} */ ({
  'class-a-public-mirror': {
    id: 'class-a-public-mirror',
    label: 'Class A — Public / Open Mirror',
    allowMirror: true,
    allowPublicExtract: true,
    allowPublicCitation: true,
    allowSourceLedger: true,
    allowRepoMention: true,
  },
  'class-b-citable-only': {
    id: 'class-b-citable-only',
    label: 'Class B — Citable Reference Only (no mirror, not named as held)',
    allowMirror: false,
    allowPublicExtract: true,
    allowPublicCitation: true,
    allowSourceLedger: false,
    allowRepoMention: true,
  },
  'class-c-private-reference': {
    id: 'class-c-private-reference',
    label: 'Class C — Private Non-Disclosable Reference (never mentioned)',
    allowMirror: false,
    allowPublicExtract: false,
    allowPublicCitation: false,
    allowSourceLedger: false,
    allowRepoMention: false,
  },
  'class-d-personal-excluded': {
    id: 'class-d-personal-excluded',
    label: 'Class D — Personal / Off-Limits (strictly excluded)',
    allowMirror: false,
    allowPublicExtract: false,
    allowPublicCitation: false,
    allowSourceLedger: false,
    allowRepoMention: false,
  },
}));

/**
 * Classify a holdings source row into one of the 4 firewall classes.
 * Conservative by default: unknown/undecided sources default to `class-b-citable-only` unless
 * `rights.class` or `disclosure` marks them non-disclosable (`class-c` / `class-d`) or public (`class-a`).
 * @param {SourceFirewallInput} source
 * @returns {FirewallClass}
 */
export function classifyFirewall(source) {
  const rightsClass = source.rights?.class ?? 'unknown';
  const disclosure = source.disclosure;
  if (rightsClass === 'personal') return 'class-d-personal-excluded';
  if (disclosure === 'never' || rightsClass === 'never-public') return 'class-c-private-reference';
  if (disclosure === 'cite-only' || rightsClass === 'facts-only') return 'class-b-citable-only';
  if (rightsClass === 'public' && disclosure !== 'undecided') return 'class-a-public-mirror';
  return 'class-b-citable-only';
}

/** @param {SourceFirewallInput} source */
export const canMirrorPublicly = (source) => FIREWALL_CLASSES[classifyFirewall(source)].allowMirror;
/** @param {SourceFirewallInput} source */
export const canCitePublicly = (source) => FIREWALL_CLASSES[classifyFirewall(source)].allowPublicCitation;
/** @param {SourceFirewallInput} source */
export const canPublishInLedger = (source) => FIREWALL_CLASSES[classifyFirewall(source)].allowSourceLedger;
/** @param {SourceFirewallInput} source */
export const isNonDisclosable = (source) => !FIREWALL_CLASSES[classifyFirewall(source)].allowRepoMention;

/**
 * Built-in structural leak guards (always active, including in CI without `.claude/holdings/`).
 * Never hardcodes sensitive personal data or private source names — only structural markers of
 * non-disclosable local files, session secrets, or private holdings dumps.
 * @type {readonly PatternGuard[]}
 */
export const DEFAULT_NON_DISCLOSABLE_PATTERNS = Object.freeze([
  {
    id: 'local-holdings-dump',
    label: 'private holdings master list payload ("staleAfterDays" + "never-public")',
    pattern: /"staleAfterDays"\s*:\s*\d+[\s\S]{0,4000}"never-public"/,
  },
  {
    id: 'private-words-dump',
    label: 'private-words SHA-256 registry payload',
    pattern: /"lists"\s*:\s*\{[\s\S]{0,500}"neverCopied"\s*:\s*\[/,
  },
  {
    id: 'browser-session-cookie-file',
    label: 'raw browser storage_state / cookie dump',
    pattern: /"cookies"\s*:\s*\[\s*\{[\s\S]{0,300}"httpOnly"\s*:\s*(?:true|false)/,
  },
  {
    id: 'raw-user-profile-path',
    label: 'raw user-profile filesystem path to .claude/holdings',
    pattern: /(?:\\Users\\|\/Users\/|\/home\/)[^\s"'`]{1,80}[\\/]\.claude[\\/]holdings[\\/]/i,
  },
]);

/** Escape a literal string for RegExp construction. @param {string} s */
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Build leak guards from optional local holdings master list and hashed private-words lists,
 * combined with `DEFAULT_NON_DISCLOSABLE_PATTERNS`.
 * @param {object} [input]
 * @param {{ sources?: Array<SourceFirewallInput & { id?: string }> } | null} [input.holdingsMaster]
 * @param {Record<string, HashedWord[]> | null} [input.privateWordsLists]
 * @param {readonly PatternGuard[]} [input.extraPatterns]
 * @returns {LeakGuards}
 */
export function buildLeakGuards({ holdingsMaster = null, privateWordsLists = null, extraPatterns = [] } = {}) {
  /** @type {string[]} */
  const neverDiscloseIds = [];
  if (holdingsMaster && Array.isArray(holdingsMaster.sources)) {
    for (const s of holdingsMaster.sources) {
      if (!s || typeof s.id !== 'string' || !s.id.trim()) continue;
      if (!isNonDisclosable(s)) continue;
      // Keep compound kebab-case ids so ordinary single English/CSS words do not false-positive.
      if (s.id.includes('-')) neverDiscloseIds.push(s.id);
    }
  }

  /** @type {Map<string, HashedWord>} */
  const uniqueHashes = new Map();
  if (privateWordsLists && typeof privateWordsLists === 'object') {
    for (const list of Object.values(privateWordsLists)) {
      if (!Array.isArray(list)) continue;
      for (const entry of list) {
        if (!entry || typeof entry.sha256 !== 'string') continue;
        const key = `${entry.sha256}:${entry.whole ? 'w' : 's'}`;
        if (!uniqueHashes.has(key)) uniqueHashes.set(key, entry);
      }
    }
  }

  return {
    patterns: [...DEFAULT_NON_DISCLOSABLE_PATTERNS, ...extraPatterns],
    hashedWords: [...uniqueHashes.values()],
    neverDiscloseIds: [...new Set(neverDiscloseIds)].sort(),
    hasPrivateHoldings: Boolean(holdingsMaster),
    hasPrivateWords: Boolean(privateWordsLists && uniqueHashes.size > 0),
  };
}

/** @param {string} text */
const sha256 = (text) => createHash('sha256').update(text).digest('hex');

/**
 * Prepare a fast reusable matcher over `LeakGuards` (caches hashes across files).
 * @param {LeakGuards} guards
 */
export function compileLeakScanner(guards) {
  const idHashByLower = new Map(guards.neverDiscloseIds.map((id) => [id.toLowerCase(), sha256(id).slice(0, 8)]));
  const combinedIdRe = guards.neverDiscloseIds.length
    ? new RegExp(`(?<![A-Za-z0-9_-])(?:${guards.neverDiscloseIds.map(escapeRe).join('|')})(?![A-Za-z0-9_-])`, 'i')
    : null;

  /** @type {Map<number, { byHash: Map<string, HashedWord[]>, subLengths: number[], wholeLengths: Set<number> }>} */
  const byWordCount = new Map();
  for (const entry of guards.hashedWords) {
    let bucket = byWordCount.get(entry.words);
    if (!bucket) {
      bucket = { byHash: new Map(), subLengths: [], wholeLengths: new Set() };
      byWordCount.set(entry.words, bucket);
    }
    bucket.byHash.set(entry.sha256, [...(bucket.byHash.get(entry.sha256) ?? []), entry]);
    bucket.wholeLengths.add(entry.length);
    if (!entry.whole && !bucket.subLengths.includes(entry.length)) bucket.subLengths.push(entry.length);
  }

  /** Bounded memoized hash lookup across files: piece -> matched HashedWord[] or null. @type {Map<string, HashedWord[] | null>} */
  const hashCache = new Map();
  const MAX_CACHE = 100_000;

  /**
   * Scan one file's text for disclosure leaks. Never echoes raw secret text in findings.
   * @param {string} file
   * @param {string} text
   * @param {{ maxHashBytes?: number }} [opts]
   * @returns {LeakFinding[]}
   */
  function scanText(file, text, { maxHashBytes = 2_000_000 } = {}) {
    /** @type {LeakFinding[]} */
    const findings = [];
    const lineAt = (/** @type {number} */ idx) => text.slice(0, idx).split('\n').length;

    // 1. Structural patterns
    for (const guard of guards.patterns) {
      const m = guard.pattern.exec(text);
      if (m) {
        findings.push({
          file,
          line: lineAt(m.index),
          kind: 'pattern',
          rule: guard.id,
          detail: `matched ${guard.label}`,
        });
      }
    }

    // 2. Non-disclosable source ids from local holdings (single combined regex pass)
    if (combinedIdRe) {
      const m = combinedIdRe.exec(text);
      if (m) {
        const hash = idHashByLower.get(m[0].toLowerCase()) ?? sha256(m[0].toLowerCase()).slice(0, 8);
        findings.push({
          file,
          line: lineAt(m.index),
          kind: 'never-disclose-id',
          rule: `never-disclose-${hash}`,
          detail: `matched Class C/D non-disclosable source id (sha256:${hash})`,
        });
      }
    }

    // 3. Hashed private words (from private-words.json)
    if (byWordCount.size > 0 && text.length <= maxHashBytes) {
      const words = text.toLowerCase().match(/[a-z0-9]+/g) ?? [];
      /** @type {Set<string>} */
      const reportedHashes = new Set();
      for (const [count, bucket] of byWordCount) {
        if (words.length < count) continue;
        /** @type {Set<string>} */
        const runs = new Set();
        for (let i = 0; i + count <= words.length; i += 1) {
          runs.add(count === 1 ? /** @type {string} */ (words[i]) : words.slice(i, i + count).join(' '));
        }
        for (const run of runs) {
          /** @type {string[]} */
          const candidates = [];
          if (bucket.wholeLengths.has(run.length)) candidates.push(run);
          if (bucket.subLengths.length > 0) {
            const firstEnd = count === 1 ? run.length : run.indexOf(' ');
            const lastStart = count === 1 ? 0 : run.lastIndexOf(' ') + 1;
            for (const length of bucket.subLengths) {
              if (length > run.length) continue;
              for (let at = 0; at < firstEnd && at + length <= run.length; at += 1) {
                if (at + length > lastStart) candidates.push(run.slice(at, at + length));
              }
            }
          }
          for (const piece of candidates) {
            let matched = hashCache.get(piece);
            if (matched === undefined) {
              const digest = sha256(piece);
              const entries = bucket.byHash.get(digest) ?? null;
              if (hashCache.size < MAX_CACHE) hashCache.set(piece, entries);
              matched = entries;
            }
            if (!matched) continue;
            for (const entry of matched) {
              if (entry.whole && piece !== run) continue;
              if (reportedHashes.has(entry.sha256)) continue;
              reportedHashes.add(entry.sha256);
              findings.push({
                file,
                line: 1,
                kind: 'private-word',
                rule: `private-word-${entry.sha256.slice(0, 8)}`,
                detail: `matched private-word sha256:${entry.sha256.slice(0, 8)}`,
              });
            }
          }
        }
      }
    }

    return findings;
  }

  return { scanText };
}

/**
 * Convenience wrapper to scan a list of `{ path, text }` files against `LeakGuards`.
 * @param {readonly { path: string, text: string }[]} files
 * @param {LeakGuards} guards
 * @returns {{ ok: boolean, scanned: number, findings: LeakFinding[] }}
 */
export function scanFilesForDisclosureLeaks(files, guards) {
  const scanner = compileLeakScanner(guards);
  /** @type {LeakFinding[]} */
  const findings = [];
  for (const f of files) {
    findings.push(...scanner.scanText(f.path, f.text));
  }
  return { ok: findings.length === 0, scanned: files.length, findings };
}
