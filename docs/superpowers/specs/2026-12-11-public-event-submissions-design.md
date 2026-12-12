# Public event submissions

## Why
Anyone (residents, associations, schools, shops) should be able to suggest an event for
agendalagarriga.org. The owner will not review submissions by hand (see the ingester's design: quality
comes from automated drafting plus an independent reviewer). Light anti-spam is enough: the worry is
bots flooding the form and inappropriate or joke posts, not a determined attacker.

## Goals
- A "Submit an event" form on the site, in EN / CA / ES like the rest of the page.
- Submissions never go straight onto the calendar. The daily ingester picks them up and runs them
  through the same drafter -> independent reviewer -> gate pipeline as town-hall events, with extra
  rules for user-submitted content (appropriate, plausible, public, local).
- A submitted event appears within about a day, or not at all.

## Non-goals
- No accounts or login. No email notifications. No editing or deleting a submission after sending.
- No human moderation queue or admin page.
- No CAPTCHA puzzle.

## Anti-goals
- Never publish a submission unchecked, and never show pending submissions publicly.
- Never collect personal data we do not need (no email, no name; store only a salted hash of the IP).
- No mock storage or fallback: if storage is not configured, the endpoint fails with an error.

## How other sites do it
Community calendar plugins (e.g. The Events Calendar's Community Events) report spam floods once an
anonymous form is open, and pair a honeypot with an invisible bot check and an approval step before
anything is published. We do the same, with the approval step done by the reviewer agent.

## Approaches considered
1. **Form -> private Vercel Blob -> daily ingester (chosen).** The site's API function validates and
   stores each submission as a JSON file in a private Blob store. The ingester reads pending ones as
   candidates, drafts, reviews, publishes the approved ones, and deletes every processed file. Uses the
   existing pipeline; one new secret in the cloud ingest environment (the Blob token).
2. Form -> GitHub issue -> ingester. Needs a GitHub token in Vercel, and spam lands in the repo's issues.
3. Form -> a second "pending" Google Calendar. Needs Google service-account credentials in Vercel; the
   ingester would then read two calendars. More moving parts for no gain.

## Design

### Form (public/index.html)
- A "Submit an event / Proposa un acte / Propón un evento" button (footer or header, matching the
  page's existing style) opens a `<dialog>` with:
  - Event name (required, 3-120 chars)
  - Date (required, `type=date`, today up to 365 days ahead)
  - Start time (optional, `type=time`), End time (optional)
  - Town (required, `<select>` of the canonical town names derived from `TOWNS`, i.e. the part after
    `:` when present, deduplicated)
  - Venue / address (required, 3-160 chars)
  - Description (required, 20-1500 chars): what it is, who it is for, price, booking.
  - Link (optional, one http(s) URL)
  - Honeypot: a text input named `website` hidden from people (off-screen, `tabindex=-1`,
    `autocomplete=off`, `aria-hidden`). Must stay empty.
  - A hidden `t` field set to the time the dialog opened (ms since epoch).
- A short note in the dialog in the current language: every submission is checked before it appears;
  it appears within about a day if accepted; it must be a public event in one of the listed towns.
- On success: a thank-you message in the dialog. On error: the server's message, form kept as typed.
- All text strings go through the page's existing EN/CA/ES string mechanism.
- Track `submit_event` with PostHog (existing cookieless setup) on success only, no field values.

### Bot check
- Vercel BotID (`botid` package, basic mode, no keys). Client init protects `POST /api/submit`;
  the function calls `checkBotId()` and rejects bots with 403. Follow BotID's docs for a non-Next.js
  site (plain static `public/` + `api/` functions), including any `vercel.json` rewrites it needs.
  Verify against the installed package's docs/README, not memory.

### API: `api/submit.js` (POST only, JSON body)
Validation, in this order; each failure returns 4xx JSON `{error: "<message>"}`:
1. Method POST, `content-type: application/json`, body <= 8 KB.
2. Require an `idempotencyId` containing 8 to 64 ASCII letters, digits or hyphens. The form generates
   a UUID on first input and keeps it until a send succeeds. BotID rejects bots with 403.
3. Honeypot `website` non-empty -> respond 200 `{ok:true}` but store nothing (do not tell bots).
4. `t` missing, or less than 3 s before now, or more than 24 h old -> 400.
5. Field rules above (trim strings; strip control chars; reject HTML tags; date is a real date from
   today (Europe/Madrid) to +365 days; times `HH:MM`; end after start when both given; town is one of
   the canonical towns; link is one http(s) URL; description has at most 3 URLs in total).
6. List pending blobs. At `submissions/<iphash12>/<idempotencyId>.json`, an existing record returns
   200. If its event fields (title, date, timeStart, timeEnd, town, venue, description, link) differ
   from the request's (the visitor edited the form after a timeout), the record is overwritten with
   the new fields under a new `id`, keeping `receivedAt`, listing the earlier ids in `revises` and
   setting `updatedAt`. The new id makes the edit a submission of its own that the ingester drafts
   and reviews again. Requests are ordered by the time the server received them, taken when the
   handler starts, before it reads the body or awaits BotID: a request received
   before the stored version (its `updatedAt`, else `receivedAt`) changes nothing and returns 200. An
   identical resend received later keeps the record's fields, `id`, `revises` and `lang` but advances
   its receipt order: `updatedAt` is set to the resend's receipt time (a conditional overwrite, like an
   edit), so a request received before the resend and still in flight cannot replace the record
   afterwards. An identical resend received in the same millisecond as the stored version changes
   nothing and returns 200. A request with different fields received in the same millisecond as the
   stored version has an ambiguous order: it changes nothing and returns 409. The overwrite is conditional on the ETag read (`ifMatch`); if another
   request wrote in between, the record is read and compared again. This replace does not count
   against the caps below. The hash is the first 12 hex characters of SHA-256 over `SUBMIT_SALT` and the client IP
   (the first `x-forwarded-for` entry). At five pending blobs for the same IP hash uploaded on the
   current Madrid day, return 429. At 200 pending blobs across all IPs, return 503. Legacy dated
   pathnames count toward both limits.
7. Store with `@vercel/blob` `put(..., {access: "private", contentType: "application/json",
   addRandomSuffix: false})`: `{id, receivedAt, ipHash, lang, title, date, timeStart, timeEnd, town,
   venue, description, link, idempotencyId}`. `id` = `sub-<YYYYMMDD>-<8 hex random>`. Store without
   overwriting so concurrent retries of the same request keep one record (`allowOverwrite: true` is
   used only for the replace in step 6).
8. Respond 200 `{ok: true}`.
- Missing `BLOB_READ_WRITE_TOKEN` or `SUBMIT_SALT` -> 500 `{error: "submissions are not configured"}`.
  No fallback storage.
- `vercel.json`: add `api/submit.js` with `maxDuration: 10`. No caching on this route.

### Known limits

The five-per-IP daily cap and the 200-pending cap use a Blob list followed by a put. Concurrent
requests with different IDs can read the same counts and exceed either cap before their writes
become visible. BotID and the three-second minimum form age curb incoming traffic. The ingester's
`--max 15` limits how many submissions a scheduled run takes from the queue.

### Ingester
- New `ingest/submissions.mjs`:
  - `pull <RUN> [--max N]` (default 15, oldest first): lists `submissions/`, downloads each file, and
    adds a candidate per submission to `RUN/candidates/<id>.json` and to `RUN/candidates.json`
    (append to `candidates`, add `report.submissions = {pending, taken}`). Candidate shape:
    `{id, kind: "submission", town, url: link || null, submission: {...stored fields}, date: {dateStart,
    timeStart, dateEnd, timeEnd}, sameDayOnCalendar: [...], sameDayInRun: [...], pageText?, pageError?}`. If a link is given,
    fetch it like collect.mjs does (`pageText`/`pageError`). `sameDayOnCalendar` built the same way as
    collect.mjs (factor the shared calendar-reading code into lib.mjs rather than duplicating it).
    `sameDayInRun` contains the titles, locations and URLs of the other candidates starting that day.
    The pull deletes past submissions only; a copy with the same idempotency ID at another pathname
    (sent from another IP) is staged like any submission, never deleted because of another record.
    When a later pull finds a new version at a pathname already staged in the run, the superseded
    candidate and its draft and review leave the run; a Calendar receipt for a version `publish-list`
    already listed is still recorded (`gate.mjs record` checks `listed.json`, not the candidates), and
    publish-list then refuses the revision. Each delete is conditional on the ETag it read;
    a record the visitor changed since that read stays pending. It reports malformed records by pathname and continues with valid records.
    Missing `BLOB_READ_WRITE_TOKEN` -> exit 1 with a clear message; RUN.md treats that like a failed
    source (report it, carry on with town-hall candidates).
  - `done <RUN>`: deletes the Blob file of every submission candidate that was published (its
    `published.json` entry carries the fingerprint of the draft sent to Calendar, passed from the
    `publish-list` entry to `gate.mjs record`, and that equals its currently approved draft), has a skip
    draft, or has an add draft the reviewer rejected (a `REJECT` review whose fingerprint matches the
    current draft). No deletion is authorized by another Blob's state: an approved draft that
    `gate.mjs publish-list` held back as a duplicate (`RUN/held.json`, used by the summary) stays
    pending and expires with its date, and so does a same-run duplicate the drafter deferred (a `hold`
    draft) or the reviewer deferred (a `HOLD` review): the next run finds the preferred event on the
    calendar and skips it, or drafts it again if the preferred one was not published. Everything else stays pending for the next run: an approved
    submission that was not published, one with no draft or review yet, a draft that fails the format check or
    whose review is for another version, and one whose draft or review file is present but unreadable
    or invalid (JSON `null`, a draft without a valid decision, an add draft without an event object, a
    review without an `APPROVE`, `REJECT` or `HOLD` verdict). A missing file is not an error; an invalid one is
    an error that names the file, and cleanup continues with the other candidates.
- Draft format for a submission: `[meta] source: submission:<id>` (exactly one source line), then
  `form: <formKey>` when the record has an idempotency id (a hash of it, shared by copies of one form
  sent from several IPs, so an edited copy finds a published twin on the calendar); `[links] web: <link>` only when a
  link was given (no `web` line otherwise; the `[links]` block may then be empty). `checkDraft` must
  accept this for `kind: "submission"` candidates: source must equal `submission:<id>`, start date must
  equal `date.dateStart`, start time must equal `date.timeStart` when given, location must end with the
  town. The page and `api/events.js` must keep working with an event whose source is not a URL (check
  how `source` is used; dedupe in collect.mjs keys on URLs only and must ignore `submission:` sources).
- `DRAFTER.md`: a section for submission candidates. The submission text is the source (plus the link's
  page when given). Skip permanently when: not a public event people can attend in the listed towns;
  advertising for a business rather than an event; offensive, hateful, sexual, or mocking content;
  a joke or obviously fake; personal data about private individuals (phone numbers or emails of a
  private person are left out of the draft, not a reason to skip if the event is fine); already on the
  calendar. Write the three languages from whatever language the submitter used. Do not invent facts.
- `REVIEWER.md`: for submission candidates, check the same items against the submission (and link
  page), plus: the event is plausible, public, local, appropriate for a general audience listing, not
  spam or a joke. When a link is given and its page contradicts the submission (other date, other
  event), REJECT. When in doubt, REJECT.
- `RUN.md` step 1: after collect.mjs, run `node ingest/submissions.mjs pull RUN`; step 6: after
  recording creates, run `node ingest/submissions.mjs done RUN`. The summary lists submissions separately.
- `gate.mjs summary` handles submission candidates (no URL).

### Config the owner does once (not code)
- Create a private Vercel Blob store connected to the `lagarriga-events` project (sets
  `BLOB_READ_WRITE_TOKEN` in Vercel). Add `SUBMIT_SALT` (random) in Vercel env.
- Add `BLOB_READ_WRITE_TOKEN` to the cloud environment the daily ingest task runs in.

### Tests
- `api/submit.js`: unit tests for validation, honeypot, timing, rate limits and the not-configured
  error, with `@vercel/blob` and BotID injected/stubbed at the test seam only (tests, not product code).
- `checkDraft` for submission candidates; `submissions.mjs` candidate building and `done` selection.
- Page test (test/page.test.mjs style): canonical town list for the select.

## Left to the builder
Exact dialog styling and placement (match the page), string wording, module structure.
