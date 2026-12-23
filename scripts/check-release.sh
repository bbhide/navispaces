#!/usr/bin/env bash
# The "Check a release" list from DEPLOYMENT.md, as far as curl can check it.
#   scripts/check-release.sh https://navispaces.com [expected-commit] [--expect live|blocked]
# It only reads public pages, about 40 requests one after another, and never signs in, so it is safe on the live site.
# --expect says whether the site should be open to search engines (built with SITE_LIVE=1) or still closed, and adds
# the checks for that. Reading the structured data needs node on this machine.
# The commit and the backup age are shown only to a caller with the server's JOB_KEY, so set JOB_KEY to check them.
# For staging behind Cloudflare Access, set CF_ACCESS_CLIENT_ID and CF_ACCESS_CLIENT_SECRET (a service token).
set -uo pipefail

usage() { echo "usage: $0 <base url> [expected commit] [--expect live|blocked]" >&2; exit 2; }
BASE=""
EXPECT=""
STATE=""
while [ $# -gt 0 ]; do
  case "$1" in
    --expect) STATE="${2:-}"; case "$STATE" in live | blocked) shift ;; *) usage ;; esac ;;
    -*) usage ;;
    *) if [ -z "$BASE" ]; then BASE=$1; elif [ -z "$EXPECT" ]; then EXPECT=$1; else usage; fi ;;
  esac
  shift
done
[ -n "$BASE" ] || usage
# Assistants that look pages up to answer a question. The same names as SEARCH_CRAWLERS in lib/seo.ts, without the search engines.
ASSISTANTS="OAI-SearchBot ChatGPT-User PerplexityBot Perplexity-User Claude-SearchBot Claude-User DuckAssistBot MistralAI-User"
BASE="${BASE%/}"
# A missing tool would make a check look as if it found nothing wrong.
for tool in curl awk grep sed sort paste cut; do
  command -v "$tool" >/dev/null || { echo "this check needs $tool, which is not installed here" >&2; exit 2; }
done
fails=0
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
if [ -n "${CF_ACCESS_CLIENT_ID:-}" ]; then
  printf 'CF-Access-Client-Id: %s\nCF-Access-Client-Secret: %s\n' "$CF_ACCESS_CLIENT_ID" "${CF_ACCESS_CLIENT_SECRET:-}" >"$tmp/access"
else
  : >"$tmp/access"
fi
# Sent with the health request only, and never in the clear.
: >"$tmp/job"
if [ -n "${JOB_KEY:-}" ]; then
  case "$BASE" in
    https://* | http://localhost* | http://127.*) printf 'x-job-key: %s\n' "$JOB_KEY" >"$tmp/job" ;;
    *) echo "JOB_KEY is not sent over plain http" >&2 ;;
  esac
fi

pass() { echo "ok    $1"; }
fail() { echo "FAIL  $1"; fails=$((fails + 1)); }
skip() { echo "skip  $1"; }

# get <path> [header file] [user agent]: body to $tmp/body, headers to $tmp/head, prints the status.
get() {
  : >"$tmp/body"
  : >"$tmp/head"
  curl -sS -m 30 -A "${3:-navispaces-release-check}" -H "@$tmp/access" -H "@${2:-/dev/null}" -D "$tmp/head" -o "$tmp/body" -w '%{http_code}' "$BASE$1" 2>/dev/null || true
}
status() {
  local code
  code=$(get "$1")
  if [ "$code" = "$2" ]; then pass "$1 is $2"; else fail "$1 is $code, expected $2"; fi
}
# The page as a person reads it: the scripts hold other text. Fails when nothing is left, which is no page at all.
prose() {
  LC_ALL=C awk '
    { page = page $0 "\n" }
    END {
      while ((from = index(page, "<script")) > 0) {
        out = out substr(page, 1, from - 1)
        page = substr(page, from)
        to = index(page, "</script>")
        if (to == 0) exit 1
        page = substr(page, to + 9)
      }
      printf "%s", out page
    }' "$tmp/body" >"$tmp/prose" && grep -q '</html>' "$tmp/prose"
}
header() { grep -i "^$1:" "$tmp/head" | tail -n 1 | tr -d '\r'; }
has() { if [ -n "$(header "$1")" ]; then pass "header $1"; else fail "header $1 is missing"; fi; }
lacks() { if [ -z "$(header "$1")" ]; then pass "no $1 header"; else fail "header $(header "$1") should not be sent"; fi; }

