#!/usr/bin/env bash
# The first release of this layout onto a server that runs the old code: branch `main` as it was, set up by its own
# DEPLOYMENT.md and built in place in /srv/navispaces. Uses the image and helpers of rehearse.sh.
#   deploy/rehearsal/upgrade.sh             every step, then removes the container
#   deploy/rehearsal/upgrade.sh up old settings upgrade back down     when nothing goes wrong
#   deploy/rehearsal/upgrade.sh STEP...     only these: up old settings broken upgrade back down
#   KEEP=1 deploy/rehearsal/upgrade.sh      leaves the container: docker exec -it nsx-upgrade-server bash
#   OLD=COMMIT                              the old code, once `main` has moved on
# Needs Docker with 6 GB free. Contacts neither the server nor GitHub.
# shellcheck disable=SC2016  # the commands in single quotes run in the container
SERVER=nsx-upgrade-server
WORK="${WORK:-${TMPDIR:-/tmp}/nsx-upgrade}"
OLD="${OLD:-main}"
# shellcheck source=deploy/rehearsal/rehearse.sh
. "$(cd "$(dirname "$0")" && pwd)/rehearse.sh"

# Prints how much is in every table the old code had, read from a copy with the app stopped.
counts() {
  root 'systemctl stop navispaces; rm -rf /tmp/look; cp -a /var/lib/navispaces /tmp/look; systemctl start navispaces
    m=/srv/navispaces/current/node_modules; [ -d "$m" ] || m=/srv/navispaces/node_modules
    cat >/tmp/count.mjs <<JS
const { PGlite } = await import("$m/@electric-sql/pglite/dist/index.js");
const pg = new PGlite("/tmp/look/pg");
for (const t of ["leads", "leads where not is_sample", "visitors", "events", "consent_log", "sessions"])
  console.log(t + ": " + (await pg.query("select count(*)::int as n from " + t)).rows[0].n);
// The rows themselves, in the columns the old code had.
for (const [t, c, k] of [["leads", "id, phone, created_at, consent_contact, consent_alerts, last_enquiry_at", "id"], ["events", "id, visitor_id, type, slug, meta, created_at", "id"], ["consent_log", "id, lead_id, kind, granted, wording, created_at", "id"]])
  console.log(t + " content: " + (await pg.query("select md5(string_agg(r::text, chr(10) order by r." + k + ")) as m from (select " + c + " from " + t + ") r")).rows[0].m);
await pg.close();
JS
    node /tmp/count.mjs'
  serving_soon
}
kept() { grep -v '^sessions' "$WORK/before" >"$WORK/a"; grep -v '^sessions' "$WORK/after" >"$WORK/b"; diff "$WORK/a" "$WORK/b"; }

# A buyer on the old code: looks at two projects, signs in, asks for a call back.
buyer() {
  docker exec -i "$SERVER" bash -s "$1" <<'SH'
set -e
api() { curl -sS -D /tmp/head -o /tmp/body -H "cookie: $jar" -H 'content-type: application/json' -d "$2" "http://navispaces.com/api/$1"; cat /tmp/body; echo; while read -r c; do jar="$jar; $c"; done < <(tr -d '\r' </tmp/head | sed -n 's/^set-cookie: \([^;]*\).*/\1/Ip'); }
jar="a=b"
api events '{"type":"project_view","slug":"karnala-heights-panvel"}'
api events '{"type":"long_view","slug":"karnala-heights-panvel"}'
api otp/request "{\"phone\":\"$1\"}"
code=$(sed -n 's/.*"demoCode":"\([0-9]*\)".*/\1/p' /tmp/body)
[ -n "$code" ] || { echo "no code was given"; exit 1; }
api otp/verify "{\"phone\":\"$1\",\"code\":\"$code\",\"consentContact\":true,\"consentAlerts\":true}"
grep -q '"ok":true' /tmp/body
api callback '{"slug":"karnala-heights-panvel","channel":"call"}'
grep -q '"ok":true' /tmp/body
SH
}
# The old code has no /api/health, so it is known by its own desk, which opens with DESK_KEY.
old_serves() { root 'curl -fsS -H "x-desk-key: $(sed -n s/^DESK_KEY=//p /etc/navispaces.env)" http://navispaces.com/api/desk | tee /tmp/desk | grep -qF "\"phone\":\"9000000201\"" && curl -fsS -o /dev/null http://navispaces.com/projects/karnala-heights-panvel'; }

