import React, { createRef, useState } from 'react';
import { TextInput } from 'react-native';
import { act, fireEvent, screen } from '@testing-library/react-native';

import { contrastRatio, duration } from '@/ui/theme';
import { SCHEMES, flat, renderThemed } from '@/ui/primitives/testing';

import { SearchField, type SearchFieldProps } from '../SearchField';

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

const settle = (ms: number) =>
  act(async () => {
    jest.advanceTimersByTime(ms);
  });

function Controlled({ initial = '', inputRef, ...rest }: { initial?: string; inputRef?: React.Ref<TextInput> } & Partial<SearchFieldProps>) {
  const [value, setValue] = useState(initial);
  return <SearchField ref={inputRef} value={value} onChange={setValue} placeholder="Search 29 apps" testID="search" {...rest} />;
}

const input = () => screen.getByTestId('search');
/** Hidden from screen readers while Cancel is out of the way, so the query has to include hidden elements. */
const slot = () => screen.getByTestId('search-cancel-slot', { includeHiddenElements: true });

describe.each(SCHEMES)('SearchField in %s', (scheme, colors) => {
  it('is a search field with the placeholder as its label', async () => {
    await renderThemed(<Controlled />, { scheme });
    expect(screen.getByRole('search', { name: 'Search 29 apps' })).toBeTruthy();
    expect(input().props).toMatchObject({ placeholder: 'Search 29 apps', returnKeyType: 'search', autoCorrect: false });
  });

  it('has the mockup pill: 44 pt high, a 14 radius, the fill2 fill, a 20 pt magnifier, 17 pt text', async () => {
    await renderThemed(<Controlled />, { scheme });
    const pill = input().parent!;
    expect(flat(pill.props.style)).toMatchObject({ minHeight: 44, borderRadius: 14, backgroundColor: colors.fill2, paddingLeft: 12 });
    expect(screen.getByTestId('icon-search', { includeHiddenElements: true }).props).toMatchObject({ width: 20, height: 20 });
    expect(flat(input().props.style)).toMatchObject({ fontSize: 17, color: colors.text });
  });

  it('holds 4.5:1 for the text and the placeholder on the pill, focused (card) or not (fill2)', () => {
    for (const surface of [colors.fill2, colors.card]) {
      expect(contrastRatio(colors.text, surface)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(colors.muted, surface)).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrastRatio(colors.skyInk, colors.bg)).toBeGreaterThanOrEqual(4.5);
  });

  it('is controlled: onChange gets the text', async () => {
    const onChange = jest.fn();
    await renderThemed(<SearchField value="" onChange={onChange} testID="search" />, { scheme });
    await fireEvent.changeText(input(), 'wifi');
    expect(onChange).toHaveBeenCalledWith('wifi');
  });

  it('calls onSubmit with the query on the Search key', async () => {
    const onSubmit = jest.fn();
    await renderThemed(<Controlled initial="wifi" onSubmit={onSubmit} />, { scheme });
    await fireEvent(input(), 'submitEditing', { nativeEvent: { text: 'wifi' } });
    expect(onSubmit).toHaveBeenCalledWith('wifi');
  });

  describe('the clear button', () => {
    it('is hidden while the field is empty and shows once there is text', async () => {
      await renderThemed(<Controlled />, { scheme });
      expect(screen.queryByRole('button', { name: 'Clear search' })).toBeNull();
      await fireEvent.changeText(input(), 'a');
      const clear = screen.getByRole('button', { name: 'Clear search' });
      expect(flat(clear.props.style)).toMatchObject({ width: 44, height: 44 });
    });

    it('empties the field and keeps the keyboard up', async () => {
      const onClear = jest.fn();
      const ref = createRef<TextInput>();
      await renderThemed(<Controlled initial="wifi" onClear={onClear} inputRef={ref} />, { scheme });
      const focus = jest.spyOn(ref.current!, 'focus');
      await fireEvent.press(screen.getByRole('button', { name: 'Clear search' }));
      expect(input().props.value).toBe('');
      expect(onClear).toHaveBeenCalledTimes(1);
      expect(focus).toHaveBeenCalled();
    });
  });

  describe('Cancel', () => {
    it('is out of the way until the field is focused: width 0, clear, hidden from screen readers and touches', async () => {
      await renderThemed(<Controlled />, { scheme });
      expect(slot()).toHaveAnimatedStyle({ width: 0, opacity: 0 });
      expect(slot().props.pointerEvents).toBe('none');
      expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();
    });

    it('slides out to its measured width over 280 ms while the field is focused, and fades in', async () => {
      await renderThemed(<Controlled />, { scheme });
      // "Cancel" with its 12 + 6 pt of padding measured at 62 pt, and the 2 pt gap before it.
      await fireEvent(screen.getByTestId('search-cancel-measure', { includeHiddenElements: true }), 'layout', {
        nativeEvent: { layout: { x: 0, y: 0, width: 62, height: 24 } },
      });
      await fireEvent(input(), 'focus');
      await settle(100);
      expect(slot()).not.toHaveAnimatedStyle({ width: 0 });
      expect(slot()).not.toHaveAnimatedStyle({ width: 64 });
      await settle(duration.standard);
      expect(slot()).toHaveAnimatedStyle({ width: 64, opacity: 1 });
      expect(slot().props.pointerEvents).toBe('auto');
      expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy();
    });

    it('stays out while there is text even without focus, and slides back when the field empties unfocused', async () => {
      await renderThemed(<Controlled initial="wifi" />, { scheme });
      await settle(duration.standard);
      expect(slot()).toHaveAnimatedStyle({ opacity: 1 });
      await fireEvent.changeText(input(), '');
      await settle(duration.standard);
      expect(slot()).toHaveAnimatedStyle({ width: 0, opacity: 0 });
    });

    it('goes in again when the field loses focus with nothing typed', async () => {
      await renderThemed(<Controlled />, { scheme });
      await fireEvent(input(), 'focus');
      await settle(duration.standard);
      await fireEvent(input(), 'blur');
      await settle(duration.standard);
      expect(slot()).toHaveAnimatedStyle({ width: 0, opacity: 0 });
    });

    it('clears the text, drops the keyboard and calls onCancel when pressed', async () => {
      const onCancel = jest.fn();
      const ref = createRef<TextInput>();
      await renderThemed(<Controlled initial="wifi" onCancel={onCancel} inputRef={ref} />, { scheme });
      await fireEvent(input(), 'focus');
      const blur = jest.spyOn(ref.current!, 'blur');
      await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
      expect(input().props.value).toBe('');
      expect(blur).toHaveBeenCalled();
      expect(onCancel).toHaveBeenCalledTimes(1);
      await settle(duration.standard);
      expect(slot()).toHaveAnimatedStyle({ width: 0, opacity: 0 });
    });

    it('under Reduce Motion it does not slide: the width is there at once and only the fade runs', async () => {
      await renderThemed(<Controlled />, { scheme, reduceMotion: true });
      await fireEvent(input(), 'focus');
      await settle(20);
      expect(slot()).toHaveAnimatedStyle({ width: 74 });
      expect(slot()).not.toHaveAnimatedStyle({ opacity: 1 });
      await settle(duration.fade);
      expect(slot()).toHaveAnimatedStyle({ opacity: 1 });
    });
  });

  describe('focus', () => {
    it('turns the pill white (card) with a 2 pt sky outline', async () => {
      await renderThemed(<Controlled />, { scheme });
      const ring = screen.getByTestId('search-ring');
      expect(flat(ring.props.style)).toMatchObject({ borderWidth: 2, borderColor: colors.skyInk, borderRadius: 14 });
      expect(ring).toHaveAnimatedStyle({ opacity: 0 });
      await fireEvent(input(), 'focus');
      await settle(duration.fade + 20);
      expect(ring).toHaveAnimatedStyle({ opacity: 1 });
      expect(flat(input().parent!.props.style).backgroundColor).toBe(colors.card);
    });

    it('calls the onFocus and onBlur it is given', async () => {
      const onFocus = jest.fn();
      const onBlur = jest.fn();
      await renderThemed(<Controlled onFocus={onFocus} onBlur={onBlur} />, { scheme });
      await fireEvent(input(), 'focus');
      await fireEvent(input(), 'blur');
      expect(onFocus).toHaveBeenCalledTimes(1);
      expect(onBlur).toHaveBeenCalledTimes(1);
    });
  });
});
