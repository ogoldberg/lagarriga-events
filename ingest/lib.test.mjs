import { test } from "node:test";
import assert from "node:assert/strict";
import { parseRss, sourceKey, normUrl, decodeEntities, checkDraft, draftFingerprint, htmlToText, addDays, createArgs, occurrenceKey, isOnCalendar, readCalendar, readRssPages, readUnbrowser, unbrowserPost, sameEvent, formKeyOf, occurrenceOf, pruneReceipts, addReceiptsToKnown, addReceiptsToCalendar, RECEIPT_DAYS } from "./lib.mjs";

test("duplicate drafts compare normalized titles on the same start date", () => {
  const draft = (summary, startTime = "2026-12-12") => ({ summary, startTime });
  const show = draft("Winter Show | Espectacle d’hivern | Espectáculo de invierno");
  assert.equal(sameEvent(show, show), true);
  assert.equal(sameEvent(show, draft("Another Name | ESPECTACLE D'HÍVERN! | Otro nombre", "2026-12-12T17:00:00")), true);
  // Two words are too few for containment alone ("Winter Show" vs "Winter Show at the Theatre").
  assert.equal(sameEvent(show, draft("Winter Show at the Theatre | Altres paraules | Otro nombre")), false);
  assert.equal(sameEvent(show, draft("Another | Espectacle d’hivern 2026 | Otro nombre")), true);
  assert.equal(sameEvent(
    draft("Orchestra presents winter songs | Una cosa | Otra cosa"),
    draft("Songs orchestra presents traditional winter | Un títol | Un título"),
  ), true);
  assert.equal(sameEvent(
    draft("Orchestra presents winter songs | Una cosa | Otra cosa"),
    draft("Songs orchestra presents summer | Un títol | Un título"),
  ), false);
  assert.equal(sameEvent(show, draft("Spring Concert | Concert de primavera | Concierto de primavera")), false);
  assert.equal(sameEvent(show, draft(show.summary, "2026-12-13")), false);
});

test("a title contained in another is the same event only when it is long enough", () => {
  const draft = (summary, startTime = "2026-12-20T18:00:00") => ({ summary, startTime });
  assert.equal(sameEvent(draft("Concert | Concert | Concierto"),
    draft("Christmas Concert | Concert de Nadal | Concierto de Navidad")), false);
  assert.equal(sameEvent(draft("Christmas Concert | Concert de Nadal | Concierto de Navidad"),
    draft("Concert | Concert | Concierto")), false);
  assert.equal(sameEvent(draft("Fair | Fira de Nadal | Feria"),
    draft("Market | Fira de Nadal 2026 | Mercado")), true);
  assert.equal(sameEvent(draft("Fair | Fira de Nadal 2026 | Feria"),
    draft("Market | Fira de Nadal | Mercado")), true);
  assert.equal(sameEvent(draft("Fair | Fira de Nadal | Feria"),
    draft("Market | FIRA DE NADAL de la Garriga, 2026 | Mercado")), false);
  assert.equal(sameEvent(draft("Fair | Fira de Nàdal! | Feria"),
    draft("Market | fira-de-nadal 2026 | Mercado")), true);
  assert.equal(sameEvent(draft("Concert | Concert | Concierto"), draft("Concert | Concert | Concierto")), true);
  assert.equal(sameEvent(draft("Fair | Fira de Nadal | Feria"),
    draft("Market | Firal de Nadal 2026 | Mercado")), false);
});

test("title containment boundaries: at least 3 words, at least 60% of the longer title, whole words", () => {
  const draft = (summary, startTime = "2026-12-20T18:00:00") => ({ summary, startTime });
  // 2 of 3 words: enough share, too few words.
  assert.equal(sameEvent(draft("Nativity | Pessebre vivent | Belén"),
    draft("Living scene | Pessebre vivent 2026 | Escena")), false);
  // 3 of 5 words: exactly 60%.
  assert.equal(sameEvent(draft("Fair | Fira de Nadal | Feria"),
    draft("Market | Fira de Nadal la Garriga | Mercado")), true);
  // 3 of 6 words: 50%, below the threshold.
  assert.equal(sameEvent(draft("Fair | Fira de Nadal | Feria"),
    draft("Market | Fira de Nadal la Garriga 2026 | Mercado")), false);
  // "Nadal" is not the word "Nadalenc".
  assert.equal(sameEvent(draft("Fair | Fira de Nadal | Feria"),
    draft("Market | Fira de Nadalenc 2026 | Mercado")), false);
});

const RSS = `<rss><channel>
<atom:link rel="self" href="https://www.x.cat/rss/12?page=1" type="application/rss+xml" />
<atom:link rel="next" href="https://www.x.cat/rss/12?page=2"/>
<item>
  <title><![CDATA[Varietés Show]]></title>
  <link>https://www.x.cat/actualitat/agenda/varietes-show.html</link>
  <description><![CDATA[1r i 2n de primària.]]></description>
  <events:dates><events:date>
    <events:date_start>2026-12-11</events:date_start><events:time_start>17:00:00</events:time_start>
    <events:date_end>2026-12-11</events:date_end><events:time_end>17:00:00</events:time_end>
  </events:date></events:dates>
  <ev:location><![CDATA[Can Muntanyola]]></ev:location>
</item></channel></rss>`;

test("parseRss reads title, link, dates, location and the next page", () => {
  const { items, nextUrl } = parseRss(RSS);
  assert.equal(items.length, 1);
  assert.equal(items[0].title, "Varietés Show");
  assert.equal(items[0].url, "https://www.x.cat/actualitat/agenda/varietes-show.html");
  assert.equal(items[0].feedText, "1r i 2n de primària.");
  assert.equal(items[0].location, "Can Muntanyola");
  assert.deepEqual(items[0].dates, [{ dateStart: "2026-12-11", timeStart: "17:00", dateEnd: "2026-12-11", timeEnd: "17:00" }]);
  assert.equal(nextUrl, "https://www.x.cat/rss/12?page=2");
});

test("inCollectWindow keeps occurrences that overlap the inclusive window", async () => {
  const { inCollectWindow } = await import("./lib.mjs");
  const today = "2026-12-12";
  const to = "2027-01-26";
  const cases = [
    [{ dateStart: "2026-12-01", dateEnd: today }, true],
    [{ dateStart: "2026-12-01", dateEnd: "2026-12-14" }, true],
    [{ dateStart: "2026-12-01", dateEnd: "2026-12-11" }, false],
    [{ dateStart: "2026-12-11" }, false],
    [{ dateStart: "2027-01-27" }, false],
    [{ dateStart: to }, true],
  ];
  for (const [occ, expected] of cases)
    assert.equal(inCollectWindow(occ, today, to), expected, JSON.stringify(occ));
});

test("parseIcalFeed keeps running all-day events with their published start", async () => {
  const { parseIcalFeed } = await import("./lib.mjs");
  const feed = ["BEGIN:VCALENDAR", "VERSION:2.0",
    "BEGIN:VEVENT", "UID:running", "DTSTART;VALUE=DATE:20261201", "DTEND;VALUE=DATE:20261214",
    "SUMMARY:Running", "END:VEVENT",
    "BEGIN:VEVENT", "UID:ended", "DTSTART;VALUE=DATE:20261201", "DTEND;VALUE=DATE:20261212",
    "SUMMARY:Ended", "END:VEVENT", "END:VCALENDAR", ""].join("\r\n");
  const items = parseIcalFeed(feed, { from: "2026-12-12", to: "2027-01-26" });
  assert.deepEqual(items.map(i => i.dates[0]), [
    { dateStart: "2026-12-01", timeStart: null, dateEnd: "2026-12-13", timeEnd: null },
  ]);
});

test("parseRss has no next page when next equals self", () => {
  const xml = RSS.replace("page=2", "page=1");
  assert.equal(parseRss(xml).nextUrl, null);
});

test("parseRss drops a doubled scheme such as 'https, https://' from links", () => {
  // Seen from the cloud runner: the town-hall site builds absolute links from a forwarded-proto
  // header that a proxy chain sent as "https, https".
  const xml = RSS.replaceAll("https://www.x.cat/", "https, https://www.x.cat/");
  const { items, nextUrl } = parseRss(xml);
  assert.equal(items[0].url, "https://www.x.cat/actualitat/agenda/varietes-show.html");
  assert.equal(nextUrl, "https://www.x.cat/rss/12?page=2");
  assert.equal(parseRss(xml.replace("page=2", "page=1")).nextUrl, null);
  // Only one of the two prefixed: still the same page.
  const mixed = RSS.replace("page=2", "page=1").replace('rel="self" href="https://', 'rel="self" href="https, https://');
  assert.equal(parseRss(mixed).nextUrl, null);
  assert.equal(htmlToText('<main><a href="https, https://www.x.cat/a.html">More</a></main>', "https://www.x.cat/"), "More [https://www.x.cat/a.html]");
});

test("sourceKey matches one DIBA event under different paths and hosts", () => {
  assert.equal(sourceKey("https://www.lagarriga.cat/21560-mercat-de-nadal"), sourceKey("https://lagarriga.cat/actualitat/agenda/21560-mercat-de-nadal"));
  assert.notEqual(sourceKey("https://lagarriga.cat/actualitat/agenda/21560-a"), sourceKey("https://lagarriga.cat/actualitat/agenda/21561-a"));
  assert.equal(normUrl("http://WWW.x.cat/a/#top"), "https://x.cat/a");
});

test("sourceKey identifies a Generalitat activity by its code across languages and slugs", () => {
  const agenda = "https://agenda.cultura.gencat.cat";
  assert.equal(sourceKey(`${agenda}/ca/activitat.html/20261201001`), "agenda.cultura.gencat.cat#20261201001");
  assert.equal(sourceKey(`${agenda}/es/activitat.html/20261201001/els-pastorets`), "agenda.cultura.gencat.cat#20261201001");
  assert.equal(sourceKey("https://www.lagarriga.cat/actualitat/agenda/21560-mercat-de-nadal"), "lagarriga.cat#21560");
});

const session = (dateStart, timeStart = null, dateEnd = dateStart) => ({ dateStart, timeStart, dateEnd, timeEnd: null });
const schedule = (start, end, horari) => ({ data_inici: `${start}T00:00:00.000`, data_fi: `${end}T00:00:00.000`, horari });

test("gencatDates reads leading times and lists for a single day", async () => {
  const { gencatDates } = await import("./lib.mjs");
  const day = "2026-12-19";
  for (const [horari, times] of [
    ["20 h Durada aproximada: 90 minuts.", ["20:00"]],
    ["17.30 h", ["17:30"]],
    ["11 i 17 h", ["11:00", "17:00"]],
    ["23:59, 0 i 11.30 h", ["00:00", "11:30", "23:59"]],
    ["17.60 h", [null]],
    ["24 h", [null]],
    ["Matí: 11 h", [null]],
  ]) assert.deepEqual(gencatDates(schedule(day, day, horari)), times.map(time => session(day, time)), horari);
});

