#!/usr/bin/env python3
"""The CSO's Local Electoral Areas of Census 2022 as a map: 166 areas, each made of whole CSO
Electoral Divisions.

They are not quite the Local Electoral Areas in law (roi-lea-2019): 27 of the 166 differ, because the
CSO kept to ED lines there. The Small Area map names each Small Area's LEA, and the CSO's LEA
populations prove it: the Small Areas of every LEA add up to its figure (build_roi_saps.lea_guids).

Run:  python scripts/ingest/census/build_roi_lea_cso_2022.py
Writes: <out>/data/maps/local-government/ROI_LEA_CSO_2022.fgb (R2 serves it: data/maps is not in git)
"""
import argparse
from pathlib import Path

import geopandas as gpd
import pandas as pd

from build_roi_saps import Inputs, add_inputs, lea_guids


def main():
    ap = argparse.ArgumentParser()
    add_inputs(ap)
    args = ap.parse_args()
    inputs = Inputs(args)
    people = inputs.saps('2022', 'sa')
    lea = inputs.saps('2022', 'lea')
    lea['Name'] = lea.index.map(inputs.names('SAP2022T12T1LEA22'))
    small = inputs.layer('local-government/ROI_Small_Areas_2022.fgb')
    of_small = lea_guids(small, people, lea)
    pairs = pd.DataFrame({'ED': small.set_index('SA_GUID_2022').ED_GUID, 'LEA': of_small}).drop_duplicates()
    assert len(pairs) == pairs.ED.nunique() == 3420, 'an Electoral Division lies in two LEAs'
    eds = pd.concat([inputs.layer(f'electoral-divisions/2022_CSO_EDs_{p}.fgb') for p in ('Connacht', 'Leinster', 'Munster', 'Ulster')])
    assert set(eds.ED_GUID) == set(pairs.ED)
    areas = eds.assign(LEA_GUID=eds.ED_GUID.map(pairs.set_index('ED').LEA))[['LEA_GUID', 'geometry']].dissolve('LEA_GUID').reset_index()
    assert len(areas) == 166
    name = areas.LEA_GUID.map(lea.Name).str.rsplit(', ', n=1)
    out = gpd.GeoDataFrame({'LEA_GUID': areas.LEA_GUID, 'LEA': name.str[0], 'COUNCIL': name.str[1],
                            'EDS': areas.LEA_GUID.map(pairs.LEA.value_counts()).astype(int),
                            'AREA_KM2': (areas.area / 1e6).round(2)}, geometry=areas.geometry, crs=areas.crs).to_crs(4326)
    path = Path(args.out) / 'data/maps/local-government/ROI_LEA_CSO_2022.fgb'
    path.parent.mkdir(parents=True, exist_ok=True)
    out.to_file(path, driver='FlatGeobuf', layer='ROI_LEA_CSO_2022')
    print(len(out), 'areas,', round(out.AREA_KM2.sum()), 'km²,', path.stat().st_size, 'bytes')


if __name__ == '__main__':
    main()
