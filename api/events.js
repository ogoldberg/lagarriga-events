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
      const id = vtz.getFirstPropertyValue("tzid");
      if (!id || before.has(id)) continue;
      // Use the calendar's own instance for both component and registry
      // lookups. ical.js assumes zero before the first supplied transition.
      // TZOFFSETFROM supplies the incoming offset for those wall times.
      // Only adapt this feed's zone, never the library prototype.
      const tz = comp.getTimeZoneByID(id) ?? new ICAL.Timezone(vtz);
      const offset = tz.utcOffset.bind(tz);
      tz.utcOffset = time => {
        const value = offset(time); // expands transitions through time.year
        const first = tz.changes?.[0];
        if (!value && first?.prevUtcOffset &&
            transitionTime(time) < transitionTime(first) + Math.min(first.prevUtcOffset, first.utcOffset) * 1000) {
          return first.prevUtcOffset;
        }
        return value;
      };
      // get, not has: has reports false before the registry's first use, while get fills it with the
      // built-ins (UTC, GMT, Z) first, so a feed's own UTC is put back to the built-in, not removed.
      before.set(id, ICAL.TimezoneService.get(id) ?? null);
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

function stamp(t) {
  // Match ical.js comparison keys even on a host outside UTC.
  return t.isDate ? t.toString() : new Date(t.toUnixTime() * 1000).toISOString();
}
// Identity of one slot. A floating time and a UTC time with the same nominal value are
// different instants, so neither may stand in for the other as a repeat.
const isFloating = t => !t.isDate && t.zone === ICAL.Timezone.localTimezone;
function slotKey(t) {
  return isFloating(t) ? `floating ${stamp(t)}` : stamp(t);
}
const cancelled = ev => ev.component.getFirstPropertyValue("status") === "CANCELLED";
function dates(ev, name) {
  const set = new Set();
  for (const p of ev.component.getAllProperties(name))
    for (const v of p.getValues()) set.add(stamp(v.start || v));
  return set;
}

// Group by UID ourselves. By default ical.js relates exceptions from every
// VEVENT in the calendar, including unrelated series with the same time.
export function* feedGroups(comp) {
  const masters = [], overrides = new Map();
  for (const ve of comp.getAllSubcomponents("vevent")) {
    const ev = new ICAL.Event(ve, {exceptions: []});
    if (ev.isRecurrenceException()) {
      if (!overrides.has(ev.uid)) overrides.set(ev.uid, new Map());
      overrides.get(ev.uid).set(stamp(ev.recurrenceId), ev);
    } else masters.push(ev);
  }
  for (const master of masters) {
    const exceptions = overrides.get(master.uid) || new Map();
    overrides.delete(master.uid);
    if (!cancelled(master) && master.startDate) yield {master, exceptions};
  }
  // Some venues publish only the changed date in their rolling feed.
  for (const exceptions of overrides.values()) yield {master: null, exceptions};
}

const transitionTime = c => Date.UTC(c.year, c.month - 1, c.day, c.hour, c.minute, c.second);

// ical.js resolves utcOffset for a wall time. For a known UTC instant
// use the feed's transitions instead, including both sides of a folded hour.
function offsetSeconds(instant, zone) {
  const fallback = zone.utcOffset(instant); // expands this year's VTIMEZONE transitions
  const ms = instant.toJSDate().getTime();
  for (let i = (zone.changes?.length || 0) - 1; i >= 0; i--) {
    const c = zone.changes[i];
    if (transitionTime(c) <= ms) return c.utcOffset;
  }
  return zone.changes?.[0]?.prevUtcOffset ?? fallback;
}

function rangeTime(time, zone) {
  const floating = ICAL.Timezone.localTimezone;
  if (time.isDate || time.zone.tzid === zone.tzid || time.zone === floating || zone === floating) {
    return time.convertToZone(zone);
  }
  // ical.js looks up the destination offset as if UTC were wall time.
  // At a transition use the offset in force at the actual instant.
  const instant = time.convertToZone(ICAL.Timezone.utcTimezone);
  instant.adjust(0, 0, 0, offsetSeconds(instant, zone));
  instant.zone = zone;
  return instant;
}

