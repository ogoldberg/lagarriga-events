import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadHistory } from "../history/lib/load.mjs";
import { LANGS, markers, validateHistory } from "../history/lib/validate.mjs";

const dir = fileURLToPath(new URL("./fixtures/history/", import.meta.url));
const fixture = () => loadHistory(dir, join(dir, "facts.json"));
const imageExists = (file) => existsSync(join(dir, "img", file));
const validate = (content, exists = imageExists) => validateHistory(content, { imageExists: exists });

test("the fixture set is valid", () => {
  assert.deepEqual(validate(fixture()), []);
});

test("loadHistory returns ordered chapters and maps keyed by id", () => {
  const { chapters, sources, images, facts } = fixture();
  assert.deepEqual(chapters.map(({ id }) => id), ["before", "war"]);
  assert.equal(sources.size, 3);
  assert.equal(sources.get("costhuma2024").id, "costhuma2024");
  assert.equal(images.get("doma-tower").file, "doma-tower.jpg");
  assert.equal(facts.get("F-war-record").verified, true);
});

test("JSON parse errors name the input file", () => {
  const badJson = join(dir, "img", "doma-tower.jpg");
  assert.throws(() => loadHistory(dir, badJson), { message: /doma-tower\.jpg/ });
});

test("chapter title errors name the actual input file", (t) => {
  const scratch = mkdtempSync(join(tmpdir(), "history-validate-"));
  t.after(() => rmSync(scratch, { recursive: true, force: true }));
  cpSync(dir, scratch, { recursive: true });

  const filename = "00-renamed.json";
  const path = join(scratch, "chapters", filename);
  const chapter = JSON.parse(readFileSync(join(dir, "chapters", "08-war.json"), "utf8"));
  chapter.id = "another-chapter";
  chapter.title.es += " 1939";
  writeFileSync(path, JSON.stringify(chapter));

  assert.deepEqual(validate(loadHistory(scratch, join(scratch, "facts.json"))), [
    `${filename} title es: contains a digit`,
  ]);
});

for (const [collection, id] of [
  ["sources", "crat2022"],
  ["images", "doma-tower"],
  ["facts", "F-war-record"],
]) {
  const file = `${collection}.json`;
  test(`duplicate id in ${file} names the file and id`, (t) => {
    const scratch = mkdtempSync(join(tmpdir(), "history-validate-"));
    t.after(() => rmSync(scratch, { recursive: true, force: true }));
    cpSync(dir, scratch, { recursive: true });
    const path = join(scratch, file);
    const entries = JSON.parse(readFileSync(path, "utf8"));
    entries.push(entries.find((entry) => entry.id === id));
    writeFileSync(path, JSON.stringify(entries));

    const errors = validate(loadHistory(scratch, join(scratch, "facts.json")));
    assert.equal(errors.length, 1);
    assert.ok(errors[0].includes(file));
    assert.ok(errors[0].includes(id));
    assert.match(errors[0], /duplicate/);
  });

  test(`entries without a non-empty id in ${file} are reported and skipped`, (t) => {
    const scratch = mkdtempSync(join(tmpdir(), "history-validate-"));
    t.after(() => rmSync(scratch, { recursive: true, force: true }));
    cpSync(dir, scratch, { recursive: true });
    const path = join(scratch, file);
    const entries = JSON.parse(readFileSync(path, "utf8"));
    const invalidIds = [undefined, "", " \t", null, 0];
    writeFileSync(path, JSON.stringify([
      ...entries,
      ...invalidIds.map((id) => ({ ...entries[0], id })),
    ]));

    const content = loadHistory(scratch, join(scratch, "facts.json"));
    const errors = validate(content);
    assert.equal(errors.length, invalidIds.length);
    for (const error of errors) {
      assert.ok(error.includes(file));
      assert.match(error, /id.*non-empty/);
    }
    assert.equal(content[collection].size, entries.length);
  });
}

test("LANGS and markers preserve the supported order", () => {
  assert.deepEqual(LANGS, ["en", "ca", "es"]);
  assert.deepEqual(markers("{b2} *title* {a} {b2} {A} {a-b} {}"), ["b2", "a", "b2"]);
});

