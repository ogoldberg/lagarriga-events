import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { loadHistory } from "../history/lib/load.mjs";
import { renderHistory } from "../history/lib/render.mjs";
import { LANGS, validateHistory } from "../history/lib/validate.mjs";

const dir = fileURLToPath(new URL("./fixtures/history/", import.meta.url));
const build = fileURLToPath(new URL("../scripts/build-history.mjs", import.meta.url));
const pageStyle = new URL("../history/page.css", import.meta.url);
const pageScript = new URL("../history/page.js", import.meta.url);
const fixture = () => loadHistory(dir, join(dir, "facts.json"));

const render = (content = fixture()) => renderHistory(content);

function section(html, id) {
  return html.match(new RegExp(`<section class="chapter" id="${id}">([\\s\\S]*?)</section>`))?.[1] ?? "";
}

test("every internal link resolves", () => {
  const html = render();
  const ids = Array.from(html.matchAll(/\bid="([^"]+)"/g), (match) => match[1]);
  const targets = Array.from(html.matchAll(/href="#([^"]+)"/g), (match) => match[1]);
  assert.ok(targets.length > 0);
  assert.equal(new Set(ids).size, ids.length);
  for (const target of targets) assert.ok(ids.includes(target), `missing anchor #${target}`);
});

test("the SVG gradient does not collide with a chapter named sky", () => {
  const content = fixture();
  content.chapters[1].id = "sky";
  assert.deepEqual(validateHistory(content, { imageExists: (file) => existsSync(join(dir, "img", file)) }), []);

  const html = render(content);
  assert.match(html, /<section class="chapter" id="sky">/);
  const ids = Array.from(html.matchAll(/\bid="([^"]+)"/g), (match) => match[1]);
  assert.equal(new Set(ids).size, ids.length);
  const gradient = html.match(/<linearGradient id="([^"]+)"/)?.[1];
  assert.ok(gradient);
  assert.ok(html.includes(`fill="url(#${gradient})"`));
});

test("each chapter is a section with its anchor and three titles", () => {
  const war = section(render(), "war");
  assert.match(war, /<h2 data-lang="en" lang="en">The Civil War<\/h2>/);
  assert.match(war, /<h2 data-lang="ca" lang="ca">La Guerra Civil<\/h2>/);
  assert.match(war, /<h2 data-lang="es" lang="es">La Guerra Civil<\/h2>/);
});

test("overview timeline and chapter table of contents precede chapters", () => {
  const html = render();
  const overview = section(html, "overview");
  assert.match(overview, /<ol class="timeline">\s*<li data-lang="en" lang="en"><a href="#before">1961<\/a> First excavations at Can Terrers <sup class="nref"><a href="#overview-n1">1<\/a>/);
  assert.match(html, /<\/section>\s*<nav[\s\S]*?<a href="#before">Before the town<\/a>[\s\S]*?<a href="#war">The Civil War<\/a>[\s\S]*?<\/nav>\s*<section class="chapter" id="before">/);
});

test("overview numbers intro, block and timeline notes in page order in every language", () => {
  const content = fixture();
  const { overview } = content;
  overview.notes.b = structuredClone(overview.notes.a);
  overview.notes.c = {
    ...overview.notes.a,
    locator: { en: "Timeline locator", ca: "Referència cronològica", es: "Referencia cronológica" },
  };
  const intro = { en: "Intro", ca: "Introducció", es: "Introducción" };
  overview.intro = { en: "Intro {b}", ca: "Introducció {b}", es: "Introducción {b}" };
  overview.timeline[0].text = { en: "Timeline {c}", ca: "Cronologia {c}", es: "Cronología {c}" };

  const rendered = section(render(content), "overview");
  const timeline = rendered.match(/<ol class="timeline">([\s\S]*?)<\/ol>/)?.[1] ?? "";
  for (const [lang, text] of Object.entries(intro)) {
    assert.match(rendered, new RegExp(`<p data-lang="${lang}" lang="${lang}">${text} <sup class="nref"><a href="#overview-n1">1</a>`));
    assert.match(rendered, new RegExp(`<p data-lang="${lang}" lang="${lang}">[^\\n]*<a href="#overview-n2">2</a>`));
    assert.match(timeline, new RegExp(`<li data-lang="${lang}" lang="${lang}">[^\\n]*<a href="#overview-n3">3</a>`));
  }
  assert.match(rendered, /<ol class="notes">\s*<li id="overview-n1">[^\n]*\n<li id="overview-n2">[^\n]*\n<li id="overview-n3">[^\n]*Timeline locator[^\n]*Referència cronològica[^\n]*Referencia cronológica/);
});

