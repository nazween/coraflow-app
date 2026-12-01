import React, { memo } from 'react';

import { cardKindOf } from '../items';
import { isMentionsDetails, isPlanDetails } from '../schemas';

import { LinkCard } from './LinkCard';
import { MentionsCard } from './MentionsCard';
import { PlanCard } from './PlanCard';
import { PostCard } from './PostCard';
import { ReviewCard } from './ReviewCard';
import type { CardCommon } from './types';

export interface FeedCardProps extends CardCommon {
  /** The permalink of an Instagram card, from the strip (see PostCard). */
  instagramUrl?: string | null;
}

/**
 * Picks the card of an entry: a review, a trip, event or activity, or the post card (staff posts, announcements, jobs,
 * TripAdvisor mentions, Instagram posts and every type the app does not know). The screens render this one component.
 *
 * The designed cards (X-APP-06) are drawn from the entry's `details`: the guest-mentions leaderboard for a `ta_mentions` entry that
 * has one, the date-tile card for a trip, event or activity that has facts. An entry without usable details keeps the text card it
 * always had (`PostCard`, `LinkCard`), so a server that sends no details, or an old cached page, still looks right.
 */
export const FeedCard = memo(function FeedCard({ instagramUrl, ...common }: FeedCardProps) {
  const { item } = common;
  switch (cardKindOf(item)) {
    case 'review':
      return <ReviewCard {...common} />;
    case 'link':
      return isPlanDetails(item.details) ? <PlanCard {...common} details={item.details} /> : <LinkCard {...common} />;
    default:
      if (item.type === 'ta_mentions' && isMentionsDetails(item.details)) return <MentionsCard {...common} details={item.details} />;
      return <PostCard {...common} instagramUrl={instagramUrl} />;
  }
});
