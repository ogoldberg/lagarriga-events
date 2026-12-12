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

1. A v1 note link such as `/history#war-n9` whose note number no longer exists after the rewrite should land on the chapter (`#war`), not the top of the page (test in Task 4).
2. A v1 link to `#src-<id>`, `#sources` or `#credits` should go to the sources page, and `#overview-n<k>` should stay on the welcome page (test in Task 4).
3. A visitor whose stored `lge.lang` is invalid (for example `"de"`), or whose `localStorage` throws, should get the browser language or English with no error, before first paint (test in Task 4).
4. `/history/img/<file>` must still serve the image, not be rewritten to a part page (test in Task 5).
5. A translation that adds or drops a note marker against the English should fail the build, including in a narration block, where any marker at all is an error (test in Task 1).

---

## File structure

- `history/lib/load.mjs`: also reads `parts.json`, `excluded-facts.json` and `progress.json` when present.
- `history/lib/validate.mjs`: `narration` blocks, parts, exclusions, and validation limited to the given languages and parts.
- `history/lib/render.mjs`: becomes `renderSite(content) -> Map<path, html>`, plus a shared page shell. `renderHistory` (v1) stays until Task 10 removes it.
- `history/page.js`: language switch, per-page title and description, and missing-note fallback.
- `history/head.js` (new): language before first paint, inlined in `<head>`.
- `history/redirect.js` (new): old-link mapping on the welcome page.
- `scripts/history-coverage.mjs` (new): coverage report.
- `scripts/build-history.mjs`: writes every page and supports `--draft`.
- `scripts/check-history-links.mjs`: reads every built page.
- `history/narrative/` (new): `overview.json`, `parts.json`, `chapters/*.json`, `excluded-facts.json`, `v1-cited-facts.json`, `progress.json`. Sources and images are read from `history/content/` until Task 10.
- `vercel.json`: part rewrites.
- Tests: `test/history-validate.test.mjs`, `test/history-render.test.mjs`, `test/history-page.test.mjs`, `test/history-links.test.mjs`, `test/vercel-config.test.mjs`, `test/history-coverage.test.mjs` (new), and fixtures under `test/fixtures/history-narrative/`.

---

### Task 1: Parts, narration and partial validation

**Files:**
- Modify: `history/lib/load.mjs`, `history/lib/validate.mjs`
- Test: `test/history-validate.test.mjs`, fixture `test/fixtures/history-narrative/` (two chapters, two parts, a facts file and a sources file)

**Interfaces:**
- Produces: `loadHistory(dir, factsPath, { sharedDir } = {})` also returns `parts` (array), `excludedFacts` (`Map<factId, reason>`) and `progress` (`{ parts: string[], langs: string[] } | undefined`). `sharedDir` defaults to `dir` and supplies `sources.json`, `images.json` and `img/`.
- Produces: `validateHistory(content, { imageExists, langs = LANGS, parts })`. When `parts` is given, only those parts and their chapters are checked for text. The structural checks on `parts.json` always run.
- `parts.json` entry: `{ id, title: {en,ca,es}, chapters: string[], teaser: {..}, opening: Block[], bridge: Block[] }`. `opening` and `bridge` hold `narration` or `p` blocks. The last part's `bridge` may be empty.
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
  - `a translation with a different marker set fails` (Review Focus 5): `p` with `{a}` in English and `{a}{b}` in Spanish gives `"different notes across languages"`.

- [ ] **Step 2: Run** `node --test test/history-validate.test.mjs`. Expected: the new tests FAIL and the existing ones PASS.

- [ ] **Step 3: Implement.** In `load.mjs`, read `parts.json` (array, required when present in the dir), `excluded-facts.json` (array of `{id, reason}` into a Map, default empty) and `progress.json` (optional). In `validate.mjs`, add the `narration` case to `checkSection` (digit check `/\p{N}/u`, any marker is an error), `checkParts(parts)`, the excluded-fact check in the note loop, and the `langs`/`parts` filters: `checkTranslations` iterates `langs`, and the chapter loop skips chapters outside the selected parts. Reserved part ids: `img`, `sources`, `credits`, `legends` (kept for the future legends page). Existing v1 calls without `parts` behave exactly as before.

- [ ] **Step 4: Run** `npm test`. Expected: all PASS, including the unchanged v1 real-content test.

- [ ] **Step 5: Commit** `History: parts, narration blocks and partial validation`.

### Task 2: Exclusion list and coverage report

