import React, { useState } from 'react';
import { fireEvent, screen } from '@testing-library/react-native';
import * as Haptics from 'expo-haptics';

import { contrastRatio, setHapticsEnabled } from '@/ui/theme';
import { SCHEMES, flat, renderThemed, themed } from '@/ui/primitives/testing';

import { Chip } from '../Chip';
import { ChipGroup, type ChipOption } from '../ChipGroup';

beforeEach(() => setHapticsEnabled(true));

const OPTIONS: ChipOption[] = [
  { value: 'staff', label: 'Short-staffed' },
  { value: 'roster', label: 'Clashes with roster' },
  { value: 'detail', label: 'Need more detail' },
  { value: 'other', label: 'Other' },
];

describe.each(SCHEMES)('Chip in %s', (scheme, colors) => {
  const solidInk = scheme === 'light' ? '#FFFFFF' : colors.bg;

  it('is an unpicked pill: card fill, lagoon words, a faint ring, 44 pt high, radius 22', async () => {
    await renderThemed(<Chip label="WhatsApp" selected={false} testID="chip" />, { scheme });
    const chip = screen.getByRole('checkbox', { name: 'WhatsApp', checked: false });
    expect(flat(chip.props.style)).toMatchObject({
      minHeight: 44,
      borderRadius: 22,
      paddingHorizontal: 15,
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.sep,
    });
    expect(flat(screen.getByText('WhatsApp').props.style)).toMatchObject({ color: colors.lagoon, fontSize: 15 });
    expect(screen.queryByTestId('icon-check', { includeHiddenElements: true })).toBeNull();
  });

  it('is a picked pill: solid lagoon fill, solid ink words, a check mark; the size does not change', async () => {
    await renderThemed(<Chip label="WhatsApp" selected />, { scheme });
    const chip = screen.getByRole('checkbox', { name: 'WhatsApp', checked: true });
    expect(flat(chip.props.style)).toMatchObject({ backgroundColor: colors.lagoon, borderWidth: 1, borderColor: 'transparent' });
    expect(flat(screen.getByText('WhatsApp').props.style).color).toBe(solidInk);
    expect(screen.getByTestId('icon-check', { includeHiddenElements: true })).toBeTruthy();
  });

  it('holds 4.5:1 picked and unpicked', () => {
    expect(contrastRatio(colors.lagoon, colors.card)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(solidInk, colors.lagoon)).toBeGreaterThanOrEqual(4.5);
  });

  it('shows its icon while not picked, and the check instead while picked', async () => {
    await renderThemed(<Chip label="Email" selected={false} icon="mail" />, { scheme });
    expect(screen.getByTestId('icon-mail', { includeHiddenElements: true })).toBeTruthy();
    await screen.rerender(<Chip label="Email" selected icon="mail" />);
    expect(screen.queryByTestId('icon-mail', { includeHiddenElements: true })).toBeNull();
    expect(screen.getByTestId('icon-check', { includeHiddenElements: true })).toBeTruthy();
  });

  it('shows a count after the words in tabular digits, and says it to a screen reader', async () => {
    await renderThemed(<Chip label="Drinks" count={12} selected={false} />, { scheme });
    expect(screen.getByRole('checkbox', { name: 'Drinks, 12' })).toBeTruthy();
    expect(flat(screen.getByText('12').props.style)).toMatchObject({ fontVariant: ['tabular-nums'], color: colors.lagoon });
    await screen.rerender(themed(<Chip label="Drinks" count={0} selected />, { scheme }));
    expect(flat(screen.getByText('0').props.style).color).toBe(solidInk);
  });

  it('calls onPress and plays a selection haptic', async () => {
    const onPress = jest.fn();
    await renderThemed(<Chip label="Email" selected={false} onPress={onPress} />, { scheme });
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Email' }));
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(Haptics.selectionAsync).toHaveBeenCalledTimes(1);
  });

  it('can be a radio button for a screen reader', async () => {
    await renderThemed(<Chip label="Other" selected selectionRole="radio" />, { scheme });
    expect(screen.getByRole('radio', { name: 'Other', checked: true })).toBeTruthy();
  });

  it('disabled: grey with muted words that hold 4.5:1, announced as disabled, ignores taps', async () => {
    const onPress = jest.fn();
    await renderThemed(<Chip label="Email" selected={false} disabled onPress={onPress} />, { scheme });
    const chip = screen.getByRole('checkbox', { name: 'Email' });
    expect(chip.props.accessibilityState).toMatchObject({ disabled: true });
    expect(flat(chip.props.style).backgroundColor).toBe(colors.fill);
    expect(flat(screen.getByText('Email').props.style).color).toBe(colors.muted);
    expect(contrastRatio(colors.muted, colors.fill)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(colors.muted, colors.fill2)).toBeGreaterThanOrEqual(4.5);
    await fireEvent.press(chip);
    expect(onPress).not.toHaveBeenCalled();
  });

  it('disabled and picked keeps its check mark and a readable grey', async () => {
    await renderThemed(<Chip label="Email" selected disabled />, { scheme });
    expect(flat(screen.getByRole('checkbox', { name: 'Email' }).props.style).backgroundColor).toBe(colors.fill2);
    expect(screen.getByTestId('icon-check', { includeHiddenElements: true })).toBeTruthy();
  });
});

