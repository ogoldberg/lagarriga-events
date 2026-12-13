# Ingest events that are already running

Approved by the owner on 2026-12-12 (first of three ingest coverage fixes).

## Problem

`ingest/collect.mjs` keeps a feed occurrence only when `dateStart` is between today and today + 45 days.
An exhibition or fair that opened before today and is still on (`dateStart < today <= dateEnd`) is
dropped, so it never reaches the calendar. Examples seen on 2026-12-12: Canovelles "Recuerdos de un
Arbol", Sant Antoni de Vilamajor "l'hora blava", the Expo-Ruta de Pessebres. The Tagamanent iCal reader
(`parseIcalFeed` in `ingest/lib.mjs`) has the same `dateStart < from` filter.

The site already shows such events: `api/events.js` keeps an event whose end is after yesterday, and
`public/index.html` lists multi-day events under "On now and this season" with "until <last day>".

## Design

1. **One window rule, in `lib.mjs`.** A new pure function `inCollectWindow(occ, today, to)` returns true when
   `occ.dateStart <= to` and `(occ.dateEnd || occ.dateStart) >= today`. `collect.mjs` uses it in place of
   its inline test, and `parseIcalFeed` uses the same rule for its `from`/`to` (`dateEnd` computed before the
   test). A one-day event in the past stays dropped; an event that started earlier and ends today or later
   is kept.
2. **The calendar event keeps the published start date.** The draft starts on the source's `dateStart`,
   as today (checkDraft already requires it), so the dedupe key (`sourceKey|dateStart`), the skip ledger
   and `isOnCalendar` work unchanged: `readCalendar` indexes a published event by its start day, and
   `parseIcs` keeps an event whose end is not yet past.
3. **checkDraft accepts a past start only for a running feed event.** "event starts in the past" is
   no longer reported when the candidate is not a submission and `cand.date.dateStart < today <=
   cand.date.dateEnd`, and the draft's start date equals `cand.date.dateStart`. In that case, a draft whose
   last day (all-day: `endTime` minus one day; timed: the `endTime` date) is before today is refused with
   "event has already ended". Submissions keep the current rule.
4. **Candidates say they are running.** Each candidate gets `ongoing: true` when `date.dateStart < today`
   (absent otherwise), and `DRAFTER.md` notes that such an event is drafted with its published start
   date, as an all-day event spanning `dateStart` to `dateEnd` per the existing multi-day rule, and that
   the text must not say it "opens" or "starts" on that date as if it were still to come.
5. **Order and cap unchanged.** Candidates stay sorted by start, so running events come first within the
   100-per-run cap; they are on now and may end soon.

## Tests (ingest/lib.test.mjs)

- `inCollectWindow`: started before today and ends today (kept), ends after today (kept), ended yesterday
  (dropped), one day before today with no `dateEnd` (dropped), starts after `to` (dropped), starts on `to` (kept).
- `parseIcalFeed`: an all-day VEVENT from before `from` whose DTEND is after `from` is returned with its real
  `dateStart`; one that ended before `from` is not.
- `checkDraft`: a feed candidate with `dateStart` before today and `dateEnd` after it, drafted all-day from
  `dateStart` to the day after `dateEnd`, passes; the same draft for a submission candidate still gets
  "event starts in the past"; a draft whose last day is before today gets "event has already ended"; a
  running candidate drafted with today as start date still gets the "start date must be" problem.
