# Deployment

Live site: https://navispaces.com

https://www.navispaces.com and the address it was first tested on, https://navispaces.reraready.site, forward to it
page for page. That is set in `deploy/nginx.conf`.

This repo is public, so the server address and the sales desk key are left out on purpose. Commands below use
`SERVER` for the server's IP address, which is on the instance page in the Lightsail console.

## How it fits together

    Visitor --https--> Cloudflare --http, port 80--> nginx --> Next.js on 127.0.0.1:3000 --> database files on disk

| Part | Where | Notes |
|---|---|---|
| DNS and HTTPS | Cloudflare, domain `navispaces.com` | A records for the bare domain and `www`, proxied. The older `navispaces` record on `reraready.site` is kept |
| Server | AWS Lightsail, Ubuntu 24.04, 2 GB memory plus 2 GB swap | Only ports 22 and 80 need to be open |
| Web server | nginx, `/etc/nginx/sites-available/navispaces` | Copy of `deploy/nginx.conf`. Also limits request rates |
| App | `/srv/navispaces`, systemd service `navispaces` | Copy of `deploy/navispaces.service`. Starts on boot, restarts on failure |
| Settings | `/etc/navispaces.env` | Holds `DESK_KEY`. Readable by root only, never committed |
| Leads database | `/var/lib/navispaces` | The only copy. See Backups |

The map uses OpenStreetMap data served by OpenFreeMap. It needs no API key and no Google Maps account.

## Release a change

Every change goes laptop, GitHub, server, in that order. Nothing is copied to the server or edited on it.

1. Commit and push to `main` from the laptop:

   ```bash
   git add -A && git commit -m "What changed" && git push
   ```

2. Pull and deploy on the server:

   ```bash
   ssh ubuntu@SERVER /srv/navispaces/deploy/update.sh
   ```

The script pulls `main`, installs packages, builds, restarts the app and checks that it answers. It also installs
`deploy/nginx.conf` and `deploy/navispaces.service` if they changed. It ends with `deployed` and the commit that is now
live.

It stops without deploying if files were edited on the server. If the new nginx config is not valid, it puts the old
one back.

The build replaces files the running app uses, so the site can be unreliable until it finishes, usually under a
minute. If the build fails, fix it and deploy again promptly.

The only thing kept outside the repo is `/etc/navispaces.env`, because it holds the desk key.

### Undo a release

Revert the commit and push, then deploy as above:

```bash
git revert --no-edit HEAD && git push
```

## Check a release

1. Open the site and confirm the map shows price pins.
2. Open a project page and confirm its small map loads.
3. Sign in, request a call back, and confirm the lead appears on `/desk`. Then use "Delete my data" in the account menu.

Check the production build, not only `npm run dev`. The two load stylesheets in a different order, which once hid
the map on the live site while it worked in development.

## Cloudflare settings

| Setting | Value | Why |
|---|---|---|
| DNS, `navispaces.com` and `www` A records | Server IP, proxied | Same for the older `navispaces` record on `reraready.site` |
| SSL/TLS mode | Flexible, on each domain | The server listens on port 80 only. Full or Full (strict) gives error 522. A domain new to Cloudflare may start on Full, so set this on `navispaces.com` too |
| Always Use HTTPS | On | Sign-in cookies are only sent over https, so sign-in fails on the http address |

With Flexible, traffic between Cloudflare and the server is not encrypted, and that includes phone numbers and the
desk key. Before collecting real leads, add a Cloudflare origin certificate to nginx, open port 443 and switch to
Full (strict).

## Analytics

| What | Where it is set | Notes |
|---|---|---|
| Google Analytics | Google tag `GTM-5T46S9PC`, which sends to property `G-9BB79ERZ94` | Page views, scrolls and outbound clicks are collected by the tag itself. The app adds two events: `generate_lead` when a call back or WhatsApp chat is requested, and `login` after sign-in |
| Microsoft Clarity | Project `zx8h3yjv3q` | Records sessions. The sign-in box is masked |
| Search Console | Domain property `navispaces.com`, verified by a TXT record in Cloudflare DNS | Nothing in the code. Do not delete the `google-site-verification` record |

Both ids are in `lib/site.ts` and loaded by `components/Analytics.tsx`. They load only in a build made with
`SITE_URL=https://navispaces.com`, which is what `deploy/update.sh` does, so local and staging visits are not counted.
They never load on `/desk` or `/admin`, because those pages show buyers' phone numbers.

