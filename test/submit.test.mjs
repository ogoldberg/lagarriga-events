import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { stubs } from "./submission-dependencies.mjs";
import { addDays, todayMadrid, sha256 } from "../ingest/lib.mjs";

const { default: submit } = await import("../api/submit.js");
const { BlobPreconditionFailedError } = await import("@vercel/blob");
const token = process.env.BLOB_READ_WRITE_TOKEN;
const salt = process.env.SUBMIT_SALT;
const day = todayMadrid();
const ip = "203.0.113.4";
const ipHash = sha256("test-salt" + ip).slice(0, 12);
const body = {
  title: "  Concert d’estiu\u0000 ",
  date: day,
  timeStart: "18:00",
  timeEnd: "19:00",
  town: "La Garriga",
  venue: "Auditori Municipal",
  description: "Concert obert a tothom. Entrada gratuïta.",
  link: "https://example.org/concert",
  website: "",
  lang: "ca",
  idempotencyId: "6d5f17e6-d058-452d-86d4-a5089efab5ae",
};
let calls;
beforeEach(() => {
  process.env.BLOB_READ_WRITE_TOKEN = "test-token";
  process.env.SUBMIT_SALT = "test-salt";
  calls = [];
  stubs.checkBotId = async () => { calls.push("bot"); return { isBot: false }; };
  stubs.list = async options => { calls.push(["list", options]); return { blobs: [], hasMore: false }; };
  stubs.put = async (...args) => { calls.push(["put", ...args]); };
});
afterEach(() => {
  if (token === undefined) delete process.env.BLOB_READ_WRITE_TOKEN;
  else process.env.BLOB_READ_WRITE_TOKEN = token;
  if (salt === undefined) delete process.env.SUBMIT_SALT;
  else process.env.SUBMIT_SALT = salt;
});

async function request(fields = {}, overrides = {}) {
  const { headers, method = "POST", body: payload = JSON.stringify({ ...body, t: Date.now() - 4000, ...fields }) } = overrides;
  const req = new Request("https://example.org/api/submit", {
    method,
    headers: { "content-type": "application/json", "x-forwarded-for": ip + ", 203.0.113.5", ...headers },
    body: method === "POST" ? payload : undefined,
    duplex: "half",
  });
  const res = await submit.fetch(req);
  assert.equal(res.headers.get("Cache-Control"), "no-store");
  if (res.status === 405) assert.equal(res.headers.get("Allow"), "POST");
  return { status: res.status, body: await res.json() };
}

test("stores only the cleaned submission fields in private Blob", async () => {
  assert.deepEqual(await request({ email: "discard@example.org" }), { status: 200, body: { ok: true } });
  const put = calls.find(call => call[0] === "put");
  const [, pathname, data, options] = put;
  const stored = JSON.parse(data);
  assert.match(stored.id, new RegExp("^sub-" + day.replaceAll("-", "") + "-[0-9a-f]{8}$"));
  assert.ok(Math.abs(Date.now() - Date.parse(stored.receivedAt)) < 5000);
  assert.deepEqual(stored, {
    id: stored.id, receivedAt: stored.receivedAt, ipHash, lang: "ca", idempotencyId: body.idempotencyId,
    title: "Concert d’estiu", date: day, timeStart: "18:00", timeEnd: "19:00",
    town: "La Garriga", venue: body.venue, description: body.description, link: body.link,
  });
  assert.equal(pathname, `submissions/${ipHash}/${body.idempotencyId}.json`);
  assert.equal(options.access, "private");
  assert.equal(options.contentType, "application/json");
  assert.equal(options.addRandomSuffix, false);
  // A first create never overwrites: a record another request stored meanwhile is compared, not replaced.
  assert.equal(options.allowOverwrite, false);
  assert.equal(options.ifMatch, undefined);
  assert.ok(!data.includes(ip));
});

test("rejects malformed or oversized requests before calling BotID", async () => {
  for (const [options, want] of [
    [{ method: "GET" }, 405],
    [{ headers: { "content-type": "text/plain" } }, 415],
    [{ headers: { "content-length": "8193" } }, 413],
    [{ body: JSON.stringify({ big: "é".repeat(4096) }) }, 413],
    [{ body: "{invalid" }, 400],
    [{ body: "[]" }, 400],
    [{ body: new ReadableStream({ start(c) { c.enqueue(new Uint8Array(8193)); c.close(); } }) }, 413],
  ]) assert.equal((await request({}, options)).status, want);
  assert.deepEqual(calls, []);
});

