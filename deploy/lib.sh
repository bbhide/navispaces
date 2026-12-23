# shellcheck shell=bash
# shellcheck disable=SC2034  # the paths are used by the scripts that source this
# Shared by update.sh and rollback.sh. Sourced, not run.
# NAVISPACES_ROOT is empty on a server. It lets the scripts be tried against a throwaway folder.

ROOT="${NAVISPACES_ROOT:-}"
APP="$ROOT/srv/navispaces"
RELEASES="$APP/releases"
CURRENT="$APP/current"
APP_ENV="$ROOT/etc/navispaces.env"               # the app's settings and secrets
DEPLOY_ENV="$ROOT/etc/navispaces-deploy.env"     # settings for these scripts only
BACKUP_ENV="$ROOT/etc/navispaces-backup.env"
SYSTEMD="$ROOT/etc/systemd/system"
UNIT="$SYSTEMD/navispaces.service"
SITE="$ROOT/etc/nginx/sites-available/navispaces"
DEFAULT_SITE="$ROOT/etc/nginx/sites-enabled/default"
SSL="$ROOT/etc/ssl/navispaces"
LOCAL=http://127.0.0.1:3000
HEALTH_TRIES="${HEALTH_TRIES:-30}"

warn() { echo "Warning: $*" >&2; }
die() { echo "Stopped: $*" >&2; exit 1; }

# One value from a KEY=value file that only root can read. The file is not sourced: it uses systemd's
# syntax, where characters such as & in a database address mean nothing special.
envget() {
  sudo test -f "$1" || return 0
  sudo sed -n "s/^$2=//p" "$1" | tail -n 1 | sed -e 's/^"\(.*\)"$/\1/' -e "s/^'\(.*\)'\$/\1/"
}

# Only one deploy, rollback or backup at a time. backup.sh takes the same lock.
lock() {
  mkdir -p "$RELEASES"
  exec 9>>"$RELEASES/.lock"
  if command -v flock >/dev/null; then
    flock -w 900 9 || die "another deploy or backup is running."
  fi
}

live_release() { if [ -L "$CURRENT" ]; then readlink "$CURRENT"; fi; }

point_at() { ln -sfn "$1" "$CURRENT"; }

# healthy <commit>: the app answers, its database answers, and it is the release we meant to start.
healthy() {
  for _ in $(seq "$HEALTH_TRIES"); do
    if curl -fsS -m 10 "$LOCAL/api/health" 2>/dev/null | grep -qF "\"commit\":\"$1\""; then
      return 0
    fi
    sleep 1
  done
  return 1
}

# A release made from the code that ran inside /srv/navispaces before there were releases (update.sh, adopt_old_build).
# That code has no /api/health and does not know what the migrations changed.
is_old_code() { [ -f "$1/.before-releases" ]; }

# answers <release>: it is up, as far as that release can say.
answers() {
  if ! is_old_code "$1"; then healthy "$(cat "$1/RELEASE" 2>/dev/null)"; return; fi
  for _ in $(seq "$HEALTH_TRIES"); do
    if curl -fsS -m 10 -o /dev/null "$LOCAL/" 2>/dev/null; then return 0; fi
    sleep 1
  done
  return 1
}

# Restarts the app on whatever `current` points to. The migrations took away the column in which the old code keeps
# sign-in codes, so without this nobody could sign in or ask for a call back on it. Nothing is deleted, and the new
# code does not use that table, so going forward again needs nothing.
restart_app() {
  local data
  if is_old_code "$CURRENT"; then
    data=$(envget "$APP_ENV" DATA_DIR)
    data="${data:-/var/lib/navispaces}/pg"
    # Only one process can open the built-in database.
    sudo systemctl stop navispaces || true
    if sudo test -d "$data"; then
      (cd / && sudo -u navispaces node --input-type=module -e '
        const { PGlite } = await import(process.argv[1]);
        const pg = new PGlite(process.argv[2]);
        await pg.exec(`do $$ begin
          if exists (select 1 from information_schema.columns where table_name = $t$otps$t$ and column_name = $t$code_hash$t$) then
            alter table otps add column if not exists code text;
            alter table otps alter column code_hash drop not null;
          end if;
        end $$`);
        await pg.close();' "$(readlink -f "$CURRENT")/node_modules/@electric-sql/pglite/dist/index.js" "$data") ||
        warn "the database could not be prepared for the old code. Sign-in may fail on it."
    fi
  fi
  sudo systemctl restart navispaces || true
}

# serving_again <release>: after putting it back, waits for it, so that the script does not end while the site is down.
serving_again() {
  local sha
  sha=$(cat "$1/RELEASE" 2>/dev/null || true)
  if [ -n "$sha" ] && answers "$1"; then
    echo "$sha is serving again." >&2
  else
    warn "${sha:-the previous release} was put back but does not answer. The site may be down."
  fi
}

# Pages cached at Cloudflare name the previous build's files, so they are cleared after every switch.
purge_cache() {
  local token zone
  token=$(envget "$DEPLOY_ENV" CLOUDFLARE_API_TOKEN)
  if [ -z "$token" ] || ! command -v cf >/dev/null; then
    warn "the Cloudflare cache was not cleared. Run deploy/cloudflare.sh purge from a signed-in machine."
    return 0
  fi
  zone=$(envget "$DEPLOY_ENV" CF_ZONE)
  CLOUDFLARE_API_TOKEN="$token" CF_ZONE="${zone:-navispaces.com}" "$APP/deploy/cloudflare.sh" purge ||
    warn "clearing the Cloudflare cache failed. Run deploy/cloudflare.sh purge."
}
