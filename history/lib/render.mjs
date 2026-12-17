import { readFileSync } from "node:fs";
import { LANGS, markers } from "./validate.mjs";

const css = readFileSync(new URL("../page.css", import.meta.url), "utf8");
const legacyScript = readFileSync(new URL("../page.js", import.meta.url), "utf8");

const headScript = readFileSync(new URL("../head.js", import.meta.url), "utf8");
const narrativeScript = readFileSync(new URL("../narrative-page.js", import.meta.url), "utf8");
const redirectScript = readFileSync(new URL("../redirect.js", import.meta.url), "utf8");

const labels = {
  history: { en: "History of La Garriga", ca: "Història de la Garriga", es: "Historia de La Garriga" },
  timeline: { en: "The long view", ca: "Una mirada al passat", es: "Una mirada al pasado" },
  events: { en: "Events", ca: "Agenda", es: "Agenda" },
  chapters: { en: "Chapters", ca: "Capítols", es: "Capítulos" },
  sources: { en: "Sources", ca: "Fonts", es: "Fuentes" },
  credits: { en: "Image credits", ca: "Crèdits de les imatges", es: "Créditos de las imágenes" },
  source: { en: "source", ca: "font", es: "fuente" },
  newPages: {
    en: "New: parts of this history retold as a story (in English for now):",
    ca: "Nou: parts d’aquesta història explicades com un relat (de moment, en anglès):",
    es: "Nuevo: partes de esta historia contadas como un relato (por ahora, en inglés):",
  },
};

