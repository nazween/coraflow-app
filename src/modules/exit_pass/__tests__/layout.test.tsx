/**
 * The layout of the exit pass stack: no screen has a native header, and the detail is a screen of the stack that fades in, not a
 * native modal (on iOS a UIKit modal would hide the confirm sheet of "Withdraw request" and the edit form behind it). The Stack is
 * replaced by a recorder so the options the layout gives can be read.
 */
import React from 'react';

import { renderThemed } from '@/ui/primitives/testing';

const mockScreens: { name: string; options: Record<string, unknown> }[] = [];
let mockStackOptions: Record<string, unknown> = {};

jest.mock('expo-router', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const ReactModule = require('react');
  const Stack = ({ screenOptions, children }: { screenOptions: Record<string, unknown>; children: React.ReactNode }) => {
    mockStackOptions = screenOptions;
    return ReactModule.createElement(ReactModule.Fragment, null, children);
  };
  Stack.Screen = function StackScreen({ name, options }: { name: string; options: Record<string, unknown> }) {
    mockScreens.push({ name, options });
    return null;
  };
  return { Stack };
});

// eslint-disable-next-line import/first
import ExitPassLayout from '../../../app/m/exit_pass/_layout';

describe('the exit pass layout', () => {
  it('has no native header on any screen', async () => {
    await renderThemed(<ExitPassLayout />);
    expect(mockStackOptions).toMatchObject({ headerShown: false });
  });

  it('shows the detail of a pass as a fading screen of the stack, never as a native modal', async () => {
    mockScreens.length = 0;
    await renderThemed(<ExitPassLayout />);
    const detail = mockScreens.find((screen) => screen.name === '[id]/index');
    expect(detail?.options).toEqual({ headerShown: false, animation: 'fade' });
    expect(detail?.options).not.toHaveProperty('presentation');
  });
});
