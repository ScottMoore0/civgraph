// The 32 electoral areas of the Republic's council elections of 18 June 1974 that had no candidates (stream
// w64-elections; owner approval of 23 Dec 2026, item 4), against the Department of Local Government's results book
// of 1975: seats, valid poll, quota, and each of the three parties' candidates and first preferences.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { applySourceCheckedFixes } from '../../scripts/build/election-manifest/corrections.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DAY = 'data/elections-source/data/elections/ireland-local/1974-06-18/';
const json = (/** @type {string} */ file) => JSON.parse(readFileSync(path.join(ROOT, file), 'utf8'));
/** The contest as the build reads it. @param {string} slug @returns {any} */
const contestOf = (slug) => applySourceCheckedFixes(path.join(ROOT, DAY, `${slug}.json`), json(`${DAY}${slug}.json`));

/** @type {Record<string, [number, number, number, Record<'ff' | 'fg' | 'labour', [number, number]>, number]>} slug -> seats, valid poll, quota, [candidates, votes] by party, candidates */
const BOOK = {
  'miltown-malbay': [6, 7435, 1063, { ff: [5, 2918], fg: [3, 1233], labour: [1, 341] }, 13],
  'cork-rural': [8, 17000, 1889, { ff: [6, 7796], fg: [6, 5125], labour: [4, 4079] }, 16],
  'kanturk': [6, 15345, 2193, { ff: [4, 7411], fg: [4, 5654], labour: [3, 2237] }, 12],
  'mallow': [7, 18592, 2325, { ff: [5, 8204], fg: [6, 7495], labour: [2, 866] }, 14],
  'glenties': [6, 10804, 1544, { ff: [4, 4310], fg: [4, 3416], labour: [0, 0] }, 11],
  'letterkenny': [6, 13356, 1909, { ff: [3, 4534], fg: [3, 3388], labour: [1, 242] }, 13],
  'area-no-1-howth-clontarf-east-coolock': [5, 19327, 3222, { ff: [4, 5262], fg: [4, 3767], labour: [4, 3543] }, 18],
  'area-no-2-artane-drumcondra-north': [5, 15897, 2650, { ff: [4, 5372], fg: [3, 3613], labour: [3, 3836] }, 13],
  'area-no-3-finglas-glasnevin': [5, 13270, 2212, { ff: [4, 5162], fg: [3, 4020], labour: [3, 2037] }, 14],
  'area-no-4-cabra-arran-quay': [5, 15608, 2602, { ff: [4, 5362], fg: [3, 3656], labour: [4, 3353] }, 15],
  'area-no-5-ballybough-clontarf-west-drumcondra-south-north-dock': [5, 14716, 2453, { ff: [4, 3865], fg: [3, 3933], labour: [3, 2373] }, 15],
  'area-no-6-ballyfermot-kilmainham': [5, 13953, 2326, { ff: [4, 4059], fg: [3, 2738], labour: [3, 5338] }, 15],
  'area-no-7-mansion-house-merchants-quay-ushers': [5, 15785, 2631, { ff: [4, 3759], fg: [4, 5775], labour: [3, 2401] }, 18],
  'area-no-8-kimmage-rathfarnham-terenure': [5, 15318, 2554, { ff: [4, 5146], fg: [4, 5422], labour: [3, 3204] }, 12],
  'area-no-9-pembroke-rathmines': [5, 20756, 3460, { ff: [4, 6505], fg: [4, 5930], labour: [3, 2850] }, 15],
  'dundrum': [4, 14003, 2801, { ff: [4, 4119], fg: [3, 4960], labour: [3, 1824] }, 13],
  'tallaght': [5, 18593, 3099, { ff: [5, 6240], fg: [4, 4716], labour: [4, 4915] }, 20],
  'kilkenny': [8, 10140, 1127, { ff: [7, 4439], fg: [6, 3999], labour: [4, 1457] }, 18],
  'dromahaire': [5, 3671, 612, { ff: [3, 1455], fg: [3, 1912], labour: [0, 0] }, 7],
  'drogheda': [8, 10636, 1182, { ff: [7, 3834], fg: [8, 3655], labour: [4, 1812] }, 24],
  'dundalk': [10, 13695, 1246, { ff: [9, 5673], fg: [8, 3523], labour: [4, 971] }, 29],
  'dunshaughlin': [5, 5965, 995, { ff: [4, 2857], fg: [4, 1569], labour: [4, 1539] }, 12],
  'navan': [7, 8352, 1045, { ff: [6, 3367], fg: [6, 1732], labour: [4, 1534] }, 21],
  'slane': [5, 5380, 897, { ff: [3, 1960], fg: [4, 1710], labour: [3, 1710] }, 10],
  'carrickmacross': [5, 6385, 1065, { ff: [6, 2653], fg: [4, 2271], labour: [0, 0] }, 14],
  'castlerea': [8, 8389, 933, { ff: [6, 3671], fg: [6, 3581], labour: [0, 0] }, 14],
  'tramore': [7, 6327, 791, { ff: [6, 2342], fg: [7, 1963], labour: [2, 692] }, 18],
  'mullingar': [8, 6748, 750, { ff: [7, 2416], fg: [5, 2370], labour: [3, 1340] }, 17],
  'enniscorthy': [5, 9386, 1565, { ff: [3, 4028], fg: [3, 2683], labour: [3, 2164] }, 10],
  'baltinglass': [3, 4207, 1052, { ff: [3, 1693], fg: [3, 2397], labour: [0, 0] }, 7],
  'wicklow': [5, 6346, 1058, { ff: [4, 1934], fg: [4, 1524], labour: [5, 2531] }, 16],
  'waterford-no-1': [5, 4199, 700, { ff: [3, 1316], fg: [3, 1251], labour: [2, 759] }, 10],
};
/** Where every source's first preferences miss the book's: party -> what they come to, and their sum. @type {Record<string, { sum: number, votes: Partial<Record<'ff' | 'fg' | 'labour', number>> }>} */
const AS_PRINTED = {
  kanturk: { sum: 15348, votes: { fg: 5657 } },
  navan: { sum: 8318, votes: { ff: 3360, fg: 1733, labour: 1506 } },
  slane: { sum: 5379, votes: { fg: 1709 } },
  castlerea: { sum: 8390, votes: { fg: 3582 } },
  tramore: { sum: 6341, votes: { ff: 2362, labour: 696 } },
};
const LABEL = { ff: 'Fianna Fáil', fg: 'Fine Gael', labour: 'Irish Labour' };

