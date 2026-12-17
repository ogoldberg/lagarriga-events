# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is
Agenda La Garriga (agendalagarriga.org): a static page that shows the public Google calendar
"La Garriga Events" as a filterable list in English, Catalan and Spanish, plus a daily ingester that
adds town-hall events and approved visitor submissions to that calendar.

## Commands
- `npm install` once.
- Tests: `npm test` (runs the suites in `test/` and `ingest/`). One test: `node --test --test-name-pattern "<name>" <file>`.
- Local site: `portless lagarriga-events sh -c 'npm run build && npx vercel dev --listen $PORT --yes'` -> https://lagarriga-events.localhost:1355
- Collect ingest candidates: `node ingest/collect.mjs [--max N] [--skips FILE] [--out DIR]` (writes `ingest/work/<today>-<HHMMSS>-<random>/`, git-ignored; `node ingest/gate.mjs new-run` allocates one).
- Submissions: `node ingest/submissions.mjs pull <runDir> [--max N]` and `node ingest/submissions.mjs done <runDir>`.
- Gate: `node ingest/gate.mjs check|fingerprint|publish-list|may-send|record|record-failed|unresolved|summary <runDir> [id]`.
- Deploy (no Git integration; pushing does not deploy): `vercel deploy --prod --scope oren-goldbergs-projects-c0a37bd5`,
  then `vercel cache purge --type cdn --yes --scope oren-goldbergs-projects-c0a37bd5` (the cached API answer survives a redeploy).
  Never use the `workitlabs` team.

## Architecture
- `public/index.html` is the whole site (inline CSS/JS). It fetches `/api/events`. The build stages the static page and BotID client in `dist/` (git-ignored).
- `api/events.js` (Vercel function) reads the calendar's public iCal feed, expands repeats with `ical.js`,
  returns JSON, CDN-cached 15 min. `parseIcs` is also used by the ingester for dedupe.
  Each repeat of a series carries `series` (RRULE, first start/end, EXDATEs) so the page's per-event
  "add to calendar" buttons add the whole series. Every event row has Google / Apple-Outlook / Share buttons;
  a shared link is `/?e=<event id>`. Every button and link sends a PostHog event (catch-all `ui_click`).
- Event text follows `FORMAT.md`: title `English | Català | Español`; description blocks `[en] [ca] [es] [links] [meta]`;
  `[meta] source:` stores the official URL or `submission:<id>`. The page picks the language part and block.
  Keep canonical towns in `TOWNS` and `api/submit.js` in sync when adding a town.
- `api/submit.js` takes anonymous event suggestions, checks BotID and rate limits, and writes to private
  Vercel Blob. Its deployment needs `BLOB_READ_WRITE_TOKEN` and `SUBMIT_SALT`. The ingester needs the
  same Blob token.
- History: `node scripts/build-history.mjs` writes the production pages: v1 `public/history.html` (from
  `history/content`, all three languages) plus the narrative parts listed in `history/narrative/progress.json`
  (`public/history/<part>.html`, `public/history/sources.html`) in that file's languages. v1 links to them.
  It refuses unless `node scripts/history-coverage.mjs --check-reports` is current for those pages.
  `--draft --out <dir>` builds the full narrative preview.
- `ingest/`: daily ingester, run as a cloud scheduled Claude task that follows `ingest/RUN.md`.
  `collect.mjs` reads `sources.json` (Diputació de Barcelona agenda RSS `/rss/12`, one iCal), drops events
  already on the calendar (by `sourceKey`: host + DIBA numeric page id) or in the skip ledger, fetches pages.
  `submissions.mjs pull` appends private suggestions to that run (expired ones are deleted). `submissions.mjs done`
  removes suggestions after the publish step that were published (for their current approved draft), skipped
  or rejected, once its last receipt is 10 min old (`RECEIPT_HOLD_MS` in lib.mjs: the API creates no record 10 s after
  receiving a request, so a request received earlier can no longer write). A suggestion is never deleted because of another one's state: held duplicates (`held.json`)
  and copies sent from another IP stay pending (rule at the top of `ingest/submissions.mjs`).
  Drafter sub-agents (`DRAFTER.md`) write `drafts/<id>.json`; separate fresh reviewer sub-agents (`REVIEWER.md`)
  write `reviews/<id>.json` with the draft's fingerprint. `gate.mjs publish-list` only emits drafts that pass
  `checkDraft` (lib.mjs) and whose approved fingerprint still matches; those are created via the Google Calendar
  connector. Permanent skips persist on branch `claude/ingest-state` (`skips.json`, via `ingest/skips.sh load|save`),
  and so do issued-but-unreconciled creates (`issued.json`, via `skips.sh issued-load|issued-save`, each run's copy
  in its run dir): `publish-list` lists nothing while any is unresolved (`gate.mjs unresolved`); `issued-save` is
  refused if the branch moved since `issued-load`; each create needs `gate.mjs may-send` first (this run's
  lease and its reservation in one fetched commit of the saved branch, within 2 h of issue); `record-failed` only accepts a failure 12 h after issue.
  A candidate with the source and start time of a recorded or listed create is held, whatever its id or title.
  `record` turns a reservation into a receipt on `issued.json` (eventId, createdAt): later runs treat it as on
  the calendar (collect, the submission pull and publish-list) whatever the feed shows. `collect.mjs` prunes a
  receipt only once its day has passed and it was recorded more than 7 days ago (`pruneReceipts` in lib.mjs),
  never because one calendar read shows the event (another read may lag).
  One run at a time: `skips.sh lock-acquire|lock-check|lock-release RUN` (run lease `run-lock.json` on the same
  branch, 6 h; every push is fenced on the exact tip it read, `--force-with-lease`); `save`/`issued-save` write only on top of this run's live lease, and every branch read
  fetches into a fresh ref (a failed fetch is an error, never a stale copy). Tests use `ingest/fake-git.mjs`.

## Keep as is
- Calendar ID is hard-coded in `api/events.js` and `ingest/lib.mjs`.
- localStorage prefix `lge.` and event UID suffix `@lagarriga-events` (changing them resets visitor settings / duplicates added events).
- Analytics: PostHog, cookieless.
  `?me=1` turns analytics off on that device (localStorage `lge.analytics-off`), `?me=0` turns it back on.
- Commits on main need `[allow-commit-on-main: <reason>]` (loopkit guard); otherwise work on a branch.

## Pull request review

Use [Loopkit review](docs/review.md) for changes to this repository. A fresh reviewer checks the proposed commit. An author’s test run alone cannot clear review. Event approval in the daily ingester remains a separate process.
