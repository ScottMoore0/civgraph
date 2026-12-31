"""Count sheets of the Republic's local elections (1999 to 2019), read by word position from
the text layer of the Department's results books.

A sheet is a ruled table: a row for each candidate, then "Non-transferable papers not effective" and
TOTAL, and a column for each count. A cell holds the transfer and, under it, the running total. The
text order of the page mixes the columns, so each word is placed by its position between the rules.
Some books print the tables sideways; load() turns them into the reading frame. Figures are copied as
printed, never worked out; check() then follows every row and column.

Only the table, the heading figures and the list of members elected are read. The books' lists of
candidates with home addresses are never read.
"""
import re

import pymupdf


def load(page):
    """words and ruled lines in the reading frame of the table's text"""
    d=page.get_text('rawdict',flags=pymupdf.TEXT_PRESERVE_WHITESPACE|pymupdf.TEXT_MEDIABOX_CLIP)
    dirs={}
    spans=[]
    for b in d['blocks']:
        for l in b.get('lines',[]):
            dr=(round(l['dir'][0]),round(l['dir'][1]))
            n=sum(len(s['chars']) for s in l['spans'])
            dirs[dr]=dirs.get(dr,0)+n
            for s in l['spans']: spans.append((dr,s))
    if not dirs: return None
    main=max(dirs,key=dirs.get)
    W,H=page.cropbox.width,page.cropbox.height
    def tr(x,y):
        if main==(1,0): return x,y
        if main==(0,-1): return H-y,x      # text runs up the page
        if main==(0,1): return y,W-x       # text runs down
        return W-x,H-y
    def box(b):
        a=tr(b[0],b[1]);c=tr(b[2],b[3])
        return min(a[0],c[0]),min(a[1],c[1]),max(a[0],c[0]),max(a[1],c[1])
    words=[]
    for dr,s in spans:
        if dr!=main:
            words.append(dict(t=''.join(c['c'] for c in s['chars']).strip(),rot=True,b=box(s['bbox']),c=s['color'],f=s['font'])) ; continue
        cur=None
        for c in s['chars']:
            if c['c'].isspace() or c['c']=='\xa0': cur=None; continue
            bb=box(c['bbox'])
            if cur is None or bb[0]-cur['b'][2]>3.5:
                cur=dict(t='',rot=False,b=list(bb),c=s['color'],f=s['font']); words.append(cur)
            cur['t']+=c['c']; b=cur['b']
            b[0]=min(b[0],bb[0]);b[1]=min(b[1],bb[1]);b[2]=max(b[2],bb[2]);b[3]=max(b[3],bb[3])
    words=[w for w in words if w['t']]
    hl,vl=[],[]
    for g in page.get_drawings():
        for it in g['items']:
            if it[0]=='l': r=box((it[1].x,it[1].y,it[2].x,it[2].y))
            elif it[0]=='re': r=box(tuple(it[1]))
            else: continue
            w,h=r[2]-r[0],r[3]-r[1]
            if h<2 and w>3: hl.append(((r[1]+r[3])/2,r[0],r[2]))
            elif w<2 and h>3: vl.append(((r[0]+r[2])/2,r[1],r[3]))
            elif it[0]=='re' and w>3 and h>3 and g.get('type')!='f':
                hl+= [(r[1],r[0],r[2]),(r[3],r[0],r[2])]; vl+=[(r[0],r[1],r[3]),(r[2],r[1],r[3])]
    return dict(words=words,h=hl,v=vl,dir=main,fn=page.number+1)
ORD='First Second Third Fourth Fifth Sixth Seventh Eighth Ninth Tenth Eleventh Twelfth Thirteenth Fourteenth Fifteenth Sixteenth Seventeenth Eighteenth Nineteenth Twentieth Twenty-First Twenty-Second Twenty-Third Twenty-Fourth Twenty-Fifth Twenty-Sixth Twenty-Seventh'.split()
OI={o.lower():i+1 for i,o in enumerate(ORD)}
OI.update({'eight':8,'fourteeth':14,'twelvth':12,'eigth':8,'nineth':9,'thirteeth':13,'twelth':12,'fith':5,'fifthteenth':15})
cx=lambda w:(w['b'][0]+w['b'][2])/2
cy=lambda w:(w['b'][1]+w['b'][3])/2
def lines(ws,tol=3.5):
    out=[]
    for w in sorted(ws,key=cy):
        if out and abs(cy(w)-out[-1][0])<tol: out[-1][1].append(w)
        else: out.append([cy(w),[w]])
    return [(y,sorted(l,key=lambda w:w['b'][0])) for y,l in out]