test("numbers notes by first appearance in English", () => {
  const content = fixture();
  const war = content.chapters[1];
  war.notes.b = { ...content.chapters[0].notes.a };
  war.blocks[0].text = { en: "A {b} B {a}", ca: "A {a} B {b}", es: "A {a} B {b}" };
  const rendered = section(render(content), "war");
  assert.match(rendered, /<p data-lang="en" lang="en">A <sup class="nref"><a href="#war-n1">1<\/a><\/sup> B <sup class="nref"><a href="#war-n2">2<\/a>/);
  assert.match(rendered, /<p data-lang="ca" lang="ca">A <sup class="nref"><a href="#war-n2">2<\/a><\/sup> B <sup class="nref"><a href="#war-n1">1<\/a>/);
  assert.match(rendered, /<li id="war-n1">[^\n]*p\. 6[^\n]*href="#src-crat2022"/);
});

test("reuses one number for a repeated note", () => {
  const content = fixture();
  const war = content.chapters[1];
  war.blocks.push(structuredClone(war.blocks[0]));
  const rendered = section(render(content), "war");
  assert.equal(rendered.match(/id="war-n1"/g)?.length, 1);
  for (const lang of ["en", "ca", "es"]) {
    assert.equal(rendered.match(new RegExp(`<p data-lang="${lang}"[^\\n]*href="#war-n1"`, "g"))?.length, 2);
  }
});

test("escapes text and attributes", () => {
  const content = fixture();
  content.chapters[1].blocks[0].text.en = "l'Església & <b>Doma</b> {a}";
  content.sources.get("costhuma2024").url =
    "https://cdh.lagarriga.cat/x/14_El%20termalisme%20i%20l%27evoluci%C3%B3.pdf?a=1&b=2";
  content.images.get("doma-tower").alt.en = `"La Doma" & '<tower>'`;
  const html = render(content);
  assert.ok(html.includes("l&#39;Església &amp; &lt;b&gt;Doma&lt;/b&gt;"));
  assert.ok(html.includes('href="https://cdh.lagarriga.cat/x/14_El%20termalisme%20i%20l%27evoluci%C3%B3.pdf?a=1&amp;b=2"'));
  assert.ok(html.includes('alt="&quot;La Doma&quot; &amp; &#39;&lt;tower&gt;&#39;"'));
});

test("italics", () => {
  const content = fixture();
  content.chapters[1].blocks[0].text.en = "*Història de la Garriga* {a}";
  assert.match(render(content), /<em>Història de la Garriga<\/em>/);
});

test("sources list holds only cited sources, sorted by title", () => {
  const content = fixture();
  content.sources = new Map([...content.sources].reverse());
  const html = render(content);
  assert.match(html, /<section id="sources">[\s\S]*id="src-crat2022"[\s\S]*id="src-costhuma2024"/);
  assert.doesNotMatch(html, /src-unused|Uncited fixture source/);
});

