/**
 * The request for other people through the harness (acceptance 8): the people picker (several, up to 30), the same form, the
 * answer's created and skipped lists in a result sheet, a request that waits on the phone with no connection, and a refusal.
 */
import React from 'react';
import { AccessibilityInfo } from 'react-native';
import { configure, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { validationFailed } from '@/testing';

import { MESSAGE_PEOPLE_REQUIRED } from '../schemas';
import { OnBehalfScreen, QUEUED_MESSAGE } from '../screens/OnBehalfScreen';
import { fillPass, submit } from '../testing/actions';
import { HOD_CAPS, openScreen } from '../testing/open';

// A loaded machine can be slow to settle an animation or a request: wait longer than the default second.
configure({ asyncUtilTimeout: 4000 });

// eslint-disable-next-line @typescript-eslint/no-require-imports
const rendererProxy = require('react-native/Libraries/ReactNative/RendererProxy');

beforeEach(() => {
  resetNetMonitor();
  jest.spyOn(rendererProxy, 'findNodeHandle').mockImplementation((node: unknown) => (node ? 7 : null));
  jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
});
afterEach(() => {
  jest.restoreAllMocks();
});

const open = (options: Parameters<typeof openScreen>[1] = {}) => openScreen(<OnBehalfScreen />, { session: 'hod', caps: HOD_CAPS, ...options });

/** Opens the picker and ticks the people by name, then presses Done. */
async function choosePeople(names: string[]) {
  await fireEvent.press(screen.getByTestId('exit-pass-choose-people'));
  for (const name of names) await fireEvent.press(await screen.findByText(name));
  await fireEvent.press(screen.getByRole('button', { name: `Done (${names.length})` }));
}

describe('who it is for', () => {
  it('is forbidden without exit_pass.create_for_others, and asks the server for nothing', async () => {
    const { server } = await openScreen(<OnBehalfScreen />, { caps: ['exit_pass.access', 'exit_pass.menu', 'exit_pass.create'] });
    expect(await screen.findByTestId('exit-pass-on-behalf-forbidden')).toBeTruthy();
    expect(server.requests('GET /exit-passes/colleagues')).toHaveLength(0);
  });

  it('chooses several people from the colleagues list, shows them, and lets one be taken off again', async () => {
    const { server } = await open();
    await screen.findByTestId('exit-pass-on-behalf');
    expect(screen.getByText('Choose people')).toBeTruthy();

    await choosePeople(['Test Colleague One', 'Test Colleague Two']);
    expect(server.requests('GET /exit-passes/colleagues').length).toBeGreaterThan(0);
    await waitFor(() => expect(screen.getByTestId('exit-pass-choose-people')).toHaveTextContent(/2 people/));
    const list = screen.getByTestId('exit-pass-people');
    expect(within(list).getByText('Test Colleague One')).toBeTruthy();
    expect(within(list).getByText('Test Colleague Two')).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Remove Test Colleague One' }));
    await waitFor(() => expect(within(screen.getByTestId('exit-pass-people')).queryByText('Test Colleague One')).toBeNull());
    expect(screen.getByTestId('exit-pass-choose-people')).toHaveTextContent(/1 person/);
  });


  it('asks for at least one person and sends nothing', async () => {
    const { server, app } = await open();
    await screen.findByTestId('exit-pass-on-behalf');
    await fillPass();
    await submit();
    expect(await screen.findByText(MESSAGE_PEOPLE_REQUIRED)).toBeTruthy();
    expect(server.requests('POST /exit-passes/on-behalf')).toHaveLength(0);
    expect(await app.outbox().list({ module: 'exit_pass' })).toEqual([]);
  });
});

describe('sending the request', () => {
  it('sends the staff IDs and the five fields, and shows what the server did in a result sheet', async () => {
    const { server, app } = await open();
    await screen.findByTestId('exit-pass-on-behalf');
    await choosePeople(['Test Colleague One', 'Test Colleague Two']);
    await fillPass({ back: '2026-11-26' });
    await submit();

    await waitFor(() => expect(server.applied('POST /exit-passes/on-behalf')).toHaveLength(1));
    const [sent] = server.requests('POST /exit-passes/on-behalf');
    expect(sent.body).toEqual({
      staff_ids: ['TEST0011', 'TEST0012'],
      departure_date: '2026-11-24',
      return_date: '2026-11-26',
      destination: 'Test Atoll',
      transfer_mode: 'Boat',
      leave_type: 'Annual Leave',
    });
    expect(sent.idempotencyKey).toBeTruthy();

    expect(await screen.findByText('2 passes created.')).toBeTruthy();
    expect(screen.getByText('Request sent')).toBeTruthy();
    expect(screen.getAllByTestId(/^exit-pass-result-created-/)).toHaveLength(2);
    await fireEvent.press(screen.getByTestId('exit-pass-result-done'));
    expect(app.router?.replace).toHaveBeenCalledWith('/m/exit_pass');
  });

  it('says who was left out and why: "2 passes created. 1 skipped: already has a pass waiting."', async () => {
    await open({ portal: { skip: { TEST0013: 'open_pass_exists' } } });
    await screen.findByTestId('exit-pass-on-behalf');
    await choosePeople(['Test Colleague One', 'Test Colleague Two', 'Test Colleague Three']);
    await fillPass();
    await submit();

    expect(await screen.findByText('2 passes created. 1 skipped: already has a pass waiting.')).toBeTruthy();
    expect(screen.getByTestId('exit-pass-result-skipped-TEST0013')).toHaveTextContent('Test Colleague Three already has a pass waiting');
    expect(screen.getAllByTestId(/^exit-pass-result-created-/)).toHaveLength(2);
  });

  it('says so when nobody could be given a pass', async () => {
    await open({ portal: { skip: { TEST0011: 'not_allowed' } } });
    await screen.findByTestId('exit-pass-on-behalf');
    await choosePeople(['Test Colleague One']);
    await fillPass();
    await submit();
    expect(await screen.findByText("No passes were created. 1 skipped: isn't someone you can ask for.")).toBeTruthy();
    expect(screen.getByText('Nothing was created')).toBeTruthy();
  });

  it('keeps the request on the phone with no connection, and tells the person how it went once it has been sent', async () => {
    const { server, app } = await open();
    await screen.findByTestId('exit-pass-on-behalf');
    await choosePeople(['Test Colleague One']);
    await fillPass();
    await app.setOnline(false);
    await submit();

    expect(await screen.findByText(QUEUED_MESSAGE)).toBeTruthy();
    await waitFor(() => expect(app.router?.replace).toHaveBeenCalledWith('/m/exit_pass'));
    expect(server.requests('POST /exit-passes/on-behalf')).toHaveLength(0);
    expect(await app.outbox().list({ module: 'exit_pass' })).toHaveLength(1);

    await app.setOnline(true);
    await waitFor(() => expect(server.applied('POST /exit-passes/on-behalf')).toHaveLength(1));
    // Nobody is waiting on the screen any more: the answer comes as a toast.
    expect(await screen.findByText('1 pass created.')).toBeTruthy();
  });

  it('shows the server\'s sentence and the 422\'s messages when it refuses the whole request, and keeps what was typed', async () => {
    const { app } = await open({
      customize: (server) =>
        server.post(
          '/exit-passes/on-behalf',
          validationFailed({ destination: ['That place is not on the list.'], staff_ids: ['One of those people is not yours to ask for.'] }, 'The request has a problem.'),
          { idempotency: 'required' },
        ),
    });
    await screen.findByTestId('exit-pass-on-behalf');
    await choosePeople(['Test Colleague One']);
    await fillPass();
    await submit();

    const banner = await screen.findByTestId('exit-pass-on-behalf-refused');
    expect(banner).toHaveTextContent(/The request has a problem\./);
    expect(screen.getByText('That place is not on the list.')).toBeTruthy();
    expect(screen.getByTestId('exit-pass-people-error')).toHaveTextContent('One of those people is not yours to ask for.');
    expect(screen.getByLabelText('Going to').props.value).toBe('Test Atoll');
    expect(within(screen.getByTestId('exit-pass-people')).getByText('Test Colleague One')).toBeTruthy();
    // The screen already says it, so the hub is not left with a second, error row of the same request.
    await waitFor(async () => expect(await app.outbox().list({ module: 'exit_pass' })).toEqual([]));
  });

});
