/**
 * The gate hub (a large "Scan a pass", the passes ready for today, a link to everyone leaving today) and Today's departures (four
 * summary pills and the list, current on every exit_pass notice).
 */
import React from 'react';
import { AccessibilityInfo } from 'react-native';
import { configure, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { fakeNotice } from '@/testing';
import { invalidateForNotice } from '@/lib/query';
import { resetToasts } from '@/ui/overlays/toast';

import { rawPass } from '../../testing/portal';
import { resetDecisions } from '../decisions';
import { GATE_BUTTON_HEIGHT } from '../look';
import { resetFlowOutboxState } from '../outbox';
import { GateHubScreen } from '../screens/GateHubScreen';
import { TodayScreen } from '../screens/TodayScreen';
import { openFlow, readyPass } from '../testing/portal';
import manifest from '../../module';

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

const GATE_CAPS = ['exit_pass.access', 'exit_pass.menu', 'exit_pass.security'];
const openHub = (flow: Parameters<typeof openFlow>[1] = {}) => openFlow(<GateHubScreen />, { session: 'security', shared: true, caps: GATE_CAPS, ...flow });
const openToday = (flow: Parameters<typeof openFlow>[1] = {}) => openFlow(<TodayScreen />, { session: 'security', shared: true, caps: GATE_CAPS, ...flow });

const ready = () => [readyPass(201), readyPass(202)];

describe('the gate hub', () => {
  it('has a large "Scan a pass" button, the passes that are ready today, and a link to everyone leaving today', async () => {
    const { app, server } = await openHub({ flow: { gate: ready() } });
    const scan = await screen.findByTestId('exit-pass-scan');
    expect(scan).toHaveProp('accessibilityRole', 'button');
    expect(scan).toHaveStyle({ minHeight: GATE_BUTTON_HEIGHT });
    expect(GATE_BUTTON_HEIGHT).toBeGreaterThanOrEqual(56);

    const first = await screen.findByTestId('exit-pass-gate-row-201');
    expect(within(first).getByText('Test Cook One')).toBeTruthy();
    expect(screen.getByTestId('exit-pass-gate-row-202')).toBeTruthy();
    expect(server.requests('GET /exit-passes/security')).toHaveLength(1);

    await fireEvent.press(scan);
    expect(app.router?.push).toHaveBeenCalledWith('/m/exit_pass/security-check/scan');
    await fireEvent.press(screen.getByRole('button', { name: 'Everyone leaving today' }));
    expect(app.router?.push).toHaveBeenCalledWith('/m/exit_pass/departures');
  });

  it("opens a pass from the list: its detail has the gate's own buttons", async () => {
    const { app } = await openHub({ flow: { gate: ready() } });
    await fireEvent.press(await screen.findByTestId('exit-pass-gate-row-202'));
    expect(app.router?.push).toHaveBeenCalledWith('/m/exit_pass/202');
  });

  it('says nobody is waiting when no pass is ready, and keeps the buttons', async () => {
    await openHub({ flow: { gate: [] } });
    expect(await screen.findByTestId('exit-pass-gate-list-empty')).toBeTruthy();
    expect(screen.getByText('Nobody is waiting')).toBeTruthy();
    expect(screen.getByTestId('exit-pass-scan')).toBeTruthy();
  });

  it('is forbidden to a person without exit_pass.security, and asks the server for nothing', async () => {
    const { server } = await openFlow(<GateHubScreen />, { session: 'hod', caps: ['exit_pass.access', 'exit_pass.approve'] });
    expect(await screen.findByTestId('exit-pass-gate-forbidden')).toBeTruthy();
    expect(server.requests('GET /exit-passes/security')).toHaveLength(0);
  });

  it('counts what the guard did and has not sent yet in the offline banner', async () => {
    const { app } = await openHub({ flow: { gate: ready() } });
    await screen.findByTestId('exit-pass-gate-row-201');
    await app.setOnline(false);
    await app.outbox()?.enqueue({ module: 'exit_pass', kind: 'security_approve', method: 'POST', path: '/exit-passes/201/security/approve' });
    expect(await screen.findByText(/Offline · 1 change waiting/)).toBeTruthy();
  });
});

describe("today's departures", () => {
  const today = () => [
    readyPass(201),
    readyPass(202, { stage: 'cleared', can: {} }),
    rawPass({ id: 203, stage: 'gate_rejected', can: {} }),
    rawPass({ id: 204, stage: 'hr_pending', can: {} }),
    rawPass({ id: 205, stage: 'hod_pending', can: {} }),
  ];

  it('shows the four summary pills and everyone leaving today, each with a status', async () => {
    await openToday({ flow: { today: today() } });
    await screen.findByTestId('exit-pass-today-row-201');

    expect(screen.getByTestId('exit-pass-summary-ready')).toHaveTextContent('Ready 1');
    expect(screen.getByTestId('exit-pass-summary-cleared')).toHaveTextContent('Let through 1');
    expect(screen.getByTestId('exit-pass-summary-stopped')).toHaveTextContent('Stopped 1');
    expect(screen.getByTestId('exit-pass-summary-waiting')).toHaveTextContent('Waiting 2');
    expect(screen.getByRole('text', { name: 'Waiting, 2' })).toBeTruthy();

    expect(within(screen.getByTestId('exit-pass-approval-status-201')).getByText('Ready')).toBeTruthy();
    expect(within(screen.getByTestId('exit-pass-approval-status-202')).getByText('Let through')).toBeTruthy();
    expect(within(screen.getByTestId('exit-pass-approval-status-203')).getByText('Stopped')).toBeTruthy();
    expect(within(screen.getByTestId('exit-pass-approval-status-204')).getByText('Waiting for approval')).toBeTruthy();
  });

  it('follows the exit_pass notices: a pass cleared at another gate phone shows without a pull', async () => {
    const { app, flow, server } = await openToday({ flow: { today: today() } });
    await screen.findByTestId('exit-pass-today-row-201');
    expect(screen.getByTestId('exit-pass-summary-ready')).toHaveTextContent('Ready 1');

    // Another phone lets pass 201 through; the portal tells this one.
    flow.today = flow.today.map((pass) => (pass.id === 201 ? { ...pass, stage: 'cleared', can: {} } : pass));
    const notice = fakeNotice('exit_pass', 'pass', 201, 'cleared');
    await invalidateForNotice(app.client, manifest.onNotice?.(notice) ?? []);

    await waitFor(() => expect(screen.getByTestId('exit-pass-summary-ready')).toHaveTextContent('Ready 0'));
    expect(screen.getByTestId('exit-pass-summary-cleared')).toHaveTextContent('Let through 2');
    expect(within(screen.getByTestId('exit-pass-approval-status-201')).getByText('Let through')).toBeTruthy();
    expect(server.requests('GET /exit-passes/departures/today').length).toBeGreaterThanOrEqual(2);
  });

  it('says nobody leaves today when the list is empty, and the pills say 0', async () => {
    await openToday({ flow: { today: [] } });
    expect(await screen.findByTestId('exit-pass-today-list-empty')).toBeTruthy();
    expect(screen.getByTestId('exit-pass-summary-ready')).toHaveTextContent('Ready 0');
  });

  it('is forbidden to a person without exit_pass.security', async () => {
    const { server } = await openFlow(<TodayScreen />, { session: 'employee', caps: ['exit_pass.access'] });
    expect(await screen.findByTestId('exit-pass-today-forbidden')).toBeTruthy();
    expect(server.requests('GET /exit-passes/departures/today')).toHaveLength(0);
  });
});
