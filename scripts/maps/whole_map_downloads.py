"""One FlatGeobuf of the whole map for each map of electoral divisions that is drawn from a file per
province (Phelim Birch's comments 3088, 4044 and 4240; Scott Moore, 28 Dec 2026, item 27).

The province files are joined as they are: every area, in the order of the provinces, with every field
of every file; a field a province's file does not have is empty for its areas. A file in another
projection (Ulster 1921, Irish Transverse Mercator) is put into WGS 84, as the rest are. Nothing is
simplified, joined or drawn. Each file is read again after it is written and compared with its parts.

Beside each file: README.txt (the map, its parts and their fields, as a table). The licence note
is made by scripts/build/build-map-licence-notes.mjs from the map's own record.

  python scripts/maps/whole_map_downloads.py --out DIR [--only ID ...] [--find DIR ...]

Uploads nothing.
"""
import argparse
import json
import subprocess
from pathlib import Path
from xml.sax.saxutils import escape

import numpy as np
import pyogrio
import shapely

ROOT = Path(__file__).resolve().parents[2]
BUCKET = 'https://data.civgraph.net/'
ROWS = ['electoral-divisions-electoral-divisions', 'electoral-divisions-district-electoral-divisions--ireland', 'census-census-electoral-divisions']
PROVINCES = ('Connacht', 'Leinster', 'Munster', 'Ulster')
# the field that holds an area's English and Irish name, by the first one a file has
ENGLISH = ('ENGLISH', 'ED_ENGLISH', 'EDNAME', 'ED_NAME', 'name')
IRISH = ('GAEILGE', 'ED_GAEILGE', 'CSO_I_NAME')


def read(path):
    return json.loads((ROOT / path).read_text(encoding='utf8'))


def maps():
    records = {m['id']: m for m in read('data/database/maps.json')['maps']}
    built = read('data/catalogue/catalogue.json')

    def file_of(variant):
        for r in (variant, records.get(variant['id'], {}), records.get(variant.get('cloneOf'), {})):
            if (r.get('files') or {}).get('fgb'):
                return r['files']['fgb']
        raise SystemExit(f"{variant['id']}: no file")

    for series in built['series']:
        if series['id'] not in ROWS:
            continue
        for member in series['members']:
            record, parts = records[member['id']], []
            for v in record.get('variants') or []:
                province = next((p for p in PROVINCES if (v.get('label') or '').startswith(p)), None)
                if province:
                    parts.append((province, file_of(v).replace(BUCKET, '')))
            if [p for p, _ in parts] != list(PROVINCES):
                raise SystemExit(f"{member['id']}: parts are {parts}")
            whole = next((d for d in record.get('downloads') or [] if d.get('whole')), None)
            if not whole:
                raise SystemExit(f"{member['id']}: no entry marked whole in its downloads (data/database/maps.json)")
            yield {'id': member['id'], 'title': record['name'], 'date': record.get('dateEffective') or record.get('date') or '', 'parts': parts, 'key': whole['url'].replace(BUCKET, '')}


def local(key, places, sizes):
    want = sizes.get(BUCKET + key, {}).get('bytes')
    for place in places:
        p = Path(place) / key
        if p.exists() and (want is None or p.stat().st_size == want):
            return p
    raise SystemExit(f'{key}: no local copy of {want} bytes')


def spellings(parts):
    """one spelling for fields that differ only in capitals (COUNTY, county): the first met"""
    first = {}
    for _, p in parts:
        for f in pyogrio.read_info(p)['fields']:
            first.setdefault(f.lower(), str(f))
    return first


def types(parts):
    """the type of each field. A field that is text in one file and a number in another takes the
    number's type only where the text field is empty throughout; otherwise a join would rewrite the
    numbers (89.1 becomes "89.09999999999999"), so it stops."""
    met = {}
    for _, p in parts:
        info = pyogrio.read_info(p)
        for f, t in zip(info['fields'], info['ogr_types']):
            met.setdefault(f.lower(), []).append((t.removeprefix('OFT'), str(f), p))
    chosen = {}
    for f, held in met.items():
        kinds = {t for t, _, _ in held}
        if 'String' in kinds and len(kinds) > 1:
            for t, name, p in held:
                if t == 'String' and pyogrio.read_dataframe(p, columns=[name], read_geometry=False)[name].notna().any():
                    raise SystemExit(f'{p}: {name} is text here and a number in another part')
            kinds.discard('String')
        if len(kinds) > 1 and not kinds <= {'Integer', 'Integer64', 'Real'}:
            raise SystemExit(f'{f}: {sorted(kinds)} cannot be one field')
        chosen[f] = next(k for k in ('Real', 'Integer64', *sorted(kinds)) if k in kinds)
    return chosen


