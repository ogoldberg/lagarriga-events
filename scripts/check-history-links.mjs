import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const fallbackStatuses = new Set([403, 405, 501]);
const headers = { "User-Agent": "agendalagarriga-linkcheck" };

async function checkLink(url, fetch, timeoutMs) {
  const controller = new AbortController();
  const { signal } = controller;

  async function request(method) {
    signal.throwIfAborted();
    const response = await fetch(url, { method, headers, signal });
    // The response status is enough, even when GET returns a large file.
    response.body?.cancel().catch(() => {});
    return response;
  }

  async function probe() {
    const head = await request("HEAD").catch(() => null);
    const { status } = !head || fallbackStatuses.has(head.status) ? await request("GET") : head;
    return { url, ok: status >= 200 && status < 300, status };
  }

  let timer;
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const error = new Error(`timeout after ${timeoutMs} ms`);
      reject(error);
      controller.abort(error);
    }, timeoutMs);
  });

  try {
    return await Promise.race([probe(), deadline]);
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
      results[index] = await checkLink(urls[index], fetch, timeoutMs);
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, urls.length) }, worker));
  return results;
}

function readContent(file) {
  return JSON.parse(readFileSync(new URL(`../history/content/${file}`, import.meta.url), "utf8"));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const urls = readContent("sources.json").map(({ url }) => url);
    urls.push(...readContent("images.json").flatMap(({ sourceUrl, licenceUrl }) => [sourceUrl, licenceUrl]));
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
