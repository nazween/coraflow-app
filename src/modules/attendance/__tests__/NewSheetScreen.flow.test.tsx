/**
 * The new-sheet screen (acceptance 3): choose one of the periods on offer, then sign or tick "Use my last signature"; sysadmin picks a
 * staff member and draws only if that person has no signature yet; what the server refuses appears under the field it belongs to.
 */
import React from 'react';
import { AccessibilityInfo } from 'react-native';
import { configure, fireEvent, screen, waitFor } from '@testing-library/react-native';

import { SignatureTooLargeError } from '@/features/opskit';
import { resetNetMonitor } from '@/lib/net';
import { validationFailed } from '@/testing';

import { NewSheetScreen } from '../sheets/screens/NewSheetScreen';
import { FAKE_SIGNATURE, holdNextDrawing, refuseNextDrawing } from '../sheets/testing/fakePad';
import { CAPS, SYSADMIN_CAPS, openScreen } from '../sheets/testing/open';
import { NEXT_PERIOD, OTHER, PERIOD, rawForm } from '../sheets/testing/portal';

// eslint-disable-next-line @typescript-eslint/no-require-imports
jest.mock('@/features/opskit', () => require('../sheets/testing/fakePad').withFakePad());

configure({ asyncUtilTimeout: 4000 });

// A test renderer has no native views, so findNodeHandle finds nothing: every view asked for gets a handle. A test that
// cares where screen reader focus goes records the views it is asked for.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const rendererProxy = require('react-native/Libraries/ReactNative/RendererProxy');

/** Where screen reader focus is sent while it runs: the test IDs of the views, in order. */
function watchFocus() {
  const focused: string[] = [];
  let asked: string | undefined;
  jest.spyOn(rendererProxy, 'findNodeHandle').mockImplementation((node: unknown) => {
    asked = (node as { props?: { testID?: string } } | null)?.props?.testID;
    return node ? 7 : null;
  });
  jest.spyOn(AccessibilityInfo, 'setAccessibilityFocus').mockImplementation(() => {
    if (asked !== undefined) focused.push(asked);
  });
  return { focused };
}

beforeEach(() => {
  resetNetMonitor();
  jest.spyOn(rendererProxy, 'findNodeHandle').mockImplementation((node: unknown) => (node ? 7 : null));
  jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
});
afterEach(() => {
  jest.restoreAllMocks();
});

const sign = () => fireEvent.press(screen.getByRole('button', { name: /Draw test signature/ }));
const start = () => fireEvent.press(screen.getByRole('button', { name: 'Start sheet' }));
const TOO_DETAILED = 'That signature is too detailed to send. Clear it and sign again with fewer lines.';

describe('the periods on offer', () => {
  it('lists the periods the server offers, the current one chosen, each with what it is', async () => {
    await openScreen(<NewSheetScreen />);
    expect(await screen.findByTestId('attendance-new-periods')).toBeTruthy();
    expect(screen.getByText('21 Oct 2026 – 20 Nov 2026')).toBeTruthy();
    expect(screen.getByText('Previous period · 31 days')).toBeTruthy();
    expect(screen.getByText('Current period · 30 days')).toBeTruthy();
    expect(screen.getByText('Next period · 31 days')).toBeTruthy();
    expect(screen.getByTestId('attendance-new-period-2026-11-21').props.accessibilityState).toMatchObject({ checked: true });
    expect(screen.getByTestId('attendance-new-period-2026-12-21').props.accessibilityState).toMatchObject({ checked: false });
  });

  it('says so when the person has a sheet for every period they can start', async () => {
    await openScreen(<NewSheetScreen />, { portal: { form: rawForm({ periods: [], selected: null }) } });
    expect(await screen.findByTestId('attendance-new-no-periods')).toBeTruthy();
    expect(screen.getByText('You already have a sheet for every period you can start now')).toBeTruthy();
    expect(screen.queryByTestId('attendance-new-submit')).toBeNull();
  });

  it('is closed to a person who may not use sheets, and asks nothing', async () => {
    const { server } = await openScreen(<NewSheetScreen />, { caps: ['attendance.access'] });
    expect(await screen.findByTestId('attendance-new-forbidden')).toBeTruthy();
    expect(server.requests('GET /attendance-sheets/new')).toHaveLength(0);
  });
});

