/**
 * The limit sheet (CL-02, ADDITIONS.md 6.3 and 6.5): the Alert me switch, the amount, the WhatsApp and Email chips; a save with
 * something missing marks the field and shakes the row with the error haptic; a good save sends PUT /city-ledger/settings, closes the
 * sheet, moves the gauge and says "Limit saved". Online only.
 */
import * as Haptics from 'expo-haptics';
import { getAnimatedStyle } from 'react-native-reanimated';
import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { validationFailed } from '@/testing';

import { LIMIT_ALERT_HELPER } from '../copy';
import { focusAfterClosing } from '../testing/focus';
import { openLedger, patient } from '../testing/open';

patient();
beforeEach(() => resetNetMonitor());

const AMOUNT = 'ledger-limit-amount';
const HIDDEN = { includeHiddenElements: true };
/** How far a row is shaken to the side right now. */
const shaken = (testID: string) => {
  const transform = getAnimatedStyle(screen.getByTestId(testID, HIDDEN)).transform as readonly { translateX?: number }[] | undefined;
  return transform?.[0]?.translateX ?? 0;
};
const noLimit = { limit: { enabled: false, limit: 0, methods: [] as string[] } };

async function openSheet() {
  await fireEvent.press(await screen.findByRole('button', { name: 'Limit' }));
  return screen.findByText('Limit alerts');
}

