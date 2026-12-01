/**
 * Test helpers of the Feed module: made-up entries (`Test Poster 01`, `Test review 01`, pictures on `example.test`), the
 * answers of `/feed` on the fake server, and the capability list of the signed-in person. Tests only; the app never imports
 * this folder.
 *
 * The fake server keeps the hearts itself (`FeedPortal.hearts`), like the real one: `GET /feed`, `GET /feed/posts/:id` and
 * `GET /feed/reactions` answer from them, and `PUT /feed/items/:key/reaction` sets the wanted state and answers
 * `{count, reacted}`. `FeedPortal.someoneElse(key, delta)` plays another person giving or taking a heart.
 */
import { notFound, ok, page, validationFailed, type FakeRequest, type FakeServer } from '@/testing';

import type { FeedItem, FeedLeaderboardEntry, FeedMentionsDetails, FeedPerson, FeedPlanDetails, InstagramTile } from '../types';

/** What the server grants everybody. It never grants `feed.menu`: the Feed is a tab, not a launcher tile. */
export const FEED_CAPS = ['feed.access', 'feed.react'];

const EMPTY_REACTIONS = { enabled: true, count: 0, reacted: false };

/** A staff post, entry `n` (1 to 99): key `post_<n>`, `post_id` n, published at the same minute each day of November 2026. */
export function post(n: number, overrides: Partial<FeedItem> = {}): FeedItem {
  const digits = String(n).padStart(2, '0');
  return {
    key: `post_${n}`,
    source: 'staff',
    type: 'post',
    post_id: n,
    title: null,
    text: `Text of test post ${digits}.`,
    author: { name: `Test Poster ${digits}`, avatar_url: null, staff_id: `TEST00${digits}` },
    published_at: '2026-11-22T08:10:00+05:00',
    language: 'en',
    is_pinned: false,
    media: { type: null, url: null, images: [] },
    rating: null,
    rating_image_url: null,
    reactions: { ...EMPTY_REACTIONS },
    join: null,
    link: null,
    can: { edit: false, delete: false },
    ...overrides,
  };
}

/** A guest review, entry `n`: key `<prefix>_<n>`, type `review`, rated 5. */
export function review(n: number, source = 'tripadvisor', overrides: Partial<FeedItem> = {}): FeedItem {
  const digits = String(n).padStart(2, '0');
  const prefix = source === 'tripadvisor' ? 'ta' : source === 'google' ? 'gp' : 'ext';
  return {
    ...post(n),
    key: `${prefix}_${n}`,
    source,
    type: 'review',
    post_id: null,
    title: `Test review title ${digits}`,
    text: `Text of test review ${digits}.`,
    author: { name: `Test Guest ${digits}`, avatar_url: null, staff_id: null },
    rating: 5,
    ...overrides,
  };
}

/** A trip, event or activity card, entry `n`. The link names its module and a route inside it. */
export function linkCard(n: number, type: 'trip' | 'event' | 'activity' = 'trip', overrides: Partial<FeedItem> = {}): FeedItem {
  const digits = String(n).padStart(2, '0');
  const route = type === 'activity' ? '/m/activity' : `/m/${type}/${n}`;
  return {
    ...post(n),
    key: `${type}_${n}`,
    type,
    post_id: type === 'activity' ? null : n,
    title: `Test ${type} ${digits}`,
    text: `Text of test ${type} ${digits}.`,
    link: { module: type, route },
    join: type === 'activity' ? null : { joinable: true, joined: false, full: false, current: 4, max: 10, participants: [] },
    ...overrides,
  };
}

const DEPARTMENTS = ['Spa', 'Front Office', 'Housekeeping', null] as const;

/** One leaderboard row: place `rank` (from 1), a made-up person `Test Person NN` and the given count. */
export function leader(rank: number, count: number, overrides: Partial<FeedLeaderboardEntry> = {}): FeedLeaderboardEntry {
  const digits = String(rank).padStart(2, '0');
  return {
    rank,
    name: `Test Person ${digits}`,
    department: DEPARTMENTS[(rank - 1) % DEPARTMENTS.length],
    count,
    staff_id: `TEST09${digits}`,
    avatar_url: null,
    ...overrides,
  };
}