def join(parts, out):
    vrt, first, kind = out.with_suffix('.vrt'), spellings(parts), types(parts)

    def layer(i, p):
        info = pyogrio.read_info(p)
        fields = ''.join(f'<Field name="{escape(first[f.lower()])}" src="{escape(str(f))}" type="{kind[f.lower()]}"/>' for f in info['fields'])
        one = f'<OGRVRTLayer name="p{i}"><SrcDataSource>{escape(str(p))}</SrcDataSource><SrcLayer>{escape(pyogrio.list_layers(p)[0][0])}</SrcLayer>{fields}</OGRVRTLayer>'
        return one if str(info['crs']) == 'EPSG:4326' else f'<OGRVRTWarpedLayer>{one}<TargetSRS>EPSG:4326</TargetSRS></OGRVRTWarpedLayer>'

    layers = ''.join(layer(i, p) for i, (_, p) in enumerate(parts))
    vrt.write_text(f'<OGRVRTDataSource><OGRVRTUnionLayer name="{out.stem}">{layers}<FieldStrategy>Union</FieldStrategy><GeometryType>wkbMultiPolygon</GeometryType><LayerSRS>EPSG:4326</LayerSRS></OGRVRTUnionLayer></OGRVRTDataSource>', encoding='utf8')
    if out.exists():
        out.unlink()
    done = subprocess.run(['ogr2ogr', '-f', 'FlatGeobuf', str(out), str(vrt), '-nln', out.stem], capture_output=True, text=True)
    vrt.unlink()
    if done.returncode or done.stderr.strip():
        raise SystemExit(f'{out.name}: {done.stderr[:800]}')


def plain(v):
    """a value to compare: 5 and 5.0 are one number (a whole number in one file, a decimal in another)"""
    try:
        return repr(float(v)) if not isinstance(v, str) else v
    except (TypeError, ValueError):
        return str(v)


def keyed(meta, geometry, values, fields):
    """each area as its shape's bytes and its values, whatever the order in the file"""
    names = [str(f).lower() for f in meta['fields']]
    rows = []
    for i in range(len(geometry)):
        row = tuple((f, None if v is None or v != v else plain(v)) for f in fields if f in names for v in [values[names.index(f)][i]])
        rows.append((geometry[i], tuple(x for x in row if x[1] is not None)))
    return rows


def check(parts, out):
    meta, _, geometry, values = pyogrio.raw.read(out)
    fields = sorted(str(f).lower() for f in meta['fields'])
    got = sorted(keyed(meta, geometry, values, fields))
    want, moved = [], 0
    for _, p in parts:
        m, _, g, v = pyogrio.raw.read(p)
        if str(m['crs']) != 'EPSG:4326':
            from pyproj import Transformer
            t = Transformer.from_crs(m['crs'], 'EPSG:4326', always_xy=True)
            shapes = shapely.transform(shapely.from_wkb(g), lambda c: np.column_stack(t.transform(c[:, 0], c[:, 1])))
            want += [(None, s, r[1]) for s, r in zip(shapes, keyed(m, g, v, fields))]
            moved += len(g)
        else:
            want += [(r[0], None, r[1]) for r in keyed(m, g, v, fields)]
    if len(got) != len(want):
        raise SystemExit(f'{out.name}: {len(got)} areas, {len(want)} in its parts')
    left = {}
    for g, r in got:
        left[(g, r)] = left.get((g, r), 0) + 1
    for g, _, r in want:
        if g is not None:
            if not left.get((g, r)):
                raise SystemExit(f'{out.name}: an area differs from its part: {r[:3]}')
            left[(g, r)] -= 1
    rest = [k for k, n in left.items() for _ in range(n)]
    by = {}
    for g, r in rest:
        by.setdefault(r, []).append(shapely.from_wkb(g))
    for g, s, r in want:
        if g is None:
            near = [x for x in by.get(r, []) if shapely.hausdorff_distance(x, s) < 1e-7]
            if not near:
                raise SystemExit(f'{out.name}: a moved area differs: {r[:3]}')
            by[r].remove(near[0])
    return len(got), moved, fields


def readme(m, parts, out, count):
    lines = [m['title'], f"Civgraph map: https://civgraph.net/browse/maps/{m['slug']}", '', f"Date: {m['date']}", f'File: {out.name}', 'Format: FlatGeobuf', 'Projection: EPSG:4326', f'Features: {count}', '', 'Province | File | Features | Projection | Name (English) | Name (Irish)']
    for (province, key), (_, p) in zip(m['parts'], parts):
        i = pyogrio.read_info(p)
        f = list(i['fields'])
        lines.append(' | '.join([province, key.split('/')[-1], str(i['features']), str(i['crs']), next((x for x in ENGLISH if x in f), '-'), next((x for x in IRISH if x in f), '-')]))
    return '\n'.join(lines + ['', f'Licence: {out.name}.LICENCE.txt', ''])


def main():
    a = argparse.ArgumentParser()
    a.add_argument('--out', required=True)
    a.add_argument('--only', nargs='*')
    a.add_argument('--find', nargs='*', default=[])
    args = a.parse_args()
    sizes = read('data/database/download-checksums.json')['downloads']
    places = [ROOT, *args.find]
    records = {m['id']: m for m in read('data/database/maps.json')['maps']}
    total = 0
    for m in maps():
        if args.only and m['id'] not in args.only:
            continue
        m['slug'] = records[m['id']].get('slug') or m['id']
        parts = [(p, local(k, places, sizes)) for p, k in m['parts']]
        out = Path(args.out) / m['key']
        out.parent.mkdir(parents=True, exist_ok=True)
        join(parts, out)
        count, moved, fields = check(parts, out)
        Path(f'{out}.README.txt').write_text(readme(m, parts, out, count), encoding='utf8', newline='\n')
        total += out.stat().st_size
        print(m['id'], out.name, out.stat().st_size, 'bytes;', count, 'areas, the same as in the four files', f'({moved} put into WGS 84);' if moved else ';', len(fields), 'fields', flush=True)
    print('total', total, 'bytes')


if __name__ == '__main__':
    main()
