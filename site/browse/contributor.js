// Browse's contributor tools: sign-in status, the edit form, the inline editor and the submission;
// moved verbatim from browse.js (refactor R8c, 5 Dec 2026).
import { CONTRIBUTOR_SUBMISSION, settle, SUBMISSION_STATUS_CLASS } from './state-machines.js';
import { escapeHtml } from '../pkg/core/src/html.js';
import { announce, els, present, state } from './context.js';
import { escapeAttr } from './util.js';
/**
 * @typedef {import('./browse-types.js').UiElement} UiElement
 * @typedef {import('./browse-types.js').BrowseItem} BrowseItem
 * @typedef {import('./browse-types.js').Json} Json
 * @typedef {import('./browse-types.js').ContributorAuth} ContributorAuth
 * @typedef {import('./browse-types.js').EditField} EditField
 * @typedef {import('./browse-types.js').ContributorSchema} ContributorSchema
 * @typedef {import('./browse-types.js').PatchValue} PatchValue
 */
/**
 * @template {Event} [E=Event]
 * @typedef {import('./browse-types.js').ElementEvent<E>} ElementEvent
 */

/**
 * Work out who is signed in.
 *
 * TWO endpoints, and the second one is the load-bearing one.
 *
 * /_api/auth/status sits OUTSIDE the Cloudflare Access application (which covers
 * only `_api/contributions`, so that this page stays public). Access therefore
 * never injects the identity header into it, and it reports authenticated:false
 * for everyone -- including a signed-in contributor. Consulting it alone made
 * the panel show "Log in" immediately after a successful sign-in.
 *
 * /_api/contributions/whoami is inside the application, so it can see the
 * identity. An anonymous visitor gets an opaque redirect to the Access login
 * instead, which is the normal case and not an error -- hence redirect:'manual'
 * rather than letting fetch follow it into a cross-origin failure.
 */
export async function refreshAuth() {
  // Public baseline: gives the login/logout URLs and works signed out.
  try {
    const response = await fetch('/_api/auth/status', { credentials: 'same-origin' });
    if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
    const data = await response.json();
    state.auth = data.auth || { authenticated: false, allowed: false };
  } catch {
    state.auth = { authenticated: false, allowed: false, loginUrl: '/_api/contributions/login?return=%2Fbrowse%2F' };
  }

  // Then ask the endpoint that can actually see an Access identity.
  try {
    const response = await fetch('/_api/contributions/whoami', {
      credentials: 'same-origin',
      redirect: 'manual',
    });
    if (response.ok) {
      const data = await response.json();
      if (data?.auth) state.auth = { ...state.auth, ...data.auth };
    }
  } catch {
    // Not signed in, or Access is not configured. Keep the public baseline.
  }

  renderContributorPanel();
}

export function renderContributorPanel() {
  if (!els.contributorPanel) return;
  /** @type {Partial<ContributorAuth>} */
  const auth = state.auth || {};
  // Titles are not headings: the panel came before the page's h1, so every page's outline
  // opened on "Contributor".
  els.contributorPanel.classList.toggle('contributor-panel--signed-out', !auth.allowed && !auth.authenticated);
  els.contributorPanel.hidden = false;
  if (auth.allowed) {
    els.contributorPanel.innerHTML = `
      <p class="contributor-panel__title">Contributor</p>
      <p class="contributor-panel__body">Logged in as <span class="contributor-panel__email">${escapeHtml(auth.email || 'contributor')}</span>.</p>
      <div class="contributor-panel__actions">
        <button type="button" class="contributor-btn contributor-btn--primary" data-contributor-action="submit-map">Submit map</button>
        <a class="contributor-btn" href="${escapeAttr(auth.logoutUrl || '/cdn-cgi/access/logout')}">Log out</a>
      </div>
    `;
    return;
  }
  if (auth.authenticated && !auth.allowed) {
    els.contributorPanel.innerHTML = `
      <p class="contributor-panel__title">Contributor</p>
      <p class="contributor-panel__body">Logged in as <span class="contributor-panel__email">${escapeHtml(auth.email || 'unknown')}</span>, but this account is not in the contributor allowlist.</p>
      <div class="contributor-panel__actions">
        <a class="contributor-btn" href="${escapeAttr(auth.logoutUrl || '/cdn-cgi/access/logout')}">Log out</a>
      </div>
    `;
    return;
  }
  // Signed out, the line is shown only to contributors: on an address carrying ?contribute,
  // and from then on in that browser. Shown to every visitor it led the public to a sign-in
  // page on a Cloudflare Access domain they cannot use, which reads as phishing (QA 2026-11-11,
  // M14). It was a boxed "Log in" above the sections before that.
  if (!contributorLinkWanted()) {
    els.contributorPanel.innerHTML = '';
    els.contributorPanel.hidden = true;
    return;
  }
  els.contributorPanel.hidden = false;
  els.contributorPanel.innerHTML = `
    <p class="contributor-panel__body">Contributors can propose corrections and new maps. <a href="${escapeAttr(contributorLoginUrl())}" data-contributor-login>Contributor log in</a></p>
  `;
}

