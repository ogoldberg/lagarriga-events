# Group g3 (chapters `war`, `memory`): gaps, rule decisions and disagreements

Research date: 2026-12-11. Output: `docs/history/research/g3.json` (157 facts: 102 `war`, 55 `memory`; 30 sources).

## How the sources were opened

- Every cited source was opened. PDFs were downloaded with curl and read with `pdftotext`, not through WebFetch, because WebFetch only returns summaries and the brief needs verbatim passages. Web pages (NacióDigital, Murs de Bitàcola, Enciclopèdia Catalana, Wikipedia) were downloaded and read as text the same way.
- I checked each passage by script against the extracted text (whitespace, hyphenation and quote style ignored). Two kinds of passage need a manual look:
  - **Page-layout breaks.** Four passages are verbatim, but in the PDF a running header or photo caption falls in the middle of the text: `F-war-saf25-factory` and `F-war-airfield-features-gesali` (header "Ponències"), `F-war-bombing-13-dead-2008` (photo caption), and `F-war-population-wiki-7000-refugees` (checked against the wiki source, which has link markup).
  - **Scanned (OCR) PDFs.** The OCR text has broken accents, so I read the page images instead. These are Molina 2001 pp. 102 and 108 (`F-war-airfield-second-decade`, `F-memory-termes-reopen-1941`) and Cuspinera 1996 p. 113 (`F-war-airfield-pool-1937`, `F-memory-fernandez-house-1940s`).
