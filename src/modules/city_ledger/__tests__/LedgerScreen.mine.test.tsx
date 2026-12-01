/**
 * The person's own ledger (CL-01, CL-03, wave C plan section 10, ADDITIONS.md 6.2 to 6.4) through the harness against a stand-in portal:
 * the hero card, the gauge and its tones, the legend and banner sentences, the split, the charges by day with paging, the period
 * stepper, the first paint from /city-ledger/current, and the loading, empty, error and offline states.
 */
import { StyleSheet } from 'react-native';
import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { formatTime } from '@/lib/format';
import { resetNetMonitor } from '@/lib/net';
import { apiError, forbidden } from '@/testing';
import { lightColors } from '@/ui/theme';

import { CAPS_STAFF, NOW, PREVIOUS, RUNNING, runningCharges, tx } from '../testing/portal';
import { openLedger, patient } from '../testing/open';

patient();
beforeEach(() => resetNetMonitor());

const DAY = 24 * 60 * 60 * 1000;
/** Waits for the amount of the hero card to finish counting up to this text. */
const amountIs = (text: string) => waitFor(() => expect(screen.getByTestId('ledger-amount').props.children).toBe(text));
const fill = () => StyleSheet.flatten(screen.getByTestId('ledger-gauge-fill').props.style).backgroundColor;

describe('the hero card', () => {
  it('has the large title, "Spent this period", the amount, the gauge and the legend of the mockup', async () => {
    await openLedger();

    expect(await screen.findByText('$51.20')).toBeTruthy();
    expect(screen.getAllByText('City ledger').length).toBeGreaterThan(0);
    expect(screen.getByText('Spent this period')).toBeTruthy();
    expect(screen.getByText('85% of your $60.00 limit')).toBeTruthy();
    expect(screen.getByText('$8.80 left')).toBeTruthy();
    expect(screen.getByTestId('ledger-gauge')).toBeTruthy();
  });

  it('says the same as the gauge in one label for a screen reader, with the tone in words', async () => {
    await openLedger();
    await screen.findByText('$51.20');

    expect(screen.getByTestId('ledger-gauge').props.accessibilityLabel).toBe(
      '85 percent of your limit of 60 dollars used, 8 dollars 80 cents left, near your limit',
    );
    expect(screen.getByTestId('ledger-gauge').props.accessibilityRole).toBe('image');
  });

  it('shows the banner from 80 %, with the days left in the running period', async () => {
    await openLedger();

    const banner = await screen.findByTestId('ledger-banner');
    expect(within(banner).getByText('Approaching your limit')).toBeTruthy();
    expect(within(banner).getByText("You've used 85%, with 28 days left in this period.")).toBeTruthy();
  });

  it('shows the Freedom Shop and other outlets split and when the agent last synced', async () => {
    await openLedger();

    expect(await screen.findByTestId('ledger-split')).toBeTruthy();
    expect(screen.getByTestId('ledger-split-shop').props.children).toBe('$18.80');
    expect(screen.getByTestId('ledger-split-other').props.children).toBe('$32.40');
    expect(screen.getByText('Synced today 09:38')).toBeTruthy();
  });

  it('counts the amount up from $0.00 to the total', async () => {
    await openLedger();
    // The label is the final value from the first frame; the digits run for 500 ms.
    expect((await screen.findByTestId('ledger-amount')).props.accessibilityLabel).toBe('$51.20');
    await waitFor(() => expect(screen.getByTestId('ledger-amount').props.children).toBe('$51.20'));
  });
});

