# Group g1 research gaps (valley, before, medieval, royal)

Research date: 2026-12-11. Facts are in `g1.json` (198 facts, 25 sources). This file lists what could not be sourced, where sources disagree, and notes the verifier needs.

## Gaps not filled

- **Can Caselles baths, "mid-14th century":** only Viquipèdia ("La Garriga") says the town took shape around baths called Can Caselles at the placeta de Santa Isabel. The GEC entry, the La Garriga Secreta leaflet and Maurí (vol. I) support a 14th-century core around the spring and baths, but none of the pages I opened names "Can Caselles" for them. Facts are recorded without the name. Molina Villar (2001) says the bathhouses on carrer dels Banys date from the 14th century, but its PDF text layer is too garbled to quote ("han estar instal-Íats"), so I did not use it.
- **La Doma altarpiece "dated 1492":** only Viquipèdia gives "1492" (and "Huguet-Vergós"). The GEC entry says "retaule gòtic de la fi del segle XV ... del taller dels Vergós"; that is recorded (`F-medieval-doma-retable-vergos`). The exact year stays out. Correction (PR #6 review): Joan Yeguas's catalogue article (https://museugranollers.cat/fitxer/6466/Cata%CC%80leg%20Retorn_Article%20Joan%20Yeguas.pdf#page=14, n. 26, citing Maurí, *Història de la Garriga*, p. 264) says the main altarpiece of Sant Esteve at la Doma "es documenta quan el 29 de juliol del 1492 es paguen cinc lliures per l'obra". So 1492 is not Viquipèdia-only: it is a documented payment showing the work was underway by 29 July 1492, not a completion date. Yeguas gives most of its panels to a hand that also worked with the painter he calls the "Mestre d'Ithaca" on the Granollers altarpiece, which leaves the attribution open beyond "the Vergós workshop".
- **Prehistoric sites in primary archaeology reports:** the prehistory facts come from the GEC entry, the 2008 Doma report's summary and Ramon Turon's paper on Can Terrers. I did not open an excavation report for Can Poi, the bòbila Dasquens or the bòbila d'en Font. The CDH has one, "Memòria de la intervenció arqueològica a la bòbila d'en Font" (https://cdh.lagarriga.cat/contingut/memoria-de-la-intervencio-arqueologica-la-bobila-den-font), not read. Turon's dating (Lower Palaeolithic "arcaic", 1.2 million to 850,000 years ago) rests on unexcavated surface finds and is not peer-reviewed, so it is recorded only as his argument (`F-before-turon-*`), without the dates.
- **Can Mas Roman villa:** the CDH PDF (`qmem3030_web.pdf`) has no text layer (55 bytes extracted), so nothing was recorded. The Can Noguera villa report (2010) and the Rosanes excavation report were found on the CDH but not read.
- **Can Terrers BCIN date:** only the CRAT 2022 report was opened ("3 d'abril de 2001"). A search summary of a Wikipedia mirror gave 9 April 2001; I did not open it and did not use it. The Generalitat record (DOGC decree or patrimoni.gencat.cat) was not found, nor was a Diputació de Barcelona record for any La Garriga site in my chapters.
- **Diputació / IPAC records:** no patrimonicultural.diba.cat record for Can Terrers, la Doma, Santa Maria del Camí, Rosanes or the parish church turned up. The node ids from searches (44172, 41171, 95658, 50147) are for Cànoves, Bigues and Granollers.
- **Puiggraciós Iberian settlement:** not researched further. It lies outside the municipality, as the survey warns.
- **Mosaic in Vic:** confirmed on the museum's own page (MEV 17149, "Can Tarrés"). No source places it within the villa or says when it was found.
- **The king's arrival day and lodging:** GEC gives 28 April. Maurí says "probablement" the morning of 28 April. Maurí's view that the court lodged around the placeta de Santa Isabel is his inference, recorded as such.
- **Population 1717 vs 1718:** the GEC gives 773 inhabitants in 1718. Viquipèdia's table uses 1717 (survey note). Only the GEC figure is recorded.
- **Combat del Congost:** no scholarly account of this specific clash was opened. Pujal i Carrera, *General Moragues* (1979, cited by Viquipèdia) is print-only. Facts come from the GEC history work, Viquipèdia and a chronicle quoted in Costa (2015).
- **18th-century hemp and the "two hundred houses":** the Secreta leaflet gives no date for "quan el poble tenia només dues-centes cases".
- **Author of the 2006 Congost ecology paper:** the PDF does not name its author (it cites "dades de l'autor"), so `author` is null.

## Disagreements recorded (both sides in g1.json)

- **Can Terrers dating:** CRAT 2022, 1st century BC to the 5th century AD (`F-before-can-terrers-1st-bc`, `-until-5th`). CRAT's account of the 1983 surveys, 1st century BC to the 4th century AD, later extended to the mid-6th century AD (`-1983-chronology`). The 2008 Doma report, 1st century BC, abandoned around the 5th century AD. GEC, two phases: mid-1st century BC, and the late 3rd century AD lasting past the 5th century AD.
- **Can Terrers baths:** GEC dates their construction to the mid-1st century BC. CRAT 2022 says the bath building was "Construït en el s. I dC" (`F-before-baths-built-1st-ad`).
- **Can Terrers extent:** CRAT gives 13,300 m2 (5,600 m2 built). GEC gives "més de 3 500 m2".
- **Origin of the name la Doma:** Catalunya Romànica and the 2008 report say three domers. GEC says two priests who took turns by the week (hebdòmada).
- **La Doma bell tower:** GEC says probably 15th century. The 2008 report says 16th century.
- **La Doma Gothic works:** the 2008 report dates the side naves to 1559-1561 (sacristy inscription) and the portal by Bertran Felip to 1563. GEC dates the sacristy to 1560 and says the whole was finished in 1563. These agree on 1563.
- **Santa Maria del Camí, 921:** Catalunya Romànica gives it as tentative ("Segons alguns indicis", from Parassols). GEC states it as fact. Both sources agree on 945.
- **The 1400 royal stay:** GEC gives exact dates (28 April-28 May) as fact. The 1977 COAC report calls the visit "la tradición". Maurí (from Crown of Aragon registers and the Barcelona council diary) says the queen left on 26 May and the king on 28 or 29 May.
- **New parish church start:** GEC says begun in 1686. Maurí says it was agreed on 30 December 1685, and notes that the town's Llibre medià says 1686. The Secreta leaflet says construction began in 1685.
- **Thermal water temperature:** GEC says "superior als 60°C". The 2008 report says "60 ºC". The 1988 study gives "del orden de 60°C".
- **Hot water in houses:** GEC says every house in the spring's area has natural hot water. The Secreta leaflet says most houses in the centre have lost free hot water.
- **Combat del Congost, 1705:** GEC (Moragues) says 29 July, between La Garriga and Granollers, then 3 August in the Congost. Viquipèdia places the surprise attack on 29 July in the gorge, on the way to Vic. A chronicle quoted by Costa dates a clash near Granollers, with Moxó captured, to 4 August, and a second repulse to the 15th.

## Notes for the verifier

- **OCR in Maurí's *Història de la Garriga*:** the UAB scans have an OCR text layer, and passages were copied from it verbatim. A few passages keep OCR artefacts (`F-royal-queen-left-26-may` has ".Senyora"; `F-royal-mayol-licence-reason` has "Els quals.,"), and the printed page may differ slightly. Locations: royal visit, vol. I part 2 (v1r2), sections 86-88 and 114-115. Church decision, vol. II part 2 (v2r2), section 308 and its note 1. War of Succession, vol. II part 3 (v2r3), section 384. Blessing of 1737, vol. III part 1 (v3r1), contents line for section 408.
- **1977 Blancafort report:** its text layer is broken ("Exi ste la tradic ión ... Martín 1"). The two passages from it (`F-royal-blancafort-tradition`, `-tradition-spring`) are quoted as printed on page 101 of the PDF, not from the text layer.
- **La Garriga Secreta leaflet:** photo credits break into some sentences in the text layer. The passages avoid those breaks.
- **Wikipedia:** used only twice, for the Rec Monar weir at the Figaró bridges and for the "first formal armed clash" description of the Combat del Congost. In both cases nothing better was found.
- **Costa (2015):** a popular local history, typed here as scholarly. The two facts from it attribute the dates to the chronicle he quotes.
