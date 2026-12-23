#!/usr/bin/env bash
# Deploy whatever is on main: pull, build beside the running app, switch over, check.
# Run on the server as ubuntu. Never edit files on the server; commit and push them instead.
#
# Layout:  /srv/navispaces              the git clone. Scripts are run from here.
#          /srv/navispaces/releases/X   one built copy of commit X
#          /srv/navispaces/current      link to the release the service runs
#
# Settings, all optional, in /etc/navispaces-deploy.env: SITE_URL, SITE_LIVE, CSP_ENFORCE, DEMO_WALKTHROUGHS, DOMAIN,
# HTTPS_ONLY, GITHUB_REPO, GITHUB_TOKEN, CLOUDFLARE_API_TOKEN, CF_ZONE, NEXT_PUBLIC_*, and the client's
# facts in FACTS below.
# For one run: SKIP_CI_CHECK=1 (emergency), REBUILD=1 (build the live commit again), ALLOW_NO_REALIP=1 (a server
# without Cloudflare in front of it).
set -euo pipefail

# shellcheck source=deploy/lib.sh
. "${NAVISPACES_ROOT:-}/srv/navispaces/deploy/lib.sh"
KEEP=5
# Compiled into the pages. lib/site.ts says what each is, and next.config.ts passes them on.
FACTS="AGENT_RERA_NUMBER LEGAL_ENTITY_NAME REGISTERED_ADDRESS GRIEVANCE_OFFICER GRIEVANCE_EMAIL COMMISSION_DISCLOSURE SMS_PROVIDER_NAME WHATSAPP_PROVIDER_NAME CRM_PROVIDER_NAME WHATSAPP_SALES_NUMBER LEGAL_APPROVED RATES_CONFIRMED_ON"
# Those the law wants on an open site. next.config.ts refuses to build without them too.
REQUIRED_WHEN_LIVE="AGENT_RERA_NUMBER LEGAL_ENTITY_NAME GRIEVANCE_OFFICER GRIEVANCE_EMAIL"
# nginx on Ubuntu reads every conf.d/*.conf by itself. Made by hand: DEPLOYMENT.md, "Set up a new server", step 4.
REALIP="$ROOT/etc/nginx/conf.d/cloudflare-realip.conf"

# The releases live inside the clone. Without this, git would report them as files edited on the server.
exclude_releases() {
  local file="$APP/.git/info/exclude" line
  mkdir -p "$APP/.git/info"
  for line in /releases/ /current; do
    grep -qxF "$line" "$file" 2>/dev/null || echo "$line" >>"$file"
  done
}

# Without this file nginx sees Cloudflare's addresses instead of the visitors', so everyone shares one set of
# limits: a few people signing in would lock out the rest.
check_realip() {
  if sudo grep -Eqs '^[[:space:]]*real_ip_header[[:space:]]+CF-Connecting-IP;' "$REALIP" &&
    sudo grep -Eqs '^[[:space:]]*set_real_ip_from[[:space:]]+[0-9a-fA-F]' "$REALIP"; then
    return 0
  fi
  if [ "${ALLOW_NO_REALIP:-}" = 1 ]; then warn "$REALIP is missing or incomplete. Carrying on, on request."; return 0; fi
  die "$REALIP is missing or incomplete, so all visitors would share the same limits. Make it as DEPLOYMENT.md says under \"Set up a new server\", step 4, or set ALLOW_NO_REALIP=1 if this server is not behind Cloudflare."
}

