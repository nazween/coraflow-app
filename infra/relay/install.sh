#!/usr/bin/env bash
# CoraFlow realtime relay: installer for the Laravel + laravel/reverb app.
#
# Run it as root on the relay VPS (or as the relay user once that user exists). It can be run again
# at any time: it only does what is missing and never replaces an existing secret.
#
#   install.sh [--check] [--create-user-only] [--install-unit] [--rotate-secret] [--help]
#
# What a normal run does, in order:
#   1. checks the machine (PHP, extensions, git, curl, openssl, the port) and changes nothing yet
#   2. creates the Linux user "coraflow" (system user, no sudo, no login shell) if it is missing
#   3. fetches composer.phar into /home/coraflow/bin and verifies its checksum
#   4. creates a fresh Laravel app in /home/coraflow/relay and adds laravel/reverb
#   5. writes /home/coraflow/relay/.env (mode 600) with a generated app id, key and secret
#   6. publishes config/reverb.php and checks that the settings really took effect
#   With --install-unit it also installs coraflow-reverb.service and starts it. That is the only
#   systemd change it can make, and only for its own unit.
#
# It never touches another user's files, other systemd units, nginx, pm2, cloudflared or the firewall,
# and it does not use apt. The secret is never printed.
#
# Settings (environment variables, all optional):
#   RELAY_PORT   port Reverb listens on, on 127.0.0.1. When it is not set, a re-run keeps the port the
#                relay already uses (REVERB_SERVER_PORT in its .env, else --port= in the installed unit);
#                a first install uses 8090. Set it only to choose or change the port.
#   PHP_BIN      the php to use (default: php from PATH)

set -Eeuo pipefail
umask 027

RELAY_USER="${RELAY_USER:-coraflow}"
RELAY_HOME="${RELAY_HOME:-/home/$RELAY_USER}"
RELAY_DIR="${RELAY_DIR:-$RELAY_HOME/relay}"
# RELAY_PORT is settled in resolve_port (it may come from an existing install).
RELAY_PORT_GIVEN=0
if [ -n "${RELAY_PORT:-}" ]; then RELAY_PORT_GIVEN=1; fi
RELAY_PORT="${RELAY_PORT:-}"
DEFAULT_PORT=8090
# Set to 1 by step_env when it really changed the .env (Reverb reads the .env only when it starts).
ENV_CHANGED=0
UNIT_RESTARTED=0
UNIT_NAME="coraflow-reverb.service"
UNIT_DEST="/etc/systemd/system/$UNIT_NAME"
COMPOSER_PHAR="$RELAY_HOME/bin/composer.phar"
ENV_FILE="$RELAY_DIR/.env"

SCRIPT_DIR=""
if [ -n "${BASH_SOURCE[0]:-}" ] && [ -f "${BASH_SOURCE[0]}" ]; then
  SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
fi

# Placeholder values in reverb.env.example. A value that is empty or starts with "replace-me" is
# treated as "not generated yet".
PLACEHOLDER_PREFIX="replace-me"

log()  { printf '[relay-install] %s\n' "$*"; }
warn() { printf '[relay-install] WARNING: %s\n' "$*" >&2; }
die()  { printf '[relay-install] ERROR: %s\n' "$*" >&2; exit 1; }

is_root() { [ "$(id -u)" -eq 0 ]; }

usage() {
  if [ -n "$SCRIPT_DIR" ]; then
    sed -n '2,/^$/p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
    return 0
  fi
  # Streamed on stdin (bash -s): there is no file to read the header from.
  cat <<'EOF_USAGE'
CoraFlow realtime relay installer. Run as root on the relay VPS.

  install.sh [--check] [--create-user-only] [--install-unit] [--rotate-secret] [--help]

  --check             check the machine (PHP, extensions, tools, the port); changes nothing
  --create-user-only  create the system user "coraflow" (no sudo, no login shell) and stop
  --install-unit      after installing, install and start coraflow-reverb.service
  --rotate-secret     write a new app secret to the relay's .env (not printed)

Settings: RELAY_PORT (default: the port of an existing install, else 8090), PHP_BIN.
Only --check and --create-user-only work on stdin; the rest needs the kit's files next to the script.
EOF_USAGE
}

