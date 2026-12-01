/**
 * A small fake portal for the Notifications tests: the endpoints of wave D section 5.8 (SET-03 to SET-09), answering as the real
 * ones do, with the state in plain objects a test can change between two requests. Only tests import this.
 *
 * Made-up data only: no real addresses, names or keys.
 */
import { apiError, createFakeServer, ok, rateLimited, validationFailed, type FakeReply, type FakeServer } from '@/testing';

export const SETTINGS_ACCESS = 'settings.access';

/** A PNG data URI the screen can draw. The tests tell two codes apart by this text. */
export const QR_ONE = 'data:image/png;base64,QRCODEONEAAAAAAAAAAAAAAAAAAAAAA';
export const QR_TWO = 'data:image/png;base64,QRCODETWOBBBBBBBBBBBBBBBBBBBBBB';

export interface PortalSettings {
  channels: { email_enabled: boolean; whatsapp_enabled: boolean };
  preferred_mobile_channel: string | null;
  gateway: { provider: string; base_url: string; instance: string; key_configured: boolean };
  exit_pass: { whatsapp_enabled: boolean; email_enabled: boolean };
}

export interface PortalStatus {
  enabled: boolean;
  connected: boolean;
  state: string;
  message: string;
}

/** Holds an answer back until the test lets it go, so that the screen can be looked at while a request is out. */
export class Gate {
  private open: (() => void) | null = null;
  private pending: Promise<void> | null = null;

  hold(): void {
    if (this.pending) return;
    this.pending = new Promise<void>((resolve) => {
      this.open = resolve;
    });
  }

  release(): void {
    this.open?.();
    this.open = null;
    this.pending = null;
  }

  async wait(): Promise<void> {
    if (this.pending) await this.pending;
  }
}

export interface Portal {
  server: FakeServer;
  /**
   * Holds the answer of the status read, of the pairing request, of a save or of the settings read until the test calls
   * release().
   */
  gates: { status: Gate; pair: Gate; save: Gate; settings: Gate };
  settings: PortalSettings;
  /** What the gateway says now. A test changes it to play "the phone was scanned". */
  status: PortalStatus;
  pairing: {
    /** The codes the next pairing requests hand out, in order (the last one repeats). */
    codes: (string | null)[];
    /** `rate` answers 429, `gateway` answers 502. */
    fail: null | 'rate' | 'gateway';
    calls: number;
  };
  testMessage: {
    /** `rate` answers 429, `unregistered` answers 422 on the number, `disabled` answers 409. */
    fail: null | 'rate' | 'unregistered' | 'disabled' | 'gateway';
    sent: { phone_number: string; message: string | null }[];
  };
}

export const DISCONNECTED: PortalStatus = { enabled: true, connected: false, state: 'close', message: 'WhatsApp is disconnected.' };
export const CONNECTED: PortalStatus = { enabled: true, connected: true, state: 'open', message: 'WhatsApp is connected.' };

export interface PortalOptions {
  status?: Partial<PortalStatus>;
  settings?: Partial<PortalSettings>;
  /** The status read answers late: the card shows Checking until the test calls `gates.status.release()`. */
  holdStatus?: boolean;
}

/** The server's own whole-screen answer, copied so that a test's object is never changed by the app's reads. */
function snapshot(settings: PortalSettings): PortalSettings {
  return JSON.parse(JSON.stringify(settings)) as PortalSettings;
}

function isFlag(value: unknown): value is boolean {
  return typeof value === 'boolean';
}

