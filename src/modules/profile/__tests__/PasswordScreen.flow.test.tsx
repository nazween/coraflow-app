/**
 * Change password through the harness (acceptance 9 and 10): three secure fields, the rule line, the server's 422 sentences under
 * their fields, the wait of a 429, the success toast and the way back, and the offline state.
 */
import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { apiError, createFakeServer, noContent, renderWithApp } from '@/testing';

import { TEST_PASSWORD, installProfileRoutes } from '../components/portal.testing';
import manifest from '../module';
import { PasswordScreen } from '../screens/PasswordScreen';

const NEW_PASSWORD = 'brand-new-pass-1';

async function openPassword(options: { offline?: boolean } = {}) {
  const server = createFakeServer();
  const portal = installProfileRoutes(server);
  const app = await renderWithApp(<PasswordScreen />, { session: 'employee', server, manifests: [manifest], offline: options.offline });
  await screen.findByTestId('password-save');
  return { app, server, portal };
}

async function fill(current: string, next: string, again: string = next) {
  await fireEvent.changeText(screen.getByTestId('current-password'), current);
  await fireEvent.changeText(screen.getByTestId('new-password'), next);
  await fireEvent.changeText(screen.getByTestId('confirm-password'), again);
}

beforeEach(() => {
  resetNetMonitor();
});

describe('the form', () => {
  it('has three secure fields with the rule line under the new password', async () => {
    await openPassword();

    for (const id of ['current-password', 'new-password', 'confirm-password']) {
      expect(screen.getByTestId(id).props.secureTextEntry).toBe(true);
    }
    expect(screen.getByLabelText('Current password')).toBeTruthy();
    expect(screen.getByLabelText('New password')).toBeTruthy();
    expect(screen.getByLabelText('Confirm new password')).toBeTruthy();
    expect(screen.getByText('At least 8 characters, different from your current password')).toBeTruthy();
    // Each field can be revealed.
    expect(screen.getAllByRole('button', { name: 'Show password' })).toHaveLength(3);
  });

  it('reveals a field with its button', async () => {
    await openPassword();
    await fireEvent.press(screen.getAllByRole('button', { name: 'Show password' })[1]);
    expect(screen.getByTestId('new-password').props.secureTextEntry).toBe(false);
  });
});

describe('the rules, checked before anything is sent', () => {
  it('wants the current password, eight characters, the same twice, and not the old one', async () => {
    const { server } = await openPassword();

    await fireEvent.press(screen.getByTestId('password-save'));
    expect(await screen.findByText('Enter your current password.')).toBeTruthy();

    await fill(TEST_PASSWORD, 'short');
    await fireEvent.press(screen.getByTestId('password-save'));
    expect(await screen.findByText('The new password must be at least 8 characters.')).toBeTruthy();

    await fill(TEST_PASSWORD, NEW_PASSWORD, 'something-else-1');
    await fireEvent.press(screen.getByTestId('password-save'));
    expect(await screen.findByText('The two passwords do not match.')).toBeTruthy();

    await fill(TEST_PASSWORD, TEST_PASSWORD);
    await fireEvent.press(screen.getByTestId('password-save'));
    expect(await screen.findByText('The new password must be different from the current password.')).toBeTruthy();

    expect(server.requests('POST /me/password')).toHaveLength(0);
  });
});