test("gencatDates resolves named months across the year end", async () => {
  const { gencatDates } = await import("./lib.mjs");
  const horari = "Divendres 25 de desembre: 19 h Dissabte 26 de desembre: 19 h Diumenge 27 de desembre: 18 h Dissabte 9 de gener: 19 h";
  assert.deepEqual(gencatDates(schedule("2026-12-25", "2027-01-09", horari)), [
    session("2026-12-25", "19:00"), session("2026-12-26", "19:00"),
    session("2026-12-27", "18:00"), session("2027-01-09", "19:00"),
  ]);
});

test("gencatDates resolves days without a month and keeps multiple times on one day", async () => {
  const { gencatDates } = await import("./lib.mjs");
  const horari = "Dissabte 19: 17 h Diumenge 20: 11 i 17 h";
  assert.deepEqual(gencatDates(schedule("2026-12-19", "2026-12-20", horari)), [
    session("2026-12-19", "17:00"), session("2026-12-20", "11:00"), session("2026-12-20", "17:00"),
  ]);
});

test("gencatDates keeps sessions across the year end before a duration note", async () => {
  const { gencatDates } = await import("./lib.mjs");
  const horari = "Divendres 25 de desembre: 19 h Dissabte 26 de desembre: 19 h Diumenge 27 de desembre: 18 h Dissabte 9 de gener: 19 h Durada: 120 minuts + mitja part";
  assert.deepEqual(gencatDates(schedule("2026-12-25", "2027-01-09", horari)), [
    session("2026-12-25", "19:00"), session("2026-12-26", "19:00"),
    session("2026-12-27", "18:00"), session("2027-01-09", "19:00"),
  ]);
});

test("gencatDates keeps all times on the last day before a duration note", async () => {
  const { gencatDates } = await import("./lib.mjs");
  const horari = "Dissabte 19: 17 h Diumenge 20: 11 i 17 h Durada aproximada: 2 h i 15 minuts";
  assert.deepEqual(gencatDates(schedule("2026-12-19", "2026-12-20", horari)), [
    session("2026-12-19", "17:00"), session("2026-12-20", "11:00"), session("2026-12-20", "17:00"),
  ]);
});

test("gencatDates treats a trailing duration starting with a number as a note", async () => {
  const { gencatDates } = await import("./lib.mjs");
  for (const note of ["2 h i 15 minuts", "2 i 3 h", "19 minuts"]) {
    const horari = `Dissabte 19: 17 h Diumenge 20: 11 i 17 h ${note}`;
    assert.deepEqual(gencatDates(schedule("2026-12-19", "2026-12-20", horari)), [
      session("2026-12-19", "17:00"), session("2026-12-20", "11:00"), session("2026-12-20", "17:00"),
    ], horari);
  }
});

test("gencatDates reads grouped dates without times and accepts Catalan apostrophes", async () => {
  const { gencatDates } = await import("./lib.mjs");
  const horari = "13, 19, 20, 25, 26 i 27 de desembre 1, 3, 6 i 10 de gener";
  assert.deepEqual(gencatDates(schedule("2026-12-13", "2027-01-10", horari)), [
    ...[13, 19, 20, 25, 26, 27].map(day => session(`2026-12-${day}`)),
    ...["01", "03", "06", "10"].map(day => session(`2027-01-${day}`)),
  ]);
  for (const apostrophe of ["'", "’"]) {
    assert.deepEqual(gencatDates(schedule("2027-04-04", "2027-04-05", `DILLUNS 5 d${apostrophe}abril: 19 h 4 d${apostrophe}abril`)), [
      session("2027-04-04"), session("2027-04-05", "19:00"),
    ]);
  }
});

test("gencatDates keeps a span when the schedule does not establish sessions for both endpoints", async () => {
  const { gencatDates } = await import("./lib.mjs");
  const start = "2026-12-19";
  const end = "2026-12-21";
  for (const horari of [
    "Divendres 19: 17 h Dilluns 21: 19 h",
    "De dimarts a divendres: de 10 a 14 h",
    "Dissabte 19: 17 h Diumenge 20: 11 h",
    "Dissabte 19: 17 h Dilluns 21: 19 h 22: 17 h",
    "Dissabte 19: 17 h Dilluns 21: 24 h",
  ]) assert.deepEqual(gencatDates(schedule(start, end, horari)), [session(start, null, end)], horari);
  assert.deepEqual(gencatDates(schedule(start, "2027-01-21", "19: 17 h 21 de gener: 19 h")), [session(start, null, "2027-01-21")]);
});

test("gencatDates keeps a span for invalid day groups and schedules that start with prose", async () => {
  const { gencatDates } = await import("./lib.mjs");
  for (const [start, end, horari] of [
    ["2026-12-26", "2026-12-27", "Dissabte 27: 19 h Diumenge 28: 19 h Durada aproximada: 90 min."],
    ["2026-12-26", "2026-12-27", "Dissabte: 19 h Dumenge: 19 h"],
    ["2026-12-11", "2026-12-13", "Passis continuats cada 45 minuts, des de les 17 h fins a les 20 h."],
    ["2026-12-19", "2026-12-20", "Horari: Dissabte 19: 17 h Diumenge 20: 11 i 17 h"],
  ]) assert.deepEqual(gencatDates(schedule(start, end, horari)), [session(start, null, end)], horari);
});

const gencatSource = {
  url: "https://analisi.transparenciacatalunya.cat/resource/rhpv-yr4f.json",
  comarca: "agenda:ubicacions/barcelona/valles-oriental",
  towns: { granollers: "Granollers" },
};
const gencatWindow = { from: "2026-12-12", to: "2027-01-26" };
const gencatRow = (codi, fields) => ({
  codi, denominaci: "Els Pastorets", subt_tol: "Teatre familiar", descripcio: "Una funció de Nadal.",
  ...schedule("2026-12-25", "2026-12-25", "19 h"), espai: "Teatre Auditori", adre_a: "Carrer de Torras i Bages, 50",
  municipi: `${gencatSource.comarca}/granollers`, entrades: "10 €", gratuita: "No", permanent: "No", modalitat: "Presencial",
  ...fields,
});

test("readGencat pages the SODA query and maps the activity fields", async () => {
  const { readGencat } = await import("./lib.mjs");
  const row = gencatRow("20261201001");
  const asked = [];
  const items = await readGencat(async url => {
    asked.push(new URL(url));
    return JSON.stringify(asked.length === 1 ? Array(1000).fill(row) : [gencatRow("20261201002", {
      denominaci: "Concert", subt_tol: "", descripcio: "", horari: "", adre_a: "", entrades: "", gratuita: "", modalitat: "Presencial i virtual",
    })]);
  }, gencatSource, gencatWindow);
  assert.deepEqual(asked.map(url => url.searchParams.get("$offset")), ["0", "1000"]);
  for (const url of asked) {
    assert.equal(url.origin + url.pathname, gencatSource.url);
    assert.equal(url.searchParams.get("$where"), `comarca='${gencatSource.comarca}' AND data_fi >= '2026-12-12T00:00:00' AND data_inici <= '2027-01-26T23:59:59'`);
    assert.equal(url.searchParams.get("$order"), "codi");
    assert.equal(url.searchParams.get("$limit"), "1000");
  }
  assert.equal(items.pageError, undefined);
  assert.deepEqual([...items], [{
    title: "Els Pastorets", url: "https://agenda.cultura.gencat.cat/ca/activitat.html/20261201001",
    town: "Granollers", location: "Teatre Auditori, Carrer de Torras i Bages, 50, Granollers",
    feedText: "Teatre familiar\nUna funció de Nadal.\nHorari: 19 h\nEntrades: 10 €\nGratuïta: No",
    dates: [session("2026-12-25", "19:00")],
  }, {
    title: "Concert", url: "https://agenda.cultura.gencat.cat/ca/activitat.html/20261201002",
    town: "Granollers", location: "Teatre Auditori, Granollers", feedText: "", dates: [session("2026-12-25")],
  }]);
});

test("readGencat drops activities by venue, permanence, mode and town", async () => {
  const { readGencat } = await import("./lib.mjs");
  const rows = [gencatRow("1"), gencatRow("2"), gencatRow("2", { espai: "Other venue" }),
    gencatRow("3", { permanent: "Sí" }), gencatRow("3", { permanent: "Sí" }),
    gencatRow("4", { modalitat: "Virtual" }), gencatRow("5", { municipi: `${gencatSource.comarca}/mollet-del-valles` })];
  const items = await readGencat(async () => JSON.stringify(rows), gencatSource, gencatWindow);
  assert.deepEqual(items.map(item => item.url.split("/").at(-1)), ["1"]);
  assert.deepEqual(items.dropped, { multiVenue: 1, permanent: 1, nonPresencial: 1, unmappedTown: 1 });
});

test("readGencat caps paging and keeps earlier rows after a later fetch fails", async () => {
  const { readGencat } = await import("./lib.mjs");
  const full = JSON.stringify(Array(1000).fill(gencatRow("1")));
  const offsets = [];
  const capped = await readGencat(async url => {
    offsets.push(new URL(url).searchParams.get("$offset"));
    return full;
  }, gencatSource, gencatWindow);
  assert.deepEqual(offsets, ["0", "1000", "2000", "3000", "4000"]);
  assert.equal(capped.length, 1);
  const partial = await readGencat(async url => {
    if (new URL(url).searchParams.get("$offset") !== "0") throw new Error("unavailable");
    return full;
  }, gencatSource, gencatWindow);
  assert.equal(partial.length, 1);
  assert.equal(partial.pageError, "unavailable");
  await assert.rejects(readGencat(async () => { throw new Error("unavailable"); }, gencatSource, gencatWindow), /unavailable/);
});

test("readGencat throws on malformed JSON and non-array responses", async () => {
  const { readGencat } = await import("./lib.mjs");
  await assert.rejects(readGencat(async () => "<html></html>", gencatSource, gencatWindow), SyntaxError);
  await assert.rejects(readGencat(async () => '{"error":true}', gencatSource, gencatWindow), /array/);
  const full = JSON.stringify(Array(1000).fill(gencatRow("1")));
  await assert.rejects(readGencat(async url => new URL(url).searchParams.get("$offset") === "0" ? full : "{}", gencatSource, gencatWindow), /array/);
});

const unbrowserSource = {
  town: "Granollers", url: "https://www.granollers.cat/agenda",
  pageUrl: "https://www.granollers.cat/pages/{page}/agenda", firstPage: 3, maxPages: 4,
};
const unbrowserWindow = { from: "2026-12-12", to: "2027-01-26", today: "2026-12-12" };
const unbrowserEndpoint = "https://api.unbrowser.ai/v1/browse";
const listedEvent = (fields = {}) => ({ title: "Concert", url: "/agenda/concert", dateStart: "2026-12-25", ...fields });
const extracted = events => ({ success: true, data: { content: { extracted: { events } } } });