const earliestMs = t => Math.min(t.toJSDate().getTime(), t.toUnixTime() * 1000);
const calendarDayMs = time => Date.UTC(time.year, time.month - 1, time.day);

// A change of time is expressed on the new schedule's clock. Relabelling
// the old wall time with the new zone would add the zone difference twice.
function rangeShift(change) {
  const zone = change.startDate.zone;
  const original = rangeTime(change.recurrenceId, zone);
  return change.startDate.subtractDate(original);
}

// Preserve UTC identity through a folded hour while adding wall time.
// Keep an offset correction only when the requested wall time exists.
function addOnClock(start, duration, zone) {
  const keepInstant = start.zone.tzid === "UTC" && zone !== ICAL.Timezone.localTimezone;
  const shifted = keepInstant ? start.clone() : rangeTime(start, zone);
  if (!duration.toSeconds()) return shifted;
  shifted.addDuration(duration);
  if (keepInstant && zone.tzid !== "UTC") {
    const after = offsetSeconds(shifted, zone);
    const correction = offsetSeconds(start, zone) - after;
    if (correction) {
      shifted.adjust(0, 0, 0, correction);
      if (offsetSeconds(shifted, zone) !== after) shifted.adjust(0, 0, 0, -correction);
    }
  }
  return shifted;
}

// Use the same effective period for visibility and for the slot itself.
function rangeSlot(master, range, start, period) {
  const zone = range.startDate.zone;
  let shifted;
  if (range.startDate.isDate !== range.recurrenceId.isDate || range.startDate.isDate !== start.isDate) {
    // Anchor a type change on the replacement, preserving calendar days.
    const original = rangeTime(start, range.recurrenceId.zone);
    shifted = range.startDate.clone();
    shifted.adjust((calendarDayMs(original) - calendarDayMs(range.recurrenceId)) / 864e5, 0, 0, 0);
  } else {
    shifted = addOnClock(start, rangeShift(range), zone);
  }
  const sameDuration = range.duration.toSeconds() === master.duration.toSeconds();
  const end = !shifted.isDate && sameDuration && period?.end
    ? addOnClock(shifted, period.end.subtractDate(start), shifted.zone)
    : addOnClock(shifted, range.duration, zone);
  return {item: range, start: shifted, end};
}

