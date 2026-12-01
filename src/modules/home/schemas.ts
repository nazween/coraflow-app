/**
 * The payloads of the Home endpoints (wave A plan 3.1) and what the screen does when the server sends something it has
 * not seen before.
 *
 * The rule is "make it safe, do not fail": Home is the first screen, so one odd card must not blank it. An unknown card
 * `kind` reads as `text` (the server's own `display` is shown), an unknown `state` as `ok`, an unknown `tone` as
 * `default`, an icon name the app does not have as the neutral dashed circle, and a list row that is not an object with
 * the fields it cannot do without is left out. Only an answer that is not a Home answer at all (no `profile`) is an error.
 *
 * Nothing here logs or keeps a name: highlights and the room captain card carry names, and they stay in the parsed value.
 */
import { z } from 'zod';

import { isIconName, type IconName } from '@/ui/Icon';

import type {
  CardKind,
  CardState,
  CardTone,
  Greeting,
  HomeCard,
  HomeData,
  HomeInboxCounts,
  HomeShortcut,
  Highlights,
  NeedsYouRow,
  PostHighlight,
  QuickActionTileData,
  QuickActions,
  ReviewHighlight,
  RoomCaptain,
  TileBadge,
} from './types';

/** The icon of a row, card or tile whose icon the server named wrongly. */
export const FALLBACK_ICON: IconName = 'circle-dash';

export const CARD_KINDS: readonly CardKind[] = ['count', 'money', 'percent', 'rank', 'text'];

// ---------------------------------------------------------------------------------------------------------
// Small tolerant parts
// ---------------------------------------------------------------------------------------------------------

/** A string, or '' when the field is missing or not text. */
const text = z.string().catch('');
const nullableText = z.string().nullable().catch(null);
const flag = z.boolean().catch(false);

/** An icon name of the app's set, or the neutral circle. */
export const iconSchema = z.unknown().transform((value): IconName => (typeof value === 'string' && isIconName(value) ? value : FALLBACK_ICON));

/** An icon name, or null when it is not one of ours (the greeting simply draws no icon). */
const optionalIcon = z.unknown().transform((value): IconName | null => (typeof value === 'string' && isIconName(value) ? value : null));

/** A whole number of at least 0; anything else counts as 0. */
const count = z
  .unknown()
  .transform((value) => (typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0));

/** A list whose rows are parsed one by one: a row that does not fit is dropped, the others stay. */
function lenientList<S extends z.ZodType>(row: S) {
  return z
    .array(z.unknown())
    .catch([])
    .transform((rows) =>
      rows.flatMap((candidate) => {
        const parsed = row.safeParse(candidate);
        return parsed.success ? [parsed.data as z.output<S>] : [];
      }),
    );
}

// ---------------------------------------------------------------------------------------------------------
// Rows, cards and tiles
// ---------------------------------------------------------------------------------------------------------

const kindSchema = z
  .unknown()
  .transform((value): CardKind => (typeof value === 'string' && (CARD_KINDS as readonly string[]).includes(value) ? (value as CardKind) : 'text'));

const stateSchema = z.unknown().transform((value): CardState => (value === 'error' ? 'error' : value === 'loading' ? 'loading' : 'ok'));

const toneSchema = z.unknown().transform((value): CardTone => (value === 'warn' ? 'warn' : 'default'));

const progressSchema = z
  .unknown()
  .transform((value) => (typeof value === 'number' && Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : null));

export const cardSchema: z.ZodType<HomeCard> = z.object({
  id: z.string().min(1),
  label: text,
  kind: kindSchema,
  value: z.union([z.number().finite(), z.string()]).nullable().catch(null),
  display: text,
  caption: text,
  icon: iconSchema,
  module: text,
  route: nullableText,
  proposed: flag,
  state: stateSchema,
  progress: progressSchema,
  tone: toneSchema,
});

const needsYouSchema: z.ZodType<NeedsYouRow> = z.object({
  key: text,
  title: z.string().min(1),
  subtitle: z
    .string()
    .nullable()
    .catch(null)
    .transform((value) => (value === null || value.trim() === '' ? null : value)),
  count,
  icon: iconSchema,
  module: text,
  route: text,
});

const shortcutSchema: z.ZodType<HomeShortcut> = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  icon: iconSchema,
  module: text,
  route: text,
});

const badgeSchema: z.ZodType<TileBadge | null> = z
  .object({ kind: text, display: text })
  .nullable()
  .catch(null)
  .transform((badge) => (badge === null || badge.display.trim() === '' ? null : badge));

const tileSchema: z.ZodType<QuickActionTileData> = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  icon: iconSchema,
  module: text,
  route: text,
  badge: badgeSchema,
});

const NO_QUICK_ACTIONS: QuickActions = { order: [], editable: false, items: [] };

const quickActionsSchema: z.ZodType<QuickActions> = z
  .object({
    order: z.array(z.string()).catch([]),
    editable: flag,
    items: lenientList(tileSchema),
  })
  .catch(NO_QUICK_ACTIONS);

