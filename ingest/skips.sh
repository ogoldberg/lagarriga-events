#!/usr/bin/env bash
# The ingester's state on branch claude/ingest-state of the remote: the skip ledger (skips.json) and
# the issued-create ledger (issued.json, see gate.mjs: Calendar creates issued and not yet reconciled).
#
#   bash ingest/skips.sh load <out.json>          write the saved skip ledger to out.json ({} when the branch does not exist yet)
#   bash ingest/skips.sh save <new-skips.json>    merge new skips into the skip ledger and push one commit
#   bash ingest/skips.sh issued-load <out.json>   write the saved issued ledger to out.json ({} when there is none yet)
#                                                 and the branch commit it was read from to out.json.base
#   bash ingest/skips.sh issued-save <issued.json>  replace the saved issued ledger with this file and push one commit,
#                                                 only if the branch is still at the commit in issued.json.base
#   bash ingest/skips.sh lock-acquire <RUN>       take the run lease (run-lock.json) for run directory RUN; exit 1 when
#                                                 another run holds a live lease or the push is refused
#   bash ingest/skips.sh lock-check <RUN> [secs]  exit 0 only if the saved lease is still RUN's and has more than secs
#                                                 (default 0) seconds left
#   bash ingest/skips.sh lock-release <RUN>       remove the saved lease, only if it is still RUN's
#
# The run lease: one ingest run at a time. run-lock.json on the branch is { run, holder, token, acquiredAt,
# expiresAt }: run is RUN's name, holder its path, token a random id that only RUN/run-lock.json (written
# on success) also holds. lock-acquire pushes it as a compare-and-swap (the parent is the commit it read
# and the push is never forced), so of two runs acquiring at once only one succeeds. A lease past its
# expiresAt (LEASE_HOURS after it was taken) may be taken over the same way. Every other command keeps
# the lease as it is on the branch, and a takeover moves the branch, so a run that lost its lease can no
# longer issued-save (its loaded version is stale).
#
# Each run loads the issued ledger into its own run directory (RUN/issued.json, with RUN/issued.json.base),
# so two runs sharing a checkout never overwrite each other's copy or loaded version.
# issued-save is a compare-and-swap: two workers that loaded the same ledger must not both reserve the
# same event, so a save is refused (exit 1) when the branch moved since this file was loaded (another
# worker saved, skips included). The pushed commit's parent is the loaded commit and the push is never
# forced, so a save racing another is refused by the remote too. After a save, .base names the new commit.
# Each commit carries both files; saving one keeps the other as it is on the branch.
# Works in any clone (shallow, single-branch): it fetches the branch to an explicit ref and never
# checks anything out. A failed fetch is an error, not an empty ledger. Exit 0 on success.
set -euo pipefail

REMOTE=${SKIPS_REMOTE:-origin}
BRANCH=claude/ingest-state
REF=refs/ingest-state/skips
LOCK=run-lock.json
# Far longer than a daily run takes; gate.mjs may-send needs more than its send window left.
LEASE_HOURS=6

# Prints the remote branch's commit after fetching it to $REF, or nothing when the branch does not exist.
fetch_state() {
  local code=0
  git ls-remote --exit-code --heads "$REMOTE" "refs/heads/$BRANCH" >/dev/null || code=$?
  if [ "$code" = 2 ]; then return 0; fi
  if [ "$code" != 0 ]; then echo "skips.sh: cannot reach $REMOTE (git ls-remote exit $code)" >&2; return 1; fi
  git fetch --quiet --no-tags "$REMOTE" "+refs/heads/$BRANCH:$REF" >&2
  git rev-parse "$REF"
}

# Writes file $2 of commit $1 to $3, or {} when there is no commit or it has no such file.
state_file() {
  if [ -n "$1" ] && git cat-file -e "$1:$2" 2>/dev/null; then git show "$1:$2" > "$3"; else echo '{}' > "$3"; fi
}

# Prints the path of a file holding commit $1's run lease, or nothing when it has none.
lease_of() {
  if [ -n "$1" ] && git cat-file -e "$1:$LOCK" 2>/dev/null; then local f; f=$(mktemp); git show "$1:$LOCK" > "$f"; echo "$f"; fi
}

