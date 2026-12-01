/**
 * The stack of the Settings screens (src/app/m/settings/_layout.tsx): no native header, a push over the theme's standard
 * duration (340 ms), and no anchor route (a screen opened from another module goes Back to where it came from).
 */
import { waitFor } from '@testing-library/react-native';
import React from 'react';

import SettingsLayout, * as layoutModule from '@/app/m/settings/_layout';
import { renderThemed } from '@/ui/primitives/testing';
import { duration } from '@/ui/theme';

const mockStack = jest.fn((_props: { screenOptions?: Record<string, unknown>; children?: React.ReactNode }) => null);

jest.mock('expo-router', () => ({
  Stack: (props: { screenOptions?: Record<string, unknown>; children?: React.ReactNode }) => mockStack(props),
}));

describe('the Settings stack', () => {
  it('draws no header of its own and pushes a detail in from the right over 340 ms', async () => {
    renderThemed(<SettingsLayout />);

    // The theme provider draws its children once the fonts are ready.
    await waitFor(() => expect(mockStack).toHaveBeenCalled());
    const options = mockStack.mock.calls[0][0].screenOptions;
    expect(options).toMatchObject({ headerShown: false, animation: 'slide_from_right', animationDuration: duration.standard });
    expect(duration.standard).toBe(340);
    expect(options?.contentStyle).toMatchObject({ backgroundColor: expect.any(String) });
  });

  it('pushes without travel when Reduce Motion is on', async () => {
    mockStack.mockClear();
    renderThemed(<SettingsLayout />, { reduceMotion: true });

    await waitFor(() => expect(mockStack).toHaveBeenCalled());
    const options = mockStack.mock.calls[mockStack.mock.calls.length - 1][0].screenOptions;
    expect(options).toMatchObject({ headerShown: false, animation: 'none', animationDuration: 0 });
  });

  it('sets no anchor route, so Back from a screen opened elsewhere returns to where it came from', () => {
    expect((layoutModule as Record<string, unknown>).unstable_settings).toBeUndefined();
  });
});
