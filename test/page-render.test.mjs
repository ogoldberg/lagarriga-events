// The page's list, weekly-classes panel and shared-link opening, run from public/index.html itself
// against a small stand-in DOM: only a weekly repeat counts as a class there, other repeats are listed day by day.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const html = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
// The page's main script, whole: it opens a block before CAL_ID and closes it at the end.
const start = html.lastIndexOf("<script>", html.indexOf("const CAL_ID")) + "<script>".length;
const code = html.slice(start, html.indexOf("</script>", start));

// An element that takes whatever the page sets on it; #list and #weekly keep their HTML for the asserts.
function element() {
  const el = {
    innerHTML: "", textContent: "", value: "", checked: false, hidden: false, href: "", dataset: {},
    options: [{ textContent: "" }], style: {},
    addEventListener() {}, setAttribute() {}, removeAttribute() {}, append() {}, remove() {}, click() {},
    matches: () => false, querySelector: () => null, querySelectorAll: () => [], closest: () => null,
    scrollIntoView() {}, focus() {}, reset() {}, showModal() {}, close() {},
  };
  return el;
}

const dayAfter = (n) => {
  const d = new Date(Date.now() + n * 864e5);
  return d.toISOString().slice(0, 10);
};
// Evening times, a few days ahead, so they fall inside the default 30-day range and are not over.
const at = (n, hh) => `${dayAfter(n)}T${hh}:00:00.000Z`;
const event = (id, seriesId, repeats, n) => ({
  id, seriesId, repeats, series: null, allDay: false,
  start: at(n, "17"), end: at(n, "18"),
  title: `${id} | ${id} | ${id}`, description: "", location: "Can Raspall, La Garriga",
});
const EVENTS = [
  event("yoga-1", "yoga", "WEEKLY", 3),
  event("train-1", "train", "DAILY", 3),
  event("train-2", "train", "DAILY", 4),
  event("ceramics-1", "ceramics", "MONTHLY", 5),
  event("talk", null, null, 5),
];

function runPage(search = "") {
  const els = new Map();
  const get = (sel) => { if (!els.has(sel)) els.set(sel, element()); return els.get(sel); };
  const document = {
    documentElement: {}, body: element(),
    querySelector: get, querySelectorAll: () => [], addEventListener() {}, createElement: element,
  };
  const window = { __SNAPSHOT__: { updated: new Date().toISOString(), events: EVENTS } };
  const store = {};
  vm.runInNewContext(code, {
    window, document, navigator: { language: "en" }, location: { search, origin: "https://agendalagarriga.org", pathname: "/" },
    localStorage: { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; } },
    URLSearchParams, URL, Intl, CSS: { escape: (s) => s }, setTimeout, clearTimeout,
    fetch: () => new Promise(() => {}), FormData: class {}, DOMParser: class {}, Blob: class {},
    HTMLDetailsElement: class {},
  });
  const ids = (sel) => [...get(sel).innerHTML.matchAll(/data-id="([^"]+)"/g)].map((m) => m[1]);
  return { list: ids("#list"), weekly: ids("#weekly"), showCls: get("#cls").checked };
}

test("a weekly class stays off the day list and is in the weekly panel", () => {
  const r = runPage();
  assert.equal(r.showCls, false);
  assert.ok(!r.list.includes("yoga-1"));
  assert.deepEqual(r.weekly, ["yoga-1"]);
});

test("a daily run and a monthly date are listed day by day, not as weekly classes", () => {
  const r = runPage();
  for (const id of ["train-1", "train-2", "ceramics-1", "talk"]) assert.ok(r.list.includes(id), id);
  assert.ok(!r.weekly.includes("train-1") && !r.weekly.includes("ceramics-1"));
});

test("a shared link to a weekly class turns on the classes so it is listed", () => {
  const r = runPage("?e=yoga-1");
  assert.equal(r.showCls, true);
  assert.ok(r.list.includes("yoga-1"));
});

test("a shared link to one day of a daily run leaves the classes switch alone", () => {
  const r = runPage("?e=train-2");
  assert.equal(r.showCls, false);
  assert.ok(r.list.includes("train-2"));
  assert.ok(!r.list.includes("yoga-1"));
});
