// Step 1 of the daily ingester: read every town-hall agenda in sources.json,
// keep events that start in the next WINDOW_DAYS days and are not on the
// calendar yet (same source URL and start date), fetch each one's page, and
// write the candidates for the drafter.
//
//   node ingest/collect.mjs [--max N] [--out DIR] [--skips FILE]
//
// --skips names a JSON file of "<sourceKey>|<date>" keys the drafter already
// judged not to belong on the calendar (gate.mjs summary writes new ones).
// Writes DIR/candidates.json (default DIR: ingest/work/<today>). Exits 1 if the
// calendar itself cannot be read, since without it duplicates cannot be ruled out.
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { parseIcs } from "../api/events.js";
import { CALENDAR_ID, todayMadrid, addDays, parseRss, parseIcalFeed, htmlToText, sourceKey, sha256 } from "./lib.mjs";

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
const outDir = path.resolve(opt("--out", path.join(HERE, "work", today)));
const to = addDays(today, WINDOW_DAYS);
const skipsFile = opt("--skips", null);

async function get(url) {
  const r = await fetch(url, { headers: { "user-agent": UA }, signal: AbortSignal.timeout(25000), redirect: "follow" });
  if (!r.ok) throw new Error(`${url} answered ${r.status}`);
  return r.text();
}

async function readSource(src) {
  if (src.type === "ical") return parseIcalFeed(await get(src.url), { from: today, to });
  const items = [];
  let url = src.url;
  for (let page = 0; url && page < MAX_PAGES; page++) {
    let got, nextUrl;
    try {
      ({ items: got, nextUrl } = parseRss(await get(url)));
    } catch (err) {
      if (page === 0) throw err;
      items.pageError = String(err.message || err); // keep what the earlier pages gave
      break;
    }
    items.push(...got);
    // The feed is newest-published first, not by date; stop when a page has nothing upcoming.
    if (!got.some((it) => it.dates.some((d) => d.dateEnd >= today))) break;
    // Some feeds name another host in their next link (La Garriga's points at a host
    // whose feed 404s); ask the host we started on for the next page.
    if (nextUrl) {
      const n = new URL(nextUrl, src.url);
      const base = new URL(src.url);
      nextUrl = `${base.origin}${n.pathname}${n.search}`;
    }
    url = nextUrl;
  }
  return items;
}

async function main() {
  const { sources } = JSON.parse(await readFile(path.join(HERE, "sources.json"), "utf8"));
  const skips = skipsFile ? JSON.parse(await readFile(skipsFile, "utf8")) : {};

  // What is on the calendar already: source URL -> start dates, and titles by day.
  const feed = await get(`https://calendar.google.com/calendar/ical/${encodeURIComponent(CALENDAR_ID)}/public/basic.ics`);
  if (!feed.includes("BEGIN:VCALENDAR")) throw new Error("calendar feed is not iCal");
  const existing = parseIcs(feed, new Date(today + "T12:00:00Z"));
  const known = new Map();
  const byDay = new Map();
  for (const e of existing) {
    const day = e.allDay ? e.start : new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid" }).format(new Date(e.start));
    const src = (e.description.match(/^\s*source:\s*(\S+)/m) || [])[1];
    if (src) {
      const k = sourceKey(src);
      if (!known.has(k)) known.set(k, new Set());
      known.get(k).add(day);
    }
    if (!byDay.has(day)) byDay.set(day, []);
    byDay.get(day).push({ title: e.title, location: e.location, source: src || null });
  }

  const report = { today, window: [today, to], calendarEvents: existing.length, sources: [], candidates: 0, skippedKnown: 0, skippedBefore: 0, overCap: 0 };
  const cands = [];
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
    const seenHere = new Set();
    for (const it of items) {
      if (!it.url || !it.title) continue;
      let n = 0;
      for (const d of it.dates) {
        if (d.dateStart < today || d.dateStart > to) continue;
        const key = `${sourceKey(it.url)}|${d.dateStart}`;
        if (seenHere.has(key)) continue;
        seenHere.add(key);
        row.upcoming++;
        if (known.get(sourceKey(it.url))?.has(d.dateStart)) { report.skippedKnown++; continue; }
        if (skips[key]) { report.skippedBefore++; continue; }
        if (++n > PER_URL) continue;
        cands.push({
          id: `${d.dateStart}-${sha256(key).slice(0, 8)}`,
          town: src.town,
          url: it.url,
          feedTitle: it.title,
          feedLocation: it.location,
          feedText: it.feedText,
          date: d,
          otherDates: it.dates.filter((x) => x !== d).map((x) => x.dateStart),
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