test("image credit and alts", () => {
  const html = render();
  assert.match(html, /<img src="\/history\/img\/doma-tower\.jpg" loading="lazy" width="1" height="1" alt="La Doma tower" data-alt-en="La Doma tower" data-alt-ca="Torre de la Doma" data-alt-es="Torre de la Doma"/);
  assert.match(html, /<figcaption>[\s\S]*<span data-lang="ca" lang="ca">Torre de la Doma <sup class="nref"><a href="#before-n1">1<\/a><\/sup><\/span>[\s\S]*Fixture author, <a href="https:\/\/creativecommons.org\/licenses\/by-sa\/4.0\/">CC BY-SA 4.0<\/a>, <a href="https:\/\/example.com\/doma-tower" data-lang="en" lang="en">source<\/a>[\s\S]*<\/figcaption>/);
  assert.match(html, /<section id="credits">[\s\S]*Fixture author/);
  assert.match(html, /<section id="credits">[\s\S]*La Doma tower[\s\S]*Torre de la Doma/);
  assert.doesNotMatch(html.match(/<section id="credits">([\s\S]*?)<\/section>/)?.[1] ?? "", /rebuilt|reconstru/);
});

test("heading claims and per-figure captions render cited text", () => {
  const before = section(render(), "before");
  assert.match(before, /<h3 data-lang="en" lang="en">The Roman villa <sup class="nref"><a href="#before-n1">1<\/a><\/sup><\/h3>/);
  assert.match(before, /<figcaption>\s*<span data-lang="en" lang="en">La Doma tower <sup class="nref"><a href="#before-n1">1<\/a><\/sup><\/span>/);
  assert.equal(before.match(/id="before-n1"/g)?.length, 1);
});

test("heading and caption notes", () => {
  const war = section(render(), "war");
  for (const lang of ["en", "ca", "es"]) {
    assert.match(war, new RegExp(`<h3 data-lang="${lang}" lang="${lang}">[^\\n]*href="#war-n1"`));
    assert.match(war, new RegExp(`<span data-lang="${lang}" lang="${lang}">[^\\n]*href="#war-n2"`));
  }
  assert.match(war, /<li id="war-n1">/);
  assert.match(war, /<li id="war-n2">/);
  assert.match(war, /<h3 data-lang="en" lang="en">Daily life<\/h3>/);
  assert.doesNotMatch(war, /Daily life[^<]*<sup class="nref">/);
});

test("a figure without a caption renders its credit only", () => {
  const content = fixture();
  delete content.chapters[1].blocks[3].caption;
  const war = section(render(content), "war");
  assert.match(war, /<figcaption>\s*<div class="credit">Fixture author,/);
  assert.doesNotMatch(war, /<figcaption>\s*<span/);
});

test("deterministic", () => {
  assert.equal(render(), render());
});

