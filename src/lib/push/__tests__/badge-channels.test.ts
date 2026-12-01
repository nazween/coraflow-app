import { clearBadge, normalizeBadge, setBadge } from '../badge';
import { PUSH_CHANNEL, PUSH_CHANNEL_ID, PUSH_CHANNEL_SOUND, PUSH_QUIET_CHANNEL, ensureAndroidChannel } from '../channels';
import { resetPushStateForTests } from '../state';
import { createFakeDeps } from '../testing/fakeDeps';

beforeEach(() => {
  resetPushStateForTests();
});

describe('setBadge', () => {
  it('sets the app icon number', async () => {
    const h = createFakeDeps();
    await expect(setBadge(7, h.deps)).resolves.toBe(true);
    expect(h.state.badge).toBe(7);
  });

  it('cuts a bad count to a whole number from 0 up', async () => {
    expect(normalizeBadge(3.9)).toBe(3);
    expect(normalizeBadge(-4)).toBe(0);
    expect(normalizeBadge(Number.NaN)).toBe(0);
    expect(normalizeBadge(Number.POSITIVE_INFINITY)).toBe(0);
    expect(normalizeBadge('5')).toBe(0);
    expect(normalizeBadge(undefined)).toBe(0);
    expect(normalizeBadge(10_000_000)).toBe(99_999);
  });

  it('clearBadge sets 0', async () => {
    const h = createFakeDeps();
    await setBadge(4, h.deps);
    await clearBadge(h.deps);
    expect(h.state.badge).toBe(0);
  });

  it('answers false and does not throw when the system refuses or fails', async () => {
    const h = createFakeDeps();
    h.deps.notifications.setBadgeCount = async () => false;
    await expect(setBadge(2, h.deps)).resolves.toBe(false);
    h.deps.notifications.setBadgeCount = async () => {
      throw new Error('no permission');
    };
    await expect(setBadge(2, h.deps)).resolves.toBe(false);
  });
});

describe('ensureAndroidChannel', () => {
  it('creates the channel the portal names, with high importance and its sound, and the quiet one after it', async () => {
    const h = createFakeDeps({ platform: 'android' });

    await expect(ensureAndroidChannel(h.deps)).resolves.toBe(true);

    expect(h.state.channels).toEqual([PUSH_CHANNEL, PUSH_QUIET_CHANNEL]);
    expect(PUSH_CHANNEL).toMatchObject({ id: 'push-notifications-channel', importance: 'high', sound: 'notification_sound' });
    expect(PUSH_CHANNEL_ID).toBe('push-notifications-channel');
    expect(PUSH_CHANNEL_SOUND).toBe('notification_sound');
  });

  it('creates each channel once per run', async () => {
    const h = createFakeDeps({ platform: 'android' });
    await ensureAndroidChannel(h.deps);
    await ensureAndroidChannel(h.deps);
    expect(h.state.channels).toHaveLength(2);
  });

  it('does nothing on iOS', async () => {
    const h = createFakeDeps({ platform: 'ios' });
    await expect(ensureAndroidChannel(h.deps)).resolves.toBe(false);
    expect(h.state.channels).toEqual([]);
  });

  it('answers false when the channel cannot be created, and tries again next time', async () => {
    const h = createFakeDeps({ platform: 'android' });
    let fail = true;
    h.deps.notifications.setAndroidChannel = async (channel) => {
      if (fail) throw new Error('no channel');
      h.state.channels.push(channel);
    };

    await expect(ensureAndroidChannel(h.deps)).resolves.toBe(false);
    fail = false;
    await expect(ensureAndroidChannel(h.deps)).resolves.toBe(true);
    expect(h.state.channels.map((channel) => channel.id)).toEqual(['push-notifications-channel', 'push-quiet']);
  });
});
