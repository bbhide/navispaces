#!/usr/bin/env bash
# The nightly run of scripts/retention.mjs on the server, by navispaces-retention.service, as root.
# With Postgres the app stays up. PGlite is one process's private files, so the app is stopped meanwhile.
set -euo pipefail

ROOT="${NAVISPACES_ROOT:-}"
APP="$ROOT/srv/navispaces"
SERVICE=navispaces

# Not in the middle of a deploy or a backup. deploy/lib.sh takes the same lock.
if [ -e "$APP/releases/.lock" ] && command -v flock >/dev/null; then
  exec 9<"$APP/releases/.lock"
  flock -w 900 9 || { echo "Retention failed: a deploy or backup is still running." >&2; exit 1; }
fi

restart=0
cleanup() { if [ "$restart" = 1 ]; then systemctl start "$SERVICE"; fi; }
trap cleanup EXIT

if [ -z "${DATABASE_URL:-}" ] && systemctl is-active --quiet "$SERVICE"; then
  restart=1
  systemctl stop "$SERVICE"
fi

cd "$APP/current"
# As the app's user, so that no file in the database folder changes owner.
runuser -u navispaces -- node --experimental-strip-types --disable-warning=ExperimentalWarning scripts/retention.mjs
