"""The Republic: the statistics built from the held CSO PxStat cubes."""
import json
import re
from pathlib import Path

from beyond_build import Figures, combine, joined, period, rate, rounded, topic, year
from beyond_lib import PxCube

GARDA = json.loads((Path(__file__).resolve().parent / 'garda-division-population.json').read_text(encoding='utf8'))
CSO = {'jurisdiction': 'roi', 'provider': 'CSO'}
FRONTIER = 'A CSO Frontier Series (experimental) output.'
# The CSO's 2022 LEAs follow its Small Areas. 139 keep the code of the 2019 electoral area and hold the same Small
# Areas; the other 27 are redrawn (Lucan takes in 15,245 people of Palmerstown-Fonthill), so they stay blank here.
REDRAWN = 27
REDRAWN_NOTE = "The CSO's 2022 area is not the same as this electoral area."
MONTHS = ('January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December')


def republic(b, folder, update=None):
    cubes = {}

    def cube(matrix):
        if matrix not in cubes:
            cubes[matrix] = PxCube(matrix, folder, update)
            b.cube_editions[matrix] = cubes[matrix].edition
        return cubes[matrix]

    def pick(matrix, area, labels, redrawn=0):
        raw, dim = cube(matrix).pick(labels)
        return joined(area, raw, {code: cube(matrix).label(dim, code).strip() for code in raw}, redrawn)

    population(b, pick)
    births_and_deaths(b, pick)
    benefits(b, pick, county_working_age(cube('SAP2022T1T1ACTY')))
    house_prices(b, pick)
    crime(b, cube('CJQ06'))
    schools(b, pick)


def population(b, pick):
    t = topic('estimated-population-april', 'Estimated population in April', 'population', 'count', 'Population', 'People in April')
    for y in ('2015', '2025'):
        thousands = pick('PEA04', 'nuts3', {'Year': y, 'Age Group': 'All ages', 'Sex': 'Both sexes', 'Region': None})
        b.entry(t, 'nuts3', year(y), combine(lambda v: round(v * 1000), thousands), table='PEA04', note='Published to the nearest hundred.',
                source='CSO, Population and migration estimates, table PEA04', missing='The CSO table covers the Republic only.', **CSO)


def births_and_deaths(b, pick):
    def lea(matrix, statistic, y):
        return pick(matrix, 'lea', {'Statistic': statistic, 'Year': y, 'Local Electoral Area': None})

    for slug, label, column, statistic, count_column, counted in (
            ('births-occurring-rate', 'Births per 1,000 people', 'BirthRate', 'Birth Rate per 1,000 of population', 'Births', 'Births Occurring'),
            ('natural-increase-rate', 'Births less deaths per 1,000 people', 'NaturalIncrease_rate', 'Natural Increase Rate per 1,000 of population',
             'NaturalIncrease', 'Natural Increase (Births less Deaths)')):
        t = topic(slug, label, 'births-deaths', 'rate', column, label)
        for y in ('2021', '2022'):
            b.entry(t, 'lea', year(y), lea('VSA109', statistic, y), count=(count_column, lea('VSA109', counted, y)), table='VSA109',
                    source='CSO, Births and deaths at Local Electoral Area, table VSA109', note=f'By year of occurrence. {FRONTIER}', **CSO)
    t = topic('death-rate-standardised-lea', 'Deaths per 100,000 people, standardised for age', 'births-deaths', 'rate', 'DeathRate', 'Deaths per 100,000 people')
    for y in ('2021', '2022'):
        b.entry(t, 'lea', year(y), lea('VSA106', 'Standardised death rates per 100,000 of population', y), count=('Deaths', lea('VSA106', 'Deaths Occurring (Count)', y)),
                table='VSA106', source='CSO, Deaths and causes of death at Local Electoral Area, table VSA106',
                note=f'One year of deaths, so small areas vary by chance. {FRONTIER}', **CSO)

    t = topic('under-75-death-rate', 'Deaths under 75 per 100,000 people, standardised for age', 'health', 'rate', 'Under75Death_rate', 'Deaths under 75 per 100,000 people')
    for y in ('2015', '2023'):
        figures, low, high = (rounded(pick('MORT02', 'county', {'Statistic': s, 'Year': y, 'Sex': 'Both sexes', 'County': None, 'Age Group': '0 - 74 years', 'Cause of Death': 'All causes of death'}))
                              for s in ('Age-standardised mortality rate', 'Lower C.I for ASMR', 'Upper C.I for ASMR'))
        b.entry(t, 'county', year(y), figures, extra={'LowerLimit': low, 'UpperLimit': high}, table='MORT02', sums=False,
                source='Department of Health, Age-standardised mortality rate, hosted by the CSO, table MORT02',
                note="The lower and upper limits are the Department's confidence interval.", **CSO)


