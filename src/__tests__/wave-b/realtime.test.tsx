/**
 * B-APP-30, acceptance 5: realtime. A change notice for each of the eight Wave B modules invalidates only that module's mounted
 * queries (plus ["notification","counts"] for the four modules with an inbox section, and ["home","summary"] where the manifest
 * names it); a notice for the module `notification` does not touch them.
 *
 * The real manifests are installed (their own `onNotice`), a probe query is mounted for each module, and the relay is the fake client
 * of `src/testing/socket`; the server counts what each probe asked.
 */
import { act, configure, waitFor } from '@testing-library/react-native';
import React from 'react';

import { api } from '@/lib/api';
import { createRegistry, type ChangeNotice, type ModuleManifest } from '@/lib/modules';
import { useApiQuery } from '@/lib/query';
import activity from '@/modules/activity/module';
import buggy from '@/modules/buggy/module';
import calendar from '@/modules/calendar/module';
import event from '@/modules/event/module';
import exitPass from '@/modules/exit_pass/module';
import gatePass from '@/modules/gate_pass/module';
import notification from '@/modules/notification/module';
import task from '@/modules/task/module';
import trip from '@/modules/trip/module';
import { fakeNotice, fakeSocket, ok, renderWithApp, type FakeServer, type ScreenHarness } from '@/testing';

import { createWaveBServer } from './fakeWaveB';
import { WAVE_B_IDS, type WaveBId } from './kit';

// Jest hoists this above the imports: the app's realtime manager gets the fake client instead of the real library.
jest.mock('pusher-js/react-native', () => jest.requireActual('@/testing/socket').pusherModule);

configure({ asyncUtilTimeout: 8000 });

const WAVE_B: ModuleManifest[] = [exitPass, gatePass, trip, event, activity, task, buggy, calendar];
const MANIFESTS: ModuleManifest[] = [...WAVE_B, { ...notification, persist: false }];
const registry = createRegistry(MANIFESTS, { strict: true });

const RELAY = { host: 'relay.test', port: 443, key: 'test-app-key', scheme: 'https' };
const WITH_SOCKET = { realtime: { versions: true, socket: true, poll_seconds: 30, ...RELAY } };
const PULSE_ONLY = { realtime: { versions: true, socket: false, poll_seconds: 30, ...RELAY } };

/** The notice the portal sends for each module (wave-B.md section 3, "Realtime"): entity and a domain verb. */
const NOTICE: Record<WaveBId, { entity: string; action: string }> = {
  exit_pass: { entity: 'pass', action: 'approved' },
  gate_pass: { entity: 'pass', action: 'approved' },
  trip: { entity: 'trip', action: 'joined' },
  event: { entity: 'event', action: 'joined' },
  activity: { entity: 'activity', action: 'updated' },
  task: { entity: 'task', action: 'status_changed' },
  buggy: { entity: 'request', action: 'created' },
  calendar: { entity: 'entry', action: 'updated' },
};

/** The four modules with an Inbox section (wave-B.md section 4): their notices also make the Inbox counts stale. */
const WITH_INBOX = ['exit_pass', 'gate_pass', 'task', 'buggy'];
/** The modules that wave-B.md section 4 says return `["home","summary"]`. */
const HOME_BY_PLAN = ['exit_pass', 'task', 'trip', 'event', 'activity'];
/** What the manifests add beyond wave-B.md, on purpose, with the reason (reported in REPORT.md): not a failure. The feed key is
 * the binding of wave-A.md 2.5, which wave-B.md predates. */
const EXTRA_BY_MANIFEST: Record<string, string[]> = {
  // Gate pass also names Home's summary (a pass waiting at a step is a number there).
  gate_pass: ['home'],
  // A trip card also sits in the Feed, so the Feed list follows the trip's seats and status.
  trip: ['feed'],
  // wave-A.md 2.5: event and activity cards are filtered from their own rows, so their notices refresh the Feed.
  event: ['feed'],
  activity: ['feed'],
};

// ---------------------------------------------------------------------------------------------------------
// What each manifest returns (pure)
// ---------------------------------------------------------------------------------------------------------

const noticeOf = (id: WaveBId, itemId: number | null = 7): ChangeNotice => fakeNotice(id, NOTICE[id].entity, itemId, NOTICE[id].action);
const roots = (keys: readonly (readonly unknown[])[]) => [...new Set(keys.map((key) => String(key[0])))];

