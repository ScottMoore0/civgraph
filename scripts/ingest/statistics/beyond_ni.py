"""Northern Ireland: the statistics built from the cleaned NISRA data portal tables."""
from beyond_build import add, combine, financial, joined, period, rate, rounded, topic, year
from beyond_lib import portal_pick

LGD, DEA, SDZ, DZ = 'Local Government District', 'District Electoral Area', 'Super Data Zones', 'Data Zones'
LABEL, CODE = 'Geography Label', 'Geography Code'
PEOPLE = {'lgd': ('MYE01T04', LGD), 'dea': ('MYE01T010', DEA), 'sdz': ('MYE01T012', SDZ)}
VIOLENCE = ('Violence with injury (including homicide & death/serious injury by unlawful driving)', 'Violence without injury', 'Stalking and harassment')
CAUTION = 'The Department advises caution in comparing areas and years: each figure has a margin of error.'
# Portal tables updated since the held copies of 16 Jul 2026 whose new edition a map uses: the date the copy was
# taken (R2 data/nisra-portal/revisions/<date>/), the date the portal gives for the update, and the periods read
# from it. LPSHPI01: Land & Property Services revised the first quarter of 2026; 2016 and 2021 are unchanged
# (data/catalogues/nisra-portal-2026-12-09.csv), so those maps keep the held copy and only the 2026 map changes.
REVISED = {'LPSHPI01': ('2026-12-09', '2 Dec 2026', ('2026Q1',))}
EARLIER = 'https://data.civgraph.net/data/nisra-portal/cleaned/'


def northern_ireland(b, portal, revised=None):
    def pick(table, area, column, when, **where):
        folder = revised if revised and when in REVISED.get(table, ('', '', ()))[2] else portal
        return joined(area, portal_pick(table, folder, area=column, period=when, **where))

    def people(area, y, band='All'):
        table, column = PEOPLE[area]
        return pick(table, area, column, y, **{'Broad_age_band_(4_cat)': band, 'Sex': 'All persons'})

    population(b, pick, people)
    births_and_deaths(b, pick, people)
    benefits(b, pick, people)
    house_prices(b, pick, bool(revised))
    crime(b, pick, people)
    health(b, pick)
    schools(b, pick)


def population(b, pick, people):
    nisra = {'jurisdiction': 'ni', 'provider': 'NISRA'}
    title = 'NISRA, Mid-year population estimates, table'

    t = topic('estimated-population', 'Estimated population', 'population', 'count', 'Population', 'People at 30 June')
    for y in ('2004', '2014', '2024'):
        b.entry(t, 'lgd', year(y, f'mid-{y}'), people('lgd', y), table='MYE01T04', source=f'{title} MYE01T04', **nisra)
    for area in ('dea', 'sdz'):
        b.entry(t, area, year('2024', 'mid-2024'), people(area, '2024'), table=PEOPLE[area][0], source=f'{title} {PEOPLE[area][0]}', **nisra)
    b.entry(t, 'dz', year('2024', 'mid-2024'), pick('MYE01T011', 'dz', DZ, '2024'), table='MYE01T011', source=f'{title} MYE01T011', **nisra)

    t = topic('estimated-population-change', 'Change in estimated population', 'population', 'change', 'Change_pct', 'Change in estimated population (%)')
    for area in ('lgd', 'dea', 'sdz'):
        old, new = people(area, '2021'), people(area, '2024')
        b.entry(t, area, period(2021, 2024, 'mid-2021 to mid-2024', '2021-24'), combine(lambda n, o: round(100 * (n - o) / o, 1), new, old),
                extra={'Population2021': old, 'Population2024': new}, table=PEOPLE[area][0], source=f'{title} {PEOPLE[area][0]}',
                note='Both years are estimates based on the 2021 Census.', **nisra)

    t = topic('estimated-aged-65-plus', 'Estimated population aged 65 and over', 'population', 'percent', 'Aged65plus_pct', 'People aged 65 and over (%)')
    for area in ('lgd', 'dea', 'sdz'):
        older, everyone = people(area, '2024', 'Age 65+'), people(area, '2024')
        b.entry(t, area, year('2024', 'mid-2024'), combine(rate(100), older, everyone), count=('Aged65plus', older),
                base=('Population', everyone, 'estimated population, mid-2024'), table=PEOPLE[area][0], source=f'{title} {PEOPLE[area][0]}', **nisra)


