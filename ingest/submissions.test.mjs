import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import https from "node:https";
import dns from "node:dns";
import { syncBuiltinESMExports } from "node:module";
import { Readable } from "node:stream";
import { stubs } from "../test/submission-dependencies.mjs";
import { draftFingerprint, formKeyOf, readCalendar } from "./lib.mjs";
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
  // Each run dir in a parent of its own: the issued-create ledger lives beside the run dirs.
  const root = await mkdtemp(path.join(parent, "submissions-test-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const dir = path.join(root, "run");
  await mkdir(path.join(dir, "drafts"), { recursive: true });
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
    id: s.id, kind: "submission", town: s.town, url: null, submission: s, formKey: null,
    date: { dateStart: today, timeStart: "00:00", dateEnd: today, timeEnd: "01:00" },
    sameDayOnCalendar: known,
    revisedOnCalendar: [],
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
  stubs.get = async (name, { access, token, useCache }) => {
    assert.equal(access, "private");
    assert.equal(token, store);
    assert.equal(useCache, false, "pull must read the latest version, not a CDN copy");
    const item = items.find(s => pathnameOf(s) === name);
    assert.ok(item);
    return { statusCode: 200, stream: new Response(JSON.stringify(item)).body, blob: { etag: `etag-${item.id}` } };
  };
  const deleted = [];
  stubs.del = async (name, { ifMatch, token }) => {
    assert.equal(token, store);
    assert.equal(ifMatch, `etag-${items.find(s => pathnameOf(s) === name).id}`, "delete only the version read");
    deleted.push(name);
  };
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
  assert.equal(run.candidates[1].etag, `etag-${items[0].id}`, "pull records the version it read");
  assert.deepEqual(deleted, [pathnameOf(items[2])]);
  await pull(dir, 1, store, today);
  assert.deepEqual((await json(dir, "candidates.json")).candidates.map(c => c.id), [townCandidate.id, items[0].id]);
});

test("pull stages idempotency copies from other IPs and includes same-day feed and submission evidence", async t => {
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
  stubs.get = async pathname => ({
    statusCode: 200, stream: new Response(JSON.stringify(blobs.get(pathname))).body, blob: { etag: "v1" },
  });
  const deleted = [];
  stubs.del = async names => {
    for (const name of [names].flat()) {
      deleted.push(name);
      blobs.delete(name);
    }
  };
  t.mock.method(globalThis, "fetch", async () => new Response("BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR\r\n"));
  await pull(dir, 1, store, today);
  await pull(dir, 4, store, today);
  const { candidates } = await json(dir, "candidates.json");
  assert.deepEqual(candidates.map(c => c.id), [townCandidate.id, oldest.id, copy.id, peer.id, differentDay.id]);
  assert.deepEqual(deleted, [], "a copy from another IP is never deleted because of the other copy");
  const official = { title: "Council Concert", location: "Can Raspall", url: townCandidate.url };
  const concert = { title: "Concert", location: "Auditori Municipal", url: null };
  const exhibition = { title: "Exhibition", location: "Library", url: null };
  assert.deepEqual(candidates[1].sameDayInRun, [official, concert, exhibition]);
  assert.deepEqual(candidates[3].sameDayInRun, [official, concert, concert]);
  assert.deepEqual(candidates[4].sameDayInRun, []);
  assert.deepEqual(await json(dir, `candidates/${oldest.id}.json`), candidates[1]);
  await writeFile(path.join(dir, `drafts/${oldest.id}.json`), JSON.stringify({ id: oldest.id, decision: "skip", reason: "test" }));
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
  stubs.get = async pathname => ({
    statusCode: 200, stream: new Response(entries.find(([name]) => name === pathname)[1]).body, blob: { etag: "v1" },
  });
  stubs.del = async () => assert.fail("Malformed submissions must be left available for inspection");
  t.mock.method(globalThis, "fetch", async () => new Response("BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR\r\n"));
  const report = await pull(dir, 15, store, today);
  assert.deepEqual(report.malformed, entries.slice(0, -1).map(([name]) => name));
  assert.deepEqual((await json(dir, "candidates.json")).report.submissions, report);
  assert.deepEqual((await json(dir, "candidates.json")).candidates.map(c => c.id), [townCandidate.id, valid.id]);
});

const pulled = async s => ({ ...await candidateOf(s, new Map()), etag: `etag-${s.id}` });

test("done deletes only submissions with a skip draft, and keeps those with an invalid or missing draft", async t => {
  const dir = await runDir(t);
  const items = [1, 2, 3, 4, 5].map(n => submission(n));
  const candidates = await Promise.all(items.map(pulled));
  await writeFile(path.join(dir, "candidates.json"), JSON.stringify({ report: { today }, candidates: [townCandidate, ...candidates] }));
  for (const [id, draft] of [
    ["official", { decision: "add" }],
    [items[0].id, { decision: "add" }],
    [items[1].id, { decision: "skip", reason: "not public", permanent: true }],
    [items[2].id, { decision: "skip", reason: "not public", permanent: false }],
    [items[3].id, { id: "other", decision: "add" }],
  ]) await writeFile(path.join(dir, "drafts", id + ".json"), JSON.stringify({ id, ...draft }));
  const deleted = [];
  stubs.del = async (name, options) => {
    deleted.push(name);
    assert.deepEqual(options, { ifMatch: `etag-${items.find(s => pathnameOf(s) === name).id}`, token: store });
  };
  const errors = t.mock.method(console, "error", () => {});
  assert.equal(await done(dir, store), 2);
  assert.deepEqual(deleted, items.slice(1, 3).map(pathnameOf));
  const logged = errors.mock.calls.map(call => call.arguments.join(" "));
  // An add draft without an event is invalid, not a decision; the message names the file.
  for (const s of [items[0], items[3]])
    assert.ok(logged.some(line => line.includes(path.join(dir, "drafts", `${s.id}.json`))), logged.join("\n"));
});

test("done keeps submissions whose present draft or review is invalid, naming the file", async t => {
  const dir = await runDir(t);
  const items = [1, 2, 3, 4, 5].map(n => submission(n));
  await writeFile(path.join(dir, "candidates.json"), JSON.stringify({
    report: { today }, candidates: await Promise.all(items.map(pulled)),
  }));
  const [nullDraft, noEvent, nullReview, badFormat, skipped] = items.map(s => s.id);
  const event = id => ({
    summary: "Concert | Concert | Concierto", location: "Auditori Municipal, La Garriga",
    description: ["[en]", "A concert.", "[ca]", "Un concert.", "[es]", "Un concierto.", "[links]", "[meta]",
      `source: submission:${id}`, `added: ${today}`].join("\n"),
    startTime: `${today}T00:00:00`, endTime: `${today}T01:00:00`, allDay: false,
  });
  const draftFile = id => path.join(dir, "drafts", `${id}.json`);
  const reviewFile = id => path.join(dir, "reviews", `${id}.json`);
  await mkdir(path.join(dir, "reviews"));
  await writeFile(draftFile(nullDraft), "null");
  await writeFile(draftFile(noEvent), JSON.stringify({ id: noEvent, decision: "add" }));
  await writeFile(draftFile(nullReview), JSON.stringify({ id: nullReview, decision: "add", event: event(nullReview) }));
  await writeFile(reviewFile(nullReview), "null");
  // A draft that fails the format check is not a decision either: it is drafted again next run.
  const broken = { ...event(badFormat), summary: "Only one part" };
  await writeFile(draftFile(badFormat), JSON.stringify({ id: badFormat, decision: "add", event: broken }));
  await writeFile(reviewFile(badFormat), JSON.stringify({ id: badFormat, verdict: "REJECT", fingerprint: draftFingerprint(broken), issues: ["x"] }));
  await writeFile(draftFile(skipped), JSON.stringify({ id: skipped, decision: "skip", reason: "not public" }));
  const deleted = [];
  stubs.del = async name => { deleted.push(name); };
  const errors = t.mock.method(console, "error", () => {});
  assert.equal(await done(dir, store), 1);
  assert.deepEqual(deleted, [pathnameOf(items[4])]);
  const logged = errors.mock.calls.map(call => call.arguments.join(" "));
  for (const file of [draftFile(nullDraft), draftFile(noEvent), reviewFile(nullReview)])
    assert.ok(logged.some(line => line.includes(file)), `${file} not named in:\n${logged.join("\n")}`);
  assert.ok(logged.some(line => line.includes(badFormat) && /format/.test(line)), logged.join("\n"));
});

test("done never deletes a held duplicate, whichever draft the hold was recorded for", async t => {
  const dir = await runDir(t);
  const [twin, revised, stillHeld] = [1, 2, 3].map(n => submission(n));
  await writeFile(path.join(dir, "candidates.json"), JSON.stringify({
    report: { today }, candidates: await Promise.all([twin, revised, stillHeld].map(pulled)),
  }));
  const event = (id, title = "Concert | Concert | Concierto") => ({
    summary: title, location: "Auditori Municipal, La Garriga",
    description: ["[en]", "A concert.", "[ca]", "Un concert.", "[es]", "Un concierto.", "[links]", "[meta]",
      `source: submission:${id}`, `added: ${today}`].join("\n"),
    startTime: `${today}T00:00:00`, endTime: `${today}T01:00:00`, allDay: false,
  });
  await mkdir(path.join(dir, "reviews"));
  const approve = async (id, draft) => {
    await writeFile(path.join(dir, "drafts", `${id}.json`), JSON.stringify({ id, decision: "add", event: draft }));
    await writeFile(path.join(dir, "reviews", `${id}.json`), JSON.stringify({ id, verdict: "APPROVE", fingerprint: draftFingerprint(draft) }));
  };
  await approve(twin.id, event(twin.id));
  // publish-list held these two as duplicates of the published twin, recording the drafts it compared.
  const heldDraft = event(revised.id);
  await approve(stillHeld.id, event(stillHeld.id));
  await writeFile(path.join(dir, "held.json"), JSON.stringify({
    [revised.id]: { duplicates: twin.id, fingerprint: draftFingerprint(heldDraft) },
    [stillHeld.id]: { duplicates: twin.id, fingerprint: draftFingerprint(event(stillHeld.id)) },
  }));
  await writeFile(path.join(dir, "published.json"), JSON.stringify({
    [twin.id]: { eventId: "e1", fingerprint: draftFingerprint(event(twin.id)) },
  }));
  // Then the held draft was revised into a different event and approved again.
  await approve(revised.id, event(revised.id, "Piano Recital | Recital de piano | Recital de piano"));
  const deleted = [];
  stubs.del = async name => { deleted.push(name); };
  const errors = t.mock.method(console, "error", () => {});
  assert.equal(await done(dir, store), 1);
  assert.deepEqual(deleted, [pathnameOf(twin)]);
  for (const id of [revised.id, stillHeld.id])
    assert.ok(errors.mock.calls.some(call => /approved but not published/.test(call.arguments.join(" ")) &&
      call.arguments.join(" ").includes(id)), id);
});

