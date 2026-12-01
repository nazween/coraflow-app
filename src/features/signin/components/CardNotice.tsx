import React, { useEffect } from 'react';
import { AccessibilityInfo, Platform, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { Icon, type IconName } from '@/ui/Icon';
import { Text } from '@/ui/primitives/Text';

import { WEB } from '../brand';

/** The website's three banners: `.si-err` (a refusal), `.si-note` (something to know) and `.si-warn` (a locked PIN). */
export type NoticeTone = 'error' | 'note' | 'warn';

const LOOK: Record<NoticeTone, { fill: string; line: string; ink: string; icon: IconName }> = {
  error: { fill: WEB.errorFill, line: WEB.errorLine, ink: WEB.dangerInk, icon: 'alert' },
  note: { fill: WEB.noteFill, line: WEB.noteLine, ink: WEB.label, icon: 'info' },
  warn: { fill: WEB.warnFill, line: WEB.warnLine, ink: WEB.warnInk, icon: 'lock' },
};

export interface CardNoticeProps {
  /** The sentence. Nothing is drawn while it is empty. */
  text: string | null | undefined;
  /** A bold first line, as the website's social banner has. */
  title?: string;
  tone?: NoticeTone;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * A banner inside the sign-in card: a rounded box with an icon and one sentence, in the website's colours. The icon repeats
 * the colour, so the meaning is never colour alone. An error and a warning are alerts: announced when they appear or change
 * (an Android live region, and AccessibilityInfo for iOS, which has none). A note is read in its place.
 */
export function CardNotice({ text, title, tone = 'error', style, testID = 'card-notice' }: CardNoticeProps) {
  const look = LOOK[tone];
  const alert = tone !== 'note';
  const spoken = text ? (title ? `${title}. ${text}` : text) : null;

  useEffect(() => {
    // iOS only: on Android the live region below already speaks it, and both would say it twice.
    if (spoken && alert && Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(spoken);
  }, [spoken, alert]);

  if (!text) return null;
  return (
    <View
      testID={testID}
      accessible
      accessibilityRole={alert ? 'alert' : undefined}
      accessibilityLiveRegion={alert ? 'assertive' : 'none'}
      style={[styles.box, { backgroundColor: look.fill, borderColor: look.line }, style]}
    >
      <Icon name={look.icon} size={18} color={look.ink} />
      <View style={styles.words}>
        {title ? (
          <Text role="subhead" style={{ color: look.ink }}>
            {title}
          </Text>
        ) : null}
        <Text role="subhead" style={{ color: look.ink }}>
          {text}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, paddingVertical: 11, paddingHorizontal: 12, borderRadius: 12, borderWidth: 1 },
  words: { flex: 1, minWidth: 0 },
});