test("BotID precedes the honeypot, which precedes timing and storage", async () => {
  stubs.checkBotId = async () => ({ isBot: true });
  assert.equal((await request({ website: "spam" })).status, 403);
  stubs.checkBotId = async () => { calls.push("bot"); return { isBot: false }; };
  delete process.env.SUBMIT_SALT;
  assert.deepEqual(await request({ website: " ", t: null }), { status: 200, body: { ok: true } });
  assert.deepEqual(calls, ["bot"]);
});

test("timing must be a recent epoch time at least three seconds ago", async () => {
  for (const t of [undefined, null, "", [Date.now() - 4000], Date.now(), Date.now() + 4000, Date.now() - 864e5 - 1000]) {
    assert.equal((await request({ t })).status, 400);
  }
  assert.ok(calls.every(call => call === "bot"));
  assert.equal((await request({ t: String(Date.now() - 3000) })).status, 200);
});

test("requires a submission id of 8 to 64 ASCII letters, digits or hyphens", async () => {
  for (const idempotencyId of [undefined, null, 12345678, "short-1", "x".repeat(65), "abcd/efgh", "with spaces", "català-123", "valid-id\n"]) {
    assert.equal((await request({ idempotencyId })).status, 400, JSON.stringify(idempotencyId));
  }
  assert.ok(!calls.some(call => call[0] === "put"));
  for (const idempotencyId of ["abc-DE12", "X".repeat(64)]) {
    assert.equal((await request({ idempotencyId })).status, 200);
  }
});

// A blob store that versions each record with an etag and honors ifMatch, as Vercel Blob does.
// `saved.etags` holds the current etag of each pathname.
function memoryStore() {
  const saved = new Map();
  const etags = saved.etags = new Map();
  let version = 0;
  stubs.list = async ({ prefix }) => ({
    blobs: [...saved.keys()].filter(pathname => pathname.startsWith(prefix)).map(pathname => ({
      pathname, uploadedAt: new Date(),
    })),
  });
  stubs.get = async (pathname, options) => {
    assert.equal(options.access, "private");
    if (!saved.has(pathname)) return null;
    calls.push(["get", pathname]);
    return { statusCode: 200, stream: new Response(JSON.stringify(saved.get(pathname))).body, blob: { etag: etags.get(pathname) } };
  };
  stubs.put = async (pathname, data, options) => {
    calls.push(["put", pathname, options]);
    if (saved.has(pathname) && options.allowOverwrite !== true) throw new Error("Blob pathname already exists");
    if (options.ifMatch !== undefined && etags.get(pathname) !== options.ifMatch)
      throw new BlobPreconditionFailedError("etag mismatch");
    saved.set(pathname, JSON.parse(data));
    etags.set(pathname, `v${++version}`);
  };
  return saved;
}

test("same-IP retries succeed at capacity and concurrent retries keep a single record", async () => {
  const saved = memoryStore();
  const ok = { status: 200, body: { ok: true } };
  assert.deepEqual(await Promise.all([request(), request()]), [ok, ok]);
  assert.equal(saved.size, 1);
  const original = saved.values().next().value;
  for (let i = 0; i < 4; i++) {
    assert.deepEqual(await request({ idempotencyId: `other-id-${i}` }), ok);
  }
  assert.equal((await request({ idempotencyId: "over-the-cap" })).status, 429);
  assert.deepEqual(await request(), ok);
  assert.equal(saved.size, 5);
  // A retry keeps the one record: same id, fields and history (it may only advance updatedAt).
  assert.deepEqual({ ...saved.values().next().value, updatedAt: undefined }, { ...original, updatedAt: undefined });
  assert.deepEqual(await request({}, { headers: { "x-forwarded-for": "203.0.113.29" } }), ok);
  assert.equal(saved.size, 6);
});

