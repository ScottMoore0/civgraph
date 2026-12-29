"""The complete sets of census categories that build_category_maps.py maps ("Most common"), and the
table each comes from. A set is a grouping as a census table prints it: every answer the table gives,
none left out, none joined here. The categories' names and colours are the registry's
(data/registries/statistic-groupings.json); a category's id is its column in the CSVs.

SETS: grouping -> {'theme', 'of', 'ni': {census: source}, 'roi': {census: source}, 'island': ..., 'history': ...}.
A Northern Ireland source has, by the area types it serves,
  'ks'   (table, {id: column})        Key Statistics, 2001 and 2011
  'ms'   (table, {id: column})        Census 2021 Main Statistics (districts, wards, settlements; every area where 'every')
  'ftb'  (dataset, variable, ids[, first code])   Flexible Table Builder: the ids in the order of its codes
  'dz'   the same for Data Zones, where only a shorter variable has them (None: none)
  'nra'  (commissioned table, {id: column})   Neighbourhood Renewal Areas
  'ct'   {area: (commissioned table, {id: column})}   2011 inside the later boundaries
A column is a regular expression that must match one column, or with + in front every column that NISRA's
shorter grouping of the same answers (the Flexible Table Builder's) adds up. A Republic source is (table, {id: SAPS column},
total column, "not stated" column or None): the shares are of those who answered, as everywhere on the site.
'less' takes a column from a Northern Ireland table's total.
"""


def ends(**columns):
    """{id: words} -> {id: pattern}: the column that ends with the words."""
    import re
    return {key: re.escape(text) + '$' for key, text in columns.items()}


def aged(suffix, **columns):
    """The same where every heading ends with the ages asked."""
    import re
    return {key: re.escape(text) + suffix for key, text in columns.items()}


def saps(table, total, missing=None, **columns):
    return table, {key: f'{table}{code}' if isinstance(code, str) else [f'{table}{c}' for c in code] for key, code in columns.items()}, f'{table}{total}' if isinstance(total, str) else None, missing and f'{table}{missing}'


A3 = r': Aged 3\+ years$'
A16 = r': Aged 16\+ years$'
A74 = r': Aged 16-74 years$'
WORK = r' \(excluding students\) in employment and currently working$'
RELIGION = dict(Catholic=': Catholic', Presbyterian='Presbyterian Church in Ireland', ChurchOfIreland='Church of Ireland', Methodist='Methodist Church in Ireland',
                OtherChristian='Other Christian (including Christian related)')
RELIGION_21 = {'Catholic': '^Catholic$', **ends(Presbyterian='Presbyterian Church in Ireland', ChurchOfIreland='Church of Ireland', Methodist='Methodist Church in Ireland'),
               'OtherChristian': '^Other Christian', **ends(OtherReligions='Other religions', NoReligion='No religion', ReligionNotStated='Religion not stated')}
BACKGROUND = dict(Catholic=': Catholic', Protestant='Protestant and Other Christian (including Christian related)', OtherReligions='Other religions', NoReligion=': None')
IDENTITY = {k: f'{v}$' for k, v in dict(British='(^|: )British only', Irish='(^|: )Irish only', NorthernIrish='(^|: )Northern Irish only', BritishIrish='(^|: )British and Irish only',
            BritishNorthernIrish='(^|: )British and Northern Irish only', IrishNorthernIrish='(^|: )Irish and Northern Irish only',
            AllThree='British, Irish and Northern Irish only', OtherIdentity='(^|: )Other').items()}
HEALTH = {k: f'(^|: ){v} health$' for k, v in dict(VeryGood='Very good', Good='Good', Fair='Fair', Bad='Bad', VeryBad='Very bad').items()}
LIMITED = dict(LimitedALot='limited a lot', LimitedALittle='limited a little', NotLimited='not limited')
SKILLS = dict(UnderstandsOnly='nderstand but cannot read, write or speak {}', SpeaksOnly='peak but do not read or write {}', SpeaksReads='peak and read but do not write {}',
              SpeaksReadsWrites='peak, read, write and understand {}', OtherSkills='Other combination of skills')
SKILLS_21 = dict(UnderstandsOnly='Understands but does not read, write or speak {}', SpeaksOnly='Speaks but does not read or write {}', SpeaksReads='Speaks and reads but does not write {}',
                 SpeaksReadsWrites='Speaks, reads, writes and understands {}', OtherSkills='Other combination of skills', NoAbility='No ability in {}')
SKILL_IDS = 'UnderstandsOnly SpeaksOnly SpeaksReads SpeaksReadsWrites OtherSkills NoAbility'


def skills(table, language):
    return {key: text.format(language) for key, text in table.items()}


INDUSTRY = dict(Farming='A Agriculture', Mining='B Mining', Manufacturing='C Manufacturing', Energy='D Electricity', Water='E Water', Construction='F Construction', Retail='G Wholesale',
                Transport='H Transport', Hospitality='I Accommodation', Information='J Information', Finance='K Financial', Property='L Real estate', Professional='M Professional',
                Administrative='N Administrative', PublicAdministration='O Public', Education='P Education', Health='Q Human health', OtherIndustry='[RSTU] ')
INDUSTRY_11 = dict(Farming='Agriculture, forestry and fishing', Mining='Mining and quarrying', Manufacturing=': Manufacturing', Energy='Electricity, gas, steam and air conditioning supply',
                   Water='Water supply; sewerage, waste management and remediation activities', Construction=': Construction',
                   Retail='Wholesale and retail trade; repair of motor vehicles and motor cycles', Transport='Transport and storage', Hospitality='Accommodation and food service activities',
                   Information='Information and communication', Finance='Financial and insurance activities', Property='Real estate activities',
                   Professional='Professional, scientific and technical activities', Administrative='Administrative and support service activities',
                   PublicAdministration='Public administration and defence; compulsory social security', Education=': Education', Health='Human health and social work activities', OtherIndustry=': Other')
TENURE_21 = dict(OwnedOutright='Owns outright', OwnedMortgage='Owns with a mortgage or loan', SharedOwnership='Part-owns and part-rents', HousingExecutive='Northern Ireland Housing Executive',
                 HousingAssociation='Housing association or charitable trust', PrivateLandlord='Private landlord', LettingAgency='Letting agency', Employer='Employer of a household member',
                 RelativeOrFriend=' household member', OtherPrivateRented='Private rented: Other', RentFree='Lives rent free')
TENURE_21 = {**ends(**{k: v for k, v in TENURE_21.items() if k != 'RelativeOrFriend'}), 'RelativeOrFriend': 'Relative or friend of (a )?household member$'}
TENURE_21 = {k: TENURE_21[k] for k in ('OwnedOutright', 'OwnedMortgage', 'SharedOwnership', 'HousingExecutive', 'HousingAssociation', 'PrivateLandlord', 'LettingAgency', 'Employer', 'RelativeOrFriend',
                                       'OtherPrivateRented', 'RentFree')}
