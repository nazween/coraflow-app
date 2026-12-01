#!/usr/bin/env node
// CoraFlow relay check: sign and post a test "change" event the way the portal does, and
// (with --listen) subscribe to the private channel and show what arrives.
//
// No packages are needed: signing uses node:crypto, the POST uses fetch, and the subscriber speaks
// the Pusher WebSocket protocol itself through Node's built-in WebSocket (Node 22 or newer; the VPS
// has 22). Posting alone works on Node 18 or newer.
//
// The signature is the one the portal's RelayClient makes (task F-BE-06):
//   POST /apps/{id}/events?auth_key=..&auth_timestamp=..&auth_version=1.0&body_md5=..&auth_signature=..
//   auth_signature = HMAC-SHA256(app secret, "POST\n/apps/{id}/events\n" + sorted "k=v" pairs joined by "&")
// Body: {"name":"change","channels":["private-user.X"],"data":"<json string>"}
// Data: {"version":N,"spread":S,"notices":[{"module","entity","id","action"}]}
//
// Examples
//   On the VPS, post once and listen for it (reads the app id, key and secret from the relay's .env):
//     node verify-trigger.mjs --env-file /home/coraflow/relay/.env --listen
//   Through the public name (what phones use):
//     node verify-trigger.mjs --env-file ./relay.env --url https://api.coracoraresorts.com --listen
//   Hold a socket open for 5 minutes with no events (proves the keep-alive pings work through Cloudflare),
//   then post from another terminal. It passes only if the subscription was confirmed and, for a run of
//   120 s or more, at least one ping arrived from the relay:
//     node verify-trigger.mjs --env-file ./relay.env --url https://api.coracoraresorts.com --listen --no-send --seconds 300
//
// The secret is read from the environment (RELAY_APP_SECRET or REVERB_APP_SECRET) or from --env-file.
// There is deliberately no --secret option: a command line shows up in process lists and shell history.
// The script never prints the secret.
//
// Exit codes: 0 ok, 1 the check failed, 2 bad usage or missing settings.

import { Buffer } from 'node:buffer';
import { createHash, createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const DEFAULT_URL = 'http://127.0.0.1:8090';
export const DEFAULT_CHANNEL = 'private-user.TEST0001';
export const EVENT_NAME = 'change';

// ---------------------------------------------------------------------------------------------
// Signing (pure functions, covered by verify-trigger.test.mjs)
// ---------------------------------------------------------------------------------------------

export function md5Hex(text) {
  return createHash('md5').update(text).digest('hex');
}

export function hmacHex(secret, text) {
  return createHmac('sha256', secret).update(text).digest('hex');
}

/** The JSON body of one events POST. `data` travels as a JSON string, as the Pusher API requires. */
export function buildEventBody({ channels, event, data }) {
  return JSON.stringify({ name: event, channels, data: JSON.stringify(data) });
}

/**
 * The full query string for a signed POST, ending with auth_signature.
 * The string that is signed is "POST\n<path>\n" followed by the four parameters sorted by name.
 */
export function signedQuery({ method = 'POST', path, key, secret, body, timestamp }) {
  const params = {
    auth_key: key,
    auth_timestamp: String(timestamp),
    auth_version: '1.0',
    body_md5: md5Hex(body),
  };
  const query = Object.keys(params)
    .sort()
    .map((name) => `${name}=${params[name]}`)
    .join('&');
  const signature = hmacHex(secret, `${method}\n${path}\n${query}`);
  return `${query}&auth_signature=${signature}`;
}

/** The auth value a client sends to subscribe to a private channel: "<key>:<HMAC of socket_id:channel>". */
export function channelAuth({ key, secret, socketId, channel }) {
  return `${key}:${hmacHex(secret, `${socketId}:${channel}`)}`;
}

/** The test payload: same shape as the portal's real events. */
export function buildTestData({ version, spread = 3, module = 'relay_check', entity = 'ping', id = null, action = 'tested' }) {
  return { version, spread, notices: [{ module, entity, id, action }] };
}

// ---------------------------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------------------------

export function parseEnvFile(text) {
  const values = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === '' || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq < 1) continue;
    const name = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    values[name] = value;
  }
  return values;
}