const cases = [
  ["missing language", (_, war) => { delete war.blocks[0].text.es; }, /war.*block 0.*es.*missing/],
  ["paragraph without a note", (_, war) => { war.blocks[0].text.ca = "Text sense nota."; }, /block 0.*ca.*no note/],
  ["languages cite different notes", (_, war) => {
    war.notes.b = structuredClone(war.notes.a);
    war.blocks[0].text.en = "Text {a}{b}.";
    war.blocks[0].text.ca = "Text {a}{b}.";
  }, /war.*block 0.*es.*different notes/],
  ["unknown marker", (_, war) => { war.blocks[0].text.en += " {zz}"; }, /unknown note zz/],
  ["unused note", (_, war) => { war.notes.c = structuredClone(war.notes.a); }, /note c.*never cited/],
  ["unknown source", (_, war) => { war.notes.a.source = "missing"; }, /unknown source/],
  ["note without facts", (_, war) => { war.notes.a.facts = []; }, /no facts/],
  ["unknown fact", (_, war) => { war.notes.a.facts = ["F-missing"]; }, /unknown fact F-missing/],
  ["unverified fact", ({ facts }) => { facts.get("F-war-record").verified = false; }, /F-.*not verified/],
  ["fact from another source", ({ facts }) => { facts.get("F-war-record").source = "crat2022"; }, /F-.*source.*does not match/],
  ["fact without a passage", ({ facts }) => { facts.get("F-war-record").passage = " "; }, /F-.*passage/],
  ["source without a title", ({ sources }) => { delete sources.get("costhuma2024").title; }, /sources\.json.*costhuma2024.*missing title/],
  ["source url not https", ({ sources }) => { sources.get("costhuma2024").url = "http://example.com"; }, /sources.*https/],
  ["image without licence", ({ images }) => { delete images.get("doma-tower").licence; }, /images.*licence/],
  ["image alt missing ca", ({ images }) => { delete images.get("doma-tower").alt.ca; }, /images.*alt.*ca/],
  ["duplicate chapter id", ({ chapters }, war) => { war.id = chapters[0].id; }, /duplicate/],
  ["chapter id not a slug", (_, war) => { war.id = "War!"; }, /slug/],
  ["chapter title may not contain a digit", (_, war) => {
    war.title.es = "La Guerra Civil, 1936-1939";
  }, /08-war\.json title es: contains a digit/],
  ["chapter title may not cite a note", (_, war) => {
    war.title.en += " {a}";
  }, /08-war\.json title en: a title may not cite a note/],
  ["overview title may not contain a digit", ({ overview }) => {
    overview.title.ca += " 1961";
  }, /overview\.json title ca: contains a digit/],
  ["overview intro needs a note in every language", ({ overview }) => { overview.intro.ca = "Un breu resum"; }, /intro.*ca.*no note/],
  ["overview intro translations cite the same notes", ({ overview }) => {
    overview.notes.b = structuredClone(overview.notes.a);
    overview.intro.es += " {b}";
  }, /intro.*es.*different notes/],
  ["overview intro reports unknown notes", ({ overview }) => { overview.intro.en += " {zz}"; }, /intro.*en.*unknown note zz/],
  ["timeline points at a missing chapter", ({ overview }) => { overview.timeline[0].chapter = "missing"; }, /timeline.*chapter/],
  ["timeline text needs notes", ({ overview }) => { overview.timeline[0].text.es = "Excavaciones"; }, /overview.*timeline 0.*es.*no note/],
  ["timeline year not in a cited fact", ({ overview }) => {
    overview.timeline[0].year = "1962";
  }, /timeline 0.*year 1962.*no cited fact/],
  ["timeline year in the source passage needs to appear in the fact claim", ({ facts }) => {
    facts.get("F-can-terrers-baths-1961").claim = "The first excavation examined the baths.";
  }, /timeline 0.*year 1961.*no cited fact/],
  ["figure with unknown image", ({ chapters }) => { chapters[0].blocks[2].image = "missing"; }, /before.*block 2.*unknown image/],
  ["heading with a claim needs a note", (_, war) => {
    war.blocks[1].text.en = "The 1939 bombing";
  }, /block \d+.*h3.*en.*no note/],
  ["label text may not contain digits", (_, war) => {
    war.blocks[2].text.es = "Vida cotidiana 1939";
  }, /label.*es.*digit/],
  ["heading label may not cite a note", (_, war) => {
    war.blocks[2].text.ca += " {a}";
  }, /war.*block 2.*label ca: marker a is not allowed/],
  ["figure caption label may not cite a note", ({ chapters }) => {
    chapters[0].blocks[2].label = true;
  }, /before.*block 2.*label en: marker a is not allowed/],
  ["caption without note or label", (_, war) => {
    war.blocks[3].caption.es = "El campanario de la Doma";
  }, /figure.*caption.*es.*no note/],
  ["figure caption missing a language", ({ chapters }) => { delete chapters[0].blocks[2].caption.ca; }, /before.*block 2.*caption.*ca.*missing text/],
  ["caption cites different notes across languages", (_, war) => {
    war.blocks[3].caption.ca = "La Doma {a}";
  }, /caption.*different notes/],
  ["lists need notes per item", ({ chapters }) => { chapters[0].blocks[1].items[0].en = "A dig."; }, /item 0.*en.*no note/],
  ["overview only allows paragraphs and lists", ({ overview }) => {
    overview.blocks.push({ type: "figure", image: "doma-tower" });
  }, /overview.*block 1.*figure/],
  ["note locator needs every language", (_, war) => { delete war.notes.a.locator.ca; }, /war.*note a.*locator.*ca/],
];

