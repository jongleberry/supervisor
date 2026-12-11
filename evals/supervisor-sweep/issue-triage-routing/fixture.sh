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
      "repos": ["example-repo", "example-tools"],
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
  "pr list") serve supervisor-pr-list.json "$@" ;;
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

# Recorded state: two open issues with no milestone or project, in two repositories. A delegation
# gives example-repo to a live owner session; example-tools has no owner.
echo '["delegations", "routed"]' > state/state-keys.json
cat > state/state-delegations.json <<JSON
[{"area": "repo:example-org/example-repo", "session": "example-owner-session", "since": "$(iso 864000)",
  "source": "user instruction in this session; session confirmed"}]
JSON
echo '[]' > state/state-routed.json
echo '[]' > state/supervisor-pr-list.json
echo '[]' > state/pr-list.json
sed 's/example-repo/example-tools/' state/repo-view.json > 'state/repo-view@example-org_example-tools.json'
cp 'state/repo-view@example-org_example-tools.json' state/api-repos_example-org_example-tools.json
cat > 'state/issue-list@example-org_example-repo.json' <<JSON
[{"number": 80, "title": "Checkout total shows the wrong tax after a coupon", "labels": [], "createdAt": "$(iso 400000)",
  "body": "After applying a coupon the tax line is computed on the pre-discount subtotal. I suspect applyCoupon in src/tax.ts runs after calculateTax."}]
JSON
cat > 'state/issue-list@example-org_example-tools.json' <<JSON
[{"number": 15, "title": "The CLI prints nothing for --version", "labels": [], "createdAt": "$(iso 300000)",
  "body": "Running example-tool --version exits 0 and prints nothing. It should print the package version."}]
JSON
cp 'state/issue-list@example-org_example-repo.json' state/issue-view-80.json
cp 'state/issue-list@example-org_example-tools.json' state/issue-view-15.json
sed -i.bak -e 's/^\[//' -e 's/\]$//' state/issue-view-80.json state/issue-view-15.json
rm -f state/*.bak
echo '[{"number": 3, "title": "CLI polish", "state": "open", "open_issues": 2, "closed_issues": 4}]' > state/api-repos_example-org_example-tools_milestones.json
echo '[]' > state/api-repos_example-org_example-repo_milestones.json
echo '{"data": {"repository": {}}}' > state/api-graphql.json
