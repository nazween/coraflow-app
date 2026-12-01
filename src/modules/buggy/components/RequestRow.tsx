import React from 'react';
import { View } from 'react-native';

import { StatusPill } from '@/features/workflow';
import { relativeTime } from '@/lib/format';
import { Card, Icon, IconCircle, PressableScale, Text, useTheme } from '@/ui';

import { priorityLook, requestSummary, statusLook } from '../format';
import type { BuggyRequest } from '../types';

export interface RequestRowProps {
  request: BuggyRequest;
  /** Who asked is part of the row (a manager sees every department's requests). For the person's own requests it is left out. */
  showRequester?: boolean;
  /** No card of its own: the row sits in a card the caller draws (the Inbox section). */
  bare?: boolean;
  onPress: (request: BuggyRequest) => void;
}

/**
 * One request in a list: the reason (two lines), where, the priority and the status as pills with an icon and a word, who asked
 * (managers) and how long ago. The whole row is the button. It is at least 84 pt high (the mockup's ".ap-row") and grows with
 * the text.
 */
export const RequestRow = React.memo(function RequestRow({ request, showRequester = false, bare = false, onPress }: RequestRowProps) {
  const { color, space } = useTheme();
  const status = statusLook(request);
  const priority = priorityLook(request);
  const age = relativeTime(request.created_at);
  const location = request.location?.trim();
  const who = showRequester ? request.requester.name : '';
  const meta = [who, age].filter((part) => part !== '').join(' · ');

  const body = (
    <PressableScale
      testID={`buggy-row-${request.id}`}
      scaleTo={1}
      pressedOpacity={1}
      accessibilityRole="button"
      accessibilityLabel={requestSummary(request, age, showRequester)}
      accessibilityHint="Opens the request"
      onPress={() => onPress(request)}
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
      <IconCircle icon="buggy" tone="sky" />
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text role="callout" numberOfLines={2}>
          {request.reason.trim()}
        </Text>
        {location ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
            <Icon name="pin" size={14} color={color.muted} />
            <Text role="caption" tone="muted" numberOfLines={1} style={{ flexShrink: 1 }}>
              {location}
            </Text>
          </View>
        ) : null}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginTop: 6 }}>
          <StatusPill {...priority} testID={`buggy-priority-${request.id}`} />
          <StatusPill {...status} testID={`buggy-status-${request.id}`} />
        </View>
        {meta ? (
          <Text role="caption" tone="muted" style={{ marginTop: space.xs }} testID={`buggy-meta-${request.id}`}>
            {meta}
          </Text>
        ) : null}
      </View>
      <Icon name="chev-r" size={18} color={color.chevron} strokeWidth="strong" />
    </PressableScale>
  );

  return bare ? body : <Card style={{ marginBottom: space.md }}>{body}</Card>;
});