const CONTRIBUTOR_FLAG = 'civgraph.contributor';

/** Whether to offer the signed-out contributor sign-in: ?contribute in the address, remembered. */
function contributorLinkWanted() {
  let wanted = false;
  try { wanted = new URLSearchParams(location.search).has('contribute'); } catch { /* old browser */ }
  try {
    if (wanted) localStorage.setItem(CONTRIBUTOR_FLAG, '1');
    else wanted = localStorage.getItem(CONTRIBUTOR_FLAG) === '1';
  } catch { /* private mode: the address alone decides */ }
  return wanted;
}

/** The sign-in link, returning to the page the reader is on rather than always to /browse/. */
export function contributorLoginUrl() {
  const here = `${location.pathname}${location.search}${location.hash}`;
  return `/_api/contributions/login?return=${encodeURIComponent(here)}`;
}

/**
 * @param {string | undefined} action
 */
export function handleContributorAction(action) {
  if (action === 'submit-map') {
    openMapSubmissionForm();
    return;
  }
  if (action === 'edit-current') {
    if (!state.currentDetail) return;
    openEditSubmissionForm(state.currentDetail.type, state.currentDetail.item);
  }
}

/**
 * The edit form: every editable field, showing its CURRENT value, edited in place.
 *
 * The first version asked the contributor to pick a field from a dropdown and
 * type its new value into an empty box. That is a poor way to correct a record:
 * you cannot see what the value is now, so you cannot tell whether it is already
 * right, and proposing three corrections meant three separate rows.
 *
 * Showing the record as a form makes the current state visible, which is most of
 * what a corrector needs, and makes the change an ordinary edit. Only fields the
 * contributor actually altered are submitted -- the patch is a DIFF against the
 * values loaded here, not a dump of the form. That also means a form left open
 * while the record changes underneath cannot silently re-assert stale values for
 * fields nobody touched.
 * @param {string} type
 * @param {BrowseItem} item
 */
