# MNHS Grand Alumni Homecoming

A static site (plain HTML, CSS and JavaScript) for the MNHS 60th Anniversary Grand Alumni Homecoming. It has three pages: `index.html` (home), `rsvp.html` (RSVP form for invited guests) and `register.html` (registration form for MNHS alumni). Design decisions are in `design-system.md`; the project guide is in `claude.md`.

## Forms setup

Both forms post to **one** Google Apps Script (`apps-script/Code.gs`), deployed as a web app and attached to **one** Google Sheet. Each form writes to its own tab:

| Form | Page | `formType` sent | Tab |
|---|---|---|---|
| Guest RSVP | `rsvp.html` | `guest` (a missing `formType` also counts as guest) | **`RSVPs`** |
| Alumni registration | `register.html` | `alumni` | **`Preregistration`** |

You need a Google account and about 10 minutes.

### 1. Create the Sheet and tabs

- [ ] Go to [sheets.new](https://sheets.new) to create a blank Google Sheet, and name it, e.g. **MNHS Homecoming**.
- [ ] Rename the tab at the bottom from `Sheet1` to **`RSVPs`** (double-click it), and type this header row from A1 to E1:

  | A | B | C | D | E |
  |---|---|---|---|---|
  | Timestamp | Full Name | Attending | Companions | Total Headcount |

- [ ] The **`Preregistration`** tab is created automatically with its header row the first time an alumnus registers (or when you run `testAlumniSubmission`, step 3). To create it yourself instead, add a tab named exactly `Preregistration` with this header row from A1 to K1, and format column E as **Format → Number → Plain text**:

  | A | B | C | D | E | F | G | H | I | J | K |
  |---|---|---|---|---|---|---|---|---|---|---|
  | Timestamp | Full Name | Batch | Present Address | Contact Number | Occupation | Affiliation / Company | Attending | Raffle Eligible | Consent | Review Note |

  A tab made before **Review Note** existed (A–J only) gets the K1 header added automatically on the next registration.

- [ ] Optional: **View → Freeze → 1 row** on `RSVPs`. The total number of guests is `=SUM(E2:E)`; put it in a cell outside columns A–E, such as G1.

> [!WARNING]
> **Don't rename either tab** without also changing `GUEST_SHEET_NAME` or `ALUMNI_SHEET_NAME` at the top of `Code.gs` (and redeploying, step 5). The names must match exactly. If the `RSVPs` tab can't be found, guest RSVPs fail with an error rather than being written somewhere else. If `Preregistration` can't be found, a new, empty one is created.

### 2. Add the Apps Script

- [ ] In the Sheet, open **Extensions → Apps Script**. A new tab opens with a project attached to this Sheet.
- [ ] Rename the project (top left, "Untitled project"), e.g. **MNHS RSVP**.
- [ ] Delete everything in `Code.gs` in the editor, then paste the full contents of `apps-script/Code.gs` from this repo.
- [ ] Click **Save** (the disk icon, or Ctrl/Cmd + S).

### 3. Authorize and test

- [ ] In the toolbar's function dropdown, pick **`testSubmission`**, then click **Run**.
- [ ] When asked, click **Review permissions** and choose your Google account.
- [ ] If you see "Google hasn't verified this app", click **Advanced → Go to MNHS RSVP (unsafe)**. This warning appears because the script is yours and hasn't been reviewed by Google, which is expected.
- [ ] Click **Allow**. The script only asks for access to the spreadsheet it's attached to.
- [ ] Check the execution log for `{"ok":true}`. A row named **TEST: delete me** should appear in `RSVPs`. **Delete that row.**
- [ ] Run **`testAlumniSubmission`** the same way. A **TEST: delete me** row should appear in `Preregistration` (creating the tab if needed). **Delete that row**, but keep the header row.

### 4. Deploy as a web app (first time only)

- [ ] Click **Deploy → New deployment**.
- [ ] Click the gear icon next to "Select type" and choose **Web app**.
- [ ] Description: e.g. `Forms v1`.
- [ ] **Execute as: Me** (your account). This is what lets the script write to your Sheet.
- [ ] **Who has access: Anyone**. Choose plain "Anyone", not "Anyone with Google account". Guests and alumni aren't signed in to Google.
- [ ] Click **Deploy**. If asked to authorize again, repeat step 3's permission prompts.
- [ ] Copy the **Web app URL**. It looks like `https://script.google.com/macros/s/…/exec`.
- [ ] Paste the URL into a browser tab. You should see `{"ok":true,"service":"MNHS RSVP"}`.
- [ ] Open `js/config.js` and paste the URL into the one shared constant. Both forms use it:

  ```js
  const FORMS_ENDPOINT = 'https://script.google.com/macros/s/…/exec';
  ```

### 5. Redeploy after changing `Code.gs` (keeps the same URL)

Saving the script doesn't update the live web app, and a **New deployment** gets a **new URL** the website doesn't know about. To publish changes and keep the same URL:

- [ ] Paste the new code into the editor's `Code.gs` and click **Save**.
- [ ] **Deploy → Manage deployments**, select the existing deployment, click **Edit** (the pencil icon).
- [ ] **Version: New version**, then click **Deploy**.
- [ ] Open the web app URL in a browser to confirm `{"ok":true,…}`.

> [!IMPORTANT]
> **Deploy the script before publishing website changes that depend on it.** For example, deploy this version of `Code.gs` (which knows `formType: "alumni"`) before publishing `register.html`. An older script would treat an alumni registration as a guest RSVP.

### 6. Try it on the site

- [ ] Publish the site. Send a test RSVP from `rsvp.html` and a test registration from `register.html`. Check that each row lands in its own tab, then delete both.

### Good to know

- **Each deadline is set in two places.** Guest: `RSVP_DEADLINE` in `js/rsvp.js` and in `Code.gs`. Alumni: `REGISTRATION_DEADLINE` in `js/register.js` and in `Code.gs`. Both are December 30, 2026, 11:59 PM Philippine time. Change each pair together. The script's deadline is the one that counts: if it answers `closed`, the website shows the closed message.
- **Batch list:** `BATCH_LATEST_YEAR` and `BATCH_EARLIEST_YEAR` are set in both `js/register.js` and `Code.gs`. The script only accepts the exact options the website shows, so change both together.
- **Validation:** the script re-checks every field, because the web app URL is public. Invalid guest RSVPs get a specific error code (listed at the top of `Code.gs`); invalid registrations and unknown `formType`s get `invalid`. The website shows its general "Something went wrong" message for these.
- **Contact numbers** arrive as `09XXXXXXXXX` and are stored as plain text, so the leading 0 is kept.
- **One registration per person** (entries feed the raffle). Before saving, the script compares the new registration with every row in Preregistration:
  - **Same contact number** → `duplicate`, nothing saved. Numbers are compared by their last 10 digits, so `09171234567`, `'09171234567`, `9171234567` (stored as a number) and `+639171234567` all match. Shared numbers get no exception.
  - **Same name and batch** → `duplicate`, nothing saved. Names are compared lowercase, trimmed, with repeated spaces collapsed and periods and commas removed, so `Juan Dela Cruz` matches `  juan  dela cruz.`.
  - **Same name, different batch** → saved, with "Possible duplicate: same name, different batch" in **Review Note** (column K) for you to check.

  On `duplicate`, the website shows "You're already registered!" with a link to Ma'am Divine Albos. To let someone register again (for example, to correct their details), delete or edit their row first. To test the rules, run **`testDuplicateCheck`**: it logs PASS/FAIL for each case and deletes every row it adds (fake numbers `0999000000X`, names starting "Test Duplicate Check").
- **"Already registered on this device":** after a successful registration, the website remembers it in the browser (`localStorage`) and shows a small note on later visits. It's only a hint: it never blocks the form, so someone can register a family member from the same phone.
- **Formulas:** any value starting with `=`, `+`, `-` or `@` is stored as plain text, never run as a formula.
- **Spam:** the hidden "website" field is a honeypot. If a bot fills it in, the script answers `{ ok: true }` and writes nothing.
- **Errors:** failed runs are listed in the Apps Script editor under **Executions** (left sidebar).
- **Timestamps** are written in Philippine time (`Asia/Manila`).
