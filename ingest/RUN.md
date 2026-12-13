# Daily ingest run

You are running the daily ingester for Agenda La Garriga (agendalagarriga.org). It adds new events
from nearby town-hall agendas and visitor submissions to the public Google calendar "La Garriga Events". No person reviews the
result, so quality comes from the steps below: a drafter writes each event, a separate reviewer with a
fresh context checks it against its source, and `ingest/gate.mjs` lets onto the calendar only drafts
that pass the format check and were approved in exactly that form. Never add an event any other way.

You orchestrate. Do not draft or review events yourself; sub-agents do that, each started fresh with
the Agent tool. Work from the repository root.

## One run at a time
Only one ingest run may work at a time; two concurrent runs are not supported. A run lease on branch
`claude/ingest-state` (`run-lock.json`: run name, run directory, a random token, acquiredAt,
expiresAt) enforces this. `skips.sh lock-acquire RUN` takes it with a compare-and-swap git push: if
another run holds a live lease, or another run changed the branch at the same moment (the push is
refused), it exits 1 and this run stops at once, publishing nothing and releasing nothing. A lease is
taken for 6 hours, far longer than a run takes; once it has expired, a later run may take it over
(again by compare-and-swap). Every create is authorized by `gate.mjs may-send`, which re-reads the
lease and refuses unless it is still this run's with more than the 2-hour send window left, so a run
that paused past its lease sends nothing. Every shared write (`issued-save`, `save`) is made only on
top of a branch commit whose lease is still this run's (the token in `RUN/run-lock.json`, not
expired), and the push is a compare-and-swap on that commit. **Once this run has lost its lease (any
`may-send`, `lock-check`, `issued-save` or `save` says the lease is held by another run, expired, or
held by no run), the run stops: no more creates and no more shared writes.** Report it and end; do not
release. Every read of the branch fetches it afresh; if the fetch fails, the command fails (it never
reads an older local copy), and you treat that as a refusal. Release the lease at the very end
(step 6), and also whenever you stop the run early for another reason after acquiring it.

What remains: a run paused between its last lease check (`may-send`) and the `create_event` call for
longer than the send window could still create an event after another run took the lease over. That
window is bounded by the send window and accepted.

## 1. Set up
In this order: allocate the run directory, take the lease, load the ledgers, then read the calendar
and collect.
```
date
npm ci
node ingest/gate.mjs new-run
```
`new-run` creates a new, empty run directory (`ingest/work/<today>-<HHMMSS>-<random>`; it never reuses
one) and prints its path: call it RUN. Then take the lease:
```
bash ingest/skips.sh lock-acquire RUN
```
If it exits non-zero, stop and report it (another run holds the lease, or the branch changed under
it): do nothing else, and do not release. From here on, release the lease whenever you stop (step 6).
Then load both ledgers, once each, here and never again during the run:
```
bash ingest/skips.sh load RUN/skips.json
bash ingest/skips.sh issued-load RUN/issued.json
```
`load` reads the saved skip ledger (branch `claude/ingest-state`); it starts empty only when
that branch does not exist yet. `issued-load` reads the issued ledger from the same branch: Calendar
creates an earlier run issued and never reconciled (for example because it was interrupted).
`gate.mjs` keeps this run's copy at `RUN/issued.json`; `issued-load` also writes `RUN/issued.json.base`,
the branch commit it read, and every later `issued-save` is refused if the branch has moved since.
The issued ledger also holds receipts: creates a run recorded (step 5), kept for at least 7 days after it was
recorded and until the event's day has passed, whichever is later, so this run does not list them again while its calendar snapshot lags. A receipt
is never dropped because one read of the calendar shows the event: another read may still lag.
If either fails, stop, release the lease and report the error. Then read the calendar and collect:
```
node ingest/collect.mjs --max 100 --skips RUN/skips.json --out RUN
```
`collect.mjs` reads the calendar, prints a report and writes `RUN/candidates.json`. It counts every
receipt in `RUN/issued.json` as on the calendar, and removes from that file the receipts that are both for a
past day and recorded more than 7 days ago; the next `issued-save` stores that. The submission pull and
`publish-list` also count those receipts as on the calendar (a revision of a recorded submission or a
copy of its form, on any day, is held back). If it fails, stop,
release the lease and report the error: nothing can be added safely. A source with an `error` in the
report is skipped for this run. Mention it at the end. Unbrowser sources need `UNBROWSER_API_KEY` in
the task environment. A missing key is reported as an error for each affected source and the run
continues. Then pull the oldest pending submissions:

```
node ingest/submissions.mjs pull RUN
```

If the pull fails, including when `BLOB_READ_WRITE_TOKEN` is missing, report it as a failed source
and carry on with the town-hall candidates. Use the combined candidate list in `RUN/candidates.json`
to determine whether to draft. If there are no candidates, go to step 5.

## 2. Draft
Split the candidate ids in `RUN/candidates.json` into batches of 5. Start one
drafter sub-agent per batch, up to 6 at a time, with this prompt:

> Read ingest/DRAFTER.md and follow it. RUN is `<RUN>`. Your ids: `<id1> <id2> ...`.

Wait for all of them. Every id must have `RUN/drafts/<id>.json`; start a drafter again for any missing.

## 3. Review
List the drafts with `"decision": "add"`. Split them into batches of 5 and start one reviewer sub-agent
per batch, never reusing a drafter, with this prompt:

> Read ingest/REVIEWER.md and follow it. RUN is `<RUN>`. Your ids: `<id1> <id2> ...`.

## 4. One revision round
For ids whose review says `REJECT` (not `HOLD`, a deferred same-run duplicate): start a new drafter sub-agent with

> Read ingest/DRAFTER.md and follow it, section "Revising after review". RUN is `<RUN>`. Revise ids: `<ids>`.

then a new reviewer sub-agent (step 3 prompt) for those ids that are still `add`. Do not run a third round.

## 5. Publish
First reconcile every create issued before, by this run or an earlier one:
```
node ingest/gate.mjs unresolved RUN
```
It lists every issued create with neither receipt as
`{run, id, fingerprint, summary, startTime, source, issuedAt, failureFrom}` (`run` is the run directory
that issued it; `source` is the exact `source:` value the gate sent, which you need even when this run
has no candidate for that id). For each, look on the calendar (Google Calendar connector) for an event
at that start time whose description's `[meta]` block has the line `source: <source>`, with exactly
that value (the summary helps you find it; the source decides). If it is there, run
`node ingest/gate.mjs record RUN <id> <its event id> <fingerprint>`. If it is not, run
`node ingest/gate.mjs record-failed RUN <id> <fingerprint>`; it records the failure only from
`failureFrom` (12 hours after the create was issued: until then the create may still be in flight and
land late). Before that it refuses (exit 1) and the entry stays unresolved: leave it, do not retry, and
let a later run look again. Always use this run's RUN, even for an entry an earlier run issued. Never
create an event for an unresolved entry directly: once it is recorded as failed, a later
`publish-list` issues it again if its draft is still approved.
If you recorded any, save the ledger: `bash ingest/skips.sh issued-save RUN/issued.json`.
If that save is refused, stop the publish step (create nothing) and go to step 6 (or, if it says this
run does not hold the lease, stop the run: see "One run at a time").
Then:
```
node ingest/gate.mjs publish-list RUN
bash ingest/skips.sh issued-save RUN/issued.json
```
`publish-list` refuses (exit 1, nothing listed) while any issued create is unresolved, naming them on
stderr; if any entry is still unresolved after reconciling, publish nothing this run and go to step 6.
`publish-list` adds every create it lists to the issued ledger; `issued-save` stores that ledger on
`claude/ingest-state`. **Call `create_event` only after this `issued-save` has succeeded (exit 0).**
It is refused when another run saved the ledger after this run loaded it: that run may be publishing
the same events. If it is refused or fails for any reason, create nothing from this list: stop the
publish step, report the error, and go to step 6. The list is dropped (it never reached the saved
ledger), and the next run loads the newer ledger and lists again.