def births_and_deaths(b, pick, people):
    t = topic('births-registered-rate', 'Births registered per 1,000 people', 'births-deaths', 'rate', 'BirthRate', 'Births registered per 1,000 people')
    for y in ('2014', '2024'):
        births, everyone = pick('BRTHSLGD', 'lgd', LGD, y), people('lgd', y)
        b.entry(t, 'lgd', year(y), combine(rate(1000), births, everyone), count=('Births', births),
                base=('Population', everyone, f'estimated population, mid-{y}'), table='BRTHSLGD', jurisdiction='ni', provider='NISRA',
                source='NISRA, Births registered, table BRTHSLGD; population MYE01T04', note="By year of registration and the mother's usual residence.")

    doh = {'jurisdiction': 'ni', 'provider': 'Department of Health (NI)', 'sums': False}
    t = topic('death-rate-standardised', 'Deaths per 100,000 people, standardised for age and sex', 'births-deaths', 'rate', 'DeathRate', 'Deaths per 100,000 people')
    for when, first, last in (('2015-17', 2015, 2017), ('2022-24', 2022, 2024)):
        b.entry(t, 'dea', period(first, last, f'{first}–{last}', when), rounded(pick('SDRAAACMDEA', 'dea', LABEL, when, Sex='All Persons'), 0),
                table='SDRAAACMDEA', source='Department of Health (NI), Standardised death rate, all causes, NISRA data portal table SDRAAACMDEA',
                note=f'Standardised to the 2013 European Standard Population. {CAUTION}', **doh)
    for sex in ('Females', 'Males'):
        t = topic(f'life-expectancy-{sex.lower()}', f'Life expectancy at birth: {sex.lower()}', 'births-deaths', 'years', f'LifeExpectancy{sex}', 'Years')
        for when, first, last in (('2012-14', 2012, 2014), ('2022-24', 2022, 2024)):
            b.entry(t, 'dea', period(first, last, f'{first}–{last}', when), rounded(pick('LEDEA', 'dea', LABEL, when, Sex=sex)),
                    table='LEDEA', source='Department of Health (NI), Life expectancy at birth, NISRA data portal table LEDEA', note=CAUTION, **doh)


def benefits(b, pick, people):
    t = topic('claimant-count', 'Claimant count', 'benefits', 'percent', 'ClaimantCount_pct', 'Claimants as % of people aged 16 to 64')
    for y in ('2018', '2025'):
        share, claimants = (pick('CCAALGD', 'lgd', LABEL, y, Statistic=s) for s in ('Percentage Claimant Count Annual Averages', 'Claimant Count Annual Averages'))
        b.entry(t, 'lgd', year(y, f'{y} average'), share, count=('Claimants', claimants), table='CCAALGD', jurisdiction='ni', provider='NISRA',
                source='NISRA, Claimant count annual averages, table CCAALGD',
                note="Jobseeker's Allowance and out-of-work Universal Credit claimants. An experimental measure, not seasonally adjusted.")

    working = {area: combine(add, people(area, '2024', 'Age 16-39'), people(area, '2024', 'Age 40-64')) for area in ('dea', 'sdz')}
    older = {area: people(area, '2024', 'Age 65+') for area in ('dea', 'sdz')}
    adults = {area: combine(add, working[area], older[area]) for area in ('dea', 'sdz')}
    # Attendance Allowance stops at the DEA: the Department's rounding to 10 is too coarse for a Super Data Zone.
    for slug, benefit, areas, base, base_column, ages, column in (
            ('universal-credit', 'Universal Credit', ('dea', 'sdz'), working, 'Aged16to64', 'aged 16 to 64', 'UniversalCredit'),
            ('personal-independence-payment', 'Personal Independence Payment', ('dea', 'sdz'), adults, 'Aged16plus', 'aged 16 and over', 'PIP'),
            ('attendance-allowance', 'Attendance Allowance', ('dea',), older, 'Aged65plus', 'aged 65 and over', 'AttendanceAllowance')):
        t = topic(slug, f'{benefit} claimants per 1,000 people {ages}', 'benefits', 'rate', f'{column}_rate', f'Claimants per 1,000 people {ages}')
        for area in areas:
            table, name = {'dea': ('BSDEA', LABEL), 'sdz': ('BSSDZ', SDZ)}[area]
            claims = pick(table, area, name, '2025', Statistic=benefit)
            b.entry(t, area, year('2025', 'February 2025'), combine(rate(1000, 0), claims, base[area]), count=(column, claims),
                    base=(base_column, base[area], f'estimated people {ages}, mid-2024'), table=table, jurisdiction='ni', provider='Department for Communities',
                    source=f'Department for Communities, Benefit statistics, NISRA data portal table {table}; population {PEOPLE[area][0]}',
                    note='Claimants in February 2025, rounded to the nearest 10 by the Department; people at mid-2024.')


