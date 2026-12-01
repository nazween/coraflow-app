import React, { forwardRef, memo, useMemo } from 'react';
import { View } from 'react-native';

import { relativeTime } from '@/lib/format';
import { IconCircle, Text, useTheme } from '@/ui';

import type { NotificationItem } from '../schemas';
import { SwipeRow, type SwipeAction } from './SwipeRow';
import { typeIcon } from './typeIcon';

/** The size of the unread dot (the mockup's ".n-dot"). */
const DOT = 10;

export interface NotificationRowProps {
  item: NotificationItem;
  /** The time "now" is worked out against, so every row of a list agrees and a test can fix it. */
  now: number;
  /** A push pointed at this row: it is drawn highlighted. */
  highlighted?: boolean;
  /** A tap or a swipe right: mark it read, then go where it points. */
  onOpen: (item: NotificationItem) => void;
  /** A swipe left: mark it read. Only an unread row offers it. */
  onMarkRead: (item: NotificationItem) => void;
}

/**
 * What a screen reader says for the row: the title, the message, the time, and the word "Unread" at the end for a row that
 * has not been read (the dot is a picture; the status is also a word, never colour alone).
 */
export function notificationLabel(item: NotificationItem, now: number): string {
  const parts = [item.title, item.message, relativeTime(item.createdAt, now)].filter((part): part is string => Boolean(part));
  return `${parts.join(', ')}${item.readAt === null ? ', Unread' : ''}`;
}

/**
 * One notification: a type icon in an IconCircle, the title, the message (two lines at most), the time, and for an unread
 * row a dot. Swipe left marks it read, swipe right or a tap opens it; both are also actions for VoiceOver and TalkBack.
 * A row that is read offers only the open action.
 */
export const NotificationRow = memo(
  forwardRef<View, NotificationRowProps>(function NotificationRow({ item, now, highlighted = false, onOpen, onMarkRead }, ref) {
    const { color, space } = useTheme();
    const unread = item.readAt === null;

    const open = useMemo<SwipeAction>(
      () => ({ name: 'open', label: 'Open', accessibilityLabel: 'Open', icon: 'arrow-r', tone: 'teal', onCommit: () => onOpen(item) }),
      [item, onOpen],
    );
    const markRead = useMemo<SwipeAction | undefined>(
      () =>
        unread
          ? { name: 'markRead', label: 'Read', accessibilityLabel: 'Mark read', icon: 'envopen', tone: 'sky', onCommit: () => onMarkRead(item) }
          : undefined,
      [item, onMarkRead, unread],
    );

    const time = relativeTime(item.createdAt, now);

    return (
      <View ref={ref} testID={`notification-row-${item.id}`} collapsable={false}>
        <SwipeRow
          id={String(item.id)}
          testID={`notification-swipe-row-${item.id}`}
          onSwipeLeft={markRead}
          onSwipeRight={open}
          onPress={() => onOpen(item)}
          accessibilityLabel={notificationLabel(item, now)}
          highlighted={highlighted}
        >
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'flex-start',
              gap: space.md,
              minHeight: space.rowMinHeight,
              paddingVertical: 13,
              paddingStart: space.gutter,
              paddingEnd: 14,
            }}
          >
            <IconCircle icon={typeIcon(item.type)} tone={unread ? 'sky' : 'fill'} />
            <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
              <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: space.sm }}>
                <Text role="callout" tone={unread ? 'text' : 'lagoon'} style={{ flex: 1 }}>
                  {item.title}
                </Text>
                {time ? (
                  <Text role="caption" tone="muted" tabular style={{ flexShrink: 0 }}>
                    {time}
                  </Text>
                ) : null}
              </View>
              {item.message ? (
                <Text role="subhead" tone="muted" numberOfLines={2}>
                  {item.message}
                </Text>
              ) : null}
            </View>
            {unread ? (
              <View
                testID={`notification-dot-${item.id}`}
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
                style={{ width: DOT, height: DOT, borderRadius: DOT / 2, backgroundColor: color.skyInk, alignSelf: 'center', flexShrink: 0 }}
              />
            ) : null}
          </View>
        </SwipeRow>
      </View>
    );
  }),
);
