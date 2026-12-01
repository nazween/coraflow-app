/**
 * The answer tiles of a choice question (mockup phone 7; acceptance 2). Every option has its own icon and its own word: a tick
 * for Yes, a cross for No, a dash for N/A, and a different glyph for each of a template's own options. A chosen tile fills with
 * its tint in 180 ms (teal for Yes, danger for No, lagoon for N/A), so the choice is never shown by colour alone.
 */
import React, { useCallback } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, withTiming } from 'react-native-reanimated';

import { Icon, PressableScale, Text, haptic, useTheme, type IconName } from '@/ui';

export type TileTone = 'yes' | 'no' | 'na' | 'plain';

export interface TileOption {
  value: string;
  label: string;
  icon: IconName;
  tone: TileTone;
}

/** A template's own options take a different glyph each, in this order. The icon set has no flag, image or list glyph. */
const OWN_ICONS: readonly IconName[] = ['check', 'x', 'circle-dash', 'asterisk', 'sparkle', 'alert', 'pencil', 'board', 'shield', 'tasks', 'clip', 'book'];

const KNOWN: Record<string, { icon: IconName; tone: TileTone }> = {
  Yes: { icon: 'check', tone: 'yes' },
  No: { icon: 'x', tone: 'no' },
  'N/A': { icon: 'circle-dash', tone: 'na' },
};

/** The tile of each option: Yes, No and N/A by name, every other option with a glyph of its own. */
export function tilesFor(options: readonly string[]): TileOption[] {
  const used = new Set<IconName>();
  return options.map((label, index) => {
    const known = KNOWN[label];
    if (known) {
      used.add(known.icon);
      return { value: label, label, ...known };
    }
    const icon = OWN_ICONS.find((name) => !used.has(name)) ?? OWN_ICONS[index % OWN_ICONS.length] ?? 'asterisk';
    used.add(icon);
    return { value: label, label, icon, tone: 'plain' };
  });
}

/** The most tiles in one row. */
export const TILES_PER_ROW = 3;

/** How long a chosen tile takes to fill (acceptance 2). */
export const FILL_MS = 180;

const AnimatedText = Animated.createAnimatedComponent(Text);

function slug(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

interface TileProps {
  option: TileOption;
  selected: boolean;
  disabled: boolean;
  onChoose: (option: string) => void;
  testID: string;
}

function Tile({ option, selected, disabled, onChoose, testID }: TileProps) {
  const theme = useTheme();
  const { color, radius } = theme;
  const fill = option.tone === 'yes' ? color.tealTint : option.tone === 'no' ? color.dangerTint : option.tone === 'na' ? color.lagoonTint : color.skyTint;
  const line = option.tone === 'yes' ? color.tealInk : option.tone === 'no' ? color.danger : option.tone === 'na' ? color.lagoon : color.skyInk;
  const solid = option.tone === 'yes' ? color.tealInk : option.tone === 'no' ? color.danger : color.lagoon;
  const card = color.card;
  const restFill = color.fill;
  const restLine = color.lineStrong;
  const restInk = color.lagoon;
  const timing = { duration: FILL_MS, easing: Easing.out(Easing.quad) };

  // Fills with the tint and takes the coloured outline (1.5 pt at rest, 2 pt when chosen, as the mockup) when chosen; the
  // word and the glyph circle follow.
  const tile = useAnimatedStyle(() => ({
    backgroundColor: withTiming(selected ? fill : card, timing),
    borderColor: withTiming(selected ? line : restLine, timing),
    borderWidth: withTiming(selected ? 2 : 1.5, timing),
  }));
  const circle = useAnimatedStyle(() => ({ backgroundColor: withTiming(selected ? solid : restFill, timing) }));
  const word = useAnimatedStyle(() => ({ color: withTiming(selected ? line : restInk, timing) }));

  const press = useCallback((): void => {
    if (disabled) return;
    void haptic('selection');
    onChoose(option.value);
  }, [disabled, onChoose, option.value]);

  return (
    <PressableScale
      testID={testID}
      accessibilityRole="radio"
      accessibilityLabel={option.label}
      accessibilityState={{ checked: selected, disabled }}
      disabled={disabled}
      onPress={press}
      style={styles.hit}
    >
      <Animated.View style={[styles.tile, { borderRadius: radius.choice }, tile]}>
        <Animated.View style={[styles.circle, { borderRadius: 18 }, circle]}>
          <Icon name={option.icon} size={20} color={selected ? theme.solidInk : restInk} strokeWidth="strong" />
        </Animated.View>
        <AnimatedText role="body" style={[styles.word, word]}>
          {option.label}
        </AnimatedText>
      </Animated.View>
    </PressableScale>
  );
}

export interface AnswerTilesProps {
  options: readonly string[];
  /** The chosen option, or null. */
  selected: string | null;
  onChoose: (option: string) => void;
  disabled?: boolean;
  /** What a screen reader calls the group. Default "Answer". */
  accessibilityLabel?: string;
  testID?: string;
}

export function AnswerTiles({ options, selected, onChoose, disabled = false, accessibilityLabel = 'Answer', testID = 'answer-tiles' }: AnswerTilesProps) {
  const theme = useTheme();
  const rows: TileOption[][] = [];
  tilesFor(options).forEach((option, index) => {
    const row = Math.floor(index / TILES_PER_ROW);
    (rows[row] ??= []).push(option);
  });

  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={accessibilityLabel} accessibilityState={{ disabled }} style={[styles.group, { gap: theme.space.sm }]} testID={testID}>
      {rows.map((row, rowIndex) => (
        <View key={rowIndex} style={[styles.row, { gap: theme.space.sm }]}>
          {row.map((option) => (
            <Tile key={option.value} option={option} selected={selected === option.value} disabled={disabled} onChoose={onChoose} testID={`${testID}-${slug(option.value)}`} />
          ))}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  group: { width: '100%' },
  row: { flexDirection: 'row', alignItems: 'stretch', justifyContent: 'center' },
  hit: { flex: 1, maxWidth: '34%', minHeight: 96 },
  tile: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 7, borderWidth: 1.5, paddingVertical: 12, paddingHorizontal: 4 },
  circle: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  word: { textAlign: 'center' },
});
