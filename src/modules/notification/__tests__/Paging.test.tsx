/**
 * Paging and the row a push pointed at, through the Inbox screen: the next page loads when the end of the content comes near
 * (and from "Show earlier"), and `?highlight=<id>` finds the row (asking again, then paging on), scrolls it into view and
 * highlights it once.
 */
import React from 'react';
import { act, configure, fireEvent, screen, waitFor } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { ThemeProvider } from '@/ui';
import { createFakeServer, ok, renderWithApp, type FakeServer, type ScreenHarness } from '@/testing';

import { resetIconBadgeMemo } from '../badge';
import { HIGHLIGHT_MAX_PAGES, HIGHLIGHT_MS } from '../components/NotificationsSection';
import notification from '../module';
import { resetNotificationOutboxState } from '../outbox';
import { InboxScreen } from '../screens/InboxScreen';
import * as scroll from '../screens/scroll';
import { installNotifications, minutesBefore, row, type NotificationBackend, type ServerRow } from '../testing/server';

jest.mock('../screens/scroll', () => ({ ...jest.requireActual('../screens/scroll'), revealInScroll: jest.fn() }));

configure({ asyncUtilTimeout: 8000 });

const hidden = { includeHiddenElements: true } as const;
const reveal = scroll.revealInScroll as jest.Mock;
const highlightOf = (id: number) => screen.queryByTestId(`notification-swipe-row-${id}-highlight`, hidden);

/** `count` unread rows, ids 1..count, newest first. */
const rows = (count: number): ServerRow[] =>
  Array.from({ length: count }, (_, index) => row({ id: index + 1, title: `Row ${index + 1}`, created_at: minutesBefore(index + 1) }));

interface Opened {
  app: ScreenHarness;
  server: FakeServer;
  backend: NotificationBackend;
}

async function open(initial: readonly ServerRow[], highlight?: string): Promise<Opened> {
  const server = createFakeServer();
  const backend = installNotifications(server, initial);
  const app = await renderWithApp(
    <ThemeProvider reduceMotion>
      <InboxScreen highlight={highlight} />
    </ThemeProvider>,
    { session: 'employee', caps: ['notification.access'], server, manifests: [{ ...notification, persist: false }] },
  );
  return { app, server, backend };
}

beforeEach(() => {
  resetNetMonitor();
  resetIconBadgeMemo();
  resetNotificationOutboxState();
});

describe('paging near the end', () => {
  it('loads the next page when the screen is scrolled near the end of the content', async () => {
    const { server } = await open(rows(60));
    await screen.findByText('Row 1');
    expect(server.requests('GET /notifications')).toHaveLength(1);

    // The content is measured (3000 pt); the screen is 1334 pt tall; the first scroll leaves the end far away.
    await fireEvent(screen.getByTestId('inbox-content'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 390, height: 3000 } } });
    await fireEvent.scroll(screen.getByTestId('screen-scroll'), { nativeEvent: { contentOffset: { x: 0, y: 100 } } });
    expect(server.requests('GET /notifications')).toHaveLength(1);

    await fireEvent.scroll(screen.getByTestId('screen-scroll'), { nativeEvent: { contentOffset: { x: 0, y: 2000 } } });

    expect(await screen.findByText('Row 30')).toBeTruthy();
    expect(server.requests('GET /notifications')[1].query).toMatchObject({ cursor: '25' });
  });
});

describe('the row a push pointed at', () => {
  beforeEach(() => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
    reveal.mockClear();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('is scrolled into view and highlighted once, then the highlight goes', async () => {
    const { app } = await open(rows(10), '4');

    await screen.findByText('Row 4');
    await waitFor(() => expect(highlightOf(4)).toBeTruthy());
    expect(highlightOf(3)).toBeNull();
    expect(reveal).toHaveBeenCalledTimes(1);
    expect(reveal.mock.calls[0][0].element).toBeTruthy();

    await act(async () => {
      await jest.advanceTimersByTimeAsync(HIGHLIGHT_MS + 800);
    });
    expect(highlightOf(4)).toBeNull();

    // Nothing brings it back while the screen stays as it is.
    await app.flush();
    await act(async () => {
      await jest.advanceTimersByTimeAsync(HIGHLIGHT_MS * 2);
    });
    expect(highlightOf(4)).toBeNull();
    expect(reveal).toHaveBeenCalledTimes(1);
  });

  it('asks for the list again when the row is not in it yet (a new notification), then highlights it', async () => {
    // The list the person last saw was read before the notification arrived: the first read lacks it, the second has it.
    const server = createFakeServer();
    installNotifications(server, rows(5));
    const old = rows(5);
    const arrived = [row({ id: 99, title: 'Just arrived', created_at: minutesBefore(0) }), ...old];
    let reads = 0;
    server.get('/notifications', () => {
      reads += 1;
      return ok(reads === 1 ? old : arrived, { next_cursor: null, has_more: false, unread_count: reads === 1 ? 5 : 6 });
    });
    await renderWithApp(
      <ThemeProvider reduceMotion>
        <InboxScreen highlight="99" />
      </ThemeProvider>,
      { session: 'employee', caps: ['notification.access'], server, manifests: [{ ...notification, persist: false }] },
    );

    expect(await screen.findByText('Just arrived')).toBeTruthy();
    await waitFor(() => expect(highlightOf(99)).toBeTruthy());
    expect(server.requests('GET /notifications')).toHaveLength(2);
    expect(reveal).toHaveBeenCalledTimes(1);
  });

  it('pages on until it finds the row when it is further down', async () => {
    const { server } = await open(rows(70), '60');

    expect(await screen.findByText('Row 60')).toBeTruthy();
    await waitFor(() => expect(highlightOf(60)).toBeTruthy());
    const cursors = server.requests('GET /notifications').map((request) => request.query.cursor ?? null);
    expect(cursors).toContain('50');
    expect(reveal).toHaveBeenCalledTimes(1);
  });

  it('stops looking when the pages run out and says nothing', async () => {
    const { server } = await open(rows(30), '777');
    await screen.findByText('Row 1');

    await act(async () => {
      await jest.advanceTimersByTimeAsync(500);
    });
    await waitFor(() => expect(server.requests('GET /notifications').length).toBeGreaterThanOrEqual(3));

    const calls = server.requests('GET /notifications').length;
    await act(async () => {
      await jest.advanceTimersByTimeAsync(2000);
    });
    expect(server.requests('GET /notifications')).toHaveLength(calls);
    expect(highlightOf(777)).toBeNull();
    expect(reveal).not.toHaveBeenCalled();
    expect(screen.queryByTestId('notifications-error')).toBeNull();
  });

  it('gives up after a few pages instead of loading the whole history', async () => {
    const { server } = await open(rows(HIGHLIGHT_MAX_PAGES * 25 + 50), '99999');
    await screen.findByText('Row 1');

    await act(async () => {
      await jest.advanceTimersByTimeAsync(3000);
    });

    expect(server.requests('GET /notifications').length).toBeLessThanOrEqual(HIGHLIGHT_MAX_PAGES + 3);
  });

  it('does nothing for a parameter that is not a notification id', async () => {
    await open(rows(5), 'not-a-number');
    await screen.findByText('Row 1');

    expect(screen.queryByTestId(/^notification-swipe-row-d+-highlight$/, hidden)).toBeNull();
    expect(reveal).not.toHaveBeenCalled();
  });
});
