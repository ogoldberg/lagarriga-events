# Report a mistake: design

Date: 2026-12-11. Status: approved by the owner on 2026-12-11.

## Intent

Let visitors tell us when something on the site is wrong: an event on the calendar (wrong date, time or place, cancelled, duplicated) or a statement on the history page. Nobody reviews the calendar before things go public, so readers are the best way to catch mistakes. The owner wants to be involved only where judgement is needed.

## Goals

- A "Report a mistake" link on every event in the list and in every history chapter, opening a short form in the visitor's language (en/ca/es).
- Calendar reports are handled by the daily ingester: it applies a fix only when the event's own source page confirms it; anything else goes to the owner.
- History reports must include a source link. The ingester checks the source and prepares the change; the owner approves it before it goes live.
- Every run's summary lists the reports received and what happened to each.

## Non-goals and anti-goals

- No accounts, no public comments, no visitor email collected (no personal data to look after).
- Never change or delete a calendar event on a report alone. A fix needs the event's own source page (or, for history, a cited source the agent opened) to support it.
- Never change the history page without the owner's approval.

## Approaches considered

- (a) Every report to the owner: safest, but ongoing work for them.
- (b) The agent handles everything: no work for the owner, but history changes without a person looking.
- (c) **Chosen by the owner:** the mix above.

Owner decisions of 2026-12-11: owner handoffs go to a private repository, never this public one; a confirmed cancellation relabels the event (title parts prefixed `CANCELLED: ` / `CANCEL·LAT: ` / `CANCELADO: ` and a first description line with the source link) instead of deleting it; a report on one date of a repeating event fixes only that occurrence unless the source page says the whole series changed.

## How it works

### Form and API

- Reuses the "propose an event" machinery: BotID, the minimum form age, per-IP and global caps, the private Blob store and the same validation style. A new endpoint `api/report.js` stores records under `reports/` (separate caps, e.g. 5 per IP per day, 300 pending).
- Event report fields: the occurrence, filled in by the page as the event's UID plus the occurrence's original start (for a repeating event its recurrence id, which stays the same when one date is moved; `api/events.js` adds it to each item) and the start shown; what is wrong (required text), the correct information (optional), a source link (optional). The ingester resolves UID + original start to the calendar's writable instance id through the connector; a target that does not resolve to exactly one occurrence goes to the owner.
- History report fields: the chapter (filled in by the page), what is wrong (required), a source link (required).
- Link validation. Submissions keep exactly their current link rule (a single http(s) URL without credentials); nothing in this feature changes what `api/submit.js` accepts. The report endpoint applies that rule plus its own extra check: no `localhost`, no dotless host, and no private or reserved IP literal (using the address ranges in `ingest/public-link.mjs`). The API does no DNS lookup, so the real protection is at fetch time: every server-side fetch of a report link or event source page goes through `getPublicText` in `ingest/public-link.mjs`, which checks each resolved address and each redirect.

### Daily ingester

