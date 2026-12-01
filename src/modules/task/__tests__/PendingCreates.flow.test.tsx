/**
 * A task that is still on the phone (acceptance 6, "create and edit queued"): it shows as a "Sending" row at the top of "By me" at
 * once, and when the server refuses it, as a "Not sent" row with the server's sentence that reopens the form and can be dismissed.
 */
import React from 'react';
import { AccessibilityInfo } from 'react-native';
import { configure, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { validationFailed } from '@/testing';
import { resetToasts } from '@/ui/overlays/toast';

import { createEntry } from '../api';
import { resetOutboxState } from '../outbox';
import { resetRejections } from '../rejections';
import { TasksScreen } from '../screens/TasksScreen';
import { openScreen } from '../testing/open';
import { OTHER, byMe } from '../testing/portal';

// A loaded machine (many test runs at once) can be slow to settle an animation or a request: wait longer than the default second.
configure({ asyncUtilTimeout: 15000 });

// eslint-disable-next-line @typescript-eslint/no-require-imports
const rendererProxy = require('react-native/Libraries/ReactNative/RendererProxy');

beforeEach(() => {
  resetNetMonitor();
  resetToasts();
  resetOutboxState();
  resetRejections();
  jest.spyOn(rendererProxy, 'findNodeHandle').mockImplementation((node: unknown) => (node ? 7 : null));
  jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
});
afterEach(() => {
  jest.restoreAllMocks();
});

const VALUES = {
  title: 'Wash the pans',
  assign_to: OTHER.staff_id,
  start_date: '2026-11-20',
  due_date: '2026-11-24',
  priority: 'High' as const,
  notes: '',
};

const PENDING = /^task-pending-[0-9a-f-]{36}$/;

describe('a task on its way', () => {
  it('is a "Sending" row at the top of By me, and says it will go by itself while the phone has no connection', async () => {
    const { app, server } = await openScreen(<TasksScreen tab="by_me" />, { portal: { tasks: [byMe(3, { title: 'Count the glassware' })] } });
    await screen.findByTestId('task-row-3');
    await app.setOnline(false);
    await app.outbox().enqueue(createEntry(VALUES));

    const row = await screen.findByTestId(PENDING);
    expect(within(row).getByText('Wash the pans')).toBeTruthy();
    expect(within(screen.getByTestId(`${row.props.testID}-status`)).getByText('Sending')).toBeTruthy();
    expect(screen.getByText('Waiting for a connection. It will go by itself.')).toBeTruthy();
    expect(server.requests('POST /tasks')).toHaveLength(0);

    await app.setOnline(true);
    await waitFor(() => expect(server.applied('POST /tasks')).toHaveLength(1), { timeout: 20_000 });
    await waitFor(() => expect(screen.queryByTestId(PENDING)).toBeNull());
  }, 40_000);

  it('is not shown on To me or History, only where the person gave it out', async () => {
    const { app } = await openScreen(<TasksScreen />);
    await screen.findByText('Nothing to do');
    await app.setOnline(false);
    await app.outbox().enqueue(createEntry(VALUES));
    await waitFor(async () => expect(await app.outbox().list({ module: 'task' })).toHaveLength(1));
    expect(screen.queryByTestId(PENDING)).toBeNull();
    await fireEvent.press(screen.getByRole('radio', { name: /^By me/ }));
    expect(await screen.findByTestId(PENDING)).toBeTruthy();
  });
});

describe('a task the server refused', () => {
  const refused = () =>
    openScreen(<TasksScreen tab="by_me" />, {
      customize: (server) => server.post('/tasks', validationFailed({ assign_to: ['That person cannot be given a task.'] }, 'The portal did not accept it.'), { idempotency: 'required' }),
    });

  it('becomes a "Not sent" row with the server\'s sentence', async () => {
    const { app } = await refused();
    await screen.findByText("You haven't given out any open tasks");
    await app.outbox().enqueue(createEntry(VALUES));

    const row = await screen.findByTestId(PENDING, {}, { timeout: 20_000 });
    expect(await within(screen.getByTestId(`${row.props.testID}-status`)).findByText('Not sent')).toBeTruthy();
    expect(screen.getByTestId(`${row.props.testID}-message`).props.children).toBe('The portal did not accept it.');
  }, 40_000);

  it('reopens the form with its values when pressed', async () => {
    const { app } = await refused();
    await screen.findByText("You haven't given out any open tasks");
    const id = await app.outbox().enqueue(createEntry(VALUES));
    await screen.findByText('Not sent', {}, { timeout: 20_000 });

    await fireEvent.press(screen.getByRole('button', { name: /not sent/i }));
    expect(app.router?.push).toHaveBeenCalledWith(`/m/task/new?retry=${id}`);
  }, 40_000);

  it('is forgotten with Dismiss', async () => {
    const { app } = await refused();
    await screen.findByText("You haven't given out any open tasks");
    await app.outbox().enqueue(createEntry(VALUES));
    await screen.findByText('Not sent', {}, { timeout: 20_000 });

    await fireEvent.press(screen.getByRole('button', { name: 'Dismiss' }));
    await waitFor(() => expect(screen.queryByTestId(PENDING)).toBeNull());
    expect(await app.outbox().list({ module: 'task' })).toHaveLength(0);
  }, 40_000);
});
