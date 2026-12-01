import { Share } from 'react-native';
import { dehydrate } from '@tanstack/react-query';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { createPersister } from '@/lib/query';
import { createFakeServer, ok, renderWithApp, type FakeServer } from '@/testing';

import manifest from '../module';
import { QrScreen } from '../screens/QrScreen';
import { APPROVER_CAPS, installGatePassRoutes, pass, type QrRecord } from '../testing/fixtures';

const RECEIVER_URL = 'https://portal.example.test/gatepass/public/receiver/TESTTOKEN1';
const ITEMS_URL = 'https://portal.example.test/gatepass/public/items-received/TESTTOKEN2';
const manifests = [manifest];

beforeEach(() => {
  resetNetMonitor();
});

afterEach(() => {
  jest.restoreAllMocks();
});

async function open(server: FakeServer, qr: Partial<Record<number, QrRecord>>, caps: string[] = APPROVER_CAPS, id = '11') {
  installGatePassRoutes(server, [pass(1, { stage: 'receiver_pending' })], { qr: qr as Record<number, QrRecord> });
  return renderWithApp(<QrScreen id={id} />, { session: 'hod', caps, server, manifests });
}

describe('the codes', () => {
  it('asks the server when it opens, and shows the receiver form code while it is unused', async () => {
    const server = createFakeServer();
    await open(server, { 11: { receiver: { url: RECEIVER_URL, used: false }, items_received: null } });

    expect(await screen.findByTestId('gate-pass-qr-receiver')).toBeTruthy();
    expect(screen.getByTestId('gate-pass-qr-receiver-value')).toHaveTextContent(RECEIVER_URL);
    expect(screen.getByText('Receiver form')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Share link' })).toBeTruthy();
    expect(server.requests('GET /gate-passes/:id/qr-links')).toHaveLength(1);
    // The code is announced for what it opens.
    expect(screen.getByLabelText('QR code for gate pass GP-0001, receiver form')).toBeTruthy();
  });

  it('shows the items-received code once the receiver form is signed', async () => {
    const server = createFakeServer();
    await open(server, { 11: { receiver: { url: RECEIVER_URL, used: true }, items_received: { url: ITEMS_URL, used: false } } });

    expect(await screen.findByTestId('gate-pass-qr-items_received')).toBeTruthy();
    expect(screen.getByTestId('gate-pass-qr-items_received-value')).toHaveTextContent(ITEMS_URL);
    expect(screen.getByText('Items-received form')).toBeTruthy();
    expect(screen.queryByTestId('gate-pass-qr-receiver')).toBeNull();
  });

  it('explains what has to happen first when neither code exists', async () => {
    const server = createFakeServer();
    await open(server, { 11: { receiver: null, items_received: null } });

    expect(await screen.findByText('No codes yet')).toBeTruthy();
    expect(screen.getByText(/once Purchasing & Store, Finance and Security have all approved/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Share link' })).toBeNull();
  });

  it('says both forms are signed when both are used', async () => {
    const both = createFakeServer();
    await open(both, { 11: { receiver: { url: RECEIVER_URL, used: true }, items_received: { url: ITEMS_URL, used: true } } });
    expect(await screen.findByText('Both forms are signed')).toBeTruthy();
  });

  it('says the next code is not ready when only the receiver form is signed', async () => {
    const server = createFakeServer();
    await open(server, { 11: { receiver: { url: RECEIVER_URL, used: true }, items_received: null } });
    expect(await screen.findByText('Receiver form signed')).toBeTruthy();
  });

  it('shares the link as text, and does not complain when the person closes the share sheet', async () => {
    const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'dismissedAction' });
    const server = createFakeServer();
    await open(server, { 11: { receiver: { url: RECEIVER_URL, used: false }, items_received: null } });

    await fireEvent.press(await screen.findByRole('button', { name: 'Share link' }));
    await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
    expect(share).toHaveBeenCalledWith({ message: `Receiver form for gate pass GP-0001: ${RECEIVER_URL}` });
  });

  it('says a connection is needed when the phone is offline and nothing is loaded', async () => {
    const server = createFakeServer();
    installGatePassRoutes(server, [pass(1, { stage: 'receiver_pending' })]);
    // The answer is held back, so the screen has nothing to show when the connection goes.
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.get('/gate-passes/:id/qr-links', async () => {
      await held;
      return ok({ receiver: { url: RECEIVER_URL, used: false }, items_received: null });
    });
    const app = await renderWithApp(<QrScreen id="11" />, { session: 'hod', caps: APPROVER_CAPS, server, manifests });
    await screen.findByTestId('gate-pass-qr-skeleton');

    await app.setOnline(false);
    expect(await screen.findByText('A connection is needed')).toBeTruthy();
    expect(screen.queryByTestId('gate-pass-qr-receiver')).toBeNull();

    await app.setOnline(true);
    release();
    expect(await screen.findByTestId('gate-pass-qr-receiver')).toBeTruthy();
  });

  it('keeps showing a code that is already on screen when the phone goes offline, and says it may be out of date', async () => {
    const server = createFakeServer();
    const app = await open(server, { 11: { receiver: { url: RECEIVER_URL, used: false }, items_received: null } });
    await screen.findByTestId('gate-pass-qr-receiver');

    await app.setOnline(false);
    expect(await screen.findByText('Checked before you went offline')).toBeTruthy();
    expect(screen.getByTestId('gate-pass-qr-receiver')).toBeTruthy();
  });

  it('shows "no access" without gate_pass.access, and asks the server for nothing', async () => {
    const server = createFakeServer();
    await open(server, {}, ['gate_pass.menu']);
    expect(await screen.findByTestId('gate-pass-qr-forbidden')).toBeTruthy();
    expect(server.requests('GET /gate-passes/:id/qr-links')).toHaveLength(0);
  });

  it('says the pass is not available for a 404', async () => {
    const server = createFakeServer();
    await open(server, {}, APPROVER_CAPS, '999');
    expect(await screen.findByTestId('gate-pass-qr-missing')).toBeTruthy();
  });
});

describe('privacy: the links never reach the disk', () => {
  it('keeps the links out of the saved cache while the pass is saved', async () => {
    const server = createFakeServer();
    const app = await open(server, { 11: { receiver: { url: RECEIVER_URL, used: false }, items_received: null } });
    await screen.findByTestId('gate-pass-qr-receiver');
    await waitFor(() => expect(app.client.getQueryCache().find({ queryKey: ['gate_pass', 'detail', 11] })?.state.status).toBe('success'));

    const held = app.client.getQueryCache().findAll({ queryKey: ['gate_pass'] });
    expect(held.map((query) => query.queryKey[1])).toEqual(expect.arrayContaining(['qr-links', 'detail']));

    const persistence = createPersister({ getUserId: () => 9001, isSharedDevice: () => false, noPersistModules: [], storage: null });
    const saved = dehydrate(app.client, persistence.dehydrateOptions)
      .queries.map((query) => query.queryKey)
      .filter((key) => key[0] === 'gate_pass');
    expect(saved.map((key) => key[1])).toContain('detail');
    expect(saved.map((key) => key[1])).not.toContain('qr-links');
    expect(JSON.stringify(dehydrate(app.client))).toContain('TESTTOKEN1');
    expect(JSON.stringify(dehydrate(app.client, persistence.dehydrateOptions))).not.toContain('TESTTOKEN1');
  });
});
