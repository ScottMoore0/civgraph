/**
 * The size of a map label as it is drawn: its lines, broken here and drawn exactly so
 * (map-controller.js, test2.css .maplibre-dom-label), measured on a canvas and remembered. The
 * canvas needs no page layout, so a map of thousands of areas can measure as it moves.
 *
 * Before 16 Dec 2026 the collision box was a guess, 7.5 px a letter up to 158 px. "Westmeath County
 * Council" is drawn on two lines 112 px wide, and the guess kept it off the map for a neighbour it
 * did not touch; at the large text sizes the guess was too small and labels were drawn over others.
 *
 * Pure but for canvasTextMeasure.
 */

/** A label wraps at this width, px, whatever its text size. A longer single word keeps its line. */
export const LABEL_WRAP_PX = 140;
/** The clear space kept between the lines of two labels, px: beside and above or below. */
export const LABEL_GAP_X_PX = 8;
export const LABEL_GAP_Y_PX = 4;
/** Line heights of the name and of the Irish line under it (test2.css has the same). */
const NAME_LINE_HEIGHT = 1.15;
const SECOND_LINE_HEIGHT = 1.1;
/** Labels remembered before the memory starts afresh. */
const REMEMBERED = 20000;

/** The width of a text, px: the name is bold, the Irish line italic. @typedef {(text: string, size: number, second: boolean) => number} MeasureText */
/** A drawn line, px from the label's centre. @typedef {{ half: number, top: number, bottom: number }} LabelRow */
/** @typedef {{ lines: string[], secondLines: string[], secondSize: number, width: number, height: number, rows: LabelRow[] }} LabelLayout */
/** A label on the screen. @typedef {{ x: number, y: number, size: Pick<LabelLayout, 'width' | 'height' | 'rows'> }} PlacedLabel */

/** The text size of the Irish line under a name of this size, px. @param {number} size */
export const secondLineSize = (size) => Math.max(9, Math.round(size * 0.85));

/**
 * A text broken into lines no wider than the limit, after a space, a hyphen, a dash or a slash, as a
 * browser breaks it. Joined, the lines are the text again.
 * @param {string} text
 * @param {(line: string) => number} widthOf
 * @param {number} [limit]
 * @returns {{ lines: string[], widths: number[] }}
 */
export function wrapLabel(text, widthOf, limit = LABEL_WRAP_PX) {
  const whole = widthOf(text);
  if (whole <= limit) return { lines: [text], widths: [whole] };
  /** @type {string[]} */
  const lines = [];
  /** @type {number[]} */
  const widths = [];
  for (const part of text.split(/(?<=\s)(?=\S)|(?<=[^\s][-\u2013/])(?=\p{L})/u)) {
    const last = lines.length - 1;
    const joined = last < 0 ? Infinity : widthOf(lines[last] + part);
    if (joined > limit) {
      lines.push(part);
      widths.push(widthOf(part));
    } else {
      lines[last] += part;
      widths[last] = joined;
    }
  }
  return { lines, widths };
}

/**
 * A layout function that remembers the labels it has measured.
 * @param {MeasureText} measure
 * @returns {(name: string, second: string, size: number) => LabelLayout}
 */
export function createLabelLayout(measure) {
  /** @type {Map<string, LabelLayout>} */
  const known = new Map();
  // A browser draws a run of spaces as one, and none at a line's end.
  const widthOf = (/** @type {string} */ line, /** @type {number} */ size, /** @type {boolean} */ second) => measure(line.replace(/\s+/g, ' ').trim(), size, second);
  return (name, second, size) => {
    const key = `${size}\n${name}\n${second}`;
    const seen = known.get(key);
    if (seen) return seen;
    const secondSize = secondLineSize(size);
    const first = wrapLabel(name, (line) => widthOf(line, size, false));
    const under = second ? wrapLabel(second, (line) => widthOf(line, secondSize, true)) : { lines: [], widths: [] };
    const height = first.lines.length * size * NAME_LINE_HEIGHT + under.lines.length * secondSize * SECOND_LINE_HEIGHT;
    let top = -height / 2;
    const row = (/** @type {number} */ width, /** @type {number} */ lineHeight) => ({ half: width / 2, top, bottom: top += lineHeight });
    const layout = {
      lines: first.lines,
      secondLines: under.lines,
      secondSize,
      width: Math.max(...first.widths, ...under.widths),
      height,
      rows: [...first.widths.map((width) => row(width, size * NAME_LINE_HEIGHT)), ...under.widths.map((width) => row(width, secondSize * SECOND_LINE_HEIGHT))]
    };
    if (known.size >= REMEMBERED) known.clear();
    known.set(key, layout);
    return layout;
  };
}

/**
 * Whether two labels' elements overlap.
 * @param {PlacedLabel} a
 * @param {PlacedLabel} b
 */
export function labelElementsOverlap(a, b) {
  return Math.abs(a.x - b.x) < (a.size.width + b.size.width) / 2
    && Math.abs(a.y - b.y) < (a.size.height + b.size.height) / 2;
}

/**
 * Whether two labels are too close: their elements overlap, or a line of one is within the gap of a
 * line of the other. A short line takes only its own room, so a name may stand beside it.
 * @param {PlacedLabel} a
 * @param {PlacedLabel} b
 */
export function labelsCollide(a, b) {
  const dx = Math.abs(a.x - b.x);
  const dy = b.y - a.y;
  if (dx >= (a.size.width + b.size.width) / 2 + LABEL_GAP_X_PX || Math.abs(dy) >= (a.size.height + b.size.height) / 2 + LABEL_GAP_Y_PX) return false;
  return labelElementsOverlap(a, b) || a.size.rows.some((one) => b.size.rows.some((other) => dx < one.half + other.half + LABEL_GAP_X_PX
    && one.top < other.bottom + dy + LABEL_GAP_Y_PX && one.bottom + LABEL_GAP_Y_PX > other.top + dy));
}

/**
 * The least room any label of a text size takes. Where even this overlaps another label's element,
 * the label need not be measured.
 * @param {number} size
 */
export const leastLabelSize = (size) => ({ width: size * 0.25, height: size * NAME_LINE_HEIGHT, rows: [] });

/**
 * A measurer in the font the map's labels inherit; an estimate where there is no canvas.
 * @param {HTMLElement} container
 * @returns {MeasureText}
 */
export function canvasTextMeasure(container) {
  const context = container.ownerDocument.createElement('canvas').getContext('2d');
  if (!context) return (text, size) => text.length * size * 0.6;
  const family = getComputedStyle(container).fontFamily || 'sans-serif';
  let font = '';
  return (text, size, second) => {
    const wanted = `${second ? 'italic 400' : '700'} ${size}px ${family}`;
    if (wanted !== font) context.font = font = wanted;
    return context.measureText(text).width;
  };
}
