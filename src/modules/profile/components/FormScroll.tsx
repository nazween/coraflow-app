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
}

/**
 * The scroll area of a short form inside `<Screen scroll="list">`. It does what the Screen's own scroll does (the NavBar follows
 * it, taps still reach buttons while the keyboard is up) and keeps the field being typed in above the keyboard: iOS moves the
 * content by itself, and on Android the bottom of the form gains the keyboard's height so the last field can be scrolled into view.
 */
export function FormScroll({ children, testID = 'form-scroll' }: FormScrollProps) {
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
        paddingTop: screen?.contentInset.top ?? 0,
        paddingBottom: (screen?.contentInset.bottom ?? 0) + keyboard,
      }}
    >
      {children}
    </Animated.ScrollView>
  );
}