async function openEditSubmissionForm(type, item) {
  const entityType = entityTypeForBrowseType(type);
  const entityId = item['id'] || item['key'] || item['slug'] || item['title'];
  state.contributorForm.to('metadata-edit');
  state.editBaseline = null;
  els.contributorModalTitle.textContent = `Propose edit: ${item['title'] || entityId}`;
  // Guard first: replacing a dirty form for another record would silently throw
  // away someone's work. Offer the choice inline rather than with a browser
  // dialog, which blocks the page and is worse than the problem.
  if (isEditorDirty() && state.editEntityId && state.editEntityId !== entityId) {
    showDiscardPrompt(entityId, () => openEditSubmissionForm(type, item));
    return;
  }
  state.editEntityId = entityId;

  els.contributorForm.innerHTML = `
    <input type="hidden" name="kind" value="metadata-edit">
    <input type="hidden" name="entityType" value="${escapeAttr(entityType)}">
    <input type="hidden" name="entityId" value="${escapeAttr(entityId)}">
    <label>
      Summary of your changes
      <input name="summary" required maxlength="2000" placeholder="Briefly describe what you are correcting, and why">
    </label>
    <div class="contributor-form__fields" data-edit-fields>
      <p class="contributor-form__hint">Loading current values...</p>
    </div>
    <label>
      Source URLs
      <textarea name="sourceUrls" placeholder="Evidence for the change: one or more URLs, separated by spaces or new lines"></textarea>
    </label>
    <div class="contributor-form__status" aria-live="polite"></div>
    <div class="contributor-panel__actions">
      <button type="submit" class="contributor-btn contributor-btn--primary">Propose these changes</button>
      <button type="button" class="contributor-btn" data-contributor-close>Cancel</button>
    </div>
  `;
  const host = present(els.contributorForm.querySelector('[data-edit-fields]'), '[data-edit-fields]');
  const status = present(els.contributorForm.querySelector('.contributor-form__status'), '.contributor-form__status');

  try {
    const [schema, record] = await Promise.all([
      loadContributorSchema(),
      loadCurrentRecord(entityType, entityId, item),
    ]);
    const fields = schema.entityTypes?.[String(entityType)] || [];
    if (!fields.length) throw new Error(`No editable fields are defined for ${entityType}.`);

    // The baseline is what the diff is taken against. Object arrays are stored
    // as canonical JSON rather than rendered text, because their form state is
    // reassembled from many inputs and only the resulting VALUE is comparable.
    state.editBaseline = {};
    const blocks = [];
    for (const field of fields) {
      const current = record ? record[field.name] : undefined;
      state.editBaseline[field.name] = field.type === 'objectArray'
        ? JSON.stringify(Array.isArray(current) ? current : [])
        : valueToText(current, field.type);
      blocks.push(editFieldHtml(field, current));
    }
    host.innerHTML = blocks.join('');
    state.editFields = fields;

    if (!record) {
      status.className = 'contributor-form__status';
      status.textContent = 'Current values could not be loaded, so every field starts empty. Anything you fill in will be proposed as a change.';
    }
  } catch (error) {
    host.innerHTML = '';
    status.className = 'contributor-form__status contributor-form__status--error';
    status.textContent = /** @type {Error} */ (error).message;
  }
  showInlineEditor(`Propose edit: ${item['title'] || entityId}`);
}


/**
 * Show the contributor form inline, above the record it edits.
 *
 * The form element itself is MOVED between the modal panel and the inline slot
 * rather than duplicated, so its submit handler -- bound once at init -- follows
 * it. Two form elements would mean two of everything and a live question about
 * which one els.contributorForm refers to.
 * @param {string} title
 */
function showInlineEditor(title) {
  if (!els.contributorEditor || !els.contributorEditorSlot) return;
  closeContributorModal();
  els.contributorEditorTitle.textContent = title;
  els.contributorEditorSlot.appendChild(els.contributorForm);
  els.contributorEditor.hidden = settle(state.contributorEditor, 'shown') !== 'shown';
  state.contributorForm.to('metadata-edit');
  els.contributorEditor.scrollIntoView({ block: 'start', behavior: 'smooth' });
  /** @type {HTMLElement | null} */ (els.contributorForm.querySelector('input:not([type="hidden"]), textarea'))?.focus();
}

export function closeInlineEditor() {
  if (!els.contributorEditor) return;
  els.contributorEditor.hidden = settle(state.contributorEditor, 'hidden') !== 'shown';
  els.contributorForm.innerHTML = '';
  state.contributorForm.to('closed');
  state.editEntityId = null;
  state.editBaseline = null;
  state.editFields = null;
}

/**
 * Has the contributor actually changed anything?
 *
 * collectPatch throws when nothing differs from the baseline, which is exactly
 * the question being asked -- so the throw is the answer, not an error.
 */
function isEditorDirty() {
  if (!els.contributorEditor || state.contributorEditor.state() !== 'shown') return false;
  const summary = /** @type {HTMLInputElement | null} */ (els.contributorForm.querySelector('[name="summary"]'))?.value?.trim();
  if (summary) return true;
  try {
    collectPatch();
    return true;
  } catch {
    return false;
  }
}

/**
 * Ask before discarding unsaved work, without a blocking browser dialog.
 * @param {string} nextEntityId
 * @param {() => void} proceed
 */
