import {
  DEFAULT_FEED_TAB,
  FEED_TABS,
  MAX_REACTION_KEYS,
  REVIEW_SOURCES,
  feedTabOf,
  feedTabSpokenLabel,
  heartsText,
  isStaffItem,
  ratingText,
  reactionKeysOf,
  shorten,
  sourceIcon,
  sourceLabel,
  withReactions,
  youtubeThumbnailUrl,
  youtubeWatchUrl,
} from '../items';
import { overlayHeart, resetWanted, setWanted, withPendingHearts, clearWanted, wantedFor } from '../pending';
import { instagramPost, linkCard, post, review } from '../testing/fixtures';

describe('the tab an entry is listed on', () => {
  const SOURCES = ['staff', 'tripadvisor', 'google', 'booking', 'agoda', 'holidaycheck', 'instagram', 'trustyou', ''];
  const tabOf = (source: string, type: string) => feedTabOf({ source, type });

  it('puts a guest review on Reviews, from every platform the server names and from one it adds later', () => {
    for (const source of [...REVIEW_SOURCES, 'trustyou', '']) expect(tabOf(source, 'review')).toBe('reviews');
  });

  it('puts the resort’s Instagram posts on Reviews', () => {
    expect(tabOf('instagram', 'instagram_post')).toBe('reviews');
    expect(feedTabOf(instagramPost(1))).toBe('reviews');
  });

  it('puts everything staff create on Staff, whatever the source says', () => {
    for (const type of ['post', 'announcement', 'job', 'trip', 'event', 'activity']) {
      for (const source of SOURCES) expect(tabOf(source, type)).toBe('staff');
    }
  });

  it('keeps the TripAdvisor mentions card on Staff, though its source is a review platform', () => {
    for (const source of REVIEW_SOURCES) expect(tabOf(source, 'ta_mentions')).toBe('staff');
    expect(feedTabOf(post(1, { source: 'tripadvisor', type: 'ta_mentions' }))).toBe('staff');
  });

  it('puts a type the app does not know on Staff, so a new kind of post is not hidden', () => {
    for (const source of SOURCES) {
      expect(tabOf(source, 'poll')).toBe('staff');
      expect(tabOf(source, '')).toBe('staff');
    }
  });

  it('gives every entry exactly one tab: the tabs together are all of the feed and never overlap', () => {
    const everything = [
      post(1),
      post(2, { type: 'announcement' }),
      post(3, { type: 'job' }),
      post(4, { source: 'tripadvisor', type: 'ta_mentions' }),
      linkCard(5, 'trip'),
      linkCard(6, 'event'),
      linkCard(7, 'activity'),
      ...REVIEW_SOURCES.map((source, index) => review(10 + index, source)),
      instagramPost(30),
      post(40, { type: 'poll' }),
    ];
    const staff = everything.filter((item) => feedTabOf(item) === 'staff');
    const reviews = everything.filter((item) => feedTabOf(item) === 'reviews');
    expect(staff.length + reviews.length).toBe(everything.length);
    expect(reviews.map((item) => item.type).sort()).toEqual([...REVIEW_SOURCES.map(() => 'review'), 'instagram_post'].sort());
    expect(new Set([...staff, ...reviews].map((item) => item.key)).size).toBe(everything.length);
  });

  it('is the same yes-or-no question that isStaffItem answers', () => {
    expect(isStaffItem({ source: 'staff', type: 'post' })).toBe(true);
    expect(isStaffItem({ source: 'tripadvisor', type: 'ta_mentions' })).toBe(true);
    expect(isStaffItem({ source: 'google', type: 'review' })).toBe(false);
    expect(isStaffItem({ source: 'instagram', type: 'instagram_post' })).toBe(false);
  });

  it('lists Staff first, and the app opens on it', () => {
    expect(FEED_TABS.map((tab) => tab.value)).toEqual(['staff', 'reviews']);
    expect(FEED_TABS.map((tab) => tab.label)).toEqual(['Staff', 'Reviews']);
    expect(DEFAULT_FEED_TAB).toBe('staff');
  });

  it('says each tab as "<name>, tab, <place> of <count>", which with "selected" is what a screen reader reads', () => {
    expect(feedTabSpokenLabel('staff')).toBe('Staff, tab, 1 of 2');
    expect(feedTabSpokenLabel('reviews')).toBe('Reviews, tab, 2 of 2');
  });
});

describe('the platform of a card', () => {
  it('names each platform the server uses, and an unknown one by its own name', () => {
    expect(['tripadvisor', 'google', 'booking', 'agoda', 'holidaycheck', 'instagram'].map(sourceLabel)).toEqual([
      'TripAdvisor',
      'Google',
      'Booking.com',
      'Agoda',
      'HolidayCheck',
      'Instagram',
    ]);
    expect(sourceLabel('trustyou')).toBe('Trustyou');
    expect(sourceLabel('')).toBe('Review');
  });

  it('gives every platform an icon: Google its own, Instagram a camera, the rest a review bubble', () => {
    expect(sourceIcon('google')).toBe('google');
    expect(sourceIcon('instagram')).toBe('camera');
    for (const source of ['tripadvisor', 'booking', 'agoda', 'holidaycheck', 'trustyou']) expect(sourceIcon(source)).toBe('starbubble');
  });
});