/** The leaderboard of `rows` people with counts falling from 11: 11, 10, 9, 8, 7, 6, 6, 5, 4, 3, 2, 1, 1, ... */
export function leaderboard(rows: number): FeedLeaderboardEntry[] {
  return Array.from({ length: rows }, (_, index) => leader(index + 1, Math.max(1, Math.round(11 - index * 0.85))));
}

/** The details of a guest-mentions card. The totals are worked out from the rows unless given. */
export function mentionsDetails(rows: number | readonly FeedLeaderboardEntry[] = 12, overrides: Partial<FeedMentionsDetails> = {}): FeedMentionsDetails {
  const list = typeof rows === 'number' ? leaderboard(rows) : [...rows];
  return {
    period_label: '21 Oct - 20 Nov 2026',
    total: list.reduce((sum, row) => sum + row.count, 0),
    employees: list.length,
    leaderboard: list,
    ...overrides,
  };
}

/** A guest-mentions card, entry `n`: a TripAdvisor entry of type `ta_mentions` with its leaderboard in `details` and its text as the fallback. */
export function mentionsCard(n: number, rows: number | readonly FeedLeaderboardEntry[] = 12, overrides: Partial<FeedItem> = {}): FeedItem {
  return {
    ...post(n),
    source: 'tripadvisor',
    type: 'ta_mentions',
    text: 'Top-rated Freedom Fighters: the list as text.',
    author: { name: 'Test Poster 01', avatar_url: null, staff_id: 'TEST0001' },
    details: mentionsDetails(rows),
    ...overrides,
  };
}

/** A person on a trip, `Test Sailor NN`. */
export function sailor(n: number, overrides: Partial<FeedPerson> = {}): FeedPerson {
  return { name: `Test Sailor ${String(n).padStart(2, '0')}`, department: 'Spa', avatar_url: null, ...overrides };
}

/** The details of a trip (the default), event or activity: 12 of 20 places, two people, a departure and a return on the same day. */
export function planDetails(overrides: Partial<FeedPlanDetails> = {}): FeedPlanDetails {
  return {
    reference_id: '5',
    name: 'Test sandbank picnic',
    starts_at: '2026-12-03T08:30:00+05:00',
    starts_time: '08:30',
    starts_label: '03.12.2026 - 0830hrs',
    ends_at: '2026-12-03T17:05:00+05:00',
    ends_time: '17:05',
    ends_label: '03.12.2026 - 1705hrs',
    time_label: null,
    all_day: false,
    location: 'Resort jetty',
    department: 'Front Office',
    capacity: 20,
    joined: 12,
    seats_left: 8,
    participants: [sailor(1), sailor(2)],
    ...overrides,
  };
}

/** A trip, event or activity card with `details`: the entry of `linkCard` plus the facts the designed card draws. */
export function planCard(
  n: number,
  type: 'trip' | 'event' | 'activity' = 'trip',
  details: Partial<FeedPlanDetails> = {},
  overrides: Partial<FeedItem> = {},
): FeedItem {
  return {
    ...linkCard(n, type),
    details: planDetails({ reference_id: String(n), name: `Test ${type} ${String(n).padStart(2, '0')}`, ...details }),
    ...overrides,
  };
}

/** An Instagram card, entry `n`: key `instagram_<n>`, no heart (the website's rule). */
export function instagramPost(n: number, overrides: Partial<FeedItem> = {}): FeedItem {
  return {
    ...post(n),
    key: `instagram_${n}`,
    source: 'instagram',
    type: 'instagram_post',
    post_id: null,
    author: { name: '@test_resort', avatar_url: null, staff_id: null },
    media: { type: 'image', url: 'https://example.test/ig.jpg', images: ['https://example.test/ig.jpg'] },
    reactions: { enabled: false, count: 0, reacted: false },
    ...overrides,
  };
}

export function tile(id: number, overrides: Partial<InstagramTile> = {}): InstagramTile {
  return {
    id,
    permalink: `https://example.test/p/${id}`,
    image_url: `https://example.test/tile-${id}.jpg`,
    caption: `Caption of tile ${id}`,
    posted_at: '2026-11-21T09:00:00+05:00',
    ...overrides,
  };
}

