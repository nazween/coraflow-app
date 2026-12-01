/**
 * The WiFi code sheet (acceptance 5): from the WiFi tile, the code in three parts, hidden as dots by default with Show / Hide (icon
 * and word) and Copy that works while it is hidden, and a link on to WiFi access; with no code it says so and links to WiFi
 * access; nothing about the code reaches the query cache on disk.
 */
import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import * as copyModule from '@/modules/wifi/copy';
import { MASKED_CODE } from '@/modules/wifi';

import { CODE_NOTE, CREATE_IN_WIFI_LABEL, NO_CODE_TITLE, SEE_DEVICES_LABEL, WIFI_SHEET_TITLE } from '../WifiCodeSheet';
import { openHomeTab, patient, resetExtras, routerOf, type OpenOptions } from '../testing/helpers';

patient();

beforeEach(() => resetExtras());

const HIDDEN = { includeHiddenElements: true } as const;

async function openSheet(wifi: OpenOptions['wifi'] = true) {
  const opened = await openHomeTab({ wifi });
  await fireEvent.press(await screen.findByRole('button', { name: 'WiFi code' }));
  await screen.findByText(WIFI_SHEET_TITLE);
  return opened;
}

describe('the code', () => {
  it('opens from the WiFi tile, with the network, and does not go to the WiFi screen by itself', async () => {
    const { app } = await openSheet();

    expect(screen.getByText('Network “Freedom”')).toBeTruthy();
    expect(routerOf(app).push).not.toHaveBeenCalled();
    await screen.findByTestId('home-wifi-code');
    expect(screen.getByText(CODE_NOTE, { exact: false })).toBeTruthy();
  });

  it('starts hidden as dots: the code is not in the tree at all', async () => {
    await openSheet();
    const code = await screen.findByTestId('home-wifi-code');

    expect(code.props.accessibilityLabel).toBe('Code hidden');
    expect(within(code).getByText(MASKED_CODE, HIDDEN)).toBeTruthy();
    expect(screen.queryByText('coral', HIDDEN)).toBeNull();
    expect(screen.queryByText('moon', HIDDEN)).toBeNull();
    expect(screen.queryByText('47', HIDDEN)).toBeNull();
    expect(screen.queryByText(/coral|moon/, HIDDEN)).toBeNull();
    // The button says what it will do, with an icon and a word.
    const toggle = screen.getByRole('button', { name: 'Show code' });
    expect(within(toggle).getByText('Show')).toBeTruthy();
    expect(within(toggle).getByTestId('icon-eye', HIDDEN)).toBeTruthy();
  });

  it('shows the code in three parts with Show, and hides it again with Hide', async () => {
    await openSheet();
    await screen.findByTestId('home-wifi-code');

    await fireEvent.press(screen.getByRole('button', { name: 'Show code' }));

    const code = screen.getByTestId('home-wifi-code');
    expect(code.props.accessibilityLabel).toBe('Your WiFi code: coral moon 4 7, typed as one word');
    expect(within(code).getByText('coral', HIDDEN)).toBeTruthy();
    expect(within(code).getByText('moon', HIDDEN)).toBeTruthy();
    expect(within(code).getByText('47', HIDDEN)).toBeTruthy();
    expect(within(code).queryByText(MASKED_CODE, HIDDEN)).toBeNull();
    const hide = screen.getByRole('button', { name: 'Hide code' });
    expect(within(hide).getByText('Hide')).toBeTruthy();
    expect(within(hide).getByTestId('icon-eye-off', HIDDEN)).toBeTruthy();

    await fireEvent.press(hide);

    expect(screen.getByTestId('home-wifi-code').props.accessibilityLabel).toBe('Code hidden');
    expect(screen.queryByText('coral', HIDDEN)).toBeNull();
  });

  it('is hidden again each time the sheet opens', async () => {
    await openSheet();
    await screen.findByTestId('home-wifi-code');
    await fireEvent.press(screen.getByRole('button', { name: 'Show code' }));
    expect(screen.getByTestId('home-wifi-code').props.accessibilityLabel).toMatch(/^Your WiFi code/);

    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByText(WIFI_SHEET_TITLE)).toBeNull());
    await fireEvent.press(screen.getByRole('button', { name: 'WiFi code' }));

    expect((await screen.findByTestId('home-wifi-code')).props.accessibilityLabel).toBe('Code hidden');
  });
});

