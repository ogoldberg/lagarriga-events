# History as a narrative in five parts: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the one-page v1 history with a welcome page, five part pages and a sources page, written in a narrative voice around the approved theme. Every claim stays cited, and the new pages ship in one release.

**Architecture:** The new content lives in `history/narrative/`, next to the v1 content in `history/content/`, which stays untouched. The existing loader, validator and renderer grow parts, `narration` blocks and multi-page output. A progress file says which parts and languages are finished, so drafts validate while they are written. At release the narrative content replaces `history/content/`, the build writes all the pages, and one PR takes everything to `main`.

**Tech Stack:** Node 20+ ESM, `node:test`, static HTML built by `scripts/build-history.mjs`, Vercel rewrites. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-12-history-narrative-design.md` (approved by the owner on 2026-12-12). Its base, the v1 design, is `docs/superpowers/specs/2026-12-11-history-page-design.md`. The v1 verification process is in `docs/history/verification.md`.

## Global Constraints

- Branching: all task PRs target the integration branch `history/narrative` (cut from `main`). Only Task 10 opens a PR to `main`. `public/history.html` and `history/content/` on `main` stay unchanged until then.
- Theme: "One spring, and the long argument over who it is for." "Argument" means documented disputes only. The industry, culture and people chapters are linked to the theme lightly or not at all.
- Parts, in order, with URL slugs: `spring` (valley, before), `owners` (medieval, royal), `resort` (spa, railway, modernisme), `taken-back` (war, memory), `town` (industry, culture, people, growth). English titles: "The spring", "Who owns the town", "The resort", "Taken back", "The town that stayed".
- Chapter ids, their order and their anchors do not change.
- A date, number, person's name or claim that something happened is a fact and needs a note. Narration contains no note marker and no digit, in any language.
- Only commemorated persons may be named (owner rule, 2026-12-12).
- Place and institution names stay in Catalan in all three languages, as in v1.
- Voice: plain, warm, concrete, past tense, no hype, no invented scene-setting (no weather, feelings or dialogue a source does not give).
- A sentence that needs a fact not in `docs/history/facts.json` goes through v1 research and independent verification first. Otherwise it is not written.
- Every checker is a fresh agent, independent of the writer.
- Same look as v1: header scene, colours, type, the EN/CA/ES switch and the `lge.lang` storage key.
- No framework, no client-side routing, no new runtime dependency.
- Production deploys need the owner's yes each time. After a deploy, purge the CDN cache (see CLAUDE.md).

## Review Focus

1. A v1 note link such as `/history#war-n1` must land on the same citation in the new pages, found through the frozen v1 note table, or on its chapter (`#war`) when the rewrite no longer has that citation. It must never land on whatever note now carries the number 1 (test in Task 4).
2. A v1 link to `#src-<id>`, `#sources` or `#credits` should go to the sources page, including `#src-<id>` for a source no new page cites, which goes to the sources section. `#overview-n<k>` stays on the welcome page, on the same citation or on `#overview` (test in Task 4).
3. A visitor whose stored `lge.lang` is invalid (for example `"de"`), or whose `localStorage` throws, should get the browser language or English with no error, before first paint (test in Task 4).
4. `/history/img/<file>` must still serve the image, not be rewritten to a part page (test in Task 5).
5. A translation that adds or drops a note marker against the English should fail the build, including in a narration block, where any marker at all is an error (test in Task 1).
6. A draft whose `progress.langs` is `["en"]` must render without throwing on missing Catalan or Spanish text, and must stay visible to a visitor whose stored `lge.lang` is `"ca"` (tests in Tasks 3, 4 and 5).
7. A cited paragraph in a part opening or bridge must resolve through the part's own notes in the validator, the renderer and the coverage report (test in Task 3).
8. A draft must validate with the full timeline and link and redirect only to pages it emits. In a spring-only draft, the war timeline entry validates and renders as text without a link, and `/history#war` stays on the welcome page instead of going to an absent `/history/taken-back` (tests in Tasks 1, 3 and 4).
9. The narrative build must check image files in `public/history/img/`, where all 25 live (none are in `history/content/img/`), and an English-only draft with a figure must validate (tests in Task 5, real run in Task 6).
10. A partial translation build (some parts in all three languages) must not read an untranslated text of a part it does not render (test in Task 3).
11. A source URL that answers HEAD with 404 and GET with 200 is live (test in Task 5).

---

## File structure

- `history/lib/load.mjs`: also reads `parts.json`, `excluded-facts.json`, `progress.json` and (Task 4) `v1-note-anchors.json` when present.
- `history/lib/validate.mjs`: `narration` blocks, parts, exclusions, and validation limited to the given languages and parts. Part-level notes for openings and bridges (Task 3).
- `history/lib/render.mjs`: gains `renderSite(content, { parts, langs }) -> Map<path, html>`, plus a shared page shell. `renderHistory` (v1) stays, inlining the unchanged `history/page.js`, until Task 10 removes both.
- `history/page.js`: the v1 page script. Not modified by this plan; deleted in Task 10.
- `history/narrative-page.js` (new, Task 4): the script of the new pages: language switch over the rendered languages, per-page title and description, and missing-note fallback.
- `history/head.js` (new): language before first paint, inlined in `<head>` of the new pages.
- `history/redirect.js` (new): old-link mapping on the welcome page.
- `scripts/history-coverage.mjs` (new): coverage report, per part or site-wide. Task 3 makes it count part-level notes.
- `scripts/build-history.mjs`: gains `--draft` (Task 5) until Task 10 makes the narrative build the default and retires the draft.
- `scripts/serve-history.mjs` (new, Task 5; removed in Task 10): serves a draft build for the owner checkpoint.
- `scripts/check-history-links.mjs`: reads every built page and retries a failed HEAD with GET.
- `history/narrative/` (new): `overview.json`, `parts.json`, `chapters/*.json`, `excluded-facts.json`, `v1-cited-facts.json`, `v1-note-anchors.json` (Task 4), `progress.json`. `sources.json` and `images.json` are read from `history/content/` until Task 10; image files are always checked in `public/history/img/`.
- `vercel.json`: part rewrites.
- Tests: `test/history-validate.test.mjs`, `test/history-render.test.mjs`, `test/history-page.test.mjs`, `test/history-links.test.mjs`, `test/vercel-config.test.mjs`, `test/history-coverage.test.mjs` (new), fixtures under `test/fixtures/history-narrative/`, and the helper `test/history-fixture.mjs` (`springOnly`, Task 1). Task 10 moves `test/history-render.test.mjs` and its fixture `test/fixtures/history/` to the multi-page output.

