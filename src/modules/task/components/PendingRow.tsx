import React from 'react';
import { View } from 'react-native';

import { formatDay } from '@/features/datetime';
import { Card, Icon, IconCircle, LinkButton, Pill, PressableScale, Spinner, Text, useTheme } from '@/ui';

import type { PendingItem } from '../hooks';
import { rejectionOf } from '../rejections';
import type { CreateBody } from '../types';

export interface PendingRowProps {
  item: PendingItem;
  /** False while the phone has no connection: the row then says it will go by itself. */
  online: boolean;
  /** The error row was pressed: reopen the form with the values. */
  onReopen: (item: PendingItem) => void;
  /** The error row's "Dismiss": forget the task that was never sent. */
  onDismiss: (item: PendingItem) => void;
}

function bodyOf(item: PendingItem): Partial<CreateBody> {
  const body = item.entry.body;
  return typeof body === 'object' && body !== null ? (body as Partial<CreateBody>) : {};
}

/** The headline of a task that is on its way: its title. */
export function pendingTitle(item: PendingItem): string {
  const title = bodyOf(item).title?.trim();
  return title ? title : 'New task';
}

/**
 * A task that has not reached the server yet. While it waits or is on its way it is a "Sending" row (the whole point is that it
 * shows at once, before the list has the task). When the server refuses it, the row is an error row: it says the server's
 * sentence, pressing it reopens the form with the values, and "Dismiss" forgets it.
 */
export function PendingRow({ item, online, onReopen, onDismiss }: PendingRowProps) {
  const { color, space } = useTheme();
  const body = bodyOf(item);
  const due = body.due_date ? `Due ${formatDay(body.due_date)}` : '';
  const title = pendingTitle(item);
  const testID = `task-pending-${item.entry.id}`;

  if (!item.failed) {
    const note = online ? null : 'Waiting for a connection. It will go by itself.';
    return (
      <Card style={{ marginBottom: space.md }}>
        <View
          testID={testID}
          accessible
          accessibilityRole="text"
          accessibilityLabel={`${title}${due ? `, ${due}` : ''}, sending${note ? `. ${note}` : ''}`}
          style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 84, paddingVertical: 13, paddingStart: space.lg, paddingEnd: 14 }}
        >
          <IconCircle icon="tasks" tone="fill" />
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <Text role="callout">{title}</Text>
            {due ? (
              <Text role="caption" tone="muted">
                {due}
              </Text>
            ) : null}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, marginTop: 6 }}>
              <Pill tone="sky" icon="clock" label="Sending" testID={`${testID}-status`} />
              {online ? <Spinner size={16} color={color.muted} /> : null}
            </View>
            {note ? (
              <Text role="caption" tone="muted" style={{ marginTop: space.xs }}>
                {note}
              </Text>
            ) : null}
          </View>
        </View>
      </Card>
    );
  }

  const message = rejectionOf(item.entry).message;
  return (
    <Card style={{ marginBottom: space.md }}>
      <PressableScale
        testID={testID}
        scaleTo={1}
        pressedOpacity={1}
        accessibilityRole="button"
        accessibilityLabel={`${title}${due ? `, ${due}` : ''}, not sent. ${message}`}
        accessibilityHint="Opens the form with your details so you can send it again"
        onPress={() => onReopen(item)}
        style={({ pressed }) => [
          { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 84, paddingVertical: 13, paddingStart: space.lg, paddingEnd: 14 },
          pressed ? { backgroundColor: color.pressed } : null,
        ]}
      >
        <IconCircle icon="alert" tone="sand" />
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text role="callout">{title}</Text>
          {due ? (
            <Text role="caption" tone="muted">
              {due}
            </Text>
          ) : null}
          <Pill tone="danger" icon="alert" label="Not sent" style={{ alignSelf: 'flex-start', marginTop: 6 }} testID={`${testID}-status`} />
          <Text role="caption" tone="danger" style={{ marginTop: space.xs }} testID={`${testID}-message`}>
            {message}
          </Text>
          <Text role="caption" tone="muted">
            Tap to fix it and send it again.
          </Text>
        </View>
        <Icon name="chev-r" size={18} color={color.chevron} strokeWidth="strong" />
      </PressableScale>
      <View style={{ paddingHorizontal: space.lg, paddingBottom: space.sm, alignItems: 'flex-start' }}>
        <LinkButton testID={`${testID}-dismiss`} label="Dismiss" size="sm" accessibilityHint="Forgets this task" onPress={() => onDismiss(item)} />
      </View>
    </Card>
  );
}