# ---------------------------------------------------------------------------------------------
# Running commands as the relay user
# ---------------------------------------------------------------------------------------------

# Environment given to every command that runs as the relay user.
relay_env() {
  printf '%s\n' \
    "HOME=$RELAY_HOME" \
    "COMPOSER_HOME=$RELAY_HOME/.composer" \
    "COMPOSER_NO_INTERACTION=1" \
    "GIT_TERMINAL_PROMPT=0" \
    "PATH=$RELAY_HOME/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:$PATH"
}

# as_relay CMD...: run CMD as the relay user, from $RELAY_CWD (default: the relay user's home, so that a
# working directory the relay user cannot read, such as /root, never gets in the way).
# RELAY_TEST_AS_CURRENT_USER=1 is for tests on a workstation only: it runs the command as whoever is
# running this script.
as_relay() {
  local -a envs
  local cwd="${RELAY_CWD:-$RELAY_HOME}"
  mapfile -t envs < <(relay_env)
  if [ "${RELAY_TEST_AS_CURRENT_USER:-0}" = "1" ] || [ "$(id -un)" = "$RELAY_USER" ]; then
    ( cd "$cwd" && env "${envs[@]}" "$@" )
  elif is_root; then
    command -v runuser >/dev/null 2>&1 || die "runuser is missing; cannot switch to $RELAY_USER"
    ( cd "$cwd" && runuser -u "$RELAY_USER" -- env "${envs[@]}" "$@" )
  else
    die "run this script as root, or as $RELAY_USER"
  fi
}

# as_relay_in DIR CMD...: the same, from inside DIR.
as_relay_in() {
  local dir="$1"
  shift
  RELAY_CWD="$dir" as_relay "$@"
}

# ---------------------------------------------------------------------------------------------
# .env helpers (plain bash so that values with / + = need no escaping)
# ---------------------------------------------------------------------------------------------

# get_env FILE KEY: print the value of KEY (first match, surrounding quotes removed).
get_env() {
  local file="$1" key="$2" value
  [ -f "$file" ] || return 0
  value="$(sed -n "s/^${key}=//p" "$file" | head -n 1)"
  value="${value%\"}"
  value="${value#\"}"
  printf '%s' "$value"
}

# set_env FILE KEY VALUE: replace the KEY line, or append it. Keeps the file mode.
set_env() {
  local file="$1" key="$2" value="$3" tmp line found=0
  tmp="$(mktemp "${file}.XXXXXX")"
  while IFS= read -r line || [ -n "$line" ]; do
    case "$line" in
      "${key}="*)
        if [ "$found" -eq 0 ]; then
          printf '%s=%s\n' "$key" "$value" >>"$tmp"
          found=1
        fi
        ;;
      *) printf '%s\n' "$line" >>"$tmp" ;;
    esac
  done <"$file"
  if [ "$found" -eq 0 ]; then
    printf '%s=%s\n' "$key" "$value" >>"$tmp"
  fi
  chmod 600 "$tmp"
  mv -f "$tmp" "$file"
}

needs_value() {
  case "$1" in
    "" | "$PLACEHOLDER_PREFIX"*) return 0 ;;
    *) return 1 ;;
  esac
}

gen_app_id()   { printf '%d' $(( 0x$(openssl rand -hex 4) % 900000 + 100000 )); }
gen_key()      { openssl rand -hex 16; }
gen_secret()   { openssl rand -hex 32; }
gen_app_key()  { printf 'base64:%s' "$(openssl rand -base64 32)"; }

# ---------------------------------------------------------------------------------------------
# Steps
# ---------------------------------------------------------------------------------------------

need_cmd() {
  command -v "$1" >/dev/null 2>&1 || die "'$1' is not installed (this script does not install packages)"
}

require_companion() {
  [ -n "$SCRIPT_DIR" ] || die "run this script from a file, not from stdin (it needs the files next to it)"
  [ -f "$SCRIPT_DIR/$1" ] || die "missing $1 next to install.sh"
}

port_in_use() {
  command -v ss >/dev/null 2>&1 || return 1
  ss -ltnH "sport = :$1" 2>/dev/null | grep -q .
}

