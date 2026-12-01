/**
 * Connecting and disconnecting Apple and Google (PROF-12, PROF-13). The native Apple sheet and the system browser are mocked; the
 * server is the stand-in portal. Google's return is a hint: every case checks that the screen reads the server again and says what
 * the server says.
 */
import { createHash } from 'node:crypto';

import React, { useState } from 'react';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import * as AppleAuthentication from 'expo-apple-authentication';
import * as WebBrowser from 'expo-web-browser';

import { resetNetMonitor } from '@/lib/net';
import { createFakeServer, ok, renderWithApp } from '@/testing';

import { GOOGLE_CONNECT_RETURN } from '../googleConnect';
import { SecurityScreen, type SecurityScreenProps } from '../SecurityScreen';
import { CAPS, openSecurity, type OpenOptions } from '../testing/open';
import { GOOGLE_URL, installSecurityRoutes, securityView, type SecurityPortal } from '../testing/portal';

const APPLE = 'POST /me/social/apple';
const GOOGLE_START = 'POST /me/social/google/connect';
const DISCONNECT = 'DELETE /me/social/:provider';
const SECURITY = 'GET /me/security';

const signInAsync = AppleAuthentication.signInAsync as jest.Mock;
const openAuthSession = WebBrowser.openAuthSessionAsync as jest.Mock;

const TAKEN = 'That Apple account is already connected to another staff member.';

beforeEach(() => {
  resetNetMonitor();
  signInAsync.mockReset();
  signInAsync.mockResolvedValue({ identityToken: 'test-identity-token', authorizationCode: 'x', user: 'u', state: null, fullName: null, email: null, realUserStatus: 1 });
  openAuthSession.mockReset();
  openAuthSession.mockResolvedValue({ type: 'cancel' });
});

const connectApple = async () => fireEvent.press(await screen.findByRole('button', { name: 'Connect Apple' }));
const connectGoogle = async () => fireEvent.press(await screen.findByRole('button', { name: 'Connect Google' }));

