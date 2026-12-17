//   node ingest/submissions.mjs pull <RUN> [--max N]
//   node ingest/submissions.mjs done <RUN>
//
// When a submission Blob is deleted. Only for one of these, judged on THAT Blob alone:
//   (a) its exact version (its own id, and the etag pull read) was recorded as published, in a valid
//       published.json entry whose fingerprint (that of the draft sent to Calendar, carried from the
//       publish-list entry to `gate.mjs record`) is that of the version's currently approved draft;
//   (b) its event date has passed (pull);
//   (c) the run decided against it: the drafter's skip, or the reviewer's REJECT of its current draft.
// No deletion is ever authorized by another Blob's state. A copy of the same form sent from another
// IP is staged like any submission, and an approved draft that publish-list held back as a duplicate
// of another event stays pending and expires with its date, as does a same-run duplicate the drafter
// or reviewer deferred with a hold: a hold is not a decision, and the next run skips the copy on its
// own state once the preferred event is on the calendar. Every delete is conditional on the
// version read, so an edit made after the read stays pending, and is made only once that version's
// last receipt is RECEIPT_HOLD_MS old (receiptSettled, lib.mjs): until then a request the API received
// earlier may still be in flight, and the stored record is what the API orders it against.
import { readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  addPageEvidence, addReceiptsToCalendar, draftFingerprint, formKeyOf, IDEMPOTENCY_ID, readCalendar, receiptSettled, RECEIPT_HOLD_MS,
  sameSubmittedEvent, submissionPath, SUBMISSIONS_PREFIX, todayMadrid,
} from "./lib.mjs";
import { getPublicText } from "./public-link.mjs";
import { judge, readPublished } from "./gate.mjs";

const readJson = async (dir, filename) => JSON.parse(await readFile(path.join(dir, filename), "utf8"));
// This run's copy of the issued ledger (skips.sh issued-load), {} when there is none yet.
const readLedgerOf = async dir => {
  const ledger = await readJson(dir, "issued.json").catch(err => { if (err.code === "ENOENT") return {}; throw err; });
  if (ledger === null || typeof ledger !== "object" || Array.isArray(ledger)) throw new Error(`${path.join(dir, "issued.json")}: is not a JSON object`);
  return ledger;
};
const writeJson = (dir, filename, data) => writeFile(path.join(dir, filename), JSON.stringify(data, null, 2));

// Rebuild the private pathname from the record, never from a link or a draft supplied to the gate.
function pathnameOf(submission) {
  const id = /^sub-(\d{4})(\d{2})(\d{2})-([a-f0-9]{8})$/.exec(submission?.id || "");
  if (!id || !/^[a-f0-9]{12}$/.test(submission.ipHash)) throw new Error("invalid submission id or IP hash");
  if (submission.idempotencyId !== undefined) {
    if (typeof submission.idempotencyId !== "string" || !IDEMPOTENCY_ID.test(submission.idempotencyId))
      throw new Error("invalid idempotency id");
    return submissionPath(submission.ipHash, submission.idempotencyId);
  }
  const [, year, month, day, random] = id;
  return `${SUBMISSIONS_PREFIX}${year}-${month}-${day}/${submission.ipHash}-${random}.json`;
}

// bySource and byForm (readCalendar): calendar events by their [meta] source and form key, on every
// day. revisedOnCalendar lists the published versions of the submissions this one revises, wherever
// the edit moved the date, and any published copy of the same form (formKey, the same idempotency id
// sent from another IP, whose record and id are separate): a copy held as a duplicate and then edited
// revises only its own earlier id, and the form key still ties it to the copy that was published.
export async function candidateOf(submission, byDay, bySource = new Map(), byForm = new Map()) {
  const { id, town, link, date, timeStart, timeEnd } = submission;
  const revises = Array.isArray(submission.revises) ? submission.revises : [];
  const formKey = typeof submission.idempotencyId === "string" ? formKeyOf(submission.idempotencyId) : null;
  const onCalendar = new Map();
  for (const e of [
    ...revises.flatMap(earlier => bySource.get(`submission:${earlier}`) || []),
    ...(formKey && byForm.get(formKey) || []).filter(e => e.source !== `submission:${id}`),
  ]) onCalendar.set(`${e.source}|${e.day}`, e);
  const candidate = {
    id, kind: "submission", town, url: link || null, submission, formKey,
    date: { dateStart: date, timeStart: timeStart || null, dateEnd: date, timeEnd: timeEnd || null },
    sameDayOnCalendar: byDay.get(date) || [],
    revisedOnCalendar: [...onCalendar.values()],
    sameDayInRun: [],
  };
  if (link) await addPageEvidence(candidate, getPublicText);
  return candidate;
}