const NAMES = {
  appId: ['RELAY_APP_ID', 'REVERB_APP_ID', 'CORAFLOW_RELAY_APP_ID'],
  key: ['RELAY_APP_KEY', 'REVERB_APP_KEY', 'CORAFLOW_RELAY_KEY'],
  secret: ['RELAY_APP_SECRET', 'REVERB_APP_SECRET', 'CORAFLOW_RELAY_SECRET'],
};

function pick(names, ...sources) {
  for (const source of sources) {
    for (const name of names) {
      if (source[name]) return source[name];
    }
  }
  return '';
}

export function parseArgs(argv) {
  const options = {
    url: null,
    envFile: null,
    channel: DEFAULT_CHANNEL,
    listen: false,
    send: true,
    seconds: null,
    json: false,
    help: false,
    module: 'relay_check',
    entity: 'ping',
    id: null,
    action: 'tested',
    appId: null,
    key: null,
  };
  const needsValue = new Set(['--url', '--env-file', '--channel', '--seconds', '--module', '--entity', '--id', '--action', '--app-id', '--key']);
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') options.help = true;
    else if (arg === '--listen') options.listen = true;
    else if (arg === '--no-send') options.send = false;
    else if (arg === '--json') options.json = true;
    else if (needsValue.has(arg)) {
      const value = argv[i + 1];
      if (value === undefined || value.startsWith('--')) throw new UsageError(`${arg} needs a value`);
      i += 1;
      switch (arg) {
        case '--url': options.url = value; break;
        case '--env-file': options.envFile = value; break;
        case '--channel': options.channel = value; break;
        case '--seconds': options.seconds = Number(value); break;
        case '--module': options.module = value; break;
        case '--entity': options.entity = value; break;
        case '--id': options.id = /^\d+$/.test(value) ? Number(value) : value; break;
        case '--action': options.action = value; break;
        case '--app-id': options.appId = value; break;
        case '--key': options.key = value; break;
        default: break;
      }
    } else if (arg === '--secret') {
      throw new UsageError('there is no --secret option; use RELAY_APP_SECRET in the environment or --env-file');
    } else {
      throw new UsageError(`unknown option ${arg}`);
    }
  }
  if (options.seconds !== null && !(options.seconds > 0)) throw new UsageError('--seconds must be a positive number');
  if (!options.channel.startsWith('private-')) throw new UsageError('--channel must start with "private-" (the relay is used with private channels only)');
  if (!options.send && !options.listen) throw new UsageError('--no-send only makes sense together with --listen');
  return options;
}

export class UsageError extends Error {}

export function resolveSettings(options, env, readFile = (path) => readFileSync(path, 'utf8')) {
  const fromFile = options.envFile ? parseEnvFile(readFile(options.envFile)) : {};
  const settings = {
    appId: options.appId || pick(NAMES.appId, env, fromFile),
    key: options.key || pick(NAMES.key, env, fromFile),
    secret: pick(NAMES.secret, env, fromFile),
  };
  let url = options.url;
  if (!url && fromFile.REVERB_SERVER_PORT) {
    url = `http://${fromFile.REVERB_SERVER_HOST || '127.0.0.1'}:${fromFile.REVERB_SERVER_PORT}`;
  }
  settings.url = (url || DEFAULT_URL).replace(/\/+$/, '');
  const missing = Object.entries({ 'app id': settings.appId, key: settings.key, secret: settings.secret })
    .filter(([, value]) => !value)
    .map(([name]) => name);
  if (missing.length > 0) {
    throw new UsageError(
      `missing ${missing.join(', ')}. Give them with --env-file, or as ${NAMES.appId[0]}, ${NAMES.key[0]} and ${NAMES.secret[0]} in the environment.`,
    );
  }
  return settings;
}

function mask(value) {
  return value.length <= 8 ? '****' : `${value.slice(0, 4)}...${value.slice(-4)}`;
}

// ---------------------------------------------------------------------------------------------
// Network
// ---------------------------------------------------------------------------------------------