step_up() {
  say "The stand-in server"
  step_down
  : >"$RESULTS"
  rm -rf "$WORK/origin.git" "$WORK/code"
  git clone -q --bare "$REPO" "$WORK/origin.git"
  git -C "$WORK/origin.git" symbolic-ref HEAD refs/heads/main
  git clone -q "$WORK/origin.git" "$WORK/code"
  git -C "$WORK/origin.git" update-ref refs/heads/main "$(git -C "$REPO" rev-parse "$OLD")"
  git -C "$WORK/code" reset -q --hard "$(git -C "$REPO" rev-parse HEAD)"
  git -C "$REPO" show "$OLD:DEPLOYMENT.md" >"$WORK/old-deployment.md"
  docker build -q -t "$IMAGE" "$HERE" >/dev/null || return 1
  docker run -d --name "$SERVER" --hostname navispaces --privileged --cgroupns=host -v /sys/fs/cgroup:/sys/fs/cgroup:rw \
    --tmpfs /run --tmpfs /run/lock --memory "$MEMORY" --memory-swap 4g --cpus 2 -v "$WORK/origin.git:/origin.git:ro" \
    --add-host navispaces.com:127.0.0.1 --add-host www.navispaces.com:127.0.0.1 \
    --add-host github.com:127.0.0.1 --add-host api.github.com:127.0.0.1 "$IMAGE" >/dev/null || return 1
  for _ in $(seq 30); do
    case "$(docker exec "$SERVER" systemctl is-system-running 2>/dev/null)" in running | degraded) break ;; esac
    sleep 1
  done
  if [ "$(root "df --output=avail -m / | tail -n 1")" -lt 6000 ]; then echo "Docker needs 6 GB of free disk for this." >&2; step_down; return 1; fi
}

step_old() {
  say "The server as it is: the old code, set up by its own DEPLOYMENT.md"
  local n
  doc_steps "## Set up a new server" "$WORK/doc-old" "$WORK/old-deployment.md"
  for n in 1 2 3 4 5; do check "old set-up, block $n" doc_step "$WORK/doc-old/$n.sh" || return 1; done
  check "a buyer on the old code" buyer 9000000201
  check "the old code serves" old_serves
  counts >"$WORK/before"
  cat "$WORK/before"
}

# The old code has no /api/health, so its home page is asked.
asked_home() { POLL=/ polled "$@"; }
old_after() { check "$1: the old code serves its data" old_serves; check "$1: a new buyer can sign in and ask for a call back" buyer "$2"; }
# What the operator does before the release.
step_settings() {
  say "DEPLOYMENT.md, \"Before the first release of this branch\""
  doc_steps "### Before the first release of this branch" "$WORK/doc-before"
  check "the backup, as documented" doc_step "$WORK/doc-before/1.sh"
  serving_soon
  check "the checks of the server, as documented" doc_step "$WORK/doc-before/3.sh"
  set_env "$ENV" OTP_KEY "$(openssl rand -hex 32)"
  set_env "$ENV" JOB_KEY "$(openssl rand -hex 16)"
  set_env "$ENV" ALLOW_SCREEN_OTP 1
  set_env "$ENV" SCREEN_OTP_NUMBERS 9000000001,9000000201
  set_env "$ENV" ALLOW_EMBEDDED_DB 1
  set_env "$ENV" ALLOW_SAMPLE 1
}