export function createPortal(options: PortalOptions = {}): Portal {
  const server = createFakeServer();
  const statusGate = new Gate();
  const pairGate = new Gate();
  const saveGate = new Gate();
  const settingsGate = new Gate();
  const portal: Portal = {
    server,
    gates: { status: statusGate, pair: pairGate, save: saveGate, settings: settingsGate },
    settings: {
      channels: { email_enabled: true, whatsapp_enabled: true },
      preferred_mobile_channel: null,
      gateway: { provider: 'evolution', base_url: 'https://gateway.example.test', instance: 'test-instance', key_configured: true },
      exit_pass: { whatsapp_enabled: true, email_enabled: false },
      ...options.settings,
    },
    status: { ...DISCONNECTED, ...options.status },
    pairing: { codes: [QR_ONE, QR_TWO], fail: null, calls: 0 },
    testMessage: { fail: null, sent: [] },
  };

  if (options.holdStatus) statusGate.hold();

  server.get('/admin/notification-settings', async () => {
    await settingsGate.wait();
    return ok(snapshot(portal.settings));
  });

  server.get('/admin/notification-settings/whatsapp', async () => {
    await statusGate.wait();
    return ok({ ...portal.status, checked_at: '2026-11-23T10:00:00+05:00' });
  });

  server.put(
    '/admin/notification-settings/channels',
    async (req) => {
      await saveGate.wait();
      const body = (req.body ?? {}) as Record<string, unknown>;
      if (!isFlag(body.email_enabled) || !isFlag(body.whatsapp_enabled)) {
        return validationFailed({ email_enabled: ['The email enabled field is required.'] });
      }
      portal.settings.channels = { email_enabled: body.email_enabled, whatsapp_enabled: body.whatsapp_enabled };
      portal.status = { ...portal.status, enabled: body.whatsapp_enabled };
      return ok(snapshot(portal.settings));
    },
    { idempotency: 'required' },
  );

  server.put(
    '/admin/notification-settings/exit-pass',
    async (req) => {
      await saveGate.wait();
      const body = (req.body ?? {}) as Record<string, unknown>;
      if (!isFlag(body.whatsapp_enabled) || !isFlag(body.email_enabled)) {
        return validationFailed({ whatsapp_enabled: ['The whatsapp enabled field is required.'] });
      }
      portal.settings.exit_pass = { whatsapp_enabled: body.whatsapp_enabled, email_enabled: body.email_enabled };
      return ok(snapshot(portal.settings));
    },
    { idempotency: 'required' },
  );

  server.put(
    '/admin/notification-settings/evolution',
    async (req) => {
      await saveGate.wait();
      const body = (req.body ?? {}) as Record<string, unknown>;
      if (typeof body.base_url === 'string' && body.base_url !== '' && !/^https?:\/\//i.test(body.base_url)) {
        return validationFailed({ base_url: ['The gateway address must start with http:// or https://.'] });
      }
      if (typeof body.base_url === 'string' && body.base_url !== '') portal.settings.gateway.base_url = body.base_url;
      if (typeof body.instance === 'string' && body.instance !== '') portal.settings.gateway.instance = body.instance;
      if (typeof body.api_key === 'string' && body.api_key !== '') portal.settings.gateway.key_configured = true;
      return ok(snapshot(portal.settings));
    },
    { idempotency: 'required' },
  );

  server.post(
    '/admin/notification-settings/whatsapp/pair',
    async (): Promise<FakeReply> => {
      portal.pairing.calls += 1;
      await pairGate.wait();
      if (portal.pairing.fail === 'rate') return rateLimited(60, 'Too many attempts. Try again in a minute.');
      if (portal.pairing.fail === 'gateway') {
        return apiError('upstream_failed', 'Could not start WhatsApp pairing. Check the gateway settings and try again.', 502);
      }
      const codes = portal.pairing.codes;
      const code = codes[Math.min(portal.pairing.calls - 1, codes.length - 1)] ?? null;
      return ok({
        qr_code: code,
        message: code === null ? 'WhatsApp is already connected.' : 'Scan this code with the resort phone.',
      });
    },
    { idempotency: 'required' },
  );

  server.post(
    '/admin/notification-settings/whatsapp/test',
    (req): FakeReply => {
      const body = (req.body ?? {}) as { kind?: string; phone_number?: string; message?: string };
      if (portal.testMessage.fail === 'rate') return rateLimited(60, 'Too many test messages. Try again in a minute.');
      if (portal.testMessage.fail === 'disabled') {
        return apiError('conflict', 'WhatsApp is not enabled or API key is missing.', 409, { reason: 'whatsapp_disabled' });
      }
      if (portal.testMessage.fail === 'gateway') {
        return apiError('upstream_failed', 'Could not send the WhatsApp message. Check the gateway and try again.', 502);
      }
      if (body.kind !== 'message') return validationFailed({ kind: ['Choose which test to run: connection or message.'] });
      if (typeof body.phone_number !== 'string' || !/^\+960\d{7}$/.test(body.phone_number)) {
        return validationFailed({
          phone_number: ['Please enter the number in international format with +countrycode (e.g. +4179xxxxxxx).'],
        });
      }
      if (portal.testMessage.fail === 'unregistered') {
        return validationFailed({ phone_number: ['This number is not registered on WhatsApp.'] });
      }
      portal.testMessage.sent.push({ phone_number: body.phone_number, message: body.message ?? null });
      return ok({ ok: true, message: 'Test WhatsApp message sent successfully.' });
    },
    { idempotency: 'required' },
  );

  return portal;
}
