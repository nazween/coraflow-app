import React, { useRef } from 'react';
import { View, type View as ViewType } from 'react-native';

import { Icon, PressableScale, Text, useTheme } from '@/ui';

import { scoreLabel } from '../format';
import type { ResultSection } from '../schemas';

import { ScoreBar } from './ScoreBar';

export interface SectionRowProps {
  section: ResultSection;
  /** The row was pressed. `opener` is the row itself, so the sheet it opens can return screen reader focus to it. */
  onPress: (section: ResultSection, opener: React.RefObject<ViewType | null>) => void;
  /** Read by the Card, which draws the line between two rows. */
  separatorInset?: number;
}

/**
 * One section of the survey ("Pride", "Wellbeing"): its title, and its average as a bar with the number beside it (a dash
 * when nobody answered the section). Pressing it opens the questions of the section.
 */
export function SectionRow({ section, onPress }: SectionRowProps) {
  const { color, space } = useTheme();
  const ref = useRef<ViewType>(null);
  const title = section.title || section.key;

  return (
    <PressableScale
      ref={ref}
      testID={`section-row-${section.key}`}
      accessibilityRole="button"
      accessibilityLabel={scoreLabel(title, section.overall)}
      accessibilityHint="Opens the questions of this section"
      scaleTo={1}
      onPress={() => onPress(section, ref)}
      style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: space.rowMinHeight, paddingVertical: space.md, paddingStart: space.lg, paddingEnd: space.md + 2 }}
    >
      <View style={{ flex: 1, minWidth: 0, gap: space.sm }}>
        <Text role="callout">{title}</Text>
        <ScoreBar testID={`section-bar-${section.key}`} label={title} average={section.overall} />
      </View>
      <Icon name="chev-r" size={18} color={color.chevron} strokeWidth="strong" />
    </PressableScale>
  );
}
