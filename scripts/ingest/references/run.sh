#!/usr/bin/env bash
# The whole job in a work folder on a fast disk: run.sh <work folder> <prefix> [--link-only]
# The folder holds copies of text_*.sqlite, catalogue.sqlite, ocr/, svc.sqlite, held-titles.sqlite and the PRONI export.
# --link-only keeps the extraction (<prefix>_0..2.sqlite) and the Open Library scan (ol-hits.sqlite) of an earlier run.
set -e
here="$(cd "$(dirname "$0")" && pwd)"; cd "$1"; run() { python -P -X utf8 "$here/$1" "${@:2}"; }
if [ "$3" != "--link-only" ]; then
  for s in 0 1 2; do run extract.py . "$2_$s.sqlite" "$s" 3 > "$2_$s.log" 2>&1 & done; wait
fi
run build.py . "$2" references.sqlite > build.log 2>&1
run join.py references.sqlite svc.sqlite > join.log 2>&1
run openlib.py references.sqlite ol-hits.sqlite $3 > openlib.log 2>&1
mkdir -p tables; run tables.py references.sqlite tables leads-proposal.jsonl > tables.log 2>&1
run accuracy.py references.sqlite > counts.txt 2>&1
