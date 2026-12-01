import React from 'react';
import { View } from 'react-native';
import { fireEvent, screen } from '@testing-library/react-native';

import { SCHEMES, flat, renderThemed, themed } from '@/ui/primitives/testing';

import { PickerField, PickerFooter, focusView } from '../PickerField';

describe.each(SCHEMES)('PickerField in %s', (scheme, colors) => {
  it('lays out like Field: a caps label, a 54 pt box on the card colour, the value and an icon', async () => {
    await renderThemed(<PickerField label="Start date" valueText="Sun 22 Nov 2026" icon="cal" onPress={() => {}} />, { scheme });
    const box = screen.getByTestId('picker-field-box');
    expect(flat(box.props.style)).toMatchObject({ minHeight: 54, borderRadius: 16, backgroundColor: colors.card });
    expect(flat(screen.getByText('Start date', { includeHiddenElements: true }).props.style)).toMatchObject({ textTransform: 'uppercase', color: colors.muted });
    expect(flat(screen.getByTestId('picker-field-value').props.style)).toMatchObject({ fontSize: 19, color: colors.lagoon });
    expect(flat(screen.getByTestId('picker-field-ring').props.style)).toMatchObject({ borderWidth: 1.5, borderColor: colors.lineStrong });
  });

  it('shows the placeholder in muted ink', async () => {
    await renderThemed(<PickerField label="Start date" placeholder="Select date" icon="cal" onPress={() => {}} />, { scheme });
    expect(screen.getByTestId('picker-field-value').props.children).toBe('Select date');
    expect(flat(screen.getByTestId('picker-field-value').props.style)).toMatchObject({ color: colors.muted });
  });

  it('rings sky while open and red with an error, and greys out when disabled', async () => {
    const first = await renderThemed(<PickerField valueText="x" icon="cal" open onPress={() => {}} />, { scheme });
    expect(flat(screen.getByTestId('picker-field-ring-strong').props.style)).toMatchObject({ borderColor: colors.skyInk, borderWidth: 2 });
    await first.rerender(themed(<PickerField valueText="x" icon="cal" open error="Nope" onPress={() => {}} />, { scheme }));
    expect(flat(screen.getByTestId('picker-field-ring-strong').props.style)).toMatchObject({ borderColor: colors.danger });
    await first.rerender(themed(<PickerField valueText="x" icon="cal" disabled onPress={() => {}} />, { scheme }));
    expect(flat(screen.getByTestId('picker-field-box').props.style)).toMatchObject({ backgroundColor: colors.fill });
    expect(flat(screen.getByTestId('picker-field-value').props.style)).toMatchObject({ color: colors.muted });
    expect(screen.queryByTestId('picker-field-ring-strong')).toBeNull();
  });
});

describe('PickerField', () => {
  it('scales its text with the phone setting up to the theme limit and has no fixed height', async () => {
    await renderThemed(<PickerField label="Start date" valueText="Sun 22 Nov 2026" hint="From today" icon="cal" onPress={() => {}} />);
    const value = screen.getByTestId('picker-field-value');
    expect(value.props.allowFontScaling).toBe(true);
    expect(value.props.maxFontSizeMultiplier).toBe(1.6);
    expect(flat(screen.getByTestId('picker-field-box').props.style)).not.toHaveProperty('height');
    expect(screen.getByText('From today').props.allowFontScaling).toBe(true);
  });

  it('is one button that says its label, its value and its state', async () => {
    const onPress = jest.fn();
    const view = await renderThemed(<PickerField label="Start date" valueText="Sun 22 Nov 2026" icon="cal" onPress={onPress} />);
    const box = screen.getByRole('button', { name: 'Start date, Sun 22 Nov 2026' });
    expect(box.props.accessibilityState).toEqual({ disabled: false, expanded: false });
    await fireEvent.press(box);
    expect(onPress).toHaveBeenCalledTimes(1);
    await view.rerender(themed(<PickerField label="Start date" icon="cal" open onPress={onPress} />));
    const open = screen.getByRole('button', { name: 'Start date, not set' });
    expect(open.props.accessibilityState).toEqual({ disabled: false, expanded: true });
  });

  it('takes a name from react-hook-form without passing it on, and a label of its own for a screen reader', async () => {
    await renderThemed(<PickerField name="startDate" accessibilityLabel="Trip start" valueText="x" icon="cal" onPress={() => {}} />);
    expect(screen.getByRole('button', { name: 'Trip start' })).toBeTruthy();
  });

  it('keeps the line under the box only when asked', async () => {
    const view = await renderThemed(<PickerField valueText="x" icon="cal" onPress={() => {}} />);
    expect(flat(screen.getByTestId('picker-field-message').props.style)).toMatchObject({ minHeight: 18 });
    await view.rerender(themed(<PickerField valueText="x" icon="cal" reserveHint={false} onPress={() => {}} />));
    expect(flat(screen.getByTestId('picker-field-message').props.style)).not.toHaveProperty('minHeight');
  });

  it('moves focus without throwing, even for a view that is not there', () => {
    expect(() => focusView(null)).not.toThrow();
    expect(() => focusView({} as unknown as View)).not.toThrow();
  });
});

describe('PickerFooter', () => {
  it('has the quiet actions on the left and a coral Done on the right', async () => {
    const onDone = jest.fn();
    const onToday = jest.fn();
    await renderThemed(<PickerFooter actions={[{ label: 'Today', onPress: onToday }]} onDone={onDone} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Today' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    expect(onToday).toHaveBeenCalledTimes(1);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('greys out Done and an action that is disabled', async () => {
    const onDone = jest.fn();
    await renderThemed(<PickerFooter actions={[{ label: 'Today', onPress: () => {}, disabled: true }]} onDone={onDone} doneDisabled />);
    expect(screen.getByRole('button', { name: 'Done' }).props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByRole('button', { name: 'Today' }).props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    expect(onDone).not.toHaveBeenCalled();
  });
});
