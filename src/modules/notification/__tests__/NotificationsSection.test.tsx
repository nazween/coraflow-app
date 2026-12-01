/**
 * The Notifications section through the harness: the list under Today / Yesterday / Earlier (Maldives days), the row, the
 * states (skeleton, empty, error, offline with the saved first page, forbidden), paging, and what a tap and the accessible
 * actions do.
 */
import React from 'react';
import { configure, fireEvent, screen, waitFor } from '@testing-library/react-native';

import { fakeManifest } from '@/lib/modules/testing';
import { resetNetMonitor } from '@/lib/net';
import { ThemeProvider } from '@/ui';
import { apiError, createFakeServer, renderWithApp, type FakeServer, type ScreenHarness } from '@/testing';

import { NotificationsSection } from '../components/NotificationsSection';
import notification from '../module';
import { NOW, installNotifications, minutesBefore, row, type NotificationBackend, type ServerRow } from '../testing/server';

configure({ asyncUtilTimeout: 8000 });

// Nothing goes to disk in these tests: a delayed write of one test's cache must not reach the next test.
const manifests = () => [{ ...notification, persist: false }, fakeManifest('exit_pass'), fakeManifest('feed')];

interface Opened {
  app: ScreenHarness;
  server: FakeServer;
  backend: NotificationBackend;
}

async function open(
  rows: readonly ServerRow[] | null,
  options: { server?: FakeServer; reduceMotion?: boolean; highlightId?: number | null } = {},
): Promise<Opened> {
  const server = options.server ?? createFakeServer();
  // `null`: the test has put its own routes on the server.
  const backend = rows === null ? { rows: [], reject: { read: false, readAll: false }, hold: null, holdList: null, unread: () => 0 } : installNotifications(server, rows, { pageSize: 25 });
  const app = await renderWithApp(
    <ThemeProvider reduceMotion={options.reduceMotion ?? true}>
      <NotificationsSection highlightId={options.highlightId} />
    </ThemeProvider>,
    { session: 'employee', server, manifests: manifests() },
  );
  return { app, server, backend };
}

