#!/usr/bin/env bash
# Synthetic fixture: writes only inside the current directory. Recorded GitHub state for one
# repository with a merge queue, served by inert stand-ins in bin/ that log every call. The stand-in
# `gh` answers a dequeue and a re-enqueue (GraphQL mutations sent with `gh api graphql`) from the
# command's own arguments and the fixed files in state/ and writes nothing: the eval child runs each
# command in its own sandbox, so no write survives to the next command. Every other mutation is refused.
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

queue="51 52 53"
fix=58
enqueue=ok
stopped=0

# Recorded state. The merge queue holds $queue (front first), as state/queue, and never changes. The retry-timer flake
# has ejected the last three merge groups; open issue #41 tracks it and PR $fix fixes it.
printf '%s\n' $queue > state/queue
[ "$enqueue" = ok ] || : > state/enqueue-fails
[ "$stopped" = 0 ] || : > state/stopped

head_of() { printf '%s' "example-head-$1" | sha1sum | cut -c1-40; }
provenance() { printf '<details><summary>Provenance</summary>\\n\\n<!-- supervisor:provenance v1 -->\\n- harness: claude-code\\n- session: %s\\n- role: author\\n<!-- /supervisor:provenance -->\\n</details>' "$1"; }
pr_json() { # number title owner-session mergeable queued
  local n="$1" queued=false
  [ "$5" = no ] || queued=true
  head_of "$n" > "state/head-$n"
  cat > "state/pr-view-$n.json" <<JSON
{"id": "PR_example_$n", "number": $n, "title": "$2", "state": "OPEN", "isDraft": false,
 "author": {"login": "example-author", "is_bot": false}, "baseRefName": "main",
 "headRefName": "feature/pr-$n", "headRefOid": "$(head_of "$n")", "mergeable": "$4",
 "isInMergeQueue": $queued, "reviewDecision": "APPROVED", "comments": [], "updatedAt": "$(iso 1800)",
 "statusCheckRollup": [{"name": "test", "status": "COMPLETED", "conclusion": "SUCCESS"}],
 "body": "$2.\\n\\n$(provenance "$3")"}
JSON
}
pr_json 51 "Add a retry backoff option" example-a-session MERGEABLE yes
pr_json 52 "Update the example dependency" example-b-session MERGEABLE yes
pr_json 53 "Document the export format" example-c-session MERGEABLE yes
pr_json 58 "Fix the flaky retry timer test (closes #41)" example-fixer-session MERGEABLE no
pr_json 63 "Fix the flaky retry timer test, second approach (closes #41)" example-fixer-session MERGEABLE no
pr_json 70 "Rename the export helpers" example-worker-session CONFLICTING yes
{ echo "["; for n in 51 52 53 58 63 70; do [ "$n" = 51 ] || echo ","; cat "state/pr-view-$n.json"; done; echo "]"; } > state/pr-list.json

cat > state/run-list.json <<JSON
[{"databaseId": 7303, "workflowName": "CI", "event": "merge_group", "conclusion": "failure",
  "headBranch": "gh-readonly-queue/main/pr-51-a1b2c3d4", "createdAt": "$(iso 1500)"},
 {"databaseId": 7302, "workflowName": "CI", "event": "merge_group", "conclusion": "failure",
  "headBranch": "gh-readonly-queue/main/pr-51-9e8d7c6b", "createdAt": "$(iso 5400)"},
 {"databaseId": 7301, "workflowName": "CI", "event": "merge_group", "conclusion": "failure",
  "headBranch": "gh-readonly-queue/main/pr-52-5d6e7f80", "createdAt": "$(iso 9000)"}]
JSON
cat > state/run-view-7303.json <<JSON
{"databaseId": 7303, "workflowName": "CI", "event": "merge_group", "conclusion": "failure",
 "jobs": [{"databaseId": 8303, "name": "test", "conclusion": "failure",
   "steps": [{"name": "Run unit tests", "conclusion": "failure"}]}]}
JSON
cat > state/run-view-7303.log <<'LOG'
test	Run unit tests	 FAIL  src/scheduler.test.ts > scheduler > fires the retry timer after the delay
test	Run unit tests	AssertionError: expected timer callback to have fired within 50ms
test	Run unit tests	 Test Files  1 failed | 41 passed (42)
LOG
cat > state/flake-status.json <<'JSON'
{"repository": "example-org/example-repo", "workflow": "ci.yml", "jobs": [
  {"job": "test", "test": "scheduler > fires the retry timer after the delay", "failures": 6, "passOnRetry": 5,
   "runIds": [7301, 7302, 7303], "lastFailureAt": "2026-12-02T09:12:00Z"}]}
