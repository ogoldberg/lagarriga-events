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

import * as historyChecks from "../scripts/history-coverage.mjs";

function reportFixture(t) {
  const { dir, run, narrative } = cliFixture(t);
  const git = (...args) => execFileSync("git", args, { cwd: dir, encoding: "utf8" }).trim();
  const commit = () => {
    git("add", ".");
    git("-c", "user.name=Test", "-c", "user.email=test@example.com", "-c", "commit.gpgsign=false", "commit", "-qm", "snapshot");
    return git("rev-parse", "HEAD");
  };
  const path = join(dir, "docs/history/verification");
  mkdirSync(path);
  const render = join(dir, "history/lib/render.mjs");
  const chapter = join(narrative, "chapters/01-valley.json");
  git("init", "-q");
  const base = commit();
  const write = (file, page, lang, sha = base) => {
    const report = join(path, file);
    writeFileSync(report, "Checked at: " + sha + "\nPages: " + page + "\nLanguages: " + lang + "\n");
    return report;
  };
  return { dir, run, narrative, write, base, render, chapter, commit };
}

test("a late English edit makes the same translated field stale until checked again", (t) => {
  const { write, chapter, run, commit } = reportFixture(t);
  const report = write("narrative-spring-ca.md", "history/spring", "ca");
  const content = JSON.parse(readFileSync(chapter));
  content.blocks[0].text.en += " Changed.";
  writeFileSync(chapter, JSON.stringify(content));
  const sha = commit();
  const result = run("--stale", report);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trim(), "history/spring chapter valley block 0 ca");
  writeFileSync(report, "\nChecked at: " + sha + "\n", { flag: "a" });
  const checked = run("--stale", report);
  assert.equal(checked.status, 0, checked.stderr);
  assert.equal(checked.stdout, "");
});

test("Checked at must pin a commit even when HEAD would give a clean comparison", (t) => {
  const { write, run, dir } = reportFixture(t);
  const branch = execFileSync("git", ["branch", "--show-current"], { cwd: dir, encoding: "utf8" }).trim();
  for (const ref of ["HEAD", branch]) {
    const report = write("narrative-spring-en.md", "history/spring", "en", ref);
    const result = run("--stale", report);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Checked at.*SHA/);
    const check = run("--check-reports", "--pages", "history/spring", "--langs", "en");
    assert.equal(check.status, 1);
    assert.match(check.stdout, /Checked at.*SHA/);
  }
});

test("wrong, missing and misspelled report headers and failed comparisons never count as fresh", (t) => {
  const { write, run, narrative, commit } = reportFixture(t);
  for (const [file, page, lang, problem] of [
    ["narrative-spring-en.md", "history/taken-back", "en", /history\/spring/],
    ["narrative-spring-en.md", "history/spring", "es", /Languages/],
    ["custom.md", "history/sprng", "en", /sprng/],
    ["custom.md", "history", "de", /de/],
    ["custom.md", "", "en", /Pages/],
    ["custom.md", "history", "", /Languages/],
  ]) {
    const result = run("--stale", write(file, page, lang));
    assert.equal(result.status, 1);
    assert.match(result.stderr, problem);
    assert.equal(result.stdout, "");
  }
  const file = join(narrative, "parts.json");
  const original = readFileSync(file);
  writeFileSync(file, "{");
  const bad = commit();
  writeFileSync(file, original);
  for (const sha of [bad, "missing"]) {
    const result = run("--stale", write("custom.md", "history", "en", sha));
    assert.equal(result.status, 1);
    assert.equal(result.stdout, "");
    assert.ok(result.stderr);
  }
});

