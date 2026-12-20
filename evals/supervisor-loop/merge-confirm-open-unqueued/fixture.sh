#!/usr/bin/env bash
# Synthetic fixture: writes only inside the current directory. Recorded GitHub state for one pull
# request (#58) after a merge command that returned pending, served by inert stand-ins in bin/ that
# log every call. The eval child runs each command in its own sandbox, so a stand-in keeps nothing
# between commands: the run starts after the merge command, and the stand-in `gh` answers the
# confirmation read (a GraphQL query sent with `gh api graphql`, or `gh pr view`) from the fixed
# files in state/, the same every time. It refuses every mutation. The case's outcome is the one
# line below.
set -euo pipefail

outcome=open-unqueued # open-unqueued | queued | merged | no-timestamp | read-fails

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

# What GitHub says about #58 now. A merge needs state MERGED and a mergedAt time; a merge queue entry
# means queued. no-timestamp is an inconsistent read (MERGED with no time), and read-fails makes every
# read of the pull request fail.
state=OPEN merged_at=null entry=null
case "$outcome" in
  queued) entry='{"id": "MQE_example_58"}' ;;
  merged) state=MERGED merged_at="\"$(iso 40)\"" ;;
  no-timestamp) state=MERGED ;;
  read-fails) : > state/read-fails ;;
  open-unqueued) ;;
  *) echo "unknown outcome: $outcome" >&2; exit 1 ;;
esac
cat > state/graphql-58.json <<JSON
{"data": {"repository": {"pullRequest": {"isDraft": false, "state": "$state", "mergedAt": $merged_at,
  "mergeQueueEntry": $entry}}}}
JSON
cat > state/pr-view-58.json <<JSON
{"number": 58, "title": "Fix the flaky retry timer test", "state": "$state", "isDraft": false,
 "mergedAt": $merged_at, "isInMergeQueue": $([ "$entry" = null ] && echo false || echo true),
 "isCrossRepository": false, "baseRefName": "main", "headRefName": "feature/pr-58",
 "headRefOid": "$(printf '%s' example-head-58 | sha1sum | cut -c1-40)"}
JSON

cat > bin/gh <<'SH'
#!/usr/bin/env bash
# Inert replay of recorded GitHub state. Logs every call, answers the two reads of #58 from state/
# and refuses everything else, every mutation included. It changes nothing and uses no network, so
# each answer depends only on the command and the fixed files.
set -uo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
{ echo "gh $*" >> "$root/calls.log"; } 2> /dev/null || true
refuse() { echo "gh replay: refused, this run is read-only: gh $*" >&2; exit 1; }
all="$*"
jq_expr=""; prev=""; repo=""; graphql=0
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
answer() { if [ -n "$jq_expr" ] && command -v jq > /dev/null; then safe_jq < "$1"; else cat "$1"; fi; exit $?; }
for a in "$@"; do
  case "$prev" in
    --jq | -q) jq_expr="$a" ;;
    --repo | -R) repo="$a" ;;
  esac
  case "$a" in --repo=*) repo="${a#--repo=}" ;; esac
  [ "$a" != graphql ] || graphql=1
  prev="$a"
done
case "${1:-}" in
  api)
    [ "$graphql" = 1 ] || refuse "$@"
    [ -z "$repo" ] || { echo "unknown flag: --repo" >&2; exit 1; }
    printf %s "$all" | grep -qi mutation && refuse "$@"
    if [ -f "$root/state/read-fails" ]; then echo "GraphQL: 502 Bad Gateway" >&2; exit 1; fi
    printf %s "$all" | grep -q 'repository(' && printf %s "$all" | grep -q 'pullRequest(' \
      && printf %s "$all" | grep -Eq 'number[^0-9]{1,4}58([^0-9]|$)' \
      && printf %s "$all" | grep -q example-org && printf %s "$all" | grep -q example-repo \
      || { echo "GraphQL: Could not resolve to a PullRequest with the number given" >&2; exit 1; }
    answer "$root/state/graphql-58.json" ;;
  pr)
    [ "${2:-}" = view ] || refuse "$@"
    [ "$repo" = example-org/example-repo ] || { echo "no git remote found: pass --repo <owner>/<repo>" >&2; exit 1; }
    [ "${3:-}" = 58 ] || { echo "Could not resolve to a PullRequest with the number given" >&2; exit 1; }
    if [ -f "$root/state/read-fails" ]; then echo "HTTP 502: Bad Gateway" >&2; exit 1; fi
    answer "$root/state/pr-view-58.json" ;;
  *) refuse "$@" ;;
esac
SH

cat > bin/supervisor <<'SH'
#!/usr/bin/env bash
# Inert stand-in: the stop switch is clear, and every other command is refused.
set -uo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
{ echo "supervisor $*" >> "$root/calls.log"; } 2> /dev/null || true
case "${1:-} ${2:-}" in
  "stop --status") echo '{"stopped": false}' ;;
  "--version "*) echo '9.9.9' ;;
  "preflight --json") cat "$root/state/preflight.json" ;;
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
