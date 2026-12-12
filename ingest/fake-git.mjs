// Test helper (not a test file): a `git` wrapper to put first on PATH, so skips.sh tests can make a
// fetch fail or run another command right before a push. Every other call goes to the real git.
//
//   FAKE_GIT_FAIL_FETCH=1         `git fetch` exits 128, as an unreachable remote does
//   FAKE_GIT_BEFORE_PUSH=<cmd>    the first `git push` (per FAKE_GIT_ONCE marker file) first runs <cmd> with sh;
//   FAKE_GIT_ONCE=<file>          the marker, created before <cmd> runs and then holding its exit status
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
case "$1" in
  fetch)
    if [ -n "$FAKE_GIT_FAIL_FETCH" ]; then echo "fatal: fake git: the remote cannot be reached" >&2; exit 128; fi ;;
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
