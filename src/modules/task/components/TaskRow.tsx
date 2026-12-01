import React from 'react';
import { View } from 'react-native';

import { Card, Icon, IconCircle, PressableScale, Text, useTheme } from '@/ui';

import { dueText, otherPersonText, taskSummary } from '../format';
import { isClosed } from '../status';
import type { Task, TaskScope } from '../types';
import { OverduePill, PriorityPill, TaskStatusPill } from './PriorityPill';

export interface TaskRowProps {
  task: Task;
  /** Which list the row is in: it decides whether the other person is who gave the task or who got it. */
  scope: TaskScope;
  /** The signed-in person's staff ID, for a task given to oneself and for the History tab. */
  meStaffId: string | null | undefined;
  /** Drawn without its own card, for the Inbox section, which puts several rows in one card. */
  bare?: boolean;
  onPress: (task: Task) => void;
}

/**
 * One task in a list: the title, the other person, the priority as a pill with an icon and a word, the due day, an "Overdue" mark
 * when it is open and late, and the status when it is not the plain "Pending" (and always in History). The whole card is the button,
 * at least 84 pt high (the mockup's ".ap-row"), and grows with the text.
 */
export const TaskRow = React.memo(function TaskRow({ task, scope, meStaffId, bare = false, onPress }: TaskRowProps) {
  const { color, space } = useTheme();
  const other = otherPersonText(task, scope, meStaffId);
  const closed = isClosed(task.status);
  const showStatus = scope === 'history' || task.status !== 'Pending';

  const body = (
    <PressableScale
      testID={`task-row-${task.id}`}
      scaleTo={1}
      pressedOpacity={1}
      accessibilityRole="button"
      accessibilityLabel={taskSummary(task, scope, meStaffId)}
      accessibilityHint="Opens the task"
      onPress={() => onPress(task)}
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
      <IconCircle icon={closed ? 'check-circle' : 'tasks'} tone={closed ? 'teal' : 'sky'} />
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text role="callout">{task.title}</Text>
        {other !== '' ? (
          <Text role="caption" tone="muted">
            {other}
          </Text>
        ) : null}
        <Text role="caption" tone={task.overdue ? 'danger' : 'muted'}>
          {dueText(task)}
        </Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs, marginTop: 6 }}>
          <PriorityPill priority={task.priority} testID={`task-priority-${task.id}`} />
          {showStatus ? <TaskStatusPill status={task.status} testID={`task-status-${task.id}`} /> : null}
          {task.overdue ? <OverduePill testID={`task-overdue-${task.id}`} /> : null}
        </View>
      </View>
      <Icon name="chev-r" size={18} color={color.chevron} strokeWidth="strong" />
    </PressableScale>
  );

  return bare ? body : <Card style={{ marginBottom: space.md }}>{body}</Card>;
});
