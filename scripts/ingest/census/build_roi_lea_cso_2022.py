#!/usr/bin/env python3
"""The CSO's Local Electoral Areas of Census 2022 as a map: a plain dissolve of the official Small
Areas (CSO and Tailte Éireann, National Statistical Boundaries 2022, ungeneralised) by the LEA that
file gives each one (CSO_LEA, a name; the two Athlones are told apart by the file's county). No line
is drawn here; corners are snapped to a millimetre (the gaps left inside areas total 1 m²).

They are not quite the Local Electoral Areas in law (roi-lea-2019): 27 of the 166 differ. The CSO's
LEA populations prove the grouping: the Small Areas of every LEA add up to its figure
(build_roi_saps.lea_guids).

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
    areas = small.assign(LEA_GUID=small.SA_GUID_2022.map(of_small))[['LEA_GUID', 'geometry']].dissolve('LEA_GUID', grid_size=0.001).reset_index()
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
