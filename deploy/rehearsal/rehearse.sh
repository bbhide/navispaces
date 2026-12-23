#!/usr/bin/env bash
# Runs the server's scripts for real, in a container that looks like the server. Needs Docker, and a Postgres 16 container for the
# "live" step (PG_CONTAINER, reachable from other containers as PG_ADDRESS).
#   deploy/rehearsal/rehearse.sh                 every step, then removes the containers
#   deploy/rehearsal/rehearse.sh STEP...         only these: up setup demo jobs second failures live down
#   KEEP=1 deploy/rehearsal/rehearse.sh          leaves the containers, to look around: docker exec -it nsx-deploy-server bash
# The set-up steps are the commands in DEPLOYMENT.md, read from it and run in order, so a mistake there fails here.
# The code is the last commit of this repository plus the working copy of deploy/ and scripts/*.sh, in a throwaway
# bare repository. Nothing is pushed, and the site's own addresses and GitHub's lead back to the container.
# shellcheck disable=SC2016  # the commands in single quotes run in the container
set -uo pipefail

HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../.." && pwd)
WORK="${WORK:-${TMPDIR:-/tmp}/nsx-deploy}"
SERVER="${SERVER:-nsx-deploy-server}"
STORE=nsx-deploy-minio
NET=nsx-deploy-net
IMAGE=nsx-deploy-image
PG_CONTAINER="${PG_CONTAINER:-navispaces-test-pg}"
PG_ADDRESS="${PG_ADDRESS:-host.docker.internal:5433}"
PG_PASSWORD="${PG_PASSWORD:-test}"
DB=deploy_rehearsal
MEMORY="${MEMORY:-2g}" # the server's
UPDATE=/srv/navispaces/deploy/update.sh
ENV=/etc/navispaces.env
DEPLOY_ENV=/etc/navispaces-deploy.env
mkdir -p "$WORK/logs"
RESULTS="$WORK/results"
LOG=/dev/null

say() { printf '\n== %s\n' "$*"; }
result() { printf '%s\t%s\n' "$1" "$2" | tee -a "$RESULTS"; }
root() { docker exec "$SERVER" bash -c "$1"; }
ubuntu() { docker exec -u ubuntu -w /home/ubuntu "$SERVER" bash -c "$1"; }
# check <what> <command...>: runs it, keeps its output, and records whether it worked.
check() {
  local what=$1
  shift
  LOG="$WORK/logs/$(printf '%s' "$what" | tr -cs 'A-Za-z0-9' '-').log"
  if "$@" >"$LOG" 2>&1; then result pass "$what"; else result FAIL "$what (see $LOG)"; tail -n 15 "$LOG"; return 1; fi
}
# refused <what> <text it must say> <command...>: the command must fail, for that reason.
refused() {
  local what=$1 text=$2
  shift 2
  LOG="$WORK/logs/$(printf '%s' "$what" | tr -cs 'A-Za-z0-9' '-').log"
  if "$@" >"$LOG" 2>&1; then result FAIL "$what: it was not refused"; return 1; fi
  if grep -qF -- "$text" "$LOG"; then result pass "$what"; else result FAIL "$what: refused without saying \"$text\" (see $LOG)"; tail -n 15 "$LOG"; return 1; fi
}
said() { if grep -qF -- "$2" "$LOG"; then result pass "$1"; else result FAIL "$1: \"$2\" was not said (see $LOG)"; fi; }

set_env() { root "touch $1; sed -i '/^$2=/d' $1; echo '$2=$3' >>$1"; }
unset_env() { root "sed -i '/^$2=/d' $1"; }
head_commit() { git -C "$WORK/code" rev-parse --short=12 HEAD; }
health() { root "curl -s -m 10 http://127.0.0.1:3000/api/health"; }
serving() { health | grep -qF "\"commit\":\"$1\""; }
# As nginx answers it, which is what a visitor gets.
through_nginx() { root "curl -fsS -m 10 -o /dev/null http://navispaces.com/"; }

