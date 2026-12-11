// The page's calendar exports (Google link and .ics), run from public/index.html itself.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const html = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
const code = html.slice(html.indexOf("const CAL_ID"), html.indexOf("const shareURL"));
const page = vm.runInNewContext(code + ";({gLink, icsFor, seriesNote: e => quickNote(e)})", {
  navigator: { language: "en" },
  URLSearchParams,
  localStorage: { getItem: () => null, setItem() {} },
});

const ev = (series, extra = {}) => ({
  id: "x-1", seriesId: series ? "x" : null, series,
  allDay: false, start: "2026-12-15T17:30:00.000Z", end: "2026-12-15T18:30:00.000Z",
  s: new Date("2026-12-15T17:30:00Z"), en: new Date("2026-12-15T18:30:00Z"),
  titles: { en: "Yoga" }, desc: { whole: "" }, location: "Can Raspall", ...extra,
});
const madrid = { rrule: "FREQ=WEEKLY;BYDAY=TU;UNTIL=20270629T215959Z", tzid: "Europe/Madrid", start: "2026-10-06T16:30:00.000Z", end: "2026-10-06T17:30:00.000Z", rdates: [], exdates: [] };
const q = (e) => new URL(page.gLink(e)).searchParams;
const lines = (e) => page.icsFor(e).split("\r\n");
const vevent = (e) => { const l = lines(e); return l.slice(l.indexOf("BEGIN:VEVENT")); };

test("a plain weekly series: Google gets the rule from its first date in Madrid wall time", () => {
  const p = q(ev(madrid));
  assert.equal(p.get("recur"), "RRULE:FREQ=WEEKLY;BYDAY=TU;UNTIL=20270629T215959Z");
  assert.equal(p.get("dates"), "20261006T183000/20261006T193000");
  assert.equal(p.get("ctz"), "Europe/Madrid");
  assert.equal(page.seriesNote(ev(madrid)), "Adds every date");
});

test("a plain weekly series: the .ics has the rule, Madrid times and the Madrid zone", () => {
  const l = lines(ev(madrid));
  assert.ok(l.includes("DTSTART;TZID=Europe/Madrid:20261006T183000"));
  assert.ok(l.includes("DTEND;TZID=Europe/Madrid:20261006T193000"));
  assert.ok(l.includes("RRULE:FREQ=WEEKLY;BYDAY=TU;UNTIL=20270629T215959Z"));
  assert.ok(l.includes("BEGIN:VTIMEZONE"));
  assert.ok(l.includes("UID:x@lagarriga-events"));
});

test("a UTC series stays in UTC in both exports", () => {
  const utc = { ...madrid, tzid: "UTC", rrule: "FREQ=WEEKLY;COUNT=4", start: "2027-03-20T10:00:00.000Z", end: "2027-03-20T11:00:00.000Z" };
  const l = lines(ev(utc));
  assert.ok(l.includes("DTSTART:20270320T100000Z"));
  assert.ok(!l.includes("BEGIN:VTIMEZONE"));
  const p = q(ev(utc));
  assert.equal(p.get("dates"), "20270320T100000Z/20270320T110000Z");
  assert.equal(p.get("ctz"), "UTC");
});

test("skipped dates: the .ics lists them; Google, which cannot, adds this one date", () => {
  const skip = { ...madrid, exdates: ["2026-12-22T17:30:00.000Z"] };
  assert.ok(lines(ev(skip)).includes("EXDATE;TZID=Europe/Madrid:20261222T183000"));
  const p = q(ev(skip));
  assert.equal(p.get("recur"), null);
  assert.equal(p.get("dates"), "20261215T173000Z/20261215T183000Z");
  assert.equal(page.seriesNote(ev(skip)), "Apple / Outlook adds every date");
});

test("extra dates (RDATE), with or without a rule, go into the .ics; Google adds this one date", () => {
  const extra = { ...madrid, rrule: null, rdates: ["2026-12-28T18:00:00.000Z"], start: "2026-12-14T18:00:00.000Z", end: "2026-12-14T19:00:00.000Z" };
  const l = lines(ev(extra));
  assert.ok(l.includes("DTSTART;TZID=Europe/Madrid:20261214T190000"));
  assert.ok(l.includes("RDATE;TZID=Europe/Madrid:20261228T190000"));
  assert.ok(!vevent(ev(extra)).some((x) => x.startsWith("RRULE")));
  assert.equal(q(ev(extra)).get("recur"), null);
});

test("an all-day series uses plain dates", () => {
  const day = { rrule: "FREQ=WEEKLY;BYDAY=SA", tzid: null, start: "2026-12-05", end: "2026-12-06", rdates: [], exdates: ["2026-12-26"] };
  const e = ev(day, { allDay: true, start: "2026-12-12", end: "2026-12-13" });
  const l = lines(e);
  assert.ok(l.includes("DTSTART;VALUE=DATE:20261205"));
  assert.ok(l.includes("EXDATE;VALUE=DATE:20261226"));
  assert.equal(q(e).get("recur"), null);
});

test("a one-off event adds its own date and no rule", () => {
  const l = lines(ev(null));
  assert.ok(l.includes("DTSTART:20261215T173000Z"));
  assert.ok(!l.some((x) => /^(RRULE|RDATE|EXDATE)/.test(x)));
  assert.equal(q(ev(null)).get("recur"), null);
  assert.equal(page.seriesNote(ev(null)), "");
});

test("a series in another zone keeps that zone's wall time, without a Madrid VTIMEZONE", () => {
  const lon = { ...madrid, tzid: "Europe/London" };
  const l = lines(ev(lon));
  assert.ok(l.includes("DTSTART;TZID=Europe/London:20261006T173000"));
  assert.ok(!l.includes("BEGIN:VTIMEZONE"));
  const p = q(ev(lon));
  assert.equal(p.get("dates"), "20261006T173000/20261006T183000");
  assert.equal(p.get("ctz"), "Europe/London");
});