test("two first creates racing with different fields: the first stored keeps its id, the later one revises it", async () => {
  const saved = memoryStore();
  const ok = { status: 200, body: { ok: true } };
  const pathname = `submissions/${ipHash}/${body.idempotencyId}.json`;
  const storedPut = stubs.put;
  // Both requests list the queue (no record yet) and reach their first create before either writes.
  const waiting = [];
  let bothParked;
  const parked = new Promise(resolve => { bothParked = resolve; });
  stubs.put = async (name, data, options) => {
    if (!options.allowOverwrite) {
      await new Promise(resolve => { waiting.push({ title: JSON.parse(data).title, resolve }); if (waiting.length === 2) bothParked(); });
    }
    return storedPut(name, data, options);
  };
  const first = request({ title: "First concert" });
  await new Promise(resolve => setTimeout(resolve, 5));
  const second = request({ title: "Second concert" });
  // Both first creates must reach the store without overwrite permission; fail (not hang) otherwise.
  const timeout = new Promise((_, reject) => setTimeout(() => reject(new Error("both first creates did not reach the store as non-overwriting writes")), 2000).unref());
  await Promise.race([parked, timeout]);
  // The earlier request's create lands first; the later request's create finds the record stored.
  waiting.find(w => w.title === "First concert").resolve();
  await new Promise(resolve => setTimeout(resolve, 5));
  const winner = saved.get(pathname);
  assert.equal(winner.title, "First concert");
  waiting.find(w => w.title === "Second concert").resolve();
  assert.deepEqual(await Promise.all([first, second]), [ok, ok]);
  const creates = calls.filter(call => call[0] === "put" && call[2].allowOverwrite !== true);
  assert.equal(creates.length, 2);
  assert.ok(creates.every(call => call[2].allowOverwrite === false), "a first create never allows an overwrite");
  // The later request went through the conflict path: an edit of the winner (new id, revises it), never
  // a fresh record replacing it.
  const stored = saved.get(pathname);
  assert.equal(stored.title, "Second concert");
  assert.notEqual(stored.id, winner.id);
  assert.deepEqual(stored.revises, [winner.id]);
  assert.equal(stored.receivedAt, winner.receivedAt);
  const overwrite = calls.filter(call => call[0] === "put" && call[2].allowOverwrite === true);
  assert.equal(overwrite.length, 1);
  assert.equal(overwrite[0][2].ifMatch, "v1", "the replacement is conditional on the winner's version");
});

test("an identical resend keeps the record and advances its order; an edited resend replaces the record, even at the caps", async () => {
  const saved = memoryStore();
  const ok = { status: 200, body: { ok: true } };
  assert.deepEqual(await request(), ok);
  const pathname = `submissions/${ipHash}/${body.idempotencyId}.json`;
  const original = saved.get(pathname);
  const puts = () => calls.filter(call => call[0] === "put").length;
  assert.equal(puts(), 1);
  await new Promise(resolve => setTimeout(resolve, 5));
  // An identical resend keeps the record and only advances its receipt order.
  assert.deepEqual(await request({ title: "Concert d’estiu" }), ok);
  assert.equal(puts(), 2);
  const restamped = saved.get(pathname);
  assert.deepEqual({ ...restamped, updatedAt: undefined }, { ...original, updatedAt: undefined });
  assert.ok(Date.parse(restamped.updatedAt) > Date.parse(original.receivedAt));
  const restampedEtag = saved.etags.get(pathname);

  // Fill the daily cap for this IP, then fill the pending queue.
  for (let i = 0; i < 4; i++) assert.deepEqual(await request({ idempotencyId: `other-id-${i}` }), ok);
  for (let i = 0; i < 195; i++) saved.set(`submissions/ffffffffffff/pending-${i}.json`, {});
  assert.equal((await request({ idempotencyId: "over-the-cap" })).status, 429);

  const date = addDays(day, 2);
  await new Promise(resolve => setTimeout(resolve, 5));
  assert.deepEqual(await request({ title: "Concert de Nadal", date }), ok);
  assert.equal(saved.size, 200);
  const replaced = saved.get(pathname);
  const overwrite = calls.filter(call => call[0] === "put").at(-1);
  assert.equal(overwrite[1], pathname);
  assert.equal(overwrite[2].allowOverwrite, true);
  assert.equal(overwrite[2].ifMatch, restampedEtag, "the overwrite is conditional on the version it compared against");
  assert.equal(overwrite[2].access, "private");
  // An edit gets a new id, so an edit of a submission that was already published goes through
  // drafting and review again instead of matching the published one's source.
  assert.match(replaced.id, new RegExp("^sub-" + day.replaceAll("-", "") + "-[0-9a-f]{8}$"));
  assert.notEqual(replaced.id, original.id);
  assert.deepEqual(replaced.revises, [original.id]);
  assert.equal(replaced.receivedAt, original.receivedAt);
  assert.equal(replaced.title, "Concert de Nadal");
  assert.equal(replaced.date, date);
  assert.ok(Math.abs(Date.now() - Date.parse(replaced.updatedAt)) < 5000);
  assert.deepEqual({ ...replaced, id: original.id, revises: undefined, title: original.title, date: original.date, updatedAt: undefined },
    { ...original, revises: undefined, updatedAt: undefined });
});