test('each area has the results book\'s seats, valid poll, quota, candidates and party totals', () => {
  assert.equal(Object.keys(BOOK).length, 32);
  for (const [slug, [seats, valid, quota, parties, candidates]] of Object.entries(BOOK)) {
    const doc = contestOf(slug);
    /** @type {any[]} */
    const rows = doc.candidates;
    assert.equal(doc.seats, seats, `${slug}: seats`);
    assert.equal(rows.filter((c) => c.status === 'Elected').length, seats, `${slug}: members`);
    assert.equal(Number(doc.meta.valid_poll), valid, `${slug}: valid poll`);
    assert.equal(Number(doc.meta.quota), quota, `${slug}: quota`);
    assert.equal(rows.length, candidates, `${slug}: candidates`);
    const printed = AS_PRINTED[slug];
    assert.equal(rows.reduce((sum, c) => sum + c.first_pref, 0), printed?.sum ?? valid, `${slug}: votes`);
    for (const party of /** @type {const} */ (['ff', 'fg', 'labour'])) {
      const own = rows.filter((c) => c.party === LABEL[party]);
      assert.deepEqual([own.length, own.reduce((sum, c) => sum + c.first_pref, 0)], [parties[party][0], printed?.votes[party] ?? parties[party][1]], `${slug}: ${party}`);
    }
  }
});

test('the day lists all 144 county and city areas once, each with its file', () => {
  const day = json('data/elections-source/data/elections_index.json').bodies.flatMap((/** @type {any} */ b) => b.dates).find((/** @type {any} */ d) => d.date === '1974-06-18' && d.constituencies.includes('Borris'));
  // The day also lists five areas of three borough councils (stream w65-council-gaps), which are not county or city areas.
  const boroughs = ['Dun Laoghaire No 1', 'Dun Laoghaire No 2', 'Dun Laoghaire No 3', 'Galway Borough', 'Sligo Borough'];
  const countyAndCity = day.constituencies.filter((/** @type {string} */ c) => !boroughs.includes(c));
  assert.equal(countyAndCity.length, 144);
  assert.equal(new Set(countyAndCity).size, 144);
  assert.equal(day.constituencies.length, 144 + boroughs.length);
  assert.equal(day.totalAreas, 144 + boroughs.length);
});

test('no home address of the results book is in the files', () => {
  for (const slug of Object.keys(BOOK)) {
    for (const c of contestOf(slug).candidates) assert.doesNotMatch(c.name, /,|\d|\b(Street|Road|Avenue|Park|Co\.)\b/, `${slug}: ${c.name}`);
  }
});
