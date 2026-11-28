/**
 * MNHS Grand Alumni Homecoming: form receiver
 * ===========================================
 * One web app for both website forms. Each writes to its own tab of the
 * Google Sheet this script is attached to:
 *   formType "guest" or missing  → guest RSVP (rsvp.html)       → GUEST_SHEET_NAME
 *   formType "alumni"            → alumni registration (register.html) → ALUMNI_SHEET_NAME
 * Setup and redeploy steps: README.md → "Forms setup".
 *
 * Guest fields:  fullName, attending ("Yes"/"No"), companions ("0"–"5"), website
 * Alumni fields: fullName, batch, address, contactNumber (09XXXXXXXXX),
 *                occupation, company (optional), attending ("Yes"/"No"),
 *                consent ("Yes"), website
 * "website" is the hidden honeypot: people leave it empty, bots fill it.
 *
 * Answers (JSON):
 *   { "ok": true }                        saved (or silently ignored as spam)
 *   { "ok": false, "error": "<code>" }    not saved
 *
 * Error codes:
 *   "closed"              received after that form's deadline
 *   "invalid"             unknown formType, or invalid alumni fields
 *   "duplicate"           alumni already registered: same contact number, or
 *                         same name + batch (one registration per person)
 *   "invalid_name"        guest name missing, or longer than 100 characters
 *   "invalid_attending"   guest attending isn't exactly "Yes" or "No"
 *   "invalid_companions"  guest companions isn't a whole number from 0 to 5
 *   "busy"                another response was being saved; try again
 *   "server"              something unexpected went wrong (see Executions)
 */


/* --------------------------------------------------------------------------
   Settings
   -------------------------------------------------------------------------- */

/** Tab names. Renaming a tab in the Sheet? Change it here too. */
var GUEST_SHEET_NAME = 'RSVPs';
var ALUMNI_SHEET_NAME = 'Preregistration';

/** Deadlines, Philippine time. Keep in sync with js/rsvp.js and js/register.js. */
var RSVP_DEADLINE = '2026-12-30T23:59:59+08:00';
var REGISTRATION_DEADLINE = '2026-12-30T23:59:59+08:00';

/** Batch range. Keep in sync with js/register.js. */
var BATCH_LATEST_YEAR = 2026;
var BATCH_EARLIEST_YEAR = 1992;

/** Preregistration header row (created with the tab if it's missing). */
var ALUMNI_HEADERS = [
  'Timestamp', 'Full Name', 'Batch', 'Present Address', 'Contact Number',
  'Occupation', 'Affiliation / Company', 'Attending', 'Raffle Eligible', 'Consent',
  'Review Note',
];
var ALUMNI_NAME_COLUMN = 2;
var ALUMNI_CONTACT_COLUMN = 5; // Contact Number, stored as plain text
var REVIEW_NOTE = 'Possible duplicate: same name, different batch';

/** Limits. */
var MAX_NAME_LENGTH = 100;
var MAX_COMPANIONS = 5;
var MAX_ADDRESS_LENGTH = 200;
var MAX_OCCUPATION_LENGTH = 100;
var MAX_COMPANY_LENGTH = 100;

var TIME_ZONE = 'Asia/Manila';
var LOCK_TIMEOUT_MS = 10000;


/* --------------------------------------------------------------------------
   Web app entry points
   -------------------------------------------------------------------------- */

function doPost(e) {
  try {
    var params = (e && e.parameter) || {};

    // Honeypot: pretend it worked, write nothing
    if (String(params.website || '').trim() !== '') {
      return jsonResponse({ ok: true });
    }

    // Route by formType; missing = guest (keeps older guest pages working)
    var formType = params.formType == null ? 'guest' : String(params.formType);
    if (formType === 'guest') return handleGuest(params);
    if (formType === 'alumni') return handleAlumni(params);
    return jsonResponse({ ok: false, error: 'invalid' });
  } catch (err) {
    console.error('Form failed:', err);
    return jsonResponse({ ok: false, error: 'server' });
  }
}

/** Opening the URL in a browser: quick check that the deployment is live. */
function doGet() {
  return jsonResponse({ ok: true, service: 'MNHS RSVP' });
}


/* --------------------------------------------------------------------------
   Guest RSVP
   -------------------------------------------------------------------------- */

function handleGuest(params) {
  if (isPast(RSVP_DEADLINE)) {
    return jsonResponse({ ok: false, error: 'closed' });
  }
  var result = validateGuest(params);
  if (result.error) {
    return jsonResponse({ ok: false, error: result.error });
  }
  return saveGuest(result.data);
}

