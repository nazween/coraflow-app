/**
 * The motion of the ledger screen on a fake clock (ADDITIONS.md 6.5): the limit banner fades in after the gauge has filled, a pane
 * fades in after the Mine / All staff switch, and a step to another period slides the pane out (160 ms), changes it, and slides the
 * new one in (260 ms). Under Reduce Motion the banner fades at once and the swap is instant.
 *
 * The pieces are rendered on their own inside the theme provider with fake timers, so every frame is exact. The flows through the
 * app (`LedgerScreen.mine`, `AllStaff.flow`) run on the real clock and show that nothing waits for the motion.
 */
import React from 'react';
import { Pressable, Text, View } from 'react-native';
import Animated, { getAnimatedStyle } from 'react-native-reanimated';
import { act, fireEvent, screen } from '@testing-library/react-native';

import { PeriodStepper } from '@/features/opskit';
import { renderThemed } from '@/ui/primitives/testing';

import { FadeInView } from '../components/FadeInView';
import { HeroCard, type HeroData } from '../components/HeroCard';
import { BANNER_DELAY_MS, BANNER_FADE_MS, PANE_FADE_MS, SWAP_IN_MS, SWAP_OUT_MS, SWAP_TRAVEL_PT } from '../motion';
import { usePeriodSwap } from '../usePeriodSwap';

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

const settle = (ms: number) =>
  act(async () => {
    jest.advanceTimersByTime(ms);
  });

/** Sunday 22 November 2026, 09:40 in the Maldives: day 2 of the period "2026-12" (21 Nov to 20 Dec). */
const NOW = Date.parse('2026-11-22T09:40:00+05:00');

/** Spent 51.20 of a 60.00 limit: the warn tone, with a banner. */
const WARN: HeroData = { total: 51.2, limit: { enabled: true, limit: 60 }, freedomShopTotal: 18.8, otherOutletsTotal: 32.4 };

describe('the limit banner arriving with the screen', () => {
  const banner = () => getAnimatedStyle(screen.getByTestId('ledger-banner-arrive')).opacity as number;

  it('is not there with the first frame: it fades in 300 ms later, over 220 ms', async () => {
    await renderThemed(<HeroCard data={WARN} month="2026-12" now={NOW} onSetLimit={() => undefined} />);

    expect(banner()).toBe(0);
    await settle(BANNER_DELAY_MS - 60);
    expect(banner()).toBe(0);

    await settle(120);
    expect(banner()).toBeGreaterThan(0);
    expect(banner()).toBeLessThan(1);

    await settle(BANNER_FADE_MS);
    expect(banner()).toBe(1);
  });

  it('fades in at once under Reduce Motion: the wait was for the gauge, which is already there', async () => {
    await renderThemed(<HeroCard data={WARN} month="2026-12" now={NOW} onSetLimit={() => undefined} />, { reduceMotion: true });

    expect(banner()).toBe(0);
    await settle(BANNER_FADE_MS - 60);
    expect(banner()).toBeGreaterThan(0);
    await settle(BANNER_FADE_MS);
    expect(banner()).toBe(1);
  });
});

describe('a view fading in as it mounts', () => {
  const opacity = () => getAnimatedStyle(screen.getByTestId('pane')).opacity as number;

  it('is the pane after the Mine / All staff switch: a fade of 220 ms', async () => {
    await renderThemed(<FadeInView testID="pane" />);

    expect(opacity()).toBe(0);
    await settle(PANE_FADE_MS - 60);
    expect(opacity()).toBeGreaterThan(0);
    expect(opacity()).toBeLessThan(1);
    await settle(PANE_FADE_MS);
    expect(opacity()).toBe(1);
  });

  it('waits for its delay first', async () => {
    await renderThemed(<FadeInView testID="pane" delayMs={BANNER_DELAY_MS} durationMs={BANNER_FADE_MS} />);

    await settle(BANNER_DELAY_MS - 60);
    expect(opacity()).toBe(0);
    await settle(BANNER_FADE_MS + BANNER_DELAY_MS);
    expect(opacity()).toBe(1);
  });

  it('does not wait under Reduce Motion', async () => {
    await renderThemed(<FadeInView testID="pane" delayMs={BANNER_DELAY_MS} durationMs={BANNER_FADE_MS} />, { reduceMotion: true });

    await settle(BANNER_FADE_MS - 60);
    expect(opacity()).toBeGreaterThan(0);
  });
});

/** The screen around the swap, as the ledger screen builds it: the kit's stepper, and one pane that takes no presses while it leaves. */
function Screen({ start = '2026-12', outMs }: { start?: string; outMs?: number }) {
  const swap = usePeriodSwap(start, { max: '2026-12', outMs });
  return (
    <View>
      <PeriodStepper value={swap.month} onChange={swap.to} max="2026-12" now={NOW} />
      <Text testID="coming">{swap.coming}</Text>
      <Animated.View testID="pane" pointerEvents={swap.leaving ? 'none' : 'auto'} style={[swap.paneStyle]}>
        <Text testID="shown">{swap.month}</Text>
        <Pressable testID="inside" />
      </Animated.View>
    </View>
  );
}

