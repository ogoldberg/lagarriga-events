# History of La Garriga page: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Publish `/history`, a trilingual (en/ca/es), fully cited history of La Garriga, built from a verified research record.

**Architecture:** The page is generated, not hand-written. Content lives in JSON (`history/content/`: overview, one file per chapter, sources, images), each note pointing at facts in `docs/history/facts.json` that an independent verifier has marked `verified: true`. A validator refuses any content that breaks the citation rules; a renderer turns valid content into one self-contained `public/history.html` (inline CSS/JS), which is committed and checked to be up to date by `npm test`. Part A built the tooling against test fixtures (Codex; merged in PR #7 at `5d9ccdd`). Part A2 (Codex) brings that merged tooling in line with the content model below, which was revised after PR #7: cited per-figure captions and heading claims (Task A4, merged in PR #9 at `1ac9b43`), then claim-free titles and timeline-year validation (Task A5, merged in PR #10 at `449c506`) and all three languages visible without JavaScript (Task A6, merged in PR #11 at `ffd7f5c`); Part A2 is complete. Part B does the research, verification, writing and translation (Claude sub-agents with web access) and ships the page. Part B shipped as v1: PR #14 implemented it for all 13 chapters and was merged at `684f58f` (2026-12-12); the production deploy to agendalagarriga.org/history was a separate step, done after the merge. By owner decision v1 shipped without the per-chapter "Report a mistake" link and without waiting for this plan's PR; the report link comes with corrections Task C3 (renderer, regenerated page and test in one PR) and is deployed and smoke-checked in Follow-up R, and the renderer work still open is in the Task A4 follow-up and the Task A6 follow-up.

**Tech Stack:** Node 20+ ESM, `node:test`, no new dependencies. Images resized with macOS `sips`.

**Spec:** `docs/superpowers/specs/2026-12-11-history-page-design.md` (research input: `docs/superpowers/specs/2026-12-11-history-research-survey.md`).

## Global Constraints

- Languages, always all three: `en`, `ca`, `es`.
- Language choice shared with the events page via localStorage key `lge.lang` (prefix `lge.` must not change).
- Page path `/history`; file `public/history.html`; images under `public/history/img/`, never hotlinked.
- Chapter anchors are the chapter ids, e.g. `/history#war`, identical in all languages.
- Place and institution names stay in Catalan in every language (Balneari Blancafort, Teatre de la Natura).
- No statement without a note; no note without a verified fact; no fact without an opened source and its verbatim passage.
- Where sources disagree, the text says so and cites both (Blancafort founded 1840 vs 1875, Can Terrers end date). The bombing of 29 January 1939 killed 15 people (2024 municipal list, "Cost humà", PDF p. 1: 8 local, 7 from outside); the other figures count different things and are not presented as competing counts for that raid: the 2008 municipal programme's "un mínim de 13 morts" for 29 January (PDF p. 2) is an explicit minimum (English Wikipedia also gives 13); the 1989 *Plaça Gran* account's 14 (p. 16) covers 28 and 29 January together in one row of a table of air raids; Joan Garriga's 2013 interview estimates "uns 14 morts" for the 29 January town raid (PDF p. 96). Survey ch. 8 has the passages. Raspall died on 15 September 1937 in la Garriga (La Almudaina death notice, 9 Nov 1937, PDF p. 2); the Gran Enciclopedia Catalana's 1954 is an error and is not presented as a competing date.
- Lore the survey could not source stays out of the v1 chapters (Republican government in La Garriga, "Barri Rosa", Eiffel as the Can Palau bridge's designer, the la Doma retable as "dated 1492"). It may appear only in the "Legends, myths and unconfirmed stories" follow-up chapter (Part L), and there only as a story a source records, never as fact.
- War chapters name only people the town publicly commemorates; everyone else only in counts cited to the 2024 "Cost humà" list.
- Online sources only. Wikipedia only when nothing better exists.
- No length limit: a chapter is as long or as short as the verified facts support; never padded.
- Images: as many licensed images as help the reader, curated for style and reader experience; no fixed cap per chapter.
- Plain HTML/CSS, no framework, no chart library, no new npm dependency.
- PostHog cookieless, same init as `public/index.html`.
- No emojis in any JSON.
- Every production deploy needs the owner's OK.
- The per-chapter "Report a mistake" link is not in v1 (owner decision, 2026-12-12; PR #14 shipped without it, and `public/history.html` on main has no `data-report=` link). Corrections plan Task C3 (`2026-12-11-corrections.md`, in PR #13, still open) adds it to the renderer, tested there on this plan's fixtures; the same C3 implementation PR also regenerates `public/history.html` and adds the per-chapter `data-report` test, because `public/history.html is up to date` fails if the renderer changes alone. Follow-up R, which starts after C3 is merged, keeps only the deploy and the post-merge smoke check (the `data-report` count, a real report submission and the Blob store check); none of them gates Part B.
- Claim checks cover every statement the page makes, in all three languages: paragraphs, list items, the overview intro, every timeline entry as a whole (its year included), and every heading and image caption that states a fact. Chapter and overview titles may carry no claim at all (no marker, no digit; validator Task A5) and the claim checker confirms each asserts nothing.

## Review Focus

1. Text with HTML-special characters (`l'Església`, `&`, `<`, quotes in titles) must render escaped, both in text and in `href`/`alt` attributes. Tests: Task A2 `escapes text and attributes` (text and `alt`); for `href` that test is not enough, since it stays green when the link helper escapes only `&` (its URL has no literal `"`), so `href` escaping is checked by the open Task A4 follow-up `href keeps a source URL exactly`.
2. A translation that moves note markers around inside a paragraph must still number notes the same as English and link correctly. Test: Task A2 `numbers notes by first appearance in English`.
3. A note cited in two paragraphs gets one number and one entry. Test: Task A2 `reuses one number for a repeated note`.
4. A stored `lge.lang` of `fr`, or a localStorage that throws (Safari private mode), must fall back to the browser language or English without breaking the page. Test: Task A2 `language script survives bad storage`.
5. Source URLs must survive into `href` exactly: the attribute value is HTML-escaped (`&` -> `&amp;`, `"` -> `&quot;`, `<` -> `&lt;`, `>` -> `&gt;`) and nothing else changes; existing `%XX` encodings (the cdh.lagarriga.cat PDFs' `%20`, `%27`) are never decoded or re-encoded, so decoding the attribute's entities gives back the source URL. Tests: Task A2 `escapes text and attributes` (`&` and `%XX`), and the open Task A4 follow-up `href keeps a source URL exactly` (a literal `"`, `<` and `>`, and exact round trip).
6. A timeline year changed while its text keeps a valid note, a heading or caption that states a date with only an image credit, or a chapter or overview title that carries a date or a note marker in any language, must fail validation. Tests: Task A5 (merged in PR #10) `timeline year not in a cited fact`, `a title may not carry a claim`; Task A4 (merged in PR #9) `heading with a claim needs a note`, `caption without note or label`.
7. With JavaScript disabled, all three languages are readable, each block labelled with its language. Test: Task A6 (merged in PR #11) `without JavaScript all three languages show, labelled`, which reads the HTML and CSS only: a no-JS rule giving the Catalan text `visibility: hidden` left it green (see Task A6), so the rendered no-JS check is still an open browser acceptance check, done by the Task A6 follow-up ([issue #12](https://github.com/ogoldberg/lagarriga-events/issues/12)).
8. A caption that states a fact is cited where it appears: the caption lives on the figure block, its notes are numbered in block order, and `images.json` carries no caption. Tests: Task A4 (merged in PR #9) `image caption outside the chapter is refused`, `heading and caption notes`; the second does not exercise block order (see Task A4), so numbering in block order is checked by the open Task A4 follow-up `notes are numbered in block order across headings, figures and prose`, built in the test from a fresh `fixture()` object.

---

## Content model (decided here; Tasks A1 and A2 implemented its first version in PR #7, Task A4 the per-figure captions, heading claims and labels in PR #9, Task A5 the claim-free titles and timeline-year check in PR #10, Task A6 the no-JavaScript rendering in PR #11)

`docs/history/facts.json`: array of
```json
{"id": "F-can-terrers-baths-1961", "chapter": "before", "claim": "The first excavation in the area of the villa's baths took place in 1961.",
 "source": "crat2022", "passage": "no va ser fins a l'any 1961 que es realitzà la primera intervenció arqueològica a la zona dels banys", "passageLang": "ca",
 "verified": true, "verifierNote": "p. 4, matches: the report limits \"first\" to the baths area"}
```

`history/content/sources.json`: array of
`{"id": "crat2022", "title": "...", "author": "..." | null, "publisher": "...", "year": "2022" | null, "url": "https://...", "lang": "ca", "kind": "primary|scholarly|heritage|official|encyclopedia|news|wikipedia"}`

`history/content/images.json`: array of
`{"id": "doma-tower", "file": "doma-tower.jpg", "width": 1600, "height": 1067, "sourceUrl": "https://commons.wikimedia.org/wiki/File:...", "author": "...", "licence": "CC BY-SA 4.0", "licenceUrl": "https://creativecommons.org/licenses/by-sa/4.0/", "alt": {"en","ca","es"}}` (alt text only; captions belong to the figure block in the chapter, where they can cite notes)

`history/content/chapters/<NN>-<id>.json`:
```json
{"id": "war", "order": 8, "title": {"en": "...", "ca": "...", "es": "..."},
 "notes": {"a": {"source": "costhuma2024", "facts": ["F-..."], "locator": {"en": "p. 3", "ca": "p. 3", "es": "p. 3"}}},
 "blocks": [
   {"type": "p", "text": {"en": "Text {a}.", "ca": "Text {a}.", "es": "Text {a}."}},
   {"type": "h3", "text": {"en": "The 1939 bombing {a}", "ca": "...{a}", "es": "...{a}"}},
   {"type": "h3", "label": true, "text": {"en": "Daily life", "ca": "...", "es": "..."}},
   {"type": "ul", "items": [{"en": "... {a}", "ca": "... {a}", "es": "... {a}"}]},
   {"type": "figure", "image": "doma-tower", "caption": {"en": "The bell tower of la Doma, rebuilt in 1573 {b}", "ca": "... {b}", "es": "... {b}"}}
 ]}
```
`history/content/overview.json`: `{"title": {..}, "intro": {..}, "notes": {..}, "blocks": [..same p/ul only..], "timeline": [{"year": "966", "chapter": "medieval", "text": {"en": "... {a}", ..}}]}`; the intro and timeline markers resolve against the overview's `notes`. The overview's order, for both validation and note numbering, is: intro, then blocks, then timeline (the order the page shows them).

Claims and citations, for every field the page shows:
- p text, ul items, the overview intro and timeline text: at least one marker per language, the same marker set in every language.
- h3 text and figure captions: either cite at least one note per language (same set in every language) or carry `"label": true`, meaning the text only names a topic or shows a picture and asserts nothing. A `label: true` text may contain no digit in any language (a date or number is a claim); the claim checker (B4, B5) also confirms each label asserts nothing (no date, number, cause, attribution or ranking). A figure without a caption shows only the credit.
- A timeline entry is one claim: its `year` together with its text. The `year` must appear verbatim in the `claim` of at least one fact cited by that entry's notes, so a changed year with an unchanged note fails validation; the claim checker reads the year and the text together.
- Titles (each chapter's `title` and the overview's `title`) are labels and may not carry a claim: they name a period or topic and assert nothing ("The Civil War", not "War, 1936-1939"). A title may contain no `{marker}` and no digit in any language (a date or number is a claim; a period's dates belong in the text, where they are cited); the claim checker (B4, B5) also confirms each title, in every language, asserts nothing (no date, number, cause, attribution or ranking).
- Alt text, note locators and the credit line are not claims and need no note (alt text describes the image only; anything factual about it goes in the caption).

Inline markup: `{key}` is a note marker (key `[a-z0-9]+`); `*text*` is italics (book titles). Everything else is literal text and is escaped.

---

## Part A: tooling (Codex) -- merged in PR #7 (`5d9ccdd`)

Status: Tasks A1 to A3 are merged (PR #7), and so is all of Part A2: Task A4 (PR #9, `1ac9b43`), Task A5 (PR #10, `449c506`) and Task A6 (PR #11, `ffd7f5c`). The A1 and A2 text below states the target behaviour, revised after PR #7. Current merged code, after PR #9: captions live on the figure block (`caption` optional; with notes, the same non-empty marker set in every language, or `label: true` on the block, which then allows no digit and no marker in any language); an h3 follows the same rule; a `caption` key in `images.json` is an error; the renderer takes the caption from the block, numbers h3 and caption notes in block position, renders a figure without a caption with its credit only, and lists used images in the credits with their alt text. Since then the A1 tests `a title may not carry a claim` and `timeline year not in a cited fact` are merged too (Task A5, PR #10), and so are the A2 rule and test `without JavaScript all three languages show, labelled` (Task A6, PR #11: the renderer emits `<html lang="en">` with no `data-show`).

### Task A1: Content loader and validator

**Files:**
- Create: `history/lib/load.mjs`, `history/lib/validate.mjs`
- Create: `test/fixtures/history/` (a valid minimal content set: overview with an intro and a timeline entry for year `1961` whose cited fact's `claim` contains `1961`, two chapters `before` and `war` (`war` has an h3 citing a note, a `label: true` h3 and a figure whose caption cites a note), three sources, one image, `facts.json`, and `img/doma-tower.jpg` as a 1x1 JPEG)
- Test: `test/history-validate.test.mjs`

**Interfaces:**
- Produces: `loadHistory(dir: string, factsPath: string) -> {overview, chapters: Chapter[] (sorted by order), sources: Map<id,Source>, images: Map<id,Image>, facts: Map<id,Fact>}`; `validateHistory(content, {imageExists: (file: string) => boolean}) -> string[]` (empty when valid; each error names the file/chapter, block index and language); `LANGS = ["en","ca","es"]`; `markers(text: string) -> string[]` (keys in order of appearance).

- [ ] **Step 1: Write the failing tests.** `the fixture set is valid` asserts `validateHistory(...)` deep-equals `[]`. Then one test per rule, each cloning the fixture, breaking one thing and asserting an error matching a regex:
  - `missing language` (delete `text.es` of a p) -> `/war.*block 0.*es.*missing/`
  - `paragraph without a note` (strip markers from ca only) -> `/block 0.*ca.*no note/`
  - `languages cite different notes` (en `{a}{b}`, es `{a}`) -> `/different notes/`
  - `unknown marker` (`{zz}`) -> `/unknown note zz/`
  - `unused note` -> `/note b.*never cited/`
  - `unknown source` -> `/unknown source/`
  - `note without facts` -> `/no facts/`
  - `unverified fact` (`verified: false`) -> `/F-.*not verified/`
  - `fact from another source` -> `/F-.*source.*does not match/`
  - `source url not https` -> `/https/`
  - `image without licence`, `image alt missing ca`, `image file missing` (imageExists returns false) -> `/licence/`, `/alt.*ca/`, `/file/`
  - `duplicate chapter id`, `chapter id not a slug` (`War!`) -> `/duplicate/`, `/slug/`
  - `timeline points at a missing chapter` -> `/timeline.*chapter/`
  - `figure with unknown image` -> `/unknown image/`
  - `lists need notes per item` (a `ul` item without marker) -> `/item 0.*no note/`
  - `overview intro needs a note` (strip markers from the intro's ca text) -> `/intro.*ca.*no note/`
  - `heading with a claim needs a note` (an h3 `The 1939 bombing` with no marker and no `label`) -> `/block \d+.*h3.*no note/`
  - `label text may not contain digits` (an h3 with `label: true` and `1939` in its es text) -> `/label.*es.*digit/`
  - `caption without note or label` (a figure caption with no marker and no `label`) -> `/figure.*caption.*no note/`
  - `caption cites different notes across languages` (en `{b}`, ca `{a}`) -> `/caption.*different notes/`
  - `timeline year not in a cited fact` (change the fixture's timeline year `1961` to `1962`, notes unchanged) -> `/timeline 0.*year 1962.*no cited fact/`
  - `image caption outside the chapter is refused` (a `caption` key in `images.json`) -> `/images.*caption/`
  - `a title may not carry a claim` (the war chapter's es title `La Guerra Civil, 1936-1939`; separately its en title with a `{a}` marker; separately the overview's ca title with a digit) -> `/war.*title.*es.*digit/`, `/war.*title.*en.*marker/`, `/overview.*title.*ca.*digit/`

- [ ] **Step 2: Run** `node --test test/history-validate.test.mjs`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement** `load.mjs` (reads JSON with `fs.readFileSync`, chapter files matched by `/^\d\d-[a-z0-9-]+\.json$/`, a JSON parse error rethrown with the file name) and `validate.mjs` (pure; collects every error rather than stopping at the first). It applies the "Claims and citations" rules above to every field: p, ul items, the overview intro and timeline text need at least one marker per language and the same marker set in every language; h3 text and figure captions need the same unless `label: true` (then no digits); chapter and overview titles carry no marker and no digit; each timeline year must appear in a cited fact's `claim`.
- [ ] **Step 4: Run** `npm test`. Expected: all pass.
- [ ] **Step 5: Commit** `Add the history content loader and validator`.

### Task A2: Renderer, page shell and build script

**Files:**
- Create: `history/lib/render.mjs`, `history/page.css`, `history/page.js`, `scripts/build-history.mjs`
- Modify: `package.json` (add script `"history": "node scripts/build-history.mjs"`)
- Test: `test/history-render.test.mjs`

**Interfaces:**
- Consumes: `loadHistory`, `validateHistory`, `LANGS`, `markers` from A1.
- Produces: `renderHistory(content) -> string` (whole HTML document; deterministic: same input, byte-identical output; no dates or random ids); `scripts/build-history.mjs [--content DIR] [--facts FILE] [--out FILE]` defaulting to `history/content`, `docs/history/facts.json`, `public/history.html`; it runs `validateHistory` first and exits 1 printing every error without writing anything.

Rendering decisions:
- Each p/li/h3/title/caption/timeline text/note locator is emitted once per language as sibling elements with `data-lang="xx" lang="xx"`.
- Without JavaScript all three languages are readable: the HTML is `<html lang="en">` with no `data-show`, and by default `page.css` hides no language block. Each block is labelled with its language by a CSS rule scoped to the no-JS state (`html:not([data-show]) [data-lang=en]::before { content: "EN" }`, likewise `CA`, `ES`, styled as a small tag), and the `.langs` buttons are hidden in that state because they need JavaScript. `page.js` sets `data-show`; only then do the rules `html[data-show=en] [data-lang]:not([data-lang=en]) { display: none }` (and the same for `ca`, `es`) show just the chosen language, and the labels disappear. No other rule hides a `[data-lang]` element.
- Markers become `<sup class="nref"><a href="#<chapter>-n<k>">k</a></sup>`. `k` counts per chapter (overview uses id `overview`), by first appearance in the English text of that chapter, blocks in order; h3 and figure-caption markers count in their block's position; in the overview the intro comes first and the timeline last. A repeated key reuses its number, and a note cited only in the timeline still gets a number and a notes entry.
- After each chapter: `<ol class="notes">`, one `<li id="<chapter>-n<k>">` per note: the locator per language, then a link `<a href="#src-<sourceId>">` to the source list.
- Chapter: `<section class="chapter" id="<id>">` with `<h2>` titles. Overview first (`id="overview"`) with the timeline strip as an `<ol class="timeline">` of `<li><a href="#<chapter>">year</a> text</li>`, then a chapter table of contents.
- Headings: `<h3>` per language with their note markers rendered as in paragraphs. Figures: one `<img src="/history/img/<file>" loading="lazy" width height alt="<en alt>" data-alt-ca data-alt-es>`; the block's caption per language with its note markers; a credit line `Author, <a href=licenceUrl>licence</a>, <a href=sourceUrl>source</a>`.
- End sections: `<section id="sources">` (only sources cited anywhere, sorted by title, each `<li id="src-<id>">` with author, title, publisher, year, link) and `<section id="credits">` (every image used).
- Header: same band, fonts, `:root` palette and `.langs` buttons as `public/index.html` (copy those rules into `page.css`), a link back to `/` labelled per language ("Events" / "Agenda" / "Agenda"). Same PostHog snippet and init as `index.html`.
- `page.js`: picks `lge.lang` from localStorage if it is one of `LANGS`, else `navigator.language` prefix if in `LANGS`, else `en`; every localStorage access in try/catch; sets `data-show` and `<html lang>`, swaps `img.alt` from `data-alt-<lang>` (English from a `data-alt-en` copy), stores the choice on button click, and calls `posthog.capture("language_changed", {to, page: "history"})` when PostHog is present.
- `*text*` -> `<em>text</em>`; all text and attribute values HTML-escaped (`& < > " '`).

- [ ] **Step 1: Write the failing tests** (render the A1 fixture):
  - `every internal link resolves`: collect all `href="#x"` and all `id="x"`; every href target exists.
  - `each chapter is a section with its anchor and three titles`: `id="war"` present; inside it `<h2` with `data-lang="en"`, `"ca"`, `"es"`.
  - `numbers notes by first appearance in English`: fixture paragraph en `A {b} B {a}`, ca `A {a} B {b}`; in the rendered `war` section the en paragraph shows `>1<` before `>2<` linking `#war-n1` for b; the ca paragraph links `{a}` to `#war-n2`.
  - `heading and caption notes`: a fixture h3 citing `{a}` and a figure caption citing `{b}` link to existing `#war-n<k>` entries in all three languages, numbered in block order; a `label: true` heading has no `nref`.
  - `timeline entry shows its year and notes`: each timeline `<li>` holds the year linked to its chapter, the text and its note links, in all three languages.
  - `without JavaScript all three languages show, labelled`: the rendered `<html>` has no `data-show`; every rule in `page.css` that sets `display: none` on a selector containing `[data-lang` starts with `html[data-show=`; `page.css` has `::before` label rules for `en`, `ca` and `es` scoped to `html:not([data-show])`; and the `.langs` buttons are hidden only under `html:not([data-show])`.
  - `overview intro and timeline notes`: an intro marker links to `#overview-n1` in all three languages; a note cited only in the timeline links to an existing `#overview-n<k>` entry in all three languages.
  - `reuses one number for a repeated note`: `{a}` in two paragraphs -> exactly one `id="war-n1"`, two `href="#war-n1"` per language.
  - `escapes text and attributes`: fixture text `l'Església & <b>Doma</b>` renders as `l&#39;Església &amp; &lt;b&gt;Doma&lt;/b&gt;`; source URL `https://cdh.lagarriga.cat/x/14_El%20termalisme%20i%20l%27evoluci%C3%B3.pdf?a=1&b=2` appears as `href="https://cdh.lagarriga.cat/x/14_El%20termalisme%20i%20l%27evoluci%C3%B3.pdf?a=1&amp;b=2"`.
  - `italics`: `*Història de la Garriga*` -> `<em>Història de la Garriga</em>`.
  - `sources list holds only cited sources`: the fixture's third, uncited source is absent.
  - `image credit and alts`: `loading="lazy"`, `data-alt-ca=`, `data-alt-es=`, licence link and source link present.
  - `deterministic`: two renders are equal.
  - `language script survives bad storage`: run `page.js` in `vm` with a fake `document` (record `data-show`), `localStorage.getItem` returning `"fr"` and `navigator.language "es-ES"` -> `es`; with `getItem` throwing and `navigator.language "de"` -> `en`; with `"ca"` stored -> `ca`.
  - `build refuses invalid content`: run `scripts/build-history.mjs` on a broken copy of the fixture with `--out` in a temp dir; exit code 1, stderr lists the error, output file not created.
- [ ] **Step 2: Run** `node --test test/history-render.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement** `render.mjs`, `page.css`, `page.js`, `scripts/build-history.mjs`, and the package script.
- [ ] **Step 4: Run** `npm test`. Expected: all pass. Then `node scripts/build-history.mjs --content test/fixtures/history --facts test/fixtures/history/facts.json --out /tmp/h.html`, open it in a browser at 1280 px and 390 px wide, and check the language switch, notes links and timeline by eye; then disable JavaScript and confirm all three languages show, each labelled.
- [ ] **Step 5: Commit** `Render the history page from validated content`.

### Task A3: Routing and source link check

**Files:**
- Modify: `vercel.json` (rewrite `{"source": "/history", "destination": "/history.html"}`, placed after the BotID rewrites)
- Modify: `test/vercel-config.test.mjs` (add `vercel.json serves /history`)
- Create: `scripts/check-history-links.mjs`
- Test: `test/history-links.test.mjs`

**Interfaces:**
- Produces: `checkLinks(urls: string[], {fetch, timeoutMs = 15000, concurrency = 4}) -> Promise<{url, ok: boolean, status: number | null, error?: string}[]>` exported from the script. The CLI extracts external links from `public/history.html` and nested HTML files under `public/history/`, prints one line per failed URL and exits 1 if any fail, 0 otherwise. It sends HEAD, then GET after any failed HEAD, including a non-2xx status, timeout or network error. It does not retry or read `Retry-After`. The renderer puts each figure's `licenceUrl` and `sourceUrl` in its credit links, so the checker finds those rendered links. `User-Agent: agendalagarriga-linkcheck`. Not part of `npm test`; it runs against the network.

- [ ] **Step 1: Write the failing tests** with an injected fake `fetch`: 200 -> ok; HEAD 405 then GET 200 -> ok with status 200; 404 -> not ok; a fetch that never resolves -> not ok with `error` matching `/timeout/` (use `timeoutMs: 50`); and the vercel config test.
- [ ] **Step 2: Run** `npm test`. Expected: the new tests fail.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test`. Expected: all pass.
- [ ] **Step 5: Commit** `Route /history and add a source link checker`.

---

## Part A2: tooling follow-up to PR #7 (Codex; prerequisite for Part B)

Each task is one PR against main with its tests; Part B starts only after all three are merged, and all three are: Task A4 (PR #9, `1ac9b43`), without the title rule it was first planned with, which moved to Task A5; Task A5 (PR #10, `449c506`); Task A6 (PR #11, `ffd7f5c`). No tooling prerequisite remains; the next step is Part B.

### Task A4: Cited per-figure captions and heading claims (merged in PR #9, `1ac9b43`)

Done; kept as the record of what PR #9 implemented. The title rule first planned here was not part of PR #9 and is in Task A5. The renderer test `heading and caption notes` below does not exercise block order: Codex's round-15 review of PR #6 found that a mutation numbering every paragraph and list note before any heading or figure-caption note still passed it, because the fixture's h3 reuses the prose note `{a}` and the figure comes after the prose. The open Task A4 follow-up (after the Task A6 follow-up) adds a test, built from a fresh `fixture()` object with interleaved blocks, that catches it.

**Files:**
- Modify: `history/lib/validate.mjs`, `history/lib/render.mjs`
- Modify: `test/fixtures/history/images.json` (remove `caption`), `test/fixtures/history/chapters/08-war.json` (add a second note `b` with its own verified fact in `facts.json`, an h3 citing `{a}`, an h3 with `label: true` and no digit, and a figure block for `doma-tower` whose `caption` cites `{b}` in all three languages)
- Test: `test/history-validate.test.mjs`, `test/history-render.test.mjs`

**Interfaces (the content model above, "Claims and citations"):**
- `images.json`: a `caption` key is an error (`images.json image <id>: caption belongs to the figure block in the chapter`); alt text stays required in all three languages.
- Figure block: `caption` optional. When present it follows the h3 rule: the same non-empty marker set in every language, or `label: true`. A figure without a caption is valid and renders only the credit.
- h3 (and a figure caption): without `label: true`, every language needs at least one marker (`block <n> h3 <lang>: no note`, `block <n> figure caption <lang>: no note`), the same set across languages (`... caption ...: different notes across languages`). With `label: true`: no digit in any language (`block <n> label <lang>: contains a digit`) and no marker.
- Renderer: the figure's caption comes from the block, rendered per language with note markers formatted as in paragraphs; `noteNumbers` counts h3 and caption markers in their block's position; the credits section lists each used image with its alt text per language and its credit line (no caption, which may be absent).

- [x] **Step 1: Write the failing tests.** Validator: `the fixture set is valid` still deep-equals `[]` on the updated fixture; `heading with a claim needs a note` (an h3 `The 1939 bombing` with no marker and no `label`) -> `/block \d+.*h3.*no note/`; `label text may not contain digits` (`label: true` h3 with `1939` in es) -> `/label.*es.*digit/`; `caption without note or label` -> `/figure.*caption.*no note/`; `caption cites different notes across languages` (en `{b}`, ca `{a}`) -> `/caption.*different notes/`; `image caption outside the chapter is refused` (a `caption` key back in `images.json`) -> `/images.*caption/`; `a figure without a caption is valid`. Renderer: `heading and caption notes` (the h3 citing `{a}` and the caption citing `{b}` link to existing `#war-n<k>` entries in all three languages, numbered in block order; the `label: true` heading has no `nref`); `a figure without a caption renders its credit only`; the existing `image credit and alts` and `every internal link resolves` pass on the new fixture.
- [x] **Step 2: Run** `node --test test/history-validate.test.mjs test/history-render.test.mjs`. Expected: the new tests fail.
- [x] **Step 3: Implement.**
- [x] **Step 4: Run** `npm test`. Expected: all pass.
- [x] **Step 5: Commit** `Cite figure captions and headings in the chapter`.

### Task A5: Timeline years validated against cited facts, and claim-free titles (merged in PR #10, `449c506`)

Done; kept as the record of what PR #10 implemented.

**Files:**
- Modify: `history/lib/validate.mjs`
- Test: `test/history-validate.test.mjs`

**Interfaces:**
- For each overview timeline entry, after the existing presence check: the `year` string must appear verbatim in the `claim` of at least one fact cited by the notes the entry's text cites (the marker set is the same in every language, so English is used). Otherwise `overview.json timeline <i>: year <year> appears in no cited fact`. An entry whose notes are unknown reports only the unknown-note error, not this one.
- Titles (moved from Task A4, not in PR #9): after the existing presence check, a chapter's or the overview's `title` with a marker in any language is an error (`<file> title <lang>: a title may not cite a note (marker <key>)`), and so is one with a digit (`<file> title <lang>: contains a digit`); titles are labels (content model, "Claims and citations").

- [x] **Step 1: Write the failing tests:** `timeline year not in a cited fact` (the fixture's year `1961` changed to `1962`, notes unchanged) -> `/timeline 0.*year 1962.*no cited fact/`; `a timeline year found in any cited fact passes` (an entry citing two notes, the year only in the second note's fact); `a title may not carry a claim` (the war chapter's es title `La Guerra Civil, 1936-1939` -> `/war.*title.*es.*digit/`; its en title with `{a}` -> `/war.*title.*en.*marker/`; the overview's ca title with a digit -> `/overview.*title.*ca.*digit/`); `the fixture set is valid` unchanged.
- [x] **Step 2: Run** `node --test test/history-validate.test.mjs`. Expected: the new tests fail.
- [x] **Step 3: Implement.**
- [x] **Step 4: Run** `npm test`. Expected: all pass.
- [x] **Step 5: Commit** `Check timeline years against the facts they cite and keep titles claim-free`.

### Task A6: All three languages visible without JavaScript (merged in PR #11, `ffd7f5c`)

Done except the browser check (Step 4b), which was never published with visual evidence; kept as the record of what PR #11 implemented. The source test below reads the HTML and CSS only: Codex's round-8 review of PR #6 added a no-JS rule giving the Catalan text `visibility: hidden` on the PR #11 snapshot and the test still passed, while Chrome showed the Catalan heading hidden. The open follow-up after this task adds the rendered check.

**Files:**
- Modify: `history/lib/render.mjs` (the initial document is `<html lang="en">` with no `data-show`), `history/page.css` (no-JS labels, buttons hidden without JS), `history/page.js` (unchanged behaviour: it sets `data-show` on load)
- Test: `test/history-render.test.mjs`

**Interfaces:** the "Rendering decisions" rule above on JavaScript: no `data-show` in the generated HTML; the only rules hiding a `[data-lang]` element start with `html[data-show=`; `html:not([data-show]) [data-lang=en]::before { content: "EN" }` (likewise `CA`, `ES`, styled as a small tag); `html:not([data-show]) .langs { display: none }`. Once `page.js` has set `data-show`, only the chosen language shows and the labels are gone.

- [x] **Step 1: Write the failing tests:** `without JavaScript all three languages show, labelled` (the rendered `<html` tag has no `data-show` attribute; every rule in `page.css` that sets `display: none` on a selector containing `[data-lang` starts with `html[data-show=`; `page.css` has `::before` label rules for `en`, `ca` and `es` scoped to `html:not([data-show])`; the `.langs` buttons are hidden only under `html:not([data-show])`); `page.js sets data-show on load` (in the existing `vm` harness, the fake root gets `data-show` from the stored or browser language). The existing `language script survives bad storage` and `deterministic` tests still pass.
- [x] **Step 2: Run** `node --test test/history-render.test.mjs`. Expected: the new tests fail.
- [x] **Step 3: Implement.**
- [x] **Step 4: Run** `npm test`. Expected: all pass.
- [ ] **Step 4b:** Build the fixture page to a scratch file, open it in a browser with JavaScript disabled and confirm all three languages show, each labelled, and the language buttons are hidden; with JavaScript on, the switch shows one language. Not done: no screenshot was published on PR #11 or PR #6. Done by the follow-up below, with published screenshots.
- [x] **Step 5: Commit** `Show every language, labelled, when JavaScript is off`.

### Task A6 follow-up: rendered visibility in a browser, and no flash before page.js (open)

<!-- gh-issue: 12 -->
One item for both, since both concern what the page shows before or without `page.js`. GitHub issue #12: `page.js` runs at the end of the body, so on a slow load a visitor with JavaScript can briefly see all three languages before it narrows to one.

**Files:**
- Modify: `history/lib/render.mjs` (a small inline script in `<head>` that sets `data-show` from the stored or browser language before first paint, with the same storage guard as `page.js`; `page.js` keeps its behaviour), `package.json` (a pinned browser-driver dev dependency and a `test:browser` script, kept out of `npm test`)
- Create: `test/history-browser.test.mjs`
- Test: `test/history-render.test.mjs`, `test/history-browser.test.mjs`

- [ ] **Step 1: Write the failing tests:** in `history-render.test.mjs`, `the head script sets data-show before page.js` (run the inline head script in the existing `vm` harness: the fake root gets `data-show` from the stored or browser language, and bad storage does not throw). In `history-browser.test.mjs`, run against the fixture page built to a scratch file in headless Chrome: `without JavaScript all three languages are visible, labelled` (JavaScript disabled for the page: for every chapter heading and paragraph in each of `en`, `ca` and `es`, `getComputedStyle` gives a `display` other than `none`, a `visibility` of `visible` and an `opacity` above 0, the element has a non-empty bounding box, and its visible text (`innerText`) is non-empty; the `::before` content of each is `"EN"`, `"CA"` or `"ES"` as its language; the `.langs` buttons are not displayed); `with JavaScript only the chosen language is visible` (`page.js` on: only the stored or browser language passes the visibility check and no label shows); `no flash of three languages before page.js` (a variant of the fixture page with only the inline language script at the end of the body removed, so the head script is the only script, served by a local test server that sends the page up to the end of the first chapter heading, then holds the rest of the response; inline scripts on: while the response is held, the first painted frame (after `requestAnimationFrame` fires twice) shows only the chosen language of that heading, and after release the whole page still does). Check that this test fails in two mutations, then restore: the head script is removed from that variant (all three languages show), and the language-filtering rules are moved out of the head into a `<style>` in the final chunk (the first frame shows all three while the post-load view shows one). The test fails, not skips, when no browser is found. Check that the first test fails when a no-JS rule gives the Catalan text `visibility: hidden` (the review's mutation), then restore.
- [ ] **Step 2: Run** `npm test` and `npm run test:browser`. Expected: the new tests fail.
- [ ] **Step 3: Implement** the head script.
- [ ] **Step 4: Run** `npm test` and `npm run test:browser`. Expected: all pass. Take screenshots of the fixture page at 1280 and 390 px with JavaScript off (three labelled languages) and on (one language), and publish them as visual evidence in the PR description; this also completes Task A6 Step 4b.
- [ ] **Step 5: Commit** `Check rendered language visibility in a browser and set the language before first paint`. The PR closes issue #12.

### Task A4 follow-up: renderer tests for block order and href escaping (open)

Two merged renderer tests pass against wrong renderers. `heading and caption notes` (Task A4) passes when every paragraph and list note is numbered before every heading and figure-caption note. `escapes text and attributes` (Task A2) passes when the link helper escapes only `&`, because its source URL has an `&` and a percent-encoded apostrophe but no literal `"`. This task adds one test for each. Both build their content inside the test from a fresh `fixture()` object; the shared fixture files (`test/fixtures/history/chapters/08-war.json`, `test/fixtures/history/facts.json` and the rest of `test/fixtures/history/`) are not changed, because the existing positional tests (prose order, the repeated note, the caption tests and the validator's heading-shape tests) depend on their block order.

**Files:**
- Test: `test/history-render.test.mjs` (two new tests; no fixture file changes)
- Modify: `history/lib/render.mjs` only if a new test fails against main

- [ ] **Step 1: Write the tests.**
  - `notes are numbered in block order across headings, figures and prose`: `const content = fixture()`, then in that object only, give the war chapter a third note `c` (pointing at an existing fixture source, with a fact added to the in-memory facts so validation still passes) and replace its `blocks` with, in order: an h3 citing only `{c}`, the `doma-tower` figure whose caption cites only `{b}`, a paragraph citing only `{a}`, then the `label: true` h3; each note is first used by its own block, in all three languages. Assert `validateHistory` on that object returns `[]`, then render it: in each of `en`, `ca` and `es`, the h3's `nref` links to `#war-n1`, the caption's to `#war-n2` and the paragraph's to `#war-n3`, and the war notes list has `war-n1`, `war-n2`, `war-n3` in that order with the sources of `c`, `b` and `a`.
  - `href keeps a source URL exactly`: `const content = fixture()`, then set a cited source's `url` to a value with a literal double quote, `<`, `>`, `&` and existing percent-encodings, e.g. `https://example.org/a%27b%20c.pdf?q="x"&r=<y>`. Render, take the `href` attribute value of that source's link in the sources list, and assert it contains no raw `"`, `<` or `>`, and that decoding its HTML entities (`&amp;`, `&quot;`, `&lt;`, `&gt;`, `&#39;`) gives back the input string exactly, so `%27` and `%20` are neither decoded nor re-encoded (`%2527`).
- [ ] **Step 2: Check each test catches its mutation, then restore.** (a) Change `noteNumbers` to number all paragraph and list notes before any heading or figure-caption note: the block-order test fails (the h3 links to `#war-n2` instead of `#war-n1`). (b) Change the link helper to escape only `&` in `href`: the href test fails. If either test fails against unmodified main, fix the renderer.
- [ ] **Step 3: Run** `npm test`. Expected: all pass, the existing tests unchanged.
- [ ] **Step 4: Commit** `Test note order across interleaved blocks and exact href escaping`.

---

## Part B: content and release (Claude, sequential after Part A2 merges)

**Status:** done for v1. PR #14 is the implementation: 13 chapters in three languages, merged at `684f58f`; the production deploy (B6 Step 6) was a separate step after the merge. It shipped without the report link and before the Task A4 and Task A6 follow-ups merged, by owner decision. The steps below record the procedure, reused for chapters added later (the thin-chapter rule below, Part L). Report-link work is in corrections Task C3 (code, regenerated page and test) and Follow-up R (deploy and smoke check); the open renderer work is in the Task A4 follow-up (block-order and href tests) and the Task A6 follow-up (browser no-JS check, no flash before `page.js`).

**Starts after:** Part A2 is merged (done: Task A4 in PR #9, Task A5 in PR #10, Task A6 in PR #11; its browser check is open in the Task A6 follow-up and its block-order and href tests in the Task A4 follow-up, both follow-ups that v1 did not wait for); B3 to B6 rely on its figure-caption schema, title and timeline-year checks and no-JS rendering. The steps below are research and writing, run by sub-agents with web access. Each produces files in the repo on branch `feat/history-content`, so each can be reviewed. Chapter ids: `valley`, `before`, `medieval`, `royal`, `spa`, `railway`, `modernisme`, `war`, `memory`, `industry`, `culture`, `people`, `growth` (merging or splitting allowed; the ids then change in the same commit).

### Task B1: Research

- [ ] **Step 1:** Dispatch four research sub-agents in parallel, one per chapter group: (valley, before, medieval, royal), (spa, railway, modernisme), (war, memory), (industry, culture, people, growth). Each gets the spec, the survey section for its chapters, the source order rule and the commemoration rule, and writes `docs/history/research/<group>.json` as an array of facts in the `facts.json` shape with `verified: false`, plus new sources in the `sources.json` shape. Rules in the brief: open every page you cite; quote the supporting passage verbatim in its language; no fact from a search-result summary; where sources disagree, record both facts; list every gap you could not fill in `docs/history/research/<group>-gaps.md`.
- [ ] **Step 2:** Merge the four files into `docs/history/facts.json` and `history/content/sources.json` (dedupe sources by URL; fact ids unique). Check: `node -e` that every fact's source exists.
- [ ] **Step 3:** Commit `Add history research record`.

### Task B2: Independent verification

- [ ] **Step 1:** Dispatch fresh verifier sub-agents (not the researchers; one per group) with only `facts.json` filtered to their group and `sources.json`. For each fact: open the URL, find the passage, decide whether it supports `claim` as written; set `verified` true or false and `verifierNote` (page or section where found, or why it failed). They also flag any person named in war or memory facts who is not on a town commemoration source.
- [ ] **Step 2:** Apply the results to `facts.json`; rewrite failed claims to what the source says (then re-verify those) or drop them. Write `docs/history/verification.md`: date, counts per chapter (checked, passed, rewritten, dropped), and each failure with its reason.
- [ ] **Step 3:** Commit `Verify the history research record`.

### Task B3: Images

- [ ] **Step 1:** From the survey's 38 candidates pick as many licensed images as help the reader, curated for style and reader experience (no fixed number per chapter). For each, open the Commons (or other) file page and record author, licence and licence URL exactly as the page states; skip any whose licence is unclear.
- [ ] **Step 2:** Download into a new empty scratch directory, then `sips -Z 1600 -s format jpeg -s formatOptions 80 <in> --out public/history/img/<id>.jpg`; record width and height from `sips -g pixelWidth -g pixelHeight`.
- [ ] **Step 3:** Write `history/content/images.json` with alt text in English (ca/es come in B5) and no `caption` key (the validator refuses one since Task A4, PR #9); captions are written on the figure blocks with the chapters in B4, citing notes or marked `label: true`. Commit `Add licensed history images`.

### Task B4: Write the English text

- [ ] **Step 1:** For each chapter with enough verified facts, a writer sub-agent writes `history/content/chapters/<NN>-<id>.json` in English only (put the English text in `en`; `ca` and `es` copy the English for now) and the overview with its timeline, using only verified facts, each paragraph, list item, intro and timeline entry citing the notes whose facts it uses. Each timeline year comes from a cited fact. Headings and figure captions either cite notes for what they state or are `label: true` and state nothing. Chapter titles name the period or topic and state nothing: no dates or numbers ("The Civil War", not "War, 1936-1939"); a period's dates go in the cited text. Disagreements are stated, with both sources. No length limit: as long or as short as the verified facts support, never padded.
- [ ] **Step 2:** A fresh claim-checker sub-agent reads every claim-bearing field in English against the facts its notes cite: paragraphs, list items, the overview intro, each timeline entry as a whole (year and text together), every heading and caption that cites notes; and it confirms that every `label: true` heading or caption, every chapter title and the overview title asserts nothing. It lists every phrase, date or number the cited facts do not support. Fix each one (cut or rewrite) and rerun until the list is empty. Keep its last report in `docs/history/verification.md` under "Text check (en)", with the count of fields checked per kind.
- [ ] **Step 3:** Commit `Write the history chapters in English`.

### Task B5: Translate and generate the page

**Starts after:** Part A2 is merged. It does not wait for corrections Task C3 (v1 shipped without the report link; see Follow-up R). Rebase `feat/history-content` on main first.

- [ ] **Step 1:** Translator sub-agents (one per language) translate every translatable field into Catalan and Spanish: each chapter `title` and the overview `title`, the overview `intro`, every block `text` (p and h3, including `label: true` headings), every `items` entry, every figure `caption`, every timeline `text`, every note `locator` and every image `alt`, keeping every `{marker}`, every year and every Catalan place name, adding nothing. Source records (`sources.json`) are not translated, and the timeline `year` stays as is.
- [ ] **Step 2:** A fresh reviewer per language compares each field with the English and lists additions, omissions and unnatural phrasing. It also checks that every translatable field named in Step 1, `overview.intro` included, is in the target language: it flags every `ca` or `es` value identical to its English text, because the B4 draft copies the English into `ca` and `es`, so a copied intro, title, paragraph, caption or alt shows as an exact match. A flagged prose field is fixed by translating it. Some fields are legitimately the same in all three languages and pass once the reviewer confirms it: a proper name, a bare year, and a shared bibliographic locator such as `PDF p. 3`, after checking that the `ca` and `es` locator points to the same page or section of the same source as the English. The reviewer lists each identical field it accepts, with the reason. Fix and repeat until clean.
- [ ] **Step 3:** A fresh claim-checker per language (not the translator or the reviewer) repeats the B4 Step 2 check on the Catalan and Spanish text directly against the cited facts and their verbatim passages: every paragraph, list item, the intro, each timeline entry with its year, every heading and caption that cites notes, every `label: true` text, and every chapter title and the overview title (each must assert nothing, in its own language). Fix and rerun until its list is empty; keep its last report in `docs/history/verification.md` under "Text check (ca)" and "Text check (es)".
- [ ] **Step 4:** Run `node scripts/build-history.mjs`. Expected: exit 0 (the validator passes). (The report links arrive with corrections Task C3 and are checked there and in Follow-up R, not here.) Commit `Translate the history page into Catalan and Spanish` including the generated `public/history.html`.

### Task B6: Wire in, check and ship

**Files:**
- Modify: `public/index.html` (header link `<a class="subtop" href="/history" data-i="historyLink">`; `T.en.historyLink = "History of La Garriga"`, `T.ca.historyLink = "Història de la Garriga"`, `T.es.historyLink = "Historia de La Garriga"`)
- Create: `test/history-page.test.mjs`

- [ ] **Step 1: Write the tests:** `public/history.html is up to date` (equals `renderHistory(loadHistory("history/content", "docs/history/facts.json"))`); `the real content is valid` (`validateHistory` returns `[]`, with `imageExists` checking `public/history/img/`); `the events page links to /history in all languages` (index.html contains `href="/history"` and `T` from the existing vm harness in `test/page.test.mjs` has `historyLink` in en, ca, es). The per-chapter report-link test is added by corrections Task C3, in the same PR as its renderer change and the regenerated page.
- [ ] **Step 2: Run** `npm test`; fix until all pass.
- [ ] **Step 3:** Run `node scripts/check-history-links.mjs`. The checker extracts external links from the rendered history HTML. For each URL it sends HEAD, then GET after any failed HEAD. The GET result decides whether it reports a failure. It does not retry or read `Retry-After`, so confirm each failure by hand.

  For every retry of a response with `Retry-After`, honor the value whether it is seconds or an HTTP date. If that wait is too long for the session, record the URL as inconclusive in `docs/history/verification.md` under "Source link check" and give the time to check again. Retry 429, 5xx, timeouts and network errors with backoff. Repeated 429 or 5xx, timeouts, network errors, and access blocks such as 401, 403 or a bot challenge are inconclusive. Record the URL, requests and times, statuses or errors, `Retry-After` value and next check time where relevant. Keep the source's facts, notes and text unchanged; an inconclusive result never enters the replace or drop path.

  A failed request alone does not show that a source is gone. Check the body, not just its status. If a successful response shows a maintenance, error, try-again-later, rate-limit, login, consent or bot-challenge page, the result is inconclusive. This rule takes precedence over any change in the body.

  Treat a source or cited passage as gone if GET repeatedly returns 404 or 410. Otherwise, a change in a successful response body counts only if it is the server's actual current content for that URL and a later, separate GET confirms the same change. The cited document must have been replaced or the cited passage must be missing. Record the response status and body evidence, including the checked passage or why the body is a different document, in "Source link check". V1's check on 2026-12-12 remains history: it reported 22 failures and none was dead; the invarquit records answered HEAD 404 and GET 200, and the web.archive.org URLs that returned 429 answered 200 on retry.

  Check both `sourceUrl` and `licenceUrl` for every figure in `history/content/images.json`. The renderer places them in the figure credit links, which the checker discovers in the rendered HTML. Confirm that `sourceUrl` opens the right file page and that the stated licence and `licenceUrl` match. Fix an incorrect credit when it can be verified; remove the figure when its provenance or licence cannot be verified. Treat temporary failures and access blocks as inconclusive. Keep the figure while the check is inconclusive.

  Recorded inconclusive URLs do not block Step 4. Keep each one in "Source link check" with its next check time.

  For each source confirmed gone, first list the affected fields before editing anything: every fact citing the source, every note whose `source` is it (a note's facts must all come from its own source), and every claim-bearing field (paragraph, list item, intro, timeline entry, heading, caption) in English, Catalan and Spanish that carries one of those notes' markers. Write the list into `docs/history/verification.md` under "Source change check". Then either replace or drop the source:
  - **Replace:** the replacement source resets `verified` to false on every fact that cites it (with a new `passage` taken from the replacement), and those facts go back through B2 Step 1 with a fresh verifier; a fact that fails is rewritten and re-verified, or dropped: it leaves every note that cites it, a note left with no facts is deleted with its `{marker}` in all three languages, and every listed field is rewritten as on the drop path.
  - **Drop:** remove the source and its facts from `sources.json` and `facts.json`, and delete each listed note with its `{marker}` in all three languages. Then every listed field is cut or rewritten in English, Catalan and Spanish so it states only what its remaining cited facts support; a field left with no marker is cut or cited to another verified fact. The validator refuses a field left with no note but not one that keeps another note while the sentence the deleted note supported stays, so this rewrite is not optional. A timeline entry whose year is no longer in a cited fact is cut or re-cited.
  - **On both paths:** every listed field, and every field rewritten in its place, is rechecked in English, Catalan and Spanish by fresh claim checkers as in B4 Step 2 and B5 Step 3, which also confirm each listed field was checked or cut. Fix and rerun until their lists are empty; append their reports to `docs/history/verification.md` under "Source change check". Rebuild (`node scripts/build-history.mjs`) only after all pass, and rerun Step 2.
- [ ] **Step 4:** `npm run build`, copy `.vercel/` from the main checkout, serve locally with `portless lagarriga-events sh -c 'npx vercel dev --listen $PORT --yes --scope oren-goldbergs-projects-c0a37bd5'`, screenshot `/history` and `/history#war` at 1280 and 390 px in each language, and check the events page link, the back link and that the chosen language carries over both ways. With JavaScript disabled, confirm `/history` shows all three languages, each labelled. (Sending a real report is in Follow-up R.)
- [ ] **Step 5:** Commit, open the PR, get a Codex review (Claude wrote this part), merge on APPROVE.
- [ ] **Step 6:** Ask the owner before deploying. After the deploy, purge the CDN cache and open `https://agendalagarriga.org/history` to confirm.

Chapters whose facts are too thin to pass B2/B4 stay out of `history/content/chapters/` for this release; they ship later by repeating B1 to B6 for those chapters only.

## Follow-up R: deploy and smoke-check the per-chapter report link (Claude, after corrections PR #13)

**Starts after:** corrections plan Task C3 (PR #13) is merged. C3's implementation PR carries the whole code change together: the per-chapter "Report a mistake" link (`data-report="<id>"`) in the renderer, the regenerated `public/history.html`, and the test `every chapter on the production page has a report link` in `test/history-page.test.mjs` (for each chapter in `history/content/chapters/`, its `section.chapter` in `public/history.html` contains `data-report="<id>"`). They land in one PR because `public/history.html is up to date` fails as soon as the renderer changes without the regenerated page. Follow-up R changes no code and keeps only the deploy and the post-merge smoke check. It does not block v1 or Part L.

- [ ] **Step 1:** On main after the C3 merge, run `node scripts/build-history.mjs` and `npm test`. Expected: exit 0, all tests pass, no change to `public/history.html`, and `grep -c 'data-report=' public/history.html` equals the number of chapter files. If any of these fails, C3 is incomplete: fix it in its own PR before going on.
- [ ] **Step 2:** Serve main locally as in B6 Step 4, send one report from a chapter's "Informa d'un error" link in Catalan, confirm the record in the Blob store with a script using `BLOB_READ_WRITE_TOKEN`, then delete it.
- [ ] **Step 3:** Ask the owner before deploying; after the deploy, purge the CDN cache and confirm the links on `https://agendalagarriga.org/history`.

## Part L: follow-up chapter "Legends, myths and unconfirmed stories" (Claude, after v1 ships)

**Starts after:** v1 is deployed (done: PR #14, deployed after its merge). It runs B1 to B6 for one more chapter, id `legends`, file `history/content/chapters/14-legends.json`, placed right after the existing chapters (after `13-growth`), with the rules below. Its title is a plain label, "Legends, myths and unconfirmed stories" in English, translated in B5 like every title.

**Rule:** each entry's verified fact is that a source records the story, never the story itself. Example: the CDH bridge study says the Can Palau bridge "ha estat associat popularment" with Eiffel and records a remembered plaque with his name (citing Pere Blancafort, 1976); the fact is that the study says so, not that Eiffel designed the bridge. Each entry says plainly what is unconfirmed and what the evidence shows (for the bridge: the study names Nicolau Tous and Josep M. Cornet as the designers of the first bridge and the MTM as its builder, and the bridge standing today dates from 1931). A story no opened source records stays out.

**Candidates** (from the survey's section 2 and the excluded lore): Eiffel and the Can Palau bridge; the Republican government in La Garriga; the "Barri Rosa"; the la Doma retable "dated 1492". For the retable the story is the date, not the retable: Catalan Wikipedia calls it "dated 1492" (survey section 2), while the evidence is a payment toward the work on 29 July 1492 (survey ch. 3 item 10), which shows it was under way by then and does not date its completion; who painted it is not settled either. The documented facts stay in the `medieval` chapter, and this entry only addresses the "dated 1492" wording. Each needs a source that records the story before it can be an entry; the survey found one for the Eiffel story and the retable date so far.

### Task L1: Labelled entries in the renderer

- [ ] **Step 1:** Check whether the current content model and renderer can mark an entry as an unconfirmed story with a visible label and distinct styling in all three languages (for example an existing h3 `label: true` plus a class), and whether `14-legends.json` sorts after `13-growth` on the page. If not, specify the small change (schema field, validator rule, renderer output, CSS, and its tests) and dispatch it as its own task before L2.

### Task L2: Research, verify, write and ship the chapter

- [ ] **Step 1:** Run B1 to B6 for `legends` only, with the rule above in every research, verifier, writer and claim-checker brief. Each entry carries the label from L1 in all three languages.
