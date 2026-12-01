import React from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { Icon, type IconName } from '@/ui/Icon';
import { Button, PressableScale, Spinner, Text } from '@/ui/primitives';
import { useTheme, type Colors } from '@/ui/theme';

import { withAlpha } from './alpha';

/**
 * Which banner it is, from the mockup's ".banner.b-warn", ".b-danger" and ".b-ok":
 *  - "warn": a sand fill with coral ink (offline, near a limit, something to look at).
 *  - "danger": a red tint (a failure the person must know about).
 *  - "ok": a teal tint (done, back online).
 */
export type BannerTone = 'warn' | 'danger' | 'ok';

interface ToneSpec {
  fill: keyof Colors;
  ink: keyof Colors;
  /** How strong the ring is, as a share of the ink colour: the mockup's .2 and .22. */
  ring: number;
  icon: IconName;
}

const TONES: Record<BannerTone, ToneSpec> = {
  warn: { fill: 'sand', ink: 'coralInk', ring: 0.2, icon: 'alert' },
  danger: { fill: 'dangerTint', ink: 'danger', ring: 0.22, icon: 'alert' },
  ok: { fill: 'tealTint', ink: 'tealInk', ring: 0.22, icon: 'check-circle' },
};

/** Measures from the mockup's ".banner": a 36 pt icon chip with a 12 pt radius, 64 pt at least, 12 pt between parts. */
const CHIP = 36;
const CHIP_RADIUS = 12;
const ICON = 21;
const MIN_HEIGHT = 64;

export interface BannerAction {
  label: string;
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
}

export interface BannerProps {
  /** Default "warn". */
  tone?: BannerTone;
  /** The sentence. One line is best; it wraps and grows with the text size. */
  title: string;
  /** The small line under it. */
  message?: string;
  /** Replaces the tone's icon. */
  icon?: IconName;
  /** A spinner in the icon chip, while something is being sent. */
  busy?: boolean;
  /** A small button at the right ("Try again", "Copy"). */
  action?: BannerAction;
  /** Makes the whole banner a button, as the offline banner's "Tap to try again". */
  onPress?: () => void;
  /** What a screen reader says after the words when the banner is a button. */
  accessibilityHint?: string;
  /** Something at the right edge, such as the refresh glyph of the offline banner. */
  trailing?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * An inline message with a tone: an icon chip, a sentence and an optional small line and action. Status is never
 * colour alone: the icon and the words say it too. It is announced when it appears (a polite live region, assertive
 * for danger), and is a single button when `onPress` is given.
 */
export function Banner({
  tone = 'warn',
  title,
  message,
  icon,
  busy = false,
  action,
  onPress,
  accessibilityHint,
  trailing,
  style,
  testID = 'banner',
}: BannerProps) {
  const theme = useTheme();
  const spec = TONES[tone];
  const ink = theme.color[spec.ink];
  const container: ViewStyle = {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.space.md,
    minHeight: MIN_HEIGHT,
    paddingVertical: theme.space.md,
    paddingRight: theme.space.md,
    paddingLeft: 14,
    borderRadius: theme.radius.card,
    backgroundColor: theme.color[spec.fill],
    borderWidth: 1,
    borderColor: withAlpha(ink, spec.ring),
  };

  const content = (
    <>
      <View
        testID={`${testID}-icon`}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={[styles.chip, { backgroundColor: theme.color.card }]}
      >
        {busy ? <Spinner size={18} thickness={2} color={ink} /> : <Icon name={icon ?? spec.icon} size={ICON} color={ink} />}
      </View>
      <View style={styles.text}>
        <Text role="subhead" tone="lagoon">
          {title}
        </Text>
        {message ? (
          <Text role="caption" tone="muted" style={styles.small}>
            {message}
          </Text>
        ) : null}
      </View>
      {action ? (
        <Button
          label={action.label}
          variant="secondary"
          size="sm"
          loading={action.loading}
          disabled={action.disabled}
          onPress={action.onPress}
        />
      ) : null}
      {trailing}
    </>
  );

  const liveRegion = tone === 'danger' ? 'assertive' : 'polite';
  const spoken = message ? `${title}. ${message}` : title;

  if (onPress) {
    return (
      <PressableScale
        testID={testID}
        accessibilityLabel={spoken}
        accessibilityHint={accessibilityHint}
        accessibilityLiveRegion={liveRegion}
        scaleTo={0.985}
        onPress={onPress}
        style={[container, style]}
      >
        {content}
      </PressableScale>
    );
  }

  return (
    <View
      testID={testID}
      // A banner with an action keeps its words and its button separate; one without reads as a single sentence.
      accessible={!action}
      accessibilityRole={action ? undefined : 'alert'}
      accessibilityLabel={action ? undefined : spoken}
      accessibilityLiveRegion={liveRegion}
      style={[container, style]}
    >
      {content}
    </View>
  );
}

const styles = StyleSheet.create({
  chip: {
    width: CHIP,
    height: CHIP,
    borderRadius: CHIP_RADIUS,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: { flex: 1, minWidth: 0 },
  small: { marginTop: 2 },
});