# Refuses a commit whose GitHub Actions run is not green. It can only refuse when it can ask.
check_ci() {
  local sha=$1 repo token json verdict
  if [ "${SKIP_CI_CHECK:-}" = 1 ]; then warn "CI check skipped on request."; return 0; fi
  repo=$(envget "$DEPLOY_ENV" GITHUB_REPO)
  repo=${repo:-bbhide/navispaces}
  token=$(envget "$DEPLOY_ENV" GITHUB_TOKEN)
  local query="repos/$repo/actions/runs?head_sha=$sha&event=push&per_page=50"
  if command -v gh >/dev/null && gh auth status >/dev/null 2>&1; then
    json=$(gh api "$query") || { warn "could not ask GitHub. CI was not checked."; return 0; }
  elif [ -n "$token" ]; then
    # The token goes in on standard input so it does not show in the process list.
    json=$(printf 'Authorization: Bearer %s\n' "$token" | curl -fsS -m 20 -H @- "https://api.github.com/$query") ||
      { warn "could not ask GitHub. CI was not checked."; return 0; }
  else
    warn "no gh and no GITHUB_TOKEN. CI was not checked."
    return 0
  fi
  verdict=$(printf '%s' "$json" | node -e '
    const runs = JSON.parse(require("fs").readFileSync(0, "utf8")).workflow_runs || [];
    const ok = new Set(["success", "skipped", "neutral"]);
    if (!runs.length) console.log("none");
    else console.log(runs.every((r) => r.status === "completed" && ok.has(r.conclusion)) ? "green" : "red");')
  case "$verdict" in
    green) echo "CI is green" ;;
    none)
      if compgen -G "$APP/.github/workflows/*.y*ml" >/dev/null; then
        die "GitHub has no CI run for $sha yet. Wait for it, or set SKIP_CI_CHECK=1 in an emergency."
      fi
      warn "this repository has no CI workflow yet." ;;
    *) die "CI for $sha is failing or still running." ;;
  esac
}

# Without these the app refuses to start. Asked before anything is built or restarted.
check_app_settings() {
  local missing=""
  [ -n "$(envget "$APP_ENV" OTP_KEY)" ] || missing=" OTP_KEY"
  if [ -z "$(envget "$APP_ENV" DATABASE_URL)" ] && [ "$(envget "$APP_ENV" ALLOW_EMBEDDED_DB)" != 1 ]; then
    missing="$missing DATABASE_URL (or, for a demo only, ALLOW_EMBEDDED_DB=1)"
  fi
  if [ -n "$missing" ]; then die "the app cannot start without these in $APP_ENV:$missing. See DEPLOYMENT.md, \"Before the first release of this branch\". The site was not touched."; fi
}

# Before there were releases the app was built and run inside the clone itself. By now git has replaced the code around
# that build, and it would not start in the new code. So on the first run it becomes a release like any other, with its
# own code beside it, which a failed release or rollback.sh can go back to.
adopt_old_build() {
  local commit sha="" rel
  if [ -n "$(live_release)" ] || [ ! -f "$APP/.next/BUILD_ID" ] || [ ! -d "$APP/node_modules" ]; then return 0; fi
  # The last commit this clone was on that did not have releases yet.
  for commit in $(git log -g --format=%H HEAD); do
    if ! git cat-file -e "$commit:deploy/lib.sh" 2>/dev/null; then sha=$(git rev-parse --short=12 "$commit"); break; fi
  done
  if [ -z "$sha" ]; then warn "the code of the running build was not found, so there is no going back to it."; return 0; fi
  rel="$RELEASES/$sha"
  sudo rm -rf "$rel"
  mkdir -p "$rel"
  git archive "$sha" | tar -x -C "$rel"
  # Links, not copies: it is most of a gigabyte.
  cp -al "$APP/node_modules" "$rel/node_modules"
  if [ -d "$APP/public/maplibre" ]; then cp -a "$APP/public/maplibre" "$rel/public/"; fi
  sudo cp -a "$APP/.next" "$rel/.next"
  echo "$sha" >"$rel/RELEASE"
  touch "$rel/.before-releases" "$rel/.built"
  point_at "$rel"
  # The running app is left alone. If it restarts from now on, it starts from here.
  sudo install -m 644 "$APP/deploy/navispaces.service" "$UNIT"
  sudo systemctl daemon-reload
  echo "the running build is kept as release $sha"
}

