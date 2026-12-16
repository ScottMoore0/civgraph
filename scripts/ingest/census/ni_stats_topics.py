"""The Northern Ireland census topics that build_ni_stats.py maps, and the columns each one adds up.

A Key Statistics source (2001, 2011) is a dict: `t` the table, `n` the numerator's columns, `d` the
denominator's column (else the table's first, its total) and `less` a (table, column) taken from the
denominator. Each column is a regular expression that must match one column; "!X" is every category
but the one X matches. A 2021 source has `ms`, a Main Statistics table (districts, wards and
settlements; all six area types where `every` is set), and `ftb`, a Flexible Table Builder dataset,
variable and category codes (DEAs, Super Data Zones, Data Zones; `dz` where NISRA has only a shorter
variable for Data Zones, or None).

`match` lists the pairs of censuses that asked the same question of the same people: those, and only
those, may have a change map. `notes` are shown with the legend. A topic may also have maps from NISRA's
commissioned tables (ni_stats_commissioned.py), and some have no others.
"""

MATCH_ALL = ('2001–2011', '2011–2021', '2001–2021')
SINCE_2011 = ('2011–2021',)
TO_2011 = ('2001–2011',)
ALL_YEARS = (2001, 2011, 2021)

RESIDENTS = 'usual residents'
AGED_3 = 'usual residents aged 3 and over'
AGED_16 = 'usual residents aged 16 and over'
AGED_16_74 = 'usual residents aged 16 to 74'

SHARED = 'Shared ownership is not included.'
RENT_FREE = 'In 2001 households living rent free were counted with their landlord.'
NOT_STATED = 'Religion not stated: 6.8% in 2011, 1.6% in 2021.'
BROUGHT_UP = 'Religion, or religion brought up in.'
QUALIFICATIONS = 'The qualifications questions changed between 2011 and 2021.'
NO_STUDENTS = 'Full-time students are not included.'

Q_RESIDENTS = 'Questions H1 "Who usually lives here?", H2 "Counting everyone you included in question H1, how many people usually live here?" and H3 (the names of those people).'
Q_AGE = 'Question 2: "What is your date of birth?"'
Q_TENURE = 'Questions H11 "Does your household own or rent this accommodation?" and H12 "Who do you rent from?"'
Q_BIRTH = 'Question 7: "What is your country of birth?"'
Q_IDENTITY = 'Question 11: "How would you describe your national identity?"'
Q_RELIGION = 'Question 13: "What religion, religious denomination or body do you belong to?"'
Q_BACKGROUND = ('Questions 13 "What religion, religious denomination or body do you belong to?" and 14 "What religion, '
                'religious denomination or body were you brought up in?"')
Q_QUALIFICATIONS = ('Questions 25 "Have you achieved a qualification at degree level or above?", 26 "Have you achieved any other '
                    'qualifications?" and 27 "Have you completed an apprenticeship?"')
Q_WORK = ('Questions 28 to 33 on activity in the last seven days ("In the last seven days, were you doing any of the following?"), '
          'looking for and availability for work, and past paid work.')
Q_TRAVEL = ('Questions 42 (place of work or study, with the answer "Work or study mainly at or from home") and 43 "How do you '
            'usually travel to your main place of work or study (including school)?"')
Q_CARE = ('Question 22: "Do you look after, or give any help or support to, anyone because they have long-term physical or mental '
          'health conditions or illnesses, or problems related to old age?"')
Q_LIMITED = ('Question 20: "Are your day-to-day activities limited because of a health problem or disability which has lasted, or '
             'is expected to last, at least 12 months?"')

# Topics with no natural place in the statistics list (Phelim Birch's arrangement). Their maps are built but
# hidden until the owner says where each goes; then take the topic out of this set and give its row a place in
# data/catalogue/catalogue.source.json.
AWAITING_PLACE = {'deprived-any', 'deprived-education', 'deprived-employment', 'deprived-health', 'deprived-housing',
                  'deprived-employment-25-64', 'married', 'never-married', 'crowded-persons-per-room', 'crowded-occupancy-rating', 'low-paying'}

