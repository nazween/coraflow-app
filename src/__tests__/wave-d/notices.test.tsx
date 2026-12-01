/**
 * D-APP-50, acceptance 5 (NoticeTest): a change notice for each of employee, department, career, survey, league, settings,
 * guest_id and guest_id_devices makes stale exactly the keys that module's manifest returns from `onNotice`, and nothing else
 * (department also returns ["employee","options"] and ["career","options"]; settings also returns ["feed_settings"]; the others
 * return only their own keys). A `me` notice makes the app read /me again.
 *
 * The real manifests are installed (their own `onNotice`), one probe query is mounted for each key family of the wave plus three
 * that belong to others, the relay is the fake client of `src/testing/socket`, and the fake server counts what each probe asked.
 * "Invalidates" is seen as "asked again": only mounted queries refetch, and each exactly once.
 */
import { act, configure, waitFor } from '@testing-library/react-native';
import React from 'react';

import { api } from '@/lib/api';
import { createRegistry } from '@/lib/modules';
import { useApiQuery, type ModuleQueryKey } from '@/lib/query';
import { fakeNotice, fakeSocket, ok, renderWithApp, type FakeServer, type ScreenHarness } from '@/testing';
import { createFakeServer } from '@/testing';

import { WAVE_D_MANIFESTS, waveDMe } from './kit';

// Jest hoists this above the imports: the app's realtime manager gets the fake client instead of the real library.
jest.mock('pusher-js/react-native', () => jest.requireActual('@/testing/socket').pusherModule);

configure({ asyncUtilTimeout: 8000 });

const registry = createRegistry(WAVE_D_MANIFESTS, { strict: true });

const RELAY = { host: 'relay.test', port: 443, key: 'test-app-key', scheme: 'https' };
const WITH_SOCKET = { realtime: { versions: true, socket: true, poll_seconds: 30, ...RELAY } };
const PULSE_ONLY = { realtime: { versions: true, socket: false, poll_seconds: 30, ...RELAY } };

// ---------------------------------------------------------------------------------------------------------
// The keys each manifest returns (pure)
// ---------------------------------------------------------------------------------------------------------

const roots = (keys: readonly (readonly unknown[])[]) => [...new Set(keys.map((key) => String(key[0])))].sort();

/** The notice the portal sends for each module (wave-D.md section 4.2): entity, a domain verb, and an id where the plan gives one. */
const NOTICE = {
  employee: { entity: 'person', action: 'updated', id: 7 },
  department: { entity: 'list', action: 'updated', id: null },
  career: { entity: 'job', action: 'updated', id: 7 },
  survey: { entity: 'round', action: 'updated', id: 7 },
  league: { entity: 'state', action: 'updated', id: null },
  settings: { entity: 'config', action: 'updated', id: null },
  guest_id: { entity: 'device', action: 'approved', id: 7 },
  guest_id_devices: { entity: 'device', action: 'registered', id: 7 },
} as const;
type NoticeModule = keyof typeof NOTICE;
const NOTICE_MODULES = Object.keys(NOTICE) as NoticeModule[];

const noticeOf = (module: NoticeModule, id: number | null = NOTICE[module].id) => fakeNotice(module, NOTICE[module].entity, id, NOTICE[module].action);

/** The roots of the keys each notice may touch: its own module, plus the two plan exceptions. */
const ROOTS: Record<NoticeModule, string[]> = {
  employee: ['employee'],
  department: ['career', 'department', 'employee'],
  career: ['career'],
  survey: ['survey'],
  league: ['league'],
  settings: ['feed_settings', 'settings'],
  guest_id: ['guest_id'],
  guest_id_devices: ['guest_id_devices'],
};

