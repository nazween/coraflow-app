import React, { createRef, useState } from 'react';
import { AccessibilityInfo, TextInput } from 'react-native';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { Controller, useForm } from 'react-hook-form';

import { contrastRatio, duration } from '@/ui/theme';
import { SCHEMES, flat, renderThemed } from '@/ui/primitives/testing';

import { Field, type FieldProps } from '../Field';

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

/** A controlled field, as a screen would hold it. */
function Controlled(props: Partial<FieldProps> & { initial?: string }) {
  const { initial = '', ...rest } = props;
  const [value, setValue] = useState(initial);
  return <Field label="Employee ID" value={value} onChange={setValue} {...rest} />;
}

describe.each(SCHEMES)('Field in %s', (scheme, colors) => {
  it('shows a caps label and uses it as the input label', async () => {
    await renderThemed(<Controlled />, { scheme });
    expect(screen.getByLabelText('Employee ID')).toBeTruthy();
    const label = flat(screen.getByText('Employee ID', { includeHiddenElements: true }).props.style);
    expect(label).toMatchObject({ textTransform: 'uppercase', fontSize: 13, color: colors.muted });
  });

  it('is a controlled input: onChange gets the text, not an event', async () => {
    const onChange = jest.fn();
    await renderThemed(<Field label="Name" value="" onChange={onChange} />, { scheme });
    await fireEvent.changeText(screen.getByLabelText('Name'), 'abc');
    expect(onChange).toHaveBeenCalledWith('abc');
  });

  it('shows the value it is given', async () => {
    await renderThemed(<Controlled initial="0001" />, { scheme });
    expect(screen.getByLabelText('Employee ID').props.value).toBe('0001');
  });

  it('has the mockup box: 54 pt, radius 16, a white or card fill, 19 pt text', async () => {
    await renderThemed(<Controlled initial="1" testID="input" />, { scheme });
    const input = screen.getByTestId('input');
    expect(flat(input.props.style)).toMatchObject({ fontSize: 19, color: colors.text });
    const box = input.parent!;
    expect(flat(box.props.style)).toMatchObject({ minHeight: 54, borderRadius: 16, backgroundColor: colors.card });
  });

  it('draws the 1.5 pt outline in lineStrong, and a 2 pt sky outline while focused', async () => {
    await renderThemed(<Controlled testID="input" />, { scheme });
    expect(flat(screen.getByTestId('field-ring').props.style)).toMatchObject({ borderWidth: 1.5, borderColor: colors.lineStrong });
    const strong = screen.getByTestId('field-ring-strong');
    expect(flat(strong.props.style)).toMatchObject({ borderWidth: 2, borderColor: colors.skyInk });
    expect(strong).toHaveAnimatedStyle({ opacity: 0 });

    await fireEvent(screen.getByTestId('input'), 'focus');
    await settle(duration.fade + 20);
    expect(strong).toHaveAnimatedStyle({ opacity: 1 });

    await fireEvent(screen.getByTestId('input'), 'blur');
    await settle(duration.fade + 20);
    expect(strong).toHaveAnimatedStyle({ opacity: 0 });
  });

  it('calls the onFocus and onBlur it is given', async () => {
    const onFocus = jest.fn();
    const onBlur = jest.fn();
    await renderThemed(<Controlled testID="input" onFocus={onFocus} onBlur={onBlur} />, { scheme });
    await fireEvent(screen.getByTestId('input'), 'focus');
    await fireEvent(screen.getByTestId('input'), 'blur');
    expect(onFocus).toHaveBeenCalledTimes(1);
    expect(onBlur).toHaveBeenCalledTimes(1);
  });

  describe('the prefix', () => {
    it('is shown before the input in lagoon, with a separator', async () => {
      await renderThemed(<Controlled prefix="TEST" />, { scheme });
      const prefix = screen.getByText('TEST');
      expect(flat(prefix.props.style)).toMatchObject({
        color: colors.lagoon,
        fontSize: 19,
        borderRightWidth: 1,
        borderRightColor: colors.sep,
      });
    });
  });

  describe('a secure field', () => {
    it('hides the text, has no auto-capitalisation, and reveals it with a button', async () => {
      await renderThemed(<Controlled label="Password" secure />, { scheme });
      const input = screen.getByLabelText('Password');
      expect(input.props.secureTextEntry).toBe(true);
      expect(input.props).toMatchObject({ autoCapitalize: 'none', autoCorrect: false, textContentType: 'password' });

      await fireEvent.press(screen.getByRole('button', { name: 'Show password' }));
      expect(screen.getByLabelText('Password').props.secureTextEntry).toBe(false);
      expect(screen.getByRole('button', { name: 'Hide password' })).toBeTruthy();
      expect(screen.getByTestId('icon-eye-off', { includeHiddenElements: true })).toBeTruthy();

      await fireEvent.press(screen.getByRole('button', { name: 'Hide password' }));
      expect(screen.getByLabelText('Password').props.secureTextEntry).toBe(true);
      expect(screen.getByTestId('icon-eye', { includeHiddenElements: true })).toBeTruthy();
    });

    it('has a plain field without a reveal button', async () => {
      await renderThemed(<Controlled />, { scheme });
      expect(screen.queryByRole('button', { name: 'Show password' })).toBeNull();
      expect(screen.getByLabelText('Employee ID').props.secureTextEntry).toBe(false);
    });
  });

  describe('hint and error', () => {
    it('shows a hint in muted ink and gives it to the input as its accessibility hint', async () => {
      await renderThemed(<Controlled hint="Digits only." />, { scheme });
      const hint = screen.getByText('Digits only.');
      expect(flat(hint.props.style).color).toBe(colors.muted);
      expect(screen.getByLabelText('Employee ID').props.accessibilityHint).toBe('Digits only.');
    });

    it('shows an error in danger ink with an alert icon, red outline, and wires it to accessibilityHint', async () => {
      await renderThemed(<Controlled hint="Digits only." error="Enter the 4 digits after TEST." />, { scheme });
      const error = screen.getByText('Enter the 4 digits after TEST.');
      expect(flat(error.props.style).color).toBe(colors.danger);
      expect(screen.queryByText('Digits only.')).toBeNull();
      expect(screen.getByTestId('icon-alert', { includeHiddenElements: true })).toBeTruthy();
      expect(screen.getByLabelText('Employee ID').props.accessibilityHint).toBe('Enter the 4 digits after TEST.');
      const strong = screen.getByTestId('field-ring-strong');
      expect(flat(strong.props.style)).toMatchObject({ borderWidth: 2, borderColor: colors.danger });
      expect(strong).toHaveAnimatedStyle({ opacity: 1 });
    });

    it('announces a new error, and again when it changes, but not while it stays the same', async () => {
      const announce = AccessibilityInfo.announceForAccessibility as jest.Mock;
      function Host({ error }: { error?: string }) {
        return <Field label="Employee ID" value="" onChange={() => {}} error={error} />;
      }
      await renderThemed(<Host />, { scheme });
      expect(announce).not.toHaveBeenCalled();
      await screen.rerender(<Host error="Enter your ID." />);
      expect(announce).toHaveBeenCalledWith('Enter your ID.');
      await screen.rerender(<Host error="Enter your ID." />);
      expect(announce).toHaveBeenCalledTimes(1);
      await screen.rerender(<Host error="Only digits go after TEST." />);
      expect(announce).toHaveBeenLastCalledWith('Only digits go after TEST.');
    });

    it('error text holds 4.5:1 on card and bg, where a field sits', () => {
      for (const surface of [colors.card, colors.bg]) {
        expect(contrastRatio(colors.danger, surface)).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(colors.muted, surface)).toBeGreaterThanOrEqual(4.5);
      }
    });

    it('keeps the line under the field (18 pt) when it is empty, unless asked not to', async () => {
      await renderThemed(<Controlled />, { scheme });
      expect(flat(screen.getByTestId('field-message').props.style).minHeight).toBe(18);
      await screen.unmount();
      await renderThemed(<Controlled reserveHint={false} />, { scheme });
      expect(screen.queryByTestId('field-message')).toBeNull();
    });
  });

  describe('disabled', () => {
    it('is not editable, greyed, and keeps muted text at 4.5:1 on its fill', async () => {
      await renderThemed(<Controlled initial="0001" disabled testID="input" prefix="TEST" />, { scheme });
      const input = screen.getByTestId('input');
      expect(input.props.editable).toBe(false);
      expect(input.props.accessibilityState).toMatchObject({ disabled: true });
      expect(flat(input.props.style).color).toBe(colors.muted);
      expect(flat(input.parent!.props.style).backgroundColor).toBe(colors.fill);
      expect(flat(screen.getByText('TEST').props.style).color).toBe(colors.muted);
      expect(contrastRatio(colors.muted, colors.fill)).toBeGreaterThanOrEqual(4.5);
    });

    it('does not take a focus ring', async () => {
      await renderThemed(<Controlled disabled testID="input" />, { scheme });
      await fireEvent(screen.getByTestId('input'), 'focus');
      await settle(duration.fade + 20);
      expect(screen.getByTestId('field-ring-strong')).toHaveAnimatedStyle({ opacity: 0 });
    });
  });

  it('keeps the keyboard options and the ref of a TextInput', async () => {
    const ref = createRef<TextInput>();
    const onSubmit = jest.fn();
    await renderThemed(
      <Field ref={ref} label="Code" value="" onChange={() => {}} returnKeyType="done" onSubmitEditing={onSubmit} inputMode="numeric" />,
      { scheme },
    );
    expect(ref.current).toBeTruthy();
    expect(typeof ref.current?.focus).toBe('function');
    const input = screen.getByLabelText('Code');
    expect(input.props).toMatchObject({ returnKeyType: 'done', inputMode: 'numeric' });
    await fireEvent(input, 'submitEditing');
    expect(onSubmit).toHaveBeenCalled();
  });

  it('is a stretchy block: text scales with a cap and grows rather than clips', async () => {
    await renderThemed(<Controlled testID="input" />, { scheme });
    const input = screen.getByTestId('input');
    expect(input.props.allowFontScaling).toBe(true);
    expect(input.props.maxFontSizeMultiplier).toBe(1.6);
  });
});

