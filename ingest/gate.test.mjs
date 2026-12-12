import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, writeFile, rm } from "node:fs/promises";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import path from "node:path";
import { draftFingerprint } from "./lib.mjs";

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

// A run dir named name in root (by default a new parent of its own: the issued-create ledger,
// issued.json, lives beside the run dirs, so runs in one parent share it).
async function runDir(cases, root, name = "run") {
  const dir = path.join(root ?? await mkdtemp(path.join(tmpdir(), "gate-test-")), name);
  await mkdir(path.join(dir, "drafts"), { recursive: true });
  await mkdir(path.join(dir, "reviews"));
  const candidates = Object.keys(cases).map(cand);
  await writeFile(path.join(dir, "candidates.json"), JSON.stringify({ report: { today: TODAY }, candidates }));
  for (const [id, { draft, review }] of Object.entries(cases)) {
    if (draft) await writeFile(path.join(dir, "drafts", `${id}.json`), JSON.stringify({ id, decision: "add", event: draft }));
    if (review) await writeFile(path.join(dir, "reviews", `${id}.json`), JSON.stringify({ id, ...review }));
  }
  return dir;
}

// Moves every issued create's issue time back by hours, as if that much time had passed since
// publish-list: record-failed accepts a failure only SETTLE_HOURS after the create was issued.
const ledgerOf = async root => JSON.parse(await readFile(path.join(root, "issued.json"), "utf8"));
async function age(root, hours) {
  const ledger = await ledgerOf(root);
  for (const e of Object.values(ledger)) e.issuedAt = new Date(Date.parse(e.issuedAt) - hours * 3600e3).toISOString();
  await writeFile(path.join(root, "issued.json"), JSON.stringify(ledger));
}

const publishList = (dir) => JSON.parse(execFileSync("node", [GATE, "publish-list", dir], { encoding: "utf8" }));

test("publish-list emits sorted ids and holds a duplicate of an emitted or recorded event", async () => {
  const first = event();
  const duplicate = { ...first, summary: "Variety Night | ESPECTACLE DE VARIETÁTS! | Noche de variedades" };
  const different = { ...first, summary: "Piano Concert | Concert de piano | Concierto de piano" };
  const approved = draft => ({ draft, review: { verdict: "APPROVE", fingerprint: draftFingerprint(draft) } });
  const dir = await runDir({ "z-other": approved(different), "b-copy": approved(duplicate), "a-first": approved(first) });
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
    await age(path.dirname(dir), 13);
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
  // A different title, so the stale draft is not also held back as a duplicate of "approved".
  const edited = { ...event("A puppet show. Edited after approval."),
    summary: "Puppet Show | Espectacle de titelles | Espectáculo de títeres" };
  const rejectedDraft = { ...ok, summary: "Magic Show | Espectacle de màgia | Espectáculo de magia" };
  const dir = await runDir({
    approved: { draft: ok, review: { verdict: "APPROVE", fingerprint: draftFingerprint(ok) } },
    stale: { draft: edited, review: { verdict: "APPROVE", fingerprint: draftFingerprint(ok) } },
    // A distinct event too, so a rejected draft that slipped through would not be held as a duplicate.
    rejected: { draft: rejectedDraft, review: { verdict: "REJECT", fingerprint: draftFingerprint(rejectedDraft), issues: ["wrong"] } },
    unreviewed: { draft: ok },
    badFormat: { draft: { ...ok, summary: "Only one part" }, review: { verdict: "APPROVE", fingerprint: draftFingerprint({ ...ok, summary: "Only one part" }) } },
  });
  try {
    const out = publishList(dir);
    assert.deepEqual(out.map((o) => o.id), ["approved"]);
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
    await age(path.dirname(dir), 13);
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
    assert.deepEqual(recorded.event, { summary: sent.summary, startTime: sent.startTime });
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
    await age(path.dirname(dir), 13);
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
        await age(root, 24);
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
    const entry = Object.values(await ledgerOf(root))[0];
    assert.equal(entry.source, URL_);
    assert.match(entry.issuedAt, /^\d{4}-\d\d-\d\dT/);
    // A fresh run whose collector skipped the occurrence: no candidate file for the issued id at all.
    const fresh = await runDir({}, root, "two");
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
    for (const dir of [earlier, await runDir({ a: approvedCase(ok) }, root, "two")]) {
      const early = spawnSync("node", [GATE, "record-failed", dir, "a", sent.fingerprint], { encoding: "utf8" });
      assert.equal(early.status, 1, early.stderr);
      assert.match(early.stderr, /still unresolved/);
      assert.equal(Object.keys(await ledgerOf(root)).length, 1);
      assert.equal(listOf(dir).status, 1);
    }
    // After 11 hours it is still too early; after 13 the miss is a confirmed failure and the event may be issued again.
    const later = await runDir({ a: approvedCase(ok) }, root, "three");
    await age(root, 11);
    assert.equal(spawnSync("node", [GATE, "record-failed", later, "a", sent.fingerprint], { encoding: "utf8" }).status, 1);
    await age(root, 2);
    execFileSync("node", [GATE, "record-failed", later, "a", sent.fingerprint], { encoding: "utf8" });
    assert.deepEqual(await ledgerOf(root), {});
    assert.deepEqual(publishList(later).map(o => o.id), ["a"]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