const entities = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const escape = (value) => String(value).replace(/[&<>"']/g, (char) => entities[char]);
const langAttrs = (lang) => `data-lang="${escape(lang)}" lang="${escape(lang)}"`;
const link = (href, text) => `<a href="${escape(href)}">${text}</a>`;

function translations(langs, tag, text, format = inline, attrs = "") {
  return langs.map((lang) => `<${tag}${attrs} ${langAttrs(lang)}>${format(text[lang])}</${tag}>`).join("\n");
}

function inline(text, noteRef) {
  const format = (part) => {
    const escaped = escape(part);
    return noteRef ? escaped.replace(/\{([a-z0-9]+)\}/g, (_, key) => noteRef(key)) : escaped;
  };
  return text.split(/\*([^*]+)\*/g).map((part, index) =>
    index % 2 ? `<em>${format(part)}</em>` : format(part)
  ).join("");
}

function imageCredit(image, langs) {
  const sourceLinks = langs.map((lang) =>
    `<a href="${escape(image.sourceUrl)}" ${langAttrs(lang)}>${escape(labels.source[lang])}</a>`
  ).join("");
  return `${escape(image.author)}, ${link(image.licenceUrl, escape(image.licence))}, ${sourceLinks}`;
}

function figure(image, caption, format, langs) {
  const alts = langs.map((lang) => `data-alt-${lang}="${escape(image.alt[lang])}"`).join(" ");
  return `<figure>
<img src="/history/img/${escape(encodeURIComponent(image.file))}" loading="lazy" width="${escape(image.width)}" height="${escape(image.height)}" alt="${escape(image.alt.en)}" ${alts}>
<figcaption>
${caption ? `${translations(langs, "span", caption, format)}\n` : ""}<div class="credit">${imageCredit(image, langs)}</div>
</figcaption>
</figure>`;
}

function noteNumbers(blocks, intro, timeline = []) {
  const numbers = new Map();
  const texts = blocks.flatMap((block) => {
    if (block.type === "ul") return block.items;
    if (block.type === "figure") return block.caption ? [block.caption] : [];
    return [block.text];
  });
  if (intro) texts.unshift(intro);
  for (const { en } of [...texts, ...timeline.map(({ text }) => text)]) {
    for (const key of markers(en)) {
      if (!numbers.has(key)) numbers.set(key, numbers.size + 1);
    }
  }
  return numbers;
}

// One renderer per build so the bibliography reflects only pages actually emitted.
function renderer({ sources, images }, langs, sourcePath) {
  const citedSources = new Set();
  const usedImages = new Set();

  function section(id, { blocks, intro, timeline, notes }) {
    const numbers = noteNumbers(blocks, intro, timeline);
    const noteId = (number) => `${id}-n${number}`;
    const format = (text) => inline(text, (key) => {
      const number = numbers.get(key);
      return `<sup class="nref">${link(`#${noteId(number)}`, number)}</sup>`;
    });

    function prose(items) {
      return items.map((block) => {
        switch (block.type) {
          case "narration":
            return translations(langs, "p", block.text, inline, ' class="narration"');
          case "p":
          case "h2":
          case "h3":
            return translations(langs, block.type, block.text, format);
          case "ul":
            return `<ul>\n${block.items.map((item) => translations(langs, "li", item, format)).join("\n")}\n</ul>`;
          case "figure":
            usedImages.add(block.image);
            return figure(images.get(block.image), block.caption, format, langs);
        }
      }).join("\n");
    }

    function noteList(first = 1, last = numbers.size) {
      const entries = [];
      for (const [key, number] of numbers) {
        if (number < first || number > last) continue;
        const { source, locator } = notes[key];
        citedSources.add(source);
        const locators = translations(langs, "span", locator).replaceAll("\n", " ");
        const url = `${sourcePath}#src-${source}`;
        entries.push(`<li id="${escape(noteId(number))}">${locators} ${link(url, inline(sources.get(source).title))}</li>`);
      }
      const start = first > 1 ? ` start="${first}"` : "";
      return `<ol class="notes"${start}>${entries.length ? `\n${entries.join("\n")}\n` : ""}</ol>`;
    }

    function chronology(chapterUrl) {
      const entries = timeline.map(({ year, chapter, text }) => {
        const url = chapterUrl(chapter);
        const date = url ? link(url, escape(year)) : escape(year);
        return langs.map((lang) =>
          `<li ${langAttrs(lang)}>${date} ${format(text[lang])}</li>`
        ).join("\n");
      }).join("\n");
      return `<ol class="timeline">\n${entries}\n</ol>`;
    }

    return { prose, noteList, chronology, format, count: numbers.size };
  }

  function chapter(id, entry) {
    const { title, intro, blocks, timeline } = entry;
    const view = section(id, entry);
    return `<section class="chapter" id="${escape(id)}">
${translations(langs, "h2", title)}
${intro ? `${translations(langs, "p", intro, view.format)}\n` : ""}${view.prose(blocks)}
${timeline ? `${view.chronology((chapter) => `#${chapter}`)}\n` : ""}${view.noteList()}
</section>`;
  }

  return { section, chapter, bibliography: () => bibliography(citedSources, usedImages, sources, images, langs) };
}

function bibliography(citedSources, usedImages, sources, images, langs) {
  const sourceList = Array.from(citedSources, (id) => sources.get(id))
    .sort((a, b) => a.title.localeCompare(b.title, "en"))
    .map(({ id, author, title, publisher, year, url }) => {
      const details = [author, title, publisher, year].filter(Boolean).map((part) => inline(String(part)));
      return `<li id="src-${escape(id)}">${details.join(", ")}. ${link(url, escape(url))}</li>`;
    }).join("\n");

  const credits = Array.from(usedImages, (id) => {
    const image = images.get(id);
    return `<li>${translations(langs, "span", image.alt)} <span class="credit">${imageCredit(image, langs)}</span></li>`;
  }).join("\n");

  return `<section id="sources">
${translations(langs, "h2", labels.sources)}
<ol>
${sourceList}
</ol>
</section>
<section id="credits">
${translations(langs, "h2", labels.credits)}
<ul>
${credits}
</ul>
</section>`;
}

function shell({ title, description, heading, body, page, langs, headScript, script, styles = "" }) {
  // head.js reads data-langs, so every page that inlines it carries them.
  const attrs = (headScript ? ` data-langs="${langs.join(" ")}"` : "") + (page ? ` data-page="${escape(page)}"` : "");
  const descriptions = description && langs.map((lang) => `data-desc-${lang}="${escape(description[lang])}"`).join(" ");
  const meta = description ? `\n<meta name="description" content="${escape(description.en)}" ${descriptions}>` : "";
  const extraStyles = page ? `
.narration{font-style:italic;color:var(--mute)}
.guide>li{margin-block:1.5rem}
.companion{margin:2rem 0;padding:1.2rem 1.4rem;background:var(--card);border-left:4px solid var(--sun)}
.companion>a{font:700 1.35rem Outfit,system-ui,sans-serif}
.companion p{margin:.4rem 0 0}
.history article h2{margin-top:2rem}
.guide p{margin-block:.35rem}
.part-nav{display:flex;flex-wrap:wrap;gap:1rem;justify-content:space-between}
.part-nav a{padding-block:.6rem}` : styles;
  const backLinks = langs.map((lang) =>
    `<a class="subtop" href="/" ${langAttrs(lang)}>${escape(labels.events[lang])}</a>`
  ).join("\n");
  const buttons = langs.map((lang) =>
    `<button type="button" data-l="${lang}" aria-pressed="${lang === "en"}">${lang.toUpperCase()}</button>`
  ).join("");

  return `<!DOCTYPE html>
<html lang="en"${attrs}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(title.replace(/\*([^*]+)\*/g, "$1"))}</title>${meta}${headScript ? `\n<script>\n${headScript.trimEnd()}\n</script>` : ""}
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="icon" href="/favicon.ico" sizes="32x32">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<meta name="theme-color" content="#13392f">
${posthog}
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Outfit:wght@600;700&amp;family=Inter:wght@400;600&amp;display=optional" rel="stylesheet">
<style>
${css.trimEnd()}${extraStyles}
</style>
</head>
<body>
<header class="band">
${scene}
  <div class="wrap">
    <div>
${translations(langs, "h1", heading)}
${backLinks}
    </div>
    <div class="langs" role="group" aria-label="Language" translate="no">${buttons}</div>
  </div>
</header>
<main class="band wrap history">
${body}
</main>${script ? `\n<script>\n${script.trimEnd()}\n</script>` : ""}
</body>
</html>
`;
}

// newPages: narrative parts published alongside v1 (English only for now), linked from the top.
export function renderHistory(content, { newPages = [] } = {}) {
  const { overview, chapters } = content;
  const langs = LANGS;
  const view = renderer(content, langs, "");
  const overviewHtml = view.chapter("overview", overview);
  const chaptersHtml = chapters.map((entry) => view.chapter(entry.id, entry)).join("\n");
  const contents = chapters.map(({ id, title }) =>
    langs.map((lang) => `<li ${langAttrs(lang)}>${link(`#${id}`, inline(title[lang]))}</li>`).join("\n")
  ).join("\n");

  const newBlock = newPages.length ? `<aside class="new-pages">
${translations(langs, "p", labels.newPages)}
<ul>
${newPages.map(({ id, title }) => `<li>${langs.map((lang) =>
    `<a href="/history/${escape(id)}" ${langAttrs(lang)}>${inline(title[lang])}</a>`).join("\n")}</li>`).join("\n")}
</ul>
</aside>
` : "";
  const body = `${newBlock}${overviewHtml}
<nav>
${translations(langs, "h2", labels.chapters)}
<ul>
${contents}
</ul>
</nav>
${chaptersHtml}
${view.bibliography()}`;
  const styles = newPages.length ? `
.new-pages{margin:2rem 0;padding:1.2rem 1.4rem;background:var(--card);border-left:4px solid var(--sun)}
.new-pages p{margin:0 0 .4rem}
.new-pages ul{margin:0}
.new-pages a{font-weight:600}` : "";
  return shell({ title: overview.title.en, heading: overview.title, body, langs, headScript, script: legacyScript, styles });
}

function selectedParts(entries, parts) {
  const ids = new Set();
  for (const { id } of entries) {
    if (ids.has(id)) throw new Error(`Duplicate part ${id}`);
    ids.add(id);
  }
  if (!parts) return entries;
  const selected = new Set();
  for (const id of parts) {
    if (!ids.has(id)) throw new Error(`Unknown part ${id}`);
    if (selected.has(id)) throw new Error(`Duplicate part ${id}`);
    selected.add(id);
  }
  return entries.filter(({ id }) => selected.has(id));
}

function numberedNotes({ blocks, intro, timeline, notes }) {
  return Array.from(noteNumbers(blocks, intro, timeline), ([key, number]) => ({
    number, source: notes[key].source, facts: [...new Set(notes[key].facts)].sort(),
  }));
}

export function v1NoteAnchors({ overview, chapters }) {
  const anchors = {};
  for (const entry of [overview, ...chapters]) {
    const section = entry === overview ? "overview" : entry.id;
    for (const { number, source, facts } of numberedNotes(entry)) {
      anchors[`${section}-n${number}`] = { section, source, facts };
    }
  }
  return anchors;
}

const citation = ({ source, facts }) => JSON.stringify([source, [...new Set(facts)].sort()]);

export function resolveLegacyAnchors({ overview, chapters, parts }, v1Anchors = {}) {
  const sources = new Set();
  const sections = new Map();
  function index(entry, id, page, anchor) {
    const targets = new Map();
    for (const note of numberedNotes(entry)) {
      sources.add(note.source);
      const key = citation(note);
      if (!targets.has(key)) targets.set(key, `${page}#${anchor}-n${note.number}`);
    }
    sections.set(id, { targets, fallback: `${page}#${id}` });
  }

  index(overview, "overview", "/history", "welcome");
  const byId = new Map(chapters.map((chapter) => [chapter.id, chapter]));
  for (const part of parts) {
    for (const id of part.chapters) index(byId.get(id), id, `/history/${part.id}`, id);
    for (const key of noteNumbers(part.companionTo ? part.blocks : [...part.opening, ...part.bridge]).keys()) sources.add(part.notes[key].source);
  }
  const notes = {};
  for (const [fragment, old] of Object.entries(v1Anchors)) {
    const section = sections.get(old.section);
    if (section) notes[fragment] = section.targets.get(citation(old)) ?? section.fallback;
  }
  return { notes, sources: [...sources] };
}

function welcomeRedirects(content, chapterToPart) {
  const { notes: legacyNotes, sources: citedSources } = resolveLegacyAnchors(content, content.v1Anchors);
  const data = JSON.stringify({ chapterToPart, legacyNotes, citedSources }).replaceAll("<", "\\u003c");
  return `<script type="application/json" id="history-links">${data}</script>
<script>
${redirectScript}
const links = JSON.parse(document.getElementById("history-links").textContent);
function followOldLink() {
  const destination = historyRedirect(location.hash, links);
  if (destination) location.replace(destination);
}
addEventListener("hashchange", followOldLink);
followOldLink();
</script>`;
}

// welcome: false leaves out the welcome page (history.html), and with it the sources only it
// cites, so a build that publishes parts without the welcome page lists only what it shows.
export function renderSite(content, { parts, langs = LANGS, welcome = true } = {}) {
  const { overview, chapters } = content;
  const selected = selectedParts(content.parts, parts);
  const byId = new Map(chapters.map((chapter) => [chapter.id, chapter]));
  const chapterToPart = Object.fromEntries(selected.flatMap((part) => part.chapters.map((id) => [id, part.id])));
  const chapterUrl = (id) => Object.hasOwn(chapterToPart, id) ? `/history/${chapterToPart[id]}#${id}` : null;
  const view = renderer(content, langs, "/history/sources");
  const pages = new Map();
  function add(page, heading, description, body) {
    const title = page === "history" ? heading.en : `${heading.en} · ${labels.history.en}`;
    if (page === "history") body += welcomeRedirects({ ...content, parts: selected }, chapterToPart);
    pages.set(`${page}.html`, shell({ page, title, description, heading, body, langs, headScript, script: narrativeScript }));
  }

  function navLink(url, text, rel = "") {
    const relation = rel ? ` rel="${rel}"` : "";
    return langs.map((lang) => `<a href="${escape(url)}"${relation} ${langAttrs(lang)}>${inline(text[lang])}</a>`).join("\n");
  }
  const home = navLink("/history", overview.title);
  const sources = navLink("/history/sources", labels.sources);
  // Companion essays are optional reading, outside the previous/next sequence.
  const sequence = selected.filter((part) => !part.companionTo);
  const companions = selected.filter((part) => part.companionTo);
  const companionLink = (part) => `<aside class="companion">
${navLink(`/history/${part.id}`, part.title)}
${translations(langs, "p", part.teaser)}
</aside>`;
  const guide = content.parts.filter((part) => !part.companionTo).map((part) => {
    if (!selected.includes(part)) return `<li>${translations(langs, "span", part.title)}</li>`;
    const list = part.chapters.map((id) => `<li>${navLink(chapterUrl(id), byId.get(id).title)}</li>`).join("\n");
    return `<li>${navLink(`/history/${part.id}`, part.title)}
${translations(langs, "p", part.teaser)}
<ul>${list}</ul></li>`;
  }).join("\n");

  if (welcome) {
    const intro = view.section("welcome", overview);
    add("history", overview.title, overview.description, `<section id="overview">
${translations(langs, "p", overview.intro, intro.format)}
${intro.prose(overview.blocks)}
${intro.noteList()}
</section>
<nav>
${translations(langs, "h2", labels.chapters)}
<ol class="guide">${guide}</ol>
${companions.map(companionLink).join("\n")}
${sources}
</nav>
${translations(langs, "h2", labels.timeline)}
${intro.chronology(chapterUrl)}`);
  }

  for (const [i, part] of sequence.entries()) {
    const { id, title, teaser, opening, bridge, notes } = part;
    const frame = view.section(id, { blocks: [...opening, ...bridge], notes });
    const split = noteNumbers(opening).size;
    const neighbour = (entry, rel) => entry ? navLink(`/history/${entry.id}`, entry.title, rel) : "";
    add(`history/${id}`, title, teaser, `${frame.prose(opening)}
${split ? frame.noteList(1, split) : ""}
${part.chapters.map((key) => view.chapter(key, byId.get(key))).join("\n")}
${frame.prose(bridge)}
${split < frame.count ? frame.noteList(split + 1) : ""}
${companions.filter((page) => page.companionTo === id).map(companionLink).join("\n")}
<nav class="part-nav">
${neighbour(sequence[i - 1], "prev")}
${home}
${sources}
${neighbour(sequence[i + 1], "next")}
</nav>`);
  }
  for (const page of companions) {
    const body = view.section(page.id, page);
    const parent = sequence.find((part) => part.id === page.companionTo);
    add(`history/${page.id}`, page.title, page.teaser, `<article>
${body.prose(page.blocks)}
${body.noteList()}
</article>
<nav class="part-nav">
${parent ? navLink(`/history/${parent.id}`, parent.title) : ""}
${home}
${sources}
</nav>`);
  }
  const description = Object.fromEntries(langs.map((lang) => [lang, `${labels.sources[lang]} · ${labels.credits[lang]}`]));
  add("history/sources", labels.sources, description, `${view.bibliography()}\n<nav>${home}</nav>`);
  return pages;
}

const posthog = `<script>
// The owner turns analytics off on a device with ?me=1 on the agenda page (localStorage lge.analytics-off).
let analyticsOff = false;
try { analyticsOff = localStorage.getItem("lge.analytics-off") === "1"; } catch (e) {}
if (!analyticsOff) {
!function(t,e){var o,n,p,r;e.__SV||(window.posthog=e,e._i=[],e.init=function(i,s,a){function g(t,e){var o=e.split(".");2==o.length&&(t=t[o[0]],e=o[1]),t[e]=function(){t.push([e].concat(Array.prototype.slice.call(arguments,0)))}}(p=t.createElement("script")).type="text/javascript",p.crossOrigin="anonymous",p.async=!0,p.src=s.api_host.replace(".i.posthog.com","-assets.i.posthog.com")+"/static/array.js",(r=t.getElementsByTagName("script")[0]).parentNode.insertBefore(p,r);var u=e;for(void 0!==a?u=e[a]=[]:a="posthog",u.people=u.people||[],u.toString=function(t){var e="posthog";return"posthog"!==a&&(e+="."+a),t||(e+=" (stub)"),e},u.people.toString=function(){return u.toString(1)+".people (stub)"},o="init capture register register_once register_for_session unregister unregister_for_session getFeatureFlag getFeatureFlagPayload isFeatureEnabled reloadFeatureFlags on onFeatureFlags onSessionId identify setPersonProperties group resetGroups reset get_distinct_id getGroups get_session_id alias set_config captureException get_property getSessionProperty createPersonProfile opt_in_capturing opt_out_capturing has_opted_in_capturing has_opted_out_capturing clear_opt_in_out_capturing debug".split(" "),n=0;n<o.length;n++)g(u,o[n]);e._i.push([i,s,a])},e.__SV=1)}(document,window.posthog||[]);
// Cookieless: no cookies or local storage; PostHog counts visitors with a daily server-side hash.
posthog.init("phc_pHxsTguhknMRP4sQz39Sp6BWjHrEs3JeVApzHq3j3wcB", {
  api_host: "https://us.i.posthog.com",
  cookieless_mode: "always",
  person_profiles: "identified_only",
  autocapture: false,
  disable_session_recording: true,
  capture_pageview: true,
  capture_pageleave: true
});
}
</script>`;

// Scene: Montseny ridges, the town, La Doma's bell tower
const scene = (() => {
  let r = 7; const rnd = () => (r = r * 16807 % 2147483647) / 2147483647;
  const ridge = (y, amp, step) => { let d = `M0 330 L0 ${y}`; for (let x = 0; x <= 1440; x += step) d += ` L${x} ${(y - amp * (0.5 + 0.5*Math.sin(x/230 + y)) - rnd()*amp*0.5).toFixed(1)}`; return d + " L1440 330Z"; };
  let houses = "";
  for (let x = -20; x < 1460; x += 34 + rnd()*30) { const w = 30 + rnd()*36, h = 18 + rnd()*34; houses += `<rect x="${x.toFixed(0)}" y="${(300-h).toFixed(0)}" width="${w.toFixed(0)}" height="${(h+40).toFixed(0)}"/><path d="M${(x-3).toFixed(0)} ${(300-h).toFixed(0)} l${(w/2+3).toFixed(0)} -12 l${(w/2+3).toFixed(0)} 12Z"/>`; if (rnd() > .45) houses += `<rect x="${(x+w*.35).toFixed(0)}" y="${(300-h+10).toFixed(0)}" width="5" height="7" fill="#f2b632" opacity=".85"/>`; }
  return `<svg aria-hidden="true" preserveAspectRatio="xMidYMax slice" viewBox="0 0 1440 330">
  <defs><linearGradient id="history-svg_sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1d4b3f"/><stop offset="1" stop-color="#3f7d63"/></linearGradient></defs>
  <rect width="1440" height="330" fill="url(#history-svg_sky)"/>
  <g id="history-svg_sun"><circle cx="1180" cy="150" r="62" fill="#f2b632"/><circle cx="1180" cy="150" r="88" fill="#f2b632" opacity=".18"/></g>
  <path d="${ridge(190,60,40)}" fill="#5f9a7c" opacity=".55"/>
  <path d="${ridge(225,45,30)}" fill="#2f6b55"/>
  <path d="${ridge(262,26,24)}" fill="#1f5242"/>
  <g fill="#0f2c24">${houses}
    <rect x="300" y="196" width="26" height="110"/><path d="M296 198 l17 -30 l17 30Z"/><rect x="308" y="214" width="10" height="16" fill="#1d4b3f"/>
    <rect x="262" y="250" width="70" height="60"/><path d="M258 252 l39 -22 l39 22Z"/></g>
  <rect y="306" width="1440" height="24" fill="#0f2c24"/></svg>`;
})();