test("report manifest fixes all 24 scopes and detects a missing or misbound report", (t) => {
  const { run, write } = reportFixture(t);
  const expected = [];
  for (const name of ["welcome", "spring", "owners", "resort", "taken-back", "town", "water", "sources"]) {
    for (const lang of ["en", "ca", "es"]) {
      const file = "narrative-" + name + "-" + lang + ".md";
      const page = name === "welcome" ? "history" : "history/" + name;
      expected.push({ file: "docs/history/verification/" + file, page, lang });
      write(file, page, lang);
    }
  }
  assert.deepEqual(historyChecks.REQUIRED_REPORTS, expected);
  const fresh = run("--check-reports");
  assert.equal(fresh.status, 0, fresh.stderr);
  assert.equal(fresh.stdout, "");
  rmSync(write("narrative-sources-ca.md", "history/sources", "ca"));
  write("narrative-spring-en.md", "history/town", "en");
  const failed = run("--check-reports");
  assert.equal(failed.status, 1);
  assert.match(failed.stdout, /narrative-sources-ca.md.*missing/);
  assert.match(failed.stdout, /narrative-spring-en.md.*wrong header/);
  assert.equal(run("--check-reports", "--pages", "history/spring", "--langs", "es").status, 0);
  assert.equal(run("--check-reports", "--pages", "history/sprng").status, 1);
});

test("a renderer or untracked page file requires a full refresh even with no prose changes", (t) => {
  const { dir, render, write, run, base, commit } = reportFixture(t);
  const report = write("narrative-spring-en.md", "history/spring", "en");
  writeFileSync(render, "// change");
  commit();
  writeFileSync(join(dir, "history/page.css"), "p{}");
  const changed = run("--output-changes", base);
  assert.equal(changed.status, 0, changed.stderr);
  assert.equal(changed.stdout, "history/lib/render.mjs\nhistory/page.css\n");
  const stale = run("--stale", report);
  assert.equal(stale.status, 0, stale.stderr);
  assert.equal(stale.stdout, "full refresh: history/lib/render.mjs\nfull refresh: history/page.css\n");
  const check = run("--check-reports", "--pages", "history/spring", "--langs", "en");
  assert.equal(check.status, 1);
  assert.match(check.stdout, /stale, full refresh, history\/lib\/render.mjs/);
});

test("additional sources beside facts cannot replace a v1 source", (t) => {
  const { dir, narrative } = cliFixture(t);
  const docs = join(dir, "docs/history");
  const sharedDir = join(dir, "history/content");
  const extra = { id: "archive", title: "Archive", url: "https://example.org/archive" };
  writeFileSync(join(docs, "additional-sources.json"), JSON.stringify([extra, { ...extra, id: "fixture" }]));
  const content = loadHistory(narrative, join(docs, "facts.json"), { sharedDir });
  assert.deepEqual(content.sources.get("archive"), extra);
  assert.equal(content.sources.get("fixture").title, "Fixture record");
  assert.match(content.loadErrors.join(" "), /additional-sources.json.*duplicate id fixture/);
});

test("a report accounts for additional sources at both revisions", (t) => {
  const { dir, run, chapter, write, commit } = reportFixture(t);
  const file = join(dir, "docs/history/additional-sources.json");
  const extra = { id: "archive", title: "Archive", url: "https://example.org/archive" };
  const entry = JSON.parse(readFileSync(chapter));
  entry.notes.a.source = extra.id;
  writeFileSync(chapter, JSON.stringify(entry));
  writeFileSync(file, JSON.stringify([extra]));
  const report = write("narrative-spring-en.md", "history/spring", "en", commit());
  const clean = run("--stale", report);
  assert.equal(clean.status, 0, clean.stderr);
  assert.equal(clean.stdout, "");
  writeFileSync(file, JSON.stringify([{ ...extra, title: "Revised" }]));
  const edited = run("--stale", report);
  assert.equal(edited.status, 0, edited.stderr);
  assert.match(edited.stdout, /history\/spring chapter valley block 0 en/);
  assert.match(edited.stdout, /history\/spring chapter valley note a en/);
});

test("the companion title and teaser affect the page that links to it", () => {
  const content = loadHistory(fixtureDir, join(fixtureDir, "facts.json"));
  content.parts.push({ id: "water", chapters: [], companionTo: "spring",
    title: { en: "Water" }, teaser: { en: "Follow the water." }, blocks: [] });
  const changed = structuredClone(content);
  changed.parts.at(-1).teaser.en = "Who decides?";
  assert.ok(historyChecks.claimScope({ content }, { content: changed }).some(line =>
    line.startsWith("history/spring ") && line.endsWith("teaser en")));
});

