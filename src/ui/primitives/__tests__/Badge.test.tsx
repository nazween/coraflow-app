import React from 'react';
import { screen } from '@testing-library/react-native';

import { contrastRatio } from '@/ui/theme';

import { Badge, badgeText } from '../Badge';
import { SCHEMES, flat, renderThemed } from '../testing';

describe('badgeText', () => {
  it('shows the digits up to the cap and "99+" above it', () => {
    expect(badgeText(1)).toBe('1');
    expect(badgeText(99)).toBe('99');
    expect(badgeText(100)).toBe('99+');
    expect(badgeText(12345)).toBe('99+');
    expect(badgeText(10, 9)).toBe('9+');
    expect(badgeText(7.9)).toBe('7');
  });
});

describe.each(SCHEMES)('Badge in %s', (scheme, colors) => {
  it('is a coral pill with black digits', async () => {
    await renderThemed(<Badge count={3} />, { scheme });
    const badge = screen.getByTestId('badge');
    expect(flat(badge.props.style)).toMatchObject({
      backgroundColor: '#F3955F',
      minWidth: 22,
      minHeight: 22,
      borderRadius: 11,
      paddingHorizontal: 6,
    });
    expect(colors.coral).toBe('#F3955F');
    const digits = flat(screen.getByText('3').props.style);
    expect(digits.color).toBe('#000000');
    expect(digits).toMatchObject({ fontSize: 13, fontVariant: ['tabular-nums'] });
    expect(contrastRatio('#000000', colors.coral)).toBeGreaterThanOrEqual(4.5);
  });

  it('shows 99+ above 99, and 99 itself in full', async () => {
    await renderThemed(
      <>
        <Badge count={99} testID="a" />
        <Badge count={100} testID="b" />
      </>,
      { scheme },
    );
    expect(screen.getByText('99')).toBeTruthy();
    expect(screen.getByText('99+')).toBeTruthy();
  });

  it('takes its own cap', async () => {
    await renderThemed(<Badge count={10} max={9} />, { scheme });
    expect(screen.getByText('9+')).toBeTruthy();
  });

  it.each([0, -3, Number.NaN, Number.POSITIVE_INFINITY, null, undefined, 0.4])('renders nothing for %p', async (count) => {
    await renderThemed(<Badge count={count} />, { scheme });
    expect(screen.queryByTestId('badge')).toBeNull();
  });

  it('lets the digits grow with the text size, but no further than the numeral cap', async () => {
    await renderThemed(<Badge count={5} />, { scheme });
    const digits = screen.getByText('5');
    expect(digits.props.allowFontScaling).toBe(true);
    expect(digits.props.maxFontSizeMultiplier).toBe(1.3);
  });

  it('says what it is told to a screen reader, or reads its digits', async () => {
    await renderThemed(<Badge count={4} accessibilityLabel="4 unread messages" />, { scheme });
    expect(screen.getByLabelText('4 unread messages')).toBeTruthy();
    await screen.unmount();
    await renderThemed(<Badge count={4} />, { scheme });
    expect(screen.getByText('4')).toBeTruthy();
    expect(screen.getByTestId('badge').props.accessible).toBe(true);
  });

  it('can be placed with a style, as on the corner of an icon button', async () => {
    await renderThemed(<Badge count={2} style={{ position: 'absolute', top: -3, right: -5 }} />, { scheme });
    expect(flat(screen.getByTestId('badge').props.style)).toMatchObject({ position: 'absolute', top: -3, right: -5, backgroundColor: '#F3955F' });
  });
});