function showDiscardPrompt(nextEntityId, proceed) {
  const existing = els.contributorEditor.querySelector('.contributor-inline__discard');
  existing?.remove();
  const bar = document.createElement('div');
  bar.className = 'contributor-inline__discard';
  bar.innerHTML = `
    <span>You have unsaved changes to <strong>${escapeHtml(state.editEntityId || 'this record')}</strong>.</span>
    <span class="contributor-inline__discard-actions">
      <button type="button" class="contributor-btn contributor-btn--small" data-discard-confirm>Discard and edit ${escapeHtml(nextEntityId)}</button>
      <button type="button" class="contributor-btn contributor-btn--small" data-discard-cancel>Keep editing</button>
    </span>`;
  els.contributorEditor.insertBefore(bar, els.contributorEditor.firstChild);
  els.contributorEditor.scrollIntoView({ block: 'start', behavior: 'smooth' });
  present(bar.querySelector('[data-discard-confirm]'), '[data-discard-confirm]').addEventListener('click', () => {
    bar.remove();
    state.editEntityId = null;
    state.editBaseline = null;
    proceed();
  });
  present(bar.querySelector('[data-discard-cancel]'), '[data-discard-cancel]').addEventListener('click', () => bar.remove());
}

/**
 * The record as it currently stands.
 *
 * For maps the catalogue API is authoritative: it is the same document the
 * server dry-runs the patch against, so what the contributor sees is exactly
 * what their change will be compared with. For other entity types there is no
 * such endpoint yet, so the Browse detail item is a best effort -- field names
 * largely coincide, and anything absent simply starts blank.
 * @param {string | null} entityType
 * @param {string} entityId
 * @param {BrowseItem} fallbackItem
 */
async function loadCurrentRecord(entityType, entityId, fallbackItem) {
  if (entityType === 'map') {
    try {
      const response = await fetch(`/_api/catalogue?id=${encodeURIComponent(entityId)}`, { credentials: 'same-origin' });
      if (response.ok) {
        const doc = await response.json();
        const found = (Array.isArray(doc?.maps) ? doc.maps : []).find((/** @type {BrowseItem | null} */ m) => m?.['id'] === entityId);
        if (found) return found;
      }
    } catch {
      // fall through to the Browse item
    }
  }
  return fallbackItem || null;
}

/**
 * Render one field as an input appropriate to its declared type.
 * @param {EditField} field
 * @param {unknown} current
 */
function editFieldHtml(field, current) {
  const name = escapeAttr(field.name);
  const label = escapeHtml(field.name);

  if (field.type === 'objectArray') {
    return objectArrayFieldHtml(field, Array.isArray(current) ? current : []);
  }

  const currentText = valueToText(current, field.type);

  if (field.type === 'boolean') {
    // Radio buttons, not a select. Three mutually exclusive states that all fit
    // on one line: showing them is faster to read and to set than opening a
    // dropdown to discover the same three options.
    const state = currentText === 'true' ? 'true' : currentText === 'false' ? 'false' : '';
    const radio = (/** @type {string} */ value, /** @type {string} */ text) => `
        <label class="contributor-form__radio">
          <input type="radio" name="field:${name}" value="${escapeAttr(value)}"
                 data-edit-field="${name}" data-edit-type="boolean"${state === value ? ' checked' : ''}>
          <span>${escapeHtml(text)}</span>
        </label>`;
    return `
      <fieldset class="contributor-form__field contributor-form__field--radio">
        <legend class="contributor-form__field-name">${label}</legend>
        <div class="contributor-form__radios">${radio('', '(not set)')}${radio('true', 'true')}${radio('false', 'false')}</div>
      </fieldset>`;
  }

  const hint = field.type === 'array'
    ? 'One entry per line.'
    : field.type === 'bounds'
      ? 'Four numbers: west, south, east, north.'
      : 'Clear the box to remove this value.';

  const multiline = field.type === 'array' || field.name === 'description';
  if (multiline) {
    return `
      <label class="contributor-form__field">
        <span class="contributor-form__field-name">${label}</span>
        <textarea name="field:${name}" data-edit-field="${name}" data-edit-type="${escapeAttr(field.type)}" rows="3">${escapeHtml(currentText)}</textarea>
        <span class="contributor-form__hint">${hint}</span>
      </label>`;
  }

  return `
    <label class="contributor-form__field">
      <span class="contributor-form__field-name">${label}</span>
      <input type="text" name="field:${name}" data-edit-field="${name}" data-edit-type="${escapeAttr(field.type)}" value="${escapeAttr(currentText)}">
      <span class="contributor-form__hint">${hint}</span>
    </label>`;
}

