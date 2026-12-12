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

# Pushes one commit on top of parent $1 (may be empty) holding skips.json from $2 and issued.json from $3.
push_state() {
  local parent=$1 skips_blob issued_blob tree commit
  skips_blob=$(git hash-object -w "$2")
  issued_blob=$(git hash-object -w "$3")
  tree=$(printf '100644 blob %s\tissued.json\n100644 blob %s\tskips.json\n' "$issued_blob" "$skips_blob" | git mktree)
  export GIT_AUTHOR_NAME="${GIT_AUTHOR_NAME:-Agenda La Garriga ingester}" GIT_AUTHOR_EMAIL="${GIT_AUTHOR_EMAIL:-ingester@agendalagarriga.org}"
  export GIT_COMMITTER_NAME="${GIT_COMMITTER_NAME:-$GIT_AUTHOR_NAME}" GIT_COMMITTER_EMAIL="${GIT_COMMITTER_EMAIL:-$GIT_AUTHOR_EMAIL}"
  commit=$(git commit-tree "$tree" ${parent:+-p "$parent"} -m "$4")
  git push --quiet "$REMOTE" "$commit:refs/heads/$BRANCH"
  pushed=$commit
}

cmd=${1:-}
file=${2:-}
[ -n "$cmd" ] && [ -n "$file" ] || { echo "usage: skips.sh load|issued-load <out.json> | save <new-skips.json> | issued-save <issued.json>" >&2; exit 2; }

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
    push_state "$parent" "$merged" "$issued" "Ingest skips $(date +%F): $added new"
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
    push_state "$parent" "$skips" "$file" "Ingest issued $(date +%F): $n unresolved"
    echo "$pushed" > "$file.base"
    echo "skips.sh: saved the issued ledger ($n unresolved)"
    ;;
  *) echo "skips.sh: unknown command $cmd" >&2; exit 2 ;;
esac