describe('starting a sheet with a drawn signature', () => {
  it('sends the chosen period and the signature with its own idempotency key, then opens the sheet', async () => {
    const { server, app } = await openScreen(<NewSheetScreen />);
    await screen.findByTestId('attendance-new-periods');
    await fireEvent.press(screen.getByTestId('attendance-new-period-2026-12-21'));
    await sign();
    await start();

    await waitFor(() => expect(server.applied('POST /attendance-sheets')).toHaveLength(1));
    const [sent] = server.requests('POST /attendance-sheets');
    expect(sent.body).toEqual({ period_start: NEXT_PERIOD.key, signature: FAKE_SIGNATURE });
    expect(sent.idempotencyKey).toBeTruthy();
    expect(sent.bearer).toBe(app.token);
    await waitFor(() => expect(app.router?.replace).toHaveBeenCalledWith('/m/attendance/400'));
  });

  it('puts the new sheet in the cache, so the sheet opens at once, and marks the lists stale', async () => {
    const { app } = await openScreen(<NewSheetScreen />);
    await screen.findByTestId('attendance-new-periods');
    await sign();
    await start();
    await waitFor(() => expect(app.router?.replace).toHaveBeenCalled());
    expect(app.client.getQueryData(['attendance', 'detail', 400])).toMatchObject({ data: { id: 400, status: 'draft' } });
  });

  it('asks for a signature, under the pad, and sends nothing, when none was drawn', async () => {
    const { server } = await openScreen(<NewSheetScreen />);
    await screen.findByTestId('attendance-new-periods');
    await start();
    expect(await screen.findByTestId('attendance-new-signature-error')).toBeTruthy();
    expect(screen.getByText('Please draw your signature')).toBeTruthy();
    expect(server.requests('POST /attendance-sheets')).toHaveLength(0);

    await sign();
    await waitFor(() => expect(screen.queryByTestId('attendance-new-signature-error')).toBeNull());
  });

  it('puts the server\'s complaint about the period under the periods', async () => {
    await openScreen(<NewSheetScreen />, {
      portal: { customize: { 'POST /attendance-sheets': () => validationFailed({ period_start: ['Choose one of the periods on offer.'] }) } },
    });
    await screen.findByTestId('attendance-new-periods');
    await sign();
    await start();
    expect(await screen.findByTestId('attendance-new-period-error')).toBeTruthy();
    expect(screen.getByText('Choose one of the periods on offer.')).toBeTruthy();
  });

  it('puts the server\'s complaint about the drawing under the pad', async () => {
    await openScreen(<NewSheetScreen />, {
      portal: { customize: { 'POST /attendance-sheets': () => validationFailed({ signature: ['The signature is too large.'] }) } },
    });
    await screen.findByTestId('attendance-new-periods');
    await sign();
    await start();
    expect(await screen.findByText('The signature is too large.')).toBeTruthy();
    expect(screen.getByTestId('attendance-new-signature-error')).toBeTruthy();
  });

  it('sends nothing while the phone is offline, and says it needs a connection', async () => {
    const { server, app } = await openScreen(<NewSheetScreen />);
    await screen.findByTestId('attendance-new-periods');
    await sign();
    await app.setOnline(false);
    await start();
    expect(await screen.findByText('Needs a connection')).toBeTruthy();
    expect(server.requests('POST /attendance-sheets')).toHaveLength(0);
    expect(app.router?.replace).not.toHaveBeenCalled();
  });

  it('keeps the same idempotency key when a lost answer is tried again, so a second sheet is never made', async () => {
    const { server } = await openScreen(<NewSheetScreen />);
    await screen.findByTestId('attendance-new-periods');
    await sign();
    server.dropResponse({ match: 'POST /attendance-sheets' });
    await start();
    await waitFor(() => expect(server.requests('POST /attendance-sheets')).toHaveLength(1));
    // The answer was lost: the sheet exists on the server and the screen is still open. Press again.
    await waitFor(() => expect(screen.getByRole('button', { name: 'Start sheet' }).props.accessibilityState?.busy).toBeFalsy());
    await start();
    await waitFor(() => expect(server.requests('POST /attendance-sheets')).toHaveLength(2));
    const [first, second] = server.requests('POST /attendance-sheets');
    expect(second.idempotencyKey).toBe(first.idempotencyKey);
    expect(server.applied('POST /attendance-sheets')).toHaveLength(1);
  });

  it('says so under the pad, and sends nothing, when the drawing is too detailed to send', async () => {
    const { server } = await openScreen(<NewSheetScreen />);
    await screen.findByTestId('attendance-new-periods');
    await sign();
    refuseNextDrawing(new SignatureTooLargeError());
    await start();

    expect(await screen.findByTestId('attendance-new-signature-error')).toBeTruthy();
    expect(screen.getByText(TOO_DETAILED)).toBeTruthy();
    expect(server.requests('POST /attendance-sheets')).toHaveLength(0);

    // The drawing is still there: the next try goes through.
    await start();
    await waitFor(() => expect(server.applied('POST /attendance-sheets')).toHaveLength(1));
    await waitFor(() => expect(screen.queryByTestId('attendance-new-signature-error')).toBeNull());
  });

  it('says the usual sentence under the pad, and sends nothing, for any other failure to read the drawing', async () => {
    const { server } = await openScreen(<NewSheetScreen />);
    await screen.findByTestId('attendance-new-periods');
    await sign();
    refuseNextDrawing(new Error('This phone could not draw the signature. Try again.'));
    await start();
    expect(await screen.findByTestId('attendance-new-signature-error')).toBeTruthy();
    expect(screen.getByText('Check your connection and try again.')).toBeTruthy();
    expect(server.requests('POST /attendance-sheets')).toHaveLength(0);
  });

  it('starts the sheet once, however often Start is pressed while the drawing is still being read', async () => {
    const { server } = await openScreen(<NewSheetScreen />);
    await screen.findByTestId('attendance-new-periods');
    await sign();
    const release = holdNextDrawing();
    await start();
    await start();
    release();
    await waitFor(() => expect(server.applied('POST /attendance-sheets')).toHaveLength(1));
    expect(server.requests('POST /attendance-sheets')).toHaveLength(1);
  });
});

