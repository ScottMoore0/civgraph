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

const CAUSES = ['Age', 'Apoplexy', 'Asthma', 'Atrophy', 'Brain_disease', 'Cancer', 'Childbirth', 'Cholera', 'Consumption', 'Convulsions', 'Croup', 'Diarrhoea', 'Dropsy', 'Dysentery', 'Dyspepsia', 'Epilepsy', 'Fever', 'Gangrene', 'Heart_disease', 'Whooping_cough',
  'Bowels', 'Kidneys', 'Liver', 'Lungs', 'Measles', 'Paralysis', 'Pleurisy', 'Rheumatism', 'Scarlet_fever', 'Scrofula', 'Smallpox', 'Ulcer', 'Other_diseases'];
const PROVINCES = ['Ulster', 'Munster', 'Leinster', 'Connaught'];

/** @type {Record<string, string[]>} */
export const LGB_SUMS = {
  Men: ['Able_bodied_married_men', 'Able_bodied_other_men', 'Not_able_bodied_married_men', 'Not_able_bodied_other_men', 'Lunatics_and_idiots_men'],
  Women: ['Able_bodied_married_women', 'Able_bodied_other_women', 'Not_able_bodied_married_women', 'Not_able_bodied_other_women', 'Lunatics_and_idiots_women'],
  Children_under_15: ['Children_of_able_bodied_illegitimate', 'Children_of_able_bodied_other', 'Children_of_not_able_bodied_illegitimate', 'Children_of_not_able_bodied_other', 'Children_without_parents', 'Lunatics_and_idiots_children'],
  In_workhouses: ['Men', 'Women', 'Children_under_15'],
  In_institutions_all: ['Blind_men', 'Blind_women', 'Deaf_and_dumb_men', 'Deaf_and_dumb_women'],
  Under_section_1: ['Men_disabled', 'Wives_of_men_disabled', 'Children_of_men_disabled', 'Men_sick_or_injured', 'Wives_of_men_sick', 'Children_of_men_sick', 'Women_disabled', 'Children_of_women_disabled_legitimate', 'Children_of_women_disabled_illegitimate',
    'Women_sick_or_injured', 'Children_of_women_sick_legitimate', 'Children_of_women_sick_illegitimate', 'Widows_with_two_or_more_children', 'Children_of_widows', 'Lunatics_and_idiots_men', 'Lunatics_and_idiots_women', 'Lunatics_and_idiots_children'],
  Outdoor_all_classes: ['Under_section_1', 'Not_under_section_1', 'Under_11_and_12_Vic_c_47', 'Orphans_and_deserted_children_at_nurse', 'Under_special_acts'],
  ...Object.fromEntries(['at_start', 'new', 'treated'].map((w) => [`Hospital_cases_${w}`, ['Fever', 'Other', 'Injured'].map((c) => `${c}_cases_${w}`)])),
  School_receipts_pounds: ['From_union_pounds', 'Parliamentary_grant_pounds'],
  School_expenditure_pounds: ['Children_maintenance_pounds', 'Establishment_pounds', 'Loan_interest_pounds'],
  Deaths_all_causes: CAUSES,
  Authorised: ['Built', 'In_progress', 'Not_begun', 'Abandoned'],
  Dispensary_expenditure_pounds: ['Medicines_pounds', 'Dispensary_rent_pounds', 'Books_and_printing_pounds', 'Medical_officers_salaries_pounds', 'Temporary_medical_officers_pounds?', 'Apothecaries_salaries_pounds', 'Midwives_salaries_pounds?', 'Vaccination_fees_pounds',
    'Other_vaccination_expenses_pounds', 'Fuel_attendance_and_incidental_pounds'],
  New_cases: ['Cases_on_dispensary_tickets', 'Cases_on_visiting_tickets'],
  Night_lodgers: ['Night_lodgers_men', 'Night_lodgers_women', 'Night_lodgers_children'],
  Night_lodgers_at_week_end: ['Men_at_week_end', 'Women_at_week_end', 'Children_at_week_end'],
  ...Object.fromEntries(['Lunatics', 'Idiots'].flatMap((c) => [['men', 'women'], ['all']].flat().map((w) => [w === 'all' ? c : `${c}_${w}`, w === 'all' ? [`${c}_men`, `${c}_women`] : [`${c}_not_epileptic_${w}`, `${c}_epileptic_${w}`]]))),
  Emigrants_1883: ['To_Canada_1883', 'To_Australia_1883', 'To_United_States_1883'],
  Persons_emigrated: ['Persons_to_Canada', 'Persons_to_United_States', 'Persons_to_Australia'],
  Vaccinated_in_workhouses: ['Workhouse_successful', 'Workhouse_unsuccessful'],
  Vaccinated: ['Vaccinated_in_workhouses', 'Vaccinated_in_dispensary_districts'],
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
  ...Object.fromEntries(['men', 'women'].map((w) => [`Lunatics_and_idiots_${w}`, ['Lunatics', 'Idiots'].flatMap((c) => [`${c}_not_epileptic_${w}`, `${c}_epileptic_${w}`])])),
  Lunatics_and_idiots: ['Lunatics_and_idiots_men', 'Lunatics_and_idiots_women'],
  Children_at_nurse: ['Boys', 'Girls'],
  Share_of_grant_pounds: ['Paid_to_guardians_pounds', 'Paid_to_Board_of_Works_pounds', 'Deposited_with_Paymaster_General_pounds'],
  Cases_notified: ['Smallpox', 'Diphtheria', 'Membranous_croup', 'Erysipelas', 'Scarlet_fever', 'Typhus', 'Typhoid', 'Enteric_fever', 'Continued_fever', 'Puerperal_fever', 'Other_diseases'],
};