# One table behind several topics: the CSV file it goes in, its total's column, and what the total is.
BASES = {
    'sex': ('population', 'ResidentsBySex', RESIDENTS),
    'age': ('population', 'ResidentsByAge', RESIDENTS),
    'size': ('households', 'HouseholdsBySize', 'households'),
    'composition': ('households', 'HouseholdsByType', 'households'),
    'tenure': ('households', 'HouseholdsByTenure', 'households'),
    'home': ('households', 'HouseholdsByHome', 'households'),
    'spaces': ('households', 'HouseholdSpaces', 'household spaces'),
    'heating': ('households', 'HouseholdsByHeating', 'households'),
    'cars': ('households', 'HouseholdsByCars', 'households'),
    'deprivation': ('deprivation', 'HouseholdsByDeprivation', 'households'),
    'deprivation-education': ('deprivation', 'HouseholdsByEducationDimension', 'households'),
    'deprivation-employment': ('deprivation', 'HouseholdsByEmploymentDimension', 'households'),
    'deprivation-health': ('deprivation', 'HouseholdsByHealthDimension', 'households'),
    'deprivation-housing': ('deprivation', 'HouseholdsByHousingDimension', 'households'),
    'deprivation-25-64': ('deprivation', 'Aged25To64InHouseholds', 'usual residents aged 25 to 64 living in households'),
    'marital': ('population', 'Aged16AndOverByMaritalStatus', AGED_16),
    'family': ('households', 'HouseholdsByFamilyType', 'households'),
    'children': ('households', 'HouseholdsByAdultsAndChildren', 'households'),
    'families': ('households', 'HouseholdsByFamilies', 'households'),
    'persons-per-room': ('households', 'HouseholdsByPersonsPerRoom', 'households'),
    'occupancy': ('households', 'HouseholdsByOccupancyRating', 'households'),
    'conditions': ('health', 'ResidentsByConditions', RESIDENTS),
    'qualification-25-64': ('work', 'Aged25To64ByQualification', 'usual residents aged 25 to 64'),
    'birthplace': ('identity', 'ResidentsByBirthplace', RESIDENTS),
    'identity': ('identity', 'ResidentsByIdentity', RESIDENTS),
    'passport': ('identity', 'ResidentsByPassport', RESIDENTS),
    'ethnicity': ('identity', 'ResidentsByEthnicGroup', RESIDENTS),
    'religion': ('identity', 'ResidentsByReligion', RESIDENTS),
    'background': ('identity', 'ResidentsByBackground', RESIDENTS),
    'irish': ('identity', 'Aged3AndOverByIrish', AGED_3),
    'ulster-scots': ('identity', 'Aged3AndOverByUlsterScots', AGED_3),
    'language': ('identity', 'Aged3AndOverByLanguage', AGED_3),
    'health': ('health', 'ResidentsByHealth', RESIDENTS),
    'disability': ('health', 'ResidentsByDisability', RESIDENTS),
    'illness': ('health', 'ResidentsByIllness', RESIDENTS),
    'care': ('health', 'Aged5AndOverByCare', 'usual residents aged 5 and over'),
    'qualification': ('work', 'Aged16AndOverByQualification', AGED_16),
    'qualification74': ('work', 'Aged16To74ByQualification', AGED_16_74),
    'activity': ('work', 'Aged16AndOverByActivity', AGED_16),
    'employment': ('work', 'Aged16AndOverByEmployment', AGED_16),
    'activity74': ('work', 'Aged16To74ByActivity', AGED_16_74),
    'industry': ('work', 'WorkersByIndustry', 'usual residents aged 16 and over in employment'),
    'industry74': ('work', 'WorkersAged16To74ByIndustry', 'usual residents aged 16 to 74 in employment'),
    'occupation': ('work', 'WorkersByOccupation', 'usual residents aged 16 and over in employment'),
    'travel': ('work', 'WorkersByTravel', 'usual residents aged 16 and over in employment, excluding full-time students'),
    'travel74': ('work', 'WorkersAged16To74ByTravel', 'usual residents aged 16 to 74 in employment and currently working, excluding students'),
}


def share(slug, label, theme, base, column, sources, match=(), notes=None, question=None):
    """A percentage of a base."""
    file, base_column, of = BASES[base]
    return {'slug': slug, 'label': label, 'theme': theme, 'unit': 'percent', 'file': file, 'column': column, 'base': base_column,
            'of': of, 'sources': sources, 'match': match, 'notes': notes or {}, 'question': question}


def figure(slug, label, theme, unit, file, column, sources, match=(), notes=None, question=None):
    """A published count, density, average or median, shaded as it is."""
    return {'slug': slug, 'label': label, 'theme': theme, 'unit': unit, 'file': file, 'column': column, 'base': None,
            'of': None, 'sources': sources, 'match': match, 'notes': notes or {}, 'question': question}


def every_year(note, years=ALL_YEARS):
    return {year: note for year in years}



DIMENSIONS = 'The dimensions are education, employment, health and disability, and housing.'


def deprived(slug, label, base, column, variable, codes, match, notes):
    """Households deprived in a dimension: the 2021 Data Zones from the Flexible Table Builder."""
    return share(slug, label, 'housing', base, column, {2021: {'dz': ('HOUSEHOLD', variable, codes)}}, match, every_year(notes, (2011, 2021)))


def travel(slug, label, column, now, then):
    """Travel to work: 2021 counts people of 16 and over, 2011 those aged 16 to 74, so two topics."""
    return [
        share(slug, label, 'travel', 'travel', column, {2021: {'ms': {'t': 'i01', 'n': now}}},
              notes={2021: 'Taken during the Covid-19 restrictions of March 2021.'}, question=Q_TRAVEL),
        share(f'{slug}-16-74', f'{label} (aged 16–74)', 'travel', 'travel74', f'{column}Aged16To74', {2011: {'t': 'ks701ni', 'n': then}}),
    ]