describe('saving', () => {
  it('sends the three values, says "Password changed", reads me again and goes back', async () => {
    const { app, server, portal } = await openPassword();
    const meReads = server.requests('GET /me').length;
    await fill(TEST_PASSWORD, NEW_PASSWORD);

    await fireEvent.press(screen.getByTestId('password-save'));

    await waitFor(() => expect(server.applied('POST /me/password')).toHaveLength(1));
    const [sent] = server.requests('POST /me/password');
    expect(sent.body).toEqual({ current_password: TEST_PASSWORD, password: NEW_PASSWORD, password_confirmation: NEW_PASSWORD });
    expect(sent.idempotencyKey).toBeTruthy();
    expect(portal.password).toBe(NEW_PASSWORD);
    expect(await screen.findByText('Password changed')).toBeTruthy();
    // With nothing under the screen to go back to, it goes to the Me tab.
    await waitFor(() => expect(app.router?.replace).toHaveBeenCalledWith('/(tabs)/me'));
    await waitFor(() => expect(server.requests('GET /me').length).toBeGreaterThan(meReads));
  });

  it('puts a wrong current password under its field and stays', async () => {
    const { app, server } = await openPassword();
    await fill('not-my-password', NEW_PASSWORD);

    await fireEvent.press(screen.getByTestId('password-save'));

    expect(await screen.findByText('Your current password is not correct.')).toBeTruthy();
    expect(server.requests('POST /me/password')).toHaveLength(1);
    expect(app.router?.replace).not.toHaveBeenCalled();
    expect(screen.queryByText('Password changed')).toBeNull();
  });

  it('puts the server\'s sentence for the new password under it', async () => {
    const { server } = await openPassword();
    server.post(
      '/me/password',
      apiError('validation_failed', 'Please check the form.', 422, { fields: { password: ['Choose a password that is different from your current one.'] } }),
    );
    await fill(TEST_PASSWORD, NEW_PASSWORD);

    await fireEvent.press(screen.getByTestId('password-save'));

    expect(await screen.findByText('Choose a password that is different from your current one.')).toBeTruthy();
  });

  it('shows the wait when the portal says too many tries (429)', async () => {
    const { server, app } = await openPassword();
    server.post(
      '/me/password',
      apiError('rate_limited', 'Too many wrong passwords.', 429, { headers: { 'Retry-After': '300' } }),
    );
    await fill('not-my-password', NEW_PASSWORD);

    await fireEvent.press(screen.getByTestId('password-save'));

    const notice = await screen.findByTestId('password-notice');
    expect(within(notice).getByText('Too many wrong passwords. Try again in 5:00.')).toBeTruthy();
    expect(app.router?.replace).not.toHaveBeenCalled();
  });

  it('says it plainly when the connection is lost mid-way, and keeps what was typed', async () => {
    const { server } = await openPassword();
    server.failNext(apiError('server_error', 'Something went wrong.', 500), { match: 'POST /me/password' });
    await fill(TEST_PASSWORD, NEW_PASSWORD);

    await fireEvent.press(screen.getByTestId('password-save'));

    const notice = await screen.findByTestId('password-notice');
    expect(within(notice).getByText('Something went wrong on our side. Try again in a moment.')).toBeTruthy();
    expect(screen.getByTestId('new-password').props.value).toBe(NEW_PASSWORD);
  });

  it('sends once when the button is pressed twice while the first save is out', async () => {
    const { server } = await openPassword();
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.post(
      '/me/password',
      async () => {
        await gate;
        return noContent();
      },
      { idempotency: 'required' },
    );
    await fill(TEST_PASSWORD, NEW_PASSWORD);

    await fireEvent.press(screen.getByTestId('password-save'));
    await fireEvent.press(screen.getByTestId('password-save'));
    release();

    await waitFor(() => expect(server.applied('POST /me/password')).toHaveLength(1));
    expect(server.requests('POST /me/password')).toHaveLength(1);
  });
});

describe('offline', () => {
  it('dims the button and says why', async () => {
    const { app, server } = await openPassword();
    await fill(TEST_PASSWORD, NEW_PASSWORD);

    await app.setOnline(false);

    expect(await screen.findByTestId('password-offline')).toBeTruthy();
    expect(screen.getByText('Offline · changing your password needs a connection')).toBeTruthy();
    expect(screen.getByTestId('password-save')).toBeDisabled();
    expect(server.requests('POST /me/password')).toHaveLength(0);
  });
});
