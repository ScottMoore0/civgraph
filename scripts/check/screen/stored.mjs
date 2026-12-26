/**
 * A contest as the records build holds it, read straight from the tables the site is served from
 * (contests, candidacies, r_counts, contest_provenance, citations): the comparison's other side. It
 * goes through none of the API's queries or the pages' code.
 */

/** @typedef {import('@civgraph/storage/node').SqliteHandle} SqliteHandle */
/**
 * @typedef {{ names: string[], party: string, votes: number | null, elected: boolean, excludedAt: number | null, counts: Map<number, number> }} StoredCandidate
 * @typedef {{
 *   key: string, seq: number, name: string, body: string, slug: string, referendum: boolean, places: number,
 *   features: Array<{ id: unknown, name: unknown }>, layerId: string | null,
 *   facts: Record<string, number | null>, derived: Record<string, Array<number | null>>,
 *   candidates: StoredCandidate[], parties: Array<{ id: string, party: string, stood: number, elected: number, seats: number, votes: number }>, repeats: boolean, sources: Array<{ title: string, url: string, article: boolean }>,
 * }} StoredContest
 */

const SOURCE_ROOT = 'data/elections-source/data/elections/';
/** @param {unknown} v */
const num = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

/**
 * A Seanad panel's figures as votes. Each elector's paper has the value 1,000 there (Seanad Electoral
 * (Panel Members) Act 1947) and every screen gives votes; the figures stored are as printed. A contest
 * whose first preferences are not all whole thousands (1925, 2014) was printed in votes.
 * @param {StoredContest} contest @returns {StoredContest}
 */
function inVotes(contest) {
  const cast = contest.candidates.map((c) => c.votes || 0);
  if (!contest.key.startsWith('seanad-eireann__') || !/ Panel$/.test(contest.name) || !cast.some(Boolean) || cast.some((v) => v % 1000)) return contest;
  const votes = (/** @type {number | null | undefined} */ v) => (v === null || v === undefined ? null : v / 1000);
  const { quota, valid } = contest.facts;
  return {
    ...contest, places: 2,
    facts: { ...contest.facts, quota: votes(quota), valid: votes(valid) },
    derived: { ...contest.derived, valid: (contest.derived['valid'] || []).map(votes) },
    candidates: contest.candidates.map((c) => ({ ...c, votes: votes(c.votes), counts: new Map([...c.counts].map(([n, v]) => [n, v / 1000])) })),
    parties: contest.parties.map((p) => ({ ...p, votes: p.votes / 1000 })),
  };
}

/** @param {SqliteHandle} db */
export function storedReader(db) {
  const contests = db.prepare('SELECT * FROM contests WHERE election_key = ? ORDER BY seq');
  const candidacies = db.prepare('SELECT contest_seq, ord, name, name_as_printed, party_label, party_id, first_prefs, elected, excluded_at, meta FROM candidacies WHERE election_key = ? ORDER BY contest_seq, ord');
  const counts = db.prepare('SELECT contest_seq, candidacy_ord, count_number, total_votes FROM r_counts WHERE election_key = ?');
  const features = db.prepare('SELECT * FROM contest_features WHERE election_key = ? AND matched = 1');
  const citations = db.prepare("SELECT title, publisher, url, scope FROM citations WHERE subject_type = 'contest' AND subject_key = ? ORDER BY ord");
  /** @param {string} key @returns {StoredContest[]} */
  return function election(key) {
    /** @type {Map<string, Map<number, number>>} */
    const totals = new Map();
    for (const r of counts.all(key)) {
      const at = `${r['contest_seq']}/${r['candidacy_ord']}`;
      if (!totals.has(at)) totals.set(at, new Map());
      if (r['total_votes'] !== null) /** @type {Map<number, number>} */ (totals.get(at)).set(Number(r['count_number']), Number(r['total_votes']));
    }
    /** @type {Map<number, Array<StoredCandidate & { partyId: string, seats: number }>>} */
    const people = new Map();
    for (const r of candidacies.all(key)) {
      const seq = Number(r['contest_seq']);
      const meta = JSON.parse(String(r['meta'] || '{}'));
      if (!people.has(seq)) people.set(seq, []);
      /** @type {StoredCandidate[]} */ (people.get(seq)).push(/** @type {StoredCandidate} */ ({
        names: [r['name'], meta.displayName, r['name_as_printed']].filter(Boolean).map(String), party: String(r['party_label'] || ''), partyId: String(r['party_id'] || r['party_label'] || ''),
        votes: num(r['first_prefs']), elected: r['elected'] === 1, excludedAt: num(r['excluded_at']), counts: totals.get(`${seq}/${r['ord']}`) || new Map(),
        seats: r['elected'] === 1 ? Number(meta.seats) || 1 : 0,
      }));
    }
    const areas = new Map(features.all(key).map((f) => [Number(f['contest_seq']), f]));
    return contests.all(key).map((c) => {
      const seq = Number(c['seq']);
      const meta = JSON.parse(String(c['meta'] || '{}'));
      const candidates = people.get(seq) || [];
      const area = areas.get(seq);
      const valid = num(meta.validPoll);
      const total = num(meta.totalPoll);
      const spoiled = num(meta.spoiled);
      const electorate = num(c['electorate']);
      const votes = candidates.reduce((n, p) => n + (p.votes || 0), 0);
      /** @type {Map<string, { id: string, party: string, stood: number, elected: number, seats: number, votes: number }>} */
      const parties = new Map();
      for (const p of candidates) {
        const { partyId: id, seats } = /** @type {{ partyId: string, seats: number }} */ (/** @type {unknown} */ (p));
        const row = parties.get(id) || { id, party: p.party, stood: 0, elected: 0, seats: 0, votes: 0 };
        row.stood += 1; row.elected += p.elected ? 1 : 0; row.seats += seats; row.votes += p.votes || 0;
        parties.set(id, row);
      }
      const matches = Array.isArray(meta.featureMatches) && meta.featureMatches.length ? meta.featureMatches : area ? [{ id: area['feature_id'], name: area['feature_name'] }] : [];
      const share = (/** @type {number | null} */ poll) => (poll !== null && electorate ? (100 * poll) / electorate : null);
      return inVotes({
        key, seq, name: String(c['name']), body: String(meta.localBody || ''), slug: String(c['slug']), referendum: /referendum/.test(key), places: 0,
        features: area ? matches : [], layerId: area ? String(area['layer_id']) : null,
        facts: { seats: num(c['seats_total']), electorate, quota: num(c['quota']), turnout: num(c['turnout_pct']), majority: num(c['majority']), valid, total, spoiled },
        derived: {
          valid: [votes || null, total !== null && spoiled !== null ? total - spoiled : null, num(meta.totalVotes)],
          total: [valid !== null && spoiled !== null ? valid + spoiled : null, valid, votes || null, electorate && num(c['turnout_pct']) !== null ? (electorate * Number(c['turnout_pct'])) / 100 : null],
          spoiled: [total !== null && valid !== null ? total - valid : null],
          turnout: [share(total), share(valid), share(votes || null)],
        },
        candidates, parties: [...parties.values()],
        // The 1996 Forum's regional lists: the constituencies' votes again, for 20 more seats.
        repeats: c['slug'] === 'regional-list',
        sources: citations.all(String(c['source_file'] || '').replace(SOURCE_ROOT, '')).map((s) => ({ title: String(s['title'] || s['publisher'] || ''), url: String(s['url'] || ''), article: s['scope'] === 'article' })),
      });
    });
  };
}