// The ingester's checks and its publish gate. Nothing reaches the calendar
// unless this script lists it: a draft must pass the FORMAT.md check, and a
// separate reviewer must have approved that exact draft (its fingerprint).
//
//   node ingest/gate.mjs check <runDir> <id>       format problems of one draft (exit 1 if any)
//   node ingest/gate.mjs fingerprint <runDir> <id> fingerprint of a draft, for the reviewer
//   node ingest/gate.mjs publish-list <runDir>     { id, args, fingerprint } for every publishable draft;
//                                                  refuses (exit 1, lists nothing) while any issued create,
//                                                  of this run or an earlier one, is unresolved;
//                                                  keeps each listed draft in listed.json, by fingerprint,
//                                                  and adds each to the issued ledger;
//                                                  writes held.json (approved drafts held back as duplicates,
//                                                  each { duplicates: <id>, fingerprint: <held draft's> }), for
//                                                  the summary only: a held submission stays pending
//   node ingest/gate.mjs record <runDir> <id> <calendarEventId> <fingerprint>   note that the draft listed
//                                                  with that fingerprint (the one sent to Calendar) was published
//                                                  (accepted even after a later pull superseded the candidate);
//                                                  for a create an earlier run issued, it is recorded in this run.
//                                                  Its ledger entry becomes a receipt (see below)
//   node ingest/gate.mjs record-failed <runDir> <id> <fingerprint>   note that the Calendar create of the draft
//                                                  listed with that fingerprint failed: the event is not on the
//                                                  calendar SETTLE_HOURS or more after it was issued. Earlier it
//                                                  refuses (exit 1) and the create stays unresolved: one in flight
//                                                  may still land, so a lookup miss proves nothing yet
//   node ingest/gate.mjs may-send <runDir> <id> <fingerprint>   exit 0 only if this run may call create_event for
//                                                  that listed entry now: in one commit fetched from the remote,
//                                                  the run lease is still this run's with more than SEND_WINDOW_HOURS
//                                                  left and the ledger holds this run's reservation for exactly
//                                                  it; and it was issued less than SEND_WINDOW_HOURS ago. Otherwise
//                                                  exit 1 and say why; the entry stays unresolved (record nothing)
//   node ingest/gate.mjs new-run [root]            create a new, unique run directory under root (default
//                                                  ingest/work) and print its path
//   node ingest/gate.mjs unresolved <runDir>       { run, id, fingerprint, summary, startTime, source, issuedAt,
//                                                  failureFrom } for every create
//                                                  publish-list issued, in this run or an earlier one, that has
//                                                  neither receipt; the publisher checks the calendar for each
//                                                  and records it or its failure (in this run dir)
//   node ingest/gate.mjs summary <runDir>          what happened to every candidate, and new skips
//
// Run dir layout: candidates.json (from collect.mjs), drafts/<id>.json,
// reviews/<id>.json, listed.json, published.json, held.json, issued.json (+ issued.json.base).
//
// The issued ledger, this run's copy at <runDir>/issued.json (INGEST_ISSUED_LEDGER overrides the path),
// loaded from the remote by `skips.sh issued-load` into the run dir, so two runs sharing a checkout never
// overwrite each other's copy or loaded version (issued.json.base). It holds every create publish-list issued that has neither receipt, from any run:
// { "<run>|<id>|<fingerprint>": { run, id, fingerprint, summary, startTime, location?, town?, source, issuedAt, formKey? } }:
// source is the [meta] source: the gate sent (what the calendar row carries, so a run without the
// candidate can still find it), issuedAt when publish-list listed it. record-failed removes an entry,
// only from SETTLE_HOURS after issuedAt, so a late success and a retry never both reach the calendar.
// record turns it into a receipt, the same entry plus { eventId, createdAt }: the create succeeded. A
// receipt is not an unresolved create; it stays on the shared ledger for at least RECEIPT_DAYS after it
// was recorded and until its day has passed, whichever is later (collect.mjs prunes it, lib.mjs pruneReceipts; never because one
// calendar read shows the event, as another read may lag), so a later run whose feed snapshot does not
// show the event still holds back that occurrence (same source and start), any same-titled event
// (sameEvent), any revision of that submission (revises) and any copy of its form (formKey), on any day,
// instead of listing it again. RUN.md loads it from and saves it to branch claude/ingest-state
// (skips.sh), so an interrupted run's creates are reconciled before any later run issues anything.
// One run at a time is the supported model: a run first takes the run lease on claude/ingest-state
// (skips.sh lock-acquire) and stops if another run holds it. may-send also requires the lease to be this
// run's still, with more than the send window left, so a run paused past its lease (taken over by a
// later run) sends nothing; a takeover also moves the branch, which refuses the paused run's issued-save.
// A saved reservation authorizes a create only through may-send, immediately before create_event: the
// remote ledger must still hold this run's entry for that id and fingerprint, with the issue time this
// list gave it, and the send window (SEND_WINDOW_HOURS from issuedAt) must be open. record-failed waits
// SETTLE_HOURS, far beyond that window, so a run that paused after saving its list can no longer send by
// the time another run may record the create as failed and issue it again.
// While it has an entry publish-list issues nothing: a create in flight may yet land, and anything
// listed beside it (a same-day duplicate, an edit, a copy of the same form) could put the event on the
// calendar twice.
//
// A same-run duplicate is deferred, never decided: the drafter writes { decision: "hold", duplicateOf,
// reason } or the reviewer a HOLD verdict with duplicateOf. It is not published and its submission stays
// pending; the next run finds the preferred event on the calendar (or drafts the copy again if it was not
// published).
//
// One occurrence is one source (sourceKey of the [meta] source) at one start time: a candidate whose draft
// has the source and start time of a create recorded in this run (published.json keeps the source sent,
// also for a create an earlier run issued and this run reconciled) or issued earlier in this list is held,
// whatever its candidate id or title. A feed that later adds a start time gives the occurrence a new id.
//
// A copy of the same form (formKey, the idempotency id shared by records sent from several IPs) is not
// listed beside another copy the same list issues, or once another copy's create is recorded (in this run,
// or by an earlier run: its receipt): an edited
// copy on another day revises only its own earlier id, and the calendar feed may not show the other copy yet.
//
// A missing draft or review file means that step has not happened yet. A present file that is
// unreadable or invalid (JSON null, a draft without a valid decision, an add draft without an event,
// a review without a valid verdict) is an error naming the file: it makes only that candidate
// unpublishable and is reported on stderr with its path. A bad candidates.json or published.json
// (including an entry without a calendar event id) still fails the command.
import { realpathSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { checkDraft, createArgs, draftFingerprint, isReceipt, newRunDir, occurrenceOf, sameEvent, sourceKey, sourceOf } from "./lib.mjs";

// A Calendar create issued this long ago has landed or failed for good; before that, an event missing
// from the calendar may be a create still in flight. Shorter than the daily run interval, so the next
// run can confirm a failure.
export const SETTLE_HOURS = 12;
// A saved reservation may be sent (may-send) only this long after it was issued. A create sent inside
// the window has SETTLE_HOURS - SEND_WINDOW_HOURS to land before anyone may record it as failed.
export const SEND_WINDOW_HOURS = 2;
if (!(SETTLE_HOURS > SEND_WINDOW_HOURS)) throw new Error("SETTLE_HOURS must be far beyond SEND_WINDOW_HOURS");
const sendUntil = issuedAt => new Date(Date.parse(issuedAt) + SEND_WINDOW_HOURS * 3600e3).toISOString();
const failureFrom = issuedAt => new Date(Date.parse(issuedAt) + SETTLE_HOURS * 3600e3).toISOString();
const isTime = v => typeof v === "string" && !Number.isNaN(Date.parse(v));

const readJson = async (p, def) => {
  try {
    return JSON.parse(await readFile(p, "utf8"));
  } catch (err) {
    if (def !== undefined && err.code === "ENOENT") return def;
    throw new Error(`${p}: ${err.message}`);
  }
};
// Stands for an absent file, so that a file whose content is JSON null is not mistaken for one.
const MISSING = Symbol("missing");
const isObject = v => v !== null && typeof v === "object" && !Array.isArray(v);

async function load(dir) {
  const { report, candidates } = await readJson(path.join(dir, "candidates.json"));
  return { today: report.today, submissions: report.submissions, cands: new Map(candidates.map((c) => [c.id, c])) };
}

// A draft must be { id, decision: "add", event: {...} }, { id, decision: "skip", reason } or
// { id, decision: "hold", duplicateOf: <another candidate id>, reason }.
// Returns null when there is no draft file; anything else that is not such an object is an error.
async function draftOf(dir, id) {
  const p = path.join(dir, "drafts", `${id}.json`);
  const d = await readJson(p, MISSING);
  if (d === MISSING) return null;
  const problem = !isObject(d) ? "is not a JSON object"
    : d.id !== id ? `has id ${JSON.stringify(d.id)}`
    : !["add", "skip", "hold"].includes(d.decision) ? `has no valid decision ("add", "skip" or "hold"): ${JSON.stringify(d.decision)}`
    : d.decision === "add" && !isObject(d.event) ? "is an add draft without an event object"
    : d.decision === "skip" && !nonEmpty(d.reason) ? "is a skip without a reason"
    : d.decision === "hold" && !validDuplicateOf(d.duplicateOf, id) ? "is a hold without duplicateOf naming another candidate"
    : d.decision === "hold" && !nonEmpty(d.reason) ? "is a hold without a reason"
    : null;
  if (problem) throw new Error(`${p}: ${problem}`);
  return d;
}

const nonEmpty = v => typeof v === "string" && v.trim() !== "";
const validDuplicateOf = (v, id) => typeof v === "string" && v.trim() !== "" && v !== id;

// A review must be the REVIEWER.md object: { id, verdict: "APPROVE"|"REJECT"|"HOLD", fingerprint, issues?,
// duplicateOf (HOLD only) }.
// Anything else is an error naming the file, never read as a rejection (or an approval).
async function reviewOf(dir, id) {
  const p = path.join(dir, "reviews", `${id}.json`);
  const r = await readJson(p, MISSING);
  if (r === MISSING) return null;
  const problem = !isObject(r) ? "is not a JSON object"
    : r.id !== id ? `has id ${r.id}`
    : !["APPROVE", "REJECT", "HOLD"].includes(r.verdict) ? `has no valid verdict (APPROVE, REJECT or HOLD): ${JSON.stringify(r.verdict)}`
    : r.verdict === "HOLD" && !validDuplicateOf(r.duplicateOf, id) ? "is a HOLD without duplicateOf naming another candidate"
    : typeof r.fingerprint !== "string" || !r.fingerprint ? "has no fingerprint"
    : r.issues !== undefined && (!Array.isArray(r.issues) || r.issues.some(i => typeof i !== "string")) ? "has issues that are not a list of strings"
    : null;
  if (problem) throw new Error(`${p}: ${problem}`);
  return r;
}

// Reads a draft once and judges that one reading: { why, draft, decided, heldFor? }, where why says why
// it may not be published, or is null when it may. decided is true only for an explicit decision not
// to publish this draft: the drafter's skip, or the reviewer's REJECT of this exact draft. Every
// other reason (no draft, a format problem, no review, a review of another version) is unfinished
// work, and so is a hold: heldFor names the candidate the drafter or reviewer deferred it to. Whatever is published must come from this same draft object, never from a second read of
// the file. Throws, naming the file, when a present draft or review is invalid.
export async function judge(dir, today, cand, id) {
  const d = await draftOf(dir, id);
  const no = (why, decided = false) => ({ why, draft: d, decided });
  if (!d) return no("no draft");
  if (d.decision === "skip") return no(`skipped by drafter: ${d.reason}`, true);
  if (d.decision === "hold") return { ...no(`held by drafter as a duplicate of ${d.duplicateOf}: ${d.reason}`), heldFor: d.duplicateOf };
  const problems = checkDraft(d.event, cand, today);
  if (problems.length) return no(`format: ${problems.join("; ")}`);
  const r = await reviewOf(dir, id);
  if (!r) return no("not reviewed");
  if (r.fingerprint !== draftFingerprint(d.event)) return no("review is for a different version of the draft");
  if (r.verdict === "HOLD")
    return { ...no(`held by reviewer as a duplicate of ${r.duplicateOf}: ${(r.issues || []).join("; ") || "no issues listed"}`), heldFor: r.duplicateOf };
  if (r.verdict !== "APPROVE") return no(`rejected by reviewer: ${(r.issues || []).join("; ") || "no issues listed"}`, true);
  return { why: null, draft: d, decided: false };
}

// The hold publish-list recorded for this approved draft, or null, for the summary. A hold names the
// event the draft duplicates and the fingerprint of the draft it compared; a draft revised since then
// is not covered by it. A hold never deletes a submission (submissions.mjs).
export function holdOf(held, id, draft) {
  const hold = held[id];
  if (!isObject(hold) || typeof hold.duplicates !== "string" || hold.fingerprint !== draftFingerprint(draft?.event)) return null;
  return hold;
}

export const readRunState = (dir, name) => readJson(path.join(dir, name), {});

// listed.json: { <candidate id>: { <fingerprint>: { summary, startTime, location?, town?, source, issuedAt, formKey?, failed? } } }, written by
// publish-list. A version without failed is an issued create: unresolved until `record` lands.
const unresolvedOf = (listed, id) =>
  isObject(listed[id]) ? Object.entries(listed[id]).filter(([, v]) => !isObject(v) || !v.failed) : [];

const SKIPS_SH = path.join(path.dirname(fileURLToPath(import.meta.url)), "skips.sh");
const ledgerPath = dir => process.env.INGEST_ISSUED_LEDGER || path.join(dir, "issued.json");
const ledgerKey = (run, id, fingerprint) => `${run}|${id}|${fingerprint}`;

function validLedger(p, ledger) {
  if (!isObject(ledger)) throw new Error(`${p}: is not a JSON object`);
  for (const [key, e] of Object.entries(ledger))
    if (!isObject(e) || !nonEmpty(e.run) || !nonEmpty(e.id) || !nonEmpty(e.fingerprint) || key !== ledgerKey(e.run, e.id, e.fingerprint) ||
        typeof e.summary !== "string" || typeof e.startTime !== "string" || !nonEmpty(e.source) || !isTime(e.issuedAt))
      throw new Error(`${p}: entry ${JSON.stringify(key)} is not { run, id, fingerprint, summary, startTime, source, issuedAt }`);
    else if (isReceipt(e) && (!isTime(e.createdAt) || !nonEmpty(e.eventId)))
      throw new Error(`${p}: receipt ${JSON.stringify(key)} has no calendar event id and creation time`);
  return ledger;
}
const readLedger = async dir => validLedger(ledgerPath(dir), await readJson(ledgerPath(dir), {}));

// The run lease and the issued ledger as saved on the remote now, read from ONE fetched commit
// (skips.sh lock-check with an output file, into a scratch dir that leaves this run's copy and loaded
// version alone). Returns the ledger only if that commit's lease is this run's with more than marginSecs
// left; throws, saying why, when it is not or when anything cannot be read. Two fetches (one for the
// lease, one for the ledger) could pair a lease with a reservation that no single commit holds together.
async function leasedLedger(dir, marginSecs) {
  const scratch = await mkdtemp(path.join(tmpdir(), "issued-"));
  try {
    const file = path.join(scratch, "issued.json");
    const r = spawnSync("bash", [SKIPS_SH, "lock-check", dir, String(marginSecs), file], { encoding: "utf8" });
    const why = (r.stderr || r.error?.message || "").trim();
    if (r.status !== 0) {
      if (/cannot read the saved ledger/.test(why)) throw new Error(`cannot read the saved ledger: ${why}`);
      throw new Error(`this run does not hold the run lease with more than ${marginSecs / 3600} h left: ${why}`);
    }
    return validLedger("saved issued.json", JSON.parse(await readFile(file, "utf8")));
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

const writeLedger = (dir, ledger) => writeFile(ledgerPath(dir), JSON.stringify(ledger, null, 2));

// Every issued create with neither receipt: the ledger's reservations (not its receipts), and (should the
// ledger have lost one) this run's listed versions that are neither recorded nor recorded as failed.
function unresolvedAll(dir, ledger, listed, published) {
  const run = path.basename(dir);
  const all = new Map(Object.entries(ledger).filter(([, e]) => !isReceipt(e)));
  for (const cid of Object.keys(listed)) {
    if (published[cid]) continue;
    for (const [fingerprint, v] of unresolvedOf(listed, cid))
      if (!all.has(ledgerKey(run, cid, fingerprint)))
        all.set(ledgerKey(run, cid, fingerprint), { run, id: cid, fingerprint, summary: v?.summary, startTime: v?.startTime,
          source: v?.source, issuedAt: v?.issuedAt });
  }
  return [...all.values()].sort((a, b) => a.run.localeCompare(b.run) || a.id.localeCompare(b.id) || a.fingerprint.localeCompare(b.fingerprint));
}

// published.json: { <candidate id>: { eventId, at, event?: { summary, startTime, location?, town? }, fingerprint?, formKey?, source? } },
// written by `record`; fingerprint and event are those of the draft publish-list listed and the run
// sent to Calendar (listed.json), whatever the draft on disk says by then. Cleanup deletes a
// submission only when that fingerprint matches its current approved draft, and publish-list holds
// approved drafts on the strength of these entries, so an entry without a calendar event id (or with a
// malformed event or fingerprint) is an error naming the file, before anything trusts it.
export async function readPublished(dir) {
  const p = path.join(dir, "published.json");
  const published = await readJson(p, {});
  if (!isObject(published)) throw new Error(`${p}: is not a JSON object`);
  for (const [id, entry] of Object.entries(published)) {
    const problem = !isObject(entry) ? "is not an object"
      : typeof entry.eventId !== "string" || !entry.eventId.trim() ? "has no calendar event id"
      : entry.event !== undefined && (!isObject(entry.event) || typeof entry.event.summary !== "string" ||
          typeof entry.event.startTime !== "string") ? "has an event without a summary and start time"
      : entry.fingerprint !== undefined && (typeof entry.fingerprint !== "string" || !entry.fingerprint) ? "has an invalid fingerprint"
      : entry.formKey !== undefined && !nonEmpty(entry.formKey) ? "has an invalid form key"
      : entry.source !== undefined && !nonEmpty(entry.source) ? "has an invalid source"
      : null;
    if (problem) throw new Error(`${p}: entry ${JSON.stringify(id)} ${problem}`);
  }
  return published;
}

// The issued create a receipt is for: this run's listed version (here), or else an earlier run's ledger
// entry with that id and fingerprint. key is its ledger key; sent is undefined when nothing issued it.
function issuedCreate(dir, ledger, listed, id, fingerprint) {
  const run = path.basename(dir);
  const sent = isObject(listed) && isObject(listed[id]) ? listed[id][fingerprint] : undefined;
  if (isObject(sent)) return { key: ledgerKey(run, id, fingerprint), sent, here: true };
  const key = Object.keys(ledger).sort().find(k => !isReceipt(ledger[k]) && ledger[k].id === id && ledger[k].fingerprint === fingerprint);
  return { key, sent: key ? ledger[key] : undefined, here: false };
}

async function main() {
  const [cmd, dirArg, id, extra, listedFingerprint] = process.argv.slice(2);
  if (cmd === "new-run") {
    console.log(await newRunDir(dirArg ? path.resolve(dirArg) : path.join(path.dirname(SKIPS_SH), "work")));
    return;
  }
  const dir = dirArg && path.resolve(dirArg);
  if (!cmd || !dir) throw new Error("usage: gate.mjs check|fingerprint|publish-list|record|record-failed|may-send|unresolved|summary <runDir> [id] | new-run [root]");
  const { today, submissions, cands } = await load(dir);
  const cand = id ? cands.get(id) : null;
  // record and record-failed are authorized by listed.json alone: a later pull may have removed the candidate it issued
  // (superseded by an edit) while its Calendar create was in flight, and that receipt must still land.
  if (id && !cand && !["summary", "record", "record-failed", "may-send"].includes(cmd)) throw new Error(`no candidate ${id}`);
  const published = await readPublished(dir);

  if (cmd === "check") {
    const d = await draftOf(dir, id);
    if (!d) throw new Error(`no draft for ${id}`);
    if (d.decision === "skip") { console.log("OK (skip)"); return; }
    if (d.decision === "hold") {
      const ok = cands.has(d.duplicateOf);
      console.log(ok ? "OK (hold)" : `hold names ${d.duplicateOf}, which is not a candidate in this run`);
      process.exit(ok ? 0 : 1);
    }
    const problems = checkDraft(d.event, cand, today);
    if (!problems.length) { console.log("OK"); return; }
    for (const p of problems) console.log(`- ${p}`);
    process.exit(1);
  }

  if (cmd === "fingerprint") {
    const d = await draftOf(dir, id);
    if (!d || d.decision !== "add") throw new Error(`no draft to add for ${id}`);
    console.log(draftFingerprint(d.event));
    return;
  }

  if (cmd === "publish-list") {
    const listedPath = path.join(dir, "listed.json");
    const listed = await readJson(listedPath, {});
    if (!isObject(listed)) throw new Error(`${listedPath}: is not a JSON object`);
    const ledger = await readLedger(dir);
    const open = unresolvedAll(dir, ledger, listed, published);
    if (open.length) {
      console.error(`publish-list: nothing listed, ${open.length} issued Calendar create(s) unresolved:\n` +
        open.map(e => `  ${e.run}/${e.id} ${e.fingerprint} ${e.summary} ${e.startTime}`).join("\n") +
        `\nRun \`node ingest/gate.mjs unresolved ${dirArg}\` and reconcile each first: record it if it is on the calendar, ` +
        "record-failed if it is not.");
      process.exit(1);
    }
    const out = [];
    const held = {};
    const accepted = new Map();
    const issuedForms = new Map(); // form key -> the candidate this list issued with it
    const occurrences = new Map(); // occurrence (source key and start) -> the candidate recorded or issued with it
    for (const cid of Object.keys(published).sort()) {
      const occ = occurrenceOf(published[cid].source, published[cid].event?.startTime);
      if (occ && !occurrences.has(occ)) occurrences.set(occ, cid);
      let event = published[cid].event;
      if (!event) {
        // A legacy receipt (calendar id only): compare against the current draft, if it has the
        // summary and start time sameEvent reads. A draft without them is reported, never compared.
        try {
          event = (await draftOf(dir, cid))?.event;
          if (event && (typeof event.summary !== "string" || typeof event.startTime !== "string"))
            throw new Error(`${path.join(dir, "drafts", `${cid}.json`)}: has an event without a summary and start time`);
        } catch (err) {
          console.error(`${cid}: not compared for duplicates, ${err.message}`);
          event = undefined;
        }
      }
      // The candidate's own town, as a new record carries it: a legacy draft event has none.
      if (event) accepted.set(cid, { ...event, town: event.town ?? cands.get(cid)?.town });
    }
    // Receipts on the shared ledger: creates recorded by any run, kept until both their day and horizon have passed.
    // An occurrence or same-titled event among them is on the calendar already, even when this run's
    // feed snapshot does not show it yet.
    const receipts = new Map(); // "<run>/<id>" -> its receipt
    for (const e of Object.values(ledger).filter(isReceipt).sort((x, y) => x.run.localeCompare(y.run) || x.id.localeCompare(y.id))) {
      if (e.run === path.basename(dir) && published[e.id]) continue; // this run's own record: published.json has it
      const name = `${e.run}/${e.id}`;
      receipts.set(name, e);
      const occ = occurrenceOf(e.source, e.startTime);
      if (occ && !occurrences.has(occ)) occurrences.set(occ, name);
      if (!accepted.has(name)) accepted.set(name, { summary: e.summary, startTime: e.startTime, location: e.location, town: e.town });
    }
    const whereRecorded = other => published[other] ? "recorded in this run" : receipts.has(other) ? "recorded by an earlier run (a receipt on the shared ledger)" : "issued in this list";
    // A submission edited during the run: only the newest version may be published. Refuse a version
    // another candidate revises, and a version whose earlier version this run already published.
    const revisedBy = new Map();
    for (const [cid, c] of cands)
      for (const earlier of Array.isArray(c.submission?.revises) ? c.submission.revises : []) revisedBy.set(earlier, cid);
    for (const cid of [...cands.keys()].sort()) {
      if (published[cid]) continue;
      if (revisedBy.has(cid)) {
        console.error(`${cid}: not publishable, revised by ${revisedBy.get(cid)} in this run`);
        continue;
      }
      const revises = Array.isArray(cands.get(cid).submission?.revises) ? cands.get(cid).submission.revises : [];
      // An earlier version recorded in this run, or by an earlier run (its receipt, wherever the edit
      // moved the date: this run's calendar read may not show it yet).
      const earlier = revises.find(e => published[e]) ??
        [...receipts].find(([, r]) => revises.some(e => r.id === e || r.source === `submission:${e}`))?.[0];
      if (earlier) {
        console.error(`${cid}: not publishable, its earlier version ${earlier} was ${published[earlier] ? "published in this run" : whereRecorded(earlier)}`);
        continue;
      }
      const formKey = cands.get(cid).formKey;
      // A copy of the same form issued in this list, recorded in this run, or recorded by an earlier run.
      const sameForm = nonEmpty(formKey) && (issuedForms.get(formKey) ??
        Object.keys(published).sort().find(other => other !== cid && published[other].formKey === formKey) ??
        [...receipts].find(([, r]) => r.formKey === formKey)?.[0]);
      let judged;
      try {
        judged = await judge(dir, today, cands.get(cid), cid);
      } catch (err) {
        console.error(`${cid}: not publishable, ${err.message}`);
        continue;
      }
      const { why, draft } = judged;
      if (why) continue;
      if (sameForm) {
        console.error(`${cid}: not publishable, a copy of the same form, ${sameForm}, was ${published[sameForm] ? "published in this run" : whereRecorded(sameForm)}`);
        held[cid] = { duplicates: sameForm, fingerprint: draftFingerprint(draft.event) };
        continue;
      }
      // The candidate's own town: checkDraft made the draft's location end with it.
      const town = cands.get(cid).town;
      const duplicate = [...accepted].find(([, event]) => sameEvent({ ...draft.event, town }, event));
      if (duplicate) {
        console.error(`${cid}: duplicates ${duplicate[0]}${receipts.has(duplicate[0]) ? `, ${whereRecorded(duplicate[0])}` : " in this run"}`);
        held[cid] = { duplicates: duplicate[0], fingerprint: draftFingerprint(draft.event) };
        continue;
      }
      const occ = occurrenceOf(sourceOf(draft.event.description), draft.event.startTime);
      if (occ && occurrences.has(occ)) {
        const other = occurrences.get(occ);
        console.error(`${cid}: not publishable, the same source and start time as ${other}, ${whereRecorded(other)}`);
        held[cid] = { duplicates: other, fingerprint: draftFingerprint(draft.event) };
        continue;
      }
      accepted.set(cid, { ...draft.event, town });
      if (nonEmpty(formKey)) issuedForms.set(formKey, cid);
      if (occ) occurrences.set(occ, cid);
      const fingerprint = draftFingerprint(draft.event);
      // What the calendar row will carry, as the index reads it (checkDraft made it the draft's own).
      const sent = { summary: draft.event.summary, startTime: draft.event.startTime, source: sourceOf(draft.event.description),
        ...nonEmpty(draft.event.location) ? { location: draft.event.location } : {},
        ...nonEmpty(town) ? { town } : {},
        issuedAt: new Date().toISOString(), ...nonEmpty(formKey) ? { formKey } : {} };
      // Every version ever listed stays, so `record` can name the one that was actually sent.
      // Listing a version again (even one whose create failed) makes its create outstanding again.
      listed[cid] = { ...(isObject(listed[cid]) ? listed[cid] : {}), [fingerprint]: sent };
      out.push({ id: cid, args: createArgs(draft.event), fingerprint });
      ledger[ledgerKey(path.basename(dir), cid, fingerprint)] = { run: path.basename(dir), id: cid, fingerprint, ...sent };
    }
    // The ledger first: once anything is listed, a later list must see it unresolved.
    await writeLedger(dir, ledger);
    await writeFile(listedPath, JSON.stringify(listed, null, 2));
    await writeFile(path.join(dir, "held.json"), JSON.stringify(held, null, 2));
    console.log(JSON.stringify(out, null, 2));
    return;
  }

  if (cmd === "record") {
    const fingerprint = listedFingerprint;
    if (!extra || !fingerprint) throw new Error("record needs the calendar event id and the listed fingerprint");
    // Record what was sent: the draft publish-list listed with this fingerprint, not the draft on disk now,
    // in this run (listed.json) or, for a create an earlier run issued, in the ledger.
    const ledger = await readLedger(dir);
    const { key, sent } = issuedCreate(dir, ledger, await readRunState(dir, "listed.json"), id, fingerprint);
    if (!isObject(sent) || typeof sent.summary !== "string" || typeof sent.startTime !== "string")
      throw new Error(`${id}: publish-list never listed a draft with fingerprint ${fingerprint}; nothing recorded`);
    // The source sent too: a later candidate for the same occurrence under another id is held by it.
    published[id] = { eventId: extra, at: new Date().toISOString(),
      event: { summary: sent.summary, startTime: sent.startTime, ...nonEmpty(sent.location) ? { location: sent.location } : {},
        ...nonEmpty(sent.town) ? { town: sent.town } : {} }, fingerprint,
      ...nonEmpty(sent.formKey) ? { formKey: sent.formKey } : {}, ...nonEmpty(sent.source) ? { source: sent.source } : {} };
    await writeFile(path.join(dir, "published.json"), JSON.stringify(published, null, 2));
    // The reservation becomes a receipt, saved to the shared ledger by the next issued-save: until the
    // receipt expires, later runs hold back its occurrence, revisions and form copies by it.
    const { run: issuedBy = path.basename(dir), issuedAt = sent.issuedAt } = isObject(ledger[key]) ? ledger[key] : {};
    ledger[key] = { run: issuedBy, id, fingerprint, summary: sent.summary, startTime: sent.startTime, source: sent.source,
      ...nonEmpty(sent.location) ? { location: sent.location } : {},
      ...nonEmpty(sent.town) ? { town: sent.town } : {}, issuedAt, ...nonEmpty(sent.formKey) ? { formKey: sent.formKey } : {}, eventId: extra, createdAt: published[id].at };
    validLedger(ledgerPath(dir), ledger);
    await writeLedger(dir, ledger);
    console.log(`recorded ${id}`);
    return;
  }

  if (cmd === "record-failed") {
    const fingerprint = extra;
    if (!fingerprint) throw new Error("record-failed needs the listed fingerprint");
    const listedPath = path.join(dir, "listed.json");
    const listed = await readJson(listedPath, {});
    const ledger = await readLedger(dir);
    const receipt = Object.values(ledger).find(e => isReceipt(e) && e.id === id && e.fingerprint === fingerprint);
    if (receipt) throw new Error(`${id}: the create with fingerprint ${fingerprint} is recorded as created (calendar event ${receipt.eventId}); nothing recorded`);
    const { key, sent, here } = issuedCreate(dir, ledger, listed, id, fingerprint);
    if (!isObject(sent)) throw new Error(`${id}: publish-list never listed a draft with fingerprint ${fingerprint}; nothing recorded`);
    if (here && published[id]?.fingerprint === fingerprint)
      throw new Error(`${id}: the draft with fingerprint ${fingerprint} is recorded as published; nothing recorded`);
    const issuedAt = key && ledger[key] ? ledger[key].issuedAt : sent.issuedAt;
    if (!isTime(issuedAt) || Date.now() < Date.parse(failureFrom(issuedAt))) {
      console.error(`${id}: still unresolved, nothing recorded: issued ${isTime(issuedAt) ? `at ${issuedAt}` : "at an unknown time"}; ` +
        `a create in flight may still land, so its absence from the calendar counts as a failure only from ` +
        `${isTime(issuedAt) ? failureFrom(issuedAt) : "a known issue time"} (${SETTLE_HOURS} h). Leave it: a later run looks again.`);
      process.exit(1);
    }
    if (here) {
      listed[id][fingerprint] = { ...sent, failed: new Date().toISOString() };
      await writeFile(listedPath, JSON.stringify(listed, null, 2));
    }
    delete ledger[key];
    await writeLedger(dir, ledger);
    console.log(`recorded the failed create of ${id}`);
    return;
  }

  if (cmd === "may-send") {
    const fingerprint = extra;
    if (!fingerprint) throw new Error("may-send needs the listed fingerprint");
    const run = path.basename(dir);
    const refuse = why => {
      console.error(`${id}: do not send: ${why}. Create nothing for it and record nothing: it stays unresolved, and a run ` +
        `from ${SETTLE_HOURS} h after it was issued checks the calendar for it.`);
      process.exit(1);
    };
    const listed = await readRunState(dir, "listed.json");
    const sent = isObject(listed) && isObject(listed[id]) ? listed[id][fingerprint] : undefined;
    if (!isObject(sent) || !isTime(sent.issuedAt)) refuse(`publish-list never listed it with fingerprint ${fingerprint} in this run`);
    if (sent.failed) refuse("its create is recorded as failed");
    if (published[id]?.fingerprint === fingerprint) refuse("it is already recorded as published");
    // The run lease and the saved ledger, re-read from the remote in one commit: the lease still this
    // run's, with more than the send window left (so no later run can have taken it over, and reconciled
    // this create, before a create sent now lands), and this run's reservation in that same commit.
    let saved;
    try {
      saved = await leasedLedger(dir, SEND_WINDOW_HOURS * 3600);
    } catch (err) {
      refuse(err.message);
    }
    const reservation = saved[ledgerKey(run, id, fingerprint)];
    if (reservation && isReceipt(reservation)) refuse(`it is recorded as created on the saved ledger (calendar event ${reservation.eventId})`);
    if (!reservation) refuse(`this run's reservation for it is not on the saved ledger (never saved, reconciled since, or the event is reserved by another run)`);
    if (reservation.issuedAt !== sent.issuedAt)
      refuse(`the reservation on the saved ledger (issued ${reservation.issuedAt}) is not the one this list issued (${sent.issuedAt})`);
    if (Date.now() >= Date.parse(sendUntil(sent.issuedAt)))
      refuse(`its send window closed at ${sendUntil(sent.issuedAt)} (${SEND_WINDOW_HOURS} h after it was issued at ${sent.issuedAt})`);
    console.log(`may send ${id}: reserved on the saved ledger, send window open until ${sendUntil(sent.issuedAt)}`);
    return;
  }

  if (cmd === "unresolved") {
    const listed = await readJson(path.join(dir, "listed.json"), {});
    if (!isObject(listed)) throw new Error(`${path.join(dir, "listed.json")}: is not a JSON object`);
    const out = unresolvedAll(dir, await readLedger(dir), listed, published)
      .map(({ run, id: cid, fingerprint, summary, startTime, source, issuedAt }) =>
        ({ run, id: cid, fingerprint, summary, startTime, source, issuedAt, failureFrom: isTime(issuedAt) ? failureFrom(issuedAt) : null }));
    console.log(JSON.stringify(out, null, 2));
    return;
  }

  if (cmd === "summary") {
    const held = await readRunState(dir, "held.json");
    const rows = [];
    const submissionRows = [];
    const heldRows = [];
    const counts = {};
    const skips = {};
    for (const [cid, c] of cands) {
      const submission = c.kind === "submission";
      let status;
      let hold = null;
      if (published[cid]) status = "ADDED";
      else {
        let judged;
        try {
          judged = await judge(dir, today, c, cid);
        } catch (err) {
          judged = { why: `unreadable: ${err.message}`, draft: null };
        }
        const { why, draft: d, heldFor } = judged;
        hold = heldFor ? { duplicates: heldFor } : why === null ? holdOf(held, cid, d) : null;
        status = hold ? "DUPLICATE" : why === null ? "APPROVED, NOT PUBLISHED" : why;
        // Remember the drafter's "not for this calendar" decisions so later runs don't redo them.
        if (!submission && d?.decision === "skip" && d.permanent === true)
          skips[c.key || `${sourceKey(c.url)}|${c.date.dateStart}`] = { reason: d.reason, title: c.feedTitle, at: today };
      }
      const label = status === "ADDED" ? "ADDED" : status === "DUPLICATE" ? "DUPLICATE" : status.startsWith("skipped") ? "SKIP" : status.startsWith("APPROVED") ? "NOT PUBLISHED" : "HELD";
      counts[label] = (counts[label] || 0) + 1;
      const title = submission ? c.submission.title.replace(/[\r\n]+/g, " ") : c.feedTitle;
      const link = c.url ? ` (${c.url})` : "";
      const line = `- ${c.date.dateStart} ${c.town}: ${title}${link}`;
      if (label === "DUPLICATE") {
        heldRows.push(`${line}\n    ${cid} duplicates ${hold.duplicates}`);
        continue;
      }
      const row = `- ${label} ${line.slice(2)}${status === "ADDED" ? "" : `\n    ${status}`}`;
      (submission ? submissionRows : rows).push(row);
    }
    const submissionSection = submissions || submissionRows.length
      ? `\n## Submissions\n\n${submissions ? `${submissions.pending} pending, ${submissions.taken} taken\n\n` : ""}${submissionRows.join("\n")}\n`
      : "";
    const heldSection = heldRows.length ? `\n## Held as duplicates\n\n${heldRows.join("\n")}\n` : "";
    const text = `# Ingest run ${today}\n\n${Object.entries(counts).map(([k, v]) => `${k}: ${v}`).join(", ")}\n\n${rows.join("\n")}\n${submissionSection}${heldSection}`;
    await writeFile(path.join(dir, "summary.md"), text);
    await writeFile(path.join(dir, "new-skips.json"), JSON.stringify(skips, null, 2));
    console.log(text);
    return;
  }

  throw new Error(`unknown command ${cmd}`);
}

// Run as a command, not when submissions.mjs imports judge.
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  main().catch((err) => {
    console.error(err.message || err);
    process.exit(2);
  });
}