export interface FeedPortalOptions {
  /** The whole feed, in order. */
  items?: readonly FeedItem[];
  /** How many entries a page holds. Default 10, as the app asks. */
  pageSize?: number;
  /** The Instagram strip. Default: none. */
  instagram?: readonly InstagramTile[];
}

export interface FeedPortal {
  server: FakeServer;
  /** The hearts as the server holds them, by item key. */
  hearts: Map<string, { count: number; reacted: boolean }>;
  /** Replaces the whole feed. */
  setItems(items: readonly FeedItem[]): void;
  setInstagram(tiles: readonly InstagramTile[]): void;
  /** Another person gave (+1) or took back (-1) a heart: the count moves, the signed-in person's own state does not. */
  someoneElse(key: string, delta: number): void;
  /** The requests of one route, `'GET /feed'`. */
  reads(pattern: string): ReturnType<FakeServer['requests']>;
}

function heartsOf(items: readonly FeedItem[]) {
  return new Map(items.map((item) => [item.key, { count: item.reactions.count, reacted: item.reactions.reacted }] as const));
}

/**
 * Installs `/feed`, `/feed/posts/:id`, `/feed/instagram`, `/feed/reactions` and the heart write on a fake server. The cursor is
 * the next page's number, as a string; the last page's cursor is null.
 */
export function installFeedRoutes(server: FakeServer, options: FeedPortalOptions = {}): FeedPortal {
  let items = [...(options.items ?? [])];
  let tiles = [...(options.instagram ?? [])];
  const pageSize = options.pageSize ?? 10;
  const hearts = heartsOf(items);

  const withHearts = (item: FeedItem): FeedItem => {
    const state = hearts.get(item.key);
    return state ? { ...item, reactions: { ...item.reactions, ...state } } : item;
  };

  server.get('/feed', (request: FakeRequest) => {
    const cursor = typeof request.query.cursor === 'string' && request.query.cursor !== '' ? Number(request.query.cursor) : 1;
    const limit = Number(request.query.limit ?? pageSize) || pageSize;
    const from = (Math.max(1, cursor) - 1) * limit;
    const slice = items.slice(from, from + limit).map(withHearts);
    return page(slice, from + limit < items.length ? String(Math.max(1, cursor) + 1) : null);
  });

  server.get('/feed/posts/:id', (request: FakeRequest) => {
    const found = items.find((item) => item.post_id === Number(request.params.id) && ['post', 'announcement', 'job', 'ta_mentions'].includes(item.type));
    return found ? ok(withHearts(found)) : notFound();
  });

  server.get('/feed/instagram', () => ok(tiles));

  server.get('/feed/reactions', (request: FakeRequest) => {
    const asked = request.query.keys;
    const keys = Array.isArray(asked) ? asked : typeof asked === 'string' ? [asked] : [];
    if (keys.length === 0 || keys.length > 50) return validationFailed({ keys: ['Ask for 1 to 50 keys.'] });
    const answer: Record<string, { count: number; reacted: boolean }> = {};
    for (const key of keys) answer[key] = hearts.get(key) ?? { count: 0, reacted: false };
    return ok(answer);
  });

  server.put(
    '/feed/items/:key/reaction',
    (request: FakeRequest) => {
      const wanted = (request.body as { reacted?: unknown } | null)?.reacted;
      if (typeof wanted !== 'boolean') return validationFailed({ reacted: ['Say whether you gave a heart.'] });
      const current = hearts.get(request.params.key) ?? { count: 0, reacted: false };
      // A set, never a toggle: the same wanted state twice changes nothing the second time.
      const next = current.reacted === wanted ? current : { reacted: wanted, count: Math.max(0, current.count + (wanted ? 1 : -1)) };
      hearts.set(request.params.key, next);
      return ok({ count: next.count, reacted: next.reacted });
    },
    { idempotency: 'required' },
  );

  return {
    server,
    hearts,
    setItems(next) {
      items = [...next];
      for (const [key, state] of heartsOf(items)) if (!hearts.has(key)) hearts.set(key, state);
    },
    setInstagram(next) {
      tiles = [...next];
    },
    someoneElse(key, delta) {
      const current = hearts.get(key) ?? { count: 0, reacted: false };
      hearts.set(key, { ...current, count: Math.max(0, current.count + delta) });
    },
    reads: (pattern) => server.requests(pattern),
  };
}