test("done keeps an approved submission unless it was published, even one held as a duplicate of a published event", async t => {
  const dir = await runDir(t);
  const items = [1, 2, 3, 4, 5, 6].map(n => submission(n));
  const candidates = await Promise.all(items.map(pulled));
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
    [published]: { eventId: "e1", fingerprint: draftFingerprint(event(published)) }, official: { eventId: "e2" },
  }));
  await writeFile(path.join(dir, "held.json"), JSON.stringify({
    [heldPublished]: { duplicates: "official", fingerprint: draftFingerprint(event(heldPublished)) },
    [heldUnpublished]: { duplicates: kept, fingerprint: draftFingerprint(event(heldUnpublished)) },
  }));
  const deleted = [];
  stubs.del = async name => { deleted.push(name); };
  t.mock.method(console, "error", () => {});
  assert.equal(await done(dir, store), 3);
  assert.deepEqual(deleted, [items[0], items[4], items[5]].map(pathnameOf));
});

// A blob store that versions each record, as Vercel Blob does with ETags.
function versionedStore(entries) {
  const blobs = new Map(entries.map(item => [`submissions/${item.ipHash}/${item.idempotencyId}.json`, { item, etag: "v1" }]));
  stubs.list = async () => ({ blobs: [...blobs.keys()].map((pathname, i) => ({ pathname, uploadedAt: new Date(i) })) });
  stubs.get = async (pathname, { useCache }) => {
    assert.equal(useCache, false);
    const blob = blobs.get(pathname);
    return blob ? { statusCode: 200, stream: new Response(JSON.stringify(blob.item)).body, blob: { etag: blob.etag } } : null;
  };
  return blobs;
}

test("done keeps a submission the visitor edited after pull, and deletes the unchanged ones", async t => {
  const { BlobPreconditionFailedError } = await import("@vercel/blob");
  const dir = await runDir(t);
  const [edited, unchanged] = [1, 2].map(n => ({ ...submission(n), idempotencyId: `edit-key-${n}` }));
  const blobs = versionedStore([edited, unchanged]);
  const deleted = [];
  stubs.del = async (pathname, { ifMatch, token }) => {
    assert.equal(token, store);
    assert.equal(typeof pathname, "string");
    if (ifMatch !== undefined && blobs.get(pathname)?.etag !== ifMatch) throw new BlobPreconditionFailedError("etag mismatch");
    blobs.delete(pathname);
    deleted.push(pathname);
  };
  t.mock.method(globalThis, "fetch", async () => new Response("BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR\r\n"));
  await pull(dir, 15, store, today);
  // The visitor edits the first one (the API gives an edit a new id) after this run read it.
  const editedPath = "submissions/001122334455/edit-key-1.json";
  const revision = { ...edited, id: "sub-20261211-0000000e", revises: edited.id, title: "Edited concert" };
  blobs.set(editedPath, { item: revision, etag: "v2" });
  for (const s of [edited, unchanged]) {
    await writeFile(path.join(dir, "drafts", `${s.id}.json`), JSON.stringify({ id: s.id, decision: "skip", reason: "test" }));
  }
  const errors = t.mock.method(console, "error", () => {});
  assert.equal(await done(dir, store), 1);
  assert.deepEqual(deleted, ["submissions/001122334455/edit-key-2.json"]);
  assert.equal(blobs.get(editedPath).item.title, "Edited concert");
  assert.ok(errors.mock.calls.some(call => /changed since pull/.test(call.arguments.join(" ")) &&
    call.arguments.join(" ").includes(editedPath)));
});

test("done keeps a submission whose pulled version is unknown", async t => {
  const dir = await runDir(t);
  const s = { ...submission(1), idempotencyId: "no-etag-key" };
  await writeFile(path.join(dir, "candidates.json"), JSON.stringify({
    report: { today }, candidates: [await candidateOf(s, new Map())],
  }));
  await writeFile(path.join(dir, "drafts", `${s.id}.json`), JSON.stringify({ id: s.id, decision: "skip", reason: "test" }));
  stubs.del = async () => assert.fail("a submission must not be deleted without the version pull read");
  const errors = t.mock.method(console, "error", () => {});
  assert.equal(await done(dir, store), 0);
  assert.match(errors.mock.calls[0].arguments.join(" "), /no stored version/);
});

test("done keeps a candidate whose draft is unreadable, names the file, and cleans up the others", async t => {
  const dir = await runDir(t);
  const [bad, good] = [1, 2].map(n => submission(n));
  await writeFile(path.join(dir, "candidates.json"), JSON.stringify({
    report: { today }, candidates: await Promise.all([bad, good].map(pulled)),
  }));
  await writeFile(path.join(dir, "drafts", `${bad.id}.json`), "{invalid");
  await writeFile(path.join(dir, "drafts", `${good.id}.json`), JSON.stringify({ id: good.id, decision: "skip", reason: "processed" }));
  const deleted = [];
  stubs.del = async name => { deleted.push(name); };
  const errors = t.mock.method(console, "error", () => {});
  assert.equal(await done(dir, store), 1);
  assert.deepEqual(deleted, [pathnameOf(good)]);
  assert.ok(errors.mock.calls.some(call => call.arguments.join(" ").includes(path.join(dir, "drafts", `${bad.id}.json`))));
});

test("done fails loudly on a delete error after trying the other submissions", async t => {
  const dir = await runDir(t);
  const [broken, fine] = [1, 2].map(n => submission(n));
  await writeFile(path.join(dir, "candidates.json"), JSON.stringify({
    report: { today }, candidates: await Promise.all([broken, fine].map(pulled)),
  }));
  for (const s of [broken, fine]) {
    await writeFile(path.join(dir, "drafts", `${s.id}.json`), JSON.stringify({ id: s.id, decision: "skip", reason: "test" }));
  }
  const deleted = [];
  stubs.del = async name => {
    if (name === pathnameOf(broken)) throw new Error("store unavailable");
    deleted.push(name);
  };
  await assert.rejects(done(dir, store), new RegExp(`${pathnameOf(broken)}: store unavailable`));
  assert.deepEqual(deleted, [pathnameOf(fine)]);
});

test("done keeps a submission whose review has no verdict, names the review, and cleans up the others", async t => {
  const dir = await runDir(t);
  const [malformed, skipped] = [1, 2].map(n => submission(n));
  await writeFile(path.join(dir, "candidates.json"), JSON.stringify({
    report: { today }, candidates: await Promise.all([malformed, skipped].map(pulled)),
  }));
  const event = {
    summary: "Concert | Concert | Concierto", location: "Auditori Municipal, La Garriga",
    description: ["[en]", "A concert.", "[ca]", "Un concert.", "[es]", "Un concierto.", "[links]", "[meta]",
      `source: submission:${malformed.id}`, `added: ${today}`].join("\n"),
    startTime: `${today}T00:00:00`, endTime: `${today}T01:00:00`, allDay: false,
  };
  await writeFile(path.join(dir, "drafts", `${malformed.id}.json`), JSON.stringify({ id: malformed.id, decision: "add", event }));
  await writeFile(path.join(dir, "drafts", `${skipped.id}.json`), JSON.stringify({ id: skipped.id, decision: "skip", reason: "listed" }));
  await mkdir(path.join(dir, "reviews"));
  const reviewPath = path.join(dir, "reviews", `${malformed.id}.json`);
  await writeFile(reviewPath, JSON.stringify({ id: malformed.id, fingerprint: draftFingerprint(event) }));
  const deleted = [];
  stubs.del = async name => { deleted.push(name); };
  const errors = t.mock.method(console, "error", () => {});
  assert.equal(await done(dir, store), 1);
  assert.deepEqual(deleted, [pathnameOf(skipped)]);
  assert.ok(errors.mock.calls.some(call => call.arguments.join(" ").includes(reviewPath)));
});

test("pull deletes expired records only at the version it read, keeps edited ones, and stages copies", async t => {
  const { BlobPreconditionFailedError } = await import("@vercel/blob");
  const dir = await runDir(t);
  const key = (s, idempotencyId, ipHash = s.ipHash) => ({ ...s, idempotencyId, ipHash });
  const original = key(submission(1, "2026-12-12"), "shared-key");
  const copyEdited = key(submission(2, "2026-12-12"), "shared-key", "998877665544");
  const copyUnchanged = key(submission(3, "2026-12-12"), "shared-key", "aabbccddeeff");
  const expiredEdited = key(submission(4, "2026-12-10"), "expired-edited");
  const expiredUnchanged = key(submission(5, "2026-12-10"), "expired-unchanged");
  const blobs = versionedStore([original, copyEdited, copyUnchanged, expiredEdited, expiredUnchanged]);
  const pathOf = s => `submissions/${s.ipHash}/${s.idempotencyId}.json`;
  // The visitor corrects these two right after pull reads them (a new version, a new etag).
  const read = stubs.get;
  stubs.get = async (pathname, options) => {
    const result = await read(pathname, options);
    for (const s of [copyEdited, expiredEdited]) {
      if (pathname === pathOf(s)) blobs.set(pathname, { item: { ...s, date: today, title: "Corrected" }, etag: "v2" });
    }
    return result;
  };
  const deleted = [];
  stubs.del = async (pathname, { ifMatch, token }) => {
    assert.equal(token, store);
    assert.equal(typeof pathname, "string", "one delete per record, each with its own etag");
    if (ifMatch !== undefined && blobs.get(pathname)?.etag !== ifMatch) throw new BlobPreconditionFailedError("etag mismatch");
    blobs.delete(pathname);
    deleted.push(pathname);
  };
  t.mock.method(globalThis, "fetch", async () => new Response("BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR\r\n"));
  const errors = t.mock.method(console, "error", () => {});
  await pull(dir, 15, store, today);
  assert.deepEqual(deleted, [pathOf(expiredUnchanged)]);
  for (const s of [copyEdited, expiredEdited]) assert.equal(blobs.get(pathOf(s)).item.title, "Corrected");
  assert.ok(errors.mock.calls.some(call => call.arguments.join(" ").includes(pathOf(expiredEdited))));
  const { candidates } = await json(dir, "candidates.json");
  assert.deepEqual(candidates.map(c => c.id), [townCandidate.id, original.id, copyEdited.id, copyUnchanged.id]);
});

