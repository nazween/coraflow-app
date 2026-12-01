# CoraFlow realtime relay: runbook

The relay is a small Laravel Reverb server that speaks the Pusher protocol. The portal posts a signed
"something changed" event to it, and the phones that are connected over a WebSocket receive that event
and refresh what they show. It carries no data of its own, only notices, so losing it only means the
apps fall back to the 30 second pulse (`GET /api/v1/sync/pulse`).

```
portal  --signed HTTPS POST /apps/<id>/events-->  Cloudflare  -->  tunnel coraflow-api  -->  127.0.0.1:8090  Reverb
phones  --wss://api.coracoraresorts.com/app/<key> -->  (same path in)                            (coraflow-reverb.service)
```

It lives on the same VPS as another live system ("Project E"), so it is built to share nothing with it:
its own Linux user, its own folder, its own port, its own systemd units, its own tunnel.

| What | Value |
|---|---|
| Linux user | `coraflow` (system user, no sudo, no login shell) |
| App folder | `/home/coraflow/relay` (a fresh Laravel app with `laravel/reverb`, `.env` mode 600) |
| Listens on | `127.0.0.1:8090` (loopback only; no inbound port is opened) |
| Units | `coraflow-reverb.service`, `coraflow-cloudflared.service` |
| Tunnel | `coraflow-api`, config and credentials in `/etc/cloudflared-coraflow/`, metrics `127.0.0.1:20250` |
| Public name | `https://api.coracoraresorts.com`: `/app/*`, `/apps/*`, `/up`; everything else answers 404 |
| Health | `GET /up` answers `200 {"health":"OK"}` |

## Files in this folder

| File | Purpose |
|---|---|
| `install.sh` | Idempotent installer: user, Composer, Laravel + Reverb app, `.env` with generated secrets, checks. `--check`, `--create-user-only`, `--install-unit`, `--rotate-secret`. |
| `reverb.env.example` | Template for the relay's `.env`. Placeholders only. |
| `coraflow-reverb.service` | Runs `php artisan reverb:start --host=127.0.0.1 --port=8090` as `coraflow`. |
| `coraflow-cloudflared.service` | Runs the second cloudflared with its own config. |
| `cloudflared-config.example.yml` | Tunnel config template (ingress for `/app`, `/apps`, `/up`, then 404). |
| `healthcheck.sh` | Read-only health check, with optional tunnel, public-name and trigger checks; `--public-only` for runs away from the VPS. |
| `verify-trigger.mjs` | Signs and posts a test event like the portal does; `--listen` subscribes and shows what arrives. |
| `verify-trigger.test.mjs` | Unit tests for the signing code: `node --test infra/relay/verify-trigger.test.mjs`. |
| `INSTALL-LOG.md`, `TUNNEL-LOG.md` | Written later by tasks F-INF-02 and F-INF-03 (what was done on the VPS). Not part of this task. |

## Facts this runbook relies on

Checked on 2026-11-22 against Laravel Reverb 1.14.0 (its source and a real install on Laravel 13.43, built
with `install.sh` on a workstation), and against the VPS probe in `docs/research/vps-probe.md`.

- **Paths.** WebSocket `GET /app/{key}`, events `POST /apps/{id}/events`, health `GET /up` (answers
  `{"health":"OK"}`). Other `/apps/{id}/...` routes exist (channel lists, connection counts, user
  termination); all need a valid signature, so publishing the whole `/apps/` prefix is safe.
- **Settings and their environment keys** (read in `config/reverb.php`; `install.sh` stops if a future Reverb
  stops reading one of them): `REVERB_APP_PING_INTERVAL`, `REVERB_APP_ACTIVITY_TIMEOUT`,
  `REVERB_APP_ACCEPT_CLIENT_EVENTS_FROM` (`all`, `members` or `none`; anything else rejects client events
  with error 4301, which is what `none` does, tested), `REVERB_SERVER_HOST`, `REVERB_SERVER_PORT`,
  `REVERB_MAX_REQUEST_SIZE` and `REVERB_APP_MAX_MESSAGE_SIZE` (both 10 000 bytes by default, left alone; a
  larger POST gets HTTP 413, tested). **Allowed origins have no environment key**: they are fixed to `['*']` in
  the published config, which is what we want.
