# Narrative sources page (English): verification

## Publish build recheck (2026-12-17)

Checked at: 4d8aafdafa1b09c871ff55e70c76e84e90ea12f8
Pages: history/sources
Languages: en

A fresh reader, who did not write the text or the code, checked the sources page that commit `4d8aafd` publishes.

How it was checked:

- The page was rendered with `publishedPages(root)` from `history/lib/publish.mjs` at `4d8aafd`. It is byte-identical to the draft build at `4d8aafd` and at `6717046`.
- A script read every `<li id="src-…">` in the Sources list. It compared the shown text (author, title, publisher, year, joined as the renderer does) and the link URL and link text with the entry of the same id. Entries load from `history/content/sources.json` and `docs/history/additional-sources.json` (see `history/lib/load.mjs`). The page shows no locators; locators appear only in the notes on the part pages.
- It collected every note on `history/spring.html` (76 notes) and `history/water.html` (60 notes). Each note links to `/history/sources#src-<id>`; the script checked that the note's link title matches the entry title and that the id is in the list.
- For each image credit, it compared the English alt text, author, licence, licence link and source link with the entry in `history/content/images.json` or `history/narrative/additional-images.json`. It also checked that every `<img>` on spring and water is credited, and that its alt matches.
- Page title: "Sources · History of La Garriga". Description: "Sources · Image credits". Heading: "Sources". These are the renderer's fixed labels and fit the page.

<details>
<summary>Freshness check before this report (exit 1)</summary>

```
docs/history/verification/narrative-spring-en.md: stale, full refresh, history/lib/publish.mjs changed
docs/history/verification/narrative-water-en.md: stale, full refresh, history/lib/publish.mjs changed
docs/history/verification/narrative-sources-en.md: missing
```

</details>

**Verdict ISSUES**

The page lists 78 sources. All 78 match their entries exactly. All 54 sources cited by notes on spring and water are listed, and every note's link title matches. All 4 images shown on the two pages are credited, and every credit matches its entry.

Issue: 24 listed sources are not cited by any note on spring or water. Each is cited only by a note on the narrative welcome page (`history.html` in the draft build), which is not published. The cause: `renderSite` in `history/lib/render.mjs` renders the welcome section (line 384, notes at line 388) with the same renderer before the bibliography (line 431), so its citations join the list. `publishedPages` in `history/lib/publish.mjs` (lines 46-47) drops the welcome page but keeps the sources page as rendered. The 24 entries are at these lines of the published `public/history/sources.html`: g3-prog2023 (133), g3-triptic2024 (134), g3-rosanes-diba (144), g2-ipac-384 (148), g3-cuspinera1996 (149), g4-corpus2022 (152), g4-canluna2015 (154), g3-costhuma2022 (155), g3-costhuma2024 (156), g3-comacosta2008 (160), g3-refugi-hernandez (161), g2-vinas1997 (165), g2-molina2001 (166), g3-xirau2010 (167), g2-carner2013 (168), g1-mauri-v3r1 (178), g2-aj-raspall2022 (182), g2-aj-jornades2023 (183), g4-genera2023 (184), g3-bulbena-dietari (189), g2-roquer2018 (191), g2-lv1937 (192), g4-tello-congost (194), g4-gec-albo (196). Their text and links are correct; they are listed but nothing published cites them. Images are not affected: all 4 credits are for images on spring or water.

