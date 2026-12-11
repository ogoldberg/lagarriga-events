//   node ingest/submissions.mjs pull <RUN> [--max N]
//   node ingest/submissions.mjs done <RUN>
import { readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { addPageEvidence, readCalendar, todayMadrid } from "./lib.mjs";
import { getPublicText } from "./public-link.mjs";

const PREFIX = "submissions/";
const readJson = async (dir, filename) => JSON.parse(await readFile(path.join(dir, filename), "utf8"));
const writeJson = (dir, filename, data) => writeFile(path.join(dir, filename), JSON.stringify(data, null, 2));

// Rebuild the private pathname from the record, never from a link or a draft supplied to the gate.
function pathnameOf(submission) {
  const id = /^sub-(\d{4})(\d{2})(\d{2})-([a-f0-9]{8})$/.exec(submission?.id || "");
  if (!id || !/^[a-f0-9]{12}$/.test(submission.ipHash)) throw new Error("invalid submission id or IP hash");
  const [, year, month, day, random] = id;
  return `${PREFIX}${year}-${month}-${day}/${submission.ipHash}-${random}.json`;
}

export async function candidateOf(submission, byDay) {
  const { id, town, link, date, timeStart, timeEnd } = submission;
  const candidate = {
    id, kind: "submission", town, url: link || null, submission,
    date: { dateStart: date, timeStart: timeStart || null, dateEnd: date, timeEnd: timeEnd || null },
    sameDayOnCalendar: byDay.get(date) || [],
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
    const page = await list({ prefix: PREFIX, cursor, token });
    blobs.push(...page.blobs);
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  blobs.sort((a, b) => a.uploadedAt - b.uploadedAt || a.pathname.localeCompare(b.pathname));

  const seen = new Set(run.candidates.map(c => c.id));
  const alreadyTaken = run.candidates.filter(c => c.kind === "submission").length;
  const picked = [];
  const expired = [];
  for (const blob of blobs) {
    const result = await get(blob.pathname, { access: "private", token });
    if (!result) continue;
    if (result.statusCode !== 200 || !result.stream) throw new Error(`could not read ${blob.pathname}`);
    const submission = await new Response(result.stream).json();
    if (pathnameOf(submission) !== blob.pathname || !/^\d{4}-\d{2}-\d{2}$/.test(submission.date))
      throw new Error(`invalid record in ${blob.pathname}`);
    if (submission.date < today) expired.push(blob.pathname);
    else if (alreadyTaken + picked.length < max && !seen.has(submission.id)) {
      seen.add(submission.id);
      picked.push(submission);
    }
  }
  if (expired.length) await del(expired, { token });

  if (picked.length) {
    // Submissions are accepted up to 365 days ahead. The public listing has a shorter window.
    const { byDay } = await readCalendar(today, { daysAhead: 366, maxPerSeries: 10000 });
    for (const submission of picked) {
      const candidate = await candidateOf(submission, byDay);
      await writeJson(dir, `candidates/${candidate.id}.json`, candidate);
      run.candidates.push(candidate);
    }
  }
  run.report.candidates = run.candidates.length;
  run.report.submissions = { pending: blobs.length, taken: alreadyTaken + picked.length };
  await writeJson(dir, "candidates.json.tmp", run);
  await rename(path.join(dir, "candidates.json.tmp"), path.join(dir, "candidates.json"));
  return run.report.submissions;
}

export async function done(dir, token) {
  const { del } = await import("@vercel/blob");
  const { candidates } = await readJson(dir, "candidates.json");
  const processed = [];
  for (const c of candidates) {
    if (c.kind !== "submission" || c.id !== c.submission?.id) continue;
    const pathname = pathnameOf(c.submission);
    const draft = await readJson(dir, `drafts/${c.id}.json`).catch(err => {
      if (err.code !== "ENOENT") throw err;
      return null;
    });
    if (draft?.id === c.id && ["add", "skip"].includes(draft.decision)) processed.push(pathname);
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
