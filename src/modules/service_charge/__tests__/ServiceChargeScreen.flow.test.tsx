/**
 * The Service charge screen through the harness, against the stand-in portal (acceptance 2, 3, 5 and 7): the latest amount as a numeral
 * that counts up with its month in words, the last six months as rows, the first paint from GET /service-charge/current, who sees
 * Manage, the empty state, and the loading, error, offline and forbidden states.
 */
import React from 'react';
import { StyleSheet, View } from 'react-native';
import { act, configure, fireEvent, screen, waitFor } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { apiError, forbidden, ok } from '@/testing';

import { ServiceChargeScreen } from '../screens/ServiceChargeScreen';
import { EVERYONE_CAPS, MANAGER_CAPS, holdNextAnswer, openScreen, patient, quietNativeBits, reduceMotion, settle } from '../testing/open';
import { createPortal, summaryJson } from '../testing/portal';

patient();

/** The ids of the seed months, newest first. */
const SEED_IDS = [100, 99, 98, 97, 96, 95];

/** What the numeral shows right now. */
const amountText = () => String(screen.getByTestId('service-charge-amount').props.children);
/** The amount without its currency, as a number. */
const amountValue = () => Number(amountText().replace(/[^0-9.]/g, ''));
/** The element shows this text somewhere in it (a row holds more than one line). */
const shows = (element: { props: { children?: unknown } }, text: string) => expect(element).toHaveTextContent(text, { exact: false });

let restoreNativeBits: () => void = () => undefined;
let reduceMotionSpy: jest.SpyInstance | null = null;

/** Takes the screen that the `Stage` below holds off, or puts it back, as a navigation would. */
const stageRef = React.createRef<StageHandle>();

interface StageHandle {
  show: (visible: boolean) => void;
}

/**
 * Holds the screen inside the app's providers and can take it off and put it back, as a navigation does: `app.rerender` cannot be
 * used for that, because it would replace the providers themselves.
 */
const Stage = React.forwardRef<StageHandle, { visibleInitially?: boolean }>(function Stage({ visibleInitially = true }, ref) {
  const [visible, setVisible] = React.useState(visibleInitially);
  React.useImperativeHandle(ref, () => ({ show: setVisible }), []);
  return visible ? <ServiceChargeScreen /> : <View testID="elsewhere" />;
});

const showScreen = async (visible: boolean) => {
  await act(async () => {
    stageRef.current?.show(visible);
  });
};

beforeEach(() => {
  // While a sheet is open the screen behind it is hidden from a screen reader: the tests look at hidden elements too.
  configure({ defaultIncludeHiddenElements: true });
  resetNetMonitor();
  restoreNativeBits = quietNativeBits();
  // Reduce Motion is on unless a test turns it off, so the numeral shows its final value at once. The spy is never put back:
  // restoring it would also take the preset's own implementation away from the tests after this file.
  reduceMotionSpy = reduceMotion();
});

afterEach(() => {
  restoreNativeBits();
  reduceMotionSpy?.mockResolvedValue(false);
  reduceMotionSpy = null;
});

/** Reduce Motion off for one test: the numeral then counts. */
const letItCount = () => reduceMotionSpy?.mockResolvedValue(false);

