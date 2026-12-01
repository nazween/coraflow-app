import React, { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshControl } from 'react-native';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useScreenScroll, useSky } from '@/ui';
import { useTheme, type SkyName } from '@/ui/theme';

import { PullSky } from './PullSky';
import { resolveScene } from './pullScene';

export interface HomeScrollerProps {
  children: React.ReactNode;
  /** Pull to refresh. The spinner state follows the promise it returns; a rejection just ends it. */
  onRefresh: () => void | Promise<unknown>;
  scrollRef?: React.Ref<Animated.ScrollView>;
  /** A fixed sky instead of the phone's clock. For tests: the app never sets it. */
  skyName?: SkyName;
  /**
   * A fixed instant instead of the phone's clock: it decides the sky and the scene (so a test can ask for the sunset or the
   * night). For tests: the app never sets it. A fixed sky alone takes the scene its middle hours stand for.
   */
  now?: Date;
}

/**
 * The scroll view of the Home screen. It is the one the Screen would make for itself (the same padding for the bar, the tab
 * bar and the safe areas, the same scroll events for the bar, `screen-scroll` for its test id), with two differences that
 * Home needs and the Screen cannot give:
 *
 *  - Its refresh control is drawn in the hero's sky, and the sky itself fills the pulled-down space (`PullSky`), so the
 *    page background never shows above the hero. The control stays: it is what starts the refresh, and what VoiceOver and
 *    Switch Control reach. On iOS its spinner takes the colour of the sky's top, which is the colour behind it, so the sky's
 *    own animation is what you see instead of a grey wheel. On Android the over-scroll does not open a gap, so the control
 *    keeps its round button, in the sky's colours.
 *  - It tells `PullSky` which scene the time of day calls for (morning, midday, sunset or night, from the phone's clock in
 *    Maldives time, looked at again each minute) and when the refresh runs, so the scene can lift and settle back with it.
 *
 * It must sit inside a `Screen` with `scroll="list"`, which pads only the sides of its edges: this view pads the rest.
 */
export function HomeScroller({ children, onRefresh, scrollRef, skyName, now }: HomeScrollerProps) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const screen = useScreenScroll();
  const clockSky = useSky();
  const { name, scene } = resolveScene({ skyName, now, clock: clockSky.now });
  const palette = theme.sky[name];

  // The spinner shows until the refresh settles, exactly as the Screen does for the screens that let it.
  const [refreshing, setRefreshing] = useState(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const handleRefresh = useCallback(() => {
    setRefreshing(true);
    const done = () => {
      if (alive.current) setRefreshing(false);
    };
    try {
      Promise.resolve(onRefresh()).then(done, done);
    } catch {
      done();
    }
  }, [onRefresh]);

  const inset = screen?.contentInset ?? { top: 0, bottom: 0 };
  const top = palette.sky.colors[0];

  return (
    <Animated.ScrollView
      ref={scrollRef}
      testID="screen-scroll"
      onScroll={screen?.scrollHandler}
      scrollEventThrottle={16}
      showsVerticalScrollIndicator={false}
      nestedScrollEnabled
      keyboardShouldPersistTaps="handled"
      contentInsetAdjustmentBehavior="never"
      style={{ flex: 1 }}
      contentContainerStyle={{
        paddingTop: inset.top,
        paddingBottom: inset.bottom,
        paddingLeft: insets.left,
        paddingRight: insets.right,
      }}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={handleRefresh}
          // iOS: the spinner is the colour of the sky behind it. Android: the round button in the sky's top colour, with the
          // sky's own ink for the arc (dark teal on the bright skies, white on the evening one).
          tintColor={top}
          colors={[palette.ink]}
          progressBackgroundColor={top}
          progressViewOffset={screen?.navHeight ?? 0}
        />
      }
    >
      <PullSky name={name} scene={scene} refreshing={refreshing} />
      {children}
    </Animated.ScrollView>
  );
}