Never send a phone number in an event. To count call back requests as conversions, mark `generate_lead` as a key
event in the Analytics property.

## Sales desk key

`/desk` asks for this key. To see it, on the server:

```bash
sudo cat /etc/navispaces.env
```

To change it, edit that file and run `sudo systemctl restart navispaces`.

## Backups

Nothing is backed up automatically. The database must be stopped while it is copied, which takes the site down for a
few seconds. On the server:

```bash
sudo systemctl stop navispaces; sudo tar -czf ~/navispaces-$(date +%F).tar.gz -C /var/lib navispaces; sudo systemctl start navispaces
```

Then copy the file off the server. It contains phone numbers, so store it somewhere private.

## Set up a new server

For a clean Ubuntu 24.04 server, as `ubuntu`.

1. Add swap. The build can run out of memory on a small server without it.

   ```bash
   sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile && echo "/swapfile none swap sw 0 0" | sudo tee -a /etc/fstab
   ```

2. Install Node 22 and nginx.

   ```bash
   sudo install -d -m 755 /etc/apt/keyrings
   curl -fsSL https://deb.nodesource.com/gpgkey/nodesource.gpg.key | sudo gpg --dearmor -o /etc/apt/keyrings/nodesource.gpg
   echo "deb [signed-by=/etc/apt/keyrings/nodesource.gpg] https://deb.nodesource.com/node_22.x nodistro main" | sudo tee /etc/apt/sources.list.d/nodesource.list
   sudo apt-get update && sudo apt-get install -y nodejs nginx
   ```

3. Get the code, create the app's user and generate a desk key.

   ```bash
   sudo install -d -o ubuntu -g ubuntu /srv/navispaces
   git clone https://github.com/bbhide/navispaces.git /srv/navispaces
   sudo useradd --system --home /var/lib/navispaces --shell /usr/sbin/nologin navispaces
   printf "DESK_KEY=%s\n" "$(openssl rand -hex 16)" | sudo tee /etc/navispaces.env >/dev/null
   sudo chmod 600 /etc/navispaces.env
   ```

4. Tell nginx which addresses belong to Cloudflare, so rate limits apply per visitor. Repeat this if Cloudflare
   changes its ranges.

   ```bash
   { for r in $(curl -fsS https://www.cloudflare.com/ips-v4) $(curl -fsS https://www.cloudflare.com/ips-v6); do echo "set_real_ip_from $r;"; done; echo "real_ip_header CF-Connecting-IP;"; } | sudo tee /etc/nginx/conf.d/cloudflare-realip.conf
   ```

5. Install the service and the site, then build and start.

   ```bash
   sudo install -m 644 /srv/navispaces/deploy/navispaces.service /etc/systemd/system/navispaces.service
   sudo install -m 644 /srv/navispaces/deploy/nginx.conf /etc/nginx/sites-available/navispaces
   sudo ln -sf ../sites-available/navispaces /etc/nginx/sites-enabled/navispaces
   sudo nginx -t && sudo systemctl reload nginx
   sudo systemctl daemon-reload && sudo systemctl enable navispaces
   /srv/navispaces/deploy/update.sh
   ```

6. Open port 80 in the Lightsail firewall, then point the Cloudflare A record at the server.

To move existing leads, stop the app on both servers and unpack a backup into `/var/lib` on the new one, then run
`sudo chown -R navispaces:navispaces /var/lib/navispaces`.

## Troubleshooting

| What you see | Likely cause | What to do |
|---|---|---|
| Error 522 on https only | Cloudflare is not in Flexible mode, so it is trying port 443 | Set SSL/TLS mode to Flexible |
| Error 522 on http too | Port 80 closed, or nginx or the server is down | Check the Lightsail firewall, then `systemctl status nginx` |
| Error 502 | The app is not running | `sudo systemctl status navispaces`, then the logs below |
| Sign-in does not stick | The page was opened over http | Turn on Always Use HTTPS |
| 429 on sign-in | More than about 10 code requests a minute from one address | Wait a minute |
| `DNS_PROBE_FINISHED_NXDOMAIN` on some networks | The domain recently moved nameservers and that internet provider still holds the old answer | It clears by itself, usually within hours. Until then, set the device's DNS to `1.1.1.1` or `8.8.8.8`. Restarting the router may not help, because the old answer can be held by the provider |
| "Failed with result 'exit-code'" at each restart | Normal. Next.js exits with code 143 when systemd stops it | Nothing |

App logs, on the server:

```bash
sudo journalctl -u navispaces -n 100 --no-pager
```