`publish-list` prints a JSON list of `{id, args, fingerprint}`. It reports on stderr any approved draft it holds back as a
duplicate of another event in this run (also written to `RUN/held.json`; a held submission stays
pending), any older version of a submission the visitor edited during the run (only the newest is
listed), and any draft or review file it could not read (that candidate is not published; the others are). For each entry, in turn:

1. Immediately before the create, run `node ingest/gate.mjs may-send RUN <id> <the entry's fingerprint>`.
   It re-reads the saved lease and ledger from one fetched branch commit and exits 0 only if, in that
   commit, the lease is still this run's with more
   than 2 hours left, the ledger still holds this run's reservation for exactly that entry, and the
   entry was issued less than 2 hours ago (its send window). If it exits non-zero,
   do not call `create_event` for this entry or any later one, and do not run `record-failed` for any
   of them: they stay unresolved and a run 12 hours after they were issued checks the calendar for
   them. Go on to record the creates that succeeded and save (below).
2. Right after `may-send` exits 0, call the Google Calendar connector's `create_event` with exactly
   `args`, changing nothing. Never call it later than that, and never without a fresh `may-send`.

When a create succeeds, run
`node ingest/gate.mjs record RUN <id> <the created event's id> <the entry's fingerprint>`, with the
fingerprint from the same entry whose `args` you sent, so the record is of exactly what was created.
`record` turns the entry's reservation into a receipt (source, start, summary, event id, time); once
saved, every later run holds back that occurrence (same source and start, or the same event by title),
and any revision or copy of the same form of that submission, until the receipt expires (its day has passed and
it was recorded more than 7 days ago), even if its own calendar snapshot does not show it. If a create fails, note the error and
go on with the next one; do not retry it (the failed call may have created the event after all, and a
retry would add it twice). Do not run `record-failed` for it in this run: an error does not prove that
no event was created, so the entry stays unresolved and a run at least
12 hours later checks the calendar for it (by its source) and records it or its failure. Until every
create is recorded either way, `publish-list` lists nothing at all. When you have recorded every
create that succeeded, save the ledger again:
```
bash ingest/skips.sh issued-save RUN/issued.json
```
If that fails, say so in the report: the next run will find these creates unresolved and reconcile
them against the calendar (it records each one it finds, which makes its receipt). If the publish step was interrupted (or you are not sure every create was
recorded), reconcile as at the start of this step before anything else.

## 6. Process submissions, remember skips and report

Once you have recorded all successful creates, remove the submissions this run finished with.
Run this if the pull succeeded. A submission is deleted only on the strength of its own state, never
another submission's: it was published (recorded for the draft that is approved now), skipped by the
drafter, or rejected by the reviewer. Past-dated submissions are deleted by the pull. Everything else
stays pending for the next run: an approved submission whose calendar create failed or that
`publish-list` held back as a duplicate, a same-run duplicate the drafter or reviewer deferred with a hold (it expires with its date if nothing else removes it), one
whose drafting or review did not finish (no draft or review, a format failure, an invalid draft or
review file, which is reported with its path), and a submission the visitor edited after the pull (it
is reported as changed since pull and comes back next run under a new id).

```
node ingest/submissions.mjs done RUN
```

Report any cleanup error and continue to the summary, which lists submissions and duplicates held
back by `publish-list` under their own headings.

```
node ingest/gate.mjs summary RUN
```
Then save the drafter's permanent skips so later runs don't redo them:
```
bash ingest/skips.sh save RUN/new-skips.json
```
It merges the new skips into the saved ledger and pushes one commit to `claude/ingest-state` without
checking anything out, only while this run holds the lease. If it fails (for example the push is
refused), say so in the report; the run's events are added either way. If it fails because this run
no longer holds the lease, do not release (step below): end with the report.

Finally release the lease (unless the run lost it):
```
bash ingest/skips.sh lock-release RUN
```
If it fails, say so in the report; the lease expires on its own 6 hours after it was taken.

End with the content of `RUN/summary.md`, the sources that failed, and any create errors.
