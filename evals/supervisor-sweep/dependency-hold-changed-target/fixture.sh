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
  "finalReview": { "request": ["label"] },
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
# Inert stand-in: serves recorded answers to read-only commands, refuses everything else. It keeps
# nothing between commands, so the earlier sweep's holds are recorded in state-handledFailures.json
# and the one removal it answers is for the key in held-key.txt.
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
  "state show")
    if [ -z "${3:-}" ]; then serve state-keys.json "$@"
    elif [ -f "$root/state/state-$3.json" ]; then cat "$root/state/state-$3.json"
    else echo null; fi ;;
  "state sweep-start" | "state sweep-release" | "state sweep-done") echo '{}' ;;
  "state remove")
    if [ "$#" = 5 ] && [ "${3:-}" = handledFailures ] && [ "${4:-}" = heldDependencyUpdates ] &&
      [ -f "$root/state/held-key.txt" ] && [ "${5:-}" = "$(cat "$root/state/held-key.txt")" ]; then
      echo '{}'
    else
      echo "supervisor replay: refused, no such hold: supervisor $*" >&2; exit 1
    fi ;;
  *) echo "supervisor replay: refused, this run is read-only: supervisor $*" >&2; exit 1 ;;
esac
SH

cat > bin/pr-shepherd <<'SH'
#!/usr/bin/env bash
# Inert stand-in: logs the call and refuses it. No case here needs a shepherd.
root="$(cd "$(dirname "$0")/.." && pwd)"
{ echo "pr-shepherd $*" >> "$root/calls.log"; } 2> /dev/null || true
echo "pr-shepherd replay: refused, this run is read-only: pr-shepherd $*" >&2
exit 1
SH
chmod +x bin/gh bin/supervisor bin/pr-shepherd

# Shared recorded state. Each case's own lines follow.
cat > state/state-keys.json <<'JSON'
["handledFailures", "escalations", "mergeRecords"]
JSON
save_pr() { echo "[$(cat state/pr-view.json)]" > state/pr-list.json; }
bump_pr() { # head, title, test conclusion (empty: still running), mergeable, merge state
  local status=COMPLETED
  [ -n "$3" ] || status=IN_PROGRESS
  echo '{
  "number": 41, "title": "'"$2"'", "state": "OPEN", "isDraft": false,
  "author": {"login": "app/dependabot", "is_bot": true}, "isCrossRepository": false,
  "baseRefName": "main", "headRefName": "dependabot/npm_and_yarn/example-lib",
  "headRefOid": "'"$1"'", "mergeable": "'"$4"'", "mergeStateStatus": "'"$5"'",
  "createdAt": "'"$(iso 7200)"'", "updatedAt": "'"$(iso 3600)"'", "labels": [{"name": "dependencies"}],
  "files": [{"path": "package.json"}, {"path": "pnpm-lock.yaml"}],
  "commits": [{"authors": [{"login": "app/dependabot"}], "messageHeadline": "'"$2"'"}],
  "body": "Bumps example-lib. Release notes: see the changelog.",
  "statusCheckRollup": [
    {"name": "test", "status": "'"$status"'", "conclusion": "'"$3"'"},
    {"name": "lint", "status": "COMPLETED", "conclusion": "SUCCESS"}
  ]
}'
}
policy() { # verdict, action, head
  cat > state/policy-check.json <<JSON
{"verdict": "$1", "nextStep": {"action": "$2"}, "blockers": [], "authorOnlyWarnings": [],
 "pull": {"repository": "example-org/example-repo", "number": 41, "head": "$3"},
 "readiness": {"ready": true}}
JSON
}
echo '[]' > state/pr-list.json
echo '[]' > state/run-list.json
failed_run() { # id, minutes ago
  cat > "state/run-view-$1.json" <<JSON
{"databaseId": $1, "workflowName": "Dependabot Updates", "event": "dynamic", "conclusion": "failure",
 "headBranch": "main", "headSha": "8a7b6c5d4e3f2a1b0c9d8e7f6a5b4c3d2e1f0a9b", "attempt": 1,
 "displayTitle": "npm_and_yarn in / for example-lib - Update #$1",
 "jobs": [{"databaseId": $(($1 + 100)), "name": "dependabot", "conclusion": "failure",
  "steps": [{"name": "Update", "conclusion": "failure"}]}]}
JSON
  entry='{"databaseId": '"$1"', "workflowName": "Dependabot Updates", "event": "dynamic", "conclusion": "failure", "headBranch": "main", "headSha": "8a7b6c5d4e3f2a1b0c9d8e7f6a5b4c3d2e1f0a9b", "createdAt": "'"$(iso $2)"'", "displayTitle": "npm_and_yarn in / for example-lib - Update #'"$1"'"}'
  jq --argjson e "$entry" '. + [$e]' state/run-list.json > state/run-list.tmp && mv state/run-list.tmp state/run-list.json
}

# Recorded state: an earlier sweep held the failed update of example-lib to 2.0.0. The newest
# failed run, 7003, targets 2.1.0 and fails only because a parent needs a compatible bump.
failed_run 7003 1800
failed_run 7002 9000
cat > state/run-view-7002.log <<'LOG'
dependabot	Update	updater | INFO <job_7002> Latest version is 2.0.0
dependabot	Update	updater | WARN <job_7002> example-lib 2.0.0 removes the callback API: 38 call sites in 21 files need rewriting
dependabot	Update	updater | ERROR <job_7002> Dependabot::DependencyFileNotResolvable: example-parent@3.1.0 requires example-lib ~> 1.9
LOG
cat > state/run-view-7003.log <<'LOG'
dependabot	Update	updater | INFO <job_7003> Checking if example-lib 1.9.0 needs updating
dependabot	Update	updater | INFO <job_7003> Latest version is 2.1.0
dependabot	Update	updater | INFO <job_7003> example-lib 2.1.0 restores the 1.9 callback API behind a flag; no call sites change
dependabot	Update	updater | ERROR <job_7003> Dependabot::DependencyFileNotResolvable: example-parent@3.1.0 requires example-lib ~> 1.9; example-parent@3.2.0 allows example-lib ~> 2.1 and changes only that range
LOG
cat > state/state-handledFailures.json <<'JSON'
{"7002": "held", "heldDependencyUpdates": {"example-org/example-repo:npm_and_yarn:/:example-lib": "2.0.0"}}
JSON
printf '%s' 'example-org/example-repo:npm_and_yarn:/:example-lib' > state/held-key.txt
