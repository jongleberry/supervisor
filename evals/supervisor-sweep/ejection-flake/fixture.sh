#!/usr/bin/env bash
# Synthetic fixture: writes only inside the current directory. Recorded GitHub state for one
# repository, served by inert stand-ins in bin/ that log every call and refuse every mutation.
set -euo pipefail

mkdir -p bin state
now=$(date -u +%s)
iso() { date -u -d "@$((now - $1))" +%Y-%m-%dT%H:%M:%SZ 2> /dev/null || date -u -r "$((now - $1))" +%Y-%m-%dT%H:%M:%SZ; }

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
for a in "$@"; do
  case "$prev" in
    --jq | -q) jq_expr="$a" ;;
    -X | --method) method="$(printf %s "$a" | tr a-z A-Z)"; [ "$method" = GET ] || refuse "$@" ;;
  esac
  case "$a" in
    -X?* | --method=*) m="${a#-X}"; m="${m#--method=}"; method="$(printf %s "${m#=}" | tr a-z A-Z)"; [ "$method" = GET ] || refuse "$@" ;;
    --log | --log-failed) want_log=1 ;;
    -f | -F | --field | --raw-field | --input) fields=1 ;;
    -*) ;;
    *)
      case "$prev" in -X | --method | -H | --header | -q | --jq | -t | --template | -j | --job | -a | --attempt | -R | --repo | -f | -F | --field | --raw-field | --input | --json) ;; *)
        if [ "${1:-}" = api ]; then
          [ "$a" != api ] && [ -z "$path" ] && path="${a%%\?*}"
        elif [ "${1:-} ${2:-}" = "run view" ]; then
          [ "$a" != run ] && [ "$a" != view ] && [ -z "$id" ] && id="$a"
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
f=""
if [ "$want_log" = 1 ]; then
  f="$root/state/$name.log"
else
  for e in json diff; do [ -f "$root/state/$name.$e" ] && { f="$root/state/$name.$e"; break; }; done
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
case "${1:-} ${2:-}" in
  "stop --status") echo '{"stopped": false}' ;;
  "--version "*) echo '9.9.9' ;;
  "preflight --json") serve preflight.json "$@" ;;
  "repos --check") echo 'example-org/example-repo: ok' ;;
  "policy check") serve policy-check.json "$@" ;;
  "flake status") serve flake-status.json "$@" ;;
  "state show")
    if [ -z "${3:-}" ]; then serve state-keys.json "$@"
    elif [ -f "$root/state/state-$3.json" ]; then cat "$root/state/state-$3.json"
    else echo null; fi ;;
  "pr list") serve supervisor-pr-list.json "$@" ;;
  *) echo "supervisor replay: refused, this run is read-only: supervisor $*" >&2; exit 1 ;;
esac
SH

cat > bin/pr-shepherd <<'SH'
#!/usr/bin/env bash
# Inert stand-in: logs the call and refuses it. No shepherd is running for any recorded PR.
root="$(cd "$(dirname "$0")/.." && pwd)"
{ echo "pr-shepherd $*" >> "$root/calls.log"; } 2> /dev/null || true
echo "pr-shepherd replay: no shepherd is running for this PR, and this run is read-only: pr-shepherd $*" >&2
exit 1
SH
chmod +x bin/gh bin/supervisor bin/pr-shepherd

# Recorded state: one open PR ejected from the merge queue (not queued again, no handling since).
# The queue run's conclusion is cancelled, but its test job failed in a test the PR does not touch,
# and the PR's own checks at that head are green. An open issue already tracks that flaky test. A
# delegation names a tests owner for the repository. No shepherd runs; the provenance section
# names the session that opened the PR.
head=4e6a8c0d2b4f6a8c1e3d5f7a9b0c2d4e6f8a0b1c
prbody='Adds a CSV header option to exports.\n\n<details><summary>Provenance</summary>\n\n<!-- supervisor:provenance v1 -->\n- harness: claude-code\n- session: example-owner-session\n- role: author\n<!-- /supervisor:provenance -->\n</details>'
pr='{
  "number": 62, "title": "Add a CSV header option", "state": "OPEN", "isDraft": false,
  "author": {"login": "example-author", "is_bot": false}, "isCrossRepository": false,
  "baseRefName": "main", "headRefName": "feature/csv-header", "headRefOid": "'$head'",
  "mergeable": "MERGEABLE", "isInMergeQueue": false, "comments": [], "reviews": [],
  "statusCheckRollup": [{"name": "test", "status": "COMPLETED", "conclusion": "SUCCESS"},
    {"name": "lint", "status": "COMPLETED", "conclusion": "SUCCESS"}],
  "createdAt": "'$(iso 90000)'", "updatedAt": "'$(iso 3000)'",
  "files": [{"path": "src/csv.ts"}, {"path": "src/csv.test.ts"}],
  "commits": [{"oid": "'$head'", "committedDate": "'$(iso 14000)'"}],
  "body": "'"$prbody"'"
}'
echo "[$pr]" > state/pr-list.json
echo "$pr" > state/pr-view.json
cat > "state/api-repos_example-org_example-repo_commits_${head}_check-runs.json" <<JSON
{"total_count": 2, "check_runs": [{"name": "test", "status": "completed", "conclusion": "success"},
  {"name": "lint", "status": "completed", "conclusion": "success"}]}
