import React, { forwardRef } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { useTheme, type Colors, type Theme } from '@/ui/theme';
import { Icon, type IconName } from '@/ui/Icon';

import { PressableScale, type PressableScaleProps } from './PressableScale';
import { Spinner } from './Spinner';
import { Text, toneColor, type TextTone } from './Text';

/**
 * Which button it is, from the mockup:
 *  - "primary": a coral fill with black ink (".btn-primary"). The one main action of a screen.
 *  - "secondary": a card fill, a hairline ring and lagoon ink (".btn-secondary"); sky ink when small (".btn-sm").
 *  - "tinted": a sky wash with sky ink (".btn-tinted").
 *  - "danger": a red fill with the solid ink, white in light and dark in dark (".btn-danger").
 *  - "passkey": a card fill with a 1.5 pt lagoon ring (".btn-passkey"); give it a `tag` such as "Recommended".
 */
export type ButtonVariant = 'primary' | 'secondary' | 'tinted' | 'danger' | 'passkey';

/** "md" is 54 pt high with a 27 radius, "sm" is 44 pt with a 22 radius. */
export type ButtonSize = 'md' | 'sm';

interface Look {
  fill: keyof Colors;
  tone: TextTone;
  ring?: { width: number; color: keyof Colors };
}

function lookOf(variant: ButtonVariant, size: ButtonSize, disabled: boolean): Look {
  // A disabled button is a grey fill with muted ink in every variant (".btn[aria-disabled=true]"). muted holds 4.5:1
  // on fill and fill2, so it stays readable: disabled is not an excuse for low contrast.
  if (disabled) return { fill: size === 'sm' ? 'fill' : 'fill2', tone: 'muted' };
  switch (variant) {
    case 'primary':
      return { fill: 'coral', tone: 'onCoral' };
    case 'secondary':
      return { fill: 'card', tone: size === 'sm' ? 'skyInk' : 'lagoon', ring: { width: 1, color: 'sep' } };
    case 'tinted':
      return { fill: 'skyTint', tone: 'skyInk' };
    case 'danger':
      return { fill: 'danger', tone: 'solidInk' };
    case 'passkey':
      return { fill: 'card', tone: 'lagoon', ring: { width: 1.5, color: 'lagoon' } };
  }
}

/** Measures from the mockup that the theme has no token for. */
const METRICS = {
  md: { paddingX: 22, gap: 8, icon: 20, role: 'body', spinner: 20, spinnerThickness: 2.5 },
  sm: { paddingX: 14, gap: 6, icon: 18, role: 'subhead', spinner: 16, spinnerThickness: 2 },
} as const;

/** Where the tag sits: ".btn-passkey .pill{top:-12px;right:14px}". */
const TAG_TOP = -12;
const TAG_RIGHT = 14;

export interface ButtonProps extends Omit<PressableScaleProps, 'children' | 'style' | 'inert'> {
  /** The words on the button, in sentence case. Also what a screen reader says unless accessibilityLabel is given. */
  label: string;
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** An icon before the label. */
  icon?: IconName;
  /** Shows a spinner, ignores presses and says "busy" to screen readers. The button keeps its look and its width. */
  loading?: boolean;
  /** Words shown next to the spinner while loading ("Signing in..."). Without it the spinner replaces the content. */
  loadingLabel?: string;
  /** Grey, and ignores presses. */
  disabled?: boolean;
  /** Full width of the parent, as the mockup's ".btn-block". */
  block?: boolean;
  /** A small element pinned to the top right corner, such as the Recommended pill of the passkey button. */
  tag?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}

/**
 * The button of the app, built on PressableScale and Text. At least 44 pt high, with an accessibilityRole of
 * "button", a label and the disabled and busy states. Primary is coral with black ink in both colour schemes.
 */
export const Button = forwardRef<View, ButtonProps>(function Button(
  {
    label,
    variant = 'primary',
    size = 'md',
    icon,
    loading = false,
    loadingLabel,
    disabled = false,
    block = false,
    tag,
    style,
    accessibilityLabel,
    accessibilityState,
    ...rest
  },
  ref,
) {
  const theme = useTheme();
  const look = lookOf(variant, size, disabled);
  const metrics = METRICS[size];
  const ink = toneColor(theme, look.tone);
  // The radii are the heights halved (27 and 22); the minimum height is twice the radius.
  const cornerRadius = size === 'md' ? theme.radius.btn : theme.radius.btnSm;
  const container = containerStyle(theme, look, metrics, cornerRadius, block);
  const spinner = <Spinner size={metrics.spinner} thickness={metrics.spinnerThickness} color={ink} />;

  const idleContent = (
    <>
      {icon ? <Icon name={icon} size={metrics.icon} color={ink} /> : null}
      <Text role={metrics.role} weight="medium" tone={look.tone} style={styles.label}>
        {label}
      </Text>
    </>
  );

  return (
    <PressableScale
      ref={ref}
      accessibilityLabel={accessibilityLabel ?? (loading && loadingLabel ? loadingLabel : label)}
      accessibilityState={{ ...accessibilityState, busy: loading }}
      disabled={disabled}
      inert={loading}
      style={[container, style]}
      {...rest}
    >
      {loading && loadingLabel ? (
        <>
          {spinner}
          <Text role={metrics.role} weight="medium" tone={look.tone} style={styles.label}>
            {loadingLabel}
          </Text>
        </>
      ) : loading ? (
        <>
          {/* The idle content stays in the layout, unseen, so the button does not change width while it works. */}
          <View style={[styles.idleRow, { gap: metrics.gap, opacity: 0 }]}>{idleContent}</View>
          <View pointerEvents="none" style={styles.spinnerLayer}>
            {spinner}
          </View>
        </>
      ) : (
        idleContent
      )}
      {tag ? (
        <View pointerEvents="none" style={{ position: 'absolute', top: TAG_TOP, right: TAG_RIGHT }}>
          {tag}
        </View>
      ) : null}
    </PressableScale>
  );
});

function containerStyle(
  theme: Theme,
  look: Look,
  metrics: (typeof METRICS)[ButtonSize],
  cornerRadius: number,
  block: boolean,
): ViewStyle {
  return {
    minHeight: cornerRadius * 2,
    paddingHorizontal: metrics.paddingX,
    borderRadius: cornerRadius,
    backgroundColor: theme.color[look.fill],
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: metrics.gap,
    ...(look.ring ? { borderWidth: look.ring.width, borderColor: theme.color[look.ring.color] } : null),
    ...(block ? { width: '100%' } : null),
  };
}

const styles = StyleSheet.create({
  label: { flexShrink: 1, textAlign: 'center' },
  idleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  spinnerLayer: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
});