---

### Task 1: Parts, narration and partial validation

**Files:**
- Modify: `history/lib/load.mjs`, `history/lib/validate.mjs`
- Create: `test/history-fixture.mjs`, exporting `springOnly(content)`: a copy whose part `taken-back` has only id, title and chapters (its teaser, opening and bridge deleted), the shape Task 6 writes. Tasks 3 and 4 reuse it.
- Test: `test/history-validate.test.mjs`, fixture `test/fixtures/history-narrative/`: chapters `valley` and `before` in part `spring`; chapter `war` (one cited paragraph, one note) in part `taken-back`; `overview.json` whose timeline has an entry for `war` with "Civil War" in its text; `sources.json`, `images.json` (may be `[]` until Task 5) and a facts file. All text in all three languages; both parts have a teaser, a narration opening and a narration bridge.

**Interfaces:**
- Produces: `loadHistory(dir, factsPath, { sharedDir } = {})` also returns `parts` (array), `excludedFacts` (`Map<factId, reason>`) and `progress` (`{ parts: string[], langs: string[] } | undefined`). `sharedDir` defaults to `dir` and supplies `sources.json` and `images.json`. The loader does not look at image files, as now.
- Produces: `validateHistory(content, { imageExists, langs = LANGS, parts })`. `imageExists(file)` stays required (validate.mjs calls it for every `images.json` entry and throws without it); every caller passes it, as `scripts/build-history.mjs` and the tests do now. Content without `parts.json` (v1) is validated exactly as now. With `parts.json`:
  - Structural checks run on every part and every chapter, selected or not: each part's id, chapters and title (the title in `langs`, because the guide shows every part's title), and each chapter's id, order and uniqueness. Every chapter id is registered before the overview is checked, so a timeline entry for a chapter of an unselected part validates and an unknown chapter id still fails.
  - Text checks (blocks, chapter titles, notes, locators, a part's `teaser`, `opening` and `bridge`) run only for the selected parts and their chapters (every part when `parts` is not given), in `langs`. A selected part with no teaser gives `"parts.json part <id>: missing teaser"`. An unselected part may lack all three, as in Task 6.
  - `overview.json`, including `description`, is always text-checked in `langs`: every build renders the welcome page.
- `parts.json` entry: `{ id, title: {en,ca,es}, chapters: string[], teaser?: {..}, opening?: Block[], bridge?: Block[] }`. `opening` and `bridge` hold `narration` or `p` blocks. The last part's `bridge` may be empty. `teaser`, `opening` and `bridge` may be absent only for a part that is not selected (see above).
- `narration` block: `{ type: "narration", text: {en,ca,es} }`.
- `overview.json` gains `description: {en,ca,es}` (narration rules) and keeps `intro` (cited), `blocks` and `timeline`.

- [ ] **Step 1: Write the failing tests** in `test/history-validate.test.mjs`:
  - `narration may have no notes`: a chapter with a narration block and no notes gives no error.
  - `narration refuses a note marker`: `"Hold on to that {a}"` in `ca` gives `"chapter x block 0 ca: narration may not cite a note"`.
  - `narration refuses a digit`: `"in 1891"` gives `"chapter x block 0 en: narration contains a digit"`.
  - `every chapter is in exactly one part`: a chapter left out gives `"parts.json: chapter before is in no part"`. A chapter listed twice gives `"parts.json: chapter valley is in more than one part"`.
  - `parts keep chapter order`: listing `before` before `valley` gives `"parts.json: chapters out of order"`.
  - `part ids are slugs and titles have no digit or note`: `"parts.json part Spring: id must be a slug"`, `"parts.json part spring title en: contains a digit"`.
  - `a part slug may not be img or sources`: `"parts.json part img: id is reserved"`.
  - `a cited excluded fact fails`: a note citing a fact in `excluded-facts.json` gives `"chapter valley note a: fact F-x is excluded (Wikipedia-only)"`.
  - `langs limits the languages checked`: with `langs: ["en"]`, missing `ca`/`es` text gives no error. Without it, the same content gives `"... ca: missing text"`.
  - `parts limits the parts checked`: with `parts: ["spring"]`, a chapter in another part with missing English text gives no error.
  - `a spring-only draft validates with the full timeline` (Review Focus 8): `validateHistory(springOnly(fixture), { parts: ["spring"] })` gives no error, though the overview timeline keeps the `war` entry. Changing that entry's chapter to `warr` gives `"overview.json timeline <i>: unknown chapter warr"`, and giving the unselected `war` chapter the id `valley` gives `"chapter valley: duplicate chapter id"`.
  - `only selected parts need a teaser`: the other part with no `teaser`, `opening` or `bridge` gives no error with `parts: ["spring"]`, and gives `"parts.json part <id>: missing teaser"` without `parts`.
  - `a translation with a different marker set fails` (Review Focus 5): `p` with `{a}` in English and `{a}{b}` in Spanish gives `"different notes across languages"`.

- [ ] **Step 2: Run** `node --test test/history-validate.test.mjs`. Expected: the new tests FAIL and the existing ones PASS.

- [ ] **Step 3: Implement.** In `load.mjs`, read `parts.json` (array; optional, since v1 content has none), `excluded-facts.json` (array of `{id, reason}` into a Map, default empty) and `progress.json` (optional). In `validate.mjs`, add the `narration` case to `checkSection` (digit check `/\p{N}/u`, any marker is an error), `checkParts(parts)`, the excluded-fact check in the note loop, and the `langs`/`parts` filters: `checkTranslations` iterates `langs`; the chapter loop registers every chapter id and runs the id, order and duplicate checks on every chapter, but calls `checkSection` only for chapters of selected parts; the overview is checked after it, as now, against the full id set. Reserved part ids: `img`, `sources`, `credits`, `legends` (kept for the future legends page). Existing v1 calls without `parts` behave exactly as before.

- [ ] **Step 4: Run** `npm test`. Expected: all PASS, including the unchanged v1 real-content test.

- [ ] **Step 5: Commit** `History: parts, narration blocks and partial validation`.

### Task 2: Exclusion list and coverage report

**Files:**
- Create: `scripts/history-coverage.mjs`, `history/narrative/excluded-facts.json`, `history/narrative/v1-cited-facts.json`
- Test: `test/history-coverage.test.mjs`

**Interfaces:**
- Produces: `coverage({ v1Cited, content, parts }) -> { dropped: string[], added: string[], excludedCited: string[] }`, exported from `scripts/history-coverage.mjs`. Run as a CLI, `node scripts/history-coverage.mjs [--parts a,b]` prints dropped and added fact ids with each fact's claim, and exits 1 if `excludedCited` is non-empty. It loads `history/narrative/` with `sharedDir` `history/content/` (Task 1) and `history/narrative/v1-cited-facts.json`; it has no content to read until Task 6, where it first runs.
- Scope is by where a fact is cited, never by the fact's `chapter` field in `facts.json`. Without `parts` (site-wide), the v1 set is every fact in `v1Cited` and the new set is every fact cited anywhere in `content`. With `parts`, the v1 set is the facts v1 cited in those parts' chapters (`v1Cited[<chapter>]`), and the new set is the facts cited by the notes of those chapters in `content` (plus, from Task 3, those parts' own notes). A fact moved from one part to another shows as dropped in one and added in the other; the site-wide run (Task 8 and Task 10) is the final comparison.
- `v1-cited-facts.json`: an object keyed by section (the 13 chapter ids and `overview`), each a sorted array of the fact ids v1 cites in that section, at the commit this task branches from. The union is the 689 fact ids v1 cites. It is generated once and never regenerated.
- `excluded-facts.json`: one `{ id, reason }` per fact v1 left out on purpose, drawn from the 11 verified facts v1 does not cite. The reason is taken from `docs/history/verification.md` (for example `F-war-bombing-13-dead-wiki`: "Wikipedia-only; the 2024 list gives 15"). A fact that v1 left out for no recorded reason is not listed; it goes in the PR body as a question for the owner.

- [ ] **Step 1: Write the failing tests:** `coverage reports a dropped fact`, `coverage reports an added fact`, `coverage flags a cited excluded fact`, `parts limits to citations in those parts' chapters`, `a cross-chapter fact counts where it is cited` (a fact whose `facts.json` chapter is `war`, cited in v1 only from `valley`: removing that citation makes it dropped with `parts: ["spring"]` and not listed with `parts: ["taken-back"]`; the same case as `F-industry-solfa-fire-1965`, cited only from the spa chapter), and `v1-cited-facts.json matches what history/content cites` (recompute per section from `history/content` and compare; this test is deleted in Task 10).
- [ ] **Step 2: Run** `node --test test/history-coverage.test.mjs`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement** the module and generate both JSON files. Write each exclusion reason from the verification log, quoting the log entry's line in the PR body.
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `History: fact exclusion list and coverage report`.

### Task 3: Multi-page renderer

**Files:**
- Modify: `history/lib/render.mjs`, `history/lib/validate.mjs` and `history/lib/load.mjs` (part-level notes), `scripts/history-coverage.mjs` (count part-level notes)
- Test: `test/history-render.test.mjs`, `test/history-validate.test.mjs`, `test/history-coverage.test.mjs`, fixture `test/fixtures/history-narrative/` (Task 1's, with its `war` chapter and timeline entry)

**Interfaces:**
- Consumes: Task 1's content shape, extended here with part-level notes. Task 1 defines `opening` and `bridge` but leaves the notes of their `p` blocks undefined; this task defines them. If Task 1's implementation resolved those markers some other way, this task replaces that.
- Part-level notes: a `parts.json` entry gains `notes: { <key>: { source, locator: {en,ca,es}, facts: string[] } }`, the same note shape as a chapter's. Markers in the part's `opening` and `bridge` `p` blocks resolve against the part's own `notes`, never against a chapter's. The validator applies the chapter note rules to them: every marker known, every note cited, the source known, every fact verified, from the note's source and not excluded, the same markers in every checked language, and the `langs`/`parts` filters (a part outside the selected parts is not checked for text). Error locations read `parts.json part <id> opening block <i>`, `parts.json part <id> bridge block <i>` and `parts.json part <id> note <key>`. A part with no cited block has `notes: {}` or no `notes` key. A part id may not equal a chapter id (`"parts.json part <id>: id is a chapter id"`), so part note anchors cannot collide with chapter note anchors.
- Part note anchors: one number sequence per part, assigned in order of first mention in the English text, opening first and then bridge. Anchor ids are `<part>-n<k>`. Each note is listed once, in a notes list after the opening if it is first cited there, otherwise after the bridge, linking to `/history/sources#src-<id>`.
- Coverage: `coverage()` counts the facts of part-level notes as cited, like chapter notes. With `parts`, the new set for a part includes its own notes' facts.
- Produces: `renderSite(content, { parts, langs = LANGS } = {}) -> Map<string, string>`. Keys: `"history.html"`, `"history/<part>.html"` for each rendered part, and `"history/sources.html"`. With `parts` given (draft), only those part pages are rendered. The rendered parts are `parts`, or every part when it is not given.
- Rendered-part links: every link `renderSite` writes to `/history/<part>` (guide, timeline, part nav) targets a rendered part only. A chapter in an unrendered part is never linked: the guide shows an unrendered part as its title only, as text, with no teaser and no chapter list (neither is validated for an unselected part, Task 1, so the renderer never reads them), and a timeline entry for that chapter renders its year and text without a link. The same rule holds for Task 4's redirect maps.
- Languages: every element `renderSite` writes per language (text blocks, narration, headings, titles, teasers, timeline, locators, the `labels` strings, image alts `data-alt-<lang>`, descriptions `data-desc-<lang>` and the language buttons) is written only for the languages in `langs`, and only `text[lang]` for those languages is read. A missing translation for a language outside `langs` is never touched, so it cannot throw. Each page's `<html>` carries `data-langs="<langs joined by spaces>"`, which `head.js` and `narrative-page.js` read (Task 4). The welcome page's language buttons are the same set. The release build passes all of `LANGS`; the draft build passes `progress.langs` (Task 5).
- Script: `shell({ title, description, heading, body, page, langs, headScript, script })`. `renderHistory` passes the unchanged `history/page.js` as `script` and no `headScript`, as now. In this task `renderSite` passes no scripts; Task 4 adds them.
- Welcome page: `overview` intro (cited, notes at its end as now, in a section that keeps `id="overview"`; note anchor ids `welcome-n<k>`, so that every `overview-n<k>` fragment is a v1 link that Task 4 maps), its blocks, then a guide: for each rendered part, its title linked to `/history/<part>`, its teaser, and its chapters each linked to `/history/<part>#<chapter>`. Each unrendered part appears in the guide as its title only (see Rendered-part links). Then the timeline as "The long view", each entry linking to `/history/<part>#<chapter>` (as text when the part is not rendered).
- Part page: the part title as the page heading, the opening (with its part notes list, if any), each chapter as `<section class="chapter" id="<chapter>">` with its notes at its end (`<chapter>-n<k>`, linking to `/history/sources#src-<id>`), the bridge (with its part notes list, if any), then a nav with the previous and next rendered parts (skipping parts not rendered; no link when there is none), the welcome page and the sources page.
- Sources page: the source list (`id="src-<id>"`, inside `<section id="sources">`) of every source cited on any page, part-level notes included, and the image credits (`id="credits"`) of every image used.
- `narration` renders as `<p class="narration" data-lang=..>` per language. CSS: `.narration{font-style:italic;color:var(--mute)}`.
- Each page: its own `<title>` (English; part pages are "<part title> · History of La Garriga") and `<meta name="description">` (English) with `data-desc-ca`/`data-desc-es`. The welcome description is `overview.description` and a part's is its teaser. The PostHog page property is `history` on the welcome page, `history/<part>`, or `history/sources`.

- [ ] **Step 1: Write the failing tests** against the fixture:
  - `renderSite returns welcome, each part and sources`: the exact key list.
  - `part page links notes to the sources page`: contains `href="/history/sources#src-g1"`.
  - `welcome guide links every chapter into its part`: contains `href="/history/spring#valley"` for each fixture chapter.
  - `timeline links into part pages`.
  - `part nav: the first part has no previous link, the last has no next`, and both link to `/history` and `/history/sources`.
  - `sources page lists only cited sources, sorted`, and `credits list only used images`.
  - `narration renders per language with class narration`.
  - `draft parts render only those pages`.
  - `a spring-only draft links only to the pages it emits` (Review Focus 8): using Task 1's `war` chapter and timeline entry and `springOnly(fixture)`, rendered with `{ parts: ["spring"] }`, it does not throw and: the keys are exactly `history.html`, `history/spring.html` and `history/sources.html`; the welcome timeline still contains the war entry's year and "Civil War" text, with no `<a` around it; the guide shows "Taken back" as text, with no link, teaser or chapter list; the spring page has no previous or next part link; and no page contains `href="/history/taken-back`. More generally, every `href="/history..."` on every page names a key of the Map (with `.html` added), and its fragment, if any, is an `id` on that page.
  - `a partial translation build reads no untranslated text of an unrendered part` (Review Focus 10): the fixture in all three languages, except that `taken-back`'s teaser and the `war` chapter are English only. `validateHistory` with `{ parts: ["spring"] }` (all languages) gives no error, and `renderSite` with `{ parts: ["spring"] }` does not throw, has `data-langs="en ca es"`, and no page contains the teaser's English text.
  - `every page keeps the no-JavaScript labels`: no `data-show` attribute in the static HTML.
  - `welcome notes use welcome-n anchors`: the welcome page has `id="welcome-n1"` and no `id="overview-n1"`, and keeps `id="overview"`.
  - `an English-only draft renders with langs en` (Review Focus 6): a fixture chapter paragraph with only `en` text, rendered with `{ parts: ["spring"], langs: ["en"] }`, does not throw, contains the English text, contains no `data-lang="ca"` or `data-lang="es"`, has exactly one language button (`data-l="en"`), and has `data-langs="en"` on `<html>`.
  - `a factual part opening resolves through the validator, renderer and coverage report` (Review Focus 7): the fixture part `spring` has an opening `p` block `"... {a}"` with `notes.a` citing a verified fact that no chapter cites. `validateHistory` gives no error; the part page has `<a href="#spring-n1">1</a>` in the opening and `<li id="spring-n1">` linking to `/history/sources#src-<id>`; the sources page lists that source; and `coverage()` reports the fact as added (and, with the fact in `v1Cited.valley`, not as dropped, both site-wide and with `parts: ["spring"]`). In `test/history-validate.test.mjs`: the same opening citing `{b}` with no `notes.b` gives `"parts.json part spring opening block 0 en: unknown note b"`, an uncited part note gives `"parts.json part spring note a: never cited"`, and a part id equal to a chapter id gives `"parts.json part valley: id is a chapter id"`.
- [ ] **Step 2: Run** `node --test test/history-render.test.mjs test/history-validate.test.mjs test/history-coverage.test.mjs`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement** part-level notes in the loader, validator and coverage report, then `renderSite`. Factor a `shell(...)` (see Interfaces) that both `renderSite` and the v1 `renderHistory` use, so the v1 output stays byte-identical (the existing v1 render tests and the freshness test prove it). Pass `langs` down to every per-language helper instead of reading `LANGS` directly; `renderHistory` passes `LANGS`.
- [ ] **Step 4: Run** `npm test`. Expected: all PASS, with `public/history.html` unchanged.
- [ ] **Step 5: Commit** `History: render a welcome page, part pages and a sources page`.

### Task 4: Language before paint, old links, missing-note fallback

**Files:**
- Create: `history/head.js`, `history/redirect.js`, `history/narrative-page.js`, `history/narrative/v1-note-anchors.json`
- Modify: `history/lib/load.mjs` (read `v1-note-anchors.json`), `history/lib/render.mjs` (inline `head.js` in every new page's `<head>`, `narrative-page.js` at the end of every new page, and `redirect.js` with its resolved maps on the welcome page only; add `v1NoteAnchors` and `resolveLegacyAnchors`)
- Not modified: `history/page.js`. `renderHistory` keeps inlining it byte for byte until Task 10 deletes both, so `public/history.html` and the v1 freshness test are untouched.
- Test: `test/history-render.test.mjs`, `test/history-page.test.mjs`

**Interfaces:**
- `head.js`: an IIFE that reads the page's languages from `document.documentElement.dataset.langs` (split on spaces; Task 3 renders it), then sets `document.documentElement.dataset.show` and `.lang` to the first of [stored `lge.lang`, browser language, the first page language] that is one of the page languages. A throwing `localStorage` counts as no stored value. It never writes to `localStorage`, so a visitor's stored choice survives a visit to an English-only draft.
- `narrative-page.js`: a copy of `history/page.js` with these changes. It starts from the current `root.dataset.show` instead of choosing again (the language buttons are only those rendered, so its language list is the page's). It sets `document.title` from `h1[data-lang=<lang>]` (part pages render the per-language title there) and the meta description from `data-desc-<lang>`. On part pages, if the hash names no element and matches `^(<chapter>)-n\d+$`, it scrolls to `#<chapter>`. Its PostHog `page` property is the page's own (Task 3).
- `v1-note-anchors.json`: the frozen table of every v1 note fragment, generated once from `history/content/` at the commit this task branches from and never regenerated. It is an object keyed by the v1 fragment without `#`, one entry per note of every chapter and of the overview (intro, blocks and timeline, numbered exactly as v1's `noteNumbers` does): `{ "war-n1": { "section": "war", "source": "<source id>", "facts": ["F-...", ...] }, "overview-n1": { "section": "overview", ... } }`, with `facts` sorted. `v1NoteAnchors(content)` in `render.mjs` produces it from v1 content using the v1 numbering, and is used only to generate the file and to test it. `loadHistory` returns the file as `content.v1Anchors`, read from the content dir (`history/narrative/` now, `history/content/` after Task 10), or `{}` when the dir has none (test fixtures). A build of the default content (Task 5's draft build; after Task 10, the default build) exits 1 when the file is missing.
- `resolveLegacyAnchors(content, v1Anchors) -> { notes: { [fragment]: url }, sources: string[] }`, run by `renderSite`. For each v1 fragment, the target is the note in the same section of the new content (the same chapter, or for `overview` the welcome page's notes) whose `source` is equal and whose fact set is equal to the frozen entry's; the first such note in rendering order wins. Its URL is `/history/<part>#<chapter>-n<new k>` for a chapter, or `/history#welcome-n<new k>` for the overview. When no note in that section matches, the target is the section itself: `/history/<part>#<chapter>`, or `/history#overview`. A number is never reused by position: the old number only selects the frozen entry. `sources` is the list of source ids cited anywhere in the rendered pages. Like Task 3's links, it targets rendered parts only: `renderSite` passes the rendered parts, and a v1 fragment of a chapter whose part is not rendered gets no entry in `notes`.
- `redirect.js`: `historyRedirect(hash, { chapterToPart, legacyNotes, citedSources }) -> string | null`. The rendered welcome page embeds the three maps as JSON. `chapterToPart` holds only chapters of rendered parts and `legacyNotes` only fragments that resolve to a rendered page, so in a draft a fragment for an unrendered part (`#war`, `#war-n1` in a spring-only draft) matches no rule below and gives `null`: the visitor stays on the welcome page, whose guide lists that part as text. Mapping, in order:
  - `#<fragment>` that is a key of `legacyNotes` goes to its resolved URL. This covers every v1 `#<chapter>-n<k>` and `#overview-n<k>`.
  - `#<chapter>-n<k>` that is not in the table (no such note in v1), for a chapter in `chapterToPart`, goes to `/history/<part>#<chapter>`.
  - `#<chapter>` for a chapter in `chapterToPart` goes to `/history/<part>#<chapter>`.
  - `#src-<id>` goes to `/history/sources#src-<id>` when `<id>` is in `citedSources`, and otherwise to `/history/sources#sources` (a source v1 cited that the new pages retired, or an unknown id).
  - `#sources` and `#credits` go to `/history/sources#<same>`.
  - `#overview`, `#welcome-n<k>`, an empty hash, a chapter or note of an unrendered part, or anything unknown give `null` (stay).
  On a non-null result the welcome page calls `location.replace`. A result on the welcome page itself (`/history#welcome-n<k>` or `/history#overview`) is not in the table, so it cannot loop.

- [ ] **Step 1: Write the failing tests:**
  - `v1-note-anchors.json matches what history/content numbers` (recompute with `v1NoteAnchors` from `history/content` and compare; deleted in Task 10).
  - `historyRedirect maps every chapter id` (loop over the 13 real chapter ids and the parts in the Global Constraints).
  - `historyRedirect maps a frozen note anchor to the same citation`: with a fixture whose v1 table has `war-n1` citing source S1 facts [F1], and new content whose war chapter cites S1 [F1] as its third note, `#war-n1` goes to `/history/taken-back#war-n3`.
  - `a reused note number that now names a different citation still lands on the original citation or the chapter` (Review Focus 1): with the same v1 table, new war content whose first note cites S2 [F2] and which cites S1 [F1] as note 4 gives `/history/taken-back#war-n4`; with S1 [F1] removed from the war chapter it gives `/history/taken-back#war`, never `#war-n1`. The same two cases for an overview fragment give `/history#welcome-n<k>` and `/history#overview`.
  - `historyRedirect sends sources and credits to the sources page` and `routes a retired source to the sources section` (Review Focus 2): with `g3-aig-refugi` in the v1 table but cited by no new page, `#src-g3-aig-refugi` goes to `/history/sources#sources`; a source still cited goes to `/history/sources#src-<id>`.
  - `a spring-only draft never redirects to an unrendered part` (Review Focus 8): render `springOnly(fixture)` (Task 3) with `{ parts: ["spring"] }` and read the maps embedded in the welcome page. `chapterToPart` has `valley` and `before` and no `war`; `legacyNotes` has no `war-n*` key; `historyRedirect("#war", maps)` and `historyRedirect("#war-n1", maps)` give `null`; `historyRedirect("#valley", maps)` gives `/history/spring#valley`. Rendered with all parts, `#war` gives `/history/taken-back#war`.
  - `head script runs before body`: in each rendered page, the `head.js` code occurs before `<body>`.
  - `head script picks the stored language`, `ignores an invalid stored language ("de")`, and `survives a throwing localStorage` (run it in `vm` with a stub `document`, `navigator` and `localStorage`; Review Focus 3).
  - `an English-only draft stays visible with stored Catalan` (Review Focus 6): render the Task 3 English-only fixture with `langs: ["en"]`, run `head.js` and then `narrative-page.js` in `vm` with `localStorage` holding `lge.lang = "ca"` and a Catalan browser language. Expected: no exception, `dataset.show` is `"en"`, `document.title` is the English heading, and `localStorage` still holds `"ca"`.
  - `a missing note anchor falls back to its chapter` (vm with a stub `getElementById`; Review Focus 1).
  - `new pages inline narrative-page.js and v1 still inlines page.js`: each `renderSite` page contains the code of `narrative-page.js`; `renderHistory` output contains the code of `history/page.js` and not that of `narrative-page.js` or `head.js`.
- [ ] **Step 2: Run** `npm test`. Expected: the new tests FAIL, and the existing `public/history.html is up to date` test PASSES.
- [ ] **Step 3: Implement**, and generate `v1-note-anchors.json` once with `v1NoteAnchors`. Do not edit `history/page.js`. v1 render does not inline `head.js`, `redirect.js` or `narrative-page.js`.
- [ ] **Step 4: Run** `npm test`. Expected: PASS, including the unchanged `public/history.html is up to date` test, which still compares `public/history.html` with `renderHistory(content())` byte for byte. Then run `git diff --exit-code origin/history/narrative -- history/page.js public/history.html`. Expected: exit 0 (neither file changed).
- [ ] **Step 5: Commit** `History: choose the language before first paint; map old links to part pages`.

### Task 5: Build, draft preview, rewrites, link check

**Files:**
- Create: `scripts/serve-history.mjs`
- Modify: `scripts/build-history.mjs`, `scripts/check-history-links.mjs`, `vercel.json`, `package.json` (scripts `history:draft`, `history:preview`)
- Test: `test/history-page.test.mjs`, `test/history-links.test.mjs`, `test/vercel-config.test.mjs`

**Interfaces:**
- `node scripts/build-history.mjs` (no flags): unchanged v1 build until Task 10.
- `node scripts/build-history.mjs --draft [--progress FILE] [--out DIR] [--content DIR] [--facts FILE]` is the narrative draft build. `--content` defaults to `history/narrative/` and `--progress` to `<content>/progress.json`; `--progress FILE` lets a translation be checked before it is committed. The shared dir (`sources.json`, `images.json`) is `history/content/` for the default content and DIR itself otherwise (test fixtures). Image files are checked the way the v1 build does it (build-history.mjs lines 20 to 22): in `public/history/img/` for the default content, where all 25 images live, and in `DIR/img/` for a fixture. It calls `validateHistory(content, { imageExists: (file) => existsSync(join(imageDir, file)), langs: progress.langs, parts: progress.parts })` and `renderSite(content, { parts: progress.parts, langs: progress.langs })`, so the pages carry only those languages' text, labels and buttons (Task 3). On success it replaces `DIR/history.html` and `DIR/history/` with each `renderSite` key written under DIR and the image dir's files copied to `DIR/history/img/`, so DIR is a site root; on a validation error it writes nothing. `--out` defaults to `/tmp/history-draft`, and a DIR inside `public/` is refused.
- `npm run history:draft` runs `--draft` and prints the output directory.
- `node scripts/serve-history.mjs DIR` (exports `serve(dir, port)`) is a `node:http` static server on `${PORT:-3011}`. It applies each `vercel.json` rewrite whose source is a literal path (so `/history`, `/history/<part>` and `/history/sources` resolve as on Vercel), serves files under DIR only, and answers 404 otherwise (the favicons and the agenda link are not part of a draft). `npm run history:preview` runs `history:draft` and then serves `/tmp/history-draft`; with portless: `portless history-draft npm run history:preview`.
- `vercel.json` rewrites, after the BotID rewrites and the existing `/history`: one explicit entry per part slug plus `sources`, each `/history/<slug>` to `/history/<slug>.html`. There is no wildcard, so `/history/img/*` is never rewritten.
- `check-history-links.mjs` collects every `<a href="http...">` from every `.html` file under `public/history/` plus `public/history.html` (`historyLinks(publicDir)`, exported for the test). A HEAD that fails (any non-2xx status or a network error) is retried with GET, and the GET status decides. This carries forward the v1 finding that 19 `invarquit.cultura.gencat.cat/api/...` records answer HEAD with 404 and GET with 200 (`docs/history/verification.md`, "Source link check").

- [ ] **Step 1: Write the failing tests:** `vercel.json rewrites each part and sources, after BotID` (the five slugs from the Global Constraints, hard-coded: `parts.json` does not exist until Task 6), `no rewrite matches /history/img/x.jpg` (Review Focus 4: evaluate each rewrite's `source` against the path), `link checker reads every history page`, `HEAD 404 is retried with GET` (Review Focus 11; replaces the existing `HEAD 404 fails without a GET retry`: stub HEAD 404 and GET 200 gives ok with methods `["HEAD", "GET"]`; HEAD 404 and GET 404 gives not ok with status 404), `--progress FILE overrides progress.json`, `draft build carries progress.langs` (Review Focus 6: a fixture progress file with `langs: ["en"]` and an English-only paragraph builds with exit 0, and the written part page has `data-langs="en"` and no `data-lang="ca"`), `draft build writes only to --out` (run with a temp `--out` on the fixture: the pages and `history/img/<file>` are there, `public/` mtimes are unchanged, and `--out public/x` exits 1), `preview serves pages, images and routes` (build the fixture with progress `{ parts: ["spring"], langs: ["en"] }` into a temp dir and `serve` it on port 0: `/history`, `/history/spring` and `/history/sources` answer 200 with their pages, `/history/img/<fixture file>` answers the image bytes, and `/history/taken-back` and `/history/../package.json` answer 404), and `an English-only draft with a figure validates` (Review Focus 9: a fixture spring chapter with a figure block whose image file is in the fixture's `img/`, with progress `{ parts: ["spring"], langs: ["en"] }`, builds with exit 0 and the part page has the `<img>`; with the file removed from the scratch copy's `img/`, the build exits 1 with `images.json image <id>: missing file <file>`).
- [ ] **Step 2: Run** `npm test`. Expected: FAIL.
- [ ] **Step 3: Implement.** The vercel.json part entries may land before the pages exist: a rewrite to a missing file returns 404 on `main` only if `main` is deployed, and this branch is not merged until Task 10.
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `History: narrative draft build, part rewrites, link check over every page`.

### Task 6: Sample part, "The spring", in English (owner checkpoint)

**Files:**
- Create: `history/narrative/parts.json` (all five parts: id, title in three languages, chapters. Teaser, opening and bridge only for `spring`), `history/narrative/progress.json` = `{ "parts": ["spring"], "langs": ["en"] }`, `history/narrative/overview.json` (copied from v1 plus a `description`)
- Modify: `history/narrative/chapters/01-valley.json`, `02-before.json` (first copy all 13 chapters from `history/content/chapters/` unchanged)

**Interfaces:**
- Consumes: Tasks 1 to 5. Translated part titles go through the Task 9 check like any other text.

- [ ] **Step 1:** Copy the 13 v1 chapters and the overview into `history/narrative/`. Write `parts.json` and `progress.json`.
- [ ] **Step 2:** Rewrite chapters `valley` and `before` in English in the narrative voice. Keep every claim tied to its notes, and keep ids, notes and figures. Write the `spring` part's teaser, opening and bridge (narration, or cited paragraphs for anything that happened, whose markers resolve against the part's own `notes` in `parts.json`; see Task 3). Leave the ca/es text as v1 for now (not validated: `progress.langs` is `["en"]`).
- [ ] **Step 3: Run** `npm run history:draft`. Expected: exit 0 and the part page written, with the sample part's figures checked against `public/history/img/` (Review Focus 9). Then run `node scripts/history-coverage.mjs --parts spring`. Expected: exit 0, with the dropped list printed. Then run `npm run history:preview` (with portless, Task 5) and open `/history/spring`: the figures load from `/history/img/`, and the guide and nav links resolve.
- [ ] **Step 4: Claim check.** A fresh agent is given only: the draft page (reading order and narration), the content JSON behind it (the part's chapter files and its `parts.json` entry, where each marker's note lists its fact ids), `facts.json`, and the v1 claim-check instructions in `docs/history/verification.md`. It checks every cited sentence against the facts listed by that marker's own note in the JSON, not any fact that shares the note's source and locator (the page cannot tell two such notes apart), and every narration block for a hidden fact or a theme claim past the evidence. Later checks (Tasks 7 to 9) get the same input. Fix and re-check until it passes. Save its report under `docs/history/verification/narrative-spring-en.md`.
- [ ] **Step 5: Commit, open the PR to `history/narrative`, and stop for the owner.** The PR body carries: a screenshot of the part page taken from the Step 3 preview, the coverage report (each dropped fact restored or kept out with a reason), and the claim-check result. The owner signs off on voice and coverage before Task 7 starts. Their changes to the voice apply to every later part.

### Task 7: Parts "owners", "resort", "taken-back", "town" in English

One sub-task (and PR) per part, in this order: `owners`, `resort`, `taken-back`, `town`. Each repeats Task 6 steps 2 to 4 for its chapters and part entry (writing the part's teaser, opening and bridge, which the validator requires once the part is in `progress.parts`), and adds its id to `progress.parts`. Its claim-check report goes to `docs/history/verification/narrative-<part>-en.md`.

- `resort` and `taken-back` carry the "repurposed resort" motif (villas and spa buildings put to other uses), each use cited.
- `town`: industry, culture and people link to the theme lightly or not at all. Growth may cite `F-growth-segregated` in the study's own terms ("at least territorially").
- Each PR body carries that part's coverage report (`--parts <part>`).

### Task 8: Welcome page in English

**Files:** `history/narrative/overview.json`

- [ ] **Step 1:** Write the opening that states the thesis as cited paragraphs (draw on the facts listed under Theme in the spec), the narration lead-in, and the description. Keep the timeline, and re-check that each year is cited (the validator does this).
- [ ] **Step 2:** Run `npm run history:draft` with `progress.parts` listing all five parts. Expected: exit 0. Then run `node scripts/history-coverage.mjs`. Expected: exit 0.
- [ ] **Step 3:** A fresh claim check of the welcome page, as in Task 6 step 4, with `overview.json` as its content JSON. Report to `docs/history/verification/narrative-welcome-en.md`.
- [ ] **Step 4:** Commit and open the PR.

### Task 9: Catalan and Spanish

The welcome page first, then one sub-task per part, each translating into both languages.

- [ ] **Step 1:** Translate the welcome page (`overview.json`: intro, blocks, timeline, description and note locators) and every part title. This comes first because every draft build renders the welcome page, and validates it, in each requested language. Then, per part, translate every block, chapter title, teaser, opening, bridge and note locator. Each block keeps exactly the English notes, and narration keeps none. Catalan names stay Catalan.
- [ ] **Step 2:** Add `"ca", "es"` to `progress.langs` only once every part is translated. Before that, check translated parts with a scratch progress file `{ "parts": [<translated parts>], "langs": ["en", "ca", "es"] }` passed as `--progress FILE` (Task 5). That build renders the welcome page and the selected parts in all three languages; every other part shows only its title (Task 3), so its untranslated teaser and chapters are never read.
- [ ] **Step 3:** A fresh checker per language re-runs the claim check on the translation, with the Task 6 step 4 input plus the English, and compares it with the English for added or dropped facts or tone. Reports go to `docs/history/verification/narrative-<page>-<lang>.md`.
- [ ] **Step 4:** Run `npm run history:draft`. Expected: exit 0 with all parts and languages. Commit and open the PR.

### Task 10: Release

**Files:** `history/content/` (replaced by the narrative content), `public/history.html`, `public/history/*.html`, `scripts/build-history.mjs`, `scripts/history-coverage.mjs`, `history/lib/load.mjs`, `history/lib/render.mjs`, `package.json`, tests (`test/history-page.test.mjs`, `test/history-render.test.mjs` and its fixture `test/fixtures/history/`, `test/history-coverage.test.mjs`)

- [ ] **Step 1:** Move `history/narrative/{overview,parts,excluded-facts}.json` and `chapters/` into `history/content/`. Delete `progress.json`, `v1-cited-facts.json` (keep it under `docs/history/` as the record the coverage report used) and `history/narrative/`. Move `history/narrative/v1-note-anchors.json` to `history/content/v1-note-anchors.json`: it stays as the frozen input of the old-link redirect and is never regenerated. Make the narrative build the default (`node scripts/build-history.mjs` validates and renders all parts in all of `LANGS` and writes each `renderSite` key under `--out DIR`, default `public/`), and remove `renderHistory`, `v1NoteAnchors` and `history/page.js`. `history/narrative-page.js` stays as the page script. `scripts/history-coverage.mjs` now reads `history/content/` and `docs/history/v1-cited-facts.json`.
- [ ] **Step 1b: Retire the draft preview.** Without `progress.json` and `history/narrative/` it has nothing to read. Remove the `history:draft` and `history:preview` scripts from `package.json`, `scripts/serve-history.mjs`, the `--draft` and `--progress` flags from `scripts/build-history.mjs`, and the `progress.json` read from `load.mjs`. Delete the Task 5 tests `--progress FILE overrides progress.json`, `draft build carries progress.langs`, `draft build writes only to --out` and `preview serves pages, images and routes`. Keep the Review Focus 9 image check as a full build: `an English-only draft with a figure validates` becomes `a fixture with a figure builds`, with the fixture text in all three languages, and still exits 1 with `images.json image <id>: missing file <file>` when the file is removed. `renderSite`'s and `validateHistory`'s `parts` and `langs` options stay, with their unit tests. A later partial rewrite can bring a draft command back with its own input.
- [ ] **Step 2:** Update `test/history-page.test.mjs` so every built page is up to date (`renderSite(content())` equals each file under `public/`) and the real content is valid in all languages and parts. Delete the Task 2 test that compares the frozen v1 list and the Task 4 test that compares `v1-note-anchors.json` with v1 content (that content is gone); the redirect tests keep running against the frozen table.
- [ ] **Step 3: Migrate `test/history-render.test.mjs`.** It imports `renderHistory` (line 10), reads `history/page.js` as `pageScript` (line 16) and runs it in `vm` in `runPage` (line 231), and its last test, `build refuses invalid content`, runs the CLI on `test/fixtures/history/` with `--out` as one file. After Step 1 none of that exists, so the suite would not load. Move it to the multi-page output and keep what it checks:
  - Fixture: add a `parts.json` to `test/fixtures/history/` that puts its two chapters (`before`, `war`) in parts, so the existing note, escaping, italics, figure and credit cases keep their content. `render()` becomes `renderSite(fixture())`, and each test reads the page it needs from the Map.
  - Link integrity: `every internal link resolves` checks every page: each `href="#x"` names an `id` on the same page, each `href="/history/<page>#x"` names an `id` on that page of the Map, and ids are unique per page. The SVG gradient test runs on each page.
  - v1-only shapes become their multi-page form: the timeline and guide test expects `/history/<part>#<chapter>` links and `welcome-n<k>` anchors, and chapter notes link to `/history/sources#src-<id>`. The sources and credits test reads `history/sources.html`.
  - Language switch: `pageScript` points to `history/narrative-page.js`, and `runPage` runs `history/head.js` first (it now chooses the language), with a stub `<html data-langs="en ca es">`, `h1[data-lang=..]` and `data-desc-<lang>`. Keep `sets data-show on load`, `survives bad storage`, `buttons translate alts, store the choice and track the switch` and `blocked storage writes leave the switch working`. Keep the no-JavaScript labels test on every page.
  - Deep links: keep the font re-scroll tests (lines 307 to 385) on `narrative-page.js`, and the web-font test on every page.
  - CLI: `build refuses invalid content` passes `--out` as a scratch directory. Invalid content exits 1, writes no page into it, and leaves a page already there unchanged.
- [ ] **Step 4: Run** `node scripts/build-history.mjs && npm test`. Expected: PASS, with no test importing `renderHistory` or reading `history/page.js` (`grep -rn "renderHistory\|page\.js" test/` finds only `narrative-page.js`), and nothing calling a removed flag or file (`grep -rn "\-\-draft\|\-\-progress\|progress\.json\|history:draft\|history:preview\|serve-history\|history/narrative/" scripts/ history/ test/ package.json` finds nothing). Then run `node scripts/history-coverage.mjs`. Expected: exit 0; its output is the final coverage report for Step 6. Then run `node scripts/check-history-links.mjs`. Expected: all links OK. A link still failing after its GET retry is re-requested by hand (a 429 is a rate limit: retry later) and opened to confirm its content before it counts as dead; a dead source goes through v1's "Source change check" (`docs/history/verification.md`). Record the run in `docs/history/verification.md`.
- [ ] **Step 5:** Run the local site (`portless lagarriga-events sh -c 'npx vercel dev --listen $PORT --yes'`) and take screenshots of the welcome page, each part and the sources page in EN, CA and ES, at 1280px and 390px wide. Check: no flash of all three languages on load, `/history#war` lands on the war chapter in `/history/taken-back`, a v1 note link such as `/history#war-n1` lands on the same citation (or the war chapter), `/history#src-<id>` lands on the sources page, `/history/img/<file>` loads, and the corrections "Report a mistake" link (if PR #13 has landed) appears on each chapter section.
- [ ] **Step 6:** Open the PR from `history/narrative` to `main`. Body: the screenshots, the final coverage report for the owner's sign-off, links to every claim-check report, and a note that issue #12 is fixed (`Closes #12`).
- [ ] **Step 7:** After merge, ask the owner before the production deploy. Deploy with `vercel deploy --prod --scope oren-goldbergs-projects-c0a37bd5`, then `vercel cache purge --type cdn --yes --scope oren-goldbergs-projects-c0a37bd5`. Check the live `/history`, a part page and `/history#war`.

## Sequencing with the corrections PR (#13)

Whichever lands second adapts to the other. If #13's implementation lands on `main` first, merge `main` into `history/narrative` and put the report link on each chapter section in `renderSite` (Task 3's part page), with a render test that every chapter section has it. If this release lands first, #13's implementation targets `renderSite`.
