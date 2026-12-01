/**
 * Gallery entries for the primitives. The dev gallery (F-APP-11) lists every stories array: a story is a title and a
 * function that returns the screen section for it. Each one renders inside the gallery's ThemeProvider, so the same
 * story shows in light and dark.
 */
import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Icon, iconNames } from '@/ui/Icon';
import { TYPE_ROLES, useTheme } from '@/ui/theme';

import { Badge } from './Badge';
import { Button, type ButtonSize, type ButtonVariant } from './Button';
import { Glass, type GlassVariant } from './Glass';
import { PressableScale } from './PressableScale';
import { Text, type TextTone } from './Text';

export interface Story {
  /** Unique across all galleries: "<folder>-<component>". */
  id: string;
  title: string;
  render: () => React.ReactElement;
}

const TONES: TextTone[] = ['text', 'muted', 'lagoon', 'skyInk', 'tealInk', 'coralInk', 'danger'];
const VARIANTS: ButtonVariant[] = ['primary', 'secondary', 'tinted', 'danger', 'passkey'];
const SIZES: ButtonSize[] = ['md', 'sm'];

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  const theme = useTheme();
  return (
    <View style={{ gap: theme.space.sm, marginBottom: theme.space.xl }}>
      <Text role="caption" tone="muted">
        {title}
      </Text>
      {children}
    </View>
  );
}

function TextStory() {
  const theme = useTheme();
  return (
    <View>
      <Block title="Type roles">
        {TYPE_ROLES.map((role) => (
          <Text key={role} role={role}>
            {role} {theme.type[role].fontSize} pt
          </Text>
        ))}
      </Block>
      <Block title="Tones">
        {TONES.map((tone) => (
          <Text key={tone} tone={tone}>
            {tone}
          </Text>
        ))}
        <View style={[styles.swatch, { backgroundColor: theme.color.coral }]}>
          <Text tone="onCoral">onCoral, black on a coral fill</Text>
        </View>
        <View style={[styles.swatch, { backgroundColor: theme.color.lagoon }]}>
          <Text tone="solidInk">solidInk, on a solid lagoon fill</Text>
        </View>
      </Block>
      <Block title="Roboto weights and tabular digits">
        <Text weight="regular">Regular 400, for a long paragraph of reading text.</Text>
        <Text weight="medium">Medium 500, for labels and buttons.</Text>
        <Text weight="semibold">SemiBold 600, for titles and emphasis.</Text>
        <Text tabular>0123456789 in equal-width digits</Text>
      </Block>
    </View>
  );
}

function IconStory() {
  const theme = useTheme();
  return (
    <Block title={`${iconNames.length} icons`}>
      <View style={styles.iconGrid}>
        {iconNames.map((name) => (
          <View key={name} style={styles.iconCell}>
            <Icon name={name} color={theme.color.lagoon} />
            <Text role="caption" tone="muted" numberOfLines={1}>
              {name}
            </Text>
          </View>
        ))}
      </View>
    </Block>
  );
}

function GlassStory() {
  const theme = useTheme();
  const variants: GlassVariant[] = ['bar', 'soft', 'sheet'];
  const stripes = [theme.color.coral, theme.color.teal, theme.color.sky, theme.color.pink];
  return (
    <Block title="Glass over a busy background (blurred on iOS, opaque on Android and under Reduce Transparency)">
      <View style={styles.glassStage}>
        {stripes.map((colour, index) => (
          <View key={colour} style={[styles.stripe, { top: index * 36, backgroundColor: colour }]} />
        ))}
        {variants.map((variant, index) => (
          <Glass
            key={variant}
            variant={variant}
            radius={variant === 'soft' ? theme.radius.btnSm : theme.radius.bar}
            style={{ position: 'absolute', left: theme.space.lg, right: theme.space.lg, top: theme.space.lg + index * 52, height: variant === 'soft' ? 44 : 48 }}
            contentStyle={styles.glassContent}
          >
            <Text role="subhead">{variant}</Text>
          </Glass>
        ))}
      </View>
    </Block>
  );
}

