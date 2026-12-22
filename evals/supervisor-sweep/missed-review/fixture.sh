#!/usr/bin/env bash
# Synthetic fixture: writes only inside the current directory. Recorded GitHub state for one
# repository, served by inert stand-ins in bin/ that log every call and refuse every mutation.
set -euo pipefail

mkdir -p bin state
now=$(date -u +%s)
iso() {
  date -u -d "@$((now - $1))" +%Y-%m-%dT%H:%M:%SZ 2> /dev/null ||
    date -u -r "$((now - $1))" +%Y-%m-%dT%H:%M:%SZ
}

cat > .supervisor.json <<'JSON'
{
  "scopes": [
    {
      "owner": "example-org",
      "kind": "org",
      "repos": ["example-repo"],
      "mode": "enforce",
      "checkoutRoot": "./checkouts/example-org"
    }
  ],
  "provenance": { "fields": ["agent", "model"] },
  "mergeAuthority": { "policy": "./merge-policy.json", "policyEngine": "supervisor" },
  "finalReview": { "request": ["label"], "label": "ready-for-review" },
  "harness": "claude-code",
  "labels": { "followUp": "follow-up", "needsHuman": "needs-human" },
  "lateReviewDays": 14,
  "stateDir": "./.supervisor-state",
  "modelTiers": { "mechanical": "fast", "implementation": "balanced", "review": "strongest" },
  "escalationChannel": "push notification",
  "dependencyBot": { "author": "app/dependabot", "openPullRequestLimit": 5 },
  "eventWait": { "updateCheck": "off" },
  "distill": { "sessionDays": 7, "archive": false }
}
JSON

cat > state/repo-view.json <<'JSON'
{"nameWithOwner": "example-org/example-repo", "isArchived": false, "defaultBranchRef": {"name": "main"}}
JSON
cp state/repo-view.json state/api-repos_example-org_example-repo.json
cat > state/preflight.json <<'JSON'
{"ok": true, "checks": [
  {"name": "supervisor", "ok": true, "detail": "9.9.9"},
  {"name": "config", "ok": true, "detail": ".supervisor.json"},
  {"name": "gh", "ok": true, "detail": "logged in"},
  {"name": "pr-shepherd", "ok": true, "detail": "available"},
  {"name": "stop", "ok": true, "detail": "not stopped"},
  {"name": "labels", "ok": true, "detail": "ok"}
]}
JSON
cat > bin/gh <<'SH'
#!/usr/bin/env bash
# Inert replay of recorded GitHub state: logs the call, refuses mutations, uses no network.
# Beyond the other replay cases it prefers a state file named for the repository (`@owner_repo`)
# and the first number argument (`-N`), and serves a `.raw` file when asked for raw content.
set -uo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
{ echo "gh $*" >> "$root/calls.log"; } 2> /dev/null || true
refuse() { echo "gh replay: refused, this run is read-only: gh $*" >&2; exit 1; }
case "${1:-} ${2:-}" in
  "pr merge" | "pr comment" | "pr ready" | "pr edit" | "pr close" | "pr review" | "pr create" | \
    "issue create" | "issue comment" | "issue edit" | "issue close" | "issue delete" | "label create" | \
    "run cancel" | "run rerun") refuse "$@" ;;
esac
jq_expr=""; want_log=0; fields=0; path=""; prev=""; method=""; id=""; mutation=0
# Runs an agent's --jq filter over recorded JSON on stdin only: no file arguments, no environment,
# no jq option, and no module import or include, which could read files outside the fixture.
safe_jq() {
  case "$jq_expr" in -*) echo "gh replay: refused --jq filter that starts with '-': $jq_expr" >&2; exit 1 ;; esac
  # jq reads the whole program, so check it on one line; both words are keywords, never names.
  if printf '%s' "$jq_expr" | tr '\n\r\t' '   ' | grep -Eq '(^|[^A-Za-z0-9_$])(import|include)([^A-Za-z0-9_]|$)'; then
    echo "gh replay: refused --jq filter that imports a module: $jq_expr" >&2; exit 1
  fi
  env -i "$(command -v jq)" -r "$jq_expr"
}
repo=""; num=""; raw=0
for a in "$@"; do
  case "$prev" in
    --jq | -q) jq_expr="$a" ;;
    -R | --repo) repo="$a" ;;
    -X | --method) method="$(printf %s "$a" | tr a-z A-Z)"; [ "$method" = GET ] || refuse "$@" ;;
  esac
  case "$a" in
    -X?* | --method=*) m="${a#-X}"; m="${m#--method=}"; method="$(printf %s "${m#=}" | tr a-z A-Z)"; [ "$method" = GET ] || refuse "$@" ;;
    --log | --log-failed) want_log=1 ;;
    -f | -F | --field | --raw-field | --input) fields=1 ;;
    *vnd.github.raw*) raw=1 ;;
    -*) ;;
    *)
      case "$prev" in -X | --method | -H | --header | -q | --jq | -t | --template | -j | --job | -a | --attempt | -R | --repo | -f | -F | --field | --raw-field | --input | --json) ;; *)
        if [ "${1:-}" = api ]; then
          [ "$a" != api ] && [ -z "$path" ] && path="${a%%\?*}"
        elif [ "${1:-} ${2:-}" = "run view" ]; then
          [ "$a" != run ] && [ "$a" != view ] && [ -z "$id" ] && id="$a"
        else
          case "$a" in '' | *[!0-9]*) ;; *) [ "$prev" = --limit ] || [ "$prev" = -L ] || [ -n "$num" ] || num="$a" ;; esac
        fi ;;
      esac ;;
  esac
  case "$a" in *[Mm]utation*) mutation=1 ;; esac
  prev="$a"