test("a resend compares against the latest stored record, not a stale CDN copy", async () => {
  const saved = memoryStore();
  const cached = new Map();
  stubs.get = async (pathname, options) => {
    assert.equal(options.access, "private");
    if (!saved.has(pathname)) return null;
    // The CDN keeps serving the first version it saw unless the read bypasses it.
    if (!cached.has(pathname)) cached.set(pathname, saved.get(pathname));
    const value = options.useCache === false ? saved.get(pathname) : cached.get(pathname);
    const etag = options.useCache === false ? saved.etags.get(pathname) : "stale";
    return { statusCode: 200, stream: new Response(JSON.stringify(value)).body, blob: { etag } };
  };
  const ok = { status: 200, body: { ok: true } };
  const pathname = `submissions/${ipHash}/${body.idempotencyId}.json`;
  // Each request is received in a later millisecond (one received in the same millisecond is a 409).
  const later = () => new Promise(resolve => setTimeout(resolve, 5));
  assert.deepEqual(await request({ title: "Original concert" }), ok);
  await later();
  assert.deepEqual(await request({ title: "Edited concert" }), ok);
  assert.equal(saved.get(pathname).title, "Edited concert");
  await later();
  assert.deepEqual(await request({ title: "Original concert" }), ok);
  assert.equal(saved.get(pathname).title, "Original concert");
});

test("a delayed earlier request never replaces a newer acknowledged edit", async () => {
  const saved = memoryStore();
  const ok = { status: 200, body: { ok: true } };
  const pathname = `submissions/${ipHash}/${body.idempotencyId}.json`;
  const storedPut = stubs.put;
  let markParked, releaseOriginal;
  const parked = new Promise(resolve => { markParked = resolve; });
  const resume = new Promise(resolve => { releaseOriginal = resolve; });
  // The original create stalls just before its write, while the visitor's edit is stored and acknowledged.
  stubs.put = async (name, data, options) => {
    if (JSON.parse(data).title === "Original concert" && !options.allowOverwrite) {
      markParked();
      await resume;
    }
    return storedPut(name, data, options);
  };
  const original = request({ title: "Original concert" });
  await parked;
  await new Promise(resolve => setTimeout(resolve, 5));
  try {
    assert.deepEqual(await request({ title: "Edited concert" }), ok);
  } finally {
    releaseOriginal();
  }
  assert.deepEqual(await original, ok);
  assert.equal(saved.get(pathname).title, "Edited concert");
  assert.ok(!calls.some(call => call[0] === "put" && call[2].allowOverwrite === true), "the older request wrote nothing");

  // A newer edit whose conditional write loses to a write made after its read reads again and
  // compares with that write: here a later edit, which it must not replace.
  stubs.put = async (name, data, options) => {
    if (options.allowOverwrite && JSON.parse(data).title === "Second edit") {
      stubs.put = storedPut;
      saved.set(name, { ...saved.get(name), title: "Third edit", updatedAt: new Date(Date.now() + 60000).toISOString() });
      saved.etags.set(name, "concurrent");
    }
    return storedPut(name, data, options);
  };
  await new Promise(resolve => setTimeout(resolve, 5));
  assert.deepEqual(await request({ title: "Second edit" }), ok);
  assert.equal(saved.get(pathname).title, "Third edit");
});