for (const [name, breakContent, error] of cases) {
  test(name, () => {
    const content = fixture();
    breakContent(content, content.chapters[1]);
    assert.match(validate(content).join("\n"), error);
  });
}

test("a timeline year found in any cited fact passes", () => {
  const content = fixture();
  const { overview, chapters } = content;
  overview.notes = { b: chapters[1].notes.a, ...overview.notes };
  const { text } = overview.timeline[0];
  for (const lang of LANGS) text[lang] = text[lang].replace("{a}", "{b} {a}");
  assert.deepEqual(validate(content), []);
});

test("a timeline year cannot match part of a longer number in a cited fact", () => {
  const content = fixture();
  for (const year of ["196", "61"]) {
    content.overview.timeline[0].year = year;
    assert.deepEqual(validate(content), [`overview.json timeline 0: year ${year} appears in no cited fact`]);
  }
});

test("a matching fact cited elsewhere does not support a timeline year", () => {
  const content = fixture();
  const { overview, chapters } = content;
  overview.notes.b = chapters[1].notes.a;
  const { text } = overview.timeline[0];
  for (const lang of LANGS) text[lang] = text[lang].replace("{a}", "{b}");
  assert.deepEqual(validate(content), ["overview.json timeline 0: year 1961 appears in no cited fact"]);
});

test("unknown timeline notes suppress the year citation error", () => {
  const content = fixture();
  const { text } = content.overview.timeline[0];
  for (const lang of LANGS) text[lang] = text[lang].replace("{a}", "{zz}");
  assert.deepEqual(validate(content), LANGS.map((lang) => `overview.json timeline 0 ${lang}: unknown note zz`));
});

for (const id of ["overview", "sources", "credits", "src-crat2022", "src-unlisted", "before-n1", "before-n12"]) {
  test(`chapter id ${id} is reserved for generated anchors`, () => {
    const content = fixture();
    content.chapters[1].id = id;
    assert.match(validate(content).join("\n"), new RegExp(`chapter ${id}.*reserved`));
  });
}

test("chapter ids may contain reserved patterns outside their reserved positions", () => {
  const content = fixture();
  for (const id of ["overview-notes", "resources", "credits-archive", "old-src-guide", "before-n1-appendix", "before-n"]) {
    content.chapters[1].id = id;
    assert.deepEqual(validate(content), [], id);
  }
});

for (const field of ["intro", "timeline"]) {
  test(`chapter ${field} is reserved for the overview`, () => {
    const content = fixture();
    const chapter = content.chapters[1];
    for (const value of [content.overview[field], null]) {
      chapter[field] = value;
      assert.match(validate(content).join("\n"), new RegExp(`chapter war.*${field}.*overview`));
    }
  });
}

test("image file missing", () => {
  assert.match(validate(fixture(), () => false).join("\n"), /images.*file.*doma-tower\.jpg/);
});

test("image caption outside the chapter is refused", () => {
  const content = fixture();
  content.images.get("doma-tower").caption = { en: "Doma", ca: "Doma", es: "Doma" };
  assert.match(validate(content).join("\n"), /images.*caption/);
});

test("a figure without a caption is valid", () => {
  const content = fixture();
  const war = content.chapters[1];
  delete war.blocks[3].caption;
  delete war.notes.b;
  assert.deepEqual(validate(content), []);
});

