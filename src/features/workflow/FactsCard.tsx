import React from 'react';
import { View, useWindowDimensions, type StyleProp, type ViewStyle } from 'react-native';

import { Card, Icon, Text, useTheme, type IconName } from '@/ui';

/** The mockup's ".ap-facts .k": the key column is 96 pt wide, and grows a little with the text size so keys still fit. */
const KEY_WIDTH = 96;
const KEY_WIDTH_SCALE_CAP = 1.3;
/** ".ap-facts .row": at least 52 pt high, 16 pt in from the sides, text starts at the top. */
const ROW_MIN_HEIGHT = 52;
const ROW_PAD_X = 16;
const ROW_PAD_Y = 10;
const VALUE_ICON = 18;
/** 12 pt between the key and the value, 6 pt between an icon and its words, 22 pt of room under the card (".ap-facts"). */
const KEY_GAP = 12;
const ICON_GAP = 6;
const CARD_BOTTOM = 22;

export interface Fact {
  /** Stable key for the row. Default: the label. */
  key?: string;
  /** The words on the left: "Purpose". */
  label: string;
  /** The words on the right: "Family visit". */
  value: string;
  /** A small icon before the value (a vehicle, a place). */
  icon?: IconName;
}

export interface FactsCardProps {
  facts: readonly Fact[];
  /** Margins and width. The card is 16 pt in from the sides, with 22 pt below, unless this says otherwise. */
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

interface FactRowProps extends Fact {
  keyWidth: number;
  /** Read by the Card, which starts the line above this row at this inset. */
  separatorInset?: number;
}

function FactRow({ label, value, icon, keyWidth }: FactRowProps) {
  const { color } = useTheme();
  return (
    <View
      accessible
      accessibilityRole="text"
      accessibilityLabel={`${label}: ${value}`}
      style={{
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: KEY_GAP,
        minHeight: ROW_MIN_HEIGHT,
        paddingHorizontal: ROW_PAD_X,
        paddingVertical: ROW_PAD_Y,
      }}
    >
      <Text role="subhead" tone="muted" style={{ width: keyWidth, flexShrink: 0 }}>
        {label}
      </Text>
      <View style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'flex-start', gap: ICON_GAP }}>
        {icon ? <Icon name={icon} size={VALUE_ICON} color={color.lagoon} /> : null}
        <Text role="subhead" style={{ flex: 1 }}>
          {value}
        </Text>
      </View>
    </View>
  );
}

/**
 * The mockup's ".ap-facts": a card of key and value rows ("Purpose", "Transport", "Going to"), a hairline between
 * them. Each row reads as one piece ("Purpose: Family visit"). Values wrap, and rows grow with the text size.
 */
export function FactsCard({ facts, style, testID = 'facts-card' }: FactsCardProps) {
  const { space } = useTheme();
  const { fontScale } = useWindowDimensions();
  const keyWidth = Math.round(KEY_WIDTH * Math.min(Math.max(fontScale, 1), KEY_WIDTH_SCALE_CAP));

  return (
    <Card style={[{ marginHorizontal: space.gutter, marginBottom: CARD_BOTTOM }, style]} testID={testID}>
      {facts.map((fact) => (
        <FactRow key={fact.key ?? fact.label} {...fact} keyWidth={keyWidth} separatorInset={ROW_PAD_X} />
      ))}
    </Card>
  );
}
