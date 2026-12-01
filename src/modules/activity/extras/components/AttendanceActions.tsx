import React from 'react';

import { useCan } from '@/lib/modules';
import { Card, Row, useTheme } from '@/ui';

import { useGo } from '../../hooks';
import type { DetailActionsProps } from '../../slots';
import { attendanceRoute } from '../routes';

/** The line under "Attendance": how many people were marked, when the detail knows, else what the screen is for. */
export function attendanceSubtitle(count: number | undefined): string {
  if (count === undefined) return 'See who was there';
  return count === 1 ? '1 person marked present' : `${count} people marked present`;
}

/**
 * The block part 2 draws on an activity's detail (the slot of part 1, `setDetailActions`): one row, "Attendance", that opens the
 * attendance screen. It is there only when the activity tracks attendance, and not for an activity that is still waiting to be
 * sent (it has no number on the server yet). Everybody who can open the activity can read who was there; marking and removing are
 * on the screen itself, behind `activity.manage`.
 */
export function AttendanceActions({ activity }: DetailActionsProps) {
  const { space } = useTheme();
  const canRead = useCan('activity.access');
  const go = useGo();
  if (!canRead || !activity.track_attendance || activity.id <= 0) return null;
  const subtitle = attendanceSubtitle(activity.participants_count);
  return (
    <Card testID="activity-attendance-card" style={{ marginHorizontal: space.gutter, marginBottom: space.xl }}>
      <Row
        testID="activity-attendance-open"
        icon="calcheck"
        iconTone="teal"
        title="Attendance"
        subtitle={subtitle}
        accessibilityLabel={`Attendance, ${subtitle}`}
        onPress={() => go(attendanceRoute(activity.id))}
      />
    </Card>
  );
}
