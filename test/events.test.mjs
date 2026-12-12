import { test } from "node:test";
import assert from "node:assert/strict";
import { parseIcs } from "../api/events.js";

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
      tzid: "Europe/Madrid",
      rdates: [],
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
  assert.deepEqual(e.series, { rrule: "FREQ=WEEKLY;BYDAY=SA", tzid: null, start: "2026-12-05", end: "2026-12-06", rdates: [], exdates: ["2026-12-26"] });
});

test("a one-off event has no series", () => {
  const [e] = parseIcs(feed([single]), now);
  assert.equal(e.series, null);
  assert.equal(e.seriesId, null);
});

test("a series written in UTC keeps UTC as its zone", () => {
  const ev = `BEGIN:VEVENT
UID:utc@test
DTSTART:20261212T100000Z
DTEND:20261212T110000Z
RRULE:FREQ=WEEKLY;COUNT=4
SUMMARY:UTC | UTC | UTC
END:VEVENT`;
  const [e] = parseIcs(feed([ev]), now);
  assert.equal(e.series.tzid, "UTC");
  assert.equal(e.series.start, "2026-12-12T10:00:00.000Z");
});

test("explicit extra dates (RDATE) are part of the series, with or without a rule", () => {
  const only = `BEGIN:VEVENT
UID:talks@test
DTSTART;TZID=Europe/Madrid:20261214T190000
DTEND;TZID=Europe/Madrid:20261214T200000
RDATE;TZID=Europe/Madrid:20261228T190000
SUMMARY:Talks | Xerrades | Charlas
END:VEVENT`;
  const out = parseIcs(feed([only]), now);
  assert.deepEqual(out.map((e) => e.start), ["2026-12-14T18:00:00.000Z", "2026-12-28T18:00:00.000Z"]);
  const dup = only.replace("RDATE;TZID=Europe/Madrid:20261228T190000", "RDATE;TZID=Europe/Madrid:20261214T190000,20261228T190000");
  assert.equal(parseIcs(feed([dup]), now).length, 2);
  for (const e of out) assert.deepEqual(e.series, { rrule: null, tzid: "Europe/Madrid", start: "2026-12-14T18:00:00.000Z", end: "2026-12-14T19:00:00.000Z", rdates: ["2026-12-28T18:00:00.000Z"], exdates: [] });
  const both = weekly.replace("EXDATE;", "RDATE;TZID=Europe/Madrid:20261217T183000\nEXDATE;");
  const [y] = parseIcs(feed([both]), now).filter((e) => e.seriesId === "yoga@test");
  assert.deepEqual(y.series.rdates, ["2026-12-17T17:30:00.000Z"]);
});

test("a series in a zone the feed does not define gets no series (adds one date)", () => {
  const ev = `BEGIN:VEVENT
UID:odd@test
DTSTART;TZID=Romance Standard Time:20261214T190000
DTEND;TZID=Romance Standard Time:20261214T200000
RRULE:FREQ=WEEKLY;COUNT=3
SUMMARY:Odd | Odd | Odd
END:VEVENT`;
  const out = parseIcs(feed([ev]), now);
  assert.ok(out.length > 0);
  for (const e of out) assert.equal(e.series, null);
});

test("a series keeps only UTC or Europe/Madrid as its zone, even when the feed defines another", () => {
  const custom = `BEGIN:VTIMEZONE
TZID:Custom/Zone
BEGIN:STANDARD
TZOFFSETFROM:+0100
TZOFFSETTO:+0100
TZNAME:CZ
DTSTART:19700101T000000
END:STANDARD
END:VTIMEZONE`;
  const series = (uid, tzid) => `BEGIN:VEVENT
UID:${uid}
DTSTART;TZID=${tzid}:20261214T190000
DTEND;TZID=${tzid}:20261214T200000
RRULE:FREQ=WEEKLY;COUNT=3
SUMMARY:Talks | Xerrades | Charlas
END:VEVENT`;
  const text = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:test", TZ, custom,
    series("custom@test", "Custom/Zone"), series("madrid@test", "Europe/Madrid"), "END:VCALENDAR"].join("\r\n");
  const out = parseIcs(text, now);
  const customOut = out.filter((e) => e.seriesId === "custom@test");
  assert.equal(customOut.length, 3);
  for (const e of customOut) assert.equal(e.series, null);
  const madrid = out.filter((e) => e.seriesId === "madrid@test");
  assert.equal(madrid.length, 3);
  for (const e of madrid) assert.equal(e.series.tzid, "Europe/Madrid");
});
