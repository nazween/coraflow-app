/**
 * A stand-in for the staff WiFi endpoints of the portal (wave A plan 3.5, task A-BE-50), for tests only. It keeps one person's
 * WiFi state in memory and answers as the real routes do: the same JSON, the same 202 / 201, the same 422 and 429. The on-site
 * machine that applies a reset is a method (`applyReset`), so a test decides when "about a minute" has passed.
 * Everything here is made up: the codes, the addresses and the device names belong to nobody.
 */
import {
  apiError,
  created,
  notFound,
  ok,
  rateLimited,
  validationFailed,
  type FakeRequest,
  type FakeServer,
} from '@/testing';

export type PortalStatus = 'none' | 'active' | 'pending_sync' | 'failed';

export interface PortalDevice {
  mac: string;
  name: string | null;
  /** ISO 8601 with an offset. */
  since: string;
  /** A sign-out job is waiting for the relay. */
  signingOut: boolean;
}

export interface WifiPortal {
  status: PortalStatus;
  /** The plain code, or null (no code yet, or the first one is still being made). */
  code: string | null;
  /** What the server says the parts are; null = split the code as "two words and two digits" like the real one. */
  codeParts: string[] | null;
  rotatedAt: string | null;
  deviceLimit: number;
  maxDevices: number;
  devices: PortalDevice[];
  resetsLeft: number;
  /** Seconds the server asks to wait once no resets are left. */
  retryAfter: number;
  pending: { id: number; requested_limit: number; created_at: string } | null;
  isApprover: boolean;
  pendingRequests: number;
  /** The next codes the on-site machine hands out. */
  nextCodes: string[];
  /** Answer GET /wifi with this status code instead (403, 404, 500). */
  readFails: number | null;
  /** The sign-out limiter (10 an hour) is used up: the next sign-out answers 429 with this many seconds. */
  signOutWait: number | null;
  /** The on-site machine applies the pending reset: a new code, every device signed out, status active. */
  applyReset(): void;
  /** The on-site machine reports the pending reset failed. */
  failReset(): void;
  /** The gateway finished signing a device out. */
  finishSignOut(mac: string): void;
}

const NOW = () => new Date().toISOString();
const MINUTES_AGO = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

/** A device that signed in a while ago, with a made-up address. */
export function device(name: string | null, mac: string, minutesAgo = 30): PortalDevice {
  return { mac, name, since: MINUTES_AGO(minutesAgo), signingOut: false };
}

export const PHONE = device('Test Phone', 'AA:BB:CC:00:11:22', 25);
export const TABLET = device('Test Tablet', 'AA:BB:CC:9C:21:7F', 3 * 24 * 60);

const WORDS = ['coral', 'moon', 'lagoon', 'breeze', 'sunset', 'palm', 'reef', 'shell'];

/** Splits "coralmoon47" into ["coral", "moon", "47"], as the real server does with its word list. */
export function splitCode(code: string | null): string[] {
  if (code === null) return [];
  const match = /^([a-z]+)([0-9]{2})$/.exec(code);
  if (match) {
    for (let cut = 1; cut < match[1].length; cut += 1) {
      const first = match[1].slice(0, cut);
      const second = match[1].slice(cut);
      if (WORDS.includes(first) && WORDS.includes(second)) return [first, second, match[2]];
    }
  }
  return [code];
}