test("readUnbrowser posts the schema for each listing and stops on an empty page", async () => {
  const asked = [];
  const items = await readUnbrowser(async (endpoint, body) => {
    assert.equal(endpoint, unbrowserEndpoint);
    asked.push(body);
    if (asked.length === 1) return extracted([listedEvent()]);
    if (asked.length === 2) {
      return { success: true, data: { content: {} }, content: {
        extracted: { events: [listedEvent({ title: "Market", url: "market" })] },
      } };
    }
    return extracted([]);
  }, { ...unbrowserSource, maxChars: 50_000 }, unbrowserWindow);
  assert.deepEqual(asked.map(body => body.url), [
    unbrowserSource.url, "https://www.granollers.cat/pages/3/agenda", "https://www.granollers.cat/pages/4/agenda",
  ]);
  for (const { options } of asked) {
    assert.equal(options.extractionMode, "llm");
    assert.equal(options.maxChars, 50_000);
    const schema = options.outputSchema;
    assert.equal(schema.type, "object");
    assert.deepEqual(schema.required, ["events"]);
    const events = schema.properties.events;
    assert.equal(events.type, "array");
    assert.equal(events.description, "Every event listed on this agenda page, in page order");
    assert.equal(events.items.type, "object");
    assert.deepEqual(events.items.required, ["title", "url", "dateStart"]);
    assert.deepEqual(Object.keys(events.items.properties), ["title", "url", "dateStart", "timeStart", "dateEnd", "timeEnd", "location"]);
    assert.ok(Object.values(events.items.properties).every(field => field.type === "string"));
    assert.match(events.items.properties.dateStart.description, /the listing shows upcoming events; today is 2026-12-12/);
  }
  assert.deepEqual(items.map(item => item.url), [
    "https://www.granollers.cat/agenda/concert", "https://www.granollers.cat/pages/3/market",
  ]);
  assert.deepEqual(items.dropped, { noUrl: 0, offHost: 0, badDate: 0, noTitle: 0 });
});

test("readUnbrowser normalises event fields and counts invalid links, dates and titles", async () => {
  const events = [
    listedEvent({ title: "  Concert\n de   Nadal  ", timeStart: "9:05", dateEnd: "2026-12-26", timeEnd: "10.30", location: " Teatre Auditori " }),
    listedEvent({ url: "http://granollers.cat/agenda/market", timeStart: "24:00", timeEnd: "12:60", location: "La Porxada, Granollers" }),
    listedEvent({ url: "/agenda/fair", timeStart: "9.05", timeEnd: "10:30:00" }),
    listedEvent({ url: "/agenda/night", timeStart: "00:00", timeEnd: "23:59" }),
    listedEvent({ url: "  " }),
    listedEvent({ url: "https://other.granollers.cat/agenda/concert" }),
    listedEvent({ url: "ftp://www.granollers.cat/agenda/concert" }),
    listedEvent({ url: "http://[" }),
    listedEvent({ dateStart: "2026-02-29" }),
    listedEvent({ dateStart: "2026-12-25T00:00:00" }),
    listedEvent({ dateEnd: "2026-12-32" }),
    listedEvent({ dateEnd: "2026-12-24" }),
    listedEvent({ title: " \n " }),
  ];
  const items = await readUnbrowser(async () => extracted(events), { ...unbrowserSource, maxPages: 1 }, unbrowserWindow);
  assert.deepEqual(items[0], {
    title: "Concert de Nadal", url: "https://www.granollers.cat/agenda/concert", town: "Granollers",
    location: "Teatre Auditori, Granollers",
    feedText: "Listing: Concert de Nadal — 2026-12-25 09:05 to 2026-12-26 10:30 — Teatre Auditori, Granollers",
    dates: [{ dateStart: "2026-12-25", timeStart: "09:05", dateEnd: "2026-12-26", timeEnd: "10:30" }],
  });
  assert.equal(items[1].url, "http://granollers.cat/agenda/market");
  assert.equal(items[1].location, "La Porxada, Granollers");
  assert.equal(items[2].location, unbrowserSource.town);
  assert.deepEqual(items.slice(1).map(item => item.dates[0]), [
    session("2026-12-25"), session("2026-12-25"),
    { dateStart: "2026-12-25", timeStart: "00:00", dateEnd: "2026-12-25", timeEnd: "23:59" },
  ]);
  assert.deepEqual(items.dropped, { noUrl: 1, offHost: 3, badDate: 4, noTitle: 1 });
});

test("readUnbrowser keeps single-day events with an absent or blank end date", async () => {
  for (const dateEnd of [undefined, null, "", " \t\n "]) {
    const items = await readUnbrowser(async () => extracted([listedEvent({ dateEnd })]),
      { ...unbrowserSource, maxPages: 1 }, unbrowserWindow);
    assert.equal(items.length, 1, `dateEnd: ${JSON.stringify(dateEnd)}`);
    assert.deepEqual(items[0].dates, [session("2026-12-25")]);
    assert.equal(items.dropped.badDate, 0);
  }
});

test("readUnbrowser keeps events with blank times as untimed events", async () => {
  for (const time of ["", " \t\n "]) {
    const items = await readUnbrowser(async () => extracted([listedEvent({ timeStart: time, timeEnd: time })]),
      { ...unbrowserSource, maxPages: 1 }, unbrowserWindow);
    assert.equal(items.length, 1);
    assert.deepEqual(items[0].dates, [session("2026-12-25")]);
    assert.equal(items.dropped.badDate, 0);
  }
});

test("readUnbrowser keeps ongoing events and stops on a page wholly beyond the window", async () => {
  const ongoing = listedEvent({ dateStart: "2026-12-01", dateEnd: unbrowserWindow.from });
  const future = listedEvent({ dateStart: "2027-01-27" });
  const pages = [
    [listedEvent({ dateStart: "2026-12-01" })],
    [future, ongoing],
    [future, listedEvent({ dateStart: "2027-02-01" }), listedEvent({ title: "" })],
  ];
  const asked = [];
  const items = await readUnbrowser(async (endpoint, { url }) => {
    asked.push(url);
    return extracted(pages[asked.length - 1]);
  }, unbrowserSource, unbrowserWindow);
  assert.equal(asked.length, 3);
  assert.deepEqual(items.map(item => item.dates[0]), [session("2026-12-01", null, unbrowserWindow.from)]);
  assert.equal(items.dropped.noTitle, 1);
});

test("readUnbrowser caps paging and dedupes normalised occurrences across pages", async () => {
  const event = listedEvent({ timeStart: "9:05" });
  const asked = [];
  const items = await readUnbrowser(async (endpoint, { url, options }) => {
    assert.equal(options.maxChars, 100_000);
    asked.push(url);
    return extracted(asked.length === 1 ? [event] : [
      { ...event, url: "http://granollers.cat/agenda/concert/#listing", timeStart: "09.05" },
      { ...event, timeStart: "00:00" },
      { ...event, timeStart: null },
      { ...event, dateStart: "2026-12-26" },
    ]);
  }, { ...unbrowserSource, firstPage: undefined, maxPages: 2 }, unbrowserWindow);
  assert.deepEqual(asked, [unbrowserSource.url, "https://www.granollers.cat/pages/1/agenda"]);
  assert.deepEqual(items.map(item => item.dates[0]), [
    session("2026-12-25", "09:05"), session("2026-12-25", "00:00"), session("2026-12-25"), session("2026-12-26", "09:05"),
  ]);
});

test("readUnbrowser defaults to one request with no page template or page limit", async () => {
  for (const src of [
    { ...unbrowserSource, pageUrl: undefined },
    { ...unbrowserSource, maxPages: undefined },
  ]) {
    const asked = [];
    await readUnbrowser(async (endpoint, { url }) => {
      asked.push(url);
      return extracted([listedEvent()]);
    }, src, unbrowserWindow);
    assert.deepEqual(asked, [src.url]);
  }
});

test("readUnbrowser reports request failures with the listing URL and retains earlier pages", async () => {
  const fail = () => { throw new Error("HTTP 503: unavailable"); };
  await assert.rejects(readUnbrowser(fail, unbrowserSource, unbrowserWindow),
    { message: `${unbrowserSource.url}: HTTP 503: unavailable` });
  const items = await readUnbrowser(async (endpoint, { url }) => url === unbrowserSource.url ? extracted([listedEvent()]) : fail(),
    unbrowserSource, unbrowserWindow);
  assert.equal(items.length, 1);
  assert.equal(items.pageError, "https://www.granollers.cat/pages/3/agenda: HTTP 503: unavailable");
});

test("readUnbrowser reports API errors and missing extraction diagnostics", async () => {
  const failed = { success: false, error: { code: "BLOCKED", message: "listing denied" } };
  const missing = { success: true, data: { content: {
    extracted: { events: {} }, extractedMeta: { reason: "no listing content", fieldsMissing: ["events"] },
  } } };
  await assert.rejects(readUnbrowser(async () => failed, unbrowserSource, unbrowserWindow),
    { message: `${unbrowserSource.url}: BLOCKED: listing denied` });
  await assert.rejects(readUnbrowser(async () => missing, unbrowserSource, unbrowserWindow),
    { message: `${unbrowserSource.url}: Unbrowser response has no extracted.events array: no listing content; fields missing: events` });
  const items = await readUnbrowser(async (endpoint, { url }) => url === unbrowserSource.url ? extracted([listedEvent()]) : missing,
    unbrowserSource, unbrowserWindow);
  assert.equal(items.length, 1);
  assert.match(items.pageError, /pages\/3\/agenda: .*no listing content/);
});

test("unbrowserPost requires a key before calling fetch", async t => {
  const original = process.env.UNBROWSER_API_KEY;
  t.after(() => {
    if (original !== undefined) process.env.UNBROWSER_API_KEY = original;
  });
  delete process.env.UNBROWSER_API_KEY;
  const fetch = t.mock.method(globalThis, "fetch", async () => { throw new Error("unexpected fetch"); });
  await assert.rejects(unbrowserPost(unbrowserEndpoint, {}), { message: "UNBROWSER_API_KEY is not set" });
  assert.equal(fetch.mock.callCount(), 0);
});

test("unbrowserPost sends a bearer-authenticated JSON request and reads HTTP errors", async t => {
  const original = process.env.UNBROWSER_API_KEY;
  t.after(() => {
    if (original === undefined) delete process.env.UNBROWSER_API_KEY;
    else process.env.UNBROWSER_API_KEY = original;
  });
  process.env.UNBROWSER_API_KEY = "test-key";
  const responses = [
    Response.json(extracted([])),
    Response.json({ error: { code: "QUOTA", message: "quota exceeded" } }, { status: 429 }),
    new Response("service unavailable", { status: 503 }),
  ];
  const body = { url: unbrowserSource.url, options: { extractionMode: "llm" } };
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url, unbrowserEndpoint);
    assert.equal(options.method, "POST");
    assert.deepEqual(options.headers, { Authorization: "Bearer test-key", "Content-Type": "application/json" });
    assert.deepEqual(JSON.parse(options.body), body);
    assert.ok(options.signal instanceof AbortSignal);
    return responses.shift();
  });
  assert.deepEqual(await unbrowserPost(unbrowserEndpoint, body), extracted([]));
  await assert.rejects(unbrowserPost(unbrowserEndpoint, body), /HTTP 429: QUOTA: quota exceeded/);
  await assert.rejects(unbrowserPost(unbrowserEndpoint, body), /HTTP 503: service unavailable/);
});

