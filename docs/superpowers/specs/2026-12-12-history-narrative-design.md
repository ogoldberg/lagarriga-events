# History of La Garriga as a narrative in five parts: design

Date: 2026-12-12. Status: draft for the owner's approval.

Builds on `2026-12-11-history-page-design.md` (the v1 page, live at `/history`). Everything that design requires of facts, sources, verification, translation and images still holds unless this document changes it.

## Intent

The v1 page is accurate and fully cited, but it reads like a reference work: thirteen chapters in one long scroll, each a list of sourced statements. The owner wants it to read like a story told by a person who knows the town: a warm welcome page that states a thesis, one theme that ties the chapters together, mostly facts but written in a human voice, and split over several pages instead of one long scroll.

The owner's rule from v1 is unchanged: everything has a citation, every source is linked, nothing is made up. The narrative voice must not weaken that.

## Theme (approved by the owner on 2026-12-12)

**"One spring, and the long argument over who it is for."**

La Garriga has one natural hot spring, at the placeta de Santa Isabel. The town formed around it, and its history keeps returning to disputes over that water and over the town itself: who may use the water, who holds jurisdiction over the town, who the villas and the spa are built for, and whose memory is kept.

The theme rests on facts already verified in `docs/history/facts.json`:

- `F-valley-single-spring`: only one spring reaches the surface, at the placeta de Santa Isabel.
- `F-medieval-nucleus-around-spring`: the original centre formed around it.
- `F-valley-access-disputes`: private interests often contested public access to the water.
- `F-spa-pou-calent-1863`, `F-spa-pou-calent-1891-ruling`: the 1863 proceedings over the Pou Calent, and the 1891 ruling that communal use was lawful.
- `F-valley-hot-water-privilege-lost`: most central houses lost their free hot water as exploitation grew.
- `F-medieval-alienations`: the kings sold or pledged the jurisdiction, and the town bought itself back each time.
- `F-railway-villa-de-aguas-1883`: the old village set against the new railway quarter, "a villa de aguas".
- `F-war-refugees-in-villas`: the summer villas housed refugees in the war.
- `F-growth-segregated`: migrants and natives were segregated, at least territorially.

Cautions, which bind the writing:

- "Argument" means documented disputes: lawsuits, sales of jurisdiction, municipalisation, segregation as a study found it. It never means a general resentment of visitors or newcomers; no source says that.
- The "repurposed resort" (villas and spa buildings put to other uses: refugees, a military hospital, commuter homes) is the motif for the resort and war parts and for growth. The industry, culture and people chapters link to the theme lightly or not at all; the text does not force them in.
- The thesis is an interpretation. It is stated on the welcome page in cited sentences (see Narration below), so a reader can see what it rests on.

## Goals

- `/history` becomes a welcome page: a short opening in the narrative voice that states the thesis, a guide to the five parts (each with a one-line teaser and a link), and the existing timeline strip as "the long view".
- Five part pages, each a chapter of the argument, holding the existing thirteen chapters as sections:
  1. **The spring**: the valley and the hot water; before La Garriga (chapters `valley`, `before`).
  2. **Who owns the town**: medieval origins; royal cure and early modern village (`medieval`, `royal`).
  3. **The resort**: the spa town; railway and summer colony; modernisme (`spa`, `railway`, `modernisme`).
  4. **Taken back**: war; dictatorship and recovered memory (`war`, `memory`).
  5. **The town that stayed**: work and industry; festivals and culture; people; from village to commuter town (`industry`, `culture`, `people`, `growth`).
