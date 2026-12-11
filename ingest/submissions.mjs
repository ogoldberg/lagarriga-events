//   node ingest/submissions.mjs pull <RUN> [--max N]
//   node ingest/submissions.mjs done <RUN>
import { readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  addPageEvidence, IDEMPOTENCY_ID, readCalendar, sameSubmittedEvent, submissionPath, SUBMISSIONS_PREFIX, todayMadrid,
} from "./lib.mjs";
import { getPublicText } from "./public-link.mjs";
import { holdOf, judge, readPublished, readRunState } from "./gate.mjs";

const readJson = async (dir, filename) => JSON.parse(await readFile(path.join(dir, filename), "utf8"));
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

// bySource (readCalendar): calendar events by their [meta] source on every day. revisedOnCalendar
// lists the published versions of the submissions this one revises, wherever the edit moved the date.
export async function candidateOf(submission, byDay, bySource = new Map()) {
  const { id, town, link, date, timeStart, timeEnd } = submission;
  const revises = Array.isArray(submission.revises) ? submission.revises : [];
  const candidate = {
    id, kind: "submission", town, url: link || null, submission,
    date: { dateStart: date, timeStart: timeStart || null, dateEnd: date, timeEnd: timeEnd || null },
    sameDayOnCalendar: byDay.get(date) || [],
    revisedOnCalendar: revises.flatMap(earlier => bySource.get(`submission:${earlier}`) || []),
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

  const seen = new Set(run.candidates.map(c => c.id));
  const taken = run.candidates.filter(c => c.kind === "submission");
  const picked = [];
  const remove = [];
  const duplicates = [];
  const malformed = [];
  // Read every record first: duplicates are judged against the versions stored now.
  const records = [];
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
    records.push({ pathname, etag, submission });
  }
  const current = new Map(records.map(r => [r.pathname, r.submission]));
  // The live records kept so far under each idempotency id. A record at another pathname (the same
  // form sent again from another IP) is a duplicate only if its event fields equal one of them; a copy
  // the visitor edited since is a submission of its own and stays. A record staged by an earlier pull
  // counts only while it is still the version stored at its pathname: once the visitor edited or the
  // run removed it, the staged copy is no evidence that the event stays pending.
  const keptByKey = new Map();
  for (const c of taken) {
    const key = c.submission?.idempotencyId;
    if (!key) continue;
    const pathname = pathnameOf(c.submission);
    if (current.get(pathname)?.id !== c.submission.id) continue;
    keptByKey.set(key, [...keptByKey.get(key) || [], { pathname, submission: current.get(pathname) }]);
  }
  for (const { pathname, etag, submission } of records) {
    const { idempotencyId } = submission;
    if (idempotencyId) {
      const kept = keptByKey.get(idempotencyId) || [];
      if (kept.some(k => k.pathname !== pathname && sameSubmittedEvent(k.submission, submission))) {
        duplicates.push(pathname);
        remove.push({ pathname, etag });
        continue;
      }
      if (!kept.some(k => k.pathname === pathname)) keptByKey.set(idempotencyId, [...kept, { pathname, submission }]);
    }
    if (submission.date < today) remove.push({ pathname, etag });
    else if (taken.length + picked.length < max && !seen.has(submission.id)) {
      seen.add(submission.id);
      picked.push({ submission, etag });
    }
  }
  // Each delete is conditional on the version read: a visitor may correct an expired date or resend
  // after this read, and that edit stays pending for the next run.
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
    const { byDay, bySource } = await readCalendar(today, { daysAhead: 366, maxPerSeries: 10000 });
    // etag: the stored version this run read. `done` deletes the record only if it is still that version.
    for (const { submission, etag } of picked) {
      run.candidates.push({ ...await candidateOf(submission, byDay, bySource), etag });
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
  if (duplicates.length) run.report.submissions.duplicates = duplicates;
  if (malformed.length) run.report.submissions.malformed = malformed;
  await writeJson(dir, "candidates.json.tmp", run);
  await rename(path.join(dir, "candidates.json.tmp"), path.join(dir, "candidates.json"));
  return run.report.submissions;
}

// Deletes the submissions this run finished with: published ones, ones with an explicit decision
// against publishing (the drafter's skip, or the reviewer's REJECT of the current draft), and approved
// ones that publish-list held back as a duplicate of a published event (held.json), when the hold was
// recorded for the draft that is approved now. Anything else stays pending for the next run: an
// approved submission that was not published (its create failed, or the publish step did not run),
// one with no draft or review yet, a draft that fails the format check or whose review is for another
// version, and one whose draft or review file is unreadable or invalid (the error names the file).
// A record is deleted only if it is still the version pull read (its etag), or a re-stamp of it by a
// resend with the same id and fields: a visitor who edits the form after pull overwrites the record
// with a new id (api/submit.js), and that edit stays pending for the next run, which drafts and
// reviews it as a new submission.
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
    return stored?.id === c.id && sameSubmittedEvent(stored, c.submission) ? result.blob.etag : null;
  };
  const { report, candidates } = await readJson(dir, "candidates.json");
  const published = await readPublished(dir);
  const held = await readRunState(dir, "held.json");
  let deleted = 0;
  const failures = [];
  for (const c of candidates) {
    if (c.kind !== "submission" || c.id !== c.submission?.id) continue;
    const draftPath = path.join(dir, "drafts", `${c.id}.json`);
    let pathname;
    try {
      pathname = pathnameOf(c.submission);
      if (!await finished(dir, report.today, c, published, held)) continue;
    } catch (err) {
      console.error(`kept ${c.id} (${draftPath}): ${err.message}`);
      continue;
    }
    if (typeof c.etag !== "string" || !c.etag) {
      console.error(`kept ${c.id}: no stored version recorded by pull for ${pathname}`);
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
      if (err instanceof BlobPreconditionFailedError)
        console.error(`kept ${c.id}: ${pathname} changed since pull (edited by the visitor); it stays pending`);
      else failures.push(`${pathname}: ${err.message}`);
    }
  }
  if (failures.length) throw new Error(`deleted ${deleted}, could not delete ${failures.join("; ")}`);
  return deleted;
}

// Whether this run finished with a submission candidate. Throws, naming the file, when its draft or
// review is present but unreadable or invalid.
async function finished(dir, today, c, published, held) {
  if (published[c.id]) return true;
  const { why, draft, decided } = await judge(dir, today, c, c.id);
  if (decided) return true;
  if (why === null) {
    const hold = holdOf(held, c.id, draft);
    if (hold && published[hold.duplicates]) return true;
    console.error(`kept ${c.id}: approved but not published`);
    return false;
  }
  console.error(`kept ${c.id}: ${why}`);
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