export async function pull(dir, max, token, today = todayMadrid()) {
  const { list, get, del, BlobPreconditionFailedError } = await import("@vercel/blob");
  const run = await readJson(dir, "candidates.json");
  const blobs = [];
  let cursor;
  do {
    const page = await list({ prefix: SUBMISSIONS_PREFIX, cursor, token });
    blobs.push(...page.blobs);
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  blobs.sort((a, b) => a.uploadedAt - b.uploadedAt || a.pathname.localeCompare(b.pathname));

  const remove = [];
  const malformed = [];
  const current = new Map();
  for (const blob of blobs) {
    const { pathname } = blob;
    const result = await get(pathname, { access: "private", useCache: false, token });
    if (!result) continue;
    if (result.statusCode !== 200 || !result.stream || !result.blob?.etag) throw new Error(`could not read ${pathname}`);
    const { etag } = result.blob;
    const text = await new Response(result.stream).text();
    let submission;
    try {
      submission = JSON.parse(text);
      const { date } = submission;
      if (pathnameOf(submission) !== pathname || typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
          new Date(date + "T00:00:00Z").toJSON()?.slice(0, 10) !== date) throw new Error("invalid submission");
    } catch {
      malformed.push(pathname);
      continue;
    }
    current.set(pathname, { etag, submission });
  }

  // A staged candidate whose pathname now holds another version (the visitor edited it since an
  // earlier pull of this run) is superseded: it and its draft and review leave the run, so only the
  // newest version per pathname can be drafted and published. One already published stays, as the
  // record of what was created; publish-list refuses any version that revises it.
  const published = await readPublished(dir);
  const superseded = run.candidates.filter(c => {
    if (c.kind !== "submission" || published[c.id]) return false;
    const now = current.get(pathnameOf(c.submission));
    return now && now.submission.id !== c.id;
  });
  run.candidates = run.candidates.filter(c => !superseded.includes(c));

  const seen = new Set(run.candidates.map(c => c.id));
  const taken = run.candidates.filter(c => c.kind === "submission");
  const picked = [];
  for (const [pathname, { etag, submission }] of current) {
    if (submission.date < today) {
      if (receiptSettled(submission)) remove.push({ pathname, etag });
      else console.error(`kept ${pathname}: expired, but received less than ${RECEIPT_HOLD_MS / 60e3} min ago; a later pull deletes it`);
    }
    else if (taken.length + picked.length < max && !seen.has(submission.id)) {
      seen.add(submission.id);
      picked.push({ submission, etag });
    }
  }
  // Each delete is conditional on the version read: a visitor may correct an expired date after this
  // read, and that edit stays pending for the next run.
  const failures = [];
  for (const { pathname, etag } of remove) {
    try {
      await del(pathname, { ifMatch: etag, token });
    } catch (err) {
      if (err instanceof BlobPreconditionFailedError)
        console.error(`kept ${pathname}: changed since it was read (edited by the visitor); it stays pending`);
      else failures.push(`${pathname}: ${err.message}`);
    }
  }
  if (failures.length) throw new Error(`could not delete ${failures.join("; ")}`);

  if (picked.length) {
    // Submissions are accepted up to 365 days ahead. The public listing has a shorter window.
    const calendar = await readCalendar(today, { daysAhead: 366, maxPerSeries: 10000 });
    // Receipts on this run's copy of the issued ledger (creates recorded by earlier runs) count as on the
    // calendar, as they do for collect.mjs and publish-list: this read of the feed may not show them yet.
    addReceiptsToCalendar(calendar, await readLedgerOf(dir));
    const { byDay, bySource, byForm } = calendar;
    // etag: the stored version this run read. `done` deletes the record only if it is still that version.
    for (const { submission, etag } of picked) {
      run.candidates.push({ ...await candidateOf(submission, byDay, bySource, byForm), etag });
    }
  }
  for (const candidate of run.candidates) {
    if (candidate.kind !== "submission") continue;
    candidate.sameDayInRun = run.candidates
      .filter(other => other.id !== candidate.id && other.date?.dateStart === candidate.date.dateStart)
      .map(other => ({
        title: other.submission?.title ?? other.feedTitle,
        location: other.submission?.venue ?? other.feedLocation ?? null,
        url: other.url || null,
      }));
    await writeJson(dir, `candidates/${candidate.id}.json`, candidate);
  }
  run.report.candidates = run.candidates.length;
  run.report.submissions = { pending: blobs.length, taken: taken.length + picked.length };
  if (malformed.length) run.report.submissions.malformed = malformed;
  // Persist the cleanup list with the replacement. If removal fails (or
  // the process stops), the next pull can still find the old version.
  const cleanup = new Set([...(run.pendingCleanup ?? []), ...superseded.map(c => c.id)]);
  for (const id of cleanup) {
    if (typeof id !== "string" || !/^sub-\d{8}-[a-f0-9]{8}$/.test(id)) throw new Error("invalid cleanup id");
    if (seen.has(id) || published[id]) cleanup.delete(id);
  }
  async function saveManifest() {
    await writeJson(dir, "candidates.json.tmp", run);
    await rename(path.join(dir, "candidates.json.tmp"), path.join(dir, "candidates.json"));
  }
  if (cleanup.size) run.pendingCleanup = [...cleanup];
  else delete run.pendingCleanup;
  await saveManifest();
  for (const id of cleanup) {
    for (const folder of ["candidates", "drafts", "reviews"])
      await rm(path.join(dir, folder, id + ".json"), { force: true });
    console.error(`removed superseded submission files for ${id}`);
  }
  if (cleanup.size) {
    delete run.pendingCleanup;
    await saveManifest();
  }
  return run.report.submissions;
}

// Deletes the submissions this run finished with (rules (a) and (c) at the top of this file).
// Anything else stays pending for the next run: an approved submission that was not published (its
// create failed, the publish step did not run, or publish-list held it as a duplicate), a same-run
// duplicate held by the drafter or reviewer, one with no
// draft or review yet, a draft that fails the format check or whose review is for another version,
// and one whose draft or review file is unreadable or invalid (the error names the file). A record is
// deleted only if it is still the version pull read (its etag), or a re-stamp of it by a resend with
// the same id and fields: a visitor who edits the form after pull overwrites the record with a new id
// (api/submit.js), and that edit stays pending for the next run, which drafts and reviews it anew.
class Held extends Error {}

export async function done(dir, token) {
  const { del, get, BlobPreconditionFailedError } = await import("@vercel/blob");
  // A resend of the same form re-stamps the record (api/submit.js advances its receipt order) without
  // changing its id or fields: the version stored now is still the submission this run finished with.
  const restamped = async (pathname, c) => {
    const result = await get(pathname, { access: "private", useCache: false, token });
    if (!result || result.statusCode !== 200 || !result.stream || !result.blob?.etag) return null;
    let stored;
    try {
      stored = JSON.parse(await new Response(result.stream).text());
    } catch {
      return null;
    }
    if (stored?.id !== c.id || !sameSubmittedEvent(stored, c.submission)) return null;
    // The re-stamp is the newest receipt: an earlier request may still be in flight.
    if (!receiptSettled(stored)) throw new Held();
    return result.blob.etag;
  };
  const { report, candidates } = await readJson(dir, "candidates.json");
  const published = await readPublished(dir);
  let deleted = 0;
  const failures = [];
  for (const c of candidates) {
    if (c.kind !== "submission" || c.id !== c.submission?.id) continue;
    const draftPath = path.join(dir, "drafts", `${c.id}.json`);
    let pathname;
    try {
      pathname = pathnameOf(c.submission);
      if (!await finished(dir, report.today, c, published)) continue;
    } catch (err) {
      console.error(`kept ${c.id} (${draftPath}): ${err.message}`);
      continue;
    }
    if (typeof c.etag !== "string" || !c.etag) {
      console.error(`kept ${c.id}: no stored version recorded by pull for ${pathname}`);
      continue;
    }
    if (!receiptSettled(c.submission)) {
      console.error(`kept ${c.id}: ${pathname} was received less than ${RECEIPT_HOLD_MS / 60e3} min ago; a later run deletes it`);
      continue;
    }
    try {
      try {
        await del(pathname, { ifMatch: c.etag, token });
      } catch (err) {
        const etag = err instanceof BlobPreconditionFailedError && await restamped(pathname, c);
        if (!etag) throw err;
        await del(pathname, { ifMatch: etag, token });
      }
      deleted++;
    } catch (err) {
      if (err instanceof Held)
        console.error(`kept ${c.id}: ${pathname} was sent again less than ${RECEIPT_HOLD_MS / 60e3} min ago; a later run deletes it`);
      else if (err instanceof BlobPreconditionFailedError)
        console.error(`kept ${c.id}: ${pathname} changed since pull (edited by the visitor); it stays pending`);
      else failures.push(`${pathname}: ${err.message}`);
    }
  }
  if (failures.length) throw new Error(`deleted ${deleted}, could not delete ${failures.join("; ")}`);
  return deleted;
}

// Whether this run finished with a submission candidate. Throws, naming the file, when its draft or
// review is present but unreadable or invalid.
async function finished(dir, today, c, published) {
  const { why, draft, decided } = await judge(dir, today, c, c.id);
  if (decided) return true;
  if (published[c.id]) {
    // The publication counts only for the version whose approved draft it recorded.
    if (why === null && published[c.id].fingerprint === draftFingerprint(draft.event)) return true;
    console.error(`kept ${c.id}: its publication was not recorded for its current approved draft`);
    return false;
  }
  console.error(`kept ${c.id}: ${why === null ? "approved but not published" : why}`);
  return false;
}

async function main() {
  const [cmd, dir, flag, value, ...extra] = process.argv.slice(2);
  if (!dir || !["pull", "done"].includes(cmd) || extra.length ||
      (flag && (cmd !== "pull" || flag !== "--max" || !/^\d+$/.test(value || ""))))
    throw new Error("usage: submissions.mjs pull <RUN> [--max N] | done <RUN>");
  const max = value === undefined ? 15 : Number(value);
  if (!Number.isSafeInteger(max)) throw new Error("--max must be a nonnegative integer");
  const token = process.env.BLOB_READ_WRITE_TOKEN;
  if (!token) throw new Error("BLOB_READ_WRITE_TOKEN is required");
  if (cmd === "pull") console.log(JSON.stringify(await pull(dir, max, token)));
  else console.log(`Deleted ${await done(dir, token)} processed submissions`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(err => {
    console.error("submissions failed:", err.message || err);
    process.exitCode = 1;
  });
}