test("decodeEntities handles numeric and accented named entities", () => {
  assert.equal(decodeEntities("Variet&eacute;s &#101;&#64;x &amp; Pla&ccedil;a"), "Varietés e@x & Plaça");
  // Out of Unicode's range: left as written instead of throwing.
  assert.equal(decodeEntities("a&#x110000;b&#1114112;c"), "a&#x110000;b&#1114112;c");
});

test("parseRss keeps items and the next page when the self link has a bad character reference", () => {
  const xml = RSS.replace('rel="self" href="https://www.x.cat/rss/12?page=1"', 'rel="self" href="https://www.x.cat/rss/12?name=&#x110000;"');
  const { items, nextUrl } = parseRss(xml);
  assert.equal(items.length, 1);
  assert.equal(nextUrl, "https://www.x.cat/rss/12?page=2");
});

test("htmlToText keeps main text and absolute links, drops scripts and menus", () => {
  const t = htmlToText('<main><nav>menu</nav><script>x()</script><p>Hola <a href="/info">web</a></p></main>', "https://x.cat/a/b.html");
  assert.equal(t, "Hola web [https://x.cat/info]");
});

const TODAY = "2026-12-11";
const cand = { town: "L'Ametlla del Vallès", url: "https://www.ametlla.cat/actualitat/agenda/varietes-show.html", date: { dateStart: "2026-12-12", timeStart: "17:00", dateEnd: "2026-12-12", timeEnd: "17:00" } };
const good = () => ({
  summary: "Variety Show | Espectacle de varietats | Espectáculo de variedades",
  location: "Can Muntanyola, Carrer Torregassa 35-37, 08480 L'Ametlla del Vallès",
  description: [
    "[en]", "A variety show for older people. Price not published.",
    "[ca]", "Un espectacle de varietats per a la gent gran. Preu no publicat.",
    "[es]", "Un espectáculo de variedades para personas mayores. Precio no publicado.",
    "[links]", "web: https://www.ametlla.cat/actualitat/agenda/varietes-show.html",
    "[meta]", "source: https://www.ametlla.cat/actualitat/agenda/varietes-show.html", `added: ${TODAY}`,
  ].join("\n"),
  startTime: "2026-12-12T17:00:00",
  endTime: "2026-12-12T17:00:00",
  allDay: false,
});

test("checkDraft passes a correct draft", () => {
  assert.deepEqual(checkDraft(good(), cand, TODAY), []);
});

test("checkDraft catches the format mistakes", () => {
  const cases = [
    [{ summary: "Variety Show | Varietats" }, /three non-empty parts/],
    [{ location: "Can Muntanyola" }, /must end with the town name/],
    [{ startTime: "2026-12-13T17:00:00", endTime: "2026-12-13T18:00:00" }, /start date must be 2026-12-12/],
    [{ startTime: "2026-12-12T18:00:00", endTime: "2026-12-12T19:00:00" }, /start time must be 17:00/],
    [{ endTime: "2026-12-12T16:00:00" }, /before startTime/],
    [{ description: good().description.replace("[es]", "[fr]") }, /blocks must be/],
    [{ description: good().description.replace("web: ", "website: ") }, /\[links\] line/],
    [{ description: good().description.replace("varietes-show.html\nadded", "other.html\nadded") }, /source must be the candidate URL/],
    [{ description: good().description.replace(`added: ${TODAY}`, "added: 2026-01-01") }, /added must be/],
    [{ description: good().description.replace("Price not published.", "Free! \u{1F389}") }, /emoji/],
    [{ description: good().description.replace("Price not published.", "<b>Free</b>") }, /HTML/],
    [{ allDay: true, startTime: "2026-12-12", endTime: "2026-12-14" }, /runs past 2026-12-12/],
  ];
  for (const [patch, re] of cases) {
    const p = checkDraft({ ...good(), ...patch }, cand, TODAY);
    assert.ok(p.some((x) => re.test(x)), `${JSON.stringify(patch)} -> ${JSON.stringify(p)}`);
  }
});

test("checkDraft accepts a correct all-day multi-day event", () => {
  const c = { ...cand, date: { dateStart: "2026-12-12", timeStart: null, dateEnd: "2026-12-14", timeEnd: null } };
  assert.deepEqual(checkDraft({ ...good(), allDay: true, startTime: "2026-12-12", endTime: "2026-12-15" }, c, TODAY), []);
});

const running = { ...cand, date: { dateStart: "2026-12-09", timeStart: null, dateEnd: "2026-12-14", timeEnd: null } };
const runningDraft = () => ({ ...good(), allDay: true, startTime: "2026-12-09", endTime: "2026-12-15" });

test("checkDraft accepts the published start of a running feed event", () => {
  assert.deepEqual(checkDraft(runningDraft(), running, TODAY), []);
  const endsToday = { ...running, date: { ...running.date, dateEnd: TODAY } };
  assert.deepEqual(checkDraft({ ...runningDraft(), endTime: addDays(TODAY, 1) }, endsToday, TODAY), []);
});

test("checkDraft rejects the past start of a submission", () => {
  const id = "sub-20261211-abcd1234";
  const draft = runningDraft();
  draft.description = draft.description.replace(`source: ${running.url}`, `source: submission:${id}`);
  assert.deepEqual(checkDraft(draft, { ...running, id, kind: "submission" }, TODAY), ["event starts in the past"]);
});

test("checkDraft rejects an expired feed event even when its draft extends into today", () => {
  const expired = { ...running, date: { ...running.date, dateEnd: "2026-12-10" } };
  assert.deepEqual(checkDraft({ ...runningDraft(), endTime: addDays(TODAY, 1) }, expired, TODAY), [
    "event runs past 2026-12-10, the last date the source publishes", "event starts in the past",
  ]);
});

test("checkDraft rejects a running feed draft whose all-day last day or timed end date is past", () => {
  assert.deepEqual(checkDraft({ ...runningDraft(), endTime: TODAY }, running, TODAY), ["event has already ended"]);
  const timed = { ...good(), startTime: "2026-12-09T17:00:00", endTime: "2026-12-10T23:59:00" };
  assert.deepEqual(checkDraft(timed, running, TODAY), ["event has already ended"]);
  assert.deepEqual(checkDraft({ ...timed, endTime: `${TODAY}T00:00:00` }, running, TODAY), []);
});

test("checkDraft requires the published start date even for a running feed event", () => {
  assert.deepEqual(checkDraft({ ...runningDraft(), startTime: TODAY }, running, TODAY), [
    "start date must be 2026-12-09, the date the source publishes",
  ]);
  assert.deepEqual(checkDraft({ ...runningDraft(), startTime: "2026-12-10" }, running, TODAY), [
    "start date must be 2026-12-09, the date the source publishes", "event starts in the past",
  ]);
});

test("draftFingerprint changes when any published field changes", () => {
  const a = good();
  assert.equal(draftFingerprint(a), draftFingerprint(good()));
  const changed = { summary: a.summary + "x", location: a.location + " ", description: a.description + "\n", startTime: "2026-12-12T17:01:00", endTime: "2026-12-12T18:00:00", allDay: true };
  for (const [k, v] of Object.entries(changed)) assert.notEqual(draftFingerprint(a), draftFingerprint({ ...a, [k]: v }), k);
});

test("checkDraft rejects impossible clock times and dates", () => {
  const noTime = { ...cand, date: { ...cand.date, timeStart: null, timeEnd: null } };
  for (const t of ["2026-12-12T19:99:00", "2026-12-12T24:00:00", "2026-12-32T10:00:00"]) {
    const p = checkDraft({ ...good(), startTime: t, endTime: t }, noTime, TODAY);
    assert.ok(p.some((x) => /not a real/.test(x)), `${t} -> ${JSON.stringify(p)}`);
  }
  const p = checkDraft({ ...good(), allDay: true, startTime: "2026-12-12", endTime: "2026-02-30" }, noTime, TODAY);
  assert.ok(p.some((x) => /not a real/.test(x)), JSON.stringify(p));
});

test("occurrenceKey tells sessions on one day apart, and keeps the day key when no time is given", () => {
  const u = "https://www.x.cat/actualitat/agenda/21560-taller";
  const at = (t) => occurrenceKey(u, { dateStart: "2026-12-12", timeStart: t });
  assert.notEqual(at("10:00"), at("15:00"));
  assert.equal(at(null), "x.cat#21560|2026-12-12");
  assert.equal(at("00:00"), "x.cat#21560|2026-12-12|00:00");
  assert.equal(at("10:00"), "x.cat#21560|2026-12-12|10:00");
});

test("isOnCalendar matches a session by its time, and an untimed occurrence by its day", () => {
  const u = "https://x.cat/actualitat/agenda/21560-taller";
  const known = new Map([[sourceKey(u), new Map([["2026-12-12", new Set(["10:00"])], ["2026-12-13", new Set(["all"])]])]]);
  const occ = (dateStart, timeStart) => ({ dateStart, timeStart });
  assert.equal(isOnCalendar(known, u, occ("2026-12-12", "10:00")), true);
  assert.equal(isOnCalendar(known, u, occ("2026-12-12", "15:00")), false);
  assert.equal(isOnCalendar(known, u, occ("2026-12-12", null)), true);
  assert.equal(isOnCalendar(known, u, occ("2026-12-12", "00:00")), false);
  assert.equal(isOnCalendar(known, u, occ("2026-12-13", "18:00")), true);
  assert.equal(isOnCalendar(known, u, occ("2026-12-14", null)), false);
});

const page = (n, next, dateStart) => `<rss><channel>
<atom:link rel="self" href="https://x.cat/rss/12?page=${n}"/>${next ? `<atom:link rel="next" href="${next}"/>` : ""}
<item><title>E${n}</title><link>https://x.cat/agenda/${n}00-e</link><description>d</description>
<events:date><events:date_start>${dateStart}</events:date_start></events:date></item></channel></rss>`;

test("readRssPages follows next links past a page of past events, onto the starting host", async () => {
  const pages = {
    "https://x.cat/rss/12": page(1, "https://other.cat/rss/12?page=2", "2026-01-01"),
    "https://x.cat/rss/12?page=2": page(2, "https://x.cat/rss/12?page=3", "2026-12-20"),
    "https://x.cat/rss/12?page=3": page(3, "https://x.cat/rss/12?page=2", "2026-12-21"),
  };
  const asked = [];
  const items = await readRssPages(async (u) => { asked.push(u); if (!pages[u]) throw new Error(`404 ${u}`); return pages[u]; }, "https://x.cat/rss/12", 8);
  assert.deepEqual(items.map((i) => i.title), ["E1", "E2", "E3"]);
  assert.deepEqual(asked, ["https://x.cat/rss/12", "https://x.cat/rss/12?page=2", "https://x.cat/rss/12?page=3"]);
  assert.equal(items.pageError, undefined);
});

