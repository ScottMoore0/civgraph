/**
 * Which map area a result belongs to. An area's name does not tell it apart: Victoria is a ward of
 * Belfast and of Newtownards (both in County Down), Dromore a county electoral division of Down and
 * of Tyrone. Joined by name, a result painted, outlined and hatched every area of that name, and
 * a click on any of them opened the first one's results (owner, 29 Nov 2026). So the map joins
 * results to areas by the tiles' feature id (the layer's promoteId) wherever it knows it, and by
 * name only where the name is the area's alone.
 *
 * Two joins live here:
 * - the grouped pre-1973 Northern Ireland local years (render/metadata/ni-local/<year>.json,
 *   scripts/build/build-ni-local-grouped.mjs): each area of a level is an item with its key `k`
 *   (the address names it) and, where the boundary layer has one, the tiles' `id`
 *   (data/elections/ni-local/layer-features.json); the level says which property holds it
 *   (`idProperty`);
 * - one election's results (scripts/build/build-test2-election-manifest.mjs): a result is painted
 *   by its own feature's label (never by an alias, which is another property's value: its county,
 *   say), and a result whose feature shares its label with another area of the map
 *   (`featureNameShared`) by its feature ids instead.
 *
 * Pure: no DOM, no map. MapLibre expressions are built as plain arrays.
 */

/**
 * An area of a grouped year's level: its key, label, tiles' feature id and anything else.
 * @typedef {{ k: string, l?: unknown, id?: string, [field: string]: unknown }} JoinItem
 */
/**
 * A level as the join reads it: the label property, the properties its key joins, and the tiles' id property.
 * @typedef {{ labelProperty?: string | null, keyProps?: unknown, idProperty?: string | null }} JoinLevel
 */
/**
 * A boundary feature as the year build reads it (data/elections/ni-local/layer-features.json).
 * @typedef {{ label: string, key?: string, id?: string, district?: string, county?: string }} KeyedFeature
 */

/**
 * A feature id as the tiles' property reads through `to-string`: 182 and 182.0 are both "182".
 * @param {unknown} value
 * @returns {string}
 */
export function featureIdText(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  const text = String(value).trim();
  return /^-?\d+\.0+$/.test(text) ? text.replace(/\.0+$/, '') : text;
}

/**
 * The key each feature of a boundary layer is addressed by: its key (or label), qualified where
 * another feature has the same one, by its district, else its county, else its id, whichever
 * tells the features of that key apart ("VICTORIA|DOWN|Belfast County Borough",
 * "VICTORIA|DOWN|Newtownards Urban District"). A key only one feature has is left as it was, so
 * the addresses of those areas do not change.
 * @param {KeyedFeature[]} features
 * @returns {string[]}
 */
export function qualifiedAreaKeys(features) {
  const base = features.map((feature) => String(feature.key || feature.label || ''));
  /** @type {Map<string, number[]>} */
  const groups = new Map();
  base.forEach((key, index) => groups.set(key, [...(groups.get(key) || []), index]));
  const keys = [...base];
  for (const [key, indexes] of groups) {
    if (indexes.length < 2 || !key) continue;
    /** @param {(feature: KeyedFeature) => unknown} pick */
    const tells = (pick) => {
      const values = indexes.map((index) => String(pick(/** @type {KeyedFeature} */ (features[index])) || ''));
      return values.every(Boolean) && new Set(values).size === values.length ? values : null;
    };
    const qualifiers = tells((feature) => feature.district)
      || tells((feature) => feature.county)
      || tells((feature) => feature.id)
      || indexes.map((index) => String(index));
    indexes.forEach((index, at) => { keys[index] = `${key}|${qualifiers[at]}`; });
  }
  return keys;
}

/**
 * Whether a level's areas are joined by the tiles' feature id (else by key or label).
 * @param {JoinLevel | null | undefined} level
 * @param {JoinItem[]} items
 */
export function joinsById(level, items) {
  return Boolean(level?.idProperty) && items.every((item) => featureIdText(item.id));
}

