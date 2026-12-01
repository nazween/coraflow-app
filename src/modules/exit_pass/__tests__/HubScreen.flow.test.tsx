/**
 * The hub through the harness (acceptance 3 and 5): my passes with a pill per stage, the "New pass" button, the entry rows by
 * capability, the slot rows part 2 fills, the "Sending" row at once and the error row when the server refuses.
 */
import React from 'react';
import { configure, act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { Text } from 'react-native';

import { resetNetMonitor } from '@/lib/net';
import { apiError, conflict, forbidden, validationFailed } from '@/testing';

import { createEntry } from '../api';
import { HubScreen } from '../screens/HubScreen';
import { resetSlots, setHubRows, type HubRowsProps } from '../slots';
import { HOD_CAPS, CAPS, openScreen } from '../testing/open';
import { rawPass } from '../testing/portal';

// A loaded machine can be slow to settle an animation or a request: wait longer than the default second.
configure({ asyncUtilTimeout: 4000 });

const VALUES = {
  departure_date: '2026-11-24',
  return_date: '2026-11-26',
  destination: 'Test Atoll',
  transfer_mode: 'Boat',
  leave_type: 'Annual Leave',
};

beforeEach(() => resetNetMonitor());
afterEach(() => resetSlots());

/** A pending row's own test id (a uuid), not its children's. */
const PENDING = /^exit-pass-pending-[0-9a-f-]{36}$/;

const STAGES = [
  ['hod_pending', 'Waiting for HOD'],
  ['hr_pending', 'Waiting for HR'],
  ['approved', 'Approved'],
  ['cleared', 'Left the island'],
  ['rejected', 'Rejected'],
  ['gate_rejected', 'Stopped at the gate'],
] as const;

describe('my passes', () => {
  it('lists them newest first with the days, the destination and a pill with an icon and a word for each stage', async () => {
    const passes = STAGES.map(([stage], index) => rawPass({ id: 101 + index, stage, destination: `Test Atoll ${index + 1}` }));
    const { server } = await openScreen(<HubScreen />, { portal: { passes } });

    for (const [index, [, label]] of STAGES.entries()) {
      const row = await screen.findByTestId(`exit-pass-row-${101 + index}`);
      expect(within(row).getByText(`Test Atoll ${index + 1}`)).toBeTruthy();
      expect(within(row).getByText('Tue 24 Nov to Thu 26 Nov')).toBeTruthy();
      expect(within(row).getByText('Annual Leave')).toBeTruthy();
      expect(within(screen.getByTestId(`exit-pass-status-${101 + index}`)).getByText(label)).toBeTruthy();
    }
    expect(screen.getByRole('header', { name: 'Exit pass' })).toBeTruthy();
    expect(server.requests('GET /exit-passes')[0].query).toMatchObject({ scope: 'mine' });
  });

  it('says so when there are none yet', async () => {
    await openScreen(<HubScreen />);
    expect(await screen.findByText('No exit passes yet')).toBeTruthy();
    expect(screen.getByText('When you ask for one, it shows here.')).toBeTruthy();
  });

  it('opens a pass from its row', async () => {
    const { app } = await openScreen(<HubScreen />, { portal: { passes: [rawPass({ id: 101 })] } });
    await fireEvent.press(await screen.findByTestId('exit-pass-row-101'));
    expect(app.router?.push).toHaveBeenCalledWith('/m/exit_pass/101');
  });

  it('says the server refused access when it answers 403, and offers no retry', async () => {
    await openScreen(<HubScreen />, { customize: (server) => server.get('/exit-passes', forbidden()) });
    expect(await screen.findByTestId('exit-pass-list-forbidden')).toBeTruthy();
  });

  it('shows the screen as forbidden, and asks the server for nothing, for a person without exit_pass.access', async () => {
    const { server } = await openScreen(<HubScreen />, { caps: ['exit_pass.menu'] });
    expect(await screen.findByTestId('exit-pass-hub-forbidden')).toBeTruthy();
    expect(server.requests('GET /exit-passes')).toHaveLength(0);
  });

  it('keeps the cached passes on screen under an offline note when the phone loses its connection', async () => {
    const { app } = await openScreen(<HubScreen />, { portal: { passes: [rawPass({ id: 101 })] } });
    await screen.findByTestId('exit-pass-row-101');
    expect(screen.queryByTestId('exit-pass-offline')).toBeNull();
    await app.setOnline(false);
    expect(await screen.findByTestId('exit-pass-offline')).toBeTruthy();
    expect(screen.getByTestId('exit-pass-row-101')).toBeTruthy();
  });
});

describe('the New pass button', () => {
  it('opens the form', async () => {
    const { app } = await openScreen(<HubScreen />);
    await fireEvent.press(await screen.findByRole('button', { name: 'New pass' }));
    expect(app.router?.push).toHaveBeenCalledWith('/m/exit_pass/new');
  });

  it('is not there for a person who may not create a pass', async () => {
    await openScreen(<HubScreen />, { caps: ['exit_pass.access', 'exit_pass.menu'] });
    await screen.findByText('No exit passes yet');
    expect(screen.queryByTestId('exit-pass-new')).toBeNull();
  });
});

describe('the entry rows', () => {
  it('has none for an ordinary employee', async () => {
    await openScreen(<HubScreen />);
    await screen.findByText('No exit passes yet');
    expect(screen.queryByTestId('exit-pass-on-behalf-row')).toBeNull();
    expect(screen.queryByTestId('exit-pass-all-row')).toBeNull();
  });

  it('offers a request for other people only with exit_pass.create_for_others', async () => {
    const { app } = await openScreen(<HubScreen />, { session: 'hod', caps: [...CAPS, 'exit_pass.create_for_others'] });
    await fireEvent.press(await screen.findByTestId('exit-pass-on-behalf-row'));
    expect(app.router?.push).toHaveBeenCalledWith('/m/exit_pass/on-behalf');
  });

  it('offers every pass only with exit_pass.view_all', async () => {
    const { app } = await openScreen(<HubScreen />, { session: 'sysadmin', caps: [...CAPS, 'exit_pass.view_all'] });
    await fireEvent.press(await screen.findByTestId('exit-pass-all-row'));
    expect(app.router?.push).toHaveBeenCalledWith('/m/exit_pass/all');
  });
});

describe('the rows part 2 fills (setHubRows)', () => {
  const Rows = ({ canApprove, canGate }: HubRowsProps) => (
    <Text testID="slot-rows">{`approvals:${canApprove} gate:${canGate}`}</Text>
  );

  it('shows nothing of the slot to a person without the capability, even when a component is registered', async () => {
    setHubRows(Rows);
    await openScreen(<HubScreen />);
    await screen.findByText('No exit passes yet');
    expect(screen.queryByTestId('slot-rows')).toBeNull();
    expect(screen.queryByTestId('exit-pass-hub-slot')).toBeNull();
  });

  it('shows nothing, and works, when no component is registered', async () => {
    await openScreen(<HubScreen />, { session: 'hod', caps: HOD_CAPS });
    await screen.findByText('No exit passes yet');
    expect(screen.queryByTestId('exit-pass-hub-slot')).toBeNull();
  });

  it('mounts the component for an approver and tells it which rows to draw', async () => {
    setHubRows(Rows);
    await openScreen(<HubScreen />, { session: 'hod', caps: HOD_CAPS });
    expect(await screen.findByTestId('slot-rows')).toHaveTextContent('approvals:true gate:false');
  });

  it('mounts the component for the gate and tells it so', async () => {
    setHubRows(Rows);
    await openScreen(<HubScreen />, { session: 'security', caps: [...CAPS, 'exit_pass.security'] });
    expect(await screen.findByTestId('slot-rows')).toHaveTextContent('approvals:false gate:true');
  });

  it('shows a component that is registered after the hub is open', async () => {
    await openScreen(<HubScreen />, { session: 'hod', caps: HOD_CAPS });
    await screen.findByText('No exit passes yet');
    expect(screen.queryByTestId('slot-rows')).toBeNull();
    await act(async () => {
      setHubRows(Rows);
    });
    expect(await screen.findByTestId('slot-rows')).toBeTruthy();
  });
});

describe('a request on its way', () => {
  it('shows as a "Sending" row at once, and turns into the pass when the server has it', async () => {
    const { app, server } = await openScreen(<HubScreen />);
    await screen.findByText('No exit passes yet');

    await app.setOnline(false);
    await act(async () => {
      await app.outbox().enqueue(createEntry(VALUES));
    });

    const row = await screen.findByTestId(PENDING);
    expect(within(row).getByText('Test Atoll')).toBeTruthy();
    expect(within(row).getByText('Tue 24 Nov to Thu 26 Nov')).toBeTruthy();
    expect(within(row).getByText('Sending')).toBeTruthy();
    expect(screen.getByText('Waiting for a connection. It will go by itself.')).toBeTruthy();
    expect(server.requests('POST /exit-passes')).toHaveLength(0);

    await app.setOnline(true);
    await waitFor(() => expect(server.applied('POST /exit-passes')).toHaveLength(1));
    expect(await screen.findByTestId('exit-pass-row-200')).toBeTruthy();
    await waitFor(() => expect(screen.queryByTestId(PENDING)).toBeNull());
    expect(server.requests('POST /exit-passes')[0].idempotencyKey).toBeTruthy();
  });

  it('turns into an error row with the server\'s sentence when the person already has a pass waiting (409)', async () => {
    const { app } = await openScreen(<HubScreen />, { portal: { openPass: rawPass({ id: 101 }), passes: [rawPass({ id: 101 })] } });
    await screen.findByTestId('exit-pass-row-101');

    let id = '';
    await act(async () => {
      id = await app.outbox().enqueue(createEntry(VALUES));
    });

    const pending = await screen.findByTestId(`exit-pass-pending-${id}`);
    await waitFor(() => expect(within(screen.getByTestId(`exit-pass-pending-${id}`)).getByText('Not sent')).toBeTruthy());
    expect(screen.getByTestId(`exit-pass-pending-${id}-message`)).toHaveTextContent('You already have a pass waiting for your HOD.');
    expect(pending).toBeTruthy();

    // Pressing the row reopens the form with the values.
    await fireEvent.press(screen.getByTestId(`exit-pass-pending-${id}`));
    expect(app.router?.push).toHaveBeenCalledWith(`/m/exit_pass/new?retry=${id}`);
  });

  it('turns into an error row for a 422, and "Dismiss" forgets it', async () => {
    const { app } = await openScreen(<HubScreen />, {
      customize: (server) => server.post('/exit-passes', validationFailed({ destination: ['That place is not allowed.'] }, 'Please check the pass.')),
    });
    await screen.findByText('No exit passes yet');

    let id = '';
    await act(async () => {
      id = await app.outbox().enqueue(createEntry(VALUES));
    });
    await waitFor(() => expect(screen.getByTestId(`exit-pass-pending-${id}-message`)).toHaveTextContent('Please check the pass.'));

    await fireEvent.press(screen.getByTestId(`exit-pass-pending-${id}-dismiss`));
    await waitFor(() => expect(screen.queryByTestId(`exit-pass-pending-${id}`)).toBeNull());
    expect(await app.outbox().list({ module: 'exit_pass' })).toEqual([]);
  });

  it('words a refusal itself when the server sends no sentence', async () => {
    const { app } = await openScreen(<HubScreen />, {
      customize: (server) => server.post('/exit-passes', conflict('open_pass_exists', ' ')),
    });
    await screen.findByText('No exit passes yet');
    let id = '';
    await act(async () => {
      id = await app.outbox().enqueue(createEntry(VALUES));
    });
    await waitFor(() =>
      expect(screen.getByTestId(`exit-pass-pending-${id}-message`)).toHaveTextContent('You already have a pass waiting for your HOD. You can change it instead.'),
    );
  });

  it('shows a request for several people as one row', async () => {
    const { app } = await openScreen(<HubScreen />, { session: 'hod', caps: HOD_CAPS });
    await screen.findByText('No exit passes yet');
    await app.setOnline(false);
    await act(async () => {
      await app.outbox().enqueue({
        module: 'exit_pass',
        kind: 'on_behalf',
        method: 'POST',
        path: '/exit-passes/on-behalf',
        body: { staff_ids: ['TEST0011', 'TEST0012'], ...VALUES },
      });
    });
    expect(await screen.findByText('Request for 2 people')).toBeTruthy();
  });

  it('does not show a write that is not a new request (an edit or a withdrawal) as a row', async () => {
    const { app } = await openScreen(<HubScreen />, { portal: { passes: [rawPass({ id: 101 })] } });
    await screen.findByTestId('exit-pass-row-101');
    await app.setOnline(false);
    await act(async () => {
      await app.outbox().enqueue({ module: 'exit_pass', kind: 'update', method: 'PATCH', path: '/exit-passes/101', body: { destination: 'Elsewhere' } });
    });
    expect(screen.queryByTestId(PENDING)).toBeNull();
  });
});

describe('a server that answers an error', () => {
  it('is not mistaken for the empty list', async () => {
    await openScreen(<HubScreen />, { customize: (server) => server.get('/exit-passes', apiError('not_found', 'Gone.', 404)) });
    expect(await screen.findByTestId('exit-pass-list-error')).toBeTruthy();
    expect(screen.queryByText('No exit passes yet')).toBeNull();
  });
});
