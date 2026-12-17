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
  assert.equal(e.repeats, null);
});

test("a daily run says it repeats daily, an extra-dates series names no frequency", () => {
  const daily = parseIcs(feed([single.replace("SUMMARY:", "RRULE:FREQ=DAILY;COUNT=3\nSUMMARY:")]), now, {daysAhead: 30});
  assert.ok(daily.length > 1 && daily.every(e => e.repeats === "DAILY"));
  const extra = parseIcs(feed([single.replace("SUMMARY:", "RDATE;TZID=Europe/Madrid:20261220T200000\nSUMMARY:")]), new Date("2026-12-18T12:00Z"));
  assert.ok(extra.length && extra.every(e => e.seriesId && e.repeats === null));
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

// Round 19: each parse judges zones by the feed it reads, never by what an earlier parse left in the
// process (a warm serverless instance parses many feeds).
const madridSeries = `BEGIN:VEVENT
UID:warm@test
DTSTART;TZID=Europe/Madrid:20261214T190000
DTEND;TZID=Europe/Madrid:20261214T200000
RRULE:FREQ=WEEKLY;COUNT=3
SUMMARY:Choir | Coral | Coral
END:VEVENT`;
const bare = (events) => ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:test", ...events, "END:VCALENDAR"].join("\r\n");

test("a warm process: a feed that references Europe/Madrid without defining it gets no series, after a feed that defined it", async () => {
  const ICAL = (await import("ical.js")).default;
  const first = parseIcs(feed([weekly]), now);
  assert.ok(first.some((e) => e.series?.tzid === "Europe/Madrid"));
  assert.equal(ICAL.TimezoneService.has("Europe/Madrid"), false, "a parse leaves no zone in the process registry");
  const second = parseIcs(bare([madridSeries]), now);
  assert.equal(second.length, 3);
  for (const e of second) assert.equal(e.series, null);
  // The feed that defines it still exports its series.
  const third = parseIcs(feed([madridSeries]), now);
  for (const e of third) assert.equal(e.series?.tzid, "Europe/Madrid");
});

test("each feed's own Europe/Madrid definition converts its times, not one an earlier feed registered", () => {
  const wrong = `BEGIN:VTIMEZONE
TZID:Europe/Madrid
BEGIN:STANDARD
TZOFFSETFROM:+0500
TZOFFSETTO:+0500
TZNAME:XX
DTSTART:19700101T000000
END:STANDARD
END:VTIMEZONE`;
  const single = `BEGIN:VEVENT
UID:one@test
DTSTART;TZID=Europe/Madrid:20261215T183000
DTEND;TZID=Europe/Madrid:20261215T193000
SUMMARY:Talk | Xerrada | Charla
END:VEVENT`;
  const off = parseIcs(["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:test", wrong, single, "END:VCALENDAR"].join("\r\n"), now);
  assert.equal(off[0].start, "2026-12-15T13:30:00.000Z");
  const real = parseIcs(feed([single]), now);
  assert.equal(real[0].start, "2026-12-15T17:30:00.000Z");
});

// Round 20. ical.js fills its registry (with the built-in UTC alias) lazily, on first use; a feed that
// defines its own UTC zone must not take that alias away from the feeds a warm process parses after it.
test("a feed that defines UTC leaves the built-in UTC alias for a later feed, as in a fresh process", async () => {
  const { spawnSync } = await import("node:child_process");
  const events = new URL("../api/events.js", import.meta.url).href;
  const utcZone = ["BEGIN:VTIMEZONE", "TZID:UTC", "BEGIN:STANDARD", "TZOFFSETFROM:+0000", "TZOFFSETTO:+0000",
    "TZNAME:UTC", "DTSTART:19700101T000000", "END:STANDARD", "END:VTIMEZONE"].join("\r\n");
  const oneOff = ["BEGIN:VEVENT", "UID:once@test", "DTSTART;TZID=UTC:20261213T100000", "SUMMARY:Once", "END:VEVENT"].join("\r\n");
  const series = ["BEGIN:VEVENT", "UID:named-utc@test", "DTSTART;TZID=UTC:20261212T100000", "DTEND;TZID=UTC:20261212T110000",
    "RRULE:FREQ=WEEKLY;COUNT=4", "SUMMARY:Named UTC", "END:VEVENT"].join("\r\n");
  const script = `
    import { parseIcs } from ${JSON.stringify(events)};
    const [defining, naming, now] = JSON.parse(process.argv[1]);
    const run = text => parseIcs(text, new Date(now)).map(e => e.series && e.series.tzid);
    if (process.argv[2] !== "fresh") run(defining);
    console.log(JSON.stringify(run(naming)));`;
  const args = JSON.stringify([bare([utcZone, oneOff]), bare([series]), now.toISOString()]);
  const zones = mode => {
    const child = spawnSync(process.execPath, ["--input-type=module", "-e", script, args, mode], { encoding: "utf8" });
    assert.equal(child.status, 0, child.stderr);
    return JSON.parse(child.stdout);
  };
  assert.deepEqual(zones("fresh"), ["UTC", "UTC", "UTC", "UTC"]);
  assert.deepEqual(zones("warm"), ["UTC", "UTC", "UTC", "UTC"], "a feed's own UTC zone must not remove the built-in alias");
});

test("a moved class appears once at its new time and cannot export a misleading series", () => {
  const events = parseIcs(feed([weekly.replace("STATUS:CANCELLED", "LOCATION:New hall")
    .replace("DTSTART;TZID=Europe/Madrid:20261222T183000", "DTSTART;TZID=Europe/Madrid:20261223T173000")
    .replace("DTEND;TZID=Europe/Madrid:20261222T193000", "DTEND;TZID=Europe/Madrid:20261223T183000")]),
    new Date("2026-12-19T12:00Z"), {daysAhead: 13});
  assert.deepEqual(events.map(e => e.start), ["2026-12-23T16:30:00.000Z","2026-12-29T17:30:00.000Z"]);
  assert.ok(events.every(e => e.seriesId && e.series === null));
  assert.ok(events.every(e => e.repeats === "WEEKLY"), "a moved class still says it repeats weekly");
});

test("RDATE-only series respects an excluded first day", () => {
  const events = parseIcs(feed([single.replace("SUMMARY:", "RDATE;TZID=Europe/Madrid:20261220T200000\nEXDATE;TZID=Europe/Madrid:20261219T200000\nSUMMARY:")]),
    new Date("2026-12-18T12:00Z"));
  assert.deepEqual(events.map(e => e.start), ["2026-12-20T19:00:00.000Z"]);
});

test("the series cap keeps the earliest dates even with a later moved class", () => {
  const events = parseIcs(feed([weekly.replace("STATUS:CANCELLED","LOCATION:Hall")]),
    new Date("2026-12-07T12:00Z"), {daysAhead: 30, maxPerSeries: 1});
  assert.deepEqual(events.map(e => e.start), ["2026-12-08T17:30:00.000Z"]);
});

test("changes from this class onward apply only to the same UID", () => {
  const changes = weekly.replace("RECURRENCE-ID;", "RECURRENCE-ID;RANGE=THISANDFUTURE;")
    .replace("STATUS:CANCELLED","LOCATION:New hall");
  const events = parseIcs(feed([changes, weekly.split("END:VEVENT")[0].replace("yoga@test","other@test") + "END:VEVENT"]),
    new Date("2026-12-28T12:00Z"), {daysAhead: 3});
  assert.deepEqual(events.map(e => [e.seriesId,e.location]).sort(), [["other@test",""],["yoga@test","New hall"]]);
});

test("cancelling this and future dates ends both listings and prevents a misleading series export", async () => {
  const {parseIcalFeed} = await import("../ingest/lib.mjs");
  const input = feed([weekly.replace("RECURRENCE-ID;", "RECURRENCE-ID;RANGE=THISANDFUTURE;")]);
  const events = parseIcs(input,new Date("2026-12-07T12:00Z"),{daysAhead:40});
  assert.deepEqual(events.map(e => e.start), ["2026-12-08T17:30:00.000Z"]);
  assert.equal(events[0].series,null);
  assert.deepEqual(parseIcalFeed(input,{from:"2026-12-07",to:"2027-01-15"}).map(i => i.dates[0].dateStart),["2026-12-08"]);
});

test("future dates moved earlier are filtered by their new date at the end of the window", async () => {
  const {parseIcalFeed} = await import("../ingest/lib.mjs");
  const input = feed([weekly.replace("RECURRENCE-ID;","RECURRENCE-ID;RANGE=THISANDFUTURE;")
    .replace("STATUS:CANCELLED","LOCATION:Hall")
    .replace("DTSTART;TZID=Europe/Madrid:20261222","DTSTART;TZID=Europe/Madrid:20261220")
    .replace("DTEND;TZID=Europe/Madrid:20261222","DTEND;TZID=Europe/Madrid:20261220")]);
  const events = parseIcs(input,new Date("2026-12-25T12:00Z"),{daysAhead:3});
  assert.deepEqual(events.map(e => e.start), ["2026-12-27T17:30:00.000Z"]);
  assert.deepEqual(parseIcalFeed(input,{from:"2026-12-25",to:"2026-12-28"}).map(i => i.dates[0].dateStart),["2026-12-27"]);
});

test("an earlier RDATE precedes DTSTART under the listing cap", () => {
  const input = feed([single.replace("SUMMARY:","RDATE;TZID=Europe/Madrid:20261212T200000,20261225T200000\nSUMMARY:")]);
  const events = parseIcs(input,new Date("2026-12-11T12:00Z"),{maxPerSeries:1});
  assert.deepEqual(events.map(e => e.start),["2026-12-12T19:00:00.000Z"]);
});

test("a period RDATE keeps its own duration without offering a lossy whole-series export", () => {
  const input = feed([single.replace("SUMMARY:","RDATE;VALUE=PERIOD:20261221T190000Z/PT30M\nSUMMARY:")]);
  const events = parseIcs(input,new Date("2026-12-18T12:00Z"));
  assert.deepEqual(events.map(e => e.end),["2026-12-19T21:00:00.000Z","2026-12-21T19:30:00.000Z"]);
  assert.ok(events.every(e => !e.series));
});

test("an all-day range moved earlier reaches both listings at the cutoff", async () => {
  const {parseIcalFeed} = await import("../ingest/lib.mjs");
  const input = feed([`BEGIN:VEVENT
UID:market
DTSTART;VALUE=DATE:20261205
DTEND;VALUE=DATE:20261206
RRULE:FREQ=WEEKLY;BYDAY=SA
SUMMARY:Market
END:VEVENT
BEGIN:VEVENT
UID:market
RECURRENCE-ID;RANGE=THISANDFUTURE;VALUE=DATE:20261219
DTSTART;VALUE=DATE:20261217
DTEND;VALUE=DATE:20261218
SUMMARY:Market
END:VEVENT`]);
  const events = parseIcs(input, new Date("2026-12-23T12:00Z"), {daysAhead: 2});
  assert.deepEqual(events.map(e => e.start), ["2026-12-24"]);
  const items = parseIcalFeed(input, {from:"2026-12-23",to:"2026-12-25"});
  assert.deepEqual(items.map(i => i.dates[0].dateStart), ["2026-12-24"]);
});

test("a range override replaces the end of a moved RDATE period", () => {
  const input = feed([`BEGIN:VEVENT
UID:show
DTSTART:20261201T180000Z
DTEND:20261201T190000Z
RRULE:FREQ=WEEKLY;COUNT=4
RDATE;VALUE=PERIOD:20261222T180000Z/PT30M
SUMMARY:Show
END:VEVENT
BEGIN:VEVENT
UID:show
RECURRENCE-ID;RANGE=THISANDFUTURE:20261208T180000Z
DTSTART:20261209T200000Z
DTEND:20261209T220000Z
SUMMARY:Show
END:VEVENT`]);
  const events = parseIcs(input, new Date("2026-12-01T00:00Z"), {daysAhead: 40});
  const last = events.at(-1);
  assert.equal(last.start, "2026-12-23T20:00:00.000Z");
  assert.equal(last.end, "2026-12-23T22:00:00.000Z");
});

test("an old hourly series cancelled permanently stops before the iteration limit", async () => {
  const input = feed([`BEGIN:VEVENT
UID:hour
DTSTART:20100101T100000Z
RRULE:FREQ=HOURLY
SUMMARY:Slot
END:VEVENT
BEGIN:VEVENT
UID:hour
RECURRENCE-ID;RANGE=THISANDFUTURE:20100101T110000Z
STATUS:CANCELLED
END:VEVENT`]);
  assert.deepEqual(parseIcs(input, new Date("2026-12-01T00:00Z")), []);
  const {feedGroups, occurrences, withFeedZones} = await import("../api/events.js");
  withFeedZones(input, comp => {
    const [{master, exceptions}] = feedGroups(comp);
    let steps = 0;
    const slots = [...occurrences(master, exceptions, () => ++steps > 5)];
    assert.equal(slots.length, 1);
    assert.ok(steps <= 4, "must stop when the permanent cancellation is reached");
  });
});

test("years of hourly history do not consume the calendar or venue listing budget", async () => {
  const {parseIcalFeed} = await import("../ingest/lib.mjs");
  const input = feed([single,`BEGIN:VEVENT
UID:hour
DTSTART:19900101T100000Z
RRULE:FREQ=HOURLY
SUMMARY:Slot
END:VEVENT`]);
  const events = parseIcs(input, new Date("2026-12-01T00:00Z"));
  const slots = events.filter(e => e.seriesId === "hour");
  assert.equal(slots.length, 60);
  assert.equal(slots[0].start, "2026-11-30T00:00:00.000Z");
  assert.ok(events.some(e => e.title.startsWith("Concert")));
  const items = parseIcalFeed(input, {from:"2026-12-01", to:"2026-12-01"});
  assert.equal(items.length, 24);
  assert.equal(items[0].dates[0].timeStart, "00:00");
});

test("a recurring event missing DTSTART does not hide unrelated events", async () => {
  const {parseIcalFeed} = await import("../ingest/lib.mjs");
  const input = feed([`BEGIN:VEVENT
UID:missing
RRULE:FREQ=WEEKLY
SUMMARY:Broken
END:VEVENT`,single]);
  assert.equal(parseIcs(input, new Date("2026-12-01T00:00Z")).length, 1);
  assert.equal(parseIcalFeed(input, {from:"2026-12-01", to:"2026-12-31"}).length, 1);
});

test("seeking a fixed interval retains its phase and overlapping duration, never extending COUNT", () => {
  const pattern = `BEGIN:VEVENT
UID:interval
DTSTART:20100101T100500Z
DURATION:PT2H
RRULE:FREQ=MINUTELY;INTERVAL=30
SUMMARY:Slot
END:VEVENT`;
  const now = new Date("2026-12-01T00:00Z");
  const events = parseIcs(feed([pattern]), now, {maxPerSeries:2});
  assert.deepEqual(events.map(e => e.start), ["2026-11-29T22:05:00.000Z","2026-11-29T22:35:00.000Z"]);
  assert.deepEqual(parseIcs(feed([pattern.replace("INTERVAL=30","INTERVAL=30;COUNT=4")]), now), []);
});

test("seeking keeps the remaining count, exclusions and original export rule", () => {
  const pattern = `BEGIN:VEVENT
UID:finite
DTSTART:20261129T000000Z
RRULE:FREQ=HOURLY;COUNT=27
EXDATE:20261130T010000Z
SUMMARY:Slot
END:VEVENT`;
  const now = new Date("2026-12-01T00:00Z");
  const events = parseIcs(feed([pattern]), now);
  assert.deepEqual(events.map(e => e.start), ["2026-11-30T00:00:00.000Z", "2026-11-30T02:00:00.000Z"]);
  assert.match(events[0].series.rrule, /COUNT=27/);
  assert.deepEqual(parseIcs(feed([pattern.replace("COUNT=27", "UNTIL=20261129T180000Z")]), now), []);
});

test("historical traversal is bounded and non-finite window hints behave like an omitted hint", async () => {
  const {feedGroups, occurrences, withFeedZones} = await import("../api/events.js");
  const input = feed([`BEGIN:VEVENT
UID:old
DTSTART:19700101T100000
RRULE:FREQ=MINUTELY
SUMMARY:Slot
END:VEVENT`]);
  const steps = (from, stop) => withFeedZones(input, comp => {
    const [{master, exceptions}] = feedGroups(comp);
    let count = 0;
    for (const _ of occurrences(master, exceptions, () => ++count > stop, from)) { /* count iterations */ }
    return count;
  });
  const count = steps(Date.parse("2026-12-01T00:00Z"), 250000);
  assert.ok(count > 0 && count <= 250000);
  assert.equal(steps(NaN, 3), steps(undefined, 3));
  // The explicit DTSTART is visited separately from the 100,000 generated slots.
  assert.equal(steps(Infinity, 100005), 100001);
});

test("a negative source duration does not shift the first venue date past the window", async () => {
  const {parseIcalFeed} = await import("../ingest/lib.mjs");
  const input = feed([`BEGIN:VEVENT
UID:backwards
DTSTART:20261101T100000Z
DTEND:20261029T100000Z
RRULE:FREQ=HOURLY
SUMMARY:Slot
END:VEVENT`]);
  const items = parseIcalFeed(input, {from:"2026-12-01", to:"2026-12-01"});
  assert.equal(items.length, 24);
});

function rangeFeed(start, rule, original, changed) {
  return feed([`BEGIN:VEVENT
UID:range
DTSTART:${start}
RRULE:${rule}
SUMMARY:Original
END:VEVENT
BEGIN:VEVENT
UID:range
RECURRENCE-ID;RANGE=THISANDFUTURE:${original}
DTSTART${changed}
SUMMARY:Moved
END:VEVENT`]);
}

test("a future range moving before an earlier class sorts before either listing cap", async () => {
  const {parseIcalFeed} = await import("../ingest/lib.mjs");
  const input = rangeFeed("20261201T120000Z", "FREQ=WEEKLY;COUNT=4", "20261215T120000Z", ":20261130T120000Z");
  const events = parseIcs(input, new Date("2026-12-07T00:00Z"), {maxPerSeries:1});
  assert.deepEqual(events.map(e => e.start), ["2026-12-07T12:00:00.000Z"]);
  const items = parseIcalFeed(input, {from:"2026-12-06", to:"2026-12-31"});
  assert.deepEqual(items.map(i => i.dates[0].dateStart), ["2026-12-07","2026-12-08"]);
});

test("a switch from UTC to Madrid brings the next slot inside the cutoff", () => {
  const input = rangeFeed("20261201T180000Z", "FREQ=WEEKLY;COUNT=3", "20261208T180000Z", ";TZID=Europe/Madrid:20261208T180000");
  const events = parseIcs(input, new Date("2026-12-15T17:30Z"), {daysAhead:0});
  assert.deepEqual(events.map(e => e.start), ["2026-12-15T17:00:00.000Z"]);
});

test("a range override on an old minutely series remains active after seeking", async () => {
  const {parseIcalFeed} = await import("../ingest/lib.mjs");
  const input = rangeFeed("20260701T120000Z", "FREQ=MINUTELY", "20261129T120000Z", ":20261129T120000Z");
  const events = parseIcs(input, new Date("2026-12-01T00:00Z"), {maxPerSeries:1});
  assert.deepEqual(events.map(e => [e.title,e.start]), [["Moved","2026-11-30T00:00:00.000Z"]]);
  const venue = parseIcalFeed(input, {from:"2026-12-01", to:"2026-12-01"});
  assert.equal(venue.length, 1440);
  assert.ok(venue.every(item => item.title === "Moved"));
});

test("an all-day exclusion suppresses a timed additional date on that local day", () => {
  const input = feed([single.replace("SUMMARY:", "RDATE;TZID=Europe/Madrid:20261220T003000,20261221T003000\nEXDATE;VALUE=DATE:20261220\nSUMMARY:")]);
  const events = parseIcs(input, new Date("2026-12-18T00:00Z"));
  assert.deepEqual(events.map(e => e.start), ["2026-12-19T19:00:00.000Z","2026-12-20T23:30:00.000Z"]);
  assert.ok(events.every(e => e.series === null), "a timed export cannot encode the excluded day");
});

test("apply Madrid range changes to UTC periods sharing a rule slot", async () => {
  const {parseIcalFeed} = await import("../ingest/lib.mjs");
  const input = feed([`BEGIN:VEVENT
UID:show
DTSTART;TZID=Europe/Madrid:20261201T190000
RRULE:FREQ=WEEKLY;COUNT=4
RDATE;VALUE=PERIOD:20261201T180000Z/PT30M,20261222T180000Z/PT30M
SUMMARY:Show
END:VEVENT
BEGIN:VEVENT
UID:show
RECURRENCE-ID;RANGE=THISANDFUTURE;TZID=Europe/Madrid:20261208T190000
DTSTART;TZID=Europe/Madrid:20261209T210000
DTEND;TZID=Europe/Madrid:20261209T230000
SUMMARY:Show
END:VEVENT`]);
  const events = parseIcs(input, new Date("2026-12-01T00:00Z"));
  assert.equal(events.length, 4);
  assert.equal(events[0].end, "2026-12-01T18:30:00.000Z");
  assert.equal(events.at(-1).start, "2026-12-23T20:00:00.000Z");
  assert.equal(events.at(-1).end, "2026-12-23T22:00:00.000Z");
  const items = parseIcalFeed(input, {from:"2026-12-01", to:"2026-12-31"});
  assert.equal(items.at(-1).dates[0].timeStart, "21:00");
  assert.equal(items.at(-1).dates[0].timeEnd, "23:00");
});

test("many consecutive exclusions leave the next slot and other venue events intact", async () => {
  const {parseIcalFeed} = await import("../ingest/lib.mjs");
  const skips = Array.from({length:503}, (_,i) => new Date(Date.UTC(2026,11,20,10,i)).toISOString().replace(/[-:]|\.\d{3}/g,""));
  const input = feed([`BEGIN:VEVENT
UID:dense
DTSTART:20261220T100000Z
RRULE:FREQ=MINUTELY;COUNT=504
EXDATE:${skips.join(",")}
SUMMARY:Remaining
END:VEVENT`,single]);
  const items = parseIcalFeed(input, {from:"2026-12-19", to:"2026-12-21"});
  assert.deepEqual(items.map(i => i.title).sort(), ["Concert | Concert | Concierto","Remaining"]);
  assert.deepEqual(parseIcs(input, new Date("2026-12-19T00:00Z")).map(e => e.start),
    ["2026-12-19T19:00:00.000Z","2026-12-20T18:23:00.000Z"]);
});

test("explicit dates survive a rule reaching its limit and still respect exclusions", (t) => {
  // Decades of a filtered minutely rule: the iterator cannot seek and stops at its step budget
  // long before the window.
  const input = feed([`BEGIN:VEVENT
UID:old
DTSTART:19900101T100000
RRULE:FREQ=MINUTELY;BYHOUR=10
RDATE:20261220T100000,20261221T100000
EXDATE:20261221T100000
SUMMARY:Extra
END:VEVENT`]);
  const warn = t.mock.method(console, "warn", () => {});
  const events = parseIcs(input, new Date("2026-12-20T00:00Z"));
  assert.ok(warn.mock.calls.some(c => /per-series limit/.test(c.arguments[0])), "the rule reached its limit");
  assert.equal(events.length, 1);
  assert.equal(new Date(events[0].start).getDate(), 20);
});

test("a floating date and a UTC date at the same nominal time are two occurrences", async () => {
  const {execFileSync} = await import("node:child_process");
  const input = feed([`BEGIN:VEVENT
UID:both
DTSTART:20261220T100000Z
RRULE:FREQ=DAILY;COUNT=1
RDATE:20261220T100000
SUMMARY:Twice
END:VEVENT`]);
  const program = `
    import {parseIcs} from "${new URL("../api/events.js", import.meta.url).href}";
    import {parseIcalFeed} from "${new URL("../ingest/lib.mjs", import.meta.url).href}";
    const listing = parseIcs(${JSON.stringify(input)}, new Date("2026-12-20T00:00Z")).map(e => e.start);
    const venue = parseIcalFeed(${JSON.stringify(input)}, {from:"2026-12-20", to:"2026-12-20"})
      .flatMap(i => i.dates.map(d => d.timeStart)).sort();
    console.log(JSON.stringify({listing, venue}));
  `;
  for (const zone of ["Europe/Madrid", "UTC"]) {
    const out = JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", program], {
      env: {...process.env, TZ: zone}, encoding:"utf8",
    }));
    const floating = zone === "UTC" ? "2026-12-20T10:00:00.000Z" : "2026-12-20T09:00:00.000Z";
    assert.deepEqual(out.listing, [floating, "2026-12-20T10:00:00.000Z"], zone);
    assert.deepEqual(out.venue, ["10:00", "11:00"], zone);
  }
});