describe('opening the sheet', () => {
  it('starts from the limit as the ledger says it', async () => {
    await openLedger();
    await screen.findByText('$51.20');

    await openSheet();

    expect(screen.getByText('Get a message when your spending reaches your limit.')).toBeTruthy();
    expect(screen.getByText('Alert me')).toBeTruthy();
    expect(screen.getByTestId('ledger-limit-alert').props.accessibilityState).toMatchObject({ checked: true });
    expect(screen.getByTestId(AMOUNT).props.value).toBe('60.00');
    expect(screen.getByRole('checkbox', { name: 'WhatsApp' }).props.accessibilityState).toMatchObject({ checked: true });
    expect(screen.getByRole('checkbox', { name: 'Email' }).props.accessibilityState).toMatchObject({ checked: false });
    expect(screen.getByRole('button', { name: 'Save limit' })).toBeTruthy();
  });

  it('keeps the helper line in one constant, "When I pass the limit"', async () => {
    await openLedger();
    await screen.findByText('$51.20');
    await openSheet();

    expect(LIMIT_ALERT_HELPER).toBe('When I pass the limit');
    expect(screen.getByText(LIMIT_ALERT_HELPER)).toBeTruthy();
    expect(screen.queryByText(/80%/)).toBeNull();
  });

  it('waits for the first answer before it can open, so a save never overwrites a limit it has not seen', async () => {
    let release!: () => void;
    await openLedger({ holdLedger: new Promise<void>((resolve) => (release = resolve)) });
    await screen.findByText('$51.20');

    expect(screen.getByRole('button', { name: 'Limit' }).props.accessibilityState).toMatchObject({ disabled: true });
    release();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Limit' }).props.accessibilityState).toMatchObject({ disabled: false }));
  });

  it('has a limit field with a visible label, a $ prefix and the decimal keypad', async () => {
    await openLedger();
    await screen.findByText('$51.20');
    await openSheet();

    const field = screen.getByTestId(AMOUNT);
    expect(field.props.keyboardType).toBe('decimal-pad');
    expect(field.props.accessibilityLabel).toBe('Limit per period');
    // The caps label above the field is decoration for a screen reader: the input carries the same words.
    expect(screen.getByText('Limit per period', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getByText('$')).toBeTruthy();
  });

  it('folds the amount and the chips away when "Alert me" is off', async () => {
    await openLedger();
    await screen.findByText('$51.20');
    await openSheet();

    await fireEvent.press(screen.getByTestId('ledger-limit-alert'));

    await waitFor(() => expect(screen.queryByTestId(AMOUNT)).toBeNull());
    expect(screen.queryByRole('checkbox', { name: 'WhatsApp' })).toBeNull();
  });
});

describe('a save with something missing', () => {
  it('marks the amount field, shakes its row and plays the error haptic, and sends nothing', async () => {
    const { server } = await openLedger({ state: noLimit });
    await screen.findByText('Set a limit to get a warning before you pass it');
    await openSheet();
    await fireEvent.press(screen.getByTestId('ledger-limit-alert'));
    await fireEvent.press(await screen.findByRole('checkbox', { name: 'Email' }));

    await fireEvent.press(screen.getByRole('button', { name: 'Save limit' }));

    expect(await screen.findByText('Enter an amount.')).toBeTruthy();
    expect(Haptics.notificationAsync).toHaveBeenCalledWith('error');
    await waitFor(() => expect(shaken('ledger-limit-amount-row')).not.toBe(0));
    // Only the row with the problem shakes.
    expect(shaken('ledger-limit-methods-row')).toBe(0);
    expect(server.requests('PUT /city-ledger/settings')).toHaveLength(0);
    // The sheet stays open on the field.
    expect(screen.getByText('Limit alerts')).toBeTruthy();
  });

  it('marks a method row with no way chosen, in words and with an icon, and shakes it', async () => {
    const { server } = await openLedger({ state: noLimit });
    await screen.findByText('Set a limit to get a warning before you pass it');
    await openSheet();
    await fireEvent.press(screen.getByTestId('ledger-limit-alert'));
    await fireEvent.changeText(await screen.findByTestId(AMOUNT), '45');

    const hint = await screen.findByTestId('ledger-limit-method-hint');
    expect(within(hint).getByText('Choose at least one way to reach you.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Save limit' }));

    expect(Haptics.notificationAsync).toHaveBeenCalledWith('error');
    await waitFor(() => expect(shaken('ledger-limit-methods-row')).not.toBe(0));
    expect(within(screen.getByTestId('ledger-limit-method-hint')).getByTestId('icon-alert', { includeHiddenElements: true })).toBeTruthy();
    expect(server.requests('PUT /city-ledger/settings')).toHaveLength(0);
  });

  it('refuses more than two decimals and a limit of 0 with a sentence', async () => {
    await openLedger();
    await screen.findByText('$51.20');
    await openSheet();

    await fireEvent.changeText(screen.getByTestId(AMOUNT), '12.345');
    await fireEvent.press(screen.getByRole('button', { name: 'Save limit' }));
    expect(await screen.findByText('Use at most two decimals.')).toBeTruthy();

    await fireEvent.changeText(screen.getByTestId(AMOUNT), '0');
    await fireEvent.press(screen.getByRole('button', { name: 'Save limit' }));
    expect(await screen.findByText('Enter an amount above $0.00.')).toBeTruthy();
  });

  it('clears the mark as soon as the person types again', async () => {
    await openLedger({ state: noLimit });
    await screen.findByText('Set a limit to get a warning before you pass it');
    await openSheet();
    await fireEvent.press(screen.getByTestId('ledger-limit-alert'));
    await fireEvent.press(screen.getByRole('button', { name: 'Save limit' }));
    await screen.findByText('Enter an amount.');

    await fireEvent.changeText(screen.getByTestId(AMOUNT), '5');

    expect(screen.queryByText('Enter an amount.')).toBeNull();
  });
});

