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


def save(model, path):
    torch = _torch()
    torch.save({k: v.cpu() for k, v in model.state_dict().items()}, path)


def load(path):
    torch = _torch()
    m = build_model()
    m.load_state_dict(torch.load(path, map_location='cpu'))
    m.eval()
    return m.to(device())