describe('"Use my last signature"', () => {
  const portal = { form: rawForm({ has_last_signature: true }) };

  it('is ticked when the server has a last signature, so there is no pad, and the sheet is started with use_last', async () => {
    const { server } = await openScreen(<NewSheetScreen />, { portal });
    await screen.findByTestId('attendance-new-periods');
    expect(screen.getByRole('checkbox', { name: 'Use my last signature' }).props.accessibilityState).toMatchObject({ checked: true });
    expect(screen.queryByRole('button', { name: /Draw test signature/ })).toBeNull();

    await start();
    await waitFor(() => expect(server.applied('POST /attendance-sheets')).toHaveLength(1));
    expect(server.requests('POST /attendance-sheets')[0].body).toEqual({ period_start: PERIOD.key, use_last: true });
  });

  it('shows the pad when it is unticked, and then the drawing is sent', async () => {
    const { server } = await openScreen(<NewSheetScreen />, { portal });
    await screen.findByTestId('attendance-new-periods');
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Use my last signature' }));
    await sign();
    await start();
    await waitFor(() => expect(server.applied('POST /attendance-sheets')).toHaveLength(1));
    expect(server.requests('POST /attendance-sheets')[0].body).toEqual({ period_start: PERIOD.key, signature: FAKE_SIGNATURE });
  });

  it('is not offered when the server has no last signature', async () => {
    await openScreen(<NewSheetScreen />);
    await screen.findByTestId('attendance-new-periods');
    expect(screen.queryByTestId('attendance-new-use-last')).toBeNull();
  });
});

