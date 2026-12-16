import { spawnSync } from "node:child_process";
import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { loadHistory } from "../history/lib/load.mjs";
import { coverage } from "../scripts/history-coverage.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const fixtureDir = join(root, "test/fixtures/history-narrative");
const fixture = () => loadHistory(fixtureDir, join(fixtureDir, "facts.json"));

test("coverage reports a dropped fact", () => {
  const content = fixture();
  assert.deepEqual(coverage({ v1Cited: new Set(["F-spring", "F-z", "F-a"]), content }), {
    dropped: ["F-a", "F-z"], added: [], excludedCited: [],
  });
});

test("coverage reports an added fact", () => {
  const content = fixture();
  const [chapter] = content.chapters;
  chapter.notes.a.facts.push("F-z", "F-a");
  assert.deepEqual(coverage({ v1Cited: new Set(), content }), {
    dropped: [], added: ["F-a", "F-spring", "F-z"], excludedCited: [],
  });
});

test("coverage flags a cited excluded fact", () => {
  const content = fixture();
  content.chapters[0].notes.a.facts.push("F-x");
  assert.deepEqual(coverage({ v1Cited: new Set(["F-spring", "F-x"]), content }), {
    dropped: [], added: [], excludedCited: ["F-x"],
  });
});

test("coverage counts overview and part citations and skips unused notes", () => {
  const content = fixture();
  const [part] = content.parts;
  const [chapter] = content.chapters;
  const [block] = chapter.blocks;
  part.bridge.push(block);
  part.notes = { a: { facts: ["F-part"] } };
  chapter.blocks = [];
  chapter.notes.a.facts = ["F-x"];
  assert.deepEqual(coverage({ v1Cited: new Set(), content }), {
    dropped: [], added: ["F-part", "F-spring"], excludedCited: [],
  });
});

function cliFixture(t, { chapters = true } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "history-coverage-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const script = join(dir, "scripts/history-coverage.mjs");
  mkdirSync(join(dir, "scripts"));
  cpSync(join(root, "scripts/history-coverage.mjs"), script);
  cpSync(join(root, "history/lib"), join(dir, "history/lib"), { recursive: true });
  const run = (...args) => spawnSync(process.execPath, [script, ...args], { encoding: "utf8" });
  const narrative = join(dir, "history/narrative");
  mkdirSync(narrative);
  if (!chapters) return { run };

  const sharedDir = join(dir, "history/content");
  mkdirSync(sharedDir);
  for (const file of ["images.json", "sources.json"]) cpSync(join(fixtureDir, file), join(sharedDir, file));
  for (const file of ["parts.json", "overview.json", "excluded-facts.json", "chapters"]) {
    cpSync(join(fixtureDir, file), join(narrative, file), { recursive: true });
  }
  const writeJson = (file, value) => writeFileSync(file, JSON.stringify(value));
  const { facts, parts, chapters: [valley] } = fixture();
  facts.get("F-spring").chapter = "valley";
  facts.get("F-x").chapter = "valley";
  for (const [id, chapter, claim] of [
    ["F-before-add", "before", "Added fact about the time before the town."],
    ["F-before-drop", "before", "Dropped fact about the time before the town."],
    ["F-valley-drop", "valley", "Dropped fact about the valley."],
  ]) facts.set(id, { id, chapter, claim });
  parts[0].opening.push(valley.blocks[0]);
  parts[0].notes = { a: { facts: ["F-before-add"] } };
  mkdirSync(join(dir, "docs/history"), { recursive: true });
  writeJson(join(dir, "docs/history/facts.json"), [...facts.values()]);
  writeJson(join(narrative, "v1-cited-facts.json"), { before: ["F-before-drop"], valley: ["F-valley-drop"] });
  writeJson(join(narrative, "parts.json"), parts);
  return { run, dir, narrative, citeExcluded() {
    valley.notes.a.facts.push("F-x");
    writeJson(join(narrative, "chapters/01-valley.json"), valley);
  } };
}

test("--parts limits to those parts' chapters", (t) => {
  const { run } = cliFixture(t);
  const selected = run("--parts", "owners");
  assert.equal(selected.status, 0, selected.stderr);
  assert.match(selected.stdout, /F-before-drop.*Dropped fact about the time before the town\./);
  assert.doesNotMatch(selected.stdout, /F-before-add/);
  const spring = run("--parts", "spring");
  assert.equal(spring.status, 0, spring.stderr);
  assert.match(spring.stdout, /F-before-add.*Added fact about the time before the town\./);
  assert.doesNotMatch(selected.stdout, /F-valley-drop|F-spring/);

  const both = run("--parts", "spring,owners");
  assert.equal(both.status, 0, both.stderr);
  assert.match(both.stdout, /F-valley-drop.*Dropped fact about the valley\./);
  assert.match(both.stdout, /F-spring.*The spring was recorded in 1891\./);
});

test("--parts with an unknown part id fails", (t) => {
  const { run } = cliFixture(t);
  const { status, stderr } = run("--parts", "owners,town");
  assert.equal(status, 1);
  assert.match(stderr, /unknown part.*town/i);
});

