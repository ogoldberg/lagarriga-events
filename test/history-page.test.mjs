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