# The --port= of the installed unit file, or nothing.
unit_port() {
  [ -f "$UNIT_DEST" ] || return 0
  sed -n 's/.*--port=\([0-9][0-9]*\).*/\1/p' "$UNIT_DEST" | head -n 1
}

# Settle RELAY_PORT: the environment, then the existing .env, then the installed unit, then 8090.
# Without this a re-run would quietly move a relay that runs on another port back to 8090.
resolve_port() {
  local existing=""
  if [ "$RELAY_PORT_GIVEN" -eq 1 ]; then
    if [ -r "$ENV_FILE" ]; then existing="$(get_env "$ENV_FILE" REVERB_SERVER_PORT)"; fi
    if [ -n "$existing" ] && [ "$existing" != "$RELAY_PORT" ]; then
      log "RELAY_PORT=$RELAY_PORT replaces the port in $ENV_FILE ($existing)"
    fi
    return 0
  fi
  if [ -r "$ENV_FILE" ]; then
    existing="$(get_env "$ENV_FILE" REVERB_SERVER_PORT)"
  elif [ -e "$ENV_FILE" ]; then
    die "cannot read $ENV_FILE to find the relay's current port; run as root, or set RELAY_PORT"
  fi
  if [ -n "$existing" ]; then
    RELAY_PORT="$existing"
    log "keeping the relay's current port $RELAY_PORT (from $ENV_FILE)"
    return 0
  fi
  existing="$(unit_port)"
  if [ -n "$existing" ]; then
    RELAY_PORT="$existing"
    log "keeping the relay's current port $RELAY_PORT (from $UNIT_DEST)"
    return 0
  fi
  RELAY_PORT="$DEFAULT_PORT"
}

step_preflight() {
  log "checking the machine"
  need_cmd git
  need_cmd curl
  need_cmd openssl
  need_cmd sha384sum
  need_cmd sed
  PHP_BIN="${PHP_BIN:-$(command -v php || true)}"
  [ -n "$PHP_BIN" ] || die "php is not installed"
  PHP_BIN="$(command -v "$PHP_BIN")" || die "php was not found at the path given in PHP_BIN"
  "$PHP_BIN" -r 'exit(PHP_VERSION_ID >= 80200 ? 0 : 1);' || die "PHP 8.2 or newer is needed; found $("$PHP_BIN" -r 'echo PHP_VERSION;')"
  if ! "$PHP_BIN" -r 'exit(PHP_VERSION_ID >= 80300 ? 0 : 1);'; then
    warn "PHP is older than 8.3, so Composer will pick Laravel 12 instead of the newest release"
  fi
  local missing
  missing="$("$PHP_BIN" -r '$m = []; foreach (["ctype","curl","dom","fileinfo","filter","hash","mbstring","openssl","session","tokenizer","xml"] as $e) { if (!extension_loaded($e)) { $m[] = $e; } } echo implode(" ", $m);')"
  [ -z "$missing" ] || die "PHP extensions missing: $missing (this script does not install packages)"
  if ! "$PHP_BIN" -r 'exit(extension_loaded("pcntl") ? 0 : 1);'; then
    warn "PHP extension pcntl is missing: Reverb will not shut down gracefully on SIGTERM"
  fi
  if ! is_root && [ "$(id -un)" != "$RELAY_USER" ] && [ "${RELAY_TEST_AS_CURRENT_USER:-0}" != "1" ]; then
    die "run this script as root, or as $RELAY_USER"
  fi
  if is_root; then
    need_cmd runuser
    need_cmd useradd
  fi
  case "$RELAY_PORT" in
    '' | *[!0-9]*) die "RELAY_PORT must be a number" ;;
  esac
  local port_note="port $RELAY_PORT is free"
  if port_in_use "$RELAY_PORT"; then
    # The port counts as ours only when our unit is running AND its installed file uses this very port.
    if command -v systemctl >/dev/null 2>&1 && systemctl is-active --quiet "$UNIT_NAME" 2>/dev/null \
      && [ "$(unit_port)" = "$RELAY_PORT" ]; then
      port_note="port $RELAY_PORT is in use by $UNIT_NAME itself (re-run)"
    else
      die "port $RELAY_PORT is already in use by something other than $UNIT_NAME. Pick the next free port above it with RELAY_PORT=... and record it in INSTALL-LOG.md"
    fi
  fi
  log "PHP $("$PHP_BIN" -r 'echo PHP_VERSION;') at $PHP_BIN, $port_note: ok"
}

