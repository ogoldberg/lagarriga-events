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

## Correction: the 1939 bombing toll (2026-12-12)

Plan review: the bombing of 29 January 1939 killed 15 people, and "13 against 15" is not a real disagreement. Re-read on 2026-12-12 in the downloaded 2024 "Cost humà" list (PDF p. 1): "en el del 29 de gener de 1939 a la Garriga, 8 víctimes d’un total de 15" and, among the 68 outsiders, "refugiats i gent de pas víctimes del bombardeig de la Garriga (7)" (facts `F-war-bombing-15-costhuma`, `F-war-bombing-7-refugees`). The 2008 programme's figure is a lower bound ("un mínim de 13 morts", `F-war-bombing-13-dead-2008`), not a competing count.
- Overview: "at least 15 ... ; the town's 2008 programme said at least 13" became "killing 15 people, according to the 2024 list of the war dead"; overview note for the 2008 programme removed.
- War chapter: the bombing-toll paragraph now leads with the 2024 list's 15 (8 local, 7 refugees and people passing through), keeps the other sources that give 15, and mentions the 2008 programme only as an earlier minimum of 13. The English Wikipedia figure of 13 (`F-war-bombing-13-dead-wiki`) is no longer cited.

## Correction: the Can Palau railway bridge (2026-12-12)

Plan review: the dedicated study (Cantarell and Planas, `g2-cantarell2000`) attributes the original bridge to plans by Nicolau Tous and Josep Maria Cornet and dates the surviving bridge to a 1931 replacement; Eiffel authorship is local tradition. Re-read on 2026-12-12 from the rendered PDF pages: p. 1 record card "Cronologia: 1931 (substitució d'un primer pont construït el 1871)" (new fact `F-railway-can-palau-chronology-1871-1931`); p. 3 "El pont que encara es conserva avui fou construït l'any 1931 ... per tal de substituir el que la mateixa empresa havia construït a començaments de la dècada de 1870" (existing `F-railway-can-palau-1931`) and "va ser realitzat a partir dels projectes de Nicolau Tous i Josep M. Cornet" (existing `F-railway-can-palau-first-bridge`).
- Railway chapter: the first bridge (1871, Tous and Cornet) and the present bridge (1931 replacement) are described separately; the Eiffel link is introduced as local tradition, with Molina Villar's attribution reported as his and the study's attribution set against it. A later image pass added one photograph of the present bridge (Pere López Brosa, CC BY-SA 4.0); its cited caption reads "The present Can Palau bridge, built in 1931 to replace the first one" (note citing the 1931 replacement fact), so it does not present the current bridge as the original.

## Expansion and restructuring after the owner's updates (2026-12-12)

The owner lifted the word and image limits and asked for: every verified fact that belongs, with no padding; the modernisme chapter organised house by house; strong, well-structured billing for the town's antifascist and Republican history, followed through to present-day memory work; and accuracy first throughout. Changes, all written in en, ca and es with identical markers:
- Spa: the spring and its geology, archaeology at the spring, the medieval baths, the royal stay of 1400, the old bath building, the heritage leaflet's account of public access, La Solfa, and the spa in wartime. A sentence about an 1874 building permit for two houses on carrer dels Banys was cut, because no fact ties it to Can Martí.
- Modernisme: Raspall, then one label heading per house with verified facts: Can Raspall, the Mansana Raspall (Casa Barbey, Torre Iris, La Bombonera, Casa Barraquer), the Casa Agustí Furriols and Can Terrers (prehistory, the Roman villa, irrigation and the mill, collectivisation), followed by the Teatre de la Natura. The private promoter of Torre Iris and La Bombonera is no longer named ("a woman from La Garriga"). Juli Barbey is named as a public Lliga figure (Viñas).
- Royal, railway, industry and growth: more verified facts added (12, 1, 6 and 1 respectively).
- War and memory: label headings by theme (revolution and the council; shortages and collectivisation; refugees; hospitals, war industry and military units; the Rosanes airfield; shelters; the retreat and the International Brigades; the bombing; the end of the war in La Garriga; the human cost; the first years of the regime; repression after the war; exile and the Nazi camps; recovering memory; memory sites; commemorations). The newly cited facts cover the 1937 confrontation and the 1938 commissioner, the SAF-25 workshops, the signals unit, the airfield's construction and its surviving features, the shelters, the International Brigades, the breakdown of the 67 garriguencs in the 2024 list, and Andreu Dameson's exile. The four Nazi-camp deportees stay unnamed.
- Overview: the intro now covers the spa, the Mansana Raspall, the war and the 2004 memory project. Eight timeline entries were added (1937, 1938, 1939, 1986, 2004, 2007, 2023, 2024). The 1875 railway entry was dropped because the sources disagree (1875 GEC, 1876 Carner), and block 3 now cites both.
- Images: 25 in all, every one from Wikimedia Commons with author, licence and licence URL taken from the Commons API, resized with sips (1600 px, quality 80, no upscaling) and given alt text in three languages. Stereo cards were cropped to their left frame. A photograph of Enric Borràs in *Flors de cingle* was removed, because no verified fact ties him to the La Garriga performance. The built page was checked by eye at 1280 and 390 px.

## Text check (en, ca, es) after the expansion (2026-12-12)