test("translations may reorder or repeat note markers", () => {
  const content = fixture();
  const war = content.chapters[1];
  war.notes.b = structuredClone(war.notes.a);
  war.blocks[0].text = { en: "{a} {b}", ca: "{b} {a} {b}", es: "{a} {b}" };
  assert.deepEqual(validate(content), []);
});

for (const part of ["intro", "timeline"]) {
  test(`a note cited only in the overview ${part} is used`, () => {
    const content = fixture();
    const { overview } = content;
    overview.notes.b = structuredClone(overview.notes.a);
    const text = part === "intro" ? overview.intro : overview.timeline[0].text;
    for (const lang of LANGS) text[lang] += " {b}";
    assert.deepEqual(validate(content), []);
  });
}

test("validation accumulates errors without changing the content", () => {
  const content = fixture();
  delete content.chapters[1].blocks[0].text.es;
  delete content.images.get("doma-tower").licence;
  const before = structuredClone(content);
  const errors = validate(content).join("\n");
  assert.match(errors, /war.*block 0.*es.*missing/);
  assert.match(errors, /images.*licence/);
  assert.deepEqual(content, before);
});

const narrativeDir = fileURLToPath(new URL("./fixtures/history-narrative/", import.meta.url));
const narrativeFixture = (options) => loadHistory(narrativeDir, join(narrativeDir, "facts.json"), options);
const validateNarrative = (content, options) => validateHistory(content, { imageExists, ...options });

test("loadHistory returns narrative parts, exclusions and progress", () => {
  const { parts, excludedFacts, progress } = narrativeFixture();
  assert.deepEqual(parts.map(({ id }) => id), ["spring", "owners"]);
  assert.deepEqual(excludedFacts, new Map([["F-x", "Wikipedia-only"]]));
  assert.deepEqual(progress, { parts: ["spring"], langs: ["en"] });

  const legacy = fixture();
  assert.deepEqual(legacy.parts, []);
  assert.deepEqual(legacy.excludedFacts, new Map());
  assert.equal(legacy.progress, undefined);
});

test("sharedDir supplies sources, images and their files", () => {
  const content = narrativeFixture({ sharedDir: dir });
  const shared = fixture();
  assert.deepEqual(content.sources, shared.sources);
  assert.deepEqual(content.images, shared.images);
  assert.equal(content.imageDir, join(dir, "img"));
  assert.deepEqual(validateHistory(shared), []);
});

function narrationFixture() {
  const content = fixture();
  const chapter = content.chapters[1];
  chapter.id = "x";
  chapter.blocks = [{
    type: "narration",
    text: { en: "Follow the water.", ca: "Seguiu l’aigua.", es: "Seguid el agua." },
  }];
  delete chapter.notes;
  return content;
}

test("narration may have no notes", () => {
  assert.deepEqual(validate(narrationFixture()), []);
});

test("narration refuses a note marker", () => {
  const content = narrationFixture();
  content.chapters[1].blocks[0].text.ca = "Hold on to that {a}";
  assert.deepEqual(validate(content), ["chapter x block 0 ca: narration may not cite a note"]);
});

test("narration refuses a digit", () => {
  const content = narrationFixture();
  for (const text of ["in 1891", "in ١٨٩١"]) {
    content.chapters[1].blocks[0].text.en = text;
    assert.deepEqual(validate(content), ["chapter x block 0 en: narration contains a digit"]);
  }
});

test("every chapter is in exactly one part", () => {
  const content = narrativeFixture();
  content.parts[1].chapters = [];
  assert.ok(validateNarrative(content).includes("parts.json: chapter before is in no part"));

  content.parts[1].chapters = ["valley", "before"];
  assert.ok(validateNarrative(content).includes("parts.json: chapter valley is in more than one part"));
});

test("parts keep chapter order", () => {
  const content = narrativeFixture();
  const [spring, owners] = content.parts;
  [spring.chapters, owners.chapters] = [owners.chapters, spring.chapters];
  assert.deepEqual(validateNarrative(content), ["parts.json: chapters out of order"]);
});

test("part ids are slugs and titles have no digit or note", () => {
  const content = narrativeFixture();
  content.parts[0].id = "Spring";
  assert.deepEqual(validateNarrative(content), ["parts.json part Spring: id must be a slug"]);

  content.parts[0].id = "spring";
  content.parts[0].title.en = "The spring of 1891";
  content.parts[0].title.ca += " {a}";
  assert.deepEqual(validateNarrative(content), [
    "parts.json part spring title en: contains a digit",
    "parts.json part spring title ca: a title may not cite a note",
  ]);
});

