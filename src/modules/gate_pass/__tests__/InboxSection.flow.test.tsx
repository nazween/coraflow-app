import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';

import { createRegistry } from '@/lib/modules';
import { resetNetMonitor } from '@/lib/net';
import { invalidateForNotice } from '@/lib/query';
import { apiError, createFakeServer, forbidden, renderWithApp } from '@/testing';

import { InboxSection } from '../components/InboxSection';
import manifest from '../module';
import { APPROVER_CAPS, installGatePassRoutes, pending } from '../testing/fixtures';

const manifests = [manifest];

beforeEach(() => {
  resetNetMonitor();
});

async function open(server = createFakeServer(), caps: string[] = APPROVER_CAPS) {
  return renderWithApp(<InboxSection />, { session: 'hod', caps, server, manifests });
}

describe('the Inbox section', () => {
  it('draws at most three of the passes that wait, and "See all", with no title and no count of its own', async () => {
    const server = createFakeServer();
    installGatePassRoutes(server, [pending(1), pending(2), pending(3), pending(4)]);
    await open(server);

    expect(await screen.findByText('GP-0001 · Test Supplier 01')).toBeTruthy();
    expect(screen.getByText('GP-0003 · Test Supplier 03')).toBeTruthy();
    expect(screen.queryByText('GP-0004 · Test Supplier 04')).toBeNull();
    expect(screen.getByRole('button', { name: 'See all' })).toBeTruthy();
    // The host (the Inbox tab) draws the title and the count.
    expect(screen.queryByText('Gate passes')).toBeNull();
    expect(screen.queryByText('4')).toBeNull();
    // It reads the To approve list, and nothing else.
    expect(server.requests('GET /gate-passes/approvals').length).toBeGreaterThan(0);
    expect(server.requests('GET /gate-passes')).toHaveLength(0);
  });

  it('opens a pass from its row and the To approve tab from "See all"', async () => {
    const server = createFakeServer();
    installGatePassRoutes(server, [pending(1)]);
    const app = await open(server);

    await fireEvent.press(await screen.findByRole('button', { name: /^Gate pass GP-0001/ }));
    expect(app.router?.push).toHaveBeenCalledWith('/m/gate_pass/11');
    await fireEvent.press(screen.getByRole('button', { name: 'See all' }));
    expect(app.router?.push).toHaveBeenCalledWith('/m/gate_pass?tab=approvals');
  });

  it('says nothing waits when the list is empty', async () => {
    const server = createFakeServer();
    installGatePassRoutes(server, []);
    await open(server);
    expect(await screen.findByText('Nothing to approve')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'See all' })).toBeNull();
  });

  it('shows an error with "Try again", and "no access" for a 403', async () => {
    const server = createFakeServer();
    installGatePassRoutes(server, [pending(1)]);
    server.failNext(apiError('server_error', 'Something went wrong.', 500), { match: 'GET /gate-passes/approvals', times: 4 });
    await open(server);
    const retry = await screen.findByRole('button', { name: 'Try again' }, { timeout: 15000 });
    server.clearFailures();
    await fireEvent.press(retry);
    expect(await screen.findByText('GP-0001 · Test Supplier 01')).toBeTruthy();

    const other = createFakeServer();
    installGatePassRoutes(other, [pending(1)]);
    other.get('/gate-passes/approvals', forbidden());
    await open(other);
    expect(await screen.findByTestId('gate-pass-inbox-forbidden')).toBeTruthy();
  });

  it("is refreshed by the module's change notice", async () => {
    const server = createFakeServer();
    const portal = installGatePassRoutes(server, [pending(1), pending(2)]);
    const app = await open(server);
    expect(await screen.findByText('GP-0002 · Test Supplier 02')).toBeTruthy();

    portal.approvals = [12];
    const registry = createRegistry(manifests);
    await act(async () => {
      await invalidateForNotice(app.client, registry.noticeKeys({ module: 'gate_pass', entity: 'pass', id: 11, action: 'approved', version: 5 }));
    });
    await waitFor(() => expect(screen.queryByText('GP-0001 · Test Supplier 01')).toBeNull());
    expect(screen.getByText('GP-0002 · Test Supplier 02')).toBeTruthy();
  });

  it('is only offered to a person who may approve', () => {
    const registry = createRegistry(manifests);
    expect(registry.inboxSections(APPROVER_CAPS).map((section) => section.title)).toEqual(['Gate passes']);
    expect(registry.inboxSections(['gate_pass.access', 'gate_pass.approvals', 'gate_pass.create'])).toEqual([]);
  });
});
