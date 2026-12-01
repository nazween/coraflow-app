/**
 * A small fake portal for the Email authentication tests: SET-10 and SET-11 of wave D section 5.8, answering as the real
 * endpoints do (the website's validation rules, `password_configured` and never the password, a test email to the caller's own
 * address). Only tests import this. Made-up data only.
 */
import { apiError, createFakeServer, ok, rateLimited, validationFailed, type FakeReply, type FakeServer } from '@/testing';

import { Gate } from '../../notifications/testing/portal';

export const EMAIL_AUTH_ACCESS = 'settings.email_auth';
export const SETTINGS_ACCESS = 'settings.access';

export interface MailState {
  smtp_host: string;
  smtp_port: number;
  smtp_encryption: 'tls' | 'ssl' | 'none';
  smtp_username: string;
  from_email: string;
  from_name: string;
  password_configured: boolean;
  source: 'database' | 'environment';
}

export interface MailPortal {
  server: FakeServer;
  state: MailState;
  /** The passwords the server was given, in order, so that a test can see that one was (or was not) sent. */
  passwords: string[];
  gates: { save: Gate; test: Gate };
  testEmail: {
    /** `rate` answers 429, `upstream` answers 502, `own` answers 409 (the person's own address is not valid). */
    fail: null | 'rate' | 'upstream' | 'own';
    sent: number;
  };
}

export interface MailPortalOptions {
  state?: Partial<MailState>;
}

const ENCRYPTIONS = ['tls', 'ssl', 'none'];

function snapshot(state: MailState): MailState {
  return { ...state };
}

export function createMailPortal(options: MailPortalOptions = {}): MailPortal {
  const server = createFakeServer();
  const saveGate = new Gate();
  const testGate = new Gate();
  const portal: MailPortal = {
    server,
    state: {
      smtp_host: 'mail.example.test',
      smtp_port: 587,
      smtp_encryption: 'tls',
      smtp_username: 'sender',
      from_email: 'portal@example.test',
      from_name: 'Test Resort',
      password_configured: true,
      source: 'database',
      ...options.state,
    },
    passwords: [],
    gates: { save: saveGate, test: testGate },
    testEmail: { fail: null, sent: 0 },
  };

  server.get('/admin/settings/email-authentication', () => ok(snapshot(portal.state)));

  server.put(
    '/admin/settings/email-authentication',
    async (req): Promise<FakeReply> => {
      await saveGate.wait();
      const body = (req.body ?? {}) as Record<string, unknown>;
      const fields: Record<string, string[]> = {};
      if (typeof body.smtp_host !== 'string' || !/^[A-Za-z0-9.-]+$/.test(body.smtp_host)) {
        fields.smtp_host = ['Enter the SMTP host without a protocol or path.'];
      }
      const port = body.smtp_port;
      if (typeof port !== 'number' || !Number.isInteger(port) || port < 1 || port > 65535) {
        fields.smtp_port = ['The smtp port must be between 1 and 65535.'];
      }
      if (typeof body.smtp_encryption !== 'string' || !ENCRYPTIONS.includes(body.smtp_encryption)) {
        fields.smtp_encryption = ['The selected smtp encryption is invalid.'];
      }
      if (typeof body.from_email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.from_email)) {
        fields.from_email = ['The from email must be a valid email address.'];
      }
      if (typeof body.from_name !== 'string' || body.from_name.trim() === '') {
        fields.from_name = ['The from name field is required.'];
      }
      if (Object.keys(fields).length > 0) return validationFailed(fields);

      portal.state = {
        ...portal.state,
        smtp_host: body.smtp_host as string,
        smtp_port: port as number,
        smtp_encryption: body.smtp_encryption as MailState['smtp_encryption'],
        smtp_username: typeof body.smtp_username === 'string' ? body.smtp_username : '',
        from_email: body.from_email as string,
        from_name: body.from_name as string,
        source: 'database',
      };
      if (typeof body.smtp_password === 'string' && body.smtp_password.trim() !== '') {
        portal.passwords.push(body.smtp_password);
        portal.state.password_configured = true;
      }
      return ok(snapshot(portal.state));
    },
    { idempotency: 'required' },
  );

  server.post(
    '/admin/settings/email-authentication/test',
    async (): Promise<FakeReply> => {
      await testGate.wait();
      if (portal.testEmail.fail === 'rate') return rateLimited(60, 'Too many test emails. Try again in a minute.');
      if (portal.testEmail.fail === 'own') {
        return apiError('conflict', 'Your account needs a valid email address before you can send a test email.', 409, {
          reason: 'own_email_invalid',
        });
      }
      if (portal.testEmail.fail === 'upstream') {
        return apiError('upstream_failed', 'The test email could not be sent. Check the saved settings and try again.', 502);
      }
      portal.testEmail.sent += 1;
      return ok({ ok: true, message: 'Test email sent to your own address.' });
    },
    { idempotency: 'required' },
  );

  return portal;
}
