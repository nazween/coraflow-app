/**
 * The outbox through the whole shell (master plan 9.5, review focus 3): the real outbox on an in-memory database, the real
 * API client and auth core, the shell's wiring, the module registry's handlers. Only the network (the fake server of
 * `src/testing`) and the phone's connection are fake.
 *
 *   enqueue while offline -> come online -> the server receives one request
 *   a lost response, then the retry: the same Idempotency-Key, and the server applies the write once
 *   a 401 pauses the person's own entries until the same person signs in again
 *   Undo (notBefore + cancel) and a refused write (422 -> dead, onRejected)
 */
import { waitFor } from '@testing-library/react-native';
import React from 'react';
import { Text } from 'react-native';

import { getSession } from '@/lib/auth';
import type { OutboxEntry, OutboxHandler } from '@/lib/outbox';
import { fakeManifest } from '@/lib/modules/testing';
import {
  createFakeServer,
  created,
  ok,
  renderWithApp,
  validationFailed,
  type FakeServer,
  type ScreenHarness,
} from '@/testing';

const APPROVE = 'POST /exit-passes/:id/approve';

/** The module's side of the outbox: what to do when an entry is accepted or refused for good. */
const handler = {
  onDone: jest.fn<void, [OutboxEntry, unknown]>(),
  onRejected: jest.fn(),
} satisfies OutboxHandler;

const exitPass = () => fakeManifest('exit_pass', { outbox: { approve: handler } });

/** A server with one write that must never repeat: it counts how many times it really ran. */
function approvingServer() {
  const server = createFakeServer();
  const applied: string[] = [];
  server.post(
    '/exit-passes/:id/approve',
    (request) => {
      applied.push(request.params.id);
      return created({ id: Number(request.params.id), status: 'approved', run: applied.length });
    },
    { idempotency: 'required' },
  );
  return { server, applied };
}

async function startApp(server: FakeServer, session: 'hod' | 'hrHod' = 'hod') {
  return renderWithApp(<Text>outbox flow</Text>, { server, session, manifests: [exitPass()] });
}

function approve(app: ScreenHarness, id = 12, extra: { notBefore?: number } = {}) {
  return app.outbox().enqueue({
    module: 'exit_pass',
    kind: 'approve',
    method: 'POST',
    path: `/exit-passes/${id}/approve`,
    body: { note: 'ok' },
    ...extra,
  });
}

/** Lets the outbox and the network settle, so that "nothing more was sent" is a fair thing to check. */
async function settle(app: ScreenHarness) {
  for (let i = 0; i < 5; i += 1) await app.flush();
  await new Promise((resolve) => setTimeout(resolve, 50));
  await app.flush();
}

describe('enqueue while offline, then come online', () => {
  it('sends nothing offline, and the server receives exactly one request, with the entry id as the key, once the network is back', async () => {
    const { server, applied } = approvingServer();
    const app = await startApp(server);
    await app.setOnline(false);

    const id = await approve(app);
    await settle(app);

    // Waiting, not failing: not a single request left the phone, and no attempt was counted.
    expect(server.requests(APPROVE)).toHaveLength(0);
    expect(server.unreachable).toEqual([]);
    expect(await app.outbox().pendingCount()).toBe(1);
    expect(await app.outbox().list()).toMatchObject([{ id, state: 'pending', attempts: 0 }]);
    expect(applied).toEqual([]);

    await app.setOnline(true);
    await waitFor(() => expect(server.applied(APPROVE)).toHaveLength(1));
    await waitFor(async () => expect(await app.outbox().pendingCount()).toBe(0));
    await settle(app);

    // One request. It carries the entry id as Idempotency-Key, the person's own token and the body that was queued.
    const sent = server.requests(APPROVE);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ idempotencyKey: id, bearer: app.token, body: { note: 'ok' }, status: 201, applied: true, replayed: false });
    expect(sent[0].headers['x-device-id']).toEqual(expect.any(String));
    expect(applied).toEqual(['12']);
    // The module is told once, with the answer's data.
    expect(handler.onDone).toHaveBeenCalledTimes(1);
    expect(handler.onDone.mock.calls[0][0]).toMatchObject({ id, module: 'exit_pass', kind: 'approve' });
    expect(handler.onDone.mock.calls[0][1]).toMatchObject({ id: 12, status: 'approved' });
    expect(handler.onRejected).not.toHaveBeenCalled();
  });

  it('keeps the order of the writes, one at a time', async () => {
    const { server, applied } = approvingServer();
    const app = await startApp(server);
    await app.setOnline(false);
    await approve(app, 1);
    await approve(app, 2);
    await approve(app, 3);

    await app.setOnline(true);
    await waitFor(() => expect(server.applied(APPROVE)).toHaveLength(3));
    expect(applied).toEqual(['1', '2', '3']);
  });
});

