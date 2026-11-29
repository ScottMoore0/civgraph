#!/usr/bin/env python3
"""A volume's own digit reader (stream w23-townland-census, pass 2): a small convolutional
recurrent network read with CTC over the number-cell images cut by townland_census_grid.py.

Trained per volume (the typeface and the scan are the volume's own) on cells whose reading is
already sure: at first those where both Tesseract passes of the first pass read the same
number and the first pass's row arithmetic held with it; later also the cells of rows the
second pass confirms (row arithmetic and a printed total met). It never reads rules, braces or
footnote marks as digits unless they were labelled so.

The network gives, for every cell, a distribution over digit strings, so any proposed value
can be scored exactly (log P(value | cell image), by the CTC forward pass): candidates from the
best path, from one- and two-digit substitutions, and values proposed by row arithmetic, by a
printed total or by another volume are all weighed on the same scale.

Library use: train(images, labels) -> model; logits(model, images) -> (N, T, C) float16;
score(logits, idx, values) -> log-probs; candidates(logits, idx) -> [(value, logp)].
"""
from __future__ import annotations

import os
import re

T_STEPS = 32
NCLS = 11          # 0 = blank, 1..10 = digits 0..9


def _torch():
    import torch
    torch.set_num_threads(int(os.environ.get('CENSUS_TORCH_THREADS', '6')))
    return torch


def device():
    """'cuda' when CENSUS_TORCH_DEVICE asks for it and a GPU is there, else 'cpu'."""
    torch = _torch()
    want = os.environ.get('CENSUS_TORCH_DEVICE', 'cpu')
    return want if want.startswith('cuda') and torch.cuda.is_available() else 'cpu'


def build_model():
    torch = _torch()
    nn = torch.nn

    class CRNN(nn.Module):
        def __init__(self):
            super().__init__()
            def blk(i, o):
                return [nn.Conv2d(i, o, 3, padding=1), nn.BatchNorm2d(o), nn.ReLU(inplace=True)]
            self.cnn = nn.Sequential(
                *blk(1, 32), nn.MaxPool2d(2),                 # 16 x 64
                *blk(32, 64), nn.MaxPool2d(2),                # 8 x 32
                *blk(64, 96), *blk(96, 96), nn.MaxPool2d((2, 1)),   # 4 x 32
                nn.Conv2d(96, 128, (4, 1)), nn.BatchNorm2d(128), nn.ReLU(inplace=True))
            self.rnn = nn.GRU(128, 64, bidirectional=True, batch_first=True)
            self.out = nn.Linear(128, NCLS)

        def forward(self, x):            # x: N x 1 x 32 x 128
            f = self.cnn(x).squeeze(2).permute(0, 2, 1)    # N x 32 x 128
            f, _ = self.rnn(f)
            return self.out(f)                             # N x T x C (logits)
    return CRNN()


def to_tensor(imgs):
    torch = _torch()
    import numpy as np
    x = (255.0 - imgs.astype(np.float32)) / 255.0
    return torch.from_numpy(x[:, None, :, :])


def augment(imgs, rng):
    """Small shifts, scalings, stroke thinning/thickening and contrast changes."""
    import cv2
    import numpy as np
    out = np.empty_like(imgs)
    for i, im in enumerate(imgs):
        s = rng.uniform(0.9, 1.08)
        dx, dy = rng.uniform(-5, 3), rng.uniform(-2, 2)
        M = np.array([[s, 0, (1 - s) * 128 + dx], [0, s, (1 - s) * 16 + dy]], np.float32)
        a = cv2.warpAffine(im, M, (128, 32), borderValue=255)
        r = rng.random()
        if r < 0.2:
            a = cv2.erode(a, np.ones((2, 2), np.uint8))      # thicker ink (ink is dark)
        elif r < 0.4:
            a = cv2.dilate(a, np.ones((2, 1), np.uint8))     # thinner, broken strokes
        if rng.random() < 0.3:
            a = np.clip(a.astype(np.float32) * rng.uniform(0.85, 1.1) + rng.uniform(-20, 25), 0, 255).astype(np.uint8)
        out[i] = a
    return out


def encode(label):
    return [int(ch) + 1 for ch in label]