- **Why the ping interval is 30.** Reverb checks its connections on a fixed 60 second timer and pings those
  quiet for at least `ping_interval`. With the default of 60 a connection can stay silent for 120 seconds, and
  Cloudflare closes a WebSocket that is silent for 100. With 30, a ping goes out on every tick (tested: pings
  arrived exactly 60 seconds apart). Phones also ping on their own after the 30 second activity timeout.
- **Clock.** Reverb accepts a signed request only if its timestamp is within 600 seconds of the VPS clock.
- **No database.** `SESSION_DRIVER=array`, `CACHE_STORE=file`, `QUEUE_CONNECTION=sync`. The VPS has no
  `pdo_sqlite`, and the MySQL there is Project E's. Nothing in the relay touches a database.
- **Capacity.** Without the `ev`/`uv` PHP extensions Reverb uses `stream_select`, which stops at about 1 000
  connections per process. That is ample for the resort's staff and is the known ceiling. The unit sets
  `LimitNOFILE=65536` because systemd's default soft limit here is 1 024.
- **PHP.** The system PHP 8.3.6 on the VPS is used as it is; no static PHP build is needed (it is above the 8.2
  floor). Composer comes from `composer.phar` in `/home/coraflow/bin`, fetched by `install.sh`.
- **systemd.** Both units pass `systemd-analyze verify` on systemd 255 (the version on the VPS), run from
  Ubuntu 24.04 under WSL on the build machine with the program paths replaced by `/usr/bin/true`. The sandbox
  settings were also tried through a transient unit (loopback listen, name lookup, write only inside
  `ReadWritePaths`, open-files limit). Starting the real units has to wait for the VPS.

Not verified yet (it needs the VPS): creating the user and switching to it with `runuser`, how long the
git-based Composer run takes there, starting the real units under their sandbox with the system PHP, and
everything that involves Cloudflare. Everything else above was run on a workstation.

## 1. Install the relay app (task F-INF-02)

Everything runs as `root` over SSH (the VPS only has a root login). In the commands below, `$VPS` stands for
your SSH command; the key and address are kept by the orchestrator and are not in this repo:

```sh
VPS="ssh -o BatchMode=yes -o IdentitiesOnly=yes -i <key-file> root@<vps-address>"
```

1. **Record the before-state** (so that "nothing of Project E changed" can be shown afterwards): `ss -ltn`, the
   names and statuses from `pm2 jlist`, `systemctl is-active cloudflared`, and a `curl` of Project E's health
   URL. Also run the pre-flight, which changes nothing:
   ```sh
   $VPS 'bash -s -- --check' < infra/relay/install.sh
   ```
   It checks PHP (8.2 or newer), the extensions Laravel needs, `git`, `curl`, `openssl`, and that the port is
   free. If 8090 is taken it stops; choose the next free port, run every later step with `RELAY_PORT=<port>`,
   write the port in `INSTALL-LOG.md`, and see "Changing the port" below.
2. **Create the user** (a system user with no sudo and no login shell; the script refuses to adopt an existing
   `/home/coraflow` that has no matching user):
   ```sh
   $VPS 'bash -s -- --create-user-only' < infra/relay/install.sh
   ```
3. **Upload this folder** to `/root/coraflow-kit` (nothing is written anywhere else). The kit stays owned by
   root and outside `/home/coraflow` on purpose: root runs these scripts, so the unprivileged `coraflow` account
   (whose Composer package scripts run during the install) must not be able to change or swap them. Do not
   `chown` it to `coraflow`.
   ```sh
   tar -C infra/relay -czf - install.sh reverb.env.example coraflow-reverb.service coraflow-cloudflared.service \
     cloudflared-config.example.yml healthcheck.sh verify-trigger.mjs \
     | $VPS 'install -d -m 700 -o root -g root /root/coraflow-kit && tar -xzf - -C /root/coraflow-kit --no-same-owner --no-same-permissions'
   ```
   The kit is needed again for the tunnel (section 2), the health check and secret rotation. Once task F-INF-03
   is done it may be deleted (`rm -rf /root/coraflow-kit`) and uploaded again the same way when needed.