test("a request that stalls inside BotID is ordered by when it arrived, not when verification ended", async () => {
  const saved = memoryStore();
  const ok = { status: 200, body: { ok: true } };
  const pathname = `submissions/${ipHash}/${body.idempotencyId}.json`;
  let markParked, releaseOriginal;
  const parked = new Promise(resolve => { markParked = resolve; });
  const resume = new Promise(resolve => { releaseOriginal = resolve; });
  let stall = true;
  // The original request stalls in verification while the visitor's edit is stored and acknowledged.
  stubs.checkBotId = async () => {
    if (stall) {
      stall = false;
      markParked();
      await resume;
    }
    return { isBot: false };
  };
  const original = request({ title: "Original concert" });
  await parked;
  await new Promise(resolve => setTimeout(resolve, 5));
  try {
    assert.deepEqual(await request({ title: "Edited concert" }), ok);
  } finally {
    releaseOriginal();
  }
  assert.deepEqual(await original, ok);
  assert.equal(saved.get(pathname).title, "Edited concert");
  assert.ok(!calls.some(call => call[0] === "put" && call[2].allowOverwrite === true), "the older request wrote nothing");
});

test("a resend matching the stored fields advances the receipt order, so an earlier parked request cannot replace it", async () => {
  const saved = memoryStore();
  const ok = { status: 200, body: { ok: true } };
  const pathname = `submissions/${ipHash}/${body.idempotencyId}.json`;
  assert.deepEqual(await request({ title: "Concert A" }), ok);
  const original = saved.get(pathname);
  await new Promise(resolve => setTimeout(resolve, 5));
  let markParked, releaseEarlier;
  const parked = new Promise(resolve => { markParked = resolve; });
  const resume = new Promise(resolve => { releaseEarlier = resolve; });
  let stall = true;
  // An edit to B arrives and stalls in verification; then the visitor sends A again, later.
  stubs.checkBotId = async () => {
    if (stall) {
      stall = false;
      markParked();
      await resume;
    }
    return { isBot: false };
  };
  const earlier = request({ title: "Concert B" });
  await parked;
  await new Promise(resolve => setTimeout(resolve, 5));
  try {
    assert.deepEqual(await request({ title: "Concert A" }), ok);
  } finally {
    releaseEarlier();
  }
  assert.deepEqual(await earlier, ok);
  const stored = saved.get(pathname);
  assert.equal(stored.title, "Concert A", "the parked earlier request must not replace the later resend");
  // The resend keeps the submission id and history; only the receipt order moved.
  assert.equal(stored.id, original.id);
  assert.equal(stored.revises, undefined);
  assert.equal(stored.receivedAt, original.receivedAt);
  assert.ok(Date.parse(stored.updatedAt) > Date.parse(original.receivedAt));
  const overwrite = calls.filter(call => call[0] === "put" && call[2].allowOverwrite === true);
  assert.equal(overwrite.length, 1, "only the matching resend wrote, to advance the order");
  assert.equal(overwrite[0][2].ifMatch, "v1", "the order is advanced conditionally on the version compared");
});

test("an edit whose write loses the ETag race to an older edit reads again and saves the newest title", async () => {
  const saved = memoryStore();
  const ok = { status: 200, body: { ok: true } };
  const pathname = `submissions/${ipHash}/${body.idempotencyId}.json`;
  assert.deepEqual(await request({ title: "Original concert" }), ok);
  await new Promise(resolve => setTimeout(resolve, 5));
  const storedPut = stubs.put;
  // Between this request's read and its conditional write, an edit received earlier than this
  // request (but after the original) is written. The write fails on the ETag; the retry must
  // compare with the intermediate edit, find it older, and replace it.
  stubs.put = async (name, data, options) => {
    if (options.allowOverwrite && JSON.parse(data).title === "Newest edit") {
      stubs.put = storedPut;
      const stored = saved.get(name);
      saved.set(name, { ...stored, title: "Intermediate edit", updatedAt: new Date(Date.parse(stored.receivedAt) + 1).toISOString() });
      saved.etags.set(name, "intermediate");
    }
    return storedPut(name, data, options);
  };
  assert.deepEqual(await request({ title: "Newest edit" }), ok);
  assert.equal(saved.get(pathname).title, "Newest edit");
  const overwrites = calls.filter(call => call[0] === "put" && call[2].allowOverwrite === true);
  assert.deepEqual(overwrites.map(call => call[2].ifMatch), ["v1", "intermediate"]);
});