**Files:**
- Create: `scripts/history-coverage.mjs`, `history/narrative/excluded-facts.json`, `history/narrative/v1-cited-facts.json`
- Test: `test/history-coverage.test.mjs`

**Interfaces:**
- Produces: `coverage({ v1Cited: Set<string>, content }) -> { dropped: string[], added: string[], excludedCited: string[] }`, exported from `scripts/history-coverage.mjs`. Run as a CLI, `node scripts/history-coverage.mjs [--parts a,b]` prints dropped and added fact ids with each fact's claim, and exits 1 if `excludedCited` is non-empty. With `--parts`, only facts whose `chapter` belongs to those parts count.
- `v1-cited-facts.json`: a sorted array of the 689 fact ids cited by v1 (chapters plus overview) at the commit this task branches from. It is generated once and never regenerated.
- `excluded-facts.json`: one `{ id, reason }` per fact v1 left out on purpose, drawn from the 11 verified facts v1 does not cite. The reason is taken from `docs/history/verification.md` (for example `F-war-bombing-13-dead-wiki`: "Wikipedia-only; the 2024 list gives 15"). A fact that v1 left out for no recorded reason is not listed; it goes in the PR body as a question for the owner.

- [ ] **Step 1: Write the failing tests:** `coverage reports a dropped fact`, `coverage reports an added fact`, `coverage flags a cited excluded fact`, `--parts limits to those parts' chapters`, and `v1-cited-facts.json matches what history/content cites` (recompute from `history/content` and compare; this test is deleted in Task 10).
- [ ] **Step 2: Run** `node --test test/history-coverage.test.mjs`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement** the module and generate both JSON files. Write each exclusion reason from the verification log, quoting the log entry's line in the PR body.
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `History: fact exclusion list and coverage report`.

### Task 3: Multi-page renderer

**Files:**
- Modify: `history/lib/render.mjs`
- Test: `test/history-render.test.mjs`

**Interfaces:**
- Consumes: Task 1's content shape.
- Produces: `renderSite(content, { parts } = {}) -> Map<string, string>`. Keys: `"history.html"`, `"history/<part>.html"` for each rendered part, and `"history/sources.html"`. With `parts` given (draft), only those part pages are rendered, and the welcome page lists the other parts without links.
- Welcome page: `overview` intro (cited, notes at its end as now, anchor ids `overview-n<k>`), its blocks, then a guide: for each part, its title linked to `/history/<part>`, its teaser, and its chapters each linked to `/history/<part>#<chapter>`. Then the timeline as "The long view", each entry linking to `/history/<part>#<chapter>`.
- Part page: the part title as the page heading, the opening, each chapter as `<section class="chapter" id="<chapter>">` with its notes at its end (`<chapter>-n<k>`, linking to `/history/sources#src-<id>`), the bridge, then a nav with previous part, next part, the welcome page and the sources page.
- Sources page: the source list (`id="src-<id>"`) of every source cited on any page, and the image credits (`id="credits"`) of every image used.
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
  - `every page keeps the no-JavaScript labels`: no `data-show` attribute in the static HTML.
- [ ] **Step 2: Run** `node --test test/history-render.test.mjs`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement** `renderSite`. Factor a `shell({ title, description, heading, body, page })` that both `renderSite` and the v1 `renderHistory` use, so the v1 output stays byte-identical (the existing v1 render tests and the freshness test prove it).
- [ ] **Step 4: Run** `npm test`. Expected: all PASS, with `public/history.html` unchanged.
- [ ] **Step 5: Commit** `History: render a welcome page, part pages and a sources page`.

### Task 4: Language before paint, old links, missing-note fallback