| Item | Matches entry | Cited on page |
|---|---|---|
| source `water-2022-vote` (additional-sources.json) | yes | yes: water (water-n51) |
| source `spring-thermal-motion` (additional-sources.json) | yes | yes: water (water-n40, water-n41, water-n42, water-n43, water-n44, water-n45, water-n49) |
| source `g3-prog2023` (content/sources.json) | yes | **no.** Not cited by any note on spring or water; cited only on the unpublished welcome page |
| source `g3-triptic2024` (content/sources.json) | yes | **no.** Not cited by any note on spring or water; cited only on the unpublished welcome page |
| source `water-agenda-21` (additional-sources.json) | yes | yes: water (water-n60) |
| source `spring-archive` (additional-sources.json) | yes | yes: water (water-n3) |
| source `spring-caldes-well` (additional-sources.json) | yes | yes: water (water-n38) |
| source `water-wells-2021` (additional-sources.json) | yes | yes: water (water-n21) |
| source `water-espargaro-2006` (additional-sources.json) | yes | yes: water (water-n22) |
| source `g1-geot1988` (content/sources.json) | yes | yes: spring (valley-n17, valley-n18, valley-n19) |
| source `spring-caldes-baths` (additional-sources.json) | yes | yes: water (water-n32) |
| source `water-zone-register` (additional-sources.json) | yes | yes: water (water-n19) |
| source `water-zone-map` (additional-sources.json) | yes | yes: water (water-n20) |
| source `g3-rosanes-diba` (content/sources.json) | yes | **no.** Not cited by any note on spring or water; cited only on the unpublished welcome page |
| source `g1-turon` (content/sources.json) | yes | yes: spring (before-n3, before-n4) |
| source `water-returns-search` (additional-sources.json) | yes | yes: water (water-n27) |
| source `aca-canon` (additional-sources.json) | yes | yes: water (water-n25) |
| source `g2-ipac-384` (content/sources.json) | yes | **no.** Not cited by any note on spring or water; cited only on the unpublished welcome page |
| source `g3-cuspinera1996` (content/sources.json) | yes | **no.** Not cited by any note on spring or water; cited only on the unpublished welcome page |
| source `water-register` (additional-sources.json) | yes | yes: water (water-n54) |
| source `water-platform` (additional-sources.json) | yes | yes: water (water-n55) |
| source `g4-corpus2022` (content/sources.json) | yes | **no.** Not cited by any note on spring or water; cited only on the unpublished welcome page |
| source `trlac-2003` (additional-sources.json) | yes | yes: water (water-n24) |
| source `g4-canluna2015` (content/sources.json) | yes | **no.** Not cited by any note on spring or water; cited only on the unpublished welcome page |
| source `g3-costhuma2022` (content/sources.json) | yes | **no.** Not cited by any note on spring or water; cited only on the unpublished welcome page |
| source `g3-costhuma2024` (content/sources.json) | yes | **no.** Not cited by any note on spring or water; cited only on the unpublished welcome page |
| source `water-street-washing` (additional-sources.json) | yes | yes: water (water-n31) |
| source `g1-llac-horta` (content/sources.json) | yes | yes: spring (valley-n34) |
| source `water-pou-reopening` (additional-sources.json) | yes | yes: spring (valley-n15); water (water-n29) |
| source `g3-comacosta2008` (content/sources.json) | yes | **no.** Not cited by any note on spring or water; cited only on the unpublished welcome page |
| source `g3-refugi-hernandez` (content/sources.json) | yes | **no.** Not cited by any note on spring or water; cited only on the unpublished welcome page |
| source `g1-riu2006` (content/sources.json) | yes | yes: spring (valley-n37, valley-n38, valley-n39, valley-n40, valley-n41, valley-n42) |
| source `spring-caldes-local` (additional-sources.json) | yes | yes: water (water-n37) |
| source `water-attendance-1893` (additional-sources.json) | yes | yes: water (water-n59) |
| source `g2-vinas1997` (content/sources.json) | yes | **no.** Not cited by any note on spring or water; cited only on the unpublished welcome page |
| source `g2-molina2001` (content/sources.json) | yes | **no.** Not cited by any note on spring or water; cited only on the unpublished welcome page |
| source `g3-xirau2010` (content/sources.json) | yes | **no.** Not cited by any note on spring or water; cited only on the unpublished welcome page |
| source `g2-carner2013` (content/sources.json) | yes | **no.** Not cited by any note on spring or water; cited only on the unpublished welcome page |
| source `spring-memory` (additional-sources.json) | yes | yes: spring (valley-n13) |
| source `g1-mev17149` (content/sources.json) | yes | yes: spring (before-n33) |
| source `water-baths-1874` (additional-sources.json) | yes | yes: water (water-n58) |
| source `water-law-1879` (additional-sources.json) | yes | yes: water (water-n15, water-n16) |
| source `water-nualart-1891` (additional-sources.json) | yes | yes: water (water-n17) |
| source `caldes-accounts-2025` (additional-sources.json) | yes | yes: water (water-n36) |
| source `spring-caldes-accounts` (additional-sources.json) | yes | yes: water (water-n35) |
| source `g1-mauri-v1r3` (additional-sources.json) | yes | yes: water (water-n56, water-n57) |
| source `g2-mauri1954` (content/sources.json) | yes | yes: spring (valley-n2, valley-n7, valley-n9); water (water-n6, water-n7, water-n8, water-n9, water-n10, water-n11, water-n12, water-n13, water-n14, water-n28) |
| source `g1-mauri-v3r1` (content/sources.json) | yes | **no.** Not cited by any note on spring or water; cited only on the unpublished welcome page |
| source `visit-pou-calent` (additional-sources.json) | yes | yes: spring (valley-n3) |
| source `g1-doma2008` (content/sources.json) | yes | yes: spring (before-n1, before-n5, before-n10, before-n12, before-n14, before-n16, before-n17, before-n29) |
| source `g1-llac-intro` (content/sources.json) | yes | yes: spring (valley-n24, valley-n26, valley-n30, valley-n31, valley-n32) |
| source `g2-aj-raspall2022` (content/sources.json) | yes | **no.** Not cited by any note on spring or water; cited only on the unpublished welcome page |
| source `g2-aj-jornades2023` (content/sources.json) | yes | **no.** Not cited by any note on spring or water; cited only on the unpublished welcome page |
| source `g4-genera2023` (content/sources.json) | yes | **no.** Not cited by any note on spring or water; cited only on the unpublished welcome page |
| source `g1-gec-garriga` (content/sources.json) | yes | yes: spring (valley-n1, valley-n10, valley-n14, valley-n16, valley-n20, valley-n22, valley-n25, valley-n27, valley-n28, valley-n29, valley-n33, before-n2, before-n6, before-n7, before-n8, before-n9, before-n11, before-n13, before-n15, before-n18, before-n25, before-n26) |
| source `g1-cawiki` (content/sources.json) | yes | yes: spring (valley-n36) |
| source `spring-access` (additional-sources.json) | yes | yes: spring (valley-n6); water (water-n30) |
| source `g1-secreta` (content/sources.json) | yes | yes: spring (valley-n4, valley-n5, valley-n8, valley-n11, valley-n23); water (water-n1, water-n4) |
| source `g3-bulbena-dietari` (content/sources.json) | yes | **no.** Not cited by any note on spring or water; cited only on the unpublished welcome page |
| source `g1-llac-plana` (content/sources.json) | yes | yes: spring (valley-n35) |
| source `g2-roquer2018` (content/sources.json) | yes | **no.** Not cited by any note on spring or water; cited only on the unpublished welcome page |
| source `g2-lv1937` (content/sources.json) | yes | **no.** Not cited by any note on spring or water; cited only on the unpublished welcome page |
| source `ley-minas-1973` (additional-sources.json) | yes | yes: water (water-n23) |
| source `g4-tello-congost` (content/sources.json) | yes | **no.** Not cited by any note on spring or water; cited only on the unpublished welcome page |
| source `g1-crat2022` (content/sources.json) | yes | yes: spring (before-n19, before-n20, before-n21, before-n22, before-n23, before-n24, before-n27, before-n28, before-n30, before-n31, before-n32) |
| source `g4-gec-albo` (content/sources.json) | yes | **no.** Not cited by any note on spring or water; cited only on the unpublished welcome page |
| source `spring-caldes-rights` (additional-sources.json) | yes | yes: water (water-n34) |
| source `water-2022-debate` (additional-sources.json) | yes | yes: water (water-n52, water-n53) |
| source `water-motion-compensation` (additional-sources.json) | yes | yes: water (water-n47) |
| source `water-motion-response` (additional-sources.json) | yes | yes: water (water-n46) |
| source `spring-thermal-debate` (additional-sources.json) | yes | yes: water (water-n48, water-n50) |
| source `spring-panels` (additional-sources.json) | yes | yes: spring (valley-n12); water (water-n5) |
| source `safareig-prices` (additional-sources.json) | yes | yes: water (water-n33) |
| source `water-spa-reply` (additional-sources.json) | yes | yes: water (water-n26) |
| source `g1-cr-cami` (content/sources.json) | yes | yes: spring (before-n34) |
| source `garriga-washhouse` (additional-sources.json) | yes | yes: water (water-n2) |
| source `water-zone-notice` (additional-sources.json) | yes | yes: water (water-n18) |
| source `mitjanas-2023` (additional-sources.json) | yes | yes: spring (valley-n21); water (water-n39) |
| image credit `town-view-2007` (content/images.json) | yes (alt, author, licence, licence link, source link) | shown on spring |
| image credit `can-terrers-villa` (content/images.json) | yes (alt, author, licence, licence link, source link) | shown on spring |
| image credit `can-terrers-mosaic` (content/images.json) | yes (alt, author, licence, licence link, source link) | shown on spring |
| image credit `pou-calent` (additional-images.json) | yes (alt, author, licence, licence link, source link) | shown on water |