step_user() {
  if [ "${RELAY_TEST_AS_CURRENT_USER:-0}" = "1" ]; then
    log "test mode: not creating a user; running as $(id -un)"
    mkdir -p "$RELAY_HOME"
    return 0
  fi
  if id -u "$RELAY_USER" >/dev/null 2>&1; then
    log "user $RELAY_USER exists"
    if id -nG "$RELAY_USER" | tr ' ' '\n' | grep -Eqx 'sudo|wheel|admin|root'; then
      die "user $RELAY_USER is in an admin group; it must have no sudo rights"
    fi
    return 0
  fi
  is_root || die "user $RELAY_USER does not exist; run as root once to create it"
  if [ -e "$RELAY_HOME" ]; then
    die "$RELAY_HOME exists but user $RELAY_USER does not; refusing to adopt a folder that is not ours"
  fi
  log "creating system user $RELAY_USER (no sudo, no login shell)"
  useradd --system --create-home --home-dir "$RELAY_HOME" --shell /usr/sbin/nologin \
    --user-group --comment "CoraFlow realtime relay" "$RELAY_USER"
  chmod 750 "$RELAY_HOME"
}

step_composer() {
  if [ -f "$COMPOSER_PHAR" ]; then
    log "composer.phar is already in $RELAY_HOME/bin"
    return 0
  fi
  log "fetching Composer into $RELAY_HOME/bin (checksum checked)"
  as_relay mkdir -p "$RELAY_HOME/bin" "$RELAY_HOME/.composer" "$RELAY_HOME/tmp"
  local tmp expected actual
  tmp="$(as_relay mktemp -d "$RELAY_HOME/tmp/composer-setup.XXXXXX")"
  expected="$(as_relay curl -fsSL --max-time 30 https://composer.github.io/installer.sig | tr -d '[:space:]')" \
    || die "could not download the Composer installer checksum"
  case "$expected" in
    *[!0-9a-f]* | '') die "could not read the Composer installer checksum" ;;
  esac
  [ "${#expected}" -eq 96 ] || die "the Composer installer checksum has the wrong length"
  as_relay curl -fsSL --max-time 90 -o "$tmp/composer-setup.php" https://getcomposer.org/installer
  actual="$(sha384sum "$tmp/composer-setup.php" | cut -d' ' -f1)"
  if [ "$actual" != "$expected" ]; then
    as_relay rm -rf "$tmp"
    die "the Composer installer does not match its published checksum; not running it"
  fi
  as_relay "$PHP_BIN" "$tmp/composer-setup.php" --quiet --install-dir="$RELAY_HOME/bin" --filename=composer.phar
  as_relay rm -rf "$tmp"
  as_relay "$PHP_BIN" "$COMPOSER_PHAR" --version --no-ansi
}

composer_run() {
  # composer_run DIR ARGS...
  local dir="$1"
  shift
  as_relay_in "$dir" "$PHP_BIN" "$COMPOSER_PHAR" "$@" --no-interaction --no-ansi --no-progress
}

step_app() {
  if [ -f "$RELAY_DIR/artisan" ]; then
    log "the Laravel app already exists in $RELAY_DIR"
    return 0
  fi
  if [ -e "$RELAY_DIR" ] && [ -n "$(ls -A "$RELAY_DIR" 2>/dev/null)" ]; then
    die "$RELAY_DIR exists and is not empty, but it is not a Laravel app; refusing to touch it"
  fi
  local staging="$RELAY_HOME/relay.new"
  if [ -e "$staging" ]; then
    log "removing the leftovers of an earlier, unfinished run ($staging)"
    as_relay rm -rf "$staging"
  fi
  log "creating a fresh Laravel app (this fetches packages and can take several minutes; without the PHP"
  log "zip extension Composer clones them with git instead, which is slower but works)"
  # --no-scripts: the skeleton's post-create scripts try to migrate a SQLite database, which is not used here.
  # --no-dev: no test tools on the server.
  composer_run "$RELAY_HOME" create-project laravel/laravel relay.new --no-dev --no-scripts --prefer-dist
  if [ -d "$RELAY_DIR" ]; then
    as_relay rmdir "$RELAY_DIR"
  fi
  as_relay mv "$staging" "$RELAY_DIR"
}

