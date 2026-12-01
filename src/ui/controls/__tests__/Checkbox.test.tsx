import React, { useState } from 'react';
import { Text, processColor } from 'react-native';
import { act, fireEvent, screen } from '@testing-library/react-native';
import * as Haptics from 'expo-haptics';

import { contrastRatio, setHapticsEnabled } from '@/ui/theme';
import { SCHEMES, flat, renderThemed } from '@/ui/primitives/testing';

import { Checkbox } from '../Checkbox';
import { CheckRow } from '../CheckRow';

beforeEach(() => {
  jest.useFakeTimers();
  setHapticsEnabled(true);
});
afterEach(() => jest.useRealTimers());

const settle = (ms: number) =>
  act(async () => {
    jest.advanceTimersByTime(ms);
  });

const tick = () => screen.getByTestId('checkbox-tick', { includeHiddenElements: true });
const wipe = () => screen.getByTestId('checkbox-tick-wipe', { includeHiddenElements: true });
/** The ink of the tick, as the SVG library holds it. */
const inkOf = (color: string) => ({ payload: processColor(color) });
const fill = () => screen.getByTestId('checkbox-fill', { includeHiddenElements: true });
const ring = () => screen.getByTestId('checkbox-ring', { includeHiddenElements: true });

function Row({ initial = false, ...rest }: { initial?: boolean; disabled?: boolean }) {
  const [value, setValue] = useState(initial);
  return <CheckRow label="Bed made" value={value} onChange={setValue} {...rest} />;
}