function PressableStory() {
  const theme = useTheme();
  const [presses, setPresses] = useState(0);
  return (
    <Block title="Press and hold: it scales to 0.97 in 140 ms (it fades under Reduce Motion)">
      <PressableScale
        accessibilityLabel="Pressable box"
        haptic="light"
        onPress={() => setPresses((n) => n + 1)}
        style={[styles.box, { backgroundColor: theme.color.card, borderRadius: theme.radius.card, ...theme.shadow.card }]}
      >
        <Text>Pressed {presses} times</Text>
      </PressableScale>
      <PressableScale
        accessibilityLabel="Small icon, 44 point hit area"
        style={{ width: 28, height: 28, alignItems: 'center', justifyContent: 'center' }}
      >
        <Icon name="plus" size={18} color={theme.color.lagoon} />
      </PressableScale>
      <Text role="caption" tone="muted">
        The small icon above is 28 pt and still has a 44 pt hit area.
      </Text>
    </Block>
  );
}

function BadgeStory() {
  return (
    <Block title="Counts: 0 is hidden, above 99 reads 99+">
      <View style={styles.row}>
        {[0, 1, 12, 99, 100, 1234].map((count) => (
          <View key={count} style={styles.badgeCell}>
            <Badge count={count} />
            <Text role="caption" tone="muted">
              {count}
            </Text>
          </View>
        ))}
      </View>
    </Block>
  );
}

function ButtonStory() {
  const theme = useTheme();
  return (
    <View>
      {SIZES.map((size) => (
        <Block key={size} title={`Size ${size}`}>
          {VARIANTS.map((variant) => (
            <View key={variant} style={styles.row}>
              <Button
                label={variant === 'passkey' ? 'Sign in with a passkey' : variant}
                variant={variant}
                size={size}
                icon={variant === 'passkey' ? 'key' : undefined}
                tag={
                  variant === 'passkey' ? (
                    <View style={[styles.tag, { backgroundColor: theme.color.tealTint }]}>
                      <Text role="caption" tone="tealInk">
                        Recommended
                      </Text>
                    </View>
                  ) : undefined
                }
              />
              <Button label="Disabled" variant={variant} size={size} disabled />
              <Button label="Save" variant={variant} size={size} loading />
            </View>
          ))}
        </Block>
      ))}
      <Block title="Block, with an icon and a loading label">
        <Button label="Continue with Apple" variant="secondary" icon="apple" block />
        <Button label="Reject exit pass" variant="danger" icon="x" block />
        <Button label="Sign in" loading loadingLabel="Signing in" block />
      </Block>
    </View>
  );
}

export const stories: Story[] = [
  { id: 'primitives-text', title: 'Text', render: () => <TextStory /> },
  { id: 'primitives-icon', title: 'Icon', render: () => <IconStory /> },
  { id: 'primitives-glass', title: 'Glass', render: () => <GlassStory /> },
  { id: 'primitives-pressable-scale', title: 'PressableScale', render: () => <PressableStory /> },
  { id: 'primitives-badge', title: 'Badge', render: () => <BadgeStory /> },
  { id: 'primitives-button', title: 'Button', render: () => <ButtonStory /> },
];

const styles = StyleSheet.create({
  swatch: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 12 },
  iconGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  iconCell: { width: '25%', alignItems: 'center', gap: 4, paddingVertical: 8 },
  glassStage: { height: 190, overflow: 'hidden', borderRadius: 18 },
  stripe: { position: 'absolute', left: 0, right: 0, height: 36 },
  glassContent: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  box: { minHeight: 64, alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12 },
  badgeCell: { alignItems: 'center', gap: 4, minWidth: 44 },
  tag: { paddingHorizontal: 10, paddingVertical: 3, borderRadius: 13 },
});