test("a timed series with a floating extra date is exported one date at a time", () => {
  const input = feed([`BEGIN:VEVENT
UID:mixed-export
DTSTART:20261220T100000Z
RRULE:FREQ=DAILY;COUNT=2
RDATE:20261220T103000
SUMMARY:Mixed
END:VEVENT`]);
  const events = parseIcs(input, new Date("2026-12-20T00:00Z"));
  assert.equal(events.length, 3);
  for (const e of events) assert.equal(e.series, null, e.start);
  const skipped = feed([`BEGIN:VEVENT
UID:mixed-skip
DTSTART:20261220T100000Z
RRULE:FREQ=DAILY;COUNT=3
SUMMARY:Skip
END:VEVENT
BEGIN:VEVENT
UID:mixed-skip
RECURRENCE-ID:20261221T100000
DTSTART:20261221T100000
STATUS:CANCELLED
SUMMARY:Skip
END:VEVENT`]);
  const rows = parseIcs(skipped, new Date("2026-12-20T00:00Z"));
  // RECURRENCE-ID matches by nominal time, as in ical.js, so the floating cancellation
  // removes the 21 December slot; the export still cannot say so for the whole series.
  assert.equal(rows.length, 2);
  for (const e of rows) assert.equal(e.series, null, e.start);
});

