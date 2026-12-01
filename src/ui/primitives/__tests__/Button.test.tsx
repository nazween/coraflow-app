import React, { createRef } from 'react';
import { Text, View } from 'react-native';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { getAnimatedStyle } from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';

import { contrastRatio, duration, setHapticsEnabled, type Colors } from '@/ui/theme';

import { Button, type ButtonSize, type ButtonVariant } from '../Button';
import { SCHEMES, flat, renderThemed, setSystemReduceMotion } from '../testing';

const VARIANTS: ButtonVariant[] = ['primary', 'secondary', 'tinted', 'danger', 'passkey'];
const SIZES: ButtonSize[] = ['md', 'sm'];

/** The fill, ink and ring each variant must have, from the mockup (".btn-primary" and the rest). */
function expected(variant: ButtonVariant, size: ButtonSize, colors: Colors, solidInk: string) {
  switch (variant) {
    case 'primary':
      return { fill: colors.coral, ink: '#000000' };
    case 'secondary':
      return { fill: colors.card, ink: size === 'sm' ? colors.skyInk : colors.lagoon, ring: { width: 1, color: colors.sep } };
    case 'tinted':
      return { fill: colors.skyTint, ink: colors.skyInk };
    case 'danger':
      return { fill: colors.danger, ink: solidInk };
    case 'passkey':
      return { fill: colors.card, ink: colors.lagoon, ring: { width: 1.5, color: colors.lagoon } };
  }
}

const SOLID_INK = { light: '#FFFFFF', dark: '#0B1418' } as const;

/** The ratio of an ink on a fill, worst case over the two surfaces the fill can sit on. */
const ratio = (ink: string, fill: string, colors: Colors) =>
  Math.min(contrastRatio(ink, fill, colors.card), contrastRatio(ink, fill, colors.bg));

beforeEach(() => setHapticsEnabled(true));

