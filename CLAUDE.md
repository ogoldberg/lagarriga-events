# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is
Agenda La Garriga (agendalagarriga.org): a static page that shows the public Google calendar
"La Garriga Events" as a filterable list in English, Catalan and Spanish, plus a daily ingester that
adds town-hall agenda events to that calendar.

## Commands
- `npm install` once.
- Tests: `npm test` (runs `test/events.test.mjs`, `test/page.test.mjs`, `ingest/lib.test.mjs`, `ingest/gate.test.mjs`). One test: `node --test --test-name-pattern "<name>" <file>`.
- Local site: `portless lagarriga-events sh -c 'npx vercel dev --listen $PORT --yes'` -> https://lagarriga-events.localhost:1355
- Collect ingest candidates: `node ingest/collect.mjs [--max N] [--skips FILE] [--out DIR]` (writes `ingest/work/<today>-<HHMMSS>/`, git-ignored).
- Gate: `node ingest/gate.mjs check|fingerprint|publish-list|record|summary <runDir> [id]`.
- Deploy (no Git integration; pushing does not deploy): `vercel deploy --prod --scope oren-goldbergs-projects-c0a37bd5`,
  then `vercel cache purge --type cdn --yes --scope oren-goldbergs-projects-c0a37bd5` (the cached API answer survives a redeploy).
  Never use the `workitlabs` team.

## Architecture
- `public/index.html` is the whole site (inline CSS/JS). It fetches `/api/events`. `vercel.json` sets `outputDirectory: public`.
- `api/events.js` (Vercel function) reads the calendar's public iCal feed, expands repeats with `ical.js`,
  returns JSON, CDN-cached 15 min. `parseIcs` is also used by the ingester for dedupe.
  Each repeat of a series carries `series` (RRULE, first start/end, EXDATEs) so the page's per-event
  "add to calendar" buttons add the whole series. Every event row has Google / Apple-Outlook / Share buttons;
  a shared link is `/?e=<event id>`. Every button and link sends a PostHog event (catch-all `ui_click`).
- Event text follows `FORMAT.md`: title `English | Català | Español`; description blocks `[en] [ca] [es] [links] [meta]`;
  `[meta] source:` is the dedupe key. The page picks the language part/block; `TOWNS` in index.html maps a
  location to a town tag (a new ingest source's town must be added there).
- `ingest/`: daily ingester, run as a cloud scheduled Claude task that follows `ingest/RUN.md`.
  `collect.mjs` reads `sources.json` (Diputació de Barcelona agenda RSS `/rss/12`, one iCal), drops events
  already on the calendar (by `sourceKey`: host + DIBA numeric page id) or in the skip ledger, fetches pages.
  Drafter sub-agents (`DRAFTER.md`) write `drafts/<id>.json`; separate fresh reviewer sub-agents (`REVIEWER.md`)
  write `reviews/<id>.json` with the draft's fingerprint. `gate.mjs publish-list` only emits drafts that pass
  `checkDraft` (lib.mjs) and whose approved fingerprint still matches; those are created via the Google Calendar
  connector. Permanent skips persist on branch `claude/ingest-state` (`skips.json`, via `ingest/skips.sh load|save`).

## Keep as is
- Calendar ID is hard-coded in `api/events.js` and `ingest/lib.mjs`.
- localStorage prefix `lge.` and event UID suffix `@lagarriga-events` (changing them resets visitor settings / duplicates added events).
- Analytics: PostHog, cookieless.
- Commits on main need `[allow-commit-on-main: <reason>]` (loopkit guard); otherwise work on a branch.