commit() { git -C "$WORK/code" -c user.name=rehearsal -c user.email=rehearsal@example.invalid "$@"; }
# change <message>: commits what was changed in the scratch clone, with the working copy of the scripts, and gives it to
# the server's origin.
change() {
  rm -rf "$WORK/code/deploy"
  cp -R "$REPO/deploy" "$WORK/code/deploy"
  cp "$REPO"/scripts/*.sh "$WORK/code/scripts/"
  git -C "$WORK/code" add -A && commit commit -q --allow-empty -m "$1" && git -C "$WORK/code" push -q origin main
}
undo() { commit revert --no-edit HEAD >/dev/null && git -C "$WORK/code" push -q origin main; }

# doc_steps <heading> <folder> [file]: the bash blocks under a heading of DEPLOYMENT.md, as 1.sh, 2.sh and so on.
doc_steps() {
  rm -rf "$2"
  mkdir -p "$2"
  awk -v heading="$1" -v dir="$2" '
    /^#+ / && !block { on = ($0 == heading); next }
    !on { next }
    /^ *```bash/ { n++; block = 1; match($0, /^ */); indent = RLENGTH; next }
    /^ *```/ { block = !block; next }
    block && n { print substr($0, indent + 1) > (dir "/" n ".sh") }' "${3:-$REPO/DEPLOYMENT.md}"
}
doc_step() { docker exec -i -u ubuntu -w /home/ubuntu "$SERVER" bash -c 'cat >/tmp/step.sh; bash -e /tmp/step.sh </dev/null' <"$1"; }
prepare() { docker exec -i "$SERVER" bash -c "mkdir -p '/opt/rehearsal$(dirname "$1")'; cat >'/opt/rehearsal$1'"; }

step_up() {
  say "The stand-in server"
  step_down
  : >"$RESULTS"
  rm -rf "$WORK/origin.git" "$WORK/code"
  git clone -q --bare --single-branch -b "$(git -C "$REPO" branch --show-current)" "$REPO" "$WORK/origin.git"
  # The server follows main.
  git -C "$WORK/origin.git" branch -m main
  git clone -q "$WORK/origin.git" "$WORK/code"
  change "Rehearsal: the working copy of deploy/ and scripts/*.sh"
  docker build -q -t "$IMAGE" "$HERE" >/dev/null || exit 1
  docker network create "$NET" >/dev/null
  docker run -d --name "$STORE" --network "$NET" -e MINIO_ROOT_USER=rehearsal -e MINIO_ROOT_PASSWORD=rehearsal-only minio/minio server /data >/dev/null || exit 1
  docker run -d --name "$SERVER" --hostname navispaces --network "$NET" --privileged --cgroupns=host -v /sys/fs/cgroup:/sys/fs/cgroup:rw \
    --tmpfs /run --tmpfs /run/lock --memory "$MEMORY" --memory-swap 4g --cpus 2 -v "$WORK/origin.git:/origin.git:ro" \
    --add-host navispaces.com:127.0.0.1 --add-host www.navispaces.com:127.0.0.1 --add-host navispaces.reraready.site:127.0.0.1 \
    --add-host github.com:127.0.0.1 --add-host api.github.com:127.0.0.1 "$IMAGE" >/dev/null || exit 1
  for _ in $(seq 30); do
    case "$(docker exec "$SERVER" systemctl is-system-running 2>/dev/null)" in running | degraded) break ;; esac
    sleep 1
  done
  # Releases are nearly a gigabyte each, and a full disk would stop every other container too.
  if [ "$(root "df --output=avail -m / | tail -n 1")" -lt 6000 ]; then echo "Docker needs 6 GB of free disk for this." >&2; step_down; exit 1; fi
  check "systemd runs as PID 1" root '[ "$(cat /proc/1/comm)" = systemd ] && systemctl is-system-running; systemctl --failed; [ "$(cat /proc/1/comm)" = systemd ]'
}

step_setup() {
  say "DEPLOYMENT.md, \"Set up a new server\" and \"Backups\", as written"
  local n
  prepare /etc/navispaces.env <<SETTINGS
ALLOW_EMBEDDED_DB=1
ALLOW_SAMPLE=1
ALLOW_SCREEN_OTP=1
SCREEN_OTP_NUMBERS=9000000001,9000000002
OTP_KEY=$(openssl rand -hex 32)
JOB_KEY=$(openssl rand -hex 16)
RERA_EXTRACT_DIR=/srv/rera-extract
SETTINGS
  docker cp -q "$REPO/integrations/rera-inspector/fixture" "$SERVER:/srv/rera-extract"
  doc_steps "## Set up a new server" "$WORK/doc-setup"
  doc_steps "### Turn it on" "$WORK/doc-backup"
  # The extract the import job reads. Invented rows.
  root "chmod -R a+rX /srv/rera-extract"
  for n in 1 2 3 4; do check "set-up, block $n" doc_step "$WORK/doc-setup/$n.sh" || return 1; done
  check "node is 22 or newer" ubuntu '[ "$(node -p "process.versions.node.split(\".\")[0]")" -ge 22 ]'
  # The age key belongs on a laptop. Here it waits in root's home, which the scripts never read.
  prepare /etc/navispaces-backup.env <<SETTINGS
BACKUP_S3_BUCKET=rehearsal
BACKUP_S3_ENDPOINT=http://$STORE:9000
AWS_ACCESS_KEY_ID=rehearsal
AWS_SECRET_ACCESS_KEY=rehearsal-only
AWS_DEFAULT_REGION=us-east-1
BACKUP_AGE_RECIPIENT=
SETTINGS
  check "backups, block 1 (tools and settings)" doc_step "$WORK/doc-backup/1.sh" || return 1
  root 'age-keygen -o /root/backup.key 2>/dev/null; sed -i "s/^BACKUP_AGE_RECIPIENT=.*/BACKUP_AGE_RECIPIENT=$(age-keygen -y /root/backup.key)/" /etc/navispaces-backup.env
    set -a; . /etc/navispaces-backup.env; aws --endpoint-url "$BACKUP_S3_ENDPOINT" s3 mb s3://rehearsal' >/dev/null
  check "set-up, block 5: the first release" doc_step "$WORK/doc-setup/5.sh"
}

step_demo() {
  say "The demo release"
  local sha
  sha=$(head_commit)
  check "release folder, link and mark" root "[ \"\$(readlink /srv/navispaces/current)\" = /srv/navispaces/releases/$sha ] && [ -f /srv/navispaces/current/.built ] && [ \"\$(cat /srv/navispaces/current/RELEASE)\" = $sha ]"
  check "the service is active and starts on boot" root 'systemctl is-active navispaces && systemctl is-enabled navispaces && [ "$(stat -c %U "/proc/$(systemctl show -p MainPID --value navispaces)")" = navispaces ]'
  check "health names the commit and the sample" root "curl -fsS http://127.0.0.1:3000/api/health | tee /dev/stderr | grep '\"commit\":\"$sha\"' | grep '\"database\":\"pglite\"' | grep '\"sampleData\":true'"
  check "nginx -t, and it is ours that answers" root 'nginx -t && curl -fsS -D - -o /dev/null http://navispaces.com/ | tee /dev/stderr | grep -qi "^x-frame-options: SAMEORIGIN"'
  check "www and the old address forward" root 'for h in www.navispaces.com navispaces.reraready.site; do curl -s -o /dev/null -w "%{http_code} %{redirect_url}\n" "http://$h/compare?a=1" | tee /dev/stderr | grep -qx "301 https://navispaces.com/compare?a=1" || exit 1; done'
  check "static files are cached for a year" root 'f=$(curl -fsS http://navispaces.com/ | grep -o "/_next/static/[^\"]*\.js" | head -n 1); [ -n "$f" ] && curl -fsS -D - -o /dev/null "http://navispaces.com$f" | tee /dev/stderr | grep -i "^cache-control:.*max-age=31536000, immutable"'
  check "check-release.sh --expect blocked" ubuntu "/srv/navispaces/scripts/check-release.sh http://navispaces.com --expect blocked"
  # An address of Cloudflare's, put on this machine, stands in for Cloudflare.
  root 'ip addr add 173.245.48.5/32 dev lo 2>/dev/null; systemctl reload nginx'
  check "a visitor's address is taken from Cloudflare only" root '
    curl -s -o /dev/null --interface 173.245.48.5 -H "CF-Connecting-IP: 203.0.113.7" "http://navispaces.com/compare?from=cloudflare"
    curl -s -o /dev/null -H "CF-Connecting-IP: 203.0.113.8" "http://navispaces.com/compare?from=elsewhere"
    grep from= /var/log/nginx/access.log | tee /dev/stderr | { a=$(cat); echo "$a" | grep -q "^203.0.113.7 .*from=cloudflare" && echo "$a" | grep -q "^127.0.0.1 .*from=elsewhere"; }'
  check "sign-in limits are per visitor" root '
    ask() { curl -s -o /dev/null -w "%{http_code}\n" --interface 173.245.48.5 -H "CF-Connecting-IP: $1" -H "content-type: application/json" -d "{}" http://navispaces.com/api/otp/request; }
    first=$(for _ in $(seq 14); do ask 203.0.113.21; done | sort | uniq -c); echo "$first"; other=$(ask 203.0.113.22); echo "another visitor: $other"
    echo "$first" | grep -q " 429" && [ "$other" != 429 ]'
  docker restart "$SERVER" >/dev/null
  check "the site comes back by itself after a restart of the machine" serving_soon
}

job() { root "since=\$(date '+%F %T'); systemctl start navispaces-$1.service; code=\$?; journalctl -u navispaces-$1 --since \"\$since\" --no-pager -o cat; exit \$code"; }
step_jobs() {
  say "Timers and what they start"
  local name
  for name in backup retention import escalate alerts crm monitor; do
    check "the $name timer is on" root "systemctl is-enabled navispaces-$name.timer && systemctl is-active navispaces-$name.timer"
    check "the $name job runs" job "$name"
    check "the site is up after $name" serving_soon
  done
  check "the backup is recorded in health" root 'curl -fsS http://127.0.0.1:3000/api/health | tee /dev/stderr | grep "\"stale\":false"'
  # On the server the app is stopped for this, because only one process can open the built-in database.
  doc_steps "## Staff" "$WORK/doc-staff"
  check "staff.mjs on the built-in database, as documented" named_step "$WORK/doc-staff/1.sh"
  check "the site is up after staff.mjs" serving_soon
  root 'set -a; . /etc/navispaces-backup.env; f=$(aws --endpoint-url "$BACKUP_S3_ENDPOINT" s3 ls s3://rehearsal/navispaces/ | awk "/pglite/ { print \$4 }" | tail -n 1)
    aws --endpoint-url "$BACKUP_S3_ENDPOINT" s3 cp --only-show-errors "s3://rehearsal/navispaces/$f" /tmp/copy.age; age -d -i /root/backup.key -o /home/ubuntu/backup.tar.gz /tmp/copy.age; rm /tmp/copy.age'
  doc_steps "### Restore" "$WORK/doc-restore"
  check "a restore of the built-in database, as documented" doc_step "$WORK/doc-restore/2.sh"
  check "the site is up after the restore" serving_soon
  check "the restored database has the sample" root 'rm -rf /var/lib/navispaces.old /home/ubuntu/backup.tar.gz; curl -fsS http://127.0.0.1:3000/api/health | tee /dev/stderr | grep "\"sampleData\":true"'
}
serving_soon() { for _ in $(seq 30); do if through_nginx; then return 0; fi; sleep 1; done; return 1; }

# polled <command...>: asks nginx for /api/health (or $POLL) five times a second meanwhile and says when it did not answer.
polled() {
  local code
  docker exec -d "$SERVER" bash -c 'rm -f /tmp/poll; while [ ! -e /tmp/poll-stop ]; do echo "$(date +%s.%N) $(curl -s -m 5 -o /dev/null -w "%{http_code}" http://navispaces.com'"${POLL:-/api/health}"')" >>/tmp/poll; sleep 0.2; done; rm /tmp/poll-stop'
  "$@"
  code=$?
  sleep 3
  root 'touch /tmp/poll-stop'
  sleep 3
  root 'cat /tmp/poll' >"$WORK/logs/poll"
  echo "asked $(wc -l <"$WORK/logs/poll") times; not answered: $(grep -vc ' 200$' "$WORK/logs/poll")"
  grep -v ' 200$' "$WORK/logs/poll"
  return $code
}
# gap <most seconds> <when>: the longest time without an answer in the last polled run.
gap() {
  local n
  # From the first question without an answer to the next one with, or to the end.
  n=$(awk '$2 != 200 { if (!from) from = $1; if ($1 - from > max) max = $1 - from; next } from { if ($1 - from > max) max = $1 - from; from = 0 } END { printf "%.1f", max }' "$WORK/logs/poll")
  if awk -v n="$n" -v most="$1" 'BEGIN { exit !(n <= most) }'; then result pass "no answer for $n seconds $2"; else result FAIL "no answer for $n seconds $2"; fi
}
step_second() {
  say "A second release"
  local first second
  first=$(health | sed 's/.*"commit":"\([^"]*\)".*/\1/')
  change "Rehearsal: a small change"
  second=$(head_commit)
  check "the second release" polled ubuntu "$UPDATE" || return 1
  check "the new one is live and the first is kept" root "curl -s http://127.0.0.1:3000/api/health | grep $second && [ -f /srv/navispaces/releases/$first/.built ] && [ \"\$(cat /srv/navispaces/releases/.previous)\" = /srv/navispaces/releases/$first ]"
  gap 10 "at the switch"
}

still() { check "$1: the release before still serves" root "curl -fsS http://127.0.0.1:3000/api/health | tee /dev/stderr | grep '\"commit\":\"$2\"' && [ \"\$(cat /srv/navispaces/current/RELEASE)\" = $2 ] && curl -fsS -o /dev/null http://navispaces.com/"; }
step_failures() {
  say "Releases that must be refused"
  local good older
  good=$(health | sed 's/.*"commit":"\([^"]*\)".*/\1/')

  mkdir -p "$WORK/code/app/rehearsal"
  echo 'export default function Page() { return <p>unclosed; }' >"$WORK/code/app/rehearsal/page.tsx"
  change "Rehearsal: does not build"
  refused "a commit that does not build" "The build of $(head_commit) failed" ubuntu "$UPDATE"
  still "a commit that does not build" "$good"
  check "nothing is left of the failed build" root "[ ! -e /srv/navispaces/releases/$(head_commit) ]"
  undo

  echo 'select 1 / 0;' >"$WORK/code/db/migrations/9999_rehearsal.sql"
  change "Rehearsal: a migration that fails"
  refused "a migration that fails" "the release was not deployed" polled ubuntu "$UPDATE"
  gap 60 "while a failed release was tried and the one before put back"
  still "a migration that fails" "$good"
  check "nothing is left of the release that failed" root "[ ! -e /srv/navispaces/releases/$(head_commit) ]"
  undo

  # Builds, then stops as it starts.
  sed -i.bak 's/^  stopUnlessDatabaseSet();/  stopUnlessDatabaseSet(); if (process.env.NEXT_PHASE !== "phase-production-build") throw new Error("rehearsal: does not start");/' "$WORK/code/instrumentation.ts"
  rm "$WORK/code/instrumentation.ts.bak"
  change "Rehearsal: does not start"
  refused "a commit that builds and does not start" "the release was not deployed" ubuntu "$UPDATE"
  still "a commit that builds and does not start" "$good"
  undo

  root 'systemctl stop navispaces; mv /var/lib/navispaces /var/lib/navispaces.aside'
  unset_env "$ENV" ALLOW_SAMPLE
  change "Rehearsal: an empty demo"
  refused "a demo without ALLOW_SAMPLE" "ALLOW_SAMPLE=1" ubuntu "$UPDATE"
  still "a demo without ALLOW_SAMPLE" "$good"
  set_env "$ENV" ALLOW_SAMPLE 1
  root 'systemctl stop navispaces; rm -rf /var/lib/navispaces; mv /var/lib/navispaces.aside /var/lib/navispaces; systemctl start navispaces'
  serving_soon

  set_env "$DEPLOY_ENV" SITE_LIVE 1
  refused "SITE_LIVE=1 without the legal facts" "the law requires facts that are not set" ubuntu "$UPDATE"
  still "SITE_LIVE=1 without the legal facts" "$good"
  unset_env "$DEPLOY_ENV" SITE_LIVE

  local numbers
  numbers=$(root "sed -n 's/^SCREEN_OTP_NUMBERS=//p' $ENV")
  unset_env "$ENV" SCREEN_OTP_NUMBERS
  check "a good release after the refused ones" ubuntu "$UPDATE"
  said "a warning without SCREEN_OTP_NUMBERS" "without SCREEN_OTP_NUMBERS"
  set_env "$ENV" SCREEN_OTP_NUMBERS "$numbers"

  older=$good
  good=$(head_commit)
  check "rollback.sh --list" ubuntu "/srv/navispaces/deploy/rollback.sh --list"
  check "rollback.sh" ubuntu "/srv/navispaces/deploy/rollback.sh"
  still "rollback.sh" "$older"
  check "rollback.sh COMMIT, forward again" ubuntu "/srv/navispaces/deploy/rollback.sh $good"
  still "rollback.sh COMMIT" "$good"
  root "mv /srv/navispaces/releases/$older/.next /srv/navispaces/releases/$older/.next.aside"
  refused "rollback.sh to a release that no longer starts" "the current one was put back" ubuntu "/srv/navispaces/deploy/rollback.sh $older"
  still "rollback.sh to a release that no longer starts" "$good"
  root "mv /srv/navispaces/releases/$older/.next.aside /srv/navispaces/releases/$older/.next"
  refused "rollback.sh to a release that is not kept" "no such release" ubuntu "/srv/navispaces/deploy/rollback.sh 000000000000"
}

psql_on() { docker exec -i "$PG_CONTAINER" psql -v ON_ERROR_STOP=1 -qXtA -U postgres -d "$1"; }
step_live() {
  say "Go-live settings, Postgres and TLS"
  local sha url name counts copy
  url="postgres://postgres:$PG_PASSWORD@$PG_ADDRESS/$DB?sslmode=disable"
  printf 'drop database if exists %s with (force);\ndrop database if exists %s_restored with (force);\ncreate database %s;\ncreate database %s_restored;\n' "$DB" "$DB" "$DB" "$DB" | psql_on postgres >/dev/null || { result FAIL "Postgres at $PG_CONTAINER"; return 1; }
  set_env "$ENV" DATABASE_URL "$url"
  for name in ALLOW_EMBEDDED_DB ALLOW_SAMPLE ALLOW_SCREEN_OTP SCREEN_OTP_NUMBERS; do unset_env "$ENV" "$name"; done
  # Invented facts, for this container only.
  docker exec -i "$SERVER" bash -c "umask 077; cat >$DEPLOY_ENV" <<'SETTINGS'
SITE_LIVE=1
CSP_ENFORCE=1
HTTPS_ONLY=1
AGENT_RERA_NUMBER=A00000000000
LEGAL_ENTITY_NAME=Rehearsal Company LLP
REGISTERED_ADDRESS="1 Rehearsal Road, Navi Mumbai"
GRIEVANCE_OFFICER=Rehearsal Officer
GRIEVANCE_EMAIL=grievance@example.invalid
COMMISSION_DISCLOSURE=This is a rehearsal & nobody is paid.
SMS_PROVIDER_NAME=Rehearsal SMS
WHATSAPP_PROVIDER_NAME=Rehearsal Messages
WHATSAPP_SALES_NUMBER=910000000000
LEGAL_APPROVED=1
RATES_CONFIRMED_ON=2026-12-01
SETTINGS
  # One authority plays Cloudflare: it signs the server's certificate, and the one Cloudflare shows the server.
  root 'set -e; d=/opt/rehearsal/ca; [ ! -e $d ] || exit 0; mkdir -p $d /opt/rehearsal/etc/ssl/navispaces; cd $d
    openssl req -x509 -newkey rsa:2048 -nodes -days 30 -subj "/CN=Rehearsal CA" -keyout ca.key -out ca.pem 2>/dev/null
    for n in origin client; do
      openssl req -newkey rsa:2048 -nodes -subj "/CN=$n" -keyout $n.key -out $n.csr 2>/dev/null
      openssl x509 -req -in $n.csr -CA ca.pem -CAkey ca.key -CAcreateserial -days 30 -extfile <(echo "subjectAltName=DNS:navispaces.com,DNS:*.navispaces.com") -out $n.pem 2>/dev/null
    done
    cp origin.pem origin.key ../etc/ssl/navispaces/; cp ca.pem ../etc/ssl/navispaces/cloudflare-origin-pull-ca.pem
    install -o ubuntu -m 600 client.key /home/ubuntu/client.key; cp client.pem ca.pem /home/ubuntu/'
  doc_steps "### Move to https all the way" "$WORK/doc-tls"
  check "https, block 1 (certificates)" doc_step "$WORK/doc-tls/1.sh"
  check "the go-live release" ubuntu "REBUILD=1 $UPDATE" || return 1
  sha=$(head_commit)
  check "it runs on Postgres without the sample" root "curl -fsS http://127.0.0.1:3000/api/health | tee /dev/stderr | grep '\"commit\":\"$sha\"' | grep '\"database\":\"postgres\"' | grep '\"sampleData\":false'"
  check "a second update.sh with nothing to do" ubuntu "$UPDATE"
  doc_steps "## Staff" "$WORK/doc-staff"
  refused "invented registrations on Postgres" "invented test data" job import
  # So that the import itself can be tried, on a database that is thrown away.
  root "sed -i 's/\"synthetic\": true/\"synthetic\": false/' /srv/rera-extract/manifest.json"
  for name in import retention escalate alerts crm monitor; do check "the $name job runs on Postgres" job "$name"; done
  check "staff.mjs on Postgres, as documented" named_step "$WORK/doc-staff/2.sh"
  doc_steps "## Import from RERA Inspector" "$WORK/doc-import"
  check "a dry run of the import, as documented" named_step "$WORK/doc-import/1.sh"
  doc_steps "## Go-live day" "$WORK/doc-live"
  # One terminal for both, as an operator would have. The first ends with an error on purpose.
  { echo "set +e"; cat "$WORK/doc-live/1.sh" "$WORK/doc-live/2.sh"; } >"$WORK/doc-live/both.sh"
  check "removing the sample, as documented" doc_step "$WORK/doc-live/both.sh"
  said "removing the sample: it says what it removed" "Removed 0 sample projects"
  said "removing the sample: health agrees" '"sampleData":false'

  # Staff would do this in /admin. Without one public project a live site cannot pass the check.
  psql_on "$DB" >/dev/null <<'SQL'
with p as (insert into projects (slug, node, tier, published, lat, lon, position_checked) values ('rehearsal-heights-panvel', 'panvel', 'register', true, 18.9945, 73.114, true) returning id),
     r as (insert into project_register (project_id, name, developer, status, read_on) select id, 'Rehearsal Heights', 'Rehearsal Homes', 'under-construction', current_date from p),
     h as (insert into phases (project_id, rera_no, qr_url) select id, 'P52000000000', 'https://maharera.maharashtra.gov.in/' from p returning id)
insert into phase_register (phase_id, promoter, read_on) select id, 'Rehearsal Homes LLP', current_date from h;
SQL
  root 'systemctl restart navispaces'
  serving_soon >/dev/null
  # What Cloudflare does: it speaks https to the server and shows its certificate.
  root 'printf "cert = /home/ubuntu/client.pem\nkey = /home/ubuntu/client.key\ncacert = /home/ubuntu/ca.pem\n" >/home/ubuntu/.curlrc'
  check "check-release.sh --expect live" ubuntu "JOB_KEY=\$(sudo sed -n 's/^JOB_KEY=//p' $ENV) /srv/navispaces/scripts/check-release.sh https://navispaces.com $sha --expect live"
  check "https without Cloudflare's certificate is refused" root 'curl -s --cacert /home/ubuntu/ca.pem -o /dev/null -w "%{http_code}" https://navispaces.com/ | tee /dev/stderr | grep -qx 400'
  check "other host names get no answer" root 'for u in http://127.0.0.1/ https://127.0.0.1/; do curl -sk -o /dev/null "$u"; case $? in 52 | 92) ;; *) exit 1 ;; esac; done'

  check "a backup of Postgres" job backup
  copy=$(root 'set -a; . /etc/navispaces-backup.env; aws --endpoint-url "$BACKUP_S3_ENDPOINT" s3 ls s3://rehearsal/navispaces/' | awk '/pgdump/ { print $4 }' | tail -n 1)
  check "it restores into another database" root "set -e; set -a; . /etc/navispaces-backup.env; cd /root; aws --endpoint-url \"\$BACKUP_S3_ENDPOINT\" s3 cp --only-show-errors 's3://rehearsal/navispaces/$copy' .
    age -d -i backup.key -o backup '$copy'; pg_restore --no-owner --dbname '${url/$DB/${DB}_restored}' backup"
  counts="select (select count(*) from projects), (select count(*) from phases), (select count(*) from staff), (select count(*) from places), (select count(*) from audit)"
  check "the copy holds the same rows" test "$(echo "$counts" | psql_on "$DB")" = "$(echo "$counts" | psql_on "${DB}_restored")"
}
# named_step <file>: the same, for a command with EMAIL, "NAME" or FOLDER in it.
named_step() {
  sed -e 's/EMAIL/asha@example.invalid/' -e 's/"NAME"/"Asha Rehearsal"/' -e 's|FOLDER|/srv/rera-extract|' "$1" >"$1.filled"
  doc_step "$1.filled"
}

step_down() {
  docker rm -f -v "$SERVER" "$STORE" >/dev/null 2>&1
  docker network rm "$NET" >/dev/null 2>&1
  printf 'drop database if exists %s with (force);\ndrop database if exists %s_restored with (force);\n' "$DB" "$DB" | psql_on postgres >/dev/null 2>&1
  return 0
}

# upgrade.sh reads this file for the helpers above and has its own steps.
if [ "${BASH_SOURCE[0]}" != "$0" ]; then return 0; fi

# Two at once would change the same server under each other.
mkdir "$WORK/running" 2>/dev/null || { echo "another rehearsal is running. If not, remove $WORK/running" >&2; exit 1; }
trap 'rmdir "$WORK/running"' EXIT
if [ $# = 0 ]; then
  set -- up setup demo jobs second failures live
  [ "${KEEP:-}" = 1 ] || set -- "$@" down
fi
for step in "$@"; do "step_$step" || { echo "stopped at: $step" >&2; break; }; done

say "Result"
cat "$RESULTS"
if grep -q '^FAIL' "$RESULTS"; then exit 1; fi
