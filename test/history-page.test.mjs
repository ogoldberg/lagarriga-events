// The real history content: valid, generated page up to date, and linked from the events page.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { loadHistory } from "../history/lib/load.mjs";
import { renderHistory } from "../history/lib/render.mjs";
import { validateHistory } from "../history/lib/validate.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const content = () => loadHistory(join(root, "history/content"), join(root, "docs/history/facts.json"));

test("the real content is valid", () => {
  const errors = validateHistory(content(), {
    imageExists: (file) => existsSync(join(root, "public/history/img", file)),
  });
  assert.deepEqual(errors, []);
});

// A small stand-in for the browser DOM: enough to run public/index.html's real inline script,
// with real nodes for every [data-i] element in the page so render() writes their labels.
function loadEventsPage(navLang, saved = {}, events = null) {
  const html = readFileSync(join(root, "public/index.html"), "utf8");
  const start = html.indexOf("<script>\n{\nconst CAL_ID");
  assert.ok(start > 0, "main page script not found");
  const code = html.slice(html.indexOf("{", start), html.indexOf("</script>", start));
  const body = html.slice(html.indexOf("<body>"));
  const attr = (attrs, name) => (attrs.match(new RegExp(`\\s${name}="([^"]*)"`)) || [])[1] ?? null;
  const labelled = [...body.matchAll(/<(\w+)((?:\s[\w-]+(?:="[^"]*")?)*)\s*>([^<]*)/g)]
    .filter((m) => attr(m[2], "data-i"))
    .map(([, tag, attrs, text]) => ({
      tagName: tag.toUpperCase(),
      textContent: text,
      className: attr(attrs, "class") || "",
      dataset: { i: attr(attrs, "data-i") },
      getAttribute: (name) => attr(attrs, name),
      addEventListener() {},
    }));
  const langButtons = ["en", "ca", "es"].map((l) => ({ dataset: { l }, setAttribute() {} }));
  const listeners = {};
  const stub = (sel) => ({
    innerHTML: "", textContent: "", value: "", checked: false, hidden: false,
    options: [{ textContent: "" }],
    elements: new Proxy({}, { get: () => ({ value: "" }) }),
    setAttribute() {}, showModal() {}, close() {},
    addEventListener(type, fn) { (listeners[sel] ||= []).push({ type, fn }); },
  });
  const els = {};
  const document = {
    documentElement: {},
    addEventListener() {},
    querySelector: (sel) => (els[sel] ||= stub(sel)),
    querySelectorAll: (sel) =>
      sel === "[data-i]" ? labelled : sel === ".langs button" ? langButtons : [],
  };
  vm.runInNewContext(code, {
    document,
    window: events ? {__SNAPSHOT__: {events, updated:"2026-12-14T12:00Z"}} : {},
    Date: class extends Date {
      constructor(...args) { super(...(args.length ? args : ["2026-12-14T12:00Z"])); }
    },
    navigator: { language: navLang },
    location: { search: "", origin: "https://agendalagarriga.org", pathname: "/" },
    localStorage: { getItem: k => saved[k] ?? null, setItem() {} },
    fetch: () => new Promise(() => {}),
    URLSearchParams,
    HTMLDetailsElement: class {},
  });
  const historyLink = labelled.find((n) => n.dataset.i === "historyLink");
  assert.ok(historyLink, "no [data-i=historyLink] element on the events page");
  const clickLang = (l) => {
    const handlers = (listeners[".langs"] || []).filter((h) => h.type === "click");
    assert.ok(handlers.length, "no language switch handler");
    const target = { closest: (sel) => (sel === "[data-l]" ? langButtons.find((b) => b.dataset.l === l) : null) };
    handlers.forEach((h) => h.fn({ target }));
  };
  return { els, historyLink, clickLang, documentElement: document.documentElement };
}

const HISTORY_LABEL = {
  en: "History of La Garriga",
  ca: "Història de la Garriga",
  es: "Historia de La Garriga",
};

test("the events page renders the /history link in the visitor's language", () => {
  for (const lang of ["en", "ca", "es"]) {
    const page = loadEventsPage(lang);
    assert.equal(page.documentElement.lang, lang);
    assert.equal(page.historyLink.tagName, "A");
    assert.equal(page.historyLink.getAttribute("href"), "/history", `href in ${lang}`);
    assert.equal(page.historyLink.textContent, HISTORY_LABEL[lang], `label on load in ${lang}`);
  }
});

test("switching language on the events page relabels the /history link", () => {
  const page = loadEventsPage("en");
  for (const lang of ["ca", "es", "en", "es", "ca"]) {
    page.clickLang(lang);
    assert.equal(page.documentElement.lang, lang);
    assert.equal(page.historyLink.textContent, HISTORY_LABEL[lang], `label after switching to ${lang}`);
    assert.equal(page.historyLink.getAttribute("href"), "/history", `href after switching to ${lang}`);
  }
});

import * as renderer from "../history/lib/render.mjs";
import { siteFixture, springOnly } from "./history-fixture.mjs";

test("v1-note-anchors.json matches what history/content numbers", () => {
  const expected = renderer.v1NoteAnchors(content());
  const table = JSON.parse(readFileSync(join(root, "history/narrative/v1-note-anchors.json"), "utf8"));
  assert.deepEqual(table, expected);
  const ids = [...renderHistory(content()).matchAll(/<li id="([^"]+-n\d+)">/g)].map(([, id]) => id);
  assert.deepEqual(Object.keys(table).sort(), ids.sort());
});

function loadNarrative({ stored, language, hash = "", langs = ["en", "ca", "es"] }) {
  const fixture = springOnly(siteFixture());
  if (langs.length === 1) fixture.chapters[0].blocks[0].text = { en: "English only {a}" };
  const html = renderer.renderSite(fixture, { parts: ["spring"], langs }).get("history/spring.html");
  const attr = (name) => html.match(new RegExp(name + '="([^"]+)"'))?.[1];
  const dataset = { langs: attr("data-langs"), page: attr("data-page") };
  const scrolls = [], writes = [], changes = [];
  const target = (id) => ({ scrollIntoView: () => scrolls.push(id) });
  const buttons = langs.map((l) => ({
    dataset: { l }, setAttribute() {}, addEventListener(event, handler) { this[event] = handler; },
  }));
  const description = { getAttribute: attr };
  const document = {
    documentElement: { dataset, style: {} },
    querySelectorAll: (s) => s === ".langs button" ? buttons : [],
    querySelector(s) {
      if (s.startsWith("meta")) return description;
      const lang = s.match(/data-lang="(\w+)"/)[1];
      return { ...target("heading"), textContent: fixture.parts[0].title[lang] };
    },
    getElementById: (id) => html.includes('id="' + id + '"') ? target(id) : null,
  };
  const context = vm.createContext({
    document, navigator: { language }, location: { hash },
    window: { posthog: { capture: (_, event) => changes.push(event) } },
    localStorage: {
      getItem(key) { assert.equal(key, "lge.lang"); if (stored instanceof Error) throw stored; return stored; },
      setItem(key, value) { writes.push([key, value]); stored = value; },
    },
  });
  const run = (file) => vm.runInContext(readFileSync(join(root, "history", file), "utf8"), context);
  run("head.js");
  const before = [dataset.show, document.documentElement.lang];
  run("narrative-page.js");
  return { before, dataset, document, buttons, description, changes, stored, writes, scrolls };
}

for (const [name, stored, language, expected] of [
  ["picks the stored language", "es", "ca-ES", "es"],
  ["ignores invalid stored language", "de", "ca-ES", "ca"],
  ["survives throwing storage", new Error("blocked"), "es", "es"],
  ["falls back to English", null, "de-DE", "en"],
]) {
  test("head script " + name, () => {
    const page = loadNarrative({ stored, language });
    assert.deepEqual(page.before, [expected, expected]);
    assert.equal(page.dataset.show, expected);
    assert.deepEqual(page.writes, []);
  });
}

test("an English-only draft stays visible with stored Catalan", () => {
  const page = loadNarrative({ stored: "ca", language: "ca-ES", langs: ["en"] });
  assert.deepEqual(page.before, ["en", "en"]);
  assert.equal(page.dataset.show, "en");
  assert.equal(page.document.title, "The spring");
  assert.equal(page.description.content, "Follow the spring.");
  assert.equal(page.stored, "ca");
  assert.deepEqual(page.writes, []);
});

test("switching updates the title, description, stored choice and analytics page", () => {
  const page = loadNarrative({ stored: "en" });
  page.buttons[1].click();
  assert.equal(page.document.title, "La font");
  assert.equal(page.description.content, "Seguiu la font.");
  assert.deepEqual(page.writes, [["lge.lang", "ca"]]);
  assert.equal(page.changes[0].page, "history/spring");
});

test("a missing note falls back to its chapter or the current part heading", () => {
  assert.deepEqual(loadNarrative({ hash: "#valley-n9" }).scrolls, ["valley"]);
  assert.deepEqual(loadNarrative({ hash: "#spring-n9" }).scrolls, ["heading"]);
  for (const hash of ["#war-n9", "#valley-n1", "#unknown"]) assert.deepEqual(loadNarrative({ hash }).scrolls, []);
});

import { execFileSync, spawnSync } from "node:child_process";
import { once } from "node:events";
import {
  cpSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readlinkSync, rmSync, symlinkSync, writeFileSync,
} from "node:fs";
import { get } from "node:http";
import { tmpdir } from "node:os";
import { createHash } from "node:crypto";

const manifest = ".history-draft-output";
const json = (file, value) => writeFileSync(file, JSON.stringify(value));
const readJson = (file) => JSON.parse(readFileSync(file, "utf8"));

function snapshot(dir, path = "") {
  const full = join(dir, path);
  const stat = lstatSync(full);
  const value = stat.isSymbolicLink() ? readlinkSync(full)
    : stat.isFile() ? createHash("sha256").update(readFileSync(full)).digest("hex") : null;
  const rows = [[path, stat.size, stat.mtimeMs, value]];
  if (stat.isDirectory()) {
    for (const name of readdirSync(full).sort()) rows.push(...snapshot(dir, join(path, name)));
  }
  return rows;
}

function draftFixture(t, { image = true, scratchRepo = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "history-build-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const repo = scratchRepo ? join(dir, "repo") : root;
  if (scratchRepo) {
    for (const path of ["history", "scripts", "package.json"]) {
      cpSync(join(root, path), join(repo, path), {
        recursive: true,
        // The small test site supplies its own chapters and images alongside the frozen tables.
        filter: (src) => src !== join(root, "history/narrative/chapters")
          && src !== join(root, "history/narrative/additional-images.json"),
      });
    }
    mkdirSync(join(repo, "public"));
  }
  const out = join(dir, "out");
  const input = join(dir, "input");
  const facts = join(input, "facts.json");
  const progress = join(input, "progress.json");
  const imgDir = join(input, "img");
  mkdirSync(out);
  mkdirSync(imgDir, { recursive: true });
  mkdirSync(join(input, "chapters"));
  const site = siteFixture();
  site.chapters[0].blocks[0].text = { en: "English only {a}" };
  if (image) {
    cpSync(join(root, "test/fixtures/history/img"), imgDir, { recursive: true });
    cpSync(join(root, "test/fixtures/history/images.json"), join(input, "images.json"));
    site.chapters[0].blocks.push({ type: "figure", image: "doma-tower" });
  } else json(join(input, "images.json"), []);
  for (const chapter of site.chapters) {
    json(join(input, "chapters", "0" + chapter.order + "-" + chapter.id + ".json"), chapter);
  }
  for (const key of ["parts", "progress", "overview"]) json(join(input, key + ".json"), site[key]);
  for (const key of ["sources", "facts"]) json(join(input, key + ".json"), [...site[key].values()]);
  const run = (dest = out, args = [], defaults = false) => spawnSync(process.execPath, [
    "scripts/build-history.mjs", "--draft", "--out", dest,
    ...defaults ? [] : ["--content", input, "--facts", facts], ...args,
  ], { cwd: repo, encoding: "utf8" });
  function build(...args) {
    const result = run(...args);
    assert.equal(result.status, 0, result.stderr);
    return result.stdout;
  }
  function refused(dest, detail = "") {
    const before = snapshot(dir);
    const result = run(dest);
    assert.equal(result.status, 1, result.stderr);
    assert.ok(result.stderr.includes("refusing --out " + dest + detail), result.stderr);
    assert.deepEqual(snapshot(dir), before);
  }
  return { dir, repo, input, out, imgDir, progress, run, build, refused };
}

test("--progress FILE overrides progress.json", (t) => {
  const { dir, build, out } = draftFixture(t);
  const override = join(dir, "override.json");
  json(override, { parts: ["taken-back"], langs: ["en", "ca", "es"] });
  build(out, ["--progress", override]);
  assert.ok(!existsSync(join(out, "history/spring.html")));
  assert.ok(readFileSync(join(out, "history/taken-back.html"), "utf8").includes('data-langs="en ca es"'));
});

test("draft build carries progress.langs and writes only to --out", (t) => {
  const { build, out, imgDir } = draftFixture(t);
  const before = snapshot(join(root, "public"));
  assert.ok(build().includes(out));
  assert.deepEqual(snapshot(join(root, "public")), before);
  const files = ["history.html", "history/spring.html", "history/sources.html", "history/img/doma-tower.jpg"];
  assert.deepEqual(readJson(join(out, manifest)).sort(), files.sort());
  for (const file of files) assert.ok(existsSync(join(out, file)));
  assert.deepEqual(readFileSync(join(out, files.find((path) => path.endsWith(".jpg")))), readFileSync(join(imgDir, "doma-tower.jpg")));
  const html = readFileSync(join(out, "history/spring.html"), "utf8");
  assert.ok(html.includes('data-langs="en"') && html.includes("English only"));
  assert.ok(!html.includes('data-lang="ca"'));
});

test("draft build refuses a directory it does not own before validation", (t) => {
  const { dir, repo, out, refused, progress } = draftFixture(t, { scratchRepo: true });
  mkdirSync(join(out, "history"));
  writeFileSync(join(out, "notes.txt"), "keep");
  writeFileSync(join(out, "history/keep.json"), "keep");
  symlinkSync(repo, join(dir, "alias"));
  json(progress, { parts: ["sprng"], langs: ["en"] });
  for (const path of [".", "public/x", out, join(dir, "alias"), join(dir, "alias/new/folder")]) refused(path);
});

test("a rebuild removes only what the last build wrote", (t) => {
  const { dir, out, build } = draftFixture(t);
  build();
  const old = join(out, "history/old.html");
  const keep = join(out, "history/keep.json");
  const relative = join(dir, "outside.txt");
  const absolute = join(dir, "absolute.txt");
  for (const file of [old, keep, relative, absolute]) writeFileSync(file, "keep");
  const file = join(out, manifest);
  json(file, [...readJson(file), "history/old.html", "../outside.txt", absolute, "history"]);
  const before = [keep, relative, absolute].map((path) => snapshot(path));
  build();
  assert.ok(!existsSync(old));
  assert.deepEqual([keep, relative, absolute].map((path) => snapshot(path)), before);
});

for (const mode of ["cleanup", "new image", "manifest", "page"]) {
  test("a rebuild refuses a symlink inside its output for " + mode, (t) => {
    const { dir, imgDir, build, out, refused } = draftFixture(t, { image: false });
    build();
    const sibling = join(dir, "sibling");
    mkdirSync(join(sibling, "img"), { recursive: true });
    writeFileSync(join(sibling, "old.html"), "keep");
    const file = join(out, manifest);
    if (mode === "cleanup") {
      json(file, [...readJson(file), "retired/old.html"]);
      symlinkSync(sibling, join(out, "retired"));
      refused(out, ": retired/old.html");
    } else if (mode === "new image") {
      writeFileSync(join(imgDir, "new.jpg"), "new");
      assert.ok(!readJson(file).some((path) => path.startsWith("history/img/")));
      rmSync(join(out, "history/img"), { recursive: true, force: true });
      symlinkSync(join(sibling, "img"), join(out, "history/img"));
      refused(out, ": history/img/new.jpg");
    } else {
      const path = mode === "manifest" ? manifest : "history/spring.html";
      cpSync(join(out, path), join(sibling, "link-target"));
      rmSync(join(out, path));
      symlinkSync(join(sibling, "link-target"), join(out, path));
      refused(out, ": " + path);
    }
  });
}

test("a rebuild refuses to overwrite a file it did not write", (t) => {
  const { out, build, progress, refused } = draftFixture(t);
  build();
  writeFileSync(join(out, "history/taken-back.html"), "unrelated");
  json(progress, { parts: ["spring", "taken-back"], langs: ["en"] });
  refused(out, ": history/taken-back.html exists and the last build did not write it");
});

test("an English-only draft with a figure validates and a missing image writes nothing", (t) => {
  const { dir, imgDir, build, out, run } = draftFixture(t);
  build();
  assert.ok(readFileSync(join(out, "history/spring.html"), "utf8").includes('<img src="/history/img/doma-tower.jpg"'));
  rmSync(join(imgDir, "doma-tower.jpg"));
  const empty = mkdtempSync(join(dir, "empty-"));
  const result = run(empty);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /images.json image doma-tower: missing file doma-tower.jpg/);
  assert.doesNotMatch(result.stderr, /refusing --out/);
  assert.deepEqual(readdirSync(empty), []);
});

test("default draft requires the frozen table and uses public images and shared metadata", (t) => {
  const { repo, input, out, run, build } = draftFixture(t, { scratchRepo: true });
  const narrative = join(repo, "history/narrative");
  const shared = join(repo, "history/content");
  for (const file of ["images.json", "sources.json"]) cpSync(join(input, file), join(shared, file));
  for (const file of ["parts.json", "overview.json", "progress.json", "chapters"]) {
    cpSync(join(input, file), join(narrative, file), { recursive: true });
  }
  cpSync(join(input, "img"), join(repo, "public/history/img"), { recursive: true });
  const args = ["--facts", join(input, "facts.json")];
  build(out, args, true);
  assert.ok(existsSync(join(out, "history/img/doma-tower.jpg")));
  assert.ok(readFileSync(join(out, "history.html"), "utf8").includes('"overview-n1":'));
  rmSync(join(narrative, "v1-note-anchors.json"));
  const before = snapshot(out);
  const result = run(out, args, true);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /v1-note-anchors.json/);
  assert.doesNotMatch(result.stderr, /refusing --out/);
  assert.deepEqual(snapshot(out), before);
});

test("invalid draft languages or parts fail before writing", (t) => {
  const { out, run, progress } = draftFixture(t);
  for (const selection of [{ langs: [] }, { langs: ["ca"] }, { langs: ["en", "de"] },
    { parts: ["sprng"] }, { parts: ["spring", "spring"] }]) {
    json(progress, { parts: ["spring"], langs: ["en"], ...selection });
    const result = run();
    assert.equal(result.status, 1);
    assert.match(result.stderr, /langs|sprng|duplicate part/i);
    assert.doesNotMatch(result.stderr, /refusing --out/);
    assert.deepEqual(readdirSync(out), []);
  }
});

test("preview serves pages, images and routes within the draft only", async (t) => {
  const { dir, out, build, imgDir } = draftFixture(t);
  build();
  writeFileSync(join(dir, "outside.txt"), "outside");
  symlinkSync(join(dir, "outside.txt"), join(out, "outside"));
  writeFileSync(join(out, "package.json"), "must not resolve via ..");
  const { serve } = await import("../scripts/serve-history.mjs");
  const server = serve(out, 0);
  t.after(() => server.close());
  await once(server, "listening");
  const request = (path) => new Promise((resolve, reject) => {
    get({ host: "127.0.0.1", port: server.address().port, path }, (res) => {
      const bytes = [];
      res.on("data", (chunk) => bytes.push(chunk));
      res.on("end", () => resolve({ status: res.statusCode, body: Buffer.concat(bytes) }));
    }).on("error", reject);
  });
  for (const path of ["/history", "/history/spring", "/history/sources"]) {
    const result = await request(path);
    assert.equal(result.status, 200);
    assert.deepEqual(result.body, readFileSync(join(out, path + ".html")));
  }
  const image = await request("/history/img/doma-tower.jpg");
  assert.equal(image.status, 200);
  assert.deepEqual(image.body, readFileSync(join(imgDir, "doma-tower.jpg")));
  for (const path of ["/", "/history/taken-back", "/history/../package.json", "/%2e%2e/outside.txt", "/outside"]) {
    assert.equal((await request(path)).status, 404, path);
  }
});

test("draft refuses a repository alias with different case on case-insensitive volumes", (t) => {
  const { dir, repo, refused } = draftFixture(t, { scratchRepo: true });
  const alias = join(dir, "REPO");
  if (!existsSync(alias) || lstatSync(alias).ino !== lstatSync(repo).ino) return t.skip("case-sensitive volume");
  refused(join(alias, "new-output"));
});

test("draft resolves symlinks before parent segments when checking the output directory", (t) => {
  const { dir, repo, refused } = draftFixture(t, { scratchRepo: true });
  symlinkSync(join(repo, "public"), join(dir, "into-public"));
  refused(join(dir, "into-public") + "/../new-output");
});

test("unknown saved preferences fall back to the browser language and month", () => {
  for (const bad of ["de","constructor","__proto__"]) {
    const {documentElement,els} = loadEventsPage("ca-ES", {"lge.lang":bad,"lge.range":"unknown"});
    assert.equal(documentElement.lang,"ca");
    assert.match(els["#ranges"].innerHTML,/data-r="month" aria-pressed="true"/);
  }
});

test("weekend includes an exhibition through Saturday but excludes one ending Friday", () => {
  const exhibition = {allDay:true,start:"2026-12-13",location:"La Garriga"};
  const {els} = loadEventsPage("en", {"lge.range":"weekend"}, [
    {...exhibition,title:"Ends Friday",id:"a",end:"2026-12-19"},
    {...exhibition,title:"Ends Saturday",id:"b",end:"2026-12-20"}
  ]);
  assert.match(els["#ongoing"].innerHTML,/Ends Saturday/);
  assert.doesNotMatch(els["#ongoing"].innerHTML,/Ends Friday/);
});

test("without scripting each language offers the public feed and the history link", async () => {
  const {CALENDAR_ID} = await import("../api/events.js");
  const html = readFileSync(join(root, "public/index.html"), "utf8");
  const fallback = html.match(/<body>[\s\S]*?<noscript>([\s\S]*?)<\/noscript>/)?.[1] || "";
  for (const lang of ["ca","es","en"]) {
    const section = fallback.match(new RegExp('<section lang="'+lang+'">([\\s\\S]*?)</section>'))?.[1] || "";
    const urls = [...section.matchAll(/href="([^"]+)"/g)].map(m => m[1]);
    assert.ok(urls.includes("/history"), lang);
    assert.ok(urls.includes("https://calendar.google.com/calendar/ical/"+encodeURIComponent(CALENDAR_ID)+"/public/basic.ics"),lang);
  }
});

// Published narrative pages (owner 2026-12-17): English part pages go live alongside v1,
// which stays at /history and links to them. The narrative welcome page is not published.
test("published history files are up to date", async () => {
  const { publishedPages } = await import("../history/lib/publish.mjs");
  const pages = publishedPages(root);
  assert.ok(pages.size > 1, "expected v1 plus narrative pages");
  for (const [file, html] of pages) {
    assert.ok(existsSync(join(root, file)), `${file} missing; run: node scripts/build-history.mjs`);
    assert.equal(readFileSync(join(root, file), "utf8"), html, `${file} stale; run: node scripts/build-history.mjs`);
  }
  const { readdirSync } = await import("node:fs");
  const onDisk = readdirSync(join(root, "public/history")).filter((name) => name.endsWith(".html"))
    .map((name) => `public/history/${name}`);
  assert.deepEqual(onDisk.sort(), [...pages.keys()].filter((file) => file !== "public/history.html").sort(),
    "a page in public/history that the build does not write");
});

test("published narrative pages follow progress.json and never replace v1", async () => {
  const { publishedPages } = await import("../history/lib/publish.mjs");
  const progress = JSON.parse(readFileSync(join(root, "history/narrative/progress.json"), "utf8"));
  const pages = publishedPages(root);
  const expected = ["public/history.html", "public/history/sources.html",
    ...progress.parts.map((id) => `public/history/${id}.html`)];
  assert.deepEqual([...pages.keys()].sort(), expected.sort());
  for (const id of [...progress.parts, "sources"]) {
    const html = pages.get(`public/history/${id}.html`);
    assert.match(html, new RegExp(`data-langs="${progress.langs.join(" ")}"`));
    for (const lang of ["en", "ca", "es"].filter((l) => !progress.langs.includes(l))) {
      assert.doesNotMatch(html, new RegExp(`data-l="${lang}"`), `${id} has a ${lang} button`);
    }
  }
  // v1 stays the page at /history: rendered from history/content, all three languages.
  const v1 = pages.get("public/history.html");
  assert.ok(v1.startsWith(renderHistory(content()).slice(0, 200)));
  assert.match(v1, /data-l="ca"/);
});

test("v1 links to each published part in every language", async () => {
  const { publishedPages } = await import("../history/lib/publish.mjs");
  const progress = JSON.parse(readFileSync(join(root, "history/narrative/progress.json"), "utf8"));
  const v1 = publishedPages(root).get("public/history.html");
  const block = v1.match(/<aside class="new-pages">[\s\S]*?<\/aside>/)?.[0];
  assert.ok(block, "v1 has no new-pages block");
  for (const id of progress.parts) {
    for (const lang of ["en", "ca", "es"]) {
      assert.match(block, new RegExp(`<a href="/history/${id}" data-lang="${lang}"`), `${id} ${lang}`);
    }
  }
});

test("the published sources page lists exactly the sources cited on published part pages", async () => {
  const { publishedPages } = await import("../history/lib/publish.mjs");
  const pages = publishedPages(root);
  const cited = new Set();
  for (const [file, html] of pages) {
    if (file === "public/history.html" || file === "public/history/sources.html") continue;
    for (const [, id] of html.matchAll(/href="\/history\/sources#src-([^"]+)"/g)) cited.add(id);
  }
  const listed = [...pages.get("public/history/sources.html").matchAll(/<li id="src-([^"]+)"/g)].map(([, id]) => id);
  assert.ok(cited.size > 0);
  assert.deepEqual([...new Set(listed)].sort(), [...cited].sort());
});

// The default build publishes only when every published page has a current report.
test("the publish build refuses stale reports and writes nothing", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "history-publish-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const path of ["history", "scripts", "docs/history/facts.json", "docs/history/additional-sources.json",
    "public/history.html", "public/history", "package.json"]) {
    if (existsSync(join(root, path))) cpSync(join(root, path), join(dir, path), { recursive: true });
  }
  const git = (...args) => execFileSync("git", args, { cwd: dir, encoding: "utf8" }).trim();
  const commit = () => {
    git("add", ".");
    git("-c", "user.name=Test", "-c", "user.email=test@example.com", "-c", "commit.gpgsign=false", "commit", "-qm", "snapshot");
    return git("rev-parse", "HEAD");
  };
  git("init", "-q");
  const base = commit();
  mkdirSync(join(dir, "docs/history/verification"), { recursive: true });
  for (const page of ["spring", "water", "sources"]) {
    writeFileSync(join(dir, `docs/history/verification/narrative-${page}-en.md`),
      `Checked at: ${base}\nPages: history/${page}\nLanguages: en\n`);
  }
  commit();
  const build = () => spawnSync(process.execPath, ["scripts/build-history.mjs"], { cwd: dir, encoding: "utf8" });
  const fresh = build();
  assert.equal(fresh.status, 0, fresh.stderr);
  assert.match(fresh.stdout, /public\/history\/water\.html/);
  writeFileSync(join(dir, "history/lib/render.mjs"), "\n// changed\n", { flag: "a" });
  rmSync(join(dir, "public/history/water.html"));
  const before = snapshot(join(dir, "public"));
  const stale = build();
  assert.equal(stale.status, 1);
  assert.match(stale.stderr, /verification reports are not current/);
  assert.deepEqual(snapshot(join(dir, "public")), before, "a refused build wrote files");
});