- **aviacioiguerra.cat** (the Ajuntament's Rosanes and memory website) no longer resolves. I used Internet Archive copies from 2015 and 2018. Those copies have:
  - injected spam links (the site was hacked), placed between the original sentences;
  - broken characters: apostrophes are dropped and accents show as replacement characters.

  The passages in `g3-aig-*` restore the normal Catalan characters but keep the original wording. WebFetch refuses web.archive.org, and at the end of the session the Archive was temporarily offline. The verifier may need curl, or should treat these 6 facts with care: `F-war-airfield-model-1934`, `F-war-airfield-network-never-built`, `F-war-shelter-built-by-residents`, `F-war-bombing-aerial-photos`, `F-memory-fossa-bombing-victims` and `F-memory-bombed-sites-tiles-2009`. The bombing paragraph (Savoia S-79s, 120 bombs, 14:44 and 14:45, at least 15 dead) is quoted verbatim in Xirau 2010, so that fact cites Xirau, a clean PDF.

## Commemoration rule: what I did

- **Victims named:** only the four Nazi-camp deportees, whom the town commemorated by name in its 2022 programme (`g3-prog2022`): Felip Codina Codina, Obdulio (in the list: Obduli) Garcia Navarro, and Miquel and Josep Azuaga Villalonga. Every other death is given only as a count from `g3-costhuma2024`.
- **Not named, although a town publication names them:** the 15 bombing victims. The editor's prologue to the Bulbena diary (Ajuntament, 2023, p. 34) lists all fifteen by name and age. The 2019 programme announced a plaque "en record de les persones que hi van morir", but I found no text or photo of the plaque. If the owner counts the prologue or the plaque as commemoration, the names are available there. I left them out to apply the rule strictly.
- **Also left out of claims and passages:**
  - the murdered mayor and town secretary of 1936, and the other people killed in the rearguard (the prologue names them);
  - the wartime mayors and council members;
  - Republican commanders named in sources (Lister, Longo, Modesto, a brigade commissar).
- **Named although they are not victims; please confirm:**
  - **Esteve Fernández**, who built the Rosanes airfield. The heritage record, Molina, Gesalí and Cuspinera name him. The 2024 commemoration programme presents him (unnamed) as one of the "petjades i memòries" of the war, and the airfield estate is still called Can Fernández. Eight war facts and one memory fact name him.
  - **Antoni Bulbena-Tosell**, whose diary the town published and presented in its 2024 commemoration.
  - Historians and officials named as authors or researchers: Joan Garriga i Andreu, David Gesalí, David Íñiguez, Quim Fornés, the heritage officer and the archivist. The muralist Roc Blackbloc and the tile artist Fina Tuneu are also named.

## Disagreements recorded (both sides are in g3.json)

| Topic | Values and fact ids |
|---|---|
| Bombing deaths | 15: `F-war-bombing-120-bombs` (Xirau, quoting aviacioiguerra), `F-war-bombing-ten-savoia`, `F-war-bombing-15-dead-dietari`, `F-war-bombing-15-costhuma`<br>"at least 13": `F-war-bombing-13-dead-2008`<br>13, "five refugees and seven children": `F-war-bombing-13-dead-wiki`<br>The 2024 list puts the refugees and passers-by at 7: `F-war-bombing-7-refugees` |
| Bombers | "two squadrons" of S-79s: aviacioiguerra via Xirau, and the Bulbena prologue<br>"ten Savoia S79": Gesalí and Íñiguez<br>Not contradictory, but stated differently. |
| Wartime peak population | over 8,000, from about 3,400: GEC<br>10,000, from just over 3,000: prog2020<br>10,000 with 700-900 refugees (March-June 1938): Bulbena prologue<br>10,000 with 7,000 refugees: English Wikipedia |
| Origin of the private airfield | "second decade of the 20th century": Molina 2001<br>1933: Gesalí 2008 (also Cuspinera, house and hangar built 1933)<br>"start of the 1930s": Diputació record |
| Start of military runway work | spring 1937: Bulbena prologue<br>the month after the 13 August 1937 requisition: Gesalí 2008<br>made a military aerodrome "in 1937": Xirau |
| Runway length | old private strip 400 m, new about 1,100 m: Gesalí 2008<br>1,200 m: Diputació record<br>1.5 km: the same Diputació record (it contradicts itself) |
| Main airfield shelter capacity | 120: Bulbena prologue<br>150: Gesalí 2008<br>200: Gesalí and Reche 2005 |
| Station shelter galleries | 30 m, finished 10 August 1938: Bulbena prologue<br>100 m: Xirau<br>110 m: GEC (aviacioiguerra also says "més de 110") |
| SAF-25 start | November 1938: Gesalí 2008<br>October 1938: Bulbena prologue |
| First commemoration of the bombing | "every year since 2005": 2024 programme<br>the 67th anniversary (2006) was the council's first commemorative act: Xirau |
| Repression figures | 7 deaths by Francoist repression: Cost humà 2024<br>72 people punished by courts martial, 6 of them sentenced to death: 2023 programme<br>Different measures, but no source explains how they relate. |

## Gaps I could not fill

1. **Daily life under Franco (1939-1975):**
   - Found: the GEC general statement (Falange and council directed cultural and political life until the end of the 1950s); the courts-martial counts (2023 programme); the Bulbena prologue on the first days (free food, worship moved to the Cèntric Club, burning of left-wing papers, ban on Catalan); the return of the airfield land (Gesalí); the 1941 reopening of the Termes (Molina).
   - Not found: the post-war town council, purges of teachers or officials, rationing or the black market after 1939, emigration, or the spas in the 1940s-50s.
   - Tried: web searches on postguerra, repressió, consells de guerra, depuració; the full CDH study list (all 5 pages); the El Garric index (search results only, no relevant issue opened).
   - The town's oral-history interviews (about 70, covering 1931-1980) are not online.
2. **The la Doma common grave:**
   - Sourced: the bodies of some bombing victims ended up there (aviacioiguerra, 2009); it was marked in 2009 and given new signage in 2019; the commemoration acts are held there; the Cost humà names it among the graves of the silenced dead.
   - Not found: who else is buried there, how many, or whether it was ever exhumed.
   - Related: in 2016 five families gave DNA, paid for by the council.
   - **Caution:** the 2024 anthropological study of human remains found in 2022 in a gallery under Sant Esteve de la Doma (CDH) is a different deposit, an ossuary dated "de finals del s. XVIII a mitjans del s. XIX". It has nothing to do with the war grave and must not be mixed up with it.
3. **Refugee children's colonies in modernista houses:**
   - Sourced: the 2024 programme mentions "una casa modernista que va allotjar persones refugiades"; prog2020 mentions hundreds of schoolchildren with their teachers.
   - Not found: which houses, or the dates.
4. **Republican government in La Garriga:**
   - Still unsourced, so it stays out.
   - The nearest real finding: Gesalí 2008 says that in late 1936 and early 1937 the Can Fernández estate was used "per diferents autoritats polítiques de la Generalitat com a lloc de residència ocasional" (`F-war-airfield-generalitat-residence`). This does **not** support the lore that the Republican government sat in La Garriga, and the page must not stretch it that far.
5. **The military hospital in the Balneari Blancafort:**
   - Sourced: about 600 Ebro wounded arrived (Bulbena prologue); 45 soldiers died there (Cost humà); the two military hospitals were evacuated before 29 January 1939 (Gesalí and Íñiguez).
   - The Bulbena prologue says once that the Blancafort was a hospital for rheumatic and convalescent patients, and once that it was a military hospital for the Ebro wounded (`F-war-hospitals`, `F-war-ebro-wounded-600`). Both are recorded.
   - Not found: capacity, dates of operation, or who ran it.
6. **International Brigades:**
   - Sourced: the regrouping of 25 January 1939 and the bombing that followed. The account comes from Gesalí and Íñiguez's web article and the Bulbena prologue.
   - Their full study (*Aviació i guerra a la Garriga 1933-1946*, Ajuntament 2009) is print-only, so it was not used, per the owner's decision.
7. **Print-only works not used:** Joan Garriga, *Revolta i Guerra Civil a la Garriga* (1986); Gesalí and Íñiguez (2009). Many sources cite them; their figures may settle several of the disagreements above.
8. **Bulbena diary:** only the editor's prologue was mined in depth; the diary text itself is about 500 KB. A later pass could pull dated entries on daily life, for example on refugees, prices and the hospital, if needed.
9. **Memorial Democràtic network:** Ebre 38 (2010) says Rosanes and the Alt Congost sites "formarien part" (would form part) of the Xarxa d'Espais de Memòria. I found no current Memorial Democràtic page confirming membership, so I made no claim.

## Leads for other groups

- **g1 (medieval):** the Bulbena diary prologue (Ajuntament 2023, p. 27) says the "retaule gòtic de Sant Esteve de la Doma" was sent with the town's art objects to the Museu Arxiu de Granollers in 1936 and so survived (`F-war-doma-retable-saved`). This confirms that a Gothic Doma retable exists. It says nothing about the "1492" date, which stays unsourced.
- **g2 (spa):** Molina 2001 p. 102: the Termes Victòria reopened in 1941 as Termes La Garriga (`F-memory-termes-reopen-1941`).
- **Doma gallery ossuary (2024 ARRAGO study):** remains of at least 154 individuals, dated from the late 18th to the mid-19th century. Possibly relevant to g1 or g4; not used here.