describe('Field with react-hook-form', () => {
  function Form({ onValid }: { onValid: (values: { staffId: string }) => void }) {
    const { control, handleSubmit } = useForm<{ staffId: string }>({ defaultValues: { staffId: '' } });
    return (
      <>
        <Controller
          control={control}
          name="staffId"
          rules={{ required: 'Enter your ID.' }}
          render={({ field, fieldState }) => <Field label="Employee ID" error={fieldState.error?.message} {...field} />}
        />
        <Field label="Submit" value="" onChange={() => {}} testID="submit" onSubmitEditing={handleSubmit(onValid)} />
      </>
    );
  }

  it('works with Controller by spreading `field`, without an adapter', async () => {
    const onValid = jest.fn();
    await renderThemed(<Form onValid={onValid} />);
    await fireEvent.changeText(screen.getByLabelText('Employee ID'), '0001');
    expect(screen.getByLabelText('Employee ID').props.value).toBe('0001');
    await fireEvent(screen.getByTestId('submit'), 'submitEditing');
    expect(onValid).toHaveBeenCalledWith({ staffId: '0001' }, undefined);
  });

  it('shows the error the form reports', async () => {
    await renderThemed(<Form onValid={() => {}} />);
    await fireEvent(screen.getByTestId('submit'), 'submitEditing');
    expect(await screen.findByText('Enter your ID.')).toBeTruthy();
  });
});
