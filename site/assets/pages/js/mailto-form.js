/**
 * Wires a contact form (Report a mistake, Submission: site/pages/report.html, submit.html): its
 * button opens a message to the site owner in the reader's email program, written from the
 * answers (mailto-form-model.js). Nothing is sent to or stored by the site, and no answer goes
 * into the page's address.
 *
 * The form: <form data-mailto-form data-mailto-to="..." data-mailto-subject="...">. Each field's
 * label names it in the message. A field shown only for some choices of a select carries
 * data-show-for="Choice|Other choice" and data-show-of="<the select's id>"; a hidden field is
 * neither required nor sent.
 */
import { fieldShown, mailtoHref } from './mailto-form-model.js';

/**
 * @param {HTMLFormElement} form
 */
function wire(form) {
  const to = form.dataset['mailtoTo'] || '';
  const subject = form.dataset['mailtoSubject'] || '';
  /** @type {HTMLElement[]} */
  const conditional = [...form.querySelectorAll('[data-show-for]')].map((el) => /** @type {HTMLElement} */ (el));

  const syncShown = () => {
    for (const wrap of conditional) {
      const of = /** @type {HTMLSelectElement | null} */ (form.querySelector(`#${wrap.dataset['showOf'] || ''}`));
      const shown = fieldShown(wrap.dataset['showFor'], of ? of.value : '');
      wrap.hidden = !shown;
      for (const input of wrap.querySelectorAll('input, textarea, select')) {
        const field = /** @type {HTMLInputElement} */ (input);
        field.disabled = !shown;
      }
    }
  };

  /** The answers of the shown fields, in the form's order, each named by its label. */
  const answers = () => [...form.querySelectorAll('.mailto-field')]
    .map((el) => /** @type {HTMLElement} */ (el))
    .filter((wrap) => !wrap.closest('[hidden]'))
    .map((wrap) => {
      const field = /** @type {HTMLInputElement | null} */ (wrap.querySelector('input, textarea, select'));
      const label = wrap.querySelector('label');
      return { label: label ? label.textContent || '' : '', value: field ? field.value : '' };
    });

  const send = /** @type {HTMLAnchorElement | null} */ (form.querySelector('a[data-mailto-send]'));
  // The button is a link to the address: it always holds the message written so far, so a click
  // opens it as any mailto link does (and without this script it still opens an empty message).
  const write = () => { if (send) send.href = mailtoHref(to, subject, answers()); };
  form.addEventListener('change', () => { syncShown(); write(); });
  form.addEventListener('input', write);
  // The form has no action: nothing submits it to the site, and Enter in a field does nothing.
  form.addEventListener('submit', (event) => event.preventDefault());
  if (send) {
    send.addEventListener('click', (event) => {
      write();
      // A required field left empty: say which, and open nothing.
      if (!form.reportValidity()) event.preventDefault();
    });
  }
  syncShown();
  write();
}

for (const form of document.querySelectorAll('form[data-mailto-form]')) wire(/** @type {HTMLFormElement} */ (form));