txt=lambda l:' '.join(w['t'] for w in l)
def cluster(v,t=2.6):
    out=[]
    for x in sorted(v):
        if out and x-out[-1][-1]<t: out[-1].append(x)
        else: out.append([x])
    return [sum(c)/len(c) for c in out]
def heads(ws):
    """count headings: ordinal word(s) with 'Count' just below"""
    counts=[w for w in ws if re.fullmatch(r'coun(?:t[ys]?)?',w['t'],re.I)]
    res=[]
    for w in ws:
        t=w['t'].lower().strip()
        if t=='twenty' or t=='twenty-' or t=='twenty–':
            nxt=[v for v in ws if v is not w and v['t'].lower() in OI and OI[v['t'].lower()]<10 and abs(cx(v)-cx(w))<35 and -3<cy(v)-cy(w)<13]
            if not nxt: continue
            n=20+OI[nxt[0]['t'].lower()]; c=nxt[0]; nxt[0]['used']=1; x=(cx(w)+cx(c))/2 if abs(cy(w)-cy(c))<3 else cx(w)
        elif t in OI: n=OI[t]; c=w; x=cx(w)
        else: continue
        if w.get('used'): continue
        below=[v for v in counts if abs(cx(v)-x)<30 and 3<cy(v)-cy(c)<21 or (abs(cy(v)-cy(c))<3 and 0<v['b'][0]-c['b'][2]<8)]
        if below: res.append((n,x,cy(below[0])))
    res=[r for r in res if not (r[0]<10 and any(q[0]==20+r[0] and abs(q[1]-r[1])<20 for q in res))]
    return sorted(res)
def hrules(L,x0,x1):
    """y of rules covering most of x0..x1"""
    cl=[]
    for h in sorted(L['h']):
        if h[2]<x0 or h[1]>x1: continue
        if cl and h[0]-cl[-1][0][-1]<2.6: cl[-1][0].append(h[0]); cl[-1][1].append(h)
        else: cl.append(([h[0]],[h]))
    out=[]
    for ys,hs in cl:
        iv=sorted((max(h[1],x0),min(h[2],x1)) for h in hs); cov=0; e=x0
        for a,b in iv:
            a=max(a,e)
            if b>a: cov+=b-a; e=b
        if cov>.55*(x1-x0): out.append(sum(ys)/len(ys))
    return out
num=lambda s:int(re.sub(r'[,.\s]','',s))
def cell(ws):
    """(transfer, total, problem) of the words in one cell"""
    ls=[re.sub(r'\s+','',txt(l)).replace('–','-').replace('−','-').replace('‑','-').strip('`') for y,l in lines(ws,3.0)]
    if not ls: return None,None,'empty'
    ok=all(re.fullmatch(r'[+-]?[\d,.]*',s) for s in ls)
    if not ok or len(ls)>2: return None,None,'odd:'+'|'.join(ls)
    tot=ls[-1]
    if len(ls)==1:
        if tot=='-': return 0,0,None
        if tot[0] in '+-' and tot[1:]: return (num(tot[1:])*(-1 if tot[0]=='-' else 1)),None,'transfer only:'+tot
        return None,num(tot),None
    a=0 if ls[0] in '+-' else num(ls[0]); b=0 if tot in '+-' else num(tot)
    if ls[0][0] not in '+-' : return a,b,'unsigned transfer:'+'|'.join(ls)
    if tot[0] in '+-' and len(tot)>1: return a,b,'signed total:'+'|'.join(ls)
    return a,b,None