describe('the latest amount', () => {
  it('is a 52 pt numeral with equal-width digits, named with its month in words and its currency', async () => {
    const { server, app } = await openScreen(<ServiceChargeScreen />);

    expect(await screen.findByTestId('service-charge-hero')).toBeTruthy();
    expect(screen.getByTestId('service-charge-hero-month')).toHaveTextContent('November 2026 · USD');
    expect(amountText()).toBe('$1,500.50');
    expect(screen.getByTestId('service-charge-hero-caption')).toHaveTextContent('Service charge');
    expect(screen.getByTestId('service-charge-hero-notes')).toHaveTextContent('Paid with the November salary');

    const numeral = screen.getByTestId('service-charge-amount');
    expect(StyleSheet.flatten(numeral.props.style)).toMatchObject({ fontSize: 52, fontVariant: ['tabular-nums'] });
    expect(numeral.props.maxFontSizeMultiplier).toBe(1.3);
    expect(numeral.props.allowFontScaling).toBe(true);

    const [list] = server.requests('GET /service-charge');
    expect(list.bearer).toBe(app.token);
    expect(list.staffId).toBe('TEST0004');
  });

  it('counts up from zero to the amount in about half a second, and tells a screen reader the final amount from the start', async () => {
    // The numeral measures its progress with the clock: held still, it stays on its first frame however busy the machine is.
    letItCount();
    const started = Date.now();
    const clock = jest.spyOn(Date, 'now').mockReturnValue(started);
    try {
      await openScreen(<ServiceChargeScreen />);
      await screen.findByTestId('service-charge-hero');
      expect(amountText()).toBe('$0.00');
      expect(screen.getByTestId('service-charge-amount').props.accessibilityLabel).toBe('Service charge for November 2026, $1,500.50');

      clock.mockReturnValue(started + 250);
      await waitFor(() => expect(amountValue()).toBeGreaterThan(0));
      expect(amountValue()).toBeLessThan(1500.5);

      clock.mockReturnValue(started + 1000);
      await waitFor(() => expect(amountText()).toBe('$1,500.50'));
    } finally {
      clock.mockRestore();
    }
  });

  it('counts on to a new amount when the answer changes while the screen is open', async () => {
    letItCount();
    const started = Date.now();
    const clock = jest.spyOn(Date, 'now').mockReturnValue(started);
    try {
      const portal = createPortal();
      const { app } = await openScreen(<ServiceChargeScreen />, { portal });
      await screen.findByTestId('service-charge-hero');
      clock.mockReturnValue(started + 1000);
      await waitFor(() => expect(amountText()).toBe('$1,500.50'));

      // A change made on the website: the screen reads again and the numeral moves on from what is showing.
      portal.months[0].amount = 1600;
      await app.client.refetchQueries({ queryKey: ['service_charge'] });

      // The list has landed: its row shows the new amount at once. The clock has stood still since the first count, so the numeral
      // now stands on the amount it counted to, which is where the new count starts.
      await waitFor(() => shows(screen.getByTestId('service-charge-month-100'), '$1,600.00'));
      await waitFor(() => expect(amountValue()).toBe(1500.5));

      clock.mockReturnValue(started + 1120);
      await waitFor(() => expect(amountValue()).toBeGreaterThan(1500.5));
      expect(amountValue()).toBeLessThan(1600);
      clock.mockReturnValue(started + 2000);
      await waitFor(() => expect(amountText()).toBe('$1,600.00'));
    } finally {
      clock.mockRestore();
    }
  });

  it('names the month of the latest amount, also when it is a month that is not this one', async () => {
    const portal = createPortal();
    portal.months = portal.months.filter((row) => row.month < '2026-11');
    await openScreen(<ServiceChargeScreen />, { portal });

    expect(await screen.findByTestId('service-charge-hero-month')).toHaveTextContent('October 2026 · USD');
    expect(amountText()).toBe('$1,490.00');
    // This month is not published, so no row is marked as the current one.
    expect(screen.queryByTestId('service-charge-current')).toBeNull();
  });

  it('is read through its accessibility label as one sentence, with the notes', async () => {
    await openScreen(<ServiceChargeScreen />);
    const hero = await screen.findByTestId('service-charge-hero');
    expect(hero.props.accessible).toBe(true);
    expect(hero.props.accessibilityLabel).toBe('Service charge for November 2026, $1,500.50. Paid with the November salary');
  });
});