- `ingest/reports.mjs pull <RUN>` reads pending reports into the run directory (same consistent-read and per-record error handling as submissions).
- **Event report:** a sub-agent (instructions in `ingest/REPORTS.md`) compares the report with the event's `[meta] source:` page and the calendar. If the source page confirms a change (new date or time, venue, cancellation), it prepares a fix naming: the target occurrence's writable event id, the operation (update or cancel), the scope (this occurrence, or the whole series only when the source page says the series changed), the event's revision as read (its `etag`/`updated`), the fields the source confirms, and the new fields. A fix changes only those fields: the event keeps its original metadata, including the `[meta] added:` date of the day it was first added, so a fix is checked by its own correction rule (same structure checks as a new event, original metadata unchanged, only the confirmed fields different) rather than by the new-event rule that the added date is the run date. The only addition is an opaque tag (`[meta] fix:` plus random characters) that lets a later run recognise its own write; the calendar feed is public, so the report id is never written into an event. A separate fresh reviewer approves that whole fix by fingerprint. The write is conditional on the reviewed revision: it is sent as a Google Calendar `events.patch` with `If-Match: <reviewed etag>`, so an owner edit made at any point after review, including between the gate's preflight read and the write, makes Google refuse the write (412) and the report goes to the owner. Before the write, the approved fix (target, revision, the exact new event and its tag) is stored in the private report store, outside the run, so that if the run stops after Google accepted the write but before the outcome was recorded, the next run reads the event, sees its tag and the approved content with a newer revision, and records the fix as done without writing again; if the event still has the old revision the write never happened and the report is handled afresh; anything else goes to the owner. The Google Calendar connector cannot send `If-Match` (its `update_event` takes no etag; checked 2026-12-11), so report fixes are never written through it; they need a write credential the owner provides (a service account the calendar is shared with). Without it there is no automatic write, and every approved fix goes to the owner with the change ready to apply. If the event has no source page, the page does not confirm the report, the target cannot be matched to exactly one occurrence, or the revision changed since review, the report goes to the owner.
- **History report:** the agent opens the cited source, checks the claim, and if it holds, opens a GitHub pull request named like any ordinary correction (branch `correction/<chapter>-<random>`, title `History correction: <chapter>`; never the report id) that keeps the page's evidence chain whole: the new or changed fact in `docs/history/facts.json` with its verbatim passage, any new source in `sources.json`, a fresh independent verifier's check of that fact (recorded in `docs/history/verification.md`, `verified: true` only after it), the corrected text and notes in all three languages, and `public/history.html` rebuilt by `npm run history` (the build check fails if it does not match the inputs). A visitor's link becomes a cited source only as a publication-ready citation: the page's canonical address without tracking, session, share or signature parameters, with the title and publisher from the page; a link that cannot be cleaned that way is not cited and the report goes to the owner. The owner merges it, or not; a merge does not deploy by itself (deploys stay manual).
- **Reports for the owner** become one issue each in a **private** GitHub repository (`ogoldberg/lagarriga-reports`, chosen by the owner on 2026-12-11; GitHub emails the owner), titled with the report id so a retry finds it, carrying what was reported, the event or chapter, and why the agent did not act. This repository and the calendar feed are public: visitor text, visitor links, report ids and anything that could identify a person never go into a public issue, a branch name, a pull request title or description, a commit, or a calendar event. A history correction PR quotes only the cited source, never the report. Which report led to which pull request is recorded only privately (in the private report store and the private issue). The agent closes nothing itself.
- **Report outcomes.** A report is terminal only after a durable outcome is recorded with its proof: the calendar fix applied (the outcome carries the approved fix as stored before the write and the event as reread after it: same event, newer revision, the approved content and tag), the history PR opened (its URL is a pull request in this repository from the branch recorded for the report in the private store), or the owner handoff created (its URL is an issue in `ogoldberg/lagarriga-reports`); or it was a duplicate of a report already handled (the outcome carries that report's terminal outcome, from this run or as stored by an earlier one). An outcome without its proof, or pointing at another repository, does not count. Every outcome is findable from private state (the stored fix and the event's opaque tag, the stored PR branch, the report id in the private issue title), so a retry first looks for an existing outcome and does not apply or file twice. The outcome is stored privately before the report is deleted and kept afterwards, so a later duplicate can point at it. Only terminal reports are deleted from the store, conditional on the ETag read (as submissions are). A report whose calendar write, PR or handoff failed stays pending for the next run, and the run summary lists it as failed with the reason.

### Checks

- Tests for `api/report.js` validation and caps, `reports.mjs` pull/done, and the gate's handling of approved event fixes: an update is applied only with a matching reviewer fingerprint covering target, operation, scope, revision and fields; cancelling one moved occurrence of a series leaves the series and its other dates unchanged; an edit to the event after review (revision changed) stops the write and sends the report to the owner, including an edit between the preflight read and the write (the conditional write gets 412); without the write credential nothing is written; a failed write keeps the report pending; a retry after a crash finds the existing outcome by report id and does not repeat it; a calendar write that succeeded just before a crash is recognised by the next run from the stored fix and cleared without a second write; a duplicate of a report fixed in an earlier run is cleared with that report's stored outcome; a fix to an event added on an earlier day keeps its original added date and changes only the confirmed fields; no public branch, PR or event carries a report id, and a visitor link is cited only as a clean canonical address; each incomplete or mismatched outcome (a fix without its reread, a PR or issue URL in the wrong repository, a duplicate of a report with no terminal outcome) keeps the report in the store; report links that are not public are refused by the report API while submission links behave as before, and the ingester fetches report links only through the public-address check.

## Left to the builder

- Wording and placement of the link and form within the existing style.
- Issue and PR templates.

## Follow-up decided 2026-12-11: edits to published submissions

A visitor's edit to a submission that is already on the calendar becomes a calendar update through the same conditional write (`If-Match` on the reviewed revision, the service-account key), after the same drafter and fresh reviewer approval, and only when the edit comes from the same submission lineage (the same private IP path and an unbroken `revises` chain back to the published submission). The update keeps the event's original added date. A 412, or no key, sends it to the owner as a private issue. Until that lands (corrections plan Task C6) the ingester keeps skipping and logging such edits.

## Owner setup needed

- The owner creates the private repository `ogoldberg/lagarriga-reports`.
- The daily ingest task needs GitHub access (to open PRs here and issues in the private `lagarriga-reports` repository) in its cloud environment, as well as `BLOB_READ_WRITE_TOKEN`.
- For automatic event fixes and submission edits only: a Google Cloud service account the owner shares the calendar with ("Make changes to events"), its key (`GOOGLE_CALENDAR_SA_KEY`) in the same environment. Without it, approved event fixes and edits go to the owner instead of being written.