describe('the keys each manifest makes stale for its own notice', () => {
  it.each(NOTICE_MODULES.map((id) => [id] as const))('%s: its own keys, and only the keys the plan allows besides', (id) => {
    for (const itemId of [NOTICE[id].id, null, 7]) {
      const keys = registry.noticeKeys(noticeOf(id, itemId));
      expect(keys.length).toBeGreaterThan(0);
      expect(keys.some((key) => key[0] === id)).toBe(true);
      expect(roots(keys)).toEqual(ROOTS[id]);
    }
  });

  it('department also returns ["employee","options"] and ["career","options"], exactly', () => {
    const keys = registry.noticeKeys(noticeOf('department'));
    expect(keys).toContainEqual(['employee', 'options']);
    expect(keys).toContainEqual(['career', 'options']);
    expect(keys.filter((key) => key[0] === 'employee')).toEqual([['employee', 'options']]);
    expect(keys.filter((key) => key[0] === 'career')).toEqual([['career', 'options']]);
    expect(keys.filter((key) => key[0] === 'department')).toEqual([['department', 'list']]);
  });

  it('settings also returns ["feed_settings"], the whole root, and its own keys at the root of the module', () => {
    const keys = registry.noticeKeys(noticeOf('settings'));
    expect(keys).toContainEqual(['feed_settings']);
    expect(keys).toContainEqual(['settings']);
    expect(keys).toHaveLength(2);
  });

  it.each(['employee', 'career', 'survey', 'league', 'guest_id', 'guest_id_devices'] as NoticeModule[])('%s: returns nothing outside its own module', (id) => {
    for (const key of registry.noticeKeys(noticeOf(id))) expect(key[0]).toBe(id);
  });

  it('keeps the survey answers apart: a "responded" notice names the round and its results, not the list or the suggestions (D9)', () => {
    const responded = registry.noticeKeys(fakeNotice('survey', 'round', 7, 'responded'));
    expect(responded).toEqual([
      ['survey', 'detail', 7],
      ['survey', 'results', 7],
    ]);
    const updated = registry.noticeKeys(noticeOf('survey'));
    expect(updated).toEqual(expect.arrayContaining([['survey', 'list'], ['survey', 'detail', 7], ['survey', 'results', 7], ['survey', 'suggestions', 7]]));
  });

  it('keeps the Guest ID photos and guests out of a device notice: only the state of the phone is made stale', () => {
    expect(registry.noticeKeys(noticeOf('guest_id'))).toEqual([['guest_id', 'device']]);
  });

  it('keeps the league change log out of a league notice: only the state is made stale', () => {
    expect(registry.noticeKeys(noticeOf('league'))).toEqual([['league', 'state']]);
  });

  it('gives a me notice no key of this wave (it makes the app read /me, below)', () => {
    const keys = registry.noticeKeys(fakeNotice('me', 'profile', null, 'updated'));
    expect(roots(keys).filter((root) => (ROOTS as Record<string, string[]>)[root] !== undefined || root === 'feed_settings')).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------
// Through the real realtime manager, with mounted probe queries
// ---------------------------------------------------------------------------------------------------------

interface ProbeSpec {
  name: string;
  key: ModuleQueryKey;
}

/** One mounted query for each family of keys the eleven modules keep, in the shapes their keys.ts files build. */
const PROBES: ProbeSpec[] = [
  { name: 'employee-list', key: ['employee', 'list', { status: 'active' }] },
  { name: 'employee-detail-7', key: ['employee', 'detail', 7] },
  { name: 'employee-detail-8', key: ['employee', 'detail', 8] },
  { name: 'employee-options', key: ['employee', 'options'] },
  { name: 'employee-hod-list', key: ['employee', 'hod', 'list', { q: '' }] },
  { name: 'employee-hod-birthdays', key: ['employee', 'hod', 'birthdays'] },
  { name: 'department-list', key: ['department', 'list'] },
  { name: 'career-list', key: ['career', 'list', { status: 'published' }] },
  { name: 'career-detail-7', key: ['career', 'detail', 7] },
  { name: 'career-detail-8', key: ['career', 'detail', 8] },
  { name: 'career-options', key: ['career', 'options'] },
  { name: 'career-applicants-7', key: ['career', 'applicants', 7, 'all'] },
  { name: 'career-applicants-8', key: ['career', 'applicants', 8, 'all'] },
  { name: 'survey-list', key: ['survey', 'list'] },
  { name: 'survey-detail-7', key: ['survey', 'detail', 7] },
  { name: 'survey-detail-8', key: ['survey', 'detail', 8] },
  { name: 'survey-results-7', key: ['survey', 'results', 7, {}] },
  { name: 'survey-results-8', key: ['survey', 'results', 8, {}] },
  { name: 'survey-suggestions-7', key: ['survey', 'suggestions', 7, {}] },
  { name: 'league-state', key: ['league', 'state'] },
  { name: 'league-audit', key: ['league', 'audit'] },
  { name: 'settings-overview', key: ['settings', 'overview'] },
  { name: 'settings-whatsapp', key: ['settings', 'whatsapp'] },
  { name: 'settings-permissions-list', key: ['settings', 'permissions', 'list', {}] },
  { name: 'feed_settings-block', key: ['feed_settings', 'block'] },
  { name: 'feed_settings-instagram-stats', key: ['feed_settings', 'instagram', 'stats'] },
  { name: 'guest_id-device', key: ['guest_id', 'device'] },
  { name: 'guest_id-guests', key: ['guest_id', 'data', 'guests', '2026-11-24'] },
  { name: 'guest_id_devices-list', key: ['guest_id_devices', 'list'] },
  // Three that belong to other modules: no notice of this wave may touch them.
  { name: 'feed-list', key: ['feed', 'list'] },
  { name: 'home-summary', key: ['home', 'summary'] },
  { name: 'wifi-list', key: ['wifi', 'list'] },
];

/** One mounted query: its key, and the route it asks (so the server's log shows how often it was refetched). */
function Probe({ spec }: { spec: ProbeSpec }) {
  useApiQuery(spec.key, async ({ signal }) => {
    const answer = await api.get<unknown>(`/probe/${spec.name}`, { signal });
    return { data: answer.data, meta: {} };
  });
  return null;
}

function Probes() {
  return (
    <>
      {PROBES.map((spec) => (
        <Probe key={spec.name} spec={spec} />
      ))}
    </>
  );
}

function probeServer(): FakeServer {
  const server = createFakeServer();
  for (const spec of PROBES) server.get(`/probe/${spec.name}`, ok({ name: spec.name }));
  return server;
}

const reads = (server: FakeServer): Record<string, number> =>
  Object.fromEntries(PROBES.map((spec) => [spec.name, server.requests(`GET /probe/${spec.name}`).length]));

/** Which probes read again since the start, with how many extra reads each made. */
function extra(server: FakeServer): Record<string, number> {
  return Object.fromEntries(Object.entries(reads(server)).map(([name, count]) => [name, count - 1]).filter(([, count]) => (count as number) > 0));
}

const meReads = (server: FakeServer) => server.requests('GET /me').length;

async function settle(app: ScreenHarness, ms = 80) {
  for (let i = 0; i < 3; i += 1) await app.flush();
  await new Promise((resolve) => setTimeout(resolve, ms));
  await app.flush();
}

async function startApp(settings: typeof WITH_SOCKET | typeof PULSE_ONLY) {
  const server = probeServer();
  const app = await renderWithApp(<Probes />, { server, session: waveDMe('admin'), manifests: WAVE_D_MANIFESTS, settings, noJitter: true });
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

/** What each notice makes the app ask again, written out from wave-D.md sections 4.2 and 5 (not computed from the manifests). */
const REFETCH: { label: string; notice: () => ReturnType<typeof fakeNotice>; expected: string[] }[] = [
  {
    label: 'employee (a person)',
    notice: () => noticeOf('employee', 7),
    // The list, that person, and every head-of-department screen; not the other person, not the form options.
    expected: ['employee-list', 'employee-detail-7', 'employee-hod-list', 'employee-hod-birthdays'],
  },
  {
    label: 'employee (the website deleted by query: no id)',
    notice: () => noticeOf('employee', null),
    expected: ['employee-list', 'employee-detail-7', 'employee-detail-8', 'employee-hod-list', 'employee-hod-birthdays'],
  },
  {
    label: 'department (the list)',
    notice: () => noticeOf('department'),
    // The list, and the two forms that pick from it. Nothing else of employee or career.
    expected: ['department-list', 'employee-options', 'career-options'],
  },
  {
    label: 'career (a job)',
    notice: () => noticeOf('career', 7),
    expected: ['career-list', 'career-detail-7', 'career-applicants-7'],
  },
  {
    label: 'career (a job, no id)',
    notice: () => noticeOf('career', null),
    // D-APP-04: a job notice with no id refreshes the list and every job, not the applicant lists. Those follow an
    // application notice (the next row), or a job notice that names the job.
    expected: ['career-list', 'career-detail-7', 'career-detail-8'],
  },
  {
    label: 'career (an application, no id)',
    notice: () => fakeNotice('career', 'application', null, 'created'),
    expected: ['career-list', 'career-detail-7', 'career-detail-8', 'career-applicants-7', 'career-applicants-8'],
  },
  {
    label: 'survey (a round)',
    notice: () => noticeOf('survey', 7),
    expected: ['survey-list', 'survey-detail-7', 'survey-results-7', 'survey-suggestions-7'],
  },
  {
    label: 'survey (an answer arrived: "responded")',
    notice: () => fakeNotice('survey', 'round', 7, 'responded'),
    // D9: the round and its results, not the list and not the suggestions.
    expected: ['survey-detail-7', 'survey-results-7'],
  },
  {
    label: 'league (the state)',
    notice: () => noticeOf('league'),
    expected: ['league-state'],
  },
  {
    label: 'settings (some setting changed)',
    notice: () => noticeOf('settings'),
    // Every mounted Settings query, and the Feed settings module the same notice covers.
    expected: ['settings-overview', 'settings-whatsapp', 'settings-permissions-list', 'feed_settings-block', 'feed_settings-instagram-stats'],
  },
  {
    label: 'guest_id (a device of the person)',
    notice: () => noticeOf('guest_id', 7),
    expected: ['guest_id-device'],
  },
  {
    label: 'guest_id_devices (a device registered)',
    notice: () => noticeOf('guest_id_devices', 7),
    expected: ['guest_id_devices-list'],
  },
];

describe('a notice on the socket', () => {
  it.each(REFETCH.map((entry) => [entry.label] as const))('%s: refetches exactly the mounted queries the plan names, each once, and nothing else', async (label) => {
    const entry = REFETCH.find((candidate) => candidate.label === label)!;
    const { app, server } = await startApp(WITH_SOCKET);
    const socket = await goLive(app);
    const meBefore = meReads(server);

    socket.emit([entry.notice()]);
    await waitFor(() => expect(reads(server)[entry.expected[0]]).toBe(2));
    await settle(app);

    expect(Object.keys(extra(server)).sort()).toEqual([...entry.expected].sort());
    for (const count of Object.values(extra(server))) expect(count).toBe(1);

    // Only a me or settings notice makes the app read /me again.
    expect(meReads(server)).toBe(entry.label.startsWith('settings') ? meBefore + 1 : meBefore);
  });

  it('a me notice makes the app read /me again, and touches no query of this wave', async () => {
    const { app, server } = await startApp(WITH_SOCKET);
    const socket = await goLive(app);
    const meBefore = meReads(server);

    socket.emit([fakeNotice('me', 'profile', null, 'updated')]);
    await waitFor(() => expect(meReads(server)).toBe(meBefore + 1));
    await settle(app);

    expect(meReads(server)).toBe(meBefore + 1);
    expect(extra(server)).toEqual({});
  });

  it('two notices in one event make each module\'s keys stale once: department and employee together refetch the employee options once', async () => {
    const { app, server } = await startApp(WITH_SOCKET);
    const socket = await goLive(app);

    socket.emit([noticeOf('department'), noticeOf('employee', 7)]);
    await waitFor(() => expect(reads(server)['department-list']).toBe(2));
    await settle(app);

    expect(Object.keys(extra(server)).sort()).toEqual(
      ['career-options', 'department-list', 'employee-detail-7', 'employee-hod-birthdays', 'employee-hod-list', 'employee-list', 'employee-options'].sort(),
    );
    for (const count of Object.values(extra(server))) expect(count).toBe(1);
  });
});

describe('the pulse (socket off) makes the same invalidation', () => {
  it.each(['department', 'guest_id_devices', 'league'] as NoticeModule[])('%s: a higher version for the module refetches only the queries its manifest names', async (id) => {
    const { app, server } = await startApp(PULSE_ONLY);
    await waitFor(() => expect(server.requests('GET /sync/pulse')).toHaveLength(1));

    server.setVersion(id, 9100);
    await app.appState.set('background');
    await app.appState.set('active');
    const first = { department: 'department-list', guest_id_devices: 'guest_id_devices-list', league: 'league-state' }[id as 'department' | 'guest_id_devices' | 'league'];
    await waitFor(() => expect(reads(server)[first]).toBe(2));
    await settle(app);

    const expected = REFETCH.find((entry) => entry.label.startsWith(id))!.expected;
    expect(Object.keys(extra(server)).sort()).toEqual([...expected].sort());
  });
});
