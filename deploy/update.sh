#!/usr/bin/env bash
# Deploy whatever is on main: pull, build, install server config if it changed, restart, check.
# Run on the server as ubuntu. Never edit files on the server; commit and push them instead.
set -euo pipefail

APP=/srv/navispaces
SITE=/etc/nginx/sites-available/navispaces
UNIT=/etc/systemd/system/navispaces.service
cd "$APP"

if [ "${1:-}" != "--pulled" ]; then
  if [ -n "$(git status --porcelain)" ]; then
    echo "Stopped: files were edited on this server. Commit them from a laptop instead." >&2
    git status --short >&2
    exit 1
  fi
  git pull --ff-only
  # Start again so the rest runs from the version just pulled.
  exec "$APP/deploy/update.sh" --pulled
fi

sudo chown -R "$(id -un):$(id -gn)" "$APP"
npm ci --no-audit --no-fund
SITE_URL=https://navispaces.reraready.site npm run build
sudo chown -R navispaces:navispaces .next

if ! cmp -s deploy/navispaces.service "$UNIT"; then
  sudo install -m 644 deploy/navispaces.service "$UNIT"
  sudo systemctl daemon-reload
  echo "service file updated"
fi
sudo systemctl restart navispaces

if ! cmp -s deploy/nginx.conf "$SITE"; then
  old=$(mktemp)
  cat "$SITE" > "$old"
  sudo install -m 644 deploy/nginx.conf "$SITE"
  if ! sudo nginx -t; then
    sudo install -m 644 "$old" "$SITE"
    echo "Stopped: deploy/nginx.conf is not valid. The previous nginx config is back in place." >&2
    exit 1
  fi
  sudo systemctl reload nginx
  echo "nginx config updated"
fi

for _ in $(seq 20); do
  if curl -fsS -o /dev/null http://127.0.0.1:3000/ 2>/dev/null; then
    echo "deployed $(git log --oneline -1)"
    exit 0
  fi
  sleep 1
done
echo "The app did not answer. See: sudo journalctl -u navispaces -n 100 --no-pager" >&2
exit 1
