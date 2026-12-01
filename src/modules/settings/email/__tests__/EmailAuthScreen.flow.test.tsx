/**
 * The Email authentication screen through the harness (SET-10 and SET-11): the form with its validation, the write-only
 * password, the TLS | SSL | None choice, "Send test email" (to the person's own address, through the saved settings, with the
 * 429), the capability gate and offline.
 */
import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { apiError, forbidden, ok, renderWithApp } from '@/testing';

import { EmailAuthScreen } from '../screens/EmailAuthScreen';
import { EMAIL_AUTH_ACCESS, SETTINGS_ACCESS, createMailPortal, type MailPortalOptions } from '../testing/portal';

const PUT = 'PUT /admin/settings/email-authentication';
const TEST = 'POST /admin/settings/email-authentication/test';

async function open(options: MailPortalOptions & { caps?: string[] } = {}) {
  const portal = createMailPortal(options);
  const app = await renderWithApp(<EmailAuthScreen />, {
    session: 'admin',
    caps: options.caps ?? [SETTINGS_ACCESS, EMAIL_AUTH_ACCESS],
    server: portal.server,
  });
  return { portal, app };
}

const type = async (id: string, text: string) => fireEvent.changeText(await screen.findByTestId(id), text);
const save = async () => fireEvent.press(await screen.findByRole('button', { name: 'Save' }));
const value = (id: string) => String(screen.getByTestId(id).props.value);

beforeEach(() => resetNetMonitor());

describe('opening the screen', () => {
  it('shows the saved settings, with the password field EMPTY and saying that one is saved', async () => {
    await open();

    expect(await screen.findByTestId('mail-host')).toBeTruthy();
    expect(value('mail-host')).toBe('mail.example.test');
    expect(value('mail-port')).toBe('587');
    expect(value('mail-username')).toBe('sender');
    expect(value('mail-from-email')).toBe('portal@example.test');
    expect(value('mail-from-name')).toBe('Test Resort');

    const password = screen.getByTestId('mail-password');
    expect(password.props.value).toBe('');
    expect(password.props.placeholder).toBe('Saved · type to replace');
    expect(password.props.secureTextEntry).toBe(true);
    expect(screen.getByText('ENCRYPTION')).toBeTruthy();
  });

  it('asks for a password plainly when none is saved', async () => {
    await open({ state: { password_configured: false } });

    expect((await screen.findByTestId('mail-password')).props.placeholder).toBe('Enter the password');
  });

  it('offers TLS, SSL and None, with the saved one chosen', async () => {
    await open({ state: { smtp_encryption: 'ssl', smtp_port: 465 } });
    await screen.findByTestId('mail-host');

    expect(screen.getByRole('radio', { name: 'TLS' }).props.accessibilityState).toMatchObject({ checked: false });
    expect(screen.getByRole('radio', { name: 'SSL' }).props.accessibilityState).toMatchObject({ checked: true });
    expect(screen.getByRole('radio', { name: 'None' }).props.accessibilityState).toMatchObject({ checked: false });
  });

  it('never draws a password, even one the server sent by mistake, and never keeps it in the cache', async () => {
    const portal = createMailPortal();
    portal.server.get('/admin/settings/email-authentication', () =>
      ok({ ...portal.state, smtp_password: 'MARKER-SECRET-PASSWORD', password: 'MARKER-SECRET-PASSWORD' }),
    );
    const app = await renderWithApp(<EmailAuthScreen />, {
      session: 'admin',
      caps: [SETTINGS_ACCESS, EMAIL_AUTH_ACCESS],
      server: portal.server,
    });
    await screen.findByTestId('mail-password');

    expect(screen.queryByDisplayValue(/MARKER-SECRET-PASSWORD/)).toBeNull();
    expect(screen.queryByPlaceholderText(/MARKER-SECRET-PASSWORD/)).toBeNull();
    expect(screen.queryByText(/MARKER-SECRET-PASSWORD/, { includeHiddenElements: true })).toBeNull();
    expect(JSON.stringify(app.client.getQueryCache().getAll().map((query) => query.state.data))).not.toContain('MARKER-SECRET-PASSWORD');
  });

  it('keeps the answer out of the phone’s disk', async () => {
    const { app } = await open();
    await screen.findByTestId('mail-host');

    const query = app.client.getQueryCache().find({ queryKey: ['settings', 'email-authentication'] });
    expect(query?.meta).toMatchObject({ persist: false });
  });
});