# Make the .env: copy the template once, generate what is missing, put the managed settings back.
step_env() {
  require_companion reverb.env.example
  local template="$SCRIPT_DIR/reverb.env.example" created=0 key value before=""
  if [ -f "$ENV_FILE" ]; then before="$(cksum <"$ENV_FILE")"; fi
  if [ ! -f "$ENV_FILE" ]; then
    log "writing $ENV_FILE (mode 600)"
    ( umask 077; cp "$template" "$ENV_FILE" )
    created=1
  else
    log "$ENV_FILE exists: keeping its secrets, restoring the managed settings"
  fi
  chmod 600 "$ENV_FILE"

  value="$(get_env "$ENV_FILE" APP_KEY)"
  if needs_value "$value"; then set_env "$ENV_FILE" APP_KEY "$(gen_app_key)"; fi
  value="$(get_env "$ENV_FILE" REVERB_APP_ID)"
  if needs_value "$value"; then set_env "$ENV_FILE" REVERB_APP_ID "$(gen_app_id)"; fi
  value="$(get_env "$ENV_FILE" REVERB_APP_KEY)"
  if needs_value "$value"; then set_env "$ENV_FILE" REVERB_APP_KEY "$(gen_key)"; fi
  value="$(get_env "$ENV_FILE" REVERB_APP_SECRET)"
  if needs_value "$value"; then set_env "$ENV_FILE" REVERB_APP_SECRET "$(gen_secret)"; fi

  # Settings the relay depends on. They are put back to the template's values on every run.
  for key in APP_ENV APP_DEBUG LOG_CHANNEL LOG_LEVEL LOG_DAILY_DAYS SESSION_DRIVER CACHE_STORE \
             QUEUE_CONNECTION BROADCAST_CONNECTION REVERB_HOST REVERB_PORT REVERB_SCHEME \
             REVERB_SERVER_HOST REVERB_APP_PING_INTERVAL REVERB_APP_ACTIVITY_TIMEOUT \
             REVERB_APP_ACCEPT_CLIENT_EVENTS_FROM; do
    value="$(get_env "$template" "$key")"
    [ -n "$value" ] || die "reverb.env.example has no value for $key"
    set_env "$ENV_FILE" "$key" "$value"
  done
  set_env "$ENV_FILE" REVERB_SERVER_PORT "$RELAY_PORT"
  set_env "$ENV_FILE" APP_URL "http://127.0.0.1:$RELAY_PORT"

  if is_root && [ "${RELAY_TEST_AS_CURRENT_USER:-0}" != "1" ]; then
    chown "$RELAY_USER:$RELAY_USER" "$ENV_FILE"
  fi
  if [ "$created" -eq 1 ]; then
    log "generated the app id, app key, app secret and APP_KEY (the secret is not printed)"
  fi
  if [ "$(cksum <"$ENV_FILE")" != "$before" ]; then
    ENV_CHANGED=1
    if [ "$created" -eq 0 ]; then log "$ENV_FILE changed"; fi
  fi
}

step_reverb() {
  if [ -d "$RELAY_DIR/vendor/laravel/reverb" ]; then
    log "laravel/reverb is already installed"
  else
    log "adding laravel/reverb"
    # --update-no-dev: do not pull the skeleton's test tools in now. The skeleton's scripts run here
    # (package discovery), which is why the .env has to exist before this step.
    composer_run "$RELAY_DIR" require laravel/reverb --update-no-dev
  fi
  if [ ! -f "$RELAY_DIR/config/reverb.php" ]; then
    log "publishing config/reverb.php"
    as_relay_in "$RELAY_DIR" "$PHP_BIN" artisan vendor:publish \
      --provider='Laravel\Reverb\ReverbServiceProvider' --tag=reverb-config --no-interaction
  fi
  as_relay_in "$RELAY_DIR" "$PHP_BIN" "$COMPOSER_PHAR" dump-autoload --optimize --no-dev --no-interaction --no-ansi >/dev/null
  as_relay mkdir -p "$RELAY_DIR/storage/logs" "$RELAY_DIR/storage/framework/cache/data" \
    "$RELAY_DIR/storage/framework/sessions" "$RELAY_DIR/storage/framework/views" "$RELAY_DIR/bootstrap/cache"
}

