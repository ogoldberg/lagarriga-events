# Daily ingest run

You are running the daily ingester for Agenda La Garriga (agendalagarriga.org). It adds new events
from nearby town-hall agendas to the public Google calendar "La Garriga Events". No person reviews the
result, so quality comes from the steps below: a drafter writes each event, a separate reviewer with a
fresh context checks it against its source, and `ingest/gate.mjs` lets onto the calendar only drafts
that pass the format check and were approved in exactly that form. Never add an event any other way.

You orchestrate. Do not draft or review events yourself; sub-agents do that, each started fresh with
the Agent tool. Work from the repository root.

## 1. Set up
```
date
npm ci
git fetch origin claude/ingest-state && git show origin/claude/ingest-state:skips.json > /tmp/skips.json || echo '{}' > /tmp/skips.json
node ingest/collect.mjs --max 30 --skips /tmp/skips.json
```
`collect.mjs` prints a report and the run directory (`ingest/work/<today>`, call it RUN). If it exits
with an error, stop and report the error: nothing can be added safely. A source with an `error` in the
report is skipped for this run; mention it at the end. If there are 0 candidates, go to step 5.

## 2. Draft
Split the candidate ids (`ls RUN/candidates`, file names without `.json`) into batches of 5. Start one
drafter sub-agent per batch, up to 6 at a time, with this prompt:

> Read ingest/DRAFTER.md and follow it. RUN is `<RUN>`. Your ids: `<id1> <id2> ...`.

Wait for all of them. Every id must have `RUN/drafts/<id>.json`; start a drafter again for any missing.

## 3. Review
List the drafts with `"decision": "add"`. Split them into batches of 5 and start one reviewer sub-agent
per batch, never reusing a drafter, with this prompt:

> Read ingest/REVIEWER.md and follow it. RUN is `<RUN>`. Your ids: `<id1> <id2> ...`.

## 4. One revision round
For ids whose review says `REJECT`: start a new drafter sub-agent with

> Read ingest/DRAFTER.md and follow it, section "Revising after review". RUN is `<RUN>`. Revise ids: `<ids>`.

then a new reviewer sub-agent (step 3 prompt) for those ids that are still `add`. Do not run a third round.

## 5. Publish
```
node ingest/gate.mjs publish-list RUN
```
It prints a JSON list of `{id, args}`. For each entry call the Google Calendar connector's
`create_event` with exactly `args`, changing nothing. When it succeeds, run
`node ingest/gate.mjs record RUN <id> <the created event's id>`. If a create fails, note the error and
go on with the next one; do not retry more than once.

## 6. Remember skips and report
```
node ingest/gate.mjs summary RUN
```
Then save the drafter's permanent skips so later runs don't redo them:
```
git fetch origin claude/ingest-state && git switch -c ingest-state origin/claude/ingest-state || git switch --orphan ingest-state
node -e 'const fs=require("fs");const a=fs.existsSync("skips.json")?JSON.parse(fs.readFileSync("skips.json")):{};Object.assign(a,JSON.parse(fs.readFileSync(process.argv[1])));fs.writeFileSync("skips.json",JSON.stringify(a,null,1))' RUN/new-skips.json
git add skips.json && git commit -m "Ingest skips <today>" && git push origin ingest-state:claude/ingest-state
```
(RUN is relative to the main checkout; use its absolute path here. On the orphan branch only
`skips.json` is committed.) If the push is refused, say so in the report; the run's events are added either way.

End with the content of `RUN/summary.md`, the sources that failed, and any create errors.