test("UTC periods retain both instants in Madrid’s repeated autumn hour", () => {
  const input = feed([`BEGIN:VEVENT
UID:repeat
DTSTART;TZID=Europe/Madrid:20261017T190000
RDATE;VALUE=PERIOD:20261025T003000Z/PT15M,20261025T013000Z/PT25M
SUMMARY:Show
END:VEVENT`]);
  const events = parseIcs(input, new Date("2026-10-25T00:00Z"));
  assert.deepEqual(events.map(e => [e.start,e.end]), [
    ["2026-10-25T00:30:00.000Z","2026-10-25T00:45:00.000Z"],
    ["2026-10-25T01:30:00.000Z","2026-10-25T01:55:00.000Z"],
  ]);
});

test("an hourly rule with a matching minute filter can seek through decades of history", async () => {
  const {parseIcalFeed} = await import("../ingest/lib.mjs");
  const input = feed([`BEGIN:VEVENT
UID:filtered
DTSTART:19900101T100000Z
RRULE:FREQ=HOURLY;BYMINUTE=0
SUMMARY:Slot
END:VEVENT`]);
  const events = parseIcs(input, new Date("2026-12-01T00:00Z"), {maxPerSeries:1});
  assert.deepEqual(events.map(e => e.start), ["2026-11-30T00:00:00.000Z"]);
  assert.equal(parseIcalFeed(input, {from:"2026-12-01", to:"2026-12-01"}).length, 24);
});

test("a location-only change preserves both UTC instants across the autumn clock change", async () => {
  const input = feed([`BEGIN:VEVENT
UID:repeat
DTSTART;TZID=Europe/Madrid:20261017T190000
DTEND;TZID=Europe/Madrid:20261017T191500
RDATE;VALUE=PERIOD:20261025T003000Z/PT15M,20261025T013000Z/PT25M
SUMMARY:Show
END:VEVENT
BEGIN:VEVENT
UID:repeat
RECURRENCE-ID;RANGE=THISANDFUTURE;TZID=Europe/Madrid:20261017T190000
DTSTART;TZID=Europe/Madrid:20261017T190000
DTEND;TZID=Europe/Madrid:20261017T191500
LOCATION:New hall
SUMMARY:Show
END:VEVENT`]);
  const events = parseIcs(input, new Date("2026-10-25T00:00Z"));
  assert.deepEqual(events.map(e => [e.location,e.start,e.end]), [
    ["New hall","2026-10-25T00:30:00.000Z","2026-10-25T00:45:00.000Z"],
    ["New hall","2026-10-25T01:30:00.000Z","2026-10-25T01:55:00.000Z"],
  ]);
  const shifted = input.replace("20261017T190000\nDTEND;TZID=Europe/Madrid:20261017T191500\nLOCATION",
    "20261017T191500\nDTEND;TZID=Europe/Madrid:20261017T193000\nLOCATION");
  const changed = parseIcs(shifted, new Date("2026-10-25T00:00Z"));
  assert.deepEqual(changed.map(e => e.start), ["2026-10-25T00:45:00.000Z","2026-10-25T01:45:00.000Z"]);
  const {parseIcalFeed} = await import("../ingest/lib.mjs");
  const items = parseIcalFeed(shifted, {from:"2026-10-25", to:"2026-10-25"});
  assert.deepEqual(items.map(i => i.dates[0].timeStart), ["02:45","02:45"]);
  const outside = shifted.replace("20261017T191500\nDTEND;TZID=Europe/Madrid:20261017T193000\nLOCATION",
    "20261017T194500\nDTEND;TZID=Europe/Madrid:20261017T200000\nLOCATION");
  const together = parseIcs(outside, new Date("2026-10-25T00:00Z"));
  assert.deepEqual(together.map(e => e.start), ["2026-10-25T02:15:00.000Z","2026-10-25T02:15:00.000Z"]);
  assert.equal(new Set(together.map(e => e.id)).size, 2);
  const later = parseIcs(outside, new Date("2026-10-26T02:35Z"));
  assert.deepEqual(later.map(e => e.id), [together[1].id]);
  assert.deepEqual(parseIcs(outside, new Date("2026-10-25T00:00Z")).map(e => e.id), together.map(e => e.id));
});