describe('the gauge tones', () => {
  it('is teal ink under 80 %, with no banner', async () => {
    await openLedger({ state: { limit: { enabled: true, limit: 120, methods: ['email'] } } });

    expect(await screen.findByText('42% of your $120.00 limit')).toBeTruthy();
    expect(screen.getByText('$68.80 left')).toBeTruthy();
    expect(fill()).toBe(lightColors.tealInk);
    expect(screen.queryByTestId('ledger-banner')).toBeNull();
  });

  it('is coral ink from 80 % to 99 %', async () => {
    await openLedger();
    await screen.findByText('85% of your $60.00 limit');

    expect(fill()).toBe(lightColors.coralInk);
  });

  it('is danger red from 100 %, with "$6.20 over" and a banner in words', async () => {
    await openLedger({ state: { limit: { enabled: true, limit: 45, methods: ['whatsapp'] } } });

    expect(await screen.findByText('114% of your $45.00 limit')).toBeTruthy();
    expect(screen.getByText('$6.20 over')).toBeTruthy();
    expect(fill()).toBe(lightColors.danger);
    const banner = screen.getByTestId('ledger-banner');
    expect(within(banner).getByText('Over your limit by $6.20')).toBeTruthy();
    expect(within(banner).getByText('This is your own alert limit. Change it under Limit.')).toBeTruthy();
    expect(screen.getByTestId('ledger-gauge').props.accessibilityLabel).toContain('6 dollars 20 cents over your limit');
  });

  it('turns warn at exactly 80 % of the limit', async () => {
    await openLedger({ state: { limit: { enabled: true, limit: 64, methods: ['whatsapp'] } } });

    expect(await screen.findByText('80% of your $64.00 limit')).toBeTruthy();
    expect(fill()).toBe(lightColors.coralInk);
  });

  it('never says credit anywhere on the screen', async () => {
    await openLedger();
    await screen.findByText('$51.20');

    expect(screen.queryByText(/credit/i)).toBeNull();
    expect(screen.queryByLabelText(/credit/i)).toBeNull();
  });
});

describe('without a limit', () => {
  it('replaces the gauge with one line and a Limit button', async () => {
    await openLedger({ state: { limit: { enabled: false, limit: 0, methods: [] } } });

    expect(await screen.findByText('Set a limit to get a warning before you pass it')).toBeTruthy();
    expect(screen.getByTestId('ledger-set-limit')).toBeTruthy();
    expect(screen.queryByTestId('ledger-gauge')).toBeNull();
    expect(screen.queryByTestId('ledger-legend')).toBeNull();
    expect(screen.queryByTestId('ledger-banner')).toBeNull();
    await amountIs('$51.20');
  });

  it('opens the limit sheet from that button', async () => {
    await openLedger({ state: { limit: { enabled: false, limit: 0, methods: [] } } });

    await fireEvent.press(await screen.findByTestId('ledger-set-limit'));

    expect(await screen.findByText('Limit alerts')).toBeTruthy();
    expect(screen.getByText('Get a message when your spending reaches your limit.')).toBeTruthy();
  });
});

