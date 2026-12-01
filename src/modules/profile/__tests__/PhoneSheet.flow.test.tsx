/**
 * The phone sheet through the harness, on FAKE TIMERS (acceptance 6): the number step, the code step with its ten-minute timer, its
 * tries and its thirty-second resend, a wrong code that shakes and clears, the three misses, a right code, the "Not checked yet"
 * state after closing, "Verify" for an unverified saved number, and every refusal the portal can send.
 */
import * as Haptics from 'expo-haptics';
import { AccessibilityInfo } from 'react-native';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { apiError, createFakeServer, ok, renderWithApp, type FakeServer } from '@/testing';

import {
  TEST_CODE,
  TEST_NEW_PHONE,
  TEST_NEW_PHONE_LOCAL,
  TEST_NEW_PHONE_MASKED,
  installProfileRoutes,
  type ProfilePortal,
} from '../components/portal.testing';
import { DONE_CLOSE_MS, OK_WAVE_MS, WRONG_CLEAR_MS } from '../components/PhoneSheet';
import manifest from '../module';
import { ProfileScreen } from '../screens/ProfileScreen';

const WRONG = '000000';

/** Plays `ms` of the clock, letting the requests it starts finish. */
async function advance(ms: number) {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
}

async function openProfile(overrides: Partial<ProfilePortal> = {}, server: FakeServer = createFakeServer()) {
  const portal = installProfileRoutes(server, overrides);
  const app = await renderWithApp(<ProfileScreen />, { session: 'employee', server, manifests: [manifest] });
  await screen.findByTestId('contact-card');
  return { app, server, portal };
}

/** Opens the sheet at the number step, types a number and asks for the code. */
async function askForCode(local: string = TEST_NEW_PHONE_LOCAL) {
  await fireEvent.press(screen.getByTestId('phone-row'));
  await screen.findByTestId('phone-step-num');
  await fireEvent.changeText(screen.getByTestId('phone-number-field'), local);
  await fireEvent.press(screen.getByTestId('phone-send-code'));
  return screen.findByTestId('phone-step-code');
}

const typeCode = (code: string) => fireEvent.changeText(screen.getByTestId('phone-otp'), code);
const boxes = () => screen.getByTestId('phone-otp');

