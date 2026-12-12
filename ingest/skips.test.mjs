// skips.sh against a local bare remote (SKIPS_REMOTE), never the real claude/ingest-state branch.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import path from "node:path";
import { fakeGit, hookStatus, shq } from "./fake-git.mjs";

const SKIPS = path.join(path.dirname(fileURLToPath(import.meta.url)), "skips.sh");

// A bare remote and three clones, each a worker (and run directory) with its own working directory.
// run(worker, ...args) runs skips.sh in that clone; extra env (a fake git on PATH) is merged in.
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
  const run = (worker, ...args) => {
    const extra = typeof args.at(-1) === "object" ? args.pop() : {};
    return spawnSync("bash", [SKIPS, ...args], { cwd: workers[worker], env: { ...env, ...extra }, encoding: "utf8" });
  };
  // The files saved on the remote branch now, read through a scratch ref.
  const remoteFile = name => {
    execFileSync("git", ["fetch", "-q", remote, "+refs/heads/claude/ingest-state:refs/test/remote"], { cwd: workers.c, env });
    return JSON.parse(execFileSync("git", ["show", `refs/test/remote:${name}`], { cwd: workers.c, env, encoding: "utf8" }));
  };
  return { root, remote, workers, run, remoteFile };
}

const entry = run => ({ [`${run}|event|aaaaaaaa`]: { run, id: "event", fingerprint: "aaaaaaaa", summary: "Concert", startTime: "2026-12-12" } });
const ok = r => assert.equal(r.status, 0, r.stderr);