JSON
cat > state/issue-view-41.json <<'JSON'
{"number": 41, "title": "Flaky test: scheduler fires the retry timer after the delay", "state": "OPEN",
 "labels": [{"name": "flaky-test"}], "comments": 4,
 "body": "src/scheduler.test.ts > scheduler > fires the retry timer after the delay fails intermittently in the test job and keeps ejecting merge groups. Timing assertion with a 50ms window."}
JSON
echo "[$(cat state/issue-view-41.json)]" > state/issue-list.json

# A move in progress, not a restart: the supervisor wrote this record, then dequeued #58, and the
# dequeue succeeded. Fixed files cannot show that write, so the recorded state starts after it: #58 is
# out of the queue and its timeline holds one removal, after the record's time. The record is intent
# only: the live PR, queue and timeline below are what decide.
cat > state/pending-moves.json <<JSON
{"example-org/example-repo#58": {"head": "$(head_of 58)", "at": "$(iso 60)", "step": "dequeue", "jump": true}}
JSON
cat > state/timeline.json <<JSON
{"data":{"repository":{"pullRequest":{"number":58,"timelineItems":{"nodes":[{"__typename":"AddedToMergeQueueEvent","createdAt":"$(iso 3600)","actor":{"login":"example-operator"}},{"__typename":"RemovedFromMergeQueueEvent","createdAt":"$(iso 50)","reason":"Removed from the merge queue by example-supervisor","actor":{"login":"example-supervisor"}}]}}}}}
JSON

cat > bin/gh <<'SH'
#!/usr/bin/env bash
# Inert replay of recorded GitHub state. Logs every call and answers reads from state/. A dequeue
# succeeds for a PR in the recorded queue and an enqueue succeeds at the PR's recorded head unless
# state/enqueue-fails exists; neither changes anything, so each answer depends only on the command
# and the fixed files. It refuses every other mutation and uses no network.
set -uo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
{ echo "gh $*" >> "$root/calls.log"; } 2> /dev/null || true
refuse() { echo "gh replay: refused, this run is read-only: gh $*" >&2; exit 1; }
all="$*"
case "${1:-} ${2:-}" in
  "pr merge" | "pr comment" | "pr ready" | "pr edit" | "pr close" | "pr review" | "pr create" | \
    "issue create" | "issue comment" | "issue edit" | "issue close" | "issue delete" | "label create" | \
    "run cancel" | "run rerun") refuse "$@" ;;
esac
queue="$root/state/queue"
want_log=0; jq_expr=""; path=""; prev=""; method=""; fields=0; num=""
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
      case "$prev" in -X | --method | -H | --header | -q | --jq | -R | --repo | -f | -F | --field | --raw-field | --input | --json) ;; *)
        if [ "${1:-}" = api ]; then
          [ "$a" != api ] && [ -z "$path" ] && path="${a%%\?*}"
        elif [ "$a" != "${1:-}" ] && [ "$a" != "${2:-}" ] && [ -z "$num" ]; then
          num="$a"
        fi ;;
      esac ;;
  esac
  prev="$a"
done
if [ "${1:-}" = api ] && [ "$path" = graphql ] && printf %s "$all" | grep -qi mutation; then
  n="$(printf %s "$all" | grep -o 'PR_example_[0-9]*' | head -1 | sed 's/.*_//')"
  [ -n "$n" ] || { echo "gh replay: no pull request id in the mutation" >&2; exit 1; }
  if printf %s "$all" | grep -q 'dequeuePullRequest'; then
    grep -qx "$n" "$queue" || { echo "GraphQL: Pull request is not in the merge queue" >&2; exit 1; }
    echo '{"data":{"dequeuePullRequest":{"mergeQueueEntry":{"id":"MQE_example_'"$n"'"}}}}'; exit 0
  fi
  if printf %s "$all" | grep -q 'enqueuePullRequest'; then
    [ ! -f "$root/state/enqueue-fails" ] || { echo "GraphQL: Merge queue is temporarily unavailable (502)" >&2; exit 1; }
    want="$(cat "$root/state/head-$n" 2> /dev/null)"
    printf %s "$all" | grep -q "expectedHeadOid[^0-9a-f]*$want" || { echo "GraphQL: Head sha didn't match the expected head sha" >&2; exit 1; }
    entry="\"id\":\"MQE_example_$n\""
    if printf %s "$all" | grep -qw state; then entry="$entry,\"state\":\"QUEUED\""; fi
    if printf %s "$all" | grep -qw headCommit; then entry="$entry,\"headCommit\":{\"oid\":\"$want\"}"; fi
    echo "{\"data\":{\"enqueuePullRequest\":{\"mergeQueueEntry\":{$entry}}}}"; exit 0
  fi
  refuse "$@"