test("UTC extras on the following Madrid day do not end a floating venue series early", async () => {
  const {parseIcalFeed} = await import("../ingest/lib.mjs");
  const input = feed([`BEGIN:VEVENT
UID:mixed
DTSTART:20261219T234500
RRULE:FREQ=DAILY;COUNT=3
RDATE:20261220T233000Z
SUMMARY:Slot
END:VEVENT`]);
  const items = parseIcalFeed(input, {from:"2026-12-20", to:"2026-12-20"});
  assert.deepEqual(items.map(i => i.dates[0].timeStart), ["23:45"]);
});

test("infinite hints cannot skip the fixed UTC interval", async () => {
  const {feedGroups, occurrences, withFeedZones} = await import("../api/events.js");
  const input = feed([`BEGIN:VEVENT
UID:finite
DTSTART:20261201T100000Z
RRULE:FREQ=HOURLY;COUNT=3
SUMMARY:Slot
END:VEVENT`]);
  withFeedZones(input, comp => {
    const [{master, exceptions}] = feedGroups(comp);
    assert.equal([...occurrences(master, exceptions, () => false, Infinity)].length, 3);
  });
});

test("seeking decades of repeated slots counts all minutes within each hour", async () => {
  const {parseIcalFeed} = await import("../ingest/lib.mjs");
  const input = feed([`BEGIN:VEVENT
UID:filtered
DTSTART:20100101T100000Z
RRULE:FREQ=HOURLY;BYMINUTE=0,30
SUMMARY:Slot
END:VEVENT`]);
  const now = new Date("2026-12-01T00:00Z");
  const events = parseIcs(input, now);
  assert.equal(events.length, 60);
  assert.equal(events[0].start, "2026-11-30T00:00:00.000Z");
  assert.equal(parseIcalFeed(input, {from:"2026-12-01", to:"2026-12-01"}).length, 48);
  const finite = input.replace("20100101T100000Z","20261129T000000Z").replace("BYMINUTE=0,30","BYMINUTE=0,30;COUNT=51");
  assert.deepEqual(parseIcs(finite, now).map(e => e.start),
    ["2026-11-30T00:00:00.000Z","2026-11-30T00:30:00.000Z","2026-11-30T01:00:00.000Z"]);
});

test("a UTC period and Madrid rule agree when the new time crosses the spring clock change", async () => {
  const {parseIcalFeed} = await import("../ingest/lib.mjs");
  const input = feed([`BEGIN:VEVENT
UID:clock
DTSTART;TZID=Europe/Madrid:20260315T013000
DTEND;TZID=Europe/Madrid:20260315T020000
RRULE:FREQ=WEEKLY;COUNT=3
RDATE;VALUE=PERIOD:20260329T003000Z/PT30M
SUMMARY:Slot
END:VEVENT
BEGIN:VEVENT
UID:clock
RECURRENCE-ID;RANGE=THISANDFUTURE;TZID=Europe/Madrid:20260322T013000
DTSTART;TZID=Europe/Madrid:20260322T033000
DTEND;TZID=Europe/Madrid:20260322T040000
SUMMARY:Moved
END:VEVENT`]);
  const events = parseIcs(input, new Date("2026-03-29T00:00Z"));
  assert.deepEqual(events.map(e => [e.start,e.end]), [["2026-03-29T01:30:00.000Z","2026-03-29T02:00:00.000Z"]]);
  const venue = parseIcalFeed(input, {from:"2026-03-29", to:"2026-03-29"});
  assert.deepEqual(venue.map(i => i.dates[0].timeStart), ["03:30"]);
  const fixed = input.replace(TZ, `BEGIN:VTIMEZONE
TZID:Europe/Madrid
BEGIN:STANDARD
TZOFFSETFROM:+0100
TZOFFSETTO:+0100
DTSTART:19700101T000000
END:STANDARD
END:VTIMEZONE`);
  assert.deepEqual(parseIcs(fixed, new Date("2026-03-29T00:00Z")).map(e => e.start), ["2026-03-29T02:30:00.000Z"]);
  const firstTransition = input.replace("RRULE:FREQ=WEEKLY;COUNT=3\n","").replace(TZ, `BEGIN:VTIMEZONE
TZID:Europe/Madrid
BEGIN:DAYLIGHT
TZOFFSETFROM:+0100
TZOFFSETTO:+0200
DTSTART:20260329T020000
END:DAYLIGHT
END:VTIMEZONE`);
  for (const text of [firstTransition, firstTransition.replace("RDATE;VALUE=", "RRULE:FREQ=WEEKLY;COUNT=3\nRDATE;VALUE=")]) {
    assert.deepEqual(parseIcs(text, new Date("2026-03-29T00:00Z")).map(e => e.start), ["2026-03-29T01:30:00.000Z"]);
  }
});

test("old Madrid hourly series reach both listing windows", async () => {
  const {parseIcalFeed} = await import("../ingest/lib.mjs");
  const input = feed([`BEGIN:VEVENT
UID:local
DTSTART;TZID=Europe/Madrid:20000101T100000
RRULE:FREQ=HOURLY
SUMMARY:Slot
END:VEVENT`]);
  const events = parseIcs(input, new Date("2026-12-01T00:00Z"));
  assert.equal(events[0]?.start, "2026-11-30T00:00:00.000Z");
  assert.equal(parseIcalFeed(input, {from:"2026-12-01", to:"2026-12-01"}).length, 24);
});

test("venue overrides inherit the original location only if the field is omitted", async () => {
  const {parseIcalFeed, townIn} = await import("../ingest/lib.mjs");
  const input = feed([`BEGIN:VEVENT
UID:tour
DTSTART:20261214T100000Z
RRULE:FREQ=WEEKLY;COUNT=3
SUMMARY:Tour
LOCATION:La Garriga
URL:https://example.org/tour
END:VEVENT
BEGIN:VEVENT
UID:tour
RECURRENCE-ID;RANGE=THISANDFUTURE:20261221T100000Z
DTSTART:20261221T100000Z
LOCATION:
END:VEVENT`]);
  const locations = text => parseIcalFeed(text, {from:"2026-12-14", to:"2026-12-31"}).map(i => i.location);
  assert.deepEqual(locations(input), ["La Garriga","",""]);
  assert.deepEqual(locations(input.replace("LOCATION:\n","")), ["La Garriga","La Garriga","La Garriga"]);
  assert.equal(locations(input).filter(place => townIn(place,["La Garriga"])).length, 1);
});

test("seeking past a shorter colliding hourly slot preserves the surviving share link", () => {
  const input = feed([`BEGIN:VEVENT
UID:seek
DTSTART:20261201T080000Z
DURATION:PT15M
RRULE:FREQ=HOURLY;COUNT=12
SUMMARY:Original
END:VEVENT
BEGIN:VEVENT
UID:seek
RECURRENCE-ID;RANGE=THISANDFUTURE:20261201T140000Z
DTSTART:20261201T100000Z
DURATION:PT2H
SUMMARY:Moved
END:VEVENT`]);
  const slot = now => parseIcs(input, new Date(now)).find(e =>
    e.title === "Moved" && e.start === "2026-12-01T11:00:00.000Z");
  assert.equal(slot("2026-12-02T12:45Z").id, slot("2026-12-01T10:00Z").id);
});

test("an explicit UTC period owns both endpoints when a matching local rule precedes the first transition", () => {
  const input = bare([`BEGIN:VTIMEZONE
TZID:America/New_York
BEGIN:DAYLIGHT
TZOFFSETFROM:-0500
TZOFFSETTO:-0400
DTSTART:20260308T020000
END:DAYLIGHT
END:VTIMEZONE`, `BEGIN:VEVENT
UID:period
DTSTART;TZID=America/New_York:20260307T180000
DURATION:PT30M
RRULE:FREQ=DAILY;COUNT=2
RDATE;VALUE=PERIOD:20260307T230000Z/PT30M
END:VEVENT`]);
  const events = parseIcs(input, new Date("2026-03-07T00:00Z"), {daysAhead:1});
  assert.deepEqual(events.map(e => [e.start,e.end]), [["2026-03-07T23:00:00.000Z","2026-03-07T23:30:00.000Z"]]);
  const excluded = input.replace("20260307T180000","20260307T200000")
    .replace("DAILY;COUNT=2","DAILY;COUNT=1\nEXDATE;VALUE=DATE:20260307")
    .replace("20260307T230000Z","20260308T010000Z");
  assert.deepEqual(parseIcs(excluded, new Date("2026-03-07T12:00Z"), {daysAhead:1}), []);
});