/** The body of GET /wifi for the stand-in's state. */
export function answerOf(portal: WifiPortal): Record<string, unknown> {
  const hasCode = portal.code !== null;
  return {
    has_code: hasCode,
    status: portal.status,
    code: portal.code,
    code_parts: portal.codeParts ?? splitCode(portal.code),
    rotated_at: portal.rotatedAt,
    error: null,
    device_limit: portal.deviceLimit,
    max_devices: portal.maxDevices,
    devices: portal.devices.map((item) => ({
      mac: item.mac,
      mac_tail: `…${item.mac.slice(-8)}`,
      name: item.name ?? 'Device',
      since: item.since,
      signing_out: item.signingOut,
    })),
    devices_used: portal.devices.length,
    slots_free: Math.max(0, portal.deviceLimit - portal.devices.length),
    last_sync: NOW(),
    resets: {
      limit: 3,
      left: portal.resetsLeft,
      retry_after: portal.resetsLeft === 0 ? portal.retryAfter : null,
    },
    device_request: {
      pending: portal.pending,
      can_request: hasCode && portal.deviceLimit < portal.maxDevices && portal.pending === null,
      at_maximum: hasCode && portal.deviceLimit >= portal.maxDevices,
    },
    is_approver: portal.isApprover,
    pending_requests: portal.pendingRequests,
  };
}

/** Installs the four routes on a fake server and returns the state behind them. Pass what a test needs to start from. */
export function installWifiRoutes(server: FakeServer, overrides: Partial<WifiPortal> = {}): WifiPortal {
  const portal: WifiPortal = {
    status: 'active',
    code: 'coralmoon47',
    codeParts: null,
    rotatedAt: MINUTES_AGO(3 * 24 * 60),
    deviceLimit: 2,
    maxDevices: 5,
    devices: [{ ...PHONE }, { ...TABLET }],
    resetsLeft: 3,
    retryAfter: 5 * 3600,
    pending: null,
    isApprover: false,
    pendingRequests: 0,
    nextCodes: ['lagoonbreeze88', 'sunsetpalm23', 'reefshell61'],
    readFails: null,
    signOutWait: null,
    applyReset() {
      portal.code = portal.nextCodes.shift() ?? 'palmreef19';
      portal.status = 'active';
      portal.rotatedAt = NOW();
      portal.devices = [];
    },
    failReset() {
      portal.status = 'failed';
    },
    finishSignOut(mac: string) {
      portal.devices = portal.devices.filter((item) => item.mac.toUpperCase() !== mac.toUpperCase());
    },
    ...overrides,
  };

  server.get('/wifi', () => {
    if (portal.readFails === 403) return apiError('forbidden', "You don't have access to this.", 403);
    if (portal.readFails === 404) return notFound();
    if (portal.readFails !== null) return apiError('server_error', 'Something broke.', portal.readFails);
    return ok(answerOf(portal));
  });

  server.post(
    '/wifi/reset',
    () => {
      if (portal.status === 'pending_sync') {
        return validationFailed({}, 'A reset is already in progress.');
      }
      if (portal.resetsLeft <= 0) return rateLimited(portal.retryAfter, 'You have used all your resets for today.');
      portal.resetsLeft -= 1;
      portal.status = 'pending_sync';
      return ok({ status: 'pending_sync' }, {}, 202);
    },
    { idempotency: 'required' },
  );

  server.post(
    '/wifi/devices/:mac/sign-out',
    (req: FakeRequest) => {
      if (portal.signOutWait !== null) return rateLimited(portal.signOutWait, 'Too many sign-outs.');
      const mac = String(req.params.mac).toUpperCase().replace(/-/g, ':');
      const found = portal.devices.find((item) => item.mac.toUpperCase() === mac);
      if (!found) return notFound();
      found.signingOut = true;
      return ok({ mac, signing_out: true }, {}, 202);
    },
    { idempotency: 'required' },
  );

  server.post(
    '/wifi/device-requests',
    (req: FakeRequest) => {
      const reason = String((req.body as { reason?: unknown } | null)?.reason ?? '').trim();
      if (reason.length < 5 || reason.length > 500) {
        return validationFailed({ reason: ['The reason must be between 5 and 500 characters.'] });
      }
      if (portal.pending !== null || portal.deviceLimit >= portal.maxDevices) {
        return validationFailed({}, 'You cannot ask for another device right now.');
      }
      portal.pending = { id: 41, requested_limit: portal.deviceLimit + 1, created_at: NOW() };
      return created({ ...portal.pending, status: 'pending' });
    },
    { idempotency: 'required' },
  );

  return portal;
}
