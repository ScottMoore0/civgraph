// @ts-check
// The yearly reports of the Local Government Board for Ireland, 1883 to 1897, whose tables are in lgb-tables.txt,
// and which of their columns are the sum of others. The seventeenth, of 1889, is not held.

/** Report by report: the year printed, the archive item, the ordinal, the command number on the title page. @type {[number, string, string, string][]} */
const REPORTS = [
  [1883, 'op1251431', 'eleventh', '3581'], [1884, 'op1251786', 'twelfth', '4051'], [1885, 'op1251604', 'thirteenth', '4400'], [1886, 'op1251950', 'fourteenth', '4728'],
  [1887, 'op1252104', 'fifteenth', '5124'], [1888, 'op1252285', 'sixteenth', '5455'], [1890, 'op1252760', 'eighteenth', '6094'], [1891, 'op1252597', 'nineteenth', '6439'],
  [1892, 'op1252907', 'twentieth', '6801'], [1893, 'op1253072', 'twenty-first', '7073'], [1894, 'op1253258', 'twenty-second', '7454'], [1895, 'op1253378', 'twenty-third', '7818'],
  [1896, 'op1253508', 'twenty-fourth', '8153'], [1897, 'op1253645', 'twenty-fifth', '8599'],
];

/** @type {Record<string, { item: string, title: string, cite: string }>} */
export const LGB_PAPERS = Object.fromEntries(REPORTS.map(([year, item, nth, command]) => [`lgb-${year}`, {
  item, title: `Local Government Board for Ireland, ${nth} report`, cite: `Local Government Board for Ireland, ${nth} report, ${year} [C. ${command}]`,
}]));

const PROVINCES = ['Ulster', 'Munster', 'Leinster', 'Connaught'];

/** @type {Record<string, string[]>} */
export const LGB_SUMS = {
  Persons_relieved: ['In_workhouse', 'Outdoor', 'In_institutions'],
  In_workhouse: ['Workhouse_at_start?', 'Births?', 'Admissions?'],
  Outdoor: ['Outdoor_at_start?', 'Outdoor_in_year?'],
  In_institutions: ['Institutions_at_start?', 'Institutions_in_year?'],
  Workhouse_maintenance_pounds: ['Provisions_and_necessaries_pounds', 'Clothing_pounds'],
  Able_bodied: ['Able_bodied_men', 'Able_bodied_women'],
  Sick: ['Fever', 'Other_sick'],
  Other_classes: ['Other_men', 'Other_women'],
  Inmates: ['Able_bodied', 'Healthy_children_under_15', 'Sick', 'Other_classes'],
  Admitted_sick: ['Admitted_with_fever', 'Admitted_with_other_diseases', 'Admitted_injured'],
  Admitted: ['Admitted_sick', 'Admitted_not_sick'],
  Relieved_in_workhouses: ['At_start_of_year', 'Admitted', 'Births'],
  Poor_relief_pounds: ['In_maintenance_pounds', 'Out_relief_pounds', 'In_institutions_pounds', 'Salaries_and_rations_pounds', 'Other_poor_relief_pounds'],
  Expenditure_pounds: ['Poor_relief_pounds', 'Medical_charities_pounds', 'Burial_grounds_pounds', 'Sanitary_pounds', 'Animal_diseases_pounds', 'Superannuation_pounds', 'School_teachers_pounds', 'Other_purposes_pounds'],
  Total_receipts_pounds: ['Poor_rate_lodged_pounds', 'Parliamentary_grants_pounds', 'Other_receipts_pounds', 'Loans_received_pounds?'],
  Poor_relief_expenditure_pounds: ['In_maintenance_pounds', 'Out_relief_pounds', 'In_institutions_pounds', 'Emigration_pounds', 'Salaries_and_rations_pounds', 'Other_poor_relief_pounds'],
  Total_expenditure_pounds: ['Poor_relief_expenditure_pounds', 'Medical_charities_pounds', 'Lunatic_asylums_act_pounds?', 'Registration_pounds', 'Sanitary_pounds', 'Burial_grounds_pounds', 'Superannuation_pounds', 'Labourers_acts_pounds?', 'Animal_diseases_pounds',
    'School_teachers_pounds?', 'Technical_instruction_pounds?', 'Voters_jurors_and_explosives_pounds?', 'Parliamentary_franchise_pounds?', 'Jurors_and_explosives_pounds?', 'Jurors_pounds?', 'Explosives_pounds?', 'Loans_repaid_pounds?'],
  Liabilities_pounds: ['Due_to_treasurer_pounds', 'Due_to_contractors_and_others_pounds', 'Loan_instalments_due_public_health_pounds', 'Loan_instalments_due_labourers_pounds', 'Loan_instalments_due_other_pounds', 'Seed_loans_1880_due_pounds', 'Seed_loans_1890_due_pounds',
    'Seed_loans_1895_due_pounds?', 'Other_debts_pounds'],
  Assets_pounds: ['Poor_rate_arrears_pounds', 'Seed_rate_arrears_pounds?', 'Due_by_treasurer_pounds', 'Other_assets_pounds'],
  Loans_outstanding_pounds: ['public_health', 'labourers', 'dispensary_houses?', 'seed_1880?', 'seed_1890?', 'seed_1895?', 'emigration_1882?', 'workhouse_buildings?', 'other?'].map((c) => `Loans_${c.replace('?', '')}_pounds${c.endsWith('?') ? '?' : ''}`),
  ...Object.fromEntries(PROVINCES.map((p) => [`${p}_cases`, [`${p}_at_dispensary`, `${p}_at_home`]])),
  At_dispensary: PROVINCES.map((p) => `${p}_at_dispensary`),
  At_home: PROVINCES.map((p) => `${p}_at_home`),
  Cases: PROVINCES.map((p) => `${p}_cases`),
  Ireland_pounds: PROVINCES.map((p) => `${p}_pounds`),
  Emigrants: ['Men', 'Women', 'Children_under_15'],
  Lunatics_and_idiots: ['Lunatics_and_idiots_men', 'Lunatics_and_idiots_women'],
  Children_at_nurse: ['Boys', 'Girls'],
  Cases_notified: ['Smallpox', 'Diphtheria', 'Membranous_croup', 'Erysipelas', 'Scarlet_fever', 'Typhus', 'Typhoid', 'Enteric_fever', 'Continued_fever', 'Puerperal_fever', 'Other_diseases'],
};