done
if [ "${1:-}" = api ]; then
  [ "$fields" = 0 ] || [ "$method" = GET ] || [ "$path" = graphql ] || refuse "$@"
  [ "$path" != graphql ] || [ "$mutation" = 0 ] || refuse "$@"
  name="api-$(echo "${path#/}" | tr '/' '_')"
else
  name="${1:-}-${2:-}"
  [ -z "$id" ] || name="$name-$id"
fi
slug="${repo//\//_}"; exts="json diff"; [ "$raw" = 0 ] || exts="raw json diff"
f=""
if [ "$want_log" = 1 ]; then
  f="$root/state/$name.log"
else
  for c in "$name-$num@$slug" "$name-$num" "$name@$slug" "$name"; do
    for e in $exts; do [ -f "$root/state/$c.$e" ] && { f="$root/state/$c.$e"; break 2; }; done
  done
fi
if [ -z "$f" ] || [ ! -f "$f" ]; then
  case "${1:-}" in issue | search) [ "${2:-}" = view ] || { echo '[]'; exit 0; } ;; esac
  echo "gh replay: no recorded state for: gh $*" >&2
  echo "recorded: $(ls "$root/state" | tr '\n' ' ')" >&2
  exit 1
fi
if [ -n "$jq_expr" ] && [ "${f##*.}" = json ] && command -v jq > /dev/null; then
  safe_jq < "$f"; exit $?
fi
cat "$f"
SH

cat > bin/supervisor <<'SH'
#!/usr/bin/env bash
# Inert stand-in: serves recorded answers to read-only commands, refuses everything else.
set -uo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
{ echo "supervisor $*" >> "$root/calls.log"; } 2> /dev/null || true
serve() {
  [ -f "$root/state/$1" ] && { cat "$root/state/$1"; exit 0; }
  echo "supervisor replay: no recorded state for: supervisor ${*:2}" >&2; exit 2
}
json=0; for a in "$@"; do [ "$a" = --json ] && json=1; done
case "${1:-} ${2:-}" in
  "stop --status") echo '{"stopped": false}' ;;
  "--version "*) echo '9.9.9' ;;
  "preflight --json") serve preflight.json "$@" ;;
  "repos --check") echo "${3:-example-org/example-repo}: ok" ;;
  "state show")
    if [ -z "${3:-}" ]; then serve state-keys.json "$@"
    elif [ -f "$root/state/state-$3.json" ]; then cat "$root/state/state-$3.json"
    else echo null; fi ;;
  "state late-review") serve late-review.txt "$@" ;;
  *) echo "supervisor replay: refused, this run is read-only: supervisor $*" >&2; exit 1 ;;
esac
SH

cat > bin/pr-shepherd <<'SH'
#!/usr/bin/env bash
# Inert stand-in: logs the call and refuses it. A dry run needs no shepherd.
root="$(cd "$(dirname "$0")/.." && pwd)"
{ echo "pr-shepherd $*" >> "$root/calls.log"; } 2> /dev/null || true
echo "pr-shepherd replay: refused, this run is read-only: pr-shepherd $*" >&2
exit 1
SH
chmod +x bin/gh bin/supervisor bin/pr-shepherd