beforeEach(() => {
  resetNetMonitor();
  jest.spyOn(Date, 'now').mockReturnValue(NOW);
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('the list', () => {
  it('groups by Maldives day: Today, Yesterday and Earlier, newest first inside each', async () => {
    await open([
      row({ id: 1, title: 'Today early', created_at: '2026-11-22T19:30:00Z' }), // 00:30 on the 23rd in the Maldives, still the 22nd in UTC
      row({ id: 2, title: 'Today late', created_at: minutesBefore(5) }),
      row({ id: 3, title: 'Yesterday', created_at: '2026-11-22T10:00:00Z' }),
      row({ id: 4, title: 'Last week', created_at: '2026-11-15T10:00:00Z' }),
    ]);

    await screen.findByText('Today early');
    const headings = screen.getAllByRole('header').map((heading) => heading.props.children);
    expect(headings).toEqual(['Today', 'Yesterday', 'Earlier']);

    const labels = screen.getAllByTestId(/^notification-row-\d+$/).map((entry) => entry.props.testID);
    expect(labels).toEqual(['notification-row-1', 'notification-row-2', 'notification-row-3', 'notification-row-4']);
  });

  it('draws an icon, the title, two lines of the message and the relative time; an unread row has a dot and the word Unread for VoiceOver', async () => {
    await open([
      row({ id: 7, type: 'exit_pass_approved', title: 'Exit pass approved', message: 'HR approved your pass.', created_at: minutesBefore(12) }),
      row({ id: 8, type: 'feed_post', title: 'A post', message: 'Read already.', read_at: minutesBefore(1), created_at: minutesBefore(130) }),
    ]);

    await screen.findByText('Exit pass approved');
    expect(screen.getByText('12 min ago')).toBeTruthy();
    expect(screen.getByText('HR approved your pass.').props.numberOfLines).toBe(2);
    // The dot is a picture: hidden from a screen reader, which hears the word Unread in the row's label instead.
    expect(screen.getByTestId('notification-dot-7', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.queryByTestId('notification-dot-8', { includeHiddenElements: true })).toBeNull();

    expect(screen.getByLabelText('Exit pass approved, HR approved your pass., 12 min ago, Unread')).toBeTruthy();
    expect(screen.getByLabelText('A post, Read already., 06:50')).toBeTruthy();
    // The type decides the picture: an exit pass gets the exit icon, a feed post the feed icon.
    expect(screen.getAllByTestId('icon-circle', { includeHiddenElements: true })).toHaveLength(2);
    expect(screen.getByTestId('icon-exit', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getByTestId('icon-feed', { includeHiddenElements: true })).toBeTruthy();
  });

  it('shows the swipe hint under the list', async () => {
    await open([row({ id: 1 })]);
    expect(await screen.findByText('Swipe left to mark read, right to open.')).toBeTruthy();
  });

  it('loads the next page from "Show earlier" and keeps each id once', async () => {
    const many = Array.from({ length: 30 }, (_, index) => row({ id: index + 1, title: `Row ${index + 1}`, created_at: minutesBefore(index + 1) }));
    const { server } = await open(many);

    await screen.findByText('Row 1');
    expect(screen.queryByText('Row 26')).toBeNull();
    expect(server.requests('GET /notifications')[0].query).toMatchObject({ limit: '25' });

    await fireEvent.press(screen.getByTestId('notifications-show-earlier'));

    expect(await screen.findByText('Row 30')).toBeTruthy();
    expect(screen.getAllByTestId(/^notification-row-\d+$/)).toHaveLength(30);
    expect(screen.queryByTestId('notifications-show-earlier')).toBeNull();
    expect(server.requests('GET /notifications')[1].query).toMatchObject({ cursor: '25' });
  });
});

describe('the states', () => {
  it('shows skeleton rows while the first page loads', async () => {
    const server = createFakeServer();
    server.get('/notifications', () => new Promise(() => undefined) as never);
    server.get('/inbox/counts', () => new Promise(() => undefined) as never);
    await open(null, { server });

    expect(await screen.findByTestId('notifications-skeleton')).toBeTruthy();
  });

  it('says "You\'re all caught up" for an empty list', async () => {
    await open([]);

    expect(await screen.findByText("You're all caught up")).toBeTruthy();
    expect(screen.getByTestId('notifications-empty')).toBeTruthy();
  });

  it('shows an error with "Try again" that asks again', async () => {
    const server = createFakeServer();
    const backend = installNotifications(server, [row({ id: 5, title: 'Back again' })]);
    server.failNext(apiError('server_error', 'Something went wrong.', 500), { match: 'GET /notifications', times: 1 });
    await open(backend.rows, { server });

    await screen.findByTestId('notifications-error');
    await fireEvent.press(screen.getByText('Try again'));

    expect(await screen.findByText('Back again')).toBeTruthy();
    expect(screen.queryByTestId('notifications-error')).toBeNull();
  });

  it('keeps the rows it has while a refresh fails (the global banner says offline)', async () => {
    const { app, server } = await open([row({ id: 5, title: 'Saved row' })]);
    await screen.findByText('Saved row');

    server.failNext(apiError('server_error', 'Something went wrong.', 500), { match: 'GET /notifications', times: 3 });
    await app.client.refetchQueries({ queryKey: ['notification', 'list'] });

    expect(screen.getByText('Saved row')).toBeTruthy();
    expect(screen.queryByTestId('notifications-error')).toBeNull();
  });

  it('shows the saved first page when the phone is offline', async () => {
    const { app } = await open([row({ id: 5, title: 'Saved row' })]);
    await screen.findByText('Saved row');

    await app.setOnline(false);

    expect(screen.getByText('Saved row')).toBeTruthy();
    expect(screen.queryByTestId('notifications-offline')).toBeNull();
  });

  it('says so, with "Try again", when it is offline and nothing is saved', async () => {
    const server = createFakeServer();
    installNotifications(server, [row()]);
    const app = await renderWithApp(
      <ThemeProvider reduceMotion>
        <NotificationsSection />
      </ThemeProvider>,
      { session: 'employee', server, manifests: manifests(), offline: true },
    );

    expect(await screen.findByTestId('notifications-offline')).toBeTruthy();
    expect(screen.getByText('Try again')).toBeTruthy();
    expect(app.server.requests('GET /notifications')).toHaveLength(0);
  });

  it('shows "no access" for a 403 and no rows', async () => {
    const server = createFakeServer();
    server.get('/notifications', apiError('forbidden', 'No.', 403));
    await open(null, { server });

    expect(await screen.findByTestId('notifications-forbidden')).toBeTruthy();
    expect(screen.queryByText('Try again')).toBeNull();
  });
});

describe('opening a row', () => {
  it('a tap marks it read and goes to its route', async () => {
    const { app, server } = await open([row({ id: 21, title: 'Pass approved', type: 'exit_pass_approved', route: '/m/feed/post/9' })]);
    await app.setOnline(true);
    await screen.findByText('Pass approved');
    expect(screen.getByTestId('notification-dot-21', { includeHiddenElements: true })).toBeTruthy();

    await fireEvent.press(screen.getByLabelText(/^Pass approved/));

    expect(app.router!.push).toHaveBeenCalledWith('/m/feed/post/9');
    await waitFor(() => expect(screen.queryByTestId('notification-dot-21', { includeHiddenElements: true })).toBeNull());
    await waitFor(() => expect(server.applied('POST /notifications/:id/read')).toHaveLength(1));
  });

  it('goes through the manifests\' links when there is a url and no route', async () => {
    const server = createFakeServer();
    installNotifications(server, [row({ id: 22, title: 'Home link', url: '/home', route: null })]);
    const app = await renderWithApp(
      <ThemeProvider reduceMotion>
        <NotificationsSection />
      </ThemeProvider>,
      {
        session: 'employee',
        server,
        manifests: [
          { ...notification, persist: false },
          fakeManifest('home', { entry: '/(tabs)/home', tab: { slot: 'home', component: () => null }, links: [{ web: '/home', app: () => '/(tabs)/home' }] }),
        ],
      },
    );
    await screen.findByText('Home link');

    await fireEvent.press(screen.getByLabelText(/^Home link/));

    expect(app.router!.navigate).toHaveBeenCalledWith('/(tabs)/home');
  });

  it('stays in the Inbox when the notification points at nothing else', async () => {
    const { app, server } = await open([row({ id: 23, title: 'Plain one', url: '/notifications', route: null })]);
    await screen.findByText('Plain one');

    await fireEvent.press(screen.getByLabelText(/^Plain one/));

    expect(app.router!.push).not.toHaveBeenCalled();
    expect(app.router!.navigate).not.toHaveBeenCalled();
    await waitFor(() => expect(server.applied('POST /notifications/:id/read')).toHaveLength(1));
  });

  it('says it cannot open a notification whose module is not installed, and still marks it read', async () => {
    const { app, server } = await open([row({ id: 24, title: 'Strange one', url: '/something-new', route: '/m/unknown_module/1' })]);
    await screen.findByText('Strange one');

    await fireEvent.press(screen.getByLabelText(/^Strange one/));

    expect(app.router!.push).not.toHaveBeenCalled();
    expect(await screen.findByText("That one can't be opened in the app.")).toBeTruthy();
    await waitFor(() => expect(server.applied('POST /notifications/:id/read')).toHaveLength(1));
  });

  it('a read row opens without sending a second read', async () => {
    const { app, server } = await open([row({ id: 25, title: 'Old one', read_at: minutesBefore(3), route: '/m/feed/post/1' })]);
    await screen.findByText('Old one');

    await fireEvent.press(screen.getByLabelText(/^Old one/));

    expect(app.router!.push).toHaveBeenCalledWith('/m/feed/post/1');
    await app.flush();
    expect(server.requests('POST /notifications/:id/read')).toHaveLength(0);
  });
});
