import React, { useState } from 'react';
import { act, fireEvent, screen } from '@testing-library/react-native';
import * as Haptics from 'expo-haptics';

import { contrastRatio, duration, setHapticsEnabled } from '@/ui/theme';
import { SCHEMES, flat, renderThemed, themed } from '@/ui/primitives/testing';

import { Segmented, type SegmentOption } from '../Segmented';

beforeEach(() => {
  jest.useFakeTimers();
  setHapticsEnabled(true);
});
afterEach(() => jest.useRealTimers());

const settle = (ms: number) =>
  act(async () => {
    jest.advanceTimersByTime(ms);
  });

const OPTIONS: SegmentOption[] = [
  { value: 'pending', label: 'Pending', count: 3 },
  { value: 'approved', label: 'Approved' },
  { value: 'rejected', label: 'Rejected' },
];

function Controlled({ initial = 'pending', ...rest }: { initial?: string; options?: SegmentOption[]; disabled?: boolean }) {
  const [value, setValue] = useState(initial);
  return <Segmented accessibilityLabel="Status" options={OPTIONS} value={value} onChange={setValue} testID="seg" {...rest} />;
}

/** Gives the track the width a 300 pt control has on a phone: 3 pt of padding, so 3 segments of 98 pt. */
async function measure(width = 300) {
  await fireEvent(screen.getByTestId('seg'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width, height: 44 } } });
  await settle(20);
}

const thumb = () => screen.getByTestId('segmented-thumb');