4. **Install.** This downloads Composer (checksum verified), creates the Laravel app, adds Reverb, writes the
   `.env` with a generated app id, key and secret, checks the settings that matter, and installs and starts
   `coraflow-reverb.service`. It takes several minutes: the VPS has neither the PHP zip extension nor `unzip`,
   so Composer clones each package with `git`.
   ```sh
   $VPS 'bash /root/coraflow-kit/install.sh --install-unit'
   ```
   The `--install-unit` step copies `coraflow-reverb.service` to `/etc/systemd/system/`, runs
   `systemctl daemon-reload` (re-reads unit files, restarts nothing), then `enable` and `start` for that one unit.
   You can leave the flag off and do these four commands by hand.
5. **Check.**
   ```sh
   $VPS 'bash /root/coraflow-kit/healthcheck.sh --trigger'
   ```
   All lines must say `ok`. `--trigger` signs and posts a real test event and sees it arrive on a subscribed
   socket. To see the individual messages: `node /root/coraflow-kit/verify-trigger.mjs --env-file /home/coraflow/relay/.env --listen`.
6. **Hand over.** The app id and key are printed by `install.sh`: put them in `INSTALL-LOG.md`. The secret is
   not printed and must not be logged. Read it from `/home/coraflow/relay/.env` (`REVERB_APP_SECRET`) and give
   it to the orchestrator out of band for the portal's `.env`. The portal needs these four settings:
   `CORAFLOW_RELAY_HOST=api.coracoraresorts.com`, `CORAFLOW_RELAY_APP_ID`, `CORAFLOW_RELAY_KEY`,
   `CORAFLOW_RELAY_SECRET`.

Running `install.sh` again is safe: it keeps the existing secrets and `.env` values, keeps the port the relay
already uses (unless `RELAY_PORT` is set), skips whatever is already installed, and puts the managed settings
back to the template's values. Re-run it after any change to the settings, and after upgrading Reverb, so that
the effective-settings check runs again. Reverb reads its `.env` only when it starts, so a change to the `.env`
takes effect only after `systemctl restart coraflow-reverb`. With `--install-unit`, `install.sh` does that
restart itself when the run changed the `.env` or the unit file; without it, it prints a warning if the running
relay still has the old values.

If Composer cannot finish on the VPS, build the app on a workstation instead (PHP 8.3):
`composer create-project laravel/laravel relay --no-dev --no-scripts`, `composer require laravel/reverb --update-no-dev`,
publish the config with `php artisan vendor:publish --provider="Laravel\Reverb\ReverbServiceProvider" --tag=reverb-config`,
tar the folder, unpack it as `/home/coraflow/relay` owned by `coraflow`, check `vendor/` for platform-specific
files, then run `install.sh` as above: it sees the app, writes the `.env` and runs its checks.

## 2. Tunnel and DNS (task F-INF-03)

Never run `cloudflared service install`, and do not touch `/etc/cloudflared/` or `cloudflared.service`.
The existing origin certificate is only read.

```sh
install -d -m 700 /etc/cloudflared-coraflow
# 1. Create the tunnel. The credentials file goes into our folder, not the default one.
cloudflared tunnel create --credentials-file /etc/cloudflared-coraflow/coraflow-api.json coraflow-api
# 2. Write the config from the template: put the printed tunnel id in place of TUNNEL-ID-PLACEHOLDER,
#    and the port from INSTALL-LOG.md in the three service lines if it is not 8090.
install -m 600 /root/coraflow-kit/cloudflared-config.example.yml /etc/cloudflared-coraflow/config.yml
sed -i 's/TUNNEL-ID-PLACEHOLDER/<tunnel-id>/' /etc/cloudflared-coraflow/config.yml
cloudflared --config /etc/cloudflared-coraflow/config.yml tunnel ingress validate
# 3. Install and start the unit (it passes --config and --metrics explicitly).
install -m 644 /root/coraflow-kit/coraflow-cloudflared.service /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now coraflow-cloudflared
# 4. Only now create the DNS record (one proxied CNAME for that single name; it fails rather than overwrites).
#    --config keeps cloudflared from reading the other tunnel's config.
cloudflared --config /etc/cloudflared-coraflow/config.yml tunnel route dns coraflow-api api.coracoraresorts.com
```

