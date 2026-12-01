import React from 'react';
import type { StyleProp } from 'react-native';
import { act, screen } from '@testing-library/react-native';
import { getAnimatedStyle } from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';

import { contrastRatio, duration, setHapticsEnabled } from '@/ui/theme';
import { SCHEMES, flat, renderThemed, themed, type ThemedOptions } from '@/ui/primitives/testing';

import { PinDots, type PinDotsProps } from '../PinDots';

beforeEach(() => {
  jest.useFakeTimers();
  setHapticsEnabled(true);
});
afterEach(() => jest.useRealTimers());

const settle = (ms: number) =>
  act(async () => {
    jest.advanceTimersByTime(ms);
  });

const get = (id: string) => screen.getByTestId(id, { includeHiddenElements: true });
const shakeX = () => {
  const style = getAnimatedStyle(screen.getByTestId('pin-dots')) as { transform?: { translateX?: number }[] };
  return style.transform?.[0]?.translateX ?? 0;
};
const opacityOf = (id: string) => (getAnimatedStyle(get(id)) as { opacity: number }).opacity;
const scaleOf = (id: string) => (getAnimatedStyle(get(id)) as { transform: { scale: number }[] }).transform[0].scale;

const dots = (props: PinDotsProps) => <PinDots {...props} />;

/** Renders the dots and gives back a function that re-renders them with new props inside the same theme. */
async function mount(props: PinDotsProps, options: ThemedOptions) {
  const view = await renderThemed(dots(props), options);
  return (next: PinDotsProps) => view.rerender(themed(dots(next), options));
}

