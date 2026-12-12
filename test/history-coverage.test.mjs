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
  writeJson(join(narrative, "v1-cited-facts.json"), ["F-before-drop", "F-valley-drop"]);
  writeJson(join(narrative, "parts.json"), parts);
  return { run, citeExcluded() {
    valley.notes.a.facts.push("F-x");
    writeJson(join(narrative, "chapters/01-valley.json"), valley);
  } };
}

test("--parts limits to those parts' chapters", (t) => {
  const { run } = cliFixture(t);
  const selected = run("--parts", "owners");
  assert.equal(selected.status, 0, selected.stderr);
  assert.match(selected.stdout, /F-before-drop.*Dropped fact about the time before the town\./);
  assert.match(selected.stdout, /F-before-add.*Added fact about the time before the town\./);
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
