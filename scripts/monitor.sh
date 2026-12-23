#!/usr/bin/env bash
# Checks the server every five minutes (navispaces-monitor.timer): the app's health, disk space, the age of the
# last backup and, with Postgres, sign-in codes against the daily ceiling.
# A fault is always logged. With ALERT_WEBHOOK set it is also posted there as {"text": "..."}, at most once an hour
# for each fault. The messages carry no personal data.
set -uo pipefail

# Only the status code is read, so this needs no JOB_KEY.
HEALTH_URL="${HEALTH_URL:-http://127.0.0.1:3000/api/health}"
BACKUP_STATUS_FILE="${BACKUP_STATUS_FILE:-/var/lib/navispaces-status/last-backup}"
STATE_DIR="${STATE_DIRECTORY:-/var/lib/navispaces-monitor}"
STATE="$STATE_DIR/alerted"
DISK_LIMIT=80
BACKUP_LIMIT_HOURS=26
REPEAT_SECONDS=3600
faults=0

# fault <id> <message>: the id decides what counts as the same fault.
fault() {
  local id=$1 message=$2 now last
  faults=$((faults + 1))
  echo "FAULT $id: $message" >&2
  [ -n "${ALERT_WEBHOOK:-}" ] || return 0
  now=$(date +%s)
  last=$(awk -v id="$id" '$1 == id { print $2 }' "$STATE" 2>/dev/null)
  if [ -n "$last" ] && [ $((now - last)) -lt "$REPEAT_SECONDS" ]; then return 0; fi
  # The address is a secret, so it goes in on standard input and does not show in the process list.
  if ! printf 'url = "%s"\n' "$ALERT_WEBHOOK" |
    curl -fsS -m 20 -o /dev/null -K - -H 'content-type: application/json' --data "{\"text\":\"NaviSpaces: $message\"}"; then
    echo "The alert could not be posted. It is tried again on the next run." >&2
    return 0
  fi
  { awk -v id="$id" '$1 != id' "$STATE" 2>/dev/null; echo "$id $now"; } >"$STATE.new" && mv "$STATE.new" "$STATE"
}

check_health() {
  curl -fsS -m 15 -o /dev/null "$HEALTH_URL" || fault health "the health check is failing."
}

check_disk() {
  local used
  used=$(df -P "${DATA_DIR:-/}" 2>/dev/null | awk 'NR == 2 { sub("%", "", $5); print $5 }')
  [ -n "$used" ] || used=$(df -P / | awk 'NR == 2 { sub("%", "", $5); print $5 }')
  if [ "$used" -gt "$DISK_LIMIT" ]; then fault disk "the disk is ${used}% full."; fi
}

check_backup() {
  local stamp hours
  stamp=$(cat "$BACKUP_STATUS_FILE" 2>/dev/null)
  hours=$(node -e 'const t = Date.parse(process.argv[1]); console.log(Number.isNaN(t) ? "" : Math.floor((Date.now() - t) / 36e5))' "$stamp")
  if [ -z "$hours" ]; then
    fault backup "no backup has been recorded."
  elif [ "$hours" -ge "$BACKUP_LIMIT_HOURS" ]; then
    fault backup "the last backup is $hours hours old."
  fi
}

# Warns at four fifths of the ceiling, while there is still time to act. The count and the ceiling are lib/limits.ts's.
check_sms() {
  local cap=${SMS_DAILY_CAP:-500} pgenv sent
  [ -n "${DATABASE_URL:-}" ] || return 0
  if ! command -v psql >/dev/null; then echo "psql is not installed, so sign-in codes are not counted." >&2; return 0; fi
  [[ "$cap" =~ ^[0-9]+$ ]] || cap=500
  [ "$cap" -gt 0 ] || return 0
  # Split into libpq variables so the password does not show in the process list.
  pgenv=$(python3 -c '
import os, shlex
from urllib.parse import urlsplit, unquote, parse_qs
u = urlsplit(os.environ["DATABASE_URL"])
v = {"PGHOST": u.hostname, "PGPORT": u.port, "PGUSER": unquote(u.username or ""),
     "PGPASSWORD": unquote(u.password or ""), "PGDATABASE": unquote(u.path.lstrip("/"))}
mode = parse_qs(u.query).get("sslmode")
if mode: v["PGSSLMODE"] = mode[0]
for k, x in v.items():
    if x: print("export %s=%s" % (k, shlex.quote(str(x))))') || { fault sms "sign-in codes could not be counted."; return 0; }
  sent=$(eval "$pgenv" && PGCONNECT_TIMEOUT=10 psql -XtAc "select count(*) from otp_sends where refused_at is null and created_at > now() - interval '24 hours'")
  if ! [[ "$sent" =~ ^[0-9]+$ ]]; then fault sms "sign-in codes could not be counted."; return 0; fi
  if [ $((sent * 5)) -ge $((cap * 4)) ]; then fault sms "$sent sign-in codes in 24 hours, against a ceiling of $cap."; fi
}

mkdir -p "$STATE_DIR"
check_health
check_disk
check_backup
check_sms
if [ "$faults" = 0 ]; then echo "all checks passed"; fi
# A fault has been reported above; the unit itself ran.
exit 0
