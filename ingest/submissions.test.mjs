import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import https from "node:https";
import dns from "node:dns";
import { syncBuiltinESMExports } from "node:module";
import { Readable } from "node:stream";
import { stubs } from "../test/submission-dependencies.mjs";
import { draftFingerprint, readCalendar } from "./lib.mjs";
import { publicLookup } from "./public-link.mjs";

const { candidateOf, pull, done } = await import("./submissions.mjs");
const today = "2026-12-11";
const store = "test-token";
const submission = (suffix, date = today, link = "") => ({
  id: `sub-20261211-0000000${suffix}`, receivedAt: `2026-12-11T09:00:0${suffix}Z`,
  ipHash: "001122334455", lang: "en", title: "Concert", date, timeStart: "00:00", timeEnd: "01:00",
  town: "La Garriga", venue: "Auditori Municipal", description: "A public concert for all ages.", link,
});
const pathnameOf = s => `submissions/2026-12-11/${s.ipHash}-${s.id.slice(-8)}.json`;
const townCandidate = {
  id: "official", feedTitle: "Council Concert", feedLocation: "Can Raspall",
  url: "https://example.org/council-concert", date: { dateStart: today },
};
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
    sameDayInRun: [],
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

test("publicLookup rejects DNS answers without a public address", async t => {
  for (const [address, family] of [["127.0.0.1", 4], ["10.0.0.1", 4], ["::1", 6], ["169.254.169.254", 4]]) {
    const stub = t.mock.method(dns, "lookup", (host, options, callback) => {
      assert.equal(host, "events.example.org");
      assert.deepEqual(options, { all: true });
      callback(null, [{ address, family }]);
    });
    syncBuiltinESMExports();
    try {
      await assert.rejects(new Promise((resolve, reject) => {
        publicLookup("events.example.org", {}, (err, result) => err ? reject(err) : resolve(result));
      }), /public address/, address);
    } finally {
      stub.mock.restore();
      syncBuiltinESMExports();
    }
  }
});