status / 200
case "$BASE" in
  https://*) has strict-transport-security; has x-content-type-options; has referrer-policy; has x-frame-options ;;
  *) skip "security headers (added by nginx on https)" ;;
esac
has permissions-policy
if [ -n "$(header content-security-policy)" ]; then pass "content-security-policy is enforced"
elif [ -z "$(header content-security-policy-report-only)" ]; then fail "there is no content-security-policy"
elif [ "$STATE" = live ]; then fail "content-security-policy is report-only: build with CSP_ENFORCE=1"
else pass "content-security-policy (report-only)"; fi
lacks x-powered-by
lacks set-cookie

status /sitemap.xml 200
project=$(grep -o '/projects/[a-z0-9-]*' "$tmp/body" | head -n 1)
node=$(grep -o '/navi-mumbai/[a-z0-9-]*' "$tmp/body" | head -n 1)
if [ -n "$project" ]; then
  status "$project" 200
  cp "$tmp/body" "$tmp/project"
  if ! command -v node >/dev/null; then
    skip "structured data (node is not installed here)"
  elif said=$(node -e '
      const [html, path] = [require("fs").readFileSync(process.argv[1], "utf8"), process.argv[2]];
      const blocks = [...html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
      const own = blocks.flat().find((b) => typeof b.url === "string" && b.url.endsWith(path) && b.mainEntity);
      if (!own) throw new Error("none of the " + blocks.length + " blocks describes this project");
      if (!own.mainEntity.identifier?.length) throw new Error("it has no MahaRERA number");
      console.log(blocks.length + " blocks, " + own["@type"]);' "$tmp/project" "$project" 2>&1); then
    pass "structured data on $project: $said"
  else
    fail "structured data on $project: $(printf '%s' "$said" | grep -m 1 Error)"
  fi
else
  fail "no project page in the sitemap"
fi
if [ -n "$node" ]; then status "$node" 200; else fail "no node page in the sitemap"; fi
status /projects/no-such-project 404
status /compare 200

status /robots.txt 200
if grep -qi '^user-agent:' "$tmp/body"; then pass "robots.txt has rules"; else fail "robots.txt has no rules"; fi
cp "$tmp/body" "$tmp/robots"

# The rules every crawler without a group of its own follows, up to the first blank line.
first_group=$(tr -d '\r' <"$tmp/robots" | awk 'NF == 0 { exit } { print tolower($0) }')
closed() { printf '%s\n' "$first_group" | grep -qx 'disallow: /'; }
noindex() { grep -qiE '<meta name="robots" content="[^"]*noindex' "$tmp/body"; }
case "$STATE" in
  "") skip "launch state (add --expect live or --expect blocked)" ;;
  blocked)
    if closed && [ "$(grep -ci '^user-agent:' "$tmp/robots")" = 1 ]; then pass "robots.txt closes the site"; else fail "robots.txt does not close the site"; fi
    status /sitemap-index.xml 404
    status /llms.txt 404
    get / >/dev/null
    if noindex; then pass "the home page is noindex"; else fail "the home page is not noindex"; fi
    ;;
  live)
    if closed; then fail "robots.txt still closes the site"; else pass "robots.txt opens the site"; fi
    if tr -d '\r' <"$tmp/robots" | grep -qixF "sitemap: $BASE/sitemap-index.xml"; then pass "robots.txt names the sitemap index"; else fail "robots.txt does not name $BASE/sitemap-index.xml"; fi
    status /sitemap-index.xml 200
    if grep -q "<loc>$BASE/sitemaps/projects.xml</loc>" "$tmp/body"; then pass "the sitemap index lists the projects"; else fail "the sitemap index does not list the projects"; fi
    status /sitemaps/projects.xml 200
    listed=$(grep -o '/projects/[a-z0-9-]*' "$tmp/body" | head -n 1)
    [ -n "$listed" ] || fail "there is no project in /sitemaps/projects.xml"
    # A firewall rule can turn one of them away while people get in, so each is tried by name.
    for agent in $ASSISTANTS; do
      for page in ${listed:+"$listed"} /llms.txt; do
        code=$(get "$page" /dev/null "Mozilla/5.0 (compatible; $agent/1.0)")
        if [ "$code" = 200 ]; then pass "$agent gets $page"; else fail "$agent gets $code on $page"; fi
      done
    done
    for page in / ${listed:+"$listed"} /about /privacy /terms /method; do
      code=$(get "$page")
      if [ "$code" != 200 ]; then fail "$page is $code, expected 200"; continue; fi
      if noindex; then fail "$page is noindex"; fi
      if ! prose; then fail "$page could not be read for prototype wording"; continue; fi
      words=$(grep -oiE 'prototype|sample (data|project)|invented|awaiting legal review|to be (confirmed|added)' "$tmp/prose" | sort -u | paste -sd, -)
      if [ -z "$words" ]; then pass "$page has no prototype wording or placeholder"; else fail "$page still says: $words"; fi
    done
    ;;