test("a cross-IP copy edited during pull is staged, then replaced by its edit on the next pull", async t => {
  const { BlobPreconditionFailedError } = await import("@vercel/blob");
  const dir = await runDir(t);
  const original = { ...submission(1, "2026-12-12"), idempotencyId: "shared-key" };
  const copy = { ...submission(2, "2026-12-12"), idempotencyId: "shared-key", ipHash: "998877665544" };
  const blobs = versionedStore([original, copy]);
  const copyPath = "submissions/998877665544/shared-key.json";
  const revision = { ...copy, id: "sub-20261211-0000000e", revises: [copy.id], title: "Edited concert", updatedAt: "2026-12-11T10:00:00Z" };
  // The visitor edits the copy from its own IP right after the first pull reads it.
  const read = stubs.get;
  stubs.get = async (pathname, options) => {
    const result = await read(pathname, options);
    if (pathname === copyPath && blobs.get(copyPath).etag === "v1") blobs.set(copyPath, { item: revision, etag: "v2" });
    return result;
  };
  const deleted = [];
  stubs.del = async (pathname, { ifMatch }) => {
    if (ifMatch !== undefined && blobs.get(pathname)?.etag !== ifMatch) throw new BlobPreconditionFailedError("etag mismatch");
    blobs.delete(pathname);
    deleted.push(pathname);
  };
  t.mock.method(globalThis, "fetch", async () => new Response("BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR\r\n"));
  t.mock.method(console, "error", () => {});
  await pull(dir, 15, store, today);
  assert.deepEqual(deleted, []);
  assert.deepEqual((await json(dir, "candidates.json")).candidates.map(c => c.id), [townCandidate.id, original.id, copy.id]);
  // The second pull has no further writes; it replaces the copy's superseded version with the edit.
  stubs.get = read;
  await pull(dir, 15, store, today);
  assert.deepEqual(deleted, []);
  assert.equal(blobs.get(copyPath).item.title, "Edited concert");
  const { candidates } = await json(dir, "candidates.json");
  assert.deepEqual(candidates.map(c => c.id), [townCandidate.id, original.id, revision.id]);
  assert.equal(candidates[2].etag, "v2");
  assert.equal(candidates[2].submission.title, "Edited concert");
});

test("pull replaces both staged copies when each is edited, and deletes neither", async t => {
  const { BlobPreconditionFailedError } = await import("@vercel/blob");
  const dir = await runDir(t);
  const original = { ...submission(1, "2026-12-12"), idempotencyId: "shared-key", title: "Concert A" };
  const copy = { ...submission(2, "2026-12-12"), idempotencyId: "shared-key", ipHash: "998877665544", title: "Concert B" };
  const blobs = versionedStore([original, copy]);
  const originalPath = "submissions/001122334455/shared-key.json";
  const copyPath = "submissions/998877665544/shared-key.json";
  const deleted = [];
  stubs.del = async (pathname, { ifMatch }) => {
    if (ifMatch !== undefined && blobs.get(pathname)?.etag !== ifMatch) throw new BlobPreconditionFailedError("etag mismatch");
    blobs.delete(pathname);
    deleted.push(pathname);
  };
  t.mock.method(globalThis, "fetch", async () => new Response("BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR\r\n"));
  t.mock.method(console, "error", () => {});
  await pull(dir, 15, store, today);
  assert.deepEqual((await json(dir, "candidates.json")).candidates.map(c => c.id), [townCandidate.id, original.id, copy.id]);
  // Before the next pull, the staged record at IP 1 is edited to B and the copy at IP 2 to A.
  const editedOriginal = { ...original, id: "sub-20261211-0000000e", revises: [original.id], title: "Concert B" };
  const editedCopy = { ...copy, id: "sub-20261211-0000000f", revises: [copy.id], title: "Concert A" };
  blobs.set(originalPath, { item: editedOriginal, etag: "v2" });
  blobs.set(copyPath, { item: editedCopy, etag: "v2" });
  await pull(dir, 15, store, today);
  assert.deepEqual(deleted, []);
  assert.equal(blobs.get(copyPath).item.title, "Concert A");
  assert.deepEqual((await json(dir, "candidates.json")).candidates.map(c => c.id), [townCandidate.id, editedOriginal.id, editedCopy.id]);
});

test("pull rejects after an ordinary delete error on an expired record, having tried the later deletes", async t => {
  const dir = await runDir(t);
  const [broken, fine] = [1, 2].map(n => ({ ...submission(n, "2026-12-10"), idempotencyId: `expired-${n}` }));
  const blobs = versionedStore([broken, fine]);
  const brokenPath = "submissions/001122334455/expired-1.json";
  const finePath = "submissions/001122334455/expired-2.json";
  const tried = [];
  stubs.del = async (pathname, { ifMatch }) => {
    tried.push(pathname);
    if (pathname === brokenPath) throw new Error("store unavailable");
    assert.equal(blobs.get(pathname).etag, ifMatch);
    blobs.delete(pathname);
  };
  t.mock.method(globalThis, "fetch", async () => new Response("BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR\r\n"));
  await assert.rejects(pull(dir, 15, store, today), new RegExp(`${brokenPath}: store unavailable`));
  assert.deepEqual(tried, [brokenPath, finePath]);
  assert.ok(!blobs.has(finePath));
  assert.ok(blobs.has(brokenPath));
});

test("done refuses a published.json entry without a calendar event id, naming the file, and deletes nothing", async t => {
  const dir = await runDir(t);
  const s = submission(1);
  await writeFile(path.join(dir, "candidates.json"), JSON.stringify({ report: { today }, candidates: [await pulled(s)] }));
  stubs.del = async () => assert.fail("nothing may be deleted on malformed publication state");
  for (const entry of [{}, { eventId: "" }, { eventId: 7 }, null, "e1", { eventId: "e1", event: { summary: "S" } }]) {
    await writeFile(path.join(dir, "published.json"), JSON.stringify({ [s.id]: entry }));
    await assert.rejects(done(dir, store), err => err.message.includes(path.join(dir, "published.json")) && err.message.includes(s.id),
      JSON.stringify(entry));
  }
  await writeFile(path.join(dir, "published.json"), "[]");
  await assert.rejects(done(dir, store), new RegExp("published\\.json"));
});

test("done deletes a finished submission whose record a matching resend re-stamped after pull", async t => {
  const { BlobPreconditionFailedError } = await import("@vercel/blob");
  const dir = await runDir(t);
  const [restamped, edited] = [1, 2].map(n => ({ ...submission(n), idempotencyId: `stamp-key-${n}` }));
  const blobs = versionedStore([restamped, edited]);
  const deleted = [];
  stubs.del = async (pathname, { ifMatch }) => {
    if (ifMatch !== undefined && blobs.get(pathname)?.etag !== ifMatch) throw new BlobPreconditionFailedError("etag mismatch");
    blobs.delete(pathname);
    deleted.push(pathname);
  };
  t.mock.method(globalThis, "fetch", async () => new Response("BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR\r\n"));
  await pull(dir, 15, store, today);
  // After pull: the first visitor sends the same form again (same id, later updatedAt); the second edits it.
  const restampedPath = "submissions/001122334455/stamp-key-1.json";
  const editedPath = "submissions/001122334455/stamp-key-2.json";
  blobs.set(restampedPath, { item: { ...restamped, updatedAt: "2026-12-11T12:00:00Z" }, etag: "v2" });
  blobs.set(editedPath, { item: { ...edited, id: "sub-20261211-0000000e", revises: [edited.id], title: "Edited" }, etag: "v2" });
  for (const s of [restamped, edited])
    await writeFile(path.join(dir, "drafts", `${s.id}.json`), JSON.stringify({ id: s.id, decision: "skip", reason: "test" }));
  t.mock.method(console, "error", () => {});
  assert.equal(await done(dir, store), 1);
  assert.deepEqual(deleted, [restampedPath]);
  assert.equal(blobs.get(editedPath).item.title, "Edited");
});

test("done keeps a record whose fields changed under the same id with a new ETag", async t => {
  const { BlobPreconditionFailedError } = await import("@vercel/blob");
  const dir = await runDir(t);
  const s = { ...submission(1), idempotencyId: "same-id-key" };
  const blobs = versionedStore([s]);
  const deleted = [];
  stubs.del = async (pathname, { ifMatch }) => {
    if (ifMatch !== undefined && blobs.get(pathname)?.etag !== ifMatch) throw new BlobPreconditionFailedError("etag mismatch");
    blobs.delete(pathname);
    deleted.push(pathname);
  };
  t.mock.method(globalThis, "fetch", async () => emptyFeed());
  await pull(dir, 15, store, today);
  // The stored record now has the pulled id but other event fields: not a re-stamp of what was read.
  blobs.set(keyPath(s), { item: { ...s, title: "Changed concert", updatedAt: "2026-12-11T12:00:00Z" }, etag: "v2" });
  await writeFile(path.join(dir, "drafts", `${s.id}.json`), JSON.stringify({ id: s.id, decision: "skip", reason: "test" }));
  const errors = t.mock.method(console, "error", () => {});
  assert.equal(await done(dir, store), 0);
  assert.deepEqual(deleted, []);
  assert.equal(blobs.get(keyPath(s)).item.title, "Changed concert");
  assert.ok(errors.mock.calls.some(call => /changed since pull/.test(call.arguments.join(" "))));
});

