import { PUSH_CHANNEL, PUSH_QUIET_CHANNEL, PUSH_QUIET_CHANNEL_ID, ensureAndroidChannel } from '../channels';
import { FOREGROUND_BEHAVIOR, installPushHandlers, resetPushHandlersForTests } from '../handlers';
import { getPushPermission } from '../permission';
import { PUSH_SOUND_KEY, readPushSound, rememberPushSound } from '../sound';
import { resetPushStateForTests } from '../state';
import { createFakeDeps, makeNotification } from '../testing/fakeDeps';

beforeEach(() => {
  resetPushStateForTests();
  resetPushHandlersForTests();
});

describe('the quiet channel', () => {
  it('is push-quiet: "Silent notifications", default importance, no sound, vibration kept', () => {
    expect(PUSH_QUIET_CHANNEL_ID).toBe('push-quiet');
    expect(PUSH_QUIET_CHANNEL).toMatchObject({
      id: 'push-quiet',
      name: 'Silent notifications',
      importance: 'default',
      sound: null,
      showBadge: true,
    });
    expect(PUSH_QUIET_CHANNEL.vibrationPattern.length).toBeGreaterThan(1);
    expect(PUSH_QUIET_CHANNEL.vibrationPattern.some((ms) => ms > 0)).toBe(true);
  });

  it('is a second channel next to the one the portal names, which keeps its high importance and its sound', () => {
    expect(PUSH_CHANNEL).toMatchObject({ id: 'push-notifications-channel', importance: 'high', sound: 'notification_sound' });
    expect(PUSH_QUIET_CHANNEL.id).not.toBe(PUSH_CHANNEL.id);
  });

  it('is created on Android right after the main channel, and not on iOS', async () => {
    const android = createFakeDeps({ platform: 'android' });
    await expect(ensureAndroidChannel(android.deps)).resolves.toBe(true);
    expect(android.state.channels).toEqual([PUSH_CHANNEL, PUSH_QUIET_CHANNEL]);

    const ios = createFakeDeps({ platform: 'ios' });
    await expect(ensureAndroidChannel(ios.deps)).resolves.toBe(false);
    expect(ios.state.channels).toEqual([]);
  });

  it('a failure to create it does not change the answer, and the next call tries it again', async () => {
    const h = createFakeDeps({ platform: 'android' });
    let failQuiet = true;
    h.deps.notifications.setAndroidChannel = async (channel) => {
      if (channel.id === PUSH_QUIET_CHANNEL_ID && failQuiet) throw new Error('no channel');
      h.state.channels.push(channel);
    };

    await expect(ensureAndroidChannel(h.deps)).resolves.toBe(true);
    expect(h.state.channels.map((channel) => channel.id)).toEqual(['push-notifications-channel']);

    failQuiet = false;
    await expect(ensureAndroidChannel(h.deps)).resolves.toBe(true);
    expect(h.state.channels.map((channel) => channel.id)).toEqual(['push-notifications-channel', 'push-quiet']);
  });

  it('is still tried when the main channel fails, and the answer then says the main one is missing', async () => {
    const h = createFakeDeps({ platform: 'android' });
    h.deps.notifications.setAndroidChannel = async (channel) => {
      if (channel.id === PUSH_CHANNEL.id) throw new Error('no channel');
      h.state.channels.push(channel);
    };

    await expect(ensureAndroidChannel(h.deps)).resolves.toBe(false);
    expect(h.state.channels.map((channel) => channel.id)).toEqual(['push-quiet']);
  });
});

describe('the remembered notification sound', () => {
  it('is on when nothing has been remembered', async () => {
    const h = createFakeDeps();
    await expect(readPushSound(h.deps)).resolves.toBe(true);
  });

  it('keeps what the screen last heard from the server, under a user-scoped key (the sign-out wipe removes it)', async () => {
    const h = createFakeDeps();
    await rememberPushSound(false, h.deps);
    await expect(readPushSound(h.deps)).resolves.toBe(false);
    await rememberPushSound(true, h.deps);
    await expect(readPushSound(h.deps)).resolves.toBe(true);

    expect(PUSH_SOUND_KEY).toBe('push.sound');
    expect(PUSH_SOUND_KEY.startsWith('device.')).toBe(false);
  });

  it('falls back to "on" for a value that is not a yes or no, and when the store cannot be read', async () => {
    const h = createFakeDeps();
    h.store.set(PUSH_SOUND_KEY, JSON.stringify('off'));
    await expect(readPushSound(h.deps)).resolves.toBe(true);

    h.deps.storage.get = async () => {
      throw new Error('unreadable');
    };
    await expect(readPushSound(h.deps)).resolves.toBe(true);
  });

  it('does not throw when it cannot be written', async () => {
    const h = createFakeDeps();
    h.fail.storageSet = true;
    await expect(rememberPushSound(false, h.deps)).resolves.toBeUndefined();
    await expect(readPushSound(h.deps)).resolves.toBe(true);
  });
});

describe('the foreground handler follows the remembered sound', () => {
  const present = async (h: ReturnType<typeof createFakeDeps>) => h.state.handler?.handleNotification(makeNotification('n1', { type: 'task_assigned' }));

  it('plays the sound when nothing has been remembered (the default)', async () => {
    const h = createFakeDeps();
    installPushHandlers({ onOpen: () => undefined }, h.deps);

    await expect(present(h)).resolves.toEqual({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: true });
    expect(FOREGROUND_BEHAVIOR.shouldPlaySound).toBe(true);
  });

  it('plays no sound once the person turned it off, and still shows the banner, the list entry and the badge', async () => {
    const h = createFakeDeps();
    installPushHandlers({ onOpen: () => undefined }, h.deps);
    await rememberPushSound(false, h.deps);

    await expect(present(h)).resolves.toEqual({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: true });
  });

  it('follows each change at once, without installing the handler again', async () => {
    const h = createFakeDeps();
    installPushHandlers({ onOpen: () => undefined }, h.deps);

    await rememberPushSound(false, h.deps);
    expect((await present(h))?.shouldPlaySound).toBe(false);
    await rememberPushSound(true, h.deps);
    expect((await present(h))?.shouldPlaySound).toBe(true);
  });

  it('answers a fresh object each time, so one notification cannot change the next', async () => {
    const h = createFakeDeps();
    installPushHandlers({ onOpen: () => undefined }, h.deps);
    const first = await present(h);
    const second = await present(h);
    expect(first).not.toBe(second);
    expect(FOREGROUND_BEHAVIOR.shouldPlaySound).toBe(true);
  });
});

describe('getPushPermission', () => {
  it('reads the system permission without asking for it', async () => {
    for (const permission of ['granted', 'denied', 'undetermined'] as const) {
      const h = createFakeDeps({ permission });
      await expect(getPushPermission(h.deps)).resolves.toBe(permission);
      expect(h.calls).not.toContain('notifications.requestPermission');
    }
  });

  it('answers null when the phone cannot say', async () => {
    const h = createFakeDeps();
    h.deps.notifications.getPermission = async () => {
      throw new Error('no answer');
    };
    await expect(getPushPermission(h.deps)).resolves.toBeNull();
  });
});
