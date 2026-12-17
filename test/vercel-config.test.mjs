import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// The BotID client loads its challenge from this path; without the rewrites its fetch wrapper throws.
const BOTID = "/149e9513-01fa-4fb0-aad4-566afd725d1b/2d206a39-8ed7-437e-a3be-862e0f06eea3";
const config = JSON.parse(readFileSync(new URL("../vercel.json", import.meta.url), "utf8"));

test("vercel.json proxies the BotID challenge and its API", () => {
  const rewrites = Object.fromEntries((config.rewrites || []).map(r => [r.source, r.destination]));
  assert.equal(rewrites[`${BOTID}/a-4-a/c.js`], "https://api.vercel.com/bot-protection/v1/challenge");
  assert.equal(rewrites[`${BOTID}/:path*`], "https://api.vercel.com/bot-protection/v1/proxy/:path*");
  const order = config.rewrites.map(r => r.source);
  assert.ok(order.indexOf(`${BOTID}/a-4-a/c.js`) < order.indexOf(`${BOTID}/:path*`), "challenge rewrite must come first");
});

test("vercel.json serves /history", () => {
  const index = config.rewrites.findIndex(({ source }) => source === "/history");
  assert.equal(config.rewrites[index]?.destination, "/history.html");
  for (const suffix of ["/a-4-a/c.js", "/:path*"]) {
    const botIndex = config.rewrites.findIndex(({ source }) => source === `${BOTID}${suffix}`);
    assert.ok(botIndex >= 0 && botIndex < index, "BotID rewrites must come before /history");
  }
});

test("vercel.json rewrites each part and sources after BotID and /history", () => {
  const index = config.rewrites.findIndex(({ source }) => source === "/history");
  for (const slug of ["spring", "owners", "resort", "taken-back", "town", "water", "sources"]) {
    const path = `/history/${slug}`;
    const i = config.rewrites.findIndex(({ source }) => source === path);
    assert.ok(i > index, path);
    assert.equal(config.rewrites[i].destination, path + ".html");
  }
});

test("no rewrite matches /history/img/x.jpg", () => {
  for (const { source } of config.rewrites) {
    const pattern = source.replaceAll(".", "\\.").replace(/:\w+\*/g, ".*").replace(/:\w+/g, "[^/]+");
    assert.doesNotMatch("/history/img/x.jpg", new RegExp("^" + pattern + "$"), source);
  }
});
