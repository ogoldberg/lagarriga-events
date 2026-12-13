# Ingest the Generalitat culture agenda

Approved by the owner on 2026-12-12 (second of three ingest coverage fixes). Builds on the
"already running" fix (PR #23, `inCollectWindow`).

## Problem

Venue-run events that the town halls do not list never reach the calendar: Galeria Artemisia
exhibitions (Les Franqueses), Caçamelodies in la Garriga, most of Granollers' Teatre Auditori, the
Teatre Auditori Cardedeu programme. The Generalitat's Agenda Cultural has them, and publishes them as
the open dataset `rhpv-yr4f` on analisi.transparenciacatalunya.cat (Socrata, no key needed).

Seen on 2026-12-12 (`comarca = 'agenda:ubicacions/barcelona/valles-oriental'`, `data_fi >= today`): 70 rows,
35 in Granollers, 2 in la Garriga. Relevant fields: `codi` (activity id), `denominaci` (title),
`subt_tol`, `descripcio`, `data_inici` / `data_fi` (`YYYY-MM-DDT00:00:00.000`, dates only), `horari`
(free text, e.g. `20 h Durada aproximada: 90 minuts.` or `Divendres 25 de desembre: 19 h Dissabte 26 de
desembre: 19 h Diumenge 27 de desembre: 18 h Dissabte 9 de gener: 19 h`), `espai` (venue), `adre_a`,
`municipi` (`agenda:ubicacions/barcelona/valles-oriental/<slug>`), `entrades`, `gratuita`,
`permanent` (`Sí`/`No`), `modalitat` (`Presencial`, ...). One `codi` can appear in several rows, one per
venue (Festival Panoràmic: 4 rows, 4 venues).

Each activity has a public, server-rendered page at
`https://agenda.cultura.gencat.cat/ca/activitat.html/<codi>` (no slug needed; verified HTTP 200 with the
right title). Its text includes the description, `Inici`/`Fi` and the full `Horari`.

## Design

1. **Source entry.** `sources.json` gets one entry:
   `{ "town": "Generalitat agenda", "type": "gencat", "url": "https://analisi.transparenciacatalunya.cat/resource/rhpv-yr4f.json",
   "comarca": "agenda:ubicacions/barcelona/valles-oriental", "towns": { "<slug>": "<town>" } }` with exactly
   these towns (all already in `TOWNS` in public/index.html): la-garriga La Garriga, granollers Granollers,
   cardedeu Cardedeu, les-franqueses-del-valles Les Franqueses del Vallès, l-ametlla-del-valles L'Ametlla del
   Vallès, figaro-montmany Figaró-Montmany, canovelles Canovelles, llica-d-amunt Lliçà d'Amunt,
   sant-feliu-de-codines Sant Feliu de Codines, sant-antoni-de-vilamajor Sant Antoni de Vilamajor,
   santa-eulalia-de-roncana Santa Eulàlia de Ronçana, montseny Montseny. Rows for other municipalities are
   dropped. Update the `_comment` to describe the new type (its `town` is a label; each item's town comes
   from `towns`).

2. **Reading (`readGencat(get, src, { from, to })` in lib.mjs).** Query the SODA endpoint with
   `$where=comarca='<comarca>' AND data_fi >= '<from>T00:00:00' AND data_inici <= '<to>T23:59:59'`,
   `$order=codi`, `$limit=1000`, `$offset` paging until a page has fewer than 1000 rows (at most 5 pages; a later
   page failing sets `pageError` as `readRssPages` does). Non-JSON or a non-array answer throws (no fallback).
   Then, per `codi`:
   - drop it when its rows name more than one distinct `espai` (an umbrella programme; deferred to fix 3),
     when `permanent` is `Sí`, when `modalitat` does not contain `Presencial`, or when the slug is not in `towns`;
     count each drop reason in a `dropped` object returned on the array (like `pageError`), and collect.mjs
     copies it into the source's report row.
   - otherwise return one item: `title` = `denominaci`; `url` = `https://agenda.cultura.gencat.cat/ca/activitat.html/<codi>`;
     `town` = the mapped town; `location` = `espai`, `adre_a` and the town joined with ", " (empty parts left out);
     `feedText` = `subt_tol`, `descripcio`, `Horari: <horari>`, `Entrades: <entrades>` and `Gratuïta: <gratuita>`,
     non-empty ones joined with newlines; `dates` = `gencatDates(row)` (item 3).

3. **Sessions (`gencatDates({ data_inici, data_fi, horari })`, pure, in lib.mjs).** Returns an array of
   `{dateStart, timeStart, dateEnd, timeEnd}` (`timeEnd` always null, `dateEnd` = `dateStart` for a session).
   Let S and E be the start and end dates.
   - Times: `H h`, `H.MM h`, `H:MM h`, and lists `H i H h`, `H, H i H h` (each number gets the `h`; minutes
     allowed on each). Hours 0-23, minutes 00-59, written `HH:MM`.
   - Day groups: an optional Catalan weekday (`dilluns` ... `diumenge`, any case), then one or more day numbers
     (1-31) separated by `,` or ` i `, then an optional `de <month>` / `d'<month>` (Catalan month names, `’` or
     `'`), then an optional `:` and a time list. A day without a month resolves to the single date in [S, E]
     with that day of month; if there is none or more than one, the parse fails. A weekday given before a single
     day number must match that date's weekday, or the parse fails.
   - After at least one day group, text that does not start a new group (such as `Durada: 120 minuts`)
     ends the list and is ignored as a note; a day group's numbers are never followed directly by ` h`.
   - The session parse is accepted only when it yields at least two sessions, every date is within [S, E],
     and both S and E are among the dates. Each date gets one session per time in its group (no time: one
     session with `timeStart` null). Sorted by date and time.
   - Otherwise, when S = E: one session on S per time in the time list at the very start of `horari`
     (`11 i 17 h` gives two sessions); with no leading time list, one session with `timeStart` null.
   - Otherwise (S < E and no accepted parse, e.g. an exhibition with opening hours): one occurrence
     `{dateStart: S, timeStart: null, dateEnd: E, timeEnd: null}`.
   Each session is its own candidate, as with an RSS item listing several dates (`otherDates` lists the rest).

4. **collect.mjs.** `readSource` handles `type: "gencat"` with `readGencat(getText, src, { from: today, to })`.
   A candidate's `town` is `it.town || src.town`. Candidates from this source carry `origin: "gencat"`
   (town-hall ones have no `origin`). Everything else (window via `inCollectWindow`, `ongoing`, `seen`,
   `isOnCalendar`, skip ledger, per-URL cap, page fetch with `addPageEvidence`) is unchanged.

5. **Dedupe key.** `sourceKey` returns `agenda.cultura.gencat.cat#<codi>` for any
   `https://agenda.cultura.gencat.cat/<lang>/activitat.html/<codi>[/<slug>]` URL, so slugged and slug-less
   links are the same event. Other URLs are unchanged.

6. **DRAFTER.md.** In the candidate field list: `origin: "gencat"` means the candidate comes from the
   Generalitat's Agenda Cultural; its `url` is that agenda's page and `town` the municipality of the venue.
   Treat it like a town-hall candidate for sources (feed and page only). When the same event is also a
   town-hall candidate in this run, prefer the town-hall candidate (hold the Generalitat one with
   `duplicateOf`); when it is already on the calendar from any source, skip it permanently as now. The `[links]`
   block uses the agenda page as the source link and may add the ticket link from the page.

## Tests (ingest/lib.test.mjs)

- `gencatDates`: `20 h Durada aproximada: 90 minuts.` on one day gives one session at 20:00; `17.30 h` gives
  17:30; the Pastorets text above (S 2026-12-25, E 2027-01-09) gives four sessions with the right dates and
  times across the year end; `Dissabte 19: 17 h Diumenge 20: 11 i 17 h` (S 2026-12-19, E 2026-12-20) gives
  three sessions; `13, 19, 20, 25, 26 i 27 de desembre 1, 3, 6 i 10 de gener` (S 2026-12-13, E 2027-01-10)
  gives ten sessions with `timeStart` null; a weekday that does not match the date falls back to one span;
  opening-hours text (`De dimarts a divendres: de 10 a 14 h`, S < E) gives one span; a session list missing E
  gives one span.
- `readGencat` with a fake `get`: builds the SODA query (comarca, window, order, limit), pages until a short
  page, maps a row to the item described above, drops multi-venue `codi`s, `permanent: Sí`, non-presencial
  rows and unmapped towns with the counts in `dropped`, and throws on a non-array answer.
- `sourceKey`: slugged and slug-less agenda URLs give the same key; a DIBA URL is unchanged.
