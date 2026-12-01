/**
 * What the Feed module knows about one entry of the unified feed (wave A plan 3.2). The names are the server's own
 * (`published_at`, `is_pinned`, `link.route`, `can.edit`), so a later task that reads the plan finds the same words here.
 * `schemas.ts` makes every value safe before it gets this far: an entry always has all of these keys.
 */

/** What a card looks like: decided from the entry's `type` and `source` (see `cardKindOf`). */
export type FeedKind = 'post' | 'review' | 'link' | 'instagram' | 'plain';

export interface FeedAuthor {
  /** A staff member, a reviewer or the Instagram handle. Empty when the server sent none. */
  name: string;
  /** Null without a picture: the card draws initials. */
  avatar_url: string | null;
  /** Null for a reviewer and for Instagram. */
  staff_id: string | null;
}

export type FeedMediaType = 'image' | 'youtube';

export interface FeedMedia {
  type: FeedMediaType | null;
  /** The first picture, or for `youtube` the 11-character video id (never an address). Null without media. */
  url: string | null;
  /** Every picture of an image entry (at least the first one); empty for `youtube` and without media. */
  images: string[];
}

export interface FeedReactions {
  /** False hides the heart and the count (the admin's feed settings, and cards that cannot be hearted). */
  enabled: boolean;
  count: number;
  reacted: boolean;
}

/** Trip and event cards. Joining itself is Wave B: the card links to the module. */
export interface FeedJoin {
  joinable: boolean;
  joined: boolean;
  full: boolean;
  current: number;
  max: number;
  participants: string[];
}

export interface FeedLink {
  module: string;
  route: string;
}

export interface FeedCan {
  edit: boolean;
  delete: boolean;
}

/** One row of the guest-mentions leaderboard, in the order the server sent it (the website's order). */
export interface FeedLeaderboardEntry {
  /** The place in the list, from 1. */
  rank: number;
  name: string;
  department: string | null;
  /** Mentions. The bar of a row is its count against the leader's. */
  count: number;
  staff_id: string | null;
  /** The person's staff photo, or null (the card draws initials). */
  avatar_url: string | null;
}

/** `type: ta_mentions`: the leaderboard card. Every row is here; the card shows 10 and a "Show all". */
export interface FeedMentionsDetails {
  period_label: string | null;
  /** Total mentions. */
  total: number;
  /** Number of people. */
  employees: number;
  leaderboard: FeedLeaderboardEntry[];
}

/** A person on a trip card. */
export interface FeedPerson {
  name: string;
  department: string | null;
  avatar_url: string | null;
}

/**
 * `type: trip`, `event` or `activity`: one shape for the three. A fact the website does not have is null. `starts_at` and
 * `ends_at` are ISO 8601 with the Maldives offset; when `starts_time` is null the card has a date only (the time part of
 * the ISO value is midnight). The labels are the website's wording ("03.12.2026 - 0830hrs").
 */
export interface FeedPlanDetails {
  reference_id: string | null;
  name: string | null;
  starts_at: string | null;
  starts_time: string | null;
  starts_label: string | null;
  ends_at: string | null;
  ends_time: string | null;
  ends_label: string | null;
  /** An activity's hours as the website writes them ("08:00 - 17:00", "All Day"); null for a trip and an event. */
  time_label: string | null;
  all_day: boolean;
  /** A trip's departure point, or the place of an event or activity. */
  location: string | null;
  /** The department a trip is for; null for everybody. */
  department: string | null;
  /** Null without a limit, and for an activity. */
  capacity: number | null;
  joined: number | null;
  seats_left: number | null;
  participants: FeedPerson[];
}

/** The structured part of a guest-mentions card (the leaderboard) or of a trip, event or activity card (X-BE-02). */
export type FeedDetails = FeedMentionsDetails | FeedPlanDetails;

export interface FeedItem {
  /** The website's item key (`post_12`, `ta_5`, `gp_6`, `ext_7`, `activity_8`, `instagram_9`). It is also the heart's key. */
  key: string;
  /** Lower case: `staff`, `tripadvisor`, `google`, `booking`, `agoda`, `holidaycheck`, `instagram`, or a platform the server added. */
  source: string;
  /** `post`, `announcement`, `job`, `ta_mentions`, `trip`, `event`, `activity`, `review`, `instagram_post`, or a type the app does not know. */
  type: string;
  /** The staff post's id, for edit and delete; null for a review, an activity and an Instagram card. */
  post_id: number | null;
  title: string | null;
  text: string | null;
  author: FeedAuthor;
  /** ISO 8601 with the Maldives offset. */
  published_at: string | null;
  language: string | null;
  is_pinned: boolean;
  media: FeedMedia;
  rating: number | null;
  rating_image_url: string | null;
  reactions: FeedReactions;
  join: FeedJoin | null;
  link: FeedLink | null;
  can: FeedCan;
  /**
   * What the designed cards draw (X-APP-06). Present only when the server sent usable details that fit the entry's type
   * (`schemas.ts` drops anything else), so a card without it draws its text, as it always did.
   */
  details?: FeedDetails;
}

/** One tile of the Instagram strip. */
export interface InstagramTile {
  id: number;
  permalink: string | null;
  image_url: string | null;
  caption: string | null;
  posted_at: string | null;
}

/** What `GET /feed/reactions` answers, by item key. */
export type ReactionMap = Record<string, { count: number; reacted: boolean }>;

/** The paging keys of `GET /feed` (plan 5.4); the rest of `meta` is kept as it came. */
export interface FeedPageMeta {
  next_cursor?: string | number | null;
  has_more?: boolean;
  [key: string]: unknown;
}