def house_prices(b, pick, revised=False):
    lps = {'jurisdiction': 'ni', 'provider': 'Land & Property Services', 'sums': False}
    t = topic('house-price-standardised', 'Standardised house price', 'house-prices', 'pounds', 'StandardisedPrice', 'Standardised price (£)')
    copied, updated, _ = REVISED['LPSHPI01']
    for y in ('2016', '2021', '2026'):
        price, index = (pick('LPSHPI01', 'lgd', LABEL, f'{y}Q1', Statistic=s) for s in ('Standardised Price', 'House Price Index (Q1 2023=100)'))
        new = revised and y == '2026'
        b.entry(t, 'lgd', year(y, f'first quarter of {y}'), rounded(price, 0), extra={'HousePriceIndex': index}, table='LPSHPI01',
                source='Land & Property Services, Northern Ireland House Price Index, NISRA data portal table LPSHPI01'
                + (f', as updated on {updated}' if new else ''),
                note='The index price of a standard property, not an average of sales. Not adjusted for inflation.',
                edition=copied if new else None,
                earlier={'label': 'Earlier edition: NISRA data portal table LPSHPI01 as copied on 16 Jul 2026', 'url': f'{EARLIER}LPSHPI01.csv.gz',
                         'note': f'Its first-quarter 2026 figures were revised in the update of {updated}.'} if new else None, **lps)
    t = topic('median-sale-price', 'Median house sale price', 'house-prices', 'pounds', 'MedianPrice', 'Median sale price (£)')
    for area, table, name in (('lgd', 'NIDHPSATLGD', LABEL), ('ward', 'NIDHPSATWARD', CODE)):
        price, sales = (pick(table, area, name, '2024', Accommodation_type='All', Statistic=s) for s in ('Median sale price', 'Verified sales'))
        b.entry(t, area, year('2024'), price, extra={'VerifiedSales': sales}, table=table,
                source=f'Land & Property Services, Annual descriptive house price statistics, NISRA data portal table {table}',
                note='Land & Property Services says median prices should not be used to measure change over time: the mix of homes sold differs.',
                missing='Fewer than 30 sales: no price published.', **lps)