**Files:**
- Create: `history/head.js`, `history/redirect.js`
- Modify: `history/page.js`, `history/lib/render.mjs` (inline `head.js` in every new page's `<head>`, and `redirect.js` on the welcome page only)
- Test: `test/history-render.test.mjs`, `test/history-page.test.mjs`

**Interfaces:**
- `head.js`: an IIFE that sets `document.documentElement.dataset.show` and `.lang` from the first of [stored `lge.lang`, browser language, `"en"`] that is in `["en","ca","es"]`. A throwing `localStorage` counts as no stored value.
- `page.js`: starts from the current `root.dataset.show` instead of choosing again. It sets `document.title` from `h1[data-lang=<lang>]` (part pages render the per-language title there) and the meta description from `data-desc-<lang>`.
- `redirect.js`: `historyRedirect(hash, chapterToPart) -> string | null`. The rendered page embeds the map as JSON. Mapping: `#<chapter>` and `#<chapter>-n<k>` go to `/history/<part>#<same>`; `#src-<id>`, `#sources` and `#credits` go to `/history/sources#<same>`; `#overview`, `#overview-n<k>`, an empty hash or anything unknown give `null` (stay). On a non-null result the welcome page calls `location.replace`.
- `page.js` on part pages: if the hash names no element and matches `^(<chapter>)-n\d+$`, scroll to `#<chapter>`.

- [ ] **Step 1: Write the failing tests:**
  - `historyRedirect maps every chapter id` (loop over the 13 real chapter ids and the parts in the Global Constraints).
  - `historyRedirect maps a note anchor`: `#war-n3` goes to `/history/taken-back#war-n3`.
  - `historyRedirect sends sources and credits to the sources page` and `keeps overview anchors` (Review Focus 2).
  - `head script runs before body`: in each rendered page, the `head.js` code occurs before `<body>`.
  - `head script picks the stored language`, `ignores an invalid stored language ("de")`, and `survives a throwing localStorage` (run it in `vm` with a stub `document`, `navigator` and `localStorage`; Review Focus 3).
  - `a missing note anchor falls back to its chapter` (vm with a stub `getElementById`; Review Focus 1).
- [ ] **Step 2: Run** `npm test`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement.** Keep v1 `public/history.html` unchanged: v1 render does not inline `head.js` or `redirect.js`.
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `History: choose the language before first paint; map old links to part pages`.

### Task 5: Build, draft preview, rewrites, link check

**Files:**
- Modify: `scripts/build-history.mjs`, `scripts/check-history-links.mjs`, `vercel.json`, `package.json` (script `history:draft`)
- Test: `test/history-page.test.mjs`, `test/history-links.test.mjs`, `test/vercel-config.test.mjs`

**Interfaces:**
- `node scripts/build-history.mjs` (no flags): unchanged v1 build until Task 10.
- `node scripts/build-history.mjs --narrative [--draft] [--progress FILE] [--out DIR]` builds from `history/narrative/` (shared sources and images from `history/content/`). `--draft` validates and renders only `progress.parts` in `progress.langs`, writes to `--out` (default `/tmp/history-draft`), and never writes to `public/`. `--progress FILE` reads the parts and languages from FILE instead of `history/narrative/progress.json` (for checking a translation before it is committed). Without `--draft`, `--narrative` writes `renderSite` output under `public/` (used in Task 10).
- `npm run history:draft` runs `--narrative --draft` and prints the output directory.
- `vercel.json` rewrites, after the BotID rewrites and the existing `/history`: one explicit entry per part slug plus `sources`, each `/history/<slug>` to `/history/<slug>.html`. There is no wildcard, so `/history/img/*` is never rewritten.
- `check-history-links.mjs` collects external links from every `.html` file under `public/history/` plus `public/history.html`.

- [ ] **Step 1: Write the failing tests:** `vercel.json rewrites each part and sources, after BotID`, `no rewrite matches /history/img/x.jpg` (Review Focus 4: evaluate each rewrite's `source` against the path), `link checker reads every history page`, and `--progress FILE overrides progress.json`, and `draft build writes only to --out` (run with a temp `--out` on the fixture and assert `public/` mtimes are unchanged).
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
- [ ] **Step 2:** Rewrite chapters `valley` and `before` in English in the narrative voice. Keep every claim tied to its notes, and keep ids, notes and figures. Write the `spring` part's teaser, opening and bridge (narration, or cited paragraphs for anything that happened). Leave the ca/es text as v1 for now (not validated: `progress.langs` is `["en"]`).
- [ ] **Step 3: Run** `npm run history:draft`. Expected: exit 0 and the part page written. Then run `node scripts/history-coverage.mjs --parts spring`. Expected: exit 0, with the dropped list printed.
- [ ] **Step 4: Claim check.** A fresh agent, given only the draft page, `facts.json` and the v1 claim-check instructions in `docs/history/verification.md`, checks every cited sentence against its facts, and every narration block for a hidden fact or a theme claim past the evidence. Fix and re-check until it passes. Save its report under `docs/history/verification/narrative-spring-en.md`.
- [ ] **Step 5: Commit, open the PR to `history/narrative`, and stop for the owner.** The PR body carries: a screenshot of the part page, the coverage report (each dropped fact restored or kept out with a reason), and the claim-check result. The owner signs off on voice and coverage before Task 7 starts. Their changes to the voice apply to every later part.

### Task 7: Parts "owners", "resort", "taken-back", "town" in English

One sub-task (and PR) per part, in this order: `owners`, `resort`, `taken-back`, `town`. Each repeats Task 6 steps 2 to 4 for its chapters and part entry, and adds its id to `progress.parts`. Its claim-check report goes to `docs/history/verification/narrative-<part>-en.md`.

- `resort` and `taken-back` carry the "repurposed resort" motif (villas and spa buildings put to other uses), each use cited.
- `town`: industry, culture and people link to the theme lightly or not at all. Growth may cite `F-growth-segregated` in the study's own terms ("at least territorially").
- Each PR body carries that part's coverage report.

### Task 8: Welcome page in English

**Files:** `history/narrative/overview.json`

- [ ] **Step 1:** Write the opening that states the thesis as cited paragraphs (draw on the facts listed under Theme in the spec), the narration lead-in, and the description. Keep the timeline, and re-check that each year is cited (the validator does this).
- [ ] **Step 2:** Run `npm run history:draft` with `progress.parts` listing all five parts. Expected: exit 0. Then run `node scripts/history-coverage.mjs`. Expected: exit 0.
- [ ] **Step 3:** A fresh claim check of the welcome page, as in Task 6 step 4. Report to `docs/history/verification/narrative-welcome-en.md`.
- [ ] **Step 4:** Commit and open the PR.

### Task 9: Catalan and Spanish

One sub-task per part plus the welcome page, each translating into both languages.

- [ ] **Step 1:** Translate every block, title, teaser, opening, bridge and description. Each block keeps exactly the English notes, and narration keeps none. Catalan names stay Catalan.
- [ ] **Step 2:** Add `"ca", "es"` to `progress.langs` only once every part is translated. Before that, check translated parts with a scratch progress file passed as `--progress FILE` (Task 5).
- [ ] **Step 3:** A fresh checker per language re-runs the claim check on the translation against the facts, and compares it with the English for added or dropped facts or tone. Reports go to `docs/history/verification/narrative-<page>-<lang>.md`.
- [ ] **Step 4:** Run `npm run history:draft`. Expected: exit 0 with all parts and languages. Commit and open the PR.

### Task 10: Release

**Files:** `history/content/` (replaced by the narrative content), `public/history.html`, `public/history/*.html`, `scripts/build-history.mjs`, `history/lib/render.mjs`, tests

- [ ] **Step 1:** Move `history/narrative/{overview,parts,excluded-facts}.json` and `chapters/` into `history/content/`. Delete `progress.json`, `v1-cited-facts.json` (keep it under `docs/history/` as the record the coverage report used) and `history/narrative/`. Make the narrative build the default, and remove `renderHistory` and the `--narrative` flag.
- [ ] **Step 2:** Update `test/history-page.test.mjs` so every built page is up to date (`renderSite(content())` equals each file under `public/`) and the real content is valid in all languages and parts. Delete the Task 2 test that compares the frozen v1 list.
- [ ] **Step 3: Run** `node scripts/build-history.mjs && npm test`. Expected: PASS. Then run `node scripts/check-history-links.mjs`. Expected: all links OK.
- [ ] **Step 4:** Run the local site (`portless lagarriga-events sh -c 'npx vercel dev --listen $PORT --yes'`) and take screenshots of the welcome page, each part and the sources page in EN, CA and ES, at 1280px and 390px wide. Check: no flash of all three languages on load, `/history#war` lands on the war chapter in `/history/taken-back`, `/history#src-<id>` lands on the sources page, `/history/img/<file>` loads, and the corrections "Report a mistake" link (if PR #13 has landed) appears on each chapter section.
- [ ] **Step 5:** Open the PR from `history/narrative` to `main`. Body: the screenshots, the final coverage report for the owner's sign-off, links to every claim-check report, and a note that issue #12 is fixed (`Closes #12`).
- [ ] **Step 6:** After merge, ask the owner before the production deploy. Deploy with `vercel deploy --prod --scope oren-goldbergs-projects-c0a37bd5`, then `vercel cache purge --type cdn --yes --scope oren-goldbergs-projects-c0a37bd5`. Check the live `/history`, a part page and `/history#war`.

## Sequencing with the corrections PR (#13)

Whichever lands second adapts to the other. If #13's implementation lands on `main` first, merge `main` into `history/narrative` and put the report link on each chapter section in `renderSite` (Task 3's part page), with a render test that every chapter section has it. If this release lands first, #13's implementation targets `renderSite`.