describe('the first paint (GET /service-charge/current)', () => {
  it('paints the hero while the month list is still on its way, and the rows take over when it lands', async () => {
    let hold: { release: () => void } = { release: () => undefined };
    const { server } = await openScreen(<ServiceChargeScreen />, {
      customize: (fake) => {
        hold = holdNextAnswer(fake, 'GET /service-charge');
      },
    });

    expect(await screen.findByTestId('service-charge-hero')).toBeTruthy();
    expect(screen.getByTestId('service-charge-hero-month')).toHaveTextContent('November 2026 · USD');
    expect(amountText()).toBe('$1,500.50');
    expect(server.requests('GET /service-charge/current')).toHaveLength(1);
    // The list has not landed: the rows are a skeleton with the footprint of the real ones, and no hero notes yet.
    expect(screen.queryByTestId('service-charge-month-100')).toBeNull();
    expect(screen.getByTestId('service-charge-months-loading')).toBeTruthy();
    expect(screen.queryByTestId('service-charge-hero-notes')).toBeNull();

    hold.release();
    expect(await screen.findByTestId('service-charge-month-100')).toBeTruthy();
    expect(screen.queryByTestId('service-charge-months-loading')).toBeNull();
    expect(screen.getByTestId('service-charge-hero-notes')).toBeTruthy();
    // The first paint never showed something else: the numeral did not move when the list landed.
    expect(amountText()).toBe('$1,500.50');
  });

  it('shows the skeleton of the hero and the rows until either answer can paint', async () => {
    const holds: { release: () => void }[] = [];
    const { server } = await openScreen(<ServiceChargeScreen />, {
      customize: (fake) => {
        holds.push(holdNextAnswer(fake, 'GET /service-charge'), holdNextAnswer(fake, 'GET /service-charge/current'));
      },
    });
    await screen.findByTestId('service-charge-screen');

    expect(screen.getByTestId('service-charge-loading')).toBeTruthy();
    expect(screen.queryByTestId('service-charge-hero')).toBeNull();
    expect(server.requests('GET /service-charge')).toHaveLength(1);
    expect(server.requests('GET /service-charge/current')).toHaveLength(1);
    for (const hold of holds) hold.release();
    expect(await screen.findByTestId('service-charge-hero')).toBeTruthy();
  });

  it('is not mistaken for a published month when nothing is recorded: the empty state waits for the list', async () => {
    let hold: { release: () => void } = { release: () => undefined };
    const portal = createPortal({ months: [] });
    const { app, server } = await openScreen(<ServiceChargeScreen />, {
      portal,
      customize: (fake) => {
        hold = holdNextAnswer(fake, 'GET /service-charge');
      },
    });
    // The first paint has landed and said "nothing recorded"; that alone paints no amount and no empty state.
    await waitFor(() => expect(server.requests('GET /service-charge/current')).toHaveLength(1));
    await app.flush();
    expect(screen.getByTestId('service-charge-loading')).toBeTruthy();
    expect(screen.queryByTestId('service-charge-hero')).toBeNull();
    expect(screen.queryByTestId('service-charge-empty')).toBeNull();

    hold.release();
    expect(await screen.findByTestId('service-charge-empty')).toBeTruthy();
  });
});