/** Returns { error } or { data: { fullName, attending, companions } }. */
function validateGuest(params) {
  var fullName = cleanName(params.fullName);
  if (fullName === '' || fullName.length > MAX_NAME_LENGTH) {
    return { error: 'invalid_name' };
  }

  var attending = String(params.attending || '');
  if (attending !== 'Yes' && attending !== 'No') {
    return { error: 'invalid_attending' };
  }

  // Whole number 0–5, digits only; always 0 when declining
  var companions = 0;
  if (attending === 'Yes') {
    var raw = String(params.companions == null ? '' : params.companions).trim();
    if (!/^\d+$/.test(raw)) {
      return { error: 'invalid_companions' };
    }
    companions = parseInt(raw, 10);
    if (companions < 0 || companions > MAX_COMPANIONS) {
      return { error: 'invalid_companions' };
    }
  }

  return { data: { fullName: fullName, attending: attending, companions: companions } };
}

/** Row: Timestamp | Full Name | Attending | Companions | Total Headcount */
function saveGuest(data) {
  return withLock(function () {
    var sheet = getSheet(GUEST_SHEET_NAME);
    var headcount = data.attending === 'Yes' ? 1 + data.companions : 0;
    sheet.appendRow([
      timestamp(),
      safeText(data.fullName),
      safeText(data.attending),
      data.companions,
      headcount,
    ]);
  });
}


/* --------------------------------------------------------------------------
   Alumni registration
   -------------------------------------------------------------------------- */

function handleAlumni(params) {
  if (isPast(REGISTRATION_DEADLINE)) {
    return jsonResponse({ ok: false, error: 'closed' });
  }
  var data = validateAlumni(params);
  if (!data) {
    return jsonResponse({ ok: false, error: 'invalid' });
  }
  return saveAlumni(data);
}

/** Same options as the website: "2025–2026" … "1992–1993", "Earlier than 1992–1993". */
function batchOptions() {
  var label = function (start) { return start + '–' + (start + 1); }; // en dash
  var options = [];
  for (var start = BATCH_LATEST_YEAR - 1; start >= BATCH_EARLIEST_YEAR; start--) {
    options.push(label(start));
  }
  options.push('Earlier than ' + label(BATCH_EARLIEST_YEAR));
  return options;
}

/** Returns clean values, or null if anything is invalid. */
function validateAlumni(params) {
  var text = function (name) { return String(params[name] == null ? '' : params[name]).trim(); };
  var fullName = cleanName(params.fullName);
  var batch = text('batch');
  var address = text('address');
  var contactNumber = text('contactNumber');
  var occupation = text('occupation');
  var company = text('company');
  var attending = text('attending');
  var consent = text('consent');

  var valid =
    fullName !== '' && fullName.length <= MAX_NAME_LENGTH &&
    batchOptions().indexOf(batch) !== -1 &&
    address !== '' && address.length <= MAX_ADDRESS_LENGTH &&
    /^09\d{9}$/.test(contactNumber) &&
    occupation !== '' && occupation.length <= MAX_OCCUPATION_LENGTH &&
    company.length <= MAX_COMPANY_LENGTH &&
    (attending === 'Yes' || attending === 'No') &&
    consent === 'Yes';

  if (!valid) return null;
  return {
    fullName: fullName, batch: batch, address: address, contactNumber: contactNumber,
    occupation: occupation, company: company, attending: attending, consent: consent,
  };
}

/** Row: see ALUMNI_HEADERS. One registration per person (see findDuplicate). */
function saveAlumni(data) {
  return withLock(function () {
    var sheet = getOrCreateAlumniSheet();

    // Under the lock, so two identical submissions can't both pass
    var match = findDuplicate(sheet, data);
    if (match === 'duplicate') {
      return jsonResponse({ ok: false, error: 'duplicate' });
    }

    var row = sheet.getLastRow() + 1;
    var values = [
      timestamp(),
      data.fullName,
      data.batch,
      data.address,
      data.contactNumber,
      data.occupation,
      data.company,
      data.attending,
      data.attending === 'Yes' ? 'Yes' : 'No', // Raffle Eligible
      data.consent,
      match === 'review' ? REVIEW_NOTE : '',
    ].map(function (value, i) { return i === 0 ? value : safeText(value); });

    // Plain text, so the leading 0 is kept
    sheet.getRange(row, ALUMNI_CONTACT_COLUMN).setNumberFormat('@');
    sheet.getRange(row, 1, 1, values.length).setValues([values]);
  });
}