def crime(b, pick, people):
    reported = 'Crimes recorded by the police, where they happened; not all crime is reported. Town centres have few residents, so their rates are high.'
    base = {('lgd', '2015/16'): '2015', ('lgd', '2025/26'): '2024', ('dea', '2021/22'): '2021', ('dea', '2025/26'): '2024'}

    def rates(t, area, when, counts, column, table, source, note):
        y = base[area, when]
        everyone = people(area, y)
        b.entry(t, area, financial(when), combine(rate(1000), counts, everyone), count=(column, counts), base=('Population', everyone, f'estimated population, mid-{y}'),
                table=table, source=f'PSNI, {source}, NISRA data portal table {table}; population {PEOPLE[area][0]}', note=f'{note} People at mid-{y}.',
                jurisdiction='ni', provider='Police Service of Northern Ireland')

    tables = {'dea': ('PRCDEA', DEA), 'lgd': ('PRCLGD', LGD)}

    def recorded(area, when, kind):
        table, name = tables[area]
        return pick(table, area, name, when, Crime_classification=kind)

    title = 'Police recorded crime'
    t = topic('recorded-crime', 'Recorded crimes per 1,000 people', 'crime', 'rate', 'AllCrime_rate', 'Crimes per 1,000 people')
    for area, when in base:
        rates(t, area, when, recorded(area, when, 'All crimes recorded by the police'), 'AllCrime', tables[area][0], title, f'{reported} Recording rules have changed over the years.')
    t = topic('violence-recorded', 'Recorded violence and harassment per 1,000 people', 'crime', 'rate', 'Violence_rate', 'Crimes per 1,000 people')
    rates(t, 'dea', '2025/26', combine(add, *(recorded('dea', '2025/26', kind) for kind in VIOLENCE)), 'Violence', 'PRCDEA', title,
          f'Violence with and without injury, stalking and harassment. {reported}')
    t = topic('criminal-damage', 'Recorded criminal damage per 1,000 people', 'crime', 'rate', 'CriminalDamage_rate', 'Crimes per 1,000 people')
    for when in ('2021/22', '2025/26'):
        rates(t, 'dea', when, recorded('dea', when, 'Criminal damage'), 'CriminalDamage', 'PRCDEA', title, reported)
    t = topic('anti-social-behaviour', 'Anti-social behaviour incidents per 1,000 people', 'crime', 'rate', 'AntiSocial_rate', 'Incidents per 1,000 people')
    for when in ('2021/22', '2025/26'):
        rates(t, 'dea', when, pick('ASBDEA', 'dea', DEA, when), 'AntiSocialIncidents', 'ASBDEA', 'Anti-social behaviour incidents', 'Incidents recorded by the police, not crimes.')
    t = topic('domestic-abuse-crimes', 'Recorded domestic abuse crimes per 1,000 people', 'crime', 'rate', 'DomesticAbuse_rate', 'Crimes per 1,000 people')
    rates(t, 'dea', '2025/26', pick('DOMDEA', 'dea', DEA, '2025/26', Statistic='All domestic abuse crimes'), 'DomesticAbuseCrimes', 'DOMDEA',
          'Domestic abuse incidents and crimes', 'Crimes recorded by the police; not all domestic abuse is reported.')


def health(b, pick):
    doh = {'jurisdiction': 'ni', 'provider': 'Department of Health (NI)', 'sums': False}
    portal = 'NISRA data portal table'
    t = topic('mood-anxiety-prescribing', 'People prescribed mood and anxiety medication per 1,000', 'health', 'rate', 'MoodAnxiety_rate', 'People prescribed, per 1,000')
    for y in ('2014', '2024'):
        figures = pick('SPRTYPEDEA', 'dea', LABEL, y, Sex='All Persons', Statistic='Persons prescribed mood and anxiety medication per 1,000 population')
        b.entry(t, 'dea', year(y), rounded(figures, 0), table='SPRTYPEDEA', source=f'Department of Health (NI), Standardised prescription rate, {portal} SPRTYPEDEA',
                note='Standardised for age and sex. Medicines dispensed in primary care only.', **doh)
    t = topic('emergency-department-attendance', 'Emergency department attendances per 1,000 people', 'health', 'rate', 'EDAttendance_rate', 'Attendances per 1,000 people')
    b.entry(t, 'dea', financial('2023/24'), combine(lambda v: round(v / 100), pick('EDATTENDDEA', 'dea', LABEL, '2023/24', Sex='All Persons')), table='EDATTENDDEA',
            source=f'Department of Health (NI), Standardised attendance rate, emergency, {portal} EDATTENDDEA', note=f'Standardised for age and sex; published per 100,000. {CAUTION}', **doh)
    t = topic('alcohol-admissions', 'Alcohol-related hospital admissions per 100,000 people', 'health', 'rate', 'AlcoholAdmission_rate', 'Admissions per 100,000 people')
    figures = pick('SARCAUSEDEA', 'dea', LABEL, '2022/23-2024/25', Sex='All Persons', Statistic='Alcohol-related admissions per 100,000 population')
    b.entry(t, 'dea', period(2022, 2025, '2022/23 to 2024/25', '2022-25'), rounded(figures, 0), table='SARCAUSEDEA',
            source=f'Department of Health (NI), Standardised admission rate by cause, {portal} SARCAUSEDEA',
            note='Standardised for age and sex. Figures for 2023/24 and 2024/25 partly come from the new encompass system: official statistics in development.', **doh)
    t = topic('smoking-in-pregnancy', 'Births to mothers who smoked in pregnancy', 'health', 'percent', 'SmokedInPregnancy_pct', 'Births to mothers who reported smoking (%)')
    for y, more in (('2017', ''), ('2023', ' South Eastern Trust data to 9 November 2023 only.')):
        b.entry(t, 'dea', year(y), pick('SMOKEPREGDEA', 'dea', LABEL, y), table='SMOKEPREGDEA', source=f'Department of Health (NI), Smoking during pregnancy, {portal} SMOKEPREGDEA',
                note=f'Reported by mothers at the first booking appointment, so it may be under-reported.{more}', **doh)