HEATING_21 = {'Oil': '(^|: )Oil( only)?$', 'MainsGas': '(^|: )Mains gas( only)?$', 'Electric': r'(^|: )Electric \(', 'BottledGas': '(^|: )Tank or bottled gas( only)?$', 'SolidFuel': r'(^|: )Solid fuel \(',
              'Renewable': '(^|: )Renewable heating system( only)?$', 'Wood': r'(^|: )Wood \(', 'OtherHeating': '(^|: )Other central heating( only)?$', 'TwoOrMoreTypes': '^Two or more types of central heating$',
              'NoCentralHeating': '^No central heating$'}
HOME_21 = {**ends(Detached=': Detached'), 'SemiDetached': ': Semi-detached$', 'Terraced': ': Terraced', 'PurposeBuiltFlat': 'Purpose-built block of flats$', 'ConvertedFlat': 'Part of a converted or shared house',
           'CommercialFlat': 'In a commercial building$', 'Caravan': '^Caravan'}
TRAVEL = dict(Home='Work mainly at or from home', CarDriver='Driving a car or van', CarPassenger='Passenger in a car or van', CarPool='Car or van pool', Bus='Bus, minibus or coach', Taxi='Taxi', Train='Train',
              Motorcycle='Motorcycle, scooter or moped', Bicycle='Bicycle', Walk='On foot', OtherTravel='Other method')
AGES = ['0-4', '5-9', '10-14', '15-19', '20-24', '25-29', '30-34', '35-39', '40-44', '45-49', '50-54', '55-59', '60-64', '65-69', '70-74', '75-79', '80-84', '85-89']
AGE_IDS = [f"Age{a.replace('-', 'To')}" for a in AGES] + ['Age90Plus']

INACTIVE_21 = dict(Retired='Retired', Student='Student', LookingAfterHome='Looking after home or family', LongTermSick='Long-term sick or disabled', OtherInactive='Other')
ACTIVITY_21 = {**{k: f'^Usual residents aged 16 and over: Economically active: {v}$' for k, v in dict(EmployeeFullTime='Employee: Full-time', EmployeePartTime='Employee: Part-time').items()},
               'SelfEmployed': '+^Usual residents aged 16 and over: Economically active: Self-employed',
               **{k: f'^Usual residents aged 16 and over: Economically active: {v}$' for k, v in dict(Unemployed='Unemployed', WorkingStudent='Full-time student').items()},
               **{k: f'^Usual residents aged 16 and over: Economically inactive: {v}' for k, v in INACTIVE_21.items()}}
COMPOSITION_21 = {'OnePersonAged66': '^One person household: Aged 66 and over$', 'OnePersonOther': '^One person household: Other$', 'AllAged66': '^Single family household: All aged 66 and over$',
                  **{f'{who}{kids}': f'{"+" if kids == "DependentChildren" else ""}{text}.*: {words}' for who, text in (('Married', 'Married or civil partnership couple'), ('Cohabiting', 'Cohabiting couple family'))
                     for kids, words in (('NoChildren', 'No children$'), ('DependentChildren', '(One|Two or more) dependent child'), ('AdultChildren', 'All children non-dependent$'))},
                  'LoneParentDependentChildren': '+Lone parent family.*(One|Two or more) dependent child', 'LoneParentAdultChildren': '+Lone parent family.*All children non-dependent$',
                  'OtherFamily': '^Single family household: Other family composition$', 'OtherDependentChildren': '+^Other household types: (One|Two or more) dependent child',
                  'OtherHousehold': '+^Other household types: (All|Other)'}