## Publish build recheck after sources fix (2026-12-17)

Checked at: ad7c5c3b7e48ddb6f29aa8d6cf14e308191f1d26
Pages: history/sources
Languages: en

Commit `ad7c5c3` makes `renderSite` in `history/lib/render.mjs` take `welcome: false`, which `publishedPages` in `history/lib/publish.mjs` passes, so the unpublished narrative welcome page is not rendered and its citations do not reach the bibliography. A fresh reader, who did not write the text or the code, did the full check again on the published sources page.

How it was checked:

- The pages were rendered with `publishedPages(root)` at `ad7c5c3` and, for comparison, at `4d8aafd` in a detached worktree that was removed afterwards. Between the two, `public/history/sources.html` differs only by 24 deleted `<li id="src-…">` lines: exactly the 24 welcome-only sources named in the previous section. Nothing else on the page changed. Spring, water and v1 are byte-identical.
- A new script (written by this reader) read every `<li id="src-…">` on the HEAD render. It compared the shown text (author, title, publisher, year joined with commas, then the URL) and the link URL and link text with the entry of the same id, read directly from `history/content/sources.json` and `docs/history/additional-sources.json`.
- It collected every note on `history/spring.html` (76 notes) and `history/water.html` (60 notes). Each note has one link, to `/history/sources#src-<id>`; the script checked that the id is listed and that the link text equals the entry title.
- It checked that every listed source is cited by at least one note on spring or water.
- For each image credit it found the entry in `history/content/images.json` or `history/narrative/additional-images.json` by source link and compared English alt text, author, licence and licence link. It checked that every `<img>` on spring and water is credited, that its alt matches the entry, and that no credit is for an image not shown.
- Control: the same script run on the `4d8aafd` render reports 78 listed and exactly the 24 uncited sources, so it detects the earlier issue.
- Page title "Sources · History of La Garriga", description "Sources · Image credits" and heading "Sources" are unchanged.

