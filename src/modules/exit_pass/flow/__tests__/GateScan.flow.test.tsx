/**
 * The scan at the gate: a plain number or the website's verify address, the eight results of the server as a card with an icon and a
 * sentence, "Let through" and "Stop" with no delay, an action made with no connection saved on the phone, and a screen that is empty
 * again after "Scan another".
 */
import React from 'react';
import { AccessibilityInfo } from 'react-native';
import { act, configure, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import * as Haptics from 'expo-haptics';

import { resetNetMonitor } from '@/lib/net';
import { conflict } from '@/testing';
import { resetToasts } from '@/ui/overlays/toast';

import { rawPass } from '../../testing/portal';
import { OFFLINE_SAVED_SENTENCE, RESULT_LOOK } from '../look';
import { departuresKey, gateKey } from '../keys';
import { resetDecisions } from '../decisions';
import { resetFlowOutboxState } from '../outbox';
import { ScanScreen } from '../screens/ScanScreen';
import { NOT_A_PASS_SENTENCE } from '../scanCode';
import { VERIFY_RESULTS } from '../types';
import { openFlow, readyPass } from '../testing/portal';

// A loaded machine can be slow to settle an animation or a request: wait longer than the default second.
configure({ asyncUtilTimeout: 4000 });

// eslint-disable-next-line @typescript-eslint/no-require-imports
const rendererProxy = require('react-native/Libraries/ReactNative/RendererProxy');

beforeEach(() => {
  resetNetMonitor();
  resetToasts();
  resetDecisions();
  resetFlowOutboxState();
  jest.spyOn(rendererProxy, 'findNodeHandle').mockImplementation((node: unknown) => (node ? 7 : null));
  jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
});
afterEach(() => {
  jest.restoreAllMocks();
});

/** What the shared gate account holds. */
const GATE_CAPS = ['exit_pass.access', 'exit_pass.menu', 'exit_pass.security'];

const open = (flow: Parameters<typeof openFlow>[1] = {}) =>
  openFlow(<ScanScreen />, { session: 'security', shared: true, caps: GATE_CAPS, ...flow });

/** What the camera sees. */
const scan = (data: string) =>
  act(async () => {
    screen.getByTestId('exit-pass-scanner-camera').props.onBarcodeScanned({ data, type: 'qr' });
  });

const ready = () => [readyPass(201), readyPass(202)];

describe('reading a code', () => {
  it('checks a plain pass number with the server and shows who it is, the days, and Let through and Stop', async () => {
    const { server } = await open({ flow: { gate: ready(), today: ready() } });
    await scan('201');

    const card = await screen.findByTestId('exit-pass-scan-result');
    expect(server.requests('GET /exit-passes/:id/verify')[0].path).toBe('/exit-passes/201/verify');
    expect(within(card).getByText('Test Cook One')).toBeTruthy();
    expect(within(card).getByText('Test Kitchen · Test Cook · TEST0021')).toBeTruthy();
    expect(within(card).getByText(/24 Nov/)).toBeTruthy();
    expect(within(card).getByText('Test Atoll')).toBeTruthy();
    expect(within(screen.getByTestId('exit-pass-scan-result-status')).getByText('Ready')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Let through' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Stop' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Scan another' })).toBeTruthy();
    // The camera is down while the card is up.
    expect(screen.queryByTestId('exit-pass-scanner-camera')).toBeNull();
  });

  it("reads the website's verify address as well, with or without what follows the id", async () => {
    const { server } = await open({ flow: { gate: ready(), today: ready() } });
    await scan('https://portal.example.test/exitpass/verify/202?from=qr');
    await screen.findByTestId('exit-pass-scan-result');
    expect(server.requests('GET /exit-passes/:id/verify')[0].path).toBe('/exit-passes/202/verify');
  });

  it('reads a number typed in: "Type the number instead"', async () => {
    const { server } = await open({ flow: { gate: ready(), today: ready() } });
    await fireEvent.press(screen.getByRole('button', { name: 'Type the number instead' }));
    const check = await screen.findByTestId('exit-pass-number-check');
    expect(check).toBeDisabled();
    await fireEvent.changeText(screen.getByLabelText('Pass number'), 'EPID/201');
    await fireEvent.press(screen.getByTestId('exit-pass-number-check'));
    await screen.findByTestId('exit-pass-scan-result');
    expect(server.requests('GET /exit-passes/:id/verify')[0].path).toBe('/exit-passes/201/verify');
  });

  it('says a code that is not an exit pass is not one, asks the server nothing, and keeps scanning', async () => {
    const { server } = await open({ flow: { gate: ready(), today: ready() } });
    await scan('https://elsewhere.example.test/menu');
    expect(await screen.findByTestId('exit-pass-scan-problem')).toBeTruthy();
    expect(screen.getByText(NOT_A_PASS_SENTENCE)).toBeTruthy();
    expect(server.requests('GET /exit-passes/:id/verify')).toHaveLength(0);
    // The camera is still up; the next good code clears the message.
    await scan('201');
    await screen.findByTestId('exit-pass-scan-result');
    expect(screen.queryByTestId('exit-pass-scan-problem')).toBeNull();
  });

  it('is forbidden to a person without exit_pass.security, and asks the server for nothing', async () => {
    const { server } = await open({ session: 'hod', shared: false, caps: ['exit_pass.access', 'exit_pass.approve'] });
    expect(await screen.findByTestId('exit-pass-scan-forbidden')).toBeTruthy();
    expect(server.requests('GET /exit-passes/:id/verify')).toHaveLength(0);
  });

  it('says it could not check, with "Try again", when the answer does not come', async () => {
    const { server } = await open({ flow: { gate: ready(), today: ready() } });
    server.failNext(conflict('x', 'No.', 'conflict'), { match: 'GET /exit-passes/:id/verify', times: 1 });
    await scan('201');
    expect(await screen.findByTestId('exit-pass-scan-failed')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByTestId('exit-pass-scan-result')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Let through' })).toBeTruthy();
  });
});

describe('what each answer of the server looks like', () => {
  it('maps all eight results: the ready pass gets the two buttons, every other one gets its sentence and an icon, and "Scan another"', async () => {
    const answers: Record<string, { id: number; pass: ReturnType<typeof rawPass> | null }> = {
      ready: { id: 301, pass: readyPass(301) },
      not_today: { id: 302, pass: readyPass(302, { departure_date: '2026-12-30' }) },
      expired: { id: 303, pass: rawPass({ id: 303, stage: 'rejected', rejected_at_step: 'system', can: {} }) },
      approval_pending: { id: 304, pass: rawPass({ id: 304, stage: 'hr_pending', can: {} }) },
      rejected: { id: 305, pass: rawPass({ id: 305, stage: 'rejected', can: {} }) },
      gate_rejected: { id: 306, pass: rawPass({ id: 306, stage: 'gate_rejected', can: {} }) },
      already_cleared: { id: 307, pass: rawPass({ id: 307, stage: 'cleared', can: {} }) },
      not_found: { id: 308, pass: null },
    };
    const verify: Record<number, { result: string; message: string; pass: ReturnType<typeof rawPass> | null }> = {};
    for (const result of VERIFY_RESULTS) verify[answers[result].id] = { result, message: `The server says ${result}.`, pass: answers[result].pass };
    await open({ flow: { verify } });

    for (const result of VERIFY_RESULTS) {
      await scan(String(answers[result].id));
      const card = await screen.findByTestId('exit-pass-scan-result');
      if (result === 'ready') {
        expect(within(card).getByText('Test Cook One')).toBeTruthy();
        expect(screen.getByRole('button', { name: 'Let through' })).toBeTruthy();
        expect(screen.getByRole('button', { name: 'Stop' })).toBeTruthy();
      } else {
        const look = RESULT_LOOK[result];
        expect(within(card).getByText(look.title)).toBeTruthy();
        expect(within(card).getByText(`The server says ${result}.`)).toBeTruthy();
        // The icon is decoration for a screen reader (the title says it), so it is looked up among the hidden elements.
        expect(within(card).getByTestId(`icon-${look.icon}`, { includeHiddenElements: true })).toBeTruthy();
        expect(screen.queryByRole('button', { name: 'Let through' })).toBeNull();
        expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull();
      }
      expect(screen.getByRole('button', { name: 'Scan another' })).toBeTruthy();
      await fireEvent.press(screen.getByRole('button', { name: 'Scan another' }));
      await screen.findByTestId('exit-pass-scanner-camera');
    }
  }, 60000);

  it("uses the app's own sentence when the server sends none", async () => {
    await open({ flow: { verify: { 401: { result: 'not_today', message: '', pass: readyPass(401) } } } });
    await scan('401');
    expect(await screen.findByText(RESULT_LOOK.not_today.sentence)).toBeTruthy();
  });

  it('reads an answer it does not know as "could not tell", with no buttons', async () => {
    await open({ flow: { verify: { 402: { result: 'something_new', message: '', pass: readyPass(402) } } } });
    await scan('402');
    expect(await screen.findByText(RESULT_LOOK.unknown.title)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Let through' })).toBeNull();
  });
});

describe('letting a person through, or stopping them', () => {
  it('saves Let through at once, with no wait, and the next person never sees the last one\'s pass', async () => {
    const { app, server } = await open({ flow: { gate: ready(), today: ready() } });
    await scan('201');
    const letThrough = await screen.findByRole('button', { name: 'Let through' });
    jest.mocked(Haptics.notificationAsync).mockClear();
    await fireEvent.press(letThrough);
    // The same success tap as "Let through" on the pass itself.
    await waitFor(() => expect(Haptics.notificationAsync).toHaveBeenCalledWith('success'));

    // No Undo window at the gate: it is sent as soon as it is saved.
    await waitFor(() => expect(server.applied('POST /exit-passes/:id/security/approve')).toHaveLength(1), { timeout: 3000 });
    const [sent] = server.requests('POST /exit-passes/:id/security/approve');
    expect(sent.path).toBe('/exit-passes/201/security/approve');
    expect(sent.idempotencyKey).toBeTruthy();
    expect(sent.bearer).toBe(app.token);

    expect(await screen.findByTestId('exit-pass-scan-result-title')).toHaveTextContent('Let through');
    expect(screen.getByTestId('exit-pass-scan-result-sentence')).toHaveTextContent('Test Cook One is let through.');
    expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Scan another' }));
    await screen.findByTestId('exit-pass-scanner-camera');
    expect(screen.queryByText(/Test Cook One/)).toBeNull();
    expect(screen.queryByTestId('exit-pass-scan-result')).toBeNull();
    expect(server.requests('POST /exit-passes/:id/security/approve')).toHaveLength(1);
  }, 30000);

  it('after "Scan another", ignores the code just handled for two seconds, but reads any other code at once', async () => {
    const { server } = await open({ flow: { gate: ready(), today: ready() } });
    const start = Date.now();
    const clock = jest.spyOn(Date, 'now').mockReturnValue(start);
    await scan('201');
    await screen.findByTestId('exit-pass-scan-result');
    await fireEvent.press(screen.getByRole('button', { name: 'Scan another' }));
    await screen.findByTestId('exit-pass-scanner-camera');

    // The same pass is still under the camera: nothing is asked and the camera stays up.
    clock.mockReturnValue(start + 1500);
    await scan('201');
    expect(server.requests('GET /exit-passes/:id/verify')).toHaveLength(1);
    expect(screen.getByTestId('exit-pass-scanner-camera')).toBeTruthy();

    // Another pass is read at once.
    await scan('202');
    await screen.findByTestId('exit-pass-scan-result');
    expect(server.requests('GET /exit-passes/:id/verify').at(-1)?.path).toBe('/exit-passes/202/verify');
    await fireEvent.press(screen.getByRole('button', { name: 'Scan another' }));
    await screen.findByTestId('exit-pass-scanner-camera');

    // The first pass again, a while later: read as usual.
    clock.mockReturnValue(start + 5000);
    await scan('201');
    await screen.findByTestId('exit-pass-scan-result');
    expect(server.requests('GET /exit-passes/:id/verify')).toHaveLength(3);
  }, 30000);

  it('stops a person with a reason: the sheet needs one, and the reason goes with the action', async () => {
    const { server } = await open({ flow: { gate: ready(), today: ready() } });
    await scan('202');
    await fireEvent.press(await screen.findByRole('button', { name: 'Stop' }));
    const confirm = await screen.findByTestId('exit-pass-stop-sheet-confirm');
    expect(confirm).toBeDisabled();
    expect(screen.getByRole('radio', { name: 'Not the person on the pass' })).toBeTruthy();
    await fireEvent.press(confirm);
    expect(server.requests('POST /exit-passes/:id/security/reject')).toHaveLength(0);

    await fireEvent.press(screen.getByRole('radio', { name: 'Pass looks changed' }));
    await fireEvent.changeText(screen.getByLabelText('Note (optional)'), 'The dates were written over.');
    await fireEvent.press(screen.getByTestId('exit-pass-stop-sheet-confirm'));

    await waitFor(() => expect(server.applied('POST /exit-passes/:id/security/reject')).toHaveLength(1), { timeout: 3000 });
    expect(server.requests('POST /exit-passes/:id/security/reject')[0].body).toEqual({ reason: 'Pass looks changed: The dates were written over.' });
    expect(await screen.findByTestId('exit-pass-scan-result-title')).toHaveTextContent('Stopped at the gate');
  }, 30000);

  it('shows the pass as let through in the lists of the phone at once', async () => {
    const { app } = await open({ flow: { gate: ready(), today: ready() } });
    // The lists as the gate hub and Today left them in the cache.
    const seed = (key: readonly unknown[], meta: Record<string, unknown>) =>
      app.client.setQueryData(key, { pages: [{ data: ready(), meta }], pageParams: [undefined] });
    seed(gateKey(), { next_cursor: null });
    seed(departuresKey(), { next_cursor: null, summary: { ready: 2, cleared: 0, stopped: 0, waiting: 0 } });

    await scan('201');
    await fireEvent.press(await screen.findByRole('button', { name: 'Let through' }));

    const gate = app.client.getQueryData<{ pages: { data: { id: number }[] }[] }>(gateKey());
    expect(gate?.pages[0].data.map((row) => row.id)).toEqual([202]);
    const today = app.client.getQueryData<{ pages: { data: { id: number; stage: string }[]; meta: { summary: Record<string, number> } }[] }>(departuresKey());
    expect(today?.pages[0].data.find((row) => row.id === 201)?.stage).toBe('cleared');
    expect(today?.pages[0].data.find((row) => row.id === 202)?.stage).toBe('approved');
    expect(today?.pages[0].meta.summary).toEqual({ ready: 1, cleared: 1, stopped: 0, waiting: 0 });
  }, 30000);

  it("puts the lists back and says the server's sentence when it refuses (409): the guard has turned to the next person", async () => {
    const { app, flow } = await open({ flow: { gate: ready(), today: ready() } });
    app.client.setQueryData(gateKey(), { pages: [{ data: flow.gate, meta: { next_cursor: null } }], pageParams: [undefined] });
    flow.gateReply = conflict('already_cleared', 'This pass has already been checked.', 'conflict');

    await scan('201');
    await fireEvent.press(await screen.findByRole('button', { name: 'Let through' }));
    expect(await screen.findByText('This pass has already been checked.', undefined, { timeout: 6000 })).toBeTruthy();
    const gate = app.client.getQueryData<{ pages: { data: { id: number }[] }[] }>(gateKey());
    expect(gate?.pages[0].data.map((row) => row.id)).toEqual([201, 202]);
  }, 30000);
});

describe('with no connection', () => {
  it('saves the action on the phone, says so, counts it in the offline banner, and sends it by itself when the connection is back', async () => {
    const { app, server } = await open({ flow: { gate: ready(), today: ready() } });
    await scan('201');
    await screen.findByRole('button', { name: 'Let through' });
    await app.setOnline(false);

    await fireEvent.press(screen.getByRole('button', { name: 'Let through' }));
    expect(await screen.findByTestId('exit-pass-scan-result-sentence')).toHaveTextContent(OFFLINE_SAVED_SENTENCE);
    expect(OFFLINE_SAVED_SENTENCE).toBe('Saved on this phone. It will be sent when the connection is back.');
    expect(await screen.findByText(/Offline · 1 change waiting/)).toBeTruthy();
    expect(server.requests('POST /exit-passes/:id/security/approve')).toHaveLength(0);

    await app.setOnline(true);
    await waitFor(() => expect(server.applied('POST /exit-passes/:id/security/approve')).toHaveLength(1), { timeout: 8000 });
    expect(server.requests('POST /exit-passes/:id/security/approve')[0].idempotencyKey).toBeTruthy();
  }, 40000);
});
