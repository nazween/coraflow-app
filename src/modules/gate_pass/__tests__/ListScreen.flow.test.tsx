import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { apiError, createFakeServer, forbidden, renderWithApp, type FakeServer } from '@/testing';

import manifest from '../module';
import { ListScreen } from '../screens/ListScreen';
import { APPROVER_CAPS, REQUESTER_CAPS, WATCHER_CAPS, installGatePassRoutes, pass, pending } from '../testing/fixtures';

beforeEach(() => {
  resetNetMonitor();
});

const manifests = [manifest];

async function open(server: FakeServer, caps: string[] = APPROVER_CAPS, tab?: string) {
  return renderWithApp(<ListScreen tab={tab} />, { session: 'hod', caps, server, manifests });
}

describe('the list', () => {
  it('shows every pass with its number, supplier, reference, day, items and a pill with an icon and a word', async () => {
    const server = createFakeServer();
    installGatePassRoutes(server, [pass(1, { stage: 'finance' }), pass(2, { stage: 'completed' }), pass(3, { stage: 'rejected' })]);
    await open(server);

    expect(await screen.findByText('GP-0001 · Test Supplier 01')).toBeTruthy();
    expect(screen.getByText('PO PO-7701 · Fri 20 Nov 2026 · 2 items')).toBeTruthy();
    const pill = (id: number) => screen.getByTestId(`gate-pass-status-${id}`);
    expect(pill(11)).toHaveTextContent('Waiting for Finance');
    expect(pill(12)).toHaveTextContent('Completed');
    expect(pill(13)).toHaveTextContent('Rejected');
  });

  it('opens a pass when its row is pressed', async () => {
    const server = createFakeServer();
    installGatePassRoutes(server, [pass(1)]);
    const app = await open(server);

    await fireEvent.press(await screen.findByRole('button', { name: /^Gate pass GP-0001, Test Supplier 01/ }));
    expect(app.router?.push).toHaveBeenCalledWith('/m/gate_pass/11');
  });

  it('says what an empty list means and how to start one', async () => {
    const server = createFakeServer();
    installGatePassRoutes(server, []);
    await open(server);
    expect(await screen.findByText('No gate passes yet')).toBeTruthy();
    expect(screen.getByText('Tap + to prepare the first one.')).toBeTruthy();
  });

  it('shows the error card with "Try again" when the list cannot be read, and reads it again', async () => {
    const server = createFakeServer();
    installGatePassRoutes(server, [pass(1)]);
    server.failNext(apiError('server_error', 'Something went wrong.', 500), { match: 'GET /gate-passes', times: 4 });
    await open(server);

    const retry = await screen.findByRole('button', { name: 'Try again' }, { timeout: 15000 });
    server.clearFailures();
    await fireEvent.press(retry);
    expect(await screen.findByText('GP-0001 · Test Supplier 01')).toBeTruthy();
  });

  it('shows "no access" when the server says 403', async () => {
    const server = createFakeServer();
    installGatePassRoutes(server, [pass(1)]);
    server.get('/gate-passes', forbidden());
    await open(server);
    expect(await screen.findByTestId('gate-pass-list-forbidden')).toBeTruthy();
  });

  it('shows "no access" without gate_pass.access, and asks the server for nothing', async () => {
    const server = createFakeServer();
    installGatePassRoutes(server, [pass(1)]);
    await open(server, ['gate_pass.menu']);
    expect(await screen.findByTestId('gate-pass-forbidden')).toBeTruthy();
    expect(server.requests('GET /gate-passes')).toHaveLength(0);
  });
});

