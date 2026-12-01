import React from 'react';
import { Dimensions, StatusBar, Text as NativeText } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { fireEvent, screen } from '@testing-library/react-native';

import { Text } from '@/ui/primitives/Text';
import { flat, renderThemed } from '@/ui/primitives/testing';

import { footerText } from '../../brand';
import { AuthScreen } from '../../components/AuthScreen';

const PHONE = { width: 390, height: 844, scale: 3, fontScale: 1 };
const SMALL_PHONE = { width: 375, height: 667, scale: 2, fontScale: 1 };
const IPAD = { width: 820, height: 1180, scale: 2, fontScale: 1 };

function useWindow(size: typeof PHONE) {
  jest.spyOn(Dimensions, 'get').mockImplementation(((what: string) => (what === 'window' || what === 'screen' ? size : {})) as never);
}

afterEach(() => jest.restoreAllMocks());

const frame = (extra: Partial<React.ComponentProps<typeof AuthScreen>> = {}) => (
  <AuthScreen testID="frame" title="Welcome back" subtitle="Sign in to your staff account" {...extra}>
    <NativeText>inside the card</NativeText>
  </AuthScreen>
);

describe('the page of a sign-in screen', () => {
  it('is the white logo over a white card holding the title, the line under it, the content and the copyright', async () => {
    useWindow(PHONE);
    await renderThemed(frame());
    expect(screen.getByLabelText('Cora Cora Maldives').props.accessibilityRole).toBe('image');
    expect(screen.getAllByRole('header', { name: 'Welcome back' }).length).toBe(1);
    expect(screen.getByText('Sign in to your staff account')).toBeTruthy();
    expect(screen.getByText('inside the card')).toBeTruthy();
    expect(screen.getByText(footerText())).toBeTruthy();
    expect(flat(screen.getByTestId('frame-card').props.style)).toMatchObject({ backgroundColor: '#FFFFFF', borderRadius: 16 });
  });

  it('draws the logo from the white file in the app\'s assets, at its own proportions', async () => {
    useWindow(PHONE);
    await renderThemed(frame());
    const style = flat(screen.getByTestId('frame-logo').props.style);
    expect(style.height).toBe(96);
    expect(style.width as number).toBeCloseTo(96 * (640 / 587), 3);
    expect(screen.getByTestId('frame-logo').props.source).toBe(require('../../../../../assets/images/ccm-logo-white.png'));
  });

  it('makes the logo smaller on a short phone, so the card has room', async () => {
    useWindow(SMALL_PHONE);
    await renderThemed(frame());
    expect(flat(screen.getByTestId('frame-logo').props.style).height).toBe(72);
  });

  it('is a card at most 448 pt wide, so an iPad shows a card and not a stretched page', async () => {
    useWindow(IPAD);
    await renderThemed(frame());
    expect(flat(screen.getByTestId('frame-column').props.style)).toMatchObject({ width: '100%', maxWidth: 448 });
    // The roomy padding of the website's page on a wide screen.
    expect(flat(screen.getByTestId('frame-card').props.style)).toMatchObject({ paddingHorizontal: 32, paddingVertical: 32 });
  });

  it('uses the website\'s phone padding on a phone, and less inside the card for a keypad', async () => {
    useWindow(PHONE);
    const view = await renderThemed(frame());
    expect(flat(screen.getByTestId('frame-card').props.style)).toMatchObject({ paddingHorizontal: 18, paddingVertical: 20 });
    await view.unmount();
    await renderThemed(frame({ snug: true }));
    expect(flat(screen.getByTestId('frame-card').props.style)).toMatchObject({ paddingHorizontal: 8 });
  });

  it('scrolls, keeps taps working while the keyboard is up, and lifts the content over the keyboard on iOS', async () => {
    useWindow(PHONE);
    await renderThemed(frame());
    const scroller = screen.getByTestId('frame-scroll');
    expect(scroller.props.keyboardShouldPersistTaps).toBe('handled');
    expect(scroller.props.automaticallyAdjustKeyboardInsets).toBe(true);
  });

  it('keeps the safe areas: the content starts below the notch and ends above the home indicator', async () => {
    useWindow(PHONE);
    await renderThemed(
      <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 59, bottom: 34, left: 0, right: 0 } }}>
        {frame()}
      </SafeAreaProvider>,
    );
    const content = flat(screen.getByTestId('frame-scroll').props.contentContainerStyle);
    expect(content.paddingTop as number).toBeGreaterThanOrEqual(59);
    expect(content.paddingBottom as number).toBeGreaterThanOrEqual(34);
  });

  it('keeps the system status bar readable over the gradient: dark icons in both colour schemes', async () => {
    useWindow(PHONE);
    const push = jest.spyOn(StatusBar, 'pushStackEntry');
    for (const scheme of ['light', 'dark'] as const) {
      push.mockClear();
      const view = await renderThemed(frame(), { scheme });
      expect(push).toHaveBeenCalledWith(expect.objectContaining({ barStyle: 'dark-content' }));
      await view.unmount();
    }
  });
});

describe('the buttons over the gradient', () => {
  it('has no bar at all while the screen gives it no button', async () => {
    useWindow(PHONE);
    await renderThemed(frame());
    expect(screen.queryByTestId('frame-bar')).toBeNull();
  });

  it('puts a back arrow at the left and "Sign out" at the right, each a labelled button of 44 pt or more', async () => {
    useWindow(PHONE);
    const back = jest.fn();
    const out = jest.fn();
    await renderThemed(frame({ leading: { icon: 'chev-l', label: 'Back to sign in', onPress: back }, trailing: { label: 'Sign out', onPress: out } }));

    const arrow = screen.getByRole('button', { name: 'Back to sign in' });
    const leave = screen.getByRole('button', { name: 'Sign out' });
    expect(flat(arrow.props.style)).toMatchObject({ width: 44, minHeight: 44, minWidth: 44 });
    expect(flat(leave.props.style)).toMatchObject({ minHeight: 44, paddingHorizontal: 16 });

    await fireEvent.press(arrow);
    await fireEvent.press(leave);
    expect(back).toHaveBeenCalledTimes(1);
    expect(out).toHaveBeenCalledTimes(1);
  });

  it('reads black on a white glass in both colour schemes', async () => {
    useWindow(PHONE);
    for (const scheme of ['light', 'dark'] as const) {
      const view = await renderThemed(frame({ trailing: { label: 'Sign out', onPress: jest.fn() } }), { scheme });
      expect(flat(screen.getByRole('button', { name: 'Sign out' }).props.style)).toMatchObject({ backgroundColor: 'rgba(255,255,255,0.85)' });
      expect(flat(screen.getByText('Sign out').props.style)).toMatchObject({ color: '#111827' });
      await view.unmount();
    }
  });
});

describe('inside the card, the kit reads dark on white whatever the phone\'s scheme', () => {
  it('gives the kit Text of a screen the light theme\'s black in the dark scheme', async () => {
    useWindow(PHONE);
    await renderThemed(
      <AuthScreen testID="frame" title="T">
        <Text testID="kit-text">kit text</Text>
      </AuthScreen>,
      { scheme: 'dark' },
    );
    expect(flat(screen.getByTestId('kit-text').props.style).color).toBe('#000000');
  });
});
