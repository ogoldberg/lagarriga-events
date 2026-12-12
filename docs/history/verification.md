# History facts: independent verification

Date: 2026-12-12

Each fact in `facts.json` was checked by a verifier who did not research it: the verifier opened the cited source, found the quoted passage and judged whether it supports the claim as written. Failed claims were rewritten to what the source says and checked again by a fresh verifier; a claim that failed twice was dropped.

| Chapter | Checked | Passed | Rewritten | Dropped |
|---|---|---|---|---|
| before | 45 | 45 | 0 | 0 |
| culture | 42 | 42 | 0 | 0 |
| growth | 37 | 36 | 1 | 0 |
| industry | 58 | 58 | 0 | 0 |
| medieval | 52 | 52 | 0 | 0 |
| memory | 55 | 50 | 5 | 0 |
| modernisme | 58 | 56 | 2 | 0 |
| people | 35 | 34 | 1 | 0 |
| railway | 52 | 50 | 1 | 1 |
| royal | 65 | 65 | 0 | 0 |
| spa | 50 | 48 | 2 | 0 |
| valley | 36 | 36 | 0 | 0 |
| war | 102 | 100 | 2 | 0 |
| **Total** | **687** | **672** | **14** | **1** |

## Failures

- `F-spa-roll-workshop-basement` (spa): Passage found verbatim on PDF page 10 (printed p.10). But the source says 'al cap d'un temps' (after a while), not 'soon'; the claim's 'soon' is stronger than the text.
  - Rewritten to: After a while, Joan Baptista Blancafort had a small workshop installed in the spa's basement producing piano rolls commercially.
- `F-spa-pou-calent-1863` (spa): Passage found verbatim in invarquit API Card 32559 ('POU CALENT', c/ Banys 27-29), field 'noticieshist'. The 1863 lintel date and the January 1863 municipal proceedings are supported, but the record never calls it a 'public' or 'hot-water' fountain: it describes a well set against a house facade with a fountain spout, and the proceedings were to decide whether residents' use was a communal servitude at all.
  - Rewritten to: The Pou Calent well on carrer dels Banys bears the date 1863 on its lintel but is older: in January 1863 municipal sessions began proceedings and lawsuits to decide whether residents' use of it constituted a communal servitude.
- `F-railway-building-permits-1911-1912` (railway): Molina 2001 PDF p. 14: passage found, but the source only says 1911 'cal destacar' with 19 permits and 1912 rose to 26; it does not call 1911 a peak (1924 also had 19, 1925 had 24). 'Peaked' overstates.
  - Rewritten to: In the 1910s building permits stood out in 1911, with 19, and rose to 26 in 1912, among them those for La Bombonera and Torre Iris.
- `F-railway-gas-small-town-first` (railway): Passage found verbatim on page 2 of the La Garriga Secreta leaflet, 'Parada 2: Fàbrica del gas'. The first half is supported, but 'A la foto la veureu poc abans del seu enderroc, el 1980' is ambiguous: it can mean the photo was taken in 1980 shortly before the demolition, so it does not firmly state the demolition year.
  - Dropped after re-check: Passage found verbatim in 'La Garriga Secreta' leaflet, pdf page 2, section 'FÀBRICA DEL GAS'. First part supported. But the source says the photo shows the works 'poc abans del seu enderroc, el 1980': 1980 is the demolition year; the photo is not itself dated 1980. Claim's '1980 photo' attaches the date to the photo.
- `F-modernisme-raspall-100-signposted` (modernisme): Found in the 2022 council leaflet (programme for 27-29 May 2022), but in the future tense: 'Durant les jornades, més d'un centenar d'edificis ... estaran senyalitzats'. It is an announcement in a programme printed beforehand, not a record that the signposting happened.
  - Rewritten to: The programme for the May 2022 commemoration announced that during the event more than a hundred buildings by Raspall would be signposted with the slogan 'Jo sóc Raspall'.
- `F-modernisme-raspall-stained-glass` (modernisme): Found on PDF page 2 (printed p.58), section 'Vitralls'. Oriach workshop and personal design of much of the glass are supported, but the source says Raspall used stained glass 'amb gran profusió de recursos tècnics' (with a great wealth of technical resources), not that he used it lavishly in quantity.
  - Rewritten to: Raspall used stained glass with a great wealth of technical resources, generally executed by the Oriach workshop in Barcelona, and was one of the few architects who personally designed much of the glass in his buildings.
