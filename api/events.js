// GET /api/events
// Reads the calendar's public iCal feed, expands repeating events,
// and returns a small JSON list the page can draw. Vercel caches the
// answer for 15 minutes, so Google is asked at most a few times an hour.
import ICAL from "ical.js";

export const CALENDAR_ID =
  "2893ab1c2e1a4f96ce0747753991efe39185e47440da779679bfe4f0b218e11e@group.calendar.google.com";
const FEED_URL = `https://calendar.google.com/calendar/ical/${encodeURIComponent(
  CALENDAR_ID
)}/public/basic.ics`;

const DAYS_BACK = 1; // keep today's earlier events
const DAYS_AHEAD = 200; // about six months
const MAX_PER_SERIES = 60;

// Runs fn(comp, zones) with the feed's own VTIMEZONE definitions registered in ical.js's
// process-wide registry, then puts the registry back as it was. zones is the set of TZIDs the feed
// defines. A warm serverless process parses many feeds; without this, a zone an earlier feed defined
// would still convert (and qualify for export) the times of a later feed that only names it.
// fn must be synchronous: nothing else may run while the registry holds this feed's zones.
export function withFeedZones(text, fn) {
  const comp = new ICAL.Component(ICAL.parse(text));
  const before = new Map();
  try {
    for (const vtz of comp.getAllSubcomponents("vtimezone")) {
      const tz = new ICAL.Timezone(vtz);
      if (!tz.tzid) continue;
      // get, not has: has reports false before the registry's first use, while get fills it with the
      // built-ins (UTC, GMT, Z) first, so a feed's own UTC is put back to the built-in, not removed.
      if (!before.has(tz.tzid)) before.set(tz.tzid, ICAL.TimezoneService.get(tz.tzid) ?? null);
      ICAL.TimezoneService.register(tz);
    }
    const out = fn(comp, new Set(before.keys()));
    if (out && typeof out.then === "function") throw new Error("withFeedZones needs a synchronous function");
    return out;
  } finally {
    for (const [tzid, earlier] of before) {
      if (earlier) ICAL.TimezoneService.register(earlier, tzid);
      else ICAL.TimezoneService.remove(tzid);
    }
  }
}

export function parseIcs(text, now = new Date(), options = {}) {
  // Google puts the Europe/Madrid rules in the feed; with them "18:30 Madrid" is read as 17:30 UTC in
  // winter, not as 18:30 UTC.
  return withFeedZones(text, (comp, feedZones) => expand(comp, feedZones, now, options));
}