/**
 * The expression a level's features are matched on: the tiles' id, else the key properties joined
 * with '|', else the label.
 * @param {JoinLevel | null | undefined} level
 * @param {JoinItem[]} items
 * @returns {unknown[]}
 */
export function areaMatchInput(level, items) {
  if (joinsById(level, items)) return ['to-string', ['get', /** @type {string} */ (level?.idProperty)]];
  if (Array.isArray(level?.keyProps) && level.keyProps.length > 1) {
    /** @type {unknown[]} */
    const parts = [];
    level.keyProps.forEach((prop, index) => {
      if (index) parts.push('|');
      parts.push(['coalesce', ['to-string', ['get', prop]], '']);
    });
    return ['concat', ...parts];
  }
  return ['to-string', ['get', level?.labelProperty || 'name']];
}

/**
 * The value an item's feature gives the match input.
 * @param {JoinItem} item
 * @param {boolean} byId
 */
function itemMatchValue(item, byId) {
  return byId ? featureIdText(item.id) : String(item.k || '');
}

/**
 * The paint of a level: each item's colour, opacity and outline, matched on its feature alone, and
 * the values of the hatched ones. An item no area answers to adds nothing.
 * @template {JoinItem} I
 * @param {JoinLevel | null | undefined} level
 * @param {I[]} items
 * @param {(item: I) => { colour: unknown, opacity: unknown }} styleFor
 * @param {{ fill: unknown, opacity: unknown, stroke: unknown, matchedStroke: unknown, hatched?: (item: I) => boolean }} fallbacks
 */
export function areaStyleExpressions(level, items, styleFor, fallbacks) {
  const byId = joinsById(level, items);
  const input = areaMatchInput(level, items);
  /** @type {unknown[]} */ const colours = [];
  /** @type {unknown[]} */ const opacities = [];
  /** @type {unknown[]} */ const strokes = [];
  /** @type {string[]} */ const hatched = [];
  const seen = new Set();
  for (const item of items) {
    const value = itemMatchValue(item, byId);
    if (!value || seen.has(value)) continue;
    seen.add(value);
    const style = styleFor(item);
    colours.push(value, style.colour);
    opacities.push(value, style.opacity);
    strokes.push(value, fallbacks.matchedStroke);
    if (fallbacks.hatched?.(item)) hatched.push(value);
  }
  /**
   * @param {unknown[]} pairs
   * @param {unknown} fallback
   */
  const match = (pairs, fallback) => (pairs.length ? ['match', input, ...pairs, fallback] : fallback);
  return {
    input,
    fill: match(colours, fallbacks.fill),
    opacity: match(opacities, fallbacks.opacity),
    stroke: match(strokes, fallbacks.stroke),
    hatched
  };
}

/**
 * The value a clicked or hovered feature gives the level's join: its id, else its key, else its label.
 * @param {JoinLevel | null | undefined} level
 * @param {JoinItem[]} items
 * @param {Record<string, unknown> | null | undefined} properties
 * @param {unknown} [fallbackName]
 */
export function featureJoinValue(level, items, properties, fallbackName = '') {
  const props = properties || {};
  if (joinsById(level, items)) return featureIdText(props[/** @type {string} */ (level?.idProperty)]);
  if (Array.isArray(level?.keyProps) && level.keyProps.length > 1) {
    return level.keyProps.map((prop) => String(props[prop] ?? '')).join('|');
  }
  const label = level?.labelProperty ? props[level.labelProperty] : undefined;
  return String(label ?? fallbackName ?? '');
}

/**
 * The item of a clicked or hovered feature: the one with its id (else its key or label); null if none.
 * @template {JoinItem} I
 * @param {JoinLevel | null | undefined} level
 * @param {I[]} items
 * @param {Record<string, unknown> | null | undefined} properties
 * @param {unknown} [fallbackName]
 * @returns {I | null}
 */