<details>
<summary>Freshness check before this recheck (exit 1)</summary>

```
docs/history/verification/narrative-spring-en.md: stale, full refresh, history/lib/publish.mjs changed
docs/history/verification/narrative-water-en.md: stale, full refresh, history/lib/publish.mjs changed
docs/history/verification/narrative-sources-en.md: stale, full refresh, history/lib/publish.mjs changed
```

</details>

**Verdict CLEAN**

The page lists 54 sources. All 54 match their entries exactly, and every one is cited by at least one note on spring or water. All 54 sources cited by notes on those pages are listed, and every note's link text matches the entry title. All 4 images shown on the two pages are credited, every credit matches its entry, and there is no credit for an image not shown. The issue from the previous section is fixed.

| Item | Matches entry | Cited on page |
|---|---|---|
| source `water-2022-vote` (additional-sources.json) | yes | yes: water (water-n51) |
| source `spring-thermal-motion` (additional-sources.json) | yes | yes: water (water-n40, water-n41, water-n42, water-n43, water-n44, water-n45, water-n49) |
| source `water-agenda-21` (additional-sources.json) | yes | yes: water (water-n60) |
| source `spring-archive` (additional-sources.json) | yes | yes: water (water-n3) |
| source `spring-caldes-well` (additional-sources.json) | yes | yes: water (water-n38) |
| source `water-wells-2021` (additional-sources.json) | yes | yes: water (water-n21) |
| source `water-espargaro-2006` (additional-sources.json) | yes | yes: water (water-n22) |
| source `g1-geot1988` (content/sources.json) | yes | yes: spring (valley-n17, valley-n18, valley-n19) |
| source `spring-caldes-baths` (additional-sources.json) | yes | yes: water (water-n32) |
| source `water-zone-register` (additional-sources.json) | yes | yes: water (water-n19) |
| source `water-zone-map` (additional-sources.json) | yes | yes: water (water-n20) |
| source `g1-turon` (content/sources.json) | yes | yes: spring (before-n3, before-n4) |
| source `water-returns-search` (additional-sources.json) | yes | yes: water (water-n27) |
| source `aca-canon` (additional-sources.json) | yes | yes: water (water-n25) |
| source `water-register` (additional-sources.json) | yes | yes: water (water-n54) |
| source `water-platform` (additional-sources.json) | yes | yes: water (water-n55) |
| source `trlac-2003` (additional-sources.json) | yes | yes: water (water-n24) |
| source `water-street-washing` (additional-sources.json) | yes | yes: water (water-n31) |
| source `g1-llac-horta` (content/sources.json) | yes | yes: spring (valley-n34) |
| source `water-pou-reopening` (additional-sources.json) | yes | yes: spring (valley-n15); water (water-n29) |
| source `g1-riu2006` (content/sources.json) | yes | yes: spring (valley-n37, valley-n38, valley-n39, valley-n40, valley-n41, valley-n42) |
| source `spring-caldes-local` (additional-sources.json) | yes | yes: water (water-n37) |
| source `water-attendance-1893` (additional-sources.json) | yes | yes: water (water-n59) |
| source `spring-memory` (additional-sources.json) | yes | yes: spring (valley-n13) |
| source `g1-mev17149` (content/sources.json) | yes | yes: spring (before-n33) |
| source `water-baths-1874` (additional-sources.json) | yes | yes: water (water-n58) |
| source `water-law-1879` (additional-sources.json) | yes | yes: water (water-n15, water-n16) |
| source `water-nualart-1891` (additional-sources.json) | yes | yes: water (water-n17) |
| source `caldes-accounts-2025` (additional-sources.json) | yes | yes: water (water-n36) |
| source `spring-caldes-accounts` (additional-sources.json) | yes | yes: water (water-n35) |
| source `g1-mauri-v1r3` (additional-sources.json) | yes | yes: water (water-n56, water-n57) |
| source `g2-mauri1954` (content/sources.json) | yes | yes: spring (valley-n2, valley-n7, valley-n9); water (water-n6, water-n7, water-n8, water-n9, water-n10, water-n11, water-n12, water-n13, water-n14, water-n28) |
| source `visit-pou-calent` (additional-sources.json) | yes | yes: spring (valley-n3) |
| source `g1-doma2008` (content/sources.json) | yes | yes: spring (before-n1, before-n5, before-n10, before-n12, before-n14, before-n16, before-n17, before-n29) |
| source `g1-llac-intro` (content/sources.json) | yes | yes: spring (valley-n24, valley-n26, valley-n30, valley-n31, valley-n32) |
| source `g1-gec-garriga` (content/sources.json) | yes | yes: spring (valley-n1, valley-n10, valley-n14, valley-n16, valley-n20, valley-n22, valley-n25, valley-n27, valley-n28, valley-n29, valley-n33, before-n2, before-n6, before-n7, before-n8, before-n9, before-n11, before-n13, before-n15, before-n18, before-n25, before-n26) |
| source `g1-cawiki` (content/sources.json) | yes | yes: spring (valley-n36) |
| source `spring-access` (additional-sources.json) | yes | yes: spring (valley-n6); water (water-n30) |
| source `g1-secreta` (content/sources.json) | yes | yes: spring (valley-n4, valley-n5, valley-n8, valley-n11, valley-n23); water (water-n1, water-n4) |
| source `g1-llac-plana` (content/sources.json) | yes | yes: spring (valley-n35) |
| source `ley-minas-1973` (additional-sources.json) | yes | yes: water (water-n23) |
| source `g1-crat2022` (content/sources.json) | yes | yes: spring (before-n19, before-n20, before-n21, before-n22, before-n23, before-n24, before-n27, before-n28, before-n30, before-n31, before-n32) |
| source `spring-caldes-rights` (additional-sources.json) | yes | yes: water (water-n34) |
| source `water-2022-debate` (additional-sources.json) | yes | yes: water (water-n52, water-n53) |
| source `water-motion-compensation` (additional-sources.json) | yes | yes: water (water-n47) |
| source `water-motion-response` (additional-sources.json) | yes | yes: water (water-n46) |
| source `spring-thermal-debate` (additional-sources.json) | yes | yes: water (water-n48, water-n50) |
| source `spring-panels` (additional-sources.json) | yes | yes: spring (valley-n12); water (water-n5) |
| source `safareig-prices` (additional-sources.json) | yes | yes: water (water-n33) |
| source `water-spa-reply` (additional-sources.json) | yes | yes: water (water-n26) |
| source `g1-cr-cami` (content/sources.json) | yes | yes: spring (before-n34) |
| source `garriga-washhouse` (additional-sources.json) | yes | yes: water (water-n2) |
| source `water-zone-notice` (additional-sources.json) | yes | yes: water (water-n18) |
| source `mitjanas-2023` (additional-sources.json) | yes | yes: spring (valley-n21); water (water-n39) |
| image credit `town-view-2007` (content/images.json) | yes (alt, author, licence, licence link, source link) | shown on spring |
| image credit `can-terrers-villa` (content/images.json) | yes (alt, author, licence, licence link, source link) | shown on spring |
| image credit `can-terrers-mosaic` (content/images.json) | yes (alt, author, licence, licence link, source link) | shown on spring |
| image credit `pou-calent` (additional-images.json) | yes (alt, author, licence, licence link, source link) | shown on water |

