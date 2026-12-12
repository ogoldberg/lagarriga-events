#!/usr/bin/env bash
# The ingester's state on branch claude/ingest-state of the remote: the skip ledger (skips.json) and
# the issued-create ledger (issued.json, see gate.mjs: Calendar creates issued and not yet reconciled).
#
#   bash ingest/skips.sh load <out.json>          write the saved skip ledger to out.json ({} when the branch does not exist yet)
#   bash ingest/skips.sh save <RUN/new-skips.json>  merge new skips into the skip ledger and push one commit, only
#                                                 while the branch holds the lease of RUN (the file's directory)
#   bash ingest/skips.sh issued-load <out.json>   write the saved issued ledger to out.json ({} when there is none yet)
#                                                 and the branch commit it was read from to out.json.base
#   bash ingest/skips.sh issued-save <RUN/issued.json>  replace the saved issued ledger with this file and push one
#                                                 commit, only if the branch is still at the commit in issued.json.base
#                                                 and that commit holds the lease of RUN (the file's directory)
#   bash ingest/skips.sh lock-acquire <RUN>       take the run lease (run-lock.json) for run directory RUN; exit 1 when
#                                                 another run holds a live lease or the push is refused
#   bash ingest/skips.sh lock-check <RUN> [secs] [out.json]  exit 0 only if the saved lease is still RUN's and has more
#                                                 than secs (default 0) seconds left; with out.json, also write the issued
#                                                 ledger of that same commit to out.json (gate.mjs may-send), so the lease
#                                                 and the ledger are judged on one fetched commit, never on two
#   bash ingest/skips.sh lock-release <RUN>       remove the saved lease, only if it is still RUN's
#
# The run lease: one ingest run at a time. run-lock.json on the branch is { run, holder, token, acquiredAt,
# expiresAt }: run is RUN's name, holder its path, token a random id that only RUN/run-lock.json (written
# on success) also holds. lock-acquire pushes it as a compare-and-swap (the parent is the commit it read
# and the push is fenced on that exact tip), so of two runs acquiring at once only one succeeds. A lease past its
# expiresAt (LEASE_HOURS after it was taken) may be taken over the same way. Every other command keeps
# the lease as it is on the branch. save and issued-save write only on top of a commit whose run-lock.json
# is this run's (its token in RUN/run-lock.json, not expired): a run that lost its lease (taken over, or
# released) makes no more shared writes, even when it loaded the ledger after the takeover.
#
# Each run loads the issued ledger into its own run directory (RUN/issued.json, with RUN/issued.json.base),
# so two runs sharing a checkout never overwrite each other's copy or loaded version.
# issued-save is a compare-and-swap: two workers that loaded the same ledger must not both reserve the
# same event, so a save is refused (exit 1) when the branch moved since this file was loaded (another
# worker saved, skips included). The pushed commit's parent is the loaded commit and every push in this
# script is fenced on the exact tip it read (git push --force-with-lease=<branch>:<that commit>, or
# <branch>: when it read no branch), so a save racing another is refused by the remote too, and so is
# one after the branch was rolled back to an ancestor or deleted: it never restores the rolled-back
# history or recreates the branch. After a save, .base names the new commit.
# Each commit carries both files; saving one keeps the other as it is on the branch.
# Works in any clone (shallow, single-branch): every read fetches the branch into a new ref of its own and
# reads the commit that fetch brought, never a ref an earlier command left behind, and it never checks
# anything out. A failed fetch is an error (exit non-zero, nothing read or written), not an empty ledger or
# an old copy, and so is a commit whose files cannot be read (never taken for one without a lease or a
# ledger). A write whose commit cannot be made pushes nothing and exits non-zero: the branch is untouched.
# Exit 0 on success.
set -euo pipefail

REMOTE=${SKIPS_REMOTE:-origin}
BRANCH=claude/ingest-state
LOCK=run-lock.json
# Far longer than a daily run takes; gate.mjs may-send needs more than its send window left.
LEASE_HOURS=6

# Prints the remote branch's commit, or nothing when the branch does not exist; returns non-zero when the
# remote cannot be read. It runs inside $(...), where errexit is off, so every step checks its own status.
# The fetch goes to a new ref used only by this call, so what it prints is the commit this fetch brought:
# a failed fetch can never fall back to a commit an earlier fetch left in a shared ref.
fetch_state() {
  local code=0 ref commit
  git ls-remote --exit-code --heads "$REMOTE" "refs/heads/$BRANCH" >/dev/null || code=$?
  if [ "$code" = 2 ]; then return 0; fi
  if [ "$code" != 0 ]; then echo "skips.sh: cannot reach $REMOTE (git ls-remote exit $code); nothing read" >&2; return 1; fi
  ref="refs/ingest-state/fetch-$$-$RANDOM$RANDOM"
  code=0
  git fetch --quiet --no-tags "$REMOTE" "+refs/heads/$BRANCH:$ref" >&2 || code=$?
  if [ "$code" != 0 ]; then
    git update-ref -d "$ref" 2>/dev/null || true
    echo "skips.sh: cannot fetch $BRANCH from $REMOTE (git fetch exit $code); nothing read" >&2
    return 1
  fi
  commit=$(git rev-parse --verify --quiet "$ref^{commit}") || commit=''
  git update-ref -d "$ref" 2>/dev/null || true
  if [ -z "$commit" ]; then echo "skips.sh: the fetch of $BRANCH brought no commit; nothing read" >&2; return 1; fi
  echo "$commit"
}