describe('the charges', () => {
  it('lists them by day, newest first, with the outlet, the items, the time, the check number and the amount', async () => {
    await openLedger();

    expect(await screen.findByText('Today · Sun 22 Nov')).toBeTruthy();
    expect(screen.getByText('Yesterday · Sat 21 Nov')).toBeTruthy();
    const row = screen.getByTestId('ledger-charges-row-101');
    expect(within(row).getByText('Freedom Shop')).toBeTruthy();
    expect(within(row).getByText('Shampoo, Phone top-up card')).toBeTruthy();
    expect(within(row).getByText('09:15 · Check 48302')).toBeTruthy();
    expect(within(row).getByText('$11.30')).toBeTruthy();
    expect(within(screen.getByTestId('ledger-charges-row-102')).getByText('$32.40')).toBeTruthy();
    expect(screen.getByText('3 this period')).toBeTruthy();
    expect(screen.getByText('Periods run from the 21st to the 20th.')).toBeTruthy();
  });

  it('reads each charge as one element, and a charge is not a button', async () => {
    await openLedger();

    const row = await screen.findByTestId('ledger-charges-row-101');
    expect(row.props.accessibilityLabel).toBe('Freedom Shop, 11 dollars 30 cents, Shampoo, Phone top-up card, 09:15, check 48302');
    expect(row.props.accessible).toBe(true);
    expect(row.props.accessibilityRole).toBeUndefined();
  });

  it('draws the amounts right-aligned in equal-width digits', async () => {
    await openLedger();

    const style = StyleSheet.flatten((await within(await screen.findByTestId('ledger-charges-row-101')).findByText('$11.30')).props.style);
    expect(style.fontVariant).toContain('tabular-nums');
    expect(style.textAlign).toBe('right');
  });

  it('pages by 25 and reads the next page on "Load more"', async () => {
    const { server } = await openLedger({ state: { mineFirstPageSize: 2 } });

    expect(await screen.findByTestId('ledger-charges-row-101')).toBeTruthy();
    expect(screen.queryByTestId('ledger-charges-row-103')).toBeNull();
    // The totals are of the whole period, not of the page on screen.
    await amountIs('$51.20');
    expect(screen.getByText('3 this period')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('ledger-more'));

    expect(await screen.findByTestId('ledger-charges-row-103')).toBeTruthy();
    expect(screen.queryByTestId('ledger-more')).toBeNull();
    expect(server.requests('GET /city-ledger').map((request) => request.query.page)).toEqual([undefined, '2']);
  });

  it('shows "No charges this period" with $0.00, a gauge at 0 and no split', async () => {
    await openLedger({ state: { mine: { [RUNNING]: [] } } });

    expect(await screen.findByText('No charges this period')).toBeTruthy();
    expect(screen.getByText('Anything you sign for at the Freedom Shop or an outlet shows up here.')).toBeTruthy();
    expect(screen.getByText('$0.00')).toBeTruthy();
    expect(screen.getByText('0% of your $60.00 limit')).toBeTruthy();
    expect(screen.getByText('$60.00 left')).toBeTruthy();
    expect(fill()).toBe(lightColors.tealInk);
    expect(screen.queryByTestId('ledger-split')).toBeNull();
    expect(screen.queryByTestId('ledger-synced')).toBeNull();
  });

  it('says a charge with no outlet name is from an "Other outlet"', async () => {
    await openLedger({ state: { mine: { [RUNNING]: [tx({ id: 5, outlet: null, amount: 3, check_num: null, items: [] })] } } });

    expect(await screen.findByText('Other outlet')).toBeTruthy();
  });
});