const shown = () => screen.getByTestId('shown').props.children;
const coming = () => screen.getByTestId('coming').props.children;
const pane = () => {
  const { opacity, transform } = getAnimatedStyle(screen.getByTestId('pane'));
  return { opacity: opacity as number, x: (transform as readonly { translateX: number }[])[0].translateX };
};
const takesPresses = () => screen.getByTestId('pane').props.pointerEvents === 'auto';
const previous = () => fireEvent.press(screen.getByRole('button', { name: 'Previous period' }));
const next = () => fireEvent.press(screen.getByRole('button', { name: 'Next period' }));
/** In place and fully visible. */
const IN_PLACE = { opacity: 1, x: 0 };

describe('a step to another period', () => {
  it('keeps the old period on screen while the pane slides out and fades (160 ms), then shows the new one as it slides back in (260 ms)', async () => {
    await renderThemed(<Screen />);
    expect(shown()).toBe('2026-12');
    expect(pane()).toEqual(IN_PLACE);

    await previous();
    expect(shown()).toBe('2026-12');
    expect(takesPresses()).toBe(false);

    // Half way out: on its way to the right (an earlier period is behind), and nearly gone.
    await settle(SWAP_OUT_MS / 2);
    expect(shown()).toBe('2026-12');
    expect(pane().x).toBeGreaterThan(0);
    expect(pane().x).toBeLessThanOrEqual(SWAP_TRAVEL_PT);
    expect(pane().opacity).toBeLessThan(1);
    expect(pane().opacity).toBeGreaterThanOrEqual(0);

    // Just swapped: the new period arrives from the left, and the pane takes presses again.
    await settle(SWAP_OUT_MS / 2 + 20);
    expect(shown()).toBe('2026-11');
    expect(takesPresses()).toBe(true);
    expect(pane().x).toBeLessThan(0);
    expect(pane().x).toBeGreaterThanOrEqual(-SWAP_TRAVEL_PT);
    expect(pane().opacity).toBeLessThan(1);

    await settle(SWAP_IN_MS);
    expect(pane()).toEqual(IN_PLACE);
  });

  it('steps two periods for two quick presses of the same arrow, with one swap', async () => {
    await renderThemed(<Screen />);

    await previous();
    await previous();

    await settle(SWAP_OUT_MS + 20);
    expect(shown()).toBe('2026-10');
    await settle(SWAP_IN_MS + 40);
    expect(pane()).toEqual(IN_PLACE);
  });

  it('never goes past the running period, not even with a quick second press of Next', async () => {
    await renderThemed(<Screen start="2026-11" />);

    await next();
    // The period on screen has not changed yet, so the arrow is still on: the press must not reach past the running period.
    await next();

    await settle(SWAP_OUT_MS + 20);
    expect(shown()).toBe('2026-12');
    expect(screen.getByRole('button', { name: 'Next period' }).props.accessibilityState).toMatchObject({ disabled: true });
  });

  it('takes the other arrow while the pane is leaving as a new destination, which arrives from its own side', async () => {
    await renderThemed(<Screen start="2026-11" />);

    await previous();
    await next();

    await settle(SWAP_OUT_MS + 20);
    expect(shown()).toBe('2026-12');
    // A later period than the one that was on screen: it comes in from the right.
    expect(pane().x).toBeGreaterThan(0);
  });

  it('swaps again when another period is asked for while the new one is still arriving', async () => {
    await renderThemed(<Screen />);

    await previous();
    await settle(SWAP_OUT_MS + 40);
    expect(shown()).toBe('2026-11');
    await previous();

    expect(takesPresses()).toBe(false);
    await settle(SWAP_OUT_MS + SWAP_IN_MS + 40);
    expect(shown()).toBe('2026-10');
    expect(pane()).toEqual(IN_PLACE);
  });

  it('counts a third press made early in the second swap, after the first one has finished arriving', async () => {
    await renderThemed(<Screen />);

    await previous();
    await settle(SWAP_OUT_MS + 200);
    expect(shown()).toBe('2026-11');
    await previous();
    await settle(80);
    await previous();

    await settle(SWAP_OUT_MS + SWAP_IN_MS + 400);
    expect(shown()).toBe('2026-09');
    expect(pane()).toEqual(IN_PLACE);
  });

  it('is instant under Reduce Motion: the new period is there at once and nothing moves', async () => {
    await renderThemed(<Screen />, { reduceMotion: true });

    await previous();

    expect(shown()).toBe('2026-11');
    expect(takesPresses()).toBe(true);
    expect(pane()).toEqual(IN_PLACE);
  });

  it('names the period on its way from the first press, so the screen can read it before it is shown', async () => {
    await renderThemed(<Screen />);
    expect(coming()).toBe('2026-12');

    await previous();

    expect(shown()).toBe('2026-12');
    expect(coming()).toBe('2026-11');
    await settle(SWAP_OUT_MS + SWAP_IN_MS + 40);
    expect(shown()).toBe('2026-11');
    expect(coming()).toBe('2026-11');
  });

  it('leaves for as long as a screen asks (its tests hold the middle of a swap)', async () => {
    await renderThemed(<Screen outMs={1000} />);

    await previous();
    await settle(SWAP_OUT_MS + 40);
    expect(shown()).toBe('2026-12');
    expect(takesPresses()).toBe(false);

    await settle(1000);
    expect(shown()).toBe('2026-11');
    expect(takesPresses()).toBe(true);
  });
});
