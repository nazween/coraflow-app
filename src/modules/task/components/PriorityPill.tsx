import React from 'react';
import type { StyleProp, ViewStyle } from 'react-native';

import { Pill } from '@/ui';

import { priorityInfo, statusInfo } from '../status';
import type { Priority, TaskStatus } from '../types';

export interface PriorityPillProps {
  priority: Priority;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/** The priority as a pill: always an icon and a word (Low, Normal, High, Urgent), never colour alone. */
export function PriorityPill({ priority, style, testID = 'task-priority' }: PriorityPillProps) {
  const info = priorityInfo(priority);
  return <Pill tone={info.tone} icon={info.icon} label={info.label} accessibilityLabel={`${info.label} priority`} style={style} testID={testID} />;
}

export interface TaskStatusPillProps {
  status: TaskStatus;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/** The status as a pill: an icon and a word. */
export function TaskStatusPill({ status, style, testID = 'task-status' }: TaskStatusPillProps) {
  const info = statusInfo(status);
  return <Pill tone={info.tone} icon={info.icon} label={info.label} style={style} testID={testID} />;
}

export interface OverduePillProps {
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/** The "Overdue" mark of a task that is open and past its due day. */
export function OverduePill({ style, testID = 'task-overdue' }: OverduePillProps) {
  return <Pill tone="danger" icon="clock" label="Overdue" style={style} testID={testID} />;
}
