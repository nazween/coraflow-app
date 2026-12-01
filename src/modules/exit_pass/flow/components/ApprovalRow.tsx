import React from 'react';
import { View } from 'react-native';

import { StatusPill, type StatusPillProps } from '@/features/workflow';
import { Avatar, Card, Icon, PressableScale, Text, useTheme } from '@/ui';

import { leaveLabel } from '../../choices';
import { rangeText } from '../../format';
import type { ExitPass } from '../../types';

export interface ApprovalRowProps {
  pass: ExitPass;
  onPress: (pass: ExitPass) => void;
  /**
   * No card of its own and no space under it: the row sits in a card that its host draws (the Inbox section). Without it the row
   * is one card, like the rows of part 1's lists, so that FlashList can recycle each row on its own.
   */
  bare?: boolean;
  /** A pill under the words: where the pass stands. The pending list has none, because every row there waits for the person. */
  status?: Pick<StatusPillProps, 'tone' | 'icon' | 'label'>;
  testID?: string;
}

/** The department and the position, as one muted line. */
function metaLine(pass: ExitPass): string {
  return [pass.person.department, pass.person.position]
    .filter((part): part is string => typeof part === 'string' && part.trim() !== '')
    .join(' · ');
}

/**
 * One pass that somebody has to look at (the mockup's ".ap-row"): the traveller's picture, name, department and position, the days
 * out and back, and the purpose. At least 84 pt high, and taller as the text grows. The whole row is the button.
 */
export const ApprovalRow = React.memo(function ApprovalRow({ pass, onPress, bare = false, status, testID }: ApprovalRowProps) {
  const { color, space } = useTheme();
  const meta = metaLine(pass);
  const purpose = leaveLabel(pass.leave_type);
  const days = rangeText(pass);
  const label = [pass.person.name || pass.person.staff_id, meta, days, purpose, status?.label].filter((part) => part && part !== '').join(', ');

  const row = (
    <PressableScale
      testID={testID ?? `exit-pass-approval-${pass.id}`}
      scaleTo={1}
      pressedOpacity={1}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint="Opens the pass"
      onPress={() => onPress(pass)}
      style={({ pressed }) => [
        { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 84, paddingVertical: 13, paddingStart: space.lg, paddingEnd: 14 },
        pressed ? { backgroundColor: color.pressed } : null,
      ]}
    >
      <Avatar name={pass.person.name} uri={pass.person.avatar_url} size={44} />
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text role="callout">{pass.person.name || pass.person.staff_id}</Text>
        {meta ? (
          <Text role="caption" tone="muted">
            {meta}
          </Text>
        ) : null}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 }}>
          <Icon name="cal" size={15} color={color.lagoon} />
          <Text role="caption" tone="lagoon" style={{ flexShrink: 1 }}>
            {days}
          </Text>
        </View>
        <Text role="caption" tone="muted">
          {purpose}
        </Text>
        {status ? <StatusPill {...status} style={{ alignSelf: 'flex-start', marginTop: 6 }} testID={`exit-pass-approval-status-${pass.id}`} /> : null}
      </View>
      <Icon name="chev-r" size={18} color={color.chevron} strokeWidth="strong" />
    </PressableScale>
  );

  return bare ? row : <Card style={{ marginBottom: space.md }}>{row}</Card>;
});