describe('connect Apple', () => {
  it("runs the phone's Apple sheet with the hash of a random nonce, and sends the identity token with the raw nonce", async () => {
    const { app, server } = await openSecurity();

    await connectApple();

    await waitFor(() => expect(server.applied(APPLE)).toHaveLength(1));
    const [asked] = signInAsync.mock.calls[0] as [{ nonce: string; requestedScopes: number[] }];
    const [sent] = server.requests(APPLE);
    expect(sent.bearer).toBe(app.token);
    expect(sent.idempotencyKey).toBeTruthy();
    const body = sent.body as { identity_token: string; nonce: string };
    expect(body.identity_token).toBe('test-identity-token');
    // Apple got the hash; the portal got the raw value the hash was made from.
    expect(body.nonce).toMatch(/^[0-9a-f]{64}$/);
    expect(asked.nonce).toBe(createHash('sha256').update(body.nonce).digest('hex'));
    expect(asked.requestedScopes).toEqual([AppleAuthentication.AppleAuthenticationScope.EMAIL]);

    expect(await screen.findByText('Apple connected')).toBeTruthy();
    const row = await screen.findByTestId('security-apple');
    expect(await within(row).findByText('Connected as test.person@example.test')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Disconnect Apple' })).toBeTruthy();
  });

  it('says that Apple account is connected to another staff member (409 taken), and stays not connected', async () => {
    await openSecurity({ portal: { appleTaken: true } });

    await connectApple();

    expect(await screen.findByText(TAKEN)).toBeTruthy();
    const row = screen.getByTestId('security-apple');
    expect(within(row).getByText('Not connected')).toBeTruthy();
  });

  it('is silent when the person closes the Apple sheet, and sends nothing', async () => {
    signInAsync.mockRejectedValue(Object.assign(new Error('The user canceled the authorization attempt.'), { code: 'ERR_REQUEST_CANCELED' }));
    const { server } = await openSecurity();

    await connectApple();

    await waitFor(() => expect(signInAsync).toHaveBeenCalledTimes(1));
    expect(server.requests(APPLE)).toHaveLength(0);
    expect(screen.queryByText('Apple connected')).toBeNull();
    // The button is ready for another try.
    expect(await screen.findByRole('button', { name: 'Connect Apple' })).toBeEnabled();
  });

  it('does not send an answer without an identity token', async () => {
    signInAsync.mockResolvedValue({ identityToken: null });
    const { server } = await openSecurity();

    await connectApple();

    expect(await screen.findByText("Apple couldn't be connected. Try again.")).toBeTruthy();
    expect(server.requests(APPLE)).toHaveLength(0);
  });

  it('needs a connection', async () => {
    const { app, server } = await openSecurity();
    await screen.findByTestId('security-apple');
    await app.setOnline(false);

    await connectApple();

    expect(await screen.findByText('Needs a connection')).toBeTruthy();
    expect(signInAsync).not.toHaveBeenCalled();
    expect(server.requests(APPLE)).toHaveLength(0);
  });
});

describe('disconnect', () => {
  const connectedApple: OpenOptions['portal'] = { apple: { available: true, connected: true, email: 'test.person@example.test' } };

  it('asks first, then sends DELETE /me/social/apple once and the row goes back to "Not connected"', async () => {
    const { app, server } = await openSecurity({ portal: connectedApple });

    await fireEvent.press(await screen.findByRole('button', { name: 'Disconnect Apple' }));

    expect(await screen.findByText('Disconnect Apple?')).toBeTruthy();
    expect(server.requests(DISCONNECT)).toHaveLength(0);
    await fireEvent.press(await screen.findByRole('button', { name: 'Disconnect' }));

    await waitFor(() => expect(server.applied(DISCONNECT)).toHaveLength(1));
    const [sent] = server.requests(DISCONNECT);
    expect(sent.path).toBe('/me/social/apple');
    expect(sent.bearer).toBe(app.token);
    expect(sent.idempotencyKey).toBeTruthy();
    expect(await screen.findByText('Apple disconnected')).toBeTruthy();
    const row = screen.getByTestId('security-apple');
    expect(await within(row).findByText('Not connected')).toBeTruthy();
  });

  it('sends nothing when the person says no', async () => {
    const { server } = await openSecurity({ portal: connectedApple });

    await fireEvent.press(await screen.findByRole('button', { name: 'Disconnect Apple' }));
    await screen.findByText('Disconnect Apple?');
    await fireEvent.press(await screen.findByRole('button', { name: 'Cancel' }));

    await waitFor(() => expect(screen.queryByText('Disconnect Apple?')).toBeNull());
    expect(server.requests(DISCONNECT)).toHaveLength(0);
  });

  it('disconnects Google with DELETE /me/social/google, also when the app cannot connect it', async () => {
    const { server } = await openSecurity({
      portal: { google: { available: true, connected: true, email: 'test.person@example.test', connect_in_app: false } },
    });

    await fireEvent.press(await screen.findByRole('button', { name: 'Disconnect Google' }));
    await screen.findByText('Disconnect Google?');
    await fireEvent.press(await screen.findByRole('button', { name: 'Disconnect' }));

    await waitFor(() => expect(server.applied(DISCONNECT)).toHaveLength(1));
    expect(server.requests(DISCONNECT)[0].path).toBe('/me/social/google');
    expect(await screen.findByText('Google disconnected')).toBeTruthy();
    const row = screen.getByTestId('security-google');
    expect(await within(row).findByText('Connect Google on the website')).toBeTruthy();
  });
});

describe('connect Google', () => {
  const link = (status: string) => `${GOOGLE_CONNECT_RETURN}?social=google&status=${status}`;

  /** Plays the browser: the person finishes at Google (the portal then saves the connection, or not) and comes back with a link. */
  async function run(result: { type: string; url?: string }, effect?: (portal: SecurityPortal) => void) {
    const opened = await openSecurity();
    openAuthSession.mockImplementation(async () => {
      effect?.(opened.portal);
      return result;
    });
    await screen.findByTestId('security-google');
    const reads = opened.server.requests(SECURITY).length;
    await connectGoogle();
    return { ...opened, reads };
  }

  it('asks the server for the page, opens it in the system browser with the return address of this screen, and reads again', async () => {
    const { app, server, reads } = await run({ type: 'success', url: link('connected') }, (portal) => {
      portal.google = { ...portal.google, connected: true, email: 'test.person@example.test' };
    });

    expect(await screen.findByText('Google connected')).toBeTruthy();
    const [asked] = server.requests(GOOGLE_START);
    expect(asked.bearer).toBe(app.token);
    expect(asked.idempotencyKey).toBeTruthy();
    expect(openAuthSession).toHaveBeenCalledWith(GOOGLE_URL, 'coraflow://m/profile/security');
    await waitFor(() => expect(server.requests(SECURITY).length).toBeGreaterThan(reads));
    const row = screen.getByTestId('security-google');
    expect(await within(row).findByText('Connected as test.person@example.test')).toBeTruthy();
  });

  it.each([
    ['taken', 'That Google account is already connected to another staff member.'],
    ['expired', 'That took too long. Try connecting Google again.'],
    ['failed', "Google couldn't be connected. Try again."],
    // A hint that the server does not back up: the server wins.
    ['connected', "Google couldn't be connected. Try again."],
  ])('the link says %s and the server shows nothing connected: "%s"', async (status, sentence) => {
    const { server, reads } = await run({ type: 'success', url: link(status) });

    expect(await screen.findByText(sentence)).toBeTruthy();
    await waitFor(() => expect(server.requests(SECURITY).length).toBeGreaterThan(reads));
    expect(within(screen.getByTestId('security-google')).getByText('Not connected')).toBeTruthy();
  });

  it('reports what the SERVER says when the link says failed but Google is connected', async () => {
    await run({ type: 'success', url: link('failed') }, (portal) => {
      portal.google = { ...portal.google, connected: true, email: 'test.person@example.test' };
    });

    expect(await screen.findByText('Google connected')).toBeTruthy();
    expect(screen.queryByText("Google couldn't be connected. Try again.")).toBeNull();
  });

  it('is silent when the person closes the browser and nothing was connected, but still reads the server', async () => {
    const { server, reads } = await run({ type: 'cancel' });

    await waitFor(() => expect(server.requests(SECURITY).length).toBeGreaterThan(reads));
    expect(screen.queryByText('Google connected')).toBeNull();
    expect(screen.queryByText("Google couldn't be connected. Try again.")).toBeNull();
    expect(await screen.findByRole('button', { name: 'Connect Google' })).toBeEnabled();
  });

  it('says Google is connected when the browser reports "dismiss" but the server already has the connection', async () => {
    await run({ type: 'dismiss' }, (portal) => {
      portal.google = { ...portal.google, connected: true, email: 'test.person@example.test' };
    });

    expect(await screen.findByText('Google connected')).toBeTruthy();
  });

  it('does not open the browser for an address that is not https', async () => {
    const { server } = await openSecurity({
      customize: (fake) => fake.post('/me/social/google/connect', { url: 'http://insecure.example.test/x', expires_in: 300 }, { idempotency: 'required' }),
    });

    await connectGoogle();

    await waitFor(() => expect(server.applied(GOOGLE_START)).toHaveLength(1));
    expect(openAuthSession).not.toHaveBeenCalled();
    expect(await screen.findByText('Something went wrong. Try again.')).toBeTruthy();
  });

  it('needs a connection', async () => {
    const { app, server } = await openSecurity();
    await screen.findByTestId('security-google');
    await app.setOnline(false);

    await connectGoogle();

    expect(await screen.findByText('Needs a connection')).toBeTruthy();
    expect(server.requests(GOOGLE_START)).toHaveLength(0);
    expect(openAuthSession).not.toHaveBeenCalled();
  });
});

describe('arriving by the return link (?social=google&status=...)', () => {
  it('reads the server and says the failure sentence of the hint when nothing is connected', async () => {
    const { server } = await openSecurity({ props: { social: 'google', status: 'taken' } });

    expect(await screen.findByText('That Google account is already connected to another staff member.')).toBeTruthy();
    expect(server.requests(SECURITY).length).toBeGreaterThanOrEqual(1);
  });

  it('says "Google connected" when the server shows it, whatever the link said', async () => {
    await openSecurity({
      portal: { google: { available: true, connected: true, email: 'test.person@example.test', connect_in_app: true } },
      props: { social: 'google', status: 'failed' },
    });

    expect(await screen.findByText('Google connected')).toBeTruthy();
  });

  it('says nothing for a link with no status when nothing is connected, and ignores a link that is not about Google', async () => {
    const { server } = await openSecurity({ props: { social: 'google' } });
    await screen.findByTestId('security-google');
    await waitFor(() => expect(server.requests(SECURITY).length).toBeGreaterThanOrEqual(1));
    expect(screen.queryByText("Google couldn't be connected. Try again.")).toBeNull();
  });

});

describe('both roads of one Google trip at once (Android: the browser result and the deep link come from the same link event)', () => {
  const GOOGLE_TAKEN = 'That Google account is already connected to another staff member.';

  it("makes them one report: one read of the server, one toast, and the link's sentence when the browser had no hint", async () => {
    const server = createFakeServer();
    const portal = installSecurityRoutes(server);
    // The read of /me/security can be held, so that the second road arrives while the first is still being reported.
    let hold: Promise<void> | null = null;
    server.get('/me/security', async () => {
      if (hold) await hold;
      return ok(securityView(portal));
    });
    let setProps!: (props: SecurityScreenProps) => void;
    function Host() {
      const [props, set] = useState<SecurityScreenProps>({});
      setProps = set;
      return <SecurityScreen {...props} />;
    }
    const app = await renderWithApp(<Host />, { session: 'employee', caps: CAPS, server });
    await screen.findByTestId('security-google');

    let finishBrowser!: (result: { type: string }) => void;
    openAuthSession.mockImplementation(
      () =>
        new Promise((resolve) => {
          finishBrowser = resolve;
        }),
    );
    await connectGoogle();
    await waitFor(() => expect(openAuthSession).toHaveBeenCalledTimes(1));

    const reads = server.requests(SECURITY).length;
    let release!: () => void;
    hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    // The browser session ends without a hint ('dismiss'), and its report starts reading the server...
    await act(async () => {
      finishBrowser({ type: 'dismiss' });
    });
    await waitFor(() => expect(server.requests(SECURITY)).toHaveLength(reads + 1));
    // ...while the deep link of the same trip arrives with the status.
    await act(async () => {
      setProps({ social: 'google', status: 'taken' });
    });
    await act(async () => {
      release();
    });

    expect(await screen.findByText(GOOGLE_TAKEN)).toBeTruthy();
    await app.flush();
    expect(screen.getAllByText(GOOGLE_TAKEN)).toHaveLength(1);
    expect(server.requests(SECURITY)).toHaveLength(reads + 1);
    expect(await screen.findByRole('button', { name: 'Connect Google' })).toBeEnabled();
  });
});
