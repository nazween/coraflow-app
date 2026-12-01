/**
 * The Home screen through the harness: one render per layout fixture (admin, hod, employee, security), what is hidden when
 * a module is not installed, the cards (count-up, money, rank, text, a zero, a failed card), and the states of the screen
 * (loading, offline with a cached answer, an error with nothing cached, forbidden), with the accessibility of the cards.
 */
import React from 'react';
import { Dimensions, StyleSheet } from 'react-native';
import { QueryClient } from '@tanstack/react-query';
import { act, configure, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { fakeManifest } from '@/lib/modules/testing';
import { resetNetMonitor } from '@/lib/net';
import { ThemeProvider } from '@/ui';
import { colorsFor, skyFor, skyPalettes } from '@/ui/theme';
import { getAnimatedStyle } from 'react-native-reanimated';
import { apiError, createFakeServer, meFixture, ok, renderWithApp, type FakeServer, type RoleName } from '@/testing';
import type { Me } from '@/lib/auth';

import { homeSummaryKey } from '../keys';
import { HomeScreen } from '../screens/HomeScreen';
import { PULL_REVEAL, SCENE_RISE } from '../components/pullGeometry';
import { parseHome } from '../schemas';

import admin from './fixtures/home-admin.json';
import employee from './fixtures/home-employee.json';
import hod from './fixtures/home-hod.json';
import security from './fixtures/home-security.json';

type Loose = Record<string, any>;
const clone = (value: unknown): Loose => JSON.parse(JSON.stringify(value)) as Loose;

/** The titles the screen reads for "Opens <title>". */
const TITLES: Record<string, string> = {
  exit_pass: 'Exit passes',
  wifi: 'WiFi access',
  employee: 'Employees',
  task: 'Tasks',
  city_ledger: 'City Ledger',
  ta_mentions: 'TripAdvisor',
  my_room: 'My Room',
  service_charge: 'Service Charge',
  league: 'National League',
  activity: 'Activities',
  feed: 'Feed',
  hk: 'Housekeeping',
  freedom_menu: 'Freedom Menu',
  buggy: 'Buggy',
};

// Home and the Inbox counts are kept off the disk here: a delayed write of one test's cache must not reach the next test.
const NO_DISK = [fakeManifest('home', { persist: false }), fakeManifest('notification', { persist: false })];

const manifestsFor = (ids: readonly string[] = Object.keys(TITLES)) => [
  ...NO_DISK,
  ...ids.map((id) => fakeManifest(id, { title: TITLES[id] ?? id })),
];

interface OpenOptions {
  session?: RoleName | Me;
  modules?: readonly string[];
  counts?: unknown;
  /** Wrap the screen: Reduce Motion, a different text size, a navigator. */
  wrap?: (ui: React.ReactElement) => React.ReactElement;
  server?: FakeServer;
  props?: React.ComponentProps<typeof HomeScreen>;
}

async function openHome(answer: unknown, options: OpenOptions = {}) {
  const server = options.server ?? createFakeServer();
  if (answer !== undefined) server.get('/home', ok(answer));
  server.get('/inbox/counts', ok(options.counts ?? { counts: {}, badge: 0, rows: [] }));
  const ui = <HomeScreen {...options.props} />;
  const app = await renderWithApp(options.wrap ? options.wrap(ui) : ui, {
    session: options.session ?? 'admin',
    server,
    manifests: manifestsFor(options.modules),
  });
  return { app, server };
}

const still = (ui: React.ReactElement) => <ThemeProvider reduceMotion>{ui}</ThemeProvider>;

// The machine runs many suites at once: give a screen that waits for the fake server room.
configure({ asyncUtilTimeout: 8000 });

beforeEach(() => {
  resetNetMonitor();
});

describe('the admin layout', () => {
  it('draws the greeting, the bell, Needs you, the cards, the shortcuts, the quick actions and the feed, in that order', async () => {
    await openHome(admin, { counts: { counts: { 'exit_pass.pending': 14, 'wifi.device_requests': 3 }, badge: 17, rows: [] }, wrap: still });

    expect(await screen.findByText('14 exit passes waiting')).toBeTruthy();

    // The sky: the date, "Good <part of day>, <first name>" and the role line.
    expect(screen.getByText(/^Good (morning|afternoon|evening),\s+Test$/)).toBeTruthy();
    expect(screen.getByText('Admin · Resort-wide')).toBeTruthy();
    expect(screen.getByText(/^(Sunday|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday), \d{1,2} [A-Z][a-z]+$/)).toBeTruthy();

    // The bell carries the Inbox badge and goes to the Inbox.
    expect(screen.getByRole('button', { name: 'Inbox, 17 waiting' })).toBeTruthy();
    expect(within(screen.getByTestId('home-bell')).getByText('17', { includeHiddenElements: true })).toBeTruthy();

    // Needs you: two rows with their counts.
    expect(screen.getByText('Needs you')).toBeTruthy();
    expect(screen.getAllByTestId('needs-you-row')).toHaveLength(2);
    expect(screen.getByText('Across 6 departments')).toBeTruthy();
    expect(screen.getByText('3 WiFi device requests')).toBeTruthy();

    // The cards, under the server's title, with the time of the numbers.
    expect(screen.getByText('Resort today')).toBeTruthy();
    expect(screen.getByText('as of 09:41')).toBeTruthy();
    for (const id of ['employees', 'my_tasks', 'city_ledger', 'reviews']) expect(screen.getByTestId(`home-card-${id}`)).toBeTruthy();

    // Shortcuts, quick actions, feed.
    expect(screen.getByRole('button', { name: 'Security check' })).toBeTruthy();
    expect(screen.getByRole('button', { name: "Today's departures" })).toBeTruthy();
    expect(screen.getByText('Quick actions')).toBeTruthy();
    expect(screen.getByText('From the feed')).toBeTruthy();
    expect(screen.getByText('Test Author')).toBeTruthy();
  });

  it('puts the sections in the order of the plan', async () => {
    await openHome(admin, { wrap: still });
    await screen.findByText('14 exit passes waiting');

    // getAllByTestId answers in the order of the tree, which is the order on screen.
    const sections = screen.getAllByTestId(/^home-(needs-you|cards|shortcuts|quick-actions|prompt|room-captain|feed)$/);

    expect(sections.map((section) => section.props.testID)).toEqual([
      'home-needs-you',
      'home-cards',
      'home-shortcuts',
      'home-quick-actions',
      'home-feed',
    ]);
  });

  it('does not draw the proposed group itself: that belongs to the Admin Home task', async () => {
    await openHome(admin, { wrap: still });
    await screen.findByText('14 exit passes waiting');

    expect(screen.queryByText(/Proposed/)).toBeNull();
    expect(screen.queryByTestId('home-card-housekeeping')).toBeNull();
    expect(screen.queryByTestId('home-card-ledger_alerts')).toBeNull();
  });

  it('draws the quick-action tiles the server listed, in the server\'s order, with a count and a spoken amount', async () => {
    await openHome(admin, { wrap: still });
    await screen.findByText('14 exit passes waiting');

    const grid = screen.getByTestId('quick-action-grid');
    const tiles = within(grid).getAllByRole('button');
    expect(tiles.map((tile) => tile.props.accessibilityLabel)).toEqual([
      'WiFi code',
      'My Room',
      'Service Charge, $412.50',
      'Freedom Menu',
      'City Ledger, $51.20',
      'Create Exit Pass',
      'Exit Passes',
      'Pending Approval, 14',
    ]);
  });
});

describe('the order of the quick actions', () => {
  it('comes from GET /home only: another order in the cached me does not change the grid', async () => {
    const me = meFixture('admin', { quick_actions: ['tasks', 'buggy', 'pending_approval', 'wifi'] });
    await openHome(admin, { session: me, wrap: still });
    await screen.findByText('14 exit passes waiting');

    const labels = within(screen.getByTestId('quick-action-grid'))
      .getAllByRole('button')
      .map((tile) => tile.props.accessibilityLabel);
    expect(labels.slice(0, 3)).toEqual(['WiFi code', 'My Room', 'Service Charge, $412.50']);
    expect(labels).not.toContain('Tasks, 5');
  });

  it('follows a new order when GET /home gives one', async () => {
    const answer = clone(admin);
    answer.quick_actions.order = ['buggy', 'wifi'];
    answer.quick_actions.items = answer.quick_actions.items.filter((tile: { id: string }) => ['buggy', 'wifi'].includes(tile.id));
    await openHome(answer, { wrap: still });
    await screen.findByText('14 exit passes waiting');

    const labels = within(screen.getByTestId('quick-action-grid'))
      .getAllByRole('button')
      .map((tile) => tile.props.accessibilityLabel);
    expect(labels).toEqual(['Buggy', 'WiFi code']);
  });
});

describe('the other layouts', () => {
  it('draws the hod layout: Needs you with names, "Your day" and six cards', async () => {
    await openHome(hod, { session: 'hod', wrap: still });

    expect(await screen.findByText('3 exit passes waiting')).toBeTruthy();
    expect(screen.getByText('Test One, Test Two, Test Three')).toBeTruthy();
    expect(screen.getByText('Testa', { exact: false })).toBeTruthy();
    expect(screen.getByText('Your day')).toBeTruthy();
    expect(screen.getAllByTestId(/^home-card-/)).toHaveLength(6);
    expect(screen.getByText('Test Kitchen')).toBeTruthy();
    expect(screen.queryByTestId('home-shortcuts')).toBeNull();
  });

  it('draws the employee layout: no Needs you at all, the room captain card and the league card in words', async () => {
    await openHome(employee, { session: 'employee', wrap: still });

    expect(await screen.findByText('Semifinal')).toBeTruthy();
    expect(screen.queryByText('Needs you')).toBeNull();
    expect(screen.queryByTestId('home-needs-you')).toBeNull();
    expect(screen.getByText('B-214')).toBeTruthy();
    expect(screen.getByText('Block B')).toBeTruthy();
    expect(screen.getByTestId('home-room-captain')).toBeTruthy();
  });

  it('draws the security layout: the departures row and both shortcuts', async () => {
    await openHome(security, { session: 'security', wrap: still });

    expect(await screen.findByText('9 departures to check today')).toBeTruthy();
    expect(screen.getByText('Next: seaplane 14:00, 3 staff')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Security check' })).toBeTruthy();
    expect(screen.getByRole('button', { name: "Today's departures" })).toBeTruthy();
    // The proposed Departures card is not this screen's to draw.
    expect(screen.queryByTestId('home-card-departures')).toBeNull();
  });
});

describe('what is not installed is hidden', () => {
  it('hides every row, card, shortcut and tile whose module has no manifest', async () => {
    // Only the Employees module is installed.
    await openHome(admin, { modules: ['employee'], wrap: still });

    expect(await screen.findByTestId('home-card-employees')).toBeTruthy();
    expect(screen.queryByTestId('home-card-my_tasks')).toBeNull();
    expect(screen.queryByTestId('home-card-city_ledger')).toBeNull();
    expect(screen.queryByTestId('home-card-reviews')).toBeNull();
    expect(screen.queryByText('14 exit passes waiting')).toBeNull();
    expect(screen.queryByText('3 WiFi device requests')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Security check' })).toBeNull();
    expect(screen.queryByTestId('home-quick-actions')).toBeNull();
  });

  it('does not claim that nothing is waiting when the server listed rows that this build cannot open', async () => {
    await openHome(admin, { modules: ['employee'], wrap: still });
    await screen.findByTestId('home-card-employees');

    expect(screen.queryByTestId('home-needs-you')).toBeNull();
    expect(screen.queryByText('Nothing is waiting on you')).toBeNull();
  });

  it('keeps a row, card and tile of an installed module and hides the one next to it', async () => {
    await openHome(admin, { modules: ['exit_pass', 'employee', 'wifi'], wrap: still });

    expect(await screen.findByText('14 exit passes waiting')).toBeTruthy();
    expect(screen.getByTestId('home-card-employees')).toBeTruthy();
    expect(screen.queryByTestId('home-card-city_ledger')).toBeNull();

    const labels = within(screen.getByTestId('quick-action-grid'))
      .getAllByRole('button')
      .map((tile) => tile.props.accessibilityLabel);
    expect(labels).toEqual(['WiFi code', 'Create Exit Pass', 'Exit Passes', 'Pending Approval, 14']);
  });

  it('shows no cards section when none of its cards is installed', async () => {
    await openHome(admin, { modules: ['wifi'], wrap: still });
    await screen.findByText('3 WiFi device requests');

    expect(screen.queryByText('Resort today')).toBeNull();
    expect(screen.queryByTestId('home-cards')).toBeNull();
  });
});

describe('Needs you with nothing waiting', () => {
  it('says so, in a row that is not a button, for a person who can approve', async () => {
    const answer = clone(admin);
    answer.needs_you = [];
    await openHome(answer, { wrap: still });

    expect(await screen.findByText('Nothing is waiting on you')).toBeTruthy();
    expect(screen.getByText('New approvals show up here.')).toBeTruthy();
    expect(screen.queryAllByTestId('needs-you-row')).toHaveLength(0);
    expect(within(screen.getByTestId('needs-you-empty')).queryByRole('button')).toBeNull();
  });

  it('draws nothing for a person who cannot approve', async () => {
    const answer = clone(employee);
    answer.needs_you = [];
    answer.can_approve = false;
    await openHome(answer, { session: 'employee', wrap: still });
    await screen.findByTestId('home-cards');

    expect(screen.queryByText('Needs you')).toBeNull();
    expect(screen.queryByText('Nothing is waiting on you')).toBeNull();
  });
});

describe('the cards', () => {
  it('writes each kind as the server does, and reads one sentence to a screen reader', async () => {
    await openHome(admin, { wrap: still });
    await screen.findByText('14 exit passes waiting');

    // One button each, reading the label, the value, the caption and where it opens.
    expect(screen.getByRole('button', { name: 'Employees: 268, active staff. Opens Employees.' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'My tasks: 5, open · 1 urgent. Opens Tasks.' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'City ledger: $51.20, this period. Opens City Ledger.' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reviews: number 3, of 142 · TripAdvisor. Opens TripAdvisor.' })).toBeTruthy();

    // Under Reduce Motion the final value is there at once.
    const ledger = screen.getByTestId('home-card-city_ledger');
    expect(within(ledger).getByText('$51.20')).toBeTruthy();
    expect(within(screen.getByTestId('home-card-employees')).getByText('268')).toBeTruthy();
    expect(within(screen.getByTestId('home-card-reviews')).getByText('#3')).toBeTruthy();
  });

  it('shows a word as it is, not as a count', async () => {
    await openHome(employee, { session: 'employee', wrap: still });
    await screen.findByTestId('home-card-league');

    expect(within(screen.getByTestId('home-card-league')).getByText('Semifinal')).toBeTruthy();
    expect(within(screen.getByTestId('home-card-my_room')).getByText('B-214')).toBeTruthy();
  });

  it('keeps a zero, with its caption', async () => {
    await openHome(employee, { session: 'employee', wrap: still });
    const tasks = await screen.findByTestId('home-card-tasks');

    expect(within(tasks).getByText('0')).toBeTruthy();
    expect(within(tasks).getByText('nothing open')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Tasks: 0, nothing open. Opens Tasks.' })).toBeTruthy();
  });

  it('shows an en dash and "Couldn\'t load" for a card that failed, and reads that to a screen reader', async () => {
    const answer = clone(admin);
    Object.assign(answer.cards.items[1], { state: 'error', value: null, display: '–', caption: '' });
    await openHome(answer, { wrap: still });
    const failed = await screen.findByTestId('home-card-my_tasks');

    expect(within(failed).getByText('–')).toBeTruthy();
    expect(within(failed).getByText(/Couldn't load/)).toBeTruthy();
    expect(screen.getByRole('button', { name: "My tasks: couldn't load. Tap to try again." })).toBeTruthy();
    // The other cards are not affected.
    expect(within(screen.getByTestId('home-card-employees')).getByText('268')).toBeTruthy();
  });

  it('counts a number up when motion is allowed, and still reads only the final value', async () => {
    await openHome(admin);
    await screen.findByText('14 exit passes waiting');

    // The label never changes while the digits run.
    expect(screen.getByRole('button', { name: 'Employees: 268, active staff. Opens Employees.' })).toBeTruthy();
    await waitFor(() => expect(within(screen.getByTestId('home-card-employees')).getByText('268')).toBeTruthy(), { timeout: 3000 });
  });

  describe('the grid', () => {
    /** The phone's text size setting: the window's font scale (Jest's own default is 2). */
    const textSize = (fontScale: number) =>
      jest.spyOn(Dimensions, 'get').mockImplementation(() => ({ width: 393, height: 852, scale: 3, fontScale }));

    /** The width the grid gives the cell that holds a card. */
    function cellWidth(testID: string): unknown {
      let node = screen.getByTestId(testID).parent;
      while (node) {
        const style = StyleSheet.flatten(node.props.style);
        if (style && typeof style.width === 'string') return style.width;
        node = node.parent;
      }
      return undefined;
    }

    it('has two columns at a normal text size', async () => {
      textSize(1);
      await openHome(admin, { wrap: still });
      await screen.findByText('14 exit passes waiting');

      expect(cellWidth('home-card-employees')).toBe('50%');
    });

    it('falls to one column at the largest text sizes', async () => {
      textSize(1.6);
      await openHome(admin, { wrap: still });
      await screen.findByText('14 exit passes waiting');

      expect(cellWidth('home-card-employees')).toBe('100%');
    });
  });
});

describe('the greeting follows Maldives time', () => {
  /** Only the date moves: the timers and the harness keep running for real. */
  function atMaldives(iso: string) {
    jest.useFakeTimers({
      now: new Date(iso),
      doNotFake: [
        'setTimeout',
        'clearTimeout',
        'setInterval',
        'clearInterval',
        'setImmediate',
        'clearImmediate',
        'nextTick',
        'queueMicrotask',
        'requestAnimationFrame',
        'cancelAnimationFrame',
        'performance',
      ],
    });
  }
  afterEach(() => {
    jest.useRealTimers();
  });

  it.each([
    ['2026-11-22T01:30:00Z', 'Good morning', 'Sunday, 22 November'], // 06:30 in Maldives
    ['2026-11-22T08:00:00Z', 'Good afternoon', 'Sunday, 22 November'], // 13:00
    ['2026-11-22T14:00:00Z', 'Good evening', 'Sunday, 22 November'], // 19:00
    ['2026-11-22T20:00:00Z', 'Good evening', 'Monday, 23 November'], // 01:00 the next day, in Maldives
  ])('at %s says "%s" and "%s"', async (now, hello, date) => {
    atMaldives(now);
    await openHome(admin, { wrap: still });
    await screen.findByText('14 exit passes waiting');

    expect(screen.getByText(`${hello},\nTest`)).toBeTruthy();
    expect(screen.getByText(date)).toBeTruthy();
  });
});

describe('the states of the screen', () => {
  it('shows the real greeting, skeleton rows and placeholder cards while nothing has arrived', async () => {
    let release: (() => void) | undefined;
    const server = createFakeServer();
    server.get('/home', async () => {
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      return ok(admin);
    });
    await openHome(undefined, { server, wrap: still });

    // The name comes from the cached `me`; the role line is not known yet.
    expect(await screen.findByText(/^Good (morning|afternoon|evening),\s+Test$/)).toBeTruthy();
    expect(screen.queryByText('Admin · Resort-wide')).toBeNull();
    expect(screen.getByTestId('home-skeleton')).toBeTruthy();
    expect(screen.getByTestId('home-skeleton-rows')).toBeTruthy();
    expect(screen.getAllByTestId('home-card-placeholder').length).toBeGreaterThan(0);
    expect(screen.getByLabelText('Loading')).toBeTruthy();

    await act(async () => {
      release?.();
    });
    expect(await screen.findByText('14 exit passes waiting')).toBeTruthy();
    expect(screen.queryByTestId('home-skeleton')).toBeNull();
  });

  /** A screen whose first read waits, with a cache that already holds `seed` under the key of another profile. */
  async function loadingWith(seed: { profile: string; answer: unknown }) {
    let release: (() => void) | undefined;
    const server = createFakeServer();
    server.get('/home', async () => {
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      return ok(admin);
    });
    const seeded = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity, staleTime: 30_000 } } });
    seeded.setQueryData(homeSummaryKey(seed.profile), { data: parseHome(seed.answer), meta: {} });
    server.get('/inbox/counts', ok({ counts: {}, badge: 0, rows: [] }));
    await renderWithApp(still(<HomeScreen />), { session: 'admin', server, manifests: manifestsFor(), client: seeded });
    return () => act(async () => release?.());
  }

  it('shows the real labels in the placeholders when the same layout is cached under another key', async () => {
    // The person's own layout (not a preview) was cached under the key of an explicit profile.
    const finish = await loadingWith({ profile: 'hod', answer: hod });

    expect(await screen.findByText('My team')).toBeTruthy();
    expect(screen.getByText('Activities')).toBeTruthy();
    expect(screen.queryAllByTestId('home-card-placeholder')).toHaveLength(0);

    await finish();
    expect(await screen.findByText('14 exit passes waiting')).toBeTruthy();
  });

  it('does not borrow the labels of a preview of another layout', async () => {
    const preview = clone(hod);
    preview.previewing = true;
    const finish = await loadingWith({ profile: 'hod', answer: preview });

    expect(await screen.findByTestId('home-skeleton')).toBeTruthy();
    expect(screen.queryByText('My team')).toBeNull();
    expect(screen.getAllByTestId('home-card-placeholder').length).toBeGreaterThan(0);

    await finish();
    expect(await screen.findByText('14 exit passes waiting')).toBeTruthy();
  });

  it('shows "Couldn\'t load Home" with Try again when nothing is cached, and loads on the retry', async () => {
    const server = createFakeServer();
    server.get('/home', ok(admin));
    server.failNext(apiError('server_error', 'Something broke.', 500), { match: 'GET /home' });
    await openHome(undefined, { server, wrap: still });

    expect(await screen.findByText("Couldn't load Home")).toBeTruthy();
    expect(screen.getByTestId('home-error')).toBeTruthy();
    expect(screen.queryByText('Needs you')).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('14 exit passes waiting')).toBeTruthy();
    expect(screen.queryByTestId('home-error')).toBeNull();
  });

  it('shows the forbidden state, with no retry, when the server refuses Home', async () => {
    const server = createFakeServer();
    server.get('/home', apiError('forbidden', "You don't have access to this.", 403));
    await openHome(undefined, { server, wrap: still });

    expect(await screen.findByTestId('forbidden-state')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  it('keeps the cached screen, with "as of HH:MM", when the phone is offline and the read cannot run', async () => {
    const server = createFakeServer();
    server.get('/home', ok(admin));
    const { app } = await openHome(undefined, { server, wrap: still });
    await screen.findByText('14 exit passes waiting');

    await app.setOnline(false);
    await act(async () => {
      await app.client.invalidateQueries({ queryKey: ['home', 'summary'] });
    });

    expect(screen.getByText('14 exit passes waiting')).toBeTruthy();
    expect(screen.getByText('as of 09:41')).toBeTruthy();
    expect(screen.queryByTestId('home-error')).toBeNull();
    expect(screen.queryByTestId('home-skeleton')).toBeNull();
  });

  it('says it cannot load, not that it is loading for ever, when it starts offline with nothing cached', async () => {
    const server = createFakeServer();
    server.get('/home', ok(admin));
    server.get('/inbox/counts', ok({ counts: {}, badge: 0, rows: [] }));
    await renderWithApp(still(<HomeScreen />), { session: 'admin', server, manifests: manifestsFor(), offline: true });

    expect(await screen.findByTestId('home-offline-empty')).toBeTruthy();
    expect(screen.getByText("Couldn't load Home")).toBeTruthy();
    expect(screen.queryByTestId('home-skeleton')).toBeNull();
  });

  it('reads both the summary and the counts again on pull to refresh', async () => {
    const { server } = await openHome(admin, { wrap: still });
    await screen.findByText('14 exit passes waiting');
    expect(server.requests('GET /home')).toHaveLength(1);
    expect(server.requests('GET /inbox/counts')).toHaveLength(1);

    const { refreshControl } = screen.getByTestId('screen-scroll').props;
    await act(async () => {
      await refreshControl.props.onRefresh();
    });

    await waitFor(() => expect(server.requests('GET /home')).toHaveLength(2));
    expect(server.requests('GET /inbox/counts')).toHaveLength(2);
  });

  it('keeps showing the answer when a later read fails', async () => {
    const server = createFakeServer();
    server.get('/home', ok(admin));
    const { app } = await openHome(undefined, { server, wrap: still });
    await screen.findByText('14 exit passes waiting');

    server.failNext(apiError('server_error', 'Something broke.', 500), { match: 'GET /home' });
    await act(async () => {
      await app.client.invalidateQueries({ queryKey: ['home', 'summary'] });
    });

    expect(screen.getByText('14 exit passes waiting')).toBeTruthy();
    expect(screen.queryByTestId('home-error')).toBeNull();
  });
});

describe('the end of a shared phone\'s shift', () => {
  it('leaves room under the last section for the shell\'s End shift button', async () => {
    await openHome(security, { session: 'security', wrap: still });
    await screen.findByText('9 departures to check today');

    const style = JSON.stringify(screen.getByTestId('screen-scroll').props.contentContainerStyle);
    // 124 for the tab bar and 64 for the button above it.
    expect(style).toContain('"paddingBottom":188');
  });

  it('leaves only the tab bar\'s room on a personal phone', async () => {
    await openHome(admin, { wrap: still });
    await screen.findByText('14 exit passes waiting');

    expect(JSON.stringify(screen.getByTestId('screen-scroll').props.contentContainerStyle)).toContain('"paddingBottom":124');
  });
});

describe('pull to refresh: the sky fills the pulled-down space', () => {
  /** The top colour of the sky showing now. The skies are the same in both schemes. */
  const skyTop = () => skyPalettes(colorsFor('light'), 'light')[skyFor(new Date())].sky.colors[0];
  const hidden = { includeHiddenElements: true } as const;

  /** What the scroll view draws, in paint order. */
  function paintOrder(): string[] {
    const ids: string[] = [];
    const walk = (node: unknown) => {
      if (node === null || typeof node !== 'object') return;
      if (Array.isArray(node)) return node.forEach(walk);
      const item = node as { props?: { testID?: string }; children?: unknown[] | null };
      if (item.props?.testID) ids.push(item.props.testID);
      item.children?.forEach(walk);
    };
    walk(screen.toJSON());
    return ids;
  }

  it('is the own top colour of the hero, drawn first in the scrolled content so that the hero covers it', async () => {
    await openHome(admin, { wrap: still });
    await screen.findByText('14 exit passes waiting');

    expect(StyleSheet.flatten(screen.getByTestId('home-pull-fill', hidden).props.style).backgroundColor).toBe(skyTop());
    const ids = paintOrder();
    expect(ids.indexOf('screen-scroll')).toBeLessThan(ids.indexOf('home-pull-fill'));
    expect(ids.indexOf('home-pull-fill')).toBeLessThan(ids.indexOf('home-sky'));
  });

  it('is there while the answer is still to come, and when it cannot come', async () => {
    const server = createFakeServer();
    server.get('/home', ok(admin));
    server.get('/inbox/counts', ok({ counts: {}, badge: 0, rows: [] }));
    await renderWithApp(still(<HomeScreen />), { session: 'admin', server, manifests: manifestsFor(), offline: true });

    expect(await screen.findByTestId('home-offline-empty')).toBeTruthy();
    expect(StyleSheet.flatten(screen.getByTestId('home-pull-fill', hidden).props.style).backgroundColor).toBe(skyTop());
    // The pull still refreshes there: the error state is as pullable as the answer.
    expect(screen.getByTestId('screen-scroll').props.refreshControl.props.onRefresh).toBeInstanceOf(Function);
  });

  it('opens the scene as the page is pulled, with no sun or moon in it, and under Reduce Motion only fades it in', async () => {
    await openHome(admin, { wrap: still });
    await screen.findByText('14 exit passes waiting');

    // The scene of the time of day: one of the four, drawn inside the art layer and clear at rest.
    const scene = () => screen.getAllByTestId(/^home-pull-scene-(morning|midday|sunset|night)$/, hidden)[0];
    expect(screen.getAllByTestId(/^home-pull-scene-/, hidden)).toHaveLength(1);
    const lowered = () => (getAnimatedStyle(scene()) as { transform: { translateY?: number }[] }).transform.find((entry) => 'translateY' in entry)?.translateY;
    const shown = () => {
      const things = screen.queryAllByTestId(/^home-pull-(cloud|star)-\d+$/, hidden);
      return Math.max(...things.map((thing) => (getAnimatedStyle(thing) as { opacity: number }).opacity));
    };
    expect(screen.queryByTestId('home-pull-body', hidden)).toBeNull();
    expect(screen.queryByTestId('home-pull-anchor', hidden)).toBeNull();
    expect(screen.queryByTestId('home-pull-bloom', hidden)).toBeNull();
    expect(shown()).toBe(0);

    await fireEvent.scroll(screen.getByTestId('screen-scroll'), { nativeEvent: { contentOffset: { y: -PULL_REVEAL } } });
    await waitFor(() => expect(shown()).toBeGreaterThan(0.4));
    // Reduce Motion: it fades and does not rise.
    expect(lowered()).toBe(0);
    expect(SCENE_RISE).toBeGreaterThan(0);
  });

  it('keeps the control that starts the refresh, and shows it running until both reads are back', async () => {
    const { server } = await openHome(admin, { wrap: still });
    await screen.findByText('14 exit passes waiting');
    const control = () => screen.getByTestId('screen-scroll').props.refreshControl.props as { refreshing: boolean; onRefresh: () => void };
    expect(control().refreshing).toBe(false);

    await act(async () => {
      control().onRefresh();
    });
    await waitFor(() => expect(server.requests('GET /home')).toHaveLength(2));
    expect(server.requests('GET /inbox/counts')).toHaveLength(2);
    await waitFor(() => expect(control().refreshing).toBe(false));
  });
});
