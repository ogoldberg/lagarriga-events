import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import * as checker from "../scripts/check-history-links.mjs";
import { checkLinks } from "../scripts/check-history-links.mjs";

const url = "https://example.com/source";

test("a successful HEAD request checks the link with the checker user agent", async () => {
  const calls = [];
  const results = await checkLinks([url], {
    fetch: async (target, { method, headers }) => {
      calls.push([target, method, new Headers(headers).get("User-Agent")]);
      return new Response(null, { status: 200 });
    },
  });
  assert.deepEqual(calls, [[url, "HEAD", "agendalagarriga-linkcheck"]]);
  assert.deepEqual(results, [{ url, ok: true, status: 200 }]);
});

for (const status of [302, 403, 404, 405, 500, 501]) {
  test(`HEAD ${status} falls back to GET`, async () => {
    const methods = [];
    const results = await checkLinks([url], {
      fetch: async (_, { method }) => {
        methods.push(method);
        return new Response(null, { status: method === "HEAD" ? status : 200 });
      },
    });
    assert.deepEqual(methods, ["HEAD", "GET"]);
    assert.deepEqual(results, [{ url, ok: true, status: 200 }]);
  });
}

test("a HEAD network error falls back to GET", async () => {
  const methods = [];
  const results = await checkLinks([url], {
    fetch: async (_, { method }) => {
      methods.push(method);
      if (method === "HEAD") throw new TypeError("network error");
      return new Response(null, { status: 200 });
    },
  });
  assert.deepEqual(methods, ["HEAD", "GET"]);
  assert.deepEqual(results, [{ url, ok: true, status: 200 }]);
});

test("HEAD 404 is retried with GET and the GET status decides", async () => {
  const methods = [];
  const [result] = await checkLinks([url], {
    fetch: async (_, { method }) => {
      methods.push(method);
      return new Response(null, { status: 404 });
    },
  });
  assert.deepEqual(methods, ["HEAD", "GET"]);
  assert.equal(result.url, url);
  assert.equal(result.ok, false);
  assert.equal(result.status, 404);
});

test("a fetch that never resolves times out and is aborted", { timeout: 1000 }, async () => {
  let signal;
  const [result] = await checkLinks([url], {
    fetch: (_, options) => {
      signal = options.signal;
      return new Promise(() => {});
    },
    timeoutMs: 50,
  });
  assert.equal(signal.aborted, true);
  assert.equal(result.url, url);
  assert.equal(result.ok, false);
  assert.equal(result.status, null);
  assert.match(result.error, /timeout/);
});

test("the concurrency limit bounds requests and preserves input order", async () => {
  const urls = Array.from({ length: 5 }, (_, index) => `${url}/${index}`);
  let active = 0;
  let peak = 0;
  const results = await checkLinks(urls, {
    concurrency: 2,
    fetch: async (target) => {
      peak = Math.max(peak, ++active);
      await new Promise((resolve) => setImmediate(resolve));
      if (target === urls[0]) await new Promise((resolve) => setImmediate(resolve));
      active--;
      return new Response(null, { status: 200 });
    },
  });
  assert.equal(peak, 2);
  assert.deepEqual(results, urls.map((url) => ({ url, ok: true, status: 200 })));
});

test("link checker reads every history page, decodes URLs and skips unrelated files", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "history-links-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, "history/nested"), { recursive: true });
  for (const [i, file] of ["history.html", "history/spring.html", "history/sources.html", "history/nested/x.html",
    "index.html", "history/other.txt"].entries()) {
    writeFileSync(join(dir, file), `<a href="${url}/${i}?x=1&amp;y=2">link</a><a href="/history">internal</a>`);
  }
  assert.deepEqual([...checker.historyLinks(dir)].sort(), [0, 1, 2, 3].map((i) => `${url}/${i}?x=1&y=2`));
});

test("a HEAD timeout still gives GET a chance", async () => {
  const methods = [];
  const [result] = await checkLinks([url], {
    timeoutMs: 30,
    fetch: async (_, { method }) => {
      methods.push(method);
      return method === "HEAD" ? new Promise(() => {}) : new Response(null, { status: 200 });
    },
  });
  assert.deepEqual(methods, ["HEAD", "GET"]);
  assert.equal(result.ok, true);
});

test("the command checks the links of a draft directory given as its argument", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "history-links-cli-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const draftUrl = "https://example.invalid/draft-only";
  mkdirSync(join(dir, "draft/history"), { recursive: true });
  writeFileSync(join(dir, "draft/history.html"), `<a href="${draftUrl}">source</a>`);
  writeFileSync(join(dir, "draft/history/spring.html"), `<a href="${draftUrl}?part">source</a>`);
  // Answer every request with 404 offline, so each checked URL is reported.
  const stub = join(dir, "stub.mjs");
  writeFileSync(stub, "globalThis.fetch = async () => new Response(null, { status: 404 });\n");
  const script = fileURLToPath(new URL("../scripts/check-history-links.mjs", import.meta.url));
  const { status, stderr } = spawnSync(process.execPath, ["--import", pathToFileURL(stub).href, script, join(dir, "draft")],
    { encoding: "utf8" });
  assert.equal(status, 1);
  assert.deepEqual(stderr.trim().split("\n").sort(), [`${draftUrl}: HTTP 404`, `${draftUrl}?part: HTTP 404`]);
});
