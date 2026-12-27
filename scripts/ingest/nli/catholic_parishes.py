"""The National Library of Ireland's Catholic parishes as one FlatGeobuf (WGS84), from its open data set
"Catholic Parish Registers Geodata" (data.gov.ie; CC BY 4.0): parishes_ecc.geojson, 1,066 areas.

1,056 areas are parishes. The other ten have no name in the file: they are towns and cities whose parishes the Library
gives as points only (city_parishes.geojson, 73 of them). Such an area takes its name from the points inside it, and
parishes_within lists them all. No line is moved: a ring of two points, which encloses nothing, is dropped, and an outline
that touches itself is regrouped along the same lines. Each mending is printed; overlaps and gaps are left as they are.

    python catholic_parishes.py --parishes parishes_ecc.geojson --cities city_parishes.geojson --out OUT.fgb
"""
import argparse
import json
import os

import geopandas
import shapely
from shapely.geometry import MultiPolygon, Point, Polygon


def regrouped(shape):
    """A shape whose outline touches or crosses itself, regrouped along the same lines, and the fault."""
    fault, area = shapely.is_valid_reason(shape), shape.area
    whole = shapely.make_valid(shape, method='structure', keep_collapsed=False)
    assert abs(whole.area - area) < 1e-6 * area, fault
    return whole if whole.geom_type == 'MultiPolygon' else MultiPolygon([whole]), f'{fault}: regrouped along the same lines'


def ring_faults_mended(feature):
    """The feature's shape, valid, and what was mended."""
    parts, said = [], []
    for polygon in feature['geometry']['coordinates']:
        rings = [ring for ring in polygon if len({tuple(c) for c in ring}) >= 3]
        if len(rings) < len(polygon):
            said.append(f'{len(polygon) - len(rings)} ring of two points dropped')
        parts.append(Polygon(rings[0], rings[1:]))
    shape = MultiPolygon(parts)
    if not shape.is_valid:
        shape, fault = regrouped(shape)
        said.append(fault)
    return shape, said


def name_of_several(canonical):
    """'Belfast city' for an area whose parishes are all of that city; otherwise the parishes, three of them at most."""
    cities = {}
    for name in canonical:
        city, _, parish = name.partition(': ')
        cities.setdefault(city if parish else '', []).append(parish or name)
    alone = sorted(cities.pop('', []))
    if any(len(own) == 1 for own in cities.values()):
        alone, cities = sorted(alone + [own[0] for own in cities.values()]), {}
    names = [*cities, *alone]
    if len(names) > 3:
        return f"{', '.join(names[:3])} and {len(names) - 3} more"
    return ' and '.join([', '.join(names[:-1]), names[-1]] if len(names) > 1 else names)


def main():
    args = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    for name in ('parishes', 'cities', 'out'):
        args.add_argument(f'--{name}', required=True)
    args = args.parse_args()
    with open(args.parishes, encoding='utf8') as file:
        features = json.load(file)['features']
    with open(args.cities, encoding='utf8') as file:
        points = [(f['properties']['canonical'], Point(f['geometry']['coordinates'])) for f in json.load(file)['features']]
    rows, placed = [], 0
    for index, feature in enumerate(features):
        given = feature['properties']
        shape, said = ring_faults_mended(feature)
        within = [] if given['parish'] else sorted(canonical for canonical, point in points if shape.contains(point))
        placed += len(within)
        row = {'area_id': given['parishid'] if given['parish'] else f'area-{index}', 'name': given['parish'] or name_of_several(within),
               'diocese': given['diocese'], 'county': given['county'].replace('_', ', '), 'parishes_within': '; '.join(within) or None, 'geometry': shape}
        rows.append(row)
        for fault in said:
            print(f"  mended: {row['name']} ({row['diocese']}): {fault}")
    assert placed == len(points), 'a city parish lies in no unnamed area'
    assert len({row['area_id'] for row in rows}) == len(rows)
    table = geopandas.GeoDataFrame(rows, crs='EPSG:3857').to_crs('EPSG:4326')
    for index in table.index[~table.is_valid]:  # points a hair apart can meet when the projection changes
        table.loc[index, 'geometry'], fault = regrouped(table.geometry[index])
        print(f"  mended after the change to WGS84: {table.name[index]} ({table.diocese[index]}): {fault}")
    assert table.is_valid.all()
    if os.path.exists(args.out):
        os.remove(args.out)
    table.to_file(args.out, driver='FlatGeobuf', layer=os.path.splitext(os.path.basename(args.out))[0], SPATIAL_INDEX='YES')
    print(f'{args.out}: {len(table)} areas, {int(table.parishes_within.isna().sum())} of them one parish, {table.diocese.nunique()} dioceses')
    for row in rows:
        if row['parishes_within']:
            print(f"  several: {row['name']} ({row['diocese']}): {row['parishes_within'].count(';') + 1} parishes")


if __name__ == '__main__':
    main()
