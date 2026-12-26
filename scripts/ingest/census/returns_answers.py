"""Every exact answer of the 1901 and 1911 census returns by county, beside its class: the tables of /pages/census-answers.

Reads the ten public files of the Internet Archive item civgraph-census-ireland-1901-1911-exact-answers-full (counts by townland and
street; nothing withheld: owner, 26 Dec 2026, "We can show both ... Upload the full files") and writes
  data/census/derived/census-answers-<date>/<county>-<subject>.csv   Answer, Class (its number in the index), 1901, 1911 (people)
  data/census/derived/census-answers-<date>/index.json               the counties, and each subject's classes [census class, group today]
The folder is gitignored and staged for the data origin; a file there is never overwritten, so corrected tables take a new date.
Checked as it runs: the people of each subject and census add up to the item's own files.
"""
import argparse
import csv
import gzip
import io
import json
from collections import Counter, defaultdict
from pathlib import Path

SUBJECTS = ('religion', 'reading-and-writing', 'irish-language', 'birthplace', 'occupation')
YEARS = (1901, 1911)
# Counties the 1911 report calls by another name than today's.
RENAMED = {"King's Co.": ('offaly', "Offaly (King's County)"), "Queen's Co.": ('laois', "Laois (Queen's County)")}


def county_of(printed):
    """A county's key and its name: 'Cork (county borough)' is cork-city, Cork city."""
    if printed in RENAMED:
        return RENAMED[printed]
    city = printed.endswith(' (county borough)')
    name = printed.removesuffix(' (county borough)')
    return (f'{name.lower()}-city', f'{name} city') if city else (name.lower(), name)


def read(path):
    with gzip.open(path) as raw:
        yield from csv.DictReader(io.TextIOWrapper(raw, encoding='utf8', newline=''))


def tables(folder, subject):
    """{county: {(answer, class): [people 1901, people 1911]}}, the subject's classes by people, and its people by census."""
    counties, classes, people = defaultdict(lambda: defaultdict(lambda: [0, 0])), Counter(), Counter()
    for at, year in enumerate(YEARS):
        for row in read(folder / f'{subject}-{year}.csv.gz'):
            n, kind = int(row['people']), (row['census_class'], row['modern_group'])
            counties[row['county']][(row['exact_answer'], kind)][at] += n
            classes[kind] += n
            people[year] += n
    return counties, [kind for kind, _ in sorted(classes.items(), key=lambda item: (-item[1], item[0]))], people


def main():
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument('--from', dest='source', required=True, type=Path, help="the item's data folder")
    args.add_argument('--out', required=True, type=Path)
    given = args.parse_args()
    given.out.mkdir(parents=True, exist_ok=True)
    names, subjects = {}, {}
    for subject in SUBJECTS:
        counties, classes, people = tables(given.source, subject)
        number, written = {kind: at for at, kind in enumerate(classes)}, Counter()
        for printed, answers in counties.items():
            key, names_as = county_of(printed)
            names[key] = names_as
            with open(given.out / f'{key}-{subject}.csv', 'w', encoding='utf8', newline='') as out:
                table = csv.writer(out, lineterminator='\n')
                table.writerow(['Answer', 'Class', *YEARS])
                for (answer, kind), counts in sorted(answers.items(), key=lambda item: (-sum(item[1]), item[0])):
                    table.writerow([answer, number[kind], *(n or '' for n in counts)])
                    for year, n in zip(YEARS, counts):
                        written[year] += n
        assert written == people, f'{subject}: {written} people written, {people} read'
        subjects[subject] = {'classes': classes, 'people': [people[year] for year in YEARS]}
        print(subject, len(counties), 'counties', dict(people), len(classes), 'classes')
    # A county whose city is counted apart says so.
    names = {key: f'{name} (outside the city)' if f'{key}-city' in names else name for key, name in names.items()}
    index = {'counties': dict(sorted(names.items(), key=lambda item: item[1])), 'subjects': subjects}
    (given.out / 'index.json').write_text(json.dumps(index, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf8')


if __name__ == '__main__':
    main()