describe('a lost response', () => {
  it('the retry carries the same Idempotency-Key, the server replays the first answer, and the write is applied once', async () => {
    const { server, applied } = approvingServer();
    const app = await startApp(server);
    // The server will apply the first request and then lose the answer on its way back.
    server.dropResponse({ match: APPROVE });

    const id = await approve(app);
    await waitFor(() => expect(server.requests(APPROVE)).toHaveLength(1));
    expect(server.requests(APPROVE)[0]).toMatchObject({ idempotencyKey: id, applied: true, dropped: true, status: 201 });
    // The app does not know: the entry is still waiting for a retry (backoff 2 s), and the module has not been told.
    expect(await app.outbox().pendingCount()).toBe(1);
    expect(handler.onDone).not.toHaveBeenCalled();

    // The retry (plan 9.5: backoff 2 s, then 5 s...) goes out with the SAME key.
    await waitFor(() => expect(server.requests(APPROVE)).toHaveLength(2), { timeout: 8000 });
    const [first, second] = server.requests(APPROVE);
    expect(second.idempotencyKey).toBe(id);
    expect(second.idempotencyKey).toBe(first.idempotencyKey);
    expect(second.bearer).toBe(first.bearer);

    // The server answered the second one from the first: nothing ran twice (no second record, push or message).
    expect(second).toMatchObject({ replayed: true, applied: false, status: 201 });
    expect(server.applied(APPROVE)).toHaveLength(1);
    expect(applied).toEqual(['12']);

    // The retry's answer is the first answer, and now the app knows: done, once.
    await waitFor(async () => expect(await app.outbox().pendingCount()).toBe(0));
    expect(handler.onDone).toHaveBeenCalledTimes(1);
    expect(handler.onDone.mock.calls[0][1]).toMatchObject({ id: 12, run: 1 });
    await settle(app);
    expect(server.requests(APPROVE)).toHaveLength(2);
  });

  it('a lost response while the phone goes offline and online again is replayed in the same way', async () => {
    const { server, applied } = approvingServer();
    const app = await startApp(server);
    server.dropResponse({ match: APPROVE });

    const id = await approve(app);
    await waitFor(() => expect(server.requests(APPROVE)).toHaveLength(1));
    await app.setOnline(false);
    await settle(app);
    await app.setOnline(true);

    await waitFor(() => expect(server.requests(APPROVE).length).toBeGreaterThanOrEqual(2), { timeout: 8000 });
    expect(new Set(server.requests(APPROVE).map((request) => request.idempotencyKey))).toEqual(new Set([id]));
    expect(applied).toEqual(['12']);
    await waitFor(async () => expect(await app.outbox().pendingCount()).toBe(0));
    expect(handler.onDone).toHaveBeenCalledTimes(1);
  });
});

