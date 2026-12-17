// The page's calendar exports (Google link and .ics), run from public/index.html itself.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import "./submission-dependencies.mjs";

const { submissionTowns } = await import("../api/submit.js");

const html = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
const code = html.slice(html.indexOf("const CAL_ID"), html.indexOf("const shareURL"));
const page = vm.runInNewContext(code + ";({gLink, icsFor, submissionTowns, parseDesc, T, seriesNote: e => quickNote(e), isClass})", {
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

test("the submission select uses every canonical town once and no aliases", () => {
  const names = Array.from(page.submissionTowns);
  assert.deepEqual(names, submissionTowns);
  assert.equal(names.length, new Set(names).size);
  assert.ok(names.includes("Les Franqueses del Vallès"));
  assert.ok(!names.includes("Corró d'Avall"));
  assert.ok(!names.some(name => name.includes(":")));
  assert.match(html, /#submit-town/);
  assert.match(html, /submissionTowns\.map/);
});

test("submission source metadata stays hidden and links can be empty", () => {
  const desc = page.parseDesc("[en]\nA concert.\n[ca]\nUn concert.\n[es]\nUn concierto.\n[links]\n[meta]\nsource: submission:sub-20261211-abcd1234");
  assert.equal(desc.en, "A concert.");
  assert.equal(desc.links.length, 0);
  assert.equal(desc.meta, undefined);
});

test("the submission dialog keeps input and id on retries, then resets them after success", async () => {
  const elements = new Map();
  const element = key => {
    if (!elements.has(key)) elements.set(key, {
      handlers: {},
      addEventListener(name, fn) { this.handlers[name] = fn; },
      showModal() { this.open = true; },
      focus() { this.focused = true; },
    });
    return elements.get(key);
  };
  const form = element("#submit-form");
  form.elements = { date: {}, t: {}, title: { value: "A private draft title" } };
  form.reset = () => { form.elements.title.value = ""; };
  const dialogCode = html.slice(html.indexOf("const submitDialog ="), html.indexOf("const evCtx ="));
  let response = { ok: false, json: async () => ({ error: "Tria una data." }) };
  const tracking = [];
  const sentIds = [];
  let generated = 0;
  vm.runInNewContext(dialogCode, {
    $: element, T: page.T, lang: "ca", esc: String, submissionTowns, AbortSignal,
    crypto: { randomUUID: () => `idempotency-id-${++generated}` },
    keyOf: () => "2026-12-11", addDays: () => "2027-12-11",
    submitBotIdReady: Promise.resolve(true),
    fetch: async (url, opts) => {
      assert.equal(url, "/api/submit");
      assert.equal(opts.headers["Accept-Language"], "ca");
      assert.equal(JSON.parse(opts.body).title, "A private draft title");
      sentIds.push(JSON.parse(opts.body).idempotencyId);
      if (!response) throw new DOMException("Timed out", "TimeoutError");
      return response;
    },
    FormData: class {
      constructor(node) { return Object.entries(node.elements).map(([k, v]) => [k, String(v.value || "")]); }
    },
    track: (...args) => tracking.push(args),
  });
  const evt = { preventDefault() {} };
  element("#submit-open").handlers.click();
  assert.ok(element("#submit-dialog").open);
  assert.equal(form.elements.date.min, "2026-12-11");
  assert.equal(form.elements.date.max, "2027-12-11");
  assert.ok(form.elements.t.value > 0);
  form.handlers.input();
  assert.equal(generated, 1);
  await form.handlers.submit(evt);
  assert.equal(form.elements.title.value, "A private draft title");
  assert.equal(element("#submit-status").textContent, "Tria una data.");
  assert.deepEqual(tracking, []);
  response = null;
  await form.handlers.submit(evt);
  assert.equal(form.elements.title.value, "A private draft title");
  assert.equal(element("#submit-status").textContent, page.T.ca.submitFailed);
  response = { ok: true, json: async () => ({ ok: true }) };
  await form.handlers.submit(evt);
  assert.equal(form.elements.title.value, "");
  assert.equal(element("#submit-status").textContent, page.T.ca.submitThanks);
  assert.ok(form.hidden);
  assert.deepEqual(tracking, [["submit_event"]]);
  element("#submit-open").handlers.click();
  form.elements.title.value = "A private draft title";
  form.handlers.input();
  await form.handlers.submit(evt);
  assert.deepEqual(sentIds, ["idempotency-id-1", "idempotency-id-1", "idempotency-id-1", "idempotency-id-2"]);
});

test("town filters put the municipality ahead of a street name, province or partial word", () => {
  const townOf = vm.runInNewContext(code + ";townOf", {navigator:{language:"ca"}, URLSearchParams});
  assert.equal(townOf("Carrer de la Garriga 7, 08400 Granollers, Barcelona, Spain"), "Granollers");
  assert.equal(townOf("Centre, Corró d’Avall"), "Les Franqueses del Vallès");
  assert.equal(townOf("Carrer de Granollers, Mollet del Vallès"), "");
  assert.equal(townOf("Carrer de Granollers 12 08100 Mollet del Vallès"), "");
  assert.equal(townOf("Carrer de la Garriga 5 08001 Barcelona"), "Barcelona");
  assert.equal(townOf("Carrer Major 3 08530 La Garriga, Barcelona, Spain"), "La Garriga");
  assert.equal(townOf("Carrer de Granollers 12 08100 Mollet del Vallès, Barcelona"), "");
  assert.equal(townOf("La Garriga 08530"), "La Garriga");
  assert.equal(townOf("Teatre, 08400 Granollers (Barcelona)"), "Granollers");
  assert.equal(townOf("Teatre, La Garriga (Barcelona)"), "La Garriga");
  assert.equal(townOf("Carrer de la Garriga 7, Barcelona"), "Barcelona");
  assert.equal(townOf("Carrer de Granollers 12, Barcelona, Spain"), "Barcelona");
  assert.equal(townOf("Ajuntament d'Abrera"), "Abrera");
  assert.equal(townOf("Granollersa"), "");
  assert.equal(townOf("Teatre, Barcelona"), "Barcelona");
  assert.equal(townOf("Teatre, Granollers, Vallès Oriental, Barcelona, Spain"), "Granollers");
  assert.equal(townOf("Teatre, La Garriga, 08530, Barcelona, Spain"), "La Garriga");
  assert.equal(townOf("Granollers - Granollersa"), "Granollers");
  assert.equal(townOf("Teatre, La Garriga 08530, Barcelona, Spain"), "La Garriga");
  assert.equal(townOf("Teatre, 08530 La Garriga, Barcelona, Spain"), "La Garriga");
});

// The owner's analytics switch (?me=1 / ?me=0), run from the page's own head script.
const optOut = (() => {
  const start = html.indexOf('const key = "lge.analytics-off"');
  const open = html.lastIndexOf("<script>", start) + "<script>".length;
  return html.slice(open, html.indexOf("</script>", start));
})();
const runOptOut = (href, stored = {}) => {
  const store = { ...stored };
  const inits = [];
  let replaced = null;
  const note = { hidden: true };
  const link = { href: "?me=0" };
  const listeners = [];
  const scriptEl = { parentNode: { insertBefore() {} } };
  const sandbox = {
    URL,
    location: { href },
    history: { state: null, replaceState: (_s, _t, u) => { replaced = String(u); } },
    localStorage: {
      getItem: k => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: k => { delete store[k]; },
    },
    document: {
      addEventListener: (_e, fn) => listeners.push(fn),
      getElementById: () => note,
      querySelector: () => link,
      createElement: () => ({}),
      getElementsByTagName: () => [scriptEl],
    },
  };
  sandbox.window = sandbox;
  vm.runInNewContext(optOut, sandbox);
  listeners.forEach(fn => fn());
  const loaded = !!sandbox.posthog && sandbox.posthog._i.length > 0;
  return { store, loaded, replaced, noteShown: !note.hidden, onLink: link.href };
};

test("?me=1 stores the switch, skips PostHog, shows the note and drops only me from the URL", () => {
  const r = runOptOut("https://agendalagarriga.org/?town=lagarriga&me=1");
  assert.equal(r.store["lge.analytics-off"], "1");
  assert.equal(r.loaded, false);
  assert.equal(r.noteShown, true);
  assert.equal(r.replaced, "https://agendalagarriga.org/?town=lagarriga");
  assert.equal(r.onLink, "https://agendalagarriga.org/?town=lagarriga&me=0");
});

test("a stored switch keeps PostHog off on later visits", () => {
  const r = runOptOut("https://agendalagarriga.org/", { "lge.analytics-off": "1" });
  assert.equal(r.loaded, false);
  assert.equal(r.replaced, null);
});

test("?me=0 clears the switch and PostHog loads again", () => {
  const r = runOptOut("https://agendalagarriga.org/?me=0", { "lge.analytics-off": "1" });
  assert.equal("lge.analytics-off" in r.store, false);
  assert.equal(r.loaded, true);
  assert.equal(r.noteShown, false);
});

test("the analytics note is translated in every language", () => {
  for (const k of ["analyticsOff", "analyticsOn"]) {
    for (const lang of ["en", "ca", "es"]) assert.ok(page.T[lang][k], `${lang}.${k}`);
  }
});

test("only a weekly repeat is a class; a daily run or a monthly date is listed day by day", () => {
  assert.equal(page.isClass(ev(madrid, { repeats: "WEEKLY" })), true);
  // A class with one moved date has no exportable series, but it is still a weekly class.
  assert.equal(page.isClass(ev(null, { seriesId: "x", repeats: "WEEKLY" })), true);
  assert.equal(page.isClass(ev({ ...madrid, rrule: "FREQ=DAILY;COUNT=5" }, { repeats: "DAILY" })), false);
  assert.equal(page.isClass(ev({ ...madrid, rrule: "FREQ=MONTHLY;BYDAY=3SA" }, { repeats: "MONTHLY" })), false);
  assert.equal(page.isClass(ev({ ...madrid, rrule: null, rdates: ["2026-12-22T17:30:00.000Z"] }, { repeats: null })), false);
  assert.equal(page.isClass(ev(null)), false);
});
