/**
 * Haptic feedback with the system's own meanings (Apple HIG "Playing haptics"): selection for picking and
 * reordering, light and medium impacts for presses and lifts, and success, warning and error for outcomes.
 *
 * iOS uses the UIKit generators through expo-haptics. Android uses the nearest platform effect and falls back to
 * expo-haptics' vibration patterns where that effect does not exist (older Android versions). Nothing is sent
 * when the user switched haptics off in the app settings: the settings screen and the app start-up call
 * setHapticsEnabled() with the stored choice (device-scoped, so it survives sign-out). haptic() never throws and
 * never rejects, so it can sit in any event handler.
 */
import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';

export const HAPTIC_KINDS = ['selection', 'light', 'medium', 'success', 'warning', 'error'] as const;
export type HapticKind = (typeof HAPTIC_KINDS)[number];

let enabled = true;

/** Applies the user's "Haptics" choice. On by default. */
export function setHapticsEnabled(value: boolean): void {
  enabled = value;
}

export function isHapticsEnabled(): boolean {
  return enabled;
}

/** The vibration-pattern call for a kind: used on iOS, and on Android when the platform effect is missing. */
function generic(kind: HapticKind): Promise<void> | undefined {
  switch (kind) {
    case 'selection':
      return Haptics.selectionAsync();
    case 'light':
      return Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    case 'medium':
      return Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    case 'success':
      return Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    case 'warning':
      return Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    case 'error':
      return Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    default:
      return undefined;
  }
}

/** Android's nearest effect for each kind (HapticFeedbackConstants). */
function androidEffect(kind: HapticKind): Haptics.AndroidHaptics | undefined {
  switch (kind) {
    case 'selection':
      return Haptics.AndroidHaptics.Segment_Tick;
    case 'light':
      return Haptics.AndroidHaptics.Keyboard_Tap;
    case 'medium':
      return Haptics.AndroidHaptics.Virtual_Key;
    case 'success':
      return Haptics.AndroidHaptics.Confirm;
    case 'warning':
      return Haptics.AndroidHaptics.Context_Click;
    case 'error':
      return Haptics.AndroidHaptics.Reject;
    default:
      return undefined;
  }
}

/**
 * Plays a haptic. Resolves once it has been handed to the system; never rejects. A no-op when haptics are off in
 * the app settings, on a platform without a haptic engine, and for a kind it does not know.
 */
export async function haptic(kind: HapticKind): Promise<void> {
  if (!enabled) return;
  try {
    if (Platform.OS === 'ios') {
      await generic(kind);
    } else if (Platform.OS === 'android') {
      const effect = androidEffect(kind);
      if (effect === undefined) return;
      try {
        await Haptics.performAndroidHapticsAsync(effect);
      } catch {
        await generic(kind);
      }
    }
  } catch {
    // Feedback is a nicety. A failing haptic engine must never break the tap that asked for it.
  }
}