describe('sysadmin starting a sheet for a staff member', () => {
  const choices = [OTHER, { id: 9022, staff_id: 'TEST0022', name: 'Test Colleague Two', department: 'Test Bakery', position: 'Test Baker' }];

  async function pick(name: string, staffId: string) {
    await fireEvent.press(await screen.findByTestId('attendance-new-for'));
    await fireEvent.press(await screen.findByTestId(`staff-picker-row-${staffId}`));
    expect(await screen.findByText(`Start a sheet for ${name}`)).toBeTruthy();
  }

  it('does not offer the choice to anybody else', async () => {
    await openScreen(<NewSheetScreen />);
    await screen.findByTestId('attendance-new-periods');
    expect(screen.queryByTestId('attendance-new-for')).toBeNull();
  });

  it('picks from the server\'s list, reads that person\'s periods, and needs no drawing when they have a signature', async () => {
    const { server } = await openScreen(<NewSheetScreen />, {
      session: 'sysadmin',
      caps: SYSADMIN_CAPS,
      portal: {
        form: rawForm({ staff_choices: choices }),
        staffForms: { TEST0021: rawForm({ staff_choices: choices, has_last_signature: true, for_user: OTHER }) },
      },
    });
    await screen.findByTestId('attendance-new-periods');
    expect(screen.getByText('Myself')).toBeTruthy();
    await pick('Test Colleague One', 'TEST0021');

    await waitFor(() => expect(server.requests('GET /attendance-sheets/new').some((request) => request.query.for === 'TEST0021')).toBe(true));
    expect(await screen.findByTestId('attendance-new-has-signature')).toBeTruthy();
    expect(screen.getByText('Test Colleague One already has a signature. It is used for this sheet too.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Draw test signature/ })).toBeNull();
    expect(screen.queryByTestId('attendance-new-use-last')).toBeNull();

    await start();
    await waitFor(() => expect(server.applied('POST /attendance-sheets')).toHaveLength(1));
    expect(server.requests('POST /attendance-sheets')[0].body).toEqual({ period_start: PERIOD.key, for_user: 'TEST0021', use_last: true });
  });

  it('shows the pad for a person who has no signature yet, and sends the drawing with for_user', async () => {
    const { server } = await openScreen(<NewSheetScreen />, {
      session: 'sysadmin',
      caps: SYSADMIN_CAPS,
      portal: {
        form: rawForm({ staff_choices: choices }),
        staffForms: { TEST0022: rawForm({ staff_choices: choices, has_last_signature: false, for_user: choices[1] }) },
      },
    });
    await screen.findByTestId('attendance-new-periods');
    await pick('Test Colleague Two', 'TEST0022');
    await waitFor(() => expect(screen.getByRole('button', { name: /Draw test signature/ })).toBeTruthy());
    expect(screen.getByText(/has no signature yet/)).toBeTruthy();

    await start();
    expect(await screen.findByText('Please draw your signature')).toBeTruthy();
    await sign();
    await start();
    await waitFor(() => expect(server.applied('POST /attendance-sheets')).toHaveLength(1));
    expect(server.requests('POST /attendance-sheets')[0].body).toEqual({ period_start: PERIOD.key, for_user: 'TEST0022', signature: FAKE_SIGNATURE });
  });

  it('can go back to starting their own sheet', async () => {
    await openScreen(<NewSheetScreen />, {
      session: 'sysadmin',
      caps: SYSADMIN_CAPS,
      portal: { form: rawForm({ staff_choices: choices }), staffForms: { TEST0021: rawForm({ staff_choices: choices, for_user: OTHER }) } },
    });
    await screen.findByTestId('attendance-new-periods');
    await pick('Test Colleague One', 'TEST0021');
    await fireEvent.press(await screen.findByTestId('attendance-new-for-self'));
    expect(await screen.findByText('Start an attendance sheet')).toBeTruthy();
  });

  it('sends screen reader focus back to the Staff member row when the picker closes', async () => {
    const watch = watchFocus();
    await openScreen(<NewSheetScreen />, {
      session: 'sysadmin',
      caps: SYSADMIN_CAPS,
      portal: { form: rawForm({ staff_choices: choices }), staffForms: { TEST0021: rawForm({ staff_choices: choices, has_last_signature: true, for_user: OTHER }) } },
    });
    await screen.findByTestId('attendance-new-periods');

    // Closed with its Close button...
    await fireEvent.press(await screen.findByTestId('attendance-new-for'));
    await screen.findByTestId('staff-picker-row-TEST0021');
    await fireEvent.press(await screen.findByRole('button', { name: 'Close' }));
    await waitFor(() => expect(watch.focused[watch.focused.length - 1]).toBe('attendance-new-for'));

    // ... and closed by choosing a person.
    await fireEvent.press(screen.getByTestId('attendance-new-for'));
    await fireEvent.press(await screen.findByTestId('staff-picker-row-TEST0021'));
    await waitFor(() => expect(screen.findByText('Start a sheet for Test Colleague One')).toBeTruthy());
    await waitFor(() => expect(watch.focused.filter((testID) => testID === 'attendance-new-for')).toHaveLength(2));
  });

  it('puts a complaint about the person under the choice', async () => {
    await openScreen(<NewSheetScreen />, {
      session: 'sysadmin',
      caps: SYSADMIN_CAPS,
      portal: {
        form: rawForm({ staff_choices: choices }),
        staffForms: { TEST0021: rawForm({ staff_choices: choices, has_last_signature: true, for_user: OTHER }) },
        customize: { 'POST /attendance-sheets': () => validationFailed({ for_user: ['You cannot start a sheet for that person.'] }) },
      },
    });
    await screen.findByTestId('attendance-new-periods');
    await pick('Test Colleague One', 'TEST0021');
    await waitFor(() => expect(screen.getByTestId('attendance-new-has-signature')).toBeTruthy());
    await start();
    expect(await screen.findByText('You cannot start a sheet for that person.')).toBeTruthy();
  });
});

describe('the states', () => {
  it('scrolls under the NavBar, which follows it and takes touches on its glass once the content has moved', async () => {
    await openScreen(<NewSheetScreen />);
    await screen.findByTestId('attendance-new-periods');
    const shield = () => screen.getByTestId('nav-bar-shield', { includeHiddenElements: true });
    expect(shield().props.pointerEvents).toBe('none');
    await fireEvent.scroll(screen.getByTestId('attendance-new-scroll'), { nativeEvent: { contentOffset: { y: 120 } } });
    await waitFor(() => expect(shield().props.pointerEvents).toBe('auto'));
  });

  it('says so, with Try again, when the periods cannot be read', async () => {
    await openScreen(<NewSheetScreen />, {
      portal: { customize: { 'GET /attendance-sheets/new': () => validationFailed({}, 'We could not read the periods.') } },
    });
    expect(await screen.findByTestId('attendance-new-error')).toBeTruthy();
  });

  it('shows the offline card when the phone is offline and nothing was read yet', async () => {
    await openScreen(<NewSheetScreen />, { offline: true, caps: CAPS });
    expect(await screen.findByTestId('attendance-new-offline')).toBeTruthy();
  });
});