# Prove that the settings that matter are what the running app will see. Prints no secret.
step_verify() {
  local cfg="$RELAY_DIR/config/reverb.php" k
  # If a future Reverb renames one of these keys, stop here rather than run with a silent default.
  for k in REVERB_APP_PING_INTERVAL REVERB_APP_ACTIVITY_TIMEOUT REVERB_APP_ACCEPT_CLIENT_EVENTS_FROM \
           REVERB_SERVER_HOST REVERB_SERVER_PORT; do
    grep -q "$k" "$cfg" || die "config/reverb.php of the installed Reverb no longer reads $k; update reverb.env.example and install.sh"
  done
  local check
  IFS= read -r -d '' check <<'PHP' || true
require 'vendor/autoload.php';
$app = require 'bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();
$a = $app->make(Laravel\Reverb\Contracts\ApplicationProvider::class)->all()->first();
$s = config('reverb.servers.reverb');
$bad = [];
if ($a === null) { fwrite(STDERR, "no Reverb app is configured\n"); exit(1); }
if ($a->pingInterval() !== 30) { $bad[] = 'ping_interval'; }
if ($a->activityTimeout() !== 30) { $bad[] = 'activity_timeout'; }
if ($a->acceptClientEventsFrom() !== 'none') { $bad[] = 'accept_client_events_from'; }
if ($a->allowedOrigins() !== ['*']) { $bad[] = 'allowed_origins'; }
if ($a->maxMessageSize() !== 10000) { $bad[] = 'max_message_size'; }
if ((int) ($s['max_request_size'] ?? 0) !== 10000) { $bad[] = 'max_request_size'; }
if (($s['host'] ?? null) !== '127.0.0.1') { $bad[] = 'server host'; }
if ((string) ($s['port'] ?? '') !== (string) getenv('RELAY_EXPECT_PORT')) { $bad[] = 'server port'; }
if ($a->id() === '' || $a->key() === '' || $a->secret() === '') { $bad[] = 'app id/key/secret'; }
if (config('app.debug') !== false) { $bad[] = 'app.debug'; }
if ($bad) { fwrite(STDERR, 'wrong effective settings: ' . implode(', ', $bad) . PHP_EOL); exit(1); }
printf("effective settings ok: ping_interval=%d activity_timeout=%d accept_client_events_from=%s allowed_origins=* max_request_size=%d max_message_size=%d host=%s port=%s app_id=%s key=%s\n",
  $a->pingInterval(), $a->activityTimeout(), $a->acceptClientEventsFrom(), $s['max_request_size'], $a->maxMessageSize(), $s['host'], $s['port'], $a->id(), $a->key());
PHP
  as_relay_in "$RELAY_DIR" env RELAY_EXPECT_PORT="$RELAY_PORT" "$PHP_BIN" -r "$check"
}

step_unit() {
  is_root || die "--install-unit needs root"
  command -v systemctl >/dev/null 2>&1 || die "systemctl is not available"
  require_companion "$UNIT_NAME"
  if [ "$RELAY_USER" != "coraflow" ] || [ "$RELAY_DIR" != "/home/coraflow/relay" ]; then
    die "--install-unit only supports the default user and folder"
  fi
  local tmp changed=1
  tmp="$(mktemp)"
  sed "s/--port=8090/--port=$RELAY_PORT/" "$SCRIPT_DIR/$UNIT_NAME" >"$tmp"
  if [ -f "$UNIT_DEST" ] && cmp -s "$tmp" "$UNIT_DEST"; then
    changed=0
  fi
  if [ "$changed" -eq 1 ]; then
    log "installing $UNIT_DEST"
    install -m 0644 "$tmp" "$UNIT_DEST"
  else
    log "$UNIT_DEST is already up to date"
  fi
  rm -f "$tmp"
  # daemon-reload only re-reads unit files: it restarts nothing.
  systemctl daemon-reload
  systemctl enable "$UNIT_NAME"
  if systemctl is-active --quiet "$UNIT_NAME"; then
    # Reverb reads its .env only when it starts, so a changed .env needs a restart too.
    if [ "$changed" -eq 1 ] || [ "$ENV_CHANGED" -eq 1 ]; then
      log "the unit or the .env changed: restarting $UNIT_NAME only (open sockets reconnect by themselves)"
      systemctl restart "$UNIT_NAME"
      UNIT_RESTARTED=1
    fi
  else
    systemctl start "$UNIT_NAME"
    UNIT_RESTARTED=1
  fi
  sleep 2
  systemctl is-active --quiet "$UNIT_NAME" || die "$UNIT_NAME did not stay up; see: journalctl -u $UNIT_NAME -n 50 --no-pager"
  log "$UNIT_NAME is active and enabled"
}

