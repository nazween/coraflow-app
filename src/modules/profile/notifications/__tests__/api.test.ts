import { ApiError, api } from '@/lib/api';
import { readPushSound } from '@/lib/push';

import { getPushPreferences, savePushPreferences, sendTestPush } from '../api';
import { testPushMessage } from '../copy';
import { CATEGORY_ROWS, createPushPrefsPortal, preferencesAnswer } from '../testing/portal';

jest.mock('@/lib/api', () => {
  const actual = jest.requireActual('@/lib/api');
  return { ...actual, api: { get: jest.fn(), post: jest.fn(), put: jest.fn() } };
});

const mocked = api as unknown as Record<'get' | 'post' | 'put', jest.Mock>;

const apiError = (status: number, code: string, retryAfter: number | null = null) =>
  new ApiError({ status, code, message: 'Refused.', retryAfter });

beforeEach(() => {
  for (const verb of Object.values(mocked)) verb.mockReset();
});

describe('getPushPreferences', () => {
  it('reads GET /me/push-preferences and parses the answer', async () => {
    mocked.get.mockResolvedValue({ data: preferencesAnswer(createPushPrefsPortal({ muted: ['wifi'] })), meta: {} });
    const signal = new AbortController().signal;

    const { data } = await getPushPreferences(signal);

    expect(mocked.get).toHaveBeenCalledWith('/me/push-preferences', { signal });
    expect(data.categories).toHaveLength(CATEGORY_ROWS.length);
    expect(data.categories.find((category) => category.key === 'wifi')?.enabled).toBe(false);
  });

  it('keeps a copy of the sound choice on the phone for the foreground handler', async () => {
    mocked.get.mockResolvedValue({ data: preferencesAnswer(createPushPrefsPortal({ sound: false })), meta: {} });
    await getPushPreferences();
    await expect(readPushSound()).resolves.toBe(false);

    mocked.get.mockResolvedValue({ data: preferencesAnswer(createPushPrefsPortal({ sound: true })), meta: {} });
    await getPushPreferences();
    await expect(readPushSound()).resolves.toBe(true);
  });

  it('refuses a body that is not an object', async () => {
    mocked.get.mockResolvedValue({ data: null, meta: {} });
    await expect(getPushPreferences()).rejects.toBeTruthy();
  });

  it('lets an API error through', async () => {
    mocked.get.mockRejectedValue(apiError(503, 'busy'));
    await expect(getPushPreferences()).rejects.toMatchObject({ status: 503 });
  });
});

describe('savePushPreferences', () => {
  it('sends only the parts that changed, to PUT /me/push-preferences', async () => {
    mocked.put.mockResolvedValue({ data: preferencesAnswer(createPushPrefsPortal()), meta: {} });

    await savePushPreferences({ muted: ['wifi', 'feed'] });
    expect(mocked.put).toHaveBeenLastCalledWith('/me/push-preferences', { muted: ['wifi', 'feed'] });

    await savePushPreferences({ sound: false });
    expect(mocked.put).toHaveBeenLastCalledWith('/me/push-preferences', { sound: false });

    await savePushPreferences({ sound: true, muted: [] });
    expect(mocked.put).toHaveBeenLastCalledWith('/me/push-preferences', { sound: true, muted: [] });
  });

  it('answers what the server now holds and keeps its sound on the phone', async () => {
    mocked.put.mockResolvedValue({ data: preferencesAnswer(createPushPrefsPortal({ sound: false, muted: ['tasks'] })), meta: {} });

    const answer = await savePushPreferences({ sound: false, muted: ['tasks'] });

    expect(answer.sound).toBe(false);
    expect(answer.categories.find((category) => category.key === 'tasks')?.enabled).toBe(false);
    await expect(readPushSound()).resolves.toBe(false);
  });

  it('lets a refusal through and leaves the copy on the phone as it was', async () => {
    mocked.put.mockResolvedValueOnce({ data: preferencesAnswer(createPushPrefsPortal({ sound: false })), meta: {} });
    await savePushPreferences({ sound: false });

    mocked.put.mockRejectedValueOnce(apiError(422, 'validation_failed'));
    await expect(savePushPreferences({ sound: true })).rejects.toMatchObject({ status: 422 });
    await expect(readPushSound()).resolves.toBe(false);
  });
});

describe('sendTestPush', () => {
  it('posts to /me/push-test and reports the number of devices', async () => {
    mocked.post.mockResolvedValue({ data: { devices: 2 }, meta: {} });

    await expect(sendTestPush()).resolves.toEqual({ kind: 'sent', devices: 2 });
    expect(mocked.post).toHaveBeenCalledWith('/me/push-test', {});
  });

  it('says there are no devices when the answer has none', async () => {
    mocked.post.mockResolvedValue({ data: { devices: 0 }, meta: {} });
    await expect(sendTestPush()).resolves.toEqual({ kind: 'none' });
  });

  it('turns a 429 into a throttle outcome with the wait the server asked for', async () => {
    mocked.post.mockRejectedValue(apiError(429, 'rate_limited', 42));
    await expect(sendTestPush()).resolves.toEqual({ kind: 'throttled', retryAfter: 42 });
  });

  it('turns every other failure into "failed" and never throws', async () => {
    mocked.post.mockRejectedValue(apiError(503, 'busy'));
    await expect(sendTestPush()).resolves.toEqual({ kind: 'failed' });

    mocked.post.mockRejectedValue(new Error('offline'));
    await expect(sendTestPush()).resolves.toEqual({ kind: 'failed' });
  });
});

describe('the words of a test push', () => {
  it('says how many devices it went to', () => {
    expect(testPushMessage({ kind: 'sent', devices: 2 })).toBe('Sent to 2 devices');
    expect(testPushMessage({ kind: 'sent', devices: 1 })).toBe('Sent to 1 device');
  });

  it('says when there is nothing to send to', () => {
    expect(testPushMessage({ kind: 'none' })).toBe('No devices registered on this account');
  });

  it('says when it was too soon, with the wait when the server gave one', () => {
    expect(testPushMessage({ kind: 'throttled', retryAfter: 42 })).toBe('Too many tests. Try again in 42 seconds.');
    expect(testPushMessage({ kind: 'throttled', retryAfter: 1 })).toBe('Too many tests. Try again in 1 second.');
    expect(testPushMessage({ kind: 'throttled', retryAfter: null })).toBe('Too many tests. Try again in a minute.');
    expect(testPushMessage({ kind: 'throttled', retryAfter: 600 })).toBe('Too many tests. Try again in a minute.');
  });

  it('says when it could not be sent', () => {
    expect(testPushMessage({ kind: 'failed' })).toBe("Couldn't send the test. Check your connection.");
  });
});