# Builds in its own folder. The running app is not touched, and a failure leaves nothing behind.
build() {
  local rel=$1 sha=$2 site_url database_url line name value
  site_url=$(envget "$DEPLOY_ENV" SITE_URL)
  database_url=$(envget "$APP_ENV" DATABASE_URL)
  sudo rm -rf "$rel"
  mkdir -p "$rel"
  # Also says what happened: the last lines of a build do not say that the site was left alone.
  trap 'sudo rm -rf "'"$rel"'"; echo "Stopped: The build of '"$sha"' failed. The reason is above. The site was not touched." >&2' EXIT
  git -C "$APP" archive HEAD | tar -x -C "$rel"
  echo "$sha" >"$rel/RELEASE"
  (
    cd "$rel"
    npm ci --no-audit --no-fund
    # Public values are compiled into the pages, so the build needs them.
    while IFS= read -r line; do
      export "${line?}"
    done < <(for f in "$APP_ENV" "$DEPLOY_ENV"; do if sudo test -f "$f"; then sudo grep '^NEXT_PUBLIC_' "$f" || true; fi; done)
    export SITE_URL="${site_url:-https://navispaces.com}"
    # The switches and the client's facts are compiled in too. Unset leaves a switch off and a fact "to be confirmed".
    for name in SITE_LIVE CSP_ENFORCE DEMO_WALKTHROUGHS $FACTS; do
      value=$(envget "$DEPLOY_ENV" "$name")
      if [ -n "$value" ]; then export "$name=$value"; fi
    done
    # The media address goes into the Content-Security-Policy, which is fixed at build.
    value=$(envget "$APP_ENV" R2_PUBLIC_URL)
    if [ -n "$value" ]; then export "R2_PUBLIC_URL=$value"; fi
    if [ -n "$database_url" ]; then
      export DATABASE_URL="$database_url"
      # Before the build, which may read the catalogue, and so before the switch.
      NODE_ENV=production npm run db:migrate
      # Real stations, schools, hospitals and areas. The pages need them whatever projects there are.
      NODE_ENV=production npm run db:reference
      npm run build
    else
      # The live PGlite files belong to the running app; a build must never open them.
      DATA_DIR=memory:// npm run build
    fi
  )
  trap - EXIT
  # Pages cached or left open from the previous release still ask for its scripts for a while.
  if [ -d "$CURRENT/.next/static" ]; then
    # Not rsync: a server set up before releases does not have it.
    tar -C "$CURRENT/.next/static" -cf - . | tar -C "$rel/.next/static" --skip-old-files -xpf -
    find "$rel/.next/static" -type f -mtime +14 -delete
  fi
  touch "$rel/.built"
}

# A site with nothing on it is still healthy. On the built-in database that means a setting was forgotten, so the
# release is refused. A new Postgres is rightly empty until staff publish, so there it is only said.
has_projects() {
  local n=""
  # The first answer fills an empty built-in database, which can take a while.
  for _ in $(seq "$HEALTH_TRIES"); do
    n=$(curl -fsS -m 10 "$LOCAL/api/health" 2>/dev/null | sed -n 's/.*"publicProjects":\([0-9][0-9]*\).*/\1/p' || true)
    [ -z "$n" ] || break
    sleep 1
  done
  if [ -z "$n" ]; then warn "the new release did not say how many projects are public. Look at the site."; return 0; fi
  [ "$n" = 0 ] || return 0
  if [ -n "$(envget "$APP_ENV" DATABASE_URL)" ]; then warn "no project is public yet. Publish some in /admin."; return 0; fi
  echo "The new release has no public projects. On the built-in database a demo needs ALLOW_SAMPLE=1 in $APP_ENV to load the invented ones." >&2
  return 1
}

# Switches to a release and restarts. If it does not come up healthy, puts back the link and the
# service file as they were.
activate() {
  local rel=$1 sha=$2 was old_unit=""
  was=$(live_release)
  if [ -f "$UNIT" ]; then old_unit=$(mktemp); cat "$UNIT" >"$old_unit"; fi

  sudo chown -R navispaces:navispaces "$rel/.next"
  point_at "$rel"
  if ! cmp -s "$rel/deploy/navispaces.service" "$UNIT"; then
    sudo install -m 644 "$rel/deploy/navispaces.service" "$UNIT"
    sudo systemctl daemon-reload
    echo "service file updated"
  fi
  sudo systemctl restart navispaces || true

  if healthy "$sha" && has_projects; then
    if [ -n "$was" ] && [ "$was" != "$rel" ]; then echo "$was" >"$RELEASES/.previous"; fi
    return 0
  fi

  echo "The new release did not pass its checks. Putting the previous one back." >&2
  if [ -n "$was" ]; then point_at "$was"; else rm -f "$CURRENT"; fi
  # Not a release anyone should roll back to. A later run builds it afresh.
  if [ "$was" != "$rel" ]; then rm -f "$rel/.built"; fi
  if [ -n "$old_unit" ]; then
    sudo install -m 644 "$old_unit" "$UNIT"
    sudo systemctl daemon-reload
  fi
  restart_app
  if [ -n "$was" ]; then serving_again "$was"; fi
  # Nearly a gigabyte each: a few failed tries would fill a small disk.
  if [ "$was" != "$rel" ]; then sudo rm -rf "$rel"; fi
  die "the release was not deployed. See: sudo journalctl -u navispaces -n 100 --no-pager"
}