step_rotate_secret() {
  [ -f "$ENV_FILE" ] || die "$ENV_FILE does not exist; run the installer first"
  local backup="$ENV_FILE.before-rotate.$(date +%Y%m%d%H%M%S)"
  ( umask 077; cp -p "$ENV_FILE" "$backup" )
  set_env "$ENV_FILE" REVERB_APP_SECRET "$(gen_secret)"
  if is_root && [ "${RELAY_TEST_AS_CURRENT_USER:-0}" != "1" ]; then
    chown "$RELAY_USER:$RELAY_USER" "$ENV_FILE" "$backup"
  fi
  log "a new app secret is in $ENV_FILE (not printed). The old .env is kept as $backup (mode 600)."
  log "Next, within a minute or two (as in README.md): 1) put the new secret in the portal's CORAFLOW_RELAY_SECRET,"
  log "2) restart the relay with 'systemctl restart $UNIT_NAME' (the running relay keeps the old secret until then;"
  log "this drops every open socket and the apps reconnect), 3) check with 'healthcheck.sh --trigger', 4) delete $backup."
}

print_summary() {
  local id key
  id="$(get_env "$ENV_FILE" REVERB_APP_ID)"
  key="$(get_env "$ENV_FILE" REVERB_APP_KEY)"
  cat <<EOF

[relay-install] done.
  app folder   $RELAY_DIR
  env file     $ENV_FILE (mode $(stat -c '%a' "$ENV_FILE" 2>/dev/null || echo '600'); holds the secret)
  listens on   127.0.0.1:$RELAY_PORT
  app id       $id
  app key      $key
  app secret   in $ENV_FILE (REVERB_APP_SECRET); hand it over out of band, never paste it into a log
Next:
  - start it:   install.sh --install-unit   (or see README.md)
  - check it:   healthcheck.sh
  Reverb reads the .env only when it starts: after any change to it, run 'systemctl restart $UNIT_NAME'.
EOF
  if [ "$ENV_CHANGED" -eq 1 ] && [ "$UNIT_RESTARTED" -eq 0 ] && command -v systemctl >/dev/null 2>&1 \
    && systemctl is-active --quiet "$UNIT_NAME" 2>/dev/null; then
    warn "the .env changed in this run and $UNIT_NAME is running with the old values: run 'systemctl restart $UNIT_NAME'"
  fi
}

main() {
  local mode="install" install_unit=0
  while [ $# -gt 0 ]; do
    case "$1" in
      --check) mode="check" ;;
      --create-user-only) mode="user" ;;
      --rotate-secret) mode="rotate" ;;
      --install-unit) install_unit=1 ;;
      -h | --help) usage; exit 0 ;;
      *) die "unknown option: $1 (try --help)" ;;
    esac
    shift
  done

  case "$mode" in
    check)
      resolve_port
      step_preflight
      log "check only: nothing was changed"
      ;;
    user)
      step_user
      ;;
    rotate)
      step_rotate_secret
      ;;
    install)
      require_companion reverb.env.example
      resolve_port
      step_preflight
      step_user
      step_composer
      step_app
      step_env
      step_reverb
      step_verify
      if [ "$install_unit" -eq 1 ]; then
        step_unit
      fi
      print_summary
      ;;
  esac
}

if [ "${BASH_SOURCE[0]:-$0}" = "$0" ]; then
  main "$@"
fi
