import React, { useState } from 'react';
import { AccessibilityInfo } from 'react-native';
import { act, fireEvent, screen } from '@testing-library/react-native';

import { contrastRatio, duration } from '@/ui/theme';
import { SCHEMES, flat, renderThemed } from '@/ui/primitives/testing';

import { TextArea, type TextAreaProps } from '../TextArea';

beforeEach(() => {
  jest.useFakeTimers();
  jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
});
afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

const settle = (ms: number) =>
  act(async () => {
    jest.advanceTimersByTime(ms);
  });

function Controlled(props: Partial<TextAreaProps> & { initial?: string }) {
  const { initial = '', ...rest } = props;
  const [value, setValue] = useState(initial);
  return <TextArea label="Why do you need it?" value={value} onChange={setValue} testID="area" {...rest} />;
}

const grow = (to: number) =>
  fireEvent(screen.getByTestId('area'), 'contentSizeChange', { nativeEvent: { contentSize: { width: 300, height: to } } });

describe.each(SCHEMES)('TextArea in %s', (scheme, colors) => {
  it('is a multi-line controlled input with the label as its accessibility label', async () => {
    const onChange = jest.fn();
    await renderThemed(<TextArea label="Note" value="" onChange={onChange} testID="area" />, { scheme });
    const input = screen.getByLabelText('Note');
    expect(input.props.multiline).toBe(true);
    await fireEvent.changeText(input, 'hello');
    expect(onChange).toHaveBeenCalledWith('hello');
  });

  it('has the mockup look: 15 pt text, 14 and 12 pt padding, a card fill, a 16 radius', async () => {
    await renderThemed(<Controlled />, { scheme });
    const input = screen.getByTestId('area');
    expect(flat(input.props.style)).toMatchObject({
      fontSize: 15,
      paddingHorizontal: 14,
      paddingVertical: 12,
      color: colors.text,
    });
    expect(flat(input.parent!.props.style)).toMatchObject({ borderRadius: 16, backgroundColor: colors.card });
    expect(flat(screen.getByTestId('field-ring').props.style)).toMatchObject({ borderWidth: 1.5, borderColor: colors.lineStrong });
  });

  it('starts at 64 pt and grows with its content, up to a maximum, then scrolls', async () => {
    await renderThemed(<Controlled maxHeight={120} />, { scheme });
    const input = () => screen.getByTestId('area');
    expect(flat(input().props.style).height).toBe(64);
    expect(input().props.scrollEnabled).toBe(false);

    await grow(40);
    expect(flat(input().props.style).height).toBe(64);

    await grow(80);
    expect(flat(input().props.style).height).toBe(104);
    expect(input().props.scrollEnabled).toBe(false);

    await grow(300);
    expect(flat(input().props.style).height).toBe(120);
    expect(input().props.scrollEnabled).toBe(true);

    await grow(30);
    expect(flat(input().props.style).height).toBe(64);
  });

  it('shows a 2 pt sky outline while focused', async () => {
    await renderThemed(<Controlled />, { scheme });
    const strong = screen.getByTestId('field-ring-strong');
    expect(flat(strong.props.style)).toMatchObject({ borderWidth: 2, borderColor: colors.skyInk });
    await fireEvent(screen.getByTestId('area'), 'focus');
    await settle(duration.fade + 20);
    expect(strong).toHaveAnimatedStyle({ opacity: 1 });
  });

  it('shows an error with an alert icon, a red outline and wires it to accessibilityHint, and announces it', async () => {
    const announce = AccessibilityInfo.announceForAccessibility as jest.Mock;
    await renderThemed(<Controlled hint="Optional." error="Tell us why." />, { scheme });
    expect(flat(screen.getByText('Tell us why.').props.style).color).toBe(colors.danger);
    expect(screen.getByTestId('icon-alert', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getByTestId('area').props.accessibilityHint).toBe('Tell us why.');
    expect(flat(screen.getByTestId('field-ring-strong').props.style)).toMatchObject({ borderColor: colors.danger });
    expect(announce).toHaveBeenCalledWith('Tell us why.');
  });

  it('shows a hint, and no line at all when there is nothing to say', async () => {
    await renderThemed(<Controlled hint="Optional." />, { scheme });
    expect(screen.getByText('Optional.')).toBeTruthy();
    await screen.unmount();
    await renderThemed(<Controlled />, { scheme });
    expect(screen.queryByTestId('field-message')).toBeNull();
  });

  it('disabled: not editable, greyed, muted text that holds 4.5:1 on its fill', async () => {
    await renderThemed(<Controlled initial="Locked" disabled />, { scheme });
    const input = screen.getByTestId('area');
    expect(input.props.editable).toBe(false);
    expect(input.props.accessibilityState).toMatchObject({ disabled: true });
    expect(flat(input.props.style).color).toBe(colors.muted);
    expect(flat(input.parent!.props.style).backgroundColor).toBe(colors.fill);
    expect(contrastRatio(colors.muted, colors.fill)).toBeGreaterThanOrEqual(4.5);
  });

  it('scales its text with the user setting, capped at 1.6', async () => {
    await renderThemed(<Controlled />, { scheme });
    expect(screen.getByTestId('area').props).toMatchObject({ allowFontScaling: true, maxFontSizeMultiplier: 1.6 });
  });
});
