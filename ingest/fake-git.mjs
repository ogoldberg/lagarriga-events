// Test helper (not a test file): a `git` wrapper to put first on PATH, so skips.sh tests can make a
// fetch fail or run another command right before a push. Every other call goes to the real git.
//
//   FAKE_GIT_FAIL_FETCH=1         `git fetch` exits 128, as an unreachable remote does
//   FAKE_GIT_FAIL_FETCH_FROM=<n>  with FAKE_GIT_COUNT=<file>: only the n-th `git fetch` and later ones fail
//                                 (the file counts the fetches)
//   FAKE_GIT_FAIL_CMDS="<a> <b>"  these git subcommands (cat-file, ls-tree, ...) exit 128, as a broken object store does
//   FAKE_GIT_FAIL_SHOW="<f> <g>"  only `git show <commit>:<f>` (a blob read of that file) exits 128; every other call,
//                                 tree listings included, works
//   FAKE_GIT_BEFORE_PUSH=<cmd>    the first `git push` (per FAKE_GIT_ONCE marker file) first runs <cmd> with sh;
//   FAKE_GIT_ONCE=<file>          the marker, created before <cmd> runs and then holding its exit status
//   FAKE_GIT_AFTER_FETCH=<cmd>    the first `git fetch` (per FAKE_GIT_ONCE marker file) runs <cmd> with sh right after
//                                 the fetch, before the caller reads what it brought
import { execFileSync } from "node:child_process";
import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

// Single-quotes s for sh.
export const shq = s => `'${String(s).replaceAll("'", `'\\''`)}'`;

// Writes the wrapper into root/fake-bin and returns { PATH } to merge into a child's env.
export async function fakeGit(root) {
  const real = execFileSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).trim();
  const bin = path.join(root, "fake-bin");
  await mkdir(bin, { recursive: true });
  const script = `#!/bin/sh
for cmd in $FAKE_GIT_FAIL_CMDS; do
  if [ "$1" = "$cmd" ]; then echo "fatal: fake git: $cmd failed" >&2; exit 128; fi
done
if [ "$1" = show ]; then
  for f in $FAKE_GIT_FAIL_SHOW; do
    case "$2" in *:"$f") echo "fatal: fake git: cannot read blob $2" >&2; exit 128 ;; esac
  done
fi
case "$1" in
  fetch)
    if [ -n "$FAKE_GIT_FAIL_FETCH" ]; then echo "fatal: fake git: the remote cannot be reached" >&2; exit 128; fi
    if [ -n "$FAKE_GIT_FAIL_FETCH_FROM" ] && [ -n "$FAKE_GIT_COUNT" ]; then
      n=$(( $(cat "$FAKE_GIT_COUNT" 2>/dev/null || echo 0) + 1 ))
      echo "$n" > "$FAKE_GIT_COUNT"
      if [ "$n" -ge "$FAKE_GIT_FAIL_FETCH_FROM" ]; then echo "fatal: fake git: the remote cannot be reached (fetch $n)" >&2; exit 128; fi
    fi
    if [ -n "$FAKE_GIT_AFTER_FETCH" ] && [ -n "$FAKE_GIT_ONCE" ] && [ ! -e "$FAKE_GIT_ONCE" ]; then
      : > "$FAKE_GIT_ONCE"
      fetched=0
      ${shq(real)} "$@" || fetched=$?
      code=0
      sh -c "$FAKE_GIT_AFTER_FETCH" >&2 || code=$?
      echo "$code" > "$FAKE_GIT_ONCE"
      exit $fetched
    fi ;;
  push)
    if [ -n "$FAKE_GIT_BEFORE_PUSH" ] && [ -n "$FAKE_GIT_ONCE" ] && [ ! -e "$FAKE_GIT_ONCE" ]; then
      : > "$FAKE_GIT_ONCE"
      code=0
      sh -c "$FAKE_GIT_BEFORE_PUSH" >&2 || code=$?
      echo "$code" > "$FAKE_GIT_ONCE"
    fi ;;
esac
exec ${shq(real)} "$@"
`;
  await writeFile(path.join(bin, "git"), script);
  await chmod(path.join(bin, "git"), 0o755);
  return { PATH: `${bin}:${process.env.PATH}` };
}

// The exit status the before-push command left in the marker, or null if it never ran.
export const hookStatus = async marker => {
  const text = await readFile(marker, "utf8").catch(() => null);
  return text === null ? null : Number(text.trim());
};
