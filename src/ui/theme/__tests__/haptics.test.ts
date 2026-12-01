/** haptic(kind): expo-haptics on iOS, the nearest effect on Android, nothing when the user switched haptics off. */
import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';

import { HAPTIC_KINDS, haptic, isHapticsEnabled, setHapticsEnabled, type HapticKind } from '../haptics';

const mocked = {
  impact: Haptics.impactAsync as jest.Mock,
  notification: Haptics.notificationAsync as jest.Mock,
  selection: Haptics.selectionAsync as jest.Mock,
  android: Haptics.performAndroidHapticsAsync as jest.Mock,
};

function allCalls() {
  return mocked.impact.mock.calls.length + mocked.notification.mock.calls.length + mocked.selection.mock.calls.length + mocked.android.mock.calls.length;
}

let platform: { restore: () => void } | undefined;
function usePlatform(os: string) {
  platform = jest.replaceProperty(Platform, 'OS', os as never);
}

afterEach(() => {
  platform?.restore();
  platform = undefined;
  setHapticsEnabled(true);
  for (const fn of Object.values(mocked)) fn.mockReset().mockResolvedValue(undefined);
});

describe('iOS', () => {
  beforeEach(() => usePlatform('ios'));

  it('maps each kind to the matching UIKit generator', async () => {
    await haptic('selection');
    expect(mocked.selection).toHaveBeenCalledTimes(1);

    await haptic('light');
    expect(mocked.impact).toHaveBeenLastCalledWith(Haptics.ImpactFeedbackStyle.Light);

    await haptic('medium');
    expect(mocked.impact).toHaveBeenLastCalledWith(Haptics.ImpactFeedbackStyle.Medium);

    await haptic('success');
    expect(mocked.notification).toHaveBeenLastCalledWith(Haptics.NotificationFeedbackType.Success);

    await haptic('warning');
    expect(mocked.notification).toHaveBeenLastCalledWith(Haptics.NotificationFeedbackType.Warning);

    await haptic('error');
    expect(mocked.notification).toHaveBeenLastCalledWith(Haptics.NotificationFeedbackType.Error);

    expect(mocked.android).not.toHaveBeenCalled();
    expect(mocked.impact).toHaveBeenCalledTimes(2);
    expect(mocked.notification).toHaveBeenCalledTimes(3);
  });
});

describe('Android', () => {
  beforeEach(() => usePlatform('android'));

  it('uses the nearest platform effect for each kind', async () => {
    const expected: Record<HapticKind, string> = {
      selection: Haptics.AndroidHaptics.Segment_Tick,
      light: Haptics.AndroidHaptics.Keyboard_Tap,
      medium: Haptics.AndroidHaptics.Virtual_Key,
      success: Haptics.AndroidHaptics.Confirm,
      warning: Haptics.AndroidHaptics.Context_Click,
      error: Haptics.AndroidHaptics.Reject,
    };
    for (const kind of HAPTIC_KINDS) {
      mocked.android.mockClear();
      await haptic(kind);
      expect([kind, mocked.android.mock.calls]).toEqual([kind, [[expected[kind]]]]);
    }
    expect(mocked.impact).not.toHaveBeenCalled();
    expect(mocked.notification).not.toHaveBeenCalled();
    expect(mocked.selection).not.toHaveBeenCalled();
  });

  it('falls back to the vibration-based calls when the effect is not supported on this Android version', async () => {
    mocked.android.mockRejectedValue(new Error('unsupported'));
    await haptic('light');
    expect(mocked.impact).toHaveBeenLastCalledWith(Haptics.ImpactFeedbackStyle.Light);
    await haptic('medium');
    expect(mocked.impact).toHaveBeenLastCalledWith(Haptics.ImpactFeedbackStyle.Medium);
    await haptic('selection');
    expect(mocked.selection).toHaveBeenCalledTimes(1);
    await haptic('success');
    expect(mocked.notification).toHaveBeenLastCalledWith(Haptics.NotificationFeedbackType.Success);
    await haptic('warning');
    expect(mocked.notification).toHaveBeenLastCalledWith(Haptics.NotificationFeedbackType.Warning);
    await haptic('error');
    expect(mocked.notification).toHaveBeenLastCalledWith(Haptics.NotificationFeedbackType.Error);
  });
});

describe('the app setting', () => {
  it('is on by default', () => {
    expect(isHapticsEnabled()).toBe(true);
  });

  it.each(['ios', 'android'])('is a no-op on %s when the user disabled haptics', async (os) => {
    usePlatform(os);
    setHapticsEnabled(false);
    expect(isHapticsEnabled()).toBe(false);
    for (const kind of HAPTIC_KINDS) await haptic(kind);
    expect(allCalls()).toBe(0);

    setHapticsEnabled(true);
    await haptic('light');
    expect(allCalls()).toBe(1);
  });
});

describe('safety', () => {
  it('never rejects and never throws, even when the native module fails', async () => {
    usePlatform('ios');
    mocked.impact.mockRejectedValue(new Error('no haptic engine'));
    mocked.notification.mockImplementation(() => {
      throw new Error('sync failure');
    });
    await expect(haptic('light')).resolves.toBeUndefined();
    await expect(haptic('success')).resolves.toBeUndefined();
  });

  it('does nothing on platforms without a haptic engine, and for a kind it does not know', async () => {
    usePlatform('web');
    await haptic('light');
    expect(allCalls()).toBe(0);
    platform?.restore();
    usePlatform('ios');
    await haptic('thud' as HapticKind);
    expect(allCalls()).toBe(0);
  });

  it('lists the six kinds of the design system', () => {
    expect([...HAPTIC_KINDS]).toEqual(['selection', 'light', 'medium', 'success', 'warning', 'error']);
  });
});
