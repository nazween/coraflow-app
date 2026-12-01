import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import HomePlaceholder from '@/app/index';
import ProbeRoute from '@/app/probe';
import { BootGateProvider } from '@/features/shell/NavigationGate';

// Hoisted above the imports by babel-plugin-jest-hoist.
jest.mock('expo-router', () => {
  const push = jest.fn();
  return {
    Redirect: jest.fn(() => null),
    useRouter: () => ({ push }),
    __push: push,
  };
});

// The signed-out tests put the gate on "signedOut" (the other tests render without the provider, so on "splash"), and
// give the sign-in front door a phone with nobody signed in before, so it would send the person to the password form.
jest.mock('@/features/shell/useBootGate', () => ({
  ...jest.requireActual('@/features/shell/useBootGate'),
  useBootGate: () => 'signedOut',
}));
jest.mock('@/lib/auth', () => ({
  ...jest.requireActual('@/lib/auth'),
  getPinProfile: () => Promise.resolve(null),
  useIsSharedDevice: () => false,
}));

const router = jest.requireMock('expo-router') as { Redirect: jest.Mock; __push: jest.Mock };

describe('hand-off probe flag', () => {
  const saved = process.env.EXPO_PUBLIC_HANDOFF_PROBE;

  afterEach(() => {
    if (saved === undefined) delete process.env.EXPO_PUBLIC_HANDOFF_PROBE;
    else process.env.EXPO_PUBLIC_HANDOFF_PROBE = saved;
  });

  describe('without EXPO_PUBLIC_HANDOFF_PROBE=1', () => {
    beforeEach(() => {
      delete process.env.EXPO_PUBLIC_HANDOFF_PROBE;
    });

    it('the /probe route is inert: it redirects to / and mounts no web view', async () => {
      await render(<ProbeRoute />);
      expect(router.Redirect).toHaveBeenCalledWith(expect.objectContaining({ href: '/' }), undefined);
      expect(screen.queryByTestId('mock-webview', { includeHiddenElements: true })).toBeNull();
      expect(screen.queryByTestId('probe-result')).toBeNull();
    });

    it('the home screen has no probe button', async () => {
      await render(<HomePlaceholder />);
      expect(screen.queryByRole('button', { name: 'Run hand-off probe' })).toBeNull();
    });

    it('any other value of the flag keeps it off', async () => {
      process.env.EXPO_PUBLIC_HANDOFF_PROBE = 'true';
      await render(<ProbeRoute />);
      expect(screen.queryByTestId('mock-webview', { includeHiddenElements: true })).toBeNull();
    });
  });

  describe('with EXPO_PUBLIC_HANDOFF_PROBE=1', () => {
    beforeEach(() => {
      process.env.EXPO_PUBLIC_HANDOFF_PROBE = '1';
    });

    it('the /probe route renders the probe', async () => {
      await render(<ProbeRoute />);
      expect(router.Redirect).not.toHaveBeenCalled();
      expect(screen.getByTestId('mock-webview', { includeHiddenElements: true })).toBeTruthy();
      expect(screen.getByTestId('probe-version')).toBeTruthy();
    });

    it('the home screen shows a labelled "Run hand-off probe" button that opens /probe', async () => {
      await render(<HomePlaceholder />);
      const button = screen.getByRole('button', { name: 'Run hand-off probe' });
      const style = Array.isArray(button.props.style) ? Object.assign({}, ...button.props.style.flat()) : button.props.style;
      expect(style.minHeight).toBeGreaterThanOrEqual(44);
      await fireEvent.press(button);
      expect(router.__push).toHaveBeenCalledWith('/probe');
    });
  });
});

describe('the boot gate replaced the placeholder home', () => {
  const saved = process.env.EXPO_PUBLIC_HANDOFF_PROBE;

  afterEach(() => {
    if (saved === undefined) delete process.env.EXPO_PUBLIC_HANDOFF_PROBE;
    else process.env.EXPO_PUBLIC_HANDOFF_PROBE = saved;
  });

  it('shows the blank gate, and the version line lives on the probe screen', async () => {
    await render(<HomePlaceholder />);
    expect(screen.getByTestId('gate-index')).toBeTruthy();
    expect(screen.queryByText('CoraFlow')).toBeNull();
    expect(screen.queryByTestId('app-version')).toBeNull();

    process.env.EXPO_PUBLIC_HANDOFF_PROBE = '1';
    await render(<ProbeRoute />);
    expect(screen.getByTestId('probe-version').props.children).toMatch(/^Version \d+\.\d+\.\d+, build \d+$/);
  });
});

describe('the signed-out first screen', () => {
  const saved = process.env.EXPO_PUBLIC_HANDOFF_PROBE;

  afterEach(() => {
    if (saved === undefined) delete process.env.EXPO_PUBLIC_HANDOFF_PROBE;
    else process.env.EXPO_PUBLIC_HANDOFF_PROBE = saved;
  });

  const signedOut = () => (
    <BootGateProvider>
      <HomePlaceholder />
    </BootGateProvider>
  );

  it('a probe build holds the probe button on screen and goes to sign-in only on "Continue to sign in"', async () => {
    process.env.EXPO_PUBLIC_HANDOFF_PROBE = '1';
    await render(signedOut());
    // Give the sign-in front door every chance to have redirected, had it been mounted.
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.getByRole('button', { name: 'Run hand-off probe' })).toBeTruthy();
    expect(router.Redirect).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByRole('button', { name: 'Run hand-off probe' }));
    expect(router.__push).toHaveBeenCalledWith('/probe');
    expect(router.Redirect).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByRole('button', { name: 'Continue to sign in' }));
    await waitFor(() =>
      expect(router.Redirect).toHaveBeenCalledWith(expect.objectContaining({ href: '/(auth)/sign-in' }), undefined),
    );
    expect(screen.queryByRole('button', { name: 'Run hand-off probe' })).toBeNull();
  });

  it('a normal build goes straight to sign-in with no probe or continue button', async () => {
    delete process.env.EXPO_PUBLIC_HANDOFF_PROBE;
    await render(signedOut());
    expect(screen.queryByRole('button', { name: 'Run hand-off probe' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Continue to sign in' })).toBeNull();
    await waitFor(() =>
      expect(router.Redirect).toHaveBeenCalledWith(expect.objectContaining({ href: '/(auth)/sign-in' }), undefined),
    );
  });
});
