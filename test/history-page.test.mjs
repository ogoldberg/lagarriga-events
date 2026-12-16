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

test("public/history.html is up to date", () => {
  const page = readFileSync(join(root, "public/history.html"), "utf8");
  assert.equal(page, renderHistory(content()), "run: node scripts/build-history.mjs");
});

test("the real content is valid", () => {
  const errors = validateHistory(content(), {
    imageExists: (file) => existsSync(join(root, "public/history/img", file)),
  });
  assert.deepEqual(errors, []);
});

// A small stand-in for the browser DOM: enough to run public/index.html's real inline script,
// with real nodes for every [data-i] element in the page so render() writes their labels.
function loadEventsPage(navLang) {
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
    window: {},
    navigator: { language: navLang },
    location: { search: "", origin: "https://agendalagarriga.org", pathname: "/" },
    localStorage: { getItem: () => null, setItem() {} },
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
  return { historyLink, clickLang, documentElement: document.documentElement };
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