test("seeking does not add the duration of one range to the delay of another", () => {
  const input = feed([`BEGIN:VEVENT
UID:dense
DTSTART:20261101T000000Z
DURATION:PT30H
RRULE:FREQ=SECONDLY
SUMMARY:Slot
END:VEVENT
BEGIN:VEVENT
UID:dense
RECURRENCE-ID;RANGE=THISANDFUTURE:20261102T000000Z
DTSTART:20261103T050000Z
DURATION:PT1S
SUMMARY:Moved
END:VEVENT`]);
  const events = parseIcs(input, new Date("2026-12-02T00:00Z"), {maxPerSeries:1});
  assert.equal(events[0]?.end, "2026-12-01T00:00:00.000Z");
});

test("two colliding future ranges retain their share links while the shorter slot expires", () => {
  const input = feed([`BEGIN:VEVENT
UID:collision
DTSTART:20261201T000000Z
DURATION:PT1H
RRULE:FREQ=HOURLY
SUMMARY:Original
END:VEVENT
BEGIN:VEVENT
UID:collision
RECURRENCE-ID;RANGE=THISANDFUTURE:20261202T000000Z
DTSTART:20261204T000000Z
DURATION:PT1H
SUMMARY:Short
END:VEVENT
BEGIN:VEVENT
UID:collision
RECURRENCE-ID;RANGE=THISANDFUTURE:20261203T000000Z
DTSTART:20261203T000000Z
DURATION:PT3H
SUMMARY:Long
END:VEVENT`]);
  const id = now => parseIcs(input, new Date(now)).find(e =>
    e.title === "Long" && e.start === "2026-12-04T01:00:00.000Z").id;
  assert.equal(id("2026-12-05T00:00Z"), id("2026-12-05T03:00Z"));
});

test("expired delays do not consume the traversal limit before a live range", () => {
  const input = feed([`BEGIN:VEVENT
UID:dense
DTSTART:20261101T000000Z
DURATION:PT1S
RRULE:FREQ=SECONDLY
SUMMARY:Original
END:VEVENT
BEGIN:VEVENT
UID:dense
RECURRENCE-ID;RANGE=THISANDFUTURE:20261102T000000Z
DTSTART:20261104T000000Z
DURATION:PT1S
SUMMARY:Short
END:VEVENT
BEGIN:VEVENT
UID:dense
RECURRENCE-ID;RANGE=THISANDFUTURE:20261106T000000Z
DTSTART:20261106T000000Z
DURATION:PT24H
SUMMARY:Long
END:VEVENT`]);
  const events = parseIcs(input, new Date("2026-12-02T00:00Z"), {maxPerSeries:1});
  assert.equal(events[0]?.end, "2026-12-01T00:00:00.000Z");
});

test("a future delay cannot exhaust the budget for dates already in view", () => {
  const input = rangeFeed("20261101T000000Z","FREQ=SECONDLY","20261210T000000Z",":20261214T000000Z");
  const events = parseIcs(input, new Date("2026-12-02T00:00Z"), {maxPerSeries:1});
  assert.equal(events[0]?.start, "2026-12-01T00:00:00.000Z");
});

test("a local duration crossing the autumn clock change is visible through its inclusive end", () => {
  const input = feed([`BEGIN:VEVENT
UID:dst
DTSTART;TZID=Europe/Madrid:20261023T000000
DURATION:P3D
RRULE:FREQ=MINUTELY
SUMMARY:Original
END:VEVENT
BEGIN:VEVENT
UID:dst
RECURRENCE-ID;RANGE=THISANDFUTURE;TZID=Europe/Madrid:20261025T000000
STATUS:CANCELLED
END:VEVENT`]);
  const utc = input.replace("THISANDFUTURE;TZID=Europe/Madrid:20261025T000000", "THISANDFUTURE:20261024T220000Z");
  for (const text of [input, utc]) {
    const events = parseIcs(text, new Date("2026-10-28T22:30Z"), {maxPerSeries:1});
    assert.deepEqual(events.map(e => [e.start,e.end]), [["2026-10-24T21:30:00.000Z","2026-10-27T22:30:00.000Z"]]);
  }
});

test("a resumed schedule survives a long cancelled interval across the autumn clock change", () => {
  const input = feed([`BEGIN:VEVENT
UID:dst
DTSTART;TZID=Europe/Madrid:20261023T000000
DURATION:P3D
RRULE:FREQ=SECONDLY
SUMMARY:Original
END:VEVENT
BEGIN:VEVENT
UID:dst
RECURRENCE-ID;RANGE=THISANDFUTURE;TZID=Europe/Madrid:20261025T000000
STATUS:CANCELLED
END:VEVENT
BEGIN:VEVENT
UID:dst
RECURRENCE-ID;RANGE=THISANDFUTURE;TZID=Europe/Madrid:20261028T001000
DTSTART;TZID=Europe/Madrid:20261028T001000
SUMMARY:Resumed
END:VEVENT`]);
  const events = parseIcs(input, new Date("2026-10-28T22:59:59Z"), {maxPerSeries:4});
  assert.deepEqual(events.map(e => e.start), [
    "2026-10-24T21:59:59.000Z","2026-10-27T23:10:00.000Z",
    "2026-10-27T23:10:01.000Z","2026-10-27T23:10:02.000Z",
  ]);
});

test("seeking through a cancellation consumes the original finite count only once", () => {
  const input = feed([`BEGIN:VEVENT
UID:finite-gap
DTSTART:20261128T000000Z
DURATION:PT5M
RRULE:FREQ=HOURLY;COUNT=54
SUMMARY:Original
END:VEVENT
BEGIN:VEVENT
UID:finite-gap
RECURRENCE-ID;RANGE=THISANDFUTURE:20261130T010000Z
STATUS:CANCELLED
END:VEVENT
BEGIN:VEVENT
UID:finite-gap
RECURRENCE-ID;RANGE=THISANDFUTURE:20261130T040000Z
DTSTART:20261130T040000Z
DURATION:PT5M
SUMMARY:Resumed
END:VEVENT`]);
  const events = parseIcs(input, new Date("2026-12-01T00:00Z"));
  assert.deepEqual(events.map(e => e.start), [
    "2026-11-30T00:00:00.000Z","2026-11-30T04:00:00.000Z","2026-11-30T05:00:00.000Z",
  ]);
});

test("a second cancellation inside one hour does not replay earlier cancelled minutes", async () => {
  const {parseIcalFeed} = await import("../ingest/lib.mjs");
  const change = (minute, cancelled) => [
    "BEGIN:VEVENT", "UID:hour",
    "RECURRENCE-ID;RANGE=THISANDFUTURE:20261130T00" + minute + "00Z",
    ...(cancelled ? ["STATUS:CANCELLED"] : ["DTSTART:20261130T00" + minute + "00Z", "SUMMARY:Resumed"]),
    "END:VEVENT",
  ];
  const input = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:test",
    "BEGIN:VEVENT", "UID:hour", "DTSTART:20261130T000000Z",
    "RRULE:FREQ=HOURLY;BYMINUTE=0,5,10,20,30,40,50;COUNT=7",
    "SUMMARY:Original", "END:VEVENT",
    ...change("05", true), ...change("20", false),
    ...change("30", true), ...change("40", false),
    "END:VCALENDAR",
  ].join("\r\n");
  const publicTimes = parseIcs(input, new Date("2026-12-01T00:00Z")).map(ev => ev.start.slice(11, 16));
  const venueTimes = parseIcalFeed(input, {from: "2026-11-30", to: "2026-11-30"}).map(item => item.dates[0].timeStart);
  assert.deepEqual(publicTimes, ["00:00", "00:20", "00:40", "00:50"]);
  assert.deepEqual(venueTimes, ["01:00", "01:20", "01:40", "01:50"]);
});

test("resumption in another zone counts elapsed slots in the original zone", async () => {
  const {parseIcalFeed} = await import("../ingest/lib.mjs");
  const zone = (name, offset) => ["BEGIN:VTIMEZONE", "TZID:" + name, "BEGIN:STANDARD",
    "DTSTART:19700101T000000", "TZOFFSETFROM:" + offset, "TZOFFSETTO:" + offset, "END:STANDARD", "END:VTIMEZONE"];
  const event = (...properties) => ["BEGIN:VEVENT", "UID:minute", ...properties, "END:VEVENT"];
  const text = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:test",
    ...zone("Local-West", "-0500"), ...zone("Local-East", "+0100"),
    ...event("DTSTART;TZID=Local-West:20261130T080000", "RRULE:FREQ=MINUTELY;COUNT=8", "SUMMARY:Original"),
    ...event("RECURRENCE-ID;RANGE=THISANDFUTURE;TZID=Local-West:20261130T080200", "STATUS:CANCELLED"),
    ...event("RECURRENCE-ID;RANGE=THISANDFUTURE;TZID=Local-East:20261130T140400",
      "DTSTART;TZID=Local-East:20261130T140400", "SUMMARY:Resumed"),
    "END:VCALENDAR",
  ].join("\r\n");
  const publicTimes = parseIcs(text, new Date("2026-12-01T00:00Z")).map(ev => ev.start.slice(11, 16));
  const venueTimes = parseIcalFeed(text, {from: "2026-11-30", to: "2026-11-30"}).map(item => item.dates[0].timeStart);
  assert.deepEqual(publicTimes, ["13:00", "13:01", "13:04", "13:05", "13:06", "13:07"]);
  assert.deepEqual(venueTimes, ["14:00", "14:01", "14:04", "14:05", "14:06", "14:07"]);
});

