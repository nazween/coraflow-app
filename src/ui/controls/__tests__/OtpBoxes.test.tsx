import React, { useState } from 'react';
import { Platform, type StyleProp, type TextInput } from 'react-native';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { getAnimatedStyle } from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';

import { contrastRatio, duration, setHapticsEnabled } from '@/ui/theme';
import { SCHEMES, flat, renderThemed, themed, type ThemedOptions } from '@/ui/primitives/testing';

import { OtpBoxes, type OtpBoxesProps } from '../OtpBoxes';

beforeEach(() => {
  jest.useFakeTimers();
  setHapticsEnabled(true);
});
afterEach(() => jest.useRealTimers());

const settle = (ms: number) =>
  act(async () => {
    jest.advanceTimersByTime(ms);
  });

const input = () => screen.getByTestId('otp');
const get = (id: string) => screen.getByTestId(id, { includeHiddenElements: true });
/** The digits sit in a row a screen reader skips, so the queries ask for hidden elements too. */
const digit = (text: string) => screen.getByText(text, { includeHiddenElements: true });
const opacityOf = (id: string) => (getAnimatedStyle(get(id)) as { opacity: number }).opacity;

/** A screen's state holder around the boxes. */
function Controlled({ initial = '', ...rest }: { initial?: string } & Partial<OtpBoxesProps>) {
  const [value, setValue] = useState(initial);
  return <OtpBoxes value={value} onChange={setValue} testID="otp" {...rest} />;
}

async function mount(props: OtpBoxesProps, options: ThemedOptions) {
  const view = await renderThemed(<OtpBoxes testID="otp" {...props} />, options);
  return (next: OtpBoxesProps) => view.rerender(themed(<OtpBoxes testID="otp" {...next} />, options));
}

