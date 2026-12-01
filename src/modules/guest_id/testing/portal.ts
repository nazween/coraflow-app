/**
 * A stand-in for the Guest ID endpoints of the portal (wave D 5.7, task D-BE-08), for tests only. It keeps one phone's
 * registration in memory and answers as the real routes do: the same statuses, the same 403 reasons, the same 409 and 429
 * answers. The secret it hands out is made up. Nothing here is a real guest: every name, room and path is invented.
 */
import {
  apiError,
  conflict,
  created,
  forbidden,
  noContent,
  ok,
  rateLimited,
  validationFailed,
  type FakeRequest,
  type FakeServer,
} from '@/testing';

/** The device secret of the stand-in portal: 64 characters, like the real one. */
export const SECRET = `testsecret-${'0'.repeat(52)}`;
/** The e-mailed code the stand-in portal expects. */
export const CODE = '123456';

export type PortalStatus = 'none' | 'pending' | 'approved' | 'rejected' | 'revoked';

export interface GuestPortal {
  /** The registration behind the header: `none` means no row exists, so `devices/me` answers `no_device`. */
  status: PortalStatus;
  emailVerified: boolean;
  deviceName: string | null;
  /** The e-mailed code is too old: `verify` answers 409 `code_expired`. */
  codeExpired: boolean;
  /** Wrong codes so far; the fifth and later answer 429. */
  wrongCodes: number;
  /** `POST devices` answers 409 `device_limit`. */
  deviceLimit: boolean;
  /** Seconds: `POST devices` answers 429 with this Retry-After. */
  registrationLimited: number | null;
  /** The remote Guest ID service is down: the data routes answer 502 `upstream_failed`. */
  upstreamDown: boolean;
  guests: unknown;
  occupancy: unknown;
  photos: unknown;
  /** How many registrations were made. */
  registered: number;
}

/** In the house for any date a test looks at. */
const FAR = '2099-12-31';

export const GUESTS_PAYLOAD = {
  guests: [
    {
      room: '102',
      title: 'Ms',
      firstName: 'Test',
      lastName: 'Beta',
      nationality: 'FR',
      arrivalDate: '2026-11-18',
      departureDate: FAR,
      vipCode: '2',
      status: 'IN HOUSE',
      bookingRef: 'BK-2',
      tourOperator: 'Test Tours',
    },
    {
      room: '101',
      title: 'Mr',
      firstName: 'Test',
      lastName: 'Alpha',
      nationality: 'DE',
      arrivalDate: '2026-11-20',
      departureDate: FAR,
      vipCode: '1',
      status: 'IN HOUSE',
      bookingRef: 'BK-1',
    },
    {
      room: '101',
      title: 'Mrs',
      firstName: 'Test',
      lastName: 'Alpha',
      nationality: 'DE',
      arrivalDate: '2026-11-20',
      departureDate: FAR,
      status: 'IN HOUSE',
    },
    {
      room: '305',
      title: 'Mr',
      firstName: 'Test',
      lastName: 'Gamma',
      nationality: 'IT',
      arrivalDate: '2026-11-01',
      departureDate: FAR,
      status: 'IN HOUSE',
    },
  ],
};

export const OCCUPANCY_PAYLOAD = { occupancy: 87, occupiedRooms: 70, totalRooms: 80, adults: 140, children: 12 };

export const PHOTOS_PAYLOAD = {
  photos: {
    '2026-11-20_101_Mr Test Alpha': { filepath: 'photos/test-alpha.jpg', room_no: '101', guest_name: 'Mr Test Alpha' },
    '2026-11-18_102_Ms Test Beta': { filepath: 'photos/test beta.png', room_no: '102', guest_name: 'Ms Test Beta' },
  },
};

export function guestPortal(overrides: Partial<GuestPortal> = {}): GuestPortal {
  return {
    status: 'approved',
    emailVerified: true,
    deviceName: 'Test Phone',
    codeExpired: false,
    wrongCodes: 0,
    deviceLimit: false,
    registrationLimited: null,
    upstreamDown: false,
    guests: GUESTS_PAYLOAD,
    occupancy: OCCUPANCY_PAYLOAD,
    photos: PHOTOS_PAYLOAD,
    registered: 0,
    ...overrides,
  };
}

