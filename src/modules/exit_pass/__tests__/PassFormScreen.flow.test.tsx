/**
 * The pass form through the harness (acceptance 4, 5 and 10): a new pass, the open pass opened for editing with its banner, a
 * pass made for someone else (only with the capability), a refused request reopened with its values, the server's sentence and
 * the 422's messages under the fields, and the same form with no connection.
 */
import React, { useState } from 'react';
import { AccessibilityInfo } from 'react-native';
import { configure, act, fireEvent, screen, waitFor } from '@testing-library/react-native';

import { todayYmd } from '@/features/datetime';
import { resetNetMonitor } from '@/lib/net';
import { conflict, validationFailed, created, type FakeServer } from '@/testing';

import { HubScreen } from '../screens/HubScreen';
import { EditPassScreen, OPEN_PASS_BANNER, PassFormScreen } from '../screens/PassFormScreen';
import {
  MESSAGE_DESTINATION_REQUIRED,
  MESSAGE_LEAVE_REQUIRED,
  MESSAGE_TRANSFER_REQUIRED,
} from '../schemas';
import { CAPS, openScreen } from '../testing/open';
import { COLLEAGUES, rawPass } from '../testing/portal';

// A loaded machine can be slow to settle an animation or a request: wait longer than the default second.
configure({ asyncUtilTimeout: 4000 });

// eslint-disable-next-line @typescript-eslint/no-require-imports
const rendererProxy = require('react-native/Libraries/ReactNative/RendererProxy');

beforeEach(() => {
  resetNetMonitor();
  // A test renderer has no native views, so findNodeHandle finds nothing: give any view a handle, as the datetime tests do.
  jest.spyOn(rendererProxy, 'findNodeHandle').mockImplementation((node: unknown) => (node ? 7 : null));
  jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
});
afterEach(() => {
  jest.restoreAllMocks();
});

/** Opens a date field's picker, taps a day and presses Done. */
async function pickDate(boxTestId: string, ymd: string) {
  await fireEvent.press(screen.getByTestId(boxTestId));
  await fireEvent.press(await screen.findByTestId(`month-grid-day-${ymd}`));
  await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
  await waitFor(() => expect(screen.queryByTestId('date-field-sheet')).toBeNull());
}

const submit = () => fireEvent.press(screen.getByRole('button', { name: /Send for approval|Save changes/ }));
const type = (label: string, text: string) => fireEvent.changeText(screen.getByLabelText(label), text);
const choose = (name: string) => fireEvent.press(screen.getByRole('radio', { name }));

async function fillNewPass() {
  await pickDate('exit-pass-departure-box', '2026-11-24');
  await pickDate('exit-pass-return-box', '2026-11-26');
  await type('Going to', 'Test Atoll');
  await choose('Boat');
  await choose('Annual Leave');
}