test("pull gives a revision the earlier version already on the calendar on another day", async t => {
  const dir = await runDir(t);
  const earlierId = "sub-20261211-00000001";
  const revision = { ...submission(2, "2026-12-13"), id: "sub-20261211-0000000e", revises: [earlierId], idempotencyId: "moved-key" };
  versionedStore([revision]);
  stubs.del = async () => assert.fail("nothing to delete");
  t.mock.method(globalThis, "fetch", async () => new Response([
    "BEGIN:VCALENDAR", "VERSION:2.0", "BEGIN:VEVENT", "UID:earlier", "DTSTART;VALUE=DATE:20261212",
    "DTEND;VALUE=DATE:20261213", "SUMMARY:Concert | Concert | Concierto", "LOCATION:Auditori Municipal\\, La Garriga",
    `DESCRIPTION:[en]\\nA concert.\\n[meta]\\nsource: submission:${earlierId}`,
    "END:VEVENT", "END:VCALENDAR", "",
  ].join("\r\n")));
  await pull(dir, 15, store, today);
  const staged = (await json(dir, "candidates.json")).candidates.find(c => c.id === revision.id);
  assert.deepEqual(staged.sameDayOnCalendar, []);
  assert.deepEqual(staged.revisedOnCalendar, [{
    day: "2026-12-12", title: "Concert | Concert | Concierto", location: "Auditori Municipal, La Garriga", source: `submission:${earlierId}`,
  }]);
});

