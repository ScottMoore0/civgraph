"""The five Education and Library Boards of 1 October 1973, from the 26 districts of 1973.

Schedule 1 of the Education and Libraries (Northern Ireland) Order 1972 (S.I. 1972 No. 1263 (N.I. 12))
lists the districts of each board. The districts are joined as they are: no line is drawn. A gap
of less than 1,000 square metres where two joined districts do not quite meet is closed.

  python scripts/maps/education_library_boards_1973.py --districts LGD_1972_2026-12-24.fgb --out FILE.fgb
"""
import argparse
from pathlib import Path

import geopandas as gpd
import shapely

GAP_M2 = 1000
IRISH_GRID = 29902
BOARDS = {
    'Belfast': ['Belfast'],
    'North Eastern': ['Antrim', 'Ballymena', 'Ballymoney', 'Carrickfergus', 'Coleraine', 'Larne', 'Magherafelt', 'Moyle', 'Newtownabbey'],
    'South Eastern': ['Ards', 'Castlereagh', 'Down', 'Lisburn', 'North Down'],
    'Southern': ['Armagh', 'Banbridge', 'Cookstown', 'Craigavon', 'Dungannon', 'Newry and Mourne'],
    'Western': ['Fermanagh', 'Limavady', 'Londonderry', 'Omagh', 'Strabane'],
}


def joined(shapes, crs):
    """the shapes as one, its slivers closed; the closed area in square metres"""
    whole = shapely.union_all(shapely.make_valid(shapes)) if len(shapes) > 1 else shapes[0]
    parts, closed = [], 0.0
    for part in shapely.get_parts(whole):
        if part.geom_type != 'Polygon':
            continue
        holes = [shapely.Polygon(h) for h in part.interiors]
        areas = gpd.GeoSeries(holes, crs=crs).to_crs(IRISH_GRID).area if holes else []
        closed += sum(a for a in areas if a < GAP_M2)
        parts.append(shapely.Polygon(part.exterior, [h.exterior for h, a in zip(holes, areas) if a >= GAP_M2]))
    return shapely.MultiPolygon(parts), closed


def main():
    a = argparse.ArgumentParser()
    a.add_argument('--districts', type=Path, required=True)
    a.add_argument('--out', type=Path, required=True)
    args = a.parse_args()
    districts = gpd.read_file(args.districts)
    board = {name.upper(): b for b, names in BOARDS.items() for name in names}
    districts['board'] = districts.NAME.map(board)
    if len(districts) != 26 or districts.board.isna().any() or set(board) != set(districts.NAME):
        raise SystemExit('the districts are not the 26 of the Schedule')
    rows = []
    for b, names in BOARDS.items():
        shape, closed = joined(districts[districts.board == b].geometry.values, districts.crs)
        rows.append({'NAME': f'{b} Education and Library Board', 'DISTRICTS': ', '.join(names), 'geometry': shape})
        print(f'{b}: {len(names)} districts, {closed:.0f} square metres of gaps closed')
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.unlink(missing_ok=True)
    gpd.GeoDataFrame(rows, crs=districts.crs).to_file(args.out, driver='FlatGeobuf', layer='ELB1973', engine='pyogrio')


if __name__ == '__main__':
    main()
