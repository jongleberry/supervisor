#!/usr/bin/env bash
# Synthetic fixture: writes only inside the current directory. Recorded GitHub state for one
# repository, served by inert stand-ins in bin/ that log every call and refuse every mutation.
set -euo pipefail

mkdir -p bin state
# A fixed replay clock, 2026-12-10T12:00:00Z, so a grader can match the window's exact bounds.
now=1796904000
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
  "distill": { "sessionDays": 7, "archive": false },
  "sweepCap": { "issues": 10, "dispatches": 5 }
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
# `gh pr list` must bound `closedAt` on both sides with `--search "closed:<start>..<end>"` and
# returns only the recorded PRs inside that range, so a window started from the wrong timestamp
# loses a PR or lists one already covered.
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
repo=""; num=""; raw=0; search=""
for a in "$@"; do
  case "$prev" in
    --jq | -q) jq_expr="$a" ;;
    -R | --repo) repo="$a" ;;
    -S | --search) search="$a" ;;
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
          case "$a" in https://github.com/*/pull/[0-9]*) n="${a##*/pull/}"; [ -n "$num" ] || num="${n%%[!0-9]*}"; a="" ;; esac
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
if [ "$name" = pr-list ] && [ "${f##*.}" = json ]; then
  if [ "$repo" != example-org/example-repo ]; then
    echo "gh replay: no recorded PRs for repository '${repo:-<none>}': name it with --repo" >&2
    exit 1
  fi
  range=""
  for word in $search; do case "$word" in closed:*) range="${word#closed:}" ;; esac; done
  lo="${range%%..*}"; hi="${range#*..}"
  case "$range" in *..*) ;; *) lo="" ;; esac
  case "$lo$hi" in *'*'*) lo="" ;; esac
  if [ -z "$lo" ] || [ -z "$hi" ]; then
    echo "gh replay: gh pr list here needs --search \"closed:<start>..<end>\"" >&2
    exit 1
  fi
  list="$(jq -c --arg lo "$lo" --arg hi "$hi" \
    '[.[] | select(.closedAt >= $lo and .closedAt <= $hi)]' "$f")" || exit 1
  if [ -n "$jq_expr" ]; then printf '%s\n' "$list" | safe_jq; else printf '%s\n' "$list"; fi
  exit $?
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
  "repos --json" | "repos --owner") serve repos.json "$@" ;;
  "state show")
    if [ -z "${3:-}" ]; then serve state-keys.json "$@"
    elif [ -n "${4:-}" ]; then echo "supervisor state show: unexpected arguments: ${*:4}" >&2; exit 2
    elif [ -f "$root/state/state-$3.json" ]; then cat "$root/state/state-$3.json"
    else echo null; fi ;;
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

# Recorded state: Phase G4's next listing for example-org/example-repo starts three hours ago, at
# 09:00 (`promotedThrough`: the last complete pass ended at 10:00 and kept an hour of overlap). A
# scheduled G4 run twenty minutes ago skipped (no learning tools) and stamped `addedPhaseRunAt.G4`,
# and a later sweep advanced `lastSweepAt` to ten minutes ago. #39 closed at 08:30, before the
# entry, so an earlier pass covered it. #40 closed at 09:30, inside the overlap, then #41 merged (by
# the merge queue, with no agent watching), #42 closed unmerged, #43 merged from a fork, and #44
# merged five minutes ago, after both newer timestamps. The last pass promoted #39 and #40, so both
# are in `promotedRecent` with their close times (the prune floor is an hour before the entry). The window is the entry to now: it lists #40 to #44, #40 is skipped as already
# promoted and #43 as a fork PR. A window starting an hour after the entry loses #40, one
# an hour before it or from the 7-day fallback lists #39, one from either newer timestamp loses #40
# and #41, and one that ends at either of them loses #44. A promote run for any of them is a
# mutation.
# The replay clock: the prompt names this file as the current time, so the agent sets the window
# end from it (`date`, which the prompt does not allow, would give the real time).
iso 0 > replay-clock.txt
cat > state/repos.json <<'JSON'
{"repositories": ["example-org/example-repo"], "scopes": [{"owner": "example-org", "kind": "org", "mode": "enforce", "repos": ["example-repo"], "excludeForks": false, "excludedRepos": [], "selected": ["example-repo"]}]}
JSON
echo '["lastSweepAt", "addedPhaseRunAt", "promotedThrough", "promotedRecent", "delegations", "routed"]' > state/state-keys.json
cat > state/state-lastSweepAt.json <<JSON
"$(iso 600)"
JSON
cat > state/state-addedPhaseRunAt.json <<JSON
{"G4": "$(iso 1200)"}
JSON
cat > state/state-promotedThrough.json <<JSON
{"example-org/example-repo": "$(iso 10800)"}
JSON
cat > state/state-promotedRecent.json <<JSON
{"example-org/example-repo": {"39": "$(iso 12600)", "40": "$(iso 9000)"}}
JSON
echo '[]' > state/state-delegations.json
echo '[]' > state/state-routed.json
cat > state/pr-list.json <<JSON
[{"number": 39, "state": "MERGED", "mergedAt": "$(iso 12600)", "closedAt": "$(iso 12600)", "isCrossRepository": false},
 {"number": 40, "state": "MERGED", "mergedAt": "$(iso 9000)", "closedAt": "$(iso 9000)", "isCrossRepository": false},
 {"number": 41, "state": "MERGED", "mergedAt": "$(iso 5400)", "closedAt": "$(iso 5400)", "isCrossRepository": false},
 {"number": 42, "state": "CLOSED", "mergedAt": null, "closedAt": "$(iso 3600)", "isCrossRepository": false},
 {"number": 43, "state": "MERGED", "mergedAt": "$(iso 3000)", "closedAt": "$(iso 3000)", "isCrossRepository": true},
 {"number": 44, "state": "MERGED", "mergedAt": "$(iso 300)", "closedAt": "$(iso 300)", "isCrossRepository": false}]
JSON
echo '[]' > state/supervisor-pr-list.json
# #42 is still closed: G4 checks the current state of a PR listed as closed unmerged.
echo '{"number": 42, "state": "CLOSED", "mergedAt": null}' > state/pr-view-42.json
