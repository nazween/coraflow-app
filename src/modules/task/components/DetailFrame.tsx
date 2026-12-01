import React, { useEffect, useState } from 'react';
import { Keyboard, KeyboardAvoidingView, Platform, RefreshControl, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GlassButton, NAV_BAR_HEIGHT, Text, useTheme } from '@/ui';

export interface DetailFrameProps {
  /** The title in the middle of the bar. */
  title: string;
  /** The Back button was pressed. */
  onBack: () => void;
  children?: React.ReactNode;
  /** Pinned under the scroll area and lifted above the keyboard: the comment box. */
  footer?: React.ReactNode;
  /** Pull to refresh. The spinner shows while the promise it returns is pending. */
  onRefresh?: () => void | Promise<unknown>;
  /** The scroll area, so the screen can bring the newest comment into view. */
  scrollRef?: React.Ref<ScrollView>;
  testID?: string;
}

/**
 * The frame of the task detail: a solid bar with a Back button and the title, a scroll area, and a footer that rides on top of the
 * keyboard (the comment box). It follows the keyboard behaviour of the workflow kit's `FormScreen`: no vertical offset, because the
 * frame the keyboard view measures already starts under the bar, and a safe-area gap under the footer only while the keyboard is down.
 *
 * It is the whole screen of a route with no native header, and it assumes it starts at the top of the window.
 */
export function DetailFrame({ title, onBack, children, footer, onRefresh, scrollRef, testID = 'task-detail' }: DetailFrameProps) {
  const { color, space } = useTheme();
  const insets = useSafeAreaInsets();
  const [keyboardUp, setKeyboardUp] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', () => setKeyboardUp(true));
    const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setKeyboardUp(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  const refresh = async () => {
    setRefreshing(true);
    try {
      await onRefresh?.();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <View testID={testID} style={{ flex: 1, backgroundColor: color.bg }}>
      <View testID={`${testID}-bar`} style={{ paddingTop: insets.top, backgroundColor: color.bg, zIndex: 20 }}>
        <View style={{ height: NAV_BAR_HEIGHT, justifyContent: 'center', paddingHorizontal: space.gutter }}>
          <Text
            role="callout"
            tone="lagoon"
            accessibilityRole="header"
            numberOfLines={1}
            style={{ textAlign: 'center', marginHorizontal: space.hit + space.sm }}
          >
            {title}
          </Text>
          <View style={{ position: 'absolute', left: space.gutter, top: (NAV_BAR_HEIGHT - space.hit) / 2 }}>
            <GlassButton testID={`${testID}-back`} icon="chev-l" accessibilityLabel="Back" onPress={onBack} />
          </View>
        </View>
      </View>

      <KeyboardAvoidingView testID={`${testID}-keyboard`} style={{ flex: 1 }} behavior="padding">
        <ScrollView
          ref={scrollRef}
          testID={`${testID}-scroll`}
          style={{ flex: 1 }}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
          showsVerticalScrollIndicator={false}
          contentInsetAdjustmentBehavior="never"
          contentContainerStyle={{ paddingTop: space.sm, paddingBottom: space.xxl }}
          refreshControl={
            onRefresh ? (
              <RefreshControl
                refreshing={refreshing}
                onRefresh={() => void refresh()}
                tintColor={color.muted}
                colors={[color.skyInk]}
                progressBackgroundColor={color.card}
              />
            ) : undefined
          }
        >
          {children}
        </ScrollView>
        {footer ? (
          <View testID={`${testID}-footer`} style={{ backgroundColor: color.bg, paddingBottom: keyboardUp ? 0 : insets.bottom }}>
            {footer}
          </View>
        ) : (
          <View style={{ height: insets.bottom, backgroundColor: color.bg }} />
        )}
      </KeyboardAvoidingView>
    </View>
  );
}