describe('a good save', () => {
  it('sends the whole limit with PUT, closes the sheet, moves the gauge and says "Limit saved"', async () => {
    const { server } = await openLedger();
    await screen.findByText('85% of your $60.00 limit');
    await openSheet();
    await fireEvent.changeText(screen.getByTestId(AMOUNT), '45');
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Email' }));

    await fireEvent.press(screen.getByRole('button', { name: 'Save limit' }));

    expect(await screen.findByText('Limit saved')).toBeTruthy();
    const [sent] = server.requests('PUT /city-ledger/settings');
    expect(sent.body).toEqual({ notify_enabled: true, limit: 45, notify_methods: ['whatsapp', 'email'] });
    expect(Haptics.notificationAsync).toHaveBeenCalledWith('success');
    await waitFor(() => expect(screen.queryByTestId('ledger-limit')).toBeNull());

    // The gauge moved to over, with the sentence in words.
    expect(await screen.findByText('114% of your $45.00 limit')).toBeTruthy();
    expect(screen.getByText('$6.20 over')).toBeTruthy();
    expect(within(screen.getByTestId('ledger-banner')).getByText('Over your limit by $6.20')).toBeTruthy();
  });

  it('moves the gauge back to calm with a higher limit', async () => {
    await openLedger();
    await screen.findByText('85% of your $60.00 limit');
    await openSheet();
    await fireEvent.changeText(screen.getByTestId(AMOUNT), '80');

    await fireEvent.press(screen.getByRole('button', { name: 'Save limit' }));

    expect(await screen.findByText('64% of your $80.00 limit')).toBeTruthy();
    expect(screen.getByText('$28.80 left')).toBeTruthy();
    await waitFor(() => expect(screen.queryByTestId('ledger-banner')).toBeNull());
  });

  it('switches the alerts off with null for the limit and none of the ways, and shows the one-line prompt', async () => {
    const { server } = await openLedger();
    await screen.findByText('85% of your $60.00 limit');
    await openSheet();
    await fireEvent.press(screen.getByTestId('ledger-limit-alert'));

    await fireEvent.press(screen.getByRole('button', { name: 'Save limit' }));

    expect(await screen.findByText('Limit saved')).toBeTruthy();
    expect(server.requests('PUT /city-ledger/settings')[0].body).toEqual({ notify_enabled: false, limit: null, notify_methods: [] });
    expect(await screen.findByText('Set a limit to get a warning before you pass it')).toBeTruthy();
    expect(screen.queryByTestId('ledger-gauge')).toBeNull();
  });

  it('takes a comma as the decimal point', async () => {
    const { server } = await openLedger();
    await screen.findByText('$51.20');
    await openSheet();
    await fireEvent.changeText(screen.getByTestId(AMOUNT), '72,50');

    await fireEvent.press(screen.getByRole('button', { name: 'Save limit' }));

    await screen.findByText('Limit saved');
    expect(server.requests('PUT /city-ledger/settings')[0].body).toMatchObject({ limit: 72.5 });
  });

  it('shows the server\'s words on the field when it refuses the amount, and keeps the sheet open', async () => {
    const { server } = await openLedger();
    await screen.findByText('$51.20');
    server.failNext(validationFailed({ limit: ['The limit may not be greater than 99999999.99.'] }), { match: 'PUT /city-ledger/settings' });
    await openSheet();

    await fireEvent.press(screen.getByRole('button', { name: 'Save limit' }));

    expect((await screen.findAllByText('The limit may not be greater than 99999999.99.')).length).toBeGreaterThan(0);
    expect(screen.getByText('Limit alerts')).toBeTruthy();
    expect(screen.queryByText('Limit saved')).toBeNull();
  });
});

describe('online only', () => {
  it('has the Limit button off while the phone has no connection', async () => {
    const { app } = await openLedger();
    await screen.findByText('$51.20');

    await app.setOnline(false);

    await waitFor(() => expect(screen.getByRole('button', { name: 'Limit' }).props.accessibilityState).toMatchObject({ disabled: true }));
  });

  it('says "Needs a connection" and sends nothing when the connection drops with the sheet open', async () => {
    const { app, server } = await openLedger();
    await screen.findByText('$51.20');
    await openSheet();
    await fireEvent.changeText(screen.getByTestId(AMOUNT), '45');
    await app.setOnline(false);

    await fireEvent.press(screen.getByRole('button', { name: 'Save limit' }));

    // While a sheet is open the app behind it is hidden from a screen reader, and the toast with it in this harness.
    expect(await screen.findByText('Needs a connection', { includeHiddenElements: true })).toBeTruthy();
    expect(server.requests('PUT /city-ledger/settings')).toHaveLength(0);
    expect(screen.getByText('Limit alerts')).toBeTruthy();
  });
});

describe('focus after the sheet closes', () => {
  it('goes back to the inline Limit button that opened the sheet', async () => {
    await openLedger({ state: noLimit });
    await screen.findByText('Set a limit to get a warning before you pass it');

    const opener = await focusAfterClosing(() => fireEvent.press(screen.getByTestId('ledger-set-limit')), 'ledger-limit');

    expect(opener).toBe('ledger-set-limit');
  });

  it('goes back to the Limit button in the nav bar that opened the sheet', async () => {
    await openLedger();
    await screen.findByText('$51.20');

    const opener = await focusAfterClosing(() => fireEvent.press(screen.getByTestId('ledger-nav-limit')), 'ledger-limit');

    expect(opener).toBe('ledger-nav-limit');
  });
});