// Round 6: deletion is authorized only by a record's own state, never by another record's.
const GATE = fileURLToPath(new URL("./gate.mjs", import.meta.url));
const emptyFeed = () => new Response("BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR\r\n");
const keyPath = s => `submissions/${s.ipHash}/${s.idempotencyId}.json`;
const submissionEvent = (s, summary = "Concert | Concert | Concierto") => ({
  summary, location: "Auditori Municipal, La Garriga",
  description: ["[en]", "A concert.", "[ca]", "Un concert.", "[es]", "Un concierto.", "[links]", "[meta]",
    `source: submission:${s.id}`, ...s.idempotencyId ? [`form: ${formKeyOf(s.idempotencyId)}`] : [], `added: ${today}`].join("\n"),
  startTime: `${s.date}T00:00:00`, endTime: `${s.date}T01:00:00`, allDay: false,
});
async function approveIn(dir, s, draft = submissionEvent(s)) {
  await mkdir(path.join(dir, "reviews"), { recursive: true });
  await writeFile(path.join(dir, "drafts", `${s.id}.json`), JSON.stringify({ id: s.id, decision: "add", event: draft }));
  await writeFile(path.join(dir, "reviews", `${s.id}.json`), JSON.stringify({ id: s.id, verdict: "APPROVE", fingerprint: draftFingerprint(draft) }));
}
const gate = (verb, dir, ...args) => {
  const result = spawnSync(process.execPath, [GATE, verb, dir, ...args], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  return result;
};
const publishIds = dir => JSON.parse(gate("publish-list", dir).stdout).map(o => o.id);
// publish-list issues nothing (exit 1) while an issued create is unresolved.
const refusedList = dir => {
  const result = spawnSync(process.execPath, [GATE, "publish-list", dir], { encoding: "utf8" });
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.equal(result.stdout, "");
  return result;
};
const exists = p => readFile(p).then(() => true, () => false);

test("pull never deletes a cross-IP copy because of another record, even one edited mid-pull", async t => {
  const dir = await runDir(t);
  const a = { ...submission(1), idempotencyId: "shared-key" };
  // B is an acknowledged edit (it revises an earlier id) whose fields match A as first read.
  const b = { ...submission(3), idempotencyId: "shared-key", ipHash: "998877665544", revises: [submission(2).id] };
  const blobs = versionedStore([a, b]);
  const read = stubs.get;
  // A changes after pull reads it, before any delete: B is now the only live copy of its content.
  stubs.get = async (pathname, options) => {
    const result = await read(pathname, options);
    if (pathname === keyPath(b))
      blobs.set(keyPath(a), { item: { ...a, id: "sub-20261211-0000000e", title: "New title", revises: [a.id] }, etag: "v2" });
    return result;
  };
  stubs.del = async pathname => assert.fail(`${pathname} must not be deleted`);
  t.mock.method(globalThis, "fetch", async () => emptyFeed());
  const report = await pull(dir, 0, store, today);
  assert.equal(blobs.get(keyPath(b)).item.title, "Concert");
  assert.equal(report.duplicates, undefined);
  // With room in the run, B is staged as a submission of its own.
  await pull(dir, 15, store, today);
  const ids = (await json(dir, "candidates.json")).candidates.map(c => c.id);
  assert.ok(ids.includes(b.id), ids.join(", "));
});

test("pull stages a cross-IP copy with equal fields instead of deleting it", async t => {
  const dir = await runDir(t);
  const original = { ...submission(1, "2026-12-12"), idempotencyId: "shared-key" };
  const blobs = versionedStore([original]);
  stubs.del = async pathname => assert.fail(`${pathname} must not be deleted`);
  t.mock.method(globalThis, "fetch", async () => emptyFeed());
  await pull(dir, 15, store, today);
  const copy = { ...submission(2, "2026-12-12"), idempotencyId: "shared-key", ipHash: "998877665544" };
  blobs.set(keyPath(copy), { item: copy, etag: "v1" });
  await pull(dir, 15, store, today);
  assert.deepEqual((await json(dir, "candidates.json")).candidates.map(c => c.id), [townCandidate.id, original.id, copy.id]);
});

test("a later pull replaces a staged candidate the visitor edited, so only the newest version can be published", async t => {
  const dir = await runDir(t);
  const a = { ...submission(1), idempotencyId: "edit-key" };
  const blobs = versionedStore([a]);
  stubs.del = async pathname => assert.fail(`${pathname} must not be deleted`);
  t.mock.method(globalThis, "fetch", async () => emptyFeed());
  await pull(dir, 15, store, today);
  await approveIn(dir, a);
  // The visitor moves the date: same pathname, new id, revises the staged one.
  const b = { ...a, id: "sub-20261211-0000000e", date: "2026-12-13", revises: [a.id] };
  blobs.set(keyPath(a), { item: b, etag: "v2" });
  await pull(dir, 15, store, today);
  const { candidates } = await json(dir, "candidates.json");
  assert.deepEqual(candidates.map(c => c.id), [townCandidate.id, b.id]);
  assert.equal(candidates[1].etag, "v2");
  for (const file of [`candidates/${a.id}.json`, `drafts/${a.id}.json`, `reviews/${a.id}.json`])
    assert.equal(await exists(path.join(dir, file)), false, `${file} of the superseded version was left`);
  // Even if a late drafter writes the old version's files again, only the newest is offered.
  await approveIn(dir, a);
  await approveIn(dir, b);
  assert.deepEqual(publishIds(dir), [b.id]);
});

test("a failed Calendar read leaves a staged submission intact until a successful pull replaces it", async t => {
  const dir = await runDir(t);
  const original = { ...submission(1), idempotencyId: "edit-key" };
  const blobs = versionedStore([original]);
  let calendarUnavailable = false;
  t.mock.method(globalThis, "fetch", async () => calendarUnavailable ? new Response(null, { status: 503 }) : emptyFeed());
  await pull(dir, 15, store, today);
  await approveIn(dir, original);

  const edited = { ...original, id: "sub-20261211-0000000e", date: "2026-12-13", revises: [original.id] };
  blobs.set(keyPath(original), { item: edited, etag: "v2" });
  const oldFiles = ["candidates", "drafts", "reviews"].map(folder => path.join(dir, folder, `${original.id}.json`));
  calendarUnavailable = true;
  await assert.rejects(pull(dir, 15, store, today), /answered 503/);
  assert.deepEqual((await json(dir, "candidates.json")).candidates.map(c => c.id), [townCandidate.id, original.id]);
  for (const file of oldFiles) assert.equal(await exists(file), true, file);

  calendarUnavailable = false;
  await pull(dir, 15, store, today);
  const { candidates } = await json(dir, "candidates.json");
  assert.deepEqual(candidates.map(c => c.id), [townCandidate.id, edited.id]);
  assert.deepEqual(await json(dir, `candidates/${edited.id}.json`), candidates[1]);
  for (const file of oldFiles) assert.equal(await exists(file), false, file);
});

test("record accepts the receipt of a listed version a later pull superseded, and its revision is then not offered", async t => {
  const dir = await runDir(t);
  const a = { ...submission(1), idempotencyId: "edit-key" };
  const blobs = versionedStore([a]);
  stubs.del = async pathname => assert.fail(`${pathname} must not be deleted`);
  t.mock.method(globalThis, "fetch", async () => emptyFeed());
  await pull(dir, 15, store, today);
  await approveIn(dir, a);
  const [sent] = JSON.parse(gate("publish-list", dir).stdout);
  assert.equal(sent.id, a.id);
  // The visitor moves the date while A's Calendar create is in flight, and a re-pull replaces A with B.
  const b = { ...a, id: "sub-20261211-0000000e", date: "2026-12-13", revises: [a.id] };
  blobs.set(keyPath(a), { item: b, etag: "v2" });
  t.mock.method(console, "error", () => {});
  await pull(dir, 15, store, today);
  assert.deepEqual((await json(dir, "candidates.json")).candidates.map(c => c.id), [townCandidate.id, b.id]);
  await approveIn(dir, b);
  // A's create succeeded: its receipt is recorded against the version publish-list issued.
  gate("record", dir, a.id, "calendar-a", sent.fingerprint);
  const recorded = (await json(dir, "published.json"))[a.id];
  assert.equal(recorded.fingerprint, sent.fingerprint);
  assert.equal(recorded.event.startTime, `${today}T00:00:00`);
  const result = gate("publish-list", dir);
  assert.deepEqual(JSON.parse(result.stdout), []);
  assert.match(result.stderr, new RegExp(`${b.id}.*${a.id}.*published`));
  // A fingerprint publish-list never issued for A is still refused.
  const refused = spawnSync(process.execPath, [GATE, "record", dir, a.id, "calendar-x", "0".repeat(64)], { encoding: "utf8" });
  assert.notEqual(refused.status, 0);
});

test("publish-list refuses an approved draft that another candidate revises, and one whose earlier version was published", async t => {
  const dir = await runDir(t);
  const a = { ...submission(1), idempotencyId: "edit-key" };
  const b = { ...a, id: "sub-20261211-0000000e", date: "2026-12-13", revises: [a.id] };
  const c = { ...submission(3), idempotencyId: "other-key", title: "Exhibition" };
  const d = { ...c, id: "sub-20261211-0000000f", date: "2026-12-14", revises: [c.id] };
  await writeFile(path.join(dir, "candidates.json"), JSON.stringify({
    report: { today }, candidates: await Promise.all([a, b, c, d].map(pulled)),
  }));
  await approveIn(dir, a);
  await approveIn(dir, b);
  await approveIn(dir, c, submissionEvent(c, "Exhibition | Exposició | Exposición"));
  await approveIn(dir, d, submissionEvent(d, "Exhibition | Exposició | Exposición"));
  await writeFile(path.join(dir, "published.json"), JSON.stringify({ [c.id]: { eventId: "e1" } }));
  const result = gate("publish-list", dir);
  assert.deepEqual(JSON.parse(result.stdout).map(o => o.id), [b.id]);
  assert.match(result.stderr, new RegExp(`${a.id}.*revised by ${b.id}`));
  assert.match(result.stderr, new RegExp(`${d.id}.*${c.id}.*published`));
});

test("a publication is recorded for the draft that was sent, so cleanup keeps a submission whose approved draft changed since", async t => {
  const dir = await runDir(t);
  const a = { ...submission(1), idempotencyId: "shared-key" };
  const b = { ...submission(2), idempotencyId: "shared-key", ipHash: "998877665544" };
  await writeFile(path.join(dir, "candidates.json"), JSON.stringify({
    report: { today }, candidates: await Promise.all([a, b].map(async s => ({ ...await candidateOf(s, new Map()), etag: "v1" }))),
  }));
  const film = submissionEvent(a, "Film | Cinema | Cine");
  await approveIn(dir, a, film);
  await approveIn(dir, b);
  const first = JSON.parse(gate("publish-list", dir).stdout);
  const sent = first.find(o => o.id === a.id);
  assert.equal(sent.args.summary, "Film | Cinema | Cine");
  assert.equal(sent.fingerprint, draftFingerprint(film));
  // B, a duplicate of A, is held. A's draft changes to Concert; a newer list issues nothing while A's
  // create is unresolved; a pass records A with what was sent (Film).
  assert.ok(!first.some(o => o.id === b.id));
  await approveIn(dir, a);
  refusedList(dir);
  assert.ok(JSON.parse(await readFile(path.join(dir, "held.json"), "utf8"))[b.id]);
  gate("record", dir, a.id, "published-film", sent.fingerprint);
  const recorded = (await json(dir, "published.json"))[a.id];
  assert.equal(recorded.fingerprint, draftFingerprint(film));
  assert.equal(recorded.event.summary, "Film | Cinema | Cine");
  const deleted = [];
  stubs.del = async name => { deleted.push(name); };
  const errors = t.mock.method(console, "error", () => {});
  assert.equal(await done(dir, store), 0);
  assert.deepEqual(deleted, []);
  const logged = errors.mock.calls.map(call => call.arguments.join(" "));
  assert.ok(logged.some(line => line.includes(a.id) && /not recorded for its current approved draft/.test(line)), logged.join("\n"));
  assert.ok(logged.some(line => line.includes(b.id) && /approved but not published/.test(line)), logged.join("\n"));
});

test("done keeps a same-run duplicate deferred by the drafter or the reviewer, whether or not the preferred copy was published", async t => {
  const dir = await runDir(t);
  const [preferred, drafterHeld, reviewerHeld] = [1, 2, 3].map(n => ({ ...submission(n), idempotencyId: "shared-key", ipHash: `99887766554${n}` }));
  await writeFile(path.join(dir, "candidates.json"), JSON.stringify({
    report: { today }, candidates: await Promise.all([preferred, drafterHeld, reviewerHeld].map(pulled)),
  }));
  await approveIn(dir, preferred);
  await writeFile(path.join(dir, "drafts", `${drafterHeld.id}.json`), JSON.stringify({
    id: drafterHeld.id, decision: "hold", duplicateOf: preferred.id, reason: "same concert",
  }));
  const copy = submissionEvent(reviewerHeld);
  await writeFile(path.join(dir, "drafts", `${reviewerHeld.id}.json`), JSON.stringify({ id: reviewerHeld.id, decision: "add", event: copy }));
  await writeFile(path.join(dir, "reviews", `${reviewerHeld.id}.json`), JSON.stringify({
    id: reviewerHeld.id, verdict: "HOLD", duplicateOf: preferred.id, fingerprint: draftFingerprint(copy), issues: ["same concert"],
  }));
  const deleted = [];
  stubs.del = async name => { deleted.push(name); };
  const errors = t.mock.method(console, "error", () => {});
  // The preferred copy's create failed: nothing is recorded, and neither later copy may go.
  assert.equal(await done(dir, store), 0);
  assert.deepEqual(deleted, []);
  for (const s of [drafterHeld, reviewerHeld])
    assert.ok(errors.mock.calls.some(call => call.arguments.join(" ").includes(s.id) &&
      /duplicate of/.test(call.arguments.join(" ")) && call.arguments.join(" ").includes(preferred.id)), s.id);
  // Once the preferred copy is recorded, only it goes; the later copies wait for the next run, which
  // finds the preferred event on the calendar and skips them on their own state.
  gate("record", dir, preferred.id, "e1", JSON.parse(gate("publish-list", dir).stdout)[0].fingerprint);
  assert.equal(await done(dir, store), 1);
  assert.deepEqual(deleted, [keyPath(preferred)]);
});

test("done deletes a published submission only when the publication was recorded for its current approved draft", async t => {
  const dir = await runDir(t);
  const [matching, changed, legacy, withdrawn, held] = [1, 2, 3, 4, 5].map(n => submission(n));
  await writeFile(path.join(dir, "candidates.json"), JSON.stringify({
    report: { today }, candidates: await Promise.all([matching, changed, legacy, withdrawn, held].map(pulled)),
  }));
  for (const s of [matching, changed, legacy, withdrawn, held]) await approveIn(dir, s);
  const fingerprint = s => draftFingerprint(submissionEvent(s));
  const event = { summary: "Concert | Concert | Concierto", startTime: `${today}T00:00:00` };
  await writeFile(path.join(dir, "published.json"), JSON.stringify({
    [matching.id]: { eventId: "e1", event, fingerprint: fingerprint(matching) },
    [changed.id]: { eventId: "e2", event, fingerprint: fingerprint(matching) },
    [legacy.id]: { eventId: "e3", event },
    [withdrawn.id]: { eventId: "e4", event, fingerprint: fingerprint(withdrawn) },
    [held.id]: { eventId: "e5", event, fingerprint: fingerprint(held) },
  }));
  // The drafts are unchanged and the receipts match them, but the approval is gone: the review was
  // removed, or replaced by a HOLD of the same draft. A matching receipt alone authorizes nothing.
  await rm(path.join(dir, "reviews", `${withdrawn.id}.json`));
  await writeFile(path.join(dir, "reviews", `${held.id}.json`), JSON.stringify({
    id: held.id, verdict: "HOLD", duplicateOf: matching.id, fingerprint: fingerprint(held), issues: ["same concert"],
  }));
  const deleted = [];
  stubs.del = async name => { deleted.push(name); };
  const errors = t.mock.method(console, "error", () => {});
  assert.equal(await done(dir, store), 1);
  assert.deepEqual(deleted, [pathnameOf(matching)]);
  const logged = errors.mock.calls.map(call => call.arguments.join(" "));
  for (const s of [withdrawn, held])
    assert.ok(logged.some(line => line.includes(s.id) && /not recorded for its current approved draft/.test(line)), logged.join("\n"));
});

test("done keeps a record the visitor edited back to the pulled fields under a new id", async t => {
  const { BlobPreconditionFailedError } = await import("@vercel/blob");
  const dir = await runDir(t);
  const s = { ...submission(1), idempotencyId: "back-key" };
  const blobs = versionedStore([s]);
  const deleted = [];
  stubs.del = async (pathname, { ifMatch }) => {
    if (ifMatch !== undefined && blobs.get(pathname)?.etag !== ifMatch) throw new BlobPreconditionFailedError("etag mismatch");
    blobs.delete(pathname);
    deleted.push(pathname);
  };
  t.mock.method(globalThis, "fetch", async () => emptyFeed());
  await pull(dir, 15, store, today);
  // Edited A -> B -> A after pull: the fields equal the pulled ones, but the id is new.
  blobs.set(keyPath(s), { item: { ...s, id: "sub-20261211-0000000e", revises: [s.id, "sub-20261211-0000000d"] }, etag: "v3" });
  await writeFile(path.join(dir, "drafts", `${s.id}.json`), JSON.stringify({ id: s.id, decision: "skip", reason: "test" }));
  const errors = t.mock.method(console, "error", () => {});
  assert.equal(await done(dir, store), 0);
  assert.deepEqual(deleted, []);
  assert.equal(blobs.get(keyPath(s)).item.id, "sub-20261211-0000000e");
  assert.ok(errors.mock.calls.some(call => /changed since pull/.test(call.arguments.join(" "))));
});

// Moves every issued create's issue time back by hours: record-failed accepts a failure only SETTLE_HOURS
// after the create was issued (a create in flight may still land).
async function age(dir, hours) {
  const p = path.join(dir, "issued.json");
  const ledger = JSON.parse(await readFile(p, "utf8"));
  for (const e of Object.values(ledger)) e.issuedAt = new Date(Date.parse(e.issuedAt) - hours * 3600e3).toISOString();
  await writeFile(p, JSON.stringify(ledger));
}

// Round 9.
test("a revision stays pending while its earlier version's Calendar create is unresolved, until it is recorded as failed", async t => {
  const dir = await runDir(t);
  const a = { ...submission(1), idempotencyId: "edit-key" };
  const blobs = versionedStore([a]);
  stubs.del = async pathname => assert.fail(`${pathname} must not be deleted`);
  t.mock.method(globalThis, "fetch", async () => emptyFeed());
  await pull(dir, 15, store, today);
  await approveIn(dir, a);
  const [sent] = JSON.parse(gate("publish-list", dir).stdout);
  assert.equal(sent.id, a.id);
  // While A's create is in flight, the visitor moves the date and a re-pull replaces A with B.
  const b = { ...a, id: "sub-20261211-0000000e", date: "2026-12-13", revises: [a.id] };
  blobs.set(keyPath(a), { item: b, etag: "v2" });
  t.mock.method(console, "error", () => {});
  await pull(dir, 15, store, today);
  await approveIn(dir, b);
  assert.match(refusedList(dir).stderr, new RegExp(`unresolved[\\s\\S]*${a.id}`));
  // A failure can be recorded only for a version publish-list listed, and not for one recorded as published.
  const refused = spawnSync(process.execPath, [GATE, "record-failed", dir, a.id, "0".repeat(64)], { encoding: "utf8" });
  assert.notEqual(refused.status, 0);
  await age(dir, 13);
  gate("record-failed", dir, a.id, sent.fingerprint);
  const [sentB] = JSON.parse(gate("publish-list", dir).stdout);
  assert.equal(sentB.id, b.id);
  // A late receipt for A still lands (the create did happen after all). B's create failed, and B is
  // then refused because its earlier version is published.
  gate("record", dir, a.id, "calendar-a", sent.fingerprint);
  refusedList(dir);
  await age(dir, 13);
  gate("record-failed", dir, b.id, sentB.fingerprint);
  const after = gate("publish-list", dir);
  assert.deepEqual(JSON.parse(after.stdout), []);
  assert.match(after.stderr, new RegExp(`${b.id}.*${a.id}.*published`));
  const again = spawnSync(process.execPath, [GATE, "record-failed", dir, a.id, sent.fingerprint], { encoding: "utf8" });
  assert.notEqual(again.status, 0, "a recorded publication cannot be marked failed");
});

test("an edit of a copy held as a duplicate, sent from another IP, finds the published copy through its form key", async t => {
  const dir = await runDir(t);
  const a = { ...submission(1), idempotencyId: "shared-key" };
  const heldCopy = { ...submission(2), idempotencyId: "shared-key", ipHash: "998877665544" };
  // B was held as a duplicate of A, which was published; B's visitor then moves the date.
  const moved = { ...heldCopy, id: "sub-20261211-0000000e", date: "2026-12-13", revises: [heldCopy.id] };
  versionedStore([moved]);
  stubs.del = async pathname => assert.fail(`${pathname} must not be deleted`);
  const published = submissionEvent(a);
  t.mock.method(globalThis, "fetch", async () => new Response([
    "BEGIN:VCALENDAR", "VERSION:2.0", "BEGIN:VEVENT", "UID:a", "DTSTART:20261210T230000Z", "DTEND:20261211T000000Z",
    `SUMMARY:${published.summary}`, "LOCATION:Auditori Municipal\\, La Garriga",
    `DESCRIPTION:${published.description.replaceAll("\n", "\\n")}`, "END:VEVENT", "END:VCALENDAR", "",
  ].join("\r\n")));
  await pull(dir, 15, store, today);
  const staged = (await json(dir, "candidates.json")).candidates.find(c => c.id === moved.id);
  assert.equal(staged.formKey, formKeyOf("shared-key"));
  assert.deepEqual(staged.revisedOnCalendar.map(e => [e.source, e.day]), [[`submission:${a.id}`, today]]);
  await approveIn(dir, moved);
  const result = gate("publish-list", dir);
  assert.deepEqual(JSON.parse(result.stdout), []);
});

test("done's retry after a re-stamp deletes only at the version it re-read, so an edit in between stays", async t => {
  const { BlobPreconditionFailedError } = await import("@vercel/blob");
  const dir = await runDir(t);
  const s = { ...submission(1), idempotencyId: "stamp-key" };
  const blobs = versionedStore([s]);
  const deleted = [];
  stubs.del = async (pathname, { ifMatch }) => {
    if (ifMatch !== undefined && blobs.get(pathname)?.etag !== ifMatch) throw new BlobPreconditionFailedError("etag mismatch");
    blobs.delete(pathname);
    deleted.push(pathname);
  };
  t.mock.method(globalThis, "fetch", async () => emptyFeed());
  await pull(dir, 15, store, today);
  // A matching resend re-stamps the record after pull.
  blobs.set(keyPath(s), { item: { ...s, updatedAt: "2026-12-11T12:00:00Z" }, etag: "v2" });
  // The visitor edits it right after done re-reads the re-stamped version, before the retried delete.
  const read = stubs.get;
  stubs.get = async (pathname, options) => {
    const result = await read(pathname, options);
    blobs.set(pathname, { item: { ...s, id: "sub-20261211-0000000e", revises: [s.id], title: "Edited" }, etag: "v3" });
    return result;
  };
  await writeFile(path.join(dir, "drafts", `${s.id}.json`), JSON.stringify({ id: s.id, decision: "skip", reason: "test" }));
  const errors = t.mock.method(console, "error", () => {});
  assert.equal(await done(dir, store), 0);
  assert.deepEqual(deleted, []);
  assert.equal(blobs.get(keyPath(s)).item.title, "Edited");
  assert.ok(errors.mock.calls.some(call => /changed since pull/.test(call.arguments.join(" "))));
});

// Round 10.
test("an edited copy of the same form from another IP is not issued while the first copy's create is unresolved or recorded", async t => {
  const dir = await runDir(t);
  const a = { ...submission(1), idempotencyId: "shared-key" };
  const b = { ...submission(2), idempotencyId: "shared-key", ipHash: "998877665544" };
  const write = list => writeFile(path.join(dir, "candidates.json"), JSON.stringify({ report: { today }, candidates: list }));
  await write(await Promise.all([a, b].map(pulled)));
  await approveIn(dir, a);
  await approveIn(dir, b);
  const [sent] = JSON.parse(gate("publish-list", dir).stdout);
  assert.equal(sent.id, a.id);
  // B's visitor moves the date while A's create is outstanding; a re-pull replaces B with its edit, which
  // revises only B and is no longer on A's day.
  const moved = { ...b, id: "sub-20261211-0000000e", date: "2026-12-13", revises: [b.id] };
  await write(await Promise.all([a, moved].map(pulled)));
  await approveIn(dir, moved);
  assert.match(refusedList(dir).stderr, new RegExp(`unresolved[\\s\\S]*${a.id}`));
  // A's receipt is recorded; the Calendar feed the pull read is still the earlier snapshot (no A on it).
  gate("record", dir, a.id, "calendar-a", sent.fingerprint);
  assert.equal((await json(dir, "published.json"))[a.id].formKey, formKeyOf("shared-key"));
  const recorded = gate("publish-list", dir);
  assert.deepEqual(JSON.parse(recorded.stdout), []);
  assert.match(recorded.stderr, new RegExp(`${moved.id}.*same form.*${a.id}`));
});

test("done keeps a submission whose skip draft has no reason, naming the file, and deletes nothing for it", async t => {
  const dir = await runDir(t);
  const items = [1, 2, 3, 4].map(n => submission(n));
  await writeFile(path.join(dir, "candidates.json"), JSON.stringify({ report: { today }, candidates: await Promise.all(items.map(pulled)) }));
  for (const [s, extra] of [[items[0], {}], [items[1], { reason: "" }], [items[2], { reason: 7 }], [items[3], { reason: "not public" }]])
    await writeFile(path.join(dir, "drafts", `${s.id}.json`), JSON.stringify({ id: s.id, decision: "skip", ...extra }));
  const deleted = [];
  stubs.del = async (name, options) => { deleted.push([name, options.ifMatch]); };
  const errors = t.mock.method(console, "error", () => {});
  assert.equal(await done(dir, store), 1);
  assert.deepEqual(deleted, [[pathnameOf(items[3]), `etag-${items[3].id}`]]);
  const logged = errors.mock.calls.map(call => call.arguments.join(" "));
  for (const s of items.slice(0, 3))
    assert.ok(logged.some(line => line.includes(path.join(dir, "drafts", `${s.id}.json`)) && /skip without a reason/.test(line)), logged.join("\n"));
});

// Round 17: receipts on the shared ledger (creates an earlier run recorded) count as published for
// revisions and copies of the same form, wherever they moved the date, and survive a calendar snapshot
// that shows the event while a later snapshot in the same run does not.
const receiptOf = (s, draft, run = "earlier-run") => {
  const fingerprint = draftFingerprint(draft);
  const at = new Date(Date.now() - 3600e3).toISOString();
  return { [`${run}|${s.id}|${fingerprint}`]: { run, id: s.id, fingerprint, summary: draft.summary, startTime: draft.startTime,
    source: `submission:${s.id}`, issuedAt: at, ...s.idempotencyId ? { formKey: formKeyOf(s.idempotencyId) } : {},
    eventId: `calendar-${s.id.slice(-1)}`, createdAt: at } };
};

test("a fresh run holds a moved revision, and a moved copy from another IP, of a submission an earlier run recorded", async t => {
  const a = { ...submission(1), idempotencyId: "shared-key" };
  // Trial 1: the visitor moved A's date (same pathname, a new id revising A).
  const revision = { ...a, id: "sub-20261211-0000000e", date: "2026-12-13", revises: [a.id] };
  // Trial 2: a copy of A's form from another IP, moved to another day; it revises only its own earlier id.
  const copy = { ...submission(2), idempotencyId: "shared-key", ipHash: "998877665544" };
  const movedCopy = { ...copy, id: "sub-20261211-0000000f", date: "2026-12-14", revises: [copy.id] };
  // Trial 3: a revision of a record without a form key: only its revises list ties it to A's receipt.
  const legacy = submission(3);
  const legacyRevision = { ...legacy, id: "sub-20261211-0000000d", date: "2026-12-15", revises: [legacy.id] };
  for (const [label, earlier, later] of [["revision", a, revision], ["moved copy", a, movedCopy], ["revision without a form key", legacy, legacyRevision]]) {
    const dir = await runDir(t);
    // The earlier run published it and saved its receipt; this run's issued-load brought it.
    await writeFile(path.join(dir, "issued.json"), JSON.stringify(receiptOf(earlier, submissionEvent(earlier))));
    // Staged without any calendar evidence (the feed has not caught up): only the gate can hold it.
    await writeFile(path.join(dir, "candidates.json"), JSON.stringify({ report: { today }, candidates: [await pulled(later)] }));
    await approveIn(dir, later);
    const result = gate("publish-list", dir);
    assert.deepEqual(JSON.parse(result.stdout), [], label);
    assert.match(result.stderr, new RegExp(`${later.id}: .*earlier-run/${earlier.id}.*earlier run`), label);
  }
});

test("pull gives a revision, and a copy of the same form, the earlier run's receipt as calendar evidence", async t => {
  const a = { ...submission(1), idempotencyId: "shared-key" };
  const revision = { ...a, id: "sub-20261211-0000000e", date: "2026-12-13", revises: [a.id] };
  const movedCopy = { ...submission(2), idempotencyId: "shared-key", ipHash: "998877665544", id: "sub-20261211-0000000f",
    date: "2026-12-14", revises: ["sub-20261211-00000002"] };
  for (const later of [revision, movedCopy]) {
    const dir = await runDir(t);
    await writeFile(path.join(dir, "issued.json"), JSON.stringify(receiptOf(a, submissionEvent(a))));
    versionedStore([later]);
    stubs.del = async pathname => assert.fail(`${pathname} must not be deleted`);
    t.mock.method(globalThis, "fetch", async () => emptyFeed());
    await pull(dir, 15, store, today);
    const staged = (await json(dir, "candidates.json")).candidates.find(c => c.id === later.id);
    assert.deepEqual(staged.revisedOnCalendar.map(e => [e.source, e.day]), [[`submission:${a.id}`, today]], later.id);
  }
});

test("a receipt survives a collect whose calendar snapshot shows the event when the pull's snapshot does not", async t => {
  const { addDays: plusDays, todayMadrid: madridToday } = await import("./lib.mjs");
  // collect.mjs works on the real date; so does this run.
  const day = madridToday();
  const a = { ...submission(1, plusDays(day, 2)), idempotencyId: "snapshot-key" };
  const sent = { ...submissionEvent(a), description: submissionEvent(a).description.replace(`added: ${today}`, `added: ${day}`) };
  const dir = await runDir(t);
  await rm(path.join(dir, "candidates.json"));
  await writeFile(path.join(dir, "issued.json"), JSON.stringify(receiptOf(a, sent)));
  // Collect's calendar read shows A (the earlier run's create, 00:00 Madrid); no town-hall source answers.
  const feedFile = path.join(dir, "..", "feed.ics");
  await writeFile(feedFile, ["BEGIN:VCALENDAR", "VERSION:2.0", "BEGIN:VEVENT", "UID:a",
    `DTSTART;TZID=Europe/Madrid:${a.date.replaceAll("-", "")}T000000`, `DTEND;TZID=Europe/Madrid:${a.date.replaceAll("-", "")}T010000`,
    `SUMMARY:${sent.summary}`, `DESCRIPTION:${sent.description.replaceAll("\n", "\\n")}`, "END:VEVENT", "END:VCALENDAR", ""].join("\r\n"));
  const preload = path.join(dir, "..", "fetch-stub.mjs");
  await writeFile(preload, `import { readFileSync } from "node:fs";
globalThis.fetch = async url => String(url).includes("calendar.google.com")
  ? new Response(readFileSync(${JSON.stringify(feedFile)}, "utf8")) : new Response("no", { status: 404 });\n`);
  const collect = spawnSync(process.execPath, ["--import", pathToFileURL(preload).href, fileURLToPath(new URL("./collect.mjs", import.meta.url)),
    "--max", "30", "--out", dir], { encoding: "utf8" });
  assert.equal(collect.status, 0, collect.stderr);
  // The pull's own calendar read lags: A is not on it. Its Blob is still pending (an earlier cleanup failed).
  versionedStore([a]);
  stubs.del = async pathname => assert.fail(`${pathname} must not be deleted`);
  t.mock.method(globalThis, "fetch", async () => emptyFeed());
  await pull(dir, 15, store, day);
  assert.ok((await json(dir, "candidates.json")).candidates.some(c => c.id === a.id));
  await mkdir(path.join(dir, "reviews"), { recursive: true });
  await writeFile(path.join(dir, "drafts", `${a.id}.json`), JSON.stringify({ id: a.id, decision: "add", event: sent }));
  await writeFile(path.join(dir, "reviews", `${a.id}.json`), JSON.stringify({ id: a.id, verdict: "APPROVE", fingerprint: draftFingerprint(sent) }));
  const result = spawnSync(process.execPath, [GATE, "publish-list", dir], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), [], "A is listed a second time");
  assert.ok(Object.values(await json(dir, "issued.json")).some(e => e.id === a.id && e.createdAt), "the receipt is still on the run's ledger");
});

