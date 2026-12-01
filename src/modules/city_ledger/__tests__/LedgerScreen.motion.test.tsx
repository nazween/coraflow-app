/**
 * Reduce Motion and screen readers on the person's own ledger (ADDITIONS.md 6.5 and 6.6): with Reduce Motion on, the amount and the
 * gauge show their final values at once; the gauge is one image with a full label, and the same facts are text beside it.
 */
import { AccessibilityInfo } from 'react-native';
import { getAnimatedStyle } from 'react-native-reanimated';
import { screen, waitFor } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';

import { openLedger, patient } from '../testing/open';

patient();
beforeEach(() => resetNetMonitor());

describe('with Reduce Motion on', () => {
  beforeEach(() => {
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
  });
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('shows the amount and the gauge fill at their final values from the first frame, not counting up', async () => {
    await openLedger();

    await screen.findByTestId('ledger-gauge');
    expect(screen.getByTestId('ledger-amount').props.children).toBe('$51.20');
    const width = getAnimatedStyle(screen.getByTestId('ledger-gauge-fill')).width as string;
    expect(parseFloat(width)).toBeCloseTo(85.33, 1);
  });

  it('shows the over-limit gauge full at once, and the legend in words', async () => {
    await openLedger({ state: { limit: { enabled: true, limit: 45, methods: ['whatsapp'] } } });

    await screen.findByTestId('ledger-gauge');
    expect(parseFloat(getAnimatedStyle(screen.getByTestId('ledger-gauge-fill')).width as string)).toBe(100);
    expect(screen.getByText('114% of your $45.00 limit')).toBeTruthy();
  });
});

describe('the gauge for a screen reader', () => {
  it('is one image whose label carries the percent, the limit, what is left and the tone, with the same facts as text beside it', async () => {
    await openLedger();
    await waitFor(() => expect(screen.getByTestId('ledger-amount').props.children).toBe('$51.20'));

    const gauge = screen.getByTestId('ledger-gauge');
    expect(gauge.props.accessible).toBe(true);
    expect(gauge.props.accessibilityRole).toBe('image');
    expect(gauge.props.accessibilityLabel).toBe('85 percent of your limit of 60 dollars used, 8 dollars 80 cents left, near your limit');
    // The same facts, as text, and the tone as a sentence with an icon: nothing depends on the colour of the fill.
    expect(screen.getByText('85% of your $60.00 limit')).toBeTruthy();
    expect(screen.getByText('$8.80 left')).toBeTruthy();
    expect(screen.getByText('Approaching your limit')).toBeTruthy();
    expect(screen.getByTestId('icon-alert', { includeHiddenElements: true })).toBeTruthy();
  });

  it('reads the amount as the final text from the start, not the frames of the count', async () => {
    await openLedger();

    expect((await screen.findByTestId('ledger-amount')).props.accessibilityLabel).toBe('$51.20');
  });
});