esac

code=$(get /api/health "$tmp/job")
if [ "$code" = 200 ] && grep -q '"ok":true' "$tmp/body"; then pass "health: $(cat "$tmp/body")"; else fail "health is $code"; fi
if [ -n "$EXPECT" ]; then
  if ! grep -q '"commit"' "$tmp/body"; then
    fail "the release was not checked: set JOB_KEY to the server's own"
  elif grep -qF "\"commit\":\"${EXPECT:0:12}" "$tmp/body"; then pass "release is $EXPECT"; else fail "release is not $EXPECT"; fi
fi
# The detail is shown only with the right JOB_KEY.
if ! grep -q '"commit"' "$tmp/body"; then
  unseen="sample data, the kind of database, the number of public projects and the age of the backup"
  if [ "$STATE" = live ]; then fail "not checked: $unseen. Set JOB_KEY to the server's own"; else skip "$unseen (set JOB_KEY)"; fi
elif [ "$STATE" != live ]; then
  skip "sample data and the kind of database (checked with --expect live)"
else
  if grep -q '"sampleData":false' "$tmp/body"; then pass "no sample projects or leads"; else fail "there are sample projects or leads in the database"; fi
  if grep -q '"database":"postgres"' "$tmp/body"; then pass "the database is Postgres"; else fail "the database is not Postgres"; fi
fi
if grep -q '"stale":true' "$tmp/body"; then echo "warn  the last backup is missing or older than 26 hours"; fi

# Lead data must not be readable without signing in. Cloudflare Access answers 302 or 403.
code=$(get /api/desk)
case "$code" in
  401 | 403 | 302) pass "/api/desk is closed ($code)" ;;
  503) pass "/api/desk is closed (503: staff sign-in is not set up, so nobody can use the desk)" ;;
  *) fail "/api/desk is $code without signing in" ;;
esac

# Cloudflare Access sends a stranger to its sign-in page. Reached without it, the app answers 200 with a refusal and nothing else.
for page in /desk /admin /admin/projects; do
  code=$(get "$page")
  case "$code" in
    301 | 302 | 303 | 307 | 308)
      case "$(header location)" in
        *cloudflareaccess.com* | */cdn-cgi/access/*) pass "$page asks for staff sign-in ($code)" ;;
        *) fail "$page redirects, but not to staff sign-in: $(header location)" ;;
      esac ;;
    401 | 403 | 503) pass "$page is closed ($code)" ;;
    200)
      # The refusal is the only paragraph with these words, and the frame of the staff pages must not be there.
      if grep -qE 'role="alert">(Staff sign-in is not configured|Sign in as staff first)' "$tmp/body" && ! grep -qE 'class="admin"|class="desk[ "]' "$tmp/body"; then
        pass "$page is closed (the app's own refusal)"
        case "$BASE" in https://*) echo "warn  Cloudflare Access did not answer first on $page" ;; esac
      else
        fail "$page is open without signing in"
      fi ;;
    *) fail "$page is ${code:-unreachable}" ;;
  esac
done

case "$BASE" in
  https://localhost* | https://127.*) skip "http redirect (local)" ;;
  https://*)
    out=$(curl -sS -m 30 -o /dev/null -w '%{http_code} %{redirect_url}' "http://${BASE#https://}/" 2>/dev/null || true)
    case "$out" in
      "301 https://"*) pass "http redirects to https" ;;
      *) fail "http answered: ${out:-nothing}, expected 301 to https" ;;
    esac
    ;;
  *) skip "http redirect (base url is http)" ;;
esac

cat <<'MANUAL'

Check by hand in a browser:
  1. The map shows price pins.
  2. A project page loads its small map.
  3. Sign in, request a call back, see the lead on /desk, then use "Delete my data".
MANUAL

if [ "$fails" -gt 0 ]; then echo "$fails check(s) failed"; exit 1; fi
echo "all automatic checks passed"
