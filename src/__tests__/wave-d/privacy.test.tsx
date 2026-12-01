/**
 * D-APP-50, acceptance 4 (PrivacyTest): after one screen of each module that must not be written to disk has loaded
 * through the fake server, the dehydrated query cache holds no key that starts with those module ids. The Guest ID
 * device header is on the Guest ID data requests and on no other request in the log.
 *
 * The six modules are employee, survey, guest_id, guest_id_devices, signin_admin and activity_log (wave-D.md section
 * 4.3). The persister is the app's own, with the no-persist set the real manifests declare, so a module that forgot
 * `persist: false` and also forgot `meta.persist: false` on its query shows up here. A department query is written on
 * purpose: if the blob were simply empty, that row would be missing too.
 *
 * The device secret and every person are made up (TEST0006, TP9001 style). The header value is the stand-in portal's
 * secret, never a real device.
 */
import { dehydrate, type QueryClient } from '@tanstack/react-query';
import { configure, screen } from '@testing-library/react-native';
import React from 'react';

import { resetNetMonitor } from '@/lib/net';
import { createRegistry } from '@/lib/modules';
import { createPersister } from '@/lib/query';
import { UserLogScreen } from '@/modules/activity_log/screens/UserLogScreen';
import { installActivityLogRoutes, userLog } from '@/modules/activity_log/testing/fixtures';
import { HrListScreen } from '@/modules/employee/screens/HrListScreen';
import { installEmployeeRoutes, person } from '@/modules/employee/testing/fixtures';
import { GuestsScreen } from '@/modules/guest_id/screens/GuestsScreen';
import { SECRET, installGuestIdRoutes } from '@/modules/guest_id/testing/portal';
import { setDeviceSecret } from '@/modules/guest_id/deviceSecret';
import { DevicesScreen } from '@/modules/guest_id_devices/screens/DevicesScreen';
import { device, installDeviceRoutes } from '@/modules/guest_id_devices/testing/portal';
import { SigninMethodsScreen } from '@/modules/signin_admin/screens/SigninMethodsScreen';
import { RoundsScreen } from '@/modules/survey/screens/RoundsScreen';
import { surveyPortal } from '@/modules/survey/testing/portal';
import { createFakeServer, createTestQueryClient, ok, renderWithApp, staffIdOf } from '@/testing';

import { NO_PERSIST_IDS, WAVE_D_MANIFESTS, waveDMe, type WaveDId } from './kit';

configure({ asyncUtilTimeout: 8000 });

const registry = createRegistry(WAVE_D_MANIFESTS, { strict: true });

/** The task that owns each module (wave-D.md section 7), named when a key of that module reaches the disk. */
const OWNER: Record<WaveDId, string> = {
  employee: 'D-APP-01 / D-APP-02',
  department: 'D-APP-03',
  career: 'D-APP-04',
  survey: 'D-APP-05',
  league: 'D-APP-06 / D-APP-07',
  feed_settings: 'D-APP-08',
  guest_id: 'D-APP-09',
  guest_id_devices: 'D-APP-09',
  settings: 'D-APP-10 / D-APP-11 / D-APP-12',
  signin_admin: 'D-APP-13',
  activity_log: 'D-APP-14',
};

/** The roots of the keys the persister would write. */
function dehydratedRoots(client: QueryClient): string[] {
  const persistence = createPersister({
    getUserId: () => 9006,
    isSharedDevice: () => false,
    noPersistModules: registry.noPersistModules(),
    storage: null,
  });
  return dehydrate(client, persistence.dehydrateOptions).queries.map((query) => String(query.queryKey[0]));
}

beforeEach(() => {
  resetNetMonitor();
});

describe('PrivacyTest', () => {
  it('writes no key of employee, survey, guest_id, guest_id_devices, signin_admin or activity_log, and sends X-GuestId-Device only on /guest-id/ requests', async () => {
    const server = createFakeServer();
    const staffId = staffIdOf('sysadmin');
    installEmployeeRoutes(server, [person(1)]);
    surveyPortal(undefined, server);
    installGuestIdRoutes(server);
    installDeviceRoutes(server, [device(1)]);
    installActivityLogRoutes(server, { users: [userLog(1)] });
    server.get('/admin/signin-methods/:id', () =>
      ok({
        pin: { status: 'on', set_at: '2026-11-20T15:00:00+05:00', devices: 1 },
        can_use_pin: true,
        can_use_passkey: true,
        passkeys: [],
        google: { connected: false, email: null },
        apple: { connected: false, email: null },
      }),
    );
    await setDeviceSecret(staffId, SECRET);

    const client = createTestQueryClient();
    await renderWithApp(
      <>
        <HrListScreen />
        <RoundsScreen />
        <GuestsScreen staffId={staffId} />
        <DevicesScreen />
        <SigninMethodsScreen id="12" />
        <UserLogScreen />
      </>,
      { server, client, session: waveDMe('sysadmin'), manifests: WAVE_D_MANIFESTS },
    );

    // One screen of each module has actually loaded, so the cache holds its answers and not an empty placeholder.
    await screen.findByTestId('employee-row-501');
    await screen.findByText('Test round 2027');
    await screen.findByTestId('guest-row-room:101');
    await screen.findByText('Test Phone 1');
    await screen.findByTestId('signin-pin-card');
    await screen.findByTestId('user-log-screen');
    await screen.findByText('Mon, Nov 23, 2026 9:01 AM', { exact: false });

    for (const id of NO_PERSIST_IDS) {
      const held = client.getQueryCache().findAll({ queryKey: [id] });
      expect({ id, inMemory: held.length > 0, succeeded: held.some((query) => query.state.status === 'success') }).toEqual({
        id,
        inMemory: true,
        succeeded: true,
      });
    }

    // A module this wave does persist: if dehydration dropped everything, this row would be missing too.
    client.setQueryData(['department', 'list'], { data: [], meta: {} });
    const roots = dehydratedRoots(client);
    expect(roots).toContain('department');
    const leaked = roots.filter((root) => (NO_PERSIST_IDS as readonly string[]).includes(root));
    expect(leaked.map((root) => `${root} (${OWNER[root as WaveDId]})`)).toEqual([]);

    const withHeader = server.requests().filter((entry) => entry.headers['x-guestid-device'] !== undefined);
    expect(withHeader.length).toBeGreaterThan(0);
    for (const entry of withHeader) {
      expect({ path: entry.path, header: entry.headers['x-guestid-device'] }).toEqual({
        path: expect.stringMatching(/^\/guest-id\//),
        header: SECRET,
      });
      expect(entry.url).not.toContain(SECRET);
    }
    // The admin device list is /admin/guest-id/..., and every other module's read, so the header must not ride along.
    const outside = server.requests().filter((entry) => !entry.path.startsWith('/guest-id/'));
    expect(outside.length).toBeGreaterThan(0);
    expect(outside.every((entry) => entry.headers['x-guestid-device'] === undefined)).toBe(true);
    expect(server.requests('GET /admin/guest-id/devices').some((entry) => entry.headers['x-guestid-device'] !== undefined)).toBe(false);
  });
});
