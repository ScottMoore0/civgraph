"""Which townland of the site's map a place in the census returns is: the rule, pure (history_returns.py reads the files).

A place is joined to a townland only when all of this holds:
  - the townland lies in the division the place is filed under, on the map (an exact name may be just over its edge);
  - the names are the same, or a slip apart (a letter or two of the name) with print not against it, and the word that tells two townlands of one
    name apart is the same: East and West, Upper and Lower, More and Beg are never a slip;
  - no other place has the better claim to the townland, and no other townland to the place.
A name further off is taken only where the people are the number print gives the townland.
"X Town" is not the townland X, nor is an X with the people print gives the town. Several places are added together only where they are parts of one townland: the same name
in its divisions, or the name with a word (Derryreel West) that no townland of the map has. Where print gives the
townland's people and one part alone fits it, and all together do not, that part alone is the townland.
"""
import re
from collections import defaultdict
from difflib import SequenceMatcher

# The words that tell townlands of one name apart, by what is written for them.
WORDS = {'NORTH': 'N', 'NTH': 'N', 'N': 'N', 'SOUTH': 'S', 'STH': 'S', 'S': 'S', 'EAST': 'E', 'E': 'E', 'WEST': 'W', 'W': 'W',
         'UPPER': 'UPR', 'UPR': 'UPR', 'UP': 'UPR', 'LOWER': 'LWR', 'LWR': 'LWR', 'LR': 'LWR', 'MIDDLE': 'MID', 'MID': 'MID',
         'GREAT': 'BIG', 'BIG': 'BIG', 'LITTLE': 'LITTLE', 'SMALL': 'LITTLE', 'MORE': 'MORE', 'BEG': 'BEG', 'OUTER': 'OUT', 'INNER': 'IN',
         'GLEBE': 'GLEBE', 'DEMESNE': 'DEMESNE', 'DEMESENE': 'DEMESNE', 'ISLAND': 'ISLAND', 'COMMONS': 'COMMONS', 'COMMON': 'COMMONS', 'MOUNTAIN': 'MOUNTAIN', 'QUARTER': 'QUARTER',
         '1ST': '1', '2ND': '2', '3RD': '3', '4TH': '4', '5TH': '5', '6TH': '6', '7TH': '7', '1': '1', '2': '2', '3': '3', '4': '4', 'I': '1', 'II': '2', 'III': '3', 'IV': '4'}
# Words that number the parts of one townland, or only say what it is.
NUMBERING = {'1', '2', '3', '4', '5', '6', '7', 'ISLAND'}
FILING = re.compile(r"\b(part of|pts?\.? of|parts?|pts?|rural|urban|in ?boundary|division|div|nos?|remainder of|including .*)\b\.?", re.I)
TOWN = re.compile(r'\S.*[\s,(](town|village|city)\b\W*$', re.I)
USUAL = (3, .1)  # people, share: how far a count is from print for a tenth of the townlands or fewer


class Name:
    """A place's name as compared: its letters, and its telling words apart from them."""

    def __init__(self, text):
        text = FILING.sub(' ', re.sub(r"['’`]", '', text.replace('&', ' and '))).upper()
        tokens = re.findall(r'[A-Z0-9]+', re.sub(r'\bST\b', 'SAINT', text))
        told = [WORDS[t] for t in tokens if t in WORDS]
        core = [t for t in tokens if t not in WORDS]
        # A name of nothing else ("Glebe", "Commons North") keeps its first word.
        if not core and tokens:
            core, told = tokens[:1], told[1:]
        self.core, self.told = ''.join(core), tuple(sorted(told))
        self.whole = ''.join(tokens)


def readings(text):
    """A name and, for "A or B" and "A (B)", each of its names."""
    parts = [p for p in re.split(r'\bor\b|\balias\b|[()]', text, flags=re.I) if len(re.sub(r'\W', '', p)) > 2 and p.strip().upper() not in WORDS]
    return [Name(text), *(Name(p) for p in parts if len(parts) > 1)]


def slips(a, b, most):
    """The letters changed, added or dropped between two names, or most + 1 when more than that."""
    if abs(len(a) - len(b)) > most:
        return most + 1
    row = list(range(len(b) + 1))
    for i, x in enumerate(a, 1):
        last, row[0] = row[0], i
        for j, y in enumerate(b, 1):
            last, row[j] = row[j], min(row[j] + 1, row[j - 1] + 1, last + (x != y))
        if min(row) > most:
            return most + 1
    return row[-1]


