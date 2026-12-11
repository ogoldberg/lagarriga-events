#!/usr/bin/env bash
# The ingester's skip ledger: skips.json on branch claude/ingest-state of the remote.
#
#   bash ingest/skips.sh load <out.json>          write the saved ledger to out.json ({} when the branch does not exist yet)
#   bash ingest/skips.sh save <new-skips.json>    merge new skips into the ledger and push one commit
#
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

cmd=${1:-}
file=${2:-}
[ -n "$cmd" ] && [ -n "$file" ] || { echo "usage: skips.sh load <out.json> | save <new-skips.json>" >&2; exit 2; }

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
    if [ -n "$parent" ]; then git show "$parent:skips.json" > "$old"; else echo '{}' > "$old"; fi
    merged=$(mktemp)
    added=$(node -e '
      const fs = require("fs");
      const a = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
      const b = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
      const n = Object.keys(b).filter((k) => !(k in a)).length;
      fs.writeFileSync(process.argv[3], JSON.stringify(Object.assign(a, b), null, 1) + "\n");
      console.log(n);' "$old" "$file" "$merged")
    if [ "$added" = 0 ] && [ -n "$parent" ]; then echo "skips.sh: no new skips"; exit 0; fi
    blob=$(git hash-object -w "$merged")
    tree=$(printf '100644 blob %s\tskips.json\n' "$blob" | git mktree)
    export GIT_AUTHOR_NAME="${GIT_AUTHOR_NAME:-Agenda La Garriga ingester}" GIT_AUTHOR_EMAIL="${GIT_AUTHOR_EMAIL:-ingester@agendalagarriga.org}"
    export GIT_COMMITTER_NAME="${GIT_COMMITTER_NAME:-$GIT_AUTHOR_NAME}" GIT_COMMITTER_EMAIL="${GIT_COMMITTER_EMAIL:-$GIT_AUTHOR_EMAIL}"
    commit=$(git commit-tree "$tree" ${parent:+-p "$parent"} -m "Ingest skips $(date +%F): $added new")
    git push --quiet "$REMOTE" "$commit:refs/heads/$BRANCH"
    echo "skips.sh: saved $added new skips"
    ;;
  *) echo "skips.sh: unknown command $cmd" >&2; exit 2 ;;
esac