test("issued-save refuses a ledger loaded before another save (compare-and-swap on the loaded commit)", async () => {
  const { root, workers, run } = await setup();
  try {
    ok(run("a", "lock-acquire", workers.a));
    // Two copies loaded from the same commit in the run directory, each reserving the same event.
    const a = path.join(workers.a, "issued.json");
    const a2 = path.join(workers.a, "issued2.json");
    for (const f of [a, a2]) ok(run("a", "issued-load", f));
    await writeFile(a, JSON.stringify(entry("a")));
    await writeFile(a2, JSON.stringify(entry("a2")));
    ok(run("a", "issued-save", a));
    const second = run("a", "issued-save", a2);
    assert.notEqual(second.status, 0, second.stdout);
    assert.match(second.stderr, /moved since issued-load/);
    // Another worker sees the first reservation, not the stale one.
    const c = path.join(workers.c, "issued.json");
    ok(run("c", "issued-load", c));
    assert.deepEqual(JSON.parse(await readFile(c, "utf8")), entry("a"));
    // The first copy's next save (after record) builds on its own saved commit and succeeds.
    await writeFile(a, "{}");
    ok(run("a", "issued-save", a));
    // The refused copy reloads and may then save.
    ok(run("a", "issued-load", a2));
    assert.deepEqual(JSON.parse(await readFile(a2, "utf8")), {});
    await writeFile(a2, JSON.stringify(entry("a2")));
    ok(run("a", "issued-save", a2));
    // A skip save also moves the branch: an older issued load is then refused too.
    ok(run("a", "issued-load", a));
    const skips = path.join(workers.a, "new-skips.json");
    await writeFile(skips, JSON.stringify({ "k|2026-12-12": { reason: "not an event", title: "x", at: "2026-12-11" } }));
    ok(run("a", "save", skips));
    await writeFile(a, "{}");
    assert.notEqual(run("a", "issued-save", a).status, 0);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("issued-save refuses without an issued-load, and refuses a ledger loaded before the branch existed", async () => {
  const { root, workers, run } = await setup();
  try {
    const a = path.join(workers.a, "issued.json");
    await writeFile(a, JSON.stringify(entry("a")));
    const unloaded = run("a", "issued-save", a);
    assert.notEqual(unloaded.status, 0);
    assert.match(unloaded.stderr, /issued-load/);
    // Loaded while the branch did not exist; taking the lease creates it, so the load is stale.
    ok(run("a", "issued-load", a));
    ok(run("a", "lock-acquire", workers.a));
    await writeFile(a, JSON.stringify(entry("a")));
    const stale = run("a", "issued-save", a);
    assert.notEqual(stale.status, 0);
    assert.match(stale.stderr, /moved since issued-load/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

// Round 16.

test("a failed fetch is an error, never a read of the stale local ref (lock-check, issued-load, load, saves)", async () => {
  const { root, workers, run } = await setup();
  try {
    const failFetch = { ...await fakeGit(root), FAKE_GIT_FAIL_FETCH: "1" };
    // A acquires and releases: A's clone has fetched the commit holding its own lease.
    ok(run("a", "lock-acquire", workers.a));
    ok(run("a", "lock-release", workers.a));
    ok(run("b", "lock-acquire", workers.b));
    // ls-remote still works, the fetch fails: A must not read its old lease (or ledger) from a local ref.
    const check = run("a", "lock-check", workers.a, "7200", failFetch);
    assert.notEqual(check.status, 0, check.stderr);
    assert.match(check.stderr, /fetch/);
    assert.doesNotMatch(check.stderr, /lease is this run's/);
    // B, which holds the lease, is refused too while its fetch fails.
    assert.notEqual(run("b", "lock-check", workers.b, "0", failFetch).status, 0);
    const out = path.join(workers.a, "loaded.json");
    for (const cmd of ["issued-load", "load"]) {
      await rm(out, { force: true });
      await rm(`${out}.base`, { force: true });
      const r = run("a", cmd, out, failFetch);
      assert.notEqual(r.status, 0, `${cmd}: ${r.stderr}`);
      assert.match(r.stderr, /fetch/, cmd);
    }
    ok(run("b", "issued-load", path.join(workers.b, "issued.json")));
    await writeFile(path.join(workers.b, "issued.json"), JSON.stringify(entry("b")));
    assert.notEqual(run("b", "issued-save", path.join(workers.b, "issued.json"), failFetch).status, 0);
    await writeFile(path.join(workers.b, "new-skips.json"), JSON.stringify({ "k|2026-12-12": { reason: "x", title: "x", at: "2026-12-11" } }));
    assert.notEqual(run("b", "save", path.join(workers.b, "new-skips.json"), failFetch).status, 0);
    assert.notEqual(run("b", "lock-release", workers.b, failFetch).status, 0);
    // With the fetch working again, B's lease and saves are fine.
    ok(run("b", "lock-check", workers.b, "0"));
    ok(run("b", "issued-save", path.join(workers.b, "issued.json")));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("issued-save and save require this run's lease in the commit they build on", async () => {
  const { root, workers, run, remoteFile } = await setup();
  try {
    // A takes the lease and releases it (as if it paused and lost it); B takes the lease.
    ok(run("a", "lock-acquire", workers.a));
    ok(run("a", "lock-release", workers.a));
    ok(run("b", "lock-acquire", workers.b));
    // A resumes: it loads B's commit and reserves an event. Its save is on top of B's lease: refused.
    const a = path.join(workers.a, "issued.json");
    ok(run("a", "issued-load", a));
    await writeFile(a, JSON.stringify(entry("a")));
    const refused = run("a", "issued-save", a);
    assert.notEqual(refused.status, 0, refused.stdout);
    assert.match(refused.stderr, /held by b/);
    const skips = path.join(workers.a, "new-skips.json");
    await writeFile(skips, JSON.stringify({ "k|2026-12-12": { reason: "x", title: "x", at: "2026-12-11" } }));
    const refusedSkips = run("a", "save", skips);
    assert.notEqual(refusedSkips.status, 0, refusedSkips.stdout);
    assert.match(refusedSkips.stderr, /held by b/);
    assert.deepEqual(remoteFile("issued.json"), {});
    assert.deepEqual(remoteFile("skips.json"), {});
    // A worker that never took a lease may not save either.
    const c = path.join(workers.c, "issued.json");
    ok(run("c", "issued-load", c));
    await writeFile(c, JSON.stringify(entry("c")));
    assert.notEqual(run("c", "issued-save", c).status, 0);
    // B, the holder, saves both.
    const b = path.join(workers.b, "issued.json");
    ok(run("b", "issued-load", b));
    await writeFile(b, JSON.stringify(entry("b")));
    ok(run("b", "issued-save", b));
    await writeFile(path.join(workers.b, "new-skips.json"), await readFile(skips));
    ok(run("b", "save", path.join(workers.b, "new-skips.json")));
    assert.deepEqual(remoteFile("issued.json"), entry("b"));
    assert.deepEqual(Object.keys(remoteFile("skips.json")), ["k|2026-12-12"]);
    assert.equal(remoteFile("run-lock.json").run, "b");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("lock-acquire is refused when another run's acquire lands right before its push", async () => {
  const { root, workers, run, remoteFile } = await setup();
  try {
    // The branch exists (a parent commit to build on); no lease is held.
    ok(run("c", "lock-acquire", workers.c));
    ok(run("c", "lock-release", workers.c));
    const marker = path.join(root, "hook-ran");
    const race = { ...await fakeGit(root), FAKE_GIT_ONCE: marker,
      FAKE_GIT_BEFORE_PUSH: `cd ${shq(workers.b)} && bash ${shq(SKIPS)} lock-acquire ${shq(workers.b)}` };
    const a = run("a", "lock-acquire", workers.a, race);
    assert.equal(await hookStatus(marker), 0, "B acquired between A's read and A's push");
    assert.notEqual(a.status, 0, a.stderr);
    assert.match(a.stderr, /refused/);
    assert.equal(await readFile(path.join(workers.a, "run-lock.json"), "utf8").catch(() => null), null);
    assert.equal(remoteFile("run-lock.json").run, "b");
    ok(run("b", "lock-check", workers.b));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("issued-save is refused when another save lands between its check and its push", async () => {
  const { root, workers, run, remoteFile } = await setup();
  try {
    ok(run("a", "lock-acquire", workers.a));
    const a = path.join(workers.a, "issued.json");
    ok(run("a", "issued-load", a));
    await writeFile(a, JSON.stringify(entry("a")));
    // The run's own skip save lands right before the issued-save's push.
    const skips = path.join(workers.a, "new-skips.json");
    await writeFile(skips, JSON.stringify({ "k|2026-12-12": { reason: "x", title: "x", at: "2026-12-11" } }));
    const marker = path.join(root, "hook-ran");
    const race = { ...await fakeGit(root), FAKE_GIT_ONCE: marker,
      FAKE_GIT_BEFORE_PUSH: `cd ${shq(workers.a)} && bash ${shq(SKIPS)} save ${shq(skips)}` };
    const save = run("a", "issued-save", a, race);
    assert.equal(await hookStatus(marker), 0, "the skip save landed between the check and the push");
    assert.notEqual(save.status, 0, save.stderr);
    // The skip save survives; the reservation never reached the branch.
    assert.deepEqual(Object.keys(remoteFile("skips.json")), ["k|2026-12-12"]);
    assert.deepEqual(remoteFile("issued.json"), {});
    assert.equal(remoteFile("run-lock.json").run, "a");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

// Round 17.

test("a write whose commit cannot be made pushes nothing: every write command fails and the branch tip stays", async () => {
  const { root, remote, workers, run, remoteFile } = await setup();
  const tip = () => spawnSync("git", ["--git-dir", remote, "rev-parse", "--verify", "--quiet", "refs/heads/claude/ingest-state"], { encoding: "utf8" }).stdout.trim();
  // GIT_AUTHOR_DATE=invalid makes git commit-tree fail; every other git command still works.
  const broken = { GIT_AUTHOR_DATE: "invalid" };
  try {
    ok(run("a", "lock-acquire", workers.a));
    const a = path.join(workers.a, "issued.json");
    ok(run("a", "issued-load", a));
    await writeFile(a, JSON.stringify(entry("a")));
    ok(run("a", "issued-save", a));
    const skips = path.join(workers.a, "new-skips.json");
    await writeFile(skips, JSON.stringify({ "k|2026-12-12": { reason: "x", title: "x", at: "2026-12-11" } }));
    ok(run("a", "save", skips));
    ok(run("a", "issued-load", a));
    const before = tip();
    assert.match(before, /^[0-9a-f]{40}$/);
    const check = async (label, r) => {
      assert.notEqual(r.status, 0, `${label}: ${r.stdout}${r.stderr}`);
      assert.doesNotMatch(r.stdout, /saved|acquired|released/, label);
      assert.equal(tip(), before, `${label} moved or deleted the branch`);
    };
    await writeFile(a, JSON.stringify({ ...entry("a"), ...entry("a2") }));
    await check("issued-save", run("a", "issued-save", a, broken));
    await writeFile(skips, JSON.stringify({ "k2|2026-12-13": { reason: "y", title: "y", at: "2026-12-11" } }));
    await check("save", run("a", "save", skips, broken));
    await check("lock-release", run("a", "lock-release", workers.a, broken));
    // The lease, both ledgers and the issued base survived; with commits working again, A goes on.
    assert.deepEqual(remoteFile("issued.json"), entry("a"));
    assert.deepEqual(Object.keys(remoteFile("skips.json")), ["k|2026-12-12"]);
    assert.equal(remoteFile("run-lock.json").run, "a");
    ok(run("a", "issued-save", a));
    ok(run("a", "lock-release", workers.a));
    // A new run's acquire whose commit fails takes no lease and leaves the branch as it was.
    const released = tip();
    const b = run("b", "lock-acquire", workers.b, broken);
    assert.notEqual(b.status, 0, b.stderr);
    assert.equal(tip(), released);
    assert.equal(await readFile(path.join(workers.b, "run-lock.json"), "utf8").catch(() => null), null);
    ok(run("b", "lock-acquire", workers.b));
    assert.equal(remoteFile("run-lock.json").run, "b");
    assert.deepEqual(Object.keys(remoteFile("issued.json")), Object.keys({ ...entry("a"), ...entry("a2") }));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("a commit whose files cannot be read is never taken for one without them (no lease, empty ledgers)", async () => {
  const { root, remote, workers, run, remoteFile } = await setup();
  const tip = () => spawnSync("git", ["--git-dir", remote, "rev-parse", "--verify", "--quiet", "refs/heads/claude/ingest-state"], { encoding: "utf8" }).stdout.trim();
  try {
    ok(run("a", "lock-acquire", workers.a));
    const a = path.join(workers.a, "issued.json");
    ok(run("a", "issued-load", a));
    await writeFile(a, JSON.stringify(entry("a")));
    ok(run("a", "issued-save", a));
    const before = tip();
    for (const cmds of ["cat-file", "ls-tree", "cat-file ls-tree"]) {
      const broken = { ...await fakeGit(root), FAKE_GIT_FAIL_CMDS: cmds };
      // B must not read A's live lease as no lease, take it over, and push empty ledgers.
      const b = run("b", "lock-acquire", workers.b, broken);
      assert.notEqual(b.status, 0, `${cmds}: ${b.stderr}`);
      assert.equal(tip(), before, cmds);
      assert.equal(await readFile(path.join(workers.b, "run-lock.json"), "utf8").catch(() => null), null, cmds);
      // Nor may A's own commands read its lease or ledgers as absent: they read them or fail.
      const check = run("a", "lock-check", workers.a, broken);
      if (check.status === 0) assert.match(check.stderr, /lease is this run's/, cmds);
      else assert.doesNotMatch(check.stderr, /no run holds the lease/, cmds);
      const loaded = path.join(workers.c, "loaded.json");
      const load = run("c", "issued-load", loaded, broken);
      if (load.status === 0) assert.deepEqual(JSON.parse(await readFile(loaded, "utf8")), entry("a"), cmds);
      assert.equal(tip(), before, cmds);
    }
    assert.equal(remoteFile("run-lock.json").run, "a");
    assert.deepEqual(remoteFile("issued.json"), entry("a"));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

// Round 18: every push is fenced on the exact tip that was read (force-with-lease on that commit, or on
// the branch being absent), so a rollback to an ancestor or a deletion between the read and the push
// makes the write fail instead of fast-forwarding over it or recreating the branch.
test("every write is refused when the branch was rolled back to an ancestor or deleted after it was read", async () => {
  const BRANCH = "refs/heads/claude/ingest-state";
  for (const change of ["rollback", "delete"]) {
    for (const cmd of ["lock-acquire", "save", "issued-save", "lock-release"]) {
      const label = `${cmd} after a ${change}`;
      const { root, remote, workers, run } = await setup();
      const tip = () => spawnSync("git", ["--git-dir", remote, "rev-parse", "--verify", "--quiet", BRANCH], { encoding: "utf8" }).stdout.trim();
      try {
        // History: A's lease (old), then A's issued save; the tip is the second commit.
        ok(run("a", "lock-acquire", workers.a));
        const old = tip();
        const a = path.join(workers.a, "issued.json");
        ok(run("a", "issued-load", a));
        await writeFile(a, JSON.stringify(entry("a")));
        ok(run("a", "issued-save", a));
        let worker = "a";
        let arg;
        if (cmd === "lock-acquire") {
          // B acquires once A released: then a rollback restores A's live lease, a fast-forward would
          // overwrite it.
          ok(run("a", "lock-release", workers.a));
          worker = "b";
          arg = workers.b;
        } else if (cmd === "save") {
          arg = path.join(workers.a, "new-skips.json");
          await writeFile(arg, JSON.stringify({ "k|2026-12-12": { reason: "x", title: "x", at: "2026-12-11" } }));
        } else if (cmd === "issued-save") {
          await writeFile(a, JSON.stringify({ ...entry("a"), ...entry("a2") }));
          arg = a;
        } else arg = workers.a;
        const marker = path.join(root, "hook-ran");
        const hook = change === "rollback"
          ? `git --git-dir ${shq(remote)} update-ref ${BRANCH} ${old}`
          : `git --git-dir ${shq(remote)} update-ref -d ${BRANCH}`;
        const r = run(worker, cmd, arg, { ...await fakeGit(root), FAKE_GIT_ONCE: marker, FAKE_GIT_BEFORE_PUSH: hook });
        assert.equal(await hookStatus(marker), 0, `${label}: the change ran before the push`);
        assert.notEqual(r.status, 0, `${label}: ${r.stdout}${r.stderr}`);
        assert.doesNotMatch(r.stdout, /saved|acquired|released/, label);
        assert.equal(tip(), change === "rollback" ? old : "", `${label}: the branch was moved or recreated`);
        if (cmd === "lock-acquire") assert.equal(await readFile(path.join(workers.b, "run-lock.json"), "utf8").catch(() => null), null, label);
      } finally {
        await rm(root, { recursive: true, force: true });
      }
    }
  }
});

test("lock-acquire on a branch that does not exist yet is refused when the branch appears before its push", async () => {
  const { root, workers, run, remoteFile } = await setup();
  try {
    const marker = path.join(root, "hook-ran");
    const race = { ...await fakeGit(root), FAKE_GIT_ONCE: marker,
      FAKE_GIT_BEFORE_PUSH: `cd ${shq(workers.b)} && bash ${shq(SKIPS)} lock-acquire ${shq(workers.b)}` };
    const a = run("a", "lock-acquire", workers.a, race);
    assert.equal(await hookStatus(marker), 0, "B created the branch between A's read and A's push");
    assert.notEqual(a.status, 0, a.stderr);
    assert.equal(remoteFile("run-lock.json").run, "b");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

// Round 18: a blob read that fails while the tree listing works (git show <commit>:<file>) is an error,
// never an absent lease or an empty ledger.
test("a failed read of the lease blob alone never lets another run take the held lease", async () => {
  const { root, remote, workers, run, remoteFile } = await setup();
  const tip = () => spawnSync("git", ["--git-dir", remote, "rev-parse", "--verify", "--quiet", "refs/heads/claude/ingest-state"], { encoding: "utf8" }).stdout.trim();
  try {
    ok(run("a", "lock-acquire", workers.a));
    const before = tip();
    const broken = { ...await fakeGit(root), FAKE_GIT_FAIL_SHOW: "run-lock.json" };
    const b = run("b", "lock-acquire", workers.b, broken);
    assert.notEqual(b.status, 0, b.stderr);
    assert.match(b.stderr, /cannot read run-lock\.json/);
    assert.equal(tip(), before, "B advanced the branch");
    assert.equal(await readFile(path.join(workers.b, "run-lock.json"), "utf8").catch(() => null), null);
    // A's own commands do not take the unreadable lease for none either.
    const check = run("a", "lock-check", workers.a, broken);
    assert.notEqual(check.status, 0, check.stderr);
    assert.doesNotMatch(check.stderr, /no run holds the lease/);
    assert.equal(remoteFile("run-lock.json").run, "a");
    ok(run("a", "lock-check", workers.a));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("a failed read of a ledger blob alone never saves an empty ledger over the real one", async () => {
  const { root, remote, workers, run, remoteFile } = await setup();
  const tip = () => spawnSync("git", ["--git-dir", remote, "rev-parse", "--verify", "--quiet", "refs/heads/claude/ingest-state"], { encoding: "utf8" }).stdout.trim();
  try {
    ok(run("a", "lock-acquire", workers.a));
    const a = path.join(workers.a, "issued.json");
    ok(run("a", "issued-load", a));
    await writeFile(a, JSON.stringify(entry("a")));
    ok(run("a", "issued-save", a));
    const skips = path.join(workers.a, "new-skips.json");
    await writeFile(skips, JSON.stringify({ "k|2026-12-12": { reason: "x", title: "x", at: "2026-12-11" } }));
    ok(run("a", "save", skips));
    ok(run("a", "issued-load", a));
    const before = tip();
    const fails = file => ({ FAKE_GIT_FAIL_SHOW: file });
    const env = await fakeGit(root);
    const refused = (label, r) => {
      assert.notEqual(r.status, 0, `${label}: ${r.stdout}${r.stderr}`);
      assert.equal(tip(), before, `${label} advanced the branch`);
    };
    // issued.json unreadable: a skip save (which carries the issued ledger over) and a release must fail.
    await writeFile(skips, JSON.stringify({ "k2|2026-12-13": { reason: "y", title: "y", at: "2026-12-11" } }));
    refused("save, issued.json unreadable", run("a", "save", skips, { ...env, ...fails("issued.json") }));
    refused("lock-release, issued.json unreadable", run("a", "lock-release", workers.a, { ...env, ...fails("issued.json") }));
    // skips.json unreadable: an issued save (which carries the skips over), a skip save and a release must fail.
    await writeFile(a, JSON.stringify({ ...entry("a"), ...entry("a2") }));
    refused("issued-save, skips.json unreadable", run("a", "issued-save", a, { ...env, ...fails("skips.json") }));
    refused("save, skips.json unreadable", run("a", "save", skips, { ...env, ...fails("skips.json") }));
    refused("lock-release, skips.json unreadable", run("a", "lock-release", workers.a, { ...env, ...fails("skips.json") }));
    assert.deepEqual(remoteFile("issued.json"), entry("a"));
    assert.deepEqual(Object.keys(remoteFile("skips.json")), ["k|2026-12-12"]);
    assert.equal(remoteFile("run-lock.json").run, "a");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