test("a cited exclusion fails the CLI even when its chapter is outside --parts", (t) => {
  const { run, citeExcluded } = cliFixture(t);
  citeExcluded();
  const { status, stdout, stderr } = run("--parts", "owners");
  assert.equal(status, 1);
  assert.match(stderr, /excluded.*F-x/is);
  assert.doesNotMatch(stdout, /F-x/);
});

test("the CLI fails clearly when the narrative has no chapters", (t) => {
  const { run } = cliFixture(t, { chapters: false });
  const { status, stdout, stderr } = run();
  assert.equal(status, 1);
  assert.equal(stdout, "");
  assert.match(stderr, /no chapters.*history\/narrative/i);
});

test("v1-cited-facts.json matches what history/content cites", () => {
  const content = loadHistory(join(root, "history/content"), join(root, "docs/history/facts.json"));
  const snapshot = JSON.parse(readFileSync(join(root, "history/narrative/v1-cited-facts.json"), "utf8"));
  assert.deepEqual(snapshot, coverage({ v1Cited: new Set(), content }).added);
});

import { execFileSync } from "node:child_process";
import { citedOpening } from "./history-fixture.mjs";

test("coverage counts the opening where cited, independently of the fact's chapter", () => {
  const content = citedOpening();
  const id = "F-can-terrers-baths-1961";
  for (const parts of [undefined, ["spring"]]) {
    const v1Cited = { valley: ["F-spring"], war: ["F-war-record"], overview: ["F-timeline"] };
    assert.deepEqual(coverage({ v1Cited, content, parts }).added, [id]);
    v1Cited.valley.push(id);
    assert.deepEqual(coverage({ v1Cited, content, parts }).dropped, []);
  }
  assert.deepEqual(coverage({ v1Cited: {}, content, parts: ["taken-back"] }).added, ["F-war-record"]);
  assert.throws(() => coverage({ v1Cited: {}, content, parts: ["sprng"] }), /sprng/);
});

test("--claim-scope expands a changed part note to its opening and bridge in every language", (t) => {
  const { run, dir, narrative } = cliFixture(t);
  const git = (...args) => execFileSync("git", args, { cwd: dir });
  const partFile = join(narrative, "parts.json");
  const parts = JSON.parse(readFileSync(partFile, "utf8"));
  const part = parts[0];
  part.opening.shift();
  part.bridge = structuredClone(part.opening);
  writeFileSync(partFile, JSON.stringify(parts));
  git("init", "-q");
  git("add", ".");
  git("-c", "user.name=Test", "-c", "user.email=test@example.com", "-c", "commit.gpgsign=false", "commit", "-qm", "fixture");
  const scope = () => {
    const result = run("--claim-scope", "HEAD");
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim().split("\n").filter(Boolean);
  };
  assert.deepEqual(scope(), []);
  part.notes.a.facts = ["F-spring"];
  writeFileSync(partFile, JSON.stringify(parts));
  const fields = ["opening block 0", "bridge block 0", "note a"];
  assert.deepEqual(scope(), fields.flatMap((field) => ["en", "ca", "es"].map((lang) =>
    "history/spring parts.json part spring " + field + " " + lang)).sort());
  assert.equal(run("--claim-scope", "missing").status, 1);
});

import { siteFixture } from "./history-fixture.mjs";
import { claimScope } from "../scripts/history-coverage.mjs";
import { validateHistory } from "../history/lib/validate.mjs";

function citeInCatalan(chapter, facts) {
  chapter.blocks[0].text.ca += " {z}";
  chapter.notes.z = { ...chapter.notes.a, facts };
}

test("an excluded fact cited only in Catalan is flagged site-wide, whatever --parts selects", () => {
  const content = siteFixture();
  assert.ok(content.excludedFacts.has("F-x"));
  citeInCatalan(content.chapters[2], ["F-x"]);
  assert.deepEqual(coverage({ v1Cited: {}, content, parts: ["spring"] }).excludedCited, ["F-x"]);

  const whole = siteFixture();
  citeInCatalan(whole.chapters[0], ["F-x"]);
  assert.ok(coverage({ v1Cited: new Set(), content: whole }).excludedCited.includes("F-x"));
});

test("added and dropped still read English only", () => {
  const content = siteFixture();
  const before = coverage({ v1Cited: new Set(), content });
  citeInCatalan(content.chapters[0], ["F-z"]);
  const after = coverage({ v1Cited: new Set(), content });
  assert.ok(!after.added.includes("F-z"));
  assert.deepEqual(after, before);
});

test("claimScope notices chapters reordered within their part", () => {
  const a = siteFixture();
  const b = structuredClone(a);
  const [x, y] = b.chapters;
  [x.order, y.order] = [y.order, x.order];
  b.chapters.splice(0, 2, y, x);
  b.parts[0].chapters.reverse();
  assert.deepEqual(validateHistory(b), []);
  assert.deepEqual(claimScope({ content: a }, { content: structuredClone(a) }), []);
  const scope = claimScope({ content: a }, { content: b });
  assert.ok(scope.some((line) => line.startsWith("history/spring chapter valley ")), scope.join("\n"));
  assert.ok(scope.some((line) => line.startsWith("history/spring chapter before ")), scope.join("\n"));
});