AGE_0_14 = [r'^Age 0-4 years$', r'^Age 5-7 years$', r'^Age 8-9 years$', r'^Age 10-14 years$']
AGE_65 = [r'^Age 65-74 years$', r'^Age 75-84 years$', r'^Age 85-89 years$', r'^Age 90\+ years$']
UNDER_5 = r'^Age 0-4 years$'
IN_GREAT_BRITAIN = [r': England$', r': Scotland$', r': Wales$']
OWNS = ['Owns outright$', 'Owns with a mortgage or loan$']
SOCIAL = ['Northern Ireland Housing Executive$', 'Housing association or charitable trust$']

TOPICS = [
    # People
    figure('population', 'Usual resident population', 'population', 'count', 'population', 'Population', {
        2021: {'ms': {'t': 'a01', 'n': ['^All usual residents$']}, 'every': True},
        2011: {'t': 'ks101ni', 'n': ['^All usual residents$']},
        2001: {'t': 'ks01', 'n': ['^All persons$']}}, MATCH_ALL, question=Q_RESIDENTS),
    figure('population-density', 'Population density', 'population', 'density', 'population', 'PopulationDensity', {
        2011: {'t': 'qs102ni', 'n': ['^Population Density']}}),
    share('female-share', 'Female population share', 'population', 'sex', 'Female', {
        2021: {'ms': {'t': 'a07', 'n': ['^Female$']}, 'ftb': ('PEOPLE', 'UR_SEX', '1')},
        2011: {'t': 'ks101ni', 'n': [': Females$']},
        2001: {'t': 'ks01', 'n': ['^Females$']}}, question='Question 3: "What is your sex?"'),
    share('age-0-14', 'Aged 0–14', 'age', 'age', 'Aged0To14', {
        2021: {'ms': {'t': 'a02', 'n': ['^0-4 years$', '^5-9 years$', '^10-14 years$']}, 'ftb': ('PEOPLE', 'AGE_BAND_5YR', '1 2 3')},
        2011: {'t': 'ks102ni', 'n': AGE_0_14},
        2001: {'t': 'ks02', 'n': AGE_0_14}}, MATCH_ALL, question=Q_AGE),
    share('age-65-plus', 'Aged 65 and over', 'age', 'age', 'Aged65AndOver', {
        2021: {'ms': {'t': 'a02', 'n': ['^65-69 years$', '^70-74 years$', '^75-79 years$', '^80-84 years$', '^85-89 years$', r'^90\+ years$']},
               'ftb': ('PEOPLE', 'AGE_BAND_5YR', '14 15 16 17 18 19')},
        2011: {'t': 'ks102ni', 'n': AGE_65},
        2001: {'t': 'ks02', 'n': AGE_65}}, MATCH_ALL, question=Q_AGE),
    figure('median-age', 'Median age', 'age', 'years', 'population', 'MedianAge', {
        2021: {'median': 'a09'},
        2011: {'t': 'ks102ni', 'n': ['^Median age']},
        2001: {'t': 'ks02', 'n': ['^Median age']}},
        notes={2021: 'Worked out from NISRA’s counts by single year of age.'}, question=Q_AGE),

    # From commissioned tables only (ni_stats_commissioned.py), as are the other topics with no source here.
    figure('median-age-female', 'Median age of females', 'age', 'years', 'population', 'MedianAgeFemale', {},
           notes={2021: 'Worked out from NISRA’s counts by single year of age.'}, question=Q_AGE),
    figure('median-age-male', 'Median age of males', 'age', 'years', 'population', 'MedianAgeMale', {},
           notes={2021: 'Worked out from NISRA’s counts by single year of age.'}, question=Q_AGE),
    share('married', 'Married or in a civil partnership', 'population', 'marital', 'Married', {}, notes={2021: 'Separated people are not included.'}),
    share('never-married', 'Single: never married or in a civil partnership', 'population', 'marital', 'NeverMarried', {}),

    # Households and homes
    figure('households', 'Total households', 'households', 'count', 'households', 'Households', {
        2021: {'ms': {'t': 'e01', 'n': ['^All households$']}, 'every': True},
        2011: {'t': 'ks405ni', 'n': ['^All households$']},
        2001: {'t': 'ks20', 'n': ['^All households$']}}, MATCH_ALL, question=Q_RESIDENTS),
    figure('household-size', 'Average household size', 'households', 'ratio', 'households', 'AverageHouseholdSize', {
        2021: {'ms': {'t': 'e02', 'n': ['^Average household size']}, 'every': True},
        2011: {'t': 'ks403ni', 'n': ['^Average household size']},
        2001: {'t': 'ks19', 'n': ['^Average household size']}}, MATCH_ALL, question=Q_RESIDENTS),
    share('one-person-households', 'One-person households', 'households', 'size', 'OnePerson', {
        2021: {'ms': {'t': 'e02', 'n': ['^Households: 1 person$']}, 'every': True},
        2011: {'t': 'ks403ni', 'n': ['^1 person in household$']},
        2001: {'t': 'ks20', 'n': ['One person: Pensioner$', 'One person: Other$']}}, MATCH_ALL, question=Q_RESIDENTS),
    share('lone-parent-households', 'Lone-parent households with dependent children', 'households', 'composition', 'LoneParent', {
        2021: {'ms': {'t': 'a26', 'n': [r'Lone parent family \(female\): One dependent', r'Lone parent family \(female\): Two or more dependent',
                                        r'Lone parent family \(male\): One dependent', r'Lone parent family \(male\): Two or more dependent']},
               'ftb': ('HOUSEHOLD', 'HH_FAMILY_COMPOSITION_AGG14', '10'), 'dz': None},
        2011: {'t': 'ks105ni', 'n': ['Lone parent: Dependent children$']},
        2001: {'t': 'ks20', 'n': ['Lone parent households: With dependent children$']}}, MATCH_ALL,
        notes=every_year('Dependent: aged 0–15, or 16–18 in full-time education.'),
        question='Question H6: "How are members of this household related to each other?"'),
    share('couple-family-households', 'Couple family households', 'households', 'family', 'CoupleFamily', {},
          notes={2021: 'Households of one family: a couple, with or without children.'}),
    share('lone-parent-family-households', 'Lone-parent family households', 'households', 'family', 'LoneParentFamily', {},
          notes={2021: 'Households of one family: a lone parent with children, dependent or not.'}),
    share('households-with-children', 'Households with children under 16', 'households', 'children', 'WithChildren', {}),
    share('multi-family-households', 'Households with two or more families', 'households', 'families', 'TwoOrMoreFamilies', {}),
    share('crowded-persons-per-room', 'Households with more than one person per room', 'housing', 'persons-per-room', 'OverOnePerRoom', {},
          notes={2021: 'NISRA modelled the number of rooms from property records.'}),
    share('crowded-occupancy-rating', 'Households with fewer rooms than needed', 'housing', 'occupancy', 'TooFewRooms', {},
          notes={2021: 'An occupancy rating (rooms) of −1 or less. NISRA modelled the number of rooms from property records.'}),
    share('owner-occupied', 'Owner-occupied households', 'housing', 'tenure', 'OwnerOccupied', {
        2021: {'ms': {'t': 'e15', 'n': OWNS}, 'ftb': ('HOUSEHOLD', 'HH_TENURE', '1 2'), 'dz': ('HOUSEHOLD', 'HH_TENURE_AGG7', '1 2')},
        2011: {'t': 'ks402ni', 'n': OWNS},
        2001: {'t': 'ks18', 'n': OWNS}}, MATCH_ALL, notes={**every_year(SHARED), (2021, 'dz'): 'Includes shared ownership (0.9% of households).'}, question=Q_TENURE),
    share('social-rented', 'Social-rented households', 'housing', 'tenure', 'SocialRented', {
        2021: {'ms': {'t': 'e15', 'n': SOCIAL}, 'ftb': ('HOUSEHOLD', 'HH_TENURE', '4 5'), 'dz': ('HOUSEHOLD', 'HH_TENURE_AGG7', '3 4')},
        2011: {'t': 'ks402ni', 'n': SOCIAL},
        2001: {'t': 'ks18', 'n': ['Northern Ireland Housing Executive$', 'Housing Association, Housing Co-operative or Charitable Trust$']}},
        SINCE_2011, notes={2001: RENT_FREE}, question=Q_TENURE),
    share('private-rented', 'Private-rented households', 'housing', 'tenure', 'PrivateRented', {
        2021: {'ms': {'t': 'e15', 'n': ['Private rented: Private landlord$', 'Letting agency$', 'Employer of a household member$',
                                        'Relative or friend of a household member$', 'Private rented: Other$']},
               'ftb': ('HOUSEHOLD', 'HH_TENURE', '6 7 8 9 10'), 'dz': ('HOUSEHOLD', 'HH_TENURE_AGG7', '5 6')},
        2011: {'t': 'ks402ni', 'n': ['Private landlord or letting agency$', 'Rented from: Other$']},
        2001: {'t': 'ks18', 'n': ['Private landlord or letting agency$', 'Rented from: Other$']}},
        SINCE_2011, notes={2001: RENT_FREE}, question=Q_TENURE),
    share('detached-houses', 'Households in a detached house or bungalow', 'housing', 'home', 'DetachedHouse', {
        2021: {'ms': {'t': 'e06', 'n': [': Detached$']}, 'ftb': ('HOUSEHOLD', 'ACCOMMODATION_TYPE', '1')},
        2011: {'t': 'qs402ni', 'n': [': Detached$']},
        2001: {'t': 'uv056', 'n': [': Detached$']}}, MATCH_ALL, question='Question H7: "What type of accommodation is this?"'),
    share('no-usual-residents', 'Homes with no usual residents', 'housing', 'spaces', 'NoUsualResidents', {
        2021: {'ms': {'t': 'e04', 'n': ['without usual residents$']}, 'every': True},
        2011: {'t': 'ks401ni', 'n': ['^Household spaces without usual residents$'], 'd': '^All household spaces$'},
        2001: {'t': 'ks16', 'n': ['With no residents: Vacant$', 'With no residents: Second residence'], 'd': '^All household spaces$'}},
        SINCE_2011, notes=every_year('Vacant homes, second homes and holiday homes.')),
    share('oil-heating', 'Households heated by oil only', 'housing', 'heating', 'OilOnly', {
        2021: {'ms': {'t': 'e11', 'n': ['^Oil only$']}, 'ftb': ('HOUSEHOLD', 'HH_CENTRAL_HEATING_AGG10', '1')},
        2011: {'t': 'ks404ni', 'n': [': Oil central heating$']}}, SINCE_2011,
        notes=every_year('Homes with a second type of central heating are not included.', (2011, 2021)),
        question='Question H9: "What type of central heating does this accommodation have?"'),
    share('no-car', 'Households with no car or van', 'travel', 'cars', 'NoCar', {
        2021: {'ms': {'t': 'e10', 'n': ['^No cars or vans available$']}, 'ftb': ('HOUSEHOLD', 'HH_CAR_VAN_TC5', '0')},
        2011: {'t': 'ks405ni', 'n': ['^No cars or vans in household$']},
        2001: {'t': 'ks17', 'n': ['^No cars or vans$']}}, MATCH_ALL,
        question='Question H13: "In total, how many cars or vans are owned, or available for use, by members of this household?"'),

    # Household deprivation, by NISRA's four dimensions. 2011 is from commissioned tables only.
    deprived('deprived-any', 'Households deprived in one or more dimensions', 'deprivation', 'DeprivedInAny', 'HH_DEPRIVATION', '2 3 4 5', (), DIMENSIONS),
    deprived('deprived-education', 'Households deprived in the education dimension', 'deprivation-education', 'DeprivedInEducation',
             'HH_DEPRIVATION_EDUCATION', '1', SINCE_2011, 'No one has at least level 2 education, and no one aged 16 to 18 is a full-time student.'),
    deprived('deprived-employment', 'Households deprived in the employment dimension', 'deprivation-employment', 'DeprivedInEmployment',
             'HH_DEPRIVATION_EMPLOYMENT', '1', SINCE_2011,
             'Someone, not a full-time student, is unemployed or economically inactive through long-term sickness or disability.'),
    deprived('deprived-health', 'Households deprived in the health and disability dimension', 'deprivation-health', 'DeprivedInHealth',
             'HH_DEPRIVATION_HEALTH', '1', SINCE_2011,
             'Someone has bad or very bad general health, or a health problem or disability of 12 months or more that limits day-to-day activities.'),
    deprived('deprived-housing', 'Households deprived in the housing dimension', 'deprivation-housing', 'DeprivedInHousing',
             'HH_DEPRIVATION_HOUSING', '1', (), 'The home is overcrowded or has no central heating; in 2011, also if it was in a shared dwelling.'),

    share('deprived-employment-25-64', 'Aged 25–64 in a household deprived in the employment dimension', 'housing', 'deprivation-25-64',
          'InHouseholdDeprivedInEmployment', {},
          notes={2021: 'Someone in the household, not a full-time student, is unemployed or economically inactive through long-term sickness or disability.'}),

    # Birthplace, identity, ethnic group
    share('born-in-ni', 'Born in Northern Ireland', 'birthplace', 'birthplace', 'BornInNorthernIreland', {
        2021: {'ms': {'t': 'a16', 'n': [': Northern Ireland$']}, 'ftb': ('PEOPLE', 'COB_BASIC', '1')},
        2011: {'t': 'ks204ni', 'n': [': Northern Ireland$']},
        2001: {'t': 'ks05', 'n': [': Northern Ireland$']}}, MATCH_ALL, question=Q_BIRTH),
    share('born-in-roi', 'Born in the Republic of Ireland', 'birthplace', 'birthplace', 'BornInRepublic', {
        2021: {'ms': {'t': 'a16', 'n': [': Republic of Ireland$']}, 'ftb': ('PEOPLE', 'COB_BASIC', '5')},
        2011: {'t': 'ks204ni', 'n': [': Republic of Ireland$']},
        2001: {'t': 'ks05', 'n': [': Republic of Ireland$']}}, MATCH_ALL, question=Q_BIRTH),
    share('born-in-gb', 'Born in Great Britain', 'birthplace', 'birthplace', 'BornInGreatBritain', {
        2021: {'ms': {'t': 'a16', 'n': IN_GREAT_BRITAIN}, 'ftb': ('PEOPLE', 'COB_BASIC', '2 3 4')},
        2011: {'t': 'ks204ni', 'n': IN_GREAT_BRITAIN},
        2001: {'t': 'ks05', 'n': IN_GREAT_BRITAIN}}, MATCH_ALL, question=Q_BIRTH),
    share('born-outside-ireland-uk', 'Born outside Ireland and the UK', 'birthplace', 'birthplace', 'BornElsewhere', {
        2021: {'ms': {'t': 'a16', 'n': [': Other EU countries$', ': Other non-EU countries$', '^Africa$', '^Middle East and Asia$',
                                        '^North America', '^South America$', '^Antarctica']},
               'ftb': ('PEOPLE', 'COB_BASIC', '6 7 8 9 10 11 12')},
        2011: {'t': 'ks204ni', 'n': ['prior to 2004 expansion$', 'Accession countries 2004 onwards$', ': Other$']},
        2001: {'t': 'ks05', 'n': [': Other EU countries$', ': Elsewhere$']}}, MATCH_ALL, question=Q_BIRTH),
    share('british-only', 'National identity: British only', 'identity', 'identity', 'BritishOnly', {
        2021: {'ms': {'t': 'b15', 'n': ['^British only$']}, 'ftb': ('PEOPLE', 'NAT_ID_BASIC', '1')},
        2011: {'t': 'ks202ni', 'n': [': British only$']}}, SINCE_2011, question=Q_IDENTITY),
    share('irish-only', 'National identity: Irish only', 'identity', 'identity', 'IrishOnly', {
        2021: {'ms': {'t': 'b15', 'n': ['^Irish only$']}, 'ftb': ('PEOPLE', 'NAT_ID_BASIC', '2')},
        2011: {'t': 'ks202ni', 'n': [': Irish only$']}}, SINCE_2011, question=Q_IDENTITY),
    share('northern-irish-only', 'National identity: Northern Irish only', 'identity', 'identity', 'NorthernIrishOnly', {
        2021: {'ms': {'t': 'b15', 'n': ['^Northern Irish only$']}, 'ftb': ('PEOPLE', 'NAT_ID_BASIC', '3')},
        2011: {'t': 'ks202ni', 'n': [': Northern Irish only$']}}, SINCE_2011, question=Q_IDENTITY),
    share('irish-passport', 'Holds an Irish passport', 'identity', 'passport', 'IrishPassport', {
        2021: {'ms': {'t': 'a20', 'n': ['^Ireland only$', '^United Kingdom and Ireland only$', r'^Ireland and other \(not United Kingdom\)$',
                                        '^United Kingdom, Ireland and other$']},
               'ftb': ('PEOPLE', 'PASSPORTS_HELD_BASIC', '2 3 5 6')},
        2011: {'t': 'ks205ni', 'n': [': Ireland$']}}, SINCE_2011,
        notes=every_year('Alone or with another passport.', (2011, 2021)), question='Question 10: "What passports do you hold?"'),
    share('minority-ethnic', 'Minority ethnic groups', 'ethnicity', 'ethnicity', 'MinorityEthnic', {
        2021: {'ms': {'t': 'b01', 'n': ['!^White$']}, 'ftb': ('PEOPLE', 'ETHNIC_GROUP_AGG5', '2 3 4 5')},
        2011: {'t': 'ks201ni', 'n': ['!: White$']},
        2001: {'t': 'ks06', 'n': ['!: White$']}}, MATCH_ALL,
        notes=every_year('Every group but White. Includes Irish Travellers.'), question='Question 12: "What is your ethnic group?"'),

    # Religion and language
    share('religion-catholic', 'Religion: Catholic', 'religion', 'religion', 'Catholic', {
        2021: {'ms': {'t': 'b19', 'n': ['^Catholic$']}, 'ftb': ('PEOPLE', 'RELIGION_BELONG_TO_DVO', '1')},
        2011: {'t': 'ks211ni', 'n': [': Catholic$']},
        2001: {'t': 'ks07a', 'n': [': Catholic$']}}, MATCH_ALL, question=Q_RELIGION),
    share('religion-presbyterian', 'Religion: Presbyterian Church in Ireland', 'religion', 'religion', 'Presbyterian', {
        2021: {'ms': {'t': 'b19', 'n': ['^Presbyterian Church in Ireland$']}, 'ftb': ('PEOPLE', 'RELIGION_BELONG_TO_DVO', '2')},
        2011: {'t': 'ks211ni', 'n': [': Presbyterian Church in Ireland$']},
        2001: {'t': 'ks07a', 'n': [': Presbyterian Church in Ireland$']}}, MATCH_ALL, question=Q_RELIGION),
    share('religion-church-of-ireland', 'Religion: Church of Ireland', 'religion', 'religion', 'ChurchOfIreland', {
        2021: {'ms': {'t': 'b19', 'n': ['^Church of Ireland$']}, 'ftb': ('PEOPLE', 'RELIGION_BELONG_TO_DVO', '3')},
        2011: {'t': 'ks211ni', 'n': [': Church of Ireland$']},
        2001: {'t': 'ks07a', 'n': [': Church of Ireland$']}}, MATCH_ALL, question=Q_RELIGION),
    share('no-religion', 'No religion', 'religion', 'religion', 'NoReligion', {
        2021: {'ms': {'t': 'b19', 'n': ['^No religion$']}, 'ftb': ('PEOPLE', 'RELIGION_BELONG_TO_DVO', '7')},
        2011: {'t': 'ks211ni', 'n': [': No religion$']}}, SINCE_2011, notes=every_year(NOT_STATED, (2011, 2021)), question=Q_RELIGION),
    share('catholic-background', 'Catholic community background', 'religion', 'background', 'CatholicBackground', {
        2021: {'ms': {'t': 'b23', 'n': ['^Catholic$']}, 'ftb': ('PEOPLE', 'RELIGION_BELONG_TO_OR_BROUGHT_UP_IN_DVO', '1')},
        2011: {'t': 'ks212ni', 'n': [': Catholic$']},
        2001: {'t': 'ks07b', 'n': [': Catholic$']}}, MATCH_ALL, notes=every_year(BROUGHT_UP), question=Q_BACKGROUND),
    share('protestant-background', 'Protestant and other Christian community background', 'religion', 'background', 'ProtestantBackground', {
        2021: {'ms': {'t': 'b23', 'n': ['^Protestant and Other Christian']}, 'ftb': ('PEOPLE', 'RELIGION_BELONG_TO_OR_BROUGHT_UP_IN_DVO', '2')},
        2011: {'t': 'ks212ni', 'n': [': Protestant and Other Christian']},
        2001: {'t': 'ks07b', 'n': [': Protestant and Other Christian']}}, MATCH_ALL, notes=every_year(BROUGHT_UP), question=Q_BACKGROUND),
    share('irish-knowledge', 'Some ability in Irish', 'language', 'irish', 'IrishKnowledge', {
        2021: {'ms': {'t': 'b05', 'n': ['^Some ability in Irish$']}, 'ftb': ('PEOPLE', 'IRISH_SKILLS_INTERMEDIATE', '1 2 3 4 5')},
        2011: {'t': 'ks209ni', 'n': [': Have some ability in Irish']},
        2001: {'t': 'ks24', 'n': ['^Some knowledge of Irish']}}, MATCH_ALL, question='Question 17: "Can you understand, speak, read or write Irish?"'),
    share('ulster-scots-knowledge', 'Some ability in Ulster-Scots', 'language', 'ulster-scots', 'UlsterScotsKnowledge', {
        2021: {'ms': {'t': 'b08', 'n': ['^Some ability in Ulster-Scots$']}, 'ftb': ('PEOPLE', 'ULSTER_SCOTS_SKILLS_INTERMEDIATE', '1 2 3 4 5')},
        2011: {'t': 'ks210ni', 'n': [': Have some ability in Ulster-Scots']}}, SINCE_2011,
        question='Question 18: "Can you understand, speak, read or write Ulster-Scots?"'),
    share('main-language-not-english', 'Main language not English', 'language', 'language', 'MainLanguageNotEnglish', {
        2021: {'ms': {'t': 'b12', 'n': ['!^English$']}, 'ftb': ('PEOPLE', 'MAIN_LANGUAGE_AGG11', '2 3 4 5 6 7 8 9 10')},
        2011: {'t': 'ks207ni', 'n': ['!: English']}}, SINCE_2011, notes=every_year('Includes Irish.', (2011, 2021)),
        question='Question 15: "What is your main language?"'),

    # Health
    share('good-health', 'Good or very good health', 'health', 'health', 'GoodHealth', {
        2021: {'ms': {'t': 'd01', 'n': ['^All usual residents: Very good health$', '^All usual residents: Good health$']},
               'ftb': ('PEOPLE', 'HEALTH_IN_GENERAL', '1 2')},
        2011: {'t': 'ks301ni', 'n': ['^General health: Very good health$', '^General health: Good health$']}}, SINCE_2011,
        question='Question 19: "How is your health in general?"'),
    share('limiting-condition', 'Day-to-day activities limited', 'health', 'disability', 'LimitingCondition', {
        2021: {'ms': {'t': 'd02', 'n': ['^All usual residents: .*limited a lot$', '^All usual residents: .*limited a little$']},
               'ftb': ('PEOPLE', 'DISABILITY_DVO', '1 2')},
        2011: {'t': 'ks301ni', 'n': ['activities limited a lot$', 'activities limited a little$']}}, SINCE_2011, question=Q_LIMITED),
    share('long-term-condition', 'One or more long-term health conditions', 'health', 'conditions', 'LongTermCondition', {},
          notes={2021: 'A condition that has lasted, or is expected to last, at least 12 months.'}),
    share('limiting-long-term-illness', 'Limiting long-term illness', 'health', 'illness', 'LimitingIllness', {
        2001: {'t': 'ks08', 'n': ['^Persons with limiting long-term illness$']}}, notes={2001: 'The question changed in 2011.'}),
    share('unpaid-care', 'Provides unpaid care', 'health', 'care', 'UnpaidCare', {
        2021: {'ms': {'t': 'd17', 'n': [f'^All usual residents aged 5 and over: Provides {hours} hours' for hours in ('1-19', '20-34', '35-49', r'50\+')]},
               'ftb': ('PEOPLE', 'IS_CARER', '2 3 4 5')},
        2011: {'t': 'ks301ni', 'n': [f'Provides {hours} hours unpaid care' for hours in ('1-19', '20-49', r'50\+')], 'less': ('ks102ni', UNDER_5)},
        2001: {'t': 'ks08', 'n': ['^All persons who provide unpaid care$'], 'less': ('ks02', UNDER_5)}}, MATCH_ALL, question=Q_CARE),

    # Education, work and travel to work
    share('no-quals', 'No qualifications', 'education', 'qualification', 'NoQualifications', {
        2021: {'ms': {'t': 'g01', 'n': ['^No qualifications$']}, 'ftb': ('PEOPLE', 'HIGHEST_QUALIFICATION', '0')},
        2011: {'t': 'ks501ni', 'n': ['^No qualifications']}}, notes=every_year(QUALIFICATIONS, (2011, 2021)), question=Q_QUALIFICATIONS),
    share('level-4-plus', 'Level 4+ qualifications', 'education', 'qualification', 'Level4Plus', {
        2021: {'ms': {'t': 'g01', 'n': ['^Level 4 qualifications and above$']}, 'ftb': ('PEOPLE', 'HIGHEST_QUALIFICATION', '5')},
        2011: {'t': 'ks501ni', 'n': ['Level 4 qualifications and above']}}, notes=every_year(QUALIFICATIONS, (2011, 2021)), question=Q_QUALIFICATIONS),
    share('below-level-2', 'Qualifications below level 2 (aged 25–64)', 'education', 'qualification-25-64', 'BelowLevel2Aged25To64', {},
          notes={2021: 'No qualifications, or level 1 only: 1–4 GCSEs or equivalent.'}),
    share('no-quals-16-74', 'No qualifications (aged 16–74)', 'education', 'qualification74', 'NoQualificationsAged16To74', {
        2001: {'t': 'ks13', 'n': ['^No qualifications']}}),
    share('level-4-plus-16-74', 'Level 4+ qualifications (aged 16–74)', 'education', 'qualification74', 'Level4PlusAged16To74', {
        2001: {'t': 'ks13', 'n': [': Level 4: ', ': Level 5: ']}}),
    share('in-employment', 'In employment', 'work', 'employment', 'InEmployment', {
        2021: {'ms': {'t': 'h06', 'n': ['^All usual residents aged 16 and over in employment$'], 'd': ('h02', '^All usual residents aged 16 and over$')},
               'ftb': ('PEOPLE', 'ECONOMIC_ACTIVITY_FTB', '1 2 3 5 6 7')}}, question=Q_WORK),
    share('in-employment-16-74', 'In employment (aged 16–74)', 'work', 'activity74', 'InEmploymentAged16To74', {
        2011: {'t': 'ks605ni', 'n': ['^All usual residents in employment'], 'd': ('ks601ni', '^All usual residents')},
        2001: {'t': 'ks11a', 'n': ['^All persons in employment'], 'd': ('ks09a', '^All persons')}}, TO_2011),
    share('unemployed', 'Unemployed', 'work', 'activity', 'Unemployed', {
        2021: {'ms': {'t': 'h02', 'n': ['^Usual residents aged 16 and over: Economically active: Unemployed$']},
               'ftb': ('PEOPLE', 'ECONOMIC_ACTIVITY_FTB', '4')}}, notes={2021: NO_STUDENTS}, question=Q_WORK),
    share('unemployed-16-74', 'Unemployed (aged 16–74)', 'work', 'activity74', 'UnemployedAged16To74', {
        2011: {'t': 'ks601ni', 'n': ['^Economically active: Unemployed']},
        2001: {'t': 'ks09a', 'n': ['^Economically active: Unemployed']}}, TO_2011, notes=every_year(NO_STUDENTS, (2001, 2011))),
    share('farming', 'Work in agriculture, forestry and fishing', 'work', 'industry', 'Farming', {
        2021: {'ms': {'t': 'h06', 'n': ['^Usual residents: A Agriculture, forestry and fishing$']}, 'ftb': ('PEOPLE', 'INDUSTRY_1_DIGIT_AGG19', '1')}}),
    share('farming-16-74', 'Work in agriculture, forestry and fishing (aged 16–74)', 'work', 'industry74', 'FarmingAged16To74', {
        2011: {'t': 'ks605ni', 'n': [': Agriculture, forestry and fishing']}}),
    share('low-paying', 'Low-paying occupations', 'work', 'occupation', 'LowPaying', {},
          notes={2021: 'Occupations the Low Pay Commission defines as low-paying.'}),
    *travel('work-from-home', 'Work mainly at or from home', 'WorkFromHome', ['^Work mainly at or from home$'], ['Work mainly at or from home']),
    *travel('drive-to-work', 'Drive to work', 'DriveToWork', ['^Driving a car or van$'], [': Driving a car or van']),
    *travel('public-transport-to-work', 'Bus or train to work', 'BusOrTrain', ['^Bus, minibus or coach', '^Train$'], [': Train', ': Bus, minibus or coach']),
    *travel('walk-cycle-to-work', 'Walk or cycle to work', 'WalkOrCycle', ['^On foot$', '^Bicycle$'], [': On foot', ': Bicycle']),
]
