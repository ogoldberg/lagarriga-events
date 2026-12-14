// Step 1 of the daily ingester: read every agenda in sources.json,
// keep event occurrences that overlap the window from today through WINDOW_DAYS days ahead and are not on
// the calendar yet (same source page, day and start time), fetch each one's page,
// and write the candidates for the drafter.
//
//   node ingest/collect.mjs [--max N] [--out DIR] [--skips FILE]
//
// --skips names a JSON file of occurrence keys ("<sourceKey>|<date>[|<HH:MM>]") the
// drafter already judged not to belong on the calendar (gate.mjs summary writes new
// ones; a day key also covers every session that day). Writes DIR/candidates.json
// (DIR: the run directory `gate.mjs new-run` allocated; by default a new one under
// ingest/work; a directory that already holds candidates.json is refused, atomically).
// Exits 1 if the calendar itself cannot be read, since without it duplicates cannot
// be ruled out.
//
// Receipts on DIR/issued.json (this run's copy of the issued ledger, from `skips.sh issued-load`): a
// create an earlier run recorded counts as on the calendar even when the feed does not show it yet.
// Receipts both past their day and more than RECEIPT_DAYS old are pruned from DIR/issued.json (never because this
// calendar read shows them: the submission pull and the gate still need them if a later read lags);
// the run's next issued-save stores that.
import { readFile, writeFile, mkdir, access } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { todayMadrid, addDays, newRunDir, readRssPages, readGencat, readUnbrowser, unbrowserPost, parseIcalFeed, parseTextDatedRss, townIn, getText, readCalendar, addPageEvidence, sourceKey, sha256, occurrenceKey, isOnCalendar, pruneReceipts, addReceiptsToKnown, inCollectWindow } from "./lib.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WINDOW_DAYS = 45;
const MAX_PAGES = 8; // feed pages per source
const PER_URL = 6; // occurrences of one event page per run

const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : def;
};
const today = todayMadrid();
const maxCandidates = Number(opt("--max", 100));
const outArg = opt("--out", null);
let outDir = outArg && path.resolve(outArg);
const to = addDays(today, WINDOW_DAYS);
const skipsFile = opt("--skips", null);

async function readSource(src) {
  if (src.type === "ical") {
    const items = parseIcalFeed(await getText(src.url), { from: today, to, baseUrl: src.url });
    if (!src.locationIncludes?.length) return items;
    // A feed that also lists events elsewhere (an organiser's calendar): keep those at this town.
    const kept = items.filter(it => townIn(it.location, src.locationIncludes));
    kept.dropped = { offTown: items.length - kept.length };
    return kept;
  }
  if (src.type === "rss-text") return parseTextDatedRss(await getText(src.url), src);
  if (src.type === "gencat") return readGencat(getText, src, { from: today, to });
  if (src.type === "unbrowser") return readUnbrowser(unbrowserPost, src, { from: today, to, today });
  return readRssPages(getText, src.url, MAX_PAGES);
}

async function main() {
  if (!outDir) outDir = await newRunDir(path.join(HERE, "work"));
  if (await access(path.join(outDir, "candidates.json")).then(() => true, () => false))
    throw new Error(`${outDir} already holds a run; give another --out`);
  const { sources } = JSON.parse(await readFile(path.join(HERE, "sources.json"), "utf8"));
  const skips = skipsFile ? JSON.parse(await readFile(skipsFile, "utf8")) : {};

  const { existing, known, byDay } = await readCalendar(today);
  const ledgerFile = path.join(outDir, "issued.json");
  const ledger = JSON.parse(await readFile(ledgerFile, "utf8").catch(err => { if (err.code === "ENOENT") return "{}"; throw err; }));
  if (ledger === null || typeof ledger !== "object" || Array.isArray(ledger)) throw new Error(`${ledgerFile}: is not a JSON object`);
  const { ledger: kept, pruned } = pruneReceipts(ledger, today);
  if (pruned.length) await writeFile(ledgerFile, JSON.stringify(kept, null, 2));
  addReceiptsToKnown(known, kept);

  const report = { today, window: [today, to], calendarEvents: existing.length, receiptsPruned: pruned.length, sources: [], candidates: 0, skippedKnown: 0, skippedBefore: 0, overCap: 0 };
  const cands = [];
  const seen = new Set(); // occurrence keys, across all sources: one occurrence may be in two feeds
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
    if (items.dropped) row.dropped = items.dropped;
    for (const it of items) {
      if (!it.url || !it.title) continue;
      for (const d of it.dates) {
        if (!inCollectWindow(d, today, to)) continue;
        const key = occurrenceKey(it.url, d);
        if (seen.has(key)) continue;
        seen.add(key);
        row.upcoming++;
        if (isOnCalendar(known, it.url, d)) { report.skippedKnown++; continue; }
        if (skips[key] || skips[`${sourceKey(it.url)}|${d.dateStart}`]) { report.skippedBefore++; continue; }
        cands.push({
          id: `${d.dateStart}-${sha256(key).slice(0, 8)}`,
          key,
          town: it.town || src.town,
          ...(src.type === "gencat" ? { origin: "gencat" } : src.origin ? { origin: src.origin } : {}),
          url: it.url,
          feedTitle: it.title,
          feedLocation: it.location,
          feedText: it.feedText,
          date: d,
          ...(d.dateStart < today ? { ongoing: true } : {}),
          otherDates: it.dates.filter((x) => x !== d).map((x) => (x.timeStart ? `${x.dateStart} ${x.timeStart}` : x.dateStart)),
          sameDayOnCalendar: byDay.get(d.dateStart) || [],
        });
      }
    }
  }

  cands.sort((a, b) => (a.date.dateStart + (a.date.timeStart || "")).localeCompare(b.date.dateStart + (b.date.timeStart || "")));
  // Different feeds and series can share one event page. Apply the page
  // cap after sorting so a later series cannot crowd out an earlier date.
  const perPage = new Map();
  const eligible = cands.filter(item => {
    const page = sourceKey(item.url);
    const count = (perPage.get(page) || 0) + 1;
    perPage.set(page, count);
    return count <= PER_URL;
  });
  report.overCap = Math.max(0, eligible.length - maxCandidates);
  const picked = eligible.slice(0, maxCandidates);

  // Fetch each candidate's page; a page that cannot be read is kept with its error so the drafter skips it.
  const pool = 4;
  let i = 0;
  await Promise.all(Array.from({ length: pool }, async () => {
    while (i < picked.length) await addPageEvidence(picked[i++]);
  }));

  report.candidates = picked.length;
  await mkdir(outDir, { recursive: true });
  // "wx": fails if another collect wrote this run directory meanwhile.
  await writeFile(path.join(outDir, "candidates.json"), JSON.stringify({ report, candidates: picked }, null, 2), { flag: "wx" });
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
