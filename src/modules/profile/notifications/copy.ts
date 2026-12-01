/**
 * The words of "Notifications & sounds", in one place so that the screen, the hooks and the tests say the same thing.
 */
import { Platform } from 'react-native';

import type { PermissionState } from '@/lib/push';
import type { IconName } from '@/ui';

import type { TestPushOutcome } from './api';
import type { CategoryKey } from './schemas';

export const SCREEN_TITLE = 'Notifications & sounds';
export const ROW_TITLE = SCREEN_TITLE;
export const ROW_SUBTITLE = 'Mute a kind of notification, or the sound';

/** "Off in iPhone Settings" is the iPhone's own name for the place; Android calls it Settings too. */
export function offInSettings(os: string = Platform.OS): string {
  return os === 'ios' ? 'Off in iPhone Settings' : 'Off in Android Settings';
}

/** The status line of the push permission: a word, never a colour alone. */
export function pushStatusLabel(permission: PermissionState | null, os: string = Platform.OS): string {
  switch (permission) {
    case 'granted':
      return 'On';
    case 'denied':
      return offInSettings(os);
    case 'undetermined':
      return 'Not allowed yet';
    default:
      return "Can't check right now";
  }
}

/** What each status line means, under it. */
export function pushStatusHint(permission: PermissionState | null): string {
  switch (permission) {
    case 'granted':
      return 'This phone can receive notifications.';
    case 'denied':
      return 'Turn on Allow Notifications for CoraFlow to get them.';
    case 'undetermined':
      return 'Allow notifications to hear about approvals and tasks.';
    default:
      return 'Pull down to check again.';
  }
}

export const ACTION_OPEN_SETTINGS = 'Open Settings';
export const ACTION_ALLOW = 'Allow';

export const SOUND_TITLE = 'Notification sound';
export const SOUND_SUBTITLE = 'Play a sound when a notification arrives';
export const SOUND_FOOTER = 'With the sound off, notifications still arrive and still show on your lock screen.';

export const LOCKED_LABEL = 'Important notices, always on';
export const LOCKED_SUBTITLE = 'Always on (important notices)';

export const CHIME_TITLE = 'Play a chime when the app opens';
export const CHIME_SUBTITLE = 'A short, soft sound as CoraFlow starts';
export const CHIME_FOOTER = 'The chime stays quiet when your phone is on silent.';

export const TEST_TITLE = 'Send a test notification';
export const TEST_SUBTITLE = 'To the phones signed in to your account';

/** The toast of a setting that did not save: no answer arrived, or the server answered with a refusal or an error. */
export const NOT_SAVED = "Couldn't save. Check your connection.";
export const NOT_SAVED_TRY_AGAIN = "Couldn't save. Try again.";
export const NOT_SAVED_RATE_LIMITED = 'Try again in a minute.';

/** The sentence under "Send a test notification" once it has ended. */
export function testPushMessage(outcome: TestPushOutcome): string {
  switch (outcome.kind) {
    case 'sent':
      return outcome.devices === 1 ? 'Sent to 1 device' : `Sent to ${outcome.devices} devices`;
    case 'none':
      return 'No devices registered on this account';
    case 'throttled': {
      const seconds = outcome.retryAfter;
      if (seconds !== null && seconds > 0 && seconds < 60) {
        return `Too many tests. Try again in ${seconds} ${seconds === 1 ? 'second' : 'seconds'}.`;
      }
      return 'Too many tests. Try again in a minute.';
    }
    default:
      return "Couldn't send the test. Check your connection.";
  }
}

/** One icon per group; a group the app has no icon for would show the bell (it is hidden anyway, see schemas.ts). */
export const CATEGORY_ICONS: Record<CategoryKey, IconName> = {
  tasks: 'tasks',
  exit_pass: 'exit',
  gate_pass: 'gate',
  trips_events: 'boat',
  buggy: 'buggy',
  wifi: 'wifi',
  housekeeping: 'hk',
  city_ledger: 'book',
  accommodation: 'bed',
  audit: 'calcheck',
  attendance: 'clock',
  feed: 'feed',
  general: 'bell',
};
