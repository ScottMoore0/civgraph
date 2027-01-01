#!/usr/bin/env python3
"""Load who held office in Ireland, north and south, from reference books, in sets.

--set yearbooks (w64-yearbooks): the Northern Ireland Yearbook 2003, 2004 and 2008 (all but their council pages, which import_ni_yearbooks.py reads), the
Ulster Year Book 1960-62 and 1973 and the Irish Almanac and Yearbook of Facts 1997, 1998 and 1999: ministers, permanent
secretaries and secretaries general, judges, church leaders, the heads of public bodies, party officers, heads of councils,
and the members of the Assembly's committees, the Civic Forum and the Policing Board. The owner's approvals of 23 Dec 2026
(stream w64-yearbooks). Facts only: no text of the books is held.

--set directories (w65-directory-whoswho): Ireland: A Directory 1981 (Institute of Public Administration) and Who's Who, What's
What and Where in Ireland (1973): ministers and parliamentary secretaries, judges of the higher courts, heads of departments,
heads and managers of councils, mayors, party officers and front benches, and (w68-offices, owner, 26 Dec 2026) Catholic and Church
of Ireland bishops and county High Sheriffs. Run it after --set yearbooks, whose offices it uses.

--set limerick (w68-offices): the bailiffs, sheriffs and high sheriffs of the city of Limerick, 1197 to 1921, in Matthew Potter's First
Citizens of the Treaty City (2007). A name in the list joins nobody on the name alone: the same name in the next year is one man, and a
mayor of 1842 or later is joined where his life in the book gives the year he was sheriff. Run it after limerick-mayors.

--set old-mayors (w68-old-mayors): the mayors, sovereigns, bailiffs and sheriffs of Dublin, Cork, Youghal and Belfast before 1842, from
the Calendar of Ancient Records of Dublin, Caulfield's council books of Cork (1876) and Youghal (1878) and Young's Town Book of Belfast
(1892). The same rule of names as limerick; a list that prints all a man's years on one line, or says it is his second time, joins them.

--set county-histories (w68-old-mayors): the mayors, provosts, sovereigns, portreeves, bailiffs and sheriffs of Galway, Drogheda,
Waterford, New Ross, Clonmel and Kilkenny and the High Sheriffs of Clare, Limerick, Sligo, Waterford and Westmeath, from the lists printed
in nine county and town histories. The same rule of names. Run it after old-mayors and council-directories.

--set drogheda-minutes (w75-drogheda): the mayors, sheriffs, aldermen, recorders and town clerks of Drogheda, April 1649 to October 1842, and its High
Sheriffs of 1877 to 1899, from the minutes of its corporation (one of 1858 from Thom's directory), each term with D'Alton's entry of the same year where he has one. A mayor's or sheriff's term D'Alton and the minutes
both have is in this set and not in county-histories, and a person D'Alton names keeps his number (registerKey). The High Sheriff of 1883 is in the directories' file: his
term gets the day and the pages of the minutes there. Run it after county-histories and after the steps that write council-directories.json.

--set belfast-gazette (w68-gazette): the appointments printed in the Belfast Gazette, 1922 to 2026: ministers and parliamentary secretaries,
lord and vice lieutenants, high sheriffs, senators and judges of Northern Ireland. Its rows are in the repository,
data/facts/belfast-gazette-offices.json, read by eye from the page and checked against its text. Its "dated" rows are terms other steps
wrote: the term keeps its id and gets the day the notice prints and the notice as a source, and where the row "corrects" the year of another
book, a second source that agrees with the notice. Its "withdrawn" rows are terms another book gives that the notices show nobody held.
Its "honours" rows add a notice to an entry of honours.json. Run it after every step that
writes those terms, and after import_journal_person_facts.py.

--set drogheda-articles (w79-gaps-votes): the mayors of Drogheda in 13 years for which D'Alton names nobody, 1354 to 1585, and two aldermen of 1664, from four articles in the
Journal of the County Louth Archaeological and Historical Society. Its rows are in the repository, data/facts/drogheda-articles-offices.json. The
same rule of names. Run it after county-histories, whose mayor of 1506 is the mayor of 1515 ("2d time Mayor").

--set dublin-mayors (w85-gaps-1): the Lord Mayors and sheriffs of Dublin 1787 to 1883 in the years the sets before lack, from the list in Thom's
Official Directory for 1884, p. 1328. Its rows are in the repository, data/facts/dublin-mayors-1787-1883.json. Run it after old-mayors and
council-directories, whose people it uses.

--set thom-1884-state (w85-gaps-1): the Lords Lieutenant, commanders of the forces, Lord Chancellors, Masters of the Rolls, judges and law
officers of Ireland that pp. 750, 751 and 753 of the same directory list and no other step holds. Its rows are in the repository,
data/facts/thom-1884-state-offices.json. Run it after the sets above and the Irish Parliament and journal steps, whose people it uses.

--set almanacks-magistrates (w85-gaps-1): the heads, recorders, town clerks, deputies, sheriffs and bailiffs of the corporate towns of Ireland from
the lists of "Magistrates of Towns" in the Dublin almanacks. Its rows are in the repository, data/facts/almanacks-magistrates.json. Run it after
the sets above and the Irish Parliament step, whose people it uses.

--set thom-lieutenants-judges (w85-gaps-1): the judges of the courts set up under Victoria and of the Admiralty, the serjeants-at-law and the
recorders of Dublin from p. 752 of Thom's Official Directory for 1884, the lieutenants of counties and cities in Thom's for 1857 and 1884 that
no other step holds, the lords lieutenant of counties in the Treble Almanack for 1832, and the chairman of Dungannon in 1884. Its rows are in the repository, data/facts/thom-lieutenants-judges.json. Run it after
thom-1884-state and almanacks-magistrates, whose people it uses.

--set haydn-bishops (w80-bishops): bishops of the Church of Ireland in the lists of Haydn and Ockerby, The Book of Dignities (1890), where an almanack
or Thom's directory gives the same year of appointment, or where Haydn alone prints both the year and how it ended. Its rows are in the repository, data/facts/haydn-bishops-offices.json. An end is a year or day a
source prints for that bishop at that see, never the start of the next man; without one, stillInPostOn is the year before the last almanack that names him.
One person holds two sees only where a source says he moved from one to the other. Run it after dib-bishops and irish-parliament, whose people it uses.

--set catholic-bishops (w80-bishops): bishops of the Catholic Church. Kildare and Leighlin from Comerford (1883), where he prints how a term ended or Thom's
also names the bishop; the other sees from Thom's directories of 1857 and 1884, Thom's Irish Who's Who (1923) and Guy's Cork directory of 1875-76. A
directory gives the day a bishop was consecrated, and often he was then the coadjutor of another: the day is startBy only where the page says for which see,
otherwise it is the note, and startBy is the year of the book. Its "dated" rows give terms of dib-bishops a last year in post, or an end. Run it after dib-bishops.

--set diocesan-histories (w82-bishops): bishops of the Catholic Church at Kilmore, Ossory, Meath, Clonmacnoise, Raphoe and Ardagh in five histories of
dioceses, 1867 to 1937. Its rows are in the repository, data/facts/diocesan-histories-offices.json; its "dated" rows give seven terms of catholic-bishops the
start or end the books print. One person holds two sees only where a book says he moved from one to the other. Run it after catholic-bishops.

--set church-of-ireland-bishops-1923 (w81-bishops): bishops of the Church of Ireland in Thom's Irish Who's Who (1923), by the rules of catholic-bishops; an
election to the see is a start. Its "dated" rows give two terms of dib-bishops an end. Run it after dib-bishops.

--set dib-bishops-ends (w82-bishops): the ends that the Dictionary of Irish Biography (2009) prints for terms of bishops the site has from dib-bishops and
catholic-bishops: a death while the entry shows the man still in the see, a resignation, a deprivation, a move to another see. Never the start of the
next man. Its rows (data/facts/dib-bishops-ends.json) are "dated" rows only. Run it after both.

--set municipal-1835 (w69-municipal-1835): heads, recorders, clerks, treasurers, bailiffs, aldermen and burgesses of Irish boroughs from the reports of
the Commissioners on Municipal Corporations in Ireland (1835 and 1836). Its rows are in the repository, data/facts/municipal-1835-offices.json. Run it
after council-directories and old-mayors, whose people it uses.

The rows of the other sets are prepared outside the repository, one file for all the books of a set, so a person named in two of them is one person.
A name joins a person Civgraph holds only on two facts besides the name (the joining rule of 23 Dec 2026: a place, a party, an outside id; here also the seat the book prints); an entry with fewer is left out
and listed there. A book shows a person in post on a date Civgraph reads from it (startBy); only a minister's year of
appointment, and an end found as its note says, are dates of the term itself. In the directories set the lives of 1973 give
the years of other terms too, printed with the post.

Persons no one on Civgraph matches are registered from the first id of the set (910001, 916001, 921001, 930001, 934001, 945001, 950001, 953001, 954001, 955001, 956001, 957001, 957501, 958001, 965001, 966001, 967001, 968001). The committed register fixes which id is whose: an id is
never moved or used again, and a person missing from the register stops the step (--register adds new ones at the end). A person the set
registered whom person_id_confirmed_merges.csv has since joined to another is not written, and the terms are the other's.

Inputs (outside the repository):
  --rows     books-offices-import.json, w68-directories-import.json, w68-limerick-import.json, old-mayors-import.json, county-histories-import-2.json or drogheda-1649-import.json: institutions, offices, persons and tenures;
             for belfast-gazette data/facts/belfast-gazette-offices.json, with its notices and the terms it dates;
             for drogheda-articles data/facts/drogheda-articles-offices.json, for municipal-1835 data/facts/municipal-1835-offices.json,
             for haydn-bishops data/facts/haydn-bishops-offices.json, for catholic-bishops data/facts/catholic-bishops-offices.json,
             for church-of-ireland-bishops-1923 data/facts/church-of-ireland-bishops-1923-offices.json,
             for dib-bishops-ends data/facts/dib-bishops-ends.json
Reads:       data/facts/books-offices-wording.json, data/facts/<set's register>.json
Writes (with --write):
  data/offices/tenures/<set's file>.json, data/offices/offices.json,
  data/elections/persons/non-candidate-persons.json (the set's block of ids), for "dated" rows the file each term is in, and for
  "honours" rows data/elections/persons/honours.json

A second run writes every file byte for byte.
"""
import argparse
import csv
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
REPO = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..'))
OFFICES_FILE = os.path.join(REPO, 'data', 'offices', 'offices.json')
TENURES_DIR = os.path.join(REPO, 'data', 'offices', 'tenures')
NONCAND_FILE = os.path.join(REPO, 'data', 'elections', 'persons', 'non-candidate-persons.json')
HONOURS_FILE = os.path.join(REPO, 'data', 'elections', 'persons', 'honours.json')
MERGES_FILE = os.path.join(REPO, 'data', 'elections', 'persons', 'person_id_confirmed_merges.csv')
FACTS_DIR = os.path.join(REPO, 'data', 'facts')
WORDING_FILE = os.path.join(FACTS_DIR, 'books-offices-wording.json')
# A set of books: its files, its block of registered ids (never shared, moved or used again) and what its file says of itself.
SETS = {
    'yearbooks': {
        'out': os.path.join(TENURES_DIR, 'books-office-holders.json'),
        'register': os.path.join(FACTS_DIR, 'books-office-holders-register.json'),
        'ids': (910001, 910999),
        'tag': '@w64-yearbooks',
        'description': (
            'Tenures of offices in Ireland, north and south, from the Northern Ireland Yearbook 2003, 2004 and 2008 (all but the '
            'councils), the Ulster Year Book 1960-62 and 1973 and the Irish Almanac and Yearbook of Facts 1997, 1998 and 1999. A '
            'book shows who was in post; only ministers have a year of appointment, and an end only where the note says how it was '
            'found. Written by scripts/ingest/facts/import_books_offices.py (w64-yearbooks, owner approvals of 23 Dec 2026).'),
    },
    'directories': {
        'out': os.path.join(TENURES_DIR, 'directory-1981-whos-who-1973.json'),
        'register': os.path.join(FACTS_DIR, 'directory-whoswho-register.json'),
        'ids': (916001, 916999),
        'tag': '@w65-directory-whoswho',
        'description': (
            "Tenures of offices in Ireland from Ireland: A Directory 1981 and Who's Who, What's What and Where in Ireland (1973). "
            'The lists of both books show who was in post; the lives of 1973 give the years printed with a post. The bishops of the '
            'Catholic Church and the Church of Ireland and the county High Sheriffs are loaded (owner, 26 Dec 2026); District '
            'Justices are not: the owner has not decided on them. Written by scripts/ingest/facts/import_books_offices.py '
            '--set directories (w65-directory-whoswho, owner, 23 Dec 2026).'),
    },
    'limerick': {
        'out': os.path.join(TENURES_DIR, 'books-limerick-sheriffs.json'),
        'register': os.path.join(FACTS_DIR, 'limerick-sheriffs-register.json'),
        'ids': (921001, 922999),
        'tag': '@w68-limerick-sheriffs',
        'description': (
            "The bailiffs (1197 to 1608), sheriffs (1609 to 1841) and high sheriffs (1842 to 1921) of the city of Limerick, from the list in "
            'Matthew Potter, First Citizens of the Treaty City (Limerick City Council, 2007), pp. 250-267. The list gives a year, not a day: '
            'startBy is that year and the note says it. For some years the manuscripts the list rests on name different men; all are kept, '
            'each with its manuscript. The county had sheriffs of its own (high-sheriff-county-limerick). Written by '
            'scripts/ingest/facts/import_books_offices.py --set limerick (w68-offices, owner, 26 Dec 2026).'),
    },
    'old-mayors': {
        'out': os.path.join(TENURES_DIR, 'books-old-mayors.json'),
        'register': os.path.join(FACTS_DIR, 'old-mayors-register.json'),
        'ids': (930001, 933999),
        'tag': '@w68-old-mayors',
        'description': (
            'The yearly officers of four towns before 1842, from printed records: the mayors, bailiffs and sheriffs of Dublin 1447 to 1831 '
            '(the heads of the yearly assemblies in the Calendar of Ancient Records of Dublin, vols. 1-4, 6-13, 16 and 18), the mayors, bailiffs and sheriffs of '
            'Cork 1252 to 1801 (the Pembrock manuscript in Caulfield, The Council Book of the Corporation of the City of Cork, 1876), the '
            'sovereigns, mayors and bailiffs of Youghal 1393 to 1800 (the Cooke and Hayman manuscripts in Caulfield, The Council Book of '
            'the Corporation of Youghal, 1878) and the sovereigns of Belfast 1613 to 1842 (Young, The Town Book of the Corporation of '
            'Belfast, 1892). A book gives a year of office, not a day: startBy is the year it began, or the one year the book prints where '
            'it does not say which; the note says the year as it is meant. Years the books or the held volumes lack are not filled in. '
            'Written by scripts/ingest/facts/import_books_offices.py --set old-mayors (w68-old-mayors, owner, 26 Dec 2026).'),
    },
    'county-histories': {
        'out': os.path.join(TENURES_DIR, 'books-county-histories.json'),
        'register': os.path.join(FACTS_DIR, 'county-histories-register.json'),
        'ids': (934001, 939999),
        'tag': '@w68-county-histories',
        'description': (
            'Yearly officers of towns and counties from the lists printed in county and town histories: Galway 1274 to 1819 (Hardiman, 1820), '
            'Drogheda 1285 to 1842 (D\'Alton, vol. 1, 1844; the terms of 1649 to 1841 that the corporation\'s minutes also have are in drogheda-corporation-1649-1842.json), Waterford city 1377 to 1891, the county of Waterford 1270 to 1891, New Ross 1658 '
            'to 1835 and Clonmel 1843 to 1894 (Egan, about 1894), Kilkenny (Egan, about 1884, and Healy, vol. 1, 1893), and the High Sheriffs of '
            'Clare 1577 to 1892 (Frost, 1893), Limerick 1700 to 1786 (Ferrar, 1787), Sligo 1577 to 1891 (Wood-Martin, vol. 3, 1892) and Westmeath 1727 to '
            '1853 (Grand Juries of the County of Westmeath, vol. 1, 1853). A list gives a year, not a day: startBy is that year and the note says it. '
            'A year or name a list lacks or prints wrongly is left out, not filled in. Written by scripts/ingest/facts/import_books_offices.py '
            '--set county-histories (w68-old-mayors, owner, 26 Dec 2026).'),
    },
    'drogheda-minutes': {
        'out': os.path.join(TENURES_DIR, 'drogheda-corporation-1649-1842.json'),
        'register': os.path.join(FACTS_DIR, 'drogheda-minutes-register.json'),
        'ids': (945001, 945999),
        'tag': '@w75-drogheda',
        'description': (
            'The mayors, sheriffs, aldermen, recorders and town clerks of Drogheda from April 1649 to October 1842, from the minutes of its corporation '
            '(Louth County Archives, DC_MB_1_1 to DC_MB_1_4), and the High Sheriffs of 1877 to 1899 (DC_MB_1_8 to DC_MB_001_011), read twice; the High Sheriff of 1858 is from Thom\'s directory of 1884. A mayor or sheriff was elected in '
            'spring and sworn on 29 September: startBy is the year and the note gives the day of the election; start is the day he was sworn where the '
            'minutes have it, or of an election to a vacancy. An alderman sat for life: start is his election, stillInPostOn the last day the books name '
            'him, and a death has the day it was reported. The books of 1650 to 1655 are lost but for a few leaves. Those elected who refused, were excused '
            'or did not serve are left out. Years are counted from 1 January. Written by scripts/ingest/facts/import_books_offices.py --set drogheda-minutes '
            '(w75-drogheda; owner, 28 Dec 2026).'),
    },
    'dib': {
        'out': os.path.join(TENURES_DIR, 'dictionary-of-irish-biography-2009.json'),
        'register': os.path.join(FACTS_DIR, 'dib-bishops-register.json'),
        'ids': (920001, 920999),
        'tag': '@w68-dib-bishops',
        'description': (
            'Bishops and archbishops of Irish sees, before 1536 and, for the Catholic Church and the Church of Ireland, after it, from the Dictionary of '
            'Irish Biography (2009): a term only where the entry prints the see and a date. A start is the nomination, appointment or '
            'provision; where the entry gives only the consecration, startBy is its date. An end is given only where the entry prints it '
            'or the move to the next see does. The 16 terms before 1536 are of offices that name no church, "Bishop of Meath (before 1536)" '
            '(owner, 26 Dec 2026: "I approve the terms of bishops"). Written by scripts/ingest/facts/import_books_offices.py --set dib (w68-offices, owner, 26 Dec 2026).'),
    },
    'belfast-gazette': {
        'out': os.path.join(TENURES_DIR, 'belfast-gazette.json'),
        'register': os.path.join(FACTS_DIR, 'belfast-gazette-register.json'),
        'ids': (950001, 951999),
        'tag': '@w68-gazette',
        'description': (
            'Appointments printed in the Belfast Gazette, 1922 to 2026: ministers and parliamentary secretaries of the Government of Northern '
            'Ireland, lord and vice lieutenants, high sheriffs, senators, judges and the commissioners who replaced councils. A start is the day of appointment or election the notice '
            'prints; startBy is the date of the notice where it prints none; a sheriff whose notice gives only the year has the year. Each term '
            'has its issue, date and page. High sheriffs of 1986 to 1990, 2005, 2006 and 2008, of the county boroughs of 1964 and of Belfast in 1974 were '
            'not found. Written by scripts/ingest/facts/import_books_offices.py --set belfast-gazette from data/facts/belfast-gazette-offices.json '
            '(w68-gazette).'),
    },
    'drogheda-articles': {
        'out': os.path.join(TENURES_DIR, 'journal-drogheda-mayors.json'),
        'register': os.path.join(FACTS_DIR, 'drogheda-articles-register.json'),
        'ids': (953001, 953099),
        'tag': '@w79-drogheda-articles',
        'description': (
            'Mayors of Drogheda in 13 years for which D\'Alton\'s list (1844) names nobody: 1354, 1472 to 1478, 1504, 1505, 1515, 1548 and 1585, from '
            'three articles in the Journal of the County Louth Archaeological and Historical Society (Mac Iomhair 1961, Nicholls 1972, Bradley 1981); and two '
            'aldermen of 21 February 1664, from the hearth money roll a fourth prints (McNeill 1926). '
            'startBy is the year the article prints, or the day it shows the mayor in office. A year in which two sources name different men, or whose '
            'mayor has no certain year or first name, is left out. Written by scripts/ingest/facts/import_books_offices.py --set drogheda-articles from '
            'data/facts/drogheda-articles-offices.json (w79-gaps-votes).'),
    },
    'belfast-gazette-bodies': {
        'out': os.path.join(TENURES_DIR, 'belfast-gazette-bodies.json'),
        'register': os.path.join(FACTS_DIR, 'belfast-gazette-bodies-register.json'),
        'ids': (958001, 960999),
        'tag': '@w80-gazette',
        'description': (
            'Holders of public offices of Northern Ireland printed in the Belfast Gazette: resident magistrates, their deputies and the District '
            "Judges (Magistrates' Courts) after them, and the chairs, vice-chairs and members of thirteen public boards 1931 to 2001 with the first "
            "chair of the Police Authority. A start is the day of the warrant, the day the notice says it takes effect or "
            'the day of the oath; startBy is the date of the notice where it prints none; stillInPostOn is the last notice that has the person in the '
            'post. Each term has its issue, date and page. Written by scripts/ingest/facts/import_books_offices.py --set belfast-gazette-bodies from '
            'data/facts/belfast-gazette-bodies.json (w80-gazette).'),
    },
    'dublin-mayors': {
        'out': os.path.join(TENURES_DIR, 'dublin-mayors-1787-1883.json'),
        'register': os.path.join(FACTS_DIR, 'dublin-mayors-register.json'),
        'ids': (965001, 965999),
        'tag': '@w85-dublin-mayors',
        'description': (
            'Lord Mayors and sheriffs of Dublin from 1787 to 1883 in the years the Calendar of Ancient Records and the directories read before do '
            "not give, from the list on p. 1328 of Thom's Official Directory for 1884. The list gives a year of office, not a day: startBy is the "
            'year it began and the note says the year as printed. Of two sheriffs a year the last pair is that of 1840; from 1841 there is one. '
            'Written by scripts/ingest/facts/import_books_offices.py --set dublin-mayors from data/facts/dublin-mayors-1787-1883.json (w85-gaps-1).'),
    },
    'thom-1884-state': {
        'out': os.path.join(TENURES_DIR, 'thom-1884-state-offices.json'),
        'register': os.path.join(FACTS_DIR, 'thom-1884-state-register.json'),
        'ids': (966001, 966999),
        'tag': '@w85-thom-state',
        'description': (
            'Lords Lieutenant of Ireland, commanders of the forces, Lord Chancellors, Masters of the Rolls, judges of the three common-law courts '
            "and law officers of Ireland, from the lists on pp. 750, 751 and 753 of Thom's Official Directory for 1884: only terms no other step "
            'holds. The judges and law officers have the year on whose line the name stands; an end is given only where the list, the History of '
            'Parliament or the Dictionary of Irish Biography gives one. '
            'Written by scripts/ingest/facts/import_books_offices.py --set thom-1884-state from data/facts/thom-1884-state-offices.json (w85-gaps-1).'),
    },
    'almanacks-magistrates': {
        'out': os.path.join(TENURES_DIR, 'almanacks-magistrates.json'),
        'register': os.path.join(FACTS_DIR, 'almanacks-magistrates-register.json'),
        'ids': (967001, 967999),
        'tag': '@w85-almanacks',
        'description': (
            'Sovereigns, mayors, provosts, portreeves, burgomasters, recorders, town clerks, deputies, sheriffs and bailiffs of the corporate towns of '
            'Ireland, from the lists of "Magistrates of Towns" in the Dublin almanacks: only offices and years no other step holds. A list shows a man '
            'in post in the year it is dated: startBy is the first list that names him, stillInPostOn the last of an unbroken run. The aldermen of Cork in 1778 are from a Cork almanack. '
            'Written by scripts/ingest/facts/import_books_offices.py --set almanacks-magistrates from data/facts/almanacks-magistrates.json (w85-gaps-1).'),
    },
    'thom-lieutenants-judges': {
        'out': os.path.join(TENURES_DIR, 'thom-lieutenants-judges.json'),
        'register': os.path.join(FACTS_DIR, 'thom-lieutenants-judges-register.json'),
        'ids': (968001, 968999),
        'tag': '@w85-thom-judges',
        'description': (
            'Judges of the courts set up under Victoria and of the Admiralty, serjeants-at-law and recorders of Dublin, from p. 752 of '
            "Thom's Official Directory for 1884; lieutenants of counties and cities in Thom's for 1857 and 1884 that no other step holds, and those of the "
            "Treble Almanack for 1832; the chairman of Dungannon in 1884. The recorders have the dates of the Corporation's Assembly Rolls (Calendar of Ancient Records of "
            'Dublin) where the rolls give them. A lieutenant or chairman was in post in the year of the book: startBy is that year. '
            'Written by scripts/ingest/facts/import_books_offices.py --set thom-lieutenants-judges from data/facts/thom-lieutenants-judges.json (w85-gaps-1).'),
    },
    'almanacks-governors': {
        'out': os.path.join(TENURES_DIR, 'almanacks-governors-1769-1832.json'),
        'register': os.path.join(FACTS_DIR, 'almanacks-governors-register.json'),
        'ids': (969001, 969999),
        'tag': '@w92-almanacks-governors',
        'description': (
            'Governors of counties (1769 to 1807; abolished in 1831) and governors, lieutenant-governors, constables, town majors and fort majors '
            'of Irish forts and garrisons (1769 to 1832), transcribed visually from page images of 15 Dublin almanack editions (Watson, Stewart, '
            'Stuart\'s Irish Merlin and the Treble Almanack). A list shows a holder in post in the year of the edition: startBy is the first '
            'edition that names them, stillInPostOn the last of a run; peerage-only titles spanning a succession are split by holder. '
            'Written by scripts/ingest/facts/import_books_offices.py --set almanacks-governors from data/facts/almanacks-governors-1769-1832.json (w92-pub18).'),
    },
    'almanacks-clerks': {
        'out': os.path.join(TENURES_DIR, 'almanacks-clerks-crown-peace-1769-1832.json'),
        'register': os.path.join(FACTS_DIR, 'almanacks-clerks-register.json'),
        'ids': (970001, 970999),
        'tag': '@w92-almanacks-clerks',
        'description': (
            'Clerks and deputy/acting clerks of the Crown and of the Peace for Irish counties, cities, towns and circuits (1769 to 1832), '
            'transcribed visually from page images of 15 Dublin almanack editions (including the separated 1807 Clerks of the Peace on p. 7 and '
            'the 1832 County Officers tables). Every printed residential, street, townland or office address is preserved verbatim in tenure.note '
            '(owner instruction: do not exclude home addresses). '
            'Written by scripts/ingest/facts/import_books_offices.py --set almanacks-clerks from data/facts/almanacks-clerks-crown-peace-1769-1832.json (w92-pub18).'),
    },
    'almanacks-coroners': {
        'out': os.path.join(TENURES_DIR, 'almanacks-coroners-1769-1832.json'),
        'register': os.path.join(FACTS_DIR, 'almanacks-coroners-register.json'),
        'ids': (971001, 971999),
        'tag': '@w92-almanacks-coroners',
        'description': (
            'Coroners and sub-coroners of Irish counties, cities, towns and liberties (1769 to 1832), transcribed visually from page images of '
            '16 Irish almanack editions (15 Dublin almanacks plus Patrick Aher\'s 1778 Cork Almanack). Every printed residential, street, townland '
            'or estate address is preserved verbatim in tenure.note (owner instruction: do not exclude home addresses). '
            'Written by scripts/ingest/facts/import_books_offices.py --set almanacks-coroners from data/facts/almanacks-coroners-1769-1832.json (w92-pub18).'),
    },
    'almanacks-1832-county-officers': {
        'out': os.path.join(TENURES_DIR, 'almanacks-1832-county-officers.json'),
        'register': os.path.join(FACTS_DIR, 'almanacks-1832-county-officers-register.json'),
        'ids': (972001, 972999),
        'tag': '@w92-almanacks-1832-county-officers',
        'description': (
            'Assistant Barristers, County and City Treasurers, and Secretaries to Grand Juries across 40 Irish county and city jurisdictions, '
            'transcribed visually from pp. 82 to 86 of The Treble Almanack for 1832 (John Watson Stewart). Every printed residential, street, '
            'townland, estate or office address is preserved verbatim in tenure.note (owner instruction: do not exclude home addresses). '
            'Written by scripts/ingest/facts/import_books_offices.py --set almanacks-1832-county-officers from data/facts/almanacks-1832-county-officers.json (w92-pub18).'),
    },
    'haydn-bishops': {
        'out': os.path.join(TENURES_DIR, 'haydn-bishops.json'),
        'register': os.path.join(FACTS_DIR, 'haydn-bishops-register.json'),
        'ids': (954001, 954999),
        'tag': '@w80-haydn-bishops',
        'description': (
            'Bishops of the Church of Ireland from the lists in Haydn and Ockerby, The Book of Dignities (1890), where an Irish almanack of 1769 to '
            '1832 or Thom\'s directory of 1857 or 1884 gives the same year of appointment, or where Haydn alone prints both the year and how the term '
            'ended and nothing held disagrees. An end is one a source prints for that bishop at that see, '
            'never the start of the next bishop; otherwise stillInPostOn is the year before the last almanack that names him. A term on which the '
            'sources differ is left out. Written by scripts/ingest/facts/import_books_offices.py --set haydn-bishops from '
            'data/facts/haydn-bishops-offices.json (w80-bishops).'),
    },
    'catholic-bishops': {
        'out': os.path.join(TENURES_DIR, 'catholic-bishops.json'),
        'register': os.path.join(FACTS_DIR, 'catholic-bishops-register.json'),
        'ids': (956001, 956999),
        'tag': '@w80-catholic-bishops',
        'description': (
            'Bishops of the Catholic Church in Ireland: of Kildare and Leighlin from Comerford, Collections relating to the Dioceses of Kildare and '
            'Leighlin (1883), where he prints how a term ended or Thom\'s directory also names the bishop; of the other sees from Thom\'s directories of '
            '1857 and 1884, Thom\'s Irish Who\'s Who (1923) and Guy\'s Cork directory of 1875-76. An end is one a source prints for that bishop at that '
            'see, never the start of the next bishop; otherwise stillInPostOn is the year before a Thom\'s, or the first year of Guy\'s. A consecration is '
            'startBy only where the page says for which see; otherwise it is the note, because the man may first have been a coadjutor. Written by '
            'scripts/ingest/facts/import_books_offices.py --set catholic-bishops from data/facts/catholic-bishops-offices.json (w80-bishops).'),
    },
    'church-of-ireland-bishops-1923': {
        'out': os.path.join(TENURES_DIR, 'church-of-ireland-bishops-1923.json'),
        'register': os.path.join(FACTS_DIR, 'church-of-ireland-bishops-1923-register.json'),
        'ids': (957001, 957499),
        'tag': '@w81-church-of-ireland-bishops',
        'description': (
            'Bishops of the Church of Ireland from Thom\'s Irish Who\'s Who (1923), whose preface is of December 1922. A start is the election, or the '
            'consecration where the entry says for which see; otherwise startBy is 1922 and the consecration is the note. An end is one the entry prints, '
            'never the start of the next bishop; otherwise stillInPostOn is 1922. The entry of John Baptist Crozier, who died in 1920, is out of date: '
            'only his earlier sees are taken from it. Written by scripts/ingest/facts/import_books_offices.py --set church-of-ireland-bishops-1923 from '
            'data/facts/church-of-ireland-bishops-1923-offices.json (w81-bishops).'),
    },
    'diocesan-histories': {
        'out': os.path.join(TENURES_DIR, 'diocesan-histories.json'),
        'register': os.path.join(FACTS_DIR, 'diocesan-histories-register.json'),
        'ids': (957501, 957999),
        'tag': '@w82-diocesan-histories',
        'description': (
            'Bishops of the Catholic Church at Kilmore (O\'Connell, 1937), Ossory (Carrigan, vol. 1, 1905), Meath and Clonmacnoise (Cogan, vol. 2, 1867), '
            'Raphoe (Maguire, 1920) and Ardagh (Monahan, 1886), and the bishops of Armagh, Dublin, Dromore, Clogher and Ferns and the coadjutors those '
            'books name, 1587 to 1917, with the Dictionary of Irish Biography (2009) where it gives what they leave open. A start is the brief, the '
            'Pope\'s approval or the translation; startBy is the consecration to the see, or the first year the page shows him in it. An end is one the '
            'book prints for that bishop at that see, never the start of the next bishop; otherwise stillInPostOn is the last year the page shows him '
            'living. Where two pages differ on a day, only the month or the year both give is held. Written by scripts/ingest/facts/import_books_offices.py '
            '--set diocesan-histories from data/facts/diocesan-histories-offices.json (w82-bishops).'),
    },
    # Only "dated" rows: no office, no person and no file of its own.
    'dib-bishops-ends': {'out': None, 'register': None, 'ids': (0, -1), 'tag': '@w82-dib-bishops-ends'},
    'municipal-1835': {
        'out': os.path.join(TENURES_DIR, 'municipal-corporations-1835.json'),
        'register': os.path.join(FACTS_DIR, 'municipal-1835-register.json'),
        'ids': (955001, 955999),
        'tag': '@w69-municipal-1835',
        'description': (
            'Heads, recorders, clerks, treasurers, bailiffs, aldermen and burgesses of Irish boroughs, from the reports of the Commissioners on '
            'Municipal Corporations in Ireland (1835 and 1836), for the boroughs whose report is held. A start is a date the page prints; startBy is the last '
            'day of the inquiry in the town, or the date of the list or account that names the person. People named only by a title of rank or by '
            'a surname are left out. Written by scripts/ingest/facts/import_books_offices.py --set municipal-1835 from '
            'data/facts/municipal-1835-offices.json (w69-municipal-1835).'),
    },
}
# A prepared row that names the wrong man of a family: (person, office, start) -> (the person, what proves it).
SETTLED_PERSONS = {
    ('100194', 'ie-minister-for-health', '1954'): (
        '100105', 'name, party (FG) and the seat held in 1954 | the son: his father of the same name, a minister of 1948-51, died in 1953'),
}
# A body the rows name as another step's body was called later: it is one body under the id of its first name (RENAMED in
# import_ulster_directories.py gives the names and the proof), and so are its offices.
SAME_BODY = {
    'council-muine-bheag-town-commissioners': 'bagnalstown-town-commissioners',
    'council-portlaoise-town-commissioners': 'maryborough-town-commissioners',
}
SAME_OFFICE = {
    'chair-muine-bheag-town-commissioners': 'chair-bagnalstown-town-commissioners',
    'chair-portlaoise-town-commissioners': 'chair-maryborough-town-commissioners',
}
REGISTER_ABOUT = (
    'The ids import_books_offices.py has given to people Civgraph holds only as office holders, by the key of the prepared '
    'rows. Ids are never moved or used again; new people are added at the end (--register).')