def schools(b, pick):
    # The Department of Education is not in the providers registry: the portal that publishes its tables is.
    nisra = {'jurisdiction': 'ni', 'provider': 'NISRA'}
    portal = 'NISRA data portal'
    t = topic('five-gcses-english-maths', 'School leavers with five GCSEs A*–C including English and maths', 'schools', 'percent', 'FiveGCSEs_pct', 'School leavers (%)')
    good = 'At least 5 GCSEs at grades A*-C (incl. equivalent qualifications) including GCSE English and maths'
    share, leavers, total = (pick('DESLSADEA', 'dea', DEA, '2024/25', Attainment=a, Statistic=s, Full_school_meal_entitlement='All persons') for a, s in (
        (good, 'Percentage of school leavers'), (good, 'Number of school leavers'), ('Total leavers', 'Number of school leavers')))
    b.entry(t, 'dea', financial('2024/25'), share, count=('FiveGCSEs', leavers), base=('SchoolLeavers', total, 'school leavers'), table='DESLSADEA',
            source=f'Department of Education (NI), School leavers survey, {portal} table DESLSADEA',
            note='Or equivalent qualifications. Year 12 to 14 leavers from mainstream grant-aided schools.', **nisra)
    t = topic('free-school-meals', 'Pupils entitled to free school meals', 'schools', 'percent', 'FreeSchoolMeals_pct', 'Pupils entitled (%)')
    entitled, pupils = (combine(add, *(pick(table, 'dea', LABEL, '2024/25', Statistic=s) for table in ('DESCPDEA', 'DESCPPDEA'))) for s in ('Free school meal entitled pupils', 'All'))
    b.entry(t, 'dea', financial('2024/25'), combine(rate(100), entitled, pupils), count=('FreeSchoolMeals', entitled), base=('Pupils', pupils, 'primary and post-primary pupils'),
            table='DESCPDEA, DESCPPDEA', source=f'Department of Education (NI), School census, {portal} tables DESCPDEA and DESCPPDEA',
            note='By where the pupil lives. Primary (with nursery and reception) and post-primary schools; not special schools.', **nisra)
    t = topic('post-primary-absence', 'Post-primary school absence', 'schools', 'percent', 'PostPrimaryAbsence_pct', 'Half days missed (%)')
    for when in ('2018/19', '2024/25'):
        b.entry(t, 'dea', financial(when), pick('DEATTDEA', 'dea', LABEL, when, School_type='Post-primary Y8-12', Statistic='Percentage total absence'), table='DEATTDEA',
                sums=False, source=f'Department of Education (NI), Pupil attendance, {portal} table DEATTDEA', note='Years 8 to 12, by where the pupil lives.', **nisra)
