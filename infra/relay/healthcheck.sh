#!/usr/bin/env bash
# CoraFlow relay: health check. Read-only: it changes nothing and prints no secret.
#
#   healthcheck.sh [--port N] [--env-file PATH] [--tunnel] [--public [HOST]] [--trigger] [--help]
#   healthcheck.sh --public-only [HOST]
#
# Always checked (on the VPS; left out with --public-only):
#   - coraflow-reverb.service is active and enabled
#   - http://127.0.0.1:PORT/up answers 200 with {"health":"OK"}   (Reverb's health path in the installed version)
#   - the port listens on 127.0.0.1 only
#   - the running process has a sensible open-files limit
# Optional:
#   --tunnel          coraflow-cloudflared.service is active and its metrics port says it is ready
#   --public [HOST]   https://HOST/up answers 200, and / and an unknown path answer 404
#                     (HOST defaults to api.coracoraresorts.com). On the VPS, together with the
#                     local checks.
#   --public-only [HOST]  only the public-name checks, for runs away from the VPS: a laptop on the
#                     resort network and one on mobile data (the answers differ, see README.md). The
#                     VPS-only checks would fail there, so they are left out. Not combinable with
#                     --tunnel or --trigger.
#   --trigger         sign and post a test event and see it arrive on a subscribed socket
#                     (needs node 22+ and read access to the relay's .env, so run it as root or coraflow)
#
# Exit code: 0 when nothing failed (skipped checks do not count), 1 otherwise.
# Settings: RELAY_PORT, RELAY_ENV_FILE (default /home/coraflow/relay/.env).

set -u

ENV_FILE="${RELAY_ENV_FILE:-/home/coraflow/relay/.env}"
PORT="${RELAY_PORT:-}"
UNIT="coraflow-reverb.service"
TUNNEL_UNIT="coraflow-cloudflared.service"
TUNNEL_METRICS="127.0.0.1:20250"
CHECK_TUNNEL=0
CHECK_PUBLIC=0
CHECK_TRIGGER=0
PUBLIC_ONLY=0
PUBLIC_HOST="api.coracoraresorts.com"
HERE="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"

passes=0
fails=0
ok()   { passes=$((passes + 1)); printf 'ok    %s\n' "$*"; }
bad()  { fails=$((fails + 1)); printf 'FAIL  %s\n' "$*"; }
skip() { printf 'skip  %s\n' "$*"; }

usage() {
  sed -n '2,/^$/p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
}

while [ $# -gt 0 ]; do
  case "$1" in
    --port) PORT="${2:-}"; shift ;;
    --env-file) ENV_FILE="${2:-}"; shift ;;
    --tunnel) CHECK_TUNNEL=1 ;;
    --public)
      CHECK_PUBLIC=1
      if [ $# -gt 1 ] && [ "${2#--}" = "$2" ]; then PUBLIC_HOST="$2"; shift; fi
      ;;
    --public-only)
      CHECK_PUBLIC=1
      PUBLIC_ONLY=1
      if [ $# -gt 1 ] && [ "${2#--}" = "$2" ]; then PUBLIC_HOST="$2"; shift; fi
      ;;
    --trigger) CHECK_TRIGGER=1 ;;
    -h | --help) usage; exit 0 ;;
    *) printf 'unknown option: %s (try --help)\n' "$1" >&2; exit 2 ;;
  esac
  shift
done

if [ "$PUBLIC_ONLY" -eq 1 ] && { [ "$CHECK_TUNNEL" -eq 1 ] || [ "$CHECK_TRIGGER" -eq 1 ]; }; then
  printf -- '--public-only checks the public name only; --tunnel and --trigger need the VPS\n' >&2
  exit 2
fi

# The port: --port, then RELAY_PORT, then the relay's .env (only that one key is read), then 8090.
if [ -z "$PORT" ] && [ -r "$ENV_FILE" ]; then
  PORT="$(sed -n 's/^REVERB_SERVER_PORT=//p' "$ENV_FILE" | head -n 1 | tr -d '"[:space:]')"
fi
PORT="${PORT:-8090}"
case "$PORT" in
  '' | *[!0-9]*) printf 'the port must be a number\n' >&2; exit 2 ;;
esac

have() { command -v "$1" >/dev/null 2>&1; }

# http_get URL: fetches URL, sets HTTP_CODE and HTTP_BODY (code 000 when nothing answers). Returns 1 on no answer.
http_get() {
  local out
  out="$(curl -sS --noproxy '*' --max-time 8 -o - -w '\n%{http_code}' "$1" 2>/dev/null)" || { HTTP_CODE="000"; HTTP_BODY=""; return 1; }
  HTTP_CODE="${out##*$'\n'}"
  HTTP_BODY="${out%$'\n'*}"
  return 0
}

if ! have curl; then
  printf 'curl is needed\n' >&2
  exit 2
fi

if [ "$PUBLIC_ONLY" -eq 1 ]; then
  printf 'CoraFlow relay health check: public name %s only (VPS checks left out)\n' "$PUBLIC_HOST"
else
  printf 'CoraFlow relay health check (port %s)\n' "$PORT"
fi