test("publicLookup returns only public addresses when all answers are requested", async t => {
  const publicAddresses = [{ address: "8.8.8.8", family: 4 }, { address: "2606:4700:4700::1111", family: 6 }];
  let answers = [{ address: "127.0.0.1", family: 4 }, ...publicAddresses, { address: "::1", family: 6 }];
  const stub = t.mock.method(dns, "lookup", (_host, _options, callback) => callback(null, answers));
  syncBuiltinESMExports();
  t.after(() => {
    stub.mock.restore();
    syncBuiltinESMExports();
  });
  const look = options => new Promise((resolve, reject) => {
    publicLookup("events.example.org", options, (err, ...values) => err ? reject(err) : resolve(values));
  });
  assert.deepEqual(await look({ all: true }), [publicAddresses]);
  assert.deepEqual(await look({}), ["8.8.8.8", 4]);
  answers = publicAddresses;
  assert.deepEqual(await look({ all: true }), [publicAddresses]);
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

test("pull removes later idempotency copies and includes same-day feed and submission evidence", async t => {
  const dir = await runDir(t);
  const oldest = { ...submission(1), idempotencyId: "shared-id" };
  const copy = { ...submission(2), idempotencyId: "shared-id", ipHash: "998877665544" };
  const peer = { ...submission(3), title: "Exhibition", venue: "Library" };
  const differentDay = submission(4, "2026-12-12");
  const blobs = new Map([
    ["submissions/998877665544/shared-id.json", copy],
    [pathnameOf(differentDay), differentDay],
    [pathnameOf(peer), peer],
    ["submissions/001122334455/shared-id.json", oldest],
  ]);
  stubs.list = async () => ({ blobs: Array.from(blobs, ([pathname, item]) => ({
    pathname, uploadedAt: new Date(item.receivedAt),
  })) });
  stubs.get = async pathname => ({ statusCode: 200, stream: new Response(JSON.stringify(blobs.get(pathname))).body });
  const deleted = [];
  stubs.del = async names => {
    for (const name of names) {
      deleted.push(name);
      blobs.delete(name);
    }
  };
  t.mock.method(globalThis, "fetch", async () => new Response("BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR\r\n"));
  await pull(dir, 1, store, today);
  await pull(dir, 3, store, today);
  const { candidates } = await json(dir, "candidates.json");
  assert.deepEqual(candidates.map(c => c.id), [townCandidate.id, oldest.id, peer.id, differentDay.id]);
  assert.deepEqual(deleted, ["submissions/998877665544/shared-id.json"]);
  const official = { title: "Council Concert", location: "Can Raspall", url: townCandidate.url };
  assert.deepEqual(candidates[1].sameDayInRun, [official, { title: "Exhibition", location: "Library", url: null }]);
  assert.deepEqual(candidates[2].sameDayInRun, [official, { title: "Concert", location: "Auditori Municipal", url: null }]);
  assert.deepEqual(candidates[3].sameDayInRun, []);
  assert.deepEqual(await json(dir, `candidates/${oldest.id}.json`), candidates[1]);
  await writeFile(path.join(dir, `drafts/${oldest.id}.json`), JSON.stringify({ id: oldest.id, decision: "skip" }));
  assert.equal(await done(dir, store), 1);
  assert.equal(deleted.at(-1), "submissions/001122334455/shared-id.json");
});

test("pull reports bad pathnames, JSON, and impossible dates while keeping valid records", async t => {
  const dir = await runDir(t);
  const valid = submission(4);
  const entries = [
    ["submissions/bad-path.json", JSON.stringify({ ...submission(1), id: "bad" })],
    [pathnameOf(submission(2)), "{not valid JSON"],
    [pathnameOf(submission(3)), JSON.stringify(submission(3, "2027-02-29"))],
    [pathnameOf(submission(5)), JSON.stringify(submission(6))],
    [pathnameOf(valid), JSON.stringify(valid)],
  ];
  stubs.list = async () => ({ blobs: entries.map(([pathname], i) => ({ pathname, uploadedAt: new Date(i) })) });
  stubs.get = async pathname => ({ statusCode: 200, stream: new Response(entries.find(([name]) => name === pathname)[1]).body });
  stubs.del = async () => assert.fail("Malformed submissions must be left available for inspection");
  t.mock.method(globalThis, "fetch", async () => new Response("BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR\r\n"));
  const report = await pull(dir, 15, store, today);
  assert.deepEqual(report.malformed, entries.slice(0, -1).map(([name]) => name));
  assert.deepEqual((await json(dir, "candidates.json")).report.submissions, report);
  assert.deepEqual((await json(dir, "candidates.json")).candidates.map(c => c.id), [townCandidate.id, valid.id]);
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

test("done keeps an approved submission unless it was published or held as a duplicate of a published event", async t => {
  const dir = await runDir(t);
  const items = [1, 2, 3, 4, 5, 6].map(n => submission(n));
  const candidates = await Promise.all(items.map(s => candidateOf(s, new Map())));
  await writeFile(path.join(dir, "candidates.json"), JSON.stringify({ report: { today }, candidates: [townCandidate, ...candidates] }));
  const event = id => ({
    summary: "Concert | Concert | Concierto", location: "Auditori Municipal, La Garriga",
    description: ["[en]", "A concert.", "[ca]", "Un concert.", "[es]", "Un concierto.", "[links]", "[meta]",
      `source: submission:${id}`, `added: ${today}`].join("\n"),
    startTime: `${today}T00:00:00`, endTime: `${today}T01:00:00`, allDay: false,
  });
  const [published, heldPublished, kept, heldUnpublished, rejected, skipped] = items.map(s => s.id);
  for (const id of [published, heldPublished, kept, heldUnpublished, rejected]) {
    const draft = event(id);
    await writeFile(path.join(dir, "drafts", id + ".json"), JSON.stringify({ id, decision: "add", event: draft }));
    await mkdir(path.join(dir, "reviews"), { recursive: true });
    await writeFile(path.join(dir, "reviews", id + ".json"), JSON.stringify({
      id, verdict: id === rejected ? "REJECT" : "APPROVE", fingerprint: draftFingerprint(draft), issues: ["wrong"],
    }));
  }
  await writeFile(path.join(dir, "drafts", skipped + ".json"), JSON.stringify({ id: skipped, decision: "skip", reason: "not public" }));
  await writeFile(path.join(dir, "published.json"), JSON.stringify({
    [published]: { eventId: "e1" }, official: { eventId: "e2" },
  }));
  await writeFile(path.join(dir, "held.json"), JSON.stringify({
    [heldPublished]: { duplicates: "official" }, [heldUnpublished]: { duplicates: kept },
  }));
  let deleted;
  stubs.del = async names => { deleted = names; };
  assert.equal(await done(dir, store), 4);
  assert.deepEqual(deleted, [items[0], items[1], items[4], items[5]].map(pathnameOf));
});
