import React from 'react';
import { View } from 'react-native';

import { formatDate, relativeTime } from '@/lib/format';
import { Avatar, Card, Group, Pill, PressableScale, Section, Text, useTheme } from '@/ui';
import { FeedImage } from '@/modules/feed/components/FeedImage';
import { StarGlyph } from '@/modules/feed/components/Glyphs';
import { ratingText, sourceIcon } from '@/modules/feed/items';

import type { PostHighlight, ReviewHighlight } from '../types';

export const FEED_TITLE = 'From the feed';

/** The post picture's shape, from the mockup's ".post-img" (a 330 by 150 illustration). */
const POST_IMAGE_RATIO = 330 / 150;
const POST_IMAGE_RADIUS = 14;

const SOURCE_NAMES: Record<string, string> = {
  tripadvisor: 'TripAdvisor',
  google: 'Google',
  booking: 'Booking.com',
  agoda: 'Agoda',
  holidaycheck: 'HolidayCheck',
};

/** "tripadvisor" is "TripAdvisor"; a source the app has not heard of is shown with a capital letter. */
export function sourceName(source: string): string {
  const key = source.trim().toLowerCase();
  if (key === '') return 'a review site';
  return SOURCE_NAMES[key] ?? key.charAt(0).toUpperCase() + key.slice(1);
}

export interface FeedHighlightProps {
  post: PostHighlight | null;
  review: ReviewHighlight | null;
  /** Opens the post in the Feed. Left out when the Feed is not installed: the post still shows, but is not a button. */
  onOpenPost?: (post: PostHighlight) => void;
}

function PostCard({ post, onOpen }: { post: PostHighlight; onOpen?: () => void }) {
  const { space } = useTheme();
  const author = post.author?.name ?? '';
  const spokenText = post.text === '' ? 'a photo' : post.text;

  const content = (
    <View style={{ gap: space.md }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
        <Avatar name={author} uri={post.author?.avatar_url} />
        <View style={{ flex: 1, minWidth: 0 }}>
          {author !== '' ? (
            <Text role="callout" numberOfLines={1}>
              {author}
            </Text>
          ) : null}
        </View>
      </View>
      {post.text !== '' ? (
        <Text role="body" light numberOfLines={5}>
          {post.text}
        </Text>
      ) : null}
      {post.image_url ? (
        // The same picture piece as the Feed's cards: the portal's bearer for a file on the portal, a plain tile of the picture's
        // size while the headers are read, and the placeholder mark (not a blank or broken box) when it cannot load.
        <View style={{ width: '100%', aspectRatio: POST_IMAGE_RATIO, borderRadius: POST_IMAGE_RADIUS, overflow: 'hidden' }}>
          <FeedImage testID="post-image" uri={post.image_url} width="100%" height="100%" />
        </View>
      ) : null}
    </View>
  );

  if (!onOpen) {
    return (
      <View testID="feed-post" accessible accessibilityLabel={author === '' ? `Post: ${spokenText}` : `Post by ${author}: ${spokenText}`}>
        {content}
      </View>
    );
  }

  return (
    <PressableScale
      testID="feed-post"
      accessibilityRole="button"
      accessibilityLabel={author === '' ? `Post: ${spokenText}` : `Post by ${author}: ${spokenText}`}
      accessibilityHint="Opens the post in the feed"
      onPress={onOpen}
    >
      {content}
    </PressableScale>
  );
}

function ReviewCard({ review }: { review: ReviewHighlight }) {
  const { color, space } = useTheme();
  const source = sourceName(review.source);
  const date = formatDate(review.published_at, { year: 'never' });
  const rating = `${Math.max(0, Math.round(review.rating))} of 5`;
  const heading = `${rating} on ${source}${date === '' ? '' : ` · ${date}`}`;
  // The rating as the Feed's review card writes it, so the two read alike.
  const stars = ratingText(review.rating) ?? rating;

  return (
    <View
      testID="feed-review"
      accessible
      accessibilityLabel={`Guest review, ${heading}. ${review.text}${review.author === '' ? '' : ` By ${review.author}.`}`}
      style={{ gap: space.sm }}
    >
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }}>
        <Pill label={source} icon={sourceIcon(review.source)} tone="grey" testID="feed-review-source" />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <StarGlyph size={18} color={color.coralInk} />
          <Text role="subhead" tone="lagoon" tabular>
            {stars}
          </Text>
        </View>
        {date !== '' ? (
          <Text role="caption" tone="muted">
            {date}
          </Text>
        ) : null}
      </View>
      {review.text !== '' ? (
        <Text role="body" light numberOfLines={5}>
          {`“${review.text}”`}
        </Text>
      ) : null}
      {review.author !== '' ? (
        <Text role="caption" tone="muted">
          {review.author}
        </Text>
      ) : null}
    </View>
  );
}

/**
 * "From the feed": the newest staff post and the newest five-star guest review, each as a card. The post opens in the
 * Feed when the Feed is installed. Nothing here counts or likes: the highlights are a window onto the Feed tab, not a
 * second feed. With neither a post nor a review the section is not drawn.
 */
export function FeedHighlight({ post, review, onOpenPost }: FeedHighlightProps) {
  const { space } = useTheme();
  if (post === null && review === null) return null;

  const when = post?.published_at ? relativeTime(post.published_at) : '';

  return (
    <Group testID="home-feed">
      <Section title={FEED_TITLE} aside={when === '' ? undefined : when}>
        <View style={{ gap: space.md }}>
          {post ? (
            <Card padded>
              <PostCard post={post} onOpen={onOpenPost ? () => onOpenPost(post) : undefined} />
            </Card>
          ) : null}
          {review ? (
            <Card padded>
              <ReviewCard review={review} />
            </Card>
          ) : null}
        </View>
      </Section>
    </Group>
  );
}