def county_working_age(cube):
    """People aged 15 to 64 in each county at Census 2022: city and county councils added."""
    area, age, sex = (cube.dimension(d) for d in ('Administrative Counties 2019', 'Age', 'Sex'))
    both = cube.code(sex, 'Both Sexes')
    within = {'Dublin City': 'Dublin', 'Dún Laoghaire Rathdown': 'Dublin', 'Fingal': 'Dublin', 'South Dublin': 'Dublin', 'Cork City': 'Cork', 'Galway City': 'Galway'}
    raw = {}
    for code in cube.codes(area):
        name = re.sub(r'\s*(City & County|County)? Council$', '', cube.label(area, code)).strip()
        name = within.get(name, name)
        raw[name] = raw.get(name, 0) + sum(cube.value({area: code, age: f'AGE{a}-{a + 4}', sex: both}) for a in range(15, 65, 5))
    return joined('county', raw)


def benefits(b, pick, working_age):
    label = 'People on the Live Register per 1,000 aged 15 to 64'
    t = topic('live-register', label, 'benefits', 'rate', 'LiveRegister_rate', label)
    for y in ('2022', '2025'):
        months = [pick('LRM15', 'county', {'Month': f'{y} {m}', 'Age Group': 'All ages', 'Sex': 'Both sexes', 'County': None}) for m in MONTHS]
        people = combine(lambda *counts: round(sum(counts) / 12), *months)
        b.entry(t, 'county', year(y, f'{y} average'), combine(rate(1000), people, working_age), count=('LiveRegister', people),
                base=('Aged15to64', working_age, 'people aged 15 to 64, Census 2022'), table='LRM15', source='CSO, Live Register, table LRM15; population Census 2022, SAP2022T1T1ACTY',
                note='Not a measure of unemployment: it includes part-time, seasonal and casual workers. Some claims have no county, so counties add to less than the State.', **CSO)
    t = topic('working-age-welfare-households', 'Households with working-age social welfare as most of their income', 'benefits', 'percent', 'WorkingAgeWelfare_pct', 'Households (%)')
    for area, matrix, dimension in (('lea', 'GPIIA10', 'CSO Local Electoral Areas'), ('la', 'GPIIA11', 'Administrative County')):
        figures = pick(matrix, area, {'Statistic': 'Working age social welfare was majority of household income (Proportion of households)', 'Year': '2022', dimension: None}, REDRAWN if area == 'lea' else 0)
        b.entry(t, area, year('2022'), figures, table=matrix, sums=False, missing=REDRAWN_NOTE, source=f'CSO, Geographical profiles of income in Ireland 2022, table {matrix}',
                note='Over half of gross income from social welfare or student grants, not counting child benefit and the State pension.', **CSO)


def house_prices(b, pick):
    t = topic('median-price-paid', 'Median price paid for a home', 'house-prices', 'euro', 'MedianPrice', 'Median price (€)')
    note = 'Market purchases by households, new and existing homes, by the year stamp duty was filed. The mix of homes sold differs between years and areas; not adjusted for inflation.'
    for y in ('2015', '2025'):
        price, sales = (pick('HPA02', 'county', {'Statistic': s, 'Year': y, 'County': None, 'Dwelling Status': 'All Dwelling Statuses', 'Stamp Duty Event': 'Filings',
                                                 'Type of Buyer': 'Household Buyer - All', 'Type of Sale': 'Market'}) for s in ('Median Price', 'Volume of Sales'))
        b.entry(t, 'county', year(y), price, count=('Sales', sales), table='HPA02', source='CSO, Residential dwelling property transactions, table HPA02', note=note, **CSO)
    for y in ('2022', '2024'):
        price, sales = (pick('CRP15', 'lea', {'Statistic': s, 'Year': y, 'CSO Local Electoral Areas 2022': None, 'Stamp Duty Event': 'Filings',
                                              'Type of Buyer': 'All buyer types', 'Transaction Type': 'All Transactions'}, REDRAWN) for s in ('Median Price', 'Volume of Sales'))
        b.entry(t, 'lea', year(y), price, count=('Sales', sales), table='CRP15', source='CSO, Characteristics of residential property purchasers, table CRP15',
                note=f'{note} {FRONTIER}', missing=REDRAWN_NOTE, **CSO)


