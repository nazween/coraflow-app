/**
 * The shake of a row (ShakeView): it does nothing on the first render and shakes sideways, then settles, when its token goes up.
 */
import React, { useState } from 'react';
import { Pressable, Text } from 'react-native';
import { getAnimatedStyle } from 'react-native-reanimated';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { renderWithApp } from '@/testing';

import { SHAKE_OFFSETS, ShakeView } from '../components/ShakeView';

function Harness() {
  const [token, setToken] = useState(0);
  return (
    <>
      <ShakeView token={token} testID="row">
        <Text>A row</Text>
      </ShakeView>
      <Pressable testID="bump" onPress={() => setToken((n) => n + 1)} />
    </>
  );
}

const offset = () => {
  const transform = getAnimatedStyle(screen.getByTestId('row')).transform as readonly { translateX?: number }[] | undefined;
  return transform?.[0]?.translateX ?? 0;
};

describe('ShakeView', () => {
  it('uses the mockup\'s keyframes: left, right, left, right, left, and back to rest', () => {
    expect(SHAKE_OFFSETS).toEqual([-10, 9, -7, 5, -3, 0]);
  });

  it('stays still on the first render and moves sideways when the token goes up', async () => {
    await renderWithApp(<Harness />, { session: 'employee' });
    expect(await screen.findByText('A row')).toBeTruthy();
    expect(offset()).toBe(0);

    await fireEvent.press(screen.getByTestId('bump'));

    await waitFor(() => expect(offset()).not.toBe(0));
    // It settles back at rest at the end of its 360 ms.
    await waitFor(() => expect(offset()).toBe(0), { timeout: 3000 });
  });
});