- A sources page with the full source list and image credits, linked from every page. Each part page keeps the notes of its own chapters, at the end of each chapter as now.
- Every chapter's text rewritten in the narrative voice in English, then translated into Catalan and Spanish, and all of it fact-checked again.
- Each part opens with a short framing passage and ends with a bridge to the next part; part pages have previous/next links and a link back to the welcome page.
- Old shared links keep working: `/history#war` lands on the war chapter in its part page.
- No flash of all three languages when a page loads (issue #12): every new page chooses its language before first paint.

## Non-goals

- No new research beyond what the rewrite needs. If a sentence needs a fact not in `facts.json`, it goes through the v1 research and independent verification process first; otherwise the sentence is not written.
- No change to which chapters exist, their ids, or their order. No change to the events page beyond its existing link to `/history`.
- No framework, CMS, client-side routing or comments.

## Anti-goals (a failure even if it works)

- Narration that states a fact without a note. A date, number, name of a person, or claim that something happened is a fact.
- A fact present in v1 lost by accident. Dropping a fact is allowed only as a deliberate editorial choice, listed in the rewrite's coverage report (see Checks).
- The theme bent past the evidence: "argument" used for anything other than documented disputes, or chapters 10 to 12 forced into it.
- A translation that adds to or drops from the English, in facts or in tone.
- A private person named who is not publicly commemorated (owner rule, 2026-12-12).
- A shared link to the old page that now lands on the wrong place or nowhere.

## Approaches considered

- **A. The existing build script emits several static pages (chosen).** `scripts/build-history.mjs` keeps reading the same content files and the same validator, and writes the welcome page, five part pages and a sources page. The evidence chain (facts, notes, the year check, the generated-page freshness test) stays whole, and every page is readable without JavaScript and by search engines.
- B. One page that JavaScript splits into parts. Keeps one file, but a part has no real URL of its own, needs JavaScript to read, and the owner asked for pages.
- C. Hand-written HTML per page. Most freedom of voice, but loses the validator and the freshness check that keep every sentence tied to a verified fact.

There was one sensible way, A. On page count, the owner chose five parts over thirteen chapter pages on 2026-12-12.

## How it is made

### Content

- The thirteen chapter files in `history/content/chapters/` stay the unit of facts and notes; their ids and anchors stay. The corrections feature (PR #13, in review) puts a "Report a mistake" link on every chapter and fills in the chapter id, so chapters must stay addressable by id.
- A new `history/content/parts.json` lists the five parts in order: id, title (a label in three languages: no note, no digit), the chapter ids it holds (each chapter in exactly one part, in chapter order), a teaser for the welcome page, an opening passage and a closing bridge, and the part's own notes. A cited paragraph in an opening or bridge resolves its markers against those part notes, under the same rules as chapter notes; the validator, the renderer (anchors `<part>-n<k>` on the part page) and the coverage report all read them.
- `overview.json` becomes the welcome page: title, the opening that states the thesis (cited), and the timeline. Timeline entries keep their chapter links, now pointing at the chapter in its part page.

### Narration

A new block type, `narration`, carries the connective voice: framing, transitions, a question put to the reader, a pointer forward ("Hold on to that spring; it comes back"). Rules:

- The validator allows `narration` without notes but refuses a note marker or any digit in it, in every language.
- A narration block asserts nothing that could be true or false about the past. The fresh claim checker (below) reads every narration block and fails any that states or implies a fact; such text is rewritten as a cited paragraph.
- Part openings, bridges, teasers and the welcome page's lead-in may be narration. The thesis sentences themselves, and anything saying what happened, are ordinary cited paragraphs.
- Narration may appear in part openings and bridges and between paragraphs inside chapters, but a chapter is mostly cited paragraphs: narration is the glue, not the body.

### Writing and checking

1. Rewrite each chapter in English in the narrative voice from the facts its notes already cite, keeping every claim tied to its notes. Voice: plain, warm, concrete, past tense, no hype, no invented scene-setting (no weather, feelings or dialogue a source does not give).
2. Write the part openings, bridges, teasers and the welcome page.
3. A fresh claim checker reads every cited sentence against the facts its own note cites (it gets the content JSON as well as the page, since two notes with the same source and locator look the same on the page) and every narration block for hidden facts, in English, using the v1 claim-check process. It also checks the reverse: every fact a note lists is still stated by a sentence citing that note. A fact the rewrite no longer states is written back or pruned from the note, and a pruned fact shows as dropped in the coverage report. Failures are fixed and checked again. A later edit re-checks every field whose claim-check inputs changed: its text and the markers it had or has, the notes they point to, each listed fact's claim, verbatim passage and other fields, the sources and images it relies on, and every shared value it shows (the block's type, a timeline year, a figure's image). A shared value is not tied to a language, so its change re-checks the field in every language. Which fields to re-check is worked out by comparing everything each rendered field reads, not from a list of field kinds, so a new field is covered without a new rule. Notes reach every field citing them, whatever its kind (a chapter block, the welcome intro, a timeline entry, a part opening or bridge), so a citation removed from one field re-checks its note wherever it is still cited, and a change to a fact cited only by a timeline entry re-checks that entry.
4. Translate into Catalan and Spanish (place and institution names stay in Catalan, as in v1); each block keeps the same notes. A fresh checker repeats step 3 on each translation and compares it with the English. The English of each field is an input of that check, so a later English edit, even one that keeps every note marker, re-checks the Catalan and Spanish of the same field. A check's report counts as current only while none of the inputs it read has changed, and only on a freshness check that ran successfully against a valid list of pages and languages: an empty answer from a failed or misspelled check proves nothing. Each page has, in each language, one report bound to it by a fixed list of 21 (the welcome page, the five parts and the sources page, whose source list and image credits are checked against their entries, each in English, Catalan and Spanish); a report whose header names a different page or language does not count, and the release needs a current report for every page in every language. A checker reads the rendered page, so a change to the code or styles that produce the pages (the renderer, the page scripts, the styles, the build script) makes every report out of date, even with the content unchanged; all of them are checked again in full, with no attempt to work out which pages the change affected.
5. Coverage report: a script lists every fact cited in v1 that the new text no longer cites (a fact counts as cited only while a note lists it, so facts pruned in step 3 count as dropped), and fails on any cited fact listed in `excluded-facts.json`. Each dropped fact is either restored or kept out with a reason; the owner signs off on the list with the sample part and again in the final PR.

### Pages

- Built files: `public/history.html` (welcome), `public/history/<part>.html` for each part, `public/history/sources.html`. `vercel.json` rewrites `/history/:part` to the matching file, with the existing `/history` rewrite kept; images stay under `public/history/img/`.
- Same look as v1 (header, colours, type, the EN/CA/ES switch, the shared `lge.lang` key). Each page has its own `<title>` and description per language.
- Language before first paint: a small inline script in `<head>` sets the chosen language from `lge.lang` (or the browser's language) before the body renders. The no-JavaScript view still shows all three languages with labels. The new pages get their own page script; the v1 page keeps its script unchanged until the release replaces it.
- Draft languages: a draft preview renders only the languages it is limited to, with only those language buttons, and the head script chooses among those languages only. A stored language the draft lacks (Catalan, while only English is written) shows the first available language and leaves the stored choice as it was. A draft also links and redirects only to the pages it emits: a part it does not render is listed by its title only, as text, its timeline entries carry no link, and an old fragment for it (`/history#war` while only the spring is written) stays on the welcome page.
- Old links: the welcome page's script maps a chapter fragment (`#war`) to `/history/<part>#war` and replaces the location. A v1 note anchor (`#war-n3`, `#overview-n2`) goes through a frozen table of every v1 note fragment and the citation it named (source and facts): it lands on the note citing the same thing in the new pages, or on its section when the rewrite dropped that citation, never on whatever note now has the same number. The welcome page's own notes use new anchors (`welcome-n<k>`) so the old ones stay unambiguous. A v1 source anchor (`#src-<id>`) goes to that source on the sources page, or to the sources section when no new page cites it any more. Without JavaScript, the welcome page's guide lists every chapter with a direct link, so a reader still gets there in one click.
- Navigation: the welcome page links to each part; each part page links to the previous and next parts, the welcome page and the sources page; the events page header keeps linking to `/history`.
- Notes: a part page shows each chapter's notes at the end of that chapter, linking to entries on the sources page.

### Checks

- The validator covers `parts.json` (every chapter in exactly one part, ids known, labels have no digits or notes) and the `narration` rules above.
- The generated-page freshness test covers every built page, not only `history.html`.
- The link checker covers the new pages.
- Tests for the old-link mapping (each chapter id goes to the right part, a v1 note anchor whose number now names a different citation still lands on the original citation or its section, and a retired source lands on the sources section) and for language-before-paint, including an English-only draft viewed with Catalan stored.
- Before release: screenshots of the welcome page, each part and the sources page in all three languages, on desktop and phone width. A late change to a source or an image credit the sources page shows retakes that page's screenshots, as a late change to a part retakes the part's. A late change to the renderer, page scripts, styles or build script retakes every screenshot.

## Owner decisions after the builder check (2026-12-12)

- Legends: a page of its own beside the five parts (`/history/legends`), written in the narrative voice after the five-part restructure ships. It is a follow-up project, not part of this release; this design only leaves room for it (navigation can list it once it exists). Legend text must say plainly that it is legend, and still cite where each legend is recorded.
- Release: all at once. The v1 page stays live and untouched until all five parts, the welcome page and the sources page are rewritten, claim-checked and translated; then everything ships in one release. No interim mixed-voice pages. The old-link redirects and the issue #12 fix ship in that same release.

## Left to the builder

- Part slugs in the URL (proposed: `spring`, `owners`, `resort`, `war`, `town`; must not collide with chapter ids in a way that breaks the old-link mapping) and the exact English label wording of each part title; translated titles go through the same check.
- How the renderer is split between pages, and whether shared header and footer HTML is factored out.
- Whether the timeline sits on the welcome page in full or condensed (it must keep its year check).
- Sequencing with the corrections PR (#13): whichever lands second adapts to the other (the report link goes on each chapter section in its part page).
- How the rewrite is divided among writers (per part is natural), as long as every checker is fresh and independent of the writer.

## Calls made in this design (not discussed with the owner)

- The timeline stays, on the welcome page.
- A separate sources page instead of a source list at the end of every part.
- Old links are redirected by script on the welcome page, with a no-JavaScript chapter list as fallback.
- The issue #12 language-flash fix is done here, since every page is new.
- The coverage report as the guard against losing facts in the rewrite.
- Owner checkpoint on voice: one sample part is written in English, claim-checked and shown to the owner before the other parts are written or anything is translated. The coverage report for that part goes with it.
- The coverage report is shown to the owner for sign-off twice: with the sample part and in the final PR. A fact kept out needs the owner's yes, not only a line in the PR.
- The rewrite may cite any verified fact in any chapter's notes, including facts v1 did not cite and facts recorded under another chapter, except facts v1 left out on purpose: Wikipedia-only facts where a better source exists, and facts naming private persons who are not publicly commemorated (owner rule). Those go in an exclusion file, `history/content/excluded-facts.json` (fact id and reason), carried over from v1 and read by the coverage script, which fails if the new text cites an excluded fact.