describe.each(SCHEMES)('ChipGroup in %s', (scheme) => {
  it('picks one: a radio group of radio buttons with one checked', async () => {
    await renderThemed(<ChipGroup accessibilityLabel="Reason" options={OPTIONS} value="roster" onChange={() => {}} testID="group" />, { scheme });
    expect(screen.getByTestId('group').props).toMatchObject({ accessibilityRole: 'radiogroup', accessibilityLabel: 'Reason' });
    expect(screen.getAllByRole('radio')).toHaveLength(4);
    expect(screen.getByRole('radio', { name: 'Clashes with roster', checked: true })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Other', checked: false })).toBeTruthy();
  });

  it('picks one: tapping another calls onChange with its value, tapping the picked one does nothing', async () => {
    const onChange = jest.fn();
    function Host() {
      const [value, setValue] = useState<string | null>(null);
      return (
        <ChipGroup
          accessibilityLabel="Reason"
          options={OPTIONS}
          value={value}
          onChange={(next) => {
            onChange(next);
            setValue(next);
          }}
        />
      );
    }
    await renderThemed(<Host />, { scheme });
    await fireEvent.press(screen.getByRole('radio', { name: 'Other' }));
    expect(onChange).toHaveBeenLastCalledWith('other');
    expect(screen.getByRole('radio', { name: 'Other', checked: true })).toBeTruthy();
    await fireEvent.press(screen.getByRole('radio', { name: 'Other' }));
    expect(onChange).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByRole('radio', { name: 'Short-staffed' }));
    expect(screen.getByRole('radio', { name: 'Other', checked: false })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Short-staffed', checked: true })).toBeTruthy();
  });

  it('picks several: checkboxes, and onChange gets the new list in option order', async () => {
    const onChange = jest.fn();
    function Host() {
      const [value, setValue] = useState<string[]>(['detail']);
      return (
        <ChipGroup
          multiple
          accessibilityLabel="Notify me by"
          options={OPTIONS}
          value={value}
          onChange={(next) => {
            onChange(next);
            setValue(next);
          }}
        />
      );
    }
    await renderThemed(<Host />, { scheme });
    expect(screen.getAllByRole('checkbox')).toHaveLength(4);
    expect(screen.getByRole('checkbox', { name: 'Need more detail', checked: true })).toBeTruthy();

    await fireEvent.press(screen.getByRole('checkbox', { name: 'Short-staffed' }));
    expect(onChange).toHaveBeenLastCalledWith(['staff', 'detail']);
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Need more detail' }));
    expect(onChange).toHaveBeenLastCalledWith(['staff']);
    expect(screen.getByRole('checkbox', { name: 'Need more detail', checked: false })).toBeTruthy();
  });

  it('passes the count of an option on to its chip', async () => {
    await renderThemed(
      <ChipGroup accessibilityLabel="Category" options={[{ value: 'all', label: 'All', count: 24 }, { value: 'food', label: 'Food', count: 7 }]} value="all" onChange={() => {}} />,
      { scheme },
    );
    expect(screen.getByRole('radio', { name: 'All, 24', checked: true })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Food, 7', checked: false })).toBeTruthy();
  });

  it('wraps its chips onto more lines, with 8 pt between them', async () => {
    await renderThemed(<ChipGroup accessibilityLabel="Reason" options={OPTIONS} value={null} onChange={() => {}} testID="group" />, { scheme });
    expect(flat(screen.getByTestId('group').props.style)).toMatchObject({ flexDirection: 'row', flexWrap: 'wrap', gap: 8 });
  });

  it('can disable the whole group or one option', async () => {
    const onChange = jest.fn();
    await renderThemed(
      <ChipGroup
        accessibilityLabel="Reason"
        options={[...OPTIONS.slice(0, 3), { value: 'other', label: 'Other', disabled: true }]}
        value={null}
        onChange={onChange}
      />,
      { scheme },
    );
    expect(screen.getByRole('radio', { name: 'Other' }).props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(screen.getByRole('radio', { name: 'Other' }));
    expect(onChange).not.toHaveBeenCalled();
    await screen.rerender(<ChipGroup accessibilityLabel="Reason" options={OPTIONS} value={null} onChange={onChange} disabled />);
    for (const radio of screen.getAllByRole('radio')) expect(radio.props.accessibilityState).toMatchObject({ disabled: true });
  });
});