Fresh claim-checker sub-agents (never the writers) read every new or changed English field against the claim and passage of the facts cited in that same field, and rechecked each field that was changed in response. The first pass listed 7 problems in memory and industry, 14 in spa, 12 in modernisme and the overview, 6 in war, then 6 in the reorganised modernisme chapter and 10 in the restructured war, memory and overview text. Every problem was cut or reworded in all three languages. Each recheck of the changed fields ended CLEAN, apart from one modernisme sentence, which was fixed and is listed below.

Corrections worth recording:
- Wording that went beyond the passage. "made it one of Catalonia's main summer resorts" became "consolidated it as". "the official bathing season" became "according to the 1875 *Guía*, the season ran". "Demand led to" became "the great success of this first phase required". "broke with" became "began the break with". "most furniture firms had closed" became "most had been closing". The cotton mill is now described as "having been the most important, 84 workers having worked there".
- Disagreements that had been resolved silently, now cited both ways. The first baths of the Blancafort spa: twelve cabins (Molina) or six bathtubs (1977 report). The spring temperature: more than 60 °C (GEC) or 60 °C (2008). The railway's arrival: 1875 or 1876. Raspall's output: more than 200 buildings (council) or more than 24 modernista buildings and towers plus 5 noucentista towers (Molina), two counts of different things. The Casa Barbey's date.
- Attributions added. Bulbena's account of the bread protest and of the refugees. "Pamphlets and posters that Bulbena calls Marxist". The editor's "several sources give 10,000". Gesalí's "all the premises have been located". The 2015 programme for Mayors for Peace membership.
- Cut: the reason given for the Natacha squadron's small part in the Ebro operations (the passage gives none); "When the telephone came"; "the two main accounts"; "is far older than the summer resort"; "During the civil war" for the Can Terrers collectivisation (the passage gives no date).

Translation: fresh reviewers compared every ca and es field with the English, in batches. Their fixes covered grammar, calques, Catalan names kept in Spanish (Col·legi d’Arquitectes, Junta de Defensa Passiva, Catàleg del Patrimoni Festiu de Catalunya, Sant Macari) and curly apostrophes in ca. Fresh per-language claim checkers then read every ca and es field against the facts and the English. ca chapters 10-13 and the alt texts were CLEAN. Elsewhere they found, and the fixes corrected: "rascador" for the passage's "gratador"; "es va constituir" for "began to take shape"; "Parlament de Catalunya" for the 1410-12 "Parlament català"; "muralles" for "murs"; "camino real" for "main road"; "desaparecieron" for "were absent"; "autovía" for "highway"; "títulos/números/referències" for Maurí's "exemplars"; and an agreement error that made the Republican Army, not the signals unit, the subject of "establert".

## Source link check (2026-12-12)

`node scripts/check-history-links.mjs` reported 22 failures, and no source is dead. Each failing URL was re-requested with both HEAD and GET using the checker's user agent:
- 19 `invarquit.cultura.gencat.cat/api/...` records answer HEAD with 404 and GET with 200 and their JSON. The server does not support HEAD on its API. By design (its test "HEAD 404 fails without a GET retry"), the checker retries with GET only after 403, 405 or 501, so it reports these live records as dead.
- 4 `web.archive.org` URLs returned 429 (rate limit) during the run; on retry, both HEAD and GET returned 200.
No source was replaced or dropped, so no field needed the "Source change check" rewrite.

## Research gaps for a second version (2026-12-12)

Spa and modernisme (see also `docs/history/research/g2-gaps.md`):
- The exact date of the 1911 *Flors de cingle* performance (*Diario de Barcelona*, 4 September 1911, not opened); the date of the Consell de la Generalitat meeting at the Balneari Blancafort; the Termes la Garriga after 1941; Raspall's birthplace and total output; Lluís Cuspinera's monographs on Raspall (print only).
- Houses the research mentions but no verified fact describes: the buildings by Emili Sala i Cortès and Lluís Planas i Calvet and the tower by Vicenç Artigues Albertí (named only in Molina's list); the more than a hundred Raspall buildings signposted in 2022; who commissioned or lived in the Casa Barraquer, Torre Iris and La Bombonera (beyond the inventory's general statements); the current use and condition of each Mansana house; the Torre del Rellotge clock (1910 gift, Maurí vol. III, not opened). The Torre del Rellotge, the Torre Sant Miquel and the Casino have verified facts but are covered in the railway chapter, not as modernista houses.
- No licensed image of Torre Iris or the Casa Agustí Furriols was used.

Antifascist and democratic-memory history:
- Republican-era civic life, 1931-36: elections, the make-up of the council, parties, the Ateneu, cooperatives and schools. Only Dameson's 1932 honour and the 1934 airfield model are verified.
- The response to the July 1936 coup, beyond the Antifascist Militias Committee and the church burning.
- Anti-Francoist resistance after 1939, the democratic movement of the 1960s and 1970s, and the first democratic elections. The only lead is the general "revival of collective life" from the end of the 1950s.
- Exiles beyond Dameson; prisons and camps; the 14 victims of repression in the rearguard; the Lleva del Biberó (mentioned only in the 2022 act).
- Street renamings after 1939 and after 1979.
- Present-day antifascist and memory movements in La Garriga. Leads: the La Garriga Secreta association's other work; the International Brigades mural announced for 2023 (not confirmed as done); annual 29 January acts after 2023; the Memorial Democràtic "Espais de Memòria" listings.
- The four deportees to Nazi camps stay unnamed until a public memorial with their names is documented (lead: the 2022 town act honouring them).
