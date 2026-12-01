import React from 'react';
import { StyleSheet } from 'react-native';
import { screen } from '@testing-library/react-native';

import { SCHEMES, flat, renderThemed } from '@/ui/primitives/testing';

import { SEPARATOR_INSET, Separator } from '../Separator';

const line = () => screen.getByTestId('separator', { includeHiddenElements: true });

describe.each(SCHEMES)('Separator in %s', (scheme, colors) => {
  it('is a hairline in the separator colour, pulled in 64 pt from the start', async () => {
    await renderThemed(<Separator />, { scheme });
    expect(SEPARATOR_INSET).toBe(64);
    expect(flat(line().props.style)).toMatchObject({
      height: StyleSheet.hairlineWidth,
      marginStart: 64,
      backgroundColor: colors.sep,
    });
  });

  it('takes its own inset', async () => {
    await renderThemed(<Separator inset={16} />, { scheme });
    expect(flat(line().props.style).marginStart).toBe(16);
    await screen.unmount();
    await renderThemed(<Separator inset={0} />, { scheme });
    expect(flat(line().props.style).marginStart).toBe(0);
  });

  it('is hidden from screen readers', async () => {
    await renderThemed(<Separator />, { scheme });
    expect(screen.queryByTestId('separator')).toBeNull();
    expect(line().props).toMatchObject({ accessible: false, accessibilityElementsHidden: true });
  });

  it('takes a style, which wins over its own', async () => {
    await renderThemed(<Separator style={{ marginTop: 4, marginStart: 8 }} />, { scheme });
    expect(flat(line().props.style)).toMatchObject({ marginTop: 4, marginStart: 8 });
  });
});
