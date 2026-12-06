"""The Dail 'Election Results and Transfer of Votes' volumes read by the count-sheet import.

Each volume was published by the Stationery Office for Dail Eireann and scanned by the
Oireachtas Library (opac.oireachtas.ie, Official Publications). The library catalogue now
answers 'online public catalogue unavailable'; the copies read were fetched on 14 June 2026 and
are kept outside the repository with their checksums (MANIFEST.tsv beside them).

layout A: landscape pages, one column for each transfer and one for each result (1973-89).
layout B: portrait pages printed turned, transfer above result in one cell (1992, 1997).
"""

import os

BASE_URL = 'https://opac.oireachtas.ie/Data/Library3/Official%20Publications/pdf/'
# The folder holding the volumes (kept outside the repository): --pdf-dir, else DAIL_SHEETS_PDF_DIR.
DEFAULT_PDF_DIR = os.environ.get('DAIL_SHEETS_PDF_DIR', '')
DEFAULT_CACHE = 'tmp/oireachtas-dail-ocr'

VOLUMES = {
    '20th': {'file': '20thDail_February1973_ByeElections19th_1969_1973.pdf', 'layout': 'A', 'general': '1973-02-28', 'byes': ('1969-06-19', '1973-02-27')},
    '21st': {'file': '21stDail_June1977_ByeElections20th_1973_1977.pdf', 'layout': 'A', 'general': '1977-06-16', 'byes': ('1973-03-01', '1977-06-15')},
    '22nd': {'file': '22ndDail_June1981_ByeElections21st_1977_1981.pdf', 'layout': 'A', 'general': '1981-06-11', 'byes': ('1977-06-17', '1981-06-10')},
    '23rd': {'file': '23rdDail_Feb1982_NoByeElections.pdf', 'layout': 'A', 'general': '1982-02-18', 'byes': None},
    '24th': {'file': '24thDail_Nov1982_ByeElections23rd.pdf', 'layout': 'A', 'general': '1982-11-24', 'byes': ('1982-02-19', '1982-11-23')},
    '25th': {'file': '25thDail_February1987_ByeElections24th_1982_1987.pdf', 'layout': 'A', 'general': '1987-02-17', 'byes': ('1982-11-25', '1987-02-16')},
    '26th': {'file': '26thDail_June1989.pdf', 'layout': 'A', 'general': '1989-06-15', 'byes': None},
    '27th': {'file': '27thDail_November1992.pdf', 'layout': 'B', 'general': '1992-11-25', 'byes': None},
    '28th': {'file': '28thDail_June1997.pdf', 'layout': 'B', 'general': '1997-06-06', 'byes': ('1992-11-26', '1997-06-05')},
}

# The volumes before 1973, read by eye: the bye-election sheets (import_dail_byelection_sheets.py) and
# the electorates (data/elections/corrections/dail-electorates-1948-89.json). Kept apart because the
# count-sheet import runs over every entry of VOLUMES.
EARLIER_VOLUMES = {
    '15th': {'file': '15thDail_May1954_ByeElections14thDail_1951_1954.pdf', 'general': '1954-05-18', 'byes': ('1951-05-31', '1954-05-17')},
    '16th': {'file': '16thDail_March1957_ByeElections15thDail_1954_1957.pdf', 'general': '1957-03-05', 'byes': ('1954-05-19', '1957-03-04')},
    '17th': {'file': '17thDail_October1961_ByeElections16th.pdf', 'general': '1961-10-04', 'byes': ('1957-03-06', '1961-10-03')},
    '18th': {'file': '18thDail_April1965_ByeElections17th_1961_1965.pdf', 'general': '1965-04-07', 'byes': ('1961-10-05', '1965-04-06')},
    '19th': {'file': '19thDail_June1969_ByeElections18th_1965_1969.pdf', 'general': '1969-06-18', 'byes': ('1965-04-08', '1969-06-17')},
}


def volume_url(vol: str) -> str:
    return BASE_URL + (VOLUMES.get(vol) or EARLIER_VOLUMES[vol])['file']


def bibliography_id(vol: str) -> str:
    """The volume's id in walker-volumes.json (the provenance bibliography)."""
    return 'oireachtas-dail-results-' + VOLUMES[vol]['general']
