import React from 'react';
import { View } from 'react-native';

import { Card, Icon, IconCircle, LinkButton, Pill, PressableScale, Spinner, Text, useTheme } from '@/ui';

import { rangeText } from '../format';
import type { PendingItem } from '../hooks';
import { rejectionOf } from '../rejections';
import type { OnBehalfBody, PassFields } from '../types';

export interface PendingRowProps {
  item: PendingItem;
  /** False while the phone has no connection: the row then says it will go by itself. */
  online: boolean;
  /** The error row was pressed: reopen the form with the values. */
  onReopen: (item: PendingItem) => void;
  /** The error row's "Dismiss": forget the pass that was never sent. */
  onDismiss: (item: PendingItem) => void;
}

function bodyOf(item: PendingItem): Partial<PassFields> & Partial<Pick<OnBehalfBody, 'staff_ids'>> {
  const body = item.entry.body;
  return typeof body === 'object' && body !== null ? (body as Partial<PassFields> & Partial<Pick<OnBehalfBody, 'staff_ids'>>) : {};
}

/** The headline of a row that is on its way: the destination, or how many people the request is for. */
export function pendingTitle(item: PendingItem): string {
  const body = bodyOf(item);
  if (item.kind === 'on_behalf') {
    const count = Array.isArray(body.staff_ids) ? body.staff_ids.length : 0;
    return count === 1 ? 'Request for 1 person' : `Request for ${count} people`;
  }
  return body.destination?.trim() ? body.destination : 'Exit pass';
}

/**
 * A pass that has not reached the server yet. While it waits or is on its way it is a "Sending" row (the whole point is that it
 * shows at once, before the list has the pass). When the server refuses it, the row is an error row: it says the server's
 * sentence, pressing it reopens the form with the values, and "Dismiss" forgets it.
 */
export function PendingRow({ item, online, onReopen, onDismiss }: PendingRowProps) {
  const { color, space } = useTheme();
  const body = bodyOf(item);
  const when = body.departure_date && body.return_date ? rangeText({ departure_date: body.departure_date, return_date: body.return_date }) : '';
  const title = pendingTitle(item);
  const testID = `exit-pass-pending-${item.entry.id}`;

  if (!item.failed) {
    const note = online ? null : 'Waiting for a connection. It will go by itself.';
    return (
      <Card style={{ marginBottom: space.md }}>
        <View
          testID={testID}
          accessible
          accessibilityRole="text"
          accessibilityLabel={`${title}${when ? `, ${when}` : ''}, sending${note ? `. ${note}` : ''}`}
          style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 84, paddingVertical: 13, paddingStart: space.lg, paddingEnd: 14 }}
        >
          <IconCircle icon="exit" tone="fill" />
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <Text role="callout">{title}</Text>
            {when ? (
              <Text role="caption" tone="muted">
                {when}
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
        accessibilityLabel={`${title}${when ? `, ${when}` : ''}, not sent. ${message}`}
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
          {when ? (
            <Text role="caption" tone="muted">
              {when}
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
        <LinkButton testID={`${testID}-dismiss`} label="Dismiss" size="sm" accessibilityHint="Forgets this request" onPress={() => onDismiss(item)} />
      </View>
    </Card>
  );
}