// Jump by whole wall-clock intervals in the series' own zone.
// Keep the original DTSTART for exports, RDATEs and exception matching.
// Calendar filters and multiple rules need the full iterator.
function ruleIterator(component, master, lookback, fromMs, resumeAt, current) {
  let dtstart = master.startDate;
  const rules = component.getAllProperties("rrule");
  const rule = rules[0].getFirstValue();
  const seconds = {HOURLY: 3600, MINUTELY: 60, SECONDLY: 1}[rule.freq];
  // Minute/second lists repeat the same slots each interval. Only seek
  // when DTSTART begins the pattern, so a finite COUNT remains exact.
  const orderedFrom = (values, start) =>
    values[0] === start && values.every((v, i) => v < 60 && (i === 0 || v > values[i - 1]));
  const fixed = Object.entries(rule.parts).every(([field, values]) =>
    (field === "BYMINUTE" && rule.freq === "HOURLY" && orderedFrom(values, dtstart.minute)) ||
    (field === "BYSECOND" && rule.freq !== "SECONDLY" && orderedFrom(values, dtstart.second)));
  const slots = (rule.parts.BYMINUTE?.length || 1) * (rule.parts.BYSECOND?.length || 1);
  if (seconds && (resumeAt || Number.isFinite(fromMs)) && !dtstart.isDate && rules.length === 1 && fixed) {
    const interval = seconds * rule.interval;
    const elapsed = (fromMs - dtstart.toJSDate().getTime()) / 1000;
    // Include a slot starting before the window if its end is still visible.
    // Wall-clock steps are independent of DST. Leave room for offset changes
    // between DTSTART and the window before filtering exact instants.
    const padding = dtstart.zone.tzid === "UTC" ? 0 : 86400;
    let seek = elapsed - lookback - padding;
    if (resumeAt) {
      seek = resumeAt.subtractDate(dtstart).toSeconds();
      if (resumeAt.zone.tzid !== dtstart.zone.tzid) {
        // Start no later than the earliest possible wall time in the series
        // zone. Include zero for floating IDs and gaps in the feed's coverage.
        // The iterator compares the remaining slots across folds and gaps.
        const zone = dtstart.zone;
        let earliest = Math.min(0, zone.utcOffset(resumeAt));
        for (const change of zone.changes || []) {
          earliest = Math.min(earliest, change.utcOffset, change.prevUtcOffset);
        }
        seek = resumeAt.toUnixTime() + earliest - (dtstart.toUnixTime() + dtstart.utcOffset());
        if (seek <= current.subtractDate(dtstart).toSeconds()) return undefined;
      }
    }
    const skip = Math.floor(seek / interval);
    if (skip > 0) {
      if (rule.count && skip * slots >= rule.count) return null;
      if (rule.count) {
        rule.count -= skip * slots;
        rules[0].setValue(rule);
      }
      dtstart = dtstart.clone();
      dtstart.adjust(0, 0, 0, skip * interval);
    }
  } else if (resumeAt) return undefined; // filtered rules must continue in order
  return new ICAL.RecurExpansion({component, dtstart});
}

// How a series repeats (WEEKLY, DAILY, ...), kept even when a moved or edited date means
// the whole series cannot be exported, so the page can still tell a weekly class from a
// short daily run. null for extra dates without a rule, or rules of different frequencies.
function frequencyOf(master) {
  const freqs = new Set(master.component.getAllProperties("rrule").map(p => p.getFirstValue()?.freq).filter(Boolean));
  return freqs.size === 1 ? [...freqs][0] : null;
}

