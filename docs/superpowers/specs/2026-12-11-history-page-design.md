# History of La Garriga page: design

Date: 2026-12-11. Status: approved by the owner on 2026-12-11.

## Intent

A deep, well-told history of La Garriga on agendalagarriga.org, for newcomers who want to understand where they have landed and for long-time residents who want a reference they can come back to and share. The owner does not know the town's history well and asked for research that goes beyond the topics they named (thermal baths, Roman times, modernista houses, the Franco years, the furniture industry).

The owner's rule, in their words: "Make sure everything has a citation and we can even link to all the sources and don't make anything up."

## Goals

- One page, `/history`, in English, Catalan and Spanish, with the same language switch and look as the events page, linked from the events page header.
- Layered for two readers: a short "La Garriga in five minutes" overview with a timeline strip at the top, then chronological chapters for depth.
- Every factual statement carries a numbered note linking to a source the researchers opened. Each chapter ends with its notes; the page ends with a full source list and the image credits.
- Openly licensed images (Wikimedia Commons or other sources whose reuse licence is stated), credited with author, licence and a link.
- Each chapter has its own anchor (`/history#war`) so a reader can share one chapter.

## Non-goals

- No new framework or build system. No CMS. No comments or user-contributed content.
- No coverage of current politics or living private individuals beyond public figures with a public record.

## Anti-goals (a failure even if the page works)

- Any statement that no opened source supports, or that a source contradicts.
- Smoothing over disagreement between sources: where sources differ (Blancafort founded 1840 vs 1875, Can Terrers end date), the page says so and cites both. Raspall's death is not one of these: he died on 15 September 1937 in la Garriga (La Almudaina death notice, 9 Nov 1937, PDF p. 2, plus Viquipèdia and *Lauro*); the Gran Enciclopedia Catalana's 1954 is an error.
- Any image whose licence was not read on its source page.
- Local lore presented as fact. Claims the survey could not source (the Republican government in La Garriga, a "Barri Rosa") stay out of the chapters unless a real source turns up; they may appear only in the follow-up chapter "Legends, myths and unconfirmed stories" (see Owner decisions), as stories a source records.

## Chapters (from the scoping survey)

The survey (`2026-12-11-history-research-survey.md`, 100 sourced facts, 38 licensed images) proposes 13 chapters. This is the starting list; research may merge or split them.

1. The valley and the hot water (Congost, springs over 60 °C, Rec Monar)
2. Before La Garriga (Can Terrers Roman villa and baths)
3. Medieval origins (966 first mention, la Doma and its Gothic retable, documented by a payment in 1492, Santa Maria del Camí, Rosanes, the 1397 royal bailiwick)
4. Royal cure and early modern village (Martí I and Maria de Luna in 1400, Combat del Congost 1705, the new church)
5. The spa town (Blancafort, Termes Victoria / La Garriga, famous visitors)
6. Railway and summer colony (railway, the Passeig, lighting)
7. Modernisme and the Teatre de la Natura (Raspall, the Illa Raspall)
8. War, 1936-1939 (refugees, military hospital, Rosanes airfield, the 1939 bombing, the shelter)
9. Dictatorship and recovered memory (repression, the la Doma grave, commemorations)
10. Work and industry (textiles, the furniture boom and decline)
11. Festivals and culture (Corpus carpets, Ball de Gitanes, Fundació Maurí)
12. People of La Garriga
13. From village to commuter town (population, immigration, growth)

Known gaps to research further: furniture industry numbers and firms, textile dates, daily life under Franco, the Festa Major, the exact railway opening date. If a gap stays unsourced, the chapter says less rather than guessing.

## Approaches considered

- **A. One layered page (chosen).** Overview and timeline on top, chapters below with anchors. One file to maintain; both audiences served; chapters shareable by anchor.
- B. A front page plus one page per chapter. Easier to grow, but many more pages to keep in step across three languages, and newcomers must click around.
- C. One long essay without the overview layer. Simplest, but loses newcomers.

The owner left the choice to me; A was chosen for those reasons.

## How it is made

### Research and verification

1. Research per chapter: web research sub-agents, one per group of chapters, deepen the survey from the best sources it named (the town's documentation centre cdh.lagarriga.cat, Maurí's *Història de la Garriga*, the heritage inventories, Molina Villar on the spas, Gesalí and Íñiguez on aviation, Joan Garriga on the Civil War, Memòria Democràtica, newspaper archives). Each fact is recorded with its source URL and the exact supporting passage (quoted in the source language).
2. Source order: primary or scholarly sources and official heritage records first; encyclopedias next; Wikipedia only when nothing better is found, and then its own cited reference is preferred. A fact taken from a search-result summary without opening the page is not used.
3. Independent verification: a separate fresh sub-agent opens every cited source and checks that the quoted passage is there and supports the sentence as written. Facts that fail are dropped or rewritten to what the source says. The verifier's report is kept in `docs/history/verification.md`.
4. The research record (facts, sources, passages) is kept in the repo as `docs/history/facts.json` so later edits can be checked against it.

### Writing and translation

