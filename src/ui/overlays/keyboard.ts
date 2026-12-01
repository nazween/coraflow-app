import { useEffect } from 'react';
import { Dimensions, Keyboard, Platform, type KeyboardEvent } from 'react-native';
import { ReduceMotion, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';

import { easing } from '@/ui/theme';

/** Used when the system gives no duration for the keyboard's own animation (Android). */
const FALLBACK_MS = 250;

/**
 * How much of the bottom of the screen the keyboard covers, in points, as a shared value that follows the keyboard's
 * own animation. 0 while it is hidden. A sheet lifts itself by this much so that its content stays above the keyboard.
 *
 * iOS reports the frame change before it starts, with the system's duration; Android reports after it, with none.
 */
export function useKeyboardHeight(): SharedValue<number> {
  const height = useSharedValue(0);

  useEffect(() => {
    const ios = Platform.OS === 'ios';
    const follow = (event: KeyboardEvent, covered: number) => {
      height.value = withTiming(Math.max(0, covered), {
        duration: event.duration > 0 ? event.duration : FALLBACK_MS,
        easing: easing.ease,
        reduceMotion: ReduceMotion.Never,
      });
    };
    const subscriptions = ios
      ? [
          // The frame change also covers the keyboard growing (QuickType bar, emoji) and hiding (screenY at the bottom edge).
          Keyboard.addListener('keyboardWillChangeFrame', (event) =>
            follow(event, Dimensions.get('window').height - event.endCoordinates.screenY),
          ),
        ]
      : [
          Keyboard.addListener('keyboardDidShow', (event) => follow(event, event.endCoordinates.height)),
          Keyboard.addListener('keyboardDidHide', (event) => follow(event, 0)),
        ];
    return () => {
      for (const subscription of subscriptions) subscription.remove();
    };
  }, [height]);

  return height;
}
