"""Where the inputs that stay outside this repository are: a JSON file named by REFERENCES_SETTINGS. A missing entry is None,
and the step that would use it is left out. Keys: heldMap, holdings, typedLists, openScans, leads, leaveOut, openLibraryDump."""
import json, os
_F = os.environ.get("REFERENCES_SETTINGS"); _S = json.load(open(_F, encoding="utf8")) if _F else {}
def setting(name): return _S.get(name)
