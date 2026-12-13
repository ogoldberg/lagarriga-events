import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readdir, readFile, writeFile, rm } from "node:fs/promises";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import path from "node:path";
import { draftFingerprint } from "./lib.mjs";
import { fakeGit, hookStatus, shq } from "./fake-git.mjs";

const GATE = path.join(path.dirname(fileURLToPath(import.meta.url)), "gate.mjs");
const TODAY = "2026-12-11";
const URL_ = "https://www.ametlla.cat/actualitat/agenda/varietes-show.html";

const cand = (id) => ({
  id, key: `ametlla.cat|2026-12-12|17:00`, town: "L'Ametlla del Vallès", url: URL_, feedTitle: "Varietés",
  date: { dateStart: "2026-12-12", timeStart: "17:00", dateEnd: "2026-12-12", timeEnd: "17:00" },
});
const event = (en = "A variety show.") => ({
  summary: "Variety Show | Espectacle de varietats | Espectáculo de variedades",
  location: "Can Muntanyola, 08480 L'Ametlla del Vallès",
  description: ["[en]", en, "[ca]", "Un espectacle.", "[es]", "Un espectáculo.", "[links]", `web: ${URL_}`, "[meta]", `source: ${URL_}`, `added: ${TODAY}`].join("\n"),
  startTime: "2026-12-12T17:00:00", endTime: "2026-12-12T17:00:00", allDay: false,
});

// A run dir named name in root (by default a new parent of its own). Each run keeps its own copy of
// the issued-create ledger, <run>/issued.json; carry() hands one run's saved ledger to a later run.
async function runDir(cases, root, name = "run") {
  const dir = path.join(root ?? await mkdtemp(path.join(tmpdir(), "gate-test-")), name);
  await mkdir(path.join(dir, "drafts"), { recursive: true });
  await mkdir(path.join(dir, "reviews"));
  // A case's url, date and town, when given, are its candidate's source page, date and town (default URL_ and cand's).
  const candidates = Object.entries(cases).map(([id, c]) => ({ ...cand(id), ...c.url ? { url: c.url } : {}, ...c.date ? { date: c.date } : {},
    ...c.town ? { town: c.town } : {} }));
  await writeFile(path.join(dir, "candidates.json"), JSON.stringify({ report: { today: TODAY }, candidates }));
  for (const [id, { draft, review }] of Object.entries(cases)) {
    if (draft) await writeFile(path.join(dir, "drafts", `${id}.json`), JSON.stringify({ id, decision: "add", event: draft }));
    if (review) await writeFile(path.join(dir, "reviews", `${id}.json`), JSON.stringify({ id, ...review }));
  }
  return dir;
}

// Moves every issued create's issue time back by hours, as if that much time had passed since
// publish-list: record-failed accepts a failure only SETTLE_HOURS after the create was issued.
const ledgerOf = async dir => JSON.parse(await readFile(path.join(dir, "issued.json"), "utf8"));
async function age(dir, hours) {
  const ledger = await ledgerOf(dir);
  for (const e of Object.values(ledger)) e.issuedAt = new Date(Date.parse(e.issuedAt) - hours * 3600e3).toISOString();
  await writeFile(path.join(dir, "issued.json"), JSON.stringify(ledger));
}
// What issued-save by one run and issued-load by a later one do: the later run starts from that ledger.
const carry = async (from, to) => writeFile(path.join(to, "issued.json"), await readFile(path.join(from, "issued.json")));

const publishList = (dir) => JSON.parse(execFileSync("node", [GATE, "publish-list", dir], { encoding: "utf8" }));