export function* occurrences(master, exceptions, pastEnd, fromMs) {
  // A date beyond the window can be moved into it. Handle replacements
  // independently of the iterator, skipping their original slots below.
  const moved = [];
  for (const item of exceptions.values()) {
    if (!cancelled(item) && item.startDate) {
      moved.push({item, start: item.startDate, end: item.endDate, original: item.recurrenceId});
    }
  }
  moved.sort((a,b) => a.start.compare(b.start));
  if (!master?.isRecurring()) {
    if (master?.startDate) yield {item: master, start: master.startDate, end: master.endDate};
    yield* moved;
    return;
  }
  const excluded = dates(master, "exdate");
  const hasExcludedDays = [...excluded].some(key => key.length === 10);
  const seen = new Set();
  const ranges = [...exceptions.values()].filter(x => x.modifiesFuture())
    .sort((a,b) => a.recurrenceId.compare(b.recurrenceId));
  // Work backwards: a delayed slot may reserve the same ID as a longer
  // occurrence in a later range. Ignore segments that ended too early to
  // contribute even with that overlap. They still govern explicit dates.
  let advance = 0, longest = 0, lookback = 0;
  let longestZone;
  const periods = new Map();
  const extra = [master.startDate];
  for (const property of master.component.getAllProperties("rdate")) {
    for (const date of property.getValues()) {
      // Preserve the supplied instant, including both sides of a clock change.
      extra.push(date.start || date);
      if (date.start) periods.set(slotKey(date.start), {start: date.start, end: date.getEnd()});
    }
  }
  // An active, explicitly extended slot can still share a link with an
  // earlier delayed occurrence after the earlier occurrence has ended.
  if (ranges.length) {
    for (const period of periods.values()) {
      const active = ranges.findLast(r => r.recurrenceId.compare(period.start) <= 0);
      if (active && cancelled(active)) continue;
      const {start, end} = active?.startDate
        ? rangeSlot(master, active, period.start, period) : period;
      if (end.toJSDate().getTime() < fromMs || start.toJSDate().getTime() >= fromMs) continue;
      const duration = end.subtractDateTz(start).toSeconds();
      if (duration > longest) {
        longest = duration;
        longestZone = start.zone;
      }
    }
  }
  for (let i = ranges.length - 1; i >= -1; i--) {
    const change = i < 0 ? master : ranges[i];
    if (cancelled(change) || !change.startDate) continue;
    const changesType = i >= 0 && (change.startDate.isDate !== change.recurrenceId.isDate ||
      change.startDate.isDate !== master.startDate.isDate);
    const shift = i < 0 ? 0 : changesType
      ? (calendarDayMs(change.startDate) - calendarDayMs(change.recurrenceId)) / 1000
      : rangeShift(change).toSeconds();
    // An override changing the date type can move any slot on the
    // original day to a different local day, regardless of its hour.
    const exact = i < 0 || (!changesType && (change.startDate.isDate ||
      (change.startDate.zone.tzid === "UTC" && change.recurrenceId.zone.tzid === "UTC")));
    const margin = exact ? 0 : 2 * 86400;
    advance = Math.max(advance, margin - shift);
    // A segment starting after the lower bound cannot require a rewind.
    if (i >= 0 && earliestMs(change.recurrenceId) >= fromMs && earliestMs(change.startDate) >= fromMs) continue;
    const duration = Math.max(longest, change.duration.toSeconds());
    const reach = Math.max(0, margin + shift) + duration;
    const nextChange = ranges[i + 1];
    if (nextChange) {
      // Duration is in local calendar time. Across a fall-back transition
      // the last possible end can be later than adding seconds in UTC.
      const boundary = nextChange.recurrenceId;
      // A floating identifier is ordered by its nominal UTC value. Include
      // both that instant and its host-local interpretation in the bound.
      const instant = ICAL.Time.fromJSDate(new Date(boundary.toUnixTime() * 1000), true);
      let latestEnd = Math.max(boundary.toJSDate().getTime(), instant.toJSDate().getTime()) + reach * 1000;
      // The cancellation may be expressed in UTC while the duration is
      // measured in local days, possibly inherited from a later range.
      for (const zone of new Set([change.startDate.zone, longestZone])) {
        if (!zone) continue;
        const localEnd = rangeTime(zone === ICAL.Timezone.localTimezone ? boundary : instant, zone);
        // A date-only boundary means midnight. Keep partial days when
        // applying a duration, including across a host clock change.
        if (localEnd.isDate) localEnd.isDate = false;
        localEnd.adjust(Math.floor(reach / 86400), 0, 0, reach % 86400);
        latestEnd = Math.max(latestEnd, localEnd.toJSDate().getTime());
      }
      if (latestEnd < fromMs) continue;
    }
    if (duration > longest) longestZone = change.startDate.zone;
    longest = duration;
    lookback = Math.max(lookback, reach);
  }
  // ical.js compares RDATE periods as if they were dates. Merge them
  // separately so their individual end times survive, even without a rule.
  extra.sort((a,b) => b.compare(a));
  const gaps = [];
  for (let i = 0; i + 1 < ranges.length; i++) {
    if (cancelled(ranges[i])) gaps.push([ranges[i].recurrenceId, ranges[i+1].recurrenceId]);
  }
  const iter = ruleDates(master, lookback, fromMs, gaps);
  // A range can move back past slots from the preceding segment. Hold
  // just the overlapping tail until we can merge it in effective order.
  const byStart = (a,b) => a.start.compare(b.start);
  const deferred = [];
  const mergeDeferred = () => {
    if (!deferred.length) return;
    for (const occurrence of deferred) moved.push(occurrence);
    deferred.length = 0;
    moved.sort(byStart);
  };
  let next = iter.next().value, range;
  while (true) {
    let start;
    if (extra.length && (!next || extra.at(-1).compare(next) <= 0)) start = extra.pop();
    else if (next) { start = next; next = iter.next().value; }
    const earliest = start?.clone();
    if (advance && earliest) {
      // DATE values ignore sub-day adjustments in ical.js.
      if (earliest.isDate) earliest.adjust(-Math.ceil(advance / 86400), 0, 0, 0);
      else earliest.adjust(0, 0, 0, -advance);
    }
    if (!start || pastEnd(earliest)) {
      mergeDeferred();
      yield* moved;
      return;
    }
    while (ranges.length && ranges[0].recurrenceId.compare(start) <= 0) {
      range = ranges.shift();
      mergeDeferred();
    }
    // Overrides and exclusions match by nominal time, as ical.js does, even across
    // floating and UTC values. Distinct slots are told apart by clock type.
    const key = stamp(start), slotId = slotKey(start);
    if (range && cancelled(range)) {
      if (ranges.length) continue;
      yield* moved;
      return;
    }
    // A matching period supplies both endpoints. Let the explicit slot
    // win even if ical.js orders its equivalent rule date first.
    const period = periods.get(slotId);
    if (period && period.start !== start) continue;
    if (exceptions.has(key) || seen.has(slotId) || excluded.has(key)) continue;
    seen.add(slotId);
    if (hasExcludedDays) {
      // The period's own UTC date may differ from its recurrence day,
      // including before the first supplied VTIMEZONE transition.
      const day = rangeTime(start, master.startDate.zone).toString();
      if (excluded.has(day.slice(0, 10))) continue;
    }
    let slot;
    if (range?.startDate) {
      slot = rangeSlot(master, range, start, period);
    } else {
      const detail = master.getOccurrenceDetails(start);
      slot = {item: detail.item, start: detail.startDate,
        end: (detail.item === master && period?.end) || detail.endDate};
    }
    slot.original = start;
    if (ranges.some(x => !cancelled(x) && x.startDate && x.startDate.compare(slot.start) < 0)) {
      deferred.push(slot);
      continue;
    }
    while (moved.length && moved[0].start.compare(slot.start) <= 0) yield moved.shift();
    yield slot;
  }
}

