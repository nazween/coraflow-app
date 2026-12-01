import React, { memo } from 'react';
import { View } from 'react-native';

import { relativeTime } from '@/lib/format';
import { Card, Pill, Text, useTheme } from '@/ui';

import { ratingText, sourceIcon, sourceLabel } from '../items';

import { ExpandableText } from './ExpandableText';
import { StarGlyph } from './Glyphs';
import { HeartButton } from './HeartButton';
import { MediaPager } from './MediaPager';
import type { CardCommon } from './types';

/**
 * A guest review (TripAdvisor, Google, Booking.com, Agoda, HolidayCheck, or a platform the server adds): the platform as a
 * pill with its icon and its name, the rating as a star and "5 of 5", the guest's words and who wrote them. The star is
 * not colour alone: the number is written out, and a screen reader hears "Rated 5 of 5".
 */
export const ReviewCard = memo(function ReviewCard({
  item,
  onToggleHeart,
  onShowReactors,
  renderBelowText,
  fullText = false,
  testID,
}: CardCommon) {
  const { color, space } = useTheme();
  const id = testID ?? `feed-card-${item.key}`;
  const rating = ratingText(item.rating);
  const time = relativeTime(item.published_at);
  const reviewer = item.author.name.trim();

  return (
    <Card padded testID={id}>
      <View style={{ gap: space.md }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm }}>
          <Pill label={sourceLabel(item.source)} icon={sourceIcon(item.source)} tone="grey" testID={`${id}-source`} />
          {time !== '' ? (
            <Text role="caption" tone="muted" testID={`${id}-time`}>
              {time}
            </Text>
          ) : null}
        </View>
        {rating !== null ? (
          <View
            testID={`${id}-rating`}
            accessible
            accessibilityLabel={`Rated ${rating}`}
            style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}
          >
            <StarGlyph size={20} color={color.coralInk} />
            <Text role="subhead" tone="lagoon" tabular>
              {rating}
            </Text>
          </View>
        ) : null}
        {item.title !== null ? (
          <Text role="subhead" testID={`${id}-title`}>
            {item.title}
          </Text>
        ) : null}
        {item.text !== null ? <ExpandableText text={item.text} itemKey={item.key} full={fullText} testID={`${id}-text`} /> : null}
        {renderBelowText ? renderBelowText(item) : null}
        <MediaPager media={item.media} itemKey={item.key} testID={`${id}-media`} />
        <Text role="caption" tone="muted" testID={`${id}-author`}>
          {reviewer === '' ? 'A guest' : `By ${reviewer}`}
        </Text>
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
    </Card>
  );
});
