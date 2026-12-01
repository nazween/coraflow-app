/**
 * The list of the sections of an inspection (acceptance 1): a sheet that shows how far each section is and jumps to its
 * first question. The runner has no tab bar and one question at a time, so this is the way around.
 */
import React from 'react';
import { StyleSheet, View } from 'react-native';

import { Pill, ProgressBar, Sheet, Text, useTheme, type SheetProps } from '@/ui';
import { PressableScale } from '@/ui';

import type { SectionRow as InspectionSection, Step } from '../questions';

export interface SectionRow {
  section: InspectionSection;
  /** Questions of the section the person can answer (the template's logic may hide some). */
  total: number;
  answered: number;
  /** The first step of the section: its header, its first note or its first question. Null when it has none to show. */
  first: Step | null;
  /** The person is in this section now. */
  current: boolean;
}

export interface SectionListProps {
  visible: boolean;
  onClose: () => void;
  rows: readonly SectionRow[];
  onGoTo: (step: Step) => void;
  /** The button that opened the sheet, so a screen reader's focus goes back to it. */
  opener?: SheetProps['opener'];
  testID?: string;
}

export function SectionList({ visible, onClose, rows, onGoTo, opener, testID = 'audit-sections' }: SectionListProps) {
  const theme = useTheme();
  const { color, radius, space } = theme;

  return (
    <Sheet visible={visible} onClose={onClose} title="Sections" subtitle="Tap a section to jump to it." opener={opener}>
      <View style={{ gap: space.xs, paddingBottom: space.sm }} testID={`${testID}-list`}>
        {rows.map((row) => {
          const name = row.section.name;
          const words = `${name}, ${String(row.answered)} of ${String(row.total)} answered`;
          return (
            <PressableScale
              key={row.section.id}
              accessibilityRole="button"
              accessibilityLabel={words}
              accessibilityState={{ disabled: row.first === null, selected: row.current }}
              disabled={row.first === null}
              onPress={() => {
                if (row.first) {
                  onGoTo(row.first);
                  onClose();
                }
              }}
              style={[styles.row, { backgroundColor: color.card, borderRadius: radius.card, gap: space.xs, padding: space.md }]}
              testID={`${testID}-row-${String(row.section.id)}`}
            >
              <View style={styles.head}>
                <Text role="callout" tone="text" style={styles.name} numberOfLines={2}>
                  {name}
                </Text>
                {row.current ? <Pill label="Current" icon="pencil" tone="sky" /> : null}
              </View>
              <ProgressBar value={row.total > 0 ? row.answered / row.total : 0} height={4} accessibilityLabel={`${name} progress`} valueText={`${String(row.answered)} of ${String(row.total)}`} />
              <Text role="caption" tone="muted">
                {`${String(row.answered)} of ${String(row.total)} answered`}
              </Text>
            </PressableScale>
          );
        })}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  row: { minHeight: 58 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  name: { flex: 1 },
});