Then check on the VPS with `bash /root/coraflow-kit/healthcheck.sh --tunnel --public`. Away from the VPS (a
laptop on the resort network, and a laptop or hotspot on mobile data), run from a checkout of this repo:

```sh
bash infra/relay/healthcheck.sh --public-only                     # public-name checks only; exit 0 when all pass
```

`--public-only` leaves out the VPS-only checks (unit state, loopback `/up`, listener, open-files limit), which
would always fail on a laptop. Expected: `/up` answers 200, `/`, `/other` and `/apps` answer 404. Then the
WebSocket: it must stay open for five minutes with no events, and the run passes only if the subscription was
confirmed and at least one ping from the relay arrived (a socket that never connects, never subscribes or sees no
ping in 120 seconds or more is a FAIL):

```sh
node infra/relay/verify-trigger.mjs --env-file <relay.env copy> --url https://api.coracoraresorts.com --listen --no-send --seconds 300
```

and an event posted with the same script through the public name (`--listen` without `--no-send`) arrives on a
subscribed socket. The env-file copy holds the secret: keep it out of the repo and delete it afterwards.

Two things outside the VPS decide whether this works for phones:

- **The resort's own DNS** answers every `coracoraresorts.com` name with one fixed address that is not
  Cloudflare's, so on resort Wi-Fi `api.coracoraresorts.com` will not reach the relay until the owner or IT adds
  a record or an exception for that one name. On mobile data it works as soon as the DNS record exists. Always
  test and report both paths separately.
