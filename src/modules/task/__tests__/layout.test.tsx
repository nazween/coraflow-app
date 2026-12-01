/**
 * The layout and the routes of the task stack: no screen has a native header, the route files are thin (they only render a screen
 * of the module), and a parameter that is not a number is a missing task, never a different one.
 */
import React from 'react';

import { renderThemed } from '@/ui/primitives/testing';

import { taskIdOf } from '../hooks';

let mockStackOptions: Record<string, unknown> = {};

jest.mock('expo-router', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const ReactModule = require('react');
  const Stack = ({ screenOptions }: { screenOptions: Record<string, unknown> }) => {
    mockStackOptions = screenOptions;
    return ReactModule.createElement(ReactModule.Fragment, null);
  };
  Stack.Screen = function StackScreen() {
    return null;
  };
  return { Stack };
});

// eslint-disable-next-line import/first
import TaskLayout from '../../../app/m/task/_layout';

describe('the task layout', () => {
  it('has no native header on any screen, and the page colour behind them', async () => {
    await renderThemed(<TaskLayout />);
    expect(mockStackOptions).toMatchObject({ headerShown: false });
    expect(mockStackOptions.contentStyle).toHaveProperty('backgroundColor');
  });
});

describe('the id in a route', () => {
  it('is a whole number from 1, and nothing else', () => {
    expect(taskIdOf('12')).toBe(12);
    expect(taskIdOf(['12', '13'])).toBe(12);
    for (const bad of ['0', '012', '-3', '1.5', '12abc', 'abc', '', ' 12', '12345678901', undefined]) {
      expect(taskIdOf(bad as string | undefined)).toBeNull();
    }
  });
});