## Publish build recheck after build script change (2026-12-17)

Checked at: 8d158054423396b2e8f112fedff082d95001f0c6
Pages: history/sources
Languages: en

Commit `8d15805` changes only argument handling in `scripts/build-history.mjs`: the default build now refuses `--content`, `--facts` and `--progress`, and the `facts` default moved from the option parser to the `--draft`/`--out` path. The publish path (`publish()`) is unchanged: it still runs the report freshness check and writes `publishedPages(root)`, which reads `docs/history/facts.json` by its own fixed path. `git diff ad7c5c3 8d15805 -- scripts/ history/` shows no other change, so the renderer and content are untouched. A fresh reader, who did not write the text or the code, checked whether this changed any published page.

How it was checked:

- `node scripts/build-history.mjs` at `8d15805` refused to build because the reports were stale (exit 1), and `git status` showed no file changed.
- `publishedPages(root)` from `history/lib/publish.mjs` was run at `8d15805` (this worktree) and written to a scratch folder.
- The same was run at `ad7c5c3`, the commit of the previous recheck, in a detached worktree that was removed afterwards.
- `cmp` compared the HEAD render with the `ad7c5c3` render and with the committed `public/history.html`, `public/history/spring.html`, `public/history/water.html` and `public/history/sources.html`.
- A script (written by this reader) collected every `/history/sources#src-<id>` link on the committed `spring.html` (20 distinct sources) and `water.html` (40 distinct sources) and every `<li id="src-…">` on the committed `sources.html`.