describe('saving', () => {
  it('sends the port as a number, leaves the password out when none was typed, and says it saved', async () => {
    const { portal } = await open();
    await type('mail-from-name', 'Test Resort Mail');

    await save();

    expect(await screen.findByText('Email settings saved')).toBeTruthy();
    const [sent] = portal.server.requests(PUT);
    expect(sent.body).toEqual({
      smtp_host: 'mail.example.test',
      smtp_port: 587,
      smtp_encryption: 'tls',
      smtp_username: 'sender',
      from_email: 'portal@example.test',
      from_name: 'Test Resort Mail',
    });
    expect(Object.keys(sent.body as object)).not.toContain('smtp_password');
    expect(sent.idempotencyKey).toBeTruthy();
    expect(portal.passwords).toHaveLength(0);
  });

  it('sends the encryption that was chosen', async () => {
    const { portal } = await open();
    await fireEvent.press(await screen.findByRole('radio', { name: 'SSL' }));
    await type('mail-port', '465');

    await save();

    await screen.findByText('Email settings saved');
    expect(portal.server.requests(PUT)[0].body).toMatchObject({ smtp_encryption: 'ssl', smtp_port: 465 });
    expect(screen.getByRole('radio', { name: 'SSL' }).props.accessibilityState).toMatchObject({ checked: true });
  });

  it('sends a typed password, then empties the field again and still only hints that one is saved', async () => {
    const { portal } = await open({ state: { password_configured: false } });
    await type('mail-password', 'typed new password');

    await save();

    await screen.findByText('Email settings saved');
    expect(portal.server.requests(PUT)[0].body).toMatchObject({ smtp_password: 'typed new password' });
    expect(portal.passwords).toEqual(['typed new password']);
    await waitFor(() => expect(screen.getByTestId('mail-password').props.value).toBe(''));
    expect(screen.getByTestId('mail-password').props.placeholder).toBe('Saved · type to replace');
    expect(screen.queryByDisplayValue('typed new password')).toBeNull();
  });

  it('sends an emptied username as empty', async () => {
    const { portal } = await open();
    await type('mail-username', '');

    await save();

    await screen.findByText('Email settings saved');
    expect(portal.server.requests(PUT)[0].body).toMatchObject({ smtp_username: '' });
  });

  it('checks the form before it sends anything', async () => {
    const { portal } = await open();

    await type('mail-host', 'smtp://mail.example.test');
    await save();
    expect(await screen.findByText('Enter the SMTP host without a protocol or path.')).toBeTruthy();

    await type('mail-host', 'mail.example.test');
    await type('mail-port', '70000');
    await save();
    expect(await screen.findByText('The port must be a number from 1 to 65535.')).toBeTruthy();

    await type('mail-port', '587');
    await type('mail-from-email', 'not-an-address');
    await save();
    expect(await screen.findByText('Enter a valid email address.')).toBeTruthy();

    await type('mail-from-email', 'portal@example.test');
    await type('mail-from-name', '  ');
    await save();
    expect(await screen.findByText('Enter the from name.')).toBeTruthy();

    expect(portal.server.requests(PUT)).toHaveLength(0);
  });

  it('puts the server’s message under the field it names', async () => {
    const { portal } = await open();
    portal.server.failNext(
      apiError('validation_failed', 'Please check the form.', 422, { fields: { from_email: ['The from email must be a valid email address.'] } }),
      { match: PUT },
    );

    await save();

    expect(await screen.findByText('The from email must be a valid email address.')).toBeTruthy();
    expect(screen.queryByText('Email settings saved')).toBeNull();
  });

  it('says it could not save when the request fails, and keeps what was typed', async () => {
    const { portal } = await open();
    portal.server.failNext(apiError('server_error', 'Something broke.', 500), { match: PUT });
    await type('mail-from-name', 'Test Resort Mail');

    await save();

    expect(await screen.findByText('Something went wrong on our side. Try again in a moment.')).toBeTruthy();
    expect(value('mail-from-name')).toBe('Test Resort Mail');
  });

  it('sends one request for a second tap while the first is still out', async () => {
    const { portal } = await open();
    await type('mail-from-name', 'Test Resort Mail');
    portal.gates.save.hold();

    const button = await screen.findByRole('button', { name: 'Save' });
    await fireEvent.press(button);
    await fireEvent.press(button);
    portal.gates.save.release();

    expect(await screen.findByText('Email settings saved')).toBeTruthy();
    expect(portal.server.requests(PUT)).toHaveLength(1);
  });
});