/** True when the request carries this phone's secret and a registration exists. */
function holdsDevice(portal: GuestPortal, request: FakeRequest): boolean {
  return portal.status !== 'none' && request.headers['x-guestid-device'] === SECRET;
}

/** The refusals of the data routes, in the portal's order; null when the phone may read. */
function gate(portal: GuestPortal, request: FakeRequest) {
  if (!holdsDevice(portal, request)) return forbidden('Register this phone for Guest ID first.', 'device_required');
  if (portal.status === 'pending') return forbidden('This phone is waiting for an Admin to approve it.', 'device_pending');
  if (portal.status !== 'approved') return forbidden('This phone no longer has access to Guest ID. Register it again.', 'device_revoked');
  if (portal.upstreamDown) return apiError('upstream_failed', 'Guest ID is not answering right now. Try again.', 502);
  return null;
}

/** Puts the six Guest ID routes on the fake server and returns the state they read, which a test may change at any time. */
export function installGuestIdRoutes(server: FakeServer, overrides: Partial<GuestPortal> = {}): GuestPortal {
  const portal = guestPortal(overrides);

  server.get('/guest-id/devices/me', (request) => {
    if (!holdsDevice(portal, request)) return ok({ status: 'no_device', email_verified: false, device: null });
    return ok({ status: portal.status, email_verified: portal.emailVerified, device: { id: 7, name: portal.deviceName } });
  });

  server.post(
    '/guest-id/devices',
    (request) => {
      if (portal.registrationLimited !== null) return rateLimited(portal.registrationLimited, 'Too many phone registrations. Wait a while and try again.');
      if (portal.deviceLimit) return conflict('device_limit', 'You already have two Guest ID phones. Ask an Admin to revoke one first.');
      const name = String((request.body as { device_name?: unknown } | null)?.device_name ?? '').trim();
      if (name === '') return validationFailed({ device_name: ['Enter a name for this phone.'] });
      portal.status = 'pending';
      portal.emailVerified = false;
      portal.deviceName = name;
      portal.codeExpired = false;
      portal.wrongCodes = 0;
      portal.registered += 1;
      return created({
        device: { id: 7, name, status: 'pending', email_verified: false },
        device_secret: SECRET,
        requires_verification: true,
      });
    },
    { idempotency: 'nostore' },
  );

  server.post(
    '/guest-id/devices/verify',
    (request) => {
      if (!holdsDevice(portal, request)) return forbidden('Register this phone for Guest ID first.', 'device_required');
      if (portal.wrongCodes >= 5) return rateLimited(600, 'Too many wrong codes. Wait a few minutes and try again.');
      if (portal.codeExpired) return conflict('code_expired', 'That code has expired. Remove this phone and register it again.');
      const code = String((request.body as { code?: unknown } | null)?.code ?? '');
      if (code !== CODE) {
        portal.wrongCodes += 1;
        return validationFailed({ code: ['That code is not right.'] });
      }
      portal.emailVerified = true;
      return ok({ status: portal.status, email_verified: true });
    },
    { idempotency: 'required' },
  );

  server.delete(
    '/guest-id/devices/me',
    (request) => {
      if (!holdsDevice(portal, request)) return conflict('no_device', 'This phone has no Guest ID registration to remove.');
      if (portal.status !== 'pending' || portal.emailVerified) {
        return conflict('not_removable', 'Only a phone that is waiting and has not verified its e-mail can be removed.');
      }
      portal.status = 'none';
      portal.deviceName = null;
      return noContent();
    },
    { idempotency: 'required' },
  );

  server.get('/guest-id/guests', (request) => gate(portal, request) ?? ok(portal.guests));
  server.get('/guest-id/occupancy', (request) => gate(portal, request) ?? ok(portal.occupancy));
  server.get('/guest-id/photos', (request) => gate(portal, request) ?? ok(portal.photos));

  return portal;
}

/** Every request in the log whose path starts with `/guest-id/`. */
export function guestIdRequests(server: FakeServer) {
  return server.requests().filter((entry) => entry.path.startsWith('/guest-id/'));
}