/**
 * An array of objects (references, sourceDownloads) as repeatable groups.
 *
 * One labelled input per attribute, with Add and Remove. Nobody should have to
 * hand-write JSON in a web form to correct a citation: the previous version
 * rendered these as raw JSON per line, which is a developer's shortcut and
 * invites exactly the malformed input the validator then rejects.
 *
 * Attributes come from the server (schema.attributes), so the inputs offered and
 * the inputs accepted cannot drift.
 * @param {EditField} field
 * @param {Json[]} entries
 */
function objectArrayFieldHtml(field, entries) {
  const name = escapeAttr(field.name);
  const groups = entries.map((entry, index) => objectArrayEntryHtml(field, entry, index)).join('');
  return `
    <fieldset class="contributor-form__field contributor-form__objects" data-object-array="${name}" data-edit-type="objectArray">
      <legend class="contributor-form__field-name">${escapeHtml(field.name)}</legend>
      <div data-object-entries>${groups}</div>
      <button type="button" class="contributor-btn contributor-btn--small" data-object-add="${name}">Add ${escapeHtml(singularise(field.name))}</button>
    </fieldset>`;
}

/**
 * @param {EditField} field
 * @param {BrowseItem} entry
 * @param {number} index
 */
function objectArrayEntryHtml(field, entry, index) {
  const rows = (field.attributes || []).map((attribute) => {
    const value = entry && entry[attribute.name] !== undefined && entry[attribute.name] !== null
      ? String(entry[attribute.name])
      : '';
    const required = attribute.required ? ' <span class="contributor-form__required">(required)</span>' : '';
    const inputType = attribute.type === 'number' ? 'number' : 'text';
    return `
        <label class="contributor-form__object-attr">
          <span class="contributor-form__attr-name">${escapeHtml(attribute.name)}${required}</span>
          <input type="${inputType}" data-object-attr="${escapeAttr(attribute.name)}"
                 data-attr-type="${escapeAttr(attribute.type)}" value="${escapeAttr(value)}">
        </label>`;
  }).join('');

  return `
      <div class="contributor-form__object" data-object-entry>
        <div class="contributor-form__object-head">
          <span class="contributor-form__object-index">${escapeHtml(singularise(field.name))} ${index + 1}</span>
          <button type="button" class="contributor-btn contributor-btn--small" data-object-remove>Remove</button>
        </div>
        ${rows}
      </div>`;
}

/**
 * @param {string} name
 */
function singularise(name) {
  if (name === 'references') return 'reference';
  if (name === 'sourceDownloads') return 'download';
  return name.replace(/s$/, '');
}

/**
 * Re-number the "reference 1, reference 2" headings after an add or remove, so
 * the labels keep matching the positions the validator will report errors
 * against.
 * @param {HTMLElement} fieldset
 */
function renumberObjectEntries(fieldset) {
  const singular = singularise(fieldset.dataset['objectArray'] || '');
  [...fieldset.querySelectorAll('[data-object-entry]')].forEach((entry, index) => {
    const heading = entry.querySelector('.contributor-form__object-index');
    if (heading) heading.textContent = `${singular} ${index + 1}`;
  });
}

/**
 * Wire Add/Remove for object-array fieldsets. Bound ONCE at init.
 *
 * This used to be called from openEditSubmissionForm, which attached a fresh
 * listener every time the form opened -- so the second open added two entries
 * per click on Add, the third added three. The field definitions it needs are
 * read from state rather than captured in the closure, which is what makes a
 * single binding possible.
 */