describe('a 401 pauses the person\'s own writes', () => {
  it('the write waits while nobody is signed in, and goes out with the new token and the same key when the same person signs in again', async () => {
    const { server, applied } = approvingServer();
    const app = await startApp(server);
    const oldToken = app.token;
    // The password was changed on the website: the next call of this phone answers 401 password_changed.
    server.revoke('password_changed', 'hod');

    const id = await approve(app);
    await waitFor(() => expect(getSession().status).toBe('signedOut'));
    expect(server.requests(APPROVE)).toHaveLength(1);
    expect(server.requests(APPROVE)[0]).toMatchObject({ bearer: oldToken, status: 401, applied: false });

    // The person's own entry survived the sign-out (plan 9.5) and is paused: no second request while nobody is signed in.
    expect(await app.outbox().list({ allUsers: true })).toMatchObject([{ id, state: 'pending' }]);
    await settle(app);
    expect(server.requests(APPROVE)).toHaveLength(1);
    expect(handler.onRejected).not.toHaveBeenCalled();

    // The same person signs in again: the entry resumes, with the new token and its old key.
    const newToken = await app.signInAs('hod');
    expect(newToken).not.toBe(oldToken);
    await waitFor(() => expect(server.applied(APPROVE)).toHaveLength(1));
    const sent = server.requests(APPROVE);
    expect(sent).toHaveLength(2);
    expect(sent[1]).toMatchObject({ idempotencyKey: id, bearer: newToken, status: 201 });
    expect(applied).toEqual(['12']);
    await waitFor(async () => expect(await app.outbox().pendingCount()).toBe(0));
    expect(handler.onDone).toHaveBeenCalledTimes(1);
  });

  it('another person signing in on the same phone never sends it', async () => {
    const { server } = approvingServer();
    const app = await startApp(server, 'hod');
    server.revoke('password_changed', 'hod');

    await approve(app);
    await waitFor(() => expect(getSession().status).toBe('signedOut'));

    await app.signInAs('hrHod');
    await waitFor(() => expect(getSession().status).toBe('signedIn'));
    await settle(app);

    // Still only the one request that met the 401: the second person's token was never used for the first person's write.
    expect(server.requests(APPROVE)).toHaveLength(1);
    expect(server.requests().filter((request) => request.method === 'POST' && request.path.startsWith('/exit-passes'))).toHaveLength(1);
    expect(handler.onDone).not.toHaveBeenCalled();
  });
});

describe('Undo and refusals', () => {
  it('a write that waits for its Undo window can be cancelled, and the server never sees it', async () => {
    const { server } = approvingServer();
    const app = await startApp(server);

    const id = await approve(app, 12, { notBefore: Date.now() + 5000 });
    await settle(app);
    expect(server.requests(APPROVE)).toHaveLength(0);

    expect(await app.outbox().cancel(id)).toBe(true);
    await settle(app);
    expect(await app.outbox().list({ allUsers: true, states: ['pending', 'sending', 'done', 'dead'] })).toEqual([]);
    expect(server.requests(APPROVE)).toHaveLength(0);
    expect(handler.onDone).not.toHaveBeenCalled();
  });

  it('a 422 ends the entry for good: the module is told with the field errors, and nothing is retried', async () => {
    const { server } = approvingServer();
    const app = await startApp(server);
    server.failNext(validationFailed({ note: ['The note is too long.'] }), { match: APPROVE });

    const id = await approve(app);
    await waitFor(() => expect(handler.onRejected).toHaveBeenCalledTimes(1));
    expect(handler.onRejected.mock.calls[0][0]).toMatchObject({ id, kind: 'approve' });
    expect(handler.onRejected.mock.calls[0][1]).toMatchObject({ status: 422, code: 'validation_failed', fields: { note: ['The note is too long.'] } });
    expect(await app.outbox().list()).toMatchObject([{ id, state: 'dead' }]);

    await settle(app);
    expect(server.requests(APPROVE)).toHaveLength(1);
    expect(handler.onDone).not.toHaveBeenCalled();
  });

  it('a write queued with a body the server accepts as plain data still ends done (no module handler needed)', async () => {
    const server = createFakeServer();
    server.post('/notes', ok({ saved: true }), { idempotency: 'required' });
    const app = await renderWithApp(<Text>no handler</Text>, { server, session: 'employee', manifests: [] });

    await app.outbox().enqueue({ module: 'notes', kind: 'add', method: 'POST', path: '/notes', body: { text: 'hi' } });
    await waitFor(() => expect(server.applied('POST /notes')).toHaveLength(1));
    await waitFor(async () => expect(await app.outbox().pendingCount()).toBe(0));
  });
});
