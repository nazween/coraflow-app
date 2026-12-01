import React from 'react';
import { Text } from 'react-native';
import { fireEvent, screen } from '@testing-library/react-native';

import { iconInk } from '@/ui/display/testing';
import { SCHEMES, flat, renderThemed } from '@/ui/primitives/testing';

import { Section } from '../Section';

describe.each(SCHEMES)('Section in %s', (scheme, colors) => {
  it('has a 21 pt Roboto SemiBold heading in lagoon, announced as a header', async () => {
    await renderThemed(<Section title="Resort today" />, { scheme });
    const heading = screen.getByRole('header', { name: 'Resort today' });
    expect(flat(heading.props.style)).toMatchObject({ fontSize: 21, color: colors.lagoon });
    expect(heading.props.maxFontSizeMultiplier).toBe(1.3);
    expect(flat(screen.getByTestId('section-header').props.style)).toMatchObject({ marginHorizontal: 4, marginBottom: 10 });
  });

  it('shows its content under the heading', async () => {
    await renderThemed(
      <Section title="Needs you">
        <Text>Card goes here</Text>
      </Section>,
      { scheme },
    );
    expect(screen.getByText('Card goes here')).toBeTruthy();
  });

  it('shows a small muted aside on the right, on the heading baseline', async () => {
    await renderThemed(<Section title="Resort today" aside="as of 09:41" />, { scheme });
    expect(flat(screen.getByText('as of 09:41').props.style)).toMatchObject({ color: colors.muted, fontSize: 13 });
    expect(flat(screen.getByTestId('section-header').props.style)).toMatchObject({ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' });
  });

  it('shows a sky button on the right and calls it when pressed', async () => {
    const onPress = jest.fn();
    await renderThemed(<Section title="Devices" action={{ label: 'Refresh', icon: 'refresh', onPress }} />, { scheme });
    const button = screen.getByRole('button', { name: 'Refresh' });
    expect(flat(button.props.style).minHeight).toBe(44);
    expect(flat(screen.getByText('Refresh').props.style).color).toBe(colors.skyInk);
    expect(iconInk('refresh')).toBe(colors.skyInk.toUpperCase());
    await fireEvent.press(button);
    expect(onPress).toHaveBeenCalledTimes(1);
    // The 44 pt button centres on the heading and stands in for the space under it.
    expect(flat(screen.getByTestId('section-header').props.style)).toMatchObject({ alignItems: 'center', marginBottom: 0 });
  });

  it('shows the button instead of the aside when both are given', async () => {
    await renderThemed(<Section title="Devices" aside="Just now" action={{ label: 'Refresh', onPress: () => {} }} />, { scheme });
    expect(screen.queryByText('Just now')).toBeNull();
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeTruthy();
  });

  it('dims a disabled button, ignores its presses and says it is disabled', async () => {
    const onPress = jest.fn();
    await renderThemed(<Section title="Devices" action={{ label: 'Refresh', icon: 'refresh', onPress, disabled: true }} />, { scheme });
    const button = screen.getByRole('button', { name: 'Refresh' });
    expect(button.props.accessibilityState).toMatchObject({ disabled: true });
    expect(flat(screen.getByText('Refresh').props.style).color).toBe(colors.muted);
    expect(iconInk('refresh')).toBe(colors.muted.toUpperCase());
    await fireEvent.press(button);
    expect(onPress).not.toHaveBeenCalled();
  });

  it('has a small capitals variant for a settings group', async () => {
    await renderThemed(<Section title="On this phone" variant="small" />, { scheme });
    const heading = screen.getByRole('header', { name: 'On this phone' });
    expect(flat(heading.props.style)).toMatchObject({ fontSize: 13, color: colors.muted, textTransform: 'uppercase', letterSpacing: 0.65 });
    expect(flat(screen.getByTestId('section-header').props.style).marginBottom).toBe(8);
  });

  it('lets the heading wrap and grow with the text size', async () => {
    await renderThemed(<Section title="A long heading that wraps when the text is large" />, { scheme });
    const heading = screen.getByRole('header');
    expect(heading.props.numberOfLines).toBeUndefined();
    expect(heading.props.allowFontScaling).toBe(true);
    expect(flat(heading.props.style)).toMatchObject({ flexShrink: 1 });
  });

  it('takes a style and passes other view props on', async () => {
    await renderThemed(<Section title="Tools" style={{ marginTop: 6 }} accessibilityLabel="Tools section" />, { scheme });
    expect(flat(screen.getByTestId('section').props.style).marginTop).toBe(6);
    expect(screen.getByTestId('section').props.accessibilityLabel).toBe('Tools section');
  });
});