describe.each(SCHEMES)('Segmented in %s', (scheme, colors) => {
  it('is a radio group with a radio button per segment, and the chosen one is checked', async () => {
    await renderThemed(<Controlled />, { scheme });
    // A View with a role is not an accessibility element for the test library, so it is found by id.
    expect(screen.getByTestId('seg').props).toMatchObject({ accessibilityRole: 'radiogroup', accessibilityLabel: 'Status' });
    expect(screen.getAllByRole('radio')).toHaveLength(3);
    expect(screen.getByRole('radio', { name: 'Pending, 3', checked: true })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Approved', checked: false })).toBeTruthy();
  });

  it('has the mockup track: at least 44 pt high, a 14 radius, the thumb a 11 radius', async () => {
    await renderThemed(<Controlled />, { scheme });
    expect(flat(screen.getByTestId('seg').props.style)).toMatchObject({
      minHeight: 44,
      borderRadius: 14,
      backgroundColor: scheme === 'light' ? colors.fill2 : colors.fill,
    });
    expect(flat(thumb().props.style)).toMatchObject({
      borderRadius: 11,
      top: 3,
      bottom: 3,
      backgroundColor: scheme === 'light' ? colors.card : colors.keyPressed,
    });
  });

  it('puts the thumb under the chosen segment as soon as it is measured, without sliding in', async () => {
    await renderThemed(<Controlled initial="approved" />, { scheme });
    await measure(300);
    // (300 - 2 x 3) / 3 = 98 per segment; the second starts at 3 + 98.
    expect(thumb()).toHaveAnimatedStyle({ width: 98, transform: [{ translateX: 101 }], opacity: 1 });
  });

  it('slides the thumb to a tapped segment in 300 ms, calls onChange and plays a selection haptic', async () => {
    const onChange = jest.fn();
    function Host() {
      const [value, setValue] = useState('pending');
      return (
        <Segmented
          accessibilityLabel="Status"
          options={OPTIONS}
          value={value}
          onChange={(next) => {
            onChange(next);
            setValue(next);
          }}
          testID="seg"
        />
      );
    }
    await renderThemed(<Host />, { scheme });
    await measure(300);
    expect(thumb()).toHaveAnimatedStyle({ transform: [{ translateX: 3 }] });

    await fireEvent.press(screen.getByRole('radio', { name: 'Rejected' }));
    expect(onChange).toHaveBeenCalledWith('rejected');
    expect(Haptics.selectionAsync).toHaveBeenCalledTimes(1);

    await settle(duration.standard - 140);
    expect(thumb()).not.toHaveAnimatedStyle({ transform: [{ translateX: 3 }] });
    expect(thumb()).not.toHaveAnimatedStyle({ transform: [{ translateX: 199 }] });
    await settle(200);
    expect(thumb()).toHaveAnimatedStyle({ width: 98, transform: [{ translateX: 199 }], opacity: 1 });
    expect(screen.getByRole('radio', { name: 'Rejected', checked: true })).toBeTruthy();
  });

  it('does nothing when the chosen segment is tapped again', async () => {
    const onChange = jest.fn();
    await renderThemed(<Segmented accessibilityLabel="Status" options={OPTIONS} value="approved" onChange={onChange} />, { scheme });
    await fireEvent.press(screen.getByRole('radio', { name: 'Approved' }));
    expect(onChange).not.toHaveBeenCalled();
    expect(Haptics.selectionAsync).not.toHaveBeenCalled();
  });

  it('under Reduce Motion the thumb does not travel: it fades in at the new segment', async () => {
    await renderThemed(<Controlled />, { scheme, reduceMotion: true });
    await measure(300);
    await fireEvent.press(screen.getByRole('radio', { name: 'Rejected' }));
    // The position is already there; only the opacity runs.
    expect(thumb()).toHaveAnimatedStyle({ transform: [{ translateX: 199 }], opacity: 0 });
    await settle(duration.fade / 2);
    expect(thumb()).not.toHaveAnimatedStyle({ opacity: 0 });
    expect(thumb()).not.toHaveAnimatedStyle({ opacity: 1 });
    await settle(duration.fade);
    expect(thumb()).toHaveAnimatedStyle({ transform: [{ translateX: 199 }], opacity: 1 });
  });

  it('shows a count after the label, and says it to a screen reader', async () => {
    await renderThemed(<Controlled />, { scheme });
    const count = screen.getByText('3');
    expect(flat(count.props.style)).toMatchObject({ fontSize: 13 });
    expect(flat(count.parent!.props.style)).toMatchObject({ minWidth: 20, minHeight: 20, borderRadius: 10, backgroundColor: colors.lagoonTint });
  });

  it('uses lagoon ink on the chosen segment and muted on the others, and both hold 4.5:1', async () => {
    await renderThemed(<Controlled />, { scheme });
    expect(flat(screen.getByText('Pending').props.style).color).toBe(colors.lagoon);
    expect(flat(screen.getByText('Approved').props.style).color).toBe(colors.muted);
    const track = scheme === 'light' ? colors.fill2 : colors.fill;
    const thumbFill = scheme === 'light' ? colors.card : colors.keyPressed;
    expect(contrastRatio(colors.lagoon, thumbFill)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(colors.muted, track)).toBeGreaterThanOrEqual(4.5);
    // The count pills, over the thumb and over the track.
    expect(contrastRatio(colors.lagoon, colors.lagoonTint, thumbFill)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(colors.muted, colors.lagoonTint, track)).toBeGreaterThanOrEqual(4.5);
  });

  it('disabled: muted ink everywhere, announced as disabled, and ignores taps', async () => {
    const onChange = jest.fn();
    await renderThemed(<Segmented accessibilityLabel="Status" options={OPTIONS} value="pending" onChange={onChange} disabled />, { scheme });
    for (const radio of screen.getAllByRole('radio')) expect(radio.props.accessibilityState).toMatchObject({ disabled: true });
    expect(flat(screen.getByText('Pending').props.style).color).toBe(colors.muted);
    await fireEvent.press(screen.getByRole('radio', { name: 'Approved' }));
    expect(onChange).not.toHaveBeenCalled();
    // The disabled radio keeps its checked state, so the choice can still be read.
    expect(screen.getByRole('radio', { name: 'Pending, 3', checked: true })).toBeTruthy();
  });

  it('disabled: every count holds 4.5:1 on what is under it, the chosen one included', async () => {
    const options: SegmentOption[] = [
      { value: 'pending', label: 'Pending', count: 3 },
      { value: 'approved', label: 'Approved', count: 7 },
    ];
    await renderThemed(<Segmented accessibilityLabel="Status" options={options} value="pending" onChange={() => {}} disabled />, { scheme });
    const track = scheme === 'light' ? colors.fill2 : colors.fill;
    const thumbFill = scheme === 'light' ? colors.card : colors.keyPressed;
    const pill = (text: string) => flat(screen.getByText(text).parent!.props.style).backgroundColor as string;
    // The chosen segment's count drops its tinted pill and sits on the thumb.
    expect(pill('3')).toBe('transparent');
    expect(flat(screen.getByText('3').props.style).color).toBe(colors.muted);
    expect(contrastRatio(colors.muted, thumbFill)).toBeGreaterThanOrEqual(4.5);
    // The others keep the pill, over the track.
    expect(pill('7')).toBe(colors.lagoonTint);
    expect(contrastRatio(colors.muted, colors.lagoonTint, track)).toBeGreaterThanOrEqual(4.5);
  });

  it('hides the thumb while the value matches no segment, and shows it once one is chosen', async () => {
    const seg = (value: string) => <Segmented accessibilityLabel="Status" options={OPTIONS} value={value} onChange={() => {}} testID="seg" />;
    const view = await renderThemed(seg(''), { scheme });
    await measure(300);
    expect(thumb()).toHaveAnimatedStyle({ opacity: 0 });
    for (const radio of screen.getAllByRole('radio')) expect(radio.props.accessibilityState).toMatchObject({ checked: false });
    await view.rerender(themed(seg('approved'), { scheme }));
    await settle(duration.standard + 100);
    expect(thumb()).toHaveAnimatedStyle({ transform: [{ translateX: 101 }], opacity: 1 });
  });

  it('takes two to five segments, and warns about anything else', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    await renderThemed(
      <Segmented
        accessibilityLabel="ID type"
        options={['TEST', 'DEMO', 'EXT', 'Other ID', 'Fifth'].map((label) => ({ value: label, label }))}
        value="TEST"
        onChange={() => {}}
      />,
      { scheme },
    );
    expect(screen.getAllByRole('radio')).toHaveLength(5);
    expect(warn).not.toHaveBeenCalled();
    await screen.unmount();
    await renderThemed(<Segmented accessibilityLabel="One" options={[{ value: 'a', label: 'A' }]} value="a" onChange={() => {}} />, { scheme });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('two to five'));
    warn.mockRestore();
  });
});