describe('the period', () => {
  it('opens on the running period, with the next arrow dimmed', async () => {
    const { server } = await openLedger();
    await screen.findByText('$51.20');

    expect(screen.getByTestId('period-stepper-label').props.children).toBe('21 Nov – 20 Dec');
    expect(screen.getByText('This period · day 2 of 30')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Next period' }).props.accessibilityState).toMatchObject({ disabled: true });
    expect(server.requests('GET /city-ledger')[0].query.month).toBe(RUNNING);
  });

  it('steps back to the closed period and forward again', async () => {
    const { server } = await openLedger();
    await screen.findByText('$51.20');

    await fireEvent.press(screen.getByRole('button', { name: 'Previous period' }));

    expect(await screen.findByText('21 Oct – 20 Nov')).toBeTruthy();
    expect(screen.getByText('Closed')).toBeTruthy();
    await amountIs('$9.40');
    expect(screen.getByText('15% of your $60.00 limit')).toBeTruthy();
    expect(screen.getByText('$50.60 left')).toBeTruthy();
    expect(screen.queryByTestId('ledger-banner')).toBeNull();
    expect(server.requests('GET /city-ledger').some((request) => request.query.month === PREVIOUS)).toBe(true);
    expect(screen.getByRole('button', { name: 'Next period' }).props.accessibilityState).toMatchObject({ disabled: false });

    await fireEvent.press(screen.getByRole('button', { name: 'Next period' }));
    expect(await screen.findByText('21 Nov – 20 Dec')).toBeTruthy();
    await amountIs('$51.20');
  });

  it('is still the old period on the 20th at night', async () => {
    const { server } = await openLedger({ props: { now: NOW - 2 * DAY + 14 * 60 * 60 * 1000 } });

    expect(await screen.findByText('21 Oct – 20 Nov')).toBeTruthy();
    expect(screen.getByText('This period · day 31 of 31')).toBeTruthy();
    await amountIs('$9.40');
    expect(server.requests('GET /city-ledger')[0].query.month).toBe(PREVIOUS);
  });

  it('is the new period from the 21st, at its first minutes', async () => {
    const { server } = await openLedger({ props: { now: Date.parse('2026-11-21T00:30:00+05:00') } });

    expect(await screen.findByText('21 Nov – 20 Dec')).toBeTruthy();
    expect(screen.getByText('This period · day 1 of 30')).toBeTruthy();
    await screen.findByText('$51.20');
    expect(server.requests('GET /city-ledger')[0].query.month).toBe(RUNNING);
  });

  it('says a closed period that went over the limit with the same words', async () => {
    await openLedger({ state: { mine: { [RUNNING]: runningCharges(), [PREVIOUS]: [tx({ id: 90, amount: 70, items: ['Test items'] })] } } });
    await screen.findByText('$51.20');

    await fireEvent.press(screen.getByRole('button', { name: 'Previous period' }));

    expect(await screen.findByText('Over your limit by $10.00')).toBeTruthy();
  });

  // A pane that takes 3 s to leave, so the screen can be looked at in the middle of the swap however slow the machine is.
  it('asks for the other period at the press, and keeps the old one on screen, pressed by nothing, until the pane has left', async () => {
    const { app, server } = await openLedger({ props: { swapOutMs: 3000 } });
    await screen.findByText('$51.20');

    await fireEvent.press(screen.getByRole('button', { name: 'Previous period' }));

    // The other period was asked for with the press itself: nothing waits for the pane to leave.
    await app.flush();
    expect(server.requests('GET /city-ledger').some((request) => request.query.month === PREVIOUS)).toBe(true);
    // The pane is on its way out with the old period still drawn, and takes no presses until the new one is in.
    expect(screen.getByTestId('period-stepper-label').props.children).toBe('21 Nov – 20 Dec');
    expect(screen.getByTestId('ledger-pane-arrive').props.pointerEvents).toBe('none');
    expect(screen.getByText('$51.20')).toBeTruthy();
    expect(screen.getByText('Today · Sun 22 Nov')).toBeTruthy();

    await waitFor(() => expect(screen.getByTestId('period-stepper-label').props.children).toBe('21 Oct – 20 Nov'));
    await waitFor(() => expect(screen.getByTestId('ledger-pane-arrive').props.pointerEvents).toBe('auto'));
    await amountIs('$9.40');
    // One read for the period, not one for the press and another for the swap.
    expect(server.requests('GET /city-ledger').filter((request) => request.query.month === PREVIOUS)).toHaveLength(1);
  });
});

describe('the first paint from /city-ledger/current', () => {
  it('shows the hero amount and the gauge while the full ledger loads, then the rest', async () => {
    let release!: () => void;
    const hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { server } = await openLedger({ holdLedger: hold });

    expect(await screen.findByText('$51.20')).toBeTruthy();
    expect(screen.getByText('85% of your $60.00 limit')).toBeTruthy();
    // The charges and the split wait for the full answer: the skeleton keeps their place.
    expect(screen.getByTestId('ledger-charges-skeleton')).toBeTruthy();
    expect(screen.queryByTestId('ledger-split')).toBeNull();
    expect(server.requests('GET /city-ledger/current')).toHaveLength(1);

    release();
    expect(await screen.findByTestId('ledger-split')).toBeTruthy();
    expect(screen.getByText('Today · Sun 22 Nov')).toBeTruthy();
    expect(screen.queryByTestId('ledger-charges-skeleton')).toBeNull();
  });

  it('is not asked for a closed period', async () => {
    const { server } = await openLedger();
    await screen.findByText('$51.20');
    await fireEvent.press(screen.getByRole('button', { name: 'Previous period' }));
    await amountIs('$9.40');

    expect(server.requests('GET /city-ledger/current')).toHaveLength(1);
  });
});

describe('loading, error and offline', () => {
  it('shows skeletons with the footprint of the card while loading', async () => {
    let release!: () => void;
    const hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    await openLedger({ holdLedger: hold });
    // The running period has a first paint from /city-ledger/current; a closed period has none, so step back to see the pure skeleton.
    await screen.findByText('$51.20');
    await fireEvent.press(screen.getByRole('button', { name: 'Previous period' }));

    expect(await screen.findByTestId('ledger-hero-skeleton')).toBeTruthy();
    expect(screen.getByTestId('ledger-charges-skeleton')).toBeTruthy();
    release();
    await amountIs('$9.40');
  });

  it('shows "Couldn\'t load your ledger" with Try again, and loads on the retry', async () => {
    const { server } = await openLedger();
    await screen.findByText('$51.20');
    server.failNext(apiError('server_error', 'Something went wrong on our side.', 500), { match: 'GET /city-ledger', times: 1 });
    await fireEvent.press(screen.getByRole('button', { name: 'Previous period' }));

    expect(await screen.findByText("Couldn't load your ledger")).toBeTruthy();
    expect(screen.getByText('Something went wrong on our side. Try again in a moment.')).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    await amountIs('$9.40');
    expect(screen.queryByText("Couldn't load your ledger")).toBeNull();
  });

  it('keeps the numbers offline, with "Offline. Ledger as of HH:MM", and turns Limit off', async () => {
    const { app } = await openLedger();
    await screen.findByText('$51.20');

    await app.setOnline(false);

    const banner = await screen.findByTestId('ledger-offline');
    const title = within(banner).getByText(/^Offline\. Ledger as of \d{2}:\d{2}$/);
    expect(title).toBeTruthy();
    expect(within(banner).getByText('Tap to try again')).toBeTruthy();
    expect(screen.getByText('$51.20')).toBeTruthy();
    expect(screen.getByText('85% of your $60.00 limit')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Limit' }).props.accessibilityState).toMatchObject({ disabled: true });
    expect(formatTime(Date.now())).toMatch(/^\d{2}:\d{2}$/);
  });

  it('comes back online without the banner', async () => {
    const { app } = await openLedger();
    await screen.findByText('$51.20');
    await app.setOnline(false);
    await screen.findByTestId('ledger-offline');

    await app.setOnline(true);

    await waitFor(() => expect(screen.queryByTestId('ledger-offline')).toBeNull());
    expect(screen.getByRole('button', { name: 'Limit' }).props.accessibilityState).toMatchObject({ disabled: false });
  });

  it('says so offline with nothing saved for a period, and does not wait for ever on a skeleton', async () => {
    const { app } = await openLedger();
    await screen.findByText('$51.20');
    await app.setOnline(false);

    await fireEvent.press(screen.getByRole('button', { name: 'Previous period' }));

    expect(await screen.findByText("Couldn't load your ledger")).toBeTruthy();
    expect(screen.getByText('Check your connection and try again.')).toBeTruthy();
    expect(screen.queryByTestId('ledger-hero-skeleton')).toBeNull();
  });

  it('shows the forbidden state when the server refuses with a 403, and no Limit button', async () => {
    const { server } = await openLedger();
    await screen.findByText('$51.20');
    server.failNext(forbidden(), { match: 'GET /city-ledger', times: 5 });
    await fireEvent.press(screen.getByRole('button', { name: 'Previous period' }));

    expect(await screen.findByTestId('ledger-forbidden')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Limit' })).toBeNull();
  });

  it('asks the server for nothing without city_ledger.access', async () => {
    const { server } = await openLedger({ caps: ['city_ledger.menu'] });

    expect(await screen.findByTestId('ledger-forbidden')).toBeTruthy();
    expect(server.requests('GET /city-ledger')).toHaveLength(0);
    expect(CAPS_STAFF).toContain('city_ledger.access');
  });
});