describe.each(SCHEMES)('Button in %s', (scheme, colors) => {
  it('renders its label as a button', async () => {
    await renderThemed(<Button label="Save" />, { scheme });
    expect(screen.getByRole('button', { name: 'Save' })).toBeTruthy();
    expect(screen.getByText('Save')).toBeTruthy();
  });

  describe.each(SIZES)('size %s', (size) => {
    it.each(VARIANTS)('variant %s has the mockup fill, ink and ring, and holds 4.5:1', async (variant) => {
      await renderThemed(<Button label="Go" variant={variant} size={size} testID="btn" />, { scheme });
      const want = expected(variant, size, colors, SOLID_INK[scheme]);
      const container = flat(screen.getByTestId('btn').props.style);
      expect(container.backgroundColor).toBe(want.fill);
      if (want.ring) expect(container).toMatchObject({ borderWidth: want.ring.width, borderColor: want.ring.color });
      else expect(container.borderWidth).toBeUndefined();
      const label = flat(screen.getByText('Go').props.style);
      expect(label.color).toBe(want.ink);
      expect(ratio(want.ink, want.fill, colors)).toBeGreaterThanOrEqual(4.5);
    });

    it('has the mockup\'s height, radius, padding and type size', async () => {
      await renderThemed(<Button label="Size" size={size} testID="btn" />, { scheme });
      const container = flat(screen.getByTestId('btn').props.style);
      if (size === 'md') {
        expect(container).toMatchObject({ minHeight: 54, borderRadius: 27, paddingHorizontal: 22, gap: 8 });
        expect(flat(screen.getByText('Size').props.style)).toMatchObject({ fontSize: 17 });
      } else {
        expect(container).toMatchObject({ minHeight: 44, borderRadius: 22, paddingHorizontal: 14, gap: 6 });
        expect(flat(screen.getByText('Size').props.style)).toMatchObject({ fontSize: 15 });
      }
    });

    it.each(VARIANTS)('disabled %s is grey with muted ink that still holds 4.5:1, and ignores presses', async (variant) => {
      const onPress = jest.fn();
      await renderThemed(<Button label="Off" variant={variant} size={size} disabled onPress={onPress} testID="btn" />, { scheme });
      const fill = size === 'sm' ? colors.fill : colors.fill2;
      const container = flat(screen.getByTestId('btn').props.style);
      expect(container.backgroundColor).toBe(fill);
      expect(container.borderWidth).toBeUndefined();
      expect(flat(screen.getByText('Off').props.style).color).toBe(colors.muted);
      expect(contrastRatio(colors.muted, fill)).toBeGreaterThanOrEqual(4.5);
      const button = screen.getByRole('button', { name: 'Off' });
      expect(button.props.accessibilityState).toMatchObject({ disabled: true });
      await fireEvent.press(button);
      expect(onPress).not.toHaveBeenCalled();
    });
  });

  it('primary has black text on coral in both schemes', async () => {
    await renderThemed(<Button label="Approve" />, { scheme });
    expect(flat(screen.getByText('Approve').props.style).color).toBe('#000000');
    expect(flat(screen.getByRole('button').props.style).backgroundColor).toBe('#F3955F');
  });

  it('calls onPress once per press', async () => {
    const onPress = jest.fn();
    await renderThemed(<Button label="Tap" onPress={onPress} />, { scheme });
    await fireEvent.press(screen.getByRole('button'));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('plays a haptic when asked to, on press', async () => {
    await renderThemed(<Button label="Tap" haptic="medium" onPress={() => {}} />, { scheme });
    await fireEvent.press(screen.getByRole('button'));
    expect(Haptics.impactAsync).toHaveBeenCalledWith('medium');
  });

  describe('loading', () => {
    it('shows a spinner, keeps its look and width, and ignores presses', async () => {
      const onPress = jest.fn();
      await renderThemed(<Button label="Continue" loading onPress={onPress} testID="btn" />, { scheme });
      expect(screen.getByTestId('spinner', { includeHiddenElements: true })).toBeTruthy();
      expect(flat(screen.getByTestId('btn').props.style).backgroundColor).toBe(colors.coral);
      // The label is still laid out, unseen, so the button does not shrink while it works.
      const hidden = screen.getByText('Continue', { includeHiddenElements: true }).parent!;
      expect(flat(hidden.props.style).opacity).toBe(0);
      const button = screen.getByRole('button', { name: 'Continue' });
      await fireEvent.press(button);
      expect(onPress).not.toHaveBeenCalled();
      expect(button.props.accessibilityState).toMatchObject({ busy: true });
      expect(button.props.accessibilityState.disabled).not.toBe(true);
    });

    it('shows a loading label next to the spinner instead of the label, and says it to screen readers', async () => {
      await renderThemed(<Button label="Sign in" loading loadingLabel="Signing in" />, { scheme });
      expect(screen.getByText('Signing in')).toBeTruthy();
      expect(screen.queryByText('Sign in')).toBeNull();
      expect(screen.getByTestId('spinner', { includeHiddenElements: true })).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Signing in' })).toBeTruthy();
    });

    it('draws the spinner in the ink of the variant, at the size of the button', async () => {
      await renderThemed(<Button label="Wait" loading variant="danger" size="sm" />, { scheme });
      const spinner = screen.getByTestId('spinner', { includeHiddenElements: true });
      expect(flat(spinner.props.style)).toMatchObject({ width: 16, height: 16 });
    });

    it('is not busy when it is not loading, and shows no spinner', async () => {
      await renderThemed(<Button label="Idle" />, { scheme });
      expect(screen.queryByTestId('spinner', { includeHiddenElements: true })).toBeNull();
      expect(screen.getByRole('button').props.accessibilityState).toMatchObject({ busy: false });
    });

    it('keeps turning under Reduce Motion', async () => {
      jest.useFakeTimers();
      // The phone's Reduce Motion: the theme flag and Reanimated's own system flag.
      setSystemReduceMotion(true);
      try {
        await renderThemed(<Button label="Wait" loading />, { scheme, reduceMotion: true });
        const angle = () => {
          const spinner = screen.getByTestId('spinner', { includeHiddenElements: true });
          const transform = getAnimatedStyle(spinner).transform as { rotate: string }[];
          return parseFloat(transform[0].rotate);
        };
        await act(async () => {
          jest.advanceTimersByTime(200);
        });
        const first = angle();
        await act(async () => {
          jest.advanceTimersByTime(200);
        });
        const second = angle();
        expect(first).toBeGreaterThan(0);
        expect(second).toBeGreaterThan(first);
      } finally {
        setSystemReduceMotion(false);
        jest.useRealTimers();
      }
    });
  });

  it('shows an icon before the label, in the label ink', async () => {
    await renderThemed(<Button label="Copy" icon="copy" variant="secondary" />, { scheme });
    const icon = screen.getByTestId('icon-copy', { includeHiddenElements: true });
    expect(icon.props).toMatchObject({ width: 20, height: 20, accessible: false });
    await screen.unmount();
    await renderThemed(<Button label="Undo" icon="undo" size="sm" />, { scheme });
    expect(screen.getByTestId('icon-undo', { includeHiddenElements: true }).props).toMatchObject({ width: 18, height: 18 });
  });

  it('can fill the width of its parent', async () => {
    await renderThemed(<Button label="Wide" block testID="btn" />, { scheme });
    expect(flat(screen.getByTestId('btn').props.style).width).toBe('100%');
    await screen.unmount();
    await renderThemed(<Button label="Narrow" testID="btn" />, { scheme });
    expect(flat(screen.getByTestId('btn').props.style).width).toBeUndefined();
  });

  it('pins a tag to the top right corner, as the passkey button does', async () => {
    await renderThemed(
      <Button
        label="Sign in with a passkey"
        variant="passkey"
        icon="key"
        tag={<Text testID="tag">Recommended</Text>}
        accessibilityLabel="Sign in with a passkey, recommended"
      />,
      { scheme },
    );
    const tag = screen.getByTestId('tag').parent!;
    expect(flat(tag.props.style)).toMatchObject({ position: 'absolute', top: -12, right: 14 });
    expect(screen.getByRole('button', { name: 'Sign in with a passkey, recommended' })).toBeTruthy();
  });

  it('lets its label grow with the text size and wrap, never clipping', async () => {
    await renderThemed(<Button label="A rather long label that has to wrap" testID="btn" />, { scheme });
    const label = screen.getByText('A rather long label that has to wrap');
    expect(label.props.allowFontScaling).toBe(true);
    expect(label.props.maxFontSizeMultiplier).toBe(1.6);
    expect(flat(screen.getByTestId('btn').props.style).height).toBeUndefined();
    expect(flat(label.props.style)).toMatchObject({ flexShrink: 1, textAlign: 'center' });
  });

  it('scales to 0.97 when pressed, and not at all under Reduce Motion', async () => {
    jest.useFakeTimers();
    try {
      await renderThemed(<Button label="Press" testID="btn" />, { scheme });
      await fireEvent(screen.getByTestId('btn'), 'pressIn');
      await act(async () => {
        jest.advanceTimersByTime(duration.press + 20);
      });
      expect(screen.getByTestId('btn')).toHaveAnimatedStyle({ transform: [{ scale: 0.97 }] });
      await screen.unmount();
      await renderThemed(<Button label="Press" testID="btn" />, { scheme, reduceMotion: true });
      await fireEvent(screen.getByTestId('btn'), 'pressIn');
      await act(async () => {
        jest.advanceTimersByTime(duration.press + 20);
      });
      expect(screen.getByTestId('btn')).toHaveAnimatedStyle({ transform: [{ scale: 1 }] });
    } finally {
      jest.useRealTimers();
    }
  });

  it('takes an accessibility label, extra state and a style of its own', async () => {
    await renderThemed(
      <Button label="Yes" accessibilityLabel="Yes, approve the pass" accessibilityState={{ selected: true }} style={{ marginTop: 14 }} testID="btn" />,
      { scheme },
    );
    const button = screen.getByRole('button', { name: 'Yes, approve the pass' });
    expect(button.props.accessibilityState).toMatchObject({ selected: true, busy: false });
    expect(flat(screen.getByTestId('btn').props.style)).toMatchObject({ marginTop: 14, backgroundColor: colors.coral });
  });

  it('forwards its ref', async () => {
    const ref = createRef<View>();
    await renderThemed(<Button label="Ref" ref={ref} />, { scheme });
    expect(ref.current).toBeTruthy();
  });
});

describe('every variant in every size is at least 44 pt high', () => {
  it.each(VARIANTS)('%s', async (variant) => {
    for (const size of SIZES) {
      await renderThemed(<Button label="Hit" variant={variant} size={size} testID="btn" />);
      expect(flat(screen.getByTestId('btn').props.style).minHeight).toBeGreaterThanOrEqual(44);
      await screen.unmount();
    }
  });
});