// Round 18: a receipt recorded at 23:59 Madrid survives a collect at 00:01, when its event's day has
// just passed, so the pull's lagging calendar read still finds the published version of a moved edit.
test("a moved edit of a create recorded just before Madrid midnight is not listed again by a run just after it", async t => {
  const a = { ...submission(1), idempotencyId: "midnight-key" };
  const sent = submissionEvent(a);
  // The visitor moved the date after the earlier run published A (a new id revising A).
  const revision = { ...a, id: "sub-20261211-0000000e", date: "2026-12-13", revises: [a.id] };
  const dir = await runDir(t);
  await rm(path.join(dir, "candidates.json"));
  // Recorded at 23:59 Madrid on 2026-12-11 (22:59 UTC); this run starts at 00:01 Madrid on 2026-12-12.
  const recorded = "2026-12-11T22:59:00.000Z";
  const receipt = receiptOf(a, sent);
  for (const e of Object.values(receipt)) e.issuedAt = e.createdAt = recorded;
  await writeFile(path.join(dir, "issued.json"), JSON.stringify(receipt));
  // Collect's calendar read shows A (on 2026-12-11); no town-hall source answers.
  const feedFile = path.join(dir, "..", "feed.ics");
  await writeFile(feedFile, ["BEGIN:VCALENDAR", "VERSION:2.0", "BEGIN:VEVENT", "UID:a",
    "DTSTART;TZID=Europe/Madrid:20261211T000000", "DTEND;TZID=Europe/Madrid:20261211T010000",
    `SUMMARY:${sent.summary}`, `DESCRIPTION:${sent.description.replaceAll("\n", "\\n")}`, "END:VEVENT", "END:VCALENDAR", ""].join("\r\n"));
  const preload = path.join(dir, "..", "fetch-stub.mjs");
  await writeFile(preload, `import { readFileSync } from "node:fs";
const RealDate = Date;
const fixed = RealDate.parse("2026-12-11T23:01:00Z");
globalThis.Date = class extends RealDate {
  constructor(...a) { super(...(a.length ? a : [fixed])); }
  static now() { return fixed; }
};
globalThis.fetch = async url => String(url).includes("calendar.google.com")
  ? new Response(readFileSync(${JSON.stringify(feedFile)}, "utf8")) : new Response("no", { status: 404 });\n`);
  const collect = spawnSync(process.execPath, ["--import", pathToFileURL(preload).href, fileURLToPath(new URL("./collect.mjs", import.meta.url)),
    "--max", "30", "--out", dir], { encoding: "utf8" });
  assert.equal(collect.status, 0, collect.stderr);
  assert.equal(JSON.parse(await readFile(path.join(dir, "candidates.json"), "utf8")).report.today, "2026-12-12");
  assert.ok(Object.values(await json(dir, "issued.json")).some(e => e.id === a.id && e.createdAt), "collect dropped the two-minute-old receipt");
  // The pull's own calendar read lags: A is not on it.
  versionedStore([revision]);
  stubs.del = async pathname => assert.fail(`${pathname} must not be deleted`);
  t.mock.method(globalThis, "fetch", async () => emptyFeed());
  await pull(dir, 15, store, "2026-12-12");
  assert.ok((await json(dir, "candidates.json")).candidates.some(c => c.id === revision.id));
  // Drafted on this run's day (checkDraft wants added: to be the run's day).
  await approveIn(dir, revision, { ...submissionEvent(revision), description: submissionEvent(revision).description.replace(`added: ${today}`, "added: 2026-12-12") });
  const result = gate("publish-list", dir);
  assert.deepEqual(JSON.parse(result.stdout), [], "the moved edit is listed for a second create");
  assert.match(result.stderr, new RegExp(`${revision.id}: not publishable, its earlier version earlier-run/${a.id}`));
});

