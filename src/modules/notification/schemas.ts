/**
 * What the portal sends for notifications and the Inbox counts, checked with zod before a screen sees it (wave A plan 3.3).
 *
 *   GET /notifications?cursor&limit   items [{id, type, title, message, data, read_at, created_at, url, route}]
 *                                     meta {next_cursor, has_more, unread_count}
 *   GET /inbox/counts                 {counts: {"notification.unread": 3, ...}, badge, rows: [...]}
 *
 * The schemas are strict about what a row cannot be drawn without (an id, a title, a time) and kind about the rest. A row
 * that fails is dropped and the others stay: one odd notification must not empty the Inbox. Nothing here logs a title or
 * a message.
 */
import { z } from 'zod';

import type { InboxCounts, InboxRow } from '@/lib/modules';
import type { CursorPageMeta } from '@/lib/query';

const textOrNull = z.string().nullable().optional();

/** One notification as the server sends it. */
export const notificationSchema = z.object({
  id: z.number().int().positive(),
  type: z.string().nullable().optional(),
  title: z.string(),
  message: textOrNull,
  // The server promises only "array or null"; a list (or anything but a plain object) is kept as null, never a dropped row.
  data: z.unknown().optional(),
  read_at: textOrNull,
  created_at: z.string(),
  url: textOrNull,
  route: textOrNull,
});
export type NotificationAnswer = z.infer<typeof notificationSchema>;

/** The `meta` of the list: the paging keys and the person's unread number. */
export interface NotificationPageMeta extends CursorPageMeta {
  /** How many notifications the person has not read, on the server, whatever pages are loaded. */
  unread_count?: number;
}

/** A notification as the screens use it. */
export interface NotificationItem {
  id: number;
  /** The server's type, for example `exit_pass_approved`. Decides the icon only. */
  type: string;
  title: string;
  message: string | null;
  /** The stored payload. Not shown; kept for the link router. */
  data: Record<string, unknown> | null;
  /** ISO 8601 with offset, or null while unread. */
  readAt: string | null;
  createdAt: string;
  /** The web path the push carries ("/exitpass"), or null. */
  url: string | null;
  /** The app route for this notification ("/m/exit_pass/12"), or null when the server's route map does not know it. */
  route: string | null;
}

function plainObject(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function clean(text: string | null | undefined): string | null {
  if (typeof text !== 'string') return null;
  const trimmed = text.trim();
  return trimmed === '' ? null : trimmed;
}

/** Turns one row of the answer into a notification, or null when it cannot be drawn. */
export function parseNotification(raw: unknown): NotificationItem | null {
  const parsed = notificationSchema.safeParse(raw);
  if (!parsed.success) return null;
  const row = parsed.data;
  return {
    id: row.id,
    type: clean(row.type) ?? '',
    title: row.title.trim() === '' ? 'Notification' : row.title.trim(),
    message: clean(row.message),
    data: plainObject(row.data),
    readAt: clean(row.read_at),
    createdAt: row.created_at,
    url: clean(row.url),
    route: clean(row.route),
  };
}

/** The rows of a page, without the ones that cannot be drawn and without a row that is listed twice. */
export function parseNotifications(raw: unknown): NotificationItem[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<number>();
  const items: NotificationItem[] = [];
  for (const row of raw) {
    const item = parseNotification(row);
    if (item === null || seen.has(item.id)) continue;
    seen.add(item.id);
    items.push(item);
  }
  return items;
}

/** The meta of a page: the paging keys as the server sent them and a whole, never negative `unread_count`. */
export function parsePageMeta(raw: unknown): NotificationPageMeta {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return {};
  const meta = raw as Record<string, unknown>;
  const result: NotificationPageMeta = {};
  if (typeof meta.next_cursor === 'string' || typeof meta.next_cursor === 'number' || meta.next_cursor === null) {
    result.next_cursor = meta.next_cursor;
  }
  if (typeof meta.has_more === 'boolean') result.has_more = meta.has_more;
  if (typeof meta.unread_count === 'number' && Number.isFinite(meta.unread_count)) {
    result.unread_count = Math.max(0, Math.floor(meta.unread_count));
  }
  return result;
}

const rowSchema = z.object({
  title: z.string(),
  subtitle: textOrNull,
  icon: z.string().nullable().optional(),
  module: z.string(),
  route: z.string(),
  key: z.string().optional(),
  count: z.number().optional(),
});

/** The strict shape of GET /inbox/counts, for a check that wants to know the server's answer is exactly what the app expects. */
export const inboxCountsSchema = z.object({
  counts: z.record(z.string(), z.number()),
  badge: z.number(),
  rows: z.array(rowSchema),
});

const NO_COUNTS: InboxCounts = { counts: {}, badge: 0, rows: [] };

/** A whole number of at least 0, or 0 for anything else. */
function whole(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

/**
 * The Inbox counts from whatever the cache holds. It accepts the server's answer and an answer this function made
 * before, because the shell's tab badge reads the same cache entry with a reader of its own. Never throws.
 */
export function parseInboxCounts(raw: unknown): InboxCounts {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return NO_COUNTS;
  const answer = raw as Record<string, unknown>;

  const counts: Record<string, number> = {};
  if (typeof answer.counts === 'object' && answer.counts !== null && !Array.isArray(answer.counts)) {
    for (const [key, value] of Object.entries(answer.counts)) counts[key] = whole(value);
  }

  const rows: InboxRow[] = [];
  if (Array.isArray(answer.rows)) {
    for (const row of answer.rows) {
      const parsed = rowSchema.safeParse(row);
      if (!parsed.success) continue;
      const { title, subtitle, icon, module, route, key, count } = parsed.data;
      rows.push({
        title,
        subtitle: subtitle ?? null,
        icon: icon ?? 'circle-dash',
        module,
        route,
        ...(key !== undefined ? { key } : {}),
        ...(count !== undefined ? { count } : {}),
      });
    }
  }

  return { counts, badge: whole(answer.badge), rows };
}

/** The unread number of the counts, or undefined while the counts are not known. */
export function unreadOf(counts: InboxCounts | null | undefined, key: string): number | undefined {
  if (!counts) return undefined;
  const value = counts.counts[key];
  return typeof value === 'number' ? value : 0;
}
