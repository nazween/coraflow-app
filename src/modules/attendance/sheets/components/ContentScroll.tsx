import React from 'react';
import { RefreshControl } from 'react-native';
import Animated from 'react-native-reanimated';

import { useScreenScroll, useTheme } from '@/ui';

export interface ContentScrollProps {
  children?: React.ReactNode;
  testID?: string;
  /** False while a finger is drawing on the pad, so the page does not move under it. Default true. */
  scrollEnabled?: boolean;
  /** Room between the blocks of the page. */
  gap: number;
  /** Extra room under the last block, past what the Screen leaves for the bar and the safe areas. Default 0. */
  bottomPadding?: number;
  /** Pull to refresh. Left out, the page cannot be pulled. */
  onRefresh?: () => void;
  /** Shows the spinner, for example while a query reads the sheet again. */
  refreshing?: boolean;
}

/**
 * The scroll area of the attendance screens, inside `<Screen scroll="list">`. It does what the Screen's own scroll does, so the NavBar
 * follows it (a large title collapses, the glass appears under it once the content has moved) and pull to refresh still works, and
 * the screen alone decides when the page may scroll: not while a finger draws a signature. The content is padded by the room the
 * Screen leaves for the bar and the safe areas (`contentInset`), because in this mode the Screen pads only the sides.
 */
export function ContentScroll({
  children,
  testID = 'attendance-scroll',
  scrollEnabled = true,
  gap,
  bottomPadding = 0,
  onRefresh,
  refreshing = false,
}: ContentScrollProps) {
  const theme = useTheme();
  const screen = useScreenScroll();
  return (
    <Animated.ScrollView
      testID={testID}
      onScroll={screen?.scrollHandler}
      scrollEventThrottle={16}
      scrollEnabled={scrollEnabled}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
      contentInsetAdjustmentBehavior="never"
      style={{ flex: 1 }}
      contentContainerStyle={{
        paddingHorizontal: theme.space.gutter,
        paddingTop: screen?.contentInset.top ?? 0,
        paddingBottom: (screen?.contentInset.bottom ?? 0) + bottomPadding,
        gap,
      }}
      refreshControl={
        onRefresh ? (
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={theme.color.muted}
            colors={[theme.color.skyInk]}
            progressBackgroundColor={theme.color.card}
            progressViewOffset={screen?.navHeight ?? 0}
          />
        ) : undefined
      }
    >
      {children}
    </Animated.ScrollView>
  );
}
