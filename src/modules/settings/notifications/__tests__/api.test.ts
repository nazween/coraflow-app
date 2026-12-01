import { ApiError, api } from '@/lib/api';

import {
  GatewayAnswerError,
  fetchNotificationSettings,
  fetchWhatsAppStatus,
  isGatewayFailure,
  isRateLimited,
  mayHaveBeenSent,
  requestPairing,
  saveChannels,
  saveExitPass,
  saveGateway,
  sendTestMessage,
} from '../api';

jest.mock('@/lib/api', () => {
  const actual = jest.requireActual('@/lib/api');
  return { ...actual, api: { get: jest.fn(), post: jest.fn(), put: jest.fn() } };
});

const mocked = api as unknown as Record<'get' | 'post' | 'put', jest.Mock>;

const SETTINGS = {
  channels: { email_enabled: true, whatsapp_enabled: true },
  preferred_mobile_channel: null,
  gateway: { provider: 'evolution', base_url: 'https://gateway.example.test', instance: 'test-instance', key_configured: true },
  exit_pass: { whatsapp_enabled: true, email_enabled: false },
};

const STATUS = { enabled: true, connected: false, state: 'close', message: 'WhatsApp is disconnected.', checked_at: '2026-11-23T10:00:00+05:00' };

const apiError = (status: number, code: string) => new ApiError({ status, code, message: 'Refused.' });

beforeEach(() => {
  for (const verb of Object.values(mocked)) verb.mockReset();
});

describe('reads', () => {
  it('reads the screen and checks the answer', async () => {
    mocked.get.mockResolvedValue({ data: SETTINGS, meta: {} });
    const signal = new AbortController().signal;

    const result = await fetchNotificationSettings(signal);

    expect(mocked.get).toHaveBeenCalledWith('/admin/notification-settings', { signal });
    expect(result.data).toEqual(SETTINGS);
  });

  it('refuses an answer that is not the contract', async () => {
    mocked.get.mockResolvedValue({ data: { channels: {} }, meta: {} });
    await expect(fetchNotificationSettings()).rejects.toThrow();
  });

  it('asks for the WhatsApp state WITHOUT fresh by default (the server may answer from its 30-second memory)', async () => {
    mocked.get.mockResolvedValue({ data: STATUS, meta: {} });

    await fetchWhatsAppStatus();

    const [path, options] = mocked.get.mock.calls[0];
    expect(path).toBe('/admin/notification-settings/whatsapp');
    expect(options.query).toBeUndefined();
  });

  it('asks with fresh=1 only when told to', async () => {
    mocked.get.mockResolvedValue({ data: STATUS, meta: {} });
    const signal = new AbortController().signal;

    const result = await fetchWhatsAppStatus({ fresh: true, signal });

    expect(mocked.get).toHaveBeenCalledWith('/admin/notification-settings/whatsapp', { signal, query: { fresh: '1' } });
    expect(result.data.state).toBe('close');
  });
});

describe('writes', () => {
  it('PUTs both channel booleans and answers the whole screen', async () => {
    mocked.put.mockResolvedValue({ data: SETTINGS, meta: {} });

    await expect(saveChannels({ email_enabled: false, whatsapp_enabled: true })).resolves.toEqual(SETTINGS);
    expect(mocked.put).toHaveBeenCalledWith('/admin/notification-settings/channels', { email_enabled: false, whatsapp_enabled: true });
  });

  it('PUTs both exit pass booleans', async () => {
    mocked.put.mockResolvedValue({ data: SETTINGS, meta: {} });

    await saveExitPass({ whatsapp_enabled: false, email_enabled: true });
    expect(mocked.put).toHaveBeenCalledWith('/admin/notification-settings/exit-pass', { whatsapp_enabled: false, email_enabled: true });
  });

  it('PUTs the gateway to /evolution', async () => {
    mocked.put.mockResolvedValue({ data: SETTINGS, meta: {} });

    await saveGateway({ base_url: 'https://gateway.example.test', instance: 'test-instance' });
    expect(mocked.put).toHaveBeenCalledWith('/admin/notification-settings/evolution', {
      base_url: 'https://gateway.example.test',
      instance: 'test-instance',
    });
  });

  it('never passes an idempotency key of its own for switches (the client makes a new one for each call)', async () => {
    mocked.put.mockResolvedValue({ data: SETTINGS, meta: {} });
    await saveChannels({ email_enabled: true, whatsapp_enabled: true });
    expect(mocked.put.mock.calls[0]).toHaveLength(2);
  });
});

