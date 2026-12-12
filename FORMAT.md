# Event format for the La Garriga Events calendar (Agenda La Garriga site) (v2, trilingual)

Every event added from Dec 2026 on uses this format so the site's EN / CA / ES toggle can show one language cleanly.

## Title (summary)
`English | Català | Español` — always three parts, in that order, separated by " | " (space, pipe, space).
Example: `Christmas Market | Mercat de Nadal | Mercado de Navidad`

## Location
`Venue, street address, postcode Town` — one line, no language variants (e.g. `Plaça de l'Església, 08530 La Garriga`).

## Description (plain text, no HTML)
```
[en]
1–4 sentences in English: what it is, who it's for (ages), price, whether booking is needed.
[ca]
Same content in Catalan.
[es]
Same content in Spanish.
[links]
web: <official event page>
tickets: <booking page, if any>
info: <public email or phone from the official page, if any>
[meta]
source: <official event page URL — used to avoid duplicates>
added: YYYY-MM-DD
```
Rules: the three language blocks say the same facts; never invent a price, age or time; say "not published" in that language if unknown. Link keys are always `web`, `tickets`, `info` so the site can translate the labels. The `[meta]` block is hidden on the site.

For a visitor submission, use `source: submission:<id>`, followed by `form: <formKey>` when the
candidate has a form key (it ties copies of one form sent from several connections together). Include `web: <submitted URL>` when the
visitor supplied a link. The `[links]` block may be empty when there is no link.

## How the site reads it
- Title: picks part 1/2/3 for en/ca/es. Old two-part titles (`English | Català`) show Catalan for ca and English for en and es.
- Description: shows the block for the chosen language plus `[links]` with translated labels; hides `[meta]`. A description with no `[en]` markers (older events) is shown whole.