test("readRssPages keeps earlier pages when a later one fails, and stops at the page limit", async () => {
  const asked = [];
  const items = await readRssPages(async (u) => { asked.push(u); if (u.endsWith("page=2")) throw new Error("boom"); return page(1, "https://x.cat/rss/12?page=2", "2026-12-20"); }, "https://x.cat/rss/12", 2);
  assert.equal(items.length, 1);
  assert.match(items.pageError, /boom/);
  assert.deepEqual(asked, ["https://x.cat/rss/12", "https://x.cat/rss/12?page=2"]);
  let n = 0;
  const capped = await readRssPages(async () => page(++n, `https://x.cat/rss/12?page=${n + 1}`, "2026-12-20"), "https://x.cat/rss/12", 3);
  assert.equal(capped.length, 3);
});

test("readRssPages skips a failed page=3 and keeps items from page=4", async () => {
  const pages = {
    "https://x.cat/rss/12": page(1, "https://x.cat/rss/12?lang=ca&page=2", "2026-12-20"),
    "https://x.cat/rss/12?lang=ca&page=2": page(2, "https://x.cat/rss/12?lang=ca&page=3", "2026-12-21"),
    "https://x.cat/rss/12?lang=ca&page=4": page(4, null, "2026-12-22"),
  };
  const asked = [];
  const items = await readRssPages(async (u) => {
    asked.push(u);
    if (!pages[u]) throw new Error(`500 ${u}`);
    return pages[u];
  }, "https://x.cat/rss/12", 8);
  assert.deepEqual(items.map((i) => i.title), ["E1", "E2", "E4"]);
  assert.deepEqual(asked, ["https://x.cat/rss/12", ...[2, 3, 4].map(n => `https://x.cat/rss/12?lang=ca&page=${n}`)]);
  assert.match(items.pageError, /500 .*page=3/);
});

test("readRssPages stops after two consecutive failed pages", async () => {
  const asked = [];
  const items = await readRssPages(async (u) => {
    asked.push(u);
    if (u.includes("?")) throw new Error(`500 ${u}`);
    return page(1, "https://x.cat/rss/12?page=2", "2026-12-20");
  }, "https://x.cat/rss/12", 8);
  assert.deepEqual(items.map((i) => i.title), ["E1"]);
  assert.deepEqual(asked, ["https://x.cat/rss/12", "https://x.cat/rss/12?page=2", "https://x.cat/rss/12?page=3"]);
  assert.match(items.pageError, /500 .*page=3/);
});

test("readRssPages resets the failure count after a successful page", async () => {
  const pages = {
    "https://x.cat/rss/12": page(1, "https://x.cat/rss/12?page=2", "2026-12-20"),
    "https://x.cat/rss/12?page=2": page(2, "https://x.cat/rss/12?page=3", "2026-12-21"),
    "https://x.cat/rss/12?page=4": page(4, "https://x.cat/rss/12?page=5", "2026-12-22"),
    "https://x.cat/rss/12?page=6": page(6, null, "2026-12-23"),
  };
  const asked = [];
  const items = await readRssPages(async (u) => {
    asked.push(u);
    if (!pages[u]) throw new Error(`500 ${u}`);
    return pages[u];
  }, "https://x.cat/rss/12", 8);
  assert.deepEqual(items.map((i) => i.title), ["E1", "E2", "E4", "E6"]);
  assert.deepEqual(asked, ["https://x.cat/rss/12", ...[2, 3, 4, 5, 6].map(n => `https://x.cat/rss/12?page=${n}`)]);
  assert.match(items.pageError, /page=5/);
});

test("readRssPages stops when a failed later page has no numeric page parameter", async () => {
  for (const next of ["https://x.cat/rss/next", "https://x.cat/rss/12?page=next"]) {
    const asked = [];
    const items = await readRssPages(async (u) => {
      asked.push(u);
      if (u === next) throw new Error("boom");
      return page(1, next, "2026-12-20");
    }, "https://x.cat/rss/12", 8);
    assert.deepEqual(items.map((i) => i.title), ["E1"]);
    assert.deepEqual(asked, ["https://x.cat/rss/12", next]);
    assert.match(items.pageError, /boom/);
  }
});

test("addDays crosses month ends", () => {
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
});

test("createArgs gives an event with no stated end a 1-minute length (the connector refuses end == start)", () => {
  const ev = { summary: "S", location: "L", description: "D", allDay: false };
  assert.equal(createArgs({ ...ev, startTime: "2026-12-11T17:00:00", endTime: "2026-12-11T17:00:00" }).endTime, "2026-12-11T17:01:00");
  assert.equal(createArgs({ ...ev, startTime: "2026-12-31T23:59:00", endTime: "2026-12-31T23:59:00" }).endTime, "2027-01-01T00:00:00");
  assert.equal(createArgs({ ...ev, startTime: "2026-12-11T09:15:00", endTime: "2026-12-11T11:00:00" }).endTime, "2026-12-11T11:00:00");
  const all = createArgs({ ...ev, allDay: true, startTime: "2026-12-11", endTime: "2026-12-12" });
  assert.deepEqual([all.allDay, all.startTime, all.endTime], [true, "2026-12-11T00:00:00", "2026-12-12T00:00:00"]);
});

test("checkDraft enforces the submission id, optional link, town, date and midnight start", () => {
  const today = "2026-12-11";
  const id = "sub-20261211-abcd1234";
  const link = "https://example.org/concert";
  const c = { id, kind: "submission", town: "La Garriga", url: null, date: {
    dateStart: today, timeStart: "00:00", dateEnd: today, timeEnd: null,
  } };
  const d = {
    summary: "Concert | Concert | Concierto", location: "Auditori Municipal, La Garriga",
    description: `[en]\nA concert.\n[ca]\nUn concert.\n[es]\nUn concierto.\n[links]\n[meta]\nsource: submission:${id}\nadded: ${today}`,
    startTime: today + "T00:00:00", endTime: today + "T00:00:00", allDay: false,
  };
  const problems = (draft, candidate = c) => checkDraft(draft, candidate, today).join("\n");
  assert.equal(problems(d), "");
  const untilTwo = {...c, date:{...c.date,timeEnd:"02:00"}};
  assert.match(problems({...d,endTime:today+"T00:01:00"},untilTwo), /end time/);
  assert.equal(problems({...d,endTime:today+"T02:00:00"},untilTwo),"");
  assert.match(problems({ ...d, location: "Auditori Municipal, Barcelona" }), /location/);
  assert.match(problems({ ...d, allDay: true, startTime: today, endTime: addDays(today, 1) }), /start time/);
  assert.match(problems({ ...d, startTime: "2026-12-12T00:00:00", endTime: "2026-12-12T00:00:00" }), /start date/);
  assert.match(problems({ ...d, description: d.description.replace(id, "sub-20261211-dcba4321") }), /source must be/);
  assert.match(problems(d, { ...c, sameDayOnCalendar: [{ source: `submission:${id}` }] }), /already on the calendar/);
  assert.match(problems(d, { ...c, url: link }), /web must be/);
  const withWeb = { ...d, description: d.description.replace("[links]\n", `[links]\nweb: ${link}\n`) };
  assert.match(problems(withWeb), /web must be omitted/);
  assert.equal(problems(withWeb, { ...c, url: link }), "");
});

test("sessions with distinct explicit start times on one day are different events, whatever their titles", () => {
  const a = {
    summary: "Winter Concert | Concert d’hivern | Concierto de invierno", location: "Auditori Municipal, La Garriga",
    allDay: false, startTime: "2026-12-12T10:00:00", endTime: "2026-12-12T11:00:00",
  };
  assert.equal(sameEvent(a, { ...a, startTime: "2026-12-12T18:00:00", endTime: "2026-12-12T19:00:00" }), false);
  // A recorded publication keeps only the summary and start time.
  assert.equal(sameEvent({ summary: a.summary, startTime: "2026-12-12T18:00:00" }, a), false);
  assert.equal(sameEvent(a, { ...a, endTime: "2026-12-12T12:00:00" }), true);
  // An all-day entry has no explicit time: the title decides.
  assert.equal(sameEvent(a, { ...a, allDay: true, startTime: "2026-12-12", endTime: "2026-12-13" }), true);
});

test("checkDraft refuses a submission whose revised earlier version is already on the calendar on any day", () => {
  const today = "2026-12-11";
  const id = "sub-20261211-abcd1234";
  const earlier = "sub-20261211-00000001";
  const c = { id, kind: "submission", town: "La Garriga", url: null, submission: { revises: [earlier] },
    date: { dateStart: "2026-12-13", timeStart: "18:00", dateEnd: "2026-12-13", timeEnd: null },
    sameDayOnCalendar: [], revisedOnCalendar: [{ day: "2026-12-12", title: "Concert", location: "Auditori", source: `submission:${earlier}` }],
  };
  const d = {
    summary: "Concert | Concert | Concierto", location: "Auditori Municipal, La Garriga",
    description: `[en]\nA concert.\n[ca]\nUn concert.\n[es]\nUn concierto.\n[links]\n[meta]\nsource: submission:${id}\nadded: ${today}`,
    startTime: "2026-12-13T18:00:00", endTime: "2026-12-13T18:00:00", allDay: false,
  };
  assert.match(checkDraft(d, c, today).join("\n"), new RegExp(`earlier version.*submission:${earlier}.*2026-12-12`));
  assert.deepEqual(checkDraft(d, { ...c, revisedOnCalendar: [] }, today), []);
});

test("readCalendar indexes submission sources outside the listing's date window", async (t) => {
  const src = "submission:sub-20261211-00000001";
  t.mock.method(globalThis, "fetch", async () => new Response([
    "BEGIN:VCALENDAR", "VERSION:2.0",
    "BEGIN:VEVENT", "UID:past", "DTSTART:20261211T170000Z", "DTEND:20261211T180000Z", "SUMMARY:Concert",
    "LOCATION:Hall\\, La Garriga", `DESCRIPTION:[en]\\nA concert.\\n[meta]\\nsource: ${src}`, "END:VEVENT",
    "BEGIN:VEVENT", "UID:far", "DTSTART;VALUE=DATE:20280101", "DTEND;VALUE=DATE:20280102", "SUMMARY:Far",
    "DESCRIPTION:[meta]\\nsource: submission:sub-20261211-00000002", "END:VEVENT",
    "BEGIN:VEVENT", "UID:gone", "DTSTART;VALUE=DATE:20261201", "STATUS:CANCELLED", "SUMMARY:Gone",
    "DESCRIPTION:[meta]\\nsource: submission:sub-20261211-00000003", "END:VEVENT",
    "END:VCALENDAR", "",
  ].join("\r\n")));
  // Three days later the listing window no longer holds the event, but the feed still does.
  const { existing, byDay, bySource } = await readCalendar("2026-12-14", { daysAhead: 366, maxPerSeries: 10000 });
  assert.equal(existing.length, 0);
  assert.equal(byDay.size, 0);
  assert.deepEqual(bySource.get(src), [{ day: "2026-12-11", title: "Concert", location: "Hall, La Garriga", source: src }]);
  assert.equal(bySource.get("submission:sub-20261211-00000002")?.[0].day, "2028-01-01");
  assert.equal(bySource.has("submission:sub-20261211-00000003"), false);
});