describe('copy', () => {
  it('hands the whole code over while it is hidden, and says nothing about it when it was only shared', async () => {
    const copy = jest.spyOn(copyModule, 'copyText').mockResolvedValue('shared');
    await openSheet();
    await screen.findByTestId('home-wifi-code');
    expect(screen.getByTestId('home-wifi-code').props.accessibilityLabel).toBe('Code hidden');

    await fireEvent.press(screen.getByRole('button', { name: 'Copy code' }));

    await waitFor(() => expect(copy).toHaveBeenCalledWith('coralmoon47'));
    expect(screen.getByTestId('home-wifi-code').props.accessibilityLabel).toBe('Code hidden');
    expect(screen.queryByText('Code copied', HIDDEN)).toBeNull();
    expect(screen.getByText('Copy code')).toBeTruthy();
  });

  it('says "Copied" once the phone has the code on its clipboard', async () => {
    jest.spyOn(copyModule, 'copyText').mockResolvedValue('copied');
    await openSheet();
    await screen.findByTestId('home-wifi-code');

    await fireEvent.press(screen.getByRole('button', { name: 'Copy code' }));

    expect(await screen.findByText('Code copied', HIDDEN)).toBeTruthy();
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeTruthy();
  });

  it('says so when the code could not be handed over', async () => {
    jest.spyOn(copyModule, 'copyText').mockResolvedValue('failed');
    await openSheet();
    await screen.findByTestId('home-wifi-code');

    await fireEvent.press(screen.getByRole('button', { name: 'Copy code' }));

    expect(await screen.findByText("Couldn't copy the code. Try again.", HIDDEN)).toBeTruthy();
  });
});

describe('where it leads', () => {
  it('links to WiFi access for the devices and the reset, and closes the sheet', async () => {
    const { app } = await openSheet();
    await screen.findByTestId('home-wifi-code');

    await fireEvent.press(screen.getByRole('link', { name: SEE_DEVICES_LABEL }));

    expect(routerOf(app).push).toHaveBeenCalledTimes(1);
    expect(routerOf(app).push).toHaveBeenCalledWith('/m/wifi');
    await waitFor(() => expect(screen.queryByText(WIFI_SHEET_TITLE)).toBeNull());
  });

  it('says there is no code yet, and links to WiFi access', async () => {
    const { app } = await openSheet({ status: 'none', code: null, rotatedAt: null });

    expect(await screen.findByText(NO_CODE_TITLE)).toBeTruthy();
    expect(screen.queryByTestId('home-wifi-code')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Copy code' })).toBeNull();

    await fireEvent.press(screen.getByRole('link', { name: CREATE_IN_WIFI_LABEL }));

    expect(routerOf(app).push).toHaveBeenCalledWith('/m/wifi');
  });

  it('offers to try again when the code cannot be read', async () => {
    await openSheet({ readFails: 500 });

    expect(await screen.findByTestId('home-wifi-error')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(screen.queryByTestId('home-wifi-code')).toBeNull();
  });
});

describe('what is kept', () => {
  it('writes nothing about the code into the query cache that goes to disk', async () => {
    const { app } = await openSheet();
    await screen.findByTestId('home-wifi-code');
    await fireEvent.press(screen.getByRole('button', { name: 'Show code' }));

    // The WiFi read is marked "never persist", whatever the module's own flag says.
    const wifi = app.client.getQueryCache().find({ queryKey: ['wifi', 'detail'] });
    expect(wifi?.meta).toEqual({ persist: false });
    // Nothing of Home's cache holds the code either.
    for (const query of app.client.getQueryCache().findAll({ queryKey: ['home'] })) {
      expect(JSON.stringify(query.state.data)).not.toMatch(/coral|moon|coralmoon47/);
    }
  });
});