describe('the last six months', () => {
  it('are rows with the month in words, the amount and the notes', async () => {
    await openScreen(<ServiceChargeScreen />);

    expect(await screen.findByTestId('service-charge-months')).toBeTruthy();
    expect(SEED_IDS.map((id) => screen.getByTestId(`service-charge-month-${id}`))).toHaveLength(6);
    const november = screen.getByTestId('service-charge-month-100');
    shows(november, 'November 2026');
    shows(november, '$1,500.50');
    shows(november, 'Paid with the November salary');
    // A row without notes says nothing about notes.
    const october = screen.getByTestId('service-charge-month-99');
    shows(october, 'October 2026');
    shows(october, '$1,490.00');
    shows(screen.getByTestId('service-charge-month-98'), 'Test note for September');
    expect(screen.getByText('Recent months')).toBeTruthy();
  });

  it('mark this month with a word and an icon, never by colour alone', async () => {
    await openScreen(<ServiceChargeScreen />);
    await screen.findByTestId('service-charge-months');

    const pill = screen.getByTestId('service-charge-current');
    expect(pill).toHaveTextContent('Current');
    expect(screen.getByTestId('icon-calcheck', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getAllByTestId('service-charge-current')).toHaveLength(1);
  });

  it('are read as one line each by a screen reader, the current one first saying so', async () => {
    await openScreen(<ServiceChargeScreen />);
    await screen.findByTestId('service-charge-months');

    expect(screen.getByLabelText('Current month. November 2026, $1,500.50. Paid with the November salary')).toBeTruthy();
    expect(screen.getByLabelText('October 2026, $1,490.00')).toBeTruthy();
    // The pill's word is in that line: it is not read a second time on its own.
    expect(screen.getByTestId('service-charge-current').parent?.props.accessibilityElementsHidden).toBe(true);
  });
});

describe('nothing published', () => {
  it('says "No service charge has been published yet"', async () => {
    const { server } = await openScreen(<ServiceChargeScreen />, { portal: { months: [] } });

    expect(await screen.findByTestId('service-charge-empty')).toBeTruthy();
    expect(screen.getByText('No service charge has been published yet')).toBeTruthy();
    expect(screen.queryByTestId('service-charge-hero')).toBeNull();
    expect(screen.queryByTestId('service-charge-months')).toBeNull();
    expect(server.requests('GET /service-charge/current')[0].status).toBe(200);
  });

  it('offers a manager the way to add the first month', async () => {
    const { app } = await openScreen(<ServiceChargeScreen />, { portal: { months: [] }, caps: MANAGER_CAPS });

    await fireEvent.press(await screen.findByRole('button', { name: 'Go to Manage' }));
    expect(app.router?.push).toHaveBeenCalledWith('/m/service_charge/manage');
  });

  it('offers nobody else an action', async () => {
    await openScreen(<ServiceChargeScreen />, { portal: { months: [] } });
    await screen.findByTestId('service-charge-empty');
    expect(screen.queryByRole('button', { name: 'Go to Manage' })).toBeNull();
  });
});

describe('the Manage button', () => {
  it('is there for a person who holds service_charge.manage and opens the manage screen', async () => {
    const { app } = await openScreen(<ServiceChargeScreen />, { caps: MANAGER_CAPS });

    await fireEvent.press(await screen.findByTestId('service-charge-manage'));

    expect(app.router?.push).toHaveBeenCalledWith('/m/service_charge/manage');
    expect(screen.getByTestId('service-charge-manage').props.accessibilityLabel).toBe('Manage service charge');
  });

  it('is there from the first paint on, before the list has said whether the person may manage', async () => {
    let hold: { release: () => void } = { release: () => undefined };
    await openScreen(<ServiceChargeScreen />, {
      caps: MANAGER_CAPS,
      customize: (fake) => {
        hold = holdNextAnswer(fake, 'GET /service-charge');
      },
    });

    expect(await screen.findByTestId('service-charge-manage')).toBeTruthy();
    hold.release();
    await screen.findByTestId('service-charge-months');
  });

  it('is there when the answer says the person may manage', async () => {
    const portal = createPortal();
    await openScreen(<ServiceChargeScreen />, {
      customize: (fake) => void fake.get('/service-charge', () => ok(summaryJson(portal, true))),
    });

    expect(await screen.findByTestId('service-charge-manage')).toBeTruthy();
  });

  it('is not there for a person who may not manage', async () => {
    await openScreen(<ServiceChargeScreen />, { caps: EVERYONE_CAPS });

    await screen.findByTestId('service-charge-months');
    expect(screen.queryByTestId('service-charge-manage')).toBeNull();
  });
});

describe('the states of the screen', () => {
  it('is forbidden for a person without service_charge.access, and asks the server for nothing', async () => {
    const { server } = await openScreen(<ServiceChargeScreen />, { caps: [] });

    expect(await screen.findByTestId('service-charge-forbidden')).toBeTruthy();
    expect(screen.getByText("You don't have access")).toBeTruthy();
    expect(server.requests('/service-charge')).toEqual([]);
    expect(server.requests('/service-charge/current')).toEqual([]);
  });

  it('is forbidden when the server answers 403', async () => {
    const portal = createPortal();
    await openScreen(<ServiceChargeScreen />, {
      customize: (fake) => {
        fake.get('/service-charge', () => forbidden());
        fake.get('/service-charge/current', () => forbidden());
      },
      portal,
    });

    expect(await screen.findByTestId('service-charge-forbidden')).toBeTruthy();
    expect(screen.queryByTestId('service-charge-error')).toBeNull();
  });

  it('shows the error state with Try again when both reads fail', async () => {
    const { server } = await openScreen(<ServiceChargeScreen />, {
      customize: (fake) => {
        const failure = apiError('server_error', 'Something went wrong on our side. Try again in a moment.', 500);
        fake.failNext(failure, { match: 'GET /service-charge' });
        fake.failNext(failure, { match: 'GET /service-charge/current' });
      },
    });

    expect(await screen.findByTestId('service-charge-error')).toBeTruthy();
    expect(screen.getByText("Couldn't load the service charge")).toBeTruthy();
    expect(screen.getByText('Something went wrong on our side. Try again in a moment.')).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByTestId('service-charge-months')).toBeTruthy();
    expect(server.requests('GET /service-charge')).toHaveLength(2);
  });

  it('shows the amount from the first paint and offers Try again for the months when only the list fails', async () => {
    await openScreen(<ServiceChargeScreen />, {
      customize: (fake) => fake.failNext(apiError('server_error', 'Something went wrong on our side. Try again in a moment.', 500), { match: 'GET /service-charge' }),
    });

    expect(await screen.findByTestId('service-charge-months-error')).toBeTruthy();
    expect(amountText()).toBe('$1,500.50');
    expect(screen.queryByTestId('service-charge-error')).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByTestId('service-charge-month-100')).toBeTruthy();
  });

  it('draws the amount from the list when only the first paint fails', async () => {
    await openScreen(<ServiceChargeScreen />, {
      customize: (fake) => fake.failNext(apiError('server_error', 'Something went wrong on our side. Try again in a moment.', 500), { match: 'GET /service-charge/current' }),
    });

    expect(await screen.findByTestId('service-charge-months')).toBeTruthy();
    expect(amountText()).toBe('$1,500.50');
    expect(screen.queryByTestId('service-charge-months-error')).toBeNull();
  });

  it('shows a way to try again when it opens offline with nothing loaded, and loads when the connection is back', async () => {
    // Signed in online (the person's capabilities come from /me), then the connection goes and nothing is in the cache.
    const { app, server } = await openScreen(<Stage ref={stageRef} visibleInitially={false} />);
    await app.setOnline(false);
    app.client.clear();
    await showScreen(true);

    expect(await screen.findByTestId('service-charge-offline-empty')).toBeTruthy();
    expect(screen.queryByTestId('service-charge-hero')).toBeNull();
    expect(screen.getByText('Check your connection and try again.')).toBeTruthy();
    // Nothing was sent: the reads wait for a connection, also when the person asks for them.
    expect(server.requests('GET /service-charge')).toEqual([]);
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(server.requests('GET /service-charge')).toEqual([]);
    expect(screen.getByTestId('service-charge-offline-empty')).toBeTruthy();

    await app.setOnline(true);

    // The reads that waited go on by themselves as soon as there is a connection.
    expect(await screen.findByTestId('service-charge-months')).toBeTruthy();
    expect(server.requests('GET /service-charge')).toHaveLength(1);
    expect(server.requests('GET /service-charge/current')).toHaveLength(1);
  });

  it('keeps the amounts that were loaded when the connection goes, and says so', async () => {
    const { app } = await openScreen(<ServiceChargeScreen />);
    await screen.findByTestId('service-charge-months');
    await settle(app);

    await app.setOnline(false);

    expect(await screen.findByTestId('service-charge-offline')).toBeTruthy();
    expect(screen.getByTestId('service-charge-offline')).toHaveTextContent("Offline · months can't be changed", { exact: false });
    expect(amountText()).toBe('$1,500.50');
    expect(screen.getByTestId('service-charge-month-100')).toBeTruthy();

    await app.setOnline(true);
    await waitFor(() => expect(screen.queryByTestId('service-charge-offline')).toBeNull());
  });

  it('reads again every time it opens, even when what it has is still fresh', async () => {
    const { app, server } = await openScreen(<Stage ref={stageRef} />);
    await screen.findByTestId('service-charge-months');
    await settle(app);
    expect(server.requests('GET /service-charge')).toHaveLength(1);
    expect(server.requests('GET /service-charge/current')).toHaveLength(1);

    // The screen goes away and comes back a moment later. What it has is not stale yet...
    await showScreen(false);
    await screen.findByTestId('elsewhere');
    expect(app.client.getQueryState(['service_charge', 'list'])?.dataUpdateCount).toBe(1);
    await showScreen(true);
    await screen.findByTestId('service-charge-months');

    // ...and it is read again all the same.
    await waitFor(() => expect(server.requests('GET /service-charge')).toHaveLength(2));
    await waitFor(() => expect(server.requests('GET /service-charge/current')).toHaveLength(2));
  });
});

describe('the back button', () => {
  it('leaves the screen', async () => {
    const { app } = await openScreen(<ServiceChargeScreen />);
    await screen.findByTestId('service-charge-months');

    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));

    expect(app.router?.replace).toHaveBeenCalledWith('/(tabs)/home');
  });
});
