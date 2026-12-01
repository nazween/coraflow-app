/**
 * The root layout draws nothing until the stored Appearance choice has been read and applied, so a person who chose Dark never
 * sees a light first screen (X-APP-01, acceptance 4). The providers and the navigator are stood in for by plain views.
 */
/* eslint-disable @typescript-eslint/no-require-imports */
import React from 'react';
import { Appearance } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, render, screen } from '@testing-library/react-native';

import { APPEARANCE_KEY, resetAppearanceForTests, restoreAppearance } from '../appearance';

const mockHoldSplash = jest.fn();

jest.mock('@/features/shell/splash', () => ({ holdSplash: () => mockHoldSplash() }));
jest.mock('@/features/shell/providers', () => {
  const { View: Box } = require('react-native');
  return { AppProviders: ({ children }: { children: React.ReactNode }) => <Box testID="providers">{children}</Box> };
});
jest.mock('@/features/shell/NavigationGate', () => {
  const { Text: Words } = require('react-native');
  return { RootNavigator: () => <Words testID="navigator">navigator</Words> };
});

let release: (stored: string | null) => void;
let phone: jest.SpyInstance;

function holdTheRead() {
  jest.spyOn(AsyncStorage, 'getItem').mockImplementation(
    () =>
      new Promise((resolve) => {
        release = resolve;
      }),
  );
}

beforeEach(() => {
  resetAppearanceForTests();
  mockHoldSplash.mockClear();
  phone = jest.spyOn(Appearance, 'setColorScheme').mockImplementation(() => undefined);
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('the root layout', () => {
  it('holds the splash screen and starts reading the stored choice as soon as the file loads', async () => {
    holdTheRead();
    // The first load of the file in this test file: its start-up lines run here, under this test's spies.
    require('@/app/_layout');
    expect(mockHoldSplash).toHaveBeenCalledTimes(1);
    expect(AsyncStorage.getItem).toHaveBeenCalledWith(`coraflow:${APPEARANCE_KEY}`);
    await act(async () => {
      release(null);
    });
  });

  it('draws nothing until the stored choice has been applied, then draws the app', async () => {
    holdTheRead();
    const RootLayout = require('@/app/_layout').default as React.ComponentType;
    void restoreAppearance();
    await render(<RootLayout />);
    expect(screen.queryByTestId('providers')).toBeNull();
    expect(screen.queryByTestId('navigator')).toBeNull();

    await act(async () => {
      release(JSON.stringify('dark'));
    });
    expect(phone).toHaveBeenCalledWith('dark');
    expect(screen.getByTestId('providers')).toBeTruthy();
    expect(screen.getByTestId('navigator')).toBeTruthy();
  });

  it('draws the app without touching the phone when nothing is stored (System)', async () => {
    holdTheRead();
    const RootLayout = require('@/app/_layout').default as React.ComponentType;
    void restoreAppearance();
    await render(<RootLayout />);
    expect(screen.queryByTestId('providers')).toBeNull();

    await act(async () => {
      release(null);
    });
    expect(phone).not.toHaveBeenCalled();
    expect(screen.getByTestId('providers')).toBeTruthy();
  });
});