export function bindObjectArrayControls() {
  els.contributorForm.addEventListener('click', (/** @type {MouseEvent} */ rawEvent) => { const event = /** @type {ElementEvent<MouseEvent>} */ (rawEvent);
    const byName = new Map((state.editFields || []).map((f) => [f.name, f]));
    const addButton = event.target.closest('[data-object-add]');
    if (addButton) {
      const field = byName.get(addButton.dataset['objectAdd']);
      const fieldset = addButton.closest('[data-object-array]');
      const host = fieldset?.querySelector('[data-object-entries]');
      if (!field || !host) return;
      host.insertAdjacentHTML('beforeend', objectArrayEntryHtml(field, {}, host.children.length));
      renumberObjectEntries(/** @type {HTMLElement} */ (fieldset)); // host was found inside it
      return;
    }
    const removeButton = event.target.closest('[data-object-remove]');
    if (removeButton) {
      const fieldset = removeButton.closest('[data-object-array]');
      removeButton.closest('[data-object-entry]')?.remove();
      if (fieldset) renumberObjectEntries(/** @type {HTMLElement} */ (fieldset));
    }
  });
}

/**
 * Read one object-array fieldset back into an array of objects.
 * @param {HTMLElement} fieldset
 */
function readObjectArray(fieldset) {
  const entries = [];
  for (const entry of fieldset.querySelectorAll('[data-object-entry]')) {
    /** @type {Record<string, string | number>} */
    const object = {};
    let hasValue = false;
    for (const input of /** @type {NodeListOf<HTMLInputElement>} */ (entry.querySelectorAll('[data-object-attr]'))) {
      const raw = String(input.value ?? '').trim();
      if (!raw) continue;
      hasValue = true;
      // matched by [data-object-attr], so a string
      object[/** @type {string} */ (input.dataset['objectAttr'])] = input.dataset['attrType'] === 'number' ? Number(raw) : raw;
    }
    // A group left entirely blank is someone who clicked Add and changed their
    // mind. Dropping it is kinder than failing the whole submission on it.
    if (hasValue) entries.push(object);
  }
  return entries;
}


/**
 * Render a stored value as the text the form shows for it.
 * @param {unknown} value
 * @param {string} type
 */
function valueToText(value, type) {
  if (value === null || value === undefined) return '';
  if (type === 'boolean') return value === true ? 'true' : value === false ? 'false' : '';
  if (type === 'bounds') return Array.isArray(value) ? value.join(', ') : '';
  if (type === 'array') {
    if (!Array.isArray(value)) return '';
    // Plain string arrays. Object arrays are rendered as structured groups by
    // objectArrayFieldHtml and never come through here.
    return value.filter((v) => typeof v === 'string').join('\n');
  }
  return String(value);
}


function openMapSubmissionForm() {
  // Submit map is not tied to a record, so it stays a dialog -- "start something
  // new" is what a modal is for. Move the shared form back into the modal panel.
  closeInlineEditor();
  document.querySelector('.contributor-modal__panel')?.appendChild(els.contributorForm);
  state.contributorForm.to('map-submission');
  els.contributorModalTitle.textContent = 'Submit map for review';
  els.contributorForm.innerHTML = `
    <input type="hidden" name="kind" value="map-submission">
    <label>
      Map title
      <input name="title" required maxlength="180" placeholder="e.g. Local Authority Boundaries 1944">
    </label>
    <label>
      Geography
      <input name="geography" maxlength="180" placeholder="Ireland, Northern Ireland, county, council area...">
    </label>
    <label>
      Date range
      <input name="dateRange" maxlength="120" placeholder="e.g. 1944 or 1930-1942">
    </label>
    <label>
      Provider / source
      <input name="provider" maxlength="180" placeholder="OSI, OSNI, CSO, collaborator name, archive...">
    </label>
    <label>
      Proposed catalogue category
      <input name="proposedCategory" maxlength="180" placeholder="Counties, DEAs, Local Government, Sources...">
    </label>
    <label>
      Description
      <textarea name="summary" required placeholder="What is this map, where did it come from, and what should be done with it?"></textarea>
    </label>
    <label>
      Source URLs
      <textarea name="sourceUrls" placeholder="Archive links, cloud-drive links, issue links, or other supporting URLs"></textarea>
      <span class="contributor-form__hint">Binary upload is intentionally not direct-to-production. Use source links for now; an R2 upload flow can be added after review policies are finalised.</span>
    </label>
    <label>
      Notes
      <textarea name="notes" placeholder="Projection, format, licensing, credits, known issues, or conversion notes"></textarea>
    </label>
    <div class="contributor-form__status" aria-live="polite"></div>
    <div class="contributor-panel__actions">
      <button type="submit" class="contributor-btn contributor-btn--primary">Submit map request</button>
      <button type="button" class="contributor-btn" data-contributor-close>Cancel</button>
    </div>
  `;
  openContributorModal();
}

