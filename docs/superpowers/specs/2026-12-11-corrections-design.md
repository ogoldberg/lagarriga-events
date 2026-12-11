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

## How it works

### Form and API

- Reuses the "propose an event" machinery: BotID, the minimum form age, per-IP and global caps, the private Blob store and the same validation style. A new endpoint `api/report.js` stores records under `reports/` (separate caps, e.g. 5 per IP per day, 300 pending).
- Event report fields: the event (its UID and start, filled in by the page), what is wrong (required text), the correct information (optional), a source link (optional).
- History report fields: the chapter (filled in by the page), what is wrong (required), a source link (required, checked as a public http(s) URL the same way submission links are).

### Daily ingester

- `ingest/reports.mjs pull <RUN>` reads pending reports into the run directory (same consistent-read and per-record error handling as submissions).
- **Event report:** a sub-agent (instructions in `ingest/REPORTS.md`) compares the report with the event's `[meta] source:` page and the calendar. If the source page confirms a change (new date or time, venue, cancellation), it prepares an update or cancellation; a separate fresh reviewer approves it, and the gate applies it through the Google Calendar connector, like new events. If the event has no source page, or the page does not confirm the report, the report goes to the owner.
- **History report:** the agent opens the cited source, checks the claim, and if it holds, opens a GitHub pull request with the corrected text in all three languages and the new or changed note. The owner merges it, or not; a merge does not deploy by itself (deploys stay manual).
- **Reports for the owner** become one GitHub issue each in the repository (title, what was reported, the event or chapter, why the agent did not act). GitHub emails the owner. The agent closes nothing itself.
- Processed reports are deleted from the store, as submissions are; the run summary lists them.

### Checks

- Tests for `api/report.js` validation and caps, `reports.mjs` pull/done, and the gate's handling of approved event fixes (an update is applied only with a matching reviewer fingerprint, as for new events).

## Left to the builder

- Wording and placement of the link and form within the existing style.
- Issue and PR templates.

## Owner setup needed

- The daily ingest task needs GitHub access (to open issues and PRs) in its cloud environment, as well as `BLOB_READ_WRITE_TOKEN`.