function expand(comp, feedZones, now, { daysAhead = DAYS_AHEAD, maxPerSeries = MAX_PER_SERIES }) {
  const from = new Date(now.getTime() - DAYS_BACK * 864e5);
  const to = new Date(now.getTime() + daysAhead * 864e5);
  const vevents = comp.getAllSubcomponents("vevent");

  // Changed or cancelled single dates of a repeating event
  const exceptions = new Map(); // uid -> Map(recurrenceIdISO -> Event)
  const masters = [];
  for (const ve of vevents) {
    const ev = new ICAL.Event(ve);
    if (ev.isRecurrenceException()) {
      if (!exceptions.has(ev.uid)) exceptions.set(ev.uid, new Map());
      exceptions.get(ev.uid).set(ev.recurrenceId.toJSDate().toISOString(), ev);
    } else {
      masters.push(ev);
    }
  }

  const stamp = (t) => (t.isDate ? t.toString() : t.toJSDate().toISOString());
  const dates = (ev, name) => {
    const set = new Set();
    for (const p of ev.component.getAllProperties(name))
      for (const v of p.getValues()) set.add(stamp(v.start || v)); // an RDATE may be a period
    return set;
  };
  // The zone a timed series repeats in, so an export keeps its wall time across summer time:
  // "UTC", or "Europe/Madrid" when THIS feed defines it (feedZones, never a zone an earlier parse
  // knew). Anything else (floating, an undefined name, or another zone the feed defines, which calendar
  // apps may not know) is null.
  const zoneOf = (t) => {
    const id = t.zone && t.zone.tzid;
    if (id === "UTC") return "UTC";
    return id === "Europe/Madrid" && feedZones.has(id) ? id : null;
  };
  // The whole series, so a visitor can add every repeat, not one date. A timed series whose
  // zone is unknown has none: its exports could shift by an hour, so they add one date.
  const seriesOf = (ev) => {
    const rrule = ev.component.getFirstPropertyValue("rrule");
    const rdates = dates(ev, "rdate");
    if (!rrule && !rdates.size) return null;
    const tzid = ev.startDate.isDate ? null : zoneOf(ev.startDate);
    if (!ev.startDate.isDate && !tzid) return null;
    const exdates = dates(ev, "exdate");
    for (const x of (exceptions.get(ev.uid) || new Map()).values())
      if (x.component.getFirstPropertyValue("status") === "CANCELLED") exdates.add(stamp(x.recurrenceId));
    return {
      rrule: rrule ? rrule.toString() : null,
      tzid,
      start: stamp(ev.startDate),
      end: ev.endDate ? stamp(ev.endDate) : null,
      rdates: [...rdates].sort(),
      exdates: [...exdates].sort(),
    };
  };

  const out = [];
  const push = (ev, start, end, seriesId, series) => {
    if (ev.component.getFirstPropertyValue("status") === "CANCELLED") return;
    const s = start.toJSDate();
    const e = end ? end.toJSDate() : s;
    if (e < from || s > to) return;
    out.push({
      id: `${ev.uid}-${s.toISOString()}`,
      title: ev.summary || "",
      start: start.isDate ? start.toString() : s.toISOString(),
      end: end ? (end.isDate ? end.toString() : e.toISOString()) : null,
      allDay: start.isDate,
      location: ev.location || "",
      description: ev.description || "",
      seriesId: seriesId || null,
      series: series || null,
    });
  };

  for (const ev of masters) {
    if (!ev.isRecurring()) {
      push(ev, ev.startDate, ev.endDate, null);
      continue;
    }
    const series = seriesOf(ev);
    const iter = ev.iterator();
    const exc = exceptions.get(ev.uid) || new Map();
    let next;
    let n = 0;
    // ical.js leaves DTSTART out when an event repeats only by RDATE; add it first.
    const rdateOnly = !ev.component.getFirstPropertyValue("rrule");
    const first = ev.startDate;
    let firstSeen = false;
    const pending = rdateOnly ? [first] : [];
    while ((next = pending.shift() || iter.next())) {
      if (rdateOnly && next.compare(first) === 0) {
        if (firstSeen) continue;
        firstSeen = true;
      }
      const occ = next.toJSDate();
      if (occ > to || n >= maxPerSeries) break;
      const moved = exc.get(occ.toISOString());
      const details = ev.getOccurrenceDetails(next);
      const item = moved || details.item;
      const start = moved ? moved.startDate : details.startDate;
      const end = moved ? moved.endDate : details.endDate;
      const before = out.length;
      push(item, start, end, ev.uid, series);
      if (out.length > before) n++;
    }
  }

  out.sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));
  return out;
}

export default async function handler(req, res) {
  try {
    const r = await fetch(FEED_URL, { headers: { "user-agent": "lagarriga-events-site" } });
    if (!r.ok) throw new Error(`feed answered ${r.status}`);
    const text = await r.text();
    if (!text.includes("BEGIN:VCALENDAR")) throw new Error("feed is not public yet");
    const events = parseIcs(text);
    res.setHeader("Cache-Control", "s-maxage=900, stale-while-revalidate=3600");
    res.status(200).json({ updated: new Date().toISOString(), events });
  } catch (err) {
    res.setHeader("Cache-Control", "s-maxage=60");
    res.status(502).json({ error: String(err.message || err) });
  }
}