- The text is written in English from the verified facts, then translated into Catalan and Spanish. Translation adds nothing: each paragraph in every language carries the same note numbers.
- Claim checking covers everything the page asserts, not only paragraphs: list items, the overview intro, each timeline entry as a whole (its year as well as its text), and any heading or image caption that states a fact. Such headings and captions cite notes like paragraphs do; a heading or caption that only names a topic or shows a picture is marked as a label and may not contain a date or number. Chapter titles and the page title are always labels: they carry no note and no date or number in any language (the chapter list below gives working names; a period's dates go in the cited text), and the checker confirms each asserts nothing. A fresh checker reads every one of these against the cited facts, in English and again in Catalan and Spanish, before the page ships.
- Place and institution names stay in Catalan in all three languages (for example Balneari Blancafort, Teatre de la Natura).
- Sources are linked in their original language; the note text is translated.

### Page

- `public/history.html`, self-contained like `index.html` (inline CSS and JS), reusing the events page's colours, type and the EN/CA/ES switch. The chosen language is shared with the events page through the existing `lge.lang` localStorage key, so a visitor's choice carries over.
- All three languages are in the HTML (`[data-lang]` blocks), so the full text is readable without JavaScript and by search engines. Without JavaScript the default CSS shows every language block, each labelled with its language (EN / CA / ES), and hides the language buttons; JavaScript then shows only the chosen language and removes the labels.
- Images: resized copies stored under `public/history/img/` (no hotlinking), lazy-loaded, each with alt text in three languages and a visible credit line (author, licence, link to the Commons file page).
- A link to the history page goes in the events page header; the history page links back.
- PostHog page view, like the events page (cookieless).

### Checks (tests in `test/history-validate.test.mjs`, `test/history-render.test.mjs` and `test/history-links.test.mjs`; plan Task B6 adds `test/history-page.test.mjs`)

- Every paragraph, list item, overview intro and timeline entry in every language has at least one note, and the three languages carry the same note numbers in the same chapters.
- Every heading and image caption either cites a note in every language or is marked as a label without digits.
- Every timeline year appears in a fact cited by that entry.
- Without JavaScript all three languages are visible and labelled (no default CSS rule hides a language block). The merged test reads the HTML and CSS only; the rendered check in a browser is open in [issue #12](https://github.com/ogoldberg/lagarriga-events/issues/12) (plan, Task A6 follow-up).
- Every note points to an entry in the source list, and every source has a URL.
- Every image has a credit with author, licence and source link, and alt text in all three languages.
- Every chapter anchor exists in all three languages.
- A link check script (`scripts/check-history-links.mjs`, run by hand and before each deploy, not in `npm test` because it needs the network) reports any source URL that fails its check. A reported failure is not proof that the source is gone (some servers answer HEAD with 404 and GET with 200, and a 429, a 5xx or a timeout can be transient): it is confirmed with a GET and a check of the content, retried with backoff for 429, 5xx and timeouts, and only a confirmed-dead source is replaced or dropped (plan Task B6 Step 3). When a source is dropped or replaced, every field that cited it is cut or rewritten to what its remaining verified facts support and rechecked in all three languages before the page is rebuilt (plan Task B6 Step 3), because the validator cannot see a sentence that has lost its supporting fact.

## Owner decisions (2026-12-11)

- **People in the war chapters:** name only people the town itself publicly commemorates (its memorials, commemorations and published lists presented as remembrance). Everyone else appears only in counts, cited to the town's 2024 list. `facts.json` follows the same rule.
- **Sources:** online sources only for this version. Print-only works (Joan Garriga on the war, Gesalí and Íñiguez on the Rosanes airfield, Cuspinera on Raspall) are left for a later step, which would need someone to check the actual pages; contacting the town's documentation centre (cdh.lagarriga.cat) is also left for later and would be done in the owner's name, only with their go-ahead. Chapters that depend on those works stay shorter for now.
- **Length:** no length limit; a chapter is as long or as short as the verified facts support, never padded.
- **Images:** as many licensed images as help the reader, curated for style and reader experience; no fixed cap per chapter.
- **Legends follow-up:** a chapter "Legends, myths and unconfirmed stories" is built right after v1 ships and does not block v1. Each entry's verified fact is that a source records the story (e.g. the CDH bridge study says the Can Palau bridge is "popularly associated" with Eiffel), never the story itself; the text says plainly what is unconfirmed and what the evidence shows, and each entry carries a visible label and styling. It goes right after the existing chapters. Candidates: the Eiffel bridge, the Republican government in La Garriga, the "Barri Rosa", and the la Doma retable "dated 1492" (Catalan Wikipedia's wording; the evidence is a payment toward the work on 29 July 1492, survey ch. 3, item 10, which does not date its completion; the documented facts stay in the medieval chapter). Plan Part L.
- **Corrections:** v1 shipped without a "report a mistake" link (owner decision, 2026-12-12; PR #14, merged and then deployed). Each chapter gets the link into the corrections feature (see `2026-12-11-corrections-design.md`, in PR #13, still open): corrections Task C3's implementation PR adds it to the renderer together with the regenerated `public/history.html` and a per-chapter `data-report` test, since the page's up-to-date test fails if the renderer changes alone. Plan Follow-up R then covers only the deploy and the post-merge smoke check (a real report submission and the Blob store check). A history correction needs a source link and the owner approves it before it goes live.

## My calls (the owner can override)

- Release order: the page goes live with the chapters that have passed verification and adds the rest as each passes. Every production deploy still needs the owner's OK.

## Left to the builder

- Exact layout and typography within the existing style.
- How the timeline strip is drawn (plain HTML/CSS; no chart library).
- Final chapter boundaries, within the list above.
- Image selection among the licensed candidates.