// Only generated dates need a traversal bound. Explicit slots and other
// series must survive a dense rule or an iterator that cannot advance.
function* ruleDates(master, lookback, fromMs, gaps) {
  if (!master.component.hasProperty("rrule")) return;
  const historyMs = Number.isFinite(fromMs) ? fromMs - master.startDate.toJSDate().getTime() : 0;
  const budget = Math.min(200000, 100000 + Math.max(0, Math.ceil(historyMs / 3600000)));
  const component = new ICAL.Component(structuredClone(master.component.toJSON()));
  component.removeAllProperties("rdate");
  // The merged loop already handles exclusions. Passing them to ical.js
  // as well makes it give up after a long run of excluded slots.
  component.removeAllProperties("exdate");
  // Each jump has to count from the original DTSTART and original COUNT.
  const fresh = () => new ICAL.Component(structuredClone(component.toJSON()));
  try {
    let iter = ruleIterator(gaps.length ? fresh() : component, master, lookback, fromMs);
    if (!iter) return;
    let resumeBoundary;
    for (let steps = 0; steps < budget; steps++) {
      const next = iter.next();
      if (!next) return;
      // Seeking restarts at a whole interval for COUNT. Do not replay
      // earlier minutes in that interval into an already advanced merger.
      if (resumeBoundary && next.compare(resumeBoundary) < 0) continue;
      resumeBoundary = null;
      if (gaps.length && next.compare(gaps[0][0]) >= 0) {
        const [, resumeAt] = gaps.shift();
        if (next.compare(resumeAt) < 0) {
          const resumed = ruleIterator(fresh(), master, lookback, fromMs, resumeAt, next);
          if (resumed === null) return;
          if (resumed) {
            resumeBoundary = resumeAt;
            iter = resumed;
            continue;
          }
        }
      }
      yield next;
    }
  } catch {
    console.warn("Calendar recurrence iterator could not expand one rule");
    return;
  }
  console.warn("Calendar recurrence expansion stopped at the per-series limit");
}