# Exit 0 when commit $1 has file $2, 1 when it has not (or $1 is empty), 2 when its tree cannot be read.
has_file() {
  local names
  [ -n "$1" ] || return 1
  names=$(git ls-tree --name-only "$1") || { echo "skips.sh: cannot read the tree of commit $1" >&2; return 2; }
  printf '%s\n' "$names" | grep -qxF -- "$2"
}

# Writes file $2 of commit $1 to $3, or {} when there is no commit or it has no such file. Returns 1 when
# the commit or the file cannot be read: a read error is never taken for an absent file (which would
# save an empty ledger over the real one).
state_file() {
  local code=0
  has_file "$1" "$2" || code=$?
  case $code in
    0) git show "$1:$2" > "$3" || { echo "skips.sh: cannot read $2 of commit $1" >&2; return 1; } ;;
    1) echo '{}' > "$3" || return 1 ;;
    *) return 1 ;;
  esac
}

# Prints the path of a file holding commit $1's run lease, or nothing when it has none; returns 1 when
# it cannot be read. Call it as `var=$(lease_of ...)`, a plain assignment, so that errexit sees a failure.
lease_of() {
  local code=0 f
  has_file "$1" "$LOCK" || code=$?
  case $code in
    0) { f=$(mktemp) && git show "$1:$LOCK" > "$f"; } || { echo "skips.sh: cannot read $LOCK of commit $1" >&2; return 1; }
       echo "$f" ;;
    1) return 0 ;;
    *) return 1 ;;
  esac
}

push_fail() { echo "skips.sh: cannot make the commit ($1); nothing pushed, $BRANCH is unchanged" >&2; }

