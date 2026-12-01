import React from 'react';
import { View } from 'react-native';

import { StatusPill } from '@/features/workflow';
import { Avatar, Card, Icon, IconCircle, PressableScale, Text, useTheme } from '@/ui';

import { leaveLabel } from '../choices';
import { passSummary, rangeText } from '../format';
import { stageStatus } from '../stage';
import type { ExitPass } from '../types';

export interface PassRowProps {
  pass: ExitPass;
  /**
   * Whose pass it is is the headline (the "All passes" list). In "My passes" every pass is the person's own, so the destination
   * is the headline and the person is left out.
   */
  showPerson?: boolean;
  onPress: (pass: ExitPass) => void;
}

/**
 * One pass in a list, as one card: the destination (or the person), the days and the leave type, and the stage as a pill with
 * an icon and a word. The whole card is the button. It is at least 84 pt high (the mockup's ".ap-row") and grows with the text.
 */
export const PassRow = React.memo(function PassRow({ pass, showPerson = false, onPress }: PassRowProps) {
  const { color, space } = useTheme();
  const status = stageStatus(pass.stage);
  const headline = showPerson ? pass.person.name || pass.person.staff_id : pass.destination;
  const detail = showPerson ? `${pass.destination} · ${rangeText(pass)}` : rangeText(pass);

  return (
    <Card style={{ marginBottom: space.md }}>
      <PressableScale
        testID={`exit-pass-row-${pass.id}`}
        scaleTo={1}
        pressedOpacity={1}
        accessibilityRole="button"
        accessibilityLabel={passSummary(pass, status.label, showPerson)}
        accessibilityHint="Opens the pass"
        onPress={() => onPress(pass)}
        style={({ pressed }) => [
          {
            flexDirection: 'row',
            alignItems: 'center',
            gap: space.md,
            minHeight: 84,
            paddingVertical: 13,
            paddingStart: space.lg,
            paddingEnd: 14,
          },
          pressed ? { backgroundColor: color.pressed } : null,
        ]}
      >
        {showPerson ? <Avatar name={pass.person.name} uri={pass.person.avatar_url} size={44} /> : <IconCircle icon="exit" tone="sky" />}
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text role="callout">{headline}</Text>
          <Text role="caption" tone="muted">
            {detail}
          </Text>
          <Text role="caption" tone="muted">
            {leaveLabel(pass.leave_type)}
          </Text>
          <StatusPill {...status} style={{ alignSelf: 'flex-start', marginTop: 6 }} testID={`exit-pass-status-${pass.id}`} />
        </View>
        <Icon name="chev-r" size={18} color={color.chevron} strokeWidth="strong" />
      </PressableScale>
    </Card>
  );
});
