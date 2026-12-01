/**
 * The layout of the audit stack: no screen has a native header, the page colour is behind them, and the runner (`run/...`) is a full screen
 * without a swipe to close it. No screen is a native modal (its sheets and toasts would open behind it); every other screen is an ordinary card.
 */
import React from 'react';

import { renderThemed } from '@/ui/primitives/testing';

type Options = Record<string, unknown>;
type OptionsFn = (args: { route: { name: string } }) => Options;
let mockScreenOptions: Options | OptionsFn = {};

jest.mock('expo-router', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const ReactModule = require('react');
  const Stack = ({ screenOptions }: { screenOptions: Options | OptionsFn }) => {
    mockScreenOptions = screenOptions;
    return ReactModule.createElement(ReactModule.Fragment, null);
  };
  Stack.Screen = function StackScreen() {
    return null;
  };
  return { Stack };
});

// eslint-disable-next-line import/first
import AuditLayout from '../../../app/m/audit/_layout';

const optionsFor = (name: string): Options => {
  if (typeof mockScreenOptions !== 'function') throw new Error('The layout should give screenOptions as a function of the route');
  return mockScreenOptions({ route: { name } });
};

describe('the audit layout', () => {
  it('has no native header on any screen, and the page colour behind them', async () => {
    await renderThemed(<AuditLayout />);
    for (const name of ['index', 'inspections', 'search', 'run/[id]', 'report/[id]', 'actions']) {
      expect(optionsFor(name)).toMatchObject({ headerShown: false });
      expect(optionsFor(name).contentStyle).toHaveProperty('backgroundColor');
    }
  });

  it('shows the runner as a full screen of this stack that cannot be swiped away, whether it is one file or a folder with its own layout', async () => {
    await renderThemed(<AuditLayout />);
    for (const name of ['run/[id]', 'run']) {
      const options = optionsFor(name);
      // Full screen: no native header of its own, and no tab bar, because this stack is outside (tabs).
      expect(options).toMatchObject({ headerShown: false, gestureEnabled: false });
      expect(options.contentStyle).toHaveProperty('backgroundColor');
      // Not a native modal: on iOS that sits above the app's root view, where its sheets and toasts are drawn, so the runner's section list,
      // its signature sheet and the report pushed after Complete would open behind it.
      expect(options).not.toHaveProperty('presentation');
    }
  });

  it('leaves every other screen an ordinary card of the stack', async () => {
    await renderThemed(<AuditLayout />);
    for (const name of ['index', 'inspections', 'search', 'report/[id]', 'actions', 'templates', 'running', 'settings']) {
      const options = optionsFor(name);
      expect(options).not.toHaveProperty('presentation');
      expect(options).not.toHaveProperty('gestureEnabled');
      expect(options).not.toHaveProperty('animation');
    }
  });
});