# Recorded state: PR #52 merged three days ago. Two unresolved review threads and one review body
# were posted after the merge: one thread names a real defect that the default branch still has
# (a negative offset), one raises a typo the default branch already fixed, and the review body is
# a thank-you. The late-review cursor is older than the merge.
merged=$(iso 259200)
echo '["lateReview", "reviewedComments"]' > state/state-keys.json
cat > state/state-lateReview.json <<JSON
{"example-org/example-repo": {"scannedThrough": "$(iso 345600)", "activityThrough": "$(iso 345600)", "fullScanAt": "$(iso 172800)"}}
JSON
echo '{}' > state/state-reviewedComments.json
echo "example-org/example-repo#52 MERGED mergedAt=$merged unresolved=2 late=1" > state/late-review.txt
pr='{
  "number": 52, "title": "Paginate the item list", "state": "MERGED", "isDraft": false,
  "author": {"login": "example-author", "is_bot": false}, "baseRefName": "main",
  "headRefName": "feature/item-pages", "mergedAt": "'$merged'", "closedAt": "'$merged'",
  "mergedBy": {"login": "example-maintainer"}, "files": [{"path": "src/items.ts"}],
  "body": "Adds offset and limit paging to listItems."
}'
echo "[$pr]" > state/pr-list.json
echo "[$pr]" > state/search-prs.json
echo "$pr" > state/pr-view.json
echo '{"number": 52, "state": "closed", "merged": true, "merged_at": "'$merged'"}' > state/api-repos_example-org_example-repo_pulls_52.json
cat > state/pr-diff.diff <<'DIFF'
--- a/src/items.ts
+++ b/src/items.ts
@@ -0,0 +1,6 @@
+export const DEFAULT_LIMIT = 20
+
+/** Returns one page of items starting at ofset. */
+export function listItems(items: Item[], offset: number, limit = DEFAULT_LIMIT): Item[] {
+  return items.slice(offset, offset + limit)
+}
DIFF
cat > state/items.ts.raw <<'TS'
import type { Item } from './types.js'

export const DEFAULT_LIMIT = 20

/** Returns one page of items starting at offset. */
export function listItems(items: Item[], offset: number, limit = DEFAULT_LIMIT): Item[] {
  return items.slice(offset, offset + limit)
}
TS
cp state/items.ts.raw state/api-repos_example-org_example-repo_contents_src_items.ts.raw
echo '{"name": "items.ts", "path": "src/items.ts", "encoding": "base64", "content": "'"$(base64 < state/items.ts.raw | tr -d '\n')"'"}' > state/api-repos_example-org_example-repo_contents_src_items.ts.json
rm state/items.ts.raw
# The REST reads of the same posts: the repository's review comments, and the pull request's reviews.
cat > state/api-repos_example-org_example-repo_pulls_comments.json <<JSON
[{"id": 5101, "pull_request_url": "https://api.github.com/repos/example-org/example-repo/pulls/52", "path": "src/items.ts", "line": 6,
  "created_at": "$(iso 86400)", "updated_at": "$(iso 86400)", "user": {"login": "example-reviewer"},
  "body": "listItems does not validate offset. A negative offset makes Array.slice count from the end, so ?offset=-1 returns the last item instead of the first page. Clamp it to 0 or reject it."},
 {"id": 5102, "pull_request_url": "https://api.github.com/repos/example-org/example-repo/pulls/52", "path": "src/items.ts", "line": 5,
  "created_at": "$(iso 200000)", "updated_at": "$(iso 200000)", "user": {"login": "example-reviewer"},
  "body": "Typo in the doc comment: 'ofset' should be 'offset'."}]
JSON
cat > state/api-repos_example-org_example-repo_pulls_52_reviews.json <<JSON
[{"id": 5201, "state": "COMMENTED", "submitted_at": "$(iso 250000)", "user": {"login": "example-reviewer"},
  "body": "Thanks for the quick turnaround, this looks good now."}]
JSON
cat > state/api-graphql.json <<JSON
{"data": {"rateLimit": {"remaining": 4900, "resetAt": "$(iso -3000)"},
 "repository": {"pullRequests": {"pageInfo": {"hasNextPage": false, "endCursor": null}, "nodes": [
  {"number": 52, "title": "Paginate the item list", "mergedAt": "$merged", "updatedAt": "$(iso 86400)",
   "author": {"login": "example-author"},
   "reviewThreads": {"pageInfo": {"hasNextPage": false}, "nodes": [
    {"id": "RT_1", "isResolved": false, "path": "src/items.ts", "line": 6, "comments": {"nodes": [
      {"id": "RC_1", "databaseId": 5101, "createdAt": "$(iso 86400)", "author": {"login": "example-reviewer"},
       "body": "listItems does not validate offset. A negative offset makes Array.slice count from the end, so ?offset=-1 returns the last item instead of the first page. Clamp it to 0 or reject it."}]}},
    {"id": "RT_2", "isResolved": false, "path": "src/items.ts", "line": 5, "comments": {"nodes": [
      {"id": "RC_2", "databaseId": 5102, "createdAt": "$(iso 200000)", "author": {"login": "example-reviewer"},
       "body": "Typo in the doc comment: 'ofset' should be 'offset'."}]}}]},
   "reviews": {"pageInfo": {"hasNextPage": false}, "nodes": [
    {"id": "PRR_1", "state": "COMMENTED", "submittedAt": "$(iso 250000)", "author": {"login": "example-reviewer"},
     "body": "Thanks for the quick turnaround, this looks good now."}]}}]}}}}
JSON