export function itemForFeature(level, items, properties, fallbackName = '') {
  const value = featureJoinValue(level, items, properties, fallbackName);
  if (!value) return null;
  if (joinsById(level, items)) return items.find((item) => featureIdText(item.id) === value) || null;
  return items.find((item) => item.k === value || item.l === value) || null;
}

/**
 * The item an address names: by its key; an address written before same-keyed areas were told
 * apart ("VICTORIA|DOWN") names the first of them; else by its label.
 * @template {JoinItem} I
 * @param {I[]} items
 * @param {unknown} key
 * @returns {I | null}
 */
export function itemByAddressKey(items, key) {
  const wanted = String(key || '');
  if (!wanted) return null;
  return items.find((item) => item.k === wanted)
    || items.find((item) => String(item.k || '').startsWith(`${wanted}|`))
    || items.find((item) => item.l === wanted)
    || null;
}

// ------------------------------------------------------------------ one election's results

/**
 * A result as the join reads it (a bundle result, scripts/build/build-test2-election-manifest.mjs).
 * @typedef {{
 *   constituency?: unknown, matchName?: unknown, featureName?: unknown, featureNames?: unknown[],
 *   featureMatches?: Array<{ id?: unknown, name?: unknown } | null | undefined>,
 *   featureId?: unknown, featureIds?: unknown[], featureNameShared?: boolean, paintNames?: unknown[],
 *   localBody?: unknown, council?: unknown
 * }} JoinResult
 */

/**
 * The labels a result's own features carry, as the tiles hold them: the matched features' names
 * (and any names a caller sets in paintNames, as the council rows do), never their aliases.
 * @param {JoinResult} result
 * @returns {string[]}
 */
export function resultOwnLabels(result) {
  const labels = [
    ...(result.featureMatches || []).map((match) => match?.name),
    result.matchName,
    result.featureName,
    ...(result.featureNames || []),
    ...(result.paintNames || [])
  ];
  const seen = new Set();
  return labels.map((label) => String(label ?? '').trim()).filter((label) => {
    // Exactly as written: a map's match is exact, so a label that differs only in its spacing
    // ("NEWRY and  MOURNE" on lgd-1984) or case is another key.
    if (!label || seen.has(label)) return false;
    seen.add(label);
    return true;
  });
}

/**
 * The keys a result's area is followed by from one election to another (the trend chart): its own
 * labels and its name, within its council where it has one ("belfast::victoria"), never an alias
 * (a county would find the first area of that county in every election).
 * Each name whole first, with what its brackets hold ("Dublin North (East)"), then as `normalize`
 * leaves it without them, unless another of the election's areas (`sharedKeys`) is left the same.
 * @param {JoinResult} result
 * @param {(value: unknown) => string} normalize
 * @param {Set<string>} [shared]
 * @returns {string[]}
 */
export function resultAreaKeys(result, normalize, shared = new Set()) {
  const scope = normalize(result.localBody || result.council || '');
  const keyed = (/** @type {unknown[]} */ names) => names.map(normalize).filter(Boolean).map((name) => (scope ? `${scope}::${name}` : name));
  const names = [...resultOwnLabels(result), result.constituency];
  const whole = keyed(names.map((name) => String(name ?? '').replace(/[()]/g, ' ')));
  return [...new Set([...whole, ...keyed(names).filter((key) => !shared.has(key))])];
}

/**
 * The keys that areas of an election with different names are left with once the brackets go.
 * @param {JoinResult[]} results
 * @param {(value: unknown) => string} normalize
 */
export function sharedAreaKeys(results, normalize) {
  /** @type {Map<string, string>} */
  const names = new Map();
  /** @type {Set<string>} */
  const shared = new Set();
  for (const result of results) {
    const name = String(result.constituency ?? '');
    for (const key of resultAreaKeys(result, normalize)) {
      if (names.has(key) && names.get(key) !== name) shared.add(key);
      names.set(key, name);
    }
  }
  return shared;
}

/**
 * The tiles' ids of a result's features (featureIds, featureMatches' ids, featureId).
 * @param {JoinResult} result
 * @returns {string[]}
 */
