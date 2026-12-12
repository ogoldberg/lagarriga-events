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