/**
 * Compares against every saved row (one read of columns B–E):
 *   same contact number, or same name + batch → "duplicate" (not saved)
 *   same name, different batch               → "review" (saved, flagged)
 *   otherwise                                → ""
 */
function findDuplicate(sheet, data) {
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return '';

  var width = ALUMNI_CONTACT_COLUMN - ALUMNI_NAME_COLUMN + 1;
  var rows = sheet.getRange(2, ALUMNI_NAME_COLUMN, lastRow - 1, width).getValues();
  var contact = contactKey(data.contactNumber);
  var name = normalizeName(data.fullName);
  var batch = data.batch;
  var result = '';

  for (var i = 0; i < rows.length; i++) {
    var sameName = normalizeName(rows[i][0]) === name;
    if (contactKey(rows[i][width - 1]) === contact) return 'duplicate';
    if (sameName && String(rows[i][1]).trim() === batch) return 'duplicate';
    if (sameName) result = 'review'; // keep scanning: a later row may be a full match
  }
  return result;
}

/** Last 10 digits: 09171234567, '09171234567, 9171234567, +639171234567 → 9171234567. */
function contactKey(value) {
  var digits = String(value).replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : '';
}

/** "  Juan  Dela Cruz, Jr. " → "juan dela cruz jr" */
function normalizeName(value) {
  return String(value).replace(/^'/, '').toLowerCase()
    .replace(/[.,]/g, '').replace(/\s+/g, ' ').trim();
}

/** The Preregistration tab, created with its header row if missing. */
function getOrCreateAlumniSheet() {
  var spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = spreadsheet.getSheetByName(ALUMNI_SHEET_NAME);
  if (sheet) {
    // Tabs made before Review Note existed: add its header once
    var last = sheet.getRange(1, ALUMNI_HEADERS.length);
    if (last.getValue() === '') last.setValue(ALUMNI_HEADERS[ALUMNI_HEADERS.length - 1]);
    return sheet;
  }

  sheet = spreadsheet.insertSheet(ALUMNI_SHEET_NAME);
  sheet.getRange(1, 1, 1, ALUMNI_HEADERS.length).setValues([ALUMNI_HEADERS]);
  sheet.setFrozenRows(1);
  sheet.getRange(1, ALUMNI_CONTACT_COLUMN, sheet.getMaxRows(), 1).setNumberFormat('@');
  return sheet;
}


/* --------------------------------------------------------------------------
   Helpers
   -------------------------------------------------------------------------- */

/**
 * Runs a write under the script lock; answers busy / ok. If write returns
 * a response (e.g. duplicate), that is sent instead and nothing is saved.
 */
function withLock(write) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(LOCK_TIMEOUT_MS)) {
    return jsonResponse({ ok: false, error: 'busy' });
  }
  try {
    var refused = write();
    if (refused) return refused;
    SpreadsheetApp.flush();
    return jsonResponse({ ok: true });
  } finally {
    lock.releaseLock();
  }
}

/** A tab by exact name; throws (→ "server") rather than writing elsewhere. */
function getSheet(name) {
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name);
  if (!sheet) {
    throw new Error('No tab named "' + name + '". Rename the tab or change the constant in Code.gs.');
  }
  return sheet;
}

/** Trimmed, with runs of spaces collapsed. */
function cleanName(value) {
  return String(value || '').trim().replace(/\s+/g, ' ');
}

/** Checked on Google's clock, not the visitor's. */
function isPast(deadline) {
  return new Date().getTime() > new Date(deadline).getTime();
}

function timestamp() {
  return Utilities.formatDate(new Date(), TIME_ZONE, 'yyyy-MM-dd HH:mm:ss');
}

/** Text starting with = + - @ is stored as text, never run as a formula. */
function safeText(value) {
  value = String(value);
  return /^[=+\-@]/.test(value) ? "'" + value : value;
}

function jsonResponse(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}


/* --------------------------------------------------------------------------
   Manual tests: pick one in the toolbar, then Run. testSubmission and
   testAlumniSubmission each add a "TEST: delete me" row; delete it after.
   testDuplicateCheck cleans up after itself.
   -------------------------------------------------------------------------- */
function testSubmission() {
  var response = doPost({
    parameter: { fullName: 'TEST: delete me', attending: 'Yes', companions: '2', website: '' },
  });
  console.log(response.getContent()); // expect {"ok":true}
}