test("checkDraft refuses [meta] with more than one source, so approval and the calendar index read the same one", () => {
  const today = "2026-12-11";
  const id = "sub-20261211-abcd1234";
  const c = { id, kind: "submission", town: "La Garriga", url: null, submission: { id },
    date: { dateStart: today, timeStart: "18:00", dateEnd: today, timeEnd: null } };
  const meta = lines => ({
    summary: "Concert | Concert | Concierto", location: "Auditori Municipal, La Garriga",
    description: `[en]\nA concert.\n[ca]\nUn concert.\n[es]\nUn concierto.\n[links]\n[meta]\n${lines.join("\n")}\nadded: ${today}`,
    startTime: today + "T18:00:00", endTime: today + "T18:00:00", allDay: false,
  });
  assert.deepEqual(checkDraft(meta([`source: submission:${id}`]), c, today), []);
  for (const lines of [
    ["source: https://example.org/other", `source: submission:${id}`],
    [`source: submission:${id}`, `source: submission:${id}`],
    ["source:https://example.org/other", `source: submission:${id}`],
    // The right source first, then a second one the [meta] parser's lowercase keys would not see.
    [`source: submission:${id}`, "SOURCE: https://example.org/other"],
  ]) assert.match(checkDraft(meta(lines), c, today).join("\n"), /source/, lines.join(" / "));
  assert.match(checkDraft(meta([`source: submission:${id}`, `added: ${today}`]), c, today).join("\n"), /added.*twice/);
});

test("checkDraft requires a submission's form key, the link between copies of one form sent from several IPs", () => {
  const today = "2026-12-11";
  const id = "sub-20261211-abcd1234";
  const c = { id, kind: "submission", town: "La Garriga", url: null, submission: { id, idempotencyId: "form-key-1" },
    date: { dateStart: today, timeStart: "18:00", dateEnd: today, timeEnd: null } };
  const form = formKeyOf("form-key-1");
  assert.match(form, /^[a-f0-9]{16}$/);
  assert.notEqual(form, formKeyOf("form-key-2"));
  const draft = extra => ({
    summary: "Concert | Concert | Concierto", location: "Auditori Municipal, La Garriga",
    description: `[en]\nA concert.\n[ca]\nUn concert.\n[es]\nUn concierto.\n[links]\n[meta]\nsource: submission:${id}\n${extra}added: ${today}`,
    startTime: today + "T18:00:00", endTime: today + "T18:00:00", allDay: false,
  });
  assert.deepEqual(checkDraft(draft(`form: ${form}\n`), c, today), []);
  assert.match(checkDraft(draft(""), c, today).join("\n"), new RegExp(`form must be ${form}`));
  assert.match(checkDraft(draft(`form: ${formKeyOf("form-key-2")}\n`), c, today).join("\n"), /form must be/);
  // A submission without an idempotency id, and a town-hall event, carry no form key.
  const legacy = { ...c, submission: { id } };
  assert.deepEqual(checkDraft(draft(""), legacy, today), []);
  assert.match(checkDraft(draft(`form: ${form}\n`), legacy, today).join("\n"), /form must be omitted/);
  // An indented [meta] header makes the calendar index read the whole description, so it would take an
  // earlier form line in another block; the draft is refused even though its source and [meta] form match.
  const indented = earlier => ({ ...draft(`form: ${form}\n`),
    description: draft(`form: ${form}\n`).description.replace("[en]\nA concert.\n", `[en]\nA concert.\n${earlier}`).replace("\n[meta]\n", "\n  [meta]\n") });
  assert.deepEqual(checkDraft(indented(""), c, today), []);
  assert.match(checkDraft(indented(`form: ${formKeyOf("form-key-2")}\n`), c, today).join("\n"), /form must be/);
});

test("readCalendar indexes calendar events by their submission form key", async (t) => {
  const form = formKeyOf("shared-key");
  t.mock.method(globalThis, "fetch", async () => new Response([
    "BEGIN:VCALENDAR", "VERSION:2.0",
    "BEGIN:VEVENT", "UID:a", "DTSTART;VALUE=DATE:20261212", "DTEND;VALUE=DATE:20261213", "SUMMARY:Concert",
    `DESCRIPTION:[en]\\nA concert.\\n[meta]\\nsource: submission:sub-20261211-00000001\\nform: ${form}`, "END:VEVENT",
    "END:VCALENDAR", "",
  ].join("\r\n")));
  const { byForm } = await readCalendar("2026-12-11", { daysAhead: 366, maxPerSeries: 10000 });
  assert.deepEqual(byForm.get(form), [{ day: "2026-12-12", title: "Concert", location: "", source: "submission:sub-20261211-00000001" }]);
});

test("checkDraft refuses a [meta] source the calendar index would read differently (indented header, other source line earlier)", () => {
  const today = "2026-12-11";
  const id = "sub-20261211-abcd1234";
  const c = { id, kind: "submission", town: "La Garriga", url: null, submission: { id },
    date: { dateStart: today, timeStart: "18:00", dateEnd: today, timeEnd: null } };
  const draft = {
    summary: "Concert | Concert | Concierto", location: "Auditori Municipal, La Garriga",
    description: `[en]\nA concert.\nsource: https://example.org/other\n[ca]\nUn concert.\n[es]\nUn concierto.\n[links]\n  [meta]\nsource: submission:${id}\nadded: ${today}`,
    startTime: today + "T18:00:00", endTime: today + "T18:00:00", allDay: false,
  };
  assert.match(checkDraft(draft, c, today).join("\n"), /source must be one value/);
});

// Round 12: what the calendar index reads must agree with the draft even when the draft should carry no form key.
test("checkDraft refuses a town-hall draft whose stray form line the calendar index would read (index to draft)", async (t) => {
  const stray = formKeyOf("someone-elses-form");
  // An indented [meta] header: the index reads the whole description and takes the form line in [en].
  const draft = { ...good(), description: good().description
    .replace("Price not published.", `Price not published.\nform: ${stray}`).replace("\n[meta]\n", "\n  [meta]\n") };
  // A form line in [en] under a proper [meta] header is not read by the index, and is accepted as text.
  const plain = { ...good(), description: good().description.replace("Price not published.", `Price not published.\nform: ${stray}`) };
  const ics = ev => ev.description.replace(/\\/g, "\\\\").replace(/[;,]/g, m => `\\${m}`).replace(/\n/g, "\\n");
  const feed = ev => ["BEGIN:VCALENDAR", "VERSION:2.0",
    "BEGIN:VEVENT", "UID:a", "DTSTART;TZID=Europe/Madrid:20261212T170000", "DTEND;TZID=Europe/Madrid:20261212T180000",
    "SUMMARY:Variety Show", `DESCRIPTION:${ics(ev)}`, "END:VEVENT", "END:VCALENDAR", ""].join("\r\n");
  for (const [ev, indexed] of [[draft, true], [plain, false], [good(), false]]) {
    t.mock.method(globalThis, "fetch", async () => new Response(feed(ev)));
    const { byForm } = await readCalendar(TODAY, { daysAhead: 366, maxPerSeries: 10000 });
    t.mock.restoreAll();
    assert.equal(byForm.has(stray), indexed, ev.description);
    const problems = checkDraft(ev, cand, TODAY).join("\n");
    if (indexed) assert.match(problems, /form must be omitted/);
    else assert.doesNotMatch(problems, /form/);
  }
});

// Round 16: receipts of recorded creates stay on the shared ledger (round 18: until both their day and horizon pass).
const receiptUrl = "https://www.ametlla.cat/actualitat/agenda/varietes-show.html";
const receiptLedger = createdAt => ({
  "A|x|ff": { run: "A", id: "x", fingerprint: "ff", summary: "Show | Espectacle | Espectáculo", startTime: "2026-12-12T17:00:00",
    source: receiptUrl, issuedAt: createdAt, eventId: "calendar-x", createdAt },
  "A|y|ee": { run: "A", id: "y", fingerprint: "ee", summary: "Fair | Fira | Feria", startTime: "2026-12-13",
    source: "submission:sub-20261211-0000000a", issuedAt: createdAt, eventId: "calendar-y", createdAt },
  // A reservation (no receipt): pruning never touches it.
  "A|z|dd": { run: "A", id: "z", fingerprint: "dd", summary: "Talk | Xerrada | Charla", startTime: "2026-12-12T19:00:00",
    source: receiptUrl.replace("varietes-show", "talk"), issuedAt: createdAt },
});

test("a receipt is kept whatever a calendar snapshot shows: pruning never depends on one read of the feed", async (t) => {
  const now = Date.parse("2026-12-11T12:00:00Z");
  const ledger = receiptLedger(new Date(now - 3600e3).toISOString());
  // The feed has x (17:00 Madrid is 16:00 UTC) and y (all day); a later read in the same run may not.
  t.mock.method(globalThis, "fetch", async () => new Response(["BEGIN:VCALENDAR", "VERSION:2.0",
    "BEGIN:VEVENT", "UID:x", "DTSTART:20261212T160000Z", "DTEND:20261212T170000Z", "SUMMARY:Show",
    `DESCRIPTION:[meta]\\nsource: ${receiptUrl}`, "END:VEVENT",
    "BEGIN:VEVENT", "UID:y", "DTSTART;VALUE=DATE:20261213", "DTEND;VALUE=DATE:20261214", "SUMMARY:Fair",
    "DESCRIPTION:[meta]\\nsource: submission:sub-20261211-0000000a", "END:VEVENT", "END:VCALENDAR", ""].join("\r\n")));
  const calendar = await readCalendar("2026-12-11");
  assert.equal(calendar.bySource.get(receiptUrl).length, 1);
  const kept = pruneReceipts(ledger, "2026-12-11", now);
  assert.deepEqual(kept.ledger, ledger);
  assert.deepEqual(kept.pruned, []);
});