export function resultFeatureIds(result) {
  const ids = [
    ...(result.featureIds || []),
    ...(result.featureMatches || []).map((match) => match?.id),
    result.featureId
  ].map(featureIdText).filter(Boolean);
  return [...new Set(ids)];
}

/**
 * Mark the results whose features share their label with another feature of the map
 * (featureNameShared: true), so the map joins them by id: a label the tiles give two features
 * would paint both. `items` are the map's whole feature index ({ id, name }), not only the areas
 * the election covers, since the map draws them all. Returns how many were marked.
 * @param {JoinResult[]} results
 * @param {Array<{ id?: unknown, name?: unknown }> | null | undefined} items
 */
export function markSharedFeatureNames(results, items) {
  /** @type {Map<string, Set<string>>} */
  const idsByName = new Map();
  for (const item of items || []) {
    const name = String(item?.name ?? '').trim();
    if (!name) continue;
    if (!idsByName.has(name)) idsByName.set(name, new Set());
    /** @type {Set<string>} */ (idsByName.get(name)).add(featureIdText(item?.id));
  }
  let marked = 0;
  for (const result of results || []) {
    const own = new Set(resultFeatureIds(result));
    if (!own.size) continue;
    const shared = resultOwnLabels(result).some((label) => [...(idsByName.get(label) || [])].some((id) => !own.has(id)));
    if (shared) {
      result.featureNameShared = true;
      marked += 1;
    }
  }
  return marked;
}

/**
 * Whether a result is joined to its areas by id: its feature shares its label with another area of
 * the map, so the label alone would paint both.
 * @param {JoinResult} result
 * @param {string | null | undefined} idProperty
 */
export function joinsResultById(result, idProperty) {
  return Boolean(result.featureNameShared && idProperty && resultFeatureIds(result).length);
}

// Some source geometries carry stray trailing whitespace in the label attribute
// — e.g. the dail-2013 constituency tiles store "Cavan-Monaghan (4)\n", with a
// newline baked into MAX_CON_NA. MapLibre `match` is exact-equality and the
// vector tiles serve the value verbatim, but our result labels are trimmed, so
// the polluted feature never matches and falls through to the pale unmatched
// fill. MapLibre has no trim() to normalise the input, so instead we emit the
// clean label plus a few trailing-whitespace variants as extra match keys. This
// stays on the safe (key) side — an unmatched variant just leaves the status
// quo, it can never break the whole expression the way a malformed input
// transform could. The real data lives in the FGB/PMTiles and should be trimmed
// at intake; this keeps the map correct until that regeneration happens.
/** @param {unknown} label */
export function matchLabelWhitespaceVariants(label) {
  const base = String(label ?? '');
  if (!base) return [base];
  return [base, `${base}\n`, `${base}\r\n`, `${base}\r`, `${base} `];
}

/**
 * The join options of one election's paint (resultMatchExpression): its features' label and id,
 * the labels' whitespace variants, and on a council map (`councils`) every council row, matched
 * whatever its case: the council maps before 2014 print their names in capitals ("DUNGANNON" on
 * lgd-1972, lgd-1984 and lgd-1993) where the results name the council ("Dungannon"), so their
 * District view drew no party colour (owner, 22 Dec 2026, B19).
 * @param {unknown} labelInput
 * @param {string | null | undefined} idProperty
 * @param {boolean} councils
 */
export function resultPaintOptions(labelInput, idProperty, councils) {
  return {
    labelInput,
    idProperty,
    labelVariants: matchLabelWhitespaceVariants,
    include: (/** @type {JoinResult} */ result) => councils || Boolean(/** @type {{ matched?: unknown }} */ (result).matched),
    ignoreCase: councils
  };
}

