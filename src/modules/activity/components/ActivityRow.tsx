import React, { useRef } from 'react';
import { View, type AccessibilityActionEvent } from 'react-native';

import { Icon, IconCircle, PressableScale, Pill, Text, useTheme } from '@/ui';

import { dayText, rowTime, spokenRow } from '../format';
import { isWaiting, type Activity } from '../types';

/** The name of the accessibility action that moves an activity: VoiceOver and TalkBack list it in the actions menu. */
export const MOVE_ACTION = 'move';
export const MOVE_LABEL = 'Move to...';

export interface ActivityRowProps {
  activity: Activity;
  /** Names the day in the subtitle (the List tab, which has no day header). */
  showDay?: boolean;
  /** The row was pressed: open the activity. Without it (and for an activity that is still waiting to be sent) the row is plain content. */
  onPress?: () => void;
  /**
   * Gives the row the accessibility action "Move to..." (a manager may move it). It gets the row's own view, so the sheet it
   * opens can give a screen reader's focus back to this row when it closes.
   */
  onMove?: (row: View | null) => void;
  /** A long press moves too: the row cannot be dragged (Reduce Motion), so the long press opens "Move to...". */
  longPressMoves?: boolean;
  testID?: string;
}

/**
 * One activity as a row: an icon, the title, the time (and the place) under it, and a mark when attendance is tracked or the
 * activity is still waiting to be sent. At least 58 pt high and taller as the text grows. It is a button that opens the
 * activity; a manager also gets the "Move to..." action for a screen reader, and (when the row cannot be dragged) on a long
 * press. An activity that has not reached the server yet (a negative id) cannot be opened or moved: it says "Waiting to send".
 */
export function ActivityRow({ activity, showDay = false, onPress, onMove, longPressMoves = false, testID }: ActivityRowProps) {
  const { color, space } = useTheme();
  const waiting = isWaiting(activity);
  const time = rowTime(activity);
  const subtitle = [showDay ? dayText(activity) : '', time, activity.location ?? ''].filter((part) => part !== '').join(' · ');
  const movable = onMove !== undefined && !waiting;
  const label = `${spokenRow(activity, showDay)}${waiting ? ', waiting to send' : ''}`;
  const self = useRef<View>(null);
  const move = onMove ? () => onMove(self.current) : undefined;

  const content = (
    <>
      <IconCircle icon={activity.is_all_day ? 'cal' : 'clock'} tone="sky" />
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text role="callout">{activity.title}</Text>
        {subtitle !== '' ? (
          <Text role="caption" tone="muted">
            {subtitle}
          </Text>
        ) : null}
      </View>
      {waiting ? (
        <Pill icon="clock" tone="grey" label="Waiting to send" testID={`${testID ?? 'activity-row'}-waiting`} />
      ) : activity.track_attendance ? (
        <Pill icon="calcheck" tone="teal" label="Attendance" testID={`${testID ?? 'activity-row'}-attendance`} />
      ) : null}
    </>
  );

  const layout = {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 12,
    minHeight: space.rowMinHeight,
    paddingVertical: 10,
    paddingStart: 16,
    paddingEnd: 14,
  };

  if (waiting || !onPress) {
    return (
      <View testID={testID ?? 'activity-row'} accessible accessibilityLabel={label} style={layout}>
        {content}
      </View>
    );
  }

  return (
    <PressableScale
      ref={self}
      testID={testID ?? 'activity-row'}
      scaleTo={1}
      pressedOpacity={1}
      onPress={onPress}
      onLongPress={movable && longPressMoves ? move : undefined}
      delayLongPress={380}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint="Opens the activity"
      accessibilityActions={movable ? [{ name: MOVE_ACTION, label: MOVE_LABEL }] : undefined}
      onAccessibilityAction={
        movable
          ? (event: AccessibilityActionEvent) => {
              if (event.nativeEvent.actionName === MOVE_ACTION) move?.();
            }
          : undefined
      }
      style={({ pressed }) => [layout, pressed ? { backgroundColor: color.pressed } : null]}
    >
      {content}
      <Icon name="chev-r" size={18} color={color.chevron} strokeWidth="strong" />
    </PressableScale>
  );
}