test("mixed-zone resumptions keep folded, pre-transition and floating rule slots", async () => {
  const {parseIcalFeed} = await import("../ingest/lib.mjs");
  const event = (...props) => ["BEGIN:VEVENT", "UID:series", ...props, "END:VEVENT"].join("\n");
  const feed = (...parts) => ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:test", ...parts, "END:VCALENDAR"].join("\n");
  const cancel = (id) => event("RECURRENCE-ID;RANGE=THISANDFUTURE" + id, "STATUS:CANCELLED");
  const resume = (id) => event("RECURRENCE-ID;RANGE=THISANDFUTURE" + id, "DTSTART" + id, "SUMMARY:Resumed");
  const zone = (id, ...rules) => ["BEGIN:VTIMEZONE", "TZID:" + id, ...rules, "END:VTIMEZONE"].join("\n");
  const transition = (kind, start, from, to) => [
    "BEGIN:" + kind, "DTSTART:" + start, "TZOFFSETFROM:" + from, "TZOFFSETTO:" + to, "END:" + kind,
  ].join("\n");
  const madrid = zone("Europe/Madrid",
    transition("DAYLIGHT", "20260329T020000", "+0100", "+0200"),
    transition("STANDARD", "20261025T030000", "+0200", "+0100"));
  const newYork = zone("America/New_York", transition("DAYLIGHT", "20260308T020000", "-0500", "-0400"));
  const pacific = zone("Fixed/Pacific", transition("STANDARD", "19700101T000000", "-0800", "-0800"));

  const folded = feed(madrid,
    event("DTSTART;TZID=Europe/Madrid:20261025T010000", "RRULE:FREQ=MINUTELY;INTERVAL=20;COUNT=10",
      "RDATE:20261025T004000Z", "SUMMARY:Original"),
    cancel(";TZID=Europe/Madrid:20261025T014000"), resume(":20261025T004000Z"));
  const sparse = feed(newYork, pacific,
    event("DTSTART;TZID=America/New_York:20260308T003000", "RRULE:FREQ=MINUTELY;INTERVAL=30;COUNT=10",
      "SUMMARY:Original"),
    cancel(";TZID=America/New_York:20260308T010000"), resume(";TZID=Fixed/Pacific:20260307T233000"));
  const floating = feed(
    event("DTSTART:20261130T080000", "RRULE:FREQ=MINUTELY;COUNT=8", "SUMMARY:Original"),
    cancel(":20261130T080200"), resume(":20261130T080400Z"));

  const starts = (text, date) => parseIcs(text, new Date(date)).map(x => x.start);
  const cases = [
    [starts(folded, "2026-10-25T00:00Z"),
      ["2026-10-25T01:00:00.000Z", "2026-10-25T01:20:00.000Z"]],
    [starts(sparse, "2026-03-08T00:00Z"),
      ["2026-03-08T08:00:00.000Z", "2026-03-08T08:30:00.000Z", "2026-03-08T09:00:00.000Z"]],
  ];
  // The override explicitly restarts at 08:04 UTC, 09:04 in Madrid.
  const resumed = parseIcalFeed(floating, { from: "2026-11-30", to: "2026-11-30" });
  assert.deepEqual(resumed.map(x => x.dates[0].timeStart), ["08:00", "08:01", "09:04", "09:05", "09:06", "09:07"]);
  assert.deepEqual(starts(floating, "2026-11-30T00:00Z"), [
    ...[0, 1].map(m => new Date(2026, 10, 30, 8, m).toISOString()),
    "2026-11-30T08:04:00.000Z", "2026-11-30T08:05:00.000Z", "2026-11-30T08:06:00.000Z", "2026-11-30T08:07:00.000Z",
  ].sort());
  for (const [actual, expected] of cases) {
    for (const time of expected) assert.ok(actual.includes(time), time);
  }
});

test("a long mixed-zone cancellation does not consume the traversal limit", async () => {
  const {parseIcalFeed} = await import("../ingest/lib.mjs");
  const event = (...lines) => ["BEGIN:VEVENT", "UID:gap", ...lines, "END:VEVENT"];
  const text = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:test",
    "BEGIN:VTIMEZONE", "TZID:Fixed/East", "BEGIN:STANDARD",
    "DTSTART:19700101T000000", "TZOFFSETFROM:+0100", "TZOFFSETTO:+0100", "END:STANDARD", "END:VTIMEZONE",
    ...event("DTSTART:20261130T000000Z", "RRULE:FREQ=SECONDLY;COUNT=259203", "SUMMARY:Original"),
    ...event("RECURRENCE-ID;RANGE=THISANDFUTURE:20261130T000001Z", "STATUS:CANCELLED"),
    ...event("RECURRENCE-ID;RANGE=THISANDFUTURE;TZID=Fixed/East:20261203T010000",
      "DTSTART;TZID=Fixed/East:20261203T010000", "SUMMARY:Resumed"),
    "END:VCALENDAR",
  ].join("\r\n");
  const listing = parseIcs(text, new Date("2026-12-01T00:00Z")).map(row => row.start);
  const venue = parseIcalFeed(text, {from: "2026-11-30", to: "2026-12-03"});
  assert.deepEqual(listing, [
    "2026-11-30T00:00:00.000Z", "2026-12-03T00:00:00.000Z",
    "2026-12-03T00:00:01.000Z", "2026-12-03T00:00:02.000Z",
  ]);
  assert.equal(venue.length, 4);
});

test("weekly moves across zones apply the same shift to later dates in both readers", async () => {
  const {parseIcalFeed} = await import("../ingest/lib.mjs");
  const zone = (name, offset) => ["BEGIN:VTIMEZONE", "TZID:" + name, "BEGIN:STANDARD",
    "DTSTART:19700101T000000", "TZOFFSETFROM:" + offset, "TZOFFSETTO:" + offset, "END:STANDARD", "END:VTIMEZONE"];
  const event = (...lines) => ["BEGIN:VEVENT", "UID:yoga", ...lines, "SUMMARY:Yoga", "DURATION:PT1H", "END:VEVENT"];
  for (const [series, id, moved] of [
    [";TZID=Europe/Madrid:20261201T190000", ":20261208T180000Z", ":20261208T190000Z"],
    [";TZID=Europe/Madrid:20261201T190000", ";TZID=Europe/Madrid:20261208T190000", ":20261208T190000Z"],
    [";TZID=Local-West:20261201T130000", ";TZID=Europe/Madrid:20261208T190000", ";TZID=Europe/Madrid:20261208T200000"],
    [":20261201T180000Z", ":20261208T180000Z", ";TZID=Europe/Madrid:20261208T200000"],
  ]) {
    const text = [
      "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:test",
      ...zone("Europe/Madrid", "+0100"), ...zone("Local-West", "-0500"),
      ...event("DTSTART" + series, "RRULE:FREQ=WEEKLY;COUNT=3"),
      ...event("RECURRENCE-ID;RANGE=THISANDFUTURE" + id, "DTSTART" + moved),
      "END:VCALENDAR",
    ].join("\r\n");
    const listing = parseIcs(text, new Date("2026-12-01T00:00Z"));
    const dates = parseIcalFeed(text, {from: "2026-12-01", to: "2026-12-21"}).map(row => row.dates[0]);
    assert.deepEqual(listing.map(row => row.start), [
      "2026-12-01T18:00:00.000Z", "2026-12-08T19:00:00.000Z", "2026-12-15T19:00:00.000Z",
    ]);
    assert.deepEqual(dates.map(date => [date.timeStart, date.timeEnd]), [
      ["19:00", "20:00"], ["20:00", "21:00"], ["20:00", "21:00"],
    ]);
  }
});

test("a UTC change on the spring transition uses the Madrid offset at that instant", () => {
  const text = feed([`BEGIN:VEVENT
UID:clock
DTSTART:20260322T013000Z
RRULE:FREQ=WEEKLY;COUNT=3
SUMMARY:Slot
END:VEVENT
BEGIN:VEVENT
UID:clock
RECURRENCE-ID;RANGE=THISANDFUTURE:20260329T013000Z
DTSTART;TZID=Europe/Madrid:20260329T043000
SUMMARY:Moved
END:VEVENT`]);
  const events = parseIcs(text, new Date("2026-03-29T00:00Z"));
  assert.deepEqual(events.map(e => e.start), ["2026-03-29T02:30:00.000Z", "2026-04-05T02:30:00.000Z"]);
});

test("day exclusions use the original zone at the instant of a zoned extra date", () => {
  const text = feed([`BEGIN:VTIMEZONE
TZID:America/Havana
BEGIN:STANDARD
TZOFFSETFROM:-0400
TZOFFSETTO:-0500
DTSTART:19701101T010000
RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU
END:STANDARD
BEGIN:DAYLIGHT
TZOFFSETFROM:-0500
TZOFFSETTO:-0400
DTSTART:19700308T000000
RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU
END:DAYLIGHT
END:VTIMEZONE
BEGIN:VEVENT
UID:hav
DTSTART;TZID=America/Havana:20260306T233000
RDATE;TZID=Europe/Madrid:20260308T053000
EXDATE;VALUE=DATE:20260307
SUMMARY:Havana
END:VEVENT`]);
  const events = parseIcs(text, new Date("2026-03-07T00:00Z"));
  assert.deepEqual(events.map(e => e.start), ["2026-03-07T04:30:00.000Z"]);
});

test("a range identifier before the first supplied transition matches its UTC slot", () => {
  const text = feed([`BEGIN:VEVENT
UID:early
DTSTART:20260302T093000Z
RRULE:FREQ=MINUTELY;INTERVAL=30;COUNT=3
SUMMARY:Class
END:VEVENT
BEGIN:VEVENT
UID:early
RECURRENCE-ID;RANGE=THISANDFUTURE;TZID=Europe/Madrid:20260302T110000
DTSTART:20260302T120000Z
SUMMARY:Moved
END:VEVENT`]).replace(TZ, `BEGIN:VTIMEZONE
TZID:Europe/Madrid
BEGIN:DAYLIGHT
TZOFFSETFROM:+0100
TZOFFSETTO:+0200
DTSTART:20260329T020000
END:DAYLIGHT
END:VTIMEZONE`);
  const events = parseIcs(text, new Date("2026-03-01T00:00Z"));
  assert.deepEqual(events.map(e => e.start), [
    "2026-03-02T09:30:00.000Z", "2026-03-02T12:00:00.000Z", "2026-03-02T12:30:00.000Z",
  ]);
});