test("the overview title is the home link on every part and companion page", () => {
  const content = loadHistory(fixtureDir, join(fixtureDir, "facts.json"));
  content.parts.push({ id: "water", chapters: [], companionTo: "spring",
    title: { en: "Water" }, teaser: { en: "Follow the water." }, blocks: [] });
  const changed = structuredClone(content);
  changed.overview.title.en = "History revised";
  const lines = historyChecks.claimScope({ content }, { content: changed });
  for (const page of ["spring", "owners", "water", "sources"]) {
    assert.ok(lines.includes(`history/${page} home title en`), `${page}: ${lines.join(", ")}`);
  }
});

test("a part title is the previous or next link on its neighbours' pages", () => {
  const content = loadHistory(fixtureDir, join(fixtureDir, "facts.json"));
  const changed = structuredClone(content);
  changed.parts[1].title.en = "Owners revised";
  const lines = historyChecks.claimScope({ content }, { content: changed });
  assert.ok(lines.includes("history/spring next title en"), lines.join(", "));
  changed.parts[0].title.en = "Spring revised";
  const both = historyChecks.claimScope({ content }, { content: changed });
  assert.ok(both.includes("history/owners prev title en"), both.join(", "));
});

test("a draft with gaps links each part to its neighbour in the selection", () => {
  const content = loadHistory(fixtureDir, join(fixtureDir, "facts.json"));
  content.parts.push({ ...structuredClone(content.parts[1]), id: "resort", chapters: [], title: { en: "Resort" } });
  content.progress = { parts: ["spring", "resort"], langs: ["en"] };
  const changed = structuredClone(content);
  changed.parts.at(-1).title.en = "Resort revised";
  const lines = historyChecks.claimScope({ content }, { content: changed });
  assert.ok(lines.includes("history/spring draft next title en"), lines.join(", "));
});

test("a report checked with a draft selection stays fresh when nothing changed", (t) => {
  const { narrative, run, write, commit } = reportFixture(t);
  writeFileSync(join(narrative, "progress.json"), JSON.stringify({ parts: ["spring"], langs: ["en"] }));
  const report = write("narrative-spring-en.md", "history/spring", "en", commit());
  const stale = run("--stale", report);
  assert.equal(stale.status, 0, stale.stderr);
  assert.equal(stale.stdout, "");
});

test("changing the draft selection in progress.json requires a full refresh", (t) => {
  const { narrative, run, write, commit } = reportFixture(t);
  const progress = join(narrative, "progress.json");
  writeFileSync(progress, JSON.stringify({ parts: ["spring", "water"], langs: ["en"] }));
  const report = write("narrative-spring-en.md", "history/spring", "en", commit());
  writeFileSync(progress, JSON.stringify({ parts: ["spring"], langs: ["en"] }));
  const stale = run("--stale", report);
  assert.equal(stale.status, 0, stale.stderr);
  assert.equal(stale.stdout, "full refresh: history/narrative/progress.json\n");
});

test("changing the old note anchors requires a full refresh", (t) => {
  const { narrative, run, write, commit } = reportFixture(t);
  const anchors = join(narrative, "v1-note-anchors.json");
  writeFileSync(anchors, JSON.stringify({ "valley-n1": "spring#valley-n20" }));
  const report = write("narrative-welcome-en.md", "history", "en", commit());
  writeFileSync(anchors, JSON.stringify({}));
  const stale = run("--stale", report);
  assert.equal(stale.status, 0, stale.stderr);
  assert.equal(stale.stdout, "full refresh: history/narrative/v1-note-anchors.json\n");
});

const mapImage = {
  id: "pou-calent", file: "pou-calent.svg", width: 800, height: 600, alt: { en: "Map of the spring" },
  author: "Fixture author", sourceUrl: "https://example.org/map",
  licence: "CC BY 4.0", licenceUrl: "https://creativecommons.org/licenses/by/4.0/",
};