def load(path):
    with open(path, encoding='utf-8') as fh:
        return json.load(fh)


def dump(path, doc):
    with open(path, 'w', encoding='utf-8', newline='\n') as fh:
        json.dump(doc, fh, ensure_ascii=False, indent=1)
        fh.write('\n')


def fail(message):
    sys.exit('FAIL: ' + message)


def held_ids(books):
    """key -> id of everyone the other sets have registered."""
    return {k: v for other in SETS.values() if other is not books and other['register'] and os.path.exists(other['register']) for k, v in load(other['register'])['persons'].items()}


def register(persons, add, books):
    """The id of each person of the rows, from the committed register of the set."""
    path, (first, last) = books['register'], books['ids']
    ids = load(path)['persons'] if path and os.path.exists(path) else {}
    new = [p['key'] for p in persons if p['key'] not in ids]
    if new and not add:
        fail(f'{len(new)} people are not in the register, the first {new[0]!r}: run with --register')
    for key in new:
        ids[key] = str(first + len(ids))
    if ids and int(max(ids.values(), key=int)) > last:
        fail('the block of registered ids is full')
    if new:
        dump(path, {'schemaVersion': 1, 'about': REGISTER_ABOUT, 'persons': ids})
    return ids


def date_words(date):
    """1669-12-01, 1867-02 or 1974 as the pages print a date: "1 December 1669", "February 1867", "1974"."""
    months = ('January February March April May June July August September October November December').split()
    year, month, day = (date.split('-') + ['', ''])[:3]
    return ' '.join(p for p in (str(int(day)) if day else '', months[int(month) - 1] if month else '', year) if p)