export async function postEvent({ settings, channel, data, fetchImpl = fetch, now = () => Math.floor(Date.now() / 1000) }) {
  const path = `/apps/${settings.appId}/events`;
  const body = buildEventBody({ channels: [channel], event: EVENT_NAME, data });
  const query = signedQuery({ path, key: settings.key, secret: settings.secret, body, timestamp: now() });
  const started = Date.now();
  const response = await fetchImpl(`${settings.url}${path}?${query}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
    signal: AbortSignal.timeout(8000),
  });
  const text = (await response.text()).slice(0, 300);
  return { status: response.status, ok: response.ok, text, ms: Date.now() - started, bytes: Buffer.byteLength(body) };
}

export function socketUrl(settings) {
  const url = new URL(settings.url);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  url.pathname = `/app/${settings.key}`;
  url.search = 'protocol=7&client=coraflow-verify&version=1.0.0&flash=false';
  return url.toString();
}

function stamp() {
  return new Date().toISOString().slice(11, 23);
}

/**
 * A listen-only run at least this long must have seen a ping from the relay. Reverb pings quiet sockets on a
 * fixed 60 second timer, so a run of 120 s or more that saw none did not show the keep-alive working.
 */
export const PING_PROOF_SECONDS = 120;

/**
 * Subscribe (with a locally computed auth signature), optionally post, and wait. Resolves with a summary.
 * It passes only when the subscription was confirmed: a socket that never connected or never subscribed is a
 * failure, also in --no-send mode. `WebSocketImpl` is there for the tests.
 */
export function listen({ settings, options, data, say, WebSocketImpl = globalThis.WebSocket }) {
  return new Promise((resolve) => {
    if (typeof WebSocketImpl !== 'function') {
      resolve({ ok: false, error: 'this Node has no built-in WebSocket; use Node 22 or newer for --listen' });
      return;
    }
    const seconds = options.seconds ?? (options.send ? 20 : 60);
    const summary = { ok: false, subscribed: false, delivered: false, events: 0, pings: 0, posted: null, openSeconds: 0, socketErrors: 0 };
    const openedAt = Date.now();
    let finished = false;
    let socket;

    const finish = (ok, error) => {
      if (finished) return;
      finished = true;
      clearTimeout(deadline);
      summary.ok = ok;
      if (error) summary.error = error;
      summary.openSeconds = Math.round((Date.now() - openedAt) / 100) / 10;
      try { socket.close(1000, 'done'); } catch { /* already closed */ }
      resolve(summary);
    };

    const deadline = setTimeout(() => {
      if (!summary.subscribed) {
        finish(false, `the socket never connected or subscribed within ${seconds} s${summary.socketErrors > 0 ? ' (socket error)' : ''}`);
      } else if (options.send) {
        finish(false, `nothing arrived within ${seconds} s`);
      } else if (seconds >= PING_PROOF_SECONDS && summary.pings === 0) {
        finish(false, `no ping arrived from the relay in ${seconds} s, so the keep-alive was not shown (check ping_interval)`);
      } else {
        if (summary.pings === 0) say(`note: no ping in ${seconds} s; run ${PING_PROOF_SECONDS} s or longer to see the relay's keep-alive pings`);
        finish(true);
      }
    }, seconds * 1000);

    try {
      socket = new WebSocketImpl(socketUrl(settings));
    } catch (error) {
      finish(false, `could not open the socket: ${error.message}`);
      return;
    }

    socket.addEventListener('open', () => say(`socket open (${new URL(settings.url).host})`));
    socket.addEventListener('error', () => {
      summary.socketErrors += 1;
      say('socket error');
    });
    socket.addEventListener('close', (event) => {
      if (!finished) finish(false, `socket closed by the other side after ${Math.round((Date.now() - openedAt) / 1000)} s (code ${event.code}${event.reason ? `, ${event.reason}` : ''})`);
    });

    socket.addEventListener('message', async (message) => {
      let frame;
      try {
        frame = JSON.parse(String(message.data));
      } catch {
        say(`unreadable frame: ${String(message.data).slice(0, 120)}`);
        return;
      }
      const payload = typeof frame.data === 'string' ? safeJson(frame.data) : frame.data;
      switch (frame.event) {
        case 'pusher:connection_established': {
          say(`connected, socket ${payload.socket_id}, activity timeout ${payload.activity_timeout} s`);
          const auth = channelAuth({ key: settings.key, secret: settings.secret, socketId: payload.socket_id, channel: options.channel });
          socket.send(JSON.stringify({ event: 'pusher:subscribe', data: { auth, channel: options.channel } }));
          break;
        }
        case 'pusher_internal:subscription_succeeded': {
          summary.subscribed = true;
          say(`subscribed to ${frame.channel}`);
          if (options.send) {
            try {
              const result = await postEvent({ settings, channel: options.channel, data });
              summary.posted = result.status;
              say(`posted: HTTP ${result.status} in ${result.ms} ms (${result.bytes} bytes) ${result.text}`);
              if (!result.ok) finish(false, `the relay refused the event (HTTP ${result.status})`);
            } catch (error) {
              finish(false, `the post failed: ${error.message}`);
            }
          }
          break;
        }
        case 'pusher:ping':
          summary.pings += 1;
          say('ping from the relay, answering');
          socket.send(JSON.stringify({ event: 'pusher:pong', data: {} }));
          break;
        case 'pusher:pong':
          break;
        case 'pusher:error':
          say(`error from the relay: ${JSON.stringify(payload)}`);
          finish(false, `the relay sent an error: ${JSON.stringify(payload)}`);
          break;
        default: {
          summary.events += 1;
          say(`event ${frame.event} on ${frame.channel}: ${JSON.stringify(payload)}`);
          if (frame.event === EVENT_NAME && frame.channel === options.channel && payload && payload.version === data.version) {
            summary.delivered = true;
            if (options.send) finish(true);
          }
        }
      }
    });
  });
}

function safeJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

// ---------------------------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------------------------

const HELP = `Usage: node verify-trigger.mjs [options]

  --env-file <path>   read REVERB_APP_ID / REVERB_APP_KEY / REVERB_APP_SECRET (or the portal's
                      CORAFLOW_RELAY_* names) from a .env file; also supplies the local address
  --url <base>        relay base URL (default: from the env file's REVERB_SERVER_*, else ${DEFAULT_URL})
  --channel <name>    private channel (default ${DEFAULT_CHANNEL})
  --listen            subscribe first, post the test event, and wait for it to arrive
  --no-send           with --listen: do not post, only listen (and keep the socket open). Passes only
                      if the subscription was confirmed and, for ${PING_PROOF_SECONDS} s or more, at least
                      one ping arrived from the relay
  --seconds <n>       how long to wait (default 20 with posting, 60 with --no-send)
  --module/--entity/--id/--action   fields of the test notice (default relay_check / ping / null / tested)
  --app-id / --key    override the app id or key
  --json              print one JSON line at the end
  -h, --help          this text

The secret comes from RELAY_APP_SECRET or REVERB_APP_SECRET in the environment, or from --env-file.
Exit codes: 0 ok, 1 failed, 2 bad usage.`;

export async function main(argv, env = process.env, out = (text) => console.log(text)) {
  let options;
  let settings;
  try {
    options = parseArgs(argv);
    if (options.help) {
      out(HELP);
      return 0;
    }
    settings = resolveSettings(options, env);
  } catch (error) {
    if (error instanceof UsageError || error.code === 'ENOENT') {
      out(`error: ${error.message}`);
      out('try --help');
      return 2;
    }
    throw error;
  }

  const say = (text) => out(`${stamp()}  ${text}`);
  const data = buildTestData({ version: Math.floor(Date.now() / 1000), module: options.module, entity: options.entity, id: options.id, action: options.action });
  say(`relay ${settings.url}, app ${settings.appId}, key ${mask(settings.key)}, channel ${options.channel}`);

  let result;
  if (options.listen) {
    result = await listen({ settings, options, data, say });
    result.mode = 'listen';
  } else {
    try {
      const post = await postEvent({ settings, channel: options.channel, data });
      say(`posted: HTTP ${post.status} in ${post.ms} ms (${post.bytes} bytes) ${post.text}`);
      result = { ok: post.ok, posted: post.status, mode: 'post' };
      if (!post.ok) result.error = `the relay refused the event (HTTP ${post.status})`;
    } catch (error) {
      result = { ok: false, mode: 'post', error: `the post failed: ${error.message}` };
    }
  }

  if (options.json) {
    out(JSON.stringify(result));
  } else if (result.ok) {
    if (result.mode === 'listen' && options.send) say('PASS: the event was signed, accepted and delivered to the subscriber');
    else if (result.mode === 'listen') say(`PASS: the socket stayed open for ${result.openSeconds} s (${result.pings} pings from the relay, ${result.events} events)`);
    else say('PASS: the relay accepted the signed event');
  } else {
    say(`FAIL: ${result.error}`);
  }
  return result.ok ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (error) => {
      console.error(`error: ${error.message}`);
      process.exit(1);
    },
  );
}