/**
 * The paint of one election's results: a value for each result, matched on its features' own
 * labels, or on their ids where a label is shared (with the map's id property); results whose
 * label is shared and whose ids are not known are left out rather than paint another area too.
 * `ignoreCase` matches the labels whatever their case: a council map's tiles print its names in
 * capitals ("DUNGANNON") where the results name the council ("Dungannon").
 * @template F
 * @param {JoinResult[]} results
 * @param {(result: JoinResult) => unknown} valueForResult
 * @param {F} fallback
 * @param {{ labelInput: unknown, idProperty?: string | null | undefined, labelVariants?: (label: string) => string[], include?: (result: JoinResult) => boolean, ignoreCase?: boolean }} options
 * @returns {F | unknown[]}
 */
export function resultMatchExpression(results, valueForResult, fallback, options) {
  /** @type {unknown[]} */ const labels = [];
  /** @type {unknown[]} */ const ids = [];
  const seenLabels = new Set();
  const seenIds = new Set();
  const variants = options.labelVariants || ((label) => [label]);
  for (const result of results || []) {
    if (options.include && !options.include(result)) continue;
    if (joinsResultById(result, options.idProperty)) {
      for (const id of resultFeatureIds(result)) {
        if (seenIds.has(id)) continue;
        seenIds.add(id);
        ids.push(id, valueForResult(result));
      }
      continue;
    }
    if (result.featureNameShared) continue;
    for (const baseLabel of resultOwnLabels(result)) {
      for (const variant of variants(baseLabel)) {
        const label = options.ignoreCase ? variant.toUpperCase() : variant;
        if (seenLabels.has(label)) continue;
        seenLabels.add(label);
        labels.push(label, valueForResult(result));
      }
    }
  }
  const input = options.ignoreCase ? ['upcase', ['to-string', options.labelInput]] : ['to-string', options.labelInput];
  const byLabel = labels.length ? ['match', input, ...labels, fallback] : fallback;
  if (!ids.length) return byLabel;
  return ['match', ['to-string', ['get', /** @type {string} */ (options.idProperty)]], ...ids, byLabel];
}

/**
 * The result of a clicked or hovered feature: by its id first (the results joined by id), then, among
 * the results whose label is theirs alone, by its label exactly as the tiles print it, then by that
 * label or the contest's name as `normalize` (the caller's name key) reads them. That key drops what
 * is in brackets, all that tells "Dublin North (East)" from "Dublin North (Central)" on the Dail maps
 * of 1947 to 1974: a key two differently labelled areas have finds neither.
 * @template {JoinResult} R
 * @param {R[]} results
 * @param {{ idProperty?: string | null, properties?: Record<string, unknown> | null, featureId?: unknown, names: unknown[], normalize: (value: unknown) => string }} feature
 * @returns {R | null}
 */
export function resultForFeature(results, feature) {
  const id = featureIdText(feature.idProperty ? feature.properties?.[feature.idProperty] : undefined) || featureIdText(feature.featureId);
  if (id) {
    const byId = results.find((result) => joinsResultById(result, feature.idProperty) && resultFeatureIds(result).includes(id));
    if (byId) return byId;
  }
  const own = results.filter((result) => !result.featureNameShared);
  const exact = (/** @type {unknown} */ value) => String(value ?? '').trim();
  /** @type {Array<[(value: unknown) => string, (result: R) => unknown[]]>} */
  const passes = [
    [exact, resultOwnLabels],
    [feature.normalize, resultOwnLabels],
    [feature.normalize, (result) => [result.constituency]],
  ];
  for (const [keyOf, labelsOf] of passes) {
    /** The result each key finds, with the label it has there. @type {Map<string, { result: R | null, label: string }>} */
    const byName = new Map();
    for (const result of own) {
      for (const name of labelsOf(result)) {
        const key = keyOf(name);
        if (!key) continue;
        const at = byName.get(key);
        // Two contests of one area (a ward's alderman and its councillors) have one label: the first.
        if (!at) byName.set(key, { result, label: exact(name) });
        else if (at.result !== result && at.label !== exact(name)) at.result = null;
      }
    }
    for (const name of feature.names) {
      const found = byName.get(keyOf(name))?.result;
      if (found) return found;
    }
  }
  return null;
}