All four files are byte-identical in all three places (HEAD render, `ad7c5c3` render, committed file). The page lists 54 sources, all distinct; the union of sources cited on spring and water is the same 54, with none listed but uncited and none cited but unlisted. So the full check recorded in the "Publish build recheck after sources fix (2026-12-17)" section still holds on the page as published.

<details>
<summary>Freshness check before this recheck (exit 1)</summary>

```
docs/history/verification/narrative-spring-en.md: stale, full refresh, scripts/build-history.mjs changed
docs/history/verification/narrative-water-en.md: stale, full refresh, scripts/build-history.mjs changed
docs/history/verification/narrative-sources-en.md: stale, full refresh, scripts/build-history.mjs changed
```

</details>

**Verdict CLEAN**

| Compared | Result |
|---|---|
| published `history/sources.html` at `8d15805` vs at `ad7c5c3` | byte-identical |
| published `history/sources.html` at `8d15805` vs committed `public/history/sources.html` | byte-identical |
| listed sources vs sources cited on spring and water | 54 = 54, no difference |
| other published pages (v1, spring, water) | byte-identical |

## Publish build recheck after --out guard (2026-12-17)

Checked at: f0269048a0e42b9d6aae6637cc83042b8b843015
Pages: history/sources
Languages: en

Commit `f026904` changes only the non-draft `--out FILE` path in `scripts/build-history.mjs` (plus a test in `test/history-page.test.mjs`): the output file is now resolved through the filesystem and refused inside the repository, using the same resolver the `--draft` output folder already used. The default build still returns early into `publish()`, which is unchanged: it runs the report freshness check and writes `publishedPages(root)`. `git diff f026904~1 f026904 -- scripts/ history/` shows no change outside `scripts/build-history.mjs`, so the renderer and content are untouched. A fresh reader, who did not write the text or the code, checked whether this changed any published page.

