import React, { useCallback } from 'react';
import { View } from 'react-native';

import { AgendaList } from '@/features/datetime';
import type { MonthGridHandle } from '@/features/datetime';
import { Card, ErrorState, Skeleton, useTheme, type ErrorLike } from '@/ui';

import { isWaiting, type Activity } from '../types';
import { ActivityRow } from './ActivityRow';
import { DragToDay, type GhostController } from './DragToDay';

export interface DayAgendaProps {
  /** The chosen day, `YYYY-MM-DD`. */
  day: string;
  /** What covers that day, in the order to show it. */
  activities: readonly Activity[];
  /** The month has not been read yet and nothing is cached. */
  loading: boolean;
  /** The month could not be read and nothing is cached. */
  error: ErrorLike | null;
  onRetry: () => void;
  retrying: boolean;
  /** A manager may move an activity: its rows get the drag and the "Move to..." action. */
  canMove: boolean;
  /** The drag does not run (Reduce Motion): a long press on a row opens "Move to..." instead. */
  longPressMoves: boolean;
  grid: React.RefObject<MonthGridHandle | null>;
  ghost: GhostController;
  onHover: (day: string | null) => void;
  onDrop: (activity: Activity, day: string) => void;
  onOpen: (activity: Activity) => void;
  /** "Move to..." for an activity; `row` is the row's view, where a screen reader's focus goes back when the sheet closes. */
  onMove: (activity: Activity, row: View | null) => void;
}

/**
 * The activities of the chosen day under the month grid: an `AgendaList` with that one day's header ("Today, Sun 22 Nov") and
 * its rows, all-day ones first, each a card the manager can drag onto a day of the grid. A day with nothing says so. While the
 * month loads the rows are skeletons; when it fails and nothing is cached there is a "Try again".
 */
export function DayAgenda({
  day,
  activities,
  loading,
  error,
  onRetry,
  retrying,
  canMove,
  longPressMoves,
  grid,
  ghost,
  onHover,
  onDrop,
  onOpen,
  onMove,
}: DayAgendaProps) {
  const { space } = useTheme();

  const getDay = useCallback(() => day, [day]);
  const days = React.useMemo(() => [day], [day]);
  const keyOf = useCallback((activity: Activity) => String(activity.id), []);

  const renderItem = useCallback(
    (activity: Activity) => {
      const movable = canMove && !isWaiting(activity);
      return (
        <View style={{ paddingHorizontal: space.gutter, paddingBottom: space.sm }}>
          <Card>
            <DragToDay activity={activity} enabled={movable && !longPressMoves} grid={grid} ghost={ghost} onHover={onHover} onDrop={onDrop}>
              <ActivityRow
                testID={`activity-row-${activity.id}`}
                activity={activity}
                onPress={() => onOpen(activity)}
                onMove={movable ? (row) => onMove(activity, row) : undefined}
                longPressMoves={longPressMoves}
              />
            </DragToDay>
          </Card>
        </View>
      );
    },
    [space.gutter, space.sm, canMove, longPressMoves, grid, ghost, onHover, onDrop, onOpen, onMove],
  );

  if (loading) {
    return (
      <View testID="activity-day-loading" style={{ paddingHorizontal: space.gutter, gap: space.sm, paddingTop: space.md }}>
        <Skeleton width={140} height={20} />
        <Skeleton height={64} />
        <Skeleton height={64} />
      </View>
    );
  }
  if (error) {
    return (
      <View style={{ paddingHorizontal: space.gutter }}>
        <ErrorState testID="activity-day-error" title="Couldn't load this month" error={error} onRetry={onRetry} retrying={retrying} />
      </View>
    );
  }

  return (
    <View testID="activity-day-agenda">
      <AgendaList<Activity>
        testID="activity-agenda"
        items={activities}
        getDay={getDay}
        days={days}
        keyExtractor={keyOf}
        renderItem={renderItem}
        emptyMessage="Nothing is planned on this day."
        scrollEnabled={false}
      />
    </View>
  );
}
