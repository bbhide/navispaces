#!/usr/bin/env bash
# The "Check a release" list from DEPLOYMENT.md, as far as curl can check it.
#   scripts/check-release.sh https://navispaces.com [expected-commit]
# The commit and the backup age are shown only to a caller with the server's JOB_KEY, so set JOB_KEY to check them.
# For staging behind Cloudflare Access, set CF_ACCESS_CLIENT_ID and CF_ACCESS_CLIENT_SECRET (a service token).
set -uo pipefail

BASE="${1:-}"
EXPECT="${2:-}"
if [ -z "$BASE" ]; then
  echo "usage: $0 <base url> [expected commit]" >&2
  exit 2
fi
BASE="${BASE%/}"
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

# get <path> [header file]: body to $tmp/body, headers to $tmp/head, prints the status.
get() {
  : >"$tmp/body"
  : >"$tmp/head"
  curl -sS -m 30 -H "@$tmp/access" -H "@${2:-/dev/null}" -D "$tmp/head" -o "$tmp/body" -w '%{http_code}' "$BASE$1" 2>/dev/null || true
}
status() {
  local code
  code=$(get "$1")
  if [ "$code" = "$2" ]; then pass "$1 is $2"; else fail "$1 is $code, expected $2"; fi
}
header() { grep -i "^$1:" "$tmp/head" | tail -n 1 | tr -d '\r'; }
has() { if [ -n "$(header "$1")" ]; then pass "header $1"; else fail "header $1 is missing"; fi; }
lacks() { if [ -z "$(header "$1")" ]; then pass "no $1 header"; else fail "header $(header "$1") should not be sent"; fi; }

status / 200
case "$BASE" in
  https://*) has strict-transport-security; has x-content-type-options; has referrer-policy; has x-frame-options ;;
  *) skip "security headers (added by nginx on https)" ;;
esac
lacks x-powered-by
lacks set-cookie

status /sitemap.xml 200
project=$(grep -o '/projects/[a-z0-9-]*' "$tmp/body" | head -n 1)
node=$(grep -o '/navi-mumbai/[a-z0-9-]*' "$tmp/body" | head -n 1)
if [ -n "$project" ]; then status "$project" 200; else fail "no project page in the sitemap"; fi
if [ -n "$node" ]; then status "$node" 200; else fail "no node page in the sitemap"; fi
status /projects/no-such-project 404
status /compare 200

status /robots.txt 200
if grep -qi '^user-agent:' "$tmp/body"; then pass "robots.txt has rules"; else fail "robots.txt has no rules"; fi

code=$(get /api/health "$tmp/job")
if [ "$code" = 200 ] && grep -q '"ok":true' "$tmp/body"; then pass "health: $(cat "$tmp/body")"; else fail "health is $code"; fi
if [ -n "$EXPECT" ]; then
  if ! grep -q '"commit"' "$tmp/body"; then
    fail "the release was not checked: set JOB_KEY to the server's own"
  elif grep -qF "\"commit\":\"${EXPECT:0:12}" "$tmp/body"; then pass "release is $EXPECT"; else fail "release is not $EXPECT"; fi
fi
if grep -q '"stale":true' "$tmp/body"; then echo "warn  the last backup is missing or older than 26 hours"; fi

# Lead data must not be readable without signing in. Cloudflare Access answers 302 or 403.
code=$(get /api/desk)
case "$code" in
  401 | 403 | 302) pass "/api/desk is closed ($code)" ;;
  503) pass "/api/desk is closed (503: staff sign-in is not set up, so nobody can use the desk)" ;;
  *) fail "/api/desk is $code without signing in" ;;
esac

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