describe('pairing', () => {
  it('POSTs to /whatsapp/pair and gives the picture to draw', async () => {
    mocked.post.mockResolvedValue({ data: { qr_code: 'data:image/png;base64,AAAAAAAAAAAAAAAA', message: 'Scan this code.' }, meta: {} });

    await expect(requestPairing()).resolves.toEqual({ image: 'data:image/png;base64,AAAAAAAAAAAAAAAA', message: 'Scan this code.' });
    expect(mocked.post).toHaveBeenCalledWith('/admin/notification-settings/whatsapp/pair', {});
  });

  it('answers no picture when the phone is connected already', async () => {
    mocked.post.mockResolvedValue({ data: { qr_code: null, message: 'WhatsApp is already connected.' }, meta: {} });
    await expect(requestPairing()).resolves.toEqual({ image: null, message: 'WhatsApp is already connected.' });
  });

  it('treats a code that is not a picture as a gateway failure', async () => {
    mocked.post.mockResolvedValue({ data: { qr_code: 'https://gateway.example.test/qr', message: '' }, meta: {} });
    await expect(requestPairing()).rejects.toBeInstanceOf(GatewayAnswerError);
  });

  it('names the two failures: 429 and 502', () => {
    expect(isRateLimited(apiError(429, 'rate_limited'))).toBe(true);
    expect(isRateLimited(apiError(502, 'upstream_failed'))).toBe(false);
    expect(isGatewayFailure(apiError(502, 'upstream_failed'))).toBe(true);
    expect(isGatewayFailure(apiError(500, 'upstream_failed'))).toBe(true);
    expect(isGatewayFailure(new GatewayAnswerError())).toBe(true);
    expect(isGatewayFailure(apiError(429, 'rate_limited'))).toBe(false);
    expect(isGatewayFailure(new Error('x'))).toBe(false);
  });
});

describe('the test message', () => {
  it('POSTs the body with the key it was given, and never more than once', async () => {
    mocked.post.mockResolvedValue({ data: { ok: true, message: 'Test WhatsApp message sent successfully.' }, meta: {} });

    await expect(sendTestMessage({ kind: 'message', phone_number: '+9607000001' }, 'key-1')).resolves.toEqual({
      ok: true,
      message: 'Test WhatsApp message sent successfully.',
    });
    expect(mocked.post).toHaveBeenCalledTimes(1);
    expect(mocked.post).toHaveBeenCalledWith(
      '/admin/notification-settings/whatsapp/test',
      { kind: 'message', phone_number: '+9607000001' },
      { idempotencyKey: 'key-1' },
    );
  });

  it('does not retry when the request fails', async () => {
    mocked.post.mockRejectedValue(apiError(502, 'upstream_failed'));

    await expect(sendTestMessage({ kind: 'message', phone_number: '+9607000001' }, 'key-1')).rejects.toBeInstanceOf(ApiError);
    expect(mocked.post).toHaveBeenCalledTimes(1);
  });
});

describe('mayHaveBeenSent: when the test message key is kept for the next tap', () => {
  it.each([
    [0, 'network', true],
    [0, 'timeout', true],
    [409, 'idempotency_in_progress', true],
    [500, 'server_error', true],
    [502, 'upstream_failed', true],
    [504, 'gateway_timeout', true],
    [422, 'validation_failed', false],
    [409, 'conflict', false],
    [429, 'rate_limited', false],
    [403, 'forbidden', false],
    [0, 'aborted', false],
  ] as const)('%i %s -> %s', (status, code, kept) => {
    expect(mayHaveBeenSent(new ApiError({ status, code, message: 'x' }))).toBe(kept);
  });

  it('is false for anything that is not an ApiError', () => {
    expect(mayHaveBeenSent(new Error('x'))).toBe(false);
  });
});
