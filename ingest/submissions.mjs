//   node ingest/submissions.mjs pull <RUN> [--max N]
//   node ingest/submissions.mjs done <RUN>
import { readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { addPageEvidence, IDEMPOTENCY_ID, readCalendar, submissionPath, SUBMISSIONS_PREFIX, todayMadrid } from "./lib.mjs";
import { getPublicText } from "./public-link.mjs";
import { judge, readRunState } from "./gate.mjs";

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

export async function candidateOf(submission, byDay) {
  const { id, town, link, date, timeStart, timeEnd } = submission;
  const candidate = {
    id, kind: "submission", town, url: link || null, submission,
    date: { dateStart: date, timeStart: timeStart || null, dateEnd: date, timeEnd: timeEnd || null },
    sameDayOnCalendar: byDay.get(date) || [],
    sameDayInRun: [],
  };
  if (link) await addPageEvidence(candidate, getPublicText);
  return candidate;
}

export async function pull(dir, max, token, today = todayMadrid()) {
  const { list, get, del } = await import("@vercel/blob");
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
  const firstByKey = new Map(taken.filter(c => c.submission?.idempotencyId)
    .map(c => [c.submission.idempotencyId, pathnameOf(c.submission)]));
  const picked = [];
  const remove = [];
  const duplicates = [];
  const malformed = [];
  for (const blob of blobs) {
    const { pathname } = blob;
    const result = await get(pathname, { access: "private", token });
    if (!result) continue;
    if (result.statusCode !== 200 || !result.stream) throw new Error(`could not read ${pathname}`);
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
    const { idempotencyId } = submission;
    if (idempotencyId) {
      const first = firstByKey.get(idempotencyId);
      if (first && first !== pathname) {
        duplicates.push(pathname);
        remove.push(pathname);
        continue;
      }
      firstByKey.set(idempotencyId, pathname);
    }
    if (submission.date < today) remove.push(pathname);
    else if (taken.length + picked.length < max && !seen.has(submission.id)) {
      seen.add(submission.id);
      picked.push(submission);
    }
  }
  if (remove.length) await del(remove, { token });

  if (picked.length) {
    // Submissions are accepted up to 365 days ahead. The public listing has a shorter window.
    const { byDay } = await readCalendar(today, { daysAhead: 366, maxPerSeries: 10000 });
    for (const submission of picked) {
      run.candidates.push(await candidateOf(submission, byDay));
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

// Deletes the submissions this run finished with: skipped, rejected (or otherwise not approved) and
// published ones, and approved ones that publish-list held back as a duplicate of a published event
// (held.json). An approved submission that was not published (its create failed, or the publish
// step did not run) stays pending for the next run, as does one whose draft or review is unreadable.
export async function done(dir, token) {
  const { del } = await import("@vercel/blob");
  const { report, candidates } = await readJson(dir, "candidates.json");
  const published = await readRunState(dir, "published.json");
  const held = await readRunState(dir, "held.json");
  const processed = [];
  for (const c of candidates) {
    if (c.kind !== "submission" || c.id !== c.submission?.id) continue;
    const pathname = pathnameOf(c.submission);
    const draft = await readJson(dir, `drafts/${c.id}.json`).catch(err => {
      if (err.code !== "ENOENT") throw err;
      return null;
    });
    if (draft?.id !== c.id || !["add", "skip"].includes(draft.decision)) continue;
    if (draft.decision === "add" && !published[c.id]) {
      let why;
      try {
        ({ why } = await judge(dir, report.today, c, c.id));
      } catch (err) {
        console.error(`kept ${c.id}: ${err.message}`);
        continue;
      }
      if (why === null && !published[held[c.id]?.duplicates]) {
        console.error(`kept ${c.id}: approved but not published`);
        continue;
      }
    }
    processed.push(pathname);
  }
  if (processed.length) await del(processed, { token });
  return processed.length;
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