describe('the keys each manifest makes stale for its own notice', () => {
  it.each(WAVE_B_IDS.map((id) => [id] as const))('%s: its own queries, and only the keys the plan allows besides', (id) => {
    for (const itemId of [7, null]) {
      const keys = registry.noticeKeys(noticeOf(id, itemId));
      expect(keys.length).toBeGreaterThan(0);
      // The module's own queries: every key under its id.
      expect(keys.some((key) => key[0] === id)).toBe(true);

      const others = roots(keys).filter((root) => root !== id);
      const allowed = [...(WITH_INBOX.includes(id) ? ['notification'] : []), ...(HOME_BY_PLAN.includes(id) ? ['home'] : []), ...(EXTRA_BY_MANIFEST[id] ?? [])];
      expect(others.sort()).toEqual([...new Set(allowed)].sort());

      // The cross-module keys are exactly ["notification","counts"], ["home","summary"] and, for trip, event and activity,
      // the Feed list ["feed","list"] (wave-A.md 2.5).
      for (const key of keys.filter((candidate) => candidate[0] === 'notification')) expect(key).toEqual(['notification', 'counts']);
      for (const key of keys.filter((candidate) => candidate[0] === 'feed')) expect(key).toEqual(['feed', 'list']);
      for (const key of keys.filter((candidate) => candidate[0] === 'home')) expect(key).toEqual(['home', 'summary']);
    }
  });

  it.each(WITH_INBOX.map((id) => [id] as const))('%s: has an inbox section and returns ["notification","counts"]', (id) => {
    expect(registry.get(id)?.inbox).toBeDefined();
    expect(registry.noticeKeys(noticeOf(id as WaveBId))).toContainEqual(['notification', 'counts']);
  });

  it.each(HOME_BY_PLAN.map((id) => [id] as const))('%s: returns ["home","summary"] as wave-B.md section 4 says', (id) => {
    expect(registry.noticeKeys(noticeOf(id as WaveBId))).toContainEqual(['home', 'summary']);
  });

  it.each(WAVE_B_IDS.filter((id) => !WITH_INBOX.includes(id)).map((id) => [id] as const))('%s: has no inbox section and does not touch the Inbox counts', (id) => {
    expect(registry.get(id)?.inbox).toBeUndefined();
    expect(registry.noticeKeys(noticeOf(id)).some((key) => key[0] === 'notification')).toBe(false);
  });

  it('a notice for the module notification makes only the notification queries stale', () => {
    const keys = registry.noticeKeys(fakeNotice('notification', 'notification', 55, 'created'));
    expect(roots(keys)).toEqual(['notification']);
  });
});

// ---------------------------------------------------------------------------------------------------------
// Through the real realtime manager (the fake socket and the pulse), with mounted probe queries
// ---------------------------------------------------------------------------------------------------------

/** One mounted query: its key, and the route it asks (so the server's log shows how often it was refetched). */
function Probe({ queryKey, route }: { queryKey: readonly unknown[]; route: string }) {
  useApiQuery(queryKey as [string, ...unknown[]], async ({ signal }) => {
    const answer = await api.get<unknown>(`/probe/${route}`, { signal });
    return { data: answer.data, meta: {} };
  });
  return null;
}

/** For each module: its list and two details are mounted. And the Inbox counts and Home's summary, which belong to others. */
function Probes() {
  return (
    <>
      {[...WAVE_B_IDS, 'notification' as const].map((id) => (
        <React.Fragment key={id}>
          <Probe queryKey={[id, 'list']} route={`${id}-list`} />
          <Probe queryKey={[id, 'detail', 7]} route={`${id}-detail-7`} />
          <Probe queryKey={[id, 'detail', 8]} route={`${id}-detail-8`} />
        </React.Fragment>
      ))}
      <Probe queryKey={['home', 'summary']} route="home-summary" />
    </>
  );
}

const probeNames = (): string[] => [
  ...[...WAVE_B_IDS, 'notification'].flatMap((id) => [`${id}-list`, `${id}-detail-7`, `${id}-detail-8`]),
  'home-summary',
];

function probeServer() {
  const { server } = createWaveBServer();
  for (const name of probeNames()) server.get(`/probe/${name}`, ok({ name }));
  // The Inbox counts of the notification module are a real query of the shell (`['notification','counts']`): it is mounted by the
  // shell's tab badge, not by a probe, so it is read from the server log like the others.
  return server;
}

const reads = (server: FakeServer): Record<string, number> =>
  Object.fromEntries(probeNames().map((name) => [name, server.requests(`GET /probe/${name}`).length]));

async function settle(app: ScreenHarness, ms = 80) {
  for (let i = 0; i < 3; i += 1) await app.flush();
  await new Promise((resolve) => setTimeout(resolve, ms));
  await app.flush();
}

async function startApp(settings: typeof WITH_SOCKET | typeof PULSE_ONLY) {
  const server = probeServer();
  const app = await renderWithApp(<Probes />, { server, session: 'employee', manifests: MANIFESTS, settings, noJitter: true });
  await waitFor(() => expect(Object.values(reads(server)).every((count) => count === 1)).toBe(true));
  return { app, server };
}

async function goLive(app: ScreenHarness) {
  const socket = fakeSocket(app.me?.user.id ?? 0);
  await waitFor(() => expect(socket.exists).toBe(true));
  await act(async () => {
    socket.connect();
  });
  await waitFor(() => expect(socket.live).toBe(true));
  return socket;
}

/** Which probes read again since the start: the name is the probe's, the number how many extra reads it made. */
function extra(server: FakeServer): Record<string, number> {
  return Object.fromEntries(Object.entries(reads(server)).map(([name, count]) => [name, count - 1]).filter(([, count]) => (count as number) > 0));
}

