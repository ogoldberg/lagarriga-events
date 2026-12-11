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

export function parseIcs(text, now = new Date()) {
  const from = new Date(now.getTime() - DAYS_BACK * 864e5);
  const to = new Date(now.getTime() + DAYS_AHEAD * 864e5);
  const comp = new ICAL.Component(ICAL.parse(text));
  // Google puts the Europe/Madrid rules in the feed; register them so
  // "18:30 Madrid" is read as 17:30 UTC in winter, not as 18:30 UTC.
  for (const vtz of comp.getAllSubcomponents("vtimezone")) {
    const tz = new ICAL.Timezone(vtz);
    if (!ICAL.TimezoneService.has(tz.tzid)) ICAL.TimezoneService.register(tz);
  }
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
  // The whole series, so a visitor can add every repeat, not one date.
  const seriesOf = (ev) => {
    const rrule = ev.component.getFirstPropertyValue("rrule");
    if (!rrule) return null;
    const exdates = new Set();
    for (const p of ev.component.getAllProperties("exdate"))
      for (const v of p.getValues()) exdates.add(stamp(v));
    for (const x of (exceptions.get(ev.uid) || new Map()).values())
      if (x.component.getFirstPropertyValue("status") === "CANCELLED") exdates.add(stamp(x.recurrenceId));
    return {
      rrule: rrule.toString(),
      exdates: [...exdates].sort(),
      start: stamp(ev.startDate),
      end: ev.endDate ? stamp(ev.endDate) : null,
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
    while ((next = iter.next())) {
      const occ = next.toJSDate();
      if (occ > to || n >= MAX_PER_SERIES) break;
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
