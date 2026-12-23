// Shared helpers for the daily ingester: feed parsing, page-to-text,
// URL normalising, dates in La Garriga time, and the draft format check.
import ICAL from "ical.js";
import { createHash, randomBytes } from "node:crypto";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { parseIcs, withFeedZones, feedGroups, occurrences } from "../api/events.js";

export const TZ = "Europe/Madrid";
export const CALENDAR_ID =
  "2893ab1c2e1a4f96ce0747753991efe39185e47440da779679bfe4f0b218e11e@group.calendar.google.com";

// Today's date (YYYY-MM-DD) in La Garriga.
export function todayMadrid(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

// A run directory's name: today and the time in La Garriga, and a random suffix, so two runs started in
// the same second still get different directories (and different run names in the issued ledger).
export function newRunName(now = new Date()) {
  const clock = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" })
    .format(now).replaceAll(":", "");
  return `${todayMadrid(now)}-${clock}-${randomBytes(4).toString("hex")}`;
}
// Creates root/name and returns its path. The final mkdir is not recursive, so it fails (EEXIST) when
// the directory exists: no two runs ever share a run directory.
export async function allocateRunDir(root, name) {
  await mkdir(root, { recursive: true });
  const dir = path.join(root, name);
  await mkdir(dir);
  return dir;
}
export const newRunDir = root => allocateRunDir(root, newRunName());

export function addDays(ymd, n) {
  const d = new Date(ymd + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function inCollectWindow(occ, today, to) {
  return occ.dateStart <= to && (occ.dateEnd || occ.dateStart) >= today;
}

export function sha256(s) {
  return createHash("sha256").update(s).digest("hex");
}

export const SUBMISSIONS_PREFIX = "submissions/";
export const IDEMPOTENCY_ID = /^[A-Za-z0-9-]{8,64}$/;
// The fields a visitor fills in. Two records with equal values describe the same submission.
export const SUBMISSION_EVENT_FIELDS = ["title", "date", "timeStart", "timeEnd", "town", "venue", "description", "link"];
export const sameSubmittedEvent = (a, b) => SUBMISSION_EVENT_FIELDS.every(key => a?.[key] === b?.[key]);
export const submissionPath = (ipHash, idempotencyId) => `${SUBMISSIONS_PREFIX}${ipHash}/${idempotencyId}.json`;
// Receipt order survives cleanup. api/submit.js orders requests with the same id by the time each was
// received, against the receipt time the stored record carries (updatedAt, or receivedAt). Once cleanup
// deletes that record, there is nothing left to compare with, so cleanup keeps it until no request
// received before its last receipt can still create it again: the API creates no record once
// SUBMIT_DEADLINE_MS have passed since a request was received (Vercel also stops the function at 10 s;
// a write over an existing record is compared with it and needs no deadline), and cleanup deletes a
// record only RECEIPT_HOLD_MS after its last receipt, far beyond that deadline.
export const SUBMIT_DEADLINE_MS = 10_000;
export const RECEIPT_HOLD_MS = 10 * 60_000;
export const lastReceiptOf = record => Date.parse(record?.updatedAt ?? record?.receivedAt);
// Whether cleanup may delete this stored version: false while an earlier request may still be in flight,
// and for a record without a valid receipt time.
export const receiptSettled = (record, now = Date.now()) => lastReceiptOf(record) + RECEIPT_HOLD_MS <= now;

const UA = "AgendaLaGarriga-ingester (+https://agendalagarriga.org)";

export async function getText(url) {
  const r = await fetch(url, { headers: { "user-agent": UA }, signal: AbortSignal.timeout(25000), redirect: "follow" });
  if (!r.ok) throw new Error(`${url} answered ${r.status}`);
  return r.text();
}

export async function addPageEvidence(candidate, get = getText) {
  try {
    candidate.pageText = htmlToText(await get(candidate.url), candidate.url).slice(0, 8000);
  } catch (err) {
    candidate.pageError = String(err.message || err);
  }
  return candidate;
}

// A [meta] value as the calendar index reads it: the first "<key>:" line after the [meta] line (or
// anywhere, for older events without blocks). checkDraft refuses a draft for which this reading and
// its own differ, so what was approved is what the index finds.
const metaValue = (description, key) => {
  const meta = description.match(/^\[meta\][ \t]*\r?\n([\s\S]*)/m)?.[1];
  return (meta ?? description).match(new RegExp(`^[ \\t]*${key}:[ \\t]*(\\S+)`, "m"))?.[1] || null;
};
export const sourceOf = description => metaValue(description, "source");
const formOf = description => metaValue(description, "form");

// The form key of a submission: links the copies of one form (one idempotency id) sent from several
// IPs, which are stored as separate records. A hash, so the public feed does not carry the id itself.
export const formKeyOf = idempotencyId => sha256(`form:${idempotencyId}`).slice(0, 16);

// Existing events by Madrid day and by source, and an occurrence index for HTTP(S) sources.
// byDay and known follow the listing's date window (parseIcs). bySource is read from every event in
// the feed, whatever its date: a revision pulled days after the earlier version's event still finds it.
export async function readCalendar(today, options) {
  const feed = await getText(`https://calendar.google.com/calendar/ical/${encodeURIComponent(CALENDAR_ID)}/public/basic.ics`);
  if (!feed.includes("BEGIN:VCALENDAR")) throw new Error("calendar feed is not iCal");
  const existing = parseIcs(feed, new Date(today + "T12:00:00Z"), options);
  const known = new Map();
  const byDay = new Map();
  const ymd = new Intl.DateTimeFormat("en-CA", { timeZone: TZ });
  const hm = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  for (const e of existing) {
    const day = e.allDay ? e.start : ymd.format(new Date(e.start));
    const src = sourceOf(e.description);
    if (/^https?:\/\//i.test(src || "")) {
      const k = sourceKey(src);
      if (!known.has(k)) known.set(k, new Map());
      if (!known.get(k).has(day)) known.get(k).set(day, new Set());
      known.get(k).get(day).add(e.allDay ? "all" : hm.format(new Date(e.start)));
    }
    if (!byDay.has(day)) byDay.set(day, []);
    byDay.get(day).push({ title: e.title, location: e.location, source: src });
  }
  // source -> its events on every day, so an edit that moved the date still finds the published version.
  // byForm: the same, by submission form key (formKeyOf), so a copy of the form finds the published one.
  const bySource = new Map();
  const byForm = new Map();
  // The feed's own zones (withFeedZones), so a day is never read through a zone another feed left behind.
  const days = withFeedZones(feed, comp => comp.getAllSubcomponents("vevent").map(ve => {
    const ev = new ICAL.Event(ve);
    if (ev.component.getFirstPropertyValue("status") === "CANCELLED" || !ev.startDate) return null;
    return { ev, day: ev.startDate.isDate ? ev.startDate.toString() : ymd.format(ev.startDate.toJSDate()) };
  }).filter(Boolean));
  for (const { ev, day } of days) {
    const src = sourceOf(ev.description || "");
    if (!src) continue;
    const entry = { day, title: ev.summary || "", location: ev.location || "", source: src };
    if (!bySource.has(src)) bySource.set(src, []);
    bySource.get(src).push(entry);
    const form = formOf(ev.description || "");
    if (form) {
      if (!byForm.has(form)) byForm.set(form, []);
      byForm.get(form).push(entry);
    }
  }
  return { existing, known, byDay, bySource, byForm };
}

// One occurrence: a source key and a start time (to the minute; an all-day start is its date), or null.
export const occurrenceOf = (source, startTime) =>
  typeof source === "string" && source.trim() !== "" && typeof startTime === "string" ? `${sourceKey(source)}|${startTime.slice(0, 16)}` : null;

// Receipts on the issued ledger (gate.mjs record): a create that succeeded, kept on the shared ledger so
// that a later run whose calendar snapshot lags does not list it again. A receipt is kept for at least
// RECEIPT_DAYS after it was recorded and until its day has passed, whichever is later (so a create
// recorded at 23:59 Madrid is still there for a run at 00:01, when its day has just passed), far longer
// than any feed cache (the public iCal feed and the site's CDN cache are about 15 minutes); it is never
// pruned because a calendar snapshot shows the event:
// two reads of the feed in one run (collect, then the submission pull) or in two runs may disagree, and
// a receipt dropped on the strength of one read would be missing when another read lags.
export const RECEIPT_DAYS = 7;
export const isReceipt = e => e !== null && typeof e === "object" && e.createdAt !== undefined;

// { ledger, pruned: [{ key, why }] }: the ledger without the receipts that are no longer needed.
// Reservations are never touched.
export function pruneReceipts(ledger, today, now = Date.now()) {
  const out = {};
  const pruned = [];
  for (const [key, e] of Object.entries(ledger)) {
    // Both must hold: its day has passed, and it was recorded more than RECEIPT_DAYS ago. A createdAt
    // that does not parse never counts as old.
    const why = isReceipt(e) && e.startTime.slice(0, 10) < today && now - Date.parse(e.createdAt) > RECEIPT_DAYS * 864e5
      ? `its day has passed and it was recorded more than ${RECEIPT_DAYS} days ago` : null;
    if (why) pruned.push({ key, why });
    else out[key] = e;
  }
  return { ledger: out, pruned };
}

// Adds every receipt with a web source to known (readCalendar's index: sourceKey -> day -> start times),
// so the collector treats a recorded create as on the calendar before the feed shows it.
export function addReceiptsToKnown(known, ledger) {
  for (const e of Object.values(ledger)) {
    if (!isReceipt(e) || !/^https?:\/\//i.test(e.source || "")) continue;
    const k = sourceKey(e.source);
    const day = e.startTime.slice(0, 10);
    if (!known.has(k)) known.set(k, new Map());
    if (!known.get(k).has(day)) known.get(k).set(day, new Set());
    known.get(k).get(day).add(e.startTime.length > 10 ? e.startTime.slice(11, 16) : "all");
  }
  return known;
}

// Adds every receipt to the submission pull's calendar index (readCalendar's byDay, bySource, byForm),
// as the feed would show the event once it catches up: a revision or a copy of the same form then finds
// a create an earlier run recorded, and so does the recorded submission itself.
export function addReceiptsToCalendar({ byDay, bySource, byForm }, ledger) {
  for (const e of Object.values(ledger)) {
    if (!isReceipt(e)) continue;
    const day = e.startTime.slice(0, 10);
    const location = typeof e.location === "string" ? e.location : "";
    const entry = { day, title: e.summary, location, source: e.source };
    if (!byDay.has(day)) byDay.set(day, []);
    byDay.get(day).push({ title: e.summary, location, source: e.source });
    if (!bySource.has(e.source)) bySource.set(e.source, []);
    bySource.get(e.source).push(entry);
    if (typeof e.formKey === "string" && e.formKey) {
      if (!byForm.has(e.formKey)) byForm.set(e.formKey, []);
      byForm.get(e.formKey).push(entry);
    }
  }
}

const NAMED = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", middot: "·", ordf: "ª", ordm: "º", euro: "€", laquo: "«", raquo: "»", ndash: "–", mdash: "—", hellip: "…", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", iexcl: "¡", iquest: "¿" };
const ACC = { acute: "́", grave: "̀", uml: "̈", circ: "̂", tilde: "̃", cedil: "̧" };
// A numeric reference outside Unicode's range is left as written: String.fromCodePoint would throw.
const fromRef = (m, cp) => (cp <= 0x10ffff ? String.fromCodePoint(cp) : m);
export function decodeEntities(s) {
  return String(s)
    .replace(/&#x([0-9a-f]+);/gi, (m, h) => fromRef(m, parseInt(h, 16)))
    .replace(/&#(\d+);/g, (m, d) => fromRef(m, Number(d)))
    .replace(/&([a-z]+);/gi, (m, name) => {
      if (NAMED[name] !== undefined) return NAMED[name];
      const k = name.match(/^([a-z])(acute|grave|uml|circ|tilde|cedil)$/i);
      return k ? (k[1] + ACC[k[2].toLowerCase()]).normalize("NFC") : m;
    });
}

// Seen from the cloud runner: the town-hall sites build absolute links from a forwarded-proto
// header that a proxy chain sends as "https, https", giving "https, https://host/...".
const fixScheme = (u) => String(u).replace(/^\s*(?:https?\s*,\s*)+(?=https?:\/\/)/i, "");

// Readable text of an event page: the <main> part, without scripts, menus
// and sidebars, links kept as "text [absolute url]".
export function htmlToText(html, baseUrl) {
  let h = String(html);
  const main = h.match(/<main\b[\s\S]*?<\/main>/i);
  if (main) h = main[0];
  else {
    const body = h.match(/<body\b[\s\S]*?<\/body>/i);
    if (body) h = body[0];
  }
  h = h
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(script|style|noscript|svg|nav|header|footer|aside|form|button|select)\b[\s\S]*?<\/\1>/gi, "")
    .replace(/<div[^>]*class="[^"]*(leftSidebar|breadcrumb|readspeaker|share|social)[^"]*"[\s\S]*?<\/div>/gi, "");
  h = h.replace(/<a\b[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, (_, href, inner) => {
    const text = inner.replace(/<[^>]+>/g, " ").trim();
    let url = fixScheme(decodeEntities(href).trim());
    if (!url || url.startsWith("#") || url.startsWith("javascript:")) return text;
    try { url = new URL(url, baseUrl).href; } catch { return text; }
    return text ? `${text} [${url}]` : `[${url}]`;
  });
  h = h.replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|li|h[1-6]|dt|dd|tr|section|article|table)>/gi, "\n").replace(/<li\b[^>]*>/gi, "- ");
  h = h.replace(/<[^>]+>/g, " ");
  h = decodeEntities(h);
  return h
    .split("\n")
    .map((l) => l.replace(/[ \t ]+/g, " ").trim())
    .filter((l) => l && !/^(Tanca|Escoltar|Facebook|X|Amplieu el mapa|Contingut relacionat)$/i.test(l))
    .join("\n")
    .replace(/\n{2,}/g, "\n");
}

const GENCAT_AGENDA_HOST = "agenda.cultura.gencat.cat";

// Key for "same event page": host without www, and the activity code on the Generalitat
// agenda or the numeric id at the start of the final path segment on the DIBA platform.
export function sourceKey(u) {
  const n = normUrl(u);
  try {
    const x = new URL(n);
    if (x.hostname === GENCAT_AGENDA_HOST) {
      const activity = x.pathname.match(/^\/[^/]+\/activitat\.html\/([^/]+)(?:\/[^/]+)?\/?$/);
      if (activity) return `${x.hostname}#${activity[1]}`;
    }
    const last = x.pathname.split("/").filter(Boolean).pop() || "";
    const id = last.match(/^(\d{3,})-/);
    return id ? `${x.hostname}#${id[1]}` : n;
  } catch {
    return n;
  }
}

export function normUrl(u) {
  try {
    const x = new URL(String(u).trim());
    x.protocol = "https:";
    x.hostname = x.hostname.toLowerCase().replace(/^www\./, "");
    x.hash = "";
    let s = x.href;
    if (s.endsWith("/")) s = s.slice(0, -1);
    return s;
  } catch {
    return String(u).trim();
  }
}

const tag = (xml, name) => {
  const m = xml.match(new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)<\\/${name}>`, "i"));
  if (!m) return "";
  return decodeEntities(m[1].replace(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/, "$1")).trim();
};

// Diputacio de Barcelona agenda RSS (/rss/12).
export function parseRss(xml) {
  const items = [];
  for (const m of String(xml).matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const it = m[1];
    const dates = [];
    for (const d of it.matchAll(/<events:date>([\s\S]*?)<\/events:date>/g)) {
      const dateStart = tag(d[1], "events:date_start");
      if (!dateStart) continue;
      // This feed uses midnight as its missing-time placeholder.
      const start = tag(d[1], "events:time_start").slice(0, 5);
      dates.push({
        dateStart,
        timeStart: start && start !== "00:00" ? start : null,
        dateEnd: tag(d[1], "events:date_end") || dateStart,
        timeEnd: tag(d[1], "events:time_end").slice(0, 5) || null,
      });
    }
    items.push({
      title: tag(it, "title"),
      url: fixScheme(tag(it, "link")),
      feedText: tag(it, "description"),
      location: tag(it, "ev:location"),
      dates,
    });
  }
  const next = String(xml).match(/<atom:link\s+rel="next"\s+href="([^"]+)"/i);
  const self = String(xml).match(/<atom:link\s+rel="self"\s+href="([^"]+)"/i);
  const nextHref = next && fixScheme(decodeEntities(next[1]));
  const nextUrl = next && (!self || nextHref !== fixScheme(decodeEntities(self[1]))) ? nextHref : null;
  return { items, nextUrl };
}

// All items of an RSS feed, following its "next" links up to maxPages. The feed is ordered by
// publication date, not event date, so a page of past events can come before upcoming ones:
// keep going until there is no next link, a link repeats, or the page limit. Some feeds name
// another host in their next link (La Garriga's points at a host whose feed 404s), so the next
// page is always asked of the host the feed started on. A failed later page with a numeric
// page parameter is skipped by incrementing it, within the same page limit; stop after two
// consecutive failures or a failure without a numeric page parameter. Successful pages are
// kept and items.pageError records the last later-page failure. A first-page failure throws.
export async function readRssPages(get, startUrl, maxPages) {
  const items = [];
  const base = new URL(startUrl);
  const asked = new Set();
  let url = startUrl;
  let failures = 0;
  for (let page = 0; url && page < maxPages && !asked.has(url); page++) {
    asked.add(url);
    let got, nextUrl;
    try {
      ({ items: got, nextUrl } = parseRss(await get(url)));
    } catch (err) {
      if (page === 0) throw err;
      items.pageError = String(err.message || err);
      const next = new URL(url);
      const n = next.searchParams.get("page");
      if (++failures >= 2 || !/^\d+$/.test(n)) break;
      next.searchParams.set("page", String(Number(n) + 1));
      url = next.href;
      continue;
    }
    failures = 0;
    items.push(...got);
    if (!nextUrl) break;
    const n = new URL(nextUrl, startUrl);
    url = `${base.origin}${n.pathname}${n.search}`;
  }
  return items;
}

// Identity of one occurrence of a source event: the page, the day, and the start time when the
// feed gives one, including an explicit midnight. Missing times retain the old day key.
export const timeOf = occ => occ.timeStart || null;
export function occurrenceKey(url, occ) {
  const t = timeOf(occ);
  return `${sourceKey(url)}|${occ.dateStart}${t ? `|${t}` : ""}`;
}

// known: sourceKey -> day -> Set of "HH:MM" start times, or "all" for an all-day event.
// A timed occurrence is on the calendar when that page has an event that day at that time
// (or an all-day one); an untimed occurrence when that page has any event that day.
export function isOnCalendar(known, url, occ) {
  const times = known.get(sourceKey(url))?.get(occ.dateStart);
  if (!times) return false;
  const t = timeOf(occ);
  return !t || times.has(t) || times.has("all");
}

const pad = (n) => String(n).padStart(2, "0");
const ymdOf = (t) => `${t.year}-${pad(t.month)}-${pad(t.day)}`;
const hmOf = (t) => `${pad(t.hour)}:${pad(t.minute)}`;

const GENCAT_WEEKDAYS = ["diumenge", "dilluns", "dimarts", "dimecres", "dijous", "divendres", "dissabte"];
const GENCAT_MONTHS = ["gener", "febrer", "març", "abril", "maig", "juny", "juliol", "agost", "setembre", "octubre", "novembre", "desembre"];
const GENCAT_LIST_SEPARATOR = /\s*,\s*|\s+i\s+/i;
const GENCAT_TIME = /\d{1,2}(?:[.:]\d{2})?/;
const GENCAT_TIME_LIST = new RegExp(`^(${GENCAT_TIME.source}(?:(?:${GENCAT_LIST_SEPARATOR.source})${GENCAT_TIME.source})*)\\s+h\\b`, "i");
const GENCAT_DAY_GROUP = new RegExp(
  `^(?:(${GENCAT_WEEKDAYS.join("|")})\\s+)?(\\d{1,2}(?:(?:${GENCAT_LIST_SEPARATOR.source})\\d{1,2})*)(?!\\d)` +
  `(?:\\s+(?:de\\s+|d['’])(${GENCAT_MONTHS.join("|")})\\b)?(\\s*:)?`, "i",
);

function gencatTimes(list) {
  const times = [];
  for (const time of list.split(GENCAT_LIST_SEPARATOR)) {
    const [hour, minute = "00"] = time.split(/[.:]/);
    if (Number(hour) > 23 || Number(minute) > 59) return null;
    times.push(`${pad(hour)}:${minute}`);
  }
  return times;
}

// A group omits the year, and sometimes the month too. Its day must resolve uniquely in the span.
function gencatDay(day, month, start, end) {
  let date = null;
  for (let first = `${start.slice(0, 7)}-01`; first <= end; first = `${addDays(first, 32).slice(0, 7)}-01`) {
    if (month && first.slice(5, 7) !== month) continue;
    const candidate = `${first.slice(0, 7)}-${pad(day)}`;
    if (candidate < start || candidate > end || !real(candidate)) continue;
    if (date) return null;
    date = candidate;
  }
  return date;
}

const gencatSession = (dateStart, timeStart, dateEnd = dateStart) => ({ dateStart, timeStart, dateEnd, timeEnd: null });

function gencatSessions(horari, start, end) {
  const sessions = [];
  let rest = horari;
  while (rest) {
    const group = rest.match(GENCAT_DAY_GROUP);
    if (!group) break;
    const [, weekday, days, month, colon] = group;
    const afterGroup = rest.slice(group[0].length).trimStart();
    const timeList = afterGroup.match(GENCAT_TIME_LIST);
    if (!month && !colon) {
      // A time-like note can start with the same numbers as a day group.
      if (/^h\b/i.test(afterGroup)) break;
      // Bare day numbers can end the schedule or be followed by another group or a time.
      if (!weekday && afterGroup && !timeList && !GENCAT_DAY_GROUP.test(afterGroup)) break;
    }
    const times = timeList ? gencatTimes(timeList[1]) : [null];
    if (!times) return [];
    rest = timeList ? afterGroup.slice(timeList[0].length).trimStart() : afterGroup;

    const dayNumbers = days.split(GENCAT_LIST_SEPARATOR);
    const monthNumber = month ? pad(GENCAT_MONTHS.indexOf(month.toLowerCase()) + 1) : null;
    for (const day of dayNumbers) {
      const date = gencatDay(day, monthNumber, start, end);
      if (!date) return [];
      if (weekday && dayNumbers.length === 1 && GENCAT_WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()] !== weekday.toLowerCase()) return [];
      for (const time of times) sessions.push(gencatSession(date, time));
    }
  }
  return sessions;
}

export function gencatDates({ data_inici, data_fi, horari }) {
  const start = data_inici?.slice(0, 10);
  const end = data_fi?.slice(0, 10);
  if (!start || !end || !real(start) || !real(end) || start > end) return [];
  const schedule = (horari || "").trim();
  const sessions = gencatSessions(schedule, start, end);
  if (sessions.length >= 2 && sessions.some(d => d.dateStart === start) && sessions.some(d => d.dateStart === end))
    return sessions.sort((a, b) => (a.dateStart + (a.timeStart || "")).localeCompare(b.dateStart + (b.timeStart || "")));

  if (start === end) {
    const leading = schedule.match(GENCAT_TIME_LIST);
    const times = leading && gencatTimes(leading[1]);
    if (times) return times.sort().map(time => gencatSession(start, time));
  }
  return [gencatSession(start, null, end)];
}

// The open Agenda Cultural dataset lists a row for each venue. Group across all pages before
// dropping umbrella activities so a code that straddles a page boundary is still detected.
export async function readGencat(get, src, { from, to }) {
  const url = new URL(src.url);
  const limit = 1000;
  url.searchParams.set("$where", `comarca='${src.comarca}' AND data_fi >= '${from}T00:00:00' AND data_inici <= '${to}T23:59:59'`);
  url.searchParams.set("$order", "codi");
  url.searchParams.set("$limit", limit);
  const rowsByCode = new Map();
  const items = [];
  for (let page = 0; page < 5; page++) {
    url.searchParams.set("$offset", page * limit);
    let text;
    try {
      text = await get(url.href);
    } catch (err) {
      if (page === 0) throw err;
      items.pageError = String(err.message || err);
      break;
    }
    const rows = JSON.parse(text);
    if (!Array.isArray(rows)) throw new Error("Generalitat agenda response is not a JSON array");
    for (const row of rows) {
      if (!rowsByCode.has(row.codi)) rowsByCode.set(row.codi, []);
      rowsByCode.get(row.codi).push(row);
    }
    if (rows.length < limit) break;
  }

  const dropped = { multiVenue: 0, permanent: 0, nonPresencial: 0, unmappedTown: 0 };
  for (const [codi, rows] of rowsByCode) {
    const row = rows[0];
    const slug = row.municipi?.split("/").at(-1);
    const town = Object.hasOwn(src.towns, slug) ? src.towns[slug] : null;
    const reasons = {
      multiVenue: ["municipi", "espai", "adre_a"].some(field =>
        new Set(rows.map(r => foldText(r[field])).filter(Boolean)).size > 1),
      permanent: row.permanent === "Sí",
      nonPresencial: !row.modalitat?.includes("Presencial"),
      unmappedTown: !town,
    };
    const matched = Object.keys(reasons).filter(reason => reasons[reason]);
    if (matched.length) {
      for (const reason of matched) dropped[reason]++;
      continue;
    }
    items.push({
      title: row.denominaci,
      url: `https://${GENCAT_AGENDA_HOST}/ca/activitat.html/${codi}`,
      town,
      location: [row.espai, row.adre_a, town].filter(Boolean).join(", "),
      feedText: [row.subt_tol, row.descripcio, row.horari && `Horari: ${row.horari}`, row.entrades && `Entrades: ${row.entrades}`, row.gratuita && `Gratuïta: ${row.gratuita}`].filter(Boolean).join("\n"),
      dates: gencatDates(row),
    });
  }
  items.dropped = dropped;
  return items;
}

const UNBROWSER_ENDPOINT = "https://api.unbrowser.ai/v1/browse";
const unbrowserError = error => [error?.code, error?.message].filter(Boolean).join(": ");

export async function unbrowserPost(url, body) {
  const key = process.env.UNBROWSER_API_KEY;
  if (!key) throw new Error("UNBROWSER_API_KEY is not set");
  const response = await fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(120_000),
  });
  if (!response.ok) {
    const text = await response.text().catch(() => "");
    let reason = text.trim();
    try { reason = unbrowserError(JSON.parse(text)?.error); } catch { /* The error body may be plain text. */ }
    throw new Error(`HTTP ${response.status}: ${reason || response.statusText || "Unbrowser request failed"}`);
  }
  return response.json();
}

const unbrowserSchema = (today, withTown = false) => ({
  type: "object",
  properties: {
    events: {
      type: "array",
      description: "Every event listed on this agenda page, in page order",
      items: {
        type: "object",
        properties: {
          title: { type: "string" },
          url: { type: "string", description: "Link to the event's own page, as written in the page" },
          dateStart: { type: "string", description: `First day, YYYY-MM-DD (the listing shows upcoming events; today is ${today})` },
          timeStart: { type: "string", description: "Start time HH:MM in 24h, if shown" },
          dateEnd: { type: "string", description: "Last day YYYY-MM-DD, if it spans days" },
          timeEnd: { type: "string", description: "End time HH:MM, if shown" },
          location: { type: "string", description: withTown ? "Venue or address, then the town, as shown" : "Venue or address, if shown" },
        },
        required: ["title", "url", "dateStart"],
      },
    },
  },
  required: ["events"],
});

function unbrowserEvents(json) {
  if (json?.success === false) throw new Error(unbrowserError(json.error) || "Unbrowser returned success: false");
  const contents = [json?.data?.content, json?.content];
  for (const content of contents) {
    if (Array.isArray(content?.extracted?.events)) return content.extracted.events;
  }
  const meta = contents.map(content => content?.extractedMeta).find(meta => meta?.reason || meta?.fieldsMissing?.length);
  const missing = Array.isArray(meta?.fieldsMissing) ? meta.fieldsMissing.join(", ") : meta?.fieldsMissing;
  const reason = [meta?.reason, missing && `fields missing: ${missing}`].filter(Boolean).join("; ");
  throw new Error(`Unbrowser response has no extracted.events array${reason ? `: ${reason}` : ""}`);
}

const unbrowserDate = date => typeof date === "string" && DATE.test(date) && real(date);
function unbrowserTime(time) {
  if (typeof time !== "string" || !/^(?:\d{1,2}:|\d{2}\.)\d{2}$/.test(time)) return null;
  const [hour, minute] = time.split(/[.:]/);
  return Number(hour) <= 23 && Number(minute) <= 59 ? `${pad(hour)}:${minute}` : null;
}

// Town of a listing's location: the entry of towns ("Name" or "Alias:Name", as TOWNS in
// public/index.html) whose name or alias ends the location, compared without accents or case; failing
// that, the one named last anywhere in it. null when none is named.
const foldText = t => String(t ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[’`]/g, "'").toLowerCase().trim();
// When the location is a comma list ("Venue, Street 5, 08400 Town, Barcelona"), only its last part
// that isn't a province, region, country or bare postcode is read, so a street or venue named after one
// of our towns doesn't place an event that is in another municipality.
const PLACE_TAIL = /^(\d{5}|barcelona|provincia de barcelona|catalunya|catalonia|cataluna|spain|espanya|espana|valles oriental|el valles oriental|valles occidental)$/;
export function townIn(location, towns) {
  let loc = foldText(location).replace(/[\s.,;)]+$/, "");
  if (!loc) return null;
  if (loc.includes(",")) {
    const parts = loc.split(",").map(p => p.trim()).filter(Boolean);
    while (parts.length > 1 && PLACE_TAIL.test(parts.at(-1))) parts.pop();
    loc = parts.at(-1);
  }
  // Without a comma, the last postcode separates the street from the municipality.
  loc = loc.split(/\b\d{5}\b/).at(-1).trim() || loc;
  let best = null;
  for (const entry of towns) {
    const [alias, name = alias] = String(entry).split(":");
    const a = foldText(alias);
    const re = new RegExp(`(^|[^a-z0-9'])${a.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![a-z0-9])`, "g");
    let m, at = -1;
    while ((m = re.exec(loc))) at = m.index + m[1].length;
    if (at < 0) continue;
    const end = at + a.length === loc.length;
    // Prefer a name that ends the location, then the one named last, then the longer name.
    const rank = [end ? 1 : 0, at, a.length];
    if (!best || rank[0] > best.rank[0] || (rank[0] === best.rank[0] && (rank[1] > best.rank[1] || (rank[1] === best.rank[1] && rank[2] > best.rank[2])))) best = { name, rank };
  }
  return best ? best.name : null;
}

// RSS of a venue's WordPress blog where each post announces one event and gives its date only in
// the post text, in Catalan ("11 de desembre de 2026 | 20.00h"; pubDate is when it was posted).
// The first such date in the title, description or content is the event's day; a time written
// right after it ("20.00h", "a les 18:30 h") is its start. A post with no such date is dropped
// (items.dropped.noDate). Every event is at src.venue in src.town.
const RSS_TEXT_DATE = new RegExp(`(\\d{1,2})\\s+d(?:e\\s+|['’]\\s*)(${GENCAT_MONTHS.join("|")})(?:\\s+de)?\\s+(\\d{4})`, "i");
const RSS_TEXT_TIME = /^[^\d]{0,24}?(\d{1,2})[.:](\d{2})\s*h?/i;
export function rssTextDate(text) {
  const m = String(text).match(RSS_TEXT_DATE);
  if (!m) return null;
  const month = GENCAT_MONTHS.indexOf(m[2].toLowerCase()) + 1;
  const dateStart = `${m[3]}-${pad(month)}-${pad(m[1])}`;
  if (!real(dateStart)) return null;
  const after = String(text).slice(m.index + m[0].length)
    .replace(/\d+(?:[.,]\d+)?\s*(?:€|eur(?:os?)?\b)|(?:€|\beur(?:os?)?\b)\s*\d+(?:[.,]\d+)?/gi, " ");
  const t = after.match(RSS_TEXT_TIME);
  const timeStart = t && Number(t[1]) <= 23 && Number(t[2]) <= 59 ? `${pad(t[1])}:${t[2]}` : null;
  return { dateStart, timeStart, dateEnd: dateStart, timeEnd: null };
}
export function parseTextDatedRss(xml, src) {
  const items = [];
  const dropped = { noDate: 0 };
  items.dropped = dropped;
  const location = [src.venue, src.town].filter(Boolean).join(", ");
  for (const m of String(xml).matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const it = m[1];
    const title = tag(it, "title").replace(/\s+/g, " ");
    const url = fixScheme(tag(it, "link"));
    const body = htmlToText(`<body>${tag(it, "content:encoded") || tag(it, "description")}</body>`, src.url);
    const date = rssTextDate(`${title}\n${body}`);
    if (!date) { dropped.noDate++; continue; }
    items.push({ title, url, town: src.town, location, feedText: body.slice(0, 2000), dates: [date] });
  }
  return items;
}

// Keep earlier items after a later page fails. Only stop for dates when the entire page's valid
// events start beyond the window, since an older event may still be ongoing.
export async function readUnbrowser(post, src, { from, to, today }) {
  const options = { outputSchema: unbrowserSchema(today, Boolean(src.towns?.length)), extractionMode: "llm", maxChars: src.maxChars ?? 100_000 };
  const hostOf = url => url.host.replace(/^www\./, "");
  const host = hostOf(new URL(src.url));
  const maxPages = src.pageUrl?.includes("{page}") && src.maxPages > 1 ? src.maxPages : 1;
  const firstPage = src.firstPage ?? 1;
  const items = [];
  const towns = Array.isArray(src.towns) && src.towns.length ? src.towns : null;
  const dropped = { noUrl: 0, offHost: 0, badDate: 0, noTitle: 0, ...(towns ? { offTown: 0 } : {}) };
  items.dropped = dropped;
  const seen = new Set();
  for (let page = 0; page < maxPages; page++) {
    const pageUrl = page === 0 ? src.url : src.pageUrl.replaceAll("{page}", firstPage + page - 1);
    let events;
    try {
      events = unbrowserEvents(await post(UNBROWSER_ENDPOINT, { url: pageUrl, options }));
    } catch (err) {
      const message = `${pageUrl}: ${err?.message || err}`;
      if (page === 0) throw new Error(message, { cause: err });
      items.pageError = message;
      break;
    }
    if (!events.length) break;

    let valid = 0;
    let afterWindow = 0;
    for (const event of events) {
      const link = typeof event?.url === "string" ? event.url.trim() : "";
      if (!link) { dropped.noUrl++; continue; }
      let url;
      try { url = new URL(link, pageUrl); } catch { dropped.offHost++; continue; }
      if (!/^https?:$/.test(url.protocol) || hostOf(url) !== host) { dropped.offHost++; continue; }

      const dateStart = event.dateStart;
      const dateEnd = (typeof event.dateEnd === "string" && !event.dateEnd.trim() ? dateStart : event.dateEnd) ?? dateStart;
      if (!unbrowserDate(dateStart) || !unbrowserDate(dateEnd) || dateEnd < dateStart) { dropped.badDate++; continue; }

      const title = typeof event.title === "string" ? event.title.trim().replace(/\s+/g, " ") : "";
      if (!title) { dropped.noTitle++; continue; }
      valid++;
      if (dateStart > to) afterWindow++;

      const timeStart = unbrowserTime(event.timeStart);
      const timeEnd = unbrowserTime(event.timeEnd);
      const date = { dateStart, timeStart, dateEnd, timeEnd };
      if (!inCollectWindow(date, from, to)) continue;
      const key = `${normUrl(url.href)}|${dateStart}|${timeStart ?? ""}`;
      if (seen.has(key)) continue;

      const venue = typeof event.location === "string" ? event.location.trim().replace(/\s+/g, " ") : "";
      // A listing that covers several towns (src.towns) names each event's town in its location;
      // an event in a town outside that list is dropped.
      const town = towns ? townIn(venue, towns) : src.town;
      if (!town) { dropped.offTown++; continue; }
      seen.add(key);
      const location = venue.endsWith(town) ? venue : [venue, town].filter(Boolean).join(", ");
      const start = [dateStart, timeStart].filter(Boolean).join(" ");
      const end = [dateEnd !== dateStart ? dateEnd : null, timeEnd].filter(Boolean).join(" ");
      const feedText = `Listing: ${title} — ${start}${end ? ` to ${end}` : ""} — ${location}`;
      items.push({ title, url: url.href, town, location, feedText, dates: [date] });
    }
    if (valid && afterWindow === valid) break;
  }
  return items;
}

// iCal feed (Tagamanent's WordPress Events Calendar). Times are converted to La Garriga time: a UTC
// time, or one in a zone the feed itself defines (withFeedZones), is an instant, shown as the wall time
// Europe/Madrid has then (Intl, not a VTIMEZONE, so it never depends on a zone another feed left in
// ical.js's process-wide registry). A floating time, or one in a zone the feed does not define, keeps
// the wall time it was written with.
const madridParts = new Intl.DateTimeFormat("en-CA", {
  timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});
export function parseIcalFeed(text, { from, to, baseUrl = "https://tagamanent.cat/" }) {
  return withFeedZones(text, (comp, feedZones) => {
    const local = (t) => {
      const id = t.zone && t.zone.tzid;
      if (t.isDate || !(id === "UTC" || feedZones.has(id))) return { ymd: ymdOf(t), hm: t.isDate ? null : hmOf(t), isDate: t.isDate };
      const p = Object.fromEntries(madridParts.formatToParts(t.toJSDate()).map(x => [x.type, x.value]));
      return { ymd: `${p.year}-${p.month}-${p.day}`, hm: `${p.hour}:${p.minute}`, isDate: false };
    };
    const items = [];
    // Madrid midnight falls on the preceding UTC date in both seasons.
    const earliest = Date.parse(from + "T00:00:00Z") - 864e5;
    // Bound traversal in the iterator's instant order. Mixed floating and
    // zoned dates can have different local days in that order. Apply the
    // actual inclusive Madrid window below, after converting each slot.
    const cutoff = Date.parse(to + "T00:00:00Z") + 2 * 864e5;
    for (const {master, exceptions} of feedGroups(comp)) {
      for (const {item: ev, start, end} of occurrences(master, exceptions, t => t.toJSDate().getTime() >= cutoff, earliest)) {
        const s = local(start);
        const e = end ? local(end) : s;
        const dateStart = s.ymd;
        // DTEND of an all-day event is the day after the last day.
        const dateEnd = e.isDate ? addDays(e.ymd, -1) : e.ymd;
        const date = { dateStart, timeStart: s.hm, dateEnd: dateEnd < dateStart ? dateStart : dateEnd, timeEnd: e.hm };
        if (!inCollectWindow(date, from, to)) continue;
        items.push({
          title: decodeEntities(ev.summary || master?.summary || ""),
          url: fixScheme(ev.component.getFirstPropertyValue("url") || master?.component.getFirstPropertyValue("url") || ""),
          feedText: htmlToText(`<body>${ev.description || master?.description || ""}</body>`, baseUrl),
          location: decodeEntities((ev.component.hasProperty("location") ? ev.location : master?.location) || ""),
          dates: [date],
        });
      }
    }
    return items;
  });
}

// ---- Draft format check (FORMAT.md) -------------------------------------------------

const BLOCKS = ["en", "ca", "es", "links", "meta"];
const LINK_KEYS = new Set(["web", "tickets", "info"]);
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DATETIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00$/;
// True when a YYYY-MM-DD or YYYY-MM-DDTHH:MM:00 string names a real day and clock time.
const real = (s) => {
  const t = Date.parse((s.length === 10 ? s + "T00:00:00" : s) + "Z");
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, s.length) === s;
};

// Modern Madrid is one or two hours ahead of UTC. Round-trip both
// possibilities so the missing hour in March fails and either autumn
// occurrence is accepted, regardless of the machine's local time zone.
function madridInstant(local) {
  const ms = Date.parse(local + "Z");
  for (const hours of [2, 1]) {
    const instant = new Date(ms - hours * 3600000);
    if (madridClock(instant) === local) return instant;
  }
  return null;
}
function madridClock(instant) {
  const p = Object.fromEntries(madridParts.formatToParts(instant).map(x => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:00`;
}
export const validMadridTime = local => real(local) && !!madridInstant(local);

// Returns a list of problems with a draft event, empty when it is fine.
// cand is the collected candidate the draft was written from; today is YYYY-MM-DD.
export function checkDraft(ev, cand, today) {
  const p = [];
  const submission = cand?.kind === "submission";
  const str = (k) => typeof ev?.[k] === "string";
  for (const k of ["summary", "location", "description", "startTime", "endTime"]) if (!str(k)) p.push(`${k} missing`);
  if (p.length) return p;
  if (typeof ev.allDay !== "boolean") p.push("allDay must be true or false");

  const all = [ev.summary, ev.location, ev.description].join("\n");
  if (/[\u{10000}-\u{10FFFF}]/u.test(all)) p.push("contains emoji or other characters outside the basic plane");
  if (/<\/?[a-z][^>]*>/i.test(all)) p.push("contains HTML");

  const parts = ev.summary.split(" | ");
  if (parts.length !== 3 || parts.some((x) => !x.trim() || x !== x.trim()))
    p.push('summary must be "English | Català | Español": three non-empty parts separated by " | "');
  if (/\n/.test(ev.summary)) p.push("summary has a line break");

  if (/\n/.test(ev.location)) p.push("location has a line break");
  const endsWithTown = submission
    ? ev.location.endsWith(cand.town)
    : ev.location.toLowerCase().endsWith(cand?.town?.toLowerCase() || "");
  if (!endsWithTown)
    p.push(`location must end with the town name "${cand.town}"`);

  // Description blocks in order, each a line of its own.
  const lines = ev.description.split("\n");
  const heads = lines.map((l, i) => [l.trim(), i]).filter(([l]) => /^\[[a-z]+\]$/.test(l));
  const names = heads.map(([l]) => l.slice(1, -1));
  if (names.join(",") !== BLOCKS.join(",")) p.push(`description blocks must be [en] [ca] [es] [links] [meta] in that order, found ${names.map((n) => `[${n}]`).join(" ") || "none"}`);
  else {
    const body = (name) => {
      const i = names.indexOf(name);
      const startLine = heads[i][1] + 1;
      const endLine = i + 1 < heads.length ? heads[i + 1][1] : lines.length;
      return lines.slice(startLine, endLine).map((l) => l.trim()).filter(Boolean);
    };
    for (const l of ["en", "ca", "es"]) if (!body(l).length) p.push(`[${l}] block is empty`);
    const seen = new Set();
    let web;
    for (const l of body("links")) {
      const m = l.match(/^([a-z]+): (\S.*)$/);
      if (!m || !LINK_KEYS.has(m[1])) { p.push(`[links] line "${l}" must be "web: ", "tickets: " or "info: " then a value`); continue; }
      if (seen.has(m[1])) p.push(`[links] has "${m[1]}" twice`);
      seen.add(m[1]);
      if (m[1] === "web") web = m[2];
      if (m[1] !== "info" && !/^https?:\/\/\S+$/i.test(m[2])) p.push(`[links] ${m[1]} must be one URL`);
    }
    if (submission) {
      if (cand.url && web !== cand.url) p.push(`[links] web must be the submitted URL ${cand.url}`);
      if (!cand.url && web) p.push("[links] web must be omitted when the submission has no link");
    }
    const metaLines = body("meta");
    const meta = {};
    for (const m of metaLines.map((l) => l.match(/^([a-z]+): (.*)$/)).filter(Boolean)) {
      if (Object.hasOwn(meta, m[1])) p.push(`[meta] has "${m[1]}" twice`);
      meta[m[1]] = m[2].trim();
    }
    // One source line, read the same way here and by the calendar index (readCalendar's sourceOf).
    if (metaLines.filter((l) => /^source\s*:/i.test(l)).length > 1) p.push("[meta] has more than one source line");
    else if (meta.source && sourceOf(ev.description) !== meta.source) p.push("[meta] source must be one value on a \"source: \" line");
    const form = submission && typeof cand.submission?.idempotencyId === "string" ? formKeyOf(cand.submission.idempotencyId) : null;
    // What the calendar index reads (formOf) must be the expected value, null included: a stray form
    // line it would pick up (an indented [meta] header, a form line in another block) is refused.
    if (metaLines.filter((l) => /^form\s*:/i.test(l)).length > (form ? 1 : 0) || (meta.form ?? null) !== form || formOf(ev.description) !== form)
      p.push(form ? `[meta] form must be ${form}, once` : "[meta] form must be omitted (only a submission with a form key has one)");
    if (!meta.source) p.push("[meta] source missing");
    else if (submission && meta.source !== `submission:${cand.id}`) p.push(`[meta] source must be submission:${cand.id}`);
    else if (!submission && cand && normUrl(meta.source) !== normUrl(cand.url)) p.push(`[meta] source must be the candidate URL ${cand.url}`);
    if (meta.added !== today) p.push(`[meta] added must be ${today}`);
  }

  if (submission && cand.sameDayOnCalendar?.some(e => e.source === `submission:${cand.id}`))
    p.push("this submission is already on the calendar");
  // An edit of a submission that is already published, possibly on another day (the edit moved the
  // date), or a copy of the same form from another IP whose twin is published: adding it would list
  // the event twice. The drafter skips it, naming the change.
  for (const e of submission && Array.isArray(cand.revisedOnCalendar) ? cand.revisedOnCalendar : [])
    p.push(`an earlier version or copy of this submission (${e.source}) is already on the calendar on ${e.day}`);

  // Keep explicit midnight starts and respect the submitted end time on timed events.
  if (ev.allDay) {
    if (!DATE.test(ev.startTime) || !DATE.test(ev.endTime)) p.push("allDay events take startTime and endTime as YYYY-MM-DD");
  } else if (!DATETIME.test(ev.startTime) || !DATETIME.test(ev.endTime)) p.push("timed events take startTime and endTime as YYYY-MM-DDTHH:MM:00 (La Garriga time, no offset)");
  if (!p.some((x) => x.includes("startTime")))
    for (const k of ["startTime", "endTime"]) if (!(ev.allDay ? real(ev[k]) : validMadridTime(ev[k]))) p.push(`${k} ${ev[k]} is not a real date and time`);
  if (!p.some((x) => x.includes("startTime") || x.includes("endTime"))) {
    if (ev.allDay ? ev.endTime <= ev.startTime : ev.endTime < ev.startTime) p.push("endTime is before startTime (all-day endTime is the day after the last day)");
    const d = cand?.date;
    const sd = ev.startTime.slice(0, 10);
    const lastDay = ev.allDay ? addDays(ev.endTime, -1) : ev.endTime.slice(0, 10);
    if (cand) {
      if (sd !== d.dateStart) p.push(`start date must be ${d.dateStart}, the date the source publishes`);
      const hasStart = d.timeStart && (submission || !ev.allDay);
      if (hasStart && ev.startTime.slice(11, 16) !== d.timeStart)
        p.push(`start time must be ${d.timeStart}, the time the source provides`);
      if (submission && d.timeEnd && !ev.allDay && ev.endTime.slice(11, 16) !== d.timeEnd)
        p.push(`end time must be ${d.timeEnd}, the time the visitor submitted`);
      if (lastDay > d.dateEnd) p.push(`event runs past ${d.dateEnd}, the last date the source publishes`);
    }
    if (sd < today) {
      const ongoing = !submission && sd === d?.dateStart && d.dateEnd >= today;
      if (!ongoing) p.push("event starts in the past");
      else if (lastDay < today) p.push("event has already ended");
    }
  }
  return p;
}

// Match any corresponding title translation on the same local start date. Normalized titles match
// when their word sets overlap by at least 80% (Jaccard), or when the shorter title appears whole in
// the longer one and has at least 3 words and 60% of the longer one's words. A short title alone
// ("Concert" in "Concert de Nadal") is not enough. Two timed events with different explicit start
// times are different sessions, whatever their titles; an all-day start (a bare date) has no time.
export function sameEvent(a, b) {
  // Older receipts carry no municipality. Keep their conservative title check.
  if (a.town && b.town && foldText(a.town) !== foldText(b.town)) return false;
  if (a.startTime.slice(0, 10) !== b.startTime.slice(0, 10)) return false;
  if (a.startTime.length > 10 && b.startTime.length > 10 && a.startTime.slice(11, 16) !== b.startTime.slice(11, 16)) return false;
  const parts = summary => summary.split("|").map(title => title.toLowerCase().normalize("NFD")
    .replace(/\p{M}/gu, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim());
  const other = parts(b.summary);
  return parts(a.summary).some((title, i) => {
    const match = other[i];
    if (!title || !match) return false;
    const [shorter, longer] = title.length <= match.length ? [title, match] : [match, title];
    const shortCount = shorter.split(" ").length;
    if (` ${longer} `.includes(` ${shorter} `) && shortCount >= 3 &&
        shortCount >= 0.6 * longer.split(" ").length) return true;
    const tokens = new Set(title.split(" "));
    const matchTokens = new Set(match.split(" "));
    const shared = [...tokens].filter(token => matchTokens.has(token)).length;
    return shared / (tokens.size + matchTokens.size - shared) >= 0.8;
  });
}

// The fields of a draft that the reviewer approves; its hash ties a review to one exact draft.
export function draftFingerprint(ev) {
  const keys = ["summary", "location", "description", "startTime", "endTime", "allDay"];
  return sha256(JSON.stringify(keys.map((k) => ev?.[k] ?? null)));
}

// Arguments for the Google Calendar connector's create_event. A timed event whose source gives no end
// is drafted with endTime == startTime; the connector refuses that, so it gets a 1-minute length,
// which the site shows as "no end time" (public/index.html).
export function createArgs(ev) {
  const a = {
    calendarId: CALENDAR_ID,
    summary: ev.summary,
    location: ev.location,
    description: ev.description,
    timeZone: TZ,
    notificationLevel: "NONE",
    useDefaultReminders: false,
  };
  if (ev.allDay) Object.assign(a, { allDay: true, startTime: `${ev.startTime}T00:00:00`, endTime: `${ev.endTime}T00:00:00` });
  else {
    let end = ev.endTime;
    if (end === ev.startTime) {
      // A wall-clock minute can land in the spring gap. Prefer the
      // next wall minute in autumn so the end never precedes the start.
      end = new Date(Date.parse(ev.startTime + "Z") + 60000).toISOString().slice(0, 19);
      if (!validMadridTime(end)) end = madridClock(new Date(madridInstant(ev.startTime).getTime() + 60000));
    }
    Object.assign(a, { startTime: ev.startTime, endTime: end });
  }
  return a;
}