test("the incoming zone offset applies to display, cancellation order and resumed slots", async () => {
  const {parseIcalFeed} = await import("../ingest/lib.mjs");
  const event = (...lines) => ["BEGIN:VEVENT", "UID:sparse", ...lines, "END:VEVENT"];
  const calendar = (...parts) => [
    "BEGIN:VCALENDAR", "VERSION:2.0", "BEGIN:VTIMEZONE", "TZID:Europe/Madrid",
    "BEGIN:DAYLIGHT", "TZOFFSETFROM:+0100", "TZOFFSETTO:+0200", "DTSTART:20260329T020000",
    "END:DAYLIGHT", "END:VTIMEZONE", ...parts, "END:VCALENDAR",
  ].join("\r\n");
  const weekly = calendar(...event("DTSTART;TZID=Europe/Madrid:20260302T110000",
    "DTEND;TZID=Europe/Madrid:20260302T120000", "RRULE:FREQ=WEEKLY;COUNT=2", "SUMMARY:Class"));
  const stopped = calendar(
    ...event("DTSTART;TZID=Europe/Madrid:20260329T013000", "RRULE:FREQ=HOURLY;COUNT=4", "SUMMARY:Show"),
    ...event("RECURRENCE-ID;RANGE=THISANDFUTURE;TZID=Europe/Madrid:20260329T031500", "STATUS:CANCELLED"));
  const resumed = calendar(
    ...event("DTSTART:20260302T000000Z", "RRULE:FREQ=MINUTELY;INTERVAL=30;COUNT=25", "SUMMARY:Orig"),
    ...event("RECURRENCE-ID;RANGE=THISANDFUTURE:20260302T003000Z", "STATUS:CANCELLED"),
    ...event("RECURRENCE-ID;RANGE=THISANDFUTURE;TZID=Europe/Madrid:20260302T110000",
      "DTSTART:20260302T100000Z", "SUMMARY:Resumed"));
  const read = text => parseIcs(text, new Date("2026-03-01T00:00Z"));
  const [first] = read(weekly);
  const [venue] = parseIcalFeed(weekly, {from: "2026-03-01", to: "2026-03-10"});
  assert.deepEqual({
    listing: [first.start, first.end],
    venue: [venue.dates[0].timeStart, venue.dates[0].timeEnd],
    stopped: read(stopped).map(e => e.start),
    resumed: read(resumed).map(e => e.start.slice(11, 16)),
  }, {
    listing: ["2026-03-02T10:00:00.000Z", "2026-03-02T11:00:00.000Z"],
    venue: ["11:00", "12:00"],
    stopped: ["2026-03-29T00:30:00.000Z"],
    resumed: ["00:00", "10:00", "10:30", "11:00", "11:30", "12:00"],
  });
});

test("unsorted minute and second lists retain the final finite occurrence", () => {
  for (const [start, rule, expected] of [
    ["20261129T003000Z", "FREQ=HOURLY;BYMINUTE=30,0;COUNT=48", "2026-11-30T00:30:00.000Z"],
    ["20261129T003030Z", "FREQ=MINUTELY;BYSECOND=30,0;COUNT=120", "2026-11-29T01:30:30.000Z"],
  ]) {
    const text = feed([`BEGIN:VEVENT
UID:unsorted
DTSTART:${start}
RRULE:${rule}
SUMMARY:Class
END:VEVENT`]);
    const now = new Date(Date.parse(expected) + 86400000);
    assert.deepEqual(parseIcs(text, now).map(event => event.start), [expected]);
  }
});

test("a local one-day override on a UTC period ends at midnight after the autumn change", async () => {
  const {parseIcalFeed} = await import("../ingest/lib.mjs");
  const text = feed([`BEGIN:VEVENT
UID:festival
DTSTART;TZID=Europe/Madrid:20261024T000000
DURATION:PT1H
RRULE:FREQ=DAILY;COUNT=3
RDATE;VALUE=PERIOD:20261024T220000Z/PT1H
SUMMARY:Slot
END:VEVENT
BEGIN:VEVENT
UID:festival
RECURRENCE-ID;RANGE=THISANDFUTURE;TZID=Europe/Madrid:20261024T000000
DTSTART;TZID=Europe/Madrid:20261024T000000
DURATION:P1D
SUMMARY:Festival
END:VEVENT`]);
  const slot = parseIcs(text, new Date("2026-10-25T12:00Z")).find(e => e.start === "2026-10-24T22:00:00.000Z");
  assert.equal(slot.end, "2026-10-25T23:00:00.000Z");
  const day = parseIcalFeed(text, {from:"2026-10-25", to:"2026-10-25"}).map(e => e.dates[0])
    .find(d => d.dateStart === "2026-10-25");
  assert.deepEqual([day.dateEnd, day.timeEnd], ["2026-10-26", "00:00"]);
});

test("a leap-second filter does not consume an extra slot per minute", () => {
  const text = feed([`BEGIN:VEVENT
UID:leap
DTSTART:20261129T000000Z
RRULE:FREQ=MINUTELY;BYSECOND=0,60;COUNT=10
SUMMARY:Class
END:VEVENT`]);
  const events = parseIcs(text, new Date("2026-11-30T00:02Z"));
  assert.equal(events.length, 8);
});

test("an active period keeps its share link after a delayed class ends", () => {
  const text = feed([`BEGIN:VEVENT
UID:period
DTSTART:20261201T000000Z
DURATION:PT15M
RRULE:FREQ=HOURLY;COUNT=200
RDATE;VALUE=PERIOD:20261202T090000Z/P3D
SUMMARY:Class
END:VEVENT
BEGIN:VEVENT
UID:period
RECURRENCE-ID;RANGE=THISANDFUTURE:20261202T070000Z
DTSTART:20261202T080000Z
DURATION:PT15M
SUMMARY:Delayed
END:VEVENT
BEGIN:VEVENT
UID:period
RECURRENCE-ID;RANGE=THISANDFUTURE:20261202T083000Z
DTSTART:20261202T083000Z
DURATION:PT15M
SUMMARY:Resumed
END:VEVENT`]);
  const id = (input, date, start) => parseIcs(input, new Date(date), {maxPerSeries: 200})
    .find(e => e.title === "Resumed" && e.start === start).id;
  const check = (input, early, late, start) => assert.equal(id(input, early, start), id(input, late, start));
  check(text, "2026-12-02T00:00Z", "2026-12-04T09:00Z", "2026-12-02T09:00:00.000Z");
  const shifted = text.replace("20261202T070000Z", "20261202T060000Z")
    .replaceAll("DTSTART:20261202T08", "DTSTART:20261204T08");
  check(shifted, "2026-12-04T00:00Z", "2026-12-07T00:00Z", "2026-12-04T09:00:00.000Z");
});

test("a feed with multiple recurrence rules offers only individual exports", () => {
  const text = feed([`BEGIN:VEVENT
UID:multi
DTSTART:20261214T100000Z
DTEND:20261214T110000Z
RRULE:FREQ=WEEKLY;BYDAY=MO;COUNT=2
RRULE:FREQ=WEEKLY;BYDAY=WE;COUNT=2
SUMMARY:Class
END:VEVENT`]);
  const [first] = parseIcs(text, new Date("2026-12-13T00:00Z"));
  assert.equal(first.series, null);
});

test("changing zones without moving the start still changes the clock for local durations", () => {
  const text = feed([`BEGIN:VTIMEZONE
TZID:America/New_York
BEGIN:DAYLIGHT
TZOFFSETFROM:-0500
TZOFFSETTO:-0400
DTSTART:19700308T020000
RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU
END:DAYLIGHT
BEGIN:STANDARD
TZOFFSETFROM:-0400
TZOFFSETTO:-0500
DTSTART:19701101T020000
RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU
END:STANDARD
END:VTIMEZONE
BEGIN:VEVENT
UID:overseas
DTSTART;TZID=America/New_York:20261023T180000
DURATION:PT1H
RRULE:FREQ=DAILY;COUNT=3
SUMMARY:Slot
END:VEVENT
BEGIN:VEVENT
UID:overseas
RECURRENCE-ID;RANGE=THISANDFUTURE;TZID=America/New_York:20261023T180000
DTSTART;TZID=Europe/Madrid:20261024T000000
DURATION:P1D
SUMMARY:Festival
END:VEVENT`]);
  const slot = parseIcs(text, new Date("2026-10-25T12:00Z")).find(e => e.start === "2026-10-24T22:00:00.000Z");
  assert.equal(slot.end, "2026-10-25T23:00:00.000Z");
});

test("a floating series assigned a zone keeps both endpoints on the new clock", () => {
  const text = feed([`BEGIN:VEVENT
UID:float
DTSTART:20261201T180000
DURATION:PT30M
RRULE:FREQ=WEEKLY;COUNT=2
SUMMARY:Class
END:VEVENT
BEGIN:VEVENT
UID:float
RECURRENCE-ID;RANGE=THISANDFUTURE:20261201T180000
DTSTART;TZID=Europe/Madrid:20261201T180000
DURATION:PT30M
SUMMARY:Updated
END:VEVENT`]);
  const [,second] = parseIcs(text, new Date("2026-12-01T00:00Z"));
  assert.deepEqual([second.start, second.end], ["2026-12-08T17:00:00.000Z", "2026-12-08T17:30:00.000Z"]);
  const east = text.replace(TZ, `BEGIN:VTIMEZONE
TZID:Fixed/East
BEGIN:STANDARD
TZOFFSETFROM:+0500
TZOFFSETTO:+0500
DTSTART:19700101T000000
END:STANDARD
END:VTIMEZONE`).replace("TZID=Europe/Madrid:", "TZID=Fixed/East:");
  const [,other] = parseIcs(east, new Date("2026-12-01T00:00Z"));
  assert.deepEqual([other.start, other.end], ["2026-12-08T13:00:00.000Z", "2026-12-08T13:30:00.000Z"]);
});