describe('a rating in words', () => {
  it('writes "5 of 5" and keeps one decimal when there is one', () => {
    expect(ratingText(5)).toBe('5 of 5');
    expect(ratingText(4.5)).toBe('4.5 of 5');
    expect(ratingText(3.04)).toBe('3 of 5');
    expect(ratingText(0)).toBe('0 of 5');
  });

  it('reads a rating above 5 as the ten-point scale some platforms use', () => {
    expect(ratingText(8.4)).toBe('8.4 of 10');
    expect(ratingText(10)).toBe('10 of 10');
    expect(ratingText(14)).toBe('10 of 10');
  });

  it('says nothing for no rating', () => {
    expect(ratingText(null)).toBeNull();
    expect(ratingText(Number.NaN)).toBeNull();
    expect(ratingText(-2)).toBeNull();
  });
});

describe('YouTube addresses', () => {
  it('builds the thumbnail and the watch address from an 11-character id only', () => {
    expect(youtubeThumbnailUrl('dQw4w9WgXcQ')).toBe('https://img.youtube.com/vi/dQw4w9WgXcQ/hqdefault.jpg');
    expect(youtubeWatchUrl('dQw4w9WgXcQ')).toBe('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  });

  it('builds nothing from any other text', () => {
    for (const id of [null, '', 'short', 'dQw4w9WgXcQ?x=1', 'https://x.test/dQw4w9WgXcQ', 'dQw4w9WgXc ']) {
      expect(youtubeThumbnailUrl(id)).toBeNull();
      expect(youtubeWatchUrl(id)).toBeNull();
    }
  });
});

describe('small words', () => {
  it('cuts a caption for an accessible name', () => {
    expect(shorten('  A   long\ncaption  ', 60)).toBe('A long caption');
    expect(shorten('x'.repeat(100), 10)).toBe('xxxxxxxxx…');
    expect(shorten(null)).toBe('');
  });

  it('says hearts in the singular and the plural', () => {
    expect([0, 1, 2, 31].map(heartsText)).toEqual(['0 hearts', '1 heart', '2 hearts', '31 hearts']);
  });
});

describe('the keys the heart counts are asked for', () => {
  it('takes the entries that show a heart, in order, each once', () => {
    const items = [post(1), instagramPost(2), review(3), post(1), post(4, { reactions: { enabled: false, count: 0, reacted: false } })];
    expect(reactionKeysOf(items)).toEqual(['post_1', 'ta_3']);
  });

  it('stops at 50, the most the server takes', () => {
    const items = Array.from({ length: 70 }, (_, index) => post(index + 1));
    const keys = reactionKeysOf(items);
    expect(keys).toHaveLength(MAX_REACTION_KEYS);
    expect(keys[0]).toBe('post_1');
    expect(keys[49]).toBe('post_50');
  });
});

describe('new heart numbers on an entry', () => {
  it('answers the same object when nothing changed, so a list does not re-render', () => {
    const item = post(1, { reactions: { enabled: true, count: 3, reacted: true } });
    expect(withReactions(item, { count: 3, reacted: true })).toBe(item);
  });

  it('answers a new object with the new numbers and everything else as it was', () => {
    const item = post(1, { reactions: { enabled: true, count: 3, reacted: false } });
    const next = withReactions(item, { count: 4, reacted: true });
    expect(next).not.toBe(item);
    expect(next.reactions).toEqual({ enabled: true, count: 4, reacted: true });
    expect(next.text).toBe(item.text);
  });
});

describe('hearts that are still on their way', () => {
  beforeEach(() => resetWanted());

  it('leave the server numbers alone when nothing is pending', () => {
    const numbers = { count: 3, reacted: false };
    expect(overlayHeart('post_1', numbers)).toBe(numbers);
    const items = [post(1)];
    expect(withPendingHearts(items)).toBe(items);
  });

  it('are put on top of the server numbers when the server has not seen them', () => {
    setWanted('post_1', 'e1', true);
    expect(overlayHeart('post_1', { count: 3, reacted: false })).toEqual({ count: 4, reacted: true });
    setWanted('post_2', 'e2', false);
    expect(overlayHeart('post_2', { count: 3, reacted: true })).toEqual({ count: 2, reacted: false });
  });

  it('change nothing once the server numbers already show them', () => {
    setWanted('post_1', 'e1', true);
    const numbers = { count: 4, reacted: true };
    expect(overlayHeart('post_1', numbers)).toBe(numbers);
  });

  it('never take a count below zero', () => {
    setWanted('post_1', 'e1', false);
    expect(overlayHeart('post_1', { count: 0, reacted: true })).toEqual({ count: 0, reacted: false });
  });

  it('are cleared only by the entry that set them, so a newer tap stays', () => {
    setWanted('post_1', 'e1', true);
    setWanted('post_1', 'e2', false);
    expect(clearWanted('post_1', 'e1')).toBe(false);
    expect(wantedFor('post_1')).toEqual({ entryId: 'e2', reacted: false });
    expect(clearWanted('post_1', 'e2')).toBe(true);
    expect(wantedFor('post_1')).toBeUndefined();
  });

  it('are applied to the entries of a page', () => {
    setWanted('post_2', 'e1', true);
    const [a, b] = withPendingHearts([post(1), post(2)]);
    expect(a.reactions).toEqual({ enabled: true, count: 0, reacted: false });
    expect(b.reactions).toEqual({ enabled: true, count: 1, reacted: true });
  });
});
