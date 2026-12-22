#!/usr/bin/env bash
# Pull the latest main, build it and restart. Run on the server as ubuntu.
set -euo pipefail
cd /srv/navispaces
sudo chown -R "$(id -un):$(id -gn)" .
git pull --ff-only
npm ci --no-audit --no-fund
SITE_URL=https://navispaces.reraready.site npm run build
sudo chown -R navispaces:navispaces .next
sudo systemctl restart navispaces
sleep 3
curl -fsS -o /dev/null -w "app answers %{http_code}\n" http://127.0.0.1:3000/