describe('the tabs', () => {
  it('has All, Mine and To approve (with the number waiting) for an approver', async () => {
    const server = createFakeServer();
    installGatePassRoutes(server, [pass(1), pending(2), pending(3)]);
    await open(server);

    expect(await screen.findByRole('radio', { name: 'All' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Mine' })).toBeTruthy();
    expect(await screen.findByRole('radio', { name: 'To approve, 2 waiting' })).toBeTruthy();
  });

  it('hides the To approve tab from a person without gate_pass.approvals, and never asks for the count', async () => {
    const server = createFakeServer();
    installGatePassRoutes(server, [pending(1)]);
    await open(server, REQUESTER_CAPS);

    await screen.findByText('GP-0001 · Test Supplier 01');
    expect(screen.getByRole('radio', { name: 'All' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Mine' })).toBeTruthy();
    expect(screen.queryByRole('radio', { name: /To approve/ })).toBeNull();
    expect(server.requests('GET /gate-passes/counts')).toHaveLength(0);
    expect(server.requests('GET /gate-passes/approvals')).toHaveLength(0);
  });

  it('shows the tab, without a number, to a person who may open the pending list but holds no step', async () => {
    const server = createFakeServer();
    const portal = installGatePassRoutes(server, [pass(1)]);
    portal.approvals = [];
    await open(server, WATCHER_CAPS);
    expect(await screen.findByRole('radio', { name: 'To approve' })).toBeTruthy();
  });

  it('reads Mine with scope=mine, and To approve from its own route', async () => {
    const server = createFakeServer();
    const portal = installGatePassRoutes(server, [pass(1), pending(2), pass(3)]);
    portal.mine = [13];
    await open(server);
    await screen.findByText('GP-0001 · Test Supplier 01');

    await fireEvent.press(screen.getByRole('radio', { name: 'Mine' }));
    expect(await screen.findByText('GP-0003 · Test Supplier 03')).toBeTruthy();
    expect(screen.queryByText('GP-0001 · Test Supplier 01')).toBeNull();
    expect(server.requests('GET /gate-passes').some((request) => request.query.scope === 'mine')).toBe(true);

    await fireEvent.press(await screen.findByRole('radio', { name: /^To approve/ }));
    expect(await screen.findByText('GP-0002 · Test Supplier 02')).toBeTruthy();
    expect(screen.queryByText('GP-0003 · Test Supplier 03')).toBeNull();
    expect(server.requests('GET /gate-passes/approvals').length).toBeGreaterThan(0);
  });

  it('opens on To approve for ?tab=approvals, for a person who may', async () => {
    const server = createFakeServer();
    installGatePassRoutes(server, [pass(1), pending(2)]);
    await open(server, APPROVER_CAPS, 'approvals');

    expect(await screen.findByText('GP-0002 · Test Supplier 02')).toBeTruthy();
    expect(screen.queryByText('GP-0001 · Test Supplier 01')).toBeNull();
    expect(screen.getByRole('radio', { name: /^To approve/ })).toHaveProp('accessibilityState', expect.objectContaining({ checked: true }));
  });

  it('opens on All for ?tab=approvals when the person may not approve', async () => {
    const server = createFakeServer();
    installGatePassRoutes(server, [pass(1), pending(2)]);
    await open(server, REQUESTER_CAPS, 'approvals');
    expect(await screen.findByText('GP-0001 · Test Supplier 01')).toBeTruthy();
    expect(screen.getByText('GP-0002 · Test Supplier 02')).toBeTruthy();
  });

  it('says "All caught up" when nothing waits', async () => {
    const server = createFakeServer();
    const portal = installGatePassRoutes(server, [pass(1)]);
    portal.approvals = [];
    await open(server, APPROVER_CAPS, 'approvals');
    expect(await screen.findByText('All caught up')).toBeTruthy();
  });
});

describe('the + button', () => {
  it('opens the new-pass form for a person who may create', async () => {
    const server = createFakeServer();
    installGatePassRoutes(server, [pass(1)]);
    const app = await open(server, REQUESTER_CAPS);
    await fireEvent.press(await screen.findByRole('button', { name: 'New gate pass' }));
    await waitFor(() => expect(app.router?.push).toHaveBeenCalledWith('/m/gate_pass/new'));
  });

  it('is not there without gate_pass.create', async () => {
    const server = createFakeServer();
    installGatePassRoutes(server, [pass(1)]);
    await open(server, ['gate_pass.access', 'gate_pass.menu']);
    await screen.findByText('GP-0001 · Test Supplier 01');
    expect(screen.queryByRole('button', { name: 'New gate pass' })).toBeNull();
  });
});
