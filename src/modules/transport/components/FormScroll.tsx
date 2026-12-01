import React, { useEffect, useState } from 'react';
import { Keyboard, Platform } from 'react-native';
import Animated from 'react-native-reanimated';

import { useScreenScroll } from '@/ui';

/** How tall the keyboard is while it is up. Android only: iOS adjusts the scroll area by itself (`automaticallyAdjustKeyboardInsets`). */
function useAndroidKeyboardHeight(): number {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    if (Platform.OS !== 'android') return undefined;
    const show = Keyboard.addListener('keyboardDidShow', (event) => setHeight(event.endCoordinates.height));
    const hide = Keyboard.addListener('keyboardDidHide', () => setHeight(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return height;
}

export interface FormScrollProps {
  children?: React.ReactNode;
  testID?: string;
  /** Room on the left and the right of the content. Default 0. */
  paddingHorizontal?: number;
  /** Extra room above the first block, under the bar. Default 0. */
  paddingTop?: number;
  /** Room between the blocks. Default none. */
  gap?: number;
}

/**
 * The scroll area of a transport form inside `<Screen scroll="list">`. The FloatingActionBar and the footnote of the form are its
 * siblings, so they stay over the bottom of the screen instead of the bottom of the content. It does what the Screen's own scroll
 * does (the NavBar follows it; taps reach buttons while the keyboard is up), pads the content by the room the Screen leaves for the
 * bar, the safe areas and `bottomInset` (`contentInset`), and keeps the field being typed in above the keyboard: iOS moves the
 * content by itself, and on Android the bottom of the form gains the keyboard's height.
 */
export function FormScroll({ children, testID = 'transport-form-scroll', paddingHorizontal = 0, paddingTop = 0, gap }: FormScrollProps) {
  const screen = useScreenScroll();
  const keyboard = useAndroidKeyboardHeight();
  return (
    <Animated.ScrollView
      testID={testID}
      onScroll={screen?.scrollHandler}
      scrollEventThrottle={16}
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
      automaticallyAdjustKeyboardInsets
      contentInsetAdjustmentBehavior="never"
      style={{ flex: 1 }}
      contentContainerStyle={{
        paddingHorizontal,
        paddingTop: (screen?.contentInset.top ?? 0) + paddingTop,
        paddingBottom: (screen?.contentInset.bottom ?? 0) + keyboard,
        gap,
      }}
    >
      {children}
    </Animated.ScrollView>
  );
}