test("a newer edit whose initial create loses to an earlier create replaces it with the edited title", async () => {
  const saved = memoryStore();
  const ok = { status: 200, body: { ok: true } };
  const pathname = `submissions/${ipHash}/${body.idempotencyId}.json`;
  const storedPut = stubs.put;
  let markOriginalParked, markEditAtPut, markOriginalWritten;
  const originalParked = new Promise(resolve => { markOriginalParked = resolve; });
  const editAtPut = new Promise(resolve => { markEditAtPut = resolve; });
  const originalWritten = new Promise(resolve => { markOriginalWritten = resolve; });
  // Both requests list the queue before either creates the record. The original (received first)
  // writes first; the edit's create then fails because the record exists.
  stubs.put = async (name, data, options) => {
    const { title } = JSON.parse(data);
    if (!options.allowOverwrite && title === "Original concert") {
      markOriginalParked();
      await editAtPut;
      try {
        return await storedPut(name, data, options);
      } finally {
        markOriginalWritten();
      }
    }
    if (!options.allowOverwrite && title === "Edited concert") {
      markEditAtPut();
      await originalWritten;
    }
    return storedPut(name, data, options);
  };
  const original = request({ title: "Original concert" });
  await originalParked;
  await new Promise(resolve => setTimeout(resolve, 5));
  const edited = request({ title: "Edited concert" });
  assert.deepEqual(await Promise.all([original, edited]), [ok, ok]);
  const stored = saved.get(pathname);
  assert.equal(stored.title, "Edited concert");
  assert.equal(stored.revises.length, 1);
});

test("an edit received in the same millisecond as an acknowledged one cannot replace it, and is told so", async t => {
  const saved = memoryStore();
  const pathname = `submissions/${ipHash}/${body.idempotencyId}.json`;
  // Both requests are received at the same millisecond: their receipt order is ambiguous.
  const RealDate = Date, now = RealDate.now();
  globalThis.Date = class extends RealDate {
    constructor(...a) { super(...(a.length ? a : [now])); }
    static now() { return now; }
  };
  t.after(() => { globalThis.Date = RealDate; });
  const storedPut = stubs.put;
  let markParked, resume;
  const parked = new Promise(resolve => { markParked = resolve; });
  const delay = new Promise(resolve => { resume = resolve; });
  stubs.put = async (name, data, options) => {
    if (!options.allowOverwrite && JSON.parse(data).title === "Earlier concert") {
      markParked();
      await delay;
    }
    return storedPut(name, data, options);
  };
  const earlier = request({ title: "Earlier concert", t: now - 4000 });
  await parked;
  try {
    assert.deepEqual(await request({ title: "Latest concert", t: now - 4000 }), { status: 200, body: { ok: true } });
  } finally {
    resume();
  }
  const refused = await earlier;
  assert.equal(refused.status, 409);
  assert.match(refused.body.error, /same moment/);
  assert.equal(saved.get(pathname).title, "Latest concert");
  // An identical resend at that millisecond is still accepted and changes nothing.
  const before = saved.etags.get(pathname);
  assert.deepEqual(await request({ title: "Latest concert", t: now - 4000 }), { status: 200, body: { ok: true } });
  assert.equal(saved.etags.get(pathname), before);
});

