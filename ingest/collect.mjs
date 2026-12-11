// Step 1 of the daily ingester: read every town-hall agenda in sources.json,
// keep event occurrences that start in the next WINDOW_DAYS days and are not on
// the calendar yet (same source page, day and start time), fetch each one's page,
// and write the candidates for the drafter.
//
//   node ingest/collect.mjs [--max N] [--out DIR] [--skips FILE]
//
// --skips names a JSON file of occurrence keys ("<sourceKey>|<date>[|<HH:MM>]") the
// drafter already judged not to belong on the calendar (gate.mjs summary writes new
// ones; a day key also covers every session that day). Writes DIR/candidates.json
// (default DIR: ingest/work/<today>-<HHMMSS>, new for every run; an existing run
// directory is refused). Exits 1 if the calendar itself cannot be read, since
// without it duplicates cannot be ruled out.
import { readFile, writeFile, mkdir, access } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { parseIcs } from "../api/events.js";
import { CALENDAR_ID, TZ, todayMadrid, addDays, readRssPages, parseIcalFeed, htmlToText, sourceKey, sha256, occurrenceKey, isOnCalendar } from "./lib.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WINDOW_DAYS = 45;
const MAX_PAGES = 8; // feed pages per source
const PER_URL = 6; // occurrences of one event page per run
const UA = "AgendaLaGarriga-ingester (+https://agendalagarriga.org)";

const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : def;
};
const today = todayMadrid();
const maxCandidates = Number(opt("--max", 30));
const clock = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).format(new Date()).replaceAll(":", "");
const outDir = path.resolve(opt("--out", path.join(HERE, "work", `${today}-${clock}`)));
const to = addDays(today, WINDOW_DAYS);
const skipsFile = opt("--skips", null);

async function get(url) {
  const r = await fetch(url, { headers: { "user-agent": UA }, signal: AbortSignal.timeout(25000), redirect: "follow" });
  if (!r.ok) throw new Error(`${url} answered ${r.status}`);
  return r.text();
}

async function readSource(src) {
  if (src.type === "ical") return parseIcalFeed(await get(src.url), { from: today, to });
  return readRssPages(get, src.url, MAX_PAGES);
}

async function main() {
  if (await access(path.join(outDir, "candidates.json")).then(() => true, () => false))
    throw new Error(`${outDir} already holds a run; give another --out`);
  const { sources } = JSON.parse(await readFile(path.join(HERE, "sources.json"), "utf8"));
  const skips = skipsFile ? JSON.parse(await readFile(skipsFile, "utf8")) : {};

  // What is on the calendar already: source page -> day -> start times, and titles by day.
  const feed = await get(`https://calendar.google.com/calendar/ical/${encodeURIComponent(CALENDAR_ID)}/public/basic.ics`);
  if (!feed.includes("BEGIN:VCALENDAR")) throw new Error("calendar feed is not iCal");
  const existing = parseIcs(feed, new Date(today + "T12:00:00Z"));
  const known = new Map();
  const byDay = new Map();
  const hm = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  for (const e of existing) {
    const day = e.allDay ? e.start : new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date(e.start));
    const src = (e.description.match(/^\s*source:\s*(\S+)/m) || [])[1];
    if (src) {
      const k = sourceKey(src);
      if (!known.has(k)) known.set(k, new Map());
      if (!known.get(k).has(day)) known.get(k).set(day, new Set());
      known.get(k).get(day).add(e.allDay ? "all" : hm.format(new Date(e.start)));
    }
    if (!byDay.has(day)) byDay.set(day, []);
    byDay.get(day).push({ title: e.title, location: e.location, source: src || null });
  }

  const report = { today, window: [today, to], calendarEvents: existing.length, sources: [], candidates: 0, skippedKnown: 0, skippedBefore: 0, overCap: 0 };
  const cands = [];
  const seen = new Set(); // occurrence keys, across all sources: one occurrence may be in two feeds
  const perPage = new Map(); // sourceKey -> occurrences taken this run
  for (const src of sources) {
    const row = { town: src.town, url: src.url, items: 0, upcoming: 0, error: null };
    report.sources.push(row);
    let items;
    try {
      items = await readSource(src);
    } catch (err) {
      row.error = String(err.message || err);
      continue;
    }
    row.items = items.length;
    if (items.pageError) row.error = `later page failed: ${items.pageError}`;
    for (const it of items) {
      if (!it.url || !it.title) continue;
      for (const d of it.dates) {
        if (d.dateStart < today || d.dateStart > to) continue;
        const key = occurrenceKey(it.url, d);
        if (seen.has(key)) continue;
        seen.add(key);
        row.upcoming++;
        if (isOnCalendar(known, it.url, d)) { report.skippedKnown++; continue; }
        if (skips[key] || skips[`${sourceKey(it.url)}|${d.dateStart}`]) { report.skippedBefore++; continue; }
        const n = (perPage.get(sourceKey(it.url)) || 0) + 1;
        perPage.set(sourceKey(it.url), n);
        if (n > PER_URL) continue;
        cands.push({
          id: `${d.dateStart}-${sha256(key).slice(0, 8)}`,
          key,
          town: src.town,
          url: it.url,
          feedTitle: it.title,
          feedLocation: it.location,
          feedText: it.feedText,
          date: d,
          otherDates: it.dates.filter((x) => x !== d).map((x) => (x.timeStart ? `${x.dateStart} ${x.timeStart}` : x.dateStart)),
          sameDayOnCalendar: byDay.get(d.dateStart) || [],
        });
      }
    }
  }

  cands.sort((a, b) => (a.date.dateStart + (a.date.timeStart || "")).localeCompare(b.date.dateStart + (b.date.timeStart || "")));
  report.overCap = Math.max(0, cands.length - maxCandidates);
  const picked = cands.slice(0, maxCandidates);

  // Fetch each candidate's page; a page that cannot be read is kept with its error so the drafter skips it.
  const pool = 4;
  let i = 0;
  await Promise.all(Array.from({ length: pool }, async () => {
    while (i < picked.length) {
      const c = picked[i++];
      try {
        c.pageText = htmlToText(await get(c.url), c.url).slice(0, 8000);
      } catch (err) {
        c.pageError = String(err.message || err);
      }
    }
  }));

  report.candidates = picked.length;
  await mkdir(outDir, { recursive: true });
  await writeFile(path.join(outDir, "candidates.json"), JSON.stringify({ report, candidates: picked }, null, 2));
  // One file per candidate, for the drafter and reviewer sub-agents.
  await mkdir(path.join(outDir, "candidates"), { recursive: true });
  await mkdir(path.join(outDir, "drafts"), { recursive: true });
  await mkdir(path.join(outDir, "reviews"), { recursive: true });
  for (const c of picked) await writeFile(path.join(outDir, "candidates", `${c.id}.json`), JSON.stringify(c, null, 2));
  console.log(JSON.stringify(report, null, 2));
  console.log(`\n${picked.length} candidates written to ${path.join(outDir, "candidates.json")}`);
}

main().catch((err) => {
  console.error("collect failed:", err.message || err);
  process.exit(1);
});