def garda_name(label):
    """'D.M.R. Northern Garda Division' -> 'DMR North', as the boundary map has it."""
    name = label.replace(' Garda Division', '').replace('D.M.R.', 'DMR')
    return re.sub(r'^(DMR \w+)ern$', r'\1', name)


def crime(b, cube):
    division, quarter, offence = (cube.dimension(d) for d in ('Garda Division', 'Quarter', 'Type of Offence'))
    for slug, label, code, column in (
            ('burglary', 'Recorded burglary per 1,000 people', '07', 'Burglary'),
            ('theft', 'Recorded theft per 1,000 people', '08', 'Theft'),
            ('assaults-harassment', 'Recorded assaults, harassment and threats to murder per 1,000 people', '03', 'Assaults'),
            ('controlled-drug-offences', 'Recorded controlled drug offences per 1,000 people', '10', 'DrugOffences')):
        t = topic(slug, label, 'crime', 'rate', f'{column}_rate', 'Incidents per 1,000 people')
        for y, field, laytown in (
                ('2022', 'population2022', ''),
                ('2025', 'population2024Areas', 'Laytown moved from Meath to Louth in January 2024: it is counted in Louth, but the map draws it in Meath. ')):
            counts = joined('garda-division', {garda_name(cube.label(division, d)): sum(cube.value({division: d, quarter: f'{y}{q}', offence: code}) for q in range(1, 5))
                                               for d in cube.codes(division)})
            people = Figures({name: row[field] for name, row in GARDA['divisions'].items()})
            people.total = GARDA['state2022']
            b.entry(t, 'garda-division', year(y), combine(rate(1000, 2), counts, people), count=(column, counts), base=('Population', people, 'estimated population, Census 2022'),
                    table='CJQ06', estimate=True, source='CSO, Recorded crime incidents, table CJQ06; population Census 2022, SAP2022T1T1SA',
                    note=f'Division populations are our estimate: Census 2022 Small Areas added up within the 2011 Garda boundaries. {laytown}'
                         'The CSO says the data may be revised; it has removed the "under reservation" label from recorded crime.', **CSO)


def schools(b, pick):
    department = 'Department of Education and Youth'
    size = topic('primary-class-size', 'Average primary class size', 'schools', 'ratio', 'ClassSize', 'Pupils per class')
    irish = topic('primary-through-irish', 'Primary pupils taught through Irish', 'schools', 'percent', 'ThroughIrish_pct', 'Primary pupils (%)')
    catholic = topic('primary-catholic-ethos', 'Primary pupils in schools of Catholic ethos', 'schools', 'percent', 'CatholicEthos_pct', 'Primary pupils (%)')
    for y in ('2017-2018', '2024-2025'):
        when = period(int(y[:4]), int(y[5:]), f'{y[:4]}/{y[7:]}', f'{y[:4]}-{y[7:]}')
        where = {'County': None, 'Academic Year': y}
        pupils, classes = (pick('EDA57', 'la', {**where, 'School Programme': 'All mainstream national school programmes', 'Statistic': s})
                           for s in ('Pupils in National Schools', 'Classes in National Schools'))
        b.entry(size, 'la', when, combine(rate(1), pupils, classes), count=('MainstreamPupils', pupils), base=('MainstreamClasses', classes, 'mainstream classes'), table='EDA57',
                source=f'{department}, National school pupils, hosted by the CSO, table EDA57', note='Mainstream classes, by where the school is.', **CSO)
        taught = pick('ED111', 'la', {**where, 'Type of School': 'All Mainstream Pupils in Irish Medium Schools'})
        b.entry(irish, 'la', when, combine(rate(100), taught, pupils), count=('ThroughIrish', taught), base=('MainstreamPupils', pupils, 'pupils in mainstream classes'), table='ED111, EDA57',
                source=f'{department}, Primary school pupils who are taught through Irish, hosted by the CSO, table ED111; all pupils EDA57',
                note='Pupils in Irish-medium schools, in the Gaeltacht and outside it, by where the school is.', **CSO)
        ethos, every = (pick('ED126', 'la', {**where, 'Ethos': e, 'Statistic': 'Pupils attending Mainstream Primary Schools'}) for e in ('Catholic', 'All Schools'))
        b.entry(catholic, 'la', when, combine(rate(100), ethos, every), count=('CatholicEthosPupils', ethos), base=('PrimaryPupils', every, 'pupils in mainstream primary schools'), table='ED126',
                source=f'{department}, Pupils attending mainstream primary schools, hosted by the CSO, table ED126',
                note='The ethos of the school, not the religion of the pupils; by where the school is.', **CSO)
