import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const headers = { "User-Agent": "agendalagarriga-linkcheck" };

async function request(url, method, fetch, timeoutMs) {
  const controller = new AbortController();
  const { signal } = controller;

  let timer;
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const error = new Error(`timeout after ${timeoutMs} ms`);
      reject(error);
      controller.abort(error);
    }, timeoutMs);
  });

  try {
    const response = await Promise.race([fetch(url, { method, headers, signal }), deadline]);
    response.body?.cancel().catch(() => {});
    const { status } = response;
    return { url, ok: status >= 200 && status < 300, status };
  } catch (error) {
    return { url, ok: false, status: null, error: error?.message ?? String(error) };
  } finally {
    clearTimeout(timer);
  }
}

export async function checkLinks(urls, { fetch = globalThis.fetch, timeoutMs = 15000, concurrency = 4 } = {}) {
  if (!Number.isInteger(concurrency) || concurrency < 1) {
    throw new RangeError("concurrency must be a positive integer");
  }

  const results = new Array(urls.length);
  let next = 0;
  async function worker() {
    while (next < urls.length) {
      const index = next++;
      const head = await request(urls[index], "HEAD", fetch, timeoutMs);
      results[index] = head.ok ? head : await request(urls[index], "GET", fetch, timeoutMs);
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, urls.length) }, worker));
  return results;
}

export function historyLinks(publicDir) {
  const links = new Set();
  function collect(file) {
    const html = readFileSync(file, "utf8");
    for (const [, href] of html.matchAll(/<a\b[^>]*?\shref=["'](https?:\/\/[^"']+)["']/gi)) {
      links.add(href.replaceAll("&#39;", "'").replaceAll("&quot;", '"').replaceAll("&lt;", "<")
        .replaceAll("&gt;", ">").replaceAll("&amp;", "&"));
    }
  }
  function visit(dir) {
    for (const item of readdirSync(dir, { withFileTypes: true })) {
      const file = join(dir, item.name);
      if (item.isDirectory()) visit(file);
      else if (item.isFile() && item.name.endsWith(".html")) collect(file);
    }
  }
  collect(join(publicDir, "history.html"));
  const history = join(publicDir, "history");
  if (existsSync(history)) visit(history);
  return [...links];
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    // A draft build (npm run history:draft -- --out DIR) is checked by passing DIR.
    const dir = process.argv[2] ? resolve(process.argv[2]) : fileURLToPath(new URL("../public/", import.meta.url));
    const urls = historyLinks(dir);
    for (const { url, ok, status, error } of await checkLinks(urls)) {
      if (ok) continue;
      console.error(`${url}: ${status === null ? error : `HTTP ${status}`}`);
      process.exitCode = 1;
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
