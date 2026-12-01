/**
 * /m/profile/security through the real app: the route file under src/app/m/profile/security, the boot gate and the navigator. It
 * proves the file is a route that renders the screen, that `?setup=pin|passkey` (the Home "Sign in faster" card) opens that sheet
 * on arrival, that the return link of the Google round trip (`?social=google&status=...`) is read as a hint, and that Back leaves.
 */
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import * as Passkeys from 'react-native-passkeys';

import { resetNetMonitor } from '@/lib/net';
import { createFakeServer, meFixture, renderApp } from '@/testing';

import { installSecurityRoutes } from '../testing/portal';

async function start(portal: Parameters<typeof installSecurityRoutes>[1] = {}) {
  const server = createFakeServer();
  const state = installSecurityRoutes(server, portal);
  const me = meFixture('employee');
  me.capabilities = [...new Set([...me.capabilities, 'me.access', 'me.pin', 'me.passkey', 'me.social', 'profile.access'])].sort();
  const app = await renderApp({ session: me, server, manifests: [] });
  await screen.findByTestId('tabs-layout');
  return { app, server, portal: state };
}

async function push(href: string) {
  await act(async () => {
    router.push(href as never);
  });
}

beforeEach(() => {
  resetNetMonitor();
  (Passkeys.isSupported as jest.Mock).mockReturnValue(true);
});

describe('the security route', () => {
  it('opens /m/profile/security from its route file and shows the sections, with no sheet open', async () => {
    const { app } = await start();
    await push('/m/profile/security');

    expect(await screen.findByTestId('security-screen')).toBeTruthy();
    expect(app.pathname()).toBe('/m/profile/security');
    expect(await screen.findByTestId('security-pin')).toBeTruthy();
    expect(screen.queryByTestId('security-pin-sheet')).toBeNull();
    expect(screen.queryByTestId('security-passkey-sheet')).toBeNull();
  });

  it('opens the PIN sheet on arrival with ?setup=pin', async () => {
    await start();
    await push('/m/profile/security?setup=pin');

    expect(await screen.findByTestId('security-pin-sheet')).toBeTruthy();
    expect(screen.getByText('Set a PIN')).toBeTruthy();
  });

  it('opens the passkey sheet on arrival with ?setup=passkey', async () => {
    await start();
    await push('/m/profile/security?setup=passkey');

    expect(await screen.findByTestId('security-passkey-sheet')).toBeTruthy();
    expect(screen.getByTestId('security-passkey-continue')).toBeTruthy();
  });

  it('reads the Google return link as a hint: it reads the server and says its failure sentence', async () => {
    const { server } = await start();
    await push('/m/profile/security?social=google&status=expired');

    expect(await screen.findByText('That took too long. Try connecting Google again.')).toBeTruthy();
    expect(server.requests('GET /me/security').length).toBeGreaterThanOrEqual(1);
  });

  it('goes back to where it was opened from', async () => {
    const { app } = await start();
    await push('/m/profile/security');
    await screen.findByTestId('security-screen');

    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));

    await waitFor(() => expect(app.pathname()).not.toBe('/m/profile/security'));
  });
});