// ---------------------------------------------------------------------------------------------------------
// Room captain and highlights
// ---------------------------------------------------------------------------------------------------------

/** A room number or block that came as a number is still the same label. */
const label = z.union([z.string(), z.number()]).transform((value) => String(value));

const roomCaptainSchema: z.ZodType<RoomCaptain | null> = z
  .object({
    room_number: label,
    block: z.union([z.string(), z.number()]).nullable().catch(null).transform((value) => (value === null || value === '' ? null : String(value))),
    week: z.object({ from: text, to: text }).catch({ from: '', to: '' }),
    mates: lenientList(z.object({ name: z.string().min(1), is_you: flag, is_captain: flag })),
    module: text,
    route: text,
  })
  .nullable()
  .catch(null);

const postSchema: z.ZodType<PostHighlight | null> = z
  .object({
    key: text,
    post_id: z.number().finite(),
    // The server also sends the author's staff ID here. It is not read, so it is not kept.
    author: z.object({ name: text, avatar_url: nullableText }).nullable().catch(null),
    text,
    image_url: nullableText,
    published_at: nullableText,
    route: text,
  })
  .nullable()
  .catch(null);

const reviewSchema: z.ZodType<ReviewHighlight | null> = z
  .object({
    key: text,
    source: text,
    rating: z.number().finite().catch(5),
    author: text,
    text,
    published_at: nullableText,
  })
  .nullable()
  .catch(null);

const highlightsSchema: z.ZodType<Highlights> = z
  .object({ post: postSchema, review: reviewSchema })
  .catch({ post: null, review: null });

// ---------------------------------------------------------------------------------------------------------
// The whole answer
// ---------------------------------------------------------------------------------------------------------

const greetingSchema: z.ZodType<Greeting> = z
  .object({ first_name: text, date: text, line: text, line_icon: optionalIcon })
  .catch({ first_name: '', date: '', line: '', line_icon: null });

const cardGroupSchema = z.object({ title: text, items: lenientList(cardSchema) }).catch({ title: '', items: [] });

export const homeSchema: z.ZodType<HomeData> = z.object({
  profile: z.string().min(1),
  profile_options: z.array(z.string()).catch([]),
  previewing: flag,
  as_of: nullableText,
  greeting: greetingSchema,
  can_approve: flag,
  needs_you: lenientList(needsYouSchema),
  cards: cardGroupSchema,
  proposed: cardGroupSchema,
  shortcuts: lenientList(shortcutSchema),
  quick_actions: quickActionsSchema,
  room_captain: roomCaptainSchema,
  highlights: highlightsSchema,
});

/** The answer of `GET /home`, or a thrown error when it is not a Home answer at all. */
export function parseHome(data: unknown): HomeData {
  return homeSchema.parse(data);
}

/** One card, from `GET /home/cards/{id}` (the retry of a card): the same shape as an item of the grid. */
export function parseHomeCard(data: unknown): HomeCard {
  return cardSchema.parse(data);
}

// ---------------------------------------------------------------------------------------------------------
// The Inbox counts (read here for the bell and the freshness check)
// ---------------------------------------------------------------------------------------------------------

/**
 * `GET /inbox/counts` as `{counts, badge, rows}`. Nothing fails: a missing or odd part is empty, so the bell shows no badge
 * and the freshness check finds nothing to compare rather than breaking the screen.
 */
export function parseInboxCounts(data: unknown): HomeInboxCounts {
  const empty: HomeInboxCounts = { counts: {}, badge: 0, rows: [] };
  if (typeof data !== 'object' || data === null) return empty;
  const source = data as { counts?: unknown; badge?: unknown; rows?: unknown };

  const counts: Record<string, number> = {};
  if (typeof source.counts === 'object' && source.counts !== null && !Array.isArray(source.counts)) {
    for (const [key, value] of Object.entries(source.counts)) {
      if (typeof value === 'number' && Number.isFinite(value)) counts[key] = value;
    }
  }

  const rows: HomeInboxCounts['rows'] = [];
  if (Array.isArray(source.rows)) {
    for (const row of source.rows) {
      if (typeof row !== 'object' || row === null) continue;
      const { key, count: rowCount } = row as { key?: unknown; count?: unknown };
      if (typeof key === 'string' && key !== '' && typeof rowCount === 'number' && Number.isFinite(rowCount)) {
        rows.push({ key, count: rowCount });
      }
    }
  }

  const badge = typeof source.badge === 'number' && Number.isFinite(source.badge) ? Math.max(0, Math.round(source.badge)) : 0;
  return { counts, badge, rows };
}

// ---------------------------------------------------------------------------------------------------------
// The body of the sign-in prompt's "Not now"
// ---------------------------------------------------------------------------------------------------------

/** What `POST /me/signin-prompt/dismiss` takes. */
export const dismissPromptSchema = z.object({ method: z.enum(['pin', 'passkey']) });