step_broken() {
  say "First releases that must be refused, with the old site left working"
  change "Rehearsal: the working copy of deploy/ and scripts/*.sh"
  refused "a release before the settings are added" "the app cannot start without these" ubuntu "$UPDATE"
  root 'systemctl restart navispaces'
  serving_soon
  old_after "no settings, and restarted" 9000000202
  step_settings
  unset_env "$ENV" ALLOW_SAMPLE
  # Found out only after the new code has started, and so has changed the database.
  refused "a release without ALLOW_SAMPLE" "ALLOW_SAMPLE=1" asked_home ubuntu "$UPDATE"
  gap 60 "while it was tried and the old code put back"
  old_after "after the database was changed" 9000000203
  set_env "$ENV" ALLOW_SAMPLE 1

  # Builds, then stops as it starts.
  sed -i.bak 's/^  stopUnlessDatabaseSet();/  stopUnlessDatabaseSet(); if (process.env.NEXT_PHASE !== "phase-production-build") throw new Error("rehearsal: does not start");/' "$WORK/code/instrumentation.ts"
  rm "$WORK/code/instrumentation.ts.bak"
  change "Rehearsal: does not start"
  refused "a release that does not start" "the release was not deployed" asked_home ubuntu "$UPDATE"
  gap 60 "while it was tried and the old code put back"
  old_after "a release that does not start" 9000000205
  undo
}

step_upgrade() {
  say "The first release"
  local sha
  change "Rehearsal: the working copy of deploy/ and scripts/*.sh"
  counts >"$WORK/before"
  sha=$(head_commit)
  check "the first release" asked_home ubuntu "$UPDATE" || return 1
  gap 10 "at the switch"
  check "health names the commit" root "curl -fsS http://127.0.0.1:3000/api/health | tee /dev/stderr | grep '\"commit\":\"$sha\"'"
  check "service, data and settings have the right owners" root '[ "$(stat -c %U "/proc/$(systemctl show -p MainPID --value navispaces)")" = navispaces ] && [ "$(stat -c "%U %a" /var/lib/navispaces)" = "navispaces 700" ] && [ "$(stat -c "%U %a" /etc/navispaces.env)" = "root 600" ] && [ -z "$(find /var/lib/navispaces ! -user navispaces)" ]'
  check "the service file and nginx site are the new ones, and it starts on boot" root 'cmp /srv/navispaces/current/deploy/navispaces.service /etc/systemd/system/navispaces.service && cmp /srv/navispaces/current/deploy/nginx.conf /etc/nginx/sites-available/navispaces && nginx -t && systemctl is-enabled navispaces'
  check "the timers that have their settings are on" root 'for t in retention monitor escalate alerts crm; do systemctl is-active "navispaces-$t.timer" || exit 1; done'
  check "a second release run with nothing to do" ubuntu "$UPDATE"
  check "nothing is left of the build in the clone" root '[ ! -e /srv/navispaces/.next ] && [ ! -e /srv/navispaces/node_modules ] && [ -z "$(sudo -u ubuntu git -C /srv/navispaces status --porcelain)" ]'
  check "the checks after it, as documented" doc_step "$WORK/doc-before/5.sh"
  counts >"$WORK/after"
  check "every lead, visit, event and consent is still there" kept
  check "check-release.sh --expect blocked" ubuntu "/srv/navispaces/scripts/check-release.sh http://navispaces.com --expect blocked"
}

step_back() {
  say "Back to the old code, and forward again"
  check "rollback.sh to the old code" asked_home ubuntu "/srv/navispaces/deploy/rollback.sh"
  gap 10 "at the rollback"
  old_after "after rollback.sh" 9000000204
  counts >"$WORK/before"
  check "update.sh again" ubuntu "$UPDATE"
  counts >"$WORK/after"
  check "what came in on the old code is kept" kept
}

step_down() { docker rm -f -v "$SERVER" >/dev/null 2>&1; return 0; }

mkdir "$WORK/running" 2>/dev/null || { echo "another rehearsal is running. If not, remove $WORK/running" >&2; exit 1; }
trap 'rmdir "$WORK/running"' EXIT
if [ $# = 0 ]; then
  set -- up old broken upgrade back
  [ "${KEEP:-}" = 1 ] || set -- "$@" down
fi
for step in "$@"; do "step_$step" || { echo "stopped at: $step" >&2; break; }; done

say "Result"
cat "$RESULTS"
if grep -q '^FAIL' "$RESULTS"; then exit 1; fi