describe.each(SCHEMES)('CheckRow in %s', (scheme, colors) => {
  const solidInk = scheme === 'light' ? '#FFFFFF' : colors.bg;

  it('is a checkbox with the label and the checked state', async () => {
    await renderThemed(<Row />, { scheme });
    expect(screen.getByRole('checkbox', { name: 'Bed made', checked: false })).toBeTruthy();
    await screen.unmount();
    await renderThemed(<Row initial />, { scheme });
    expect(screen.getByRole('checkbox', { name: 'Bed made', checked: true })).toBeTruthy();
  });

  it('is at least 44 pt high and full width, with the words at 15 pt in the text colour', async () => {
    await renderThemed(<CheckRow label="Bed made" value={false} onChange={() => {}} testID="row" />, { scheme });
    expect(flat(screen.getByTestId('row').props.style)).toMatchObject({ minHeight: 44, width: '100%', gap: 12 });
    expect(flat(screen.getByText('Bed made').props.style)).toMatchObject({ fontSize: 15, color: colors.text });
  });

  it('draws a 24 pt box with a 7 radius and a 1.75 pt ring in lineStrong when empty', async () => {
    await renderThemed(<Row />, { scheme });
    expect(flat(screen.getByTestId('checkbox-mark', { includeHiddenElements: true }).props.style)).toMatchObject({ width: 24, height: 24, borderRadius: 7 });
    expect(flat(ring().props.style)).toMatchObject({ position: 'absolute', borderWidth: 1.75, borderColor: colors.lineStrong });
    expect(ring()).toHaveAnimatedStyle({ opacity: 1 });
    expect(fill()).toHaveAnimatedStyle({ opacity: 0 });
    expect(wipe()).toHaveAnimatedStyle({ width: 0 });
  });

  it('is a tealInk box with a solid-ink tick when checked, and the ring is gone', async () => {
    await renderThemed(<Row initial />, { scheme });
    expect(flat(fill().props.style).backgroundColor).toBe(colors.tealInk);
    expect(fill()).toHaveAnimatedStyle({ opacity: 1 });
    expect(ring()).toHaveAnimatedStyle({ opacity: 0 });
    expect(wipe()).toHaveAnimatedStyle({ width: 18 });
    expect(tick().props.stroke).toMatchObject(inkOf(solidInk));
    expect(contrastRatio(solidInk, colors.tealInk)).toBeGreaterThanOrEqual(4.5);
  });

  it('can carry a second line and something before the words, and says the second line to a screen reader', async () => {
    await renderThemed(
      <CheckRow label="Test Person" description="Front Office" leading={<Text>AV</Text>} value={false} onChange={() => {}} style={{ minHeight: 56 }} testID="row" />,
      { scheme },
    );
    expect(screen.getByRole('checkbox', { name: 'Test Person, Front Office' })).toBeTruthy();
    expect(screen.getByText('AV')).toBeTruthy();
    expect(flat(screen.getByText('Front Office').props.style)).toMatchObject({ fontSize: 13, color: colors.muted });
    expect(flat(screen.getByTestId('row').props.style).minHeight).toBe(56);
  });

  it('toggles on a tap of the row: onChange gets the opposite value and a selection haptic plays', async () => {
    const onChange = jest.fn();
    await renderThemed(<CheckRow label="Bed made" value={false} onChange={onChange} />, { scheme });
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Bed made' }));
    expect(onChange).toHaveBeenCalledWith(true);
    expect(Haptics.selectionAsync).toHaveBeenCalledTimes(1);
  });

  it('wipes the tick in over 240 ms and fades the fill over 180 ms', async () => {
    await renderThemed(<Row />, { scheme });
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Bed made' }));
    await settle(100);
    expect(wipe()).not.toHaveAnimatedStyle({ width: 0 });
    expect(wipe()).not.toHaveAnimatedStyle({ width: 18 });
    await settle(200);
    expect(wipe()).toHaveAnimatedStyle({ width: 18 });
    expect(fill()).toHaveAnimatedStyle({ opacity: 1 });
    expect(ring()).toHaveAnimatedStyle({ opacity: 0 });
  });

  it('under Reduce Motion the tick is there at once and the fill fades', async () => {
    await renderThemed(<Row />, { scheme, reduceMotion: true });
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Bed made' }));
    await settle(20);
    expect(wipe()).toHaveAnimatedStyle({ width: 18 });
    expect(fill()).not.toHaveAnimatedStyle({ opacity: 1 });
    await settle(200);
    expect(fill()).toHaveAnimatedStyle({ opacity: 1 });
  });

  it('disabled: grey box, muted words at 4.5:1, announced as disabled, ignores taps', async () => {
    const onChange = jest.fn();
    await renderThemed(<CheckRow label="Bed made" value disabled onChange={onChange} />, { scheme });
    const row = screen.getByRole('checkbox', { name: 'Bed made' });
    expect(row.props.accessibilityState).toMatchObject({ checked: true, disabled: true });
    expect(flat(screen.getByText('Bed made').props.style).color).toBe(colors.muted);
    expect(flat(fill().props.style).backgroundColor).toBe(colors.fill2);
    expect(tick().props.stroke).toMatchObject(inkOf(colors.muted));
    for (const surface of [colors.card, colors.bg]) expect(contrastRatio(colors.muted, surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(colors.muted, colors.fill2)).toBeGreaterThanOrEqual(4.5);
    await fireEvent.press(row);
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe.each(SCHEMES)('Checkbox in %s', (scheme) => {
  it('is a checkbox with its label in a 44 x 44 pt touch area', async () => {
    await renderThemed(<Checkbox accessibilityLabel="Accept the terms" value={false} onChange={() => {}} testID="box" />, { scheme });
    const box = screen.getByRole('checkbox', { name: 'Accept the terms', checked: false });
    expect(flat(box.props.style)).toMatchObject({ width: 44, height: 44 });
  });

  it('toggles on tap and plays a selection haptic', async () => {
    const onChange = jest.fn();
    await renderThemed(<Checkbox accessibilityLabel="Accept the terms" value onChange={onChange} />, { scheme });
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Accept the terms' }));
    expect(onChange).toHaveBeenCalledWith(false);
    expect(Haptics.selectionAsync).toHaveBeenCalledTimes(1);
  });

  it('disabled: announced as disabled and ignores taps', async () => {
    const onChange = jest.fn();
    await renderThemed(<Checkbox accessibilityLabel="Accept the terms" value={false} disabled onChange={onChange} />, { scheme });
    const box = screen.getByRole('checkbox', { name: 'Accept the terms' });
    expect(box.props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(box);
    expect(onChange).not.toHaveBeenCalled();
  });
});