// Round 19. The API and cleanup together, over one shared Blob store, as in production.
function sharedBlobStore(BlobPreconditionFailedError) {
  const blobs = new Map();
  let version = 0;
  stubs.list = async ({ prefix = "" } = {}) => ({
    blobs: [...blobs].filter(([pathname]) => pathname.startsWith(prefix))
      .map(([pathname, { uploadedAt }]) => ({ pathname, uploadedAt })),
    hasMore: false,
  });
  stubs.get = async pathname => {
    const blob = blobs.get(pathname);
    return blob ? { statusCode: 200, stream: new Response(blob.data).body, blob: { etag: blob.etag } } : null;
  };
  stubs.put = async (pathname, data, { allowOverwrite, ifMatch }) => {
    const current = blobs.get(pathname);
    if (current && !allowOverwrite) throw new Error("blob already exists");
    if (ifMatch !== undefined && current?.etag !== ifMatch) throw new BlobPreconditionFailedError("etag mismatch");
    blobs.set(pathname, { data, etag: `v${++version}`, uploadedAt: new Date() });
  };
  stubs.del = async (pathname, { ifMatch } = {}) => {
    if (ifMatch !== undefined && blobs.get(pathname)?.etag !== ifMatch) throw new BlobPreconditionFailedError("etag mismatch");
    blobs.delete(pathname);
  };
  return { records: () => [...blobs.values()].map(b => JSON.parse(b.data)) };
}

