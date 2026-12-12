// skips.sh against a local bare remote (SKIPS_REMOTE), never the real claude/ingest-state branch.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import path from "node:path";

const SKIPS = path.join(path.dirname(fileURLToPath(import.meta.url)), "skips.sh");

// A bare remote and two clones, each a worker with its own working directory.
async function setup() {
  const root = await mkdtemp(path.join(tmpdir(), "skips-test-"));
  const remote = path.join(root, "remote.git");
  execFileSync("git", ["init", "-q", "--bare", remote]);
  const workers = {};
  for (const name of ["a", "b", "c"]) {
    const dir = path.join(root, name);
    execFileSync("git", ["init", "-q", dir]);
    workers[name] = dir;
  }
  const env = { ...process.env, SKIPS_REMOTE: remote, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };
  const run = (worker, ...args) => spawnSync("bash", [SKIPS, ...args], { cwd: workers[worker], env, encoding: "utf8" });
  return { root, remote, workers, run };
}

const entry = run => ({ [`${run}|event|aaaaaaaa`]: { run, id: "event", fingerprint: "aaaaaaaa", summary: "Concert", startTime: "2026-12-12" } });

test("issued-save refuses a ledger loaded before another worker saved (compare-and-swap on the loaded commit)", async () => {
  const { root, workers, run } = await setup();
  try {
    const a = path.join(workers.a, "issued.json");
    const b = path.join(workers.b, "issued.json");
    // Both workers load the same (empty) ledger, then each reserves the same event.
    for (const [w, f] of [["a", a], ["b", b]]) assert.equal(run(w, "issued-load", f).status, 0);
    await writeFile(a, JSON.stringify(entry("a")));
    await writeFile(b, JSON.stringify(entry("b")));
    const first = run("a", "issued-save", a);
    assert.equal(first.status, 0, first.stderr);
    const second = run("b", "issued-save", b);
    assert.notEqual(second.status, 0, second.stdout);
    assert.match(second.stderr, /moved since issued-load/);
    // A third worker sees the first reservation, not the stale one.
    const c = path.join(workers.c, "issued.json");
    assert.equal(run("c", "issued-load", c).status, 0);
    assert.deepEqual(JSON.parse(await readFile(c, "utf8")), entry("a"));
    // The first worker's next save (after record) builds on its own saved commit and succeeds.
    await writeFile(a, "{}");
    const again = run("a", "issued-save", a);
    assert.equal(again.status, 0, again.stderr);
    // The refused worker reloads and may then save.
    assert.equal(run("b", "issued-load", b).status, 0);
    assert.deepEqual(JSON.parse(await readFile(b, "utf8")), {});
    await writeFile(b, JSON.stringify(entry("b")));
    assert.equal(run("b", "issued-save", b).status, 0);
    // A skip save by another worker also moves the branch: an older issued load is then refused too.
    assert.equal(run("c", "issued-load", c).status, 0);
    const skips = path.join(workers.a, "new-skips.json");
    await writeFile(skips, JSON.stringify({ "k|2026-12-12": { reason: "not an event", title: "x", at: "2026-12-11" } }));
    assert.equal(run("a", "save", skips).status, 0);
    await writeFile(c, "{}");
    assert.notEqual(run("c", "issued-save", c).status, 0);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("issued-save refuses without an issued-load, and refuses a first save once another worker created the branch", async () => {
  const { root, workers, run } = await setup();
  try {
    const a = path.join(workers.a, "issued.json");
    await writeFile(a, JSON.stringify(entry("a")));
    const unloaded = run("a", "issued-save", a);
    assert.notEqual(unloaded.status, 0);
    assert.match(unloaded.stderr, /issued-load/);
    // Both load while the branch does not exist; b's first save creates it, a's is then refused.
    const b = path.join(workers.b, "issued.json");
    for (const [w, f] of [["a", a], ["b", b]]) assert.equal(run(w, "issued-load", f).status, 0);
    await writeFile(a, JSON.stringify(entry("a")));
    await writeFile(b, JSON.stringify(entry("b")));
    assert.equal(run("b", "issued-save", b).status, 0);
    const stale = run("a", "issued-save", a);
    assert.notEqual(stale.status, 0);
    assert.match(stale.stderr, /moved since issued-load/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