def citation(c, words, start_by, tag):
    fact = c['fact'] + tag
    # Potter calls the list unreliable "for the Medieval, Tudor and Stuart periods": his words go only on terms before 1714.
    late = c.get('edition') == 'potter-early' and (start_by or '') >= '1714'
    note = None if not start_by or not c.get('edition') or late else words[f"source_{c['edition']}"].replace('{date}', date_words(start_by))
    out = {k: v for k, v in c.items() if k not in ('edition', 'fact')}
    out['fact'] = fact
    if note:
        out['readerNote'] = note
    return out


def joined_since():
    """A number a confirmed merge retired -> the person it answers with now."""
    with open(MERGES_FILE, encoding='utf-8', newline='') as fh:
        keep = {r['drop']: r['keep'] for r in csv.DictReader(fh)}
    out = {}
    for old in keep:
        new = old
        while new in keep:
            new = keep[new]
        out[old] = new
    return out


def cite_honours(rows, notice, tag, write):
    """Add the notices to entries of honours.json another step wrote: the entry keeps its id, its dates and its own sources."""
    if not rows:
        return
    doc = load(HONOURS_FILE)
    entries = {h['id']: h for h in doc['honours']}
    for r in rows:
        h = entries.get(r['id'])
        if not h or h['personId'] != r['personId'] or h.get('ended') not in (None, r.get('ended')):
            fail(f"{r['id']}: no such honour of {r['personId']}, or it ended another way")
        mine = [dict(notice[c['notice']], fact=c['notice'] + tag, **{k: c[k] for k in ('readerNote',) if c.get(k)}) for c in r['citations']]
        if r.get('ended'):
            h['ended'] = r['ended']
        h['citations'] = [c for c in h['citations'] if not str(c.get('fact', '')).endswith(tag)] + mine
    if write:
        dump(HONOURS_FILE, doc)


