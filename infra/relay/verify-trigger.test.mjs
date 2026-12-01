// Tests for verify-trigger.mjs. Run with: node --test infra/relay/verify-trigger.test.mjs
// No network and no relay are needed: the signing is checked against vectors published in the
// Pusher documentation, and against a re-implementation of what Reverb does when it verifies a request.
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { createHmac, createHash } from 'node:crypto';
import { createServer } from 'node:net';
import { test } from 'node:test';

import {
  PING_PROOF_SECONDS,
  UsageError,
  buildEventBody,
  buildTestData,
  channelAuth,
  listen,
  main,
  md5Hex,
  parseArgs,
  parseEnvFile,
  postEvent,
  resolveSettings,
  signedQuery,
  socketUrl,
} from './verify-trigger.mjs';

// Example values from the Pusher HTTP API authentication documentation.
const DOC_KEY = '278d425bdf160c739803';
const DOC_SECRET = '7ad3773142a6692b25b8';
const DOC_BODY = '{"name":"foo","channels":["project-3"],"data":"{\\"some\\":\\"data\\"}"}';

test('body_md5 matches the documented example', () => {
  assert.equal(md5Hex(DOC_BODY), 'ec365a775a4cd0599faeb73354201b6f');
});

test('request signature matches the documented example', () => {
  const query = signedQuery({ path: '/apps/3/events', key: DOC_KEY, secret: DOC_SECRET, body: DOC_BODY, timestamp: 1353088179 });
  assert.equal(
    query,
    'auth_key=278d425bdf160c739803&auth_timestamp=1353088179&auth_version=1.0&body_md5=ec365a775a4cd0599faeb73354201b6f' +
      '&auth_signature=da454824c97ba181a32ccc17a72625ba02771f50b50e1e7430e47a1f3f457e6c',
  );
});

test('private channel auth matches the documented example', () => {
  assert.equal(
    channelAuth({ key: DOC_KEY, secret: DOC_SECRET, socketId: '1234.1234', channel: 'private-foobar' }),
    '278d425bdf160c739803:58df8b0c36d6982b82c3ecf6b4662e34fe8c25bba48f5369f135bf843651c3a4',
  );
});

test('event body carries data as a JSON string, like the portal', () => {
  const data = buildTestData({ version: 4711, spread: 3, module: 'exit_pass', entity: 'pass', id: 123, action: 'approved' });
  const body = JSON.parse(buildEventBody({ channels: ['private-user.9'], event: 'change', data }));
  assert.equal(body.name, 'change');
  assert.deepEqual(body.channels, ['private-user.9']);
  assert.equal(typeof body.data, 'string');
  assert.deepEqual(JSON.parse(body.data), {
    version: 4711,
    spread: 3,
    notices: [{ module: 'exit_pass', entity: 'pass', id: 123, action: 'approved' }],
  });
});

test('test data has exactly the documented shape', () => {
  const data = buildTestData({ version: 1 });
  assert.deepEqual(Object.keys(data), ['version', 'spread', 'notices']);
  assert.deepEqual(Object.keys(data.notices[0]), ['module', 'entity', 'id', 'action']);
  assert.equal(data.notices[0].id, null);
});

test('a posted request verifies the way Reverb verifies it', async () => {
  let seen;
  const fetchImpl = async (url, init) => {
    seen = { url: new URL(url), init };
    return { status: 200, ok: true, text: async () => '{}' };
  };
  const settings = { appId: '123456', key: 'abcdefabcdefabcd', secret: 'topsecretvalue', url: 'http://127.0.0.1:8090' };
  const data = buildTestData({ version: 42 });
  const result = await postEvent({ settings, channel: 'private-user.TEST0001', data, fetchImpl, now: () => 1700000000 });
  assert.equal(result.status, 200);
  assert.equal(seen.url.pathname, '/apps/123456/events');
  assert.equal(seen.init.method, 'POST');
  assert.equal(seen.init.headers['Content-Type'], 'application/json');

  // Reverb: drop auth_signature, recompute body_md5 from the body, sort, join, sign.
  const query = Object.fromEntries(seen.url.searchParams);
  const given = query.auth_signature;
  delete query.auth_signature;
  query.body_md5 = createHash('md5').update(seen.init.body).digest('hex');
  const sorted = Object.keys(query).sort().map((name) => `${name}=${query[name]}`).join('&');
  const expected = createHmac('sha256', settings.secret).update(`POST\n/apps/123456/events\n${sorted}`).digest('hex');
  assert.equal(given, expected);
  assert.equal(query.auth_timestamp, '1700000000');
  assert.equal(query.auth_key, settings.key);
  assert.equal(query.auth_version, '1.0');
  assert.ok(Buffer.byteLength(seen.init.body) < 8000, 'the portal keeps every POST below 8000 bytes');
});

