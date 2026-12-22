#!/usr/bin/env bash
# Nightly backup: dump, encrypt to a public key, copy to S3-compatible storage, keep 35 days.
# Run as root by navispaces-backup.service. The server holds no private key, so it cannot read its own backups.
#
# Settings (/etc/navispaces-backup.env):
#   BACKUP_S3_BUCKET         bucket name
#   BACKUP_S3_ENDPOINT       for R2 and other S3-compatible stores; leave out for AWS S3
#   AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, AWS_DEFAULT_REGION (auto for R2)
#   BACKUP_AGE_RECIPIENT     an age public key (age1...), or
#   BACKUP_GPG_KEY_FILE      path to an exported gpg public key
# DATABASE_URL (from /etc/navispaces.env) picks Postgres; otherwise the PGlite folder DATA_DIR is copied.
# Pictures kept on this server (MEDIA_DIR, or media/ in DATA_DIR) are copied too when that folder exists.
set -euo pipefail
umask 077

ROOT="${NAVISPACES_ROOT:-}"
DATA_DIR="${DATA_DIR:-/var/lib/navispaces}"
STATUS="${BACKUP_STATUS_FILE:-/var/lib/navispaces-status/last-backup}"
PREFIX="${BACKUP_S3_PREFIX:-navispaces}"
KEEP_DAYS="${BACKUP_KEEP_DAYS:-35}"
SERVICE=navispaces
# Some S3-compatible stores reject the checksums newer AWS CLI versions add by default.
export AWS_REQUEST_CHECKSUM_CALCULATION="${AWS_REQUEST_CHECKSUM_CALCULATION:-when_required}"

die() { echo "Backup failed: $*" >&2; exit 1; }
[ -n "${BACKUP_S3_BUCKET:-}" ] || die "BACKUP_S3_BUCKET is not set."
if [ -n "${BACKUP_AGE_RECIPIENT:-}" ]; then
  EXT=age
  encrypt() { age -r "$BACKUP_AGE_RECIPIENT"; }
elif [ -n "${BACKUP_GPG_KEY_FILE:-}" ]; then
  [ -r "$BACKUP_GPG_KEY_FILE" ] || die "cannot read BACKUP_GPG_KEY_FILE."
  EXT=gpg
  encrypt() { gpg --batch --quiet --trust-model always --recipient-file "$BACKUP_GPG_KEY_FILE" --encrypt; }
else
  die "set BACKUP_AGE_RECIPIENT or BACKUP_GPG_KEY_FILE. Unencrypted backups are never made."
fi

s3() { aws ${BACKUP_S3_ENDPOINT:+--endpoint-url "$BACKUP_S3_ENDPOINT"} "$@"; }

# Do not stop the app in the middle of a deploy. deploy/lib.sh takes the same lock.
LOCK="$ROOT/srv/navispaces/releases/.lock"
if [ -e "$LOCK" ] && command -v flock >/dev/null; then
  exec 9<"$LOCK"
  flock -w 900 9 || die "a deploy is still running."
fi

work=$(mktemp -d)
restart=0
cleanup() {
  if [ "$restart" = 1 ]; then systemctl start "$SERVICE"; fi
  rm -rf "$work"
}
trap cleanup EXIT

stamp=$(date -u +%Y%m%dT%H%M%SZ)
if [ -n "${DATABASE_URL:-}" ]; then
  name="$stamp.pgdump.$EXT"
  # The address is split into libpq variables so the password does not show in the process list.
  pgenv=$(python3 -c '
import os, shlex
from urllib.parse import urlsplit, unquote, parse_qs
u = urlsplit(os.environ["DATABASE_URL"])
v = {"PGHOST": u.hostname, "PGPORT": u.port, "PGUSER": unquote(u.username or ""),
     "PGPASSWORD": unquote(u.password or ""), "PGDATABASE": unquote(u.path.lstrip("/"))}
mode = parse_qs(u.query).get("sslmode")
if mode: v["PGSSLMODE"] = mode[0]
for k, x in v.items():
    if x: print("export %s=%s" % (k, shlex.quote(str(x))))')
  eval "$pgenv"
  pg_dump --format=custom --no-owner | encrypt >"$work/$name"
else
  # PGlite is one process's private files. Copying them while the app writes can give a copy that does
  # not open, and only that process could take its own dump, which would mean an endpoint that hands out
  # every lead. So the app is stopped for the few seconds the copy takes.
  [ -d "$DATA_DIR" ] || die "no data folder at $DATA_DIR."
  name="$stamp.pglite.tar.gz.$EXT"
  if systemctl is-active --quiet "$SERVICE"; then
    restart=1
    systemctl stop "$SERVICE"
  fi
  tar -C "$(dirname "$DATA_DIR")" -czf - "$(basename "$DATA_DIR")" | encrypt >"$work/$name"
  if [ "$restart" = 1 ]; then
    systemctl start "$SERVICE"
    restart=0
  fi
fi

# Copies a file from the work folder off the server and checks that all of it arrived.
store() {
  size=$(wc -c <"$work/$1" | tr -d ' ')
  s3 s3 cp --only-show-errors "$work/$1" "s3://$BACKUP_S3_BUCKET/$PREFIX/$1"
  stored=$(s3 s3api head-object --bucket "$BACKUP_S3_BUCKET" --key "$PREFIX/$1" --query ContentLength --output text)
  [ "$stored" = "$size" ] || die "the stored copy is $stored bytes, expected $size."
  echo "Backup stored: $PREFIX/$1 ($size bytes)"
}
store "$name"

# The PGlite copy above already holds a media folder inside DATA_DIR. Anything else needs its own copy.
media="${MEDIA_DIR:-$DATA_DIR/media}"
if [ -d "$media" ] && { [ -n "${DATABASE_URL:-}" ] || [[ "$media/" != "$DATA_DIR"/* ]]; }; then
  tar -C "$(dirname "$media")" -czf - "$(basename "$media")" | encrypt >"$work/$stamp.media.tar.gz.$EXT"
  store "$stamp.media.tar.gz.$EXT"
fi

# Read by /api/health. Written only after the off-server copy is confirmed.
mkdir -p "$(dirname "$STATUS")"
chmod 755 "$(dirname "$STATUS")"
date -u +%Y-%m-%dT%H:%M:%SZ >"$STATUS"
chmod 644 "$STATUS"

# Old copies hold phone numbers we no longer need. A failure here is reported but the backup stands.
cutoff=$(python3 -c 'import datetime,sys; print((datetime.datetime.now(datetime.timezone.utc)-datetime.timedelta(days=int(sys.argv[1]))).strftime("%Y%m%dT%H%M%SZ"))' "$KEEP_DAYS")
s3 s3 ls "s3://$BACKUP_S3_BUCKET/$PREFIX/" | awk '{print $4}' | while read -r old; do
  when=${old%%.*}
  if [[ "$when" =~ ^[0-9]{8}T[0-9]{6}Z$ && "$when" < "$cutoff" ]]; then
    s3 s3 rm --only-show-errors "s3://$BACKUP_S3_BUCKET/$PREFIX/$old"
  fi
done