# The checks that only make sense on the VPS itself. --public-only leaves them out.
vps_checks() {

# --- the service ------------------------------------------------------------------------------
if have systemctl && [ -d /run/systemd/system ]; then
  state="$(systemctl is-active "$UNIT" 2>/dev/null || true)"
  if [ "$state" = "active" ]; then ok "$UNIT is active"; else bad "$UNIT is '$state' (journalctl -u $UNIT -n 50 --no-pager)"; fi
  enabled="$(systemctl is-enabled "$UNIT" 2>/dev/null || true)"
  if [ "$enabled" = "enabled" ]; then ok "$UNIT is enabled (it comes back after a reboot)"; else bad "$UNIT is '$enabled', not enabled"; fi
else
  skip "systemd is not available here: unit state not checked"
fi

# --- /up on loopback --------------------------------------------------------------------------
if http_get "http://127.0.0.1:$PORT/up"; then
  if [ "$HTTP_CODE" = "200" ] && printf '%s' "$HTTP_BODY" | grep -q '"health"[[:space:]]*:[[:space:]]*"OK"'; then
    ok "http://127.0.0.1:$PORT/up answers 200 $HTTP_BODY"
  else
    bad "http://127.0.0.1:$PORT/up answered $HTTP_CODE (expected 200 with {\"health\":\"OK\"})"
  fi
else
  bad "nothing answers on http://127.0.0.1:$PORT/up"
fi

# --- listening on loopback only ---------------------------------------------------------------
if have ss; then
  listeners="$(ss -ltnH "sport = :$PORT" 2>/dev/null | awk '{print $4}')"
  if [ -z "$listeners" ]; then
    bad "nothing listens on port $PORT"
  elif printf '%s\n' "$listeners" | grep -Evq '^127\.0\.0\.1:'; then
    bad "port $PORT listens beyond loopback: $(printf '%s' "$listeners" | tr '\n' ' ')"
  else
    ok "port $PORT listens on 127.0.0.1 only"
  fi
else
  skip "ss is not available: listening address not checked"
fi

# --- open-files limit of the running process --------------------------------------------------
if have systemctl && [ -d /run/systemd/system ]; then
  pid="$(systemctl show -p MainPID --value "$UNIT" 2>/dev/null || true)"
  if [ -n "$pid" ] && [ "$pid" != "0" ] && [ -r "/proc/$pid/limits" ]; then
    soft="$(awk '/^Max open files/ {print $4}' "/proc/$pid/limits")"
    if [ "$soft" = "unlimited" ] || { [ -n "$soft" ] && [ "$soft" -ge 4096 ] 2>/dev/null; }; then
      ok "open-files limit of the relay process is $soft"
    else
      bad "open-files limit of the relay process is '${soft:-unknown}' (LimitNOFILE= missing from the unit?)"
    fi
  else
    skip "relay process id or its limits are not readable"
  fi
fi
}

if [ "$PUBLIC_ONLY" -eq 0 ]; then
  vps_checks
fi

# --- the tunnel -------------------------------------------------------------------------------
if [ "$CHECK_TUNNEL" -eq 1 ]; then
  if have systemctl && [ -d /run/systemd/system ]; then
    tstate="$(systemctl is-active "$TUNNEL_UNIT" 2>/dev/null || true)"
    if [ "$tstate" = "active" ]; then ok "$TUNNEL_UNIT is active"; else bad "$TUNNEL_UNIT is '$tstate'"; fi
  else
    skip "systemd is not available here: tunnel unit not checked"
  fi
  if http_get "http://$TUNNEL_METRICS/ready" && [ "$HTTP_CODE" = "200" ]; then
    ok "the tunnel reports ready ($TUNNEL_METRICS/ready)"
  else
    bad "the tunnel metrics port $TUNNEL_METRICS/ready did not answer 200 (got $HTTP_CODE)"
  fi
fi

# --- the public name --------------------------------------------------------------------------
if [ "$CHECK_PUBLIC" -eq 1 ]; then
  base="https://$PUBLIC_HOST"
  if http_get "$base/up" && [ "$HTTP_CODE" = "200" ] && printf '%s' "$HTTP_BODY" | grep -q '"health"'; then
    ok "$base/up answers 200"
  else
    bad "$base/up answered $HTTP_CODE (200 expected)"
  fi
  for path in / /other /apps; do
    http_get "$base$path" || true
    if [ "$HTTP_CODE" = "404" ]; then ok "$base$path answers 404 (not published)"; else bad "$base$path answered $HTTP_CODE (404 expected)"; fi
  done
fi

# --- a real trigger ---------------------------------------------------------------------------
if [ "$CHECK_TRIGGER" -eq 1 ]; then
  if ! have node; then
    skip "node is not installed: trigger check not run"
  elif [ ! -r "$ENV_FILE" ]; then
    bad "cannot read $ENV_FILE for the trigger check (run as root or the relay user)"
  elif node "$HERE/verify-trigger.mjs" --env-file "$ENV_FILE" --url "http://127.0.0.1:$PORT" --listen --seconds 15 >/dev/null 2>&1; then
    ok "a signed test event was accepted and delivered to a subscribed socket"
  else
    bad "the trigger check failed: run 'node $HERE/verify-trigger.mjs --env-file $ENV_FILE --listen' to see why"
  fi
fi

printf '%d ok, %d failed\n' "$passes" "$fails"
[ "$fails" -eq 0 ]