test('socket url uses ws for http and wss for https', () => {
  assert.equal(socketUrl({ url: 'http://127.0.0.1:8090', key: 'k' }).startsWith('ws://127.0.0.1:8090/app/k?'), true);
  assert.equal(socketUrl({ url: 'https://api.example.test', key: 'k' }).startsWith('wss://api.example.test/app/k?'), true);
});

test('parseArgs: defaults and options', () => {
  const options = parseArgs([]);
  assert.equal(options.listen, false);
  assert.equal(options.send, true);
  assert.equal(options.channel, 'private-user.TEST0001');
  const listen = parseArgs(['--listen', '--no-send', '--seconds', '300', '--id', '5']);
  assert.equal(listen.listen, true);
  assert.equal(listen.send, false);
  assert.equal(listen.seconds, 300);
  assert.equal(listen.id, 5);
});

test('parseArgs: refuses a secret on the command line and other mistakes', () => {
  assert.throws(() => parseArgs(['--secret', 'x']), UsageError);
  assert.throws(() => parseArgs(['--bogus']), UsageError);
  assert.throws(() => parseArgs(['--url']), UsageError);
  assert.throws(() => parseArgs(['--no-send']), UsageError);
  assert.throws(() => parseArgs(['--channel', 'public-news']), UsageError);
  assert.throws(() => parseArgs(['--listen', '--seconds', '0']), UsageError);
});

test('parseEnvFile reads plain, quoted and commented lines', () => {
  const values = parseEnvFile('# note\nA=1\nB="two words"\nC=\'x\'\n\nD=a=b\r\n');
  assert.deepEqual(values, { A: '1', B: 'two words', C: 'x', D: 'a=b' });
});

test('resolveSettings: relay .env names, portal names, and the local address', () => {
  const relayEnv = 'REVERB_APP_ID=111111\nREVERB_APP_KEY=keykeykey\nREVERB_APP_SECRET=sssecret\nREVERB_SERVER_HOST=127.0.0.1\nREVERB_SERVER_PORT=8123\n';
  const fromRelay = resolveSettings({ envFile: 'relay.env' }, {}, () => relayEnv);
  assert.deepEqual(fromRelay, { appId: '111111', key: 'keykeykey', secret: 'sssecret', url: 'http://127.0.0.1:8123' });

  const portalEnv = 'CORAFLOW_RELAY_APP_ID=222222\nCORAFLOW_RELAY_KEY=portalkey\nCORAFLOW_RELAY_SECRET=portalsecret\n';
  const fromPortal = resolveSettings({ envFile: 'portal.env', url: 'https://api.example.test/' }, {}, () => portalEnv);
  assert.equal(fromPortal.appId, '222222');
  assert.equal(fromPortal.url, 'https://api.example.test');

  const fromProcessEnv = resolveSettings({}, { RELAY_APP_ID: '3', RELAY_APP_KEY: 'k', RELAY_APP_SECRET: 's' });
  assert.equal(fromProcessEnv.url, 'http://127.0.0.1:8090');
});

test('resolveSettings: missing values are named, and the secret value is never in the message', () => {
  assert.throws(
    () => resolveSettings({}, { RELAY_APP_ID: '1', RELAY_APP_KEY: 'k' }),
    (error) => error instanceof UsageError && /secret/.test(error.message),
  );
});

test('main: help exits 0; missing settings exit 2 and print nothing secret', async () => {
  const lines = [];
  assert.equal(await main(['--help'], {}, (line) => lines.push(line)), 0);
  assert.match(lines.join('\n'), /Usage: node verify-trigger.mjs/);

  const lines2 = [];
  const env = { RELAY_APP_ID: '1', RELAY_APP_KEY: 'k' };
  assert.equal(await main([], env, (line) => lines2.push(line)), 2);
  assert.match(lines2.join('\n'), /missing secret/);

  const lines3 = [];
  assert.equal(await main(['--env-file', 'does-not-exist.env'], {}, (line) => lines3.push(line)), 2);
});

// ---------------------------------------------------------------------------------------------
// listen(): a run passes only when the relay really confirmed the subscription
// ---------------------------------------------------------------------------------------------

