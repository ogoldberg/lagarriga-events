import { test } from "node:test";
import assert from "node:assert/strict";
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

for (const status of [403, 405, 501]) {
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

test("HEAD 404 fails without a GET retry", async () => {
  const methods = [];
  const [result] = await checkLinks([url], {
    fetch: async (_, { method }) => {
      methods.push(method);
      return new Response(null, { status: 404 });
    },
  });
  assert.deepEqual(methods, ["HEAD"]);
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
