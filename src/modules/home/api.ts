/**
 * The calls of the Home module and the small pure mappers between what the server sends and what a component draws.
 * Every read goes through a zod mapper (`schemas.ts`), so a screen only ever sees the shapes `types.ts` declares.
 *
 *   getHome(profile?)            GET /home            the whole screen in one call
 *   getInboxCounts()             GET /inbox/counts    the number on the bell (the Inbox module owns the screen)
 *   dismissPrompt(method)        POST /me/signin-prompt/dismiss    "Not now" on the "Sign in faster" card
 *
 * Nothing here logs an answer: the answer carries names (room mates, the post's author).
 */
import { api, type ApiMeta } from '@/lib/api';
import { normalizeAppRoute } from '@/lib/links';
import { formatCount } from '@/ui';

import { dismissPromptSchema, parseHome, parseInboxCounts } from './schemas';
import type {
  HomeCard,
  HomeData,
  HomeInboxCounts,
  NeedsYouRow,
  QuickActionTileData,
  QuickActions,
  SigninPromptMethod,
  TileBadge,
} from './types';

/** The tiles drawn on Home: the first eight of the person's order, in two rows of four (the Edit sheet lists them all). */
export const QUICK_ACTION_LIMIT = 8;

// ---------------------------------------------------------------------------------------------------------
// Calls
// ---------------------------------------------------------------------------------------------------------

/**
 * GET /home. With `profile` the server lays the screen out as that profile ("Viewing as", Admin and Super Admin only);
 * without it the server picks the person's own. Every number is the signed-in person's own either way.
 */
export async function getHome(profile?: string | null, signal?: AbortSignal): Promise<{ data: HomeData; meta: ApiMeta }> {
  const { data, meta } = await api.get<unknown>('/home', { query: profile ? { as: profile } : undefined, signal });
  return { data: parseHome(data), meta };
}

/**
 * GET /inbox/counts: `{counts, badge, rows}`. The answer is handed on as the server sent it, not trimmed: the query holds it
 * under `['notification', 'counts']`, the one cache entry that the Inbox tab badge and the Inbox screen read as well, and
 * their rows need every field. Home reads it through `selectInboxCounts`.
 */
export function getInboxCounts(signal?: AbortSignal): Promise<{ data: unknown; meta: ApiMeta }> {
  return api.get<unknown>('/inbox/counts', { signal });
}

/** What Home reads of the cached counts answer: the numbers, the badge and the key and count of each row. Never throws. */
export function selectInboxCounts(page: { data: unknown }): HomeInboxCounts {
  return parseInboxCounts(page.data);
}

/** POST /me/signin-prompt/dismiss {method}: the "Sign in faster" card is not shown again for that method (204). */
export async function dismissPrompt(method: SigninPromptMethod): Promise<void> {
  await api.post('/me/signin-prompt/dismiss', dismissPromptSchema.parse({ method }));
}

// ---------------------------------------------------------------------------------------------------------
// Where things go
// ---------------------------------------------------------------------------------------------------------

/** What the screen asks about the installed modules. A registry answers it; a test passes a plain function. */
export type IsInstalled = (module: string) => boolean;

/** The module has an installed manifest. A row, card, shortcut or tile without one is hidden. */
export function isInstalledModule(has: IsInstalled, module: string): boolean {
  return module !== '' && has(module);
}

/** The route in plain form when it is one the app opens ("/m/<module>/..." or a tab), else null. */
export function routeOf(route: string | null | undefined): string | null {
  return typeof route === 'string' ? normalizeAppRoute(route) : null;
}

/** "Test Person" gives "Test". The server already sends the first name; this is for the cached `me` while loading. */
export function firstNameOf(full: string | null | undefined): string {
  const trimmed = (full ?? '').trim();
  return trimmed === '' ? '' : (trimmed.split(/\s+/)[0] ?? '');
}

// ---------------------------------------------------------------------------------------------------------
// Needs you
// ---------------------------------------------------------------------------------------------------------

/** The rows of "Needs you" whose module is installed. */
export function visibleNeedsYou(rows: readonly NeedsYouRow[], has: IsInstalled): NeedsYouRow[] {
  return rows.filter((row) => isInstalledModule(has, row.module));
}

// ---------------------------------------------------------------------------------------------------------
// Cards
// ---------------------------------------------------------------------------------------------------------

/** The cards whose module is installed. A zero stays; only a card that opens nothing installed goes. */
export function visibleCards(cards: readonly HomeCard[], has: IsInstalled): HomeCard[] {
  return cards.filter((card) => isInstalledModule(has, card.module));
}

/** What a `Widget` is given for a card's number. */
export interface CardLook {
  /** A number counts up; text is shown as written; undefined shows nothing (a card in state `error`). */
  value?: number | string;
  formatValue?: (value: number) => string;
  unit?: string;
  /** What a screen reader says for the value when the digits read badly ("number 3", "61 percent"). */
  spokenValue?: string;
}

/** `$412.50` as `{prefix: '$', decimals: 2, suffix: '', grouped: true}`; null for text that holds no number. */
interface NumberTemplate {
  prefix: string;
  decimals: number;
  suffix: string;
  /**
   * Whether thousands are written with commas. The server writes some counts as a bare `(string) $count` ("1234"), so a
   * number of 1,000 or more with no comma is drawn with none; below 1,000 the two ways look the same.
   */
  grouped: boolean;
}

const NUMBER_IN_TEXT = /^(\D*?)(-?\d{1,3}(?:,\d{3})+|-?\d+)(?:\.(\d+))?(\D*)$/;