describe('a new pass', () => {
  it('waits for the server to say whether a pass is already open, then shows the empty form', async () => {
    const { server } = await openScreen(<PassFormScreen />);
    expect(await screen.findByTestId('exit-pass-form')).toBeTruthy();
    expect(server.requests('GET /exit-passes/form')).toHaveLength(1);
    expect(screen.getByText('New exit pass')).toBeTruthy();
    expect(screen.queryByTestId('exit-pass-open-pass-banner')).toBeNull();
    // The six leave types, with the labels of the form answer, and the two ways to travel.
    for (const label of ['Annual Leave', 'Off Day', 'R&R', 'Emergency Leave', 'Business Trip', 'Other']) {
      expect(screen.getByRole('radio', { name: label })).toBeTruthy();
    }
    expect(screen.getByRole('radio', { name: 'Boat' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Seaplane / Domestic' })).toBeTruthy();
  });

  it('says what is missing and sends nothing', async () => {
    const { server, app } = await openScreen(<PassFormScreen />);
    await screen.findByTestId('exit-pass-form');
    await submit();

    expect(await screen.findByText('Choose the day you leave.')).toBeTruthy();
    expect(screen.getByText('Choose the day you come back.')).toBeTruthy();
    expect(screen.getByText(MESSAGE_DESTINATION_REQUIRED)).toBeTruthy();
    expect(screen.getByText(MESSAGE_TRANSFER_REQUIRED)).toBeTruthy();
    expect(screen.getByText(MESSAGE_LEAVE_REQUIRED)).toBeTruthy();
    expect(await app.outbox().list({ module: 'exit_pass' })).toEqual([]);
    expect(server.requests('POST /exit-passes')).toHaveLength(0);
  });

  it('sends the pass through the outbox with its own idempotency key and goes back to the hub', async () => {
    const { server, app } = await openScreen(<PassFormScreen />);
    await screen.findByTestId('exit-pass-form');
    await fillNewPass();
    await submit();

    await waitFor(() => expect(server.applied('POST /exit-passes')).toHaveLength(1));
    const [sent] = server.requests('POST /exit-passes');
    expect(sent.body).toEqual({
      departure_date: '2026-11-24',
      return_date: '2026-11-26',
      destination: 'Test Atoll',
      transfer_mode: 'Boat',
      leave_type: 'Annual Leave',
    });
    expect(sent.idempotencyKey).toBeTruthy();
    expect(sent.bearer).toBe(app.token);
    await waitFor(() => expect(app.router?.replace).toHaveBeenCalledWith('/m/exit_pass'));
  });

  it('starts the way back on the day you leave, and will not take a return before it', async () => {
    await openScreen(<PassFormScreen />);
    await screen.findByTestId('exit-pass-form');
    await pickDate('exit-pass-departure-box', '2026-11-24');
    expect(screen.getAllByText('Tue 24 Nov 2026')).toHaveLength(2);
    await pickDate('exit-pass-return-box', '2026-11-27');
    expect(screen.getByText('Fri 27 Nov 2026')).toBeTruthy();
  });

  it('does not offer a day before today for the departure', async () => {
    await openScreen(<PassFormScreen />);
    await screen.findByTestId('exit-pass-form');
    await fireEvent.press(screen.getByTestId('exit-pass-departure-box'));
    const early = await screen.findByTestId('month-grid-day-2026-11-19');
    expect(early.props.accessibilityState?.disabled).toBe(true);
    expect((await screen.findByTestId('month-grid-day-2026-11-20')).props.accessibilityState?.disabled).toBeFalsy();
  });

  it('is forbidden for a person who may not create a pass', async () => {
    const { server } = await openScreen(<PassFormScreen />, { caps: ['exit_pass.access', 'exit_pass.menu'] });
    expect(await screen.findByTestId('exit-pass-form-forbidden')).toBeTruthy();
    expect(server.requests('GET /exit-passes/form')).toHaveLength(0);
  });
});

describe('the open pass', () => {
  const open = () => rawPass({ id: 101, destination: 'Test Reef', leave_type: 'Off Day' });

  it('opens that pass for editing, with the banner, when the server says one is waiting for the HOD', async () => {
    await openScreen(<PassFormScreen />, { portal: { openPass: open() } });
    expect(await screen.findByText(OPEN_PASS_BANNER)).toBeTruthy();
    expect(OPEN_PASS_BANNER).toBe('You already have a pass waiting for your HOD. You can change it here.');
    expect(screen.getByText('Edit exit pass')).toBeTruthy();
    expect(screen.getByLabelText('Going to').props.value).toBe('Test Reef');
    expect(screen.getByRole('radio', { name: 'Off Day' }).props.accessibilityState?.checked).toBe(true);
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeTruthy();
  });

  it('saves only what changed, as an update of that pass, and never makes a second pass', async () => {
    const { server } = await openScreen(<PassFormScreen />, { portal: { openPass: open(), passes: [open()] } });
    await screen.findByText(OPEN_PASS_BANNER);
    await type('Going to', 'Test Lagoon');
    await submit();

    await waitFor(() => expect(server.applied('PATCH /exit-passes/:id')).toHaveLength(1));
    expect(server.requests('PATCH /exit-passes/:id')[0].path).toBe('/exit-passes/101');
    expect(server.requests('PATCH /exit-passes/:id')[0].body).toEqual({ destination: 'Test Lagoon' });
    expect(server.requests('POST /exit-passes')).toHaveLength(0);
  });

  it('closes without sending anything when nothing was changed', async () => {
    const { server, app } = await openScreen(<PassFormScreen />, { portal: { openPass: open() } });
    await screen.findByText(OPEN_PASS_BANNER);
    await submit();
    await waitFor(() => expect(app.router?.replace).toHaveBeenCalledWith('/m/exit_pass'));
    expect(server.requests('PATCH /exit-passes/:id')).toHaveLength(0);
  });

  it('does not offer to make the pass for somebody else while the person is editing their own', async () => {
    await openScreen(<PassFormScreen />, {
      session: 'hod',
      caps: [...CAPS, 'exit_pass.create_for_others'],
      portal: { openPass: open() },
    });
    await screen.findByText(OPEN_PASS_BANNER);
    expect(screen.queryByTestId('exit-pass-for-row')).toBeNull();
  });
});

describe('a pass for somebody else', () => {
  it('has no "For" row without exit_pass.create_for_others', async () => {
    await openScreen(<PassFormScreen />);
    await screen.findByTestId('exit-pass-form');
    expect(screen.queryByTestId('exit-pass-for-row')).toBeNull();
  });

  it('has a "For" row with the capability, that opens a single-person picker fed by the colleagues list', async () => {
    const { server } = await openScreen(<PassFormScreen />, { session: 'hod', caps: [...CAPS, 'exit_pass.create_for_others'] });
    await screen.findByTestId('exit-pass-form');
    expect(screen.getByText('Myself')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('exit-pass-for-row'));
    expect(await screen.findByText('Test Colleague Two')).toBeTruthy();
    expect(server.requests('GET /exit-passes/colleagues').length).toBeGreaterThan(0);
    await fireEvent.press(screen.getByText('Test Colleague Two'));

    await waitFor(() => expect(screen.getByTestId('exit-pass-for-row')).toHaveTextContent(/Test Colleague Two/));
    expect(screen.getByRole('button', { name: 'Make it for me' })).toBeTruthy();
  });

  it('sends the staff ID of the person it is for', async () => {
    const { server } = await openScreen(<PassFormScreen />, { session: 'hod', caps: [...CAPS, 'exit_pass.create_for_others'] });
    await screen.findByTestId('exit-pass-form');
    await fireEvent.press(screen.getByTestId('exit-pass-for-row'));
    await fireEvent.press(await screen.findByText('Test Colleague Two'));
    await fillNewPass();
    await submit();

    await waitFor(() => expect(server.applied('POST /exit-passes')).toHaveLength(1));
    expect((server.requests('POST /exit-passes')[0].body as Record<string, unknown>).for_staff_id).toBe(COLLEAGUES[1].staff_id);
  });
});

describe('a request the server refused', () => {
  /** The hub first (to hold the refused request), then the form for it. */
  let showForm: (id: string) => void;
  function Both() {
    const [id, setId] = useState<string | null>(null);
    showForm = setId;
    return id ? <PassFormScreen retryId={id} /> : <HubScreen />;
  }

  async function refuse(customize: (server: FakeServer) => void) {
    const opened = await openScreen(<Both />, { customize: (server) => customize(server) });
    await screen.findByText('No exit passes yet');
    let id = '';
    await act(async () => {
      id = await opened.app.outbox().enqueue({
        module: 'exit_pass',
        kind: 'create',
        method: 'POST',
        path: '/exit-passes',
        body: {
          departure_date: '2026-11-24',
          return_date: '2026-11-26',
          destination: 'Test Atoll',
          transfer_mode: 'Seaplane/Domestic',
          leave_type: 'Off Day',
        },
      });
    });
    await waitFor(() => expect(screen.getByTestId(`exit-pass-pending-${id}-message`)).toBeTruthy());
    await act(async () => {
      showForm(id);
    });
    return { ...opened, id };
  }

  it('reopens with the values and the server\'s sentence, and the 422\'s message under its field', async () => {
    await refuse((server) =>
      server.post('/exit-passes', validationFailed({ destination: ['That place is not on the list.'] }, 'The pass has a problem.')),
    );

    const banner = await screen.findByTestId('exit-pass-refused-banner');
    expect(banner).toHaveTextContent(/This pass wasn't sent/);
    expect(banner).toHaveTextContent(/The pass has a problem./);
    expect(screen.getByLabelText('Going to').props.value).toBe('Test Atoll');
    expect(screen.getByText('That place is not on the list.')).toBeTruthy();
    expect(screen.getByText('Tue 24 Nov 2026')).toBeTruthy();
    expect(screen.getByText('Thu 26 Nov 2026')).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Seaplane / Domestic' }).props.accessibilityState?.checked).toBe(true);
    expect(screen.getByRole('radio', { name: 'Off Day' }).props.accessibilityState?.checked).toBe(true);
  });

  it('sends the corrected pass, and forgets the one that was refused', async () => {
    let attempts = 0;
    const { server, app, id } = await refuse((s) =>
      s.post(
        '/exit-passes',
        () => {
          attempts += 1;
          return attempts === 1 ? validationFailed({ destination: ['That place is not on the list.'] }) : created(rawPass({ id: 300 }));
        },
        { idempotency: 'required' },
      ),
    );
    await screen.findByTestId('exit-pass-refused-banner');

    await type('Going to', 'Test Lagoon');
    await submit();

    await waitFor(() => expect(server.requests('POST /exit-passes')).toHaveLength(2));
    const [first, second] = server.requests('POST /exit-passes');
    expect(first.status).toBe(422);
    expect(second.status).toBe(201);
    expect(second.body).toMatchObject({ destination: 'Test Lagoon' });
    expect(second.idempotencyKey).not.toBe(first.idempotencyKey);
    await waitFor(async () => expect((await app.outbox().list({ module: 'exit_pass' })).find((entry) => entry.id === id)).toBeUndefined());
  });

  it('offers the waiting pass when the refusal was "you already have one"', async () => {
    const { app } = await refuse((s) => {
      s.get('/exit-passes/form', {
        leave_types: [{ value: 'Off Day', label: 'Off Day' }],
        transfer_modes: [{ value: 'Seaplane/Domestic', label: 'Seaplane / Domestic' }],
        open_pass: rawPass({ id: 101 }),
        can_create_for_others: false,
        today: '2026-11-20',
      });
      s.post('/exit-passes', conflict('open_pass_exists', 'You already have a pass waiting for your HOD.'));
    });

    expect(await screen.findByTestId('exit-pass-refused-banner')).toHaveTextContent(/You already have a pass waiting for your HOD./);
    // The refused values stay on screen: the form does not jump to the open pass by itself.
    expect(screen.getByLabelText('Going to').props.value).toBe('Test Atoll');
    await fireEvent.press(screen.getByRole('button', { name: 'Open the waiting pass' }));
    expect(app.router?.replace).toHaveBeenCalledWith('/m/exit_pass/101/edit');
  });
});

describe('the edit route', () => {
  it('opens one pass for editing while it waits for the HOD', async () => {
    const { server } = await openScreen(<EditPassScreen id={101} />, { portal: { passes: [rawPass({ id: 101, destination: 'Test Reef' })] } });
    await waitFor(() => expect(screen.getByLabelText('Going to').props.value).toBe('Test Reef'));
    expect(screen.queryByTestId('exit-pass-open-pass-banner')).toBeNull();
    await type('Going to', 'Test Lagoon');
    await submit();
    await waitFor(() => expect(server.applied('PATCH /exit-passes/:id')).toHaveLength(1));
    expect(server.requests('PATCH /exit-passes/:id')[0].body).toEqual({ destination: 'Test Lagoon' });
  });

  it('says a pass can no longer be changed once the HOD has answered', async () => {
    await openScreen(<EditPassScreen id={102} />, { portal: { passes: [rawPass({ id: 102, stage: 'hr_pending' })] } });
    expect(await screen.findByTestId('exit-pass-form-locked')).toBeTruthy();
    expect(screen.getByText("This pass can't be changed now")).toBeTruthy();
  });

  it('says it cannot find a pass that is not there', async () => {
    await openScreen(<EditPassScreen id={999} />);
    expect(await screen.findByTestId('exit-pass-form-missing')).toBeTruthy();
  });

  it('never opens a new form for an id that is not a number', async () => {
    await openScreen(<EditPassScreen id={null} />);
    expect(await screen.findByTestId('exit-pass-form-missing')).toBeTruthy();
    expect(screen.queryByTestId('exit-pass-form')).toBeNull();
  });
});

describe('an answer about the open pass that comes after the form is shown', () => {
  it('keeps the new form and what was typed, and never turns it into an edit of the open pass', async () => {
    const { server, app, portal } = await openScreen(<PassFormScreen />, { offline: true });
    expect(await screen.findByTestId('exit-pass-form')).toBeTruthy();
    await type('Going to', 'Test Lagoon');

    // The connection returns and the form's answer now names an open pass.
    portal.openPass = rawPass({ id: 101, destination: 'Test Reef', leave_type: 'Off Day' });
    await app.setOnline(true);
    await waitFor(() => expect(server.requests('GET /exit-passes/form').length).toBeGreaterThan(0));
    await app.flush();

    expect(screen.queryByTestId('exit-pass-open-pass-banner')).toBeNull();
    expect(screen.getByText('New exit pass')).toBeTruthy();
    expect(screen.getByLabelText('Going to').props.value).toBe('Test Lagoon');
    expect(screen.getByRole('button', { name: 'Send for approval' })).toBeTruthy();
  });

  it('keeps editing the open pass when a later answer says it is no longer open', async () => {
    const { app, portal } = await openScreen(<PassFormScreen />, { portal: { openPass: rawPass({ id: 101, destination: 'Test Reef' }) } });
    expect(await screen.findByText(OPEN_PASS_BANNER)).toBeTruthy();
    portal.openPass = null;
    await act(async () => {
      await app.client.invalidateQueries({ queryKey: ['exit_pass'] });
    });
    await app.flush();
    expect(screen.getByText('Edit exit pass')).toBeTruthy();
    expect(screen.getByLabelText('Going to').props.value).toBe('Test Reef');
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeTruthy();
  });
});

describe('with no connection', () => {
  it('still opens the form, with the usual choices, and keeps the request on the phone until it can be sent', async () => {
    const today = todayYmd();
    const { server, app } = await openScreen(<PassFormScreen />, { offline: true });
    expect(await screen.findByTestId('exit-pass-form')).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Emergency Leave' })).toBeTruthy();

    // With no answer from the server the phone's own day is today; the way back starts on the day you leave.
    await pickDate('exit-pass-departure-box', today);
    await type('Going to', 'Test Atoll');
    await choose('Seaplane / Domestic');
    await choose('R&R');
    await submit();

    await waitFor(async () => expect(await app.outbox().list({ module: 'exit_pass' })).toHaveLength(1));
    expect(server.requests('POST /exit-passes')).toHaveLength(0);
    await app.setOnline(true);
    await waitFor(() => expect(server.applied('POST /exit-passes')).toHaveLength(1));
    expect(server.requests('POST /exit-passes')[0].body).toEqual({
      departure_date: today,
      return_date: today,
      destination: 'Test Atoll',
      transfer_mode: 'Seaplane/Domestic',
      leave_type: 'R&R',
    });
  });
});