test("a receipt older than the horizon and for a day already past is pruned without the calendar showing it", () => {
  const now = Date.parse("2026-12-14T12:00:00Z");
  assert.ok(RECEIPT_DAYS >= 7);
  // On 2026-12-14 both receipts (2026-12-12, 2026-12-13) are for a past day; the young ones stay.
  const young = receiptLedger(new Date(now - (RECEIPT_DAYS * 24 - 1) * 3600e3).toISOString());
  assert.deepEqual(Object.keys(pruneReceipts(young, "2026-12-14", now).ledger).sort(), ["A|x|ff", "A|y|ee", "A|z|dd"]);
  const old = receiptLedger(new Date(now - (RECEIPT_DAYS * 24 + 1) * 3600e3).toISOString());
  assert.deepEqual(Object.keys(pruneReceipts(old, "2026-12-14", now).ledger), ["A|z|dd"]);
  // On 2026-12-13 the x receipt (2026-12-12) is old and for a past day; y (that day) stays, old as it is.
  assert.deepEqual(Object.keys(pruneReceipts(old, "2026-12-13", now).ledger).sort(), ["A|y|ee", "A|z|dd"]);
  // A receipt whose createdAt does not parse is never counted as old.
  assert.deepEqual(Object.keys(pruneReceipts(receiptLedger("not a time"), "2026-12-14", now).ledger).sort(), ["A|x|ff", "A|y|ee", "A|z|dd"]);
});

test("receipts count as on the calendar for the collector, by source page, day and start time", () => {
  const ledger = receiptLedger("2026-12-11T10:00:00.000Z");
  const known = addReceiptsToKnown(new Map(), ledger);
  assert.equal(isOnCalendar(known, receiptUrl, { dateStart: "2026-12-12", timeStart: "17:00" }), true);
  assert.equal(isOnCalendar(known, receiptUrl, { dateStart: "2026-12-12", timeStart: "18:00" }), false);
  // A reservation is not a receipt: the collector does not drop it (publish-list blocks on it instead).
  assert.equal(isOnCalendar(known, receiptUrl.replace("varietes-show", "talk"), { dateStart: "2026-12-12", timeStart: "19:00" }), false);
});

// Round 18: a receipt is kept for at least RECEIPT_DAYS after it was recorded, and until its day has
// passed, whichever is later: a create recorded at 23:59 Madrid is still on the ledger at 00:01.
test("a receipt recorded just before Madrid midnight survives a run just after it", () => {
  // 23:59 Madrid on 2026-12-12 is 22:59 UTC (CET); the next run is two minutes later, on 2026-12-13.
  const recorded = "2026-12-12T22:59:00.000Z";
  const now = Date.parse("2026-12-12T23:01:00Z");
  const ledger = receiptLedger(recorded);
  const kept = pruneReceipts(ledger, "2026-12-13", now);
  assert.deepEqual(kept.ledger, ledger);
  assert.deepEqual(kept.pruned, []);
  // Only once both its day has passed and RECEIPT_DAYS have gone by is a receipt pruned.
  const later = Date.parse(recorded) + RECEIPT_DAYS * 864e5 + 60e3;
  assert.deepEqual(Object.keys(pruneReceipts(ledger, "2026-12-20", later).ledger), ["A|z|dd"]);
  // A receipt older than RECEIPT_DAYS for a day still to come stays until that day has passed.
  assert.deepEqual(Object.keys(pruneReceipts(ledger, "2026-12-12", later).ledger).sort(), ["A|x|ff", "A|y|ee", "A|z|dd"]);
});

// Round 19: no parse depends on, or leaves behind, zones in ical.js's process-wide registry.
test("readCalendar and parseIcalFeed read zones from their own feed and leave the process registry as it was", async (t) => {
  const ICAL = (await import("ical.js")).default;
  const { parseIcalFeed } = await import("./lib.mjs");
  const madrid = ["BEGIN:VTIMEZONE", "TZID:Europe/Madrid", "BEGIN:STANDARD", "TZOFFSETFROM:+0100", "TZOFFSETTO:+0100",
    "TZNAME:CET", "DTSTART:19700101T000000", "END:STANDARD", "END:VTIMEZONE"];
  const src = "submission:sub-20261211-00000009";
  // 00:30 Madrid on 2026-12-13 is 23:30 UTC on 2026-12-12: the day is right only with the feed's zone.
  t.mock.method(globalThis, "fetch", async () => new Response(["BEGIN:VCALENDAR", "VERSION:2.0", ...madrid,
    "BEGIN:VEVENT", "UID:late", "DTSTART;TZID=Europe/Madrid:20261213T003000", "DTEND;TZID=Europe/Madrid:20261213T013000",
    "SUMMARY:Late", `DESCRIPTION:[meta]\\nsource: ${src}`, "END:VEVENT", "END:VCALENDAR", ""].join("\r\n")));
  const { bySource } = await readCalendar("2026-12-11", { daysAhead: 366, maxPerSeries: 10000 });
  assert.equal(bySource.get(src)?.[0].day, "2026-12-13");
  assert.equal(ICAL.TimezoneService.has("Europe/Madrid"), false, "readCalendar leaves no zone registered");
  // A feed without a Madrid definition: a UTC time is still shown in La Garriga time (18:30Z is 19:30
  // in December), whatever an earlier parse registered; a time in an undefined zone keeps its wall time.
  const tagamanent = ["BEGIN:VCALENDAR", "VERSION:2.0",
    "BEGIN:VEVENT", "UID:z", "DTSTART:20261215T183000Z", "DTEND:20261215T193000Z", "SUMMARY:Utc", "END:VEVENT",
    "BEGIN:VEVENT", "UID:m", "DTSTART;TZID=Europe/Madrid:20261216T183000", "SUMMARY:Named", "END:VEVENT",
    "END:VCALENDAR", ""].join("\r\n");
  const items = parseIcalFeed(tagamanent, { from: "2026-12-01", to: "2026-12-31" });
  assert.deepEqual(items.map(i => i.dates[0]), [
    { dateStart: "2026-12-15", timeStart: "19:30", dateEnd: "2026-12-15", timeEnd: "20:30" },
    { dateStart: "2026-12-16", timeStart: "18:30", dateEnd: "2026-12-16", timeEnd: "18:30" },
  ]);
  const own = parseIcalFeed(["BEGIN:VCALENDAR", "VERSION:2.0", ...madrid,
    "BEGIN:VEVENT", "UID:o", "DTSTART;TZID=Europe/Madrid:20261217T183000", "SUMMARY:Own", "END:VEVENT", "END:VCALENDAR", ""].join("\r\n"),
  { from: "2026-12-01", to: "2026-12-31" });
  assert.equal(own[0].dates[0].timeStart, "18:30");
  assert.equal(ICAL.TimezoneService.has("Europe/Madrid"), false, "parseIcalFeed leaves no zone registered");
});

// Round 20. A feed that defines its own UTC zone leaves ical.js's built-in UTC alias for later feeds.
test("parseIcalFeed reads a later feed's TZID=UTC time as UTC after a feed that defined UTC, as in a fresh process", async () => {
  const { spawnSync } = await import("node:child_process");
  const lib = new URL("./lib.mjs", import.meta.url).href;
  const vcal = lines => ["BEGIN:VCALENDAR", "VERSION:2.0", ...lines, "END:VCALENDAR", ""].join("\r\n");
  const defining = vcal(["BEGIN:VTIMEZONE", "TZID:UTC", "BEGIN:STANDARD", "TZOFFSETFROM:+0000", "TZOFFSETTO:+0000",
    "TZNAME:UTC", "DTSTART:19700101T000000", "END:STANDARD", "END:VTIMEZONE",
    "BEGIN:VEVENT", "UID:d", "DTSTART;TZID=UTC:20261214T100000", "SUMMARY:Defined", "END:VEVENT"]);
  // 18:30 UTC is 19:30 in La Garriga in December.
  const naming = vcal(["BEGIN:VEVENT", "UID:n", "DTSTART;TZID=UTC:20261215T183000", "SUMMARY:Named", "END:VEVENT"]);
  const script = `
    import { parseIcalFeed } from ${JSON.stringify(lib)};
    const [defining, naming] = JSON.parse(process.argv[1]);
    const run = text => parseIcalFeed(text, { from: "2026-12-01", to: "2026-12-31" }).map(i => i.dates[0].timeStart);
    if (process.argv[2] !== "fresh") run(defining);
    console.log(JSON.stringify(run(naming)));`;
  const times = mode => {
    const child = spawnSync(process.execPath, ["--input-type=module", "-e", script, JSON.stringify([defining, naming]), mode], { encoding: "utf8" });
    assert.equal(child.status, 0, child.stderr);
    return JSON.parse(child.stdout);
  };
  assert.deepEqual(times("fresh"), ["19:30"]);
  assert.deepEqual(times("warm"), ["19:30"], "a feed's own UTC zone must not remove the built-in alias");
});

test("townIn picks the town a listing's location ends with, by alias and without accents", async () => {
  const { townIn } = await import("./lib.mjs");
  const towns = ["La Garriga", "Granollers", "Les Franqueses del Vallès", "Corró d'Avall:Les Franqueses del Vallès", "Lliçà d'Amunt", "Montseny"];
  assert.equal(townIn("Casino la Garriga, Passeig 99, La Garriga, Barcelona, Spain", towns), "La Garriga");
  assert.equal(townIn("Teatre Auditori de Granollers", towns), "Granollers");
  assert.equal(townIn("Plaça de l'Espolsada, Corró d'Avall", towns), "Les Franqueses del Vallès");
  assert.equal(townIn("Ateneu L'Aliança, Llica d'Amunt.", towns), "Lliçà d'Amunt");
  // A town named at the end wins over one named earlier in the venue's name.
  assert.equal(townIn("Sala Granollers, La Garriga", towns), "La Garriga");
  // A street or venue named after one of our towns doesn't count when the address ends in another town.
  assert.equal(townIn("Carrer de Granollers, Mollet del Vallès", towns), null);
  assert.equal(townIn("Casino, Passeig 99, 08530 La Garriga, Barcelona, Spain", towns), "La Garriga");
  // Outside the list, or only part of a word.
  assert.equal(townIn("Museu Abelló, Mollet del Vallès", towns), null);
  assert.equal(townIn("Granollersa", towns), null);
  assert.equal(townIn("", towns), null);
});

for (const [location, town] of [
  ["Carrer de Granollers 12 08100 Mollet del Vallès", "Granollers"],
  ["Carrer de la Garriga 5 08001 Barcelona", "La Garriga"],
]) {
  test(`townIn ignores the street name before the postcode in ${location}`, async () => {
    const { townIn } = await import("./lib.mjs");
    assert.equal(townIn(location, [town]), null);
  });
}

test("townIn reads the municipality after the last postcode when present", async () => {
  const { townIn } = await import("./lib.mjs");
  const towns = ["La Garriga", "Granollers"];
  assert.equal(townIn("Carrer Major 3 08530 La Garriga", towns), "La Garriga");
  assert.equal(townIn("Plaça de l'Església 08100 Granollers", towns), "Granollers");
  assert.equal(townIn("Sala, 08400 Granollers 08100 Mollet del Vallès, Barcelona, Spain", towns), null);
  assert.equal(townIn("La Garriga 08530", towns), "La Garriga");
});

