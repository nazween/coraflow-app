import { ApiError, api } from '@/lib/api';

import { fetchMailSettings, isRateLimited, saveMailSettings, sendTestEmail } from '../api';

jest.mock('@/lib/api', () => {
  const actual = jest.requireActual('@/lib/api');
  return { ...actual, api: { get: jest.fn(), post: jest.fn(), put: jest.fn() } };
});

const mocked = api as unknown as Record<'get' | 'post' | 'put', jest.Mock>;

const ANSWER = {
  smtp_host: 'mail.example.test',
  smtp_port: 587,
  smtp_encryption: 'tls',
  smtp_username: 'sender',
  from_email: 'portal@example.test',
  from_name: 'Test Resort',
  password_configured: true,
  source: 'database',
};

beforeEach(() => {
  for (const verb of Object.values(mocked)) verb.mockReset();
});

describe('the calls', () => {
  it('reads the settings and checks the answer', async () => {
    mocked.get.mockResolvedValue({ data: ANSWER, meta: {} });
    const signal = new AbortController().signal;

    const result = await fetchMailSettings(signal);

    expect(mocked.get).toHaveBeenCalledWith('/admin/settings/email-authentication', { signal });
    expect(result.data).toEqual(ANSWER);
  });

  it('refuses an answer that is not the contract', async () => {
    mocked.get.mockResolvedValue({ data: 'nope', meta: {} });
    await expect(fetchMailSettings()).rejects.toThrow();
  });

  it('PUTs the body and answers the saved settings', async () => {
    mocked.put.mockResolvedValue({ data: ANSWER, meta: {} });
    const body = {
      smtp_host: 'mail.example.test',
      smtp_port: 587,
      smtp_encryption: 'tls' as const,
      smtp_username: 'sender',
      from_email: 'portal@example.test',
      from_name: 'Test Resort',
    };

    await expect(saveMailSettings(body)).resolves.toEqual(ANSWER);
    expect(mocked.put).toHaveBeenCalledWith('/admin/settings/email-authentication', body);
  });

  it('POSTs the test with no body of its own, to the saved settings and nobody else', async () => {
    mocked.post.mockResolvedValue({ data: { ok: true, message: 'Test email sent to your own address.' }, meta: {} });

    await expect(sendTestEmail()).resolves.toEqual({ ok: true, message: 'Test email sent to your own address.' });
    expect(mocked.post).toHaveBeenCalledWith('/admin/settings/email-authentication/test', {});
    expect(mocked.post).toHaveBeenCalledTimes(1);
  });

  it('knows a 429', () => {
    expect(isRateLimited(new ApiError({ status: 429, code: 'rate_limited', message: 'Slow down.' }))).toBe(true);
    expect(isRateLimited(new ApiError({ status: 502, code: 'upstream_failed', message: 'No.' }))).toBe(false);
    expect(isRateLimited(new Error('x'))).toBe(false);
  });
});