test("publish-list emits sorted ids and holds a duplicate of an emitted or recorded event", async () => {
  const first = event();
  const duplicate = { ...first, summary: "Variety Night | ESPECTACLE DE VARIETÁTS! | Noche de variedades" };
  // Another event at the same time, on its own source page (one page at one time is one occurrence).
  const otherUrl = "https://www.ametlla.cat/actualitat/agenda/piano-concert.html";
  const different = { ...first, summary: "Piano Concert | Concert de piano | Concierto de piano",
    description: first.description.replaceAll(URL_, otherUrl) };
  const approved = draft => ({ draft, review: { verdict: "APPROVE", fingerprint: draftFingerprint(draft) } });
  const dir = await runDir({ "z-other": { ...approved(different), url: otherUrl }, "b-copy": approved(duplicate), "a-first": approved(first) });
  try {
    const result = spawnSync("node", [GATE, "publish-list", dir], { encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout).map(o => o.id), ["a-first", "z-other"]);
    assert.match(result.stderr, /b-copy.*a-first/);
    const held = { "b-copy": { duplicates: "a-first", fingerprint: draftFingerprint(duplicate) } };
    assert.deepEqual(JSON.parse(await readFile(path.join(dir, "held.json"), "utf8")), held);
    execFileSync("node", [GATE, "record", dir, "a-first", "created", draftFingerprint(first)], { encoding: "utf8" });
    // z-other is not reissued while its create is unresolved; once it is recorded as failed (after the
    // settle time) it is listed again.
    await age(dir, 13);
    execFileSync("node", [GATE, "record-failed", dir, "z-other", draftFingerprint(different)], { encoding: "utf8" });
    assert.deepEqual(publishList(dir).map(o => o.id), ["z-other"]);
    assert.deepEqual(JSON.parse(await readFile(path.join(dir, "held.json"), "utf8")), held);
    const summary = execFileSync("node", [GATE, "summary", dir], { encoding: "utf8" });
    assert.match(summary, /## Held as duplicates\n\n- 2026-12-12 L'Ametlla del Vallès: Varietés \(\S+\)\n {4}b-copy duplicates a-first/);
    assert.match(summary, /DUPLICATE: 1/);
    assert.deepEqual(JSON.parse(await readFile(path.join(dir, "new-skips.json"), "utf8")), {});
  } finally {
    await rm(path.dirname(dir), { recursive: true, force: true });
  }
});

test("publish-list emits only approved drafts whose approval matches the current draft", async () => {
  const ok = event();
  // The stale and rejected drafts each have their own title and source page, so neither is held back
  // as a duplicate or as the same occurrence as "approved": only the fingerprint comparison stops the
  // stale one and only the verdict stops the rejected one.
  const staleUrl = "https://www.ametlla.cat/actualitat/agenda/puppet-show.html";
  const rejectedUrl = "https://www.ametlla.cat/actualitat/agenda/magic-show.html";
  const onPage = (ev, url) => ({ ...ev, description: ev.description.replaceAll(URL_, url) });
  const puppet = onPage({ ...event("A puppet show."), summary: "Puppet Show | Espectacle de titelles | Espectáculo de títeres" }, staleUrl);
  const edited = { ...puppet, description: puppet.description.replace("A puppet show.", "A puppet show. Edited after approval.") };
  const rejectedDraft = onPage({ ...ok, summary: "Magic Show | Espectacle de màgia | Espectáculo de magia" }, rejectedUrl);
  const badFormatUrl = "https://www.ametlla.cat/actualitat/agenda/juggling-show.html";
  const badFormat = { ...onPage({ ...ok, summary: "Only one part" }, badFormatUrl), startTime: "2026-12-12T19:00:00", endTime: "2026-12-12T19:00:00" };
  const dir = await runDir({
    approved: { draft: ok, review: { verdict: "APPROVE", fingerprint: draftFingerprint(ok) } },
    // Approved before its edit: the approval is for the puppet draft, not the edited one on disk.
    stale: { draft: edited, review: { verdict: "APPROVE", fingerprint: draftFingerprint(puppet) }, url: staleUrl },
    rejected: { draft: rejectedDraft, review: { verdict: "REJECT", fingerprint: draftFingerprint(rejectedDraft), issues: ["wrong"] }, url: rejectedUrl },
    unreviewed: { draft: ok },
    // Its own source page and start time, so neither the occurrence nor the title check holds it back:
    // only the format check (a one-part title) keeps it off the list.
    badFormat: { draft: badFormat, review: { verdict: "APPROVE", fingerprint: draftFingerprint(badFormat) }, url: badFormatUrl,
      date: { dateStart: "2026-12-12", timeStart: "19:00", dateEnd: "2026-12-12", timeEnd: "19:00" } },
  });
  try {
    const check = spawnSync("node", [GATE, "check", dir, "badFormat"], { encoding: "utf8" });
    assert.equal(check.status, 1, check.stdout);
    assert.match(check.stdout, /summary/i);
    const out = publishList(dir);
    assert.deepEqual(out.map((o) => o.id), ["approved"]);
    const summary = execFileSync("node", [GATE, "summary", dir], { encoding: "utf8" });
    assert.match(summary, /HELD 2026-12-12 L'Ametlla del Vallès: Varietés \(https:\/\/www\.ametlla\.cat\/actualitat\/agenda\/juggling-show\.html\)\n {4}format: /);
    assert.equal(out[0].args.description, ok.description);
    assert.equal(out[0].args.endTime, "2026-12-12T17:01:00");
  } finally {
    await rm(path.dirname(dir), { recursive: true, force: true });
  }
});

test("summary records a permanent skip under the candidate's occurrence key", async () => {
  const dir = await runDir({ s1: {} });
  try {
    await writeFile(path.join(dir, "drafts", "s1.json"), JSON.stringify({ id: "s1", decision: "skip", reason: "council meeting", permanent: true }));
    execFileSync("node", [GATE, "summary", dir], { encoding: "utf8" });
    const skips = JSON.parse(execFileSync("cat", [path.join(dir, "new-skips.json")], { encoding: "utf8" }));
    assert.deepEqual(Object.keys(skips), ["ametlla.cat|2026-12-12|17:00"]);
  } finally {
    await rm(path.dirname(dir), { recursive: true, force: true });
  }
});

test("the gate requires an independent review for a linkless submission and lists it separately", async () => {
  const id = "sub-20261211-aabbccdd";
  const draft = event();
  draft.description = draft.description.replace(`web: ${URL_}\n`, "").replace(`source: ${URL_}`, `source: submission:${id}`);
  const candidate = {
    ...cand(id), kind: "submission", url: null,
    submission: { title: "Varietés" },
  };
  const dir = await runDir({ [id]: { draft } });
  try {
    await writeFile(path.join(dir, "candidates.json"), JSON.stringify({
      report: { today: TODAY, submissions: { pending: 1, taken: 1 } }, candidates: [candidate],
    }));
    assert.deepEqual(publishList(dir), []);
    await writeFile(path.join(dir, "reviews", id + ".json"), JSON.stringify({
      id, verdict: "APPROVE", fingerprint: draftFingerprint(draft),
    }));
    assert.deepEqual(publishList(dir).map(entry => entry.id), [id]);
    const summary = execFileSync("node", [GATE, "summary", dir], { encoding: "utf8" });
    assert.match(summary, /## Submissions/);
    assert.match(summary, /Varietés/);
    assert.doesNotMatch(summary, /\(null\)|undefined/);
  } finally {
    await rm(path.dirname(dir), { recursive: true, force: true });
  }
});

test("publish-list reports an unreadable draft or review and still emits the others", async () => {
  const ok = event();
  const other = { ...ok, summary: "Piano Concert | Concert de piano | Concierto de piano" };
  const approved = draft => ({ draft, review: { verdict: "APPROVE", fingerprint: draftFingerprint(draft) } });
  const dir = await runDir({
    "a-good": approved(ok), "b-bad-draft": approved(other), "c-bad-review": approved(other), "d-wrong-id": approved(other),
  });
  try {
    await writeFile(path.join(dir, "drafts", "b-bad-draft.json"), "{not json");
    await writeFile(path.join(dir, "reviews", "c-bad-review.json"), "");
    await writeFile(path.join(dir, "drafts", "d-wrong-id.json"), JSON.stringify({ id: "other", decision: "add", event: other }));
    const result = spawnSync("node", [GATE, "publish-list", dir], { encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout).map(o => o.id), ["a-good"]);
    assert.ok(result.stderr.includes(path.join(dir, "drafts", "b-bad-draft.json")), result.stderr);
    assert.ok(result.stderr.includes(path.join(dir, "reviews", "c-bad-review.json")), result.stderr);
    assert.ok(result.stderr.includes(path.join(dir, "drafts", "d-wrong-id.json")), result.stderr);
    const summary = spawnSync("node", [GATE, "summary", dir], { encoding: "utf8" });
    assert.equal(summary.status, 0, summary.stderr);
    assert.match(summary.stdout, /unreadable: .*b-bad-draft\.json/);

    await writeFile(path.join(dir, "candidates.json"), "{not json");
    const broken = spawnSync("node", [GATE, "publish-list", dir], { encoding: "utf8" });
    assert.equal(broken.status, 2);
    assert.equal(broken.stdout, "");
    assert.match(broken.stderr, /candidates\.json/);
  } finally {
    await rm(path.dirname(dir), { recursive: true, force: true });
  }
});

test("a review without a valid verdict is an error naming the file, not a rejection", async () => {
  const ok = event();
  const approved = draft => ({ draft, review: { verdict: "APPROVE", fingerprint: draftFingerprint(draft) } });
  const other = n => ({ ...ok, summary: `Show ${n} | Espectacle ${n} | Espectáculo ${n}` });
  const dir = await runDir({
    "a-good": approved(ok), "b-no-verdict": approved(other(1)), "c-odd-verdict": approved(other(2)),
    "d-bad-issues": approved(other(3)), "e-wrong-id": approved(other(4)),
  });
  try {
    const review = (id, fields) => writeFile(path.join(dir, "reviews", `${id}.json`), JSON.stringify(fields));
    await review("b-no-verdict", { id: "b-no-verdict", fingerprint: draftFingerprint(other(1)) });
    await review("c-odd-verdict", { id: "c-odd-verdict", verdict: "approve", fingerprint: draftFingerprint(other(2)) });
    await review("d-bad-issues", { id: "d-bad-issues", verdict: "REJECT", fingerprint: draftFingerprint(other(3)), issues: "wrong" });
    await review("e-wrong-id", { id: "other", verdict: "APPROVE", fingerprint: draftFingerprint(other(4)) });
    const result = spawnSync("node", [GATE, "publish-list", dir], { encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout).map(o => o.id), ["a-good"]);
    for (const id of ["b-no-verdict", "c-odd-verdict", "d-bad-issues", "e-wrong-id"])
      assert.ok(result.stderr.includes(path.join(dir, "reviews", `${id}.json`)), result.stderr);
    const summary = spawnSync("node", [GATE, "summary", dir], { encoding: "utf8" });
    assert.equal(summary.status, 0, summary.stderr);
    assert.match(summary.stdout, /unreadable: .*b-no-verdict\.json/);
    assert.doesNotMatch(summary.stdout, /rejected by reviewer/);
  } finally {
    await rm(path.dirname(dir), { recursive: true, force: true });
  }
});

test("a hold applies only to the draft it was recorded for", async () => {
  const first = event();
  const duplicate = { ...first, summary: "Variety Night | ESPECTACLE DE VARIETÁTS! | Noche de variedades" };
  const approved = draft => ({ draft, review: { verdict: "APPROVE", fingerprint: draftFingerprint(draft) } });
  const dir = await runDir({ "a-first": approved(first), "b-copy": approved(duplicate) });
  try {
    assert.deepEqual(publishList(dir).map(o => o.id), ["a-first"]);
    execFileSync("node", [GATE, "record", dir, "a-first", "created", draftFingerprint(first)], { encoding: "utf8" });
    // The held draft is revised into a different event and approved again, after publish-list ran.
    const revised = { ...first, summary: "Piano Concert | Concert de piano | Concierto de piano" };
    await writeFile(path.join(dir, "drafts", "b-copy.json"), JSON.stringify({ id: "b-copy", decision: "add", event: revised }));
    await writeFile(path.join(dir, "reviews", "b-copy.json"), JSON.stringify({ id: "b-copy", verdict: "APPROVE", fingerprint: draftFingerprint(revised) }));
    const summary = execFileSync("node", [GATE, "summary", dir], { encoding: "utf8" });
    assert.doesNotMatch(summary, /Held as duplicates|DUPLICATE/);
    assert.match(summary, /NOT PUBLISHED: 1/);
  } finally {
    await rm(path.dirname(dir), { recursive: true, force: true });
  }
});

test("a draft or review file holding JSON null or an add without an event is an error naming the file", async () => {
  const ok = event();
  const approved = draft => ({ draft, review: { verdict: "APPROVE", fingerprint: draftFingerprint(draft) } });
  const other = n => ({ ...ok, summary: `Show ${n} | Espectacle ${n} | Espectáculo ${n}` });
  const dir = await runDir({ "a-good": approved(ok), "b-null-draft": approved(other(1)), "c-null-review": approved(other(2)), "d-no-event": approved(other(3)) });
  try {
    await writeFile(path.join(dir, "drafts", "b-null-draft.json"), "null");
    await writeFile(path.join(dir, "reviews", "c-null-review.json"), "null");
    await writeFile(path.join(dir, "drafts", "d-no-event.json"), JSON.stringify({ id: "d-no-event", decision: "add" }));
    const result = spawnSync("node", [GATE, "publish-list", dir], { encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout).map(o => o.id), ["a-good"]);
    for (const file of ["drafts/b-null-draft.json", "reviews/c-null-review.json", "drafts/d-no-event.json"])
      assert.ok(result.stderr.includes(path.join(dir, file)), result.stderr);
    const summary = spawnSync("node", [GATE, "summary", dir], { encoding: "utf8" });
    assert.match(summary.stdout, /unreadable: .*b-null-draft\.json/);
    assert.match(summary.stdout, /unreadable: .*c-null-review\.json/);
    assert.match(summary.stdout, /unreadable: .*d-no-event\.json/);
    assert.doesNotMatch(summary.stdout, /no draft|not reviewed/);
  } finally {
    await rm(path.dirname(dir), { recursive: true, force: true });
  }
});

test("publish-list emits two sessions of one event at distinct start times, and holds neither", async () => {
  const morning = { ...event(), startTime: "2026-12-12T10:00:00", endTime: "2026-12-12T11:00:00" };
  const evening = { ...event(), startTime: "2026-12-12T18:00:00", endTime: "2026-12-12T19:00:00" };
  const approved = draft => ({ draft, review: { verdict: "APPROVE", fingerprint: draftFingerprint(draft) } });
  const dir = await runDir({ "a-morning": approved(morning), "b-evening": approved(evening) });
  try {
    for (const [id, timeStart] of [["a-morning", "10:00"], ["b-evening", "18:00"]]) {
      const candidates = JSON.parse(await readFile(path.join(dir, "candidates.json"), "utf8"));
      candidates.candidates.find(c => c.id === id).date.timeStart = timeStart;
      await writeFile(path.join(dir, "candidates.json"), JSON.stringify(candidates));
    }
    assert.deepEqual(publishList(dir).map(o => o.id), ["a-morning", "b-evening"]);
    execFileSync("node", [GATE, "record", dir, "a-morning", "created", draftFingerprint(morning)], { encoding: "utf8" });
    await age(dir, 13);
    execFileSync("node", [GATE, "record-failed", dir, "b-evening", draftFingerprint(evening)], { encoding: "utf8" });
    assert.deepEqual(publishList(dir).map(o => o.id), ["b-evening"]);
    assert.deepEqual(JSON.parse(await readFile(path.join(dir, "held.json"), "utf8")), {});
  } finally {
    await rm(path.dirname(dir), { recursive: true, force: true });
  }
});

test("a published.json entry without a calendar event id fails the command, naming the file", async () => {
  const ok = event();
  const dir = await runDir({ "a-good": { draft: ok, review: { verdict: "APPROVE", fingerprint: draftFingerprint(ok) } } });
  try {
    await writeFile(path.join(dir, "published.json"), JSON.stringify({ "a-good": {} }));
    for (const cmd of ["publish-list", "summary"]) {
      const result = spawnSync("node", [GATE, cmd, dir], { encoding: "utf8" });
      assert.equal(result.status, 2, cmd);
      assert.equal(result.stdout, "");
      assert.ok(result.stderr.includes(path.join(dir, "published.json")), result.stderr);
      assert.match(result.stderr, /a-good/);
    }
  } finally {
    await rm(path.dirname(dir), { recursive: true, force: true });
  }
});

test("a review with a missing, empty or non-string fingerprint is an error naming the review file", async () => {
  const ok = event();
  const other = n => ({ ...ok, summary: `Show ${n} | Espectacle ${n} | Espectáculo ${n}` });
  const bad = [
    ["b-approve-missing", "APPROVE", undefined], ["c-approve-empty", "APPROVE", ""], ["d-approve-number", "APPROVE", 7],
    ["e-reject-missing", "REJECT", undefined], ["f-reject-empty", "REJECT", ""], ["g-reject-object", "REJECT", { v: 1 }],
  ];
  const cases = { "a-good": { draft: ok, review: { verdict: "APPROVE", fingerprint: draftFingerprint(ok) } } };
  bad.forEach(([id], i) => { cases[id] = { draft: other(i) }; });
  const dir = await runDir(cases);
  try {
    for (const [id, verdict, fingerprint] of bad)
      await writeFile(path.join(dir, "reviews", `${id}.json`), JSON.stringify({ id, verdict, fingerprint, issues: ["x"] }));
    const result = spawnSync("node", [GATE, "publish-list", dir], { encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout).map(o => o.id), ["a-good"]);
    for (const [id] of bad)
      assert.match(result.stderr, new RegExp(`${path.join(dir, "reviews", `${id}.json`).replace(/[.\\/]/g, "\\$&")}: has no fingerprint`));
    const summary = spawnSync("node", [GATE, "summary", dir], { encoding: "utf8" });
    assert.equal(summary.status, 0, summary.stderr);
    for (const [id] of bad) assert.match(summary.stdout, new RegExp(`unreadable: .*${id}\\.json: has no fingerprint`));
    assert.doesNotMatch(summary.stdout, /different version|rejected by reviewer/);
  } finally {
    await rm(path.dirname(dir), { recursive: true, force: true });
  }
});

test("record writes the draft publish-list sent, by its fingerprint, and refuses one it never listed", async () => {
  const sent = event();
  const revised = { ...sent, summary: "Piano Concert | Concert de piano | Concierto de piano" };
  const approved = draft => ({ draft, review: { verdict: "APPROVE", fingerprint: draftFingerprint(draft) } });
  const dir = await runDir({ "a-first": approved(sent) });
  try {
    const [entry] = publishList(dir);
    assert.equal(entry.fingerprint, draftFingerprint(sent));
    // The draft is revised and approved again after the list was taken; a newer list issues nothing
    // while the first create is unresolved.
    await writeFile(path.join(dir, "drafts", "a-first.json"), JSON.stringify({ id: "a-first", decision: "add", event: revised }));
    await writeFile(path.join(dir, "reviews", "a-first.json"), JSON.stringify({ id: "a-first", verdict: "APPROVE", fingerprint: draftFingerprint(revised) }));
    assert.equal(spawnSync("node", [GATE, "publish-list", dir], { encoding: "utf8" }).status, 1);
    for (const args of [[], ["0".repeat(64)]]) {
      const refused = spawnSync("node", [GATE, "record", dir, "a-first", "created", ...args], { encoding: "utf8" });
      assert.notEqual(refused.status, 0, args.join(" "));
      assert.equal(await readFile(path.join(dir, "published.json"), "utf8").catch(() => null), null);
    }
    execFileSync("node", [GATE, "record", dir, "a-first", "created", entry.fingerprint], { encoding: "utf8" });
    const recorded = JSON.parse(await readFile(path.join(dir, "published.json"), "utf8"))["a-first"];
    assert.equal(recorded.eventId, "created");
    assert.equal(recorded.fingerprint, draftFingerprint(sent));
    assert.deepEqual(recorded.event, { summary: sent.summary, startTime: sent.startTime, location: sent.location, town: "L'Ametlla del Vallès" });
  } finally {
    await rm(path.dirname(dir), { recursive: true, force: true });
  }
});

test("a same-run duplicate is deferred with a hold, by the drafter or the reviewer, and shown as a duplicate", async () => {
  const first = event();
  const copy = { ...first, description: first.description.replace("A variety show.", "A variety show, again.") };
  const approved = draft => ({ draft, review: { verdict: "APPROVE", fingerprint: draftFingerprint(draft) } });
  const dir = await runDir({ "a-first": approved(first), "b-drafter": {}, "c-reviewer": { draft: copy } });
  try {
    const hold = { id: "b-drafter", decision: "hold", duplicateOf: "a-first", reason: "same show as a-first" };
    await writeFile(path.join(dir, "drafts", "b-drafter.json"), JSON.stringify(hold));
    await writeFile(path.join(dir, "reviews", "c-reviewer.json"), JSON.stringify({
      id: "c-reviewer", verdict: "HOLD", duplicateOf: "a-first", fingerprint: draftFingerprint(copy), issues: ["same show as a-first"],
    }));
    const check = spawnSync("node", [GATE, "check", dir, "b-drafter"], { encoding: "utf8" });
    assert.equal(check.status, 0, check.stdout + check.stderr);
    for (const bad of [{ duplicateOf: "b-drafter" }, { duplicateOf: "nobody" }, { duplicateOf: undefined }, { reason: "" }]) {
      await writeFile(path.join(dir, "drafts", "b-drafter.json"), JSON.stringify({ ...hold, ...bad }));
      assert.notEqual(spawnSync("node", [GATE, "check", dir, "b-drafter"], { encoding: "utf8" }).status, 0, JSON.stringify(bad));
    }
    await writeFile(path.join(dir, "drafts", "b-drafter.json"), JSON.stringify(hold));
    assert.deepEqual(publishList(dir).map(o => o.id), ["a-first"]);
    const summary = execFileSync("node", [GATE, "summary", dir], { encoding: "utf8" });
    assert.match(summary, /DUPLICATE: 2/);
    assert.match(summary, /b-drafter duplicates a-first/);
    assert.match(summary, /c-reviewer duplicates a-first/);
    assert.doesNotMatch(summary, /SKIP/);
  } finally {
    await rm(path.dirname(dir), { recursive: true, force: true });
  }
});

test("an invalid draft behind a legacy receipt is reported by path and does not stop publish-list", async () => {
  const good = event();
  const dir = await runDir({ "b-good": { draft: good, review: { verdict: "APPROVE", fingerprint: draftFingerprint(good) } } });
  try {
    // A receipt from before published.json carried the event: only the calendar id, so publish-list
    // falls back to the current draft, which here has no start time to compare.
    const legacyDraft = path.join(dir, "drafts", "a-legacy.json");
    await writeFile(legacyDraft, JSON.stringify({ id: "a-legacy", decision: "add", event: { summary: "X" } }));
    await writeFile(path.join(dir, "published.json"), JSON.stringify({ "a-legacy": { eventId: "calendar-a" } }));
    const result = spawnSync("node", [GATE, "publish-list", dir], { encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout).map(o => o.id), ["b-good"]);
    assert.ok(result.stderr.includes(legacyDraft), result.stderr);
    assert.match(result.stderr, /a-legacy: not compared for duplicates/);
  } finally {
    await rm(path.dirname(dir), { recursive: true, force: true });
  }
});

test("a complete legacy receipt still holds a real duplicate of its event", async () => {
  const legacy = event();
  const copy = { ...legacy, summary: "Variety Night | ESPECTACLE DE VARIETÁTS! | Noche de variedades" };
  const other = { ...legacy, summary: "Piano Concert | Concert de piano | Concierto de piano" };
  const approved = draft => ({ draft, review: { verdict: "APPROVE", fingerprint: draftFingerprint(draft) } });
  const dir = await runDir({ "b-copy": approved(copy), "c-other": approved(other) });
  try {
    // A receipt from before published.json carried the event: publish-list compares the current draft.
    await writeFile(path.join(dir, "drafts", "a-legacy.json"), JSON.stringify({ id: "a-legacy", decision: "add", event: legacy }));
    await writeFile(path.join(dir, "published.json"), JSON.stringify({ "a-legacy": { eventId: "calendar-a" } }));
    const result = spawnSync("node", [GATE, "publish-list", dir], { encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout).map(o => o.id), ["c-other"]);
    assert.match(result.stderr, /b-copy: duplicates a-legacy/);
    assert.deepEqual(JSON.parse(await readFile(path.join(dir, "held.json"), "utf8")),
      { "b-copy": { duplicates: "a-legacy", fingerprint: draftFingerprint(copy) } });
  } finally {
    await rm(path.dirname(dir), { recursive: true, force: true });
  }
});

test("a second publish-list issues nothing while a create is unresolved; unresolved lists it, and a recorded failure allows a retry", async () => {
  const ok = event();
  const dir = await runDir({ a: { draft: ok, review: { verdict: "APPROVE", fingerprint: draftFingerprint(ok) } } });
  try {
    const [first] = publishList(dir);
    assert.equal(first.id, "a");
    const again = spawnSync("node", [GATE, "publish-list", dir], { encoding: "utf8" });
    assert.equal(again.status, 1, again.stderr);
    assert.equal(again.stdout, "");
    assert.match(again.stderr, /unresolved.*\n.*run\/a /);
    assert.match(again.stderr, /gate\.mjs unresolved/);
    const open = JSON.parse(execFileSync("node", [GATE, "unresolved", dir], { encoding: "utf8" }));
    assert.deepEqual(open.map(({ issuedAt, failureFrom, ...rest }) => rest),
      [{ run: "run", id: "a", fingerprint: first.fingerprint, summary: ok.summary, startTime: ok.startTime, source: URL_ }]);
    await age(dir, 13);
    execFileSync("node", [GATE, "record-failed", dir, "a", first.fingerprint], { encoding: "utf8" });
    assert.deepEqual(JSON.parse(execFileSync("node", [GATE, "unresolved", dir], { encoding: "utf8" })), []);
    const retry = publishList(dir);
    assert.deepEqual(retry.map(o => [o.id, o.fingerprint]), [["a", first.fingerprint]]);
    assert.equal(spawnSync("node", [GATE, "publish-list", dir], { encoding: "utf8" }).status, 1);
    execFileSync("node", [GATE, "record", dir, "a", "created", first.fingerprint], { encoding: "utf8" });
    assert.deepEqual(JSON.parse(execFileSync("node", [GATE, "unresolved", dir], { encoding: "utf8" })), []);
    assert.deepEqual(publishList(dir), []);
  } finally {
    await rm(path.dirname(dir), { recursive: true, force: true });
  }
});

// Round 11.
const listOf = dir => spawnSync("node", [GATE, "publish-list", dir], { encoding: "utf8" });
const approvedCase = draft => ({ draft, review: { verdict: "APPROVE", fingerprint: draftFingerprint(draft) } });

test("publish-list issues nothing while any issued create is unresolved, and a held same-day duplicate stays held once it is recorded", async () => {
  const first = event();
  const copy = { ...first, summary: "Variety Night | ESPECTACLE DE VARIETÁTS! | Noche de variedades" };
  const dir = await runDir({ a: approvedCase(first), b: approvedCase(copy) });
  try {
    // Two submissions of one event with different form keys: only sameEvent ties them.
    const { report, candidates } = JSON.parse(await readFile(path.join(dir, "candidates.json"), "utf8"));
    await writeFile(path.join(dir, "candidates.json"), JSON.stringify({ report,
      candidates: candidates.map(c => ({ ...c, formKey: `form-${c.id}` })) }));
    const held = { b: { duplicates: "a", fingerprint: draftFingerprint(copy) } };
    const one = listOf(dir);
    assert.equal(one.status, 0, one.stderr);
    assert.deepEqual(JSON.parse(one.stdout).map(o => o.id), ["a"]);
    assert.deepEqual(JSON.parse(await readFile(path.join(dir, "held.json"), "utf8")), held);
    // Before A is reconciled a second list issues nothing at all, B included.
    const two = listOf(dir);
    assert.equal(two.status, 1, two.stderr);
    assert.equal(two.stdout, "");
    assert.match(two.stderr, /unresolved/);
    assert.match(two.stderr, /reconcile/);
    assert.deepEqual(JSON.parse(await readFile(path.join(dir, "held.json"), "utf8")), held);
    // A's create succeeded: B is held as a duplicate of the recorded create.
    execFileSync("node", [GATE, "record", dir, "a", "created-a", draftFingerprint(first)], { encoding: "utf8" });
    const three = listOf(dir);
    assert.equal(three.status, 0, three.stderr);
    assert.deepEqual(JSON.parse(three.stdout), []);
    assert.match(three.stderr, /b: duplicates a/);
    assert.deepEqual(JSON.parse(await readFile(path.join(dir, "held.json"), "utf8")), held);
  } finally {
    await rm(path.dirname(dir), { recursive: true, force: true });
  }
});

test("an unresolved create from an earlier run blocks a fresh run's list until it is reconciled", async () => {
  const ok = event();
  for (const outcome of ["created", "failed"]) {
    const root = await mkdtemp(path.join(tmpdir(), "gate-test-"));
    try {
      const earlier = await runDir({ a: approvedCase(ok) }, root, "one");
      const [sent] = publishList(earlier);
      assert.equal(sent.id, "a");
      // The earlier run was interrupted; a fresh run drafts the same candidate again.
      const fresh = await runDir({ a: approvedCase(ok) }, root, "two");
      await carry(earlier, fresh);
      const blocked = listOf(fresh);
      assert.equal(blocked.status, 1, blocked.stderr);
      assert.equal(blocked.stdout, "");
      assert.match(blocked.stderr, /one\/a /);
      const open = JSON.parse(execFileSync("node", [GATE, "unresolved", fresh], { encoding: "utf8" }));
      assert.deepEqual(open.map(({ issuedAt, failureFrom, ...rest }) => rest),
        [{ run: "one", id: "a", fingerprint: sent.fingerprint, summary: ok.summary, startTime: ok.startTime, source: URL_ }]);
      if (outcome === "created") {
        // The create is on the calendar: record it in the fresh run, which then does not issue it again.
        execFileSync("node", [GATE, "record", fresh, "a", "created-a", sent.fingerprint], { encoding: "utf8" });
        assert.equal(JSON.parse(await readFile(path.join(fresh, "published.json"), "utf8")).a.fingerprint, sent.fingerprint);
        assert.deepEqual(JSON.parse(execFileSync("node", [GATE, "unresolved", fresh], { encoding: "utf8" })), []);
        assert.deepEqual(publishList(fresh), []);
      } else {
        // The create is not on the calendar a day later: once recorded as failed, the fresh run issues it.
        await age(fresh, 24);
        execFileSync("node", [GATE, "record-failed", fresh, "a", sent.fingerprint], { encoding: "utf8" });
        assert.deepEqual(JSON.parse(execFileSync("node", [GATE, "unresolved", fresh], { encoding: "utf8" })), []);
        assert.deepEqual(publishList(fresh).map(o => o.id), ["a"]);
      }
      // A fingerprint no run issued is still refused.
      assert.notEqual(spawnSync("node", [GATE, "record", fresh, "a", "x", "0".repeat(64)], { encoding: "utf8" }).status, 0);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }
});

// Round 12.

test("the issued ledger keeps the exact source the gate sent, and unresolved shows it to a run without the candidate", async () => {
  const ok = event();
  const root = await mkdtemp(path.join(tmpdir(), "gate-test-"));
  try {
    const earlier = await runDir({ a: approvedCase(ok) }, root, "one");
    const [sent] = publishList(earlier);
    assert.match(sent.args.description, new RegExp(`\\nsource: ${URL_.replace(/[.]/g, "\\.")}\\n`));
    const entry = Object.values(await ledgerOf(earlier))[0];
    assert.equal(entry.source, URL_);
    assert.match(entry.issuedAt, /^\d{4}-\d\d-\d\dT/);
    // A fresh run whose collector skipped the occurrence: no candidate file for the issued id at all.
    const fresh = await runDir({}, root, "two");
    await carry(earlier, fresh);
    const [open] = JSON.parse(execFileSync("node", [GATE, "unresolved", fresh], { encoding: "utf8" }));
    assert.deepEqual({ ...open, issuedAt: undefined, failureFrom: undefined },
      { run: "one", id: "a", fingerprint: sent.fingerprint, summary: ok.summary, startTime: ok.startTime, source: URL_, issuedAt: undefined, failureFrom: undefined });
    assert.equal(open.issuedAt, entry.issuedAt);
    // It matches the calendar row by that source and records it there.
    execFileSync("node", [GATE, "record", fresh, "a", "created-a", sent.fingerprint], { encoding: "utf8" });
    assert.deepEqual(JSON.parse(execFileSync("node", [GATE, "unresolved", fresh], { encoding: "utf8" })), []);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("a lookup miss soon after the create was issued leaves it unresolved; only a miss after the settle time records the failure", async () => {
  const ok = event();
  const root = await mkdtemp(path.join(tmpdir(), "gate-test-"));
  try {
    const earlier = await runDir({ a: approvedCase(ok) }, root, "one");
    const [sent] = publishList(earlier);
    // The create may still be in flight: a miss in this run or the next, within the settle time, is refused.
    const two = await runDir({ a: approvedCase(ok) }, root, "two");
    await carry(earlier, two);
    for (const dir of [earlier, two]) {
      const early = spawnSync("node", [GATE, "record-failed", dir, "a", sent.fingerprint], { encoding: "utf8" });
      assert.equal(early.status, 1, early.stderr);
      assert.match(early.stderr, /still unresolved/);
      assert.equal(Object.keys(await ledgerOf(dir)).length, 1);
      assert.equal(listOf(dir).status, 1);
    }
    // After 11 hours it is still too early; after 13 the miss is a confirmed failure and the event may be issued again.
    const later = await runDir({ a: approvedCase(ok) }, root, "three");
    await carry(earlier, later);
    await age(later, 11);
    assert.equal(spawnSync("node", [GATE, "record-failed", later, "a", sent.fingerprint], { encoding: "utf8" }).status, 1);
    await age(later, 2);
    execFileSync("node", [GATE, "record-failed", later, "a", sent.fingerprint], { encoding: "utf8" });
    assert.deepEqual(await ledgerOf(later), {});
    assert.deepEqual(publishList(later).map(o => o.id), ["a"]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

// Round 14.
const SKIPS = path.join(path.dirname(GATE), "skips.sh");
const ledgerIn = async dir => JSON.parse(await readFile(path.join(dir, "issued.json"), "utf8"));

// A bare remote standing for origin's claude/ingest-state and one checkout that several runs share.
async function sharedCheckout() {
  const root = await mkdtemp(path.join(tmpdir(), "gate-remote-"));
  const remote = path.join(root, "remote.git");
  const checkout = path.join(root, "checkout");
  execFileSync("git", ["init", "-q", "--bare", remote]);
  execFileSync("git", ["init", "-q", checkout]);
  const env = { ...process.env, SKIPS_REMOTE: remote, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };
  // A last argument that is an object is extra env (a fake git on PATH).
  const spawn = (cmd, pre, args) => {
    const extra = typeof args.at(-1) === "object" ? args.pop() : {};
    return spawnSync(cmd, [...pre, ...args], { cwd: checkout, env: { ...env, ...extra }, encoding: "utf8" });
  };
  const sh = (...args) => spawn("bash", [SKIPS], args);
  const gate = (...args) => spawn("node", [GATE], args);
  // Rewrites the run lease saved on the remote (as time passing would), keeping every other file.
  const git = (args, input) => execFileSync("git", args, { cwd: checkout, encoding: "utf8", input,
    env: { ...env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" } }).trim();
  const editLease = edit => {
    git(["fetch", "-q", remote, "+refs/heads/claude/ingest-state:refs/test/state"]);
    const lines = git(["ls-tree", "refs/test/state"]).split("\n").map(line => {
      const [meta, name] = line.split("\t");
      if (name !== "run-lock.json") return `${meta}\t${name}`;
      const lease = JSON.parse(git(["show", `refs/test/state:${name}`]));
      edit(lease);
      return `100644 blob ${git(["hash-object", "-w", "--stdin"], JSON.stringify(lease))}\t${name}`;
    });
    const tree = git(["mktree"], lines.join("\n") + "\n");
    git(["push", "-q", remote, `${git(["commit-tree", tree, "-p", "refs/test/state", "-m", "edit lease"])}:refs/heads/claude/ingest-state`]);
  };
  const hoursFromNow = h => new Date(Date.now() + h * 3600e3).toISOString();
  return { root, work: path.join(checkout, "ingest", "work"), sh, gate, editLease, hoursFromNow };
}

// Moves a run's issue times back by hours, in its ledger copy and its listed.json alike.
async function ageRun(dir, hours) {
  const back = t => new Date(Date.parse(t) - hours * 3600e3).toISOString();
  const ledger = await ledgerIn(dir);
  for (const e of Object.values(ledger)) e.issuedAt = back(e.issuedAt);
  await writeFile(path.join(dir, "issued.json"), JSON.stringify(ledger));
  const listed = JSON.parse(await readFile(path.join(dir, "listed.json"), "utf8"));
  for (const versions of Object.values(listed)) for (const v of Object.values(versions)) v.issuedAt = back(v.issuedAt);
  await writeFile(path.join(dir, "listed.json"), JSON.stringify(listed));
}

test("two runs sharing a checkout keep their own ledger copies, and only the run whose reservation reached the saved ledger may send", async () => {
  const ok = event();
  const { root, work, sh, gate } = await sharedCheckout();
  try {
    const a = await runDir({ x: approvedCase(ok) }, work, "A");
    assert.equal(sh("lock-acquire", a).status, 0);
    assert.equal(sh("issued-load", path.join(a, "issued.json")).status, 0);
    const listA = gate("publish-list", a);
    assert.equal(listA.status, 0, listA.stderr);
    const [entryA] = JSON.parse(listA.stdout);
    assert.equal(entryA.id, "x");
    // B loads the still-empty saved ledger between A's list and A's save.
    const b = await runDir({ x: approvedCase(ok) }, work, "B");
    assert.equal(sh("issued-load", path.join(b, "issued.json")).status, 0);
    assert.deepEqual(Object.keys(await ledgerIn(a)), [`A|x|${entryA.fingerprint}`]);
    const saveA = sh("issued-save", path.join(a, "issued.json"));
    assert.equal(saveA.status, 0, saveA.stderr);
    // B lists the same event from its stale copy; its save is refused.
    const listB = gate("publish-list", b);
    assert.equal(listB.status, 0, listB.stderr);
    const [entryB] = JSON.parse(listB.stdout);
    assert.notEqual(sh("issued-save", path.join(b, "issued.json")).status, 0);
    // Exactly one create is authorized: A's, whose reservation is on the saved ledger.
    const mayA = gate("may-send", a, "x", entryA.fingerprint);
    assert.equal(mayA.status, 0, mayA.stderr);
    const mayB = gate("may-send", b, "x", entryB.fingerprint);
    assert.equal(mayB.status, 1, mayB.stderr);
    assert.match(mayB.stderr, /lease/);
    // A fingerprint A never listed is not authorized either.
    assert.notEqual(gate("may-send", a, "x", "0".repeat(64)).status, 0);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("may-send refuses once the send window has closed or the reservation was cleared or taken by another run", async () => {
  const { SETTLE_HOURS, SEND_WINDOW_HOURS } = await import("./gate.mjs");
  assert.ok(SETTLE_HOURS > SEND_WINDOW_HOURS);
  const ok = event();
  const { root, work, sh, gate, editLease } = await sharedCheckout();
  try {
    const a = await runDir({ x: approvedCase(ok) }, work, "A");
    assert.equal(sh("lock-acquire", a).status, 0);
    assert.equal(sh("issued-load", path.join(a, "issued.json")).status, 0);
    const [entry] = JSON.parse(gate("publish-list", a).stdout);
    assert.equal(sh("issued-save", path.join(a, "issued.json")).status, 0);
    assert.equal(gate("may-send", a, "x", entry.fingerprint).status, 0);
    // Saved one hour ago: still within the window.
    await ageRun(a, 1);
    assert.equal(sh("issued-save", path.join(a, "issued.json")).status, 0);
    assert.equal(gate("may-send", a, "x", entry.fingerprint).status, 0);
    // Three hours: the window is closed, and a failure cannot be recorded yet either.
    await ageRun(a, 2);
    assert.equal(sh("issued-save", path.join(a, "issued.json")).status, 0);
    const late = gate("may-send", a, "x", entry.fingerprint);
    assert.equal(late.status, 1, late.stderr);
    assert.match(late.stderr, /send window/);
    assert.equal(gate("record-failed", a, "x", entry.fingerprint).status, 1);
    // A pauses 13 hours after its save. B may start only once A's lease has expired; it takes the lease
    // over, finds no event, records the failure and issues the event again.
    await ageRun(a, 10);
    assert.equal(sh("issued-save", path.join(a, "issued.json")).status, 0);
    assert.equal(gate("may-send", a, "x", entry.fingerprint).status, 1);
    const b = await runDir({ x: approvedCase(ok) }, work, "B");
    assert.equal(sh("lock-acquire", b).status, 1);
    editLease(lease => { lease.expiresAt = new Date(Date.now() - 60e3).toISOString(); });
    assert.equal(sh("lock-acquire", b).status, 0);
    assert.equal(sh("issued-load", path.join(b, "issued.json")).status, 0);
    const failed = gate("record-failed", b, "x", entry.fingerprint);
    assert.equal(failed.status, 0, failed.stderr);
    assert.equal(sh("issued-save", path.join(b, "issued.json")).status, 0);
    const [again] = JSON.parse(gate("publish-list", b).stdout);
    assert.equal(sh("issued-save", path.join(b, "issued.json")).status, 0);
    assert.equal(gate("may-send", b, "x", again.fingerprint).status, 0);
    // A resumes: its reservation is gone (B's holds the event), so A sends nothing.
    const resumed = gate("may-send", a, "x", entry.fingerprint);
    assert.equal(resumed.status, 1, resumed.stderr);
    assert.match(resumed.stderr, /lease/);
    // Nor can it save: the takeover moved the branch since A loaded it.
    assert.notEqual(sh("issued-save", path.join(a, "issued.json")).status, 0);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("a candidate with the source and start time of a reconciled create is not listed, whatever its id or title", async () => {
  const sent = event();
  const retitled = { ...sent, summary: "Piano Concert | Concert de piano | Concierto de piano" };
  const root = await mkdtemp(path.join(tmpdir(), "gate-test-"));
  try {
    const earlier = await runDir({ old: approvedCase(sent) }, root, "one");
    const [issued] = publishList(earlier);
    // The feed added the start time: a new candidate id for the same occurrence, drafted with another title.
    const fresh = await runDir({ new: approvedCase(retitled) }, root, "two");
    await writeFile(path.join(fresh, "issued.json"), await readFile(path.join(earlier, "issued.json")));
    execFileSync("node", [GATE, "record", fresh, "old", "created-old", issued.fingerprint], { encoding: "utf8" });
    assert.equal(JSON.parse(await readFile(path.join(fresh, "published.json"), "utf8")).old.source, URL_);
    const result = listOf(fresh);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout), []);
    assert.match(result.stderr, /new: .*old/);
    // In one list too: two candidates for one source and start time issue one create.
    const one = await runDir({ a: approvedCase(sent), b: approvedCase(retitled) });
    try {
      assert.deepEqual(publishList(one).map(o => o.id), ["a"]);
    } finally {
      await rm(path.dirname(one), { recursive: true, force: true });
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

// Round 15: one run at a time, enforced by a run lease on claude/ingest-state.

test("the run lease: a second run is refused while it is live, also after ledger saves; it may be taken over once expired; only its holder releases it", async () => {
  const { root, work, sh, editLease } = await sharedCheckout();
  try {
    const a = await runDir({}, work, "A");
    const got = sh("lock-acquire", a);
    assert.equal(got.status, 0, got.stderr);
    const mine = JSON.parse(await readFile(path.join(a, "run-lock.json"), "utf8"));
    assert.equal(mine.run, "A");
    assert.equal(mine.holder, a);
    assert.match(mine.token, /^[0-9a-f]{32}$/);
    const hours = (Date.parse(mine.expiresAt) - Date.parse(mine.acquiredAt)) / 3600e3;
    assert.equal(hours, 6);
    // A run acquires once.
    assert.equal(sh("lock-acquire", a).status, 1);
    const b = await runDir({}, work, "B");
    const refused = sh("lock-acquire", b);
    assert.equal(refused.status, 1, refused.stderr);
    assert.match(refused.stderr, /held by A/);
    assert.equal(await readFile(path.join(b, "run-lock.json"), "utf8").catch(() => null), null);
    // Ledger saves keep the lease: B is still refused after A saves skips and the issued ledger.
    await writeFile(path.join(a, "new-skips.json"), JSON.stringify({ "k|2026-12-12": { reason: "not an event", title: "x", at: TODAY } }));
    assert.equal(sh("save", path.join(a, "new-skips.json")).status, 0);
    assert.equal(sh("issued-load", path.join(a, "issued.json")).status, 0);
    await writeFile(path.join(a, "issued.json"), JSON.stringify({}));
    assert.equal(sh("lock-acquire", b).status, 1);
    assert.equal(sh("lock-check", a).status, 0);
    assert.equal(sh("lock-check", b).status, 1);
    // Only the holder releases it.
    assert.equal(sh("lock-release", b).status, 1);
    assert.equal(sh("lock-check", a).status, 0);
    // Expired: A no longer holds it, and B takes it over.
    editLease(lease => { lease.expiresAt = new Date(Date.now() - 60e3).toISOString(); });
    const expired = sh("lock-check", a);
    assert.equal(expired.status, 1);
    assert.match(expired.stderr, /expired/);
    const takeover = sh("lock-acquire", b);
    assert.equal(takeover.status, 0, takeover.stderr);
    assert.match(takeover.stderr, /expired lease of A/);
    assert.equal(sh("lock-check", b).status, 0);
    assert.equal(sh("lock-check", a).status, 1);
    assert.equal(sh("lock-release", a).status, 1);
    const released = sh("lock-release", b);
    assert.equal(released.status, 0, released.stderr);
    assert.equal(sh("lock-check", b).status, 1);
    // Released: the next run acquires it at once; the skip ledger survived every lease commit.
    const c = await runDir({}, work, "C");
    assert.equal(sh("lock-acquire", c).status, 0);
    assert.equal(sh("load", path.join(c, "skips.json")).status, 0);
    assert.deepEqual(Object.keys(JSON.parse(await readFile(path.join(c, "skips.json"), "utf8"))), ["k|2026-12-12"]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("may-send refuses once the run's lease was taken over, has expired or has less than the send window left", async () => {
  const ok = event();
  const { root, work, sh, gate, editLease, hoursFromNow } = await sharedCheckout();
  try {
    const a = await runDir({ x: approvedCase(ok) }, work, "A");
    assert.equal(sh("lock-acquire", a).status, 0);
    assert.equal(sh("issued-load", path.join(a, "issued.json")).status, 0);
    const [entry] = JSON.parse(gate("publish-list", a).stdout);
    assert.equal(sh("issued-save", path.join(a, "issued.json")).status, 0);
    assert.equal(gate("may-send", a, "x", entry.fingerprint).status, 0);
    // One hour of lease left, less than the two-hour send window: a create could land after a takeover.
    editLease(lease => { lease.expiresAt = hoursFromNow(1); });
    const short = gate("may-send", a, "x", entry.fingerprint);
    assert.equal(short.status, 1, short.stderr);
    assert.match(short.stderr, /lease/);
    editLease(lease => { lease.expiresAt = hoursFromNow(3); });
    assert.equal(gate("may-send", a, "x", entry.fingerprint).status, 0);
    editLease(lease => { lease.expiresAt = hoursFromNow(-1); });
    const expired = gate("may-send", a, "x", entry.fingerprint);
    assert.equal(expired.status, 1, expired.stderr);
    assert.match(expired.stderr, /lease/);
    // Taken over by another run: A may not send even though its reservation is still on the saved ledger.
    const b = await runDir({}, work, "B");
    assert.equal(sh("lock-acquire", b).status, 0);
    const lost = gate("may-send", a, "x", entry.fingerprint);
    assert.equal(lost.status, 1, lost.stderr);
    assert.match(lost.stderr, /lease/);
    // A run that never acquired a lease may not send either.
    assert.equal(sh("lock-release", b).status, 0);
    const none = await runDir({ x: approvedCase(ok) }, work, "N");
    assert.equal(sh("issued-load", path.join(none, "issued.json")).status, 0);
    assert.equal(gate("may-send", none, "x", entry.fingerprint).status, 1);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("may-send refuses a reservation that never reached the saved ledger, or whose saved issue time is not the one this list gave it", async () => {
  const ok = event();
  const { root, work, sh, gate } = await sharedCheckout();
  try {
    const a = await runDir({ x: approvedCase(ok) }, work, "A");
    assert.equal(sh("lock-acquire", a).status, 0);
    assert.equal(sh("issued-load", path.join(a, "issued.json")).status, 0);
    const [entry] = JSON.parse(gate("publish-list", a).stdout);
    const unsaved = gate("may-send", a, "x", entry.fingerprint);
    assert.equal(unsaved.status, 1, unsaved.stderr);
    assert.match(unsaved.stderr, /not on the saved ledger/);
    assert.equal(sh("issued-save", path.join(a, "issued.json")).status, 0);
    assert.equal(gate("may-send", a, "x", entry.fingerprint).status, 0);
    // Same run, id and fingerprint; only the saved reservation's issue time differs, 30 minutes earlier,
    // so both times are inside the send window.
    const ledger = await ledgerIn(a);
    const [key] = Object.keys(ledger);
    assert.equal(key, `A|x|${entry.fingerprint}`);
    ledger[key].issuedAt = new Date(Date.parse(ledger[key].issuedAt) - 30 * 60e3).toISOString();
    await writeFile(path.join(a, "issued.json"), JSON.stringify(ledger));
    assert.equal(sh("issued-save", path.join(a, "issued.json")).status, 0);
    const moved = gate("may-send", a, "x", entry.fingerprint);
    assert.equal(moved.status, 1, moved.stderr);
    assert.match(moved.stderr, /not the one this list issued/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

// Round 16.

test("may-send refuses when the lease or ledger cannot be fetched, never reading a stale local copy", async () => {
  const ok = event();
  const { root, work, sh, gate } = await sharedCheckout();
  try {
    const a = await runDir({ x: approvedCase(ok) }, work, "A");
    assert.equal(sh("lock-acquire", a).status, 0);
    assert.equal(sh("issued-load", path.join(a, "issued.json")).status, 0);
    const [entry] = JSON.parse(gate("publish-list", a).stdout);
    assert.equal(sh("issued-save", path.join(a, "issued.json")).status, 0);
    assert.equal(gate("may-send", a, "x", entry.fingerprint).status, 0);
    const failFetch = { ...await fakeGit(root), FAKE_GIT_FAIL_FETCH: "1" };
    const refused = gate("may-send", a, "x", entry.fingerprint, failFetch);
    assert.equal(refused.status, 1, refused.stderr);
    assert.match(refused.stderr, /do not send/);
    assert.match(refused.stderr, /fetch/);
    assert.equal(gate("may-send", a, "x", entry.fingerprint).status, 0);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("a recorded create stays on the shared ledger as a receipt, so the next run does not list that occurrence again", async () => {
  const ok = event();
  const { root, work, sh, gate } = await sharedCheckout();
  try {
    // Run A publishes x, records it, saves and releases the lease.
    const a = await runDir({ x: approvedCase(ok) }, work, "A");
    assert.equal(sh("lock-acquire", a).status, 0);
    assert.equal(sh("issued-load", path.join(a, "issued.json")).status, 0);
    const [entry] = JSON.parse(gate("publish-list", a).stdout);
    assert.equal(sh("issued-save", path.join(a, "issued.json")).status, 0);
    assert.equal(gate("may-send", a, "x", entry.fingerprint).status, 0);
    assert.equal(gate("record", a, "x", "calendar-x", entry.fingerprint).status, 0);
    const saved = sh("issued-save", path.join(a, "issued.json"));
    assert.equal(saved.status, 0, saved.stderr);
    assert.equal(sh("lock-release", a).status, 0);
    // Run B starts after A, while the calendar feed does not show the event yet: its collector found the
    // same occurrence (x), the same source and start under another id with another title (y), and the
    // same event on another page (z).
    const otherUrl = "https://www.ametlla.cat/actualitat/agenda/varietes-again.html";
    const retitled = { ...ok, summary: "Piano Concert | Concert de piano | Concierto de piano" };
    const otherPage = { ...ok, description: ok.description.replaceAll(URL_, otherUrl) };
    const b = await runDir({ x: approvedCase(ok), y: approvedCase(retitled), z: { ...approvedCase(otherPage), url: otherUrl } }, work, "B");
    assert.equal(sh("lock-acquire", b).status, 0);
    assert.equal(sh("issued-load", path.join(b, "issued.json")).status, 0);
    const receipt = (await ledgerIn(b))[`A|x|${entry.fingerprint}`];
    assert.equal(receipt.eventId, "calendar-x");
    assert.equal(receipt.source, URL_);
    assert.equal(receipt.startTime, ok.startTime);
    assert.equal(receipt.summary, ok.summary);
    assert.equal(receipt.location, ok.location);
    assert.equal(receipt.town, "L'Ametlla del Vallès");
    assert.ok(Date.now() - Date.parse(receipt.createdAt) < 60e3, receipt.createdAt);
    // A receipt is not an unresolved create: nothing blocks the list, and nothing is listed.
    assert.deepEqual(JSON.parse(gate("unresolved", b).stdout), []);
    const list = gate("publish-list", b);
    assert.equal(list.status, 0, list.stderr);
    assert.deepEqual(JSON.parse(list.stdout), []);
    for (const id of ["x", "y", "z"]) assert.match(list.stderr, new RegExp(`${id}: .*A/x`));
    const held = JSON.parse(await readFile(path.join(b, "held.json"), "utf8"));
    assert.deepEqual(Object.keys(held).sort(), ["x", "y", "z"]);
    // Nothing listed, nothing to send; and the receipt cannot be turned into a failure.
    assert.equal(gate("may-send", b, "x", entry.fingerprint).status, 1);
    const failed = gate("record-failed", b, "x", entry.fingerprint);
    assert.notEqual(failed.status, 0, failed.stdout);
    assert.ok((await ledgerIn(b))[`A|x|${entry.fingerprint}`].createdAt);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("new-run allocates a fresh run directory atomically, with a random suffix, and never reuses one", async () => {
  const { allocateRunDir } = await import("./lib.mjs");
  const root = await mkdtemp(path.join(tmpdir(), "gate-newrun-"));
  try {
    const work = path.join(root, "work");
    const made = [0, 1].map(() => execFileSync("node", [GATE, "new-run", work], { encoding: "utf8" }).trim());
    assert.notEqual(made[0], made[1]);
    for (const dir of made) {
      assert.equal(path.dirname(dir), work);
      assert.match(path.basename(dir), /^\d{4}-\d\d-\d\d-\d{6}-[0-9a-f]{8}$/);
      assert.deepEqual(await readdir(dir), []);
    }
    await assert.rejects(allocateRunDir(work, path.basename(made[0])), { code: "EEXIST" });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

// Round 17.

test("may-send refuses a listed entry with a live lease when the saved ledger holds its receipt", async () => {
  const ok = event();
  const { root, work, sh, gate } = await sharedCheckout();
  try {
    const a = await runDir({ x: approvedCase(ok) }, work, "A");
    assert.equal(sh("lock-acquire", a).status, 0);
    assert.equal(sh("issued-load", path.join(a, "issued.json")).status, 0);
    const [entry] = JSON.parse(gate("publish-list", a).stdout);
    assert.equal(sh("issued-save", path.join(a, "issued.json")).status, 0);
    assert.equal(gate("may-send", a, "x", entry.fingerprint).status, 0);
    // The saved reservation became a receipt (the same issue time), while this run's listed.json and
    // published.json know nothing of it: every local check passes, and only the saved receipt refuses.
    const ledger = await ledgerIn(a);
    const key = `A|x|${entry.fingerprint}`;
    ledger[key] = { ...ledger[key], eventId: "calendar-x", createdAt: new Date().toISOString() };
    await writeFile(path.join(a, "issued.json"), JSON.stringify(ledger));
    assert.equal(sh("issued-save", path.join(a, "issued.json")).status, 0);
    assert.equal(await readFile(path.join(a, "published.json"), "utf8").catch(() => null), null);
    const refused = gate("may-send", a, "x", entry.fingerprint);
    assert.equal(refused.status, 1, refused.stderr);
    assert.match(refused.stderr, /recorded as created on the saved ledger \(calendar event calendar-x\)/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

// Round 19.

test("may-send judges the lease and the reservation on one fetched commit, so a split across commits is refused", async () => {
  const ok = event();
  const { root, work, sh, gate } = await sharedCheckout();
  try {
    // A holds the lease and has listed x, but its reservation is not saved yet.
    const a = await runDir({ x: approvedCase(ok) }, work, "A");
    assert.equal(sh("lock-acquire", a).status, 0);
    assert.equal(sh("issued-load", path.join(a, "issued.json")).status, 0);
    const [entry] = JSON.parse(gate("publish-list", a).stdout);
    const b = await runDir({}, work, "B");
    // Right after may-send's fetch: A saves the reservation, releases the lease, and B takes it. The
    // reservation then sits only on commits whose lease is B's; the fetched commit has A's lease and no
    // reservation. Neither commit holds both, so nothing may be sent.
    const marker = path.join(root, "after-fetch");
    const swap = [`bash ${shq(SKIPS)} issued-save ${shq(path.join(a, "issued.json"))}`,
      `bash ${shq(SKIPS)} lock-release ${shq(a)}`, `bash ${shq(SKIPS)} lock-acquire ${shq(b)}`].join(" && ");
    const refused = gate("may-send", a, "x", entry.fingerprint, { ...await fakeGit(root), FAKE_GIT_AFTER_FETCH: swap, FAKE_GIT_ONCE: marker });
    assert.equal(await hookStatus(marker), 0, "the swap ran");
    assert.equal(refused.status, 1, refused.stderr);
    assert.match(refused.stderr, /do not send/);
    assert.match(refused.stderr, /reservation for it is not on the saved ledger/);
    // B holds the lease now: A may not send with its saved reservation either.
    const after = gate("may-send", a, "x", entry.fingerprint);
    assert.equal(after.status, 1, after.stderr);
    assert.match(after.stderr, /lease/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("may-send reads the lease and the ledger with a single fetch, and refuses when that commit's ledger cannot be read", async () => {
  const ok = event();
  const { root, work, sh, gate } = await sharedCheckout();
  try {
    const a = await runDir({ x: approvedCase(ok) }, work, "A");
    assert.equal(sh("lock-acquire", a).status, 0);
    assert.equal(sh("issued-load", path.join(a, "issued.json")).status, 0);
    const [entry] = JSON.parse(gate("publish-list", a).stdout);
    assert.equal(sh("issued-save", path.join(a, "issued.json")).status, 0);
    const fake = await fakeGit(root);
    const count = path.join(root, "fetch-count");
    // Counting only: a fetch number past any that happens never fails.
    const counted = gate("may-send", a, "x", entry.fingerprint, { ...fake, FAKE_GIT_FAIL_FETCH_FROM: "99", FAKE_GIT_COUNT: count });
    assert.equal(counted.status, 0, counted.stderr);
    assert.equal(await readFile(count, "utf8").then(s => s.trim()), "1");
    // The lease of the fetched commit reads fine; its issued.json does not. This run's own copy holds the
    // reservation, so only the remote read can refuse.
    const refused = gate("may-send", a, "x", entry.fingerprint, { ...fake, FAKE_GIT_FAIL_SHOW: "issued.json" });
    assert.equal(refused.status, 1, refused.stderr);
    assert.match(refused.stderr, /cannot read the saved ledger/);
    assert.match(refused.stderr, /do not send/);
    assert.equal(gate("may-send", a, "x", entry.fingerprint).status, 0);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("a receipt from before towns were kept still holds a same-titled event in another town", async () => {
  const ok = event();
  const otherUrl = "https://www.lesfranqueses.cat/agenda/varietats-photocall.html";
  const elsewhere = { ...ok, summary: "Variety Show: Photocall | Espectacle de varietats photocall | Espectáculo de variedades: photocall",
    location: "Plaça de l'Espolsada, 08520 Les Franqueses del Vallès", description: ok.description.replaceAll(URL_, otherUrl) };
  const approved = draft => ({ draft, review: { verdict: "APPROVE", fingerprint: draftFingerprint(draft) } });
  const dir = await runDir({ a: approved(ok) });
  const root = path.dirname(dir);
  try {
    publishList(dir);
    execFileSync("node", [GATE, "record", dir, "a", "cal-a", draftFingerprint(ok)], { encoding: "utf8" });
    const later = await runDir({ b: { ...approved(elsewhere), url: otherUrl, town: "Les Franqueses del Vallès" } }, root, "later");
    const ledger = await ledgerOf(dir);
    // Strip what older runs never wrote.
    for (const k of Object.keys(ledger)) { delete ledger[k].town; delete ledger[k].location; }
    await writeFile(path.join(later, "issued.json"), JSON.stringify(ledger));
    const result = spawnSync("node", [GATE, "publish-list", later], { encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout), []);
    assert.match(result.stderr, /b: duplicates run\/a/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("a same-day event in another town is not held as a duplicate of a recorded one, in this run or a later one", async () => {
  const ok = event();
  // Same day and time; the Catalan title contains the recorded one, but the place is another town.
  const otherUrl = "https://www.lesfranqueses.cat/agenda/varietats-photocall.html";
  const elsewhere = { ...ok, summary: "Variety Show: Photocall | Espectacle de varietats photocall | Espectáculo de variedades: photocall",
    location: "Plaça de l'Espolsada, 08520 Les Franqueses del Vallès", description: ok.description.replaceAll(URL_, otherUrl) };
  const sameTown = { ...elsewhere, location: "L'Ametlla del Vallès" };
  const approved = draft => ({ draft, review: { verdict: "APPROVE", fingerprint: draftFingerprint(draft) } });
  const franqueses = { url: otherUrl, town: "Les Franqueses del Vallès" };
  const dir = await runDir({ a: approved(ok), b: { ...approved(elsewhere), ...franqueses } });
  const root = path.dirname(dir);
  try {
    assert.deepEqual(publishList(dir).map(o => o.id), ["a", "b"]);
    execFileSync("node", [GATE, "record", dir, "a", "cal-a", draftFingerprint(ok)], { encoding: "utf8" });
    execFileSync("node", [GATE, "record", dir, "b", "cal-b", draftFingerprint(elsewhere)], { encoding: "utf8" });
    const published = JSON.parse(await readFile(path.join(dir, "published.json"), "utf8"));
    assert.equal(published.a.event.location, ok.location);
    assert.equal(published.b.event.town, "Les Franqueses del Vallès");
    // A later run sees only the receipt for a: a different-town copy is listed, a same-town copy is held.
    const later = await runDir({ c: { ...approved(elsewhere), ...franqueses }, d: { ...approved(sameTown), url: otherUrl } }, root, "later");
    const ledger = await ledgerOf(dir);
    for (const k of Object.keys(ledger)) if (ledger[k].id === "b") delete ledger[k];
    await writeFile(path.join(later, "issued.json"), JSON.stringify(ledger));
    const result = spawnSync("node", [GATE, "publish-list", later], { encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout).map(o => o.id), ["c"]);
    assert.match(result.stderr, /d: duplicates run\/a/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
