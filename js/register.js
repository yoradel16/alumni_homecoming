/* ==========================================================================
   MNHS Grand Alumni Homecoming — register.js
   Alumni registration form (design-system §5.9–5.15): batch list, deadline
   check, validation, and submission. Loaded only on register.html.
   Kept separate from rsvp.js so each form can change or be swapped on its
   own. No dependencies.
   ========================================================================== */

(function () {
  'use strict';

  /* REGISTRATION ENDPOINT: the shared Apps Script URL, set once in
     js/config.js (loaded first). The script sends formType "alumni" rows to
     the Preregistration tab. Setup: README.md → "Forms setup". */
  const REGISTRATION_ENDPOINT = FORMS_ENDPOINT;

  /* REGISTRATION DEADLINE: the last moment to register. ISO 8601 with the
     Philippine time zone offset (+08:00). Checked on every page load, and
     again on submit (for tabs left open past the deadline).
     Keep in sync with REGISTRATION_DEADLINE in apps-script/Code.gs. */
  const REGISTRATION_DEADLINE = '2026-12-30T23:59:59+08:00';

  /* BATCH RANGE: school years offered in the Batch list, newest first.
     2026 → 1992 gives "2025–2026" down to "1992–1993", followed by one
     "Earlier than 1992–1993" option. Adjust these two years only, and the
     matching constants in apps-script/Code.gs (it accepts only these options). */
  const BATCH_LATEST_YEAR = 2026;   // end year of the newest batch
  const BATCH_EARLIEST_YEAR = 1992; // start year of the oldest listed batch

  /* CONTACT PERSON: named in the "already registered" message, linked to
     CONTACT_LINK (opens in a new tab). Same person as the "Questions?" card
     on the homepage. */
  const CONTACT_PERSON = 'Ma’am Divine Albos';
  const CONTACT_LINK = 'https://www.facebook.com/dee.albos';

  /* DEVICE FLAG: localStorage key set after a confirmed registration. It only
     shows a soft note on later visits; it never hides or blocks the form. */
  const DEVICE_FLAG_KEY = 'mnhs-alumni-registered';

  const ERRORS = {
    fullName: 'Please enter your full name.',
    batch: 'Please select your batch.',
    address: 'Please enter your present address.',
    contactNumber: 'Please enter a valid mobile number, like 0917 123 4567.',
    occupation: 'Please enter your occupation.',
    attending: 'Please let us know if you’ll be attending.',
    consent: 'Please agree so we can save your registration.',
    submit: 'Something went wrong. Please try again.',
  };

  const NOTES = {
    Yes: 'Attending alumni will be included in the raffle draw.',
    No: 'No worries. Your details help us keep our alumni community connected.',
  };

  const panel = document.querySelector('[data-register]');
  const form = panel && panel.querySelector('[data-register-form]');
  if (!form) return;

  const deadline = new Date(REGISTRATION_DEADLINE).getTime();
  const isClosed = () => Date.now() > deadline;

  const fields = form.elements;
  const batchSelect = form.querySelector('[data-register-batch]');
  const radios = Array.from(form.querySelectorAll('input[name="attending"]'));
  const note = form.querySelector('[data-register-note]');
  const alertBox = form.querySelector('[data-register-alert]');
  const submitButton = form.querySelector('[data-register-submit]');
  const submitLabel = form.querySelector('[data-register-submit-label]');
  const submitArrow = form.querySelector('[data-register-submit-arrow]');
  const submitSpinner = form.querySelector('[data-register-submit-spinner]');
  const defaultLabel = submitLabel.textContent;
  const deviceNote = form.querySelector('[data-register-device-note]');

  const attendingValue = () => {
    const checked = radios.find((radio) => radio.checked);
    return checked ? checked.value : '';
  };

  // Trimmed text value of a named field
  const text = (name) => fields[name].value.trim();

  /* ------------------------------------------------------------------------
     Messages: thank-you and closed. Built with textContent, never
     innerHTML, because the alumnus's name is user input.
     ------------------------------------------------------------------------ */
  function el(tag, className, content) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (content) node.textContent = content;
    return node;
  }

  // Heading with one gold italic accent word: "<before><em>accent</em><after>"
  function title(before, accent, after) {
    const h2 = el('h2', 'form-message__title', before);
    h2.append(el('em', '', accent), after);
    return h2;
  }

  // announce: true moves focus to the message and makes it a live region
  function showMessage(heading, lines, announce) {
    const message = el('div', 'form-message');
    const rule = el('span', 'accent-rule');
    rule.setAttribute('aria-hidden', 'true');
    message.append(rule, heading, ...lines);

    if (announce) {
      message.setAttribute('role', 'status');
      message.tabIndex = -1;
    }

    panel.replaceChildren(message);
    if (announce) message.focus();
  }

  function showClosed(announce) {
    showMessage(
      title('Registration is now ', 'closed', '.'),
      [el('p', 'form-message__text', 'We’ll see you on December 30!')],
      announce
    );
  }

  function showThanks(data) {
    const firstName = data.fullName.split(/\s+/)[0];
    if (data.attending === 'Yes') {
      showMessage(
        title('Kumusta, ', firstName, '!'),
        [el('p', 'form-message__text', 'You’re all set for Alumni Kumustahay, and your name is in the raffle draw. Good luck!')],
        true
      );
    } else {
      showMessage(
        title('Thanks, ', firstName, '!'),
        [el('p', 'form-message__text', 'We’ll miss you this time, but you’re now part of our alumni records. Next reunion, okay?')],
        true
      );
    }
  }

  // Person or contact number already registered (server reply "duplicate")
  function showDuplicate() {
    const link = el('a', '', CONTACT_PERSON);
    link.href = CONTACT_LINK;
    link.target = '_blank';
    link.rel = 'noopener';
    // Same new-tab cue as the homepage links, for screen readers
    link.append(el('span', 'visually-hidden', ' (opens in a new tab)'));

    const text = el('p', 'form-message__text', 'Our records show this person or contact number is already registered. Each alumnus or alumna can register only once. If you think this is a mistake, please message ');
    text.append(link, '.');

    showMessage(title('You’re already ', 'registered', '!'), [text], true);
  }

  /* ------------------------------------------------------------------------
     Device flag. localStorage can throw (private mode, storage disabled),
     so both reads and writes are wrapped; failing quietly is fine here.
     ------------------------------------------------------------------------ */
  function rememberDevice() {
    try {
      localStorage.setItem(DEVICE_FLAG_KEY, '1');
    } catch (error) {
      /* not saved; the note just won't appear next time */
    }
  }

  function deviceRegistered() {
    try {
      return localStorage.getItem(DEVICE_FLAG_KEY) === '1';
    } catch (error) {
      return false;
    }
  }

  /* ------------------------------------------------------------------------
     Deadline: checked on every page load, so a cached page still closes.
     ------------------------------------------------------------------------ */
  if (isClosed()) {
    showClosed(false);
    return;
  }

  // Soft hint only: the form stays fully usable
  if (deviceRegistered()) deviceNote.hidden = false;

  /* ------------------------------------------------------------------------
     Batch list: "2025–2026" … "1992–1993", then "Earlier than 1992–1993".
     The option text is also the value sent.
     ------------------------------------------------------------------------ */
  const batchLabel = (start) => `${start}–${start + 1}`; // en dash
  for (let start = BATCH_LATEST_YEAR - 1; start >= BATCH_EARLIEST_YEAR; start -= 1) {
    batchSelect.add(new Option(batchLabel(start)));
  }
  batchSelect.add(new Option(`Earlier than ${batchLabel(BATCH_EARLIEST_YEAR)}`));

  /* ------------------------------------------------------------------------
     Contact number: Philippine mobile, 09XXXXXXXXX or +639XXXXXXXXX, with
     optional spaces or dashes. Returns the 09XXXXXXXXX form, or '' if the
     number isn't valid.
     ------------------------------------------------------------------------ */
  function normalizeMobile(value) {
    const compact = value.replace(/[\s-]/g, '');
    if (!/^(09|\+639)\d{9}$/.test(compact)) return '';
    return compact.replace(/^\+639/, '09');
  }

  /* ------------------------------------------------------------------------
     Attendance note: gold raffle note for Yes, muted note for No.
     ------------------------------------------------------------------------ */
  function syncNote() {
    const value = attendingValue();
    note.classList.toggle('field__note--gold', value === 'Yes');
    note.textContent = NOTES[value] || '';
  }

  /* ------------------------------------------------------------------------
     Validation (same pattern as rsvp.js). Each check owns its inputs and
     error element. While a field is invalid it gets aria-invalid and its
     error id is appended to aria-describedby, after any hint id.
     ------------------------------------------------------------------------ */
  const required = (name) => () => (text(name) ? '' : ERRORS[name]);

  const checks = {
    fullName: {
      inputs: [fields.fullName],
      error: document.getElementById('register-name-error'),
      validate: required('fullName'),
    },
    batch: {
      inputs: [batchSelect],
      error: document.getElementById('register-batch-error'),
      validate: () => (batchSelect.value ? '' : ERRORS.batch),
    },
    address: {
      inputs: [fields.address],
      error: document.getElementById('register-address-error'),
      validate: required('address'),
    },
    contactNumber: {
      inputs: [fields.contactNumber],
      error: document.getElementById('register-contact-error'),
      validate: () => (normalizeMobile(fields.contactNumber.value) ? '' : ERRORS.contactNumber),
    },
    occupation: {
      inputs: [fields.occupation],
      error: document.getElementById('register-occupation-error'),
      validate: required('occupation'),
    },
    attending: {
      inputs: radios,
      error: document.getElementById('register-attending-error'),
      validate: () => (attendingValue() ? '' : ERRORS.attending),
    },
    consent: {
      inputs: [fields.consent],
      error: document.getElementById('register-consent-error'),
      validate: () => (fields.consent.checked ? '' : ERRORS.consent),
    },
  };

  // Remember each input's own aria-describedby (e.g. a hint) before we add to it
  Object.values(checks).forEach((check) => {
    check.inputs.forEach((input) => {
      input.dataset.describedby = input.getAttribute('aria-describedby') || '';
    });
  });

  function setError(check, message) {
    check.error.textContent = message;
    check.error.hidden = !message;
    check.inputs.forEach((input) => {
      const ids = [input.dataset.describedby, message ? check.error.id : ''].filter(Boolean).join(' ');
      if (ids) input.setAttribute('aria-describedby', ids);
      else input.removeAttribute('aria-describedby');
      if (message) input.setAttribute('aria-invalid', 'true');
      else input.removeAttribute('aria-invalid');
    });
  }

  const run = (check) => {
    const message = check.validate();
    setError(check, message);
    return !message;
  };

  // Returns the first invalid check, or null when everything passes
  function validateAll() {
    let firstInvalid = null;
    Object.values(checks).forEach((check) => {
      if (!run(check) && !firstInvalid) firstInvalid = check;
    });
    return firstInvalid;
  }

  // Errors only appear on submit. After that, a field that is showing an
  // error re-checks itself as it's corrected, so the error clears right away.
  function revalidate(event) {
    Object.values(checks).forEach((check) => {
      if (!check.error.hidden && check.inputs.includes(event.target)) run(check);
    });
  }

  form.addEventListener('input', revalidate);
  form.addEventListener('change', (event) => {
    if (event.target.name === 'attending') syncNote();
    revalidate(event);
  });

  // The browser may restore a checked radio on reload or back/forward
  syncNote();

  /* ------------------------------------------------------------------------
     Submit
     ------------------------------------------------------------------------ */
  let sending = false;

  function setSending(on) {
    sending = on;
    submitButton.disabled = on;
    // aria-busy also keeps the button at full opacity (components.css §5.4)
    if (on) submitButton.setAttribute('aria-busy', 'true');
    else submitButton.removeAttribute('aria-busy');
    // The spinner is aria-hidden, so screen readers just hear "Sending"
    submitLabel.textContent = on ? 'Sending' : defaultLabel;
    submitArrow.hidden = on;
    submitSpinner.hidden = !on;
  }

  function showSubmitError() {
    alertBox.hidden = false;
    // Set the text after unhiding, so role="alert" announces it
    alertBox.textContent = ERRORS.submit;
  }

  function hideSubmitError() {
    alertBox.hidden = true;
    alertBox.textContent = '';
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (sending) return;

    if (isClosed()) {
      showClosed(true);
      return;
    }

    hideSubmitError();

    const invalid = validateAll();
    if (invalid) {
      invalid.inputs[0].focus();
      return;
    }

    const data = {
      formType: fields.formType.value, // "alumni"
      fullName: text('fullName'),
      batch: batchSelect.value,
      address: text('address'),
      contactNumber: normalizeMobile(fields.contactNumber.value),
      occupation: text('occupation'),
      company: text('company'),
      attending: attendingValue(),
      consent: 'Yes',
      website: fields.website.value,
    };

    // Honeypot filled: almost certainly a bot. Look successful, send nothing.
    if (data.website) {
      showThanks(data);
      return;
    }

    setSending(true);
    try {
      // URLSearchParams body + no custom headers = a "simple" request:
      // no CORS preflight, which Apps Script web apps can't answer
      const response = await fetch(REGISTRATION_ENDPOINT, {
        method: 'POST',
        body: new URLSearchParams(data),
      });
      const result = await response.json();
      // The server's deadline is the one that counts. Any other error
      // (e.g. "invalid") falls through to the general message below.
      if (result && result.ok === false && result.error === 'closed') {
        showClosed(true);
        return;
      }
      if (result && result.ok === false && result.error === 'duplicate') {
        showDuplicate();
        return;
      }
      if (!result || result.ok !== true) {
        throw new Error((result && result.error) || 'The registration endpoint did not confirm.');
      }
      rememberDevice();
      showThanks(data);
    } catch (error) {
      console.warn('Registration failed:', error);
      setSending(false);
      showSubmitError();
    } finally {
      // Success, "closed" and "duplicate" replace the form, but restore the button anyway
      if (sending) setSending(false);
    }
  });
})();
