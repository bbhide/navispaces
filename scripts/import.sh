#!/usr/bin/env bash
# The nightly import on the server, by navispaces-import.service, as root: fetch the extract if there is a command for
# it, then run scripts/import-rera.mjs on RERA_EXTRACT_DIR. A failed fetch stops here, so an old or half-copied folder
# is not imported. With Postgres the app stays up. PGlite is one process's private files, so the app is stopped meanwhile.
set -euo pipefail

ROOT="${NAVISPACES_ROOT:-}"
APP="$ROOT/srv/navispaces"
SERVICE=navispaces

if [ -z "${RERA_EXTRACT_DIR:-}" ]; then echo "RERA_EXTRACT_DIR is not set, so there is nothing to import."; exit 0; fi

# As the app's user, like the import: neither needs root.
if [ -n "${RERA_EXTRACT_FETCH:-}" ]; then
  runuser -u navispaces -- bash -c "$RERA_EXTRACT_FETCH" || { echo "Import failed: the extract could not be fetched." >&2; exit 1; }
fi

# Not in the middle of a deploy or a backup. deploy/lib.sh takes the same lock.
if [ -e "$APP/releases/.lock" ] && command -v flock >/dev/null; then
  exec 9<"$APP/releases/.lock"
  flock -w 900 9 || { echo "Import failed: a deploy or backup is still running." >&2; exit 1; }
fi

restart=0
cleanup() { if [ "$restart" = 1 ]; then systemctl start "$SERVICE"; fi; }
trap cleanup EXIT

if [ -z "${DATABASE_URL:-}" ] && systemctl is-active --quiet "$SERVICE"; then
  restart=1
  systemctl stop "$SERVICE"
fi

cd "$APP/current"
runuser -u navispaces -- npm run --silent import:rera
