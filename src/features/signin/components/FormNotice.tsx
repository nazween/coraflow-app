import React, { useEffect } from 'react';
import { AccessibilityInfo, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { Icon } from '@/ui/Icon';
import { Text } from '@/ui/primitives/Text';
import { useTheme } from '@/ui/theme';

export interface FormNoticeProps {
  /** The sentence. Nothing is drawn while it is empty. */
  text: string | null | undefined;
  /** "error" is red with an alert icon; "info" is muted with an info icon. The icon repeats the colour, so colour is never alone. */
  tone?: 'error' | 'info';
  /** Centres the icon and the words (the PIN screen's message under the dots). */
  centered?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * One sentence about a whole form (a lockout, no connection, a server refusal that belongs to no field). It is an
 * alert: announced when it appears or changes (an Android live region, and AccessibilityInfo for iOS, which has none).
 */
export function FormNotice({ text, tone = 'error', centered = false, style, testID = 'form-notice' }: FormNoticeProps) {
  const { color } = useTheme();

  useEffect(() => {
    if (text) AccessibilityInfo.announceForAccessibility(text);
  }, [text]);

  if (!text) return null;
  const ink = tone === 'error' ? color.danger : color.muted;
  return (
    <View
      testID={testID}
      accessible
      accessibilityRole="alert"
      accessibilityLiveRegion="assertive"
      style={[styles.row, centered ? styles.centered : null, style]}
    >
      <Icon name={tone === 'error' ? 'alert' : 'info'} size={18} color={ink} />
      <Text role="subhead" tone={tone === 'error' ? 'danger' : 'muted'} style={[styles.text, centered ? styles.centeredText : null]}>
        {text}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, marginHorizontal: 4, marginTop: 4, minHeight: 24 },
  centered: { justifyContent: 'center', alignItems: 'center' },
  text: { flexShrink: 1 },
  centeredText: { textAlign: 'center' },
});