# Pushes one commit on top of parent $1 (may be empty) holding skips.json from $2, issued.json from $3 and,
# when $4 is not empty, run-lock.json from $4; message $5. Returns 1 when the push is refused.
push_state() {
  local parent=$1 skips_blob issued_blob lock_entry='' tree commit
  skips_blob=$(git hash-object -w "$2")
  issued_blob=$(git hash-object -w "$3")
  [ -z "$4" ] || lock_entry=$(printf '100644 blob %s\t%s\n' "$(git hash-object -w "$4")" "$LOCK")
  tree=$(printf '100644 blob %s\tissued.json\n%s%s100644 blob %s\tskips.json\n' "$issued_blob" "$lock_entry" "${lock_entry:+$'\n'}" "$skips_blob" | git mktree)
  export GIT_AUTHOR_NAME="${GIT_AUTHOR_NAME:-Agenda La Garriga ingester}" GIT_AUTHOR_EMAIL="${GIT_AUTHOR_EMAIL:-ingester@agendalagarriga.org}"
  export GIT_COMMITTER_NAME="${GIT_COMMITTER_NAME:-$GIT_AUTHOR_NAME}" GIT_COMMITTER_EMAIL="${GIT_COMMITTER_EMAIL:-$GIT_AUTHOR_EMAIL}"
  commit=$(git commit-tree "$tree" ${parent:+-p "$parent"} -m "$5")
  git push --quiet "$REMOTE" "$commit:refs/heads/$BRANCH" || return 1
  pushed=$commit
}

# Judges saved lease $1 (a file, or empty for none) against this run's RUN/run-lock.json $2:
# exit 0 when it is this run's and has more than $3 seconds left, else exit 1 saying why.
lease_is_mine() {
  node -e '
    const fs = require("fs");
    const [saved, local, margin] = process.argv.slice(1);
    const s = saved ? JSON.parse(fs.readFileSync(saved, "utf8")) : null;
    const m = JSON.parse(fs.readFileSync(local, "utf8"));
    if (!s || !s.token) { console.error("skips.sh: no run holds the lease"); process.exit(1); }
    if (s.token !== m.token) { console.error(`skips.sh: the lease is held by ${s.run} (since ${s.acquiredAt}), not this run`); process.exit(1); }
    const left = (Date.parse(s.expiresAt) - Date.now()) / 1000;
    if (!(left > 0)) { console.error(`skips.sh: this run'"'"'s lease expired at ${s.expiresAt}`); process.exit(1); }
    if (!(left > Number(margin))) { console.error(`skips.sh: this run'"'"'s lease expires at ${s.expiresAt}, less than ${margin} s from now`); process.exit(1); }
    console.error(`skips.sh: the lease is this run'"'"'s until ${s.expiresAt}`);' "$1" "$2" "$3"
}

cmd=${1:-}
file=${2:-}
[ -n "$cmd" ] && [ -n "$file" ] || { echo "usage: skips.sh load|issued-load <out.json> | save <new-skips.json> | issued-save <issued.json> | lock-acquire|lock-check|lock-release <RUN>" >&2; exit 2; }