- `F-war-airfield-features-2005` (war): Aerodroms 2005 (Anuari CEG 2005) PDF p.5, printed p.147, fieldwork list of vestiges; passage verbatim. But the list item is "Caseta del sergent informador (cos de guardia dels aviadors)": an information/briefing sergeant's hut serving as the aviators' guardroom, not a "duty sergeant's hut".
  - Rewritten to: A 2005 study lists the surviving features of the La Garriga aerodrome: the command farmhouse-barracks, the entrance guard post, a General Staff shelter for 200 people, two basic shelters, a powder store, the troops' canteen and the information sergeant's hut (the aviators' guardroom).
- `F-war-shelter-boys-14-60` (war): Bulbena diary edition PDF (cdh.lagarriga.cat, fetched directly), PDF p.33; passage verbatim, but in context it is Bulbena's recollection and "la seva construccio" refers to Shelter No. 3 (football field), which had stalled for lack of money, not to the shelters in general. "nois" = boys/young men.
  - Rewritten to: Bulbena recalls in his memoirs that all boys and men aged 14 to 60 were obliged to work on building Shelter No. 3, at the football field, whose construction had fallen behind for lack of money.
- `F-memory-camp-de-la-bota` (memory): The list row is found in the Cost huma 2024 PDF: 'Rivera Bardaji, Tomas 44 Camp de la Bota, repressio franquista 02/02/1939'. The source does not say '(Barcelona)'; the claim adds that location.
  - Rewritten to: The 2024 list records a death from Francoist repression at the Camp de la Bota dated 2 February 1939.
- `F-memory-nullity-declaration-2023` (memory): Passage found in the 2023 programme, p. 2, panel 'DECLARACIO INSTITUCIONAL SOBRE LA NUL.LITAT DELS JUDICIS FRANQUISTES'. It says the Council 'es posara a disposicio de les families de les victimes, per informar sobre les demandes de nul.litat', so it will inform families about annulment requests, not 'help them seek annulment'. The source calls the law 'una llei de Memoria Democratica' and does not say 'new'.
  - Rewritten to: In 2023 the town announced that, following the Democratic Memory law, its full council would condemn the Francoist courts martial and make itself available to victims' families to inform them about requests to annul the sentences.
- `F-memory-postwar-book-burning` (memory): Passage found in the Bulbena dietari PDF (PDF p. 35), a diary quote. It says the burning came once Franco's troops had entered in early February, and that two women lit the fire. It does not say 'the new authorities' did the burning.
  - Rewritten to: In the first days of February 1939, after Franco's troops entered, the Marxist pamphlets and posters of the library in the Centric Club (now renamed Hogar del Soldado) were burned; Bulbena rescued more than a dozen documents from the pile.
- `F-memory-act-1445` (memory): Passage found verbatim in the 2014 programme diptych, p. 2 (Wednesday 29 January). The diptych is a programme printed before the act, so it shows the act was scheduled. It does not show the act was 'held'.
  - Rewritten to: The 2014 programme scheduled the institutional act for the 75th anniversary for 29 January at 14:45 in front of the station shelter, the same day and hour as the 1939 bombing, with speeches and a floral offering at the monument.
- `F-memory-act-2022-dead-1936-1941` (memory): Passage found in the 2022 programme, p. 2, under 'ACTE INSTITUCIONAL DE RECORD DE LES VICTIMES DE LA GUERRA A LA GARRIGA', co-organised with Associacio la Garriga Secreta. The source is a programme printed before the events, so it shows the act was planned. It does not show the act was 'held'.
  - Rewritten to: The town's 2022 commemoration programme included an institutional act in memory of the people of La Garriga who died between 1936 and 1941 in the war and the Francoist repression, and of the boys of the Lleva del Biberó.
- `F-people-benzekry` (people): Found verbatim on PDF page 1 (https://lagarriga.cat/media/repository//elgarric/2022/El_Garric_206_novembre_desembre22_laGarriga_entrevista.pdf). Passage found (El Garric profile, opening line: 'va néixer el 1938'). It supports only the birth year; the 120,000-photograph archive is in a later sentence of the same profile (cited separately as F-people-benzekry-archive), not in this passage. Cite both passages or narrow the claim.
  - Rewritten to: Albert Benzekry i Fortuny was born in 1938.
- `F-growth-mayor-albo` (growth): Found verbatim on the page (https://www.enciclopedia.cat/gran-enciclopedia-catalana/nuria-albo-i-corrons). Passage found in the GEC entry for Núria Albó ('En 1979-87 fou alcaldessa de la Garriga'), but neither it nor the rest of the entry says she was the first mayor of the democratic period; that qualifier is not supported by this source.
  - Rewritten to: Núria Albó was mayor of La Garriga from 1979 to 1987.

## Notes for writers

- War and memory chapters: the only private person named in a claim is Esteve Fernández (airfield builder); two of his sources are public records (Diputació heritage inventory; the diary edition the town promoted). The bombing victims are not named in any claim.
- Conflicting sources (each claim attributes its own source): Can Barraquer 1912/1913; SAF-25 start October/November 1938; runway 1,200 m / 1.5 km; Molina dates the landing strip to the 1910s, others to 1933.
- `F-people-benzekry`: its source (id `g4-garric205`) is issue 206 of El Garric (November-December 2022), as its URL shows; the title was corrected, the id kept.

## Correction: Raspall's death year (2026-12-12)

Review established that Manuel Joaquim Raspall died on 15 September 1937 in La Garriga. The year 1954 given by the Gran Enciclopèdia Catalana (`g2-gec-raspall`) is an error there, not a competing date, so the page does not present the death year as disputed.

- Dropped: `F-modernisme-raspall-dates-gec` ("The Gran Enciclopèdia Catalana gives Raspall's dates as Barcelona, 1877 to Barcelona, 1954"). The source `g2-gec-raspall` stays for its other facts (degree, municipal architect, second generation, Can Barraquer), which do not concern the death year.
- Kept: `F-modernisme-raspall-death-1937-notice` (La Vanguardia, 17 September 1937), `F-modernisme-raspall-1877-1937-cuadernos`, `F-modernisme-raspall-1877-1937-salvador`.
- Added and verified from the PDF page image: `F-modernisme-raspall-death-1937-almudaina` (La Almudaina, 9 November 1937, p. 2: "fallecido en La Garriga (Barcelona) el día 15 de septiembre del presente año 1937"), source `g2-almudaina1937`.
- Not added: the Universitat de Barcelona biography (https://www.ub.edu/modernisme/autors/manuel-joaquim-raspall-i-mayol) answered HTTP 500 on two attempts on 2026-12-12, so it could not be opened and is not cited.

## Addition: the furniture industry, Genera i Monells (2026-12-12)

Source `g4-genera2023` (Margarida Genera i Monells, AMCTAIC 2023, printed pp. 84-90, PDF pp. 86-92). Ten facts added, each passage read in the downloaded PDF by the coordinating session: `F-industry-furniture-boom-1960-1980`, `F-industry-polygon-1970s-crisis`, `F-industry-grup-mob-1998`, `F-industry-deg-1962-park-mobel`, `F-industry-deg-60-workers-1967`, `F-industry-fira-1967-first`, `F-industry-33-workshops-1967`, `F-industry-fira-1967-1970`, `F-industry-fira-second-series-7`, `F-industry-furniture-newcomers-thousands`. Firms are named; the private individuals the study names are not, in any claim.

## Text check (en) (2026-12-12)

Fresh claim-checker sub-agents (none of them a writer) read every claim-bearing English field against the claim and verbatim passage of the facts cited in that same field, and confirmed that every chapter title, the overview title and every `label: true` heading or caption asserts nothing. Round 1 (nine checkers) listed 37 problems; the writers fixed each (cut or reworded); round 2 (five fresh checkers) listed 5 more, fixed; round 3 (a fresh checker on the five changed fields) reported CLEAN. Last report: CLEAN.

Fields checked, by kind: paragraphs 173 (overview 7, chapters 166); list items 13 (overview 3, memory 10); overview intro 1; timeline entries 22 (year and text together); cited h3 headings 0; cited figure captions 3; label headings and captions 78; titles 14.

Changes made on the checkers' advice that are worth recording:
- Removed as unsupported or overstated: "friendship spurred his first works" (Blancafort and Mompou; the passage says only that the meeting made him reconsider his style); "used the spa's profits to diversify" (Blancafort family); "help victims' families" (2023 council, now "make itself available to inform"); "its nine planes" (contradicted the 12-plane squadron); the identification of the 84-worker cotton mill as Oris; the Roquer sentence linking Victoria rolls to La Solfa without a cited link.
- Removed by the coordinating session: the "Recent mayors" section (2007-2023; current politics is a non-goal of the design) and the name of a municipal secretary (private person).
- Titles and labels reworded to name topics only (for example "The royal visit and the early modern village", "Population and growth", "Furniture making").
