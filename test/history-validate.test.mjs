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