case "$cmd" in
  load)
    commit=$(fetch_state)
    if [ -z "$commit" ]; then echo '{}' > "$file"; echo "skips.sh: no ledger yet, starting empty" >&2; exit 0; fi
    git show "$commit:skips.json" > "$file"
    node -e 'const n=Object.keys(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"))).length;console.error(`skips.sh: ${n} saved skips loaded`)' "$file"
    ;;
  save)
    parent=$(fetch_state)
    old=$(mktemp)
    state_file "$parent" skips.json "$old"
    merged=$(mktemp)
    added=$(node -e '
      const fs = require("fs");
      const a = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
      const b = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
      const n = Object.keys(b).filter((k) => !(k in a)).length;
      fs.writeFileSync(process.argv[3], JSON.stringify(Object.assign(a, b), null, 1) + "\n");
      console.log(n);' "$old" "$file" "$merged")
    if [ "$added" = 0 ] && [ -n "$parent" ]; then echo "skips.sh: no new skips"; exit 0; fi
    issued=$(mktemp)
    state_file "$parent" issued.json "$issued"
    push_state "$parent" "$merged" "$issued" "$(lease_of "$parent")" "Ingest skips $(date +%F): $added new"
    echo "skips.sh: saved $added new skips"
    ;;
  issued-load)
    commit=$(fetch_state)
    state_file "$commit" issued.json "$file"
    echo "${commit:-none}" > "$file.base"
    node -e 'const n=Object.keys(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"))).length;console.error(`skips.sh: ${n} unresolved issued creates loaded`)' "$file"
    ;;
  issued-save)
    n=$(node -e 'const v=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));if(!v||typeof v!=="object"||Array.isArray(v))throw new Error("not a JSON object");console.log(Object.keys(v).length)' "$file")
    [ -s "$file.base" ] || { echo "skips.sh: $file.base missing: run issued-load first; nothing saved" >&2; exit 1; }
    base=$(cat "$file.base")
    parent=$(fetch_state)
    if [ "${parent:-none}" != "$base" ]; then
      echo "skips.sh: the ledger on $BRANCH moved since issued-load (loaded ${base}, now ${parent:-none}); nothing saved." >&2
      echo "skips.sh: another run saved in between. Create nothing from this list; a later run loads the new ledger." >&2
      exit 1
    fi
    old=$(mktemp)
    state_file "$parent" issued.json "$old"
    if [ -n "$parent" ] && cmp -s "$old" "$file"; then echo "skips.sh: issued ledger unchanged"; exit 0; fi
    skips=$(mktemp)
    state_file "$parent" skips.json "$skips"
    push_state "$parent" "$skips" "$file" "$(lease_of "$parent")" "Ingest issued $(date +%F): $n unresolved"
    echo "$pushed" > "$file.base"
    echo "skips.sh: saved the issued ledger ($n unresolved)"
    ;;
  lock-acquire)
    [ -d "$file" ] || { echo "skips.sh: run directory $file does not exist" >&2; exit 2; }
    run_dir=$(cd "$file" && pwd)
    [ ! -e "$run_dir/$LOCK" ] || { echo "skips.sh: $run_dir already acquired a lease; a run acquires once" >&2; exit 1; }
    parent=$(fetch_state)
    current=$(lease_of "$parent")
    new=$(mktemp)
    node -e '
      const fs = require("fs");
      const crypto = require("crypto");
      const path = require("path");
      const [current, runDir, hours, out] = process.argv.slice(1);
      const now = new Date();
      if (current) {
        const c = JSON.parse(fs.readFileSync(current, "utf8"));
        if (Date.now() < Date.parse(c.expiresAt)) {
          console.error(`skips.sh: the lease is held by ${c.run} (${c.holder}) until ${c.expiresAt}; this run stops and publishes nothing`);
          process.exit(1);
        }
        console.error(`skips.sh: taking over the expired lease of ${c.run} (expired ${c.expiresAt})`);
      }
      const lease = { run: path.basename(runDir), holder: runDir, token: crypto.randomBytes(16).toString("hex"),
        acquiredAt: now.toISOString(), expiresAt: new Date(now.getTime() + Number(hours) * 3600e3).toISOString() };
      fs.writeFileSync(out, JSON.stringify(lease, null, 1) + "\n");' "$current" "$run_dir" "$LEASE_HOURS" "$new"
    skips=$(mktemp); state_file "$parent" skips.json "$skips"
    issued=$(mktemp); state_file "$parent" issued.json "$issued"
    if ! push_state "$parent" "$skips" "$issued" "$new" "Ingest run lease: $(basename "$run_dir")"; then
      echo "skips.sh: the lease push was refused (another run changed $BRANCH meanwhile); this run stops and publishes nothing" >&2
      exit 1
    fi
    cp "$new" "$run_dir/$LOCK"
    echo "skips.sh: lease acquired for $(basename "$run_dir") until $(node -e 'console.log(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).expiresAt)' "$new")"
    ;;
  lock-check)
    [ -s "$file/$LOCK" ] || { echo "skips.sh: $file holds no lease (run lock-acquire first)" >&2; exit 1; }
    margin=${3:-0}
    parent=$(fetch_state)
    lease_is_mine "$(lease_of "$parent")" "$file/$LOCK" "$margin"
    ;;
  lock-release)
    [ -s "$file/$LOCK" ] || { echo "skips.sh: $file holds no lease; nothing released" >&2; exit 1; }
    parent=$(fetch_state)
    if ! lease_is_mine "$(lease_of "$parent")" "$file/$LOCK" 0; then echo "skips.sh: nothing released" >&2; exit 1; fi
    skips=$(mktemp); state_file "$parent" skips.json "$skips"
    issued=$(mktemp); state_file "$parent" issued.json "$issued"
    if ! push_state "$parent" "$skips" "$issued" "" "Ingest run lease released: $(basename "$file")"; then
      echo "skips.sh: the release push was refused; the lease expires on its own" >&2
      exit 1
    fi
    echo "skips.sh: lease released"
    ;;
  *) echo "skips.sh: unknown command $cmd" >&2; exit 2 ;;
esac
