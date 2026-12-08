/**
 * The words of "Gender of those elected" on a general election's page (owner's approval, 7 Dec
 * 2026), each a line of data/i18n/strings/elections.txt. The figures are the API's
 * (view=elected-gender), given only where every person elected has a sourced gender.
 *
 * Pure: no DOM, no fetch. unit test elections-app-elected-gender.test.mjs.
 */
export const GENDER_TEXT = Object.freeze({
  heading: 'Gender of those elected',
  gender: 'Gender',
  members: 'Elected',
  share: 'Share',
  women: 'Women',
  men: 'Men',
  covers: 'This covers the {n} people elected at this election. Members who were nominated, or who came in later, are not counted.',
  sources: 'Gender is as the sources give it, never worked out from a first name. Sources:',
  ukparliament: 'UK Parliament Members API',
  niassembly: 'Northern Ireland Assembly member list (Mr, Mrs, Ms)',
  officialResults: 'the official results',
  democracyclub: 'Democracy Club',
  wikidata: 'Wikidata',
  printedTitle: 'titles printed in election returns',
  statute: 'the law, for members who had stood when women could not be elected',
});

/** Each source's words and its site. @type {Readonly<Record<string, readonly [string, string?]>>} */
export const GENDER_SOURCE = Object.freeze({
  ukparliament: [GENDER_TEXT.ukparliament, 'https://members-api.parliament.uk/'],
  niassembly: [GENDER_TEXT.niassembly, 'https://data.niassembly.gov.uk/'],
  'official-results': [GENDER_TEXT.officialResults],
  democracyclub: [GENDER_TEXT.democracyclub, 'https://candidates.democracyclub.org.uk/'],
  wikidata: [GENDER_TEXT.wikidata, 'https://www.wikidata.org/'],
  'printed-title': [GENDER_TEXT.printedTitle],
  statute: [GENDER_TEXT.statute],
});

/** A row's words: Women, Men, or a source's own value ("Non-binary"). @param {string} gender */
export const genderWords = (gender) => (gender === 'F' ? GENDER_TEXT.women : gender === 'M' ? GENDER_TEXT.men : gender.charAt(0).toUpperCase() + gender.slice(1));