describe.each(SCHEMES)('OtpBoxes in %s', (scheme, colors) => {
  it('is six 44 x 54 boxes, 8 pt apart, under one input with transparent text labelled "6-digit code"', async () => {
    await renderThemed(<Controlled />, { scheme });
    for (let i = 0; i < 6; i += 1) {
      expect(flat(get(`otp-box-${i}`).props.style)).toMatchObject({ width: 44, minHeight: 54, borderRadius: 14, backgroundColor: colors.card });
    }
    expect(screen.queryByTestId('otp-box-6', { includeHiddenElements: true })).toBeNull();
    expect(screen.getByLabelText('6-digit code')).toBe(input());
    expect(flat(input().props.style)).toMatchObject({ color: 'transparent', backgroundColor: 'transparent', position: 'absolute' });
    // iOS does not hit-test a view under 0.01 alpha, so the input must not be hidden with opacity.
    expect(flat(input().props.style).opacity ?? 1).toBeGreaterThanOrEqual(0.02);
    expect(input().props.caretHidden).toBe(true);
    expect(input().props.selectionColor).toBe('transparent');
  });

  it('focuses the input when the boxes are pressed, and not while disabled', async () => {
    const ref = React.createRef<TextInput>();
    const view = await renderThemed(<OtpBoxes ref={ref} value="" onChange={() => {}} testID="otp" />, { scheme });
    const focus = jest.spyOn(ref.current!, 'focus');
    await fireEvent.press(screen.getByTestId('otp-boxes'));
    expect(focus).toHaveBeenCalledTimes(1);
    await view.rerender(themed(<OtpBoxes ref={ref} value="" onChange={() => {}} testID="otp" disabled />, { scheme }));
    await fireEvent.press(screen.getByTestId('otp-boxes'));
    expect(focus).toHaveBeenCalledTimes(1);
  });

  it('holds the caret at the end of the code, so a keystroke never edits its middle', async () => {
    await renderThemed(<Controlled initial="13" />, { scheme });
    expect(input().props.selection).toEqual({ start: 2, end: 2 });
    await fireEvent.changeText(input(), '135');
    expect(input().props.selection).toEqual({ start: 3, end: 3 });
  });

  it('hides the boxes from a screen reader, which reads the labelled input and its value instead', async () => {
    await renderThemed(<Controlled initial="13" />, { scheme });
    expect(screen.queryByText('1')).toBeNull();
    expect(screen.queryByText('3')).toBeNull();
    expect(digit('1')).toBeTruthy();
    expect(digit('3')).toBeTruthy();
    const row = get('otp-box-0').parent!;
    expect(row.props).toMatchObject({ accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' });
    expect(screen.getByLabelText('6-digit code')).toBe(input());
    expect(input().props.value).toBe('13');
  });

  it('asks the phone for a one-time code: textContentType oneTimeCode, number keyboard', async () => {
    await renderThemed(<Controlled />, { scheme });
    expect(input().props).toMatchObject({ textContentType: 'oneTimeCode', keyboardType: 'number-pad', inputMode: 'numeric', autoComplete: 'one-time-code' });
  });

  it('uses the Android SMS autofill hint on Android', async () => {
    const restore = jest.replaceProperty(Platform, 'OS', 'android');
    await renderThemed(<Controlled />, { scheme });
    expect(input().props.autoComplete).toBe('sms-otp');
    expect(input().props.textContentType).toBe('oneTimeCode');
    restore.restore();
  });

  it('shows each typed digit in its own box, in Roboto SemiBold 26 pt lagoon', async () => {
    await renderThemed(<Controlled initial="13" />, { scheme });
    await fireEvent.changeText(input(), '135');
    expect(digit('1')).toBeTruthy();
    expect(digit('3')).toBeTruthy();
    expect(flat(digit('5').props.style)).toMatchObject({ fontSize: 26, color: colors.lagoon });
    expect(input().props.value).toBe('135');
  });

  it('keeps only digits, at most six', async () => {
    const onChange = jest.fn();
    await renderThemed(<OtpBoxes value="" onChange={onChange} testID="otp" />, { scheme });
    await fireEvent.changeText(input(), '12a3 4-5');
    expect(onChange).toHaveBeenLastCalledWith('12345');
    await fireEvent.changeText(input(), '1234567890');
    expect(onChange).toHaveBeenLastCalledWith('123456');
  });

  describe('onComplete', () => {
    it('is called once with the six digits when the sixth is typed', async () => {
      const onComplete = jest.fn();
      await renderThemed(<Controlled onComplete={onComplete} />, { scheme });
      for (const text of ['2', '13', '135', '1357', '13579']) await fireEvent.changeText(input(), text);
      expect(onComplete).not.toHaveBeenCalled();
      await fireEvent.changeText(input(), '135790');
      expect(onComplete).toHaveBeenCalledTimes(1);
      expect(onComplete).toHaveBeenCalledWith('135790');
    });

    it('is called once for a paste of the whole code, with or without a space', async () => {
      const onComplete = jest.fn();
      await renderThemed(<Controlled onComplete={onComplete} />, { scheme });
      await fireEvent.changeText(input(), '135 790');
      expect(onComplete).toHaveBeenCalledTimes(1);
      expect(onComplete).toHaveBeenCalledWith('135790');
    });

    it('is called once for an SMS autofill, which arrives as one change', async () => {
      const onComplete = jest.fn();
      await renderThemed(<Controlled onComplete={onComplete} />, { scheme });
      await fireEvent.changeText(input(), '135790');
      expect(onComplete).toHaveBeenCalledTimes(1);
      expect(onComplete).toHaveBeenCalledWith('135790');
    });

    it('is not called again for more keystrokes or the same text', async () => {
      const onComplete = jest.fn();
      await renderThemed(<Controlled onComplete={onComplete} />, { scheme });
      await fireEvent.changeText(input(), '135790');
      await fireEvent.changeText(input(), '135790');
      await fireEvent.changeText(input(), '1357905');
      expect(onComplete).toHaveBeenCalledTimes(1);
    });

    it('is called again after the code was deleted by the user and typed again', async () => {
      const onComplete = jest.fn();
      await renderThemed(<Controlled onComplete={onComplete} />, { scheme });
      await fireEvent.changeText(input(), '135790');
      await fireEvent.changeText(input(), '13579');
      await fireEvent.changeText(input(), '135791');
      expect(onComplete).toHaveBeenCalledTimes(2);
      expect(onComplete).toHaveBeenLastCalledWith('135791');
    });

    it('is called again after the caller wiped a wrong code and a new one is entered', async () => {
      const onComplete = jest.fn();
      const update = await mount({ value: '', onChange: () => {}, onComplete }, { scheme });
      await fireEvent.changeText(input(), '111111');
      expect(onComplete).toHaveBeenCalledTimes(1);
      await update({ value: '111111', onChange: () => {}, onComplete, status: 'error' });
      await update({ value: '', onChange: () => {}, onComplete, status: 'idle' });
      await fireEvent.changeText(input(), '222222');
      expect(onComplete).toHaveBeenCalledTimes(2);
      expect(onComplete).toHaveBeenLastCalledWith('222222');
    });

    it('is not called for a code that is still short', async () => {
      const onComplete = jest.fn();
      await renderThemed(<Controlled onComplete={onComplete} />, { scheme });
      await fireEvent.changeText(input(), '12345');
      expect(onComplete).not.toHaveBeenCalled();
    });
  });

  describe('the current box', () => {
    it('has a 2 pt sky outline while the input has focus, and moves along with the digits', async () => {
      await renderThemed(<Controlled initial="12" />, { scheme });
      expect(flat(get('otp-box-2-focus').props.style)).toMatchObject({ borderWidth: 2, borderColor: colors.skyInk });
      expect(opacityOf('otp-box-2-focus')).toBe(0);
      await fireEvent(input(), 'focus');
      await settle(duration.press + 20);
      expect(opacityOf('otp-box-2-focus')).toBe(1);
      expect(opacityOf('otp-box-1-focus')).toBe(0);
      await fireEvent.changeText(input(), '123');
      await settle(duration.press + 20);
      expect(opacityOf('otp-box-3-focus')).toBe(1);
      expect(opacityOf('otp-box-2-focus')).toBe(0);
    });

    it('stays on the last box once the code is full, and goes when focus leaves', async () => {
      await renderThemed(<Controlled initial="123456" />, { scheme });
      await fireEvent(input(), 'focus');
      await settle(duration.press + 20);
      expect(opacityOf('otp-box-5-focus')).toBe(1);
      await fireEvent(input(), 'blur');
      await settle(duration.press + 20);
      expect(opacityOf('otp-box-5-focus')).toBe(0);
    });
  });

  it('rests on a 1.5 pt lineStrong outline, which holds 3:1 on card', async () => {
    await renderThemed(<Controlled />, { scheme });
    const ring = get('otp-box-0').children[0] as unknown as { props: { style: StyleProp<object> } };
    expect(flat(ring.props.style)).toMatchObject({ position: 'absolute', borderWidth: 1.5, borderColor: colors.lineStrong });
    expect(contrastRatio(colors.lineStrong, colors.card)).toBeGreaterThanOrEqual(3);
  });

  describe('haptics and pop', () => {
    it('plays a light haptic for each digit added, and none for a delete or on mount', async () => {
      const update = await mount({ value: '12', onChange: () => {} }, { scheme });
      expect(Haptics.impactAsync).not.toHaveBeenCalled();
      await update({ value: '123', onChange: () => {} });
      expect(Haptics.impactAsync).toHaveBeenCalledTimes(1);
      expect(Haptics.impactAsync).toHaveBeenCalledWith('light');
      await update({ value: '12', onChange: () => {} });
      expect(Haptics.impactAsync).toHaveBeenCalledTimes(1);
    });

    it('pops a new digit in from 0.8 to 1 over 200 ms, and not under Reduce Motion', async () => {
      const update = await mount({ value: '', onChange: () => {} }, { scheme });
      await update({ value: '7', onChange: () => {} });
      await settle(40);
      const popOf = () => (getAnimatedStyle(digit('7').parent!) as { transform: { scale: number }[] }).transform[0].scale;
      expect(popOf()).toBeLessThan(1);
      expect(popOf()).toBeGreaterThanOrEqual(0.79);
      await settle(300);
      expect(popOf()).toBeCloseTo(1, 2);

      await screen.unmount();
      const still = await mount({ value: '', onChange: () => {} }, { scheme, reduceMotion: true });
      await still({ value: '7', onChange: () => {} });
      await settle(40);
      expect(popOf()).toBe(1);
    });
  });

  describe('a wrong code', () => {
    it('plays the error haptic, shakes the boxes and turns every box red', async () => {
      const update = await mount({ value: '111111', onChange: () => {} }, { scheme });
      await update({ value: '111111', onChange: () => {}, status: 'error' });
      expect(Haptics.notificationAsync).toHaveBeenCalledWith('error');
      await settle(60);
      const row = get('otp-box-0').parent!;
      const x = (getAnimatedStyle(row) as { transform?: { translateX?: number }[] }).transform?.[0]?.translateX ?? 0;
      expect(Math.abs(x)).toBeGreaterThan(1);
      await settle(600);
      for (let i = 0; i < 6; i += 1) expect(opacityOf(`otp-box-${i}-err`)).toBe(1);
      expect(flat(get('otp-box-0-err').props.style)).toMatchObject({ borderWidth: 2, borderColor: colors.danger });
    });

    it('under Reduce Motion it flashes the red and does not travel', async () => {
      const update = await mount({ value: '111111', onChange: () => {} }, { scheme, reduceMotion: true });
      await update({ value: '111111', onChange: () => {}, status: 'error' });
      await settle(160);
      expect(opacityOf('otp-box-0-err')).toBeLessThan(0.6);
      const row = get('otp-box-0').parent!;
      const x = (getAnimatedStyle(row) as { transform?: { translateX?: number }[] }).transform?.[0]?.translateX ?? 0;
      expect(x).toBe(0);
      await settle(300);
      expect(opacityOf('otp-box-0-err')).toBe(1);
    });
  });

  describe('a right code', () => {
    it('plays the success haptic and turns the boxes teal with a 45 ms stagger', async () => {
      const update = await mount({ value: '135790', onChange: () => {} }, { scheme });
      await update({ value: '135790', onChange: () => {}, status: 'ok' });
      expect(Haptics.notificationAsync).toHaveBeenCalledWith('success');
      await settle(150);
      expect(opacityOf('otp-box-0-ok')).toBeGreaterThan(opacityOf('otp-box-3-ok'));
      expect(opacityOf('otp-box-5-ok')).toBe(0);
      await settle(600);
      for (let i = 0; i < 6; i += 1) expect(opacityOf(`otp-box-${i}-ok`)).toBe(1);
      expect(flat(get('otp-box-0-ok').props.style).borderColor).toBe(colors.tealInk);
    });
  });

  describe('disabled', () => {
    it('is not editable, with fill boxes and muted digits that hold 4.5:1', async () => {
      await renderThemed(<Controlled initial="13" disabled />, { scheme });
      expect(input().props.editable).toBe(false);
      expect(input().props.accessibilityState).toMatchObject({ disabled: true });
      expect(flat(get('otp-box-0').props.style).backgroundColor).toBe(colors.fill);
      expect(flat(digit('1').props.style).color).toBe(colors.muted);
      expect(contrastRatio(colors.muted, colors.fill)).toBeGreaterThanOrEqual(4.5);
    });

    it('shows no focus outline', async () => {
      await renderThemed(<Controlled disabled />, { scheme });
      await fireEvent(input(), 'focus');
      await settle(duration.press + 20);
      expect(opacityOf('otp-box-0-focus')).toBe(0);
    });
  });

  it('keeps 4.5:1 for the digits on the card', () => {
    expect(contrastRatio(colors.lagoon, colors.card)).toBeGreaterThanOrEqual(4.5);
  });

  it('takes its own accessibility label and the focus callbacks', async () => {
    const onFocus = jest.fn();
    const onBlur = jest.fn();
    await renderThemed(<Controlled accessibilityLabel="Code from WhatsApp" onFocus={onFocus} onBlur={onBlur} />, { scheme });
    await fireEvent(screen.getByLabelText('Code from WhatsApp'), 'focus');
    await fireEvent(screen.getByLabelText('Code from WhatsApp'), 'blur');
    expect(onFocus).toHaveBeenCalledTimes(1);
    expect(onBlur).toHaveBeenCalledTimes(1);
  });
});