- **Cloudflare security rules** may challenge or block the WebSocket or the portal's signed POST (the portal
  posts from a shared host). If so, add a skip rule limited to the host `api.coracoraresorts.com` (needs the
  owner's Cloudflare login) and describe it in `TUNNEL-LOG.md`.

## 3. Everyday commands

```sh
systemctl status coraflow-reverb coraflow-cloudflared          # state
systemctl stop coraflow-reverb                                 # stop (the apps fall back to the pulse)
systemctl start coraflow-reverb
systemctl restart coraflow-reverb                              # drops every open socket; the apps reconnect by themselves
journalctl -u coraflow-reverb -f                               # service output
journalctl -u coraflow-cloudflared -f                          # tunnel output
tail -f /home/coraflow/relay/storage/logs/laravel-$(date +%F).log   # Laravel log (warnings and errors only)
bash /root/coraflow-kit/healthcheck.sh --tunnel --public       # full health check
```

Stopping or restarting only ever involves these two units. The tunnel does not need a restart when Reverb
restarts.

### Rotate the app secret

The secret is used in two places and they must match: the relay's `.env` and the portal's
`CORAFLOW_RELAY_SECRET` (the portal signs both the event posts and the phones' channel subscriptions with it).
Do the three steps within a minute or two of each other. In between, posts fail with 401 and the apps use the
pulse, which is harmless.

1. `bash /root/coraflow-kit/install.sh --rotate-secret`. It writes a new secret to the `.env` (not printed) and
   keeps the old file as `.env.before-rotate.<time>`, mode 600.
2. Put the new secret in the portal's `.env` (`CORAFLOW_RELAY_SECRET`), handing it over out of band.
3. `systemctl restart coraflow-reverb`. Check with `healthcheck.sh --trigger`.
4. Delete the `.env.before-rotate.*` file.

### Changing the port

Change it in three places together: `--port=` in `/etc/systemd/system/coraflow-reverb.service` (or re-run
`install.sh --install-unit` with `RELAY_PORT=<port>`, which does it), `REVERB_SERVER_PORT` in the relay's `.env`
(`install.sh` writes it from `RELAY_PORT`), and the three `service:` lines in
`/etc/cloudflared-coraflow/config.yml`. Then `daemon-reload`, restart both units. A later `install.sh` run
without `RELAY_PORT` keeps whatever port the `.env` (or else the installed unit) already uses, so the port only
changes when you set `RELAY_PORT` on purpose. The pre-flight treats a busy port as the relay's own only when
`coraflow-reverb` is running and its installed unit uses that same port; anything else stops the run.

### Upgrading Reverb

Rarely needed. As root (the `coraflow` user has no login shell, so `runuser` runs the command as it):

```sh
cd /home/coraflow/relay && runuser -u coraflow -- env HOME=/home/coraflow COMPOSER_HOME=/home/coraflow/.composer \
  php /home/coraflow/bin/composer.phar update laravel/reverb --no-dev --no-interaction
```

Then run `install.sh` again (it re-checks the effective settings) and restart `coraflow-reverb`.

## 4. Rollback

Nothing here touches Project E, so rolling back never needs more than this:

1. In the portal, set `realtime.relay_enabled` to `0` (a system setting). The apps keep working through the
   pulse. Doing this first stops the portal posting to a relay that is about to go away.
2. On the VPS: `systemctl disable --now coraflow-cloudflared coraflow-reverb`.
3. Delete the DNS record for `api.coracoraresorts.com` (Cloudflare dashboard), then
   `cloudflared --config /etc/cloudflared-coraflow/config.yml tunnel delete coraflow-api` (`--config` keeps
   cloudflared from loading the other tunnel's default config).
4. Optionally remove the two unit files from `/etc/systemd/system/` and run `systemctl daemon-reload`.
   Leave `/home/coraflow` and `/etc/cloudflared-coraflow` in place; they do no harm.

To roll back only the Reverb install step (task F-INF-02): `systemctl disable --now coraflow-reverb`, remove its
unit file, `daemon-reload`, and leave `/home/coraflow` as it is.

## 5. Never

On this VPS, for this project, never:

- run `cloudflared service install` (it rewrites the existing tunnel's unit);
- edit `/etc/cloudflared/config.yml`, anything in `/root/.cloudflared/`, or `cloudflared.service`;
- restart, reload or stop `cloudflared.service` (that cuts Project E's tunnel), or upgrade the `cloudflared`
  program (an upgrade restarts it);
- edit, reload or restart nginx, or touch its vhost files;
- run any state-changing pm2 command, or touch the pm2 app `mycoracora` or `pm2-root.service`
  (`pm2 save`, `pm2 resurrect`, `pm2 startup` and `pm2 kill` all rewrite or stop Project E);
- use `apt` to install or upgrade anything, change the firewall, or reboot the machine (a reboot is already
  pending and would restart Project E; that decision belongs to the owner);
- let the relay listen on anything but `127.0.0.1`, or open an inbound port for it;
- put the app secret in git, a log, a chat message or a command line. It lives in two `.env` files only.

## 6. Troubleshooting

| Symptom | Likely cause and fix |
|---|---|
| `coraflow-reverb` fails with `status=226/NAMESPACE` | A folder in `ReadWritePaths=` is missing. Re-run `install.sh`; it recreates `storage/` and `bootstrap/cache/`. |
| "Address already in use" at start | The port is taken. Pick another (see "Changing the port"). |
| Posts from the portal get HTTP 401 | Wrong secret or app id in the portal, or a clock more than 10 minutes off on either side. |
| Posts get HTTP 413 | The request is over 10 000 bytes. The portal keeps every POST below 8 000. |
| Sockets drop after about 100 seconds | The ping interval is not 30. Run `install.sh` (it checks the effective value). Check nothing else sits in front of the tunnel. |
| Phones cannot connect on resort Wi-Fi but can on mobile data | The resort's DNS wildcard (see section 2). Needs a record or exception from the owner or IT. |
| `/up` works on the VPS but not on the public name | Check `coraflow-cloudflared` (`journalctl`, `healthcheck.sh --tunnel`), the ingress and the DNS record. |
| New connections stop near 1 000 | The `stream_select` ceiling. Not expected at this size; see "Capacity". |
| `install.sh` fails while fetching packages | Network. Run it again; it removes the unfinished `relay.new` folder and starts over. |
