/**
 * The Inbox tab through the harness: the title and "Mark all read", the sections of the registry in order each under its title
 * and count, the Notifications section alone when it is the only one, and the pull to refresh.
 */
import React from 'react';
import { Text as NativeText } from 'react-native';
import { configure, screen, waitFor, within } from '@testing-library/react-native';

import { defineModule } from '@/lib/modules';
import { resetNetMonitor } from '@/lib/net';
import { ThemeProvider } from '@/ui';
import { createFakeServer, renderWithApp, type FakeServer, type ScreenHarness } from '@/testing';

import notification from '../module';
import { InboxScreen, isNearEnd, parseHighlight } from '../screens/InboxScreen';
import { NOW, installNotifications, minutesBefore, row, type NotificationBackend, type ServerRow } from '../testing/server';

configure({ asyncUtilTimeout: 8000 });

const SectionBody = ({ label }: { label: string }) => <NativeText>{label}</NativeText>;
const approvals = () => <SectionBody label="Approvals body" />;
const tasks = () => <SectionBody label="Tasks body" />;

/** Wave B's sections as stand-ins: a module with an inbox section, ahead of Notifications in the registry. */
const exitPass = defineModule({
  id: 'exit_pass',
  title: 'Exit passes',
  icon: 'exit',
  group: 'everyday',
  order: 20,
  entry: '/m/exit_pass',
  menuCap: 'exit_pass.menu',
  inbox: { title: 'Approvals', cap: 'exit_pass.approve', count: (c) => c.counts['exit_pass.pending'] ?? 0, component: approvals },
});
const task = defineModule({
  id: 'task',
  title: 'Tasks',
  icon: 'tasks',
  group: 'operations',
  order: 60,
  entry: '/m/task',
  menuCap: 'task.menu',
  inbox: { title: 'Tasks', cap: 'task.access', count: (c) => c.counts['task.open'] ?? 0, component: tasks },
});

const manifests = (...extra: ReturnType<typeof defineModule>[]) => [{ ...notification, persist: false }, ...extra];

interface Opened {
  app: ScreenHarness;
  server: FakeServer;
  backend: NotificationBackend;
}

