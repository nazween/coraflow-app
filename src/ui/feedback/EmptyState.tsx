import React from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { Icon, type IconName } from '@/ui/Icon';
import { Button, Text } from '@/ui/primitives';
import { useTheme, type Colors } from '@/ui/theme';

import { withAlpha } from './alpha';

/** The colour of the icon circle, from the mockup's ".ic-teal", ".ic-sand" and ".ic-fill". */
export type StateTone = 'teal' | 'sand' | 'fill';

interface ToneSpec {
  fill: keyof Colors;
  ink: keyof Colors;
  ring?: number;
}

const TONES: Record<StateTone, ToneSpec> = {
  teal: { fill: 'tealTint', ink: 'tealInk' },
  sand: { fill: 'sand', ink: 'coralInk', ring: 0.12 },
  fill: { fill: 'fill', ink: 'lagoon' },
};

/** The mockup's ".ap-empty .ic-circle": 52 pt round with a 20 pt icon, 10 pt above the title. */
const CIRCLE = 52;
const ICON = 20;
const GAP_AFTER_CIRCLE = 10;

export interface StateAction {
  label: string;
  onPress: () => void;
  /** Shows the spinner and ignores presses (a retry in flight). */
  loading?: boolean;
  disabled?: boolean;
}

export interface EmptyStateProps {
  /** What is true now: "All caught up". */
  title: string;
  /** What will appear and how: "New exit passes from your team will appear here." */
  message?: string;
  /** Default "check". */
  icon?: IconName;
  /** Default "teal". */
  tone?: StateTone;
  /** A small button under the words. */
  action?: StateAction;
  /** Announce the state to screen readers when it appears (errors do). */
  announce?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * A card that says why a list is empty: a round icon, a display-face title, one plain sentence and, when there is
 * something to do, one small button. No illustration (design review: the quiet is deliberate). ErrorState and
 * ForbiddenState are this card with their own words.
 */
export function EmptyState({
  title,
  message,
  icon = 'check',
  tone = 'teal',
  action,
  announce = false,
  style,
  testID = 'empty-state',
}: EmptyStateProps) {
  const theme = useTheme();
  const spec = TONES[tone];
  const ink = theme.color[spec.ink];
  const spoken = message ? `${title}. ${message}` : title;

  return (
    <View
      testID={testID}
      // Without a button the card reads as one sentence; with one, the button stays reachable on its own.
      accessible={!action}
      accessibilityLabel={action ? undefined : spoken}
      accessibilityLiveRegion={announce ? 'polite' : undefined}
      style={[
        styles.card,
        { backgroundColor: theme.color.card, borderRadius: theme.radius.card, paddingHorizontal: theme.space.xl, ...theme.shadow.card },
        style,
      ]}
    >
      <View
        testID={`${testID}-icon`}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={[
          styles.circle,
          {
            backgroundColor: theme.color[spec.fill],
            marginBottom: GAP_AFTER_CIRCLE,
            ...(spec.ring ? { borderWidth: 1, borderColor: withAlpha(ink, spec.ring) } : null),
          },
        ]}
      >
        <Icon name={icon} size={ICON} color={ink} />
      </View>
      <Text role="section" tone="lagoon" style={styles.centered}>
        {title}
      </Text>
      {message ? (
        <Text role="subhead" tone="muted" style={[styles.centered, { marginTop: theme.space.xs }]}>
          {message}
        </Text>
      ) : null}
      {action ? (
        <View style={{ marginTop: 14 }}>
          <Button
            label={action.label}
            variant="secondary"
            size="sm"
            loading={action.loading}
            disabled={action.disabled}
            onPress={action.onPress}
          />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { paddingVertical: 28, alignItems: 'center' },
  circle: { width: CIRCLE, height: CIRCLE, borderRadius: CIRCLE / 2, alignItems: 'center', justifyContent: 'center' },
  centered: { textAlign: 'center' },
});
