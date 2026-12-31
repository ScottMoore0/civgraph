// @ts-check
/**
 * The tables of the parliamentary papers that have no map, as the Downloads page lists them beside the statistics'
 * own (data/database/statistic-tables.json): what each holds and by what area, for every year of it.
 */

/** @type {Record<string, [name: string, area: string]>} */
const NAMES = {
  borough: ['Persons entitled to vote', 'Borough'],
  'electors-borough': ['Parliamentary electors', 'Borough'],
  'new-electors-county': ['Electors newly registered', 'County'],
  'new-electors-borough': ['Electors newly registered', 'Borough'],
  'electors-cork-county': ['Electors of County Cork', 'County'],
  'electors-cork-borough': ['Electors of the boroughs of Cork', 'Borough'],
  'electors-1841-paper-county': ['Electors in 1835, as given in 1841', 'County'],
  'electors-1841-paper-borough': ['Electors in 1835, as given in 1841', 'Borough'],
  'register-lists-county': ['Electors on the register lists', 'County'],
  'register-lists-borough': ['Electors on the register lists', 'Borough'],
  'electors-entitled-county': ['Electors entitled to vote', 'County'],
  'rated-occupiers-county': ['Occupiers rated to the poor rate', 'County'],
  'boroughs-outside-municipal-borough': ['Boroughs, outside the municipal bounds', 'Borough'],
  'electors-towns-5000': ['Electors in towns of 5,000 people or more', 'Town'],
  'electors-towns-2000': ['Electors in towns of 2,000 to 5,000 people', 'Town'],
  'electors-barony': ['Parliamentary electors', 'Barony'],
  'valuation-union': ['Poor rate valuation', 'Poor law union'],
  'electors-barony-wicklow': ['Electors of County Wicklow', 'Barony'],
  'poll-dublin-city': ['Poll for Dublin City', 'Booth'],
  'union-county-parts': ['Unions in two or more counties', 'Poor law union'],
  'division-county-parts': ['Electoral divisions in two or more counties', 'Electoral division'],
  'tenements-division': ['Tenements by value', 'Electoral division'],
  'tenements-municipal': ['Tenements by value', 'Municipal borough'],
  'poor-relief-union': ['Persons relieved', 'Poor law union'],
  'poor-relief-province': ['Persons relieved', 'Province'],
  'workhouse-inmates-year': ['Workhouse inmates', 'Ireland'],
  'workhouse-admissions-year': ['Workhouse admissions', 'Ireland'],
  'poor-law-money-year': ['Poor law income and expenditure', 'Ireland'],
  'medical-relief-province': ['Medical relief', 'Province'],
  'medical-charities-money-province': ['Medical charities expenditure', 'Province'],
  'vaccination-smallpox-fever-year': ['Vaccination, smallpox and fever', 'Ireland'],
  'poor-law-emigration-year': ['Emigration paid for by unions', 'Ireland'],
  'daily-relief-year': ['Average daily number relieved', 'Ireland'],
  'labourers-cottages-union': ['Labourers’ cottages', 'Poor law union'],
  'unsound-mind-union': ['Persons of unsound mind in workhouses', 'Poor law union'],
  'workhouse-unsound-mind-union': ['Persons of unsound mind in workhouses', 'Poor law union'],
  'unsound-mind-province': ['Persons of unsound mind in workhouses', 'Province'],
  'children-at-nurse-union': ['Children at nurse', 'Poor law union'],
  'infectious-disease-district': ['Infectious disease notified', 'Sanitary district'],
  'poor-law-money-union': ['Poor law income and expenditure', 'Poor law union'],
  'poor-law-money-province': ['Poor law income and expenditure', 'Province'],
  'poor-law-assets-union': ['Poor law assets and liabilities', 'Poor law union'],
  'workhouse-classes-half-year': ['Classes of workhouse inmate', 'Ireland'],
  'outdoor-relief-classes-half-year': ['Classes of person on outdoor relief', 'Ireland'],
  'workhouse-admissions-province': ['Workhouse admissions, births and deaths', 'Province'],
  'trim-district-school': ['Trim district school', 'Poor law union'],
  'vaccinations-province': ['Vaccinations', 'Province'],
  'scarlet-fever-smallpox-fever-quarter': ['Scarlet fever, smallpox and fever', 'Province'],
  'workhouse-deaths-four-weeks': ['Workhouse deaths by cause', 'Ireland'],
  'night-lodgers-week': ['Night lodgers in workhouses', 'Ireland'],
  'poor-relief-act-union': ['Relief under the Poor Relief Act 1886', 'Poor law union'],
  'state-aided-emigration-union': ['State-aided emigration', 'Poor law union'],
  'labourers-cottage-loans-union': ['Labourers’ cottage loans', 'Poor law union'],
  'labourers-cottage-petitions-union': ['Labourers’ cottage petitions', 'Poor law union'],
  'labourers-cottage-orders-union': ['Labourers’ cottage orders', 'Poor law union'],
  'labourers-cottage-rents-union': ['Labourers’ cottage rents', 'Poor law union'],
  'labourers-cottage-schemes': ['Labourers’ cottage schemes', 'Poor law union'],
  'labourers-cottages-grant-union': ['Labourers’ cottages grant', 'Poor law union'],
  'workhouse-spirits-union': ['Spirits used in workhouses', 'Poor law union'],
  'port-vessels': ['Vessels inwards', 'Port'],
  'seed-potato-loans-union': ['Seed potato loans', 'Poor law union'],
  'sanitary-orders-loans-year': ['Sanitary orders and loans', 'Ireland'],
  'sanitary-loans': ['Sanitary loans sanctioned', 'Local authority'],
  'dispensaries-province': ['Dispensaries', 'Province'],
  'dispensaries-union': ['Dispensaries', 'Poor law union'],
  'dispensary-districts': ['Dispensaries', 'Dispensary district'],
  'illiterate-voters-westminster-constituency': ['Illiterate voters', 'Westminster constituency 1885'],
};

/** One table as the Downloads page reads a statistic. @param {string} csv @param {object} source @param {string} provider */
export function tableListing(csv, source, provider) {
  const [, from = '', to = '', kind = ''] = /\/ireland-(\d{4})(?:-(\d{4}))?-(.*)-\d{4}-\d{2}-\d{2}\.csv$/.exec(csv) ?? [];
  const [name, areaType] = NAMES[kind] ?? [];
  if (!name || !areaType) throw new Error(`${csv}: no name in table-names.mjs`);
  return { id: `ireland-${from}${to ? `-${to}` : ''}-${kind}`, name, csv, areaType, ...(to ? { period: `${from} to ${to}` } : { year: Number(from) }), provider, source };
}
