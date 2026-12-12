// The real history content: valid, generated page up to date, and linked from the events page.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { loadHistory } from "../history/lib/load.mjs";
import { renderHistory } from "../history/lib/render.mjs";
import { validateHistory } from "../history/lib/validate.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const content = () => loadHistory(join(root, "history/content"), join(root, "docs/history/facts.json"));

test("public/history.html is up to date", () => {
  const page = readFileSync(join(root, "public/history.html"), "utf8");
  assert.equal(page, renderHistory(content()), "run: node scripts/build-history.mjs");
});

test("the real content is valid", () => {
  const errors = validateHistory(content(), {
    imageExists: (file) => existsSync(join(root, "public/history/img", file)),
  });
  assert.deepEqual(errors, []);
});

test("the events page links to /history in all languages", () => {
  const html = readFileSync(join(root, "public/index.html"), "utf8");
  assert.match(html, /<a class="subtop" href="\/history" data-i="historyLink">/);
  const code = html.slice(html.indexOf("const T = {"), html.indexOf("const shareURL"));
  const { T } = vm.runInNewContext(code + ";({T})", {
    navigator: { language: "en" },
    URLSearchParams,
    localStorage: { getItem: () => null, setItem() {} },
  });
  for (const lang of ["en", "ca", "es"]) {
    assert.equal(typeof T[lang].historyLink, "string", `T.${lang}.historyLink`);
    assert.ok(T[lang].historyLink.trim().length > 0, `T.${lang}.historyLink is empty`);
  }
  assert.equal(T.en.historyLink, "History of La Garriga");
  assert.equal(T.ca.historyLink, "Història de la Garriga");
  assert.equal(T.es.historyLink, "Historia de La Garriga");
});