def train(imgs, labels, epochs=14, batch=128, init=None, log=None, seed=7):
    """Train on (N x 32 x 128 uint8 images, digit strings; '' = blank or a dot). Returns the
    model (eval mode) and the held-out cell accuracy."""
    import numpy as np
    torch = _torch()
    F = torch.nn.functional
    rng = np.random.default_rng(seed)
    torch.manual_seed(seed)
    n = len(labels)
    idx = rng.permutation(n)
    nval = min(2000, max(1, n // 20))
    val, tr = idx[:nval], idx[nval:]
    dev = device()
    model = build_model()
    if init is not None:
        model.load_state_dict({k: v.cpu() for k, v in init.state_dict().items()})
    model = model.to(dev)
    opt = torch.optim.AdamW(model.parameters(), lr=2e-3, weight_decay=1e-4)
    steps = epochs * max(1, len(tr) // batch)
    sched = torch.optim.lr_scheduler.OneCycleLR(opt, max_lr=2e-3, total_steps=steps)
    step = 0
    for ep in range(epochs):
        model.train()
        perm = rng.permutation(tr)
        tot = 0.0
        for b in range(0, len(perm) - batch + 1, batch):
            bi = perm[b:b + batch]
            x = to_tensor(augment(imgs[bi], rng)).to(dev)
            tg = [encode(labels[i]) for i in bi]
            tl = torch.tensor([len(t) for t in tg], dtype=torch.long)
            flat = torch.tensor([c for t in tg for c in t], dtype=torch.long)
            lp = F.log_softmax(model(x), dim=2).permute(1, 0, 2).cpu()      # T x N x C
            il = torch.full((len(bi),), T_STEPS, dtype=torch.long)
            loss = F.ctc_loss(lp, flat, il, tl, blank=0, zero_infinity=True)
            opt.zero_grad()
            loss.backward()
            opt.step()
            if step < steps - 1:
                sched.step()
            step += 1
            tot += float(loss.detach())
        if log:
            log(f'    epoch {ep + 1}: loss {tot / max(1, len(perm) // batch):.4f}')
    model.eval()
    lg = logits(model, imgs[val])
    acc = float(np.mean([greedy(lg[i]) == labels[j] for i, j in enumerate(val)]))
    return model, acc


def logits(model, imgs, batch=1024):
    """Log-probabilities N x T x C (float16) of every cell."""
    import numpy as np
    torch = _torch()
    out = []
    dev = next(model.parameters()).device
    with torch.no_grad():
        for b in range(0, len(imgs), batch):
            lp = torch.nn.functional.log_softmax(model(to_tensor(imgs[b:b + batch]).to(dev)), dim=2)
            out.append(lp.cpu().numpy().astype(np.float16))
    return np.concatenate(out) if out else np.zeros((0, T_STEPS, NCLS), np.float16)


def greedy(lp):
    """Best-path reading of one cell: a digit string ('' for none)."""
    best = lp.argmax(axis=1)
    s, prev = [], 0
    for c in best:
        c = int(c)
        if c != prev and c != 0:
            s.append(str(c - 1))
        prev = c
    return ''.join(s)


def value_str(v):
    return '' if v == 0 else str(int(v))


def score(lp_all, pairs):
    """Exact log P(value | cell) for [(cell index, value)] (value 0 = blank or a dot)."""
    import numpy as np
    torch = _torch()
    F = torch.nn.functional
    out = np.zeros(len(pairs), np.float32)
    for b in range(0, len(pairs), 4096):
        chunk = pairs[b:b + 4096]
        lp = torch.from_numpy(lp_all[[i for i, _ in chunk]].astype(np.float32)).permute(1, 0, 2)
        tg = [encode(value_str(v)) for _, v in chunk]
        tl = torch.tensor([len(t) for t in tg], dtype=torch.long)
        flat = torch.tensor([c for t in tg for c in t] or [1], dtype=torch.long)
        il = torch.full((len(chunk),), T_STEPS, dtype=torch.long)
        nll = F.ctc_loss(lp, flat if len(flat) else flat[:0], il, tl, blank=0, reduction='none', zero_infinity=False)
        out[b:b + len(chunk)] = -nll.numpy()
    out[~np.isfinite(out)] = -1e4
    return out


SUBST = {'0': '689', '1': '47', '2': '73', '3': '852', '4': '1', '5': '638', '6': '58', '7': '12',
         '8': '3069', '9': '08'}


def proposals(lp):
    """Values worth scoring for one cell: the best path, its one-digit substitutions (any
    digit at the weakest positions, confusables elsewhere), one digit dropped or added at the
    ends, and the second-best symbol at each step."""
    import numpy as np
    g = greedy(lp)
    props = {g}
    if g:
        # per position confidence: the best frame of each emitted symbol
        for i in range(len(g)):
            for d in SUBST.get(g[i], '') + ''.join(str(k) for k in range(10)):
                t = g[:i] + d + g[i + 1:]
                if t and (t[0] != '0' or len(t) == 1):
                    props.add(t)
            t = g[:i] + g[i + 1:]
            props.add(t)
        for d in '123456789':
            props.add(d + g)
        for d in '0123456789':
            props.add(g + d)
    else:
        for d in '123456789':
            props.add(d)
    # the runner-up at each frame
    top2 = np.argsort(-lp.astype(np.float32), axis=1)[:, :2]
    for t in range(lp.shape[0]):
        alt = lp.copy().argmax(axis=1)
        alt[t] = top2[t, 1] if top2[t, 0] == alt[t] else top2[t, 0]
        s, prev = [], 0
        for c in alt:
            c = int(c)
            if c != prev and c != 0:
                s.append(str(c - 1))
            prev = c
        props.add(''.join(s))
    vals = set()
    for p in props:
        if p == '':
            vals.add(0)
        elif len(p) <= 6 and (p[0] != '0' or p == '0'):
            vals.add(int(p))
    return vals


def candidates(lp_all, idxs, keep=6, floor=-14.0):
    """{cell index: [(value, logp)]} best first: the proposals scored exactly, those within
    `floor` nats of the best kept (at most `keep`)."""
    pairs = []
    for i in idxs:
        for v in proposals(lp_all[i]):
            pairs.append((i, v))
    sc = score(lp_all, pairs) if pairs else []
    out = {}
    for (i, v), s in zip(pairs, sc):
        out.setdefault(i, []).append((v, float(s)))
    for i, lst in out.items():
        lst.sort(key=lambda t: -t[1])
        best = lst[0][1]
        out[i] = [t for t in lst if t[1] >= best + floor][:keep]
    return out


LABEL_RE = re.compile(r'^(?:\d{1,3}(?:,\d{3})+|\d{1,6}|\.)$')


def label_text(t):
    """A first-pass reading usable as a training label: '1,234' -> '1234', '.' -> ''."""
    if t is None:
        return None
    t = t.strip()
    if not LABEL_RE.match(t):
        return None
    if t == '.':
        return ''
    return t.replace(',', '')


# Footnote marks (review of 29 Nov 2026). The tables print note marks beside figures: italic
# letters in brackets or bare ('(a) 156', '(b)2,076', 'e 3,824', 'c2,188'), superscript letters
# and figures ('h1', '(a1)'), daggers and asterisks. The digit reader read them as digits
# ('(a) 156' -> 90156, 'e 3,824' -> 23824, '(b)2,076' -> 52076). The figures are lining
# numerals on the row's baseline, all of one height; the marks are not: an italic lower-case
# letter is x-height (0.4-0.7 of a figure), a bracket is a thin stroke taller than a figure that
# reaches below the baseline, a superscript stands clear above the baseline. A mark stands
# apart from the figures (a gap of a fifth of a figure at least) and is never stacked over other
# ink (the pieces of a broken figure are); it stands before the figures, or after them when the
# next column's mark is cut into this cell. It and everything on its far side are whited out
# before the cell is read. Left to the totals and the hand checks: bare ascender letters
# ('b 3,385', a figure's height), daggers (in a shaded cell a figure and its shading make one
# tall blot like a dagger), and cells cut too high or too low or of another type size.
MARKS_VERSION = 5                          # bumped with each change to the filter: cells read before are read again
CELL_H_PX, CELL_U_PX = 32, 32 / 1.5        # cell height; nominal figure height (grid TOP_U + BOT_U)
TOP_FRAC = 1.2 / 1.5                       # the baseline's place in the cell (grid TOP_U / (TOP_U + BOT_U))
SHADED_SPECKS = 12                         # specks (ink of under 8 px) that make a cell shaded


def _components(img, thr=140):
    """Ink components of a cell image: ([(x, y, w, h, area)], their label ids, the label image);
    specks under 8 px are left out."""
    import cv2
    import numpy as np
    ink = (np.asarray(img) < thr).astype(np.uint8)
    n, lab, st, _ = cv2.connectedComponentsWithStats(ink, connectivity=8)
    keep = [i for i in range(1, n) if st[i][4] >= 8 and st[i][3] >= 4]
    return [tuple(int(v) for v in st[i]) for i in keep], keep, lab


def mark_kinds(comps, ink=None):
    """The cell's figures and the marks among its components [(x, y, w, h, area)]: (figure
    indexes, {index: 'bracket' | 'letter' | 'super'}, the figures' baseline, their height).
    ink (the cell's ink as a 0/1 array, specks included): a letter or superscript with other
    ink in its columns within a figure's height is a piece of a broken figure (a 5 whose thin
    flag broke off, an 8 of a light face in pieces), never a mark."""
    import statistics
    U, H = CELL_U_PX, CELL_H_PX
    nb = TOP_FRAC * H
    digit = [i for i, c in enumerate(comps) if 0.8 * U <= c[3] <= 1.17 * U and c[2] >= 0.3 * U and
             abs(c[1] + c[3] - nb) <= 0.2 * U and c[1] > 0 and c[1] + c[3] < H]
    if any(0.75 * U <= c[3] <= 1.17 * U and c[2] >= 0.3 * U and i not in digit for i, c in enumerate(comps)):
        digit = []                  # figures cut by the box or off its baseline: not judged
    base = statistics.median(comps[i][1] + comps[i][3] for i in digit) if digit else nb
    u = statistics.median(comps[i][3] for i in digit) if digit else U

    def stacked(i, min_area):
        c = comps[i]
        for j, d in enumerate(comps):
            if j == i or d[4] < min_area:
                continue
            # over or under it, or interlocked with it: pieces of one broken figure
            if min(c[0] + c[2], d[0] + d[2]) - max(c[0], d[0]) > 0.3 * min(c[2], d[2]):
                return True
        return False

    def crowded(x, w, a):
        """Other ink in the component's columns within a figure's height (specks included):
        the rest of a broken figure (a 5 whose thin flag broke off, an 8 in pieces)."""
        if ink is None:
            return False
        y0, y1 = max(0, int(round(base - 1.1 * u))), min(H, int(round(base + 0.2 * u)))
        return int(ink[y0:y1, max(0, x):x + w].sum()) - a > max(4, 0.15 * a)

    kinds = {}
    for i, (x, y, w, h, a) in enumerate(comps):
        if i in digit or a < 20:
            continue
        bot = y + h
        edge = not digit and (y <= 0 or bot >= H - 1)     # a bracket cut by the box ('(a)' alone)
        if y <= 0 and bot >= H - 1:
            continue                # a column rule through the whole box: the reader knows those
        # (a bracket is a curved stroke, nearly twice as wide as it is thick: the stem of a
        # broken 4 is not, Leitrim 1911 p.45 '48')
        if (h >= 1.1 * u or (edge and h >= 0.95 * u)) and 0.22 * u <= w <= 0.45 * u and a <= 0.17 * u * h and \
                w >= 1.8 * a / h and \
                (bot >= base + 0.12 * u or edge) and not stacked(i, 20):
            kinds[i] = 'bracket'
        elif 0.4 * u <= h <= 0.72 * u and abs(bot - base) <= 0.15 * u and a >= 0.1 * u * u and \
                (w >= 0.42 * u or (w >= 0.3 * u and h >= 0.5 * u)) and not stacked(i, 16) and \
                not crowded(x, w, a):
            kinds[i] = 'letter'
        elif bot <= base - 0.35 * u and y >= base - 1.3 * u and 0.25 * u <= h <= 0.7 * u and w >= 0.2 * u and \
                not stacked(i, 16) and not crowded(x, w, a):
            kinds[i] = 'super'
    return digit, kinds, base, u


def mark_components(comps, ink=None):
    """Indexes of the components of one cell [(x, y, w, h, area)] that are footnote marks and of
    the ink beyond them (see the note above MARKS_VERSION); [] when the cell is left as it is.
    ink: the cell's ink as a 0/1 array (see mark_kinds)."""
    U = CELL_U_PX
    digit, kinds, base, u = mark_kinds(comps, ink)
    if not digit and any(0.75 * U <= c[3] <= 1.17 * U and c[2] >= 0.3 * U for c in comps):
        return []
    if not digit:
        # no figure printed: a bracketed mark ('(a)', '(c)') is whited out; a dot beside it (none)
        # stays, so the cell reads as the dot it prints ('(a) .', Donegal 1911 p.42)
        big = [i for i, c in enumerate(comps) if c[4] >= 30]
        br = sorted((i for i in big if kinds.get(i) == 'bracket'), key=lambda i: comps[i][0])
        rest = [i for i in big if i not in br]
        if len(br) == 2 and 1 <= len(rest) <= 2 and comps[br[1]][0] - comps[br[0]][0] <= 2.6 * U and \
                all(comps[i][3] <= 1.05 * U and comps[i][2] <= 0.9 * U for i in rest) and \
                all(comps[br[0]][0] < comps[i][0] and comps[i][0] + comps[i][2] <= comps[br[1]][0] + 1 for i in rest):
            x0, x1 = comps[br[0]][0], comps[br[1]][0] + comps[br[1]][2]
            return [i for i, c in enumerate(comps) if c[0] >= x0 - 1 and c[0] + c[2] <= x1 + 1]
        return []
    if not kinds:
        return []
    # a figure broken into pieces (a light face, a faint scan) is no place to look for marks: more
    # figure-high pieces that are neither figures nor brackets than whole figures ('3,069' in six
    # pieces, Leitrim 1851 p.14)
    if sum(1 for i, c in enumerate(comps) if c[3] >= 0.6 * u and i not in digit and kinds.get(i) != 'bracket') > len(digit):
        return []
    gap = 0.2 * u

    def clear_right(i):
        """Mark i stands clear of the ink to its right (a bracket may touch: '(b)2,076'; a
        letter or superscript a fifth of a figure off, so a piece of a broken figure beside a
        comma or another piece is no mark)."""
        a = comps[i]
        right = [c for j, c in enumerate(comps) if j != i and c[4] >= 8 and c[0] + c[2] / 2 > a[0] + a[2]]
        if not right:
            return False
        g = min(c[0] for c in right) - (a[0] + a[2])
        return g >= (1 if kinds[i] == 'bracket' else gap)

    drop = set()
    # a bracketed mark: a pair of brackets round one or two figure-high glyphs ('(b)', '(l)')
    br = sorted((i for i in kinds if kinds[i] == 'bracket'), key=lambda i: comps[i][0])
    for o, c in zip(br, br[1:]):
        inner = [j for j in digit if comps[o][0] < comps[j][0] and comps[j][0] + comps[j][2] <= comps[c][0] + 1]
        if 1 <= len(inner) <= 2 and comps[c][0] - comps[o][0] <= 2.6 * u:
            drop |= {i for i, d in enumerate(comps) if comps[o][0] <= d[0] and d[0] + d[2] <= comps[c][0] + comps[c][2]}
    # before the figures: the mark nearest them with figures to its right; figure-high ink
    # before it is part of the mark only inside brackets ('(b)2,076', '(l)', '(a1)')
    # (a superscript alone is no cut: a raised piece of a broken first figure looks the same)
    lead = sorted((i for i in kinds if kinds[i] != 'super' and
                   any(comps[j][0] >= comps[i][0] + comps[i][2] for j in digit)),
                  key=lambda i: comps[i][0] + comps[i][2], reverse=True)
    for m in lead:
        cut = comps[m][0] + comps[m][2]
        if not clear_right(m):
            continue
        left = [j for j in digit if comps[j][0] + comps[j][2] / 2 < cut]
        if left:
            opening = [i for i in kinds if kinds[i] == 'bracket' and i != m and
                       comps[i][0] + comps[i][2] <= min(comps[j][0] for j in left) + 1]
            if kinds[m] != 'bracket' or not opening or len(left) > 2:
                continue
        drop |= {i for i, c in enumerate(comps) if c[0] + c[2] / 2 < cut}
        break
    opened = [i for i in drop if kinds.get(i) == 'bracket']
    if len(opened) % 2 == 1:
        # an opening bracket whose closing one was not found: it printed into the letter before it
        # ('(f)349': 'f)' in one tall piece), which is left before the first figure; figure-high
        # pieces there may be a broken first figure and stay, and a closed bracket ('(c)3,978')
        # leaves nothing of the mark behind (a tall '3,' with its comma is a figure)
        first = min((comps[j][0] for j in digit if j not in drop), default=None)
        if first is not None:
            tall = {i for i, c in enumerate(comps) if i not in digit and c[0] + c[2] <= first + 1 and
                    (c[3] > 1.17 * u or kinds.get(i) == 'bracket')}
            drop |= tall
            if tall:
                # and what stands inside it, before that closing piece ('(c) 26': the c)
                close = max(comps[i][0] for i in tall)
                drop |= {i for i, c in enumerate(comps) if i not in digit and c[0] + c[2] <= close + 1}
    kept = [j for j in digit if j not in drop]
    if not kept:
        # only a bracketed mark: whited out, so the cell reads as the rest of its ink ('.')
        return sorted(drop) if drop and len(drop) < len(comps) and             all(comps[i][3] < 0.5 * u for i in range(len(comps)) if i not in drop) else []
    # after the figures: only a bracket (the next column's bracketed mark, or a piece of a
    # rule) cut into this cell; letters there are too like the pieces of a broken last figure
    d1 = max(comps[j][0] + comps[j][2] for j in kept)
    # (clear of the last figure and standing above the figures' tops: a 1 with a speck under it is
    # as tall and thin, Fermanagh 1851 p.13 '11')
    top = min(comps[j][1] for j in kept)
    trail = [i for i in kinds if i not in drop and kinds[i] == 'bracket' and comps[i][0] >= d1 + 0.3 * u
             and comps[i][1] <= top - 2]
    if trail:
        cut = min(comps[i][0] for i in trail)
        drop |= {i for i, c in enumerate(comps) if c[0] + c[2] / 2 > cut}
    return sorted(drop)


def strip_marks(img):
    """A cell image with its footnote marks whited out (the image itself when it has none). A
    shaded cell (a dithered scan's background: a dozen specks or more) is left as it is: there
    clots of the shading look like marks."""
    import numpy as np
    comps, ids, lab = _components(img)
    if int(lab.max()) - len(ids) >= SHADED_SPECKS:
        return img
    drop = mark_components(comps, (np.asarray(img) < 140).astype(np.uint8))
    if not drop:
        return img
    out = np.array(img, copy=True)
    # with the grey edge of each stroke (anti-aliasing): a faint outline left behind is read as
    # a figure ('(d)' alone had been read 7 and '(a) .' 4)
    import cv2
    mask = np.isin(lab, [ids[i] for i in drop]).astype(np.uint8)
    mask = cv2.dilate(mask, np.ones((3, 3), np.uint8), iterations=2).astype(bool)
    keep = np.isin(lab, [ids[i] for i in range(len(ids)) if i not in drop])
    out[mask & ~keep & (out >= 140) | np.isin(lab, [ids[i] for i in drop])] = 255
    return out


def strip_marks_all(imgs):
    """strip_marks over a stack of cells -> (new stack, number of cells changed)."""
    import numpy as np
    out = np.array(imgs, copy=True)
    n = 0
    for i in range(len(out)):
        s = strip_marks(out[i])
        if s is not out[i] and not np.array_equal(s, out[i]):
            out[i] = s
            n += 1
    return out, n


def save(model, path):
    torch = _torch()
    torch.save({k: v.cpu() for k, v in model.state_dict().items()}, path)


def load(path):
    torch = _torch()
    m = build_model()
    m.load_state_dict(torch.load(path, map_location='cpu'))
    m.eval()
    return m.to(device())
