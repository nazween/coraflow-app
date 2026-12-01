/**
 * `?setup=pin|passkey` (from the Home "Sign in faster" card): the screen opens that sheet on arrival, once the read has told it the
 * method is there, and never opens one for a method it does not offer.
 */
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import * as Passkeys from 'react-native-passkeys';

import { resetNetMonitor } from '@/lib/net';

import { openSecurity } from '../testing/open';

beforeEach(() => {
  resetNetMonitor();
  (Passkeys.isSupported as jest.Mock).mockReturnValue(true);
});

const has = (testID: string) => screen.queryByTestId(testID) !== null;

describe('?setup= on arrival', () => {
  it('opens the PIN sheet for ?setup=pin, and the sheet says "Set a PIN" for a person with none', async () => {
    await openSecurity({ props: { setup: 'pin' } });

    expect(await screen.findByTestId('security-pin-sheet')).toBeTruthy();
    expect(screen.getByText('Choose a PIN for this phone')).toBeTruthy();
    expect(has('security-passkey-sheet')).toBe(false);
  });

  it('opens the passkey sheet for ?setup=passkey', async () => {
    await openSecurity({ props: { setup: 'passkey' } });

    expect(await screen.findByTestId('security-passkey-sheet')).toBeTruthy();
    expect(has('security-pin-sheet')).toBe(false);
  });

  it('opens each sheet once: closing it does not bring it back', async () => {
    await openSecurity({ props: { setup: 'passkey' } });
    await screen.findByTestId('security-passkey-sheet');

    await fireEvent.press(screen.getByTestId('security-passkey-not-now'));
    await waitFor(() => expect(has('security-passkey-sheet')).toBe(false));
    await act(async () => {});

    expect(has('security-passkey-sheet')).toBe(false);
  });

  it('ignores a value it does not know', async () => {
    await openSecurity({ props: { setup: 'password' } });

    expect(await screen.findByTestId('security-pin')).toBeTruthy();
    await act(async () => {});
    expect(has('security-pin-sheet')).toBe(false);
    expect(has('security-passkey-sheet')).toBe(false);
  });

  it('does not open the PIN sheet for a person who may not use a PIN', async () => {
    await openSecurity({ caps: ['me.access', 'me.passkey'], props: { setup: 'pin' } });

    expect(await screen.findByTestId('security-passkeys')).toBeTruthy();
    await act(async () => {});
    expect(has('security-pin-sheet')).toBe(false);
  });

  it('does not open the passkey sheet when the phone cannot create a passkey', async () => {
    (Passkeys.isSupported as jest.Mock).mockReturnValue(false);
    await openSecurity({ props: { setup: 'passkey' } });

    expect(await screen.findByTestId('security-pin')).toBeTruthy();
    await act(async () => {});
    expect(has('security-passkey-sheet')).toBe(false);
  });

  it('does not open anything when the server does not offer the method', async () => {
    await openSecurity({ portal: { pin: 'unavailable', passkeysAvailable: false }, props: { setup: 'pin' } });

    expect(await screen.findByTestId('security-google')).toBeTruthy();
    await act(async () => {});
    expect(has('security-pin-sheet')).toBe(false);
  });

  it('opens a "Change PIN" sheet when the PIN is on already (an old link)', async () => {
    await openSecurity({ portal: { pin: 'active' }, props: { setup: 'pin' } });

    expect(await screen.findByTestId('security-pin-sheet')).toBeTruthy();
    expect(screen.getAllByText('Change PIN').length).toBeGreaterThanOrEqual(1);
  });
});