// Sends one form to api/submit.js. With park, the request waits inside BotID until released.
async function apiHarness(t) {
  const { BlobPreconditionFailedError } = await import("@vercel/blob");
  const { default: api } = await import("../api/submit.js");
  const { addDays, todayMadrid } = await import("./lib.mjs");
  const saved = { token: process.env.BLOB_READ_WRITE_TOKEN, salt: process.env.SUBMIT_SALT };
  Object.assign(process.env, { BLOB_READ_WRITE_TOKEN: store, SUBMIT_SALT: "test-salt" });
  t.after(() => {
    for (const [name, value] of [["BLOB_READ_WRITE_TOKEN", saved.token], ["SUBMIT_SALT", saved.salt]])
      if (value === undefined) delete process.env[name]; else process.env[name] = value;
  });
  const shared = sharedBlobStore(BlobPreconditionFailedError);
  const parks = [];
  stubs.checkBotId = async ({ advancedOptions: { headers } }) => {
    if (headers["x-test-park"]) await new Promise(resolve => parks.push(resolve));
    return { isBot: false };
  };
  const date = addDays(todayMadrid(), 1);
  const sent = Date.now();
  const send = (title, park = false) => api.fetch(new Request("https://example.test/api/submit", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.8", ...park ? { "x-test-park": "1" } : {} },
    body: JSON.stringify({ title, date, town: "La Garriga", venue: "Auditori Municipal",
      description: "A public event for all residents.", idempotencyId: "review-id-0001", t: sent - 4000 }),
  }));
  const parked = async () => { while (!parks.length) await new Promise(resolve => setTimeout(resolve, 2)); return parks.shift(); };
  return { shared, send, parked, today: todayMadrid() };
}

const pause = () => new Promise(resolve => setTimeout(resolve, 10));

test("cleanup keeps a record re-stamped moments ago, so an older parked edit cannot come back as a new pending submission", async t => {
  const { shared, send, parked, today: day } = await apiHarness(t);
  const dir = await runDir(t);
  t.mock.method(globalThis, "fetch", async () => emptyFeed());
  t.mock.method(console, "error", () => {});
  assert.equal((await send("Original title")).status, 200);
  await pull(dir, 15, store, day);
  const [original] = shared.records();
  await pause();
  // An edit B arrives and stalls in BotID; then the visitor sends the original A again, later.
  const older = send("Superseded title", true);
  const releaseOlder = await parked();
  await pause();
  assert.equal((await send("Original title")).status, 200);
  // The run decided against A: cleanup runs while B is still in flight.
  await writeFile(path.join(dir, "drafts", `${original.id}.json`), JSON.stringify({ id: original.id, decision: "skip", reason: "test" }));
  assert.equal(await done(dir, store), 0, "a record whose last receipt is this recent stays until no earlier request can finish");
  releaseOlder();
  assert.equal((await older).status, 200);
  const records = shared.records();
  assert.equal(records.length, 1);
  assert.equal(records[0].title, "Original title", "the older parked edit must not replace or recreate the later resend");
  assert.equal(records[0].id, original.id);
});

// Round 20. The pulled snapshot is past the hold, so done tries its delete; the re-read finds a fresh re-stamp.
test("cleanup of an aged record keeps a fresh re-stamp it re-reads, so an older parked edit cannot come back", async t => {
  const { BlobPreconditionFailedError } = await import("@vercel/blob");
  const { RECEIPT_HOLD_MS } = await import("./lib.mjs");
  const realNow = Date.now();
  // The original form was received 11 minutes ago and pulled then (new Date() and Date.now() both).
  t.mock.timers.enable({ apis: ["Date"], now: realNow - RECEIPT_HOLD_MS - 60_000 });
  const { shared, send, parked, today: day } = await apiHarness(t);
  const dir = await runDir(t);
  t.mock.method(globalThis, "fetch", async () => emptyFeed());
  const errors = t.mock.method(console, "error", () => {});
  assert.equal((await send("Original title")).status, 200);
  await pull(dir, 15, store, day);
  const [original] = shared.records();
  const pulledEtag = (await json(dir, "candidates.json")).candidates.find(c => c.id === original.id).etag;
  // Now: an edit B arrives and stalls in BotID; then the visitor sends the original A again, later.
  t.mock.timers.setTime(realNow);
  const older = send("Superseded title", true);
  const releaseOlder = await parked();
  t.mock.timers.setTime(realNow + 50);
  assert.equal((await send("Original title")).status, 200);
  const deletes = [];
  const del = stubs.del;
  stubs.del = async (pathname, options) => {
    const call = { pathname, ifMatch: options?.ifMatch };
    deletes.push(call);
    try {
      return await del(pathname, options);
    } catch (err) {
      call.failed = err instanceof BlobPreconditionFailedError;
      throw err;
    }
  };
  t.mock.timers.setTime(realNow + 100);
  await writeFile(path.join(dir, "drafts", `${original.id}.json`), JSON.stringify({ id: original.id, decision: "skip", reason: "test" }));
  assert.equal(await done(dir, store), 0, "the re-stamped record's last receipt is recent, so it stays");
  assert.deepEqual(deletes, [{ pathname: keyPath(original), ifMatch: pulledEtag, failed: true }],
    "done tried the delete at the pulled version only, and did not delete the re-read re-stamp");
  assert.ok(errors.mock.calls.some(call => /sent again less than/.test(call.arguments.join(" "))));
  releaseOlder();
  assert.equal((await older).status, 200);
  const records = shared.records();
  assert.equal(records.length, 1);
  assert.equal(records[0].title, "Original title", "the older parked edit must not replace or recreate the later resend");
  assert.equal(records[0].id, original.id);
});

test("once the hold has passed, cleanup deletes the record, and an earlier request still in flight is refused, creating nothing", async t => {
  const { RECEIPT_HOLD_MS, SUBMIT_DEADLINE_MS } = await import("./lib.mjs");
  assert.ok(RECEIPT_HOLD_MS > SUBMIT_DEADLINE_MS * 10, "the hold must leave a wide margin past the request deadline");
  const { shared, send, parked, today: day } = await apiHarness(t);
  const dir = await runDir(t);
  t.mock.method(globalThis, "fetch", async () => emptyFeed());
  t.mock.method(console, "error", () => {});
  assert.equal((await send("Original title")).status, 200);
  await pull(dir, 15, store, day);
  const [original] = shared.records();
  await pause();
  const older = send("Superseded title", true);
  const releaseOlder = await parked();
  await pause();
  assert.equal((await send("Original title")).status, 200);
  await writeFile(path.join(dir, "drafts", `${original.id}.json`), JSON.stringify({ id: original.id, decision: "skip", reason: "test" }));
  // Time passes beyond the hold: no request received before the re-stamp can still write.
  const realNow = Date.now;
  t.mock.method(Date, "now", () => realNow() + RECEIPT_HOLD_MS + 1000);
  assert.equal(await done(dir, store), 1);
  assert.deepEqual(shared.records(), []);
  releaseOlder();
  assert.equal((await older).status, 503, "a request past its deadline writes nothing");
  assert.deepEqual(shared.records(), [], "the older edit must not become a new pending submission");
});

test("pull keeps an expired record whose last receipt is within the hold, and deletes it once the hold has passed", async t => {
  const { BlobPreconditionFailedError } = await import("@vercel/blob");
  const { RECEIPT_HOLD_MS } = await import("./lib.mjs");
  const dir = await runDir(t);
  const fresh = { ...submission(1, "2026-12-10"), idempotencyId: "expired-fresh", updatedAt: new Date().toISOString() };
  const blobs = versionedStore([fresh]);
  const deleted = [];
  stubs.del = async (pathname, { ifMatch }) => {
    if (ifMatch !== undefined && blobs.get(pathname)?.etag !== ifMatch) throw new BlobPreconditionFailedError("etag mismatch");
    blobs.delete(pathname);
    deleted.push(pathname);
  };
  t.mock.method(globalThis, "fetch", async () => emptyFeed());
  const errors = t.mock.method(console, "error", () => {});
  await pull(dir, 15, store, today);
  assert.deepEqual(deleted, []);
  assert.ok(errors.mock.calls.some(call => /received less than/.test(call.arguments.join(" "))));
  const realNow = Date.now;
  t.mock.method(Date, "now", () => realNow() + RECEIPT_HOLD_MS + 1000);
  await pull(dir, 15, store, today);
  assert.deepEqual(deleted, [keyPath(fresh)]);
});

test("pull retries interrupted local cleanup after the replacement manifest is committed", async t => {
  const dir = await runDir(t);
  const a = {...submission(1),idempotencyId:"edit-key"};
  const blobs = versionedStore([a]);
  t.mock.method(globalThis,"fetch",async () => emptyFeed());
  await pull(dir,15,store,today);
  await approveIn(dir,a);
  const b = {...a,id:"sub-20261211-0000000e",revises:[a.id]};
  blobs.set(keyPath(a),{item:b,etag:"v2"});
  const blocked = path.join(dir,"drafts",a.id+".json");
  const stale = path.join(dir,"reviews",a.id+".json");
  await rm(blocked);
  await mkdir(blocked);
  await assert.rejects(pull(dir,15,store,today), /directory/i);
  assert.ok((await json(dir,"candidates.json")).candidates.some(c => c.id === b.id));
  assert.equal(await exists(stale),true);
  await rm(blocked,{recursive:true});
  await pull(dir,15,store,today);
  assert.equal(await exists(stale),false);
  assert.equal(await exists(path.join(dir,"candidates",b.id+".json")),true);
  assert.equal(blobs.get(keyPath(a)).item.id,b.id);
});