describe('a notice on the socket', () => {
  it.each(WAVE_B_IDS.map((id) => [id] as const))('%s: refetches only the mounted queries of that module, and the cross-module keys it names', async (id) => {
    const { app, server } = await startApp(WITH_SOCKET);
    const socket = await goLive(app);

    socket.emit([noticeOf(id, 7)]);
    await waitFor(() => expect(reads(server)[`${id}-list`]).toBe(2));
    await settle(app);

    const refetched = Object.keys(extra(server)).sort();
    const own = [`${id}-list`, `${id}-detail-7`];
    // The notice names item 7: the list and detail 7 refetch; a module-wide invalidation (exit pass, task, buggy) also detail 8.
    for (const name of own) expect(refetched).toContain(name);
    // Nothing of another module's, and no more than one refetch each.
    const foreign = refetched.filter((name) => !name.startsWith(`${id}-`) && name !== 'home-summary');
    expect(foreign).toEqual([]);
    for (const count of Object.values(extra(server))) expect(count).toBe(1);

    // Home's summary: where the plan says so (and the manifests that add it on purpose).
    const homeNamed = HOME_BY_PLAN.includes(id) || (EXTRA_BY_MANIFEST[id] ?? []).includes('home');
    expect(refetched.includes('home-summary')).toBe(homeNamed);
  });

  it('the Inbox counts are made stale by exactly the four modules with an inbox section', async () => {
    const { app } = await startApp(WITH_SOCKET);
    const socket = await goLive(app);
    const stale = (key: readonly unknown[]) => app.client.getQueryState(key)?.isInvalidated === true;
    // The shell holds the Inbox counts in the cache; seed them so the invalidation has something to mark.
    app.client.setQueryData(['notification', 'counts'], { data: { counts: {}, badge: 0, rows: [] }, meta: {} });

    for (const id of WAVE_B_IDS) {
      app.client.setQueryData(['notification', 'counts'], { data: { counts: {}, badge: 0, rows: [] }, meta: {} });
      expect(stale(['notification', 'counts'])).toBe(false);
      socket.emit([noticeOf(id, 7)]);
      await settle(app, 60);
      expect({ id, stale: stale(['notification', 'counts']) }).toEqual({ id, stale: WITH_INBOX.includes(id) });
    }
  });

  it('a notice for the module notification touches no query of the eight modules, nor Home', async () => {
    const { app, server } = await startApp(WITH_SOCKET);
    const socket = await goLive(app);

    socket.emit([fakeNotice('notification', 'notification', 55, 'created')]);
    await waitFor(() => expect(reads(server)['notification-list']).toBe(2));
    await settle(app);

    const refetched = Object.keys(extra(server));
    expect(refetched.filter((name) => !name.startsWith('notification-'))).toEqual([]);
    expect(refetched).not.toContain('home-summary');
  });

  // X-APP-09: the Noticeboard was removed from the app, but the portal may still send its notices (the website has the page).
  it('a notice for the removed module notice is ignored: nothing refetches, nothing breaks, and the next notice still works', async () => {
    expect(registry.get('notice')).toBeUndefined();
    const { app, server } = await startApp(WITH_SOCKET);
    const socket = await goLive(app);

    socket.emit([fakeNotice('notice', 'notice', 7, 'updated'), fakeNotice('notice', 'notice', null, 'created')]);
    await settle(app);
    expect(extra(server)).toEqual({});

    socket.emit([noticeOf('trip', 7)]);
    await waitFor(() => expect(reads(server)['trip-list']).toBe(2));
  });

  it('a list-wide notice (no id) refetches the module\'s lists and every one of its mounted details, and nothing else', async () => {
    const { app, server } = await startApp(WITH_SOCKET);
    const socket = await goLive(app);

    socket.emit([fakeNotice('trip', 'trip', null, 'created')]);
    await waitFor(() => expect(reads(server)['trip-list']).toBe(2));
    await settle(app);
    expect(Object.keys(extra(server)).sort()).toEqual(['home-summary', 'trip-detail-7', 'trip-detail-8', 'trip-list']);
  });
});

describe('the pulse (socket off) makes the same invalidation', () => {
  it.each(['event', 'buggy', 'calendar'] as WaveBId[])('%s: a higher version for the module refetches only its mounted queries', async (id) => {
    const { app, server } = await startApp(PULSE_ONLY);
    await waitFor(() => expect(server.requests('GET /sync/pulse')).toHaveLength(1));

    server.setVersion(id, 9100);
    await app.appState.set('background');
    await app.appState.set('active');
    await waitFor(() => expect(reads(server)[`${id}-list`]).toBe(2));
    await settle(app);

    const refetched = Object.keys(extra(server));
    expect(refetched).toEqual(expect.arrayContaining([`${id}-list`]));
    expect(refetched.filter((name) => !name.startsWith(`${id}-`) && name !== 'home-summary')).toEqual([]);
  });
});