test("checks field lengths, date, canonical town, time order, markup and URLs", async () => {
  for (const invalid of [
    { title: "ab" }, { title: "x".repeat(121) }, { title: "<b>Concert</b>" },
    { date: "2027-02-29" }, { date: addDays(day, -1) }, { date: addDays(day, 366) },
    { timeStart: "24:00" }, { timeEnd: "18:00" }, { timeEnd: "17:59" },
    { town: "Corró d'Avall" }, { town: "la Garriga" }, { venue: "  x  " }, { venue: "x".repeat(161) },
    { description: "x".repeat(19) }, { description: "x".repeat(1501) },
    { description: "<!-- markup --> Concert obert al públic." },
    { description: "See https://one.test, http://two.test, www.three.test and https://four.test" },
    { link: "javascript:alert(1)" }, { link: "https://example.org https://example.net" },
    { link: "https://unclosed[" }, { link: 7 },
  ]) assert.equal((await request(invalid)).status, 400, JSON.stringify(invalid));
  assert.ok(calls.every(call => call === "bot"));
  assert.equal((await request({ date: addDays(day, 365), timeStart: "", timeEnd: "", link: "" })).status, 200);
});

test("rejects known tags and event handlers while accepting angle brackets in prose", async () => {
  for (const description of [
    'Concert obert amb <a href="https://example.org">més informació</a>.',
    "Concert obert amb <script>alert('hello')</script>.",
    "Concert obert al públic. onclick = test",
  ]) assert.equal((await request({ description })).status, 400);
  for (const description of [
    "entrada <a partir de 12 anys> gratuita",
    "A public maths workshop: x<y i z>w.",
  ]) assert.equal((await request({ description })).status, 200);
});

test("queue checks five pending from this IP uploaded today in Madrid and 200 pending overall", async () => {
  const count = n => Array.from({ length: n }, (_, i) => ({ pathname: `submissions/ffffffffffff/pending-${i}.json`, uploadedAt: new Date() }));
  const today = [
    { pathname: `submissions/${day}/${ipHash}-00000000.json` },
    ...Array.from({ length: 4 }, (_, i) => ({
      pathname: `submissions/${ipHash}/pending-${i}.json`, uploadedAt: new Date(),
    })),
  ];
  const yesterday = { pathname: `submissions/${ipHash}/yesterday.json`, uploadedAt: new Date(Date.now() - 864e5) };
  stubs.list = async ({ prefix }) => {
    assert.equal(prefix, "submissions/");
    return { blobs: today, hasMore: false };
  };
  assert.equal((await request()).status, 429);
  stubs.list = async () => ({ blobs: [...today.slice(0, 4), yesterday, ...count(195)], hasMore: false });
  assert.equal((await request()).status, 503);
  assert.ok(!calls.some(call => call[0] === "put"));
  stubs.list = async ({ cursor }) => cursor
    ? { blobs: [...today.slice(0, 4), yesterday, ...count(193)], hasMore: false }
    : { blobs: count(1), hasMore: true, cursor: "next" };
  assert.equal((await request()).status, 200);
});

test("a missing token or salt fails closed", async () => {
  for (const name of ["BLOB_READ_WRITE_TOKEN", "SUBMIT_SALT"]) {
    const value = process.env[name];
    delete process.env[name];
    assert.deepEqual(await request(), { status: 500, body: { error: "submissions are not configured" } });
    process.env[name] = value;
  }
  assert.deepEqual(calls, ["bot", "bot"]);
});

test("server validation messages match the form language", async () => {
  const { status, body } = await request({ title: "x" }, { headers: { "Accept-Language": "es" } });
  assert.equal(status, 400);
  assert.equal(body.error, "Escribe un nombre de 3 a 120 caracteres.");
});

test("the submission form rejects Madrid's missing spring hour for either endpoint", async t => {
  t.mock.timers.enable({apis:["Date"], now:Date.parse("2027-03-20T12:00Z")});
  const date = "2027-03-28";
  assert.equal((await request({date, timeStart:"02:30", timeEnd:"03:30"})).status,400);
  assert.equal((await request({date, timeStart:"01:30", timeEnd:"02:30"})).status,400);
  assert.equal((await request({date, timeStart:"01:30", timeEnd:"03:30"})).status,200);
});

test("a full per-IP pending queue explains the hold and makes room after cleanup", async () => {
  const saved = memoryStore();
  for (let i=0;i<5;i++) assert.equal((await request({idempotencyId:"queued-id-"+i})).status,200);
  const held = await request({idempotencyId:"queued-id-6"});
  assert.equal(held.status,429);
  assert.match(held.body.error,/pending/i);
  saved.delete(saved.keys().next().value);
  assert.equal((await request({idempotencyId:"queued-id-6"})).status,200);
});
