/**
 * The Gateway settings screen through the harness (SET-05): the address, the instance and the write-only API key. The
 * secret rules come first: the key field is empty when the screen opens, a saved key is only ever hinted at by the placeholder,
 * a key the server (wrongly) sent is never drawn, and an empty key leaves the saved one alone.
 */
import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { apiError, ok, renderWithApp, validationFailed } from '@/testing';

import { GatewayScreen } from '../screens/GatewayScreen';
import { SETTINGS_ACCESS, createPortal, type PortalOptions } from '../testing/portal';

async function open(options: PortalOptions & { caps?: string[] } = {}) {
  const portal = createPortal(options);
  const app = await renderWithApp(<GatewayScreen />, {
    session: 'admin',
    caps: options.caps ?? [SETTINGS_ACCESS],
    server: portal.server,
  });
  return { portal, app };
}

const PUT = 'PUT /admin/notification-settings/evolution';
const type = async (id: string, text: string) => fireEvent.changeText(await screen.findByTestId(id), text);
const save = async () => fireEvent.press(await screen.findByRole('button', { name: 'Save' }));

beforeEach(() => resetNetMonitor());

describe('opening the screen', () => {
  it('shows the saved address and instance, and an EMPTY key field that says a key is saved', async () => {
    await open();

    expect((await screen.findByTestId('gateway-base-url')).props.value).toBe('https://gateway.example.test');
    expect(screen.getByTestId('gateway-instance').props.value).toBe('test-instance');
    const key = screen.getByTestId('gateway-api-key');
    expect(key.props.value).toBe('');
    expect(key.props.placeholder).toBe('Saved · type to replace');
    expect(key.props.secureTextEntry).toBe(true);
    expect(key.props.accessibilityLabel).toBe('API KEY');
    expect(screen.getByText('The API key stays on the portal and is never shown again. Leave it empty to keep the saved key.')).toBeTruthy();
  });

  it('asks for a key plainly when none is saved', async () => {
    await open({ settings: { gateway: { provider: 'evolution', base_url: 'https://gateway.example.test', instance: 'test-instance', key_configured: false } } });

    expect((await screen.findByTestId('gateway-api-key')).props.placeholder).toBe('Paste the API key');
  });

  it('never draws a key, even one the server sent by mistake, and never keeps it in the cache', async () => {
    const portal = createPortal();
    portal.server.get('/admin/notification-settings', () =>
      ok({
        channels: { email_enabled: true, whatsapp_enabled: true },
        preferred_mobile_channel: null,
        gateway: {
          provider: 'evolution',
          base_url: 'https://gateway.example.test',
          instance: 'test-instance',
          key_configured: true,
          api_key: 'MARKER-SECRET-KEY',
          evolution_api_key: 'MARKER-SECRET-KEY',
        },
        exit_pass: { whatsapp_enabled: true, email_enabled: false },
      }),
    );
    const app = await renderWithApp(<GatewayScreen />, { session: 'admin', caps: [SETTINGS_ACCESS], server: portal.server });
    await screen.findByTestId('gateway-api-key');

    expect(screen.queryByDisplayValue(/MARKER-SECRET-KEY/)).toBeNull();
    expect(screen.queryByPlaceholderText(/MARKER-SECRET-KEY/)).toBeNull();
    expect(screen.queryByText(/MARKER-SECRET-KEY/, { includeHiddenElements: true })).toBeNull();
    expect(JSON.stringify(app.client.getQueryCache().getAll().map((query) => query.state.data))).not.toContain('MARKER-SECRET-KEY');
  });

  it('shows no screen and asks for nothing without settings.access', async () => {
    const { portal } = await open({ caps: [] });

    expect(await screen.findByTestId('forbidden-state')).toBeTruthy();
    expect(screen.queryByTestId('gateway-api-key')).toBeNull();
    expect(portal.server.requests('/admin/notification-settings')).toHaveLength(0);
  });
});