function expand(comp, feedZones, now, { daysAhead = DAYS_AHEAD, maxPerSeries = MAX_PER_SERIES }) {
  const from = new Date(now.getTime() - DAYS_BACK * 864e5);
  const to = new Date(now.getTime() + daysAhead * 864e5);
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
  const seriesOf = (ev, exceptions) => {
    if (ev.component.getAllProperties("rrule").length > 1) return null;
    const rrule = ev.component.getFirstPropertyValue("rrule");
    if (ev.component.getAllProperties("rdate").some(p => p.type === "period")) return null;
    const rdates = dates(ev, "rdate");
    if (!rrule && !rdates.size) return null;
    const tzid = ev.startDate.isDate ? null : zoneOf(ev.startDate);
    if (!ev.startDate.isDate && !tzid) return null;
    // The listing places a floating extra or skipped date in the host's zone. Neither export
    // format can say that about one date of a zoned series, so it is exported one date at a time.
    const floatingIn = name => ev.component.getAllProperties(name)
      .some(p => p.getValues().some(v => isFloating(v.start || v)));
    if (floatingIn("rdate") || floatingIn("exdate")) return null;
    const exdates = dates(ev, "exdate");
    // Neither export format here carries overrides. Never offer the original,
    // now incorrect schedule as a whole series.
    for (const x of exceptions.values()) {
      if (!cancelled(x) || x.modifiesFuture() || isFloating(x.recurrenceId)) return null;
      exdates.add(stamp(x.recurrenceId));
    }
    // A date-only exclusion on a timed series means the whole local day.
    // The client would turn it into one midnight timestamp and restore slots.
    if ([...rdates, ...exdates].some(key => (key.length === 10) !== ev.startDate.isDate)) return null;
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
  const idCounts = new Map();
  const push = (ev, start, end, seriesId, series, original, repeats) => {
    if (ev.component.getFirstPropertyValue("status") === "CANCELLED") return;
    const s = start.toJSDate();
    const e = end ? end.toJSDate() : s;
    // Reserve the first slot's legacy link before filtering. Another slot
    // ending later must keep its own identity when the first leaves view.
    const baseId = `${ev.uid}-${s.toISOString()}`;
    const ordinal = (idCounts.get(baseId) || 0) + 1;
    idCounts.set(baseId, ordinal);
    if (e < from || s > to) return;
    out.push({
      id: ordinal === 1 ? baseId : `${baseId}-${original ? stamp(original) : ordinal}`,
      title: ev.summary || "",
      start: start.isDate ? start.toString() : s.toISOString(),
      end: end ? (end.isDate ? end.toString() : e.toISOString()) : null,
      allDay: start.isDate,
      location: ev.location || "",
      description: ev.description || "",
      seriesId: seriesId || null,
      series: series || null,
      repeats: repeats || null,
    });
  };

  // Traversal follows nominal UTC ordering. A floating event can still be
  // visible locally after a UTC slot exceeds the exact display cutoff.
  const pastEnd = t => t.toUnixTime() * 1000 > to.getTime() + 864e5;
  for (const {master, exceptions} of feedGroups(comp)) {
    const recurring = master?.isRecurring();
    const series = recurring ? seriesOf(master, exceptions) : null;
    const repeats = recurring ? frequencyOf(master) : null;
    let n = 0;
    if (recurring && maxPerSeries <= 0) continue;
    for (const {item, start, end, original} of occurrences(master, exceptions, pastEnd, from.getTime())) {
      const before = out.length;
      push(item, start, end, recurring ? master.uid : null, series, original, repeats);
      if (out.length > before && ++n >= maxPerSeries) break;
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