def date_held_terms(rows, words, tag, write):
    """Give terms other steps wrote the start or the end a source prints, or the last year it shows the person in post, and the source. The term stays in its file and keeps its id; a term that is
    neither as the row found it nor as the row leaves it has changed since the rows were made, and stops the step."""
    files = {}
    for r in rows:
        doc = files.setdefault(r['file'], load(os.path.join(TENURES_DIR, r['file'])))
        found = [i for i, t in enumerate(doc['tenures']) if t['id'] == r['id']]
        if len(found) != 1:
            fail(f"{r['file']}: {len(found)} terms {r['id']}")
        t = doc['tenures'][found[0]]
        was = {k: v for k, v in r['was'].items() if v and k != 'end'}
        new = {k: r[k] for k in ('start', 'startBy') if r.get(k)} or was
        now = {k: t[k] for k in ('start', 'startBy') if t.get(k)}
        if (t['personId'], t['officeId']) != (r['personId'], r['officeId']) or now not in (new, was):
            fail(f"{r['id']}: the term has changed since the notice was matched to it ({now})")
        if r.get('start'):
            t = {**{k: v for k, v in t.items() if k != 'startBy'}, 'start': r['start'], 'startPrecision': r['startPrecision']}
        elif r.get('startBy'):
            t = {**t, 'startBy': r['startBy']}
        if r.get('began') and not t.get('began'):
            t = {**t, 'began': r['began']}
        if r.get('end'):
            if t.get('end') not in (None, r['end'], r['was'].get('end')):
                fail(f"{r['id']}: the term has another end ({t['end']})")
            if t.get('stillInPostOn') and t['stillInPostOn'] > r['end']:
                fail(f"{r['id']}: still in post on {t['stillInPostOn']}, after the end {r['end']}")
            t = {**{k: v for k, v in t.items() if k != 'stillInPostOn'}, 'end': r['end'], 'endPrecision': r['endPrecision'], 'ended': r['ended']}
        if r.get('note'):
            t = {**t, 'note': r['note']}
        if r.get('stillInPostOn') and not t.get('end'):   # a later set may have given the term its end
            t = {**t, 'stillInPostOn': r['stillInPostOn']}
        elif r.get('stillInPostOn') and t['end'] < r['stillInPostOn']:
            fail(f"{r['id']}: the term has an end ({t['end']})")
        said = {'readerNote': words[r['readerNote']]} if r.get('readerNote') else {}
        mine = [dict(c, fact=c['fact'] + tag, **said) for c in r['citations']]
        t = {**t, 'citations': [c for c in t['citations'] if not str(c.get('fact', '')).endswith(tag)] + mine}
        doc['tenures'][found[0]] = t
    if write:
        for name, doc in files.items():
            dump(os.path.join(TENURES_DIR, name), doc)


