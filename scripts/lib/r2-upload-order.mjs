/**
 * The order an upload of a folder goes up in (scripts/publish/r2-upload-tree.mjs), so that nobody
 * reads a list that names a file which is not there yet: files at new addresses first, then the
 * files that replace a published one, then the lists themselves (index.json and manifest.json, at any
 * depth). The caller finishes one step before the next and stops when a file of a step failed, so
 * a list is only written over files that are all there. Pure: no I/O.
 */

const LISTS = new Set(['index.json', 'manifest.json']);

/** Whether a key is a list of the other files. @param {string} key */
export const isList = (key) => LISTS.has(key.slice(key.lastIndexOf('/') + 1));

/**
 * @template T
 * @typedef {{ name: 'new' | 'changed' | 'lists', items: T[] }} UploadStep
 */

/**
 * The steps, in order; a step with nothing in it is left out.
 * @template T
 * @param {readonly T[]} items
 * @param {(item: T) => string} keyOf        the item's key on the bucket
 * @param {ReadonlySet<string>} published    the keys already there (empty when not known: all count as new)
 * @returns {UploadStep<T>[]}
 */
export function uploadSteps(items, keyOf, published) {
  /** @type {UploadStep<T>[]} */
  const steps = [{ name: 'new', items: [] }, { name: 'changed', items: [] }, { name: 'lists', items: [] }];
  const at = { new: 0, changed: 1, lists: 2 };
  for (const item of items) {
    const key = keyOf(item);
    steps[isList(key) ? at.lists : published.has(key) ? at.changed : at.new]?.items.push(item);
  }
  return steps.filter((s) => s.items.length);
}

/**
 * Upload the steps one after another. `upload` answers the number of files that failed; the first
 * step with a failure is the last one run.
 * @template T
 * @param {readonly UploadStep<T>[]} steps
 * @param {(items: T[], name: string) => Promise<number>} upload
 * @returns {Promise<{ failed: number, notRun: string[] }>}
 */
export async function runSteps(steps, upload) {
  for (const [i, step] of steps.entries()) {
    const failed = await upload(step.items, step.name);
    if (failed) return { failed, notRun: steps.slice(i + 1).map((s) => s.name) };
  }
  return { failed: 0, notRun: [] };
}
