#!/usr/bin/env python3
"""OCR the Dail 'Election Results and Transfer of Votes' volumes (1973-97) to word-box TSVs.

The volumes are image-only scans held outside the repository (--pdf-dir; see
import_dail_count_sheets.py for where they came from). Three passes, each cached per page under
--cache and skipped when its file exists:

  page     tesseract on the whole page (psm 6), 300 dpi: words grouped in text lines
  sparse   tesseract sparse text (psm 11): finds rows the page pass drops
  refined  every figure-like word of the page pass read again from an enlarged, thresholded
           crop, one line of digits only: the old-style figures of the 1970s-80s volumes are
           misread far less this way

The portrait volumes (1992, 1997) print the tables turned; their pages are turned upright.

  python scripts/ingest/oireachtas/dail_sheets_ocr.py [--pdf-dir D] [--cache C] [--jobs N] [vol ...]
"""
from __future__ import annotations

import argparse
import io
import os
import re
import shutil
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from dail_sheets_volumes import VOLUMES, DEFAULT_CACHE, DEFAULT_PDF_DIR  # noqa: E402

# Tesseract 5: TESSERACT names the program when it is not on the PATH.
TESSERACT = os.environ.get('TESSERACT') or shutil.which('tesseract') or 'tesseract'
DIGITS = '--psm 7 -c tessedit_char_whitelist=0123456789,+-'


def _page_image(pdf: str, pno: int, turned: bool):
    import fitz  # PyMuPDF
    from PIL import Image
    pix = fitz.open(pdf)[pno].get_pixmap(dpi=300, colorspace=fitz.csGRAY)
    img = Image.open(io.BytesIO(pix.tobytes('png')))
    return img.rotate(-90, expand=True) if turned else img


def _ocr_pass(args):
    kind, pdf, pno, turned, out = args
    if os.path.exists(out):
        return out
    import pytesseract
    pytesseract.pytesseract.tesseract_cmd = TESSERACT
    img = _page_image(pdf, pno, turned)
    tsv = pytesseract.image_to_data(img, config='--psm 6' if kind == 'page' else '--psm 11')
    os.makedirs(os.path.dirname(out), exist_ok=True)
    with open(out, 'w', encoding='utf-8', newline='\n') as fh:
        fh.write(f'# size {img.width} {img.height}\n')
        fh.write(tsv)
    return out


def _refine(args):
    pdf, pno, turned, src, out = args
    if os.path.exists(out) or not os.path.exists(src):
        return out
    import pytesseract
    from PIL import Image, ImageOps
    pytesseract.pytesseract.tesseract_cmd = TESSERACT
    with open(src, encoding='utf-8') as fh:
        head = fh.readline()
        body = fh.read().splitlines()
    hdr = body[0].split('\t')
    rows = [r.split('\t') for r in body[1:]]
    ix = {k: i for i, k in enumerate(hdr)}
    img = _page_image(pdf, pno, turned)
    for r in rows:
        if len(r) < len(hdr) or r[ix['level']] != '5':
            continue
        t = r[ix['text']].strip()
        x, y, w, h = (int(r[ix[k]]) for k in ('left', 'top', 'width', 'height'))
        if not re.search(r'\d', t) or x < img.width * 0.12 or h > 120:
            continue
        crop = img.crop((max(0, x - 8), max(0, y - 8), x + w + 8, y + h + 8))
        crop = crop.resize((crop.width * 3, crop.height * 3), Image.LANCZOS).point(lambda v: 255 if v > 150 else 0)
        try:
            s = pytesseract.image_to_string(ImageOps.expand(crop, 20, fill=255), config=DIGITS).strip().replace(' ', '')
        except Exception:  # a crop tesseract cannot take keeps the page reading
            continue
        if re.search(r'\d', s):
            r[ix['text']] = s
    os.makedirs(os.path.dirname(out), exist_ok=True)
    with open(out, 'w', encoding='utf-8', newline='\n') as fh:
        fh.write(head)
        fh.write('\t'.join(hdr) + '\n')
        for r in rows:
            fh.write('\t'.join(r) + '\n')
    return out


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--pdf-dir', default=DEFAULT_PDF_DIR)
    ap.add_argument('--cache', default=DEFAULT_CACHE)
    ap.add_argument('--jobs', type=int, default=6)
    ap.add_argument('vols', nargs='*', default=list(VOLUMES))
    a = ap.parse_args()
    if not a.pdf_dir:
        ap.error('name the folder holding the volumes: --pdf-dir or DAIL_SHEETS_PDF_DIR')
    import fitz
    page_jobs, refine_jobs = [], []
    for vol in a.vols:
        v = VOLUMES[vol]
        pdf = os.path.join(a.pdf_dir, v['file'])
        turned = v['layout'] == 'B'
        for pno in range(fitz.open(pdf).page_count):
            for kind in ('page', 'sparse'):
                page_jobs.append((kind, pdf, pno, turned, os.path.join(a.cache, kind, vol, f'p{pno:03d}.tsv')))
            refine_jobs.append((pdf, pno, turned, os.path.join(a.cache, 'page', vol, f'p{pno:03d}.tsv'),
                                os.path.join(a.cache, 'refined', vol, f'p{pno:03d}.tsv')))
    with ProcessPoolExecutor(a.jobs) as ex:
        for n, _ in enumerate(ex.map(_ocr_pass, page_jobs)):
            if n % 100 == 0:
                print(f'ocr {n}/{len(page_jobs)}', flush=True)
        for n, _ in enumerate(ex.map(_refine, refine_jobs)):
            if n % 100 == 0:
                print(f'refine {n}/{len(refine_jobs)}', flush=True)
    print('done')


if __name__ == '__main__':
    main()