test("a part slug may not be img or sources", () => {
  const content = narrativeFixture();
  for (const id of ["img", "sources", "credits", "legends"]) {
    content.parts[0].id = id;
    assert.deepEqual(validateNarrative(content), [`parts.json part ${id}: id is reserved`]);
  }
});

test("a cited excluded fact fails", () => {
  const content = narrativeFixture();
  content.chapters[0].notes.a.facts = ["F-x"];
  assert.deepEqual(validateNarrative(content), ["chapter valley note a: fact F-x is excluded (Wikipedia-only)"]);
});

test("langs limits the languages checked", () => {
  const content = narrativeFixture();
  const { text } = content.chapters[0].blocks[0];
  delete text.ca;
  delete text.es;
  assert.deepEqual(validateNarrative(content, { langs: ["en"] }), []);
  assert.deepEqual(validateNarrative(content), [
    "chapter valley block 0 ca: missing text",
    "chapter valley block 0 es: missing text",
  ]);
});

test("parts limits the parts checked", () => {
  const content = narrativeFixture();
  delete content.chapters[1].blocks[0].text.en;
  assert.deepEqual(validateNarrative(content, { parts: ["spring"] }), []);
  assert.deepEqual(validateNarrative(content), ["chapter before block 0 en: missing text"]);
});

test("a translation with a different marker set fails", () => {
  const content = fixture();
  const chapter = content.chapters[1];
  chapter.notes.b = structuredClone(chapter.notes.a);
  chapter.blocks[0].text.es += " {b}";
  assert.deepEqual(validate(content), ["chapter war block 0 es: different notes across languages"]);
});

test("unselected parts still need valid titles and chapter assignments", () => {
  const content = narrativeFixture();
  const part = content.parts[1];
  delete part.teaser;
  delete part.opening;
  delete part.bridge;
  assert.deepEqual(validateNarrative(content, { parts: ["spring"] }), []);
  assert.deepEqual(validateNarrative(content), [
    ...LANGS.map((lang) => `parts.json part owners teaser ${lang}: missing text`),
    "parts.json part owners opening: expected an array",
    "parts.json part owners bridge: expected an array",
  ]);

  part.title.en += " 1891";
  part.chapters = [];
  assert.deepEqual(validateNarrative(content, { parts: ["spring"] }), [
    "parts.json part owners title en: contains a digit",
    "parts.json: chapter before is in no part",
  ]);
});

test("part opening and bridge blocks may include cited paragraphs", () => {
  const content = narrativeFixture();
  const [chapter] = content.chapters;
  const [part] = content.parts;
  part.notes = structuredClone(chapter.notes);
  part.bridge.push(structuredClone(chapter.blocks[0]));
  assert.deepEqual(validateNarrative(content), []);

  part.bridge[1].text.es = "Sin nota.";
  assert.deepEqual(validateNarrative(content), ["parts.json part spring bridge block 1 es: no note"]);
});

test("overview description follows narration rules", () => {
  const content = narrativeFixture();
  content.overview.description.en += " 1891";
  content.overview.description.es += " {a}";
  assert.deepEqual(validateNarrative(content), [
    "overview.json description en: narration contains a digit",
    "overview.json description es: narration may not cite a note",
  ]);
});

test("timeline years still need a cited fact when English is skipped", () => {
  const content = narrativeFixture();
  content.overview.timeline[0].year = "1892";
  assert.deepEqual(validateNarrative(content, { langs: ["ca"] }), [
    "overview.json timeline 0: year 1892 appears in no cited fact",
  ]);
});

import { citedOpening } from "./history-fixture.mjs";

test("part citations use their own notes and locate errors in the opening and bridge", () => {
  const content = citedOpening();
  const part = content.parts[0];
  assert.deepEqual(validateHistory(content), []);
  part.opening[0].text = { en: "Missing {b}" };
  part.bridge.push({ type: "p", text: { en: "Missing {b}" } });
  assert.deepEqual(validateHistory(content, { langs: ["en"] }), [
    "parts.json part spring opening block 0 en: unknown note b",
    "parts.json part spring bridge block 1 en: unknown note b",
    "parts.json part spring note a: never cited",
  ]);
});

test("a part id cannot collide with a chapter id", () => {
  const content = narrativeFixture();
  content.parts[0].id = "valley";
  assert.deepEqual(validateHistory(content), ["parts.json part valley: id is a chapter id"]);
});