def distance(place, townland):
    """0 the same name; 1, 2 slips; None another name. Both are lists of readings."""
    best = None
    for i, a in enumerate(place):
        for j, b in enumerate(townland):
            if a.whole == b.whole:
                n = 0
            elif place[0].told != townland[0].told or not a.core or not b.core:
                continue
            else:
                most = 0 if min(len(a.core), len(b.core)) < 5 else 1 if min(len(a.core), len(b.core)) < 8 else 2
                n = slips(a.core, b.core, most)
                if n > most:
                    continue
            n += .5 * (i > 0) + .5 * (j > 0)  # one of two names is a little less than the name
            best = n if best is None else min(best, n)
    return best


def part_of(place, townland):
    """Whether the place is the townland's name with a telling word more: Derryreel West of Derryreel."""
    return any(a.core == b.core and len(a.core) > 3 and set(b.told) < set(a.told) for a in place[:1] for b in townland[:1])


def alike(a, b, people):
    """Whether one name may be a misreading of the other, once print has the very number: the fewer the people, the liker."""
    return (a.told == b.told or not a.told or not b.told) and SequenceMatcher(None, a.core, b.core).ratio() >= (.6 if people >= 15 else .75)


def fits(count, print_):
    return abs(count - print_) <= max(USUAL[0], USUAL[1] * print_)


