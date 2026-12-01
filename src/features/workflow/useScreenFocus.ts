import { useCallback, useContext, useSyncExternalStore } from 'react';
import { NavigationContext } from 'expo-router/build/react-navigation/core';

const NEVER_STOPS = () => undefined;

/**
 * Whether the screen this hook runs in is the focused one of its navigator. It answers true where there is no navigator (a
 * sheet, a story, a test that renders one component), so a component that stops work on blur needs no navigator to be tested.
 *
 * expo-router's own `useIsFocused` throws without a navigator, which is why this reads the navigation context directly.
 * The import is the one place in the kit that reaches into expo-router's build folder (its re-export of React
 * Navigation's `NavigationContext`). `expo-router` is a tilde range in package.json (`~57.0.x`), not an exact pin, so a patch
 * release could move that file: the kit's tests import the same path (QrScanner.test.tsx), so a move fails them rather than
 * the app, and this file is the only place to change.
 */
export function useScreenFocus(): boolean {
  const navigation = useContext(NavigationContext);

  const subscribe = useCallback(
    (notify: () => void) => {
      if (!navigation) return NEVER_STOPS;
      const stopFocus = navigation.addListener('focus', notify);
      const stopBlur = navigation.addListener('blur', notify);
      return () => {
        stopFocus();
        stopBlur();
      };
    },
    [navigation],
  );

  return useSyncExternalStore(
    subscribe,
    () => (navigation ? navigation.isFocused() : true),
    () => true,
  );
}