SETS = {
    'religion': {
        'theme': 'religion', 'of': 'usual residents',
        'ni': {
            2001: {'ks': ('ks07a', {**ends(**RELIGION, OtherReligions='Other religions and philosophies', NoReligionOrNotStated='No religion or religion not stated')})},
            2011: {'ks': ('ks211ni', ends(**RELIGION, OtherReligions='Other religions', NoReligion=': No religion', ReligionNotStated='Religion not stated')), 'ct': {'ward': ('CT0616NI', RELIGION_21)}},
            2021: {'ms': ('b19', RELIGION_21), 'nra': ('CT0073', {**RELIGION_21, 'Catholic': '^Catholic'}),
                   'ftb': ('PEOPLE', 'RELIGION_BELONG_TO_DVO', 'Catholic Presbyterian ChurchOfIreland Methodist OtherChristian OtherReligions NoReligion ReligionNotStated')},
        },
        'roi': {year: saps('T2_4', 'T', 'NS', Catholic='CA', OtherReligion='OR', NoReligion='NR') for year in (2011, 2016, 2022)},
    },
    'community-background': {
        'theme': 'religion', 'of': 'usual residents',
        'ni': {
            2001: {'ks': ('ks07b', ends(**{**BACKGROUND, 'OtherReligions': 'Other religions and philosophies'}))},
            2011: {'ks': ('ks212ni', ends(**BACKGROUND))},
            2021: {'ms': ('b23', {'Catholic': '^Catholic$', 'Protestant': '^Protestant and Other Christian', 'OtherReligions': '^Other religions$', 'NoReligion': '^None$'}),
                   'ftb': ('PEOPLE', 'RELIGION_BELONG_TO_OR_BROUGHT_UP_IN_DVO', 'Catholic Protestant OtherReligions NoReligion')},
        },
    },
    'national-identity': {
        'theme': 'identity', 'of': 'usual residents',
        'ni': {
            2011: {'ks': ('ks202ni', IDENTITY)},
            2021: {'ms': ('b15', IDENTITY), 'nra': ('CT0071', IDENTITY),
                   'ftb': ('PEOPLE', 'NAT_ID_BASIC', 'British Irish NorthernIrish BritishIrish BritishNorthernIrish IrishNorthernIrish AllThree OtherIdentity')},
        },
    },
    'birthplace': {
        'theme': 'birthplace', 'of': 'usual residents',
        'ni': {
            2001: {'ks': ('ks05', ends(NorthernIreland=': Northern Ireland', England='England', Scotland='Scotland', Wales='Wales', RepublicOfIreland='Republic of Ireland', OtherEU='Other EU countries', Elsewhere='Elsewhere'))},
            2011: {'ks': ('ks204ni', ends(NorthernIreland=': Northern Ireland', England='England', Scotland='Scotland', Wales='Wales', RepublicOfIreland='Republic of Ireland',
                                          EUBefore2004='Member countries prior to 2004 expansion', EUFrom2004='Accession countries 2004 onwards', Elsewhere=': Other'))},
            2021: {'ms': ('a16', {**ends(NorthernIreland=': Northern Ireland', England='England', Scotland='Scotland', Wales='Wales', RepublicOfIreland='Republic of Ireland', OtherEU='Other EU countries',
                                         OtherEurope='Other non-EU countries', MiddleEastAsia='Middle East and Asia', NorthAmerica='North America, Central America and Caribbean',
                                         SouthAmerica='South America', Oceania='Antarctica, Oceania and Other'), 'Africa': '^Africa$'}),
                   'ftb': ('PEOPLE', 'COB_BASIC', 'NorthernIreland England Scotland Wales RepublicOfIreland OtherEU OtherEurope Africa MiddleEastAsia NorthAmerica SouthAmerica Oceania')},
        },
        'roi': {
            2011: saps('T2_1', 'TBP', 'NSBP', Ireland='IEBP', UnitedKingdom='UKBP', Poland='PLBP', Lithuania='LTBP', OtherEU='EUBP', RestOfWorld='RWBP'),
            2016: saps('T2_1', 'TBP', None, Ireland='IEBP', UnitedKingdom='UKBP', Poland='PLBP', Lithuania='LTBP', OtherEU='EUBP', RestOfWorld='RWBP'),
            2022: saps('T2_1', 'TBP', None, Ireland='IEBP', UnitedKingdom='UKBP', Poland='PLBP', India='INBP', OtherEU='EUBP', RestOfWorld='RWBP'),
        },
        'roiOf': 'usual residents in the State on census night',
    },
    'citizenship': {
        'theme': 'identity', 'of': 'usual residents in the State on census night',
        'roi': {
            2011: saps('T2_1', 'TN', 'NSN', Ireland='IEN', UnitedKingdom='UKN', Poland='PLN', Lithuania='LTN', OtherEU='EUN', RestOfWorld='RWN'),
            2016: saps('T2_1', 'TN', 'NSN', Ireland='IEN', UnitedKingdom='UKN', Poland='PLN', Lithuania='LTN', OtherEU='EUN', RestOfWorld='RWN'),
            2022: saps('T2_1', 'TC', 'NSC', Ireland='IEC', UnitedKingdom='UKC', Poland='PLC', India='INC', OtherEU='EUC', RestOfWorld='RWC'),
        },
    },
    'passports': {
        'theme': 'identity', 'of': 'usual residents',
        'ni': {
            2011: {'ks': ('ks206ni', ends(UnitedKingdom='United Kingdom only', Ireland=': Ireland only', UnitedKingdomIreland='United Kingdom and Ireland only', UnitedKingdomOther='United Kingdom and other (not Ireland)',
                                          IrelandOther='Ireland and other (not United Kingdom)', EuropeanEconomicArea='EU/EEA (not United Kingdom or Ireland)', OtherPassport=': Other', NoPassport='No passport'))},
            2021: {'ms': ('a20', {'UnitedKingdom': '^United Kingdom only$', 'Ireland': '^Ireland only$', **ends(UnitedKingdomIreland='United Kingdom and Ireland only', UnitedKingdomOther='United Kingdom and other (not Ireland)',
                                  IrelandOther='Ireland and other (not United Kingdom)', UnitedKingdomIrelandOther='United Kingdom, Ireland and other', NoPassport='No passport'), 'OtherPassport': '^Other only'}),
                   'ftb': ('PEOPLE', 'PASSPORTS_HELD_BASIC', 'UnitedKingdom Ireland UnitedKingdomIreland UnitedKingdomOther IrelandOther UnitedKingdomIrelandOther OtherPassport NoPassport')},
        },
    },
    'ethnic-group': {
        'theme': 'ethnicity', 'of': 'usual residents',
        'ni': {
            2001: {'ks': ('ks06', ends(White=': White', IrishTraveller='Irish Traveller', Mixed='Mixed', Indian='Indian', Pakistani='Pakistani', Bangladeshi='Bangladeshi', OtherAsian='Other Asian',
                                       BlackCaribbean='Black Caribbean', BlackAfrican='Black African', BlackOther='Other Black', Chinese='Chinese', OtherEthnicGroup='Other ethnic group'))},
            2011: {'ks': ('ks201ni', ends(White=': White', Chinese='Chinese', IrishTraveller='Irish Traveller', Indian='Indian', Pakistani='Pakistani', Bangladeshi='Bangladeshi', OtherAsian='Other Asian',
                                          BlackCaribbean='Black Caribbean', BlackAfrican='Black African', BlackOther='Black other', Mixed='Mixed', OtherEthnicGroup=': Other'))},
            2021: {'ms': ('b01', ends(White='White', IrishTraveller='Irish Traveller', Roma='Roma', Indian='Indian', Chinese='Chinese', Filipino='Filipino', Pakistani='Pakistani', Arab='Arab', OtherAsian='Other Asian',
                                      BlackAfrican='Black African', BlackOther='Black Other', Mixed='Mixed', OtherEthnicGroup='Other ethnicities')),
                   'nra': ('CT0070', {'White': '^White$', 'Asian': '^Asian$', 'Black': '^Black$', 'Mixed': '^Mixed$', 'OtherEthnicGroup': '^Other$'}),
                   'ftb': ('PEOPLE', 'ETHNIC_GROUP_INTERMEDIATE', 'White IrishTraveller Roma Indian Chinese Filipino Pakistani Arab OtherAsian BlackAfrican BlackOther Mixed OtherEthnicGroup')},
        },
        'roi': {year: saps('T2_2', 'T', 'NS', WhiteIrish='WI', IrishTraveller='WIT', OtherWhite='OW', BlackOrBlackIrish='BBI', AsianOrAsianIrish='AAI', OtherEthnicGroup='OTH') for year in (2011, 2016, 2022)},
        'roiOf': 'usual residents in the State on census night',
    },
    'main-language': {
        'theme': 'language', 'of': 'usual residents aged 3 and over',
        'ni': {
            2011: {'ks': ('ks207ni', aged(A3, English=': English', Polish='Polish', Lithuanian='Lithuanian', IrishLanguage='Irish (Gaelic)', Portuguese='Portuguese', Slovak='Slovak', Chinese='Chinese', Tagalog='Tagalog/Filipino',
                                          Latvian='Latvian', Russian='Russian', Malayalam='Malayalam', Hungarian='Hungarian', OtherLanguage=': Other'))},
            2021: {'ms': ('b12', ends(English='English', Polish='Polish', Lithuanian='Lithuanian', IrishLanguage='Irish', Romanian='Romanian', Portuguese='Portuguese', Arabic='Arabic', Bulgarian='Bulgarian',
                                      ChineseNotSpecified='Chinese (not otherwise specified)', Slovak='Slovak', Hungarian='Hungarian', Spanish='Spanish', Latvian='Latvian', Russian='Russian', Tetun='Tetun',
                                      Malayalam='Malayalam', Tagalog='Tagalog/ Filipino', Cantonese='Cantonese', OtherLanguage='Other languages')),
                   'nra': ('CT0072', {'English': '^English$', 'Polish': '^Polish$', 'Lithuanian': '^Lithuanian$', 'IrishLanguage': '^Irish$', 'Romanian': '^Romanian$', 'Portuguese': '^Portuguese$', 'Arabic': '^Arabic$',
                                      'Bulgarian': '^Bulgarian$', 'ChineseNotSpecified': '^Chinese', 'OtherLanguage': '^Other languages$'}),
                   'ftb': ('PEOPLE', 'MAIN_LANGUAGE_1000', 'English Polish Lithuanian IrishLanguage Romanian Portuguese Arabic Bulgarian ChineseNotSpecified Slovak Hungarian Spanish Latvian Russian Tetun Malayalam Tagalog Cantonese OtherLanguage')},
        },
    },
    'irish-ability': {
        'theme': 'language', 'of': 'usual residents aged 3 and over',
        'ni': {
            2001: {'ks': ('ks24', aged(A3, **{**skills(SKILLS, 'Irish'), 'UnderstandsOnly': 'nderstand spoken Irish but cannot read, write or speak Irish'}, NoAbility='No knowledge of Irish'))},
            2011: {'ks': ('ks209ni', aged(A3, **skills(SKILLS, 'Irish'), NoAbility='Have no ability in Irish'))},
            2021: {'ms': ('b05', ends(**skills(SKILLS_21, 'Irish'))), 'ftb': ('PEOPLE', 'IRISH_SKILLS_INTERMEDIATE', SKILL_IDS)},
        },
        'roi': {year: saps('T3_1', 'T', 'NS', SpeaksIrish='YES', DoesNotSpeakIrish='NO') for year in (2011, 2016, 2022)},
        'roiOf': 'people aged 3 and over',
    },
    'ulster-scots-ability': {
        'theme': 'language', 'of': 'usual residents aged 3 and over',
        'ni': {
            2011: {'ks': ('ks210ni', aged(A3, **skills(SKILLS, 'Ulster-Scots'), NoAbility='Have no ability in Ulster-Scots'))},
            2021: {'ms': ('b08', ends(**skills(SKILLS_21, 'Ulster-Scots'))), 'ftb': ('PEOPLE', 'ULSTER_SCOTS_SKILLS_INTERMEDIATE', SKILL_IDS)},
        },
    },
    'general-health': {
        'theme': 'health', 'of': 'usual residents',
        'ni': {
            2001: {'ks': ('ks08', ends(GoodHealth='general health was: Good', FairlyGood='general health was: Fairly good', NotGood='general health was: Not good'))},
            2011: {'ks': ('ks301ni', {k: v.replace('(^|: )', 'General health: ') for k, v in HEALTH.items()})},
            2021: {'ms': ('d01', {k: v.replace('(^|: )', '^All usual residents: ') for k, v in HEALTH.items()}), 'nra': ('CT0074', HEALTH),
                   'ftb': ('PEOPLE', 'HEALTH_IN_GENERAL', 'VeryGood Good Fair Bad VeryBad')},
        },
        'roi': {2011: saps('T12_3', 'TT', 'NST', VeryGood='VGT', Good='GT', Fair='FT', Bad='BT', VeryBad='VBT'),
                **{year: saps('T12_3', '_TT', '_NST', VeryGood='_VGT', Good='_GT', Fair='_FT', Bad='_BT', VeryBad='_VBT') for year in (2016, 2022)}},
    },
    'day-to-day-activities': {
        'theme': 'health', 'of': 'usual residents',
        'ni': {
            2011: {'ks': ('ks301ni', ends(**LIMITED))},
            2021: {'ms': ('d02', {k: f'^All usual residents: Day-to-day activities {v}$' for k, v in LIMITED.items()}), 'ftb': ('PEOPLE', 'DISABILITY_DVO', 'LimitedALot LimitedALittle NotLimited')},
        },
    },
    'unpaid-care': {
        'theme': 'health', 'of': 'usual residents',
        'ni': {
            2011: {'ks': ('ks301ni', ends(NoCare='Provides no unpaid care', Care1To19='Provides 1-19 hours unpaid care per week', Care20To49='Provides 20-49 hours unpaid care per week', Care50Plus='Provides 50+ hours unpaid care per week'))},
            2021: {'of': 'usual residents aged 5 and over',
                   'ms': ('d17', {k: f'^All usual residents aged 5 and over: {v}$' for k, v in dict(NoCare='Provides no unpaid care', Care1To19='Provides 1-19 hours unpaid care per week',
                          Care20To34='Provides 20-34 hours unpaid care per week', Care35To49='Provides 35-49 hours unpaid care per week', Care50Plus=r'Provides 50\+ hours unpaid care per week').items()}),
                   'ftb': ('PEOPLE', 'IS_CARER', 'NoCare Care1To19 Care20To34 Care35To49 Care50Plus')},
        },
    },
    'qualifications': {
        'theme': 'education', 'of': 'usual residents aged 16 and over',
        'ni': {
            2001: {'of': 'usual residents aged 16 to 74', 'ks': ('ks13', aged(A74, NoQualifications='No qualifications', **{f'Level{n}': f'Highest qualification attained: Level {n}' for n in range(1, 6)}))},
            2011: {'ks': ('ks501ni', aged(A16, NoQualifications='No qualifications', Level1='Level 1 qualifications', Level2='Level 2 qualifications', Apprenticeship='Apprenticeship', Level3='Level 3 qualifications',
                                          Level4Plus='Level 4 qualifications and above', OtherQualifications='Other qualifications'))},
            2021: {'ms': ('g01', ends(NoQualifications='No qualifications', Level1='Level 1 qualifications', Level2='Level 2 qualifications', Apprenticeship='Apprenticeship', Level3='Level 3 qualifications',
                                      Level4Plus='Level 4 qualifications and above', OtherQualifications='Other qualifications')),
                   'nra': ('CT0076', {'NoQualifications': '^No qualifications', 'Level1': '^Level 1', 'Level2': '^Level 2', 'Apprenticeship': '^Apprenticeship', 'Level3': '^Level 3', 'Level4Plus': '^Level 4', 'OtherQualifications': '^Other'}),
                   'ftb': ('PEOPLE', 'HIGHEST_QUALIFICATION', 'NoQualifications Level1 Level2 Apprenticeship Level3 Level4Plus OtherQualifications', 0)},
        },
        'roi': {year: saps('T10_4', '_TT', '_NST', NoFormalEducation='_NFT', PrimaryEducation='_PT', LowerSecondary='_LST', UpperSecondary='_UST', TechnicalOrVocational='_TVT', AdvancedCertificate='_ACCAT',
                                HigherCertificate='_HCT', OrdinaryDegree='_ODNDT', HonoursDegree='_HDPQT', PostgraduateDegree='_PDT', Doctorate='_DT') for year in (2011, 2016, 2022)},
        'roiOf': 'people aged 15 and over who have finished education',
    },
    'economic-activity': {
        'theme': 'work', 'of': 'usual residents aged 16 to 74',
        'ni': {
            2001: {'ks': ('ks09a', aged(A74, EmployeeFullTime='Employee - full-time', EmployeePartTime='Employee - part-time', SelfEmployed='Self-employed', Unemployed='Economically active: Unemployed', WorkingStudent='active: Full-time student',
                                        Retired='Retired', Student='inactive: Student', LookingAfterHome='Looking after home/family', LongTermSick='Permanently sick/disabled', OtherInactive='inactive: Other'))},
            2011: {'ks': ('ks601ni', aged(A74, EmployeeFullTime='Employee: Full-time', EmployeePartTime='Employee: Part-time', SelfEmployed='Self-employed', Unemployed='Economically active: Unemployed', WorkingStudent='active: Full-time student',
                                          Retired='Retired', Student='Student (including full-time students)', LookingAfterHome='Looking after home or family', LongTermSick='Long-term sick or disabled', OtherInactive='inactive: Other'))},
            2021: {'of': 'usual residents aged 16 and over',
                   # Main Statistics count full-time students who work apart, so only for the areas the shorter grouping lacks.
                   'main': ('ward', 'settlement'), 'ms': ('h02', ACTIVITY_21),
                   'nra': ('CT0077', {'Employee': '+: Employee$', 'SelfEmployed': '+: Self-employed', 'Unemployed': '+: Unemployed$', **{k: f'^Economically inactive: {v}' for k, v in INACTIVE_21.items()}}),
                   'ftb': ('PEOPLE', 'ECONOMIC_ACTIVITY_AGG9', 'Employee SelfEmployed Unemployed Retired Student LookingAfterHome LongTermSick OtherInactive')},
        },
        'roi': {**{year: saps('T8_1', '_TT', None, AtWork='_WT', FirstJob='_LFFJT', LostJob='_ULGUPJT', Student='_ST', LookingAfterHome='_LAHFT', Retired='_RT', LongTermSick='_UTWSDT', OtherInactive='_OTHT') for year in (2011, 2016)},
                2022: saps('T8_1', '_TT', None, AtWork='_WT', FirstJob='_LFFJT', ShortTermUnemployed='_STUT', LongTermUnemployed='_LTUT', Student='_ST', LookingAfterHome='_LAHFT', Retired='_RT', LongTermSick='_UTWSDT', OtherInactive='_OTHT')},
        'roiOf': 'people aged 15 and over',
    },
    'industry': {
        'theme': 'work', 'of': 'usual residents aged 16 and over in employment',
        'ni': {
            2001: {'of': 'usual residents aged 16 to 74 in employment',
                   'ks': ('ks11a', aged(A74, Farming='Agriculture, hunting, forestry and fishing', Manufacturing='Manufacturing', Energy='Electricity, gas and water supply', MiningConstruction='Mining & quarrying and construction',
                                        Retail='Wholesale and retail trade, repair of motor vehicles', Hospitality='Hotels and catering', TransportCommunication='Transport, storage and communication', Finance='Financial intermediation',
                                        PropertyBusiness='Real estate, renting and business activities', PublicAdministration='Public administration and defence', Education='Education', Health='Health and social work', OtherIndustry=': Other'))},
            2011: {'of': 'usual residents aged 16 to 74 in employment', 'ks': ('ks605ni', aged(A74, **INDUSTRY_11))},
            2021: {'ms': ('h06', {k: f"{'+' if k == 'OtherIndustry' else ''}^Usual residents: {v}" for k, v in INDUSTRY.items()}), 'ftb': ('PEOPLE', 'INDUSTRY_1_DIGIT_AGG19', ' '.join(INDUSTRY))},
        },
        'roi': {2011: ('T14_1', {k: [f'T14_1_{c}M', f'T14_1_{c}F'] for k, c in dict(Farming='AFF', Construction='BC', Manufacturing='MI', CommerceTrade='CT', TransportCommunication='TC', PublicAdministration='PA', ProfessionalServices='PS', OtherIndustry='OTH').items()},
                       ['T14_1_TM', 'T14_1_TF'], None),
                **{year: saps('T14_1', '_TT', None, Farming='_AFFT', Construction='_BCT', Manufacturing='_MIT', CommerceTrade='_CTT', TransportCommunication='_TCT', PublicAdministration='_PAT', ProfessionalServices='_PST', OtherIndustry='_OTHT') for year in (2016, 2022)}},
        'roiOf': 'people at work',
    },
    'socio-economic-class': {
        'theme': 'work', 'of': 'usual residents aged 16 to 74',
        'ni': {
            2001: {'ks': ('ks14a', aged(A74, LargeEmployers='Large employers and higher managerial occupations', HigherProfessional='Higher professional occupations', LowerProfessional='Lower managerial and professional occupations',
                                        Intermediate='Intermediate occupations', SmallEmployers='Small employers and own account workers', LowerSupervisory='Lower supervisory and technical occupations', SemiRoutine='Semi-routine occupations',
                                        Routine=': Routine occupations', NeverWorked='Never worked', LongTermUnemployed='Long-term unemployed', FullTimeStudents='Full-time students'))},
            2011: {'ks': ('ks611ni', aged(A74, LargeEmployers='Large employers and higher managerial and administrative occupations', HigherProfessional='Higher professional occupations',
                                          LowerProfessional='Lower managerial, administrative and professional occupations', Intermediate='Intermediate occupations', SmallEmployers='Small employers and own account workers',
                                          LowerSupervisory='Lower supervisory and technical occupations', SemiRoutine='Semi-routine occupations', Routine='7. Routine occupations', NeverWorked='Never worked',
                                          LongTermUnemployed='Long-term unemployed', FullTimeStudents='Full-time students'))},
            2021: {'of': 'usual residents aged 16 and over',
                   'ftb': ('PEOPLE', 'NSSEC_FLAT_AGG10', 'HigherManagerial LowerProfessional Intermediate SmallEmployers LowerSupervisory SemiRoutine Routine NeverWorkedOrUnemployed FullTimeStudents')},
        },
    },
    'social-class': {
        'theme': 'work', 'of': 'people',
        'roi': {year: saps('T9_1', '_TT', None, ProfessionalWorkers='_PWT', ManagerialTechnical='_MTT', NonManual='_NMT', SkilledManual='_ST', SemiSkilled='_SST', Unskilled='_UST', AllOthers='_OTHGEUT') for year in (2011, 2016, 2022)},
    },
    'travel-to-work': {
        'theme': 'travel', 'of': 'usual residents in employment',
        'ni': {
            2001: {'of': 'usual residents aged 16 to 74 in employment', 'ks': ('ks15', {k: f"{v}{A74}" for k, v in {**TRAVEL, 'Home': 'work mainly at or from home'}.items()})},
            2011: {'of': 'usual residents aged 16 to 74 in employment and working (not students)', 'ks': ('ks701ni', {k: f"{'All usual residents' if k == 'Home' else 'Method of travel to work'}: {v}.*{WORK}" for k, v in TRAVEL.items()})},
            2021: {'of': 'usual residents aged 16 and over in employment (not full-time students)', 'ms': ('i01', {k: f'^{v}' for k, v in TRAVEL.items()})},
        },
        'roi': {year: saps('T11_1', '_TW', '_NSW', Walk='_FW', Bicycle='_BIW', Bus='_BUW', TrainOrTram='_TDLW', Motorcycle='_MW', CarDriver='_CDW', CarPassenger='_CPW', Van='_VW', OtherTravel='_OTHW', Home='_WMFHW') for year in (2016, 2022)},
        'roiOf': 'people at work',
    },
    'journey-time': {
        'theme': 'travel', 'of': 'people aged 5 and over who travel to work, school or college',
        'roi': {year: saps('T11_3', '_T', '_NS', Under15Minutes='_D1', Minutes15To30='_D2', Minutes30To45='_D3', Minutes45To60='_D4', Minutes60To90='_D5', Over90Minutes='_D6') for year in (2011, 2016, 2022)},
    },
    'tenure': {
        'theme': 'housing', 'of': 'households',
        'ni': {
            2001: {'ks': ('ks18', ends(OwnedOutright='Owns outright', OwnedMortgage='Owns with a mortgage or loan', SharedOwnership='Shared ownership', HousingExecutive='Northern Ireland Housing Executive',
                                       HousingAssociation='Housing Association, Housing Co-operative or Charitable Trust', PrivateLandlordOrAgency='Private landlord or letting agency', OtherRented='Rented from: Other'))},
            2011: {'ks': ('ks402ni', ends(OwnedOutright='Owns outright', OwnedMortgage='Owns with a mortgage or loan', SharedOwnership='Shared ownership', HousingExecutive='Northern Ireland Housing Executive',
                                          HousingAssociation='Housing association or charitable trust', PrivateLandlordOrAgency='Private landlord or letting agency', OtherRented='Rented from: Other', RentFree='Lives rent free'))},
            2021: {'ms': ('e15', TENURE_21), 'nra': ('CT0081', TENURE_21),
                   'ftb': ('HOUSEHOLD', 'HH_TENURE', 'OwnedOutright OwnedMortgage SharedOwnership HousingExecutive HousingAssociation PrivateLandlord LettingAgency Employer RelativeOrFriend OtherPrivateRented RentFree'),
                   'dz': ('HOUSEHOLD', 'HH_TENURE_AGG7', 'OwnedOutright OwnedMortgageOrShared HousingExecutive HousingAssociation PrivateLandlordOrAgency OtherPrivateRented RentFree')},
        },
        'roi': {2011: saps('T6_3', '_TH', '_NSH', OwnedOutright='_OCNMH', OwnedMortgage='_OOMH', PrivateLandlord='_RPLH', LocalAuthority='_RLAH', VoluntaryBody='_RVBH', RentFree='_OFRH'),
                **{year: saps('T6_3', '_TH', '_NSH', OwnedOutright='_OOH', OwnedMortgage='_OMLH', PrivateLandlord='_RPLH', LocalAuthority='_RLAH', VoluntaryBody='_RVCHBH', RentFree='_OFRH') for year in (2016, 2022)}},
        'roiOf': 'permanent private households',
    },
    'home-type': {
        'theme': 'housing', 'of': 'households',
        'ni': {
            2001: {'ks': ('uv056', ends(Detached=': Detached', SemiDetached='Semi-detached', Terraced='Terraced (including end terrace)', PurposeBuiltFlat='In a purpose built block of flats or tenement',
                                        ConvertedFlat='Part of a converted or shared house (includes bed-sits)', CommercialFlat='In a commercial building', Caravan='Caravan or other mobile or temporary structure', SharedDwelling='In a shared dwelling'))},
            2011: {'ks': ('qs402ni', ends(Detached=': Detached', SemiDetached='Semi-detached', Terraced='Terraced (including end-terrace)', PurposeBuiltFlat='Purpose-built block of flats or tenement',
                                          ConvertedFlat='Part of a converted or shared house (including bed-sits)', CommercialFlat='In a commercial building', Caravan='Caravan or other mobile or temporary structure', SharedDwelling='Shared dwelling'))},
            2021: {'ms': ('e06', HOME_21), 'ftb': ('HOUSEHOLD', 'ACCOMMODATION_TYPE', 'Detached SemiDetached Terraced PurposeBuiltFlat ConvertedFlat CommercialFlat Caravan')},
        },
        'roi': {**{year: saps('T6_1', '_TH', '_NS_H', House='_HB_H', Flat='_FA_H', BedSit='_BS_H', Caravan='_CM_H') for year in (2011, 2016)}, 2022: saps('T6_1', '_TH', None, House='_HB_H', Flat='_FA_H', BedSit='_BS_H', Caravan='_CM_H')},
        'roiOf': 'private households',
    },
    'household-size': {
        'theme': 'households', 'of': 'households',
        'ni': {
            2011: {'ks': ('ks403ni', {'People1': '^1 person in household$', **{f'People{n}': f'^{n} people in household$' for n in range(2, 8)}, 'People8Plus': '^8 or more people in household$'})},
            2021: {'every': True, 'ms': ('e02', {'People1': '^Households: 1 person$', **{f'People{n}': f'^Households: {n} people$' for n in range(2, 6)}, 'People6Plus': '^Households: 6 or more people$'}),
                   'nra': ('CT0079', {'People1': '^Households: 1 person$', **{f'People{n}': f'^Households: {n} people$' for n in range(2, 6)}, 'People6Plus': '^Households: 6 or more people$'})},
        },
        'roi': {**{year: saps('T5_2', '_TH', None, **{f'People{n}': f'_{n}PH' for n in range(1, 8)}, People8Plus='_GE8H' if year == 2011 else '_GE8PH') for year in (2011, 2016, 2022)}},
        'roiOf': 'private households',
    },
    'household-composition': {
        'theme': 'households', 'of': 'households',
        'ni': {
            2001: {'ks': ('ks20', ends(OnePersonPensioner='One person: Pensioner', OnePersonOther='One person: Other', AllPensioner='One family and no others: All pensioner', MarriedNoChildren='Married couple households: No children',
                                       MarriedDependentChildren='Married couple households: With dependent children', MarriedAdultChildren='Married couple households: All children non-dependent',
                                       CohabitingNoChildren='Cohabiting couple households: No children', CohabitingDependentChildren='Cohabiting couple households: With dependent children',
                                       CohabitingAdultChildren='Cohabiting couple households: All children non-dependent', LoneParentDependentChildren='Lone parent households: With dependent children',
                                       LoneParentAdultChildren='Lone parent households: All children non-dependent', OtherDependentChildren='Other households: With dependent children', OtherStudents='Other households: All student',
                                       OtherAllPensioner='Other households: All pensioner', OtherHousehold='Other households: Other'))},
            2011: {'ks': ('ks105ni', ends(OnePersonAged65='One person household: Aged 65+ years', OnePersonOther='One person household: Other', AllAged65='One family and no other people: All aged 65+ years',
                                          MarriedNoChildren='Married or in a registered same-sex civil partnership couple: No children', MarriedDependentChildren='civil partnership couple: Dependent children',
                                          MarriedAdultChildren='civil partnership couple: All children non-dependent', CohabitingNoChildren='Cohabiting couple: No children', CohabitingDependentChildren='Cohabiting couple: Dependent children',
                                          CohabitingAdultChildren='Cohabiting couple: All children non-dependent', LoneParentDependentChildren='Lone parent: Dependent children', LoneParentAdultChildren='Lone parent: All children non-dependent',
                                          OtherDependentChildren='Other household types: With dependent children', OtherStudents='All full-time students', OtherAllAged65='Other household types: All aged 65+ years', OtherHousehold='Other household types: Other'))},
            2021: {'ms': ('a26', COMPOSITION_21),
                   'nra': ('CT0084', {'OnePerson': '^One person', 'CoupleFamily': 'Couple family household$', 'LoneParentFamily': 'Lone parent family$', 'OtherFamilyOrAged66': 'Other family composition', 'OtherHousehold': '^Other household'}),
                   'ftb': ('HOUSEHOLD', 'HH_FAMILY_COMPOSITION_AGG14', 'OnePersonAged66 OnePersonOther AllAged66 MarriedNoChildren MarriedDependentChildren MarriedAdultChildren CohabitingNoChildren CohabitingDependentChildren '
                                                                       'CohabitingAdultChildren LoneParentDependentChildren LoneParentAdultChildren OtherFamily OtherDependentChildren OtherHousehold'),
                   'dz': ('HOUSEHOLD', 'HH_FAMILY_COMPOSITION_AGG5', 'OnePerson CoupleFamily LoneParentFamily OtherFamilyOrAged66 OtherHousehold')},
        },
        'roi': {2011: saps('T5_1', 'T_H', None, OnePerson='OP_H', MarriedCouple='HW_H', CohabitingCouple='CC_H', MarriedWithChildren='HWC_H', CohabitingWithChildren='CCC_H', FatherWithChildren='FC_H', MotherWithChildren='MC_H', CoupleAndOthers='CO_H',
                               CoupleChildrenAndOthers='CCO_H', FatherChildrenAndOthers='FCO_H', MotherChildrenAndOthers='MCO_H', TwoOrMoreFamilies='GETFU_H', NonFamilyRelations='NHR_H', NonRelated='GENP_H'),
                **{year: saps('T5_1', 'T_H', None, OnePerson='OP_H', MarriedCouple='MC_H', CohabitingCouple='CC_H', MarriedWithChildren='MCC_H', CohabitingWithChildren='CCC_H', FatherWithChildren='OPFC_H', MotherWithChildren='OPMC_H',
                                   CoupleAndOthers='CO_H', CoupleChildrenAndOthers='CCO_H', FatherChildrenAndOthers='OPFCO_H', MotherChildrenAndOthers='OPMCO_H', TwoOrMoreFamilies='GETFU_H', NonFamilyRelations='NHR_H', NonRelated='GENP_H')
                   for year in (2016, 2022)}},
        'roiOf': 'private households',
    },
    'heating': {
        'theme': 'housing', 'of': 'households',
        'ni': {
            2011: {'ks': ('ks404ni', ends(NoCentralHeating='No central heating', Gas='Gas central heating', Electric='Electric (including storage heaters) central heating', Oil='Oil central heating',
                                          SolidFuel='Solid fuel (for example wood, coal) central heating', OtherHeating='Other central heating', TwoOrMoreTypes='Two or more types of central heating'))},
            2021: {'ms': ('e11', HEATING_21), 'nra': ('CT0082', {**{k: f"^One type of central heating: {v.split(')', 1)[1]}" for k, v in HEATING_21.items() if k not in ('TwoOrMoreTypes', 'NoCentralHeating', 'OtherHeating')},
                                      'OtherHeating': '^One type of central heating: Other$', 'TwoOrMoreTypes': '+^Two or more types(?!.*No central)', 'NoCentralHeating': 'No central heating$'}),
                   'ftb': ('HOUSEHOLD', 'HH_CENTRAL_HEATING_AGG10', 'Oil MainsGas Electric BottledGas SolidFuel Renewable Wood OtherHeating TwoOrMoreTypes NoCentralHeating')},
        },
        'roi': {year: saps('T6_5', '_T', '_NS', Oil='_OCH', NaturalGas='_NGCH', Electricity='_ECH', Coal='_CCH', Peat='_PCH', LiquidGas='_LPGCH', WoodOrPellets='_WCH', OtherHeating='_OTH', NoCentralHeating='_NCH') for year in (2011, 2016, 2022)},
        'roiOf': 'permanent private households',
    },
    'cars': {
        'theme': 'travel', 'of': 'households',
        'ni': {
            2001: {'ks': ('ks17', {'NoCar': '^No cars or vans$', 'OneCar': '^One car or van$', 'TwoCars': '^Two cars or vans$', 'ThreeCars': '^Three cars or vans$', 'FourCarsPlus': '^Four or more cars or vans$'})},
            2011: {'ks': ('ks405ni', {'NoCar': '^No cars or vans in household$', 'OneCar': '^1 car or van in household$', 'TwoCars': '^2 cars or vans in household$', 'ThreeCars': '^3 cars or vans in household$', 'FourCarsPlus': '^4 or more cars or vans in household$'})},
            2021: {'ms': ('e10', {'NoCar': '^No cars or vans available$', 'OneCar': '^1 car', 'TwoCars': '^2 cars', 'ThreeCars': '^3 cars', 'FourCars': '^4 cars', 'FiveCarsPlus': '^5 or more cars'}),
                   'ftb': ('HOUSEHOLD', 'HH_CAR_VAN_TC5', 'NoCar OneCar TwoCars ThreeCars FourCars FiveCarsPlus', 0)},
        },
        'roi': {2011: saps('T15_1', None, None, NoCar='_NC', OneCar='_1C', TwoCars='_2C', ThreeCars='_3C', FourCarsPlus='_GE4C'),
                **{year: saps('T15_1', '_TC', '_NSC', NoCar='_NC', OneCar='_1C', TwoCars='_2C', ThreeCars='_3C', FourCarsPlus='_GE4C') for year in (2016, 2022)}},
        'roiOf': 'permanent private households',
    },
    'marital-status': {
        'theme': 'population', 'of': 'usual residents aged 16 and over',
        'ni': {
            2001: {'ks': ('ks04', aged(A16, Single='Single (never married)', Married=': Married' if False else 'Married', Remarried='marriedAGAIN', Separated='Separated (but still legally married)', Divorced='Divorced', Widowed='Widowed'))},
            2011: {'ks': ('ks103ni', {**aged(A16, Married='Married', CivilPartnership='In a registered same-sex civil partnership'), 'Single': '^Single', 'Separated': '^Separated', 'Divorced': '^Divorced', 'Widowed': '^Widowed'})},
            2021: {'ms': ('a30', {'Single': '^Single', 'Married': '^Married$', 'CivilPartnership': '^In a civil partnership$', 'Separated': '^Separated', 'Divorced': '^Divorced', 'Widowed': '^Widowed'}),
                   'nra': ('CT0069', {'Single': '^Single', 'Married': '^Married$', 'CivilPartnership': '^In a civil partnership$', 'Separated': '^Separated', 'Divorced': '^Divorced', 'Widowed': '^Widowed'}),
                   'ftb': ('PEOPLE', 'MAR_CP_STATUS_AGG6', 'Single MarriedOrPartnership Separated Divorced Widowed')},
        },
        'roi': {year: saps('T1_2', 'T', None, Single='SGLT', Married='MART', Separated='SEPT', Divorced='DIVT', Widowed='WIDT') for year in (2011, 2016, 2022)},
        'roiOf': 'people present on census night, of all ages',
    },
    'age-group': {
        'theme': 'age', 'of': 'usual residents',
        'ni': {2021: {'ms': ('a02', {f"Age{a.replace('-', 'To')}": f'^{a} years$' for a in AGES} | {'Age90Plus': r'^90\+ years$'}), 'ftb': ('PEOPLE', 'AGE_BAND_5YR', ' '.join(AGE_IDS))}},
        'roi': {year: saps('T1_1', 'AGETT', None, **{f'Age{n}To{n + 4}': [f'AGE{y}T' for y in range(n, n + 5)] for n in range(0, 20, 5)}, **{f'Age{n}To{n + 4}': f'AGE{n}_{n + 4}T' for n in range(20, 85, 5)}, Age85Plus='AGEGE_85T')
                for year in (2011, 2016, 2022)},
        'roiOf': 'people present on census night',
    },
    'deprivation-dimensions': {
        'theme': 'deprivation', 'of': 'households',
        'ni': {2021: {'ftb': ('HOUSEHOLD', 'HH_DEPRIVATION', 'Deprived0 Deprived1 Deprived2 Deprived3 Deprived4'),
                      'nra': ('CT0089', {'Deprived0': 'not deprived in any dimension$', 'Deprived1': 'deprived in 1 dimension$', 'Deprived2': 'deprived in 2 dimensions$', 'Deprived3': 'deprived in 3 dimensions$', 'Deprived4': 'deprived in 4 dimensions$'})}},
    },
    'persons-per-room': {
        'theme': 'housing', 'of': 'households',
        'ni': {2021: {'ftb': ('HOUSEHOLD', 'HH_PERSONS_PER_ROOM', 'RoomHalf RoomOne RoomOneAndHalf RoomOver'),
                      'nra': ('CT0086', {'RoomHalf': r'^Up to (and including )?0\.5', 'RoomOne': r'^Over 0\.5', 'RoomOneAndHalf': r'^Over 1\.0', 'RoomOver': r'^Over 1\.5'})}},
    },
    'occupancy-rating': {
        'theme': 'housing', 'of': 'households',
        'ni': {2021: {'ftb': ('HOUSEHOLD', 'OCCUPANCY_RATING_ROOMS_AGG5', 'TwoToSpare OneToSpare JustEnough OneTooFew TwoTooFew'),
                      'nra': ('CT0087', {'TwoToSpare': r': \+2 or more$', 'OneToSpare': r': \+1$', 'JustEnough': ': 0$', 'OneTooFew': ': -1$', 'TwoTooFew': ': -2 or less$'})}},
    },
    'year-built': {
        'theme': 'housing', 'of': 'permanent private households',
        'roi': {
            2011: saps('T6_2', '_TH', '_NSH', Before1919='_PRE19H', Built1919To1945='_19_45H', Built1946To1960='_46_60H', Built1961To1970='_61_70H', Built1971To1980='_71_80H', Built1981To1990='_81_90H', Built1991To2000='_91_00H',
                       Built2001To2005='_01_05H', Built2006OrLater='_06LH'),
            2016: saps('T6_2', '_TH', '_NSH', Before1919='_PRE19H', Built1919To1945='_19_45H', Built1946To1960='_46_60H', Built1961To1970='_61_70H', Built1971To1980='_71_80H', Built1981To1990='_81_90H', Built1991To2000='_91_00H',
                       Built2001To2010='_01_10H', Built2011OrLater='_11LH'),
            2022: saps('T6_2', '_TH', '_NSH', Before1919='_PRE19H', Built1919To1945='_19_45H', Built1946To1960='_46_60H', Built1961To1970='_61_70H', Built1971To1980='_71_80H', Built1981To1990='_81_90H', Built1991To2000='_91_00H',
                       Built2001To2010='_01_10H', Built2011To2015='_11_15H', Built2016OrLater='_16LH'),
        },
    },
    'occupancy-status': {
        'theme': 'housing', 'of': 'permanent dwellings',
        'roi': {2011: saps('T6_8', '_T', None, Occupied='_O', Unoccupied='_U'), **{year: saps('T6_8', '_T', None, Occupied='_O', TemporarilyAbsent='_TA', HolidayHome='_UHH', Vacant='_OVD') for year in (2016, 2022)}},
    },
    'internet': {
        'theme': 'households', 'of': 'permanent private households',
        'roi': {**{year: saps('T15_3', '_T', '_NS', Broadband='_B', OtherInternet='_OTH', NoInternet='_N') for year in (2011, 2016)}, 2022: saps('T15_2', '_T', '_NS', Broadband='_BB', OtherInternet='_OIC', NoInternet='_NO')},
    },
    'irish-frequency': {
        'theme': 'language', 'of': 'Irish speakers aged 3 and over',
        'roi': {year: saps('T3_2', 'ALLT', 'NST', EducationOnly='DIT', EducationAndDaily='DIDOT', EducationAndWeekly='DIWOT', EducationAndLess='DILOOT', EducationNeverOutside='DINOT', DailyOutside='DOEST', WeeklyOutside='WOEST', LessOften='LOOEST', NeverSpeaks='NOEST')
                for year in (2016, 2022)},
    },
}
SETS['marital-status']['ni'][2001]['ks'][1]['Married'] = r'^Married: Aged 16\+ years$'
SETS['marital-status']['ni'][2011]['ks'][1]['Married'] = r'^Married: Aged 16\+ years$'
SETS['marital-status']['ni'][2001]['ks'][1]['Remarried'] = r'^Re.married: Aged 16\+ years$'  # "Re0married" on the Output Area sheet
