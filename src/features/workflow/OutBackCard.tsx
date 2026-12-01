import React from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';

import { Card, Icon, Text, useTheme } from '@/ui';

/** The mockup's ".ap-time b": 30 pt numerals in the display face, with equal-width digits. */
const NUMERAL_SIZE = 30;
const NUMERAL_LINE = 33;
/** ".ap-trip": 10 pt between the columns; the numerals sit 4 pt under the label and 2 pt above the day; the middle is at most a third wide. */
const COLUMN_GAP = 10;
const NUMERAL_ABOVE = 4;
const NUMERAL_BELOW = 2;
const MIDDLE_MAX_WIDTH = '32%';
const ARROW_SIZE = 22;

export interface OutBackTime {
  /** The clock time: "14:00". */
  time: string;
  /** The day under it: "Tue 24 Nov". */
  date: string;
}

export interface OutBackCardProps {
  out: OutBackTime;
  back: OutBackTime;
  /** The length in the middle: "1 day 4 h". */
  duration: string;
  /** Default "Out". */
  outLabel?: string;
  /** Default "Back". */
  backLabel?: string;
  /** Margins and width. The card is 16 pt in from the sides unless this says otherwise. */
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

function Column({ label, value, align }: { label: string; value: OutBackTime; align: 'left' | 'right' }) {
  return (
    <View style={{ flex: 1, minWidth: 0, alignItems: align === 'left' ? 'flex-start' : 'flex-end' }}>
      <Text role="caption" tone="muted" style={{ textAlign: align }}>
        {label}
      </Text>
      <Text
        role="numeralL"
        tone="lagoon"
        tabular
        style={{ fontSize: NUMERAL_SIZE, lineHeight: NUMERAL_LINE, marginTop: NUMERAL_ABOVE, marginBottom: NUMERAL_BELOW, textAlign: align }}
      >
        {value.time}
      </Text>
      <Text role="subhead" style={{ textAlign: align }}>
        {value.date}
      </Text>
    </View>
  );
}

/**
 * The mockup's ".ap-trip": "Out" and "Back" as big numerals either side of an arrow and the length of the stay. The
 * card reads as one sentence: "Out 14:00, Tue 24 Nov. Back 18:00, Wed 25 Nov. 1 day 4 h."
 */
export function OutBackCard({ out, back, duration, outLabel = 'Out', backLabel = 'Back', style, testID = 'out-back-card' }: OutBackCardProps) {
  const { space, color } = useTheme();
  const spoken = `${outLabel} ${out.time}, ${out.date}. ${backLabel} ${back.time}, ${back.date}. ${duration}.`;

  return (
    <Card padded style={[{ marginHorizontal: space.gutter, marginBottom: space.md }, style]} testID={testID}>
      <View
        accessible
        accessibilityRole="text"
        accessibilityLabel={spoken}
        style={{ flexDirection: 'row', alignItems: 'center', gap: COLUMN_GAP }}
      >
        <Column label={outLabel} value={out} align="left" />
        <View style={{ alignItems: 'center', gap: NUMERAL_ABOVE, maxWidth: MIDDLE_MAX_WIDTH }}>
          <Icon name="arrow-r" size={ARROW_SIZE} color={color.muted} />
          <Text role="caption" tone="muted" style={{ textAlign: 'center' }}>
            {duration}
          </Text>
        </View>
        <Column label={backLabel} value={back} align="right" />
      </View>
    </Card>
  );
}