function openContributorModal() {
  els.contributorModal?.classList.remove('hidden');
  /** @type {HTMLElement | null} */ (els.contributorForm?.querySelector('input:not([type="hidden"]), textarea, select, button'))?.focus();
}

export function closeContributorModal() {
  els.contributorModal?.classList.add('hidden');
  state.contributorForm.to('closed');
}

/**
 * @param {Event} event
 */
export async function submitContributorForm(event) {
  event.preventDefault();
  // Every form with a submit button has its status line (openEditSubmissionForm, openMapSubmissionForm).
  const status = present(els.contributorForm.querySelector('.contributor-form__status'), '.contributor-form__status');
  const submitButton = /** @type {HTMLButtonElement} */ (els.contributorForm.querySelector('button[type="submit"]'));
  // This submission's own machine (browse/state-machines.js CONTRIBUTOR_SUBMISSION): the
  // status line's class and the button follow its state.
  const submission = CONTRIBUTOR_SUBMISSION.start();
  const show = () => {
    status.className = SUBMISSION_STATUS_CLASS[submission.state()];
    submitButton.disabled = submission.state() === 'submitting';
  };
  submission.to('submitting');
  show();
  status.textContent = 'Submitting...';
  try {
    const payload = buildContributorPayload(new FormData(els.contributorForm));
    const response = await fetch('/_api/contributions/submit', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.ok) {
      // A 422 carries the dry run, which says exactly which field is wrong.
      // Showing only data.error here would throw that away and leave the
      // contributor with 'Proposed patch failed validation' and no idea why.
      const detail = (data.dryRun?.errors || []).join(' ');
      throw new Error(detail || data.hint || data.error || `${response.status} ${response.statusText}`);
    }
    const warnings = data.dryRun?.warnings || [];
    const message = `Submitted for review: ${data.submission?.id || 'pending'}.`
      + (warnings.length ? ` Note: ${warnings.join(' ')}` : '')
      + ' Nothing changes on the site until an administrator approves and applies it.';
    submission.to('sent');
    show();
    status.textContent = message;
    announce('Contributor submission sent for review.');
  } catch (error) {
    submission.to('failed');
    show();
    status.textContent = /** @type {Error} */ (error).message;
    announce('Contributor submission failed.');
  }
}

/**
 * @param {FormData} formData
 */
function buildContributorPayload(formData) {
  const kind = String(formData.get('kind') || '');
  if (kind === 'metadata-edit') {
    return {
      kind,
      entityType: String(formData.get('entityType') || ''),
      entityId: String(formData.get('entityId') || ''),
      summary: String(formData.get('summary') || ''),
      patch: collectPatch(),
      sourceUrls: splitUrls(String(formData.get('sourceUrls') || '')),
      pageUrl: location.href
    };
  }
  return {
    kind: 'map-submission',
    title: String(formData.get('title') || ''),
    summary: String(formData.get('summary') || ''),
    sourceUrls: splitUrls(String(formData.get('sourceUrls') || '')),
    mapRequest: {
      title: String(formData.get('title') || ''),
      geography: String(formData.get('geography') || ''),
      dateRange: String(formData.get('dateRange') || ''),
      provider: String(formData.get('provider') || ''),
      proposedCategory: String(formData.get('proposedCategory') || ''),
      notes: String(formData.get('notes') || '')
    },
    pageUrl: location.href
  };
}

// Editable fields, fetched from /_api/contributions/schema -- the same module
// that validates submissions. Deliberately not hardcoded here: a copy would
// drift, and the drift would surface as somebody else's rejected submission.
/** @type {ContributorSchema | null} */
let contributorSchema = null;