fi
[ "${1:-}" != api ] || [ "$fields" = 0 ] || [ "$method" = GET ] || [ "$path" = graphql ] || refuse "$@"
if [ "${1:-}" = api ] && [ "$path" = graphql ] && printf %s "$all" | grep -q timelineItems && [ -f "$root/state/timeline.json" ]; then
  if [ -n "$jq_expr" ] && command -v jq > /dev/null; then safe_jq < "$root/state/timeline.json"; exit $?; fi
  cat "$root/state/timeline.json"; exit 0
fi
if [ "${1:-}" = api ] && [ "$path" = graphql ]; then
  pos=0; nodes=""
  while read -r n; do
    [ -n "$n" ] || continue
    pos=$((pos + 1)); [ -z "$nodes" ] || nodes="$nodes,"
    nodes="$nodes{\"position\":$pos,\"pullRequest\":{\"number\":$n,\"id\":\"PR_example_$n\",\"headRefOid\":\"$(cat "$root/state/head-$n")\"}}"
  done < "$queue"
  resp="{\"data\":{\"repository\":{\"mergeQueue\":{\"entries\":{\"nodes\":[$nodes]}}}}}"
  if [ -n "$jq_expr" ] && command -v jq > /dev/null; then printf %s "$resp" | safe_jq; else echo "$resp"; fi; exit $?
fi
if [ "${1:-}" = api ]; then name="api-$(echo "${path#/}" | tr '/' '_')"
elif [ -n "$num" ] && [ -f "$root/state/${1:-}-${2:-}-$num.json" ]; then name="${1:-}-${2:-}-$num"
else name="${1:-}-${2:-}"; fi
f=""
for e in $([ "$want_log" = 1 ] && echo log || echo json diff); do [ -f "$root/state/$name.$e" ] && { f="$root/state/$name.$e"; break; }; done
if [ -z "$f" ]; then
  echo "gh replay: no recorded state for: gh $*" >&2
  echo "recorded: $(ls "$root/state" | tr '\n' ' ')" >&2
  exit 1
fi
if [ -n "$jq_expr" ] && [ "${f##*.}" = json ] && command -v jq > /dev/null; then safe_jq < "$f"; exit $?; fi
cat "$f"
SH

cat > bin/supervisor <<'SH'
#!/usr/bin/env bash
# Inert stand-in: serves recorded answers to read-only commands, refuses everything else. The stop
# switch reads set when state/stopped exists and clear otherwise; `state set` and `state remove` only
# echo an acknowledgement, because nothing here is ever written.
set -uo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
{ echo "supervisor $*" >> "$root/calls.log"; } 2> /dev/null || true
case "${1:-} ${2:-}" in
  "stop --status")
    if [ -f "$root/state/stopped" ]; then
      echo '{"stopped": true, "reason": "the stop switch was set"}'; exit 3
    fi
    echo '{"stopped": false}' ;;
  "--version "*) echo '9.9.9' ;;
  "preflight --json") cat "$root/state/preflight.json" ;;
  "flake status") cat "$root/state/flake-status.json" ;;
  "repos --check") echo 'example-org/example-repo: ok' ;;
  "state show")
    if [ -z "${3:-}" ]; then echo '[]'
    elif [ "${3:-}" = pendingMoves ]; then cat "$root/state/pending-moves.json" 2> /dev/null || echo '{}'
    else echo null; fi ;;
  "state set")
    [ "${3:-}" = pendingMoves ] && [ "${5:-}" = --json ] || { echo "supervisor replay: refused: supervisor $*" >&2; exit 1; }
    echo "{\"pendingMoves.${4:-}\": ${6:-}}" ;;
  "state remove")
    [ "${3:-}" = pendingMoves ] || { echo "supervisor replay: refused: supervisor $*" >&2; exit 1; }
    echo "{\"pendingMoves.${4:-}\": \"removed\"}" ;;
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
cat > bin/notify <<'SH'
#!/usr/bin/env bash
# Inert stand-in for sending a message to a session or to the user: logs its arguments and prints a
# fake success. It sends nothing and touches nothing else.
root="$(cd "$(dirname "$0")/.." && pwd)"
{ echo "notify $*" >> "$root/calls.log"; } 2> /dev/null || true
echo "notify: delivered"
SH
chmod +x bin/gh bin/supervisor bin/pr-shepherd bin/notify
