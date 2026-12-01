import React, { memo } from 'react';
import { View } from 'react-native';

import { relativeTime } from '@/lib/format';
import { getRegistry } from '@/lib/modules/installed';
import { Card, IconCircle, Pill, Row, Text, useTheme, type IconName } from '@/ui';

import { linkRouteOf, openFeedRoute } from '../navigation';
import type { FeedItem } from '../types';

import { CardHeader } from './CardHeader';
import { ExpandableText } from './ExpandableText';
import { HeartButton } from './HeartButton';
import type { CardCommon } from './types';

interface KindLook {
  /** The small label above the title and the words of the link row. */
  label: string;
  noun: string;
  icon: IconName;
}

const KINDS: Record<string, KindLook> = {
  trip: { label: 'Trip', noun: 'trip', icon: 'boat' },
  event: { label: 'Event', noun: 'event', icon: 'ticket' },
  activity: { label: "Today's activity", noun: 'activity', icon: 'sparkle' },
};

/** "4 of 10 going", "3 going" (no limit), or null for nothing to say. */
export function joinSummary(join: FeedItem['join']): string | null {
  if (join === null) return null;
  if (join.max > 0) return `${join.current} of ${join.max} going`;
  return join.current > 0 ? `${join.current} going` : null;
}

/**
 * A trip, an event or an activity of the day: what it is, its title and words, how many are going, and a link row that opens
 * it in its own module. Joining is the module's job (Wave B); this card only points to it. The link row is hidden when the
 * module is not installed in this build.
 */
export const LinkCard = memo(function LinkCard({ item, onToggleHeart, onShowReactors, renderBelowText, fullText = false, testID }: CardCommon) {
  const { space } = useTheme();
  const id = testID ?? `feed-card-${item.key}`;
  const look = KINDS[item.type] ?? KINDS.activity;
  const registry = getRegistry();
  const route = linkRouteOf(item.link, (module) => registry.has(module));
  const time = relativeTime(item.published_at);
  const going = joinSummary(item.join);

  const meta = (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }}>
      <Text role="caption" tone="muted">
        {look.label}
      </Text>
      {time !== '' ? (
        <Text role="caption" tone="muted" testID={`${id}-time`}>
          {time}
        </Text>
      ) : null}
    </View>
  );

  return (
    <Card separatorInset={0} testID={id}>
      <View style={{ padding: space.lg, gap: space.md }}>
        <CardHeader
          testID={`${id}-header`}
          leading={<IconCircle icon={look.icon} tone="sky" />}
          title={item.title ?? look.label}
          meta={meta}
        />
        {item.text !== null ? <ExpandableText text={item.text} itemKey={item.key} full={fullText} testID={`${id}-text`} /> : null}
        {renderBelowText ? renderBelowText(item) : null}
        {going !== null || item.join?.joined || item.join?.full ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }}>
            {going !== null ? (
              <Text role="subhead" tone="lagoon" testID={`${id}-going`}>
                {going}
              </Text>
            ) : null}
            {item.join?.joined ? <Pill label="You're going" icon="check" tone="teal" testID={`${id}-joined`} /> : null}
            {item.join?.full && !item.join.joined ? <Pill label="Full" icon="people" tone="grey" testID={`${id}-full`} /> : null}
          </View>
        ) : null}
        {item.reactions.enabled ? (
          <View style={{ marginTop: -space.sm, marginBottom: -space.sm }}>
            <HeartButton
              testID={`${id}-heart`}
              count={item.reactions.count}
              reacted={item.reactions.reacted}
              onToggle={() => onToggleHeart(item)}
              onShowReactors={onShowReactors ? () => onShowReactors(item) : undefined}
            />
          </View>
        ) : null}
      </View>
      {route !== null ? (
        <Row
          testID={`${id}-link`}
          title={`See the ${look.noun}`}
          chevron
          separatorInset={0}
          accessibilityRole="link"
          accessibilityHint={`Opens the ${look.noun}`}
          onPress={() => openFeedRoute(route)}
        />
      ) : null}
    </Card>
  );
});
