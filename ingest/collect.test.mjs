import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

test("the six places for one venue URL go to the earliest dates across series", async t => {
  const dir = await mkdtemp(join(tmpdir(), "collect-series-"));
  t.after(() => rm(dir, {recursive:true, force:true}));
  const calendar = events => ["BEGIN:VCALENDAR","VERSION:2.0",...events,"END:VCALENDAR"].join("\r\n");
  const url = "URL:https://tagamanent.cat/class";
  const input = calendar([
    "BEGIN:VEVENT","UID:series","SUMMARY:Series",url,"DTSTART:20261220T100000Z","RRULE:FREQ=DAILY;COUNT=7","END:VEVENT",
    "BEGIN:VEVENT","UID:early","SUMMARY:Early",url,"DTSTART:20261215T100000Z","END:VEVENT",
  ]);
  const preload = `
    const RealDate = Date;
    globalThis.Date = class extends RealDate {
      constructor(...args) { super(...(args.length ? args : ["2026-12-14T12:00Z"])); }
      static now() { return RealDate.parse("2026-12-14T12:00Z"); }
    };
    globalThis.fetch = async url => new Response(String(url).includes("/public/basic.ics")
      ? ${JSON.stringify(calendar([]))}
      : String(url).includes("tagamanent.cat") && String(url).includes("?ical=1")
        ? ${JSON.stringify(input)} : "<body>fixture</body>");
  `;
  const run = spawnSync(process.execPath, ["--import","data:text/javascript," + encodeURIComponent(preload),
    fileURLToPath(new URL("./collect.mjs", import.meta.url)), "--out",dir], {encoding:"utf8", env:{}});
  assert.equal(run.status, 0, run.stderr);
  const {candidates} = JSON.parse(await readFile(join(dir, "candidates.json"), "utf8"));
  assert.deepEqual(candidates.map(c => c.date.dateStart),
    ["2026-12-15","2026-12-20","2026-12-21","2026-12-22","2026-12-23","2026-12-24"]);
});