test("without JavaScript all three languages show, labelled", () => {
  const html = render();
  assert.match(html, /<html\b[^>]*\blang="en"/);
  assert.doesNotMatch(html.match(/<html\b[^>]*>/)[0], /\bdata-show\b/);

  const css = readFileSync(pageStyle, "utf8");
  const rules = Array.from(css.matchAll(/([^{}]+)\{([^{}]*)\}/g), ([, selectors, declarations]) => ({
    selectors: selectors.split(",").map((selector) => selector.trim()),
    declarations,
  }));
  const hidden = rules
    .filter(({ declarations }) => /\bdisplay\s*:\s*none\b/.test(declarations))
    .flatMap(({ selectors }) => selectors);
  const hiddenTranslations = hidden.filter((selector) => selector.includes("[data-lang"));
  assert.ok(hiddenTranslations.length > 0);
  for (const selector of hiddenTranslations) assert.match(selector, /^html\[data-show=/);
  assert.deepEqual(hidden.filter((selector) => /\.langs\b/.test(selector)), ["html:not([data-show]) .langs"]);

  for (const lang of ["en", "ca", "es"]) {
    assert.ok(html.includes(`<h1 data-lang="${lang}" lang="${lang}">`));
    const label = `html:not([data-show]) [data-lang=${lang}]::before`;
    const labelRules = rules.filter(({ selectors }) => selectors.includes(label));
    assert.ok(labelRules.some(({ declarations }) =>
      new RegExp(`\\bcontent\\s*:\\s*["']${lang.toUpperCase()}["']`).test(declarations)
    ), `missing ${lang.toUpperCase()} label`);
  }
});

function runPage(stored, browserLanguage, writeFails = false, { hash = "", ids = {}, fonts } = {}) {
  const root = { dataset: {}, lang: "en", style: {} };
  const userEvents = {};
  const buttons = ["en", "ca", "es"].map((lang) => ({
    dataset: { l: lang },
    setAttribute(name, value) { this[name] = value; },
    addEventListener(event, callback) { this[event] = callback; },
  }));
  const alts = {
    "data-alt-en": "La Doma tower",
    "data-alt-ca": "Torre de la Doma",
    "data-alt-es": "Torre de La Doma",
  };
  const img = { alt: alts["data-alt-en"], getAttribute: (name) => alts[name] };
  const titles = { en: "History of La Garriga", ca: "Història de la Garriga", es: "Historia de La Garriga" };
  const document = {
    documentElement: root,
    title: titles.en,
    querySelector: (selector) => ({ textContent: titles[selector.match(/"([^"]+)"/)[1]] }),
    getElementById: (id) => ids[id] ?? null,
    fonts,
    querySelectorAll: (selector) => ({
      ".langs button": buttons,
      "img[data-alt-en]": [img],
    })[selector],
  };
  const saved = [];
  const captured = [];
  const posthog = { capture: (...args) => captured.push(args) };
  const location = { hash };

  runInNewContext(readFileSync(pageScript, "utf8"), {
    document,
    navigator: { language: browserLanguage },
    localStorage: {
      getItem(key) {
        assert.equal(key, "lge.lang");
        if (stored instanceof Error) throw stored;
        return stored;
      },
      setItem(key, value) {
        if (writeFails) throw new Error("storage blocked");
        saved.push([key, value]);
      },
    },
    location,
    window: { posthog },
    addEventListener(type, callback, options) {
      (userEvents[type] ||= []).push(callback);
      assert.equal(options?.passive, true, `${type} listener should be passive`);
    },
  });

  const userDoes = (type) => (userEvents[type] || []).forEach((callback) => callback({ type }));
  return { root, buttons, img, saved, captured, document, location, userEvents, userDoes };
}

test("page.js sets data-show on load", () => {
  assert.equal(runPage("ca", "es-ES").root.dataset.show, "ca");
  assert.equal(runPage(null, "es-ES").root.dataset.show, "es");
});

test("language script survives bad storage", () => {
  for (const [stored, browser, expected] of [
    ["fr", "es-ES", "es"],
    [new Error("storage blocked"), "de", "en"],
    ["ca", "en-US", "ca"],
  ]) {
    const { root, buttons } = runPage(stored, browser);
    assert.equal(root.dataset.show, expected);
    assert.equal(root.lang, expected);
    assert.deepEqual(buttons.filter((button) => button["aria-pressed"] === "true").map((button) => button.dataset.l), [expected]);
  }
});

test("language buttons translate alts, store the choice and track the switch", () => {
  const { root, buttons, img, saved, captured, document } = runPage("ca", "en-US");
  assert.equal(document.title, "Història de la Garriga");
  assert.equal(img.alt, "Torre de la Doma");
  buttons[0].click();
  assert.equal(root.lang, "en");
  assert.equal(img.alt, "La Doma tower");
  assert.deepEqual(saved, [["lge.lang", "en"]]);
  assert.equal(captured.length, 1);
  assert.equal(captured[0][0], "language_changed");
  assert.deepEqual({ ...captured[0][1] }, { to: "en", page: "history" });
});

test("blocked storage writes leave the switch working", () => {
  const { root, buttons, img } = runPage("en", "en-US", true);
  buttons[2].click();
  assert.equal(root.dataset.show, "es");
  assert.equal(img.alt, "Torre de La Doma");
});

// Deep links: web fonts that arrive after the browser's jump to #anchor reflow the text above it.
function deferred() {
  let resolve;
  const promise = new Promise((r) => { resolve = r; });
  return { promise, resolve };
}
const anchorTarget = () => {
  const el = { calls: [] };
  el.scrollIntoView = (options) => el.calls.push(options);
  return el;
};

test("a deep link is scrolled to again once the web fonts are ready", async () => {
  const war = anchorTarget();
  const ready = deferred();
  const { root } = runPage("en", "en-US", false, { hash: "#war", ids: { war }, fonts: { ready: ready.promise } });
  assert.deepEqual(war.calls, [], "must wait for the fonts");
  assert.equal(root.style.scrollBehavior, "auto", "the browser's own jump to the anchor must not animate");
  ready.resolve();
  await ready.promise;
  await new Promise((r) => setImmediate(r));
  assert.equal(war.calls.length, 1);
  assert.deepEqual({ ...war.calls[0] }, { block: "start", behavior: "instant" });
  assert.equal(root.style.scrollBehavior, "", "smooth scrolling comes back for in-page links");
});

test("a deep link is left alone once the visitor scrolls or acts", async () => {
  for (const type of ["wheel", "touchstart", "keydown", "pointerdown"]) {
    const war = anchorTarget();
    const ready = deferred();
    const page = runPage("en", "en-US", false, { hash: "#war", ids: { war }, fonts: { ready: ready.promise } });
    assert.ok(page.userEvents[type]?.length, `listens for ${type}`);
    page.userDoes(type);
    ready.resolve();
    await ready.promise;
    await new Promise((r) => setImmediate(r));
    assert.deepEqual(war.calls, [], `no jump back after ${type}`);
    assert.equal(page.root.style.scrollBehavior, "");
  }
});

test("a fragment change before the fonts are ready cancels the re-scroll", async () => {
  // A click that comes without a pointer or key event (a programmatic or assistive click on the
  // in-page link to #memory) changes the fragment while the fonts are still loading.
  for (const fireHashchange of [true, false]) {
    const war = anchorTarget();
    const memory = anchorTarget();
    const ready = deferred();
    const page = runPage("en", "en-US", false, { hash: "#war", ids: { war, memory }, fonts: { ready: ready.promise } });
    page.userDoes("click");
    page.location.hash = "#memory";
    if (fireHashchange) {
      assert.ok(page.userEvents.hashchange?.length, "listens for hashchange");
      page.userDoes("hashchange");
    }
    ready.resolve();
    await ready.promise;
    await new Promise((r) => setImmediate(r));
    const how = fireHashchange ? "with hashchange" : "hash change alone";
    assert.deepEqual(war.calls, [], `no jump back to #war (${how})`);
    assert.deepEqual(memory.calls, [], `the browser already took the visitor to #memory (${how})`);
    assert.equal(page.root.style.scrollBehavior, "", `smooth scrolling comes back (${how})`);
  }
});

test("no hash, an unknown hash or no font API: nothing to re-scroll", async () => {
  const war = anchorTarget();
  const ready = deferred();
  const pages = [
    runPage("en", "en-US", false, { hash: "", ids: { war }, fonts: { ready: ready.promise } }),
    runPage("en", "en-US", false, { hash: "#nowhere", ids: { war }, fonts: { ready: ready.promise } }),
    runPage("en", "en-US", false, { hash: "#war", ids: { war } }),
  ];
  for (const page of pages) assert.equal(page.root.style.scrollBehavior, undefined);
  ready.resolve();
  await ready.promise;
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(war.calls, []);
});

test("a percent-encoded hash finds its element", async () => {
  const el = anchorTarget();
  const ready = deferred();
  runPage("en", "en-US", false, { hash: "#guerra%20civil", ids: { "guerra civil": el }, fonts: { ready: ready.promise } });
  ready.resolve();
  await ready.promise;
  await new Promise((r) => setImmediate(r));
  assert.equal(el.calls.length, 1);
});

test("the page loads web fonts without a late swap and re-scrolls deep links", () => {
  const html = render();
  const fontLinks = [...html.matchAll(/<link href="(https:\/\/fonts\.googleapis\.com\/css2\?[^"]+)" rel="stylesheet">/g)].map((m) => m[1]);
  assert.equal(fontLinks.length, 1);
  assert.match(fontLinks[0], /&amp;display=optional$/, "font-display: optional, so a late font never reflows the page");
  assert.doesNotMatch(html, /display=swap/);
  assert.match(html, /document\.fonts\.ready/);
  for (const type of ["wheel", "touchstart", "keydown", "pointerdown"]) assert.ok(html.includes(`"${type}"`), `guard on ${type}`);
});

test("build refuses invalid content", (t) => {
  const scratch = mkdtempSync(join(tmpdir(), "history-render-"));
  t.after(() => rmSync(scratch, { recursive: true, force: true }));
  const copied = join(scratch, "content");
  cpSync(dir, copied, { recursive: true });
  const sourcesPath = join(copied, "sources.json");
  const sources = JSON.parse(readFileSync(sourcesPath, "utf8"));
  delete sources[0].title;
  sources[1].url = "http://example.com";
  writeFileSync(sourcesPath, JSON.stringify(sources));

  const out = join(scratch, "history.html");
  const result = spawnSync(process.execPath, [
    build, "--content", copied, "--facts", join(copied, "facts.json"), "--out", out,
  ], { encoding: "utf8" });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /sources\.json.*crat2022.*title/);
  assert.match(result.stderr, /sources\.json.*costhuma2024.*https/);
  assert.equal(existsSync(out), false);

  writeFileSync(out, "existing output");
  const retry = spawnSync(process.execPath, [
    build, "--content", copied, "--facts", join(copied, "facts.json"), "--out", out,
  ], { encoding: "utf8" });
  assert.equal(retry.status, 1);
  assert.equal(readFileSync(out, "utf8"), "existing output");
});

// Issue #12: page.js runs at the end of the body, so on a slow load all three languages would show
// until it ran. A small script in <head> picks the language before the body is drawn.
function runHeadScript(html, stored, browserLanguage) {
  const head = html.slice(0, html.indexOf("</head>"));
  const scripts = Array.from(head.matchAll(/<script>([\s\S]*?)<\/script>/g), (match) => match[1]);
  const code = scripts.find((script) => script.includes("lge.lang"));
  assert.ok(code, "no language script in <head>");
  const root = { dataset: {}, lang: "en" };
  runInNewContext(code, {
    document: { documentElement: root },
    navigator: { language: browserLanguage },
    localStorage: {
      getItem(key) {
        assert.equal(key, "lge.lang");
        if (stored instanceof Error) throw stored;
        return stored;
      },
    },
  });
  return root;
}

test("a script in <head> sets data-show before the body is drawn, as page.js would", () => {
  const html = render();
  const head = html.slice(0, html.indexOf("</head>"));
  assert.ok(head.indexOf("lge.lang") < head.indexOf("<style>"), "the language script should come before the styles");
  for (const [stored, browser] of [
    ["ca", "es-ES"],
    [null, "es-ES"],
    ["fr", "es-ES"],
    [new Error("storage blocked"), "de"],
    [null, undefined],
    ["ca", "en-US"],
    ["en", "ca-ES"],
    [null, "CA"],
    [null, ""],
  ]) {
    const early = runHeadScript(html, stored, browser);
    const late = runPage(stored, browser).root;
    assert.equal(early.dataset.show, late.dataset.show, `stored ${stored}, browser ${browser}`);
    assert.equal(early.lang, late.lang, `stored ${stored}, browser ${browser}`);
  }
});

test("the head script knows the same languages the page renders", () => {
  const code = readFileSync(new URL("../history/head.js", import.meta.url), "utf8");
  assert.deepEqual(JSON.parse(code.match(/const langs = (\[[^\]]*\])/)[1]), [...LANGS]);
});
