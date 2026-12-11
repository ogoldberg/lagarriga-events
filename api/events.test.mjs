import { test } from "node:test";
import assert from "node:assert/strict";
import { parseIcs } from "./events.js";

const TZ = `BEGIN:VTIMEZONE
TZID:Europe/Madrid
BEGIN:DAYLIGHT
TZOFFSETFROM:+0100
TZOFFSETTO:+0200
TZNAME:CEST
DTSTART:19700329T020000
RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU
END:DAYLIGHT
BEGIN:STANDARD
TZOFFSETFROM:+0200
TZOFFSETTO:+0100
TZNAME:CET
DTSTART:19701025T030000
RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU
END:STANDARD
END:VTIMEZONE`;

const feed = (events) =>
  ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:test", TZ, ...events, "END:VCALENDAR"].join("\r\n");

const weekly = `BEGIN:VEVENT
UID:yoga@test
DTSTART;TZID=Europe/Madrid:20261006T183000
DTEND;TZID=Europe/Madrid:20261006T193000
RRULE:FREQ=WEEKLY;BYDAY=TU;UNTIL=20270629T215959Z
EXDATE;TZID=Europe/Madrid:20261215T183000
SUMMARY:Yoga | Ioga | Yoga
END:VEVENT
BEGIN:VEVENT
UID:yoga@test
RECURRENCE-ID;TZID=Europe/Madrid:20261222T183000
DTSTART;TZID=Europe/Madrid:20261222T183000
DTEND;TZID=Europe/Madrid:20261222T193000
STATUS:CANCELLED
SUMMARY:Yoga | Ioga | Yoga
END:VEVENT`;

const single = `BEGIN:VEVENT
UID:concert@test
DTSTART;TZID=Europe/Madrid:20261219T200000
DTEND;TZID=Europe/Madrid:20261219T220000
SUMMARY:Concert | Concert | Concierto
END:VEVENT`;

const allDayWeekly = `BEGIN:VEVENT
UID:market@test
DTSTART;VALUE=DATE:20261205
DTEND;VALUE=DATE:20261206
RRULE:FREQ=WEEKLY;BYDAY=SA
EXDATE;VALUE=DATE:20261226
SUMMARY:Market | Mercat | Mercado
END:VEVENT`;

const now = new Date("2026-12-11T08:00:00Z");

test("each repeat carries its whole series: rule, first start, end and skipped dates", () => {
  const out = parseIcs(feed([weekly]), now).filter((e) => e.seriesId === "yoga@test");
  assert.ok(out.length > 2);
  for (const e of out) {
    assert.deepEqual(e.series, {
      rrule: "FREQ=WEEKLY;BYDAY=TU;UNTIL=20270629T215959Z",
      // 18:30 Madrid in October (summer time) is 16:30 UTC
      start: "2026-10-06T16:30:00.000Z",
      end: "2026-10-06T17:30:00.000Z",
      // EXDATE and the cancelled 22 December date; both 17:30 UTC in winter
      exdates: ["2026-12-15T17:30:00.000Z", "2026-12-22T17:30:00.000Z"],
    });
  }
  // the cancelled and skipped dates are not listed as events
  assert.ok(!out.some((e) => e.start.startsWith("2026-12-15") || e.start.startsWith("2026-12-22")));
});

test("all-day series use plain dates", () => {
  const [e] = parseIcs(feed([allDayWeekly]), now);
  assert.deepEqual(e.series, { rrule: "FREQ=WEEKLY;BYDAY=SA", start: "2026-12-05", end: "2026-12-06", exdates: ["2026-12-26"] });
});

test("a one-off event has no series", () => {
  const [e] = parseIcs(feed([single]), now);
  assert.equal(e.series, null);
  assert.equal(e.seriesId, null);
});