def withdraw_terms(rows, write):
    """Take out terms another step wrote that an official notice shows nobody held: the row names the term, the person and why. A term
    already out stays out."""
    for r in rows:
        path = os.path.join(TENURES_DIR, r['file'])
        doc = load(path)
        found = [t for t in doc['tenures'] if t['id'] == r['id']]
        if any((t['personId'], t['officeId']) != (r['personId'], r['officeId']) for t in found):
            fail(f"{r['id']}: the term is not the one the notice speaks against")
        if found and write:
            doc['tenures'] = [t for t in doc['tenures'] if t['id'] != r['id']]
            dump(path, doc)


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n\n')[0])
    ap.add_argument('--rows', required=True)
    ap.add_argument('--set', choices=sorted(SETS), default='yearbooks')
    ap.add_argument('--write', action='store_true')
    ap.add_argument('--register', action='store_true', help='add the people the register does not have, at its end')
    a = ap.parse_args()
    books = SETS[a.set]
    tag, (first, last) = books['tag'], books['ids']
    rows, words = load(a.rows), load(WORDING_FILE)['texts']
    # The Gazette's rows name a notice by its mark: one notice appoints eight sheriffs.
    notice = {k: dict(v, fact=k) for k, v in rows.get('notices', {}).items()}
    rows['institutions'] = [i for i in rows['institutions'] if i['id'] not in SAME_BODY]
    rows['offices'] = [o for o in rows['offices'] if o['id'] not in SAME_OFFICE]
    for r in rows['tenures']:
        r['officeId'] = SAME_OFFICE.get(r['officeId'], r['officeId'])
    for p in rows['persons']:
        p['basis'] = [SAME_OFFICE.get(b, b) for b in p['basis']]
    for r in [*rows['tenures'], *rows.get('dated', [])]:
        r['citations'] = [notice[c] if isinstance(c, str) else c for c in r['citations']]
    for p in rows['persons']:
        p['citation'] = notice[p['citation']] if isinstance(p['citation'], str) else p['citation']
    from import_journal_offices import tenure_id   # noqa: E402
    from import_ulster_directories import in_place   # noqa: E402
    # A person another set of books registered (registerKey) keeps that id and is not registered again.
    held = held_ids(books)
    here = [p for p in rows['persons'] if not p.get('registerKey')]
    ids = {**register(here, a.register and a.write, books), **{p['key']: held[p['registerKey']] for p in rows['persons'] if p.get('registerKey')}}

    off = load(OFFICES_FILE)
    have_i, have_o = {i['id']: i for i in off['institutions']}, {o['id']: o for o in off['offices']}
    added = 0
    for i in rows['institutions']:
        if i['id'] in have_i:
            if have_i[i['id']]['kind'] != i['kind']:
                fail(f"{i['id']} is held as another kind of institution")
            continue
        off['institutions'].append({k: i[k] for k in ('id', 'name', 'kind', 'jurisdiction', 'partyId') if k in i})
        have_i[i['id']] = i
    for o in rows['offices']:
        if o['id'] in have_o:
            if (have_o[o['id']]['institution'], have_o[o['id']]['kind']) != (o['institution'], o['kind']):
                fail(f"{o['id']} is held as another office")
            continue
        if o['institution'] not in have_i:
            fail(f"{o['id']}: no institution {o['institution']}")
        party = {'partyId': o['partyId']} if o.get('partyId') else {}
        off['offices'].append({**{k: o[k] for k in ('id', 'name', 'institution', 'jurisdiction', 'kind')}, **party, 'start': None,
                               'startPrecision': None, 'end': None, 'endPrecision': None, 'nameHistory': [], 'citations': []})
        have_o[o['id']] = o
        added += 1

    taken = set()
    for f in sorted(os.listdir(TENURES_DIR)):
        if f.endswith('.json') and f != os.path.basename(books['out'] or ''):
            taken |= {t['id'] for t in load(os.path.join(TENURES_DIR, f))['tenures']}
    tenures = []
    joined = joined_since()
    for r in rows['tenures']:
        pid = ids[r['person'][1:]] if r['person'].startswith('+') else r['person']
        if r['person'].startswith('+') and pid in joined:
            r['matchedBy'] = f'the person Civgraph holds: {pid} is joined to {joined[pid]} in person_id_confirmed_merges.csv, which gives the proof'
        pid = joined.get(pid, pid)
        pid, proof = SETTLED_PERSONS.get((pid, r['officeId'], r.get('start')), (pid, None))
        if not re.fullmatch(r'[1-9]\d*', pid) or r['officeId'] not in have_o or bool(r.get('start')) == bool(r.get('startBy')):
            fail(f"{r['officeId']}: person {pid!r}, start {r.get('start')!r}, in post by {r.get('startBy')!r}")
        t = {'id': None, 'personId': pid, 'officeId': r['officeId'], 'start': r.get('start'), 'startPrecision': r.get('startPrecision')}
        for k in ('startBy', 'stillInPostOn'):
            if r.get(k):
                t[k] = r[k]
        t.update(end=r.get('end'), endPrecision=r.get('endPrecision'), began=r.get('began'), ended=r.get('ended'))
        # A minister's dates as labels (owner, 24 Dec 2026, the structured-labels table, 70-74): a start the book gives only to the
        # year is the year alone, with no note; an end says what it is from ("End date from: next appointment").
        labels = [words[n] for n in r['notes'] if n != 'start_year']
        if labels:
            t['note'] = ' · '.join(labels)
        elif r.get('title'):   # the post by its own name, where the office covers several ("Parliamentary Secretary to the Minister for Lands")
            t['note'] = r['title']
        t['matchedBy'] = r['matchedBy'].replace('name, party (FG) and the seats held in the period', proof) if proof else r['matchedBy']
        t['citations'] = [citation(c, words, r.get('startBy'), tag) for c in r['citations']]
        t['id'] = tenure_id(t, taken)
        tenures.append(t)
    tenures.sort(key=lambda t: (t['officeId'], t['start'] or t['startBy'], t['id']))

    persons = []
    for p in here:
        if ids[p['key']] in joined:
            continue
        persons.append({'personId': ids[p['key']], 'key': p['name'].lower(), 'displayName': p['name'], 'aliases': [p['name']] + p['aliases'],
                        'officialPersonIds': [], 'basis': p['basis'], 'citations': [dict(p['citation'], fact=p['citation']['fact'] + tag)]})
    persons.sort(key=lambda p: int(p['personId']))
    date_held_terms(rows.get('dated', []), words, tag, a.write)
    withdraw_terms(rows.get('withdrawn', []), a.write)
    cite_honours(rows.get('honours'), notice, tag, a.write)
    print(f"{len(tenures)} tenures of {len({t['officeId'] for t in tenures})} offices ({added} new), {len(persons)} persons registered"
          + (f", {len(rows['dated'])} terms of other steps dated or cited" if rows.get('dated') else ''))
    if not a.write or not books['out']:
        return
    dump(books['out'], {'schemaVersion': 1, 'description': books['description'], 'tenures': tenures})
    dump(OFFICES_FILE, off)
    nc = load(NONCAND_FILE)
    mine = {p['personId']: p for p in persons}
    nc['persons'] = in_place([p for p in nc['persons'] if p['personId'] in mine or not first <= int(p['personId']) <= last], mine, 'personId')
    dump(NONCAND_FILE, nc)


if __name__ == '__main__':
    main()