function testAlumniSubmission() {
  var response = doPost({
    parameter: {
      formType: 'alumni', fullName: 'TEST: delete me', batch: '2005–2006',
      address: 'Mantalongon, Dalaguete, Cebu', contactNumber: '09171234567',
      occupation: 'Teacher', company: '', attending: 'Yes', consent: 'Yes', website: '',
    },
  });
  console.log(response.getContent()); // expect {"ok":true}
}

/**
 * Checks both duplicate rules against the real Preregistration tab, using
 * fake numbers 0999000000X and names starting "Test Duplicate Check".
 * Removes every row it adds, even if a step fails. See the log for results.
 */
function testDuplicateCheck() {
  var NAME = 'Test Duplicate Check';
  var failures = 0;
  var check = function (label, ok) {
    if (!ok) failures++;
    console.log((ok ? 'PASS ' : 'FAIL ') + label);
  };
  var post = function (fields) {
    var params = {
      formType: 'alumni', batch: '2005–2006', address: 'Test', occupation: 'Test',
      company: '', attending: 'Yes', consent: 'Yes', website: '',
    };
    for (var key in fields) params[key] = fields[key];
    return JSON.parse(doPost({ parameter: params }).getContent());
  };

  // Helpers alone (no writes)
  ['09171234567', "'09171234567", 9171234567, '+639171234567', '0917 123 4567'].forEach(function (v) {
    check('contactKey(' + JSON.stringify(v) + ') = 9171234567', contactKey(v) === '9171234567');
  });
  ['  test   DUPLICATE  check. ', 'Test Duplicate, Check', 'TEST DUPLICATE CHECK'].forEach(function (v) {
    check('normalizeName(' + JSON.stringify(v) + ') = "test duplicate check"', normalizeName(v) === 'test duplicate check');
  });

  var sheet = getOrCreateAlumniSheet();
  removeTestRows(sheet, NAME); // leftovers from an interrupted run
  try {
    check('first registration saved',
      post({ fullName: NAME, contactNumber: '09990000001' }).ok === true);
    check('same number, other name and batch → duplicate',
      post({ fullName: NAME + ' Other', batch: '2010–2011', contactNumber: '09990000001' }).error === 'duplicate');
    check('same name (other case, spacing, period), same batch → duplicate',
      post({ fullName: '  test   DUPLICATE  check. ', contactNumber: '09990000002' }).error === 'duplicate');
    check('same name, different batch → saved',
      post({ fullName: 'Test Duplicate, Check', batch: '2010–2011', contactNumber: '09990000003' }).ok === true);
    var last = sheet.getRange(sheet.getLastRow(), 1, 1, ALUMNI_HEADERS.length).getValues()[0];
    check('…with Review Note', last[ALUMNI_HEADERS.length - 1] === REVIEW_NOTE);

    // Numbers stored in other forms, typed straight into the tab
    var stored = { '09990000004': "'09990000004", '09990000005': 9990000005, '09990000006': "'+639990000006" };
    Object.keys(stored).forEach(function (number, i) {
      var row = sheet.getLastRow() + 1;
      sheet.getRange(row, ALUMNI_NAME_COLUMN, 1, 2).setValues([[NAME + ' Stored ' + i, '2015–2016']]);
      var cell = sheet.getRange(row, ALUMNI_CONTACT_COLUMN);
      if (typeof stored[number] === 'number') cell.setNumberFormat('0');
      cell.setValue(stored[number]);
      check('stored as ' + JSON.stringify(stored[number]) + ' → duplicate',
        post({ fullName: NAME + ' Probe ' + i, batch: '2020–2021', contactNumber: number }).error === 'duplicate');
    });
  } finally {
    console.log('Removed ' + removeTestRows(sheet, NAME) + ' test rows.');
    console.log(failures ? failures + ' FAILED' : 'All passed');
  }
}

/** Deletes rows named "Test Duplicate Check…" with a 0999000000X number. */
function removeTestRows(sheet, name) {
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return 0;
  var width = ALUMNI_CONTACT_COLUMN - ALUMNI_NAME_COLUMN + 1;
  var rows = sheet.getRange(2, ALUMNI_NAME_COLUMN, lastRow - 1, width).getValues();
  var prefix = normalizeName(name);
  var removed = 0;
  for (var i = rows.length - 1; i >= 0; i--) { // bottom up, so row numbers stay valid
    var isTest = normalizeName(rows[i][0]).indexOf(prefix) === 0 &&
      /^999000000\d$/.test(contactKey(rows[i][width - 1]));
    if (isTest) {
      sheet.deleteRow(i + 2);
      removed++;
    }
  }
  return removed;
}