# Port 80 only until the Cloudflare certificate, its key and the origin-pull CA are all on the server.
# Then 443 is added. HTTPS_ONLY=1, set after Cloudflare is on Full (strict), turns port 80 into a redirect.
# Turning port 80 into a redirect while Cloudflare is still Flexible would loop for every visitor.
install_nginx() {
  local rel=$1 new old domain https_only tls=0 dropped=""
  domain=$(envget "$DEPLOY_ENV" DOMAIN)
  https_only=$(envget "$DEPLOY_ENV" HTTPS_ONLY)
  if sudo test -f "$SSL/origin.pem" && sudo test -f "$SSL/origin.key" && sudo test -f "$SSL/cloudflare-origin-pull-ca.pem"; then
    tls=1
  fi
  new=$(mktemp)
  if [ "$tls" = 0 ]; then
    [ "$https_only" != 1 ] || warn "HTTPS_ONLY is set but the certificate files are missing. Port 80 is unchanged."
    cat "$rel/deploy/nginx.conf" >"$new"
  elif [ "$https_only" = 1 ]; then
    cat "$rel/deploy/nginx-redirect.conf" "$rel/deploy/nginx-tls.conf" >"$new"
  else
    cat "$rel/deploy/nginx.conf" "$rel/deploy/nginx-tls.conf" >"$new"
  fi
  sed "s/navispaces\.com/${domain:-navispaces.com}/g" "$new" >"$new.site"

  if cmp -s "$new.site" "$SITE"; then return 0; fi
  old=$(mktemp)
  if [ -f "$SITE" ]; then cat "$SITE" >"$old"; fi
  sudo install -m 644 "$new.site" "$SITE"
  # Ubuntu's sample site claims "default server" too, which would clash with ours.
  if [ "$tls" = 1 ] && [ -L "$DEFAULT_SITE" ]; then
    dropped=$(readlink "$DEFAULT_SITE")
    sudo rm "$DEFAULT_SITE"
  fi
  if ! sudo nginx -t; then
    sudo install -m 644 "$old" "$SITE"
    [ -z "$dropped" ] || sudo ln -s "$dropped" "$DEFAULT_SITE"
    die "the new nginx config is not valid. The previous one is back in place. The app is on the new release."
  fi
  sudo systemctl reload nginx
  echo "nginx config updated"
}

# Installs the scheduled jobs, and switches each on once its setting exists.
install_timers() {
  local rel=$1 name changed=0
  for name in navispaces-{backup,escalate,retention,alerts,crm,import,monitor}.{service,timer}; do
    if ! cmp -s "$rel/deploy/$name" "$SYSTEMD/$name"; then
      sudo install -m 644 "$rel/deploy/$name" "$SYSTEMD/$name"
      changed=1
    fi
  done
  if [ "$changed" = 1 ]; then sudo systemctl daemon-reload; fi
  if sudo test -f "$BACKUP_ENV"; then
    sudo systemctl enable --now navispaces-backup.timer
  else
    warn "no $BACKUP_ENV, so nightly backups are off."
  fi
  sudo systemctl enable --now navispaces-retention.timer navispaces-monitor.timer
  if [ -n "$(envget "$APP_ENV" JOB_KEY)" ]; then
    sudo systemctl enable --now navispaces-escalate.timer navispaces-alerts.timer navispaces-crm.timer
  else
    warn "no JOB_KEY in $APP_ENV, so callback requests are not escalated, and price alerts and leads for the CRM are not sent."
  fi
  if [ -n "$(envget "$APP_ENV" RERA_EXTRACT_DIR)" ]; then
    sudo systemctl enable --now navispaces-import.timer
  else
    warn "no RERA_EXTRACT_DIR in $APP_ENV, so MahaRERA registrations are not imported at night."
  fi
  if [ -z "$(envget "$APP_ENV" ALERT_WEBHOOK)" ]; then warn "no ALERT_WEBHOOK in $APP_ENV, so faults are only logged."; fi
}

# On-screen codes go only to listed numbers, so without a list nobody at all can sign in.
check_sign_in() {
  if [ "$(envget "$APP_ENV" ALLOW_SCREEN_OTP)" = 1 ] && [ "$(envget "$APP_ENV" SMS_SENDER)" != msg91 ] &&
    [ -z "$(envget "$APP_ENV" SCREEN_OTP_NUMBERS)" ]; then
    warn "ALLOW_SCREEN_OTP=1 is set in $APP_ENV without SCREEN_OTP_NUMBERS, so every sign-in will be refused. List the team's numbers there and restart the app."
  fi
}

