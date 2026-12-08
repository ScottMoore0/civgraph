"""Population of each Garda division at Census 2022, added up from Small Areas.

The CSO publishes recorded crime by the 28 Garda divisions, but no 2022 population for them. Each
Small Area is put in the division holding a point inside it (shapely's representative point; the
nearest division when the point falls just outside the coast line), and the CSO's Small Area
populations are summed. The same method on the 2011 Small Areas is compared with the 2011
populations the CSO published with the Garda boundaries, and the result is kept in the output.

Laytown sub-district (Meath) has been policed from Drogheda (Louth) since 28 January 2024, and the
CSO counts its crime there from that date (note to CJQ06). population2024Areas moves its people too.

Held inputs (nothing is downloaded):
  ROI_Small_Areas_2022.fgb, ROI_Small_Areas_2011.fgb, ROI_Garda_Divisions.fgb,
  ROI_Garda_Sub_Districts.fgb  (our boundary files)
  CSO PxStat SAP2022T1T1SA  (Census 2022, population by Small Area, age and sex)

  python scripts/ingest/statistics/garda_division_population.py --boundaries DIR --pxstat DIR
"""
import argparse
import json
from pathlib import Path

import geopandas as gpd

from beyond_lib import PxCube

HERE = Path(__file__).resolve().parent
IRISH_TM = 2157


def divisions_of(areas, divisions):
    """The division name of every area, by a point inside it."""
    points = areas.to_crs(IRISH_TM)
    points['geometry'] = points.geometry.representative_point()
    joined = gpd.sjoin(points, divisions[['DIVISION', 'geometry']], how='left', predicate='within')
    joined = joined[~joined.index.duplicated()]
    outside = joined['DIVISION'].isna()
    if outside.any():
        near = gpd.sjoin_nearest(points[outside.values], divisions[['DIVISION', 'geometry']], max_distance=3000)
        near = near[~near.index.duplicated()]
        joined.loc[near.index, 'DIVISION'] = near['DIVISION']
    if joined['DIVISION'].isna().any():
        raise SystemExit(f"{joined['DIVISION'].isna().sum()} Small Areas are in no division")
    return joined['DIVISION'], int(outside.sum())


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--boundaries', required=True, type=Path)
    parser.add_argument('--pxstat', required=True, type=Path)
    args = parser.parse_args()

    divisions = gpd.read_file(args.boundaries / 'ROI_Garda_Divisions.fgb').to_crs(IRISH_TM)
    published = dict(zip(divisions['DIVISION'], divisions['Total2011'].astype(int)))

    old = gpd.read_file(args.boundaries / 'ROI_Small_Areas_2011.fgb', columns=['Total2011'])
    old['division'], _ = divisions_of(old, divisions)
    check = old.groupby('division')['Total2011'].sum().astype(int).to_dict()

    cube = PxCube('SAP2022T1T1SA', args.pxstat)
    area, age, sex = (cube.dimension(label) for label in ('CSO Small Areas 2022', 'Age', 'Sex'))
    everyone = {age: cube.code(age, 'Total'), sex: cube.code(sex, 'Both Sexes')}
    population = {code: cube.value({**everyone, area: code}) for code in cube.codes(area)}
    new = gpd.read_file(args.boundaries / 'ROI_Small_Areas_2022.fgb', columns=['SA_GUID_2022'])
    new['people'] = new['SA_GUID_2022'].map(population)
    missing = int(new['people'].isna().sum())
    new['division'], outside = divisions_of(new, divisions)
    totals = new.groupby('division')['people'].sum().astype(int).to_dict()
    stations = gpd.read_file(args.boundaries / 'ROI_Garda_Sub_Districts.fgb', columns=['SUB_DIST', 'DIVISION']).to_crs(IRISH_TM)
    laytown = stations[stations['SUB_DIST'].str.startswith('Laytown')]
    if list(laytown['DIVISION']) != ['Meath']:
        raise SystemExit(f"Laytown sub-district: {list(laytown['DIVISION'])}")
    inside = new.to_crs(IRISH_TM).geometry.representative_point().within(laytown.geometry.iloc[0])
    moved = int(new.loc[inside, 'people'].sum())
    since2024 = {**totals, 'Meath': totals['Meath'] - moved, 'Louth': totals['Louth'] + moved}
    state = next(v for k, v in population.items() if cube.label(area, k) in ('Ireland', 'State'))

    result = {
        'source': 'CSO Census 2022 SAP2022T1T1SA by Small Area, summed to the Garda divisions of the CSO 2011 boundary file',
        'state2022': int(state),
        'smallAreas': len(new), 'smallAreasWithoutFigure': missing, 'smallAreasPlacedByNearest': outside, 'laytownSubDistrict2022': moved,
        'divisions': {name: {'population2022': totals[name], 'population2024Areas': since2024[name], 'method2011': check[name], 'published2011': published[name]} for name in sorted(totals)},
    }
    (HERE / 'garda-division-population.json').write_text(json.dumps(result, indent=1, ensure_ascii=False) + '\n', encoding='utf8', newline=chr(10))
    worst = max(result['divisions'].items(), key=lambda kv: abs(kv[1]['method2011'] / kv[1]['published2011'] - 1))
    print(f"2022 total {sum(totals.values()):,} of {int(state):,}; worst 2011 difference {worst}")


if __name__ == '__main__':
    main()