test("rssTextDate reads a Catalan date and the time written after it", async () => {
  const { rssTextDate } = await import("./lib.mjs");
  assert.deepEqual(rssTextDate("JAZZ\n11 de desembre de 2026 | 20.00h | Casino de Granollers Club de Ritme"),
    { dateStart: "2026-12-11", timeStart: "20:00", dateEnd: "2026-12-11", timeEnd: null });
  assert.deepEqual(rssTextDate("Divendres 30 d’octubre de 2026, a les 9:30 h"),
    { dateStart: "2026-10-30", timeStart: "09:30", dateEnd: "2026-10-30", timeEnd: null });
  assert.deepEqual(rssTextDate("Dimarts 6 d'octubre 2026"), { dateStart: "2026-10-06", timeStart: null, dateEnd: "2026-10-06", timeEnd: null });
  assert.equal(rssTextDate("31 de febrer de 2027 | 20.00h"), null);
  assert.equal(rssTextDate("Concert de Nadal, entrada lliure"), null);
});

test("parseTextDatedRss takes each post's event date from its text and places it at the venue", async () => {
  const { parseTextDatedRss } = await import("./lib.mjs");
  const xml = `<rss><channel>
    <item><title>JAZZGRANOLLERS ALL STARS</title><link>https://jazzgranollers.com/jazzgranollers-all-stars-3/</link>
      <pubDate>Mon, 07 Dec 2026 11:00:00 +0000</pubDate>
      <content:encoded><![CDATA[<p>11 de desembre de 2026 | 20.00h | Casino de Granollers Club de Ritme</p><p>Entrada 10&nbsp;€</p>]]></content:encoded></item>
    <item><title>Fotos del concert</title><link>https://jazzgranollers.com/fotos/</link><description>Gràcies a tothom!</description></item>
  </channel></rss>`;
  const items = parseTextDatedRss(xml, { town: "Granollers", url: "https://jazzgranollers.com/feed/", venue: "Casino de Granollers Club de Ritme" });
  assert.equal(items.length, 1);
  assert.deepEqual(items.dropped, { noDate: 1 });
  const [it] = items;
  assert.equal(it.title, "JAZZGRANOLLERS ALL STARS");
  assert.equal(it.url, "https://jazzgranollers.com/jazzgranollers-all-stars-3/");
  assert.equal(it.town, "Granollers");
  assert.equal(it.location, "Casino de Granollers Club de Ritme, Granollers");
  assert.deepEqual(it.dates, [{ dateStart: "2026-12-11", timeStart: "20:00", dateEnd: "2026-12-11", timeEnd: null }]);
  assert.match(it.feedText, /Entrada 10/);
});

test("readUnbrowser with towns takes each event's town from its location and drops other towns", async () => {
  const src = {
    town: "El 9 Nou agenda", url: "https://agenda.el9nou.cat/valles-oriental", maxPages: 1,
    towns: ["La Garriga", "Granollers", "Bellavista:Les Franqueses del Vallès"],
  };
  let schema;
  const items = await readUnbrowser(async (endpoint, { options }) => {
    schema = options.outputSchema;
    return extracted([
      { title: "Jam", url: "/e/jam", dateStart: "2026-12-27", location: "Casino, La Garriga" },
      { title: "Concert", url: "/e/concert", dateStart: "2026-12-20", location: "Sala Bellavista" },
      { title: "Expo", url: "/e/expo", dateStart: "2026-12-20", location: "Museu Abelló, Mollet del Vallès" },
      { title: "Fira", url: "/e/fira", dateStart: "2026-12-20" },
    ]);
  }, src, unbrowserWindow);
  assert.deepEqual(items.map(it => [it.title, it.town, it.location]), [
    ["Jam", "La Garriga", "Casino, La Garriga"],
    ["Concert", "Les Franqueses del Vallès", "Sala Bellavista, Les Franqueses del Vallès"],
  ]);
  assert.deepEqual(items.dropped, { noUrl: 0, offHost: 0, badDate: 0, noTitle: 0, offTown: 2 });
  assert.match(schema.properties.events.items.properties.location.description, /then the town/);
});

test("parseIcalFeed resolves description links against the feed's own site", async () => {
  const { parseIcalFeed } = await import("./lib.mjs");
  const feed = ["BEGIN:VCALENDAR", "VERSION:2.0", "BEGIN:VEVENT", "UID:1", "DTSTART;VALUE=DATE:20261227", "DTEND;VALUE=DATE:20261228",
    "SUMMARY:Jam", "URL:https://www.bcnswing.org/moguda/jam/2026-12-27/", "LOCATION:Casino la Garriga\\, Passeig 99\\, La Garriga",
    "DESCRIPTION:<a href=\"/info\">Info</a>", "END:VEVENT", "END:VCALENDAR"].join("\r\n");
  const [it] = parseIcalFeed(feed, { from: "2026-12-13", to: "2027-01-27", baseUrl: "https://www.bcnswing.org/organitzador/x/?ical=1" });
  assert.equal(it.location, "Casino la Garriga, Passeig 99, La Garriga");
  assert.match(it.feedText, /https:\/\/www\.bcnswing\.org\/info/);
});

test("venue feed expands old series, honoring skips, cancellations and dates moved into the window", async () => {
  const {parseIcalFeed} = await import("./lib.mjs");
  const feed = `BEGIN:VCALENDAR
VERSION:2.0
BEGIN:VEVENT
UID:club
SUMMARY:Club
URL:https://example.org/club
DTSTART:20260315T100000Z
DTEND:20260315T110000Z
RRULE:FREQ=WEEKLY
EXDATE:20260405T100000Z
END:VEVENT
BEGIN:VEVENT
UID:club
RECURRENCE-ID:20260412T100000Z
STATUS:CANCELLED
END:VEVENT
BEGIN:VEVENT
UID:club
RECURRENCE-ID:20260419T100000Z
DTSTART:20260411T140000Z
DTEND:20260411T150000Z
SUMMARY:Extra club
END:VEVENT
END:VCALENDAR`;
  const items = parseIcalFeed(feed, {from:"2026-03-22", to:"2026-04-15"});
  assert.deepEqual(items.map(i => [i.title,i.url,i.dates[0].dateStart,i.dates[0].timeStart,i.dates[0].timeEnd]).sort(), [
    ["Club","https://example.org/club","2026-03-22","11:00","12:00"],
    ["Club","https://example.org/club","2026-03-29","12:00","13:00"],
    ["Extra club","https://example.org/club","2026-04-11","16:00","17:00"]
  ]);
});

test("venue RDATE keeps the first day once, excludes dates and preserves all-day duration", async () => {
  const {parseIcalFeed} = await import("./lib.mjs");
  const feed = `BEGIN:VCALENDAR
VERSION:2.0
BEGIN:VEVENT
UID:fair
SUMMARY:Fair
DTSTART;VALUE=DATE:20261210
DTEND;VALUE=DATE:20261212
RDATE;VALUE=DATE:20261210,20261217,20261224
EXDATE;VALUE=DATE:20261217
END:VEVENT
END:VCALENDAR`;
  const items = parseIcalFeed(feed, {from:"2026-12-11", to:"2026-12-25"});
  assert.deepEqual(items.map(i => [i.dates[0].dateStart,i.dates[0].dateEnd]),
    [["2026-12-10","2026-12-11"], ["2026-12-24","2026-12-25"]]);
});

test("Diputació placeholder midnight stays untimed while other midnight sessions keep their start", () => {
  const occurrence = parseRss(RSS.replaceAll("17:00:00","00:00:00")).items[0].dates[0];
  assert.equal(occurrence.timeStart,null);
  assert.match(checkDraft(good(), {...cand,date:{...cand.date,timeStart:"00:00"}}, TODAY).join(" "),/start time/);
});

test("venue times skip prices and never treat a euro amount as an hour", async () => {
  const {rssTextDate} = await import("./lib.mjs");
  const prefix = "14 de desembre de 2026 | 12.50 €";
  assert.equal(rssTextDate(prefix+" | 19.00 h").timeStart,"19:00");
  assert.equal(rssTextDate(prefix).timeStart,null);
  for (const price of ["€12.50", "€ 12,50", "EUR 12.50", "12.50 EUR"]) {
    assert.equal(rssTextDate(`14 de desembre de 2026 | ${price}`).timeStart, null, price);
    assert.equal(rssTextDate(`14 de desembre de 2026 | ${price} | 19.00 h`).timeStart, "19:00", price);
  }
});

test("drafts and one-minute calendar exports respect the Madrid clock change", () => {
  const event = {...good(), startTime:"2027-03-28T02:30:00", endTime:"2027-03-28T03:30:00"};
  const candidate = {...cand,date:{dateStart:"2027-03-28",dateEnd:"2027-03-28",timeStart:"02:30"}};
  assert.match(checkDraft(event,candidate,TODAY).join(" "),/not a real/);
  const start = "2027-03-28T01:59:00";
  assert.equal(createArgs({...good(),startTime:start,endTime:start}).endTime,"2027-03-28T03:00:00");
});

test("an off-town Unbrowser row cannot hide the later valid copy", async () => {
  const event = {title:"Jam", url:"/e/jam", dateStart:"2026-12-27"};
  const items = await readUnbrowser(async () => extracted([event,{...event,location:"Casino, La Garriga"}]),
    {town:"Regional", url:"https://agenda.el9nou.cat/valles-oriental", maxPages:1, towns:["La Garriga"]}, unbrowserWindow);
  assert.deepEqual(items.map(i => i.town), ["La Garriga"]);
  assert.equal(items.dropped.offTown, 1);
});

test("Gencat treats an identical venue name at two addresses or in two towns as multi-venue", async () => {
  const {readGencat} = await import("./lib.mjs");
  const rows = [gencatRow("1"), gencatRow("1",{municipi:gencatSource.comarca+"/la-garriga"}),
    gencatRow("2"),gencatRow("2",{adre_a:"Carrer Major, 4"})];
  const items = await readGencat(async () => JSON.stringify(rows), gencatSource, gencatWindow);
  assert.equal(items.length, 0);
  assert.equal(items.dropped.multiVenue, 2);
});

test("addReceiptsToCalendar shows the receipt location or an empty string in every index", () => {
  const ledger = receiptLedger("2026-12-11T12:00:00Z");
  ledger["A|x|ff"].location = "Can Muntanyola";
  ledger["A|x|ff"].formKey = "form-x";
  ledger["A|y|ee"].formKey = "form-y";
  const calendar = { byDay: new Map(), bySource: new Map(), byForm: new Map() };
  addReceiptsToCalendar(calendar, ledger);
  for (const [key, location] of [["A|x|ff", "Can Muntanyola"], ["A|y|ee", ""]]) {
    const receipt = ledger[key];
    assert.equal(calendar.byDay.get(receipt.startTime.slice(0, 10))[0].location, location);
    assert.equal(calendar.bySource.get(receipt.source)[0].location, location);
    assert.equal(calendar.byForm.get(receipt.formKey)[0].location, location);
  }
});