test("the publish build refuses options it would ignore and writes nothing", () => {
  const before = snapshot(join(root, "public"));
  for (const args of [["--content", "history/content"], ["--facts", "docs/history/facts.json"],
    ["--progress", "history/narrative/progress.json"], ["--progress", "x.json", "--out", join(tmpdir(), "v1.html")]]) {
    const result = spawnSync(process.execPath, ["scripts/build-history.mjs", ...args], { cwd: root, encoding: "utf8" });
    assert.equal(result.status, 1, args.join(" "));
    assert.match(result.stderr, /only with --draft|needs --out/, args.join(" "));
  }
  assert.deepEqual(snapshot(join(root, "public")), before);
});

test("the v1 --out build refuses a file inside the repository and writes nothing", (t) => {
  const link = mkdtempSync(join(tmpdir(), "v1-out-link-"));
  t.after(() => rmSync(link, { recursive: true, force: true }));
  symlinkSync(join(root, "public"), join(link, "pub"));
  const before = snapshot(join(root, "public"));
  for (const out of ["public/history.html", join(root, "public/history.html"),
    join(root, "new-dir/history.html"), join(link, "pub/history.html")]) {
    const result = spawnSync(process.execPath, ["scripts/build-history.mjs", "--out", out], { cwd: root, encoding: "utf8" });
    assert.equal(result.status, 1, out);
    assert.ok(result.stderr.includes("refusing --out " + out + ": inside repository"), result.stderr);
  }
  assert.deepEqual(snapshot(join(root, "public")), before);
  assert.equal(existsSync(join(root, "new-dir")), false);
});

test("the v1 --out build refuses a directory spelling and creates nothing", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "v1-out-dir-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const out of [dir + "/missing/", dir + "/missing/.", dir + "/missing/..", dir]) {
    const result = spawnSync(process.execPath, ["scripts/build-history.mjs", "--out", out], { cwd: root, encoding: "utf8" });
    assert.equal(result.status, 1, out);
    assert.ok(result.stderr.includes("refusing --out " + out + ": names a directory"), result.stderr);
  }
  assert.deepEqual(readdirSync(dir), []);
});

test("renderHistory without new pages has no new-pages block", () => {
  assert.doesNotMatch(renderHistory(content()), /new-pages/);
});
