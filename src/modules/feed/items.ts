/**
 * Plain functions about feed entries: which card an entry gets, which tab it is listed on, the words of a source and a
 * rating, the YouTube addresses, and the reaction keys the app asks for. No React and no network, so each is tested on
 * its own.
 */
import type { IconName } from '@/ui';

import { YOUTUBE_ID } from './schemas';
import type { FeedItem, FeedKind } from './types';

/** The card types of wave A plan 3.2. An entry with another `type` is shown as a plain text card. */
export const POST_TYPES = ['post', 'announcement', 'job', 'ta_mentions'] as const;
export const LINK_TYPES = ['trip', 'event', 'activity'] as const;

/** The review platforms the server names. A platform it adds later is shown under its own name. */
export const REVIEW_SOURCES = ['tripadvisor', 'google', 'booking', 'agoda', 'holidaycheck'] as const;

/** The most keys one `GET /feed/reactions` call may carry (the server's own limit). */
export const MAX_REACTION_KEYS = 50;

/** Which card an entry gets. */
export function cardKindOf(item: Pick<FeedItem, 'source' | 'type'>): FeedKind {
  if (item.type === 'instagram_post') return 'instagram';
  if (item.type === 'review') return 'review';
  if ((LINK_TYPES as readonly string[]).includes(item.type)) return 'link';
  if ((POST_TYPES as readonly string[]).includes(item.type)) return 'post';
  return 'plain';
}

/** The two tabs of the Feed screen (Y-APP-03): what colleagues write, and what guests and Instagram say about the resort. */
export type FeedTab = 'staff' | 'reviews';

/** The tabs in the order the control shows them. The first one is the one the app opens on. */
export const FEED_TABS: readonly { value: FeedTab; label: string }[] = [
  { value: 'staff', label: 'Staff' },
  { value: 'reviews', label: 'Reviews' },
];

/** The tab the Feed screen opens on, every time the app starts. */
export const DEFAULT_FEED_TAB: FeedTab = 'staff';

/**
 * The tab an entry is listed on; every entry is on exactly one.
 *
 * - **Reviews:** a guest review (`type` is `review`, whatever the platform) and the resort's Instagram posts (`instagram_post`).
 * - **Staff:** everything else: staff posts, announcements, jobs, the TripAdvisor mentions card (a post of the staff leaderboard,
 *   though its source says TripAdvisor), and trip, event and activity cards. A type the app does not know goes here too, so a new
 *   kind of post is never hidden on a tab nobody opens.
 *
 * The server does not filter, because the unified feed merges six sources in memory and a filter there would break its pages: the
 * phone sorts the pages it has read.
 */
export function feedTabOf(item: Pick<FeedItem, 'source' | 'type'>): FeedTab {
  const kind = cardKindOf(item);
  return kind === 'review' || kind === 'instagram' ? 'reviews' : 'staff';
}

/** On the Staff tab: the old name of `feedTabOf(item) === 'staff'`, kept for callers that ask a yes or no question. */
export function isStaffItem(item: Pick<FeedItem, 'source' | 'type'>): boolean {
  return feedTabOf(item) === 'staff';
}

/**
 * What a screen reader says for a tab of the control: "Staff, tab, 1 of 2". The control sets the "selected" state, which the
 * reader adds as "selected", so the whole of it is "Staff, tab, 1 of 2, selected". The role of the segment is left off on purpose:
 * with a role the platform would say "tab" a second time, and neither platform says the position by itself.
 */
export function feedTabSpokenLabel(tab: FeedTab): string {
  const index = Math.max(0, FEED_TABS.findIndex((option) => option.value === tab));
  return `${FEED_TABS[index].label}, tab, ${index + 1} of ${FEED_TABS.length}`;
}

/** The platform of a review or Instagram card in words: "TripAdvisor", "Booking.com". Another platform gets its own name, capitalised. */
export function sourceLabel(source: string): string {
  switch (source) {
    case 'tripadvisor':
      return 'TripAdvisor';
    case 'google':
      return 'Google';
    case 'booking':
      return 'Booking.com';
    case 'agoda':
      return 'Agoda';
    case 'holidaycheck':
      return 'HolidayCheck';
    case 'instagram':
      return 'Instagram';
    case 'staff':
      return 'Staff';
    default: {
      const name = source.trim();
      return name === '' ? 'Review' : name.charAt(0).toUpperCase() + name.slice(1);
    }
  }
}

/** The icon of a source Pill. Google has its own glyph; every other platform is a review bubble. */
export function sourceIcon(source: string): IconName {
  if (source === 'google') return 'google';
  if (source === 'instagram') return 'camera';
  return 'starbubble';
}

/**
 * "5 of 5", "4.5 of 5". A rating above 5 is on the ten-point scale some platforms use ("8.4 of 10"). Null when the entry has
 * no rating.
 */
export function ratingText(rating: number | null): string | null {
  if (rating === null || !Number.isFinite(rating) || rating < 0) return null;
  const scale = rating > 5 ? 10 : 5;
  const shown = Math.round(Math.min(rating, scale) * 10) / 10;
  return `${Number.isInteger(shown) ? shown : shown.toFixed(1)} of ${scale}`;
}

/** The picture YouTube keeps for a video (480 by 360, with a black band above and below a wide video). Null for anything but an id. */
export function youtubeThumbnailUrl(id: string | null): string | null {
  return id !== null && YOUTUBE_ID.test(id) ? `https://img.youtube.com/vi/${id}/hqdefault.jpg` : null;
}

/** The address that opens the video. Null for anything but an id, so no other text is ever opened as a link. */
export function youtubeWatchUrl(id: string | null): string | null {
  return id !== null && YOUTUBE_ID.test(id) ? `https://www.youtube.com/watch?v=${id}` : null;
}

/** The name a card shows for its author: the server's, or "A colleague" when it sent none. */
export function authorName(item: Pick<FeedItem, 'author'>): string {
  const name = item.author.name.trim();
  return name === '' ? 'A colleague' : name;
}

/** The first line of a caption or text, cut to `max` characters, for an accessible name. */
export function shorten(text: string | null, max = 60): string {
  const line = (text ?? '').replace(/\s+/g, ' ').trim();
  return line.length <= max ? line : `${line.slice(0, max - 1).trimEnd()}…`;
}

/** "1 heart", "3 hearts". */
export function heartsText(count: number): string {
  return count === 1 ? '1 heart' : `${count} hearts`;
}

/** The same entry once: a feed that moved between two page reads can repeat an entry, and a list wants unique keys. The first one wins. */
export function uniqueByKey<T extends { key: string }>(items: readonly T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const item of items) {
    if (seen.has(item.key)) continue;
    seen.add(item.key);
    out.push(item);
  }
  return out;
}

/** The keys the heart-count call asks for: the entries that show a heart, in list order, at most 50, each once. */
export function reactionKeysOf(items: readonly FeedItem[], max = MAX_REACTION_KEYS): string[] {
  const keys: string[] = [];
  for (const item of items) {
    if (!item.reactions.enabled || keys.includes(item.key)) continue;
    keys.push(item.key);
    if (keys.length >= max) break;
  }
  return keys;
}

/** The entry with new heart numbers; the same object when nothing changed, so a list does not re-render for nothing. */
export function withReactions(item: FeedItem, next: { count: number; reacted: boolean }): FeedItem {
  if (item.reactions.count === next.count && item.reactions.reacted === next.reacted) return item;
  return { ...item, reactions: { ...item.reactions, count: next.count, reacted: next.reacted } };
}