describe('saving', () => {
  it('leaves the key out of the body when none was typed, and says it saved', async () => {
    const { portal } = await open();
    await type('gateway-instance', 'other-instance');

    await save();

    expect(await screen.findByText('Gateway settings saved')).toBeTruthy();
    const [sent] = portal.server.requests(PUT);
    expect(sent.body).toEqual({ base_url: 'https://gateway.example.test', instance: 'other-instance' });
    expect(Object.keys(sent.body as object)).not.toContain('api_key');
    expect(Object.keys(sent.body as object)).not.toContain('provider');
    expect(sent.idempotencyKey).toBeTruthy();
    expect(portal.settings.gateway.instance).toBe('other-instance');
  });

  it('sends a typed key, then empties the field again and still only hints that one is saved', async () => {
    const { portal } = await open({ settings: { gateway: { provider: 'evolution', base_url: 'https://gateway.example.test', instance: 'test-instance', key_configured: false } } });
    await type('gateway-api-key', 'typed-new-key');

    await save();

    await screen.findByText('Gateway settings saved');
    expect(portal.server.requests(PUT)[0].body).toEqual({
      base_url: 'https://gateway.example.test',
      instance: 'test-instance',
      api_key: 'typed-new-key',
    });
    await waitFor(() => expect(screen.getByTestId('gateway-api-key').props.value).toBe(''));
    expect(screen.getByTestId('gateway-api-key').props.placeholder).toBe('Saved · type to replace');
    expect(screen.queryByDisplayValue('typed-new-key')).toBeNull();
  });

  it('shows the new address after a save and keeps it in the cache', async () => {
    const { app } = await open();
    await type('gateway-base-url', 'https://other.example.test');

    await save();

    await screen.findByText('Gateway settings saved');
    expect(screen.getByTestId('gateway-base-url').props.value).toBe('https://other.example.test');
    const cached = app.client.getQueryData<{ data: { gateway: { base_url: string } } }>(['settings', 'notifications']);
    expect(cached?.data.gateway.base_url).toBe('https://other.example.test');
  });

  it('checks the address before it sends anything', async () => {
    const { portal } = await open();

    await type('gateway-base-url', 'gateway.example.test');
    await save();
    expect(await screen.findByText('The gateway address must start with http:// or https://.')).toBeTruthy();

    await type('gateway-base-url', '   ');
    await save();
    expect(await screen.findByText('Enter the gateway address.')).toBeTruthy();

    await type('gateway-base-url', 'https://gateway.example.test');
    await type('gateway-instance', '  ');
    await save();
    expect(await screen.findByText('Enter the instance name.')).toBeTruthy();

    expect(portal.server.requests(PUT)).toHaveLength(0);
  });

  it('puts the server’s message under the field it names', async () => {
    const { portal } = await open();
    portal.server.failNext(validationFailed({ base_url: ['Enter the gateway address as a full web address.'] }), { match: PUT });

    await save();

    expect(await screen.findByText('Enter the gateway address as a full web address.')).toBeTruthy();
    expect(screen.queryByText('Gateway settings saved')).toBeNull();
  });

  it('puts a refused key under the key field', async () => {
    const { portal } = await open();
    portal.server.failNext(validationFailed({ api_key: ['The api key must not be greater than 500 characters.'] }), { match: PUT });
    await type('gateway-api-key', 'typed-new-key');

    await save();

    expect(await screen.findByText('The api key must not be greater than 500 characters.')).toBeTruthy();
  });

  it('says it could not save when the request fails, and keeps what was typed', async () => {
    const { portal } = await open();
    portal.server.failNext(apiError('server_error', 'Something broke.', 500), { match: PUT });
    await type('gateway-instance', 'other-instance');

    await save();

    expect(await screen.findByText('Something went wrong on our side. Try again in a moment.')).toBeTruthy();
    expect(screen.getByTestId('gateway-instance').props.value).toBe('other-instance');
  });

  it('sends one request for a second tap while the first is still out', async () => {
    const { portal } = await open();
    await type('gateway-instance', 'other-instance');
    portal.gates.save.hold();

    const button = await screen.findByRole('button', { name: 'Save' });
    await fireEvent.press(button);
    await fireEvent.press(button);
    portal.gates.save.release();

    expect(await screen.findByText('Gateway settings saved')).toBeTruthy();
    expect(portal.server.requests(PUT)).toHaveLength(1);
  });
});

describe('offline', () => {
  it('greys Save and every field, and saves nothing', async () => {
    const { portal, app } = await open();
    await screen.findByTestId('gateway-api-key');

    await app.setOnline(false);

    expect(await screen.findByText("Offline · settings can't be changed")).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Save' }).props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByTestId('gateway-base-url').props.editable).toBe(false);
    expect(screen.getByTestId('gateway-instance').props.editable).toBe(false);
    expect(screen.getByTestId('gateway-api-key').props.editable).toBe(false);

    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    expect(portal.server.requests(PUT)).toHaveLength(0);
  });
});