describe.each(SCHEMES)('PinDots in %s', (scheme, colors) => {
  it('is an image that says how many digits are in, over six dots', async () => {
    await renderThemed(dots({ filled: 2 }), { scheme });
    expect(screen.getByRole('image', { name: 'PIN, 2 of 6 digits entered' })).toBeTruthy();
    for (let i = 0; i < 6; i += 1) expect(get(`pin-dot-${i}`)).toBeTruthy();
    expect(screen.queryByTestId('pin-dot-6', { includeHiddenElements: true })).toBeNull();
  });

  it('draws 15 pt dots, 20 pt apart in a 16 pt row, with a 1.75 pt lagoon ring and a lagoon fill', async () => {
    await renderThemed(dots({ filled: 1 }), { scheme });
    expect(flat(screen.getByTestId('pin-dots').props.style)).toMatchObject({ gap: 20, height: 16 });
    expect(flat(get('pin-dot-0').props.style)).toMatchObject({ width: 15, height: 15 });
    expect(flat(get('pin-dot-0-fill').props.style)).toMatchObject({ backgroundColor: colors.lagoon, borderRadius: 7.5 });
    const ring = get('pin-dot-0').children[0] as unknown as { props: { style: StyleProp<object> } };
    expect(flat(ring.props.style)).toMatchObject({ position: 'absolute', borderWidth: 1.75, borderColor: colors.lagoon });
  });

  it('fills the dots that have a digit, popping each in over 340 ms', async () => {
    await renderThemed(dots({ filled: 3 }), { scheme });
    for (let i = 0; i < 3; i += 1) expect(scaleOf(`pin-dot-${i}-fill`)).toBe(1);
    for (let i = 3; i < 6; i += 1) expect(scaleOf(`pin-dot-${i}-fill`)).toBe(0);
  });

  it('pops a new digit in with the overshooting curve rather than sliding it', async () => {
    const rerender = await mount({ filled: 0 }, { scheme });
    expect(scaleOf('pin-dot-0-fill')).toBe(0);
    await rerender({ filled: 1 });
    await settle(duration.standard * 0.3);
    const mid = scaleOf('pin-dot-0-fill');
    expect(mid).toBeGreaterThan(0.3);
    await settle(duration.standard);
    expect(scaleOf('pin-dot-0-fill')).toBeCloseTo(1, 1);
    expect(mid).not.toBe(1);
  });

  it('under Reduce Motion a new digit fills its dot at once, without the pop', async () => {
    const rerender = await mount({ filled: 0 }, { scheme, reduceMotion: true });
    expect(scaleOf('pin-dot-0-fill')).toBe(0);
    await rerender({ filled: 1 });
    // One frame later it is full size (the pop would still be near 0 after 20 ms of its 340).
    await settle(20);
    expect(scaleOf('pin-dot-0-fill')).toBe(1);
    await rerender({ filled: 0 });
    await settle(20);
    expect(scaleOf('pin-dot-0-fill')).toBe(0);
  });

  describe('haptics', () => {
    it('plays a light haptic for each digit that is added, and none on mount, on delete or when nothing changes', async () => {
      const rerender = await mount({ filled: 2 }, { scheme });
      expect(Haptics.impactAsync).not.toHaveBeenCalled();
      await rerender({ filled: 3 });
      expect(Haptics.impactAsync).toHaveBeenCalledTimes(1);
      expect(Haptics.impactAsync).toHaveBeenLastCalledWith('light');
      await rerender({ filled: 3 });
      expect(Haptics.impactAsync).toHaveBeenCalledTimes(1);
      await rerender({ filled: 2 });
      expect(Haptics.impactAsync).toHaveBeenCalledTimes(1);
      await rerender({ filled: 3 });
      expect(Haptics.impactAsync).toHaveBeenCalledTimes(2);
    });

    it('plays no haptic when the user switched haptics off', async () => {
      setHapticsEnabled(false);
      const rerender = await mount({ filled: 0 }, { scheme });
      await rerender({ filled: 1 });
      expect(Haptics.impactAsync).not.toHaveBeenCalled();
    });
  });

  describe('a wrong PIN', () => {
    it('plays the error haptic once, and shakes the row for 360 ms', async () => {
      const rerender = await mount({ filled: 6 }, { scheme });
      expect(shakeX()).toBe(0);
      await rerender({ filled: 6, status: 'error' });
      expect(Haptics.notificationAsync).toHaveBeenCalledTimes(1);
      expect(Haptics.notificationAsync).toHaveBeenCalledWith('error');

      await settle(60);
      expect(Math.abs(shakeX())).toBeGreaterThan(1);
      let peak = 0;
      for (let i = 0; i < 6; i += 1) {
        await settle(60);
        peak = Math.max(peak, Math.abs(shakeX()));
      }
      expect(peak).toBeGreaterThan(5);
      expect(peak).toBeLessThanOrEqual(10.5);
      await settle(100);
      expect(shakeX()).toBe(0);

      await rerender({ filled: 6, status: 'error' });
      expect(Haptics.notificationAsync).toHaveBeenCalledTimes(1);
    });

    it('turns every ring and every filled dot red (fading in over 200 ms), and an empty dot only its ring', async () => {
      await renderThemed(dots({ filled: 4, status: 'error' }), { scheme });
      await settle(duration.fade + 40);
      for (let i = 0; i < 6; i += 1) expect(opacityOf(`pin-dot-${i}-ring-err`)).toBe(1);
      expect(flat(get('pin-dot-0-ring-err').props.style).borderColor).toBe(colors.danger);
      expect(flat(get('pin-dot-0-fill-err').props.style).backgroundColor).toBe(colors.danger);
      expect(scaleOf('pin-dot-0-fill-err')).toBe(1);
      expect(scaleOf('pin-dot-5-fill-err')).toBe(0);
    });

    it('shakes again for a second wrong PIN after the status went back to idle', async () => {
      const rerender = await mount({ filled: 6, status: 'idle' }, { scheme });
      await rerender({ filled: 6, status: 'error' });
      await settle(500);
      await rerender({ filled: 1, status: 'idle' });
      await rerender({ filled: 6, status: 'error' });
      expect(Haptics.notificationAsync).toHaveBeenCalledTimes(2);
      await settle(60);
      expect(Math.abs(shakeX())).toBeGreaterThan(1);
    });

    it('under Reduce Motion the shake becomes a flash of colour: no travel, the red blinks', async () => {
      const rerender = await mount({ filled: 6 }, { scheme, reduceMotion: true });
      await rerender({ filled: 6, status: 'error' });
      expect(Haptics.notificationAsync).toHaveBeenCalledWith('error');
      await settle(70);
      expect(opacityOf('pin-dot-0-ring-err')).toBeCloseTo(1, 1);
      await settle(90);
      expect(opacityOf('pin-dot-0-ring-err')).toBeLessThan(0.6);
      expect(shakeX()).toBe(0);
      await settle(300);
      expect(opacityOf('pin-dot-0-ring-err')).toBe(1);
      expect(shakeX()).toBe(0);
    });
  });

  describe('a right PIN', () => {
    it('plays the success haptic once', async () => {
      const rerender = await mount({ filled: 6 }, { scheme });
      await rerender({ filled: 6, status: 'ok' });
      expect(Haptics.notificationAsync).toHaveBeenCalledTimes(1);
      expect(Haptics.notificationAsync).toHaveBeenCalledWith('success');
      await rerender({ filled: 6, status: 'ok' });
      expect(Haptics.notificationAsync).toHaveBeenCalledTimes(1);
    });

    it('turns the dots teal one after another, 45 ms apart, and grows the fill to 1.18', async () => {
      const rerender = await mount({ filled: 6 }, { scheme });
      await rerender({ filled: 6, status: 'ok' });
      await settle(150);
      // 150 ms in: the first dot is nearly there, the fourth (it waits 3 x 45 = 135 ms) has just begun, and the sixth (225 ms) has not.
      expect(opacityOf('pin-dot-0-ring-ok')).toBeGreaterThan(0.2);
      expect(opacityOf('pin-dot-5-ring-ok')).toBe(0);
      expect(opacityOf('pin-dot-0-ring-ok')).toBeGreaterThan(opacityOf('pin-dot-3-ring-ok'));
      expect(opacityOf('pin-dot-3-ring-ok')).toBeGreaterThan(opacityOf('pin-dot-5-ring-ok'));
      await settle(600);
      for (let i = 0; i < 6; i += 1) {
        expect(opacityOf(`pin-dot-${i}-ring-ok`)).toBe(1);
        expect(opacityOf(`pin-dot-${i}-fill-ok`)).toBe(1);
        expect(scaleOf(`pin-dot-${i}-fill-ok`)).toBeCloseTo(1.18, 2);
      }
      expect(flat(get('pin-dot-0-fill-ok').props.style).backgroundColor).toBe(colors.tealInk);
    });

    it('does not grow the dots under Reduce Motion, but still fades the teal in', async () => {
      const rerender = await mount({ filled: 6 }, { scheme, reduceMotion: true });
      await rerender({ filled: 6, status: 'ok' });
      await settle(700);
      expect(opacityOf('pin-dot-5-ring-ok')).toBe(1);
      expect(scaleOf('pin-dot-5-fill-ok')).toBeCloseTo(1, 2);
    });
  });

  it('keeps the dots visible against card and the page: 3:1 for the ring colours', () => {
    for (const surface of [colors.card, colors.bg]) {
      for (const ink of [colors.lagoon, colors.danger, colors.tealInk]) {
        expect(contrastRatio(ink, surface)).toBeGreaterThanOrEqual(3);
      }
    }
  });
});
