/**
 * A stand-in for the personal push endpoints of the portal (task Y-BE-01, docs/api/v1/push-preferences.md), for tests only. It keeps one
 * person's settings in memory and answers as the real routes do: the same JSON, the same 422 for an unknown or locked key, the same
 * 202 / 200 for the test push and the same 429 after three a minute. Everything here is made up.
 */
import { apiError, ok, rateLimited, validationFailed, type FakeRequest, type FakeServer } from '@/testing';

/** The thirteen groups of the contract, in the server's order, with its labels. */
export const CATEGORY_ROWS: readonly { key: string; label: string }[] = [
  { key: 'tasks', label: 'Tasks' },
  { key: 'exit_pass', label: 'Exit passes' },
  { key: 'gate_pass', label: 'Gate passes' },
  { key: 'trips_events', label: 'Trips and events' },
  { key: 'buggy', label: 'Buggy requests' },
  { key: 'wifi', label: 'WiFi' },
  { key: 'housekeeping', label: 'Housekeeping' },
  { key: 'city_ledger', label: 'City ledger' },
  { key: 'accommodation', label: 'Accommodation' },
  { key: 'audit', label: 'CoraAudit and FSMS' },
  { key: 'attendance', label: 'Attendance' },
  { key: 'feed', label: 'Feed posts and mentions' },
  { key: 'general', label: 'General' },
];

export interface PushPrefsPortal {
  sound: boolean;
  /** The groups the person muted, as the server stores them. */
  muted: string[];
  /** Rows appended to the answer as they are (a group the app does not know, a broken row). */
  extraRows: unknown[];
  /** The person's active phones. */
  devices: number;
  /** Tests allowed a minute before the 429. */
  testsPerMinute: number;
  testsSent: number;
  /** Seconds the 429 asks to wait. */
  retryAfter: number;
  /** The next this many saves answer 503. */
  failSaves: number;
  /** The next this many reads answer 500 (a failure the client does not retry by itself). */
  failReads: number;
  /** The body of every save, in order. */
  saves: Record<string, unknown>[];
  /** While set, every save waits for it before it answers (a request that is still on the wire). */
  hold: Promise<void> | null;
}

export function createPushPrefsPortal(overrides: Partial<PushPrefsPortal> = {}): PushPrefsPortal {
  return {
    sound: true,
    muted: [],
    extraRows: [],
    devices: 2,
    testsPerMinute: 3,
    testsSent: 0,
    retryAfter: 42,
    failSaves: 0,
    failReads: 0,
    saves: [],
    hold: null,
    ...overrides,
  };
}

/** The answer of `GET` and `PUT`, as the portal builds it from the state. */
export function preferencesAnswer(portal: PushPrefsPortal) {
  return {
    sound: portal.sound,
    categories: [
      ...CATEGORY_ROWS.map(({ key, label }) => ({
        key,
        label,
        enabled: key === 'general' ? true : !portal.muted.includes(key),
        locked: key === 'general',
      })),
      ...portal.extraRows,
    ],
  };
}

function fieldsOf(request: FakeRequest): Record<string, unknown> {
  return (request.body ?? {}) as Record<string, unknown>;
}

/** Registers the three routes on `server` and returns the state they read and write. */
export function installPushPrefsRoutes(server: FakeServer, overrides: Partial<PushPrefsPortal> = {}): PushPrefsPortal {
  const portal = createPushPrefsPortal(overrides);

  server.get('/me/push-preferences', () => {
    if (portal.failReads > 0) {
      portal.failReads -= 1;
      return apiError('server_error', 'Something went wrong on our side.', 500);
    }
    return ok(preferencesAnswer(portal));
  });

  server.put(
    '/me/push-preferences',
    async (request) => {
      const body = fieldsOf(request);
      portal.saves.push({ ...body });
      if (portal.hold) await portal.hold;
      if (portal.failSaves > 0) {
        portal.failSaves -= 1;
        return apiError('busy', 'The system is busy. Please try again in a moment.', 503, { headers: { 'Retry-After': '1' } });
      }
      if (body.sound === undefined && body.muted === undefined) {
        return validationFailed({ sound: ['Send the sound setting, the muted list, or both.'] });
      }
      if (body.muted !== undefined) {
        const list = Array.isArray(body.muted) ? (body.muted as unknown[]) : [];
        const errors: Record<string, string[]> = {};
        list.forEach((key, index) => {
          if (key === 'general') errors[`muted.${index}`] = ['That notification group is always on and cannot be muted.'];
          else if (!CATEGORY_ROWS.some((row) => row.key === key) && !portal.extraRows.some((row) => (row as { key?: unknown }).key === key)) {
            errors[`muted.${index}`] = ['That notification group does not exist.'];
          }
        });
        if (Object.keys(errors).length > 0) return validationFailed(errors);
        portal.muted = list.map(String);
      }
      if (body.sound !== undefined) portal.sound = body.sound === true;
      return ok(preferencesAnswer(portal));
    },
    { idempotency: 'required' },
  );

  server.post(
    '/me/push-test',
    () => {
      if (portal.testsSent >= portal.testsPerMinute) return rateLimited(portal.retryAfter, 'Too many test notifications. Please wait a minute and try again.');
      portal.testsSent += 1;
      if (portal.devices === 0) return ok({ devices: 0 });
      return ok({ devices: portal.devices }, {}, 202);
    },
    { idempotency: 'required' },
  );

  return portal;
}