How it was checked:

- `node scripts/build-history.mjs` at `f026904` refused to build because the reports were stale (exit 1), and `git status` showed no file changed.
- `node scripts/build-history.mjs --out public/history.html` at `f026904` was refused ("inside repository", exit 1), and `git status` showed no file changed.
- `publishedPages(root)` from `history/lib/publish.mjs` was run at `f026904` (this worktree) and written to a scratch folder.
- The same was run at `8d15805`, the commit of the previous recheck, in a detached worktree that was removed afterwards.
- `cmp` compared the HEAD render with the `8d15805` render and with the committed `public/history.html`, `public/history/spring.html`, `public/history/water.html` and `public/history/sources.html`.

All four files are byte-identical in all three places (HEAD render, `8d15805` render, committed file). So the full check recorded in the "Publish build recheck after sources fix (2026-12-17)" section, as reconfirmed in the "Publish build recheck after build script change (2026-12-17)" section, still holds on the page as published.

<details>
<summary>Freshness check before this recheck (exit 1)</summary>

```
docs/history/verification/narrative-spring-en.md: stale, full refresh, scripts/build-history.mjs changed
docs/history/verification/narrative-water-en.md: stale, full refresh, scripts/build-history.mjs changed
docs/history/verification/narrative-sources-en.md: stale, full refresh, scripts/build-history.mjs changed
```

</details>

**Verdict CLEAN**

| Compared | Result |
|---|---|
| published `history/sources.html` at `f026904` vs at `8d15805` | byte-identical |
| published `history/sources.html` at `f026904` vs committed `public/history/sources.html` | byte-identical |
| other published pages (v1, spring, water) | byte-identical |

## Publish build recheck after --out directory guard (2026-12-17)

Checked at: 165cce6b9f9e6715db9ed00c82ff2fb97a034cb1
Pages: history/sources
Languages: en

Commit `165cce6` changes only the non-draft `--out FILE` path in `scripts/build-history.mjs` (plus a test in `test/history-page.test.mjs` and a plan doc): a new `resolveOutFile()` refuses an `--out` that ends in "/", "/." or "/.." or names an existing directory ("names a directory"), then resolves the file as before. The default build still returns early into `publish()`, which is unchanged: it runs the report freshness check and writes `publishedPages(root)`. `git diff f026904 165cce6 -- history/ scripts/` shows no change outside `scripts/build-history.mjs`, so the renderer and content are untouched. A fresh reader, who did not write the text or the code, checked whether this changed any published page.

How it was checked:

- `node scripts/build-history.mjs` at `165cce6` refused to build because the reports were stale (exit 1), and `git status` showed no file changed.
- `node scripts/build-history.mjs --out public/history.html` at `165cce6` was refused ("inside repository", exit 1), and `--out <scratch>/missing/` was refused ("names a directory", exit 1); nothing was written.
- `publishedPages(root)` from `history/lib/publish.mjs` was run at `165cce6` (this worktree) and written to a scratch folder.
- The same was run at `f026904`, the commit of the previous recheck, in a detached worktree that was removed afterwards.
- `cmp` compared the HEAD render with the `f026904` render and with the committed `public/history.html`, `public/history/spring.html`, `public/history/water.html` and `public/history/sources.html`.

