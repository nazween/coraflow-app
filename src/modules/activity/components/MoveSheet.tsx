import React, { useState } from 'react';
import { View } from 'react-native';

import { DateField, DateTimeField, durationLabel, formatDate, ymd } from '@/features/datetime';
import { Button, Sheet, Text, useTheme } from '@/ui';

import { firstDayOf } from '../month';
import { isSameSpot, moveToDay, moveToMoment } from '../move';
import type { Activity, MoveBody } from '../types';

export interface MoveSheetProps {
  /** The activity to move. The sheet is open while this is set. */
  activity: Activity | null;
  onClose: () => void;
  /** The person chose a new start and pressed "Move". The sheet closes itself afterwards. */
  onMove: (activity: Activity, body: MoveBody) => void;
  /** The control that opened the sheet, so a screen reader's focus goes back to it. */
  opener?: React.RefObject<View | null>;
}

/**
 * "Move to...": the same action as dragging a row onto a day, for VoiceOver, Switch Control, Reduce Motion and anyone who
 * would rather choose than drag (ACT-07). A timed activity gets a date and time field ("New start"); an all-day one only has a
 * day, so it gets a date field ("New first day"). Either way the activity keeps its length. "Move" stays off until the new
 * place is not the one it already has.
 */
export function MoveSheet({ activity, onClose, onMove, opener }: MoveSheetProps) {
  return (
    <Sheet
      visible={activity !== null}
      onClose={onClose}
      title="Move activity"
      subtitle={activity?.title}
      opener={opener}
      detents={['fit', 'large']}
    >
      {activity ? <MoveForm key={activity.id} activity={activity} onClose={onClose} onMove={onMove} /> : null}
    </Sheet>
  );
}

interface MoveFormProps {
  activity: Activity;
  onClose: () => void;
  onMove: (activity: Activity, body: MoveBody) => void;
}

function MoveForm({ activity, onClose, onMove }: MoveFormProps) {
  const { space } = useTheme();
  const allDay = activity.is_all_day;
  const [value, setValue] = useState(allDay ? firstDayOf(activity) : activity.start_at);

  const body = allDay ? moveToDay(activity, value) : moveToMoment(activity, value);
  const unchanged = value === '' || isSameSpot(activity, value);
  const ready = body !== null && !unchanged;
  const kept = !allDay && activity.end_at ? durationLabel(activity.start_at, activity.end_at) : '';

  const submit = () => {
    if (!ready || body === null) return;
    onMove(activity, body);
    onClose();
  };

  return (
    <View testID="activity-move-form" style={{ gap: space.md, paddingBottom: space.md }}>
      {allDay ? (
        <DateField testID="activity-move-day" label="New first day" value={value} onChange={setValue} />
      ) : (
        <DateTimeField testID="activity-move-start" label="New start" value={value} onChange={setValue} />
      )}
      <Text role="caption" tone="muted">
        {allDay
          ? `Now ${formatDate(firstDayOf(activity))}. The activity keeps its number of days.`
          : `Now ${formatDate(ymd(activity.start_at))}.${kept !== '' ? ` The activity keeps its length, ${kept}.` : ''}`}
      </Text>
      <Button testID="activity-move-submit" label="Move" disabled={!ready} onPress={submit} block />
    </View>
  );
}
