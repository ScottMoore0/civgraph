/**
 * The two contact forms, Report a mistake and Submission (Phelim Birch's forms, owner approval
 * 18 Dec 2026): their button opens the reader's own email program with a message to the site
 * owner already written from the answers. Nothing is sent to or stored by the site.
 *
 * Pure: no DOM. The page script (site/assets/pages/js/mailto-form.js) reads the fields and calls
 * these; tests/unit/mailto-form.test.mjs holds them.
 */

/**
 * One answer of a form, as the message lists it.
 * @typedef {{ label: string, value: string }} FormAnswer
 */

/**
 * A field's label as the message names it: the label without its "(required)" or "(optional)"
 * marker, which is for the reader of the form, not of the message.
 * @param {string} label
 * @returns {string}
 */
export function answerLabel(label) {
  return String(label).replace(/\s+/g, ' ').replace(/\s*\((required|optional)\)\s*/gi, ' ').trim();
}

/**
 * The message body: each answered field, its label on one line and the answer below, a blank line
 * between fields. Unanswered optional fields are left out.
 * @param {readonly FormAnswer[]} answers
 * @returns {string}
 */
export function messageBody(answers) {
  return answers
    .map((a) => ({ label: answerLabel(a.label), value: String(a.value ?? '').replace(/\r\n?/g, '\n').trim() }))
    .filter((a) => a.value)
    .map((a) => `${a.label}\n${a.value}`)
    .join('\n\n');
}

/**
 * A mailto: address with the subject and body filled in. Encoded with encodeURIComponent, so a
 * space is %20 (not +, which mail programs show as a plus) and a line break %0A.
 * @param {string} to  one address
 * @param {string} subject
 * @param {readonly FormAnswer[]} answers
 * @returns {string}
 */
export function mailtoHref(to, subject, answers) {
  if (!/^[^\s@?&]+@[^\s@?&]+$/.test(to)) throw new Error(`mailtoHref(): not one email address: ${to}`);
  return `mailto:${to}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(messageBody(answers))}`;
}

/**
 * Whether a field that is shown only for some choices of another field ("Only shown if 'Map' is
 * selected for submission type") is shown for this choice.
 * @param {string | null | undefined} showFor  the choices it is shown for, separated by "|"; empty
 *   or missing: always shown
 * @param {string} choice  the other field's current value
 * @returns {boolean}
 */
export function fieldShown(showFor, choice) {
  if (!showFor) return true;
  const want = showFor.split('|').map((s) => s.trim().toLowerCase()).filter(Boolean);
  return want.includes(String(choice || '').trim().toLowerCase());
}