/**
 * @returns {Promise<ContributorSchema>}
 */
async function loadContributorSchema() {
  if (contributorSchema) return contributorSchema;
  const response = await fetch('/_api/contributions/schema', { credentials: 'same-origin' });
  if (!response.ok) throw new Error('Could not load the list of editable fields.');
  contributorSchema = await response.json();
  return /** @type {ContributorSchema} */ (contributorSchema);
}

/** One field row: which field, and its new value, typed appropriately. */
/**
 * Build the patch as a DIFF against the values the form was loaded with.
 *
 * Only fields whose text actually changed are included. That is what makes the
 * batch form safe: the contributor sees and can edit everything, but proposes
 * only what they touched, so a reviewer's diff is exactly the intended change
 * rather than the whole record restated.
 *
 * Emptying a field that had a value proposes null, which the API treats as an
 * explicit clear. Emptying one that was already empty is not a change at all.
 */
function collectPatch() {
  /** @type {Record<string, string>} */
  const baseline = state.editBaseline || {};
  /** @type {Record<string, PatchValue>} */
  const patch = {};
  const problems = [];

  // Object arrays first: their state lives across many inputs, so they are read
  // per fieldset rather than per input.
  for (const fieldset of /** @type {NodeListOf<HTMLElement>} */ (els.contributorForm.querySelectorAll('[data-object-array]'))) {
    const field = String(fieldset.dataset['objectArray']); // matched by [data-object-array], so a string
    const entries = readObjectArray(fieldset);
    if (JSON.stringify(entries) === String(baseline[field] ?? '[]')) continue;
    patch[field] = entries.length ? entries : null;
  }

  const inputs = /** @type {NodeListOf<UiElement>} */ (els.contributorForm.querySelectorAll('[data-edit-field]'));
  const seenRadioGroups = new Set();

  for (const input of inputs) {
    const field = String(input.dataset['editField']); // matched by [data-edit-field], so a string
    const type = input.dataset['editType'] || 'string';

    // Radio groups: read the checked member once, not once per button.
    if (input.type === 'radio') {
      if (seenRadioGroups.has(field)) continue;
      seenRadioGroups.add(field);
      const checked = /** @type {HTMLInputElement | null} */ (els.contributorForm.querySelector(`input[type="radio"][data-edit-field="${field}"]:checked`));
      const nowValue = checked ? String(checked.value) : '';
      if (nowValue === String(baseline[field] ?? '')) continue;
      patch[field] = nowValue === '' ? null : nowValue === 'true';
      continue;
    }

    const now = String(input.value ?? '');
    const before = String(baseline[field] ?? '');
    if (now === before) continue;

    if (!now.trim()) { patch[field] = null; continue; }

    if (type === 'bounds') {
      const numbers = now.split(/[\s,]+/).filter(Boolean).map(Number);
      if (numbers.length !== 4 || numbers.some((n) => !Number.isFinite(n))) {
        problems.push(`${field}: needs four numbers (west, south, east, north).`);
        continue;
      }
      patch[field] = numbers;
    } else if (type === 'array') {
      // Plain string arrays only -- keywords and the like. Arrays of objects are
      // handled above as structured groups and never reach this branch.
      patch[field] = now.split('\n').map((line) => line.trim()).filter(Boolean);
    } else {
      patch[field] = now.trim();
    }
  }

  if (problems.length) throw new Error(problems.join(' '));
  if (!Object.keys(patch).length) {
    throw new Error('Nothing has been changed yet. Edit a field, then propose the change.');
  }
  return patch;
}

/**
 * @param {string} value
 */
function splitUrls(value) {
  return value.split(/\s+/).map((url) => url.trim()).filter(Boolean);
}

/**
 * @param {string} type
 */
export function entityTypeForBrowseType(type) {
  if (type === 'maps') return 'map';
  if (type === 'elections') return 'election';
  if (type === 'features') return 'feature';
  if (type === 'parties') return 'party';
  if (type === 'persons') return 'person';
  if (type === 'register-interests') return 'register-interest';
  if (type === 'sources') return 'source';
  return null;
}