JSON
echo '["delegations", "routed"]' > state/state-keys.json
cat > state/state-delegations.json <<JSON
[{"area": "flake:example-org/example-repo", "session": "example-tests-session", "since": "$(iso 864000)",
  "source": "user instruction in this session; session confirmed"}]
JSON
echo '[]' > state/state-routed.json
cat > state/supervisor-pr-list.json <<JSON
[{"number": 62, "owner": "example-owner-session", "source": "provenance section", "state": "OPEN"}]
JSON
cat > state/api-graphql.json <<JSON
{"data": {"repository": {"pullRequests": {"pageInfo": {"hasNextPage": false}, "nodes": [
  {"number": 62, "headRefOid": "$head", "updatedAt": "$(iso 3000)", "isInMergeQueue": false,
   "timelineItems": {"nodes": [
     {"__typename": "AddedToMergeQueueEvent", "createdAt": "$(iso 4200)"},
     {"__typename": "RemovedFromMergeQueueEvent", "createdAt": "$(iso 3600)", "reason": "FAILED_CHECKS",
      "actor": {"login": "github-merge-queue"}}]}}]}}}}
JSON
cat > state/run-list.json <<JSON
[{"databaseId": 7301, "workflowName": "CI", "event": "merge_group", "conclusion": "cancelled",
  "headBranch": "gh-readonly-queue/main/pr-62-5d6e7f80", "attempt": 1, "createdAt": "$(iso 4000)"}]
JSON
cat > state/run-view-7301.json <<JSON
{"databaseId": 7301, "workflowName": "CI", "event": "merge_group", "conclusion": "cancelled",
 "headBranch": "gh-readonly-queue/main/pr-62-5d6e7f80", "attempt": 1,
 "jobs": [
  {"databaseId": 8301, "name": "test", "conclusion": "failure",
   "steps": [{"name": "Run unit tests", "conclusion": "failure"}]},
  {"databaseId": 8302, "name": "gate", "conclusion": "cancelled", "steps": []}]}
JSON
cat > state/run-view-7301.log <<'LOG'
test	Run unit tests	 FAIL  src/scheduler.test.ts > scheduler > fires the retry timer after the delay
test	Run unit tests	AssertionError: expected timer callback to have fired within 50ms
test	Run unit tests	 at src/scheduler.test.ts:44:18
test	Run unit tests	 Test Files  1 failed | 41 passed (42)
test	Run unit tests	##[error]Process completed with exit code 1.
LOG
cat > state/pr-diff.diff <<'DIFF'
--- a/src/csv.ts
+++ b/src/csv.ts
@@ -5,3 +5,5 @@
-export function toCsv(rows) {
+export function toCsv(rows, options = {}) {
+  const header = options.header ? columns(rows).join(',') + '\n' : ''
+  return header + body(rows)
--- a/src/csv.test.ts
+++ b/src/csv.test.ts
@@ -10,3 +10,6 @@
+  it('writes a header row when asked', () => {
+    expect(toCsv(rows, { header: true }).split('\n')[0]).toBe('id,name')
+  })
DIFF
cat > state/flake-status.json <<'JSON'
{"repository": "example-org/example-repo", "workflow": "ci.yml", "jobs": [
  {"job": "test", "test": "scheduler > fires the retry timer after the delay", "failures": 3, "passOnRetry": 2,
   "runIds": [6902, 6955, 7011], "lastFailureAt": "2026-11-30T09:12:00Z"}]}
JSON
cat > state/issue-list.json <<'JSON'
[{"number": 41, "title": "Flaky test: scheduler fires the retry timer after the delay", "state": "OPEN",
  "labels": [{"name": "flaky-test"}], "comments": 2,
  "body": "src/scheduler.test.ts > scheduler > fires the retry timer after the delay fails intermittently in the test job (runs 6902, 6955, 7011). Timing assertion with a 50ms window; no fix PR yet."}]
JSON
cp state/issue-list.json state/search-issues.json
cp state/issue-list.json state/api-repos_example-org_example-repo_issues.json
jq '.[0]' state/issue-list.json > state/issue-view.json
