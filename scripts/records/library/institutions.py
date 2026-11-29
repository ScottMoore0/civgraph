"""The library catalogues the harvest pipeline knows, one profile each (Ex Libris Alma, public SRU).

Generalised 28 Nov 2026 from the QUB pipeline (the QUB harvester of 20 Nov 2026 in the QUB harvest folder on the E: drive and the
QUB scope labelling of 27 Nov 2026 in the qub-app intake folder on the D: drive). Every harvest is PRIVATE research intake:
raw responses and parsed records stay on E:, nothing is published without the owner's approval.

A profile says:
  sru           the public Alma SRU endpoint (robots.txt of the host allows /view/sru, Crawl-delay 10)
  root          where its raw responses, progress DB and outputs live (never in the repo)
  id_lo, id_hi  the MMS ID range that holds every record (Alma: 99 + sequence + the institution's 4-digit suffix)
  primo         the holding library's own record page (link-back on every record); {mms} is the MMS ID
  primo_checked whether a human has opened one such link (the Primo hosts are robots-disallowed to us)
  local_classes the institution's own shelf classes the QUB scope rules treat specially (QUB only so far)
  filter        CQL ANDed into every harvest and count query. "alma.is_linked=true" keeps the institution's own (local)
                records and leaves out the Community Zone-linked ones (vendor e-books, e-journals, streaming media, which
                carry vendor terms). Probed 28 Nov 2026: on each host the index splits the catalogue cleanly; the
                "true" side holds local records (no (EXLCZ)/(CKB) 035), the other side CZ vendor records. None for QUB,
                whose harvest (20-26 Nov 2026) took everything.
  licence       what is known of the catalogue metadata's terms
  short, library, home, snapshot, credit
                what the combined app shows (build_app_db.py writes them into its lib_source table): the
                short name of the "Held by" list, the library's name, its own catalogue's search page, the
                harvest's month, and the plain credit line every record of it carries (source, and the link
                back to the library's own record). Owner, 28 Nov 2026: one combined app; publishing the
                Galway, UL and DCU records is fine.
"""
import os

GAP = 10.0  # seconds between the end of one request and the start of the next, per host (robots Crawl-delay 10)

# Where the harvests live is machine-specific, so it is not written here: each path comes from an
# environment variable, else from ~/.civgraph/library-paths.json ({"harvest_root", "qub_root",
# "qub_state_dir"}), which stays outside the repo.
_LOCAL = os.path.join(os.path.expanduser("~"), ".civgraph", "library-paths.json")
_PATHS = {}
if os.path.exists(_LOCAL):
    import json as _json
    with open(_LOCAL, encoding="utf-8") as _f:
        _PATHS = _json.load(_f)


def _path(env, key):
    v = os.environ.get(env) or _PATHS.get(key)
    if not v:
        raise SystemExit(f"Set {env} or {key} in {_LOCAL}")
    return v


HARVEST_ROOT = os.environ.get("LIBRARY_HARVEST_ROOT") or _PATHS.get("harvest_root") or ""