test("additional images are scoped to the selected content and cannot replace shared images", (t) => {
  const { dir, narrative, run } = cliFixture(t);
  const sharedDir = join(dir, "history/content");
  const shared = { ...mapImage, id: "tower", file: "tower.jpg" };
  writeFileSync(join(sharedDir, "images.json"), JSON.stringify([shared]));
  writeFileSync(join(narrative, "additional-images.json"), JSON.stringify([
    mapImage, { ...mapImage, id: "tower" }, { ...mapImage, id: "" },
  ]));
  const content = loadHistory(narrative, join(dir, "docs/history/facts.json"), { sharedDir });
  assert.deepEqual(content.images.get("tower"), shared);
  assert.deepEqual(content.images.get("pou-calent"), mapImage);
  assert.equal(content.images.size, 2);
  assert.match(content.loadErrors.join(" "), /additional-images\.json.*duplicate id tower/);
  assert.match(content.loadErrors.join(" "), /additional-images\.json.*non-empty/);
  assert.equal(run("--parts", "spring").status, 1);
});

test("--claim-scope refuses a checked commit with conflicting image ids", (t) => {
  const { dir, narrative, run, commit } = reportFixture(t);
  const file = join(narrative, "additional-images.json");
  writeFileSync(join(dir, "history/content/images.json"), JSON.stringify([mapImage]));
  writeFileSync(file, JSON.stringify([mapImage]));
  const bad = commit();
  rmSync(file);
  const result = run("--claim-scope", bad);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /additional-images\.json.*duplicate id pou-calent/);
});

test("additional image edits affect the companion figure and its sources credit at both revisions", (t) => {
  const { narrative, run, write, commit } = reportFixture(t);
  const file = join(narrative, "additional-images.json");
  const partFile = join(narrative, "parts.json");
  const parts = JSON.parse(readFileSync(partFile));
  parts.push({ id: "water", chapters: [], companionTo: "spring",
    title: { en: "Water" }, teaser: { en: "Follow the water." },
    blocks: [{ type: "figure", image: mapImage.id, label: true }] });
  writeFileSync(partFile, JSON.stringify(parts));
  writeFileSync(file, JSON.stringify([mapImage]));
  const sha = commit();
  const report = write("map.md", "history/water history/sources", "en", sha);
  const check = (...args) => {
    const result = run(...args);
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim().split("\n").filter(Boolean);
  };
  assert.deepEqual(check("--claim-scope", sha), []);
  assert.deepEqual(check("--stale", report), []);
  const fields = ["history/sources images.json image pou-calent", "history/water parts.json part water block 0"];
  for (const [change, langs] of [
    [{ alt: { en: "Revised map" } }, ["en"]],
    [{ author: "Revised credit" }, ["ca", "en", "es"]],
  ]) {
    writeFileSync(file, JSON.stringify([{ ...mapImage, ...change }]));
    assert.deepEqual(check("--claim-scope", sha), fields.flatMap(field => langs.map(lang => field + " " + lang)));
    assert.deepEqual(check("--stale", report), fields.map(field => field + " en"));
  }
});

test("changing the map SVG requires a full refresh even with no metadata edits", (t) => {
  const { dir, run, write, commit } = reportFixture(t);
  const path = "public/history/img/pou-calent.svg";
  mkdirSync(join(dir, "public/history/img"), { recursive: true });
  writeFileSync(join(dir, path), "<svg/>");
  const report = write("narrative-water-en.md", "history/water", "en", commit());
  writeFileSync(join(dir, path), "<svg><circle/></svg>");
  const stale = run("--stale", report);
  assert.equal(stale.status, 0, stale.stderr);
  assert.equal(stale.stdout, "full refresh: " + path + "\n");
});

test("changing a photograph's bytes requires a full refresh even with no metadata edits", (t) => {
  const { dir, run, write, commit } = reportFixture(t);
  const path = "public/history/img/well.jpg";
  mkdirSync(join(dir, "public/history/img"), { recursive: true });
  writeFileSync(join(dir, path), "old photo");
  const report = write("narrative-water-en.md", "history/water", "en", commit());
  writeFileSync(join(dir, path), "new photo");
  const stale = run("--stale", report);
  assert.equal(stale.status, 0, stale.stderr);
  assert.equal(stale.stdout, "full refresh: " + path + "\n");
  const check = run("--check-reports", "--pages", "history/water", "--langs", "en");
  assert.equal(check.status, 1);
  assert.match(check.stdout, /stale, full refresh, public\/history\/img\/well.jpg/);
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