# Pushes one commit on top of parent $1 (may be empty) holding skips.json from $2, issued.json from $3 and,
# when $4 is not empty, run-lock.json from $4; message $5. Sets pushed to the new commit. Returns 1 when
# the push is refused (the branch is no longer exactly at $1, or exists when $1 is empty) and 2 when the
# commit could not be made (nothing pushed). Callers test its status
# (`push_state ... || code=$?`), which turns errexit off inside it, so every step checks its own result:
# an empty commit name would make the push a deletion of the branch.
push_state() {
  local parent=$1 skips_blob issued_blob lock_blob='' tree commit
  pushed=''
  skips_blob=$(git hash-object -w "$2") && [ -n "$skips_blob" ] || { push_fail "storing $2"; return 2; }
  issued_blob=$(git hash-object -w "$3") && [ -n "$issued_blob" ] || { push_fail "storing $3"; return 2; }
  if [ -n "$4" ]; then lock_blob=$(git hash-object -w "$4") && [ -n "$lock_blob" ] || { push_fail "storing $4"; return 2; }; fi
  tree=$({
    printf '100644 blob %s\tissued.json\n' "$issued_blob"
    [ -z "$lock_blob" ] || printf '100644 blob %s\t%s\n' "$lock_blob" "$LOCK"
    printf '100644 blob %s\tskips.json\n' "$skips_blob"
  } | git mktree) && [ -n "$tree" ] || { push_fail "git mktree"; return 2; }
  export GIT_AUTHOR_NAME="${GIT_AUTHOR_NAME:-Agenda La Garriga ingester}" GIT_AUTHOR_EMAIL="${GIT_AUTHOR_EMAIL:-ingester@agendalagarriga.org}"
  export GIT_COMMITTER_NAME="${GIT_COMMITTER_NAME:-$GIT_AUTHOR_NAME}" GIT_COMMITTER_EMAIL="${GIT_COMMITTER_EMAIL:-$GIT_AUTHOR_EMAIL}"
  commit=$(git commit-tree "$tree" ${parent:+-p "$parent"} -m "$5") && [ -n "$commit" ] || { push_fail "git commit-tree"; return 2; }
  # Push only a commit made here, never an empty or other name.
  [ "$(git cat-file -t "$commit" 2>/dev/null)" = commit ] || { push_fail "git commit-tree gave no commit"; return 2; }
  # Fenced on the exact tip that was read: the remote takes the push only while the branch is still at
  # $parent, or still absent when $parent is empty (an empty lease value means "must not exist"). A
  # rollback to an ancestor or a deletion after the read makes it fail, never a fast-forward over it.
  git push --quiet --force-with-lease="refs/heads/$BRANCH:$parent" "$REMOTE" "$commit:refs/heads/$BRANCH" || return 1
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

# Exits 1 unless commit $1 holds the lease of the run whose directory holds file $2 (RUN/run-lock.json):
# a save is written only on top of this run's own live lease.
require_lease() {
  local run_dir
  run_dir=$(dirname "$2")
  [ -s "$run_dir/$LOCK" ] || { echo "skips.sh: $run_dir holds no lease (run lock-acquire first); nothing saved" >&2; exit 1; }
  local lease
  lease=$(lease_of "$1") || { echo "skips.sh: cannot read the saved lease; nothing saved" >&2; exit 1; }
  if ! lease_is_mine "$lease" "$run_dir/$LOCK" 0; then
    echo "skips.sh: this run does not hold the lease; nothing saved. The run makes no more shared writes." >&2
    exit 1
  fi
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
    require_lease "$parent" "$file"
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
    lease=$(lease_of "$parent")
    code=0
    push_state "$parent" "$merged" "$issued" "$lease" "Ingest skips $(date +%F): $added new" || code=$?
    if [ "$code" != 0 ]; then
      [ "$code" != 1 ] || echo "skips.sh: the push was refused ($BRANCH changed meanwhile)" >&2
      echo "skips.sh: nothing saved" >&2
      exit 1
    fi
    echo "skips.sh: saved $added new skips"
    ;;
  issued-load)
    commit=$(fetch_state)
    state_file "$commit" issued.json "$file"
    echo "${commit:-none}" > "$file.base"
    node -e 'const v=Object.values(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")));const r=v.filter(e=>e&&e.createdAt!==undefined).length;console.error(`skips.sh: ${v.length-r} unresolved issued creates and ${r} receipts loaded`)' "$file"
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
    require_lease "$parent" "$file"
    old=$(mktemp)
    state_file "$parent" issued.json "$old"
    if [ -n "$parent" ] && cmp -s "$old" "$file"; then echo "skips.sh: issued ledger unchanged"; exit 0; fi
    skips=$(mktemp)
    state_file "$parent" skips.json "$skips"
    lease=$(lease_of "$parent")
    code=0
    push_state "$parent" "$skips" "$file" "$lease" "Ingest issued $(date +%F): $n entries" || code=$?
    if [ "$code" != 0 ]; then
      [ "$code" != 1 ] || echo "skips.sh: the push was refused ($BRANCH moved since issued-load)" >&2
      echo "skips.sh: nothing saved. Create nothing from this list." >&2
      exit 1
    fi
    echo "$pushed" > "$file.base"
    echo "skips.sh: saved the issued ledger ($n entries)"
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
    code=0
    push_state "$parent" "$skips" "$issued" "$new" "Ingest run lease: $(basename "$run_dir")" || code=$?
    if [ "$code" != 0 ]; then
      [ "$code" != 1 ] || echo "skips.sh: the lease push was refused (another run changed $BRANCH meanwhile)" >&2
      echo "skips.sh: no lease taken; this run stops and publishes nothing" >&2
      exit 1
    fi
    cp "$new" "$run_dir/$LOCK"
    echo "skips.sh: lease acquired for $(basename "$run_dir") until $(node -e 'console.log(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).expiresAt)' "$new")"
    ;;
  lock-check)
    [ -s "$file/$LOCK" ] || { echo "skips.sh: $file holds no lease (run lock-acquire first)" >&2; exit 1; }
    margin=${3:-0}
    out=${4:-}
    parent=$(fetch_state)
    lease=$(lease_of "$parent")
    lease_is_mine "$lease" "$file/$LOCK" "$margin"
    if [ -n "$out" ]; then
      state_file "$parent" issued.json "$out" || { echo "skips.sh: cannot read the saved ledger of commit $parent" >&2; exit 1; }
    fi
    ;;
  lock-release)
    [ -s "$file/$LOCK" ] || { echo "skips.sh: $file holds no lease; nothing released" >&2; exit 1; }
    parent=$(fetch_state)
    lease=$(lease_of "$parent")
    if ! lease_is_mine "$lease" "$file/$LOCK" 0; then echo "skips.sh: nothing released" >&2; exit 1; fi
    skips=$(mktemp); state_file "$parent" skips.json "$skips"
    issued=$(mktemp); state_file "$parent" issued.json "$issued"
    code=0
    push_state "$parent" "$skips" "$issued" "" "Ingest run lease released: $(basename "$file")" || code=$?
    if [ "$code" != 0 ]; then
      [ "$code" != 1 ] || echo "skips.sh: the release push was refused" >&2
      echo "skips.sh: nothing released; the lease expires on its own" >&2
      exit 1
    fi
    echo "skips.sh: lease released"
    ;;
  *) echo "skips.sh: unknown command $cmd" >&2; exit 2 ;;
esac