def parse(pdf, year, row_counts=None):
    """every count sheet of a results book, its cells as printed; row_counts: the number of candidates on a page
    whose heading misprints it or sets it apart"""
    doc=pymupdf.open(pdf); contests=[]; cur=None
    for pg in doc:
        L=load(pg)
        if not L: continue
        ws=[w for w in L['words'] if not w['rot']]
        ls=lines(ws); T='\n'.join(txt(l) for _,l in ls)
        m=re.search(r'NAMES\s+OF\s+CANDIDATES\s*\(?\s*[`´]?\s*(\d+)\s*\(?\s*No',T)
        if pg.number+1 in (row_counts or {}): m=[None,row_counts[pg.number+1]]
        hd=heads(ws)
        if not hd:
            if cur and re.search('TOTAL ELECTORATE',T,re.I) and not m:
                cur['extra'].append((pg.number+1,T))
            continue
        # one heading may have "Count" a line lower than the rest (South-East Inner City, 1999)
        hy=sorted(h[2] for h in hd)[len(hd)//2]; first=hd[0][0]; hd=sorted(hd,key=lambda h:h[1])
        if m and cur and first!=1 and int(m[1])==cur['n']: m=None   # the table continued, names printed again
        if m:
            cur=dict(year=year,page=pg.number+1,pages=[pg.number+1],n=int(m[1]),cells={},issues=[],desc={},totals={},extra=[],names=None,meta={},elected=[],title=None); contests.append(cur)
            hn=[w for w in ws if w['t']=='NAMES']
        elif cur: cur['pages'].append(pg.number+1)
        else: continue
        n=cur['n']; P=pg.number+1
        fx=hd[0][1]-12; lx=hd[-1][1]+12
        hr=[r for r in hrules(L,fx,lx) if r>hy+3]
        rows=hr[-(n+3):]
        tw=[w for w in ws if w['t']=='TOTAL' and cy(w)>hy+30]
        if len(rows)<n+3: cur['issues'].append(f'p{P}: {len(hr)} rules for {n} candidates'); continue
        # text above the table
        top=[w for w in ws if cy(w)<hy-12]
        for yy,l in lines(top):
            t=txt(l)
            for k,rx in dict(electorate='TOTAL ELECTORATE',spoiled='INVALID BALLOT(?: PAPERS)?',valid_poll='VALID POLL',seats='NUMBER OF SEATS',quota='QUOTA').items():
                mm=re.search(rx+r'\s*:?\s*([\d,.]+)',t,re.I)
                if mm: cur['meta'][k]=num(mm[1])
        # a figure printed a little off its label's line
        for k,last in dict(electorate='ELECTORATE',spoiled='PAPERS',valid_poll='POLL',seats='SEATS',quota='QUOTA').items():
            for lw in [w for w in top if w['t'].upper()==last] if k not in cur['meta'] else []:
                near=[w for w in top if re.fullmatch(r'[\d,]+',w['t']) and w['b'][0]>lw['b'][2] and abs(cy(w)-cy(lw))<6]
                if near: cur['meta'][k]=num(min(near,key=lambda w:w['b'][0])['t'])
        eh=[w for w in top if w['t'].upper()=='ELECTED']
        lab=[w for w in top if w['t'].upper()=='ELECTORATE']
        if eh or lab:
            # the list is right of the box of figures, under its heading (one sheet has no heading: Stranorlar, 1999)
            vx=max([w['b'][2] for w in top if lab and re.fullmatch(r'[\d,]+',w['t']) and w['b'][0]>lab[0]['b'][2] and cy(w)>cy(lab[0])-4] or [0 if eh else 1e9])
            ey=cy(eh[-1])+4 if eh else 0
            for yy,l in lines([w for w in top if cy(w)>ey and w['b'][0]>vx+2]):
                # split at wide gaps (two columns of names)
                seg=[[l[0]]]
                for a,b in zip(l,l[1:]):
                    g=b['b'][0]-a['b'][2]
                    if g>14 or g>5.5 and a['t'][-1]==')': seg.append([])
                    seg[-1].append(b)
                for s in seg: cur['elected'].append((P,s[0]['b'][0],yy,txt(s)))
        if m:
            tt=[txt(l) for _,l in lines([w for w in top if (not eh) or w['b'][2]<(lab[0]['b'][0] if lab else 1e9)-30])]
            cur['title']=tt
        cols=[h[1] for h in hd]
        vr=cluster([v[0] for v in L['v'] if v[1]<rows[-1]-5 and v[2]>rows[0]+3])
        gap=min([b-a for a,b in zip(cols,cols[1:])] or [80])
        def colof(x):
            i=min(range(len(cols)),key=lambda i:abs(cols[i]-x)); return i
        bounds=[]
        for a,b in zip(cols,cols[1:]):
            c=[v for v in vr if a+5<v<b-5]; bounds.append(c[0] if len(c)>=1 and max(c)-min(c)<6 else (a+b)/2)
        left=[v for v in vr if v<cols[0]-5]; left=max(left) if left else cols[0]-35
        body=[w for w in ws if rows[0]-1<cy(w)<rows[-1]+1]
        grid={}; names={}
        for w in body:
            r=sum(1 for q in rows[1:-1] if cy(w)>q)
            if cx(w)<left: names.setdefault(r,[]).append(w); continue
            c=sum(1 for b in bounds if cx(w)>b)
            grid.setdefault((r,hd[c][0]),[]).append(w)
        if m:
            cur['names']=[ ' '.join(txt(l) for _,l in lines([w for w in names.get(r,[]) if w['t'] not in 'MF' or len(w['t'])>1 or cx(w)<left-32])) for r in range(n+2)]
            cur['green']=[any(w['c'] not in(0,0xffffff) for w in names.get(r,[])) for r in range(n+2)]
            cur['gender']=[ [w['t'] for w in names.get(r,[]) if w['t'] in('M','F') and cx(w)>=left-32] for r in range(n)]
        for (k,x,_) in hd:
            i=[h[0] for h in hd].index(k)
            lo=bounds[i-1] if i else left; hi=bounds[i] if i<len(bounds) else 1e9
            cur['desc'][k]=' '.join(txt(l) for _,l in lines([w for w in ws if hy+3<cy(w)<rows[0] and lo<cx(w)<hi]))
            for r in range(n+2):
                cur['cells'][(r,k)]=cell(grid.get((r,k),[])) + (P,)
    return contests
def check(c):
    """list of problems, and the totals by candidate"""
    n=c['n']; pr=list(c['issues']); K=max([k for _,k in c['cells']] or [0])
    if not K: return pr+['no cells'],None,None,0
    have={k for _,k in c['cells']}
    if have!=set(range(1,K+1)): pr.append(f'counts found {sorted(have)}')
    if not c['names'] or not re.match(r'T\s?OTAL',c['names'][n+1] or '',re.I): pr.append(f'last row is not TOTAL: {c["names"] and c["names"][n:]}')
    if not c['names'] or not re.match('Non.?transferable',c['names'][n] or '',re.I): pr.append('no NT row')
    M=c['meta']
    for k in('electorate','spoiled','valid_poll','seats','quota'):
        if k not in M: pr.append('no '+k)
    tab=[[None]*(K+1) for _ in range(n+1)]
    for k in range(1,K+1):
        s=0;ts=0
        for r in range(n+1):
            x=c['cells'].get((r,k))
            if not x: continue
            t,v,e,P=x
            prev=tab[r][k-1] if k>1 else None
            if e and e.startswith('transfer only:-') and prev and t==-prev: v,e=0,None; c.setdefault('notes',[]).append(f'c{k} {r}: no dash under {t}')
            if e=='empty' and k>1 and prev==0 and any((c['cells'].get((r,q)) or (0,))[0] for q in range(2,k)): v,t,e=0,0,None
            if k==1 and v is None and e is None: v=0
            if e:
                pr.append(f'c{k} r{r} {e}')
            tab[r][k]=v
            if k>1 and v is not None and tab[r][k-1] is not None:
                d=v-tab[r][k-1]
                if d!=(t or 0): pr.append(f'c{k} {c["names"][r] if c["names"] else r}: {tab[r][k-1]} {t:+d} -> {v}' if t is not None else f'c{k} {c["names"][r]}: {tab[r][k-1]} -> {v}, no transfer printed')
                ts+=t or 0
            s+=v or 0
        if 'valid_poll' in M and s!=M['valid_poll']: pr.append(f'c{k} sums to {s}, valid poll {M["valid_poll"]}')
        if ts: pr.append(f'c{k} transfers sum to {ts:+d}')
        tt=c['cells'].get((n+1,k))
        if tt and tt[1]!=M.get('valid_poll'): pr.append(f'c{k} TOTAL printed {tt[1]} {tt[2] or ""}, valid poll {M.get("valid_poll")}')
    if 'quota' in M and 'seats' in M and 'valid_poll' in M and M['quota']!=M['valid_poll']//(M['seats']+1)+1: pr.append(f'quota {M["quota"]}, Droop {M["valid_poll"]//(M["seats"]+1)+1}')
    return pr,tab,K,n