beforeEach(() => {
  resetNetMonitor();
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('the number step', () => {
  it('asks for seven digits with the +960 prefix, and the button waits for them', async () => {
    await openProfile();
    await fireEvent.press(screen.getByTestId('phone-row'));

    const step = within(await screen.findByTestId('phone-step-num'));
    expect(step.getByText('Change your phone number')).toBeTruthy();
    expect(step.getByText('We’ll send a 6-digit code on WhatsApp to check the number is yours.')).toBeTruthy();
    expect(step.getByText('+960')).toBeTruthy();
    expect(step.getByText('7 digits for a Maldives number.')).toBeTruthy();
    expect(screen.getByTestId('phone-send-code')).toBeDisabled();

    await fireEvent.changeText(screen.getByTestId('phone-number-field'), '70002');
    expect(screen.getByTestId('phone-send-code')).toBeDisabled();
    await fireEvent.changeText(screen.getByTestId('phone-number-field'), '700 0202');
    expect(screen.getByTestId('phone-number-field').props.value).toBe('700 0202');
    expect(screen.getByTestId('phone-send-code')).toBeEnabled();
  });

  it('says a Maldives number starts with 7 or 9, and sends nothing', async () => {
    const { server } = await openProfile();
    await fireEvent.press(screen.getByTestId('phone-row'));
    await screen.findByTestId('phone-step-num');

    await fireEvent.changeText(screen.getByTestId('phone-number-field'), '1000202');

    expect(await screen.findByText('Maldives numbers start with 7 or 9.')).toBeTruthy();
    expect(screen.getByTestId('phone-send-code')).toBeDisabled();
    expect(server.requests('POST /me/phone/otp')).toHaveLength(0);
  });

  it('is "Add your phone number" when there is none yet', async () => {
    await openProfile({ user: { phone_number: null } as ProfilePortal['user'] });
    await fireEvent.press(screen.getByTestId('phone-row'));
    expect(await screen.findByText('Add your phone number')).toBeTruthy();
  });
});

describe('the code step', () => {
  it('sends the new number in international form and shows the code step with its timers', async () => {
    const { server, portal } = await openProfile();
    const step = within(await askForCode());

    expect(server.requests('POST /me/phone/otp')[0].body).toEqual({ phone_number: TEST_NEW_PHONE });
    expect(server.requests('POST /me/phone/otp')[0].idempotencyKey).toBeTruthy();
    expect(portal.otpRequests).toEqual([TEST_NEW_PHONE]);
    expect(step.getByText('Enter the code')).toBeTruthy();
    expect(step.getByText('Sent on WhatsApp to +960 *** 0202.')).toBeTruthy();
    expect(step.getByText('Expires in 10:00')).toBeTruthy();
    expect(step.getByText('3 tries left')).toBeTruthy();
    expect(step.getByRole('button', { name: 'Send a new code in 0:30' })).toBeDisabled();
    expect(boxes().props.editable).toBe(true);
  });

  it('counts the ten minutes down, and the thirty seconds to a new code', async () => {
    const { server } = await openProfile();
    const step = within(await askForCode());

    await advance(2000);
    expect(step.getByText('Expires in 9:58')).toBeTruthy();
    expect(step.getByRole('button', { name: 'Send a new code in 0:28' })).toBeDisabled();

    await advance(28_000);
    expect(step.getByText('Expires in 9:30')).toBeTruthy();
    const again = step.getByRole('button', { name: 'Send a new code' });
    expect(again).toBeEnabled();

    // A new code goes to the same number, and the timers start again.
    await fireEvent.press(again);
    await waitFor(() => expect(server.requests('POST /me/phone/otp')).toHaveLength(2));
    expect(server.requests('POST /me/phone/otp')[1].body).toEqual({ phone_number: TEST_NEW_PHONE });
    expect(await screen.findByText('Expires in 10:00')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Send a new code in 0:30' })).toBeDisabled();
  });

  it('closes the boxes when the ten minutes are over', async () => {
    await openProfile();
    await askForCode();

    await advance(600_000);

    expect(screen.getByText('Code expired')).toBeTruthy();
    expect(screen.getByText('That code has expired. Send a new code.')).toBeTruthy();
    expect(boxes().props.editable).toBe(false);
    expect(screen.getByRole('button', { name: 'Send a new code' })).toBeEnabled();
  });
});

describe('a right code', () => {
  it('turns the boxes teal, shows "Number verified", closes by itself, and the row shows the new number as Verified', async () => {
    const { server, portal } = await openProfile();
    await askForCode();

    await typeCode(TEST_CODE);

    await waitFor(() => expect(server.applied('POST /me/phone/verify')).toHaveLength(1));
    expect(server.requests('POST /me/phone/verify')[0].body).toEqual({ otp: TEST_CODE });
    expect(portal.user.phone_number).toBe(TEST_NEW_PHONE);
    await waitFor(() => expect(Haptics.notificationAsync).toHaveBeenCalledWith('success'));

    await advance(OK_WAVE_MS + 50);
    const done = within(await screen.findByTestId('phone-step-done'));
    expect(done.getByText('Number verified')).toBeTruthy();
    expect(done.getByText('WhatsApp messages now go to +960 700 0202.')).toBeTruthy();

    await advance(DONE_CLOSE_MS + 50);
    await waitFor(() => expect(screen.queryByTestId('phone-step-done')).toBeNull());
    expect(await screen.findByText('Phone number verified')).toBeTruthy();

    const card = within(screen.getByTestId('contact-card'));
    await waitFor(() => expect(card.getByText('+960 700 0202')).toBeTruthy());
    expect(card.getAllByText('Verified')).toHaveLength(2);
    expect(card.queryByText('Enter code')).toBeNull();
  });

  it('closes at once with Done', async () => {
    await openProfile();
    await askForCode();
    await typeCode(TEST_CODE);
    await advance(OK_WAVE_MS + 50);

    await fireEvent.press(await screen.findByTestId('phone-done'));

    await waitFor(() => expect(screen.queryByTestId('phone-step-done')).toBeNull());
    expect(await screen.findByText('Phone number verified')).toBeTruthy();
  });
});

describe('a wrong code', () => {
  it('shakes, says how many tries are left, and clears the boxes after 600 ms', async () => {
    await openProfile();
    await askForCode();

    await typeCode(WRONG);

    expect(await screen.findByText('That code didn’t match. 2 tries left.')).toBeTruthy();
    expect(screen.getByText('2 tries left')).toBeTruthy();
    await waitFor(() => expect(Haptics.notificationAsync).toHaveBeenCalledWith('error'));
    expect(boxes().props.value).toBe(WRONG);

    await advance(WRONG_CLEAR_MS + 50);
    expect(boxes().props.value).toBe('');
    expect(boxes().props.editable).toBe(true);

    await typeCode(WRONG);
    expect(await screen.findByText('That code didn’t match. 1 try left.')).toBeTruthy();
    expect(screen.getByText('1 try left')).toBeTruthy();
  });

  it('closes the boxes after the third miss and offers a new code', async () => {
    const { server, portal } = await openProfile();
    await askForCode();

    for (let miss = 0; miss < 3; miss += 1) {
      await typeCode(WRONG);
      await screen.findByTestId('phone-hint');
      await advance(WRONG_CLEAR_MS + 50);
    }

    expect(screen.getByText('Too many tries. Send a new code.')).toBeTruthy();
    expect(boxes().props.editable).toBe(false);
    expect(screen.getByText('0 tries left')).toBeTruthy();

    // After the thirty seconds a new code opens the boxes again with three tries.
    await advance(31_000);
    await fireEvent.press(screen.getByRole('button', { name: 'Send a new code' }));
    await waitFor(() => expect(server.requests('POST /me/phone/otp')).toHaveLength(2));
    expect(await screen.findByText('3 tries left')).toBeTruthy();
    expect(boxes().props.editable).toBe(true);
    expect(portal.triesLeft).toBe(3);
    expect(screen.queryByText('Too many tries. Send a new code.')).toBeNull();
  });

  it('reads the server\'s own words for an expired code and for a code that was never asked for', async () => {
    const { server } = await openProfile();
    await askForCode();

    server.post(
      '/me/phone/verify',
      apiError('validation_failed', 'That code has expired.', 422, { fields: { otp: ['Expired.'] }, reason: 'expired', tries_left: 0 }),
    );
    await typeCode(WRONG);

    expect(await screen.findByText('That code has expired. Send a new code.')).toBeTruthy();
    await advance(WRONG_CLEAR_MS + 50);
    expect(boxes().props.editable).toBe(false);
  });

  it('keeps the tries when the answer never reached the code (a server fault): the boxes just clear', async () => {
    const { server } = await openProfile();
    await askForCode();
    server.failNext(apiError('server_error', 'Something went wrong.', 500), { match: 'POST /me/phone/verify' });

    await typeCode(TEST_CODE);

    expect(await screen.findByText('Couldn’t check the code. Check your connection and try again.')).toBeTruthy();
    expect(boxes().props.value).toBe('');
    expect(boxes().props.editable).toBe(true);
    expect(screen.getByText('3 tries left')).toBeTruthy();
  });

  it('says the wait when the portal has locked the code (429)', async () => {
    const { server } = await openProfile();
    await askForCode();
    server.post(
      '/me/phone/verify',
      apiError('rate_limited', 'Locked.', 429, { reason: 'otp_locked', headers: { 'Retry-After': '45' } }),
    );

    await typeCode(WRONG);

    expect(await screen.findByText('Too many tries. Try again in 0:45.')).toBeTruthy();
    await advance(WRONG_CLEAR_MS + 50);
    expect(boxes().props.editable).toBe(false);
  });
});

describe('closing at the code step', () => {
  it('leaves the row "Not checked yet" with "Enter code", and the code can be entered from there without a new request', async () => {
    const { server, portal } = await openProfile();
    await askForCode();

    await fireEvent.press(screen.getByTestId('sheet-close'));
    await waitFor(() => expect(screen.queryByTestId('phone-step-code')).toBeNull());

    // The portal holds the new number as pending: the saved number is unchanged and still gets the messages.
    const card = within(screen.getByTestId('contact-card'));
    expect(await card.findByText('+960 *** 0202')).toBeTruthy();
    expect(card.getByText('Not checked yet · messages still go to +960 700 0101')).toBeTruthy();
    expect(card.getByText('Unverified')).toBeTruthy();
    expect(portal.user.phone_number).not.toBe(TEST_NEW_PHONE);
    expect(portal.otpRequests).toHaveLength(1);

    await fireEvent.press(card.getByRole('button', { name: 'Enter code' }));
    const step = within(await screen.findByTestId('phone-step-code'));
    expect(step.getByText('Sent on WhatsApp to +960 *** 0202.')).toBeTruthy();
    expect(step.getByText(/^Expires in (9:5\d|10:00)$/)).toBeTruthy();
    // No new code was asked for; the new number is not known whole, so "Send a new code" is "Use a different number".
    expect(server.requests('POST /me/phone/otp')).toHaveLength(1);
    expect(step.queryByRole('button', { name: /Send a new code/ })).toBeNull();

    await typeCode(TEST_CODE);
    await advance(OK_WAVE_MS + DONE_CLOSE_MS + 200);
    await waitFor(() => expect(portal.user.phone_number).toBe(TEST_NEW_PHONE));
    await waitFor(() => expect(within(screen.getByTestId('contact-card')).getByText('+960 700 0202')).toBeTruthy());
    expect(within(screen.getByTestId('contact-card')).queryByText('Not checked yet · messages still go to +960 700 0101')).toBeNull();
  });

  it('reads the profile again when the sheet is closed while the code is still being sent', async () => {
    const { server, portal } = await openProfile();
    // The WhatsApp check and the send take a while: this answer waits until the test lets it go.
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.post(
      '/me/phone/otp',
      async () => {
        await gate;
        portal.pendingNumber = TEST_NEW_PHONE;
        portal.pendingExpiresAt = new Date(Date.now() + 10 * 60_000).toISOString();
        portal.triesLeft = 3;
        return ok({ sent_to: TEST_NEW_PHONE_MASKED, expires_in: 600, resend_in: 30, changing: true });
      },
      { idempotency: 'required' },
    );

    await fireEvent.press(screen.getByTestId('phone-row'));
    await screen.findByTestId('phone-step-num');
    await fireEvent.changeText(screen.getByTestId('phone-number-field'), TEST_NEW_PHONE_LOCAL);
    await fireEvent.press(screen.getByTestId('phone-send-code'));
    await waitFor(() => expect(server.requests('POST /me/phone/otp')).toHaveLength(1));

    await fireEvent.press(screen.getByTestId('sheet-close'));
    await waitFor(() => expect(screen.queryByTestId('phone-step-num')).toBeNull());
    const readsBefore = server.requests('GET /me/profile').length;

    await act(async () => {
      release();
      await jest.advanceTimersByTimeAsync(50);
    });

    await waitFor(() => expect(server.requests('GET /me/profile').length).toBeGreaterThan(readsBefore));
    const card = within(screen.getByTestId('contact-card'));
    expect(await card.findByRole('button', { name: 'Enter code' })).toBeTruthy();
    expect(card.getByText('Not checked yet · messages still go to +960 700 0101')).toBeTruthy();
  });

  it('says how to get a new code when a reopened code expires, as "Send a new code" is not there', async () => {
    await openProfile({ pendingNumber: TEST_NEW_PHONE });
    await fireEvent.press(within(screen.getByTestId('contact-card')).getByRole('button', { name: 'Enter code' }));
    await screen.findByTestId('phone-step-code');

    // The waiting change has eight of its ten minutes left.
    await advance(8 * 60_000 + 1000);

    expect(screen.getByText('Code expired')).toBeTruthy();
    expect(screen.getByText('That code has expired. Enter your number again to get a new one.')).toBeTruthy();
    expect(screen.queryByText(/Send a new code/)).toBeNull();
    expect(boxes().props.editable).toBe(false);

    await fireEvent.press(screen.getByRole('button', { name: 'Enter the number again' }));
    expect(await screen.findByTestId('phone-step-num')).toBeTruthy();
  });

  it('after the third miss on a reopened code, points to entering the number again', async () => {
    await openProfile({ pendingNumber: TEST_NEW_PHONE });
    await fireEvent.press(within(screen.getByTestId('contact-card')).getByRole('button', { name: 'Enter code' }));
    await screen.findByTestId('phone-step-code');

    for (let miss = 0; miss < 3; miss += 1) {
      await typeCode(WRONG);
      await screen.findByTestId('phone-hint');
      await advance(WRONG_CLEAR_MS + 50);
    }

    expect(screen.getByText('Too many tries. Enter your number again to get a new one.')).toBeTruthy();
    expect(screen.queryByText(/Send a new code/)).toBeNull();
    expect(boxes().props.editable).toBe(false);
    expect(screen.getByRole('button', { name: 'Enter the number again' })).toBeEnabled();
  });

  it('goes back to the number step with "Use a different number"', async () => {
    await openProfile({ pendingNumber: TEST_NEW_PHONE });
    await fireEvent.press(within(screen.getByTestId('contact-card')).getByRole('button', { name: 'Enter code' }));
    await screen.findByTestId('phone-step-code');

    await fireEvent.press(screen.getByRole('button', { name: 'Use a different number' }));

    expect(await screen.findByTestId('phone-step-num')).toBeTruthy();
  });
});

describe('Verify for an unverified saved number', () => {
  const UNVERIFIED = { verification: { email_verified: true, phone_verified: false, needs_verification: false } };

  it('opens at the code step and asks for the code at once, without sending a number', async () => {
    const { server, portal } = await openProfile(UNVERIFIED);

    await fireEvent.press(within(screen.getByTestId('contact-card')).getByRole('button', { name: 'Verify' }));

    const step = within(await screen.findByTestId('phone-step-code'));
    await waitFor(() => expect(server.requests('POST /me/phone/otp')).toHaveLength(1));
    expect(server.requests('POST /me/phone/otp')[0].body).toEqual({});
    expect(portal.otpRequests).toEqual([undefined]);
    expect(await step.findByText('Sent on WhatsApp to +960 700 0101.')).toBeTruthy();
    expect(step.getByText('Expires in 10:00')).toBeTruthy();
    expect(screen.queryByTestId('phone-step-num')).toBeNull();

    await typeCode(TEST_CODE);
    await advance(OK_WAVE_MS + DONE_CLOSE_MS + 200);

    await waitFor(() => expect(within(screen.getByTestId('contact-card')).queryByRole('button', { name: 'Verify' })).toBeNull());
    expect(within(screen.getByTestId('contact-card')).getAllByText('Verified')).toHaveLength(2);
  });

  it('can send a new code to the saved number after the thirty seconds', async () => {
    const { server } = await openProfile(UNVERIFIED);
    await fireEvent.press(within(screen.getByTestId('contact-card')).getByRole('button', { name: 'Verify' }));
    await screen.findByText('Sent on WhatsApp to +960 700 0101.');

    await advance(31_000);
    await fireEvent.press(screen.getByRole('button', { name: 'Send a new code' }));

    await waitFor(() => expect(server.requests('POST /me/phone/otp')).toHaveLength(2));
    expect(server.requests('POST /me/phone/otp')[1].body).toEqual({});
  });

  it('shows the refusal with "Try again" when the code could not be sent', async () => {
    const server = createFakeServer();
    await openProfile({ ...UNVERIFIED, whatsappOff: true }, server);

    await fireEvent.press(within(screen.getByTestId('contact-card')).getByRole('button', { name: 'Verify' }));

    expect(await screen.findByText('WhatsApp messages are switched off right now.')).toBeTruthy();
    expect(screen.getByText('We could not send the code.')).toBeTruthy();
    expect(screen.getByTestId('phone-try-again')).toBeTruthy();
    expect(screen.queryByTestId('phone-otp')).toBeNull();
  });
});

describe('what the portal can refuse when a number is sent', () => {
  it('403 full_signin_required: says the website\'s sentence, and the number step stays', async () => {
    await openProfile({ canChangeContact: false });
    await fireEvent.press(screen.getByTestId('phone-row'));
    await screen.findByTestId('phone-step-num');
    await fireEvent.changeText(screen.getByTestId('phone-number-field'), TEST_NEW_PHONE_LOCAL);

    await fireEvent.press(screen.getByTestId('phone-send-code'));

    const notice = await screen.findByTestId('phone-notice');
    expect(within(notice).getByText('Sign in with your password to change your email or phone.')).toBeTruthy();
    expect(screen.getByTestId('phone-step-num')).toBeTruthy();
  });

  it('422: a number that is not on WhatsApp is said under the field', async () => {
    await openProfile({ notOnWhatsApp: [TEST_NEW_PHONE] });
    await fireEvent.press(screen.getByTestId('phone-row'));
    await screen.findByTestId('phone-step-num');
    await fireEvent.changeText(screen.getByTestId('phone-number-field'), TEST_NEW_PHONE_LOCAL);

    await fireEvent.press(screen.getByTestId('phone-send-code'));

    expect(await screen.findByText('This phone number is not registered on WhatsApp. Please use a number that has WhatsApp.')).toBeTruthy();
    expect(screen.getByTestId('phone-step-num')).toBeTruthy();
  });

  it('409 whatsapp_disabled: says what the portal says', async () => {
    await openProfile({ whatsappOff: true });
    await fireEvent.press(screen.getByTestId('phone-row'));
    await screen.findByTestId('phone-step-num');
    await fireEvent.changeText(screen.getByTestId('phone-number-field'), TEST_NEW_PHONE_LOCAL);

    await fireEvent.press(screen.getByTestId('phone-send-code'));

    const notice = await screen.findByTestId('phone-notice');
    expect(within(notice).getByText('WhatsApp messages are switched off right now.')).toBeTruthy();
  });

  it('429: shows the wait', async () => {
    const { server } = await openProfile();
    server.post('/me/phone/otp', apiError('rate_limited', 'Please wait before asking again.', 429, { reason: 'resend_wait', headers: { 'Retry-After': '30' } }));
    await fireEvent.press(screen.getByTestId('phone-row'));
    await screen.findByTestId('phone-step-num');
    await fireEvent.changeText(screen.getByTestId('phone-number-field'), TEST_NEW_PHONE_LOCAL);

    await fireEvent.press(screen.getByTestId('phone-send-code'));

    const notice = await screen.findByTestId('phone-notice');
    expect(within(notice).getByText('Please wait before asking again. Try again in 0:30.')).toBeTruthy();
  });

  it('502: says the message could not be sent, and nothing is waiting', async () => {
    const { server, portal } = await openProfile();
    server.post('/me/phone/otp', apiError('upstream_failed', 'We could not send the message. Try again.', 502));
    await fireEvent.press(screen.getByTestId('phone-row'));
    await screen.findByTestId('phone-step-num');
    await fireEvent.changeText(screen.getByTestId('phone-number-field'), TEST_NEW_PHONE_LOCAL);

    await fireEvent.press(screen.getByTestId('phone-send-code'));

    const notice = await screen.findByTestId('phone-notice');
    expect(within(notice).getByText('We could not send the message. Try again.')).toBeTruthy();
    expect(portal.pendingNumber).toBeNull();
  });
});

describe('offline', () => {
  it('dims the phone row and asks for no code', async () => {
    const { app, server } = await openProfile();
    await app.setOnline(false);

    await waitFor(() => expect(screen.getByTestId('phone-row')).toBeDisabled());
    await fireEvent.press(screen.getByTestId('phone-row'));

    expect(screen.queryByTestId('phone-step-num')).toBeNull();
    expect(server.requests('POST /me/phone/otp')).toHaveLength(0);
  });
});

describe('focus after a sheet closes', () => {
  // A test renderer has no native views, so findNodeHandle finds nothing: hand out a handle per view and remember the view, so
  // the test can tell which control got focus back. The preset's own mock is already loaded, so the function is replaced on it.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const rendererProxy = require('react-native/Libraries/ReactNative/RendererProxy');

  async function focusAfterClosing(open: () => Promise<unknown>, stepId: string): Promise<string | undefined> {
    const views: unknown[] = [];
    jest.spyOn(rendererProxy, 'findNodeHandle').mockImplementation((node: unknown) => {
      if (!node) return null;
      views.push(node);
      return views.length;
    });
    const focus = jest.spyOn(AccessibilityInfo, 'setAccessibilityFocus');
    await open();
    await screen.findByTestId(stepId);
    // Focus moves into the sheet as it rises; only the return to the opener is watched here.
    await advance(1000);
    focus.mockClear();

    await fireEvent.press(screen.getByTestId('sheet-close'));
    await waitFor(() => expect(screen.queryByTestId(stepId)).toBeNull());
    await advance(1000);

    expect(focus).toHaveBeenCalledTimes(1);
    const view = views[(focus.mock.calls[0][0] as number) - 1] as { props?: { testID?: string } } | undefined;
    return view?.props?.testID;
  }

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('goes back to the phone row that opened the phone sheet', async () => {
    await openProfile();
    expect(await focusAfterClosing(() => fireEvent.press(screen.getByTestId('phone-row')), 'phone-step-num')).toBe('phone-row');
  });

  it('goes back to the Enter code button that opened the code step', async () => {
    await openProfile({ pendingNumber: TEST_NEW_PHONE });
    expect(await focusAfterClosing(() => fireEvent.press(screen.getByTestId('phone-enter-code')), 'phone-step-code')).toBe('phone-enter-code');
  });

  it('goes back to the e-mail row that opened the e-mail sheet', async () => {
    await openProfile();
    expect(await focusAfterClosing(() => fireEvent.press(screen.getByTestId('email-row')), 'email-form')).toBe('email-row');
  });
});