describe('Send test email', () => {
  it('says the mail goes to the person’s own address, and sends one request with a key and nothing else', async () => {
    const { portal } = await open();
    await screen.findByTestId('mail-host');

    expect(screen.getByText('The test email goes to your own address, so nobody else receives it.')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('mail-test'));

    expect(await screen.findByText('Test email sent to your own address')).toBeTruthy();
    const sent = portal.server.requests(TEST);
    expect(sent).toHaveLength(1);
    expect(sent[0].idempotencyKey).toBeTruthy();
    expect(sent[0].body).toEqual({});
    expect(portal.testEmail.sent).toBe(1);
  });

  it('never sends by itself: opening the screen and typing send nothing', async () => {
    const { portal } = await open();
    await type('mail-from-name', 'Test Resort Mail');

    expect(portal.server.requests(TEST)).toHaveLength(0);
  });

  it('waits for a save while the form has unsaved changes, because the test uses the saved settings', async () => {
    const { portal } = await open();
    await screen.findByTestId('mail-host');
    expect(screen.getByTestId('mail-test').props.accessibilityState?.disabled).toBeFalsy();

    await type('mail-host', 'other.example.test');

    expect(await screen.findByText('Save your changes first. The test email uses the saved settings.')).toBeTruthy();
    expect(screen.getByTestId('mail-test').props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(screen.getByTestId('mail-test'));
    expect(portal.server.requests(TEST)).toHaveLength(0);

    await save();
    await screen.findByText('Email settings saved');
    await waitFor(() => expect(screen.getByTestId('mail-test').props.accessibilityState?.disabled).toBeFalsy());
  });

  it('says to wait a minute on a 429', async () => {
    const { portal } = await open();
    portal.testEmail.fail = 'rate';
    await screen.findByTestId('mail-host');

    await fireEvent.press(screen.getByTestId('mail-test'));

    expect(await screen.findByText('Wait a minute before sending another test email.')).toBeTruthy();
    expect(portal.server.requests(TEST)).toHaveLength(1);
  });

  it('shows the server’s sentence when the mail server refuses it (502) or the person has no valid address (409)', async () => {
    const { portal } = await open();
    await screen.findByTestId('mail-host');

    portal.testEmail.fail = 'upstream';
    await fireEvent.press(screen.getByTestId('mail-test'));
    expect(await screen.findByText('The test email could not be sent. Check the saved settings and try again.')).toBeTruthy();

    portal.testEmail.fail = 'own';
    await fireEvent.press(screen.getByTestId('mail-test'));
    expect(
      await screen.findByText('Your account needs a valid email address before you can send a test email.'),
    ).toBeTruthy();
    expect(portal.testEmail.sent).toBe(0);
  });

  it('sends one request for a second tap while the first is still out', async () => {
    const { portal } = await open();
    await screen.findByTestId('mail-host');
    portal.gates.test.hold();

    await fireEvent.press(screen.getByTestId('mail-test'));
    await fireEvent.press(screen.getByTestId('mail-test'));
    portal.gates.test.release();

    expect(await screen.findByText('Test email sent to your own address')).toBeTruthy();
    expect(portal.server.requests(TEST)).toHaveLength(1);
  });
});

describe('offline', () => {
  it('keeps the values readable and greys Save, Send test email and every field', async () => {
    const { portal, app } = await open();
    await screen.findByTestId('mail-host');

    await app.setOnline(false);

    expect(await screen.findByText("Offline · settings can't be changed")).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Save' }).props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByTestId('mail-test').props.accessibilityState).toMatchObject({ disabled: true });
    for (const id of ['mail-host', 'mail-port', 'mail-username', 'mail-password', 'mail-from-email', 'mail-from-name']) {
      expect(screen.getByTestId(id).props.editable).toBe(false);
    }
    expect(screen.getByRole('radio', { name: 'TLS' }).props.accessibilityState).toMatchObject({ disabled: true });
    expect(value('mail-host')).toBe('mail.example.test');

    await fireEvent.press(screen.getByTestId('mail-test'));
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    expect(portal.server.requests(PUT)).toHaveLength(0);
    expect(portal.server.requests(TEST)).toHaveLength(0);
  });
});

describe('who may open it', () => {
  it('shows "You don’t have access" and no control with settings.access but WITHOUT settings.email_auth (a Super Admin)', async () => {
    const { portal } = await open({ caps: [SETTINGS_ACCESS] });

    expect(await screen.findByTestId('forbidden-state')).toBeTruthy();
    expect(screen.queryByTestId('mail-host')).toBeNull();
    expect(screen.queryByTestId('mail-test')).toBeNull();
    expect(portal.server.requests('/admin/settings/email-authentication')).toHaveLength(0);
  });

  it('shows no screen without any capability', async () => {
    const { portal } = await open({ caps: [] });

    expect(await screen.findByTestId('forbidden-state')).toBeTruthy();
    expect(portal.server.requests('/admin/settings/email-authentication')).toHaveLength(0);
  });

  it('shows "You don’t have access" when the server refuses a person whose capabilities were out of date', async () => {
    const portal = createMailPortal();
    portal.server.get('/admin/settings/email-authentication', forbidden());
    await renderWithApp(<EmailAuthScreen />, { session: 'admin', caps: [SETTINGS_ACCESS, EMAIL_AUTH_ACCESS], server: portal.server });

    expect(await screen.findByTestId('forbidden-state')).toBeTruthy();
    expect(screen.queryByTestId('mail-host')).toBeNull();
  });
});

describe('when the settings cannot be read', () => {
  it('shows an error with Try again, and the form once it works', async () => {
    const portal = createMailPortal();
    portal.server.failNext(apiError('server_error', 'Something broke.', 500), { match: 'GET /admin/settings/email-authentication', times: 1 });
    await renderWithApp(<EmailAuthScreen />, { session: 'admin', caps: [SETTINGS_ACCESS, EMAIL_AUTH_ACCESS], server: portal.server });

    expect(await screen.findByText("Couldn't load the email settings")).toBeTruthy();
    expect(screen.queryByTestId('mail-host')).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByTestId('mail-host')).toBeTruthy();
  });
});