async function open(
  rows: readonly ServerRow[],
  options: { manifests?: ReturnType<typeof manifests>; caps?: string[]; extraCounts?: Record<string, number>; extraBadge?: number; highlight?: string } = {},
): Promise<Opened> {
  const server = createFakeServer();
  const backend = installNotifications(server, rows, { extraCounts: options.extraCounts, extraBadge: options.extraBadge });
  const app = await renderWithApp(
    <ThemeProvider reduceMotion>
      <InboxScreen highlight={options.highlight} />
    </ThemeProvider>,
    { session: 'employee', caps: options.caps ?? ['notification.access'], server, manifests: options.manifests ?? manifests() },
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

describe('the screen', () => {
  it('has the large title "Inbox" and a "Mark all read" action', async () => {
    await open([row({ id: 1, title: 'First' })]);

    await screen.findByText('First');
    expect(screen.getAllByText('Inbox').length).toBeGreaterThan(0);
    expect(screen.getByLabelText('Mark all read')).toBeTruthy();
  });

  it('shows the Notifications section alone when it is the only module installed', async () => {
    await open([row({ id: 1, title: 'First' }), row({ id: 2, title: 'Second' })]);

    await screen.findByText('First');
    const sections = screen.getAllByTestId(/^inbox-section-/);
    expect(sections.map((section) => section.props.testID)).toEqual(['inbox-section-notification']);
    // The host draws the title and the count; the section draws only its rows.
    const section = within(screen.getByTestId('inbox-section-notification'));
    expect(section.getAllByRole('header')[0].props.children).toBe('Notifications');
    expect(section.getByText('2')).toBeTruthy();
  });

  it('draws every section of the registry in registry order, Notifications last, each under its title with its count', async () => {
    await open([row({ id: 1, title: 'First' })], {
      manifests: manifests(exitPass, task),
      caps: ['notification.access', 'exit_pass.approve', 'task.access'],
      extraCounts: { 'exit_pass.pending': 3, 'task.open': 2 },
      extraBadge: 5,
    });

    await screen.findByText('First');
    const sections = screen.getAllByTestId(/^inbox-section-/).map((section) => section.props.testID);
    expect(sections).toEqual(['inbox-section-exit_pass', 'inbox-section-task', 'inbox-section-notification']);

    const approvalsSection = within(screen.getByTestId('inbox-section-exit_pass'));
    expect(approvalsSection.getAllByRole('header')[0].props.children).toBe('Approvals');
    expect(approvalsSection.getByText('3')).toBeTruthy();
    expect(approvalsSection.getByText('Approvals body')).toBeTruthy();
    const tasksSection = within(screen.getByTestId('inbox-section-task'));
    expect(tasksSection.getByText('2')).toBeTruthy();
    // A component draws no second title or count.
    expect(screen.getAllByText('Approvals')).toHaveLength(1);
  });

  it('leaves out a section the person may not see', async () => {
    await open([row({ id: 1, title: 'First' })], {
      manifests: manifests(exitPass, task),
      caps: ['notification.access', 'task.access'],
      extraCounts: { 'task.open': 2 },
    });

    await screen.findByText('First');
    expect(screen.queryByTestId('inbox-section-exit_pass')).toBeNull();
    expect(screen.getByTestId('inbox-section-task')).toBeTruthy();
  });

  it('shows "no access" when the person may see no section at all', async () => {
    await open([row({ id: 1, title: 'First' })], { caps: [] });

    expect(await screen.findByTestId('inbox-forbidden')).toBeTruthy();
    expect(screen.queryByText('First')).toBeNull();
  });

  it('shows no count next to a section with nothing waiting', async () => {
    await open([row({ id: 1, title: 'Read one', read_at: minutesBefore(1) })]);

    await screen.findByText('Read one');
    const section = within(screen.getByTestId('inbox-section-notification'));
    expect(section.queryByText('0')).toBeNull();
  });
});

describe('pull to refresh', () => {
  it('asks again for the notifications, the counts and the other sections\' modules', async () => {
    const { app, server } = await open([row({ id: 1, title: 'First' })], {
      manifests: manifests(exitPass),
      caps: ['notification.access', 'exit_pass.approve'],
    });
    await screen.findByText('First');
    const before = {
      list: server.requests('GET /notifications').length,
      counts: server.requests('GET /inbox/counts').length,
    };

    const refresh = screen.getByTestId('screen-scroll').props.refreshControl.props.onRefresh as () => void;
    refresh();

    await waitFor(() => {
      expect(server.requests('GET /notifications').length).toBe(before.list + 1);
      expect(server.requests('GET /inbox/counts').length).toBe(before.counts + 1);
    });
    await app.flush();
  });
});

describe('the highlight parameter', () => {
  it('is read from a number or text and ignored when it is not a notification id', () => {
    expect(parseHighlight('42')).toBe(42);
    expect(parseHighlight(['42', '7'])).toBe(42);
    expect(parseHighlight(42)).toBe(42);
    expect(parseHighlight('0')).toBeNull();
    expect(parseHighlight('abc')).toBeNull();
    expect(parseHighlight('4 2')).toBeNull();
    expect(parseHighlight(undefined)).toBeNull();
    expect(parseHighlight(-3)).toBeNull();
  });
});


describe('near the end', () => {
  it('is true within half a screen of the end of the content, and false above that or before the content is measured', () => {
    // A phone 800 pt tall showing a 3000 pt page: the end is 'near' once the bottom edge is within 400 pt of it.
    expect(isNearEnd(0, 800, 3000)).toBe(false);
    expect(isNearEnd(1700, 800, 3000)).toBe(false);
    expect(isNearEnd(1800, 800, 3000)).toBe(true);
    expect(isNearEnd(2200, 800, 3000)).toBe(true);
    expect(isNearEnd(0, 800, 600)).toBe(true);
    expect(isNearEnd(0, 800, 0)).toBe(false);
    expect(isNearEnd(0, 0, 3000)).toBe(false);
  });
});
