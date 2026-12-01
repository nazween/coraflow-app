import React, { useRef } from 'react';
import { View } from 'react-native';

import { Card, Icon, IconCircle, Pill, PressableScale, Text, useTheme, type SheetProps, type TextTone } from '@/ui';

import type { LegacyZone } from '../../dates';
import type { InspectionSummary } from '../../schemas';
import { STATUS_WORDS, inspectionDay, inspectionSpoken, inspectionSubtitle, inspectionTitle, scoreText } from '../format';

/** The status of an inspection as a pill: an icon and a word, never colour alone. In progress is sky, Completed is teal. */
export function InspectionStatusPill({ status, testID }: { status: InspectionSummary['status']; testID?: string }) {
  return status === 'completed' ? (
    <Pill testID={testID} label={STATUS_WORDS.completed} icon="check-circle" tone="teal" />
  ) : (
    <Pill testID={testID} label={STATUS_WORDS.in_progress} icon="clock" tone="sky" />
  );
}

/** The tones a score can have: well done (teal), fine (sky), needs a look (coral). */
export type ScoreTone = 'teal' | 'sky' | 'coral';

/** The tint and the ink of each score tone: the pairs the kit's Pill uses for the same names (src/ui/display/Pill.tsx). */
const SCORE_TONES = {
  teal: { fill: 'tealTint', ink: 'tealInk' },
  sky: { fill: 'skyTint', ink: 'skyInk' },
  coral: { fill: 'coralTint', ink: 'coralInk' },
} as const satisfies Record<ScoreTone, { fill: 'tealTint' | 'skyTint' | 'coralTint'; ink: TextTone }>;

/** From 90 up the score is teal, from 70 up sky, below that coral ("needs a look"); the number is always written. */
export function scoreTone(score: number): ScoreTone {
  return score >= 90 ? 'teal' : score >= 70 ? 'sky' : 'coral';
}

/**
 * The score as a pill with equal-width digits (the brief's design rule). It is drawn here from the kit's Icon and Text, because the kit's
 * `Pill` cannot ask for tabular numerals and src/ui belongs to another task. The box is the Pill's (26 pt high, 13 pt corners, the same
 * padding, tint and ink for each tone), and the module's `__tests__/InspectionRow.test.tsx` holds it to the Pill, tone by tone and scheme
 * by scheme. Nothing is drawn for an inspection that has no score yet.
 */
export function ScorePill({ score, testID }: { score: number | null; testID?: string }) {
  const label = scoreText(score);
  const { color } = useTheme();
  if (score === null || label === '') return null;
  const spec = SCORE_TONES[scoreTone(score)];
  return (
    <View
      testID={testID}
      accessible
      accessibilityRole="text"
      accessibilityLabel={`Score ${label}`}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
        minHeight: 26,
        // The mockup's padding is 3 10 3 8, less the 1 pt a border takes: the kit's Pill does the same, so both are one size.
        paddingTop: 2,
        paddingBottom: 2,
        paddingLeft: 7,
        paddingRight: 9,
        borderWidth: 1,
        borderColor: 'transparent',
        borderRadius: 13,
        backgroundColor: color[spec.fill],
      }}
    >
      <Icon name="chart" size={15} color={color[spec.ink]} strokeWidth="pill" />
      <Text role="caption" tone={spec.ink} tabular style={{ flexShrink: 1 }}>
        {label}
      </Text>
    </View>
  );
}

export interface InspectionRowProps {
  inspection: InspectionSummary;
  /** `meta.tz` of the answer the row came from. */
  zone?: LegacyZone;
  /** Opens the runner (in progress) or the report (completed). */
  onOpen: (inspection: InspectionSummary) => void;
  /**
   * Offers Delete on the row. Pass it only for a person with `audit.all`. It also receives the row's Delete button, so the confirm
   * question can bring a screen reader back to it.
   */
  onDelete?: (inspection: InspectionSummary, opener: SheetProps['opener']) => void;
}

/**
 * One inspection in a list: its title, who and where, the day, a status pill and a score pill. The whole card opens it (the runner while
 * it is in progress, the report once it is completed). A person who may delete it (`audit.all`) also sees a Delete button under it; that
 * is a separate control of its own, at least 44 pt high, so it never competes with the card for the touch.
 */
export const InspectionRow = React.memo(function InspectionRow({ inspection, zone, onOpen, onDelete }: InspectionRowProps) {
  const { color, space } = useTheme();
  const subtitle = inspectionSubtitle(inspection);
  const day = inspectionDay(inspection, zone);
  const title = inspectionTitle(inspection);
  // The row's own Delete button, handed to whoever asks for the deletion.
  const deleteRef = useRef<View>(null);

  return (
    <Card style={{ marginBottom: space.md }}>
      <View>
        <PressableScale
          testID={`audit-inspection-${inspection.id}`}
          scaleTo={1}
          pressedOpacity={1}
          accessibilityRole="button"
          accessibilityLabel={inspectionSpoken(inspection, zone)}
          accessibilityHint={inspection.status === 'completed' ? 'Opens the report' : 'Opens the inspection'}
          onPress={() => onOpen(inspection)}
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
          <IconCircle icon={inspection.status === 'completed' ? 'check-circle' : 'clip'} tone={inspection.status === 'completed' ? 'teal' : 'sky'} />
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <Text role="callout">{title}</Text>
            {subtitle !== '' ? (
              <Text role="caption" tone="muted">
                {subtitle}
              </Text>
            ) : null}
            {day !== '' ? (
              <Text role="caption" tone="muted" tabular>
                {inspection.status === 'completed' ? `Completed ${day}` : `Started ${day}`}
              </Text>
            ) : null}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs, marginTop: 6 }}>
              <InspectionStatusPill status={inspection.status} testID={`audit-inspection-status-${inspection.id}`} />
              <ScorePill score={inspection.score} testID={`audit-inspection-score-${inspection.id}`} />
            </View>
          </View>
          <Icon name="chev-r" size={18} color={color.chevron} strokeWidth="strong" />
        </PressableScale>
        {onDelete ? (
          <View style={{ alignItems: 'flex-end', paddingEnd: space.sm, paddingBottom: space.xs }}>
            <PressableScale
              ref={deleteRef}
              testID={`audit-inspection-delete-${inspection.id}`}
              accessibilityRole="button"
              accessibilityLabel={`Delete ${title}`}
              onPress={() => onDelete(inspection, deleteRef)}
              style={{ minHeight: 44, paddingHorizontal: space.md, justifyContent: 'center' }}
            >
              <Text role="subhead" tone="danger">
                Delete
              </Text>
            </PressableScale>
          </View>
        ) : null}
      </View>
    </Card>
  );
});
