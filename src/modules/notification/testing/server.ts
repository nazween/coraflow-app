/**
 * Test helpers of the Notification module (not shipped: only tests import this folder).
 *
 * `installNotifications(server, rows)` teaches the fake portal the four notification routes with state: the list pages by
 * cursor and reports the unread number, a read changes the row, read-all changes them all, and the counts follow. A test can
 * switch a write to a refusal (`reject`) or add Inbox counts of other modules (`extraCounts`).
 *
 * Everything is made up: no real people, ids or words.
 */
import { apiError, noContent, ok, type FakeServer } from '@/testing';

/** 09:00 on 23 Nov 2026 in the Maldives (UTC+5), the "now" of the tests that fix the clock. */
export const NOW = Date.parse('2026-11-23T04:00:00Z');

export interface ServerRow {
  id: number;
  type: string;
  title: string;
  message: string | null;
  data: Record<string, unknown> | null;
  read_at: string | null;
  created_at: string;
  url: string | null;
  route: string | null;
}

let counter = 0;

/** A notification row as the server sends it. Unread, made 10 minutes before `NOW`, pointing at the Inbox, unless said. */
export function row(overrides: Partial<ServerRow> = {}): ServerRow {
  counter += 1;
  const id = overrides.id ?? 1000 + counter;
  return {
    id,
    type: 'general',
    title: `Test notification ${id}`,
    message: `Message of notification ${id}`,
    data: {},
    read_at: null,
    created_at: new Date(NOW - 10 * 60_000).toISOString(),
    url: '/notifications',
    route: null,
    ...overrides,
  };
}

/** An ISO time `minutes` before `NOW`. */
export function minutesBefore(minutes: number): string {
  return new Date(NOW - minutes * 60_000).toISOString();
}

export interface InstallOptions {
  /** Rows per page when the request names no limit. */
  pageSize?: number;
  /** Counts of other modules in `GET /inbox/counts`, and the extra amount in its badge. */
  extraCounts?: Record<string, number>;
  extraBadge?: number;
}

export interface NotificationBackend {
  rows: ServerRow[];
  /** Make writes of this kind answer a refusal while the flag is on. */
  reject: { read: boolean; readAll: boolean };
  /** While set, a write waits for it before the server answers (the app shows its change at once, the answer comes later). */
  hold: Promise<void> | null;
  /** While set, `GET /notifications` waits for it before it answers (a list read that is on its way). */
  holdList: Promise<void> | null;
  unread(): number;
}

/** Installs the notification routes on a fake server. The rows are newest first, as the server sends them. */
export function installNotifications(server: FakeServer, initial: readonly ServerRow[], options: InstallOptions = {}): NotificationBackend {
  const backend: NotificationBackend = {
    rows: [...initial],
    reject: { read: false, readAll: false },
    hold: null,
    holdList: null,
    unread: () => backend.rows.filter((entry) => entry.read_at === null).length,
  };

  server.get('/notifications', async (request) => {
    if (backend.holdList) await backend.holdList;
    const limit = Number(request.query.limit ?? options.pageSize ?? 25);
    const start = request.query.cursor ? Number(request.query.cursor) : 0;
    const slice = backend.rows.slice(start, start + limit);
    const more = start + limit < backend.rows.length;
    return ok(slice, { next_cursor: more ? String(start + limit) : null, has_more: more, unread_count: backend.unread() });
  });

  server.get('/inbox/counts', () =>
    ok({
      counts: { 'notification.unread': backend.unread(), ...(options.extraCounts ?? {}) },
      badge: backend.unread() + (options.extraBadge ?? 0),
      rows: [],
    }),
  );

  server.post('/notifications/read-all', async () => {
    if (backend.hold) await backend.hold;
    if (backend.reject.readAll) return apiError('conflict', 'Not now.', 409);
    const unread = backend.unread();
    const readAt = new Date(NOW).toISOString();
    for (const entry of backend.rows) entry.read_at ??= readAt;
    return ok({ updated: unread });
  });

  server.post('/notifications/:id/read', async (request) => {
    if (backend.hold) await backend.hold;
    if (backend.reject.read) return apiError('not_found', 'That notification could not be found.', 404);
    const found = backend.rows.find((entry) => entry.id === Number(request.params.id));
    if (!found) return apiError('not_found', 'That notification could not be found.', 404);
    found.read_at ??= new Date(NOW).toISOString();
    return noContent();
  });

  return backend;
}