All four files are byte-identical in all three places (HEAD render, `f026904` render, committed file). So the full check recorded in the "Publish build recheck after sources fix (2026-12-17)" section, as reconfirmed in the "Publish build recheck after --out guard (2026-12-17)" section, still holds on the page as published.

<details>
<summary>Freshness check before this recheck (exit 1)</summary>

```
docs/history/verification/narrative-spring-en.md: stale, full refresh, scripts/build-history.mjs changed
docs/history/verification/narrative-water-en.md: stale, full refresh, scripts/build-history.mjs changed
docs/history/verification/narrative-sources-en.md: stale, full refresh, scripts/build-history.mjs changed
```

</details>

**Verdict CLEAN**

| Compared | Result |
|---|---|
| published `history/sources.html` at `165cce6` vs at `f026904` | byte-identical |
| published `history/sources.html` at `165cce6` vs committed `public/history/sources.html` | byte-identical |
| other published pages (v1, spring, water) | byte-identical |

## Publish build recheck after v1 head language script (2026-12-17)

Checked at: 5929d8bb0ab1166183e5fb8768974c0ac20d45f9
Pages: history/sources
Languages: en

Commit `5929d8b` merges `origin/main` into this branch. `git diff 165cce6 5929d8b --stat -- history/ scripts/` shows one changed file, `history/lib/render.mjs` (3 lines in, 2 out). In `shell()`, the `data-langs` attribute on `<html>` is now written whenever the page inlines `history/head.js` (before, only when the page had a `page` name); `data-page` is still written only for named pages, in the same order after `data-langs`. `renderHistory()` (the v1 page, `public/history.html`) now passes `headScript` to `shell()`, so the v1 page gets the inlined head script and `data-langs`. Narrative pages already passed both `page` and `headScript`, so their output should not change. A fresh reader, who did not write the text or the code, checked whether this changed any published page.

How it was checked:

- `node scripts/history-coverage.mjs --check-reports --pages history/spring,history/water,history/sources --langs en` at `5929d8b` reported all three reports stale (exit 1; output below).
- `git diff 165cce6 5929d8b --stat -- history/ scripts/` and `git diff 165cce6 5929d8b -- history/lib/render.mjs` were read.
- `publishedPages(root)` from `history/lib/publish.mjs` was run at `5929d8b` (this worktree) and written to a scratch folder.
- The same was run at `165cce6`, the commit of the previous recheck, in a detached worktree that was removed afterwards.
- `cmp` compared the HEAD render with the `165cce6` render and with the committed `public/history/spring.html`, `public/history/water.html` and `public/history/sources.html`.
- `diff` compared the `165cce6` and HEAD renders of `public/history.html`, and the inlined script was compared with `history/head.js`.

`history/sources.html`, like the other two narrative pages, is byte-identical in all three places (HEAD render, `165cce6` render, committed file). The v1 render differs in exactly two places: `<html lang="en">` became `<html lang="en" data-langs="en ca es">`, and a `<script>` block was added in `<head>` after the `<title>`/meta lines whose body is identical to `history/head.js`. Nothing else in the v1 page changed. The committed `public/history.html` at `5929d8b` is still byte-identical to the `165cce6` render (it has not been rebuilt); that concerns the v1 page only, not this page. So every check recorded in the earlier sections of this report, as reconfirmed in the "Publish build recheck after --out directory guard (2026-12-17)" section, still holds on the sources page as published.

<details>
<summary>Freshness check before this recheck (exit 1)</summary>

```
docs/history/verification/narrative-spring-en.md: stale, full refresh, history/lib/render.mjs changed
docs/history/verification/narrative-water-en.md: stale, full refresh, history/lib/render.mjs changed
docs/history/verification/narrative-sources-en.md: stale, full refresh, history/lib/render.mjs changed
```

</details>

**Verdict CLEAN**

| Compared | Result |
|---|---|
| published `history/sources.html` at `5929d8b` vs at `165cce6` | byte-identical |
| published `history/sources.html` at `5929d8b` vs committed `public/history/sources.html` | byte-identical |
| other published narrative pages (spring, water) | byte-identical |
| reader-visible changes to check against `facts.json` | none |