# Asked before anything is built, so an open site can never be without them.
check_required_facts() {
  local name value missing=""
  [ "$(envget "$DEPLOY_ENV" SITE_LIVE)" = 1 ] || return 0
  for name in $REQUIRED_WHEN_LIVE; do
    value=$(envget "$DEPLOY_ENV" "$name")
    if [ -z "${value//[[:space:]]/}" ]; then missing="$missing $name"; fi
  done
  if [ -n "$missing" ]; then die "SITE_LIVE=1 opens the site to the public, and the law requires facts that are not set in $DEPLOY_ENV:$missing"; fi
}

# A live site with any other fact missing says "to be confirmed" to buyers.
check_facts() {
  local name missing=""
  [ "$(envget "$DEPLOY_ENV" SITE_LIVE)" = 1 ] || return 0
  for name in $FACTS; do
    if [ -z "$(envget "$DEPLOY_ENV" "$name")" ]; then missing="$missing $name"; fi
  done
  if [ -n "$missing" ]; then warn "SITE_LIVE=1, but these are not set in $DEPLOY_ENV, so pages show placeholders:$missing"; fi
}

# Keeps the most recently deployed releases, and always the live one and the one before it.
# A folder left by a build that was killed has no .built mark and is removed.
prune() {
  local live previous dir mark n=0
  live=$(live_release)
  previous=$(cat "$RELEASES/.previous" 2>/dev/null || true)
  # Folder names are commit ids, so listing them this way is safe.
  # shellcheck disable=SC2045
  for mark in $(ls -t "$RELEASES"/*/.built 2>/dev/null); do
    n=$((n + 1))
    dir=${mark%/.built}
    if [ "$n" -gt "$KEEP" ] && [ "$dir" != "$live" ] && [ "$dir" != "$previous" ]; then sudo rm -rf "$dir"; fi
  done
  for dir in "$RELEASES"/*/; do
    dir=${dir%/}
    if [ -d "$dir" ] && [ ! -f "$dir/.built" ] && [ "$dir" != "$live" ]; then sudo rm -rf "$dir"; fi
  done
}

main() {
  local sha full rel live
  cd "$APP"
  exclude_releases
  if [ "${1:-}" != "--pulled" ]; then
    if [ -n "$(git status --porcelain)" ]; then
      git status --short >&2
      die "files were edited on this server. Commit them from a laptop instead."
    fi
    git pull --ff-only
    # Start again so the rest runs from the version just pulled.
    exec "$APP/deploy/update.sh" --pulled
  fi

  lock
  # First, because git has just replaced the code around the running build: even a restart would fail.
  adopt_old_build
  check_realip
  check_app_settings
  check_required_facts
  full=$(git rev-parse HEAD)
  sha=$(git rev-parse --short=12 HEAD)
  live=$(live_release)

  if [ -n "$live" ] && [ "$(cat "$live/RELEASE" 2>/dev/null)" = "$sha" ] && [ "${REBUILD:-}" != 1 ]; then
    # Nothing to build. Server settings and config may still have changed, so carry on.
    rel=$live
    local database_url
    database_url=$(envget "$APP_ENV" DATABASE_URL)
    if [ -n "$database_url" ]; then (cd "$rel" && export DATABASE_URL="$database_url" NODE_ENV=production && npm run db:migrate && npm run db:reference); fi
  else
    check_ci "$full"
    rel="$RELEASES/$sha"
    if [ "${REBUILD:-}" = 1 ] && [ -e "$rel" ]; then rel="$rel-$(date +%s)"; fi
    if [ -f "$rel/.built" ]; then echo "already built, switching to it"; else build "$rel" "$sha"; fi
  fi

  activate "$rel" "$sha"
  touch "$rel/.built"
  purge_cache
  install_nginx "$rel"
  install_timers "$rel"
  check_sign_in
  check_facts
  prune
  # What was built here before there were releases. adopt_old_build kept its own copy.
  sudo rm -rf "$APP/.next" "$APP/node_modules"
  echo "deployed $(git log --oneline -1)"
}

# Everything is in functions so that bash has read the whole file before git can replace it.
main "$@"
exit
