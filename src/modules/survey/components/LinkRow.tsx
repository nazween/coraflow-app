import React, { useRef } from 'react';
import { View } from 'react-native';
import type { View as ViewType } from 'react-native';

import { Icon, IconCircle, PressableScale, Switch, Text, useTheme } from '@/ui';

import { answersLabel } from '../format';
import type { SurveyLink } from '../schemas';
import type { SaveStatus } from '../hooks';

import { SaveMark } from './SaveMark';

const PAD_V = 10;
const PAD_END = 14;

export interface LinkRowProps {
  link: SurveyLink;
  /** The switch's value: the link's own, or what the person just asked for while it saves. */
  isOpen: boolean;
  status: SaveStatus;
  /** Flips the switch. */
  onToggle: (next: boolean) => void;
  /** The name side was pressed: opens the link's sheet. `opener` is the row, so screen reader focus can return to it. */
  onPress: (link: SurveyLink, opener: React.RefObject<ViewType | null>) => void;
  /** Greys the switch (offline). The row can still be opened: the sheet shows the QR code offline too. */
  switchDisabled?: boolean;
}

/**
 * One department link: its name and how many answers it has, a switch that opens and closes it, and a press that opens the
 * link's sheet (QR code, copy, share, rename, delete). The switch and the name are two controls side by side, so the row
 * itself is not a button. Both are at least 44 pt.
 */
export function LinkRow({ link, isOpen, status, onToggle, onPress, switchDisabled = false }: LinkRowProps) {
  const { color, space } = useTheme();
  const ref = useRef<ViewType>(null);
  const busy = status === 'saving';

  return (
    <View
      testID={`link-row-${link.id}`}
      style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingEnd: PAD_END }}
    >
      <PressableScale
        ref={ref}
        testID={`link-open-${link.id}`}
        accessibilityRole="button"
        accessibilityLabel={`${link.name}, ${answersLabel(link.responses)}`}
        accessibilityHint="Opens the QR code and the link"
        scaleTo={1}
        onPress={() => onPress(link, ref)}
        style={{
          flex: 1,
          minWidth: 0,
          flexDirection: 'row',
          alignItems: 'center',
          gap: space.md,
          minHeight: space.rowMinHeight,
          paddingTop: PAD_V,
          paddingBottom: PAD_V,
          paddingStart: space.lg,
        }}
      >
        <IconCircle icon="qr" />
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text role="callout">{link.name}</Text>
          <Text role="caption" tone="muted" tabular>
            {answersLabel(link.responses)} · {isOpen ? 'Open' : 'Closed'}
          </Text>
        </View>
        <Icon name="chev-r" size={18} color={color.chevron} strokeWidth="strong" />
      </PressableScale>
      <SaveMark status={status} testID={`link-save-${link.id}`} />
      <Switch
        testID={`link-switch-${link.id}`}
        value={isOpen}
        onChange={onToggle}
        accessibilityLabel={`${link.name} accepting answers`}
        disabled={switchDisabled || busy}
      />
    </View>
  );
}
