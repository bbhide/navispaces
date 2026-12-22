#!/usr/bin/env bash
# The Cloudflare side of the setup, as `cf` CLI commands. Run by a person on a signed-in machine
# (`cf auth login`, or CLOUDFLARE_API_TOKEN). Only `purge` is also run by update.sh.
#
#   cloudflare.sh show|https|aop|ssl-strict|cache-rule|purge
#   DRY_RUN=1 cloudflare.sh <command>   prints the request and sends nothing. Needs CF_ZONE=<zone id>.
#
# NOT YET TRIED AGAINST AN ACCOUNT. `--zone`, `--body`, `--dry-run` and `cf cache purge` are from Cloudflare's
# cf documentation. Lines marked UNCONFIRMED use command names or arguments that could not be checked here:
# run each with DRY_RUN=1, or see `cf cli search "..."` and `--help`, before running it for real.
# The request bodies follow the public Cloudflare API.
set -euo pipefail

ZONE="${CF_ZONE:-navispaces.com}"
HOST="${CF_HOST:-navispaces.com}"

run() {
  local extra=()
  if [ "${DRY_RUN:-}" = 1 ]; then extra=(--dry-run); fi
  cf "$@" --zone "$ZONE" ${extra[@]+"${extra[@]}"}
}

# UNCONFIRMED: `cf zones settings edit <setting> --body` (and `get`).
setting() { run zones settings edit "$1" --body "{\"value\":\"$2\"}"; }

cache_rules() {
  # Only public catalogue pages are cached; they are the same for every visitor. A new page type that
  # differs by visitor must stay out of this list. Requests for React data (RSC header) share the page's
  # address, so they are never cached. The second rule wins over any other for the private paths.
  # Edge time is short so that a missed purge heals by itself.
  cat <<JSON
{"rules":[
 {"description":"Cache catalogue pages",
  "expression":"(http.host eq \"$HOST\" and not any(http.request.headers[\"rsc\"][*] eq \"1\") and (http.request.uri.path eq \"/\" or http.request.uri.path eq \"/compare\" or starts_with(http.request.uri.path, \"/navi-mumbai\") or starts_with(http.request.uri.path, \"/projects/\") or starts_with(http.request.uri.path, \"/walkthrough/\")))",
  "action":"set_cache_settings",
  "action_parameters":{"cache":true,"edge_ttl":{"mode":"override_origin","default":600},"browser_ttl":{"mode":"respect_origin"}}},
 {"description":"Never cache the API, sales desk or admin",
  "expression":"(starts_with(http.request.uri.path, \"/api\") or starts_with(http.request.uri.path, \"/desk\") or starts_with(http.request.uri.path, \"/admin\"))",
  "action":"set_cache_settings",
  "action_parameters":{"cache":false}}
]}
JSON
}

case "${1:-}" in
  show)
    for name in always_use_https ssl tls_client_auth; do
      run zones settings get "$name" # UNCONFIRMED
    done
    ;;
  https) setting always_use_https on ;;
  # Authenticated Origin Pulls with Cloudflare's shared certificate. Turn on before ssl-strict.
  aop) setting tls_client_auth on ;;
  # Only after the certificate is installed and https to the server works, or every page gives an error.
  ssl-strict) setting ssl strict ;;
  # Replaces every cache rule in the zone, including any made in the dashboard.
  cache-rule)
    run rulesets phases update http_request_cache_settings --body "$(cache_rules)" # UNCONFIRMED
    ;;
  purge) run cache purge --body '{"purge_everything":true}' ;;
  *)
    echo "usage: $0 show|https|aop|ssl-strict|cache-rule|purge" >&2
    exit 2
    ;;
esac