const LISTEN_SETTINGS = { appId: '123456', key: 'abcdefabcdefabcd', secret: 'topsecretvalue', url: 'http://127.0.0.1:8090' };

function frameEvent(type, props) {
  return Object.assign(new Event(type), props);
}

/** A stand-in WebSocket that plays the relay's side: handshake, subscription, then `pings` pings. */
function fakeRelaySocket({ subscribe = true, pings = 0 } = {}) {
  return class FakeSocket extends EventTarget {
    constructor(url) {
      super();
      this.url = url;
      this.sent = [];
      FakeSocket.last = this;
      queueMicrotask(() => {
        this.dispatchEvent(new Event('open'));
        this.relay({ event: 'pusher:connection_established', data: JSON.stringify({ socket_id: '1.1', activity_timeout: 30 }) });
      });
    }

    relay(frame) {
      this.dispatchEvent(frameEvent('message', { data: JSON.stringify(frame) }));
    }

    send(text) {
      const frame = JSON.parse(text);
      this.sent.push(frame);
      if (frame.event === 'pusher:subscribe' && subscribe) {
        queueMicrotask(() => {
          this.relay({ event: 'pusher_internal:subscription_succeeded', channel: frame.data.channel, data: '{}' });
          for (let i = 0; i < pings; i += 1) this.relay({ event: 'pusher:ping', data: '{}' });
        });
      }
    }

    close() {}
  };
}

/** Run listen() in --no-send mode with mocked timers, and jump the clock past the deadline. */
async function listenFor(t, seconds, WebSocketImpl) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const lines = [];
  const pending = listen({
    settings: LISTEN_SETTINGS,
    options: { send: false, seconds, channel: 'private-user.TEST0001' },
    data: buildTestData({ version: 1 }),
    say: (line) => lines.push(line),
    WebSocketImpl,
  });
  for (let i = 0; i < 10; i += 1) await Promise.resolve();
  t.mock.timers.tick(seconds * 1000);
  return { summary: await pending, lines };
}

test('listen --no-send: a server that accepts the connection but never answers the handshake is a FAIL', async () => {
  const sockets = new Set();
  const server = createServer((socket) => {
    sockets.add(socket);
    socket.on('error', () => {});
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  try {
    const lines = [];
    const env = { RELAY_APP_ID: '1', RELAY_APP_KEY: 'k', RELAY_APP_SECRET: 's' };
    const code = await main(['--url', `http://127.0.0.1:${port}`, '--listen', '--no-send', '--seconds', '1'], env, (line) => lines.push(line));
    const output = lines.join('\n');
    assert.equal(code, 1);
    assert.match(output, /FAIL: the socket never connected or subscribed/);
    assert.doesNotMatch(output, /PASS/);
  } finally {
    for (const socket of sockets) socket.destroy();
    await new Promise((resolve) => server.close(resolve));
  }
});

test('listen --no-send: connected but never subscribed is a FAIL', async (t) => {
  const { summary } = await listenFor(t, 30, fakeRelaySocket({ subscribe: false }));
  assert.equal(summary.ok, false);
  assert.match(summary.error, /never connected or subscribed/);
});

test(`listen --no-send: ${PING_PROOF_SECONDS} s or more without a single ping is a FAIL`, async (t) => {
  const { summary } = await listenFor(t, 300, fakeRelaySocket({ pings: 0 }));
  assert.equal(summary.subscribed, true);
  assert.equal(summary.ok, false);
  assert.match(summary.error, /no ping arrived/);
});

test('listen --no-send: subscribed and pinged passes, and every ping is answered', async (t) => {
  const Socket = fakeRelaySocket({ pings: 2 });
  const { summary } = await listenFor(t, 300, Socket);
  assert.equal(summary.ok, true);
  assert.equal(summary.pings, 2);
  assert.equal(Socket.last.sent.filter((frame) => frame.event === 'pusher:pong').length, 2);
  const subscribe = Socket.last.sent.find((frame) => frame.event === 'pusher:subscribe');
  assert.equal(subscribe.data.auth, channelAuth({ ...LISTEN_SETTINGS, socketId: '1.1', channel: 'private-user.TEST0001' }));
});

test('listen --no-send: a short run that subscribed passes without pings, with a note', async (t) => {
  const { summary, lines } = await listenFor(t, 30, fakeRelaySocket({ pings: 0 }));
  assert.equal(summary.ok, true);
  assert.match(lines.join('\n'), /note: no ping/);
});
