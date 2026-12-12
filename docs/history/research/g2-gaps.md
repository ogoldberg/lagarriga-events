# Group g2 (spa, railway, modernisme): gaps and notes

Research date: 2026-12-11. Facts are in `g2.json` (all `verified: false`).

## Notes for the verifier

- **Scanned PDFs with poor OCR.** The CDH copies of Molina Villar 2001, Viñas 1997, *Cuadernos* 1975, the COAC 1977 report, Cantarell and Planas 2000 and Maurí 1954 are scans. Their text layers have OCR errors: missing accents, split words ("ca lles"), "deIs" for "dels", and text from two columns mixed together. Passages are quoted as the printed page reads, with accents and split words put back. Check them against the page image, not only against extracted text.
- **Salvador i Corros 1994 (Casa Barbey).** Page 1 of this PDF is an image with no text layer. The quotes from the "Fitxa tècnica" and "Localització" were read from the page image (PDF page 1, Lauro p. 57). The Verdaguer hearth and stained-glass quotes are on page 2 (Lauro p. 58).
- **Generalitat heritage inventory (IPAC).** The card pages (`https://invarquit.cultura.gencat.cat/card/<id>`) are a JavaScript app and return no text to a plain fetch. The sources therefore point at the inventory's own API, which returns the card data as JSON:
  - `api/Card/<id>`: description and historical notes
  - `api/Inventary/<id>/proteccions`: protection status
  - `api/Inventary/<id>/autors`: architects and dates

  Quotes from the `proteccions` and `autors` endpoints are JSON fragments, copied exactly. For the page, the writer may prefer the human card URL (same id).
- **La Vanguardia, 17 Sept 1937.** The newspaper's archive server (hemeroteca-paginas.lavanguardia.com) refused this machine with a CloudFront 403. The source uses the Internet Archive copy of the same PDF. The original URL is `https://hemeroteca-paginas.lavanguardia.com/LVE07/HEM/1937/09/17/LVG19370917-002.pdf`.
- **Maurí, *Història de la Garriga* vol. III.** The UAB digitisation is split into three files (`...v3r1`, `v3r2`, `v3r3`). All the facts come from `v3r3` (book pp. ~290-375). The survey's URL (`v3r1`) covers only the earlier part of the volume.

## Disagreements recorded (both sides are in g2.json)

| Topic | Side A | Side B |
|---|---|---|
| Blancafort spa founded | about 1840: Molina; 1840: COAC 1977, GEC (`F-spa-blancafort-c1840-molina`, `-1840-six-baths`, `-1840-gec`) | 1875: Molina citing Pere Blancafort 1976 (`F-spa-blancafort-1875-molina`). COAC 1977 says it was enlarged from 1876. |
| Railway reaches La Garriga | 1875: GEC, Viñas, Maurí, IPAC; Granollers-Vic section in service 8 July 1875 (Cantarell and Planas) | 1876: Carner 2013 (`F-railway-railway-1876-carner`, `-house-1877-ronda-carril`) |
| Raspall's death | 1937: La Vanguardia death notice (died on the 15th at his house in La Garriga, notice dated 17 Sept 1937); also *Cuadernos* 1975, Salvador 1994, Roquer 2018 | Barcelona, 1954: GEC (`F-modernisme-raspall-dates-gec`) |
| Can Raspall extension | 1920 (IPAC) | 1921 (*Cuadernos* 1975) |
| Casa Barraquer | 1913: Salvador 1994, GEC Raspall entry; 1912-1913: IPAC | 1912: GEC la Garriga entry |
| Number of Raspall buildings | more than 24 modernista buildings plus 5 noucentista towers (Molina) | more than 200 buildings, more than 100 signposted (Ajuntament 2022). The counts measure different things. |
| Teatre de la Natura chronology | two big performances, 1911 and 1914; special train in 1911; ended in 1914 (Viñas; *Cuadernos* 1975) | festival "referenced in 1905"; special train and Iglésias dinner dated 3 Sept 1913 (Molina citing Blancafort 1975/1976). The 1913 date may be a slip for 1911, but no source says so, so both are kept. |
| Can Martí / Termes Victoria | Josep Martí Gay's installations became Termes Victoria and reopened in 1941 as Termes La Garriga (Molina) | the old Can Martí passed after the war to Josefina Beso and was renamed Termes Victòria (Maurí 1954) |
| Can Palau bridge and Eiffel | attributed to Eiffel (Molina citing Blancafort 1975) | first bridge designed by Nicolau Tous and Josep M. Cornet and built by MTM in the early 1870s; present bridge by MTM in 1931; the Eiffel link is "popular" (Cantarell and Planas 2000) |

## Gaps not filled

1. **Exact day the train first stopped at La Garriga station.** Only the date the Granollers-Vic section entered service (8 July 1875) was found. No railway company, ADIF or contemporary press source was opened. La Vanguardia's archive was blocked (403). Tried: Cantarell and Planas 2000, Maurí 1954, IPAC card 32625, Viquipèdia "Estació de la Garriga" (gives only "1875", citing Rodalies).
2. **Exact date of the 1911 *Flors de cingle* performance.** Viñas cites the *Diario de Barcelona* of 4-IX-1911. Viquipèdia says 3 September 1911, but that is Wikipedia only and was not used. No press page was opened. raco.cat (Lauro) is behind Cloudflare and returned 403. Institut del Teatre encyclopedia URL returned only an index page.
3. **Termes la Garriga history after 1941.** The hotel's website has no history section. There is no IPAC card for the Termes building. Only Molina and Maurí (above) were found.
4. **Diputació de Barcelona heritage maps (patrimonicultural.diba.cat).** There is no La Garriga map: the municipality list has no La Garriga, and guessed element slugs returned 404 or other towns. The Generalitat IPAC was used instead.
5. **Raspall's birthplace.** The GEC says Barcelona. Viquipèdia cites the Barcelona municipal birth register (AMCB, 24-05-1877), but that record was not opened. Only the birth date (24 May 1877, Ajuntament 2022) is recorded, not the place.
6. **"272 plane trees" on the Passeig and the 1910 population (2,162).** Both come only from Viquipèdia (survey). No non-Wikipedia source was found, so they are omitted. GEC gives 1900 and 1930 only.
7. **Raspall's total output ("more than 760 projects").** This is in Viquipèdia, citing Cuspinera 1997 (print). Not used.
8. **Lluís Cuspinera's works** (*Guia arquitectònica*, 1978; *M. J. Raspall, arquitecte*, 1997; 2006 monograph) are print only. Per the owner's decision they are left for a later step.
9. **Date of the Consell de la Generalitat meeting at the Balneari Blancafort.** COAC 1977 and Maurí state that it happened but give no date. The fact is recorded without a date.
10. **"Barri Rosa".** Every source read uses "Mansana/Manzana/Illa Raspall". None uses "Barri Rosa", so it stays out.
11. **Torre del Rellotge clock (gift of 4 Sept 1910).** Carner gives this citing Maurí vol. III p. 358, which was not opened. Omitted.
12. **Esteve Fernández's private airstrip (1910s, per Molina).** Left to the war group (Rosanes).
13. **Survey correction.** The survey said the 15 May - 15 October season came from a 1911 guide. Molina attributes it to the 1875 *Guía del Bañista*; g2.json follows Molina. In Molina, 1911 and 1927 are the guides with other dates.
