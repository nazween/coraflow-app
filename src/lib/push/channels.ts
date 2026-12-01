import { resolveDeps } from './native';
import { state } from './state';
import type { ChannelSpec, PushDeps } from './types';

/**
 * The Android channel and sound that the portal names in every push (FCM android.notification.channel_id and
 * sound). If the channel is missing, Android shows the push in a silent default channel. The sound is the raw
 * resource that plugins/with-android-notification-sound.js copies into the native project.
 */
export const PUSH_CHANNEL_ID = 'push-notifications-channel';
export const PUSH_CHANNEL_SOUND = 'notification_sound';

export const PUSH_CHANNEL: ChannelSpec = {
  id: PUSH_CHANNEL_ID,
  name: 'Notifications',
  importance: 'high',
  sound: PUSH_CHANNEL_SOUND,
  vibrationPattern: [0, 250, 250, 250],
  // Brand coral as a small LED tint; it is never text.
  lightColor: '#F3955F',
  showBadge: true,
};

/**
 * The second channel, for a person who turned the notification sound off in "Notifications & sounds". The portal names it
 * (instead of `push-notifications-channel`) in the pushes it sends to that person's CoraFlow 3 phones, and leaves the sound
 * out of the message. Android fixes a channel's sound when the channel is created, so a person's choice is a second channel
 * and not a change to the first. Default importance (it is listed and counted, without the pop-up banner); no sound; the
 * vibration is kept.
 */
export const PUSH_QUIET_CHANNEL_ID = 'push-quiet';

export const PUSH_QUIET_CHANNEL: ChannelSpec = {
  id: PUSH_QUIET_CHANNEL_ID,
  name: 'Silent notifications',
  importance: 'default',
  sound: null,
  vibrationPattern: [0, 250, 250, 250],
  lightColor: '#F3955F',
  showBadge: true,
};

/** Creates one channel once per run; true when it exists, false when it could not be created (the next call tries again). */
async function ensureChannel(deps: PushDeps, spec: ChannelSpec, flag: 'channelReady' | 'quietChannelReady'): Promise<boolean> {
  if (state[flag]) return true;
  try {
    await deps.notifications.setAndroidChannel(spec);
    state[flag] = true;
    return true;
  } catch {
    return false;
  }
}

/**
 * Creates the two channels on Android (`push-notifications-channel` and `push-quiet`); does nothing on iOS. Safe to call any
 * number of times (a created channel is kept by the system, and a second call in this run is skipped). Resolves true when the
 * channel the portal names in every push exists, false when it could not be created, and never throws. The quiet channel
 * is made right after it and tried again on the next call when it fails; it never changes the answer, because a person who
 * has not turned the sound off never needs it.
 */
export async function ensureAndroidChannel(overrides?: Partial<PushDeps>): Promise<boolean> {
  const deps = resolveDeps(overrides);
  if (deps.platform !== 'android') return false;
  const main = await ensureChannel(deps, PUSH_CHANNEL, 'channelReady');
  await ensureChannel(deps, PUSH_QUIET_CHANNEL, 'quietChannelReady');
  return main;
}
