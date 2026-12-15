# Handoff (2026-12-13)

Who does what from now on:
- **Coding** happens in Oren's Claude Duet chat, in its own cloud workspace, pushing branches to
  `ogoldberg/lagarriga-events`.
- **The M5 session** handles only steps that need Oren's machine or accounts: Vercel deploys, env vars
  and secrets, and anything that touches production. Each production step needs Oren's OK.

Read `CLAUDE.md` first. It covers the architecture, commands, the event text format (`FORMAT.md`) and
the ingester design.

## Branches

| Branch | State | What it holds |
|---|---|---|
| `main` | live code | Site, `api/events.js`, `api/submit.js` (visitor submissions), history page, ingester. Latest: #13 (corrections design docs). |
| `feat/unbrowser-source` | **open PR #25**, 3 ahead of main | Ingest sources read through the Unbrowser API: Granollers, Cànoves, Bigues. Review: COMMENT, no blockers in the code. See Blockers. |
| `docs/history-narrative` | **open PR #18**, 19 ahead / 6 behind | Design and plan for history as a narrative in five parts. Waits on Oren. |
| `history/narrative` | integration branch, 2 ahead / 5 behind main | History narrative tasks T1 (#20) and T2 (#21), merged here, not into main. Rebase or merge main before the next task. |
| `claude/gate-duplicate-location-fix` | **no PR**, 1 commit, 9 behind | Gate fix: same-day events with similar titles in different places aren't duplicates (compares locations when both are known). Has a test. Needs a PR and review. |
| `claude/ingest-state` | data branch, never merge | The ingester's permanent skip ledger (`skips.json`), written by `ingest/skips.sh save`. |
| `docs/corrections` | merged as #13 | Nothing new. Can be deleted. |
| `feat/ingester` | merged earlier (squashed) | Stale. Can be deleted. |

## Deploys

- **Pushing to `main` does not deploy.** The Vercel project has no Git integration. Deploys come only
  from the CLI on the M5:
  `vercel deploy --prod --scope oren-goldbergs-projects-c0a37bd5`, then
  `vercel cache purge --type cdn --yes --scope oren-goldbergs-projects-c0a37bd5`.
  The API's 15-minute CDN cache survives a redeploy, so the purge is needed.
  Use the personal team only, never `workitlabs`.
- Build: `npm run build` copies `public/` to `dist/` and bundles the BotID client. Vercel serves `dist/`.
- Last production deploy: 2026-12-12 22:13 UTC, from the CLI. It isn't tied to a commit, so don't
  assume a given merge is live until the M5 session deploys it. The ingester work merged on 2026-12-12
  (#22, #23, #24) still needs Oren's OK for a deploy.
- The ingester doesn't run on Vercel. It's a daily cloud scheduled Claude task that checks out this
  repo and follows `ingest/RUN.md`, so ingester changes take effect on its next run after they reach
  `main`. No deploy is needed for them.
- Env vars (names only; values live in Vercel, and only the M5 session changes them):
  `SUBMIT_SALT` (production, development) and `BLOB_READ_WRITE_TOKEN` (production, preview).
  `feat/unbrowser-source` also needs an Unbrowser API key in the ingester's cloud environment.

## Blockers

1. **PR #25 (Unbrowser sources) needs a live run before it merges.** That run uses the Unbrowser
   API's new per-tenant LLM key (Unbrowser PR #310, in the Unbrowser repo). State on 2026-12-13: #310
   is approved and its database migration is applied in production. Before it can merge, Oren must
   OK setting the key-encryption secret on Railway, then the merge itself, which auto-deploys the
   Unbrowser API. After that: store this project's Anthropic key on our Unbrowser tenant, then run
   `node ingest/collect.mjs --max 5` against the live API. Also check Granollers coverage: the source
   reads 4 of about 44 listing pages. All of that is M5 work.
2. **PR #18 (history narrative design):** Oren is choosing between narrowing it, rescoping it or
   parking it. Don't build further narrative tasks until he decides.
3. **Production deploy of #22-#24:** waits on Oren's OK (M5).

## Conventions

- **Tests:** `npm test` runs `test/*.test.mjs` and `ingest/*.test.mjs` with `node --test`. Every bug
  fix starts with a failing test. Test ingester changes against real data
  (`node ingest/collect.mjs --max N`), not only unit tests.
- **No mock or fallback data.** If real data can't be fetched, fail loudly.
- **Branches:** `feat/<topic>`, `fix/<topic>` and `docs/<topic>` off `main`. Never commit to `main`
  directly; commits there need `[allow-commit-on-main: <reason>]`, which the loopkit guard enforces.
  Never force-push without asking Oren.
- **PR flow:** one PR per change. Squash-merge after an independent review approves and tests pass:
  `gh pr merge <N> --squash --delete-branch`. A REQUEST_CHANGES review blocks the merge until it's
  fixed. Only Oren merges past one.
- **Commit messages:** no AI-assistant credit lines.
- **Keep as is** (see CLAUDE.md): the calendar ID, the `lge.` localStorage prefix and the
  `@lagarriga-events` UID suffix. Changing them resets visitor settings or duplicates events.
- **Event text** follows `FORMAT.md`: title `English | Català | Español`, and the `[meta] source:`
  line is the dedupe key. A new source's town must be added to `TOWNS` in `public/index.html`.
- **No secrets** in the repo, in PRs or in this file. Never edit `.env`.

## Owner briefs (2026-12-15), to build in this order

### 1. Say the event's own language when the source states it
Oren: "Whenever we know the language of the event itself we should make sure to specify."
- `FORMAT.md`: when the source says what language the event is held in (play, talk, film, storytime,
  guided tour), every language block says it in one short sentence: "In Catalan." / "En català." /
  "En catalán."; "Original version with Spanish subtitles." / "Versió original subtitulada en
  castellà." / "Versión original subtitulada en castellano."; "Bilingual Catalan-Spanish." Omit it
  when unknown; never write "language not published".
- `ingest/DRAFTER.md`: "known" means the source says it ("en català", "en castellà", "VOSE", "VO",
  "versió original", "bilingüe", "in English") or the title does ("Hora del conte en anglès"). The
  page being in Catalan is NOT evidence; almost every source is. No language line for events without
  spoken content (markets, exhibitions, instrumental concerts). Applies to visitor submissions too.
- `ingest/REVIEWER.md`: the reviewer checks a stated language against the source text. It flags a
  language claim the source doesn't support, and flags a draft that omits a language the source
  clearly states.
- Optional, `checkDraft`: if a language sentence is present, all three blocks have one.

### 2. Daily repair pass for off-format calendar events (applies automatically)
Events reach the calendar by several routes (by hand, other sessions), so not all follow `FORMAT.md`.
Audit of the live feed on 2026-12-15: 282 events/series; 11 have no `[meta] source:` (Can Canturri
ceramics classes, Espai Jove Can Luna events, an open mic), so the ingester can add them again; 12
have missing or misplaced `[links]`/`[meta]` blocks; 42 have no `added:`. Oren decided that repairs
apply automatically, like new events, with no per-run approval.
1. **Find:** a new `ingest/repair.mjs` reads the calendar over the site's window and runs
   `checkEvent()`: the structural rules of `checkDraft` without the candidate-specific parts (three
   title parts, block order, link keys, one source line, `added:`, no emoji/HTML, location ending in
   a town known to `TOWNS`). Factor it out of `checkDraft` so both share one rule set. It writes the
   failing events and their current text to `RUN/repairs/`.
2. **Back up first:** save each event's original summary, location and description (with event id
   and series id) to the run folder and to `claude/ingest-state` (e.g. `repairs/<date>.json`) before
   any update, so every repair can be undone.
3. **Rewrite:** a repairer sub-agent (new `ingest/REPAIRER.md`) puts each event into the format.
   It keeps the existing facts and invents nothing. It translates missing language parts, moves a
   link found in the text to `[links]`, and sets `source:` to that link, or to `calendar:<eventId>`
   when there is none. It keeps an existing source, sets `added:` to the run date and applies brief 1
   when the original states the language. It keeps start/end/all-day and recurrence unchanged.
4. **Review and gate:** a fresh reviewer compares each repair with the original text (same
   fingerprint scheme as drafts: `reviews/repair-<id>.json`). A new `gate.mjs repair-list` emits
   only repairs that pass `checkEvent` and whose approved fingerprint still matches. RUN.md updates
   them with the Calendar connector's update_event (the series master for a repeating event, once).
   An event whose text changed since it was read is left for the next run.
5. **Report:** the run summary lists each repaired event (old title -> new title) and anything the
   reviewer refused.
6. **Tests:** unit tests for `checkEvent`, the repair gate and the backup file. Run it against the
   real calendar (`node ingest/repair.mjs` with no updates) and confirm it finds the 11 + 12 series
   above.
The first live run fixes those series. The M5 session reviews the PR.