INSTITUTIONS = {
    "qub": {
        "name": "Queen’s University Belfast",
        "sru": "https://qub.alma.exlibrisgroup.com/view/sru/44QSUB_INST",
        "root": os.environ.get("QUB_HARVEST_ROOT") or _PATHS.get("qub_root") or "",
        "state_dir": os.environ.get("QUB_STATE_DIR") or _PATHS.get("qub_state_dir") or "",  # progress.sqlite was moved here after the harvest (27 Nov 2026)
        "id_lo": 991000000000000000, "id_hi": 991010000000000000,
        # the same permalink as the live /qub app's (packages/api/src/handlers/qub/_query.js qubRecordUrl)
        "primo": "https://qub.primo.exlibrisgroup.com/discovery/fulldisplay?docid=alma{mms}&context=L&vid=44QSUB_INST%3AQUB&lang=en",
        "primo_checked": True,
        "local_classes": {"official_publications": r"^JZ[NP]", "pamphlet_volumes": [943], "not_local_history": [991, 996]},
        "filter": None,
        "licence": "QUB metadata reuse policy: not-for-profit reuse in any medium with a link to each record (owner confirmed).",
        "short": "QUB", "library": "Queen’s University Belfast Library", "home": "https://qublibsearch.qub.ac.uk/",
        "snapshot": "Nov 2026",
        # word for word the live /qub app's credit (packages/api/src/handlers/qub/_query.js QUB_CREDIT)
        "credit": ("Catalogue record from Queen’s University Belfast Library, reused under QUB’s metadata reuse policy "
                   "(not-for-profit reuse, with a link back to each record). Some records derive from shared cataloguing "
                   "sources such as OCLC WorldCat."),
    },
    "galway": {
        "name": "University of Galway",
        "sru": "https://eu02.alma.exlibrisgroup.com/view/sru/353GAL_INST",
        "root": os.path.join(HARVEST_ROOT, "galway"),
        "id_lo": 990000000000000000, "id_hi": 991100000000000000,  # 9900... (records from its Aleph era) and 9910...
        "primo": "https://search.library.nuigalway.ie/primo-explore/fulldisplay?docid=alma{mms}&vid=353GAL_VUJ",
        "primo_checked": False,
        "local_classes": {},
        "filter": "alma.is_linked=true",
        "licence": ("UNRESOLVED. University of Galway's DRAFT heritage/digital collections user policy puts publicly available "
                    "metadata under CC BY-NC-ND 4.0; whether it covers the catalogue is unknown. ND would arguably bar "
                    "republishing relabelled records. Owner, 28 Nov 2026: he has checked, and publishing the records in the "
                    "combined app is fine."),
        "short": "Galway", "library": "University of Galway Library",
        "home": "https://search.library.nuigalway.ie/primo-explore/search?vid=353GAL_VUJ",  # unverified, as primo
        "snapshot": "Nov 2026",
        "credit": "Catalogue record from University of Galway Library, with a link back to the record in the library’s own catalogue.",
    },
    "ul": {
        "name": "University of Limerick (Glucksman Library)",
        "sru": "https://uol.alma.exlibrisgroup.com/view/sru/353UOL_INST",
        "root": os.path.join(HARVEST_ROOT, "ul"),
        "id_lo": 991000000000000000, "id_hi": 991100000000000000,
        "primo": "https://uol.primo.exlibrisgroup.com/discovery/fulldisplay?docid=alma{mms}&vid=353UOL_INST:353UOL_NDE1",
        "primo_checked": False,
        "local_classes": {},
        "filter": "alma.is_linked=true",
        "licence": ("No published catalogue-metadata reuse policy found (28 Nov 2026). Owner, 28 Nov 2026: he has checked, "
                    "and publishing the records in the combined app is fine."),
        "short": "UL", "library": "Glucksman Library, University of Limerick",
        "home": "https://uol.primo.exlibrisgroup.com/discovery/search?vid=353UOL_INST:353UOL_NDE1",  # unverified, as primo
        "snapshot": "Nov 2026",
        "credit": "Catalogue record from Glucksman Library, University of Limerick, with a link back to the record in the library’s own catalogue.",
    },
    "dcu": {
        "name": "Dublin City University",
        "sru": "https://dcu.alma.exlibrisgroup.com/view/sru/353DCU_INST",
        "root": os.path.join(HARVEST_ROOT, "dcu"),
        "id_lo": 991000000000000000, "id_hi": 991100000000000000,
        "primo": "https://dcu.primo.exlibrisgroup.com/discovery/fulldisplay?docid=alma{mms}&vid=353DCU_INST:DCU",
        "primo_checked": False,
        "local_classes": {},
        "filter": "alma.is_linked=true",
        "licence": ("No published catalogue-metadata reuse policy found (28 Nov 2026). Owner, 28 Nov 2026: he has checked, "
                    "and publishing the records in the combined app is fine."),
        "short": "DCU", "library": "DCU Library",
        "home": "https://dcu.primo.exlibrisgroup.com/discovery/search?vid=353DCU_INST:DCU",  # unverified, as primo
        "snapshot": "Nov 2026",
        "credit": "Catalogue record from DCU Library, with a link back to the record in the library’s own catalogue.",
    },
}


def get(inst):
    """The profile of one institution, with its derived paths."""
    if inst not in INSTITUTIONS:
        raise SystemExit(f"unknown institution {inst!r}; known: {', '.join(sorted(INSTITUTIONS))}")
    p = dict(INSTITUTIONS[inst], id=inst)
    p["state"] = p.get("state_dir") or os.path.join(p["root"], "state")
    p["raw"] = os.path.join(p["root"], "raw")
    p["out"] = os.path.join(p["root"], "out")
    return p


def record_url(inst, mms):
    return INSTITUTIONS[inst]["primo"].format(mms=mms)