function templateOf(display: string, value: number): NumberTemplate | null {
  const match = NUMBER_IN_TEXT.exec(display.trim());
  if (!match) return null;
  return {
    prefix: match[1],
    decimals: match[3] === undefined ? 0 : match[3].length,
    suffix: match[4],
    grouped: match[2].includes(',') || Math.abs(value) < 1000,
  };
}

function renderTemplate(template: NumberTemplate, value: number): string {
  const digits = template.grouped ? formatCount(value, template.decimals) : value.toFixed(template.decimals);
  return `${template.prefix}${digits}${template.suffix}`;
}

/** "#3" is read "number 3" and "61%" "61 percent": a screen reader says "hash" and "per cent" in odd places. */
function spoken(display: string): string {
  return display.replace(/^#\s*/, 'number ').replace(/\s*%/g, ' percent');
}

/**
 * How a card draws its number. The count kinds (count, money, percent, rank) count up to their value, written as the
 * server writes `display` ("$412.50", "#3"), so the number on screen at the end is always the server's own text. When the
 * display does not match the value the card shows the server's text without counting (a rule the server broke is not
 * hidden). Text cards and cards in state `error` never count.
 */
export function cardLook(card: HomeCard): CardLook {
  if (card.state === 'error') return {};

  const display = card.display.trim();
  const counts = card.kind !== 'text' && typeof card.value === 'number' && Number.isFinite(card.value);
  if (counts) {
    const value = card.value as number;
    const template = templateOf(display, value);
    if (template && renderTemplate(template, value) === display) {
      // The card's own number writing (commas) is used only where it gives the server's text.
      const plain = template.prefix === '' && template.decimals === 0 && template.grouped;
      if (plain && template.suffix === '') return { value };
      if (plain && template.suffix === '%') return { value, unit: '%' };
      return { value, formatValue: (n) => renderTemplate(template, n), spokenValue: spoken(display) };
    }
  }

  const written = display !== '' ? display : card.value !== null ? String(card.value) : '';
  return written === '' ? {} : { value: written };
}

// ---------------------------------------------------------------------------------------------------------
// Quick actions
// ---------------------------------------------------------------------------------------------------------

export interface QuickActionLayout {
  /** The tiles drawn on Home, in order: at most `limit`, every one of an installed module. */
  shown: QuickActionTileData[];
  /** Every id of the order that is not drawn, so a reorder can send the whole list back. */
  rest: string[];
}

/**
 * The tiles of Home. The order comes from `quick_actions.order` of GET /home and nowhere else (not from `me`): the ids of
 * the order that have a tile first, then any tile the order does not name. A tile of a module that is not installed is
 * hidden, then the first `limit` are drawn.
 */
export function layoutQuickActions(quick: QuickActions, has: IsInstalled, limit = QUICK_ACTION_LIMIT): QuickActionLayout {
  const byId = new Map<string, QuickActionTileData>();
  for (const tile of quick.items) if (!byId.has(tile.id)) byId.set(tile.id, tile);

  const ordered: string[] = [];
  for (const id of quick.order) if (byId.has(id) && !ordered.includes(id)) ordered.push(id);
  for (const id of byId.keys()) if (!ordered.includes(id)) ordered.push(id);

  const drawable = ordered.map((id) => byId.get(id) as QuickActionTileData).filter((tile) => isInstalledModule(has, tile.module));
  const shown = drawable.slice(0, Math.max(0, limit));
  const shownIds = new Set(shown.map((tile) => tile.id));

  const rest: string[] = [];
  for (const id of [...quick.order, ...ordered]) if (!shownIds.has(id) && !rest.includes(id)) rest.push(id);
  return { shown, rest };
}

/** The whole order after a drag: the drawn tiles as dragged, then everything else in the order it already had. */
export function orderAfterDrag(draggedIds: readonly string[], rest: readonly string[]): string[] {
  const full: string[] = [];
  for (const id of [...draggedIds, ...rest]) if (!full.includes(id)) full.push(id);
  return full;
}

/** The number on a tile's corner: only a `count` badge is drawn; money, rank and text are spoken instead. */
export function tileBadgeCount(badge: TileBadge | null): number | undefined {
  if (badge === null || badge.kind !== 'count') return undefined;
  const value = Number(badge.display.replace(/,/g, ''));
  return Number.isFinite(value) ? value : undefined;
}

/** "Service Charge, $412.50": the tile's name and whatever its badge says, for a screen reader. */
export function tileLabel(tile: QuickActionTileData): string {
  const display = tile.badge?.display.trim() ?? '';
  return display === '' ? tile.label : `${tile.label}, ${display}`;
}

// ---------------------------------------------------------------------------------------------------------
// Freshness
// ---------------------------------------------------------------------------------------------------------

/**
 * Whether the Inbox counts and the "Needs you" rows disagree, as a short text that says how (so the same disagreement is
 * acted on once), or null when they agree.
 *
 * Two ways to disagree: a row's number differs from the count under the same key, or the counts name a waiting item the
 * rows do not have (never while previewing another layout, whose rows are filtered). Home asks for a fresh summary when
 * this is not null: an approval made on the website sends no notice until Wave B, so the counts are the early warning.
 */
export function needsYouMismatch(home: HomeData, counts: HomeInboxCounts): string | null {
  const differences: string[] = [];
  const known = new Set<string>();

  for (const row of home.needs_you) {
    if (row.key === '') continue;
    known.add(row.key);
    const now = counts.counts[row.key];
    if (typeof now === 'number' && now !== row.count) differences.push(`${row.key}:${row.count}>${now}`);
  }

  if (!home.previewing) {
    for (const row of counts.rows) {
      if (row.count > 0 && !known.has(row.key)) differences.push(`${row.key}:new>${row.count}`);
    }
  }

  return differences.length === 0 ? null : differences.sort().join('|');
}