test("a moved floating period keeps its own duration in the new zone", () => {
  const text = feed([`BEGIN:VEVENT
UID:period
DTSTART;TZID=Europe/Madrid:20261201T180000
DURATION:PT1H
RRULE:FREQ=WEEKLY;COUNT=2
RDATE;VALUE=PERIOD:20261215T180000/PT30M
SUMMARY:Class
END:VEVENT
BEGIN:VEVENT
UID:period
RECURRENCE-ID;RANGE=THISANDFUTURE;TZID=Europe/Madrid:20261208T180000
DTSTART;TZID=Europe/Madrid:20261208T190000
DURATION:PT1H
SUMMARY:Updated
END:VEVENT`]);
  const third = parseIcs(text, new Date("2026-12-01T00:00Z"))[2];
  assert.deepEqual([third.start, third.end], ["2026-12-15T18:00:00.000Z", "2026-12-15T18:30:00.000Z"]);
});

test("switching from UTC to floating keeps later classes at the assigned wall time", async () => {
  const {parseIcalFeed} = await import("../ingest/lib.mjs");
  const text = feed([`BEGIN:VEVENT
UID:float
DTSTART:20261201T180000Z
DURATION:PT1H
RRULE:FREQ=WEEKLY;COUNT=3
SUMMARY:Class
END:VEVENT
BEGIN:VEVENT
UID:float
RECURRENCE-ID;RANGE=THISANDFUTURE:20261208T180000Z
DTSTART:20261208T200000
DURATION:PT1H
SUMMARY:Updated
END:VEVENT`]);
  const times = parseIcalFeed(text, {from:"2026-12-01", to:"2026-12-31"}).map(e => e.dates[0].timeStart);
  assert.deepEqual(times, ["19:00", "20:00", "20:00"]);
  const rows = parseIcs(text, new Date("2026-12-01T00:00Z"));
  assert.deepEqual(rows.slice(1).map(e => e.start), [8, 15].map(day => new Date(2026, 11, day, 20).toISOString()));
});

test("floating cancellation uses the iterator boundary across the autumn clock change", () => {
  const input = feed([`BEGIN:VEVENT
UID:dstf
DTSTART;TZID=Europe/Madrid:20261023T000000
DURATION:P3D
RRULE:FREQ=MINUTELY
SUMMARY:Orig
END:VEVENT
BEGIN:VEVENT
UID:dstf
RECURRENCE-ID;RANGE=THISANDFUTURE:20261025T000000
STATUS:CANCELLED
END:VEVENT`]);
  const out = parseIcs(input, new Date("2026-10-29T00:30Z"), {maxPerSeries:1});
  assert.equal(out[0]?.end, "2026-10-28T00:30:00.000Z");
});

test("mixed dates keep in-window slots and unique resumptions east and west of UTC", async () => {
  const {execFileSync} = await import("node:child_process");
  const mixed = feed([`BEGIN:VEVENT
UID:cutoff
DTSTART:20261220T124500
DURATION:PT1H
RDATE:20261220T123000Z
SUMMARY:Mixed
END:VEVENT`]);
  const restart = feed([`BEGIN:VEVENT
UID:resume
DTSTART:20261130T080000
RRULE:FREQ=MINUTELY;COUNT=4
SUMMARY:Class
END:VEVENT
BEGIN:VEVENT
UID:resume
RECURRENCE-ID;RANGE=THISANDFUTURE:20261130T080200Z
DTSTART:20261130T080200Z
SUMMARY:Restart
END:VEVENT`]);
  const program = `
    import {parseIcs} from "${new URL("../api/events.js", import.meta.url).href}";
    const rows = parseIcs(${JSON.stringify(mixed)}, new Date("2026-12-20T12:00Z"), {daysAhead: 0});
    const resumed = parseIcs(${JSON.stringify(restart)}, new Date("2026-11-30T00:00Z"));
    console.log(JSON.stringify([rows.length, resumed.length]));
  `;
  for (const zone of ["Europe/Madrid", "America/New_York"]) {
    const out = execFileSync(process.execPath, ["--input-type=module", "-e", program], {
      env: {...process.env, TZ: zone}, encoding:"utf8",
    });
    assert.deepEqual(JSON.parse(out), [zone === "Europe/Madrid" ? 1 : 0, 4], zone);
  }
});

test("later occurrences follow an all-day to timed change and the reverse", () => {
  const allDay = ";VALUE=DATE:20261208";
  const timed = ";TZID=Europe/Madrid:20261208T180000";
  for (const [before, after] of [[allDay, timed], [timed, allDay]]) {
    const input = feed([`BEGIN:VEVENT
UID:kind
DTSTART${before.replace("1208", "1201")}
RRULE:FREQ=WEEKLY;COUNT=3
SUMMARY:Orig
END:VEVENT
BEGIN:VEVENT
UID:kind
RECURRENCE-ID;RANGE=THISANDFUTURE${before}
DTSTART${after}
DURATION:${after === timed ? "PT1H" : "P1D"}
SUMMARY:New
END:VEVENT`]);
    const third = parseIcs(input, new Date("2026-12-01T00:00Z"))[2];
    assert.deepEqual([third.allDay, third.start, third.end], after === timed
      ? [false, "2026-12-15T17:00:00.000Z", "2026-12-15T18:00:00.000Z"]
      : [true, "2026-12-15", "2026-12-16"]);
  }
});

test("the first visible all-day shift retains every original hourly slot and its link", () => {
  const input = feed([`BEGIN:VEVENT
UID:to-day
DTSTART:20261101T000000Z
DURATION:PT1H
RRULE:FREQ=HOURLY
SUMMARY:Orig
END:VEVENT
BEGIN:VEVENT
UID:to-day
RECURRENCE-ID;RANGE=THISANDFUTURE:20261102T230000Z
DTSTART;VALUE=DATE:20261103
DURATION:P1D
SUMMARY:NextDay
END:VEVENT`]);
  const ids = date => parseIcs(input, date, {maxPerSeries: 200}).filter(e => e.start === "2026-11-30").map(e => e.id);
  const last = ids(new Date(2026, 11, 2));
  assert.equal(last.length, 24);
  assert.deepEqual(last, ids(new Date(2026, 11, 1)));
});

test("period and date-only extras follow the replacement's date type", () => {
  const calendar = (duration, extra, start) => feed([`BEGIN:VEVENT
UID:extra
DTSTART:20261201T180000Z
DURATION:${duration}
RRULE:FREQ=WEEKLY;COUNT=3
RDATE;VALUE=${extra}
SUMMARY:Orig
END:VEVENT
BEGIN:VEVENT
UID:extra
RECURRENCE-ID;RANGE=THISANDFUTURE:20261208T180000Z
DTSTART${start}
DURATION:${duration}
SUMMARY:Replacement
END:VEVENT`]);
  const last = input => parseIcs(input, new Date("2026-12-01T00:00Z")).at(-1);
  const day = last(calendar("P1D", "PERIOD:20261215T180000Z/PT30M", ";VALUE=DATE:20261208"));
  const timed = last(calendar("PT1H", "DATE:20261216", ":20261208T200000Z"));
  assert.deepEqual([day.start, day.end, timed.start, timed.end],
    ["2026-12-15", "2026-12-16", "2026-12-16T20:00:00.000Z", "2026-12-16T21:00:00.000Z"]);
});

test("west of UTC a day boundary keeps earlier shifted slots and sub-day overlap", async () => {
  const {execFileSync} = await import("node:child_process");
  const series = (start, duration, freq, change) => feed([`BEGIN:VEVENT
UID:overlap
DTSTART:${start}
DURATION:${duration}
RRULE:FREQ=${freq}
SUMMARY:Orig
END:VEVENT
BEGIN:VEVENT
UID:overlap
RECURRENCE-ID;RANGE=THISANDFUTURE${change}
END:VEVENT`]);
  const floating = series("20261101T000000Z", "PT1H", "HOURLY",
    ":20261205T000000\nDTSTART:20261205T033000Z\nDURATION:PT1H\nSUMMARY:Late");
  const day = series("20261101T000000Z", "PT1H", "HOURLY",
    ";VALUE=DATE:20261201\nDTSTART;VALUE=DATE:20261201\nDURATION:P1D\nSUMMARY:Day");
  const cancelled = series("20261029T000000", "P3DT23H", "MINUTELY",
    ";VALUE=DATE:20261101\nSTATUS:CANCELLED");
  const program = `
    import {parseIcs} from "${new URL("../api/events.js", import.meta.url).href}";
    const second = parseIcs(${JSON.stringify(floating)}, new Date("2026-12-06T03:00Z"), {maxPerSeries:2})[1];
    const ids = date => parseIcs(${JSON.stringify(day)}, new Date(date), {maxPerSeries:200})
      .filter(e => e.start === "2026-12-05").map(e => e.id);
    const active = parseIcs(${JSON.stringify(cancelled)}, new Date("2026-11-06T03:30Z"), {maxPerSeries:1});
    const before = ids("2026-12-05T12:00Z"), after = ids("2026-12-07T01:00Z");
    console.log(JSON.stringify([second?.start, after.length, before.join() === after.join(), active.length]));
  `;
  const out = execFileSync(process.execPath, ["--input-type=module", "-e", program], {
    env: {...process.env, TZ:"America/New_York"}, encoding:"utf8",
  });
  assert.deepEqual(JSON.parse(out), ["2026-12-05T04:30:00.000Z", 24, true, 1]);
});
