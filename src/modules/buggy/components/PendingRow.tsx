import React from 'react';
import { View } from 'react-native';

import { Card, Icon, IconCircle, LinkButton, Pill, PressableScale, Spinner, Text, useTheme } from '@/ui';

import type { PendingItem } from '../hooks';
import { valuesOfBody } from '../schemas';

export interface PendingRowProps {
  item: PendingItem;
  /** False while the phone has no connection: the row then says it will go by itself. */
  online: boolean;
  /** The error row was pressed: reopen the form with the values. */
  onReopen: (item: PendingItem) => void;
  /** The error row's "Dismiss": forget the request that was never sent. */
  onDismiss: (item: PendingItem) => void;
}

/**
 * A new request that has not reached the server yet. While it waits or is on its way it is a "Sending" row (the whole point is
 * that it shows at once, before the list has the request). A request that waits on the hourly limit says so, and goes by itself
 * when the server allows it. When the server refuses it, the row is an error row: it says the sentence, pressing it reopens the
 * form with the values, and "Dismiss" forgets it.
 */
export function PendingRow({ item, online, onReopen, onDismiss }: PendingRowProps) {
  const { color, space } = useTheme();
  const values = valuesOfBody(item.entry.body);
  const title = values.reason.trim() || 'Maintenance request';
  const location = values.location.trim();
  const testID = `buggy-pending-${item.entry.id}`;

  if (!item.failed) {
    const note = item.sentence ? 'It will go again by itself.' : online ? null : 'Waiting for a connection. It will go by itself.';
    return (
      <Card style={{ marginBottom: space.md }}>
        <View
          testID={testID}
          accessible
          accessibilityRole="text"
          accessibilityLabel={`${title}${location ? `, ${location}` : ''}, sending${item.sentence ? `. ${item.sentence}` : ''}${note ? ` ${note}` : ''}`}
          style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 84, paddingVertical: 13, paddingStart: space.lg, paddingEnd: 14 }}
        >
          <IconCircle icon="buggy" tone="fill" />
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <Text role="callout" numberOfLines={2}>
              {title}
            </Text>
            {location ? (
              <Text role="caption" tone="muted" numberOfLines={1}>
                {location}
              </Text>
            ) : null}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, marginTop: 6 }}>
              <Pill tone="sky" icon="clock" label="Sending" testID={`${testID}-status`} />
              {online && !item.sentence ? <Spinner size={16} color={color.muted} /> : null}
            </View>
            {item.sentence ? (
              <Text role="caption" tone="muted" style={{ marginTop: space.xs }} testID={`${testID}-message`}>
                {item.sentence}
              </Text>
            ) : null}
            {note ? (
              <Text role="caption" tone="muted" style={{ marginTop: item.sentence ? 0 : space.xs }}>
                {note}
              </Text>
            ) : null}
          </View>
        </View>
      </Card>
    );
  }

  const message = item.sentence ?? "That didn't go through. Try again.";
  return (
    <Card style={{ marginBottom: space.md }}>
      <PressableScale
        testID={testID}
        scaleTo={1}
        pressedOpacity={1}
        accessibilityRole="button"
        accessibilityLabel={`${title}${location ? `, ${location}` : ''}, not sent. ${message}`}
        accessibilityHint="Opens the form with your details so you can send it again"
        onPress={() => onReopen(item)}
        style={({ pressed }) => [
          { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 84, paddingVertical: 13, paddingStart: space.lg, paddingEnd: 14 },
          pressed ? { backgroundColor: color.pressed } : null,
        ]}
      >
        <IconCircle icon="alert" tone="sand" />
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text role="callout" numberOfLines={2}>
            {title}
          </Text>
          {location ? (
            <Text role="caption" tone="muted" numberOfLines={1}>
              {location}
            </Text>
          ) : null}
          <Pill tone="danger" icon="alert" label="Not sent" style={{ alignSelf: 'flex-start', marginTop: 6 }} testID={`${testID}-status`} />
          <Text role="caption" tone="danger" style={{ marginTop: space.xs }} testID={`${testID}-message`}>
            {message}
          </Text>
          <Text role="caption" tone="muted">
            Tap to open it again.
          </Text>
        </View>
        <Icon name="chev-r" size={18} color={color.chevron} strokeWidth="strong" />
      </PressableScale>
      <View style={{ paddingHorizontal: space.lg, paddingBottom: space.sm, alignItems: 'flex-start' }}>
        <LinkButton testID={`${testID}-dismiss`} label="Dismiss" size="sm" accessibilityHint="Forgets this request" onPress={() => onDismiss(item)} />
      </View>
    </Card>
  );
}