def join(places, townlands, printed, towns=()):
    """{place: townland id} for one county and census.
    places     {key: (name, division codes, people)}
    townlands  {id: (name, codes it lies in, codes just over the edge)}
    printed    {id: people}, print that is confirmed
    towns      {(division code, letters of the name): people} of the towns and villages print counts by themselves: the part
               in each division, and under '' the whole"""
    towns = dict(towns)
    lies = defaultdict(set)
    for tid, (_, inside, beside) in townlands.items():
        for code in (*inside, *beside):
            lies[code].add(tid)
    names = {tid: readings(name) for tid, (name, *_) in townlands.items()}
    said = {key: readings(name) for key, (name, *_) in places.items()}

    beside_a_town = {(tuple(codes), town_key(name)) for name, codes, _ in places.values() if TOWN.match(name)}

    def named_town(key):
        return bool(TOWN.match(places[key][0]))

    def counted_as_town(key, tid=None):
        """An X with the people print gives the town X, alone or with the townland X's, and no "X Town" beside it."""
        _, codes, people = places[key]
        if (tuple(codes), said[key][0].whole) in beside_a_town or tid in printed and fits(people, printed[tid]):
            return False
        counts = [towns[c, said[key][0].whole] for c in (*codes, '') if (c, said[key][0].whole) in towns]
        return any(people == n or tid in printed and (fits(people, n) or fits(people, n + printed[tid])) for n in counts)

    def town(key):
        return named_town(key) or counted_as_town(key)

    def is_exact(key, tid):
        return said[key][0].whole == names[tid][0].whole

    both = set()
    offers = defaultdict(dict)  # place -> {townland: (distance, edge, print disagrees)}
    for key, (_, codes, people) in places.items():
        for tid in {t for c in codes for t in lies.get(c, ())}:
            if named_town(key) and not is_exact(key, tid) or counted_as_town(key, tid):
                continue
            n = distance(said[key], names[tid])
            edge = not set(codes) & set(townlands[tid][1])
            against = tid in printed and not fits(people, printed[tid])
            if n is None or n and (edge or against):
                continue
            offers[key][tid] = (n, edge, against or tid not in printed)
    # One place with just the people of two townlands of its name, and neither has a place of its own: the archive files
    # them together, and the count is neither's.
    named = defaultdict(list)
    for key, offer in offers.items():
        for tid, (n, _, _) in offer.items():
            if not n and tid in printed:
                named[tid].append(key)
    for key in list(offers):
        people = places[key][2]
        two = [tid for tid, keys in named.items() if keys == [key] and printed[tid]]
        if len(two) > 1 and people not in {printed[t] for t in two} and any(people == printed[a] + printed[b] for a in two for b in two if a < b):
            del offers[key]
            both.add(key)
    claims = defaultdict(dict)
    for key, offer in offers.items():
        best = min(offer.values())
        first = [tid for tid, v in offer.items() if v == best]
        if len(first) == 1:
            claims[first[0]][key] = best
    out = {}
    for tid, claim in claims.items():
        nearest = min(n for n, _, _ in claim.values())
        # An exact name leaves a slip nothing; two slips alike are two places, and print says which.
        same = [key for key, (n, _, _) in claim.items() if n == nearest]
        spelled = {said[key][0].whole for key in same}
        if nearest and len(spelled) > 1:
            same = [key for key in same if tid in printed and places[key][2] == printed[tid]]
            if len({said[key][0].whole for key in same}) != 1:
                continue
        out.update(dict.fromkeys(same, tid))
    # Parts: the name with a telling word that no townland near it has.
    whole = {(said[key][0].core, said[key][0].told) for key in out}
    for key, (_, codes, _) in places.items():
        if key in out or key in offers or key in both or town(key):
            continue
        near = [tid for tid in {t for c in codes for t in lies.get(c, ())} if set(codes) & set(townlands[tid][1])]
        if any(b.core == said[key][0].core and b.told == said[key][0].told for tid in near for b in names[tid]) or (said[key][0].core, said[key][0].told) in whole:
            continue
        of = [tid for tid in near if part_of(said[key], names[tid])]
        siblings = [tid for tid in near if names[tid][0].core == said[key][0].core]
        numbered = [tid for tid in of if set(said[key][0].told) - set(names[tid][0].told) <= NUMBERING]
        if len(numbered) > 1:
            numbered = [tid for tid in numbered if tid in printed and fits(places[key][2], printed[tid])]
        if numbered:
            of, siblings = numbered, numbered
        if len(of) == 1 and len(siblings) == 1:
            out[key] = of[0]
    # Print decides between a townland's parts and one of them.
    held = defaultdict(list)
    for key, tid in out.items():
        held[tid].append(key)
    for tid, keys in held.items():
        if tid not in printed:
            continue
        off = {k: abs(places[k][2] - printed[tid]) for k in keys}
        whole_off = abs(sum(places[k][2] for k in keys) - printed[tid])
        if len(keys) > 1 and whole_off:
            best = min(off.values())
            nearest = [k for k in keys if off[k] == best]
            if len(nearest) == 1 and (not best or not fits(printed[tid] + whole_off, printed[tid]) and fits(places[nearest[0]][2], printed[tid])):
                for k in set(keys) - set(nearest):
                    del out[k]
        elif len(keys) == 1 and not fits(places[keys[0]][2], printed[tid]):
            # One part of a townland whose rest is counted with a town: neither is the townland.
            if any(k not in out and said[k][0].whole == said[keys[0]][0].whole and set(places[k][1]) & set(places[keys[0]][1]) for k in places):
                del out[keys[0]]
    # A name further off, by print: the townland's very number, and nothing else in the division with it.
    taken = set(out.values())
    far = defaultdict(list)
    for key, (_, codes, people) in places.items():
        if key in out or key in both or town(key) or not people:
            continue
        a = said[key][0]
        for tid in {t for c in codes for t in lies.get(c, ())} - taken:
            b = names[tid][0]
            if tid in printed and printed[tid] == people and set(codes) & set(townlands[tid][1]) and (alike(a, b, people) or a.core == b.core and people >= 15):
                far[key].append(tid)
    asked = defaultdict(list)
    for key, tids in far.items():
        for tid in tids:
            asked[tid].append(key)
    out.update({key: tids[0] for key, tids in far.items() if len(tids) == 1 and len(asked[tids[0]]) == 1})
    # The rest of a townland, filed under a like name: with it the townland has the very number print gives.
    held = defaultdict(int)
    for key, tid in out.items():
        held[tid] += places[key][2]
    rest = defaultdict(list)
    for key, (_, codes, people) in places.items():
        if key in out or key in both or named_town(key) or not people:
            continue
        for tid in {t for c in codes for t in lies.get(c, ())} & set(held):
            if printed.get(tid) == held[tid] + people and alike(said[key][0], names[tid][0], people):
                rest[key].append(tid)
    asked = [tid for tids in rest.values() for tid in tids]
    out.update({key: tids[0] for key, tids in rest.items() if len(tids) == 1 and asked.count(tids[0]) == 1})
    # An exact name outside the division, by print: the only townland of the county with that name and number of people.
    taken = set(out.values())
    called, left = defaultdict(list), defaultdict(list)
    for tid in townlands:
        if printed.get(tid):
            called[names[tid][0].whole, printed[tid]].append(tid)
    for key, (_, _, people) in places.items():
        left[said[key][0].whole, people].append(key)
    out.update({keys[0]: called[what][0] for what, keys in left.items()
                if len(keys) == 1 and keys[0] not in out and keys[0] not in both and len(called.get(what, ())) == 1 and called[what][0] not in taken and not town(keys[0])})
    return out


def town_key(name):
    """The letters of a town's name as print gives it: "Crumlin Town" is CRUMLIN."""
    return Name(re.sub(r'\W+(town|village|city)\b.*$', '', name, flags=re.I)).whole
