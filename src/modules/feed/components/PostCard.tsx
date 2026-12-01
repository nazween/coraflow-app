import React, { memo } from 'react';
import { View } from 'react-native';

import { relativeTime } from '@/lib/format';
import { Avatar, Card, IconCircle, LinkButton, Pill, Text, useTheme, type IconName } from '@/ui';

import { authorName, cardKindOf, sourceLabel } from '../items';

import { CardHeader } from './CardHeader';
import { ExpandableText } from './ExpandableText';
import { HeartButton } from './HeartButton';
import { MediaPager, openExternal } from './MediaPager';
import type { CardCommon } from './types';

export interface PostCardProps extends CardCommon {
  /** The permalink of an Instagram card, found by the screen in the Instagram strip (the entry itself does not carry it). */
  instagramUrl?: string | null;
}

/** What each kind of staff entry is called, for the small pill beside the time. A plain post has none. */
const TYPE_PILLS: Record<string, { label: string; icon: IconName }> = {
  announcement: { label: 'Announcement', icon: 'board' },
  job: { label: 'Job opening', icon: 'briefcase' },
  ta_mentions: { label: 'Guest mention', icon: 'starbubble' },
};

type Emphasis = 'pinned' | 'announcement';

/** The width of the accent edge of a pinned post and an announcement. */
const ACCENT_EDGE = 4;

/** The edge and the header tint of each emphasis, as theme tokens: coral for a pinned post, sky for an announcement. */
const EMPHASIS: Record<Emphasis, { edge: 'coral' | 'skyInk'; tint: 'coralTint' | 'skyTint' }> = {
  pinned: { edge: 'coral', tint: 'coralTint' },
  announcement: { edge: 'skyInk', tint: 'skyTint' },
};

/**
 * The card of a staff post, an announcement, a job, a TripAdvisor mention, an Instagram post, or an entry of a type the app
 * does not know (that one is plain text: its words, its heart, nothing else). From the post card of the mockup's Home
 * ("From the feed"): a white card with the author's avatar, name and time, the text, the pictures and the heart.
 *
 * A pinned post and an announcement have a look of their own (X-APP-06): a 4 pt accent edge down the card (coral for a pinned
 * post, sky for an announcement) and a tinted header band, with the Pinned and Announcement pills on white capsules. The words
 * of the pills carry the meaning; the edge and the tint are decoration, so a screen reader skips them.
 *
 * The three optional props are for the tasks that follow: `onMenu` adds a "more" button, `onShowReactors` makes the heart
 * count a button, and `renderBelowText` draws under the text. The card works without them.
 */
export const PostCard = memo(function PostCard({
  item,
  onToggleHeart,
  onMenu,
  onShowReactors,
  renderBelowText,
  fullText = false,
  instagramUrl = null,
  testID,
}: PostCardProps) {
  const { color, space } = useTheme();
  const kind = cardKindOf(item);
  const id = testID ?? `feed-card-${item.key}`;
  const hasAuthor = item.author.name.trim() !== '';
  const time = relativeTime(item.published_at);

  // The first line: the author, the platform for Instagram, or for a plain entry with nobody behind it, its own title.
  const heading =
    kind === 'instagram'
      ? sourceLabel('instagram')
      : kind === 'plain' && !hasAuthor
        ? (item.title ?? 'Update')
        : authorName(item);
  const showTitle = kind === 'plain' && hasAuthor && item.title !== null;
  const typePill = TYPE_PILLS[item.type];
  // A pinned post wins over an announcement: it is the stronger "look at this first".
  const emphasis: Emphasis | null = item.is_pinned ? 'pinned' : item.type === 'announcement' ? 'announcement' : null;
  const pillStyle = emphasis !== null ? { backgroundColor: color.card } : undefined;

  const leading =
    kind === 'instagram' ? (
      <IconCircle icon="camera" tone="sky" />
    ) : kind === 'plain' && !hasAuthor ? (
      <IconCircle icon="feed" tone="fill" />
    ) : (
      <Avatar name={heading} uri={item.author.avatar_url} size={44} />
    );

  const meta = (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }}>
      {time !== '' ? (
        <Text role="caption" tone="muted" testID={`${id}-time`}>
          {time}
        </Text>
      ) : null}
      {item.is_pinned ? <Pill label="Pinned" icon="pin" tone="coral" style={pillStyle} testID={`${id}-pinned`} /> : null}
      {typePill ? <Pill label={typePill.label} icon={typePill.icon} tone="sky" style={pillStyle} testID={`${id}-type`} /> : null}
    </View>
  );

  const header = (
    <CardHeader
      testID={`${id}-header`}
      leading={leading}
      title={heading}
      meta={meta}
      onMenu={onMenu ? () => onMenu(item) : undefined}
    />
  );

  const body = (
    <>
      {showTitle ? (
        <Text role="subhead" testID={`${id}-title`}>
          {item.title}
        </Text>
      ) : null}
      {item.text !== null ? <ExpandableText text={item.text} itemKey={item.key} full={fullText} testID={`${id}-text`} /> : null}
      {renderBelowText ? renderBelowText(item) : null}
      <MediaPager media={item.media} itemKey={item.key} fallback={kind === 'instagram' ? 'instagram' : 'photo'} testID={`${id}-media`} />
      {kind === 'instagram' && instagramUrl !== null ? (
        <LinkButton
          testID={`${id}-open`}
          label="View on Instagram"
          icon="arrow-r"
          accessibilityRole="link"
          onPress={() => void openExternal(instagramUrl)}
          style={{ alignSelf: 'flex-start', marginLeft: -space.md }}
        />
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
    </>
  );

  if (emphasis === null) {
    return (
      <Card padded testID={id}>
        <View style={{ gap: space.md }}>
          {header}
          {body}
        </View>
      </Card>
    );
  }

  const look = EMPHASIS[emphasis];
  return (
    <Card testID={id}>
      <View style={{ flexDirection: 'row' }}>
        <View
          testID={`${id}-accent`}
          accessible={false}
          importantForAccessibility="no-hide-descendants"
          accessibilityElementsHidden
          style={{ width: ACCENT_EDGE, backgroundColor: color[look.edge] }}
        />
        <View style={{ flex: 1, minWidth: 0 }}>
          <View testID={`${id}-band`} style={{ backgroundColor: color[look.tint], padding: space.lg }}>
            {header}
          </View>
          <View style={{ padding: space.lg, gap: space.md }}>{body}</View>
        </View>
      </View>
    </Card>
  );
});
