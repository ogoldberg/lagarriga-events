import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import https from "node:https";
import { syncBuiltinESMExports } from "node:module";
import { Readable } from "node:stream";
import { stubs } from "../test/submission-dependencies.mjs";
import { readCalendar } from "./lib.mjs";

const { candidateOf, pull, done } = await import("./submissions.mjs");
const today = "2026-12-11";
const store = "test-token";
const submission = (suffix, date = today, link = "") => ({
  id: `sub-20261211-0000000${suffix}`, receivedAt: `2026-12-11T09:00:0${suffix}Z`,
  ipHash: "001122334455", lang: "en", title: "Concert", date, timeStart: "00:00", timeEnd: "01:00",
  town: "La Garriga", venue: "Auditori Municipal", description: "A public concert for all ages.", link,
});
const pathnameOf = s => `submissions/2026-12-11/${s.ipHash}-${s.id.slice(-8)}.json`;
const townCandidate = { id: "official" };
const json = (dir, filename) => readFile(path.join(dir, filename), "utf8").then(JSON.parse);

async function runDir(t) {
  const parent = fileURLToPath(new URL("./work/", import.meta.url));
  await mkdir(parent, { recursive: true });
  const dir = await mkdtemp(path.join(parent, "submissions-test-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await mkdir(path.join(dir, "drafts"));
  await mkdir(path.join(dir, "candidates"));
  await writeFile(path.join(dir, "candidates.json"), JSON.stringify({
    report: { today, candidates: 1 }, candidates: [townCandidate],
  }));
  return dir;
}

test("candidate evidence includes the submitted details and Madrid calendar day", async () => {
  const s = submission(1);
  const known = [{ title: "Concert", location: "Auditori", source: "submission:sub-20261211-aaaaaaaa" }];
  assert.deepEqual(await candidateOf(s, new Map([[today, known]])), {
    id: s.id, kind: "submission", town: s.town, url: null, submission: s,
    date: { dateStart: today, timeStart: "00:00", dateEnd: today, timeEnd: "01:00" },
    sameDayOnCalendar: known,
  });
  const bad = await candidateOf(submission(2, today, "http://127.0.0.1/"), new Map());
  assert.match(bad.pageError, /public/i);
  assert.equal(bad.pageText, undefined);
});

test("a submitted link supplies readable page evidence, and redirects are rechecked", async t => {
  const calls = [];
  const original = https.get;
  t.after(() => {
    https.get = original;
    syncBuiltinESMExports();
  });
  https.get = (url, options, callback) => {
    calls.push(url.href);
    assert.equal(typeof options.lookup, "function");
    const isRedirect = url.pathname === "/redirect";
    const response = Readable.from([Buffer.from("<main><p>Concert at the Auditori.</p></main>")]);
    response.statusCode = isRedirect ? 302 : 200;
    response.headers = isRedirect ? { location: "http://127.0.0.1/" } : {};
    callback(response);
    return response;
  };
  syncBuiltinESMExports();
  const linked = await candidateOf(submission(1, today, "https://example.org/concert"), new Map());
  assert.equal(linked.pageText, "Concert at the Auditori.");
  const redirect = await candidateOf(submission(1, today, "https://example.org/redirect"), new Map());
  assert.match(redirect.pageError, /public/i);
  assert.deepEqual(calls, ["https://example.org/concert", "https://example.org/redirect"]);
});

test("pull paginates, takes oldest, expires past entries, and can be retried", async t => {
  const dir = await runDir(t);
  const items = [submission(1, "2026-12-12"), submission(2), submission(3, "2026-12-10")];
  const blobs = items.map(s => ({ pathname: pathnameOf(s), uploadedAt: new Date(s.receivedAt) }));
  stubs.list = async ({ prefix, cursor, token }) => {
    assert.equal(prefix, "submissions/");
    assert.equal(token, store);
    return cursor ? { blobs: blobs.slice(0, 1) } : { blobs: blobs.slice(1), hasMore: true, cursor: "next" };
  };
  stubs.get = async (name, { access, token }) => {
    assert.equal(access, "private");
    assert.equal(token, store);
    const item = items.find(s => pathnameOf(s) === name);
    assert.ok(item);
    return { statusCode: 200, stream: new Response(JSON.stringify(item)).body };
  };
  const deleted = [];
  stubs.del = async (names, { token }) => { assert.equal(token, store); deleted.push(...names); };
  t.mock.method(globalThis, "fetch", async () => new Response([
    "BEGIN:VCALENDAR", "VERSION:2.0", "BEGIN:VEVENT", "UID:other", "DTSTART;VALUE=DATE:20261212",
    "SUMMARY:A previous submission",
    "DESCRIPTION:[en]\\nsource: https://example.org\\n[meta]\\nsource: submission:sub-20261211-deadbeef",
    "END:VEVENT", "END:VCALENDAR", "",
  ].join("\r\n")));
  assert.deepEqual(await pull(dir, 1, store, today), { pending: 3, taken: 1 });
  const run = await json(dir, "candidates.json");
  assert.deepEqual(run.report.submissions, { pending: 3, taken: 1 });
  assert.equal(run.report.candidates, 2);
  assert.deepEqual(run.candidates.map(c => c.id), [townCandidate.id, items[0].id]);
  assert.equal(run.candidates[1].sameDayOnCalendar[0].source, "submission:sub-20261211-deadbeef");
  assert.equal((await readCalendar(today)).known.size, 0);
  assert.deepEqual(await json(dir, `candidates/${items[0].id}.json`), run.candidates[1]);
  assert.deepEqual(deleted, [pathnameOf(items[2])]);
  await pull(dir, 1, store, today);
  assert.deepEqual((await json(dir, "candidates.json")).candidates.map(c => c.id), [townCandidate.id, items[0].id]);
});

test("done deletes only submissions with a matching add or skip draft", async t => {
  const dir = await runDir(t);
  const items = [1, 2, 3, 4, 5].map(n => submission(n));
  const candidates = await Promise.all(items.map(s => candidateOf(s, new Map())));
  await writeFile(path.join(dir, "candidates.json"), JSON.stringify({ report: { today }, candidates: [townCandidate, ...candidates] }));
  for (const [id, draft] of [
    ["official", { decision: "add" }],
    [items[0].id, { decision: "add" }],
    [items[1].id, { decision: "skip", permanent: true }],
    [items[2].id, { decision: "skip", permanent: false }],
    [items[3].id, { id: "other", decision: "add" }],
  ]) await writeFile(path.join(dir, "drafts", id + ".json"), JSON.stringify({ id, ...draft }));
  stubs.del = async (names, options) => {
    assert.deepEqual(names, items.slice(0, 3).map(pathnameOf));
    assert.deepEqual(options, { token: store });
  };
  assert.equal(await done(dir, store), 3);
});
