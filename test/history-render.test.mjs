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
  const langs = html.match(/<html [^>]*data-langs="([^"]+)"/)[1];
  const root = { dataset: { langs }, lang: "en" };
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
  assert.deepEqual(render().match(/<html [^>]*data-langs="([^"]+)"/)[1].split(" "), [...LANGS]);
});

import * as renderer from "../history/lib/render.mjs";
import { siteFixture, springOnly, citedOpening, translated } from "./history-fixture.mjs";

const site = (content = siteFixture(), options) => renderer.renderSite(content, options);
const welcome = "history.html";
const spring = "history/spring.html";
const taken = "history/taken-back.html";
const sources = "history/sources.html";

function checkSiteLinks(pages) {
  for (const [path, html] of pages) {
    const ids = [...html.matchAll(/ id="([^"]+)"/g)].map(([, id]) => id);
    assert.equal(new Set(ids).size, ids.length, path);
    for (const [, route, fragment] of html.matchAll(/href="(\/history[^"#]*)?(?:#([^"]+))?"/g)) {
      const target = route ? route.slice(1) + ".html" : path;
      assert.ok(pages.has(target), target);
      if (fragment) assert.ok(pages.get(target).includes('id="' + fragment + '"'), target + "#" + fragment);
    }
  }
}

test("renderSite with welcome: false leaves out the welcome page and its sources only", () => {
  // Give the welcome page a source that no part page cites.
  const content = () => {
    const data = siteFixture();
    data.sources.set("welcome-only", { ...data.sources.get("fixture"), id: "welcome-only" });
    data.overview.notes.b.source = "welcome-only";
    return data;
  };
  const all = site(content());
  const parts = site(content(), { welcome: false });
  assert.match(all.get(sources), /<li id="src-welcome-only"/);
  assert.doesNotMatch(parts.get(sources), /src-welcome-only/);
  assert.ok(!parts.has(welcome));
  for (const [path, html] of parts) if (path !== sources) assert.equal(html, all.get(path), path);
  const listed = (html) => [...html.matchAll(/<li id="src-([^"]+)"/g)].map(([, id]) => id);
  const cited = new Set([...parts].filter(([path]) => path !== sources)
    .flatMap(([, html]) => [...html.matchAll(/#src-([^"]+)"/g)].map(([, id]) => id)));
  assert.deepEqual(listed(parts.get(sources)).sort(), [...cited].sort());
});

test("renderSite returns welcome, each part and sources with individual metadata", () => {
  const pages = site();
  assert.deepEqual([...pages.keys()], [welcome, spring, taken, sources]);
  checkSiteLinks(pages);
  assert.ok(pages.get(spring).includes("<title>The spring · History of La Garriga</title>"));
  for (const [path, html] of pages) {
    assert.ok(html.includes('data-page="' + path.slice(0, -5) + '"'));
    assert.ok(/<meta name="description" content="[^"]+"[^>]+data-desc-ca="[^"]+"[^>]+data-desc-es=/.test(html));
    assert.ok(html.includes('href="/history/sources"') || path === sources);
  }
  const content = siteFixture();
  const expected = new Map([
    [welcome, content.overview.description], [spring, content.parts[0].teaser], [taken, content.parts[1].teaser],
  ]);
  for (const [path, description] of expected) {
    const meta = pages.get(path).match(/<meta name="description" content="([^"]*)" data-desc-en="([^"]*)" data-desc-ca="([^"]*)" data-desc-es="([^"]*)">/);
    assert.ok(meta, path);
    assert.deepEqual(meta.slice(1), [description.en, description.en, description.ca, description.es], path);
  }
});

test("part page links chapter notes to the sources page", () => {
  const valley = section(site().get(spring), "valley");
  assert.match(valley, /href="#valley-n1"[\s\S]*id="valley-n1"[\s\S]*href="\/history\/sources#src-fixture"/);
});

test("welcome guide links every chapter into its part and shows teasers", () => {
  const guide = site().get(welcome).match(/<nav[^>]*>[\s\S]*?<\/nav>/)[0];
  for (const route of ["spring", "spring#valley", "spring#before", "taken-back", "taken-back#war"]) {
    assert.ok(guide.includes('href="/history/' + route + '"'), route);
  }
  assert.match(guide, /Follow the spring\.[\s\S]*Look back\./);
});

test("timeline links into part pages after the guide", () => {
  const after = site().get(welcome).split("</nav>")[1];
  assert.match(after, /The long view[\s\S]*href="\/history\/spring#valley">1891[\s\S]*href="\/history\/taken-back#war">1936/);
});

test("part nav has only the available neighbours, welcome and sources", () => {
  const pages = site();
  for (const [path, other, rel, absent] of [[spring, taken, "next", "prev"], [taken, spring, "prev", "next"]]) {
    const nav = pages.get(path).match(/<nav[^>]*>[\s\S]*?<\/nav>/)[0];
    assert.ok(nav.includes('rel="' + rel + '"'));
    assert.ok(!nav.includes('rel="' + absent + '"'));
    for (const route of [other.slice(0, -5), "history", "history/sources"]) assert.ok(nav.includes('href="/' + route + '"'));
  }
});

test("sources page lists exactly the cited sources sorted by title", () => {
  const html = site(citedOpening()).get(sources).split('<section id="sources">')[1];
  assert.deepEqual([...html.matchAll(/id="src-([^"]+)"/g)].map(([, id]) => id), ["crat2022", "costhuma2024", "fixture"]);
});

test("credits list exactly the used images, once each", () => {
  const content = siteFixture();
  content.images = fixture().images;
  content.images.set("unused", { ...content.images.get("doma-tower"), author: "Unused author" });
  for (const chapter of content.chapters) chapter.blocks.push({ type: "figure", image: "doma-tower" });
  const html = site(content).get(sources).split('<section id="credits">')[1];
  assert.equal(html.match(/Fixture author/g)?.length, 1);
  assert.doesNotMatch(html, /Unused author/);
});

test("narration renders per language with class narration", () => {
  const html = site().get(spring);
  for (const lang of ["en", "ca", "es"]) assert.ok(html.includes('<p class="narration" data-lang="' + lang + '"'));
  assert.ok(html.includes(".narration{font-style:italic;color:var(--mute)}"));
});

test("draft parts render only those pages", () => {
  assert.deepEqual([...site(undefined, { parts: ["taken-back"] }).keys()], [welcome, taken, sources]);
});

test("renderSite refuses an unknown or duplicate part even when filtered", () => {
  assert.throws(() => site(undefined, { parts: ["sprng"] }), /sprng/);
  const content = siteFixture();
  content.parts[1].id = "spring";
  assert.throws(() => site(content, { parts: [] }), /spring/);
});

test("a spring-only draft links only to the pages it emits", () => {
  const content = springOnly(siteFixture());
  const options = { parts: ["spring"] };
  assert.deepEqual(validateHistory(content, options), []);
  const pages = site(content, options);
  assert.deepEqual([...pages.keys()], [welcome, spring, sources]);
  checkSiteLinks(pages);
  const html = pages.get(welcome);
  assert.ok(html.includes(">Taken back<"));
  assert.ok(!/Look back|The Civil War/.test(html));
  assert.ok(/<li [^>]+>1936 Civil War /.test(html));
  assert.ok(!/rel="(?:next|prev)"/.test(pages.get(spring)));
  assert.ok(!pages.get(sources).includes("src-costhuma2024"));
});

test("a partial translation build reads no untranslated text of an unrendered part", () => {
  const content = siteFixture();
  content.parts[1].teaser = { en: "Hidden teaser" };
  content.chapters[2].blocks[0].text = { en: "Hidden paragraph {a}" };
  content.chapters[2].title = { en: "Hidden title" };
  const options = { parts: ["spring"] };
  assert.deepEqual(validateHistory(content, options), []);
  for (const html of site(content, options).values()) {
    assert.ok(html.includes('data-langs="en ca es"'));
    assert.ok(!html.includes("Hidden"));
  }
});

test("every page keeps the no-JavaScript labels", () => {
  for (const html of site().values()) {
    assert.ok(!/<html[^>]+data-show/.test(html));
    for (const lang of ["en", "ca", "es"]) assert.ok(html.includes("html:not([data-show]) [data-lang=" + lang + "]::before"));
  }
});

test("welcome notes use welcome-n anchors", () => {
  const html = site().get(welcome);
  assert.ok(html.includes('id="overview"') && html.includes('id="welcome-n1"'));
  assert.ok(!html.includes('id="overview-n1"'));
});

test("an English-only draft renders with langs en", () => {
  const content = springOnly(siteFixture());
  content.chapters[0].blocks[0].text = { en: "English only {a}" };
  content.images = fixture().images;
  content.chapters[0].blocks.push({ type: "figure", image: "doma-tower" });
  const pages = site(content, { parts: ["spring"], langs: ["en"] });
  assert.ok(pages.get(spring).includes("English only"));
  for (const html of pages.values()) {
    assert.ok(/<html [^>]*data-langs="en"/.test(html));
    assert.ok(!/data-lang="(ca|es)"|data-(alt|desc)-(ca|es)=/.test(html));
    assert.deepEqual(html.match(/data-l="[^"]+"/g), ['data-l="en"']);
  }
  const { alt } = content.images.get("doma-tower");
  const img = pages.get(spring).match(/<img [^>]*alt="([^"]*)" data-alt-en="([^"]*)">/);
  assert.ok(img);
  assert.deepEqual(img.slice(1), [alt.en, alt.en]);
});

test("a factual part opening and bridge share numbers and list each note where first cited", () => {
  const content = citedOpening();
  const part = content.parts[0];
  part.notes.b = content.chapters[0].notes.a;
  part.bridge.push({ type: "p", text: translated("Again {a} and {b}") });
  assert.deepEqual(validateHistory(content), []);
  const pages = site(content);
  const html = pages.get(spring);
  const [opening, rest] = html.split('<section class="chapter" id="valley">');
  assert.ok(opening.includes('<a href="#spring-n1">1</a>'));
  assert.ok(/<li id="spring-n1">.*href="\/history\/sources#src-crat2022"/.test(opening));
  assert.ok(!opening.includes('id="spring-n2"'));
  assert.ok(rest.includes('href="#spring-n1"') && rest.includes('<li id="spring-n2">'));
  assert.ok(rest.includes('start="2"'));
  assert.ok(pages.get(sources).includes('id="src-crat2022"'));
  checkSiteLinks(pages);
});

const scriptText = (file) => readFileSync(new URL("../history/" + file, import.meta.url), "utf8").trimEnd();

test("head script runs before body and only the welcome page inlines redirects", () => {
  for (const [path, html] of site()) {
    assert.ok(html.split("</head>")[0].includes(scriptText("head.js")));
    assert.equal(html.includes(scriptText("redirect.js")), path === welcome);
  }
});

test("new pages inline narrative-page.js and v1 still inlines page.js", () => {
  for (const html of site().values()) assert.ok(html.includes(scriptText("narrative-page.js")));
  const v1 = render();
  assert.ok(v1.includes(scriptText("page.js")));
  // v1 also picks the language in <head> (issue #12), but has no redirects or narrative script.
  assert.ok(v1.split("</head>")[0].includes(scriptText("head.js")));
  for (const file of ["redirect.js", "narrative-page.js"]) assert.ok(!v1.includes(scriptText(file)));
});

function mapsFor(content, options) {
  const html = site(content, options).get(welcome);
  const match = html.match(/<script type="application\/json" id="history-links">([\s\S]*?)<\/script>/);
  assert.ok(match, "expected the welcome page's legacy link maps");
  return JSON.parse(match[1]);
}

function redirect(hash, maps) {
  return runInNewContext(scriptText("redirect.js") + "\nhistoryRedirect(hash, maps)", { hash, maps });
}

test("historyRedirect maps every chapter id", () => {
  const groups = {
    spring: ["valley", "before"], owners: ["medieval", "royal"], resort: ["spa", "railway", "modernisme"],
    "taken-back": ["war", "memory"], town: ["industry", "culture", "people", "growth"],
  };
  const maps = { chapterToPart: {}, legacyNotes: {}, citedSources: [] };
  for (const [part, ids] of Object.entries(groups)) {
    for (const id of ids) {
      maps.chapterToPart[id] = part;
      assert.equal(redirect("#" + id, maps), "/history/" + part + "#" + id);
      assert.equal(redirect("#" + id + "-n999", maps), "/history/" + part + "#" + id);
    }
  }
  for (const hash of ["", "#overview", "#welcome-n1", "#unknown", "#constructor"]) assert.equal(redirect(hash, maps), null);
});

test("a reused note number follows the same source and fact set, or its section", () => {
  const content = siteFixture();
  const original = { source: "fixture", facts: ["F-spring", "F-timeline"], locator: translated("original") };
  const other = content.chapters[2].notes.a;
  for (const [id, section, prefix, fallback] of [
    ["war", content.chapters[2], "/history/taken-back#war-n", "/history/taken-back#war"],
    ["overview", content.overview, "/history#welcome-n", "/history#overview"],
  ]) {
    const key = id + "-n1";
    content.v1Anchors = { [key]: { section: id, source: "fixture", facts: ["F-spring", "F-timeline"] } };
    section.notes = {
      a: other, b: { ...original, facts: ["F-spring"] }, c: { ...original, source: other.source },
      d: { ...original, facts: [...original.facts].reverse() }, e: original,
    };
    for (const [markers, expected] of [["{a}{b}{d}{e}", prefix + "3"], ["{a}{b}{c}{d}", prefix + "4"], ["{a}{b}{c}", fallback]]) {
      if (id === "overview") section.intro = translated(markers);
      else section.blocks[0].text = translated(markers);
      assert.equal(redirect("#" + key, mapsFor(content)), expected);
    }
  }
});

test("historyRedirect sends sources and credits to the sources page and retired sources to its section", () => {
  const content = citedOpening();
  content.v1Anchors = { "war-n1": { section: "war", source: "g3-aig-refugi", facts: ["retired"] } };
  const maps = mapsFor(content);
  for (const key of ["sources", "credits", "src-crat2022", "src-costhuma2024", "src-fixture"]) {
    assert.equal(redirect("#" + key, maps), "/history/sources#" + key);
  }
  assert.equal(redirect("#src-g3-aig-refugi", maps), "/history/sources#sources");
});

test("a spring-only draft never redirects to an unrendered part", () => {
  const content = siteFixture();
  content.v1Anchors = { "war-n1": { section: "war", source: "costhuma2024", facts: ["F-war-record"] } };
  const maps = mapsFor(springOnly(content), { parts: ["spring"] });
  assert.deepEqual(maps.chapterToPart, { valley: "spring", before: "spring" });
  assert.deepEqual(maps.legacyNotes, {});
  for (const hash of ["#war", "#war-n1"]) assert.equal(redirect(hash, maps), null);
  assert.equal(redirect("#src-costhuma2024", maps), "/history/sources#sources");
  assert.equal(redirect("#valley", maps), "/history/spring#valley");
  assert.equal(redirect("#war", mapsFor(content)), "/history/taken-back#war");
});

test("welcome calls location.replace for old links and leaves new fragments alone", () => {
  const html = site().get(welcome);
  const links = html.match(/id="history-links">([\s\S]*?)<\/script>/)?.[1];
  const code = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].find(([, js]) => js.includes("historyRedirect"));
  assert.ok(code);
  const replacements = [];
  const location = { hash: "#war", replace: (target) => replacements.push(target) };
  const handlers = {};
  runInNewContext(code[1], {
    document: { getElementById: () => ({ textContent: links }) },
    location, addEventListener(type, listener) { handlers[type] = listener; },
  });
  assert.deepEqual(replacements, ["/history/taken-back#war"]);
  assert.ok(handlers.hashchange, "an old link can be opened from the welcome page itself");
  for (const hash of ["#welcome-n1", "#overview", "#valley", "#sources"]) {
    location.hash = hash;
    handlers.hashchange();
  }
  assert.deepEqual(replacements, ["/history/taken-back#war", "/history/spring#valley", "/history/sources#sources"]);
});

function withCompanion() {
  const content = siteFixture();
  const { opening, notes } = citedOpening().parts[0];
  content.parts.push({
    id: "water", companionTo: "spring", chapters: [],
    title: translated("Whose water is it?"), teaser: translated("Visit the washhouse."),
    blocks: [{ type: "h2", text: translated("The washhouse") }, ...opening], notes,
  });
  return content;
}

test("a companion has its own citations and links without joining the numbered history", () => {
  const content = withCompanion();
  const pages = site(content);
  checkSiteLinks(pages);
  const water = pages.get("history/water.html");
  assert.match(water, /<h2 [^>]+>The washhouse<\/h2>/);
  assert.match(water, /href="#water-n1"[\s\S]*id="water-n1"[\s\S]*#src-crat2022/);
  assert.match(water, /href="\/history\/spring"/);
  assert.doesNotMatch(water, /rel="(?:next|prev)"/);
  for (const page of [welcome, spring]) {
    assert.match(pages.get(page), /href="\/history\/water"[^>]*>Whose water is it\?<\/a>[\s\S]*Visit the washhouse/);
  }
  assert.doesNotMatch(pages.get(welcome).split('<ol class="guide">')[1].split('</ol>')[0], /history\/water/);
  assert.match(pages.get(spring), /href="\/history\/taken-back" rel="next"/);
  assert.doesNotMatch(pages.get(taken), /history\/water|rel="next"/);
});

test("partial builds link companions and their parent only when present", () => {
  const content = withCompanion();
  for (const parts of [["spring"], ["water"], ["spring", "water"]]) {
    const pages = site(content, { parts, langs: ["en"] });
    checkSiteLinks(pages);
    assert.equal(pages.get(welcome).includes('href="/history/water"'), parts.includes("water"));
    assert.equal(pages.has("history/water.html"), parts.includes("water"));
    if (parts.includes("water")) {
      const nav = pages.get("history/water.html").split('<nav class="part-nav">')[1];
      assert.equal(nav.includes('href="/history/spring"'), parts.includes("spring"), parts.join(","));
    }
    if (parts.includes("spring")) assert.doesNotMatch(pages.get(spring), /rel="next"/);
  }
});

test("companion validation checks the parent, headings, teaser and citations", () => {
  const content = withCompanion();
  const page = content.parts.at(-1);
  content.parts[1].bridge = [];
  assert.deepEqual(validateHistory(content), []);
  page.companionTo = "water";
  page.chapters = ["valley"];
  page.teaser.en = "In 2018";
  page.blocks[0].text.en = "The vote {a}";
  page.blocks[1].text.es = "Sin nota";
  const issues = validateHistory(content).join("\n");
  for (const reason of [/water.*companionTo/, /water.*chapters/, /water.*teaser en.*digit/,
    /water.*block 0.*en.*note/, /water.*block 1.*es.*no note/]) assert.match(issues, reason);
});

test("the frozen v1 anchor table is read from disk and reaches the welcome page's redirects", (t) => {
  const source = fileURLToPath(new URL("./fixtures/history-narrative/", import.meta.url));
  const narrative = mkdtempSync(join(tmpdir(), "history-anchors-"));
  t.after(() => rmSync(narrative, { recursive: true, force: true }));
  cpSync(source, narrative, { recursive: true });
  const anchors = { "valley-n1": { section: "valley", source: "fixture", facts: ["F-spring"] } };
  writeFileSync(join(narrative, "v1-note-anchors.json"), JSON.stringify(anchors));
  const content = loadHistory(narrative, join(narrative, "facts.json"));
  assert.deepEqual(content.v1Anchors, anchors);
  assert.equal(redirect("#valley-n1", mapsFor(content)), "/history/spring#valley-n1");
});

test("the PostHog snippet stays off when the owner's analytics switch is stored", () => {
  const html = render();
  const start = html.indexOf('localStorage.getItem("lge.analytics-off")');
  assert.ok(start > 0, "history page reads the analytics switch");
  const open = html.lastIndexOf("<script>", start) + "<script>".length;
  const snippet = html.slice(open, html.indexOf("</script>", start));
  const run = (stored) => {
    const sandbox = {
      localStorage: { getItem: (k) => (k === "lge.analytics-off" ? stored : null) },
      document: { createElement: () => ({}), getElementsByTagName: () => [{ parentNode: { insertBefore() {} } }] },
    };
    sandbox.window = sandbox;
    runInNewContext(snippet, sandbox);
    return !!sandbox.posthog && sandbox.posthog._i.length > 0;
  };
  assert.equal(run("1"), false);
  assert.equal(run(null), true);
});
