import React from 'react';
import { Platform, Text, View } from 'react-native';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { iconInk } from '@/ui/display/testing';
import { SCHEMES, flat, renderThemed, setSystemReduceMotion } from '@/ui/primitives/testing';

import { NAV_BAR_HEIGHT, NAV_BAR_THRESHOLD, NavBar, type NavBarProps } from '../NavBar';
import { Screen } from '../Screen';

const PHONE = { frame: { x: 0, y: 0, width: 393, height: 852 }, insets: { top: 59, bottom: 34, left: 0, right: 0 } };

function inScreen(props: NavBarProps, children?: React.ReactNode) {
  return (
    <SafeAreaProvider initialMetrics={PHONE}>
      <Screen navBar={<NavBar {...props} />}>{children}</Screen>
    </SafeAreaProvider>
  );
}

beforeEach(() => {
  jest.useFakeTimers();
});

let restorePlatform: (() => void) | null = null;

afterEach(() => {
  setSystemReduceMotion(false);
  restorePlatform?.();
  restorePlatform = null;
  jest.useRealTimers();
});

const settle = (ms = 400) =>
  act(async () => {
    jest.advanceTimersByTime(ms);
  });

async function scrollTo(y: number) {
  await fireEvent.scroll(screen.getByTestId('screen-scroll'), { nativeEvent: { contentOffset: { y } } });
  await settle();
}

const edge = () => screen.getByTestId('nav-bar-edge', { includeHiddenElements: true });
const inlineTitle = () => screen.getByTestId('nav-bar-title', { includeHiddenElements: true });
const largeTitle = () => screen.getByTestId('nav-bar-large-title', { includeHiddenElements: true });

describe.each(SCHEMES)('NavBar in %s', (scheme, colors) => {
  describe('the title', () => {
    it('is announced as a header, once, in the middle of a standard bar', async () => {
      await renderThemed(inScreen({ title: 'Sign-in methods' }), { scheme });
      expect(screen.getAllByRole('header')).toHaveLength(1);
      const title = screen.getByRole('header', { name: 'Sign-in methods' });
      expect(flat(title.props.style)).toMatchObject({ fontSize: 17, color: colors.text });
      expect(title.props.numberOfLines).toBe(1);
    });

    it('is announced as a header, once, when it is large: the bar copy is hidden from screen readers', async () => {
      await renderThemed(inScreen({ title: 'Approvals', largeTitle: true }), { scheme });
      expect(screen.getAllByRole('header')).toHaveLength(1);
      const title = screen.getByRole('header', { name: 'Approvals' });
      expect(flat(title.props.style)).toMatchObject({ fontSize: 34, color: colors.lagoon });
      expect(title.props.maxFontSizeMultiplier).toBe(1.3);
      // Both copies exist; only the large one is reachable.
      expect(screen.getAllByText('Approvals', { includeHiddenElements: true })).toHaveLength(2);
      expect(inlineTitle().props.accessibilityElementsHidden).toBe(true);
      expect(inlineTitle().props.importantForAccessibility).toBe('no-hide-descendants');
    });

    it('has no large title unless asked', async () => {
      await renderThemed(inScreen({ title: 'Home' }), { scheme });
      expect(screen.queryByTestId('nav-bar-large-title', { includeHiddenElements: true })).toBeNull();
    });

    it('shows a muted subtitle under the large title', async () => {
      await renderThemed(inScreen({ title: 'Approvals', largeTitle: true, subtitle: 'Waiting for you today' }), { scheme });
      expect(flat(screen.getByText('Waiting for you today').props.style)).toMatchObject({ fontSize: 15, color: colors.muted });
    });

    it('has no subtitle without a large title', async () => {
      await renderThemed(inScreen({ title: 'Approvals', subtitle: 'Waiting for you today' }), { scheme });
      expect(screen.queryByText('Waiting for you today')).toBeNull();
    });

    it('grows with the text size and wraps the large title instead of cutting it', async () => {
      await renderThemed(inScreen({ title: 'A rather long large title', largeTitle: true }), { scheme });
      const title = screen.getByRole('header');
      expect(title.props.allowFontScaling).toBe(true);
      expect(title.props.numberOfLines).toBeUndefined();
    });
  });

  describe('the glass', () => {
    it('is not there until the content has scrolled past the threshold of 60 pt', async () => {
      expect(NAV_BAR_THRESHOLD).toBe(60);
      await renderThemed(inScreen({ title: 'Approvals', largeTitle: true }), { scheme });
      await settle();
      expect(edge()).toHaveAnimatedStyle({ opacity: 0 });
      await scrollTo(30);
      expect(edge()).toHaveAnimatedStyle({ opacity: 0 });
      await scrollTo(60);
      expect(edge()).toHaveAnimatedStyle({ opacity: 0 });
    });

    it('fades in once the content passes the threshold, and out again when it comes back', async () => {
      await renderThemed(inScreen({ title: 'Approvals', largeTitle: true }), { scheme });
      await scrollTo(61);
      expect(edge()).toHaveAnimatedStyle({ opacity: 1 });
      await scrollTo(200);
      expect(edge()).toHaveAnimatedStyle({ opacity: 1 });
      await scrollTo(10);
      expect(edge()).toHaveAnimatedStyle({ opacity: 0 });
    });

    it('does not appear while the content is pulled down past the top', async () => {
      await renderThemed(inScreen({ title: 'Approvals', largeTitle: true }), { scheme });
      await scrollTo(-80);
      expect(edge()).toHaveAnimatedStyle({ opacity: 0 });
    });

    it('is a Glass from the primitives with no corners, no shadow and no hairline, over the status bar and the bar', async () => {
      await renderThemed(inScreen({ title: 'Approvals' }), { scheme });
      const glass = screen.getByTestId('nav-bar-glass', { includeHiddenElements: true });
      expect(flat(glass.props.style)).toMatchObject({ height: 59 + NAV_BAR_HEIGHT, borderRadius: 0 });
      expect(flat(glass.props.style).shadowOpacity).toBeUndefined();
      // The sheet weight is the one without the hairline.
      expect(screen.queryByTestId('glass-hairline', { includeHiddenElements: true })).toBeNull();
      expect(flat(screen.getByTestId('glass-fill', { includeHiddenElements: true }).props.style).backgroundColor).toBe(colors.sheetBg);
    });

    it('has a soft edge under it that fades from the background colour to clear', async () => {
      await renderThemed(inScreen({ title: 'Approvals' }), { scheme });
      const fade = screen.getByTestId('nav-bar-fade', { includeHiddenElements: true });
      const [from, to] = fade.props.colors as string[];
      expect(from).toMatch(/^rgba\(\d+,\d+,\d+,0\.8\)$/);
      expect(to).toMatch(/^rgba\(\d+,\d+,\d+,0\)$/);
      expect(flat(fade.props.style).height).toBe(18);
    });

    it('is hidden from screen readers and does not take touches', async () => {
      await renderThemed(inScreen({ title: 'Approvals' }), { scheme });
      expect(edge().props).toMatchObject({ pointerEvents: 'none', accessibilityElementsHidden: true });
    });

    it('is a blurred surface with the glass fill, and no page colour of its own, on iOS', async () => {
      await renderThemed(inScreen({ title: 'Approvals' }), { scheme });
      expect(screen.getAllByTestId('mock-blur', { includeHiddenElements: true }).length).toBeGreaterThan(0);
      expect(flat(screen.getByTestId('nav-bar-glass', { includeHiddenElements: true }).props.style).backgroundColor).toBeUndefined();
    });

    it('is opaque in the page colour under Reduce Transparency, the same colour as the fade under it', async () => {
      await renderThemed(inScreen({ title: 'Approvals' }), { scheme, reduceTransparency: true });
      expect(screen.queryByTestId('mock-blur', { includeHiddenElements: true })).toBeNull();
      expect(flat(screen.getByTestId('nav-bar-glass', { includeHiddenElements: true }).props.style).backgroundColor).toBe(colors.bg);
      const [from] = screen.getByTestId('nav-bar-fade', { includeHiddenElements: true }).props.colors as string[];
      const hex = colors.bg.replace('#', '');
      const rgb = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(',');
      expect(from).toBe(`rgba(${rgb},0.8)`);
    });

    it('is opaque in the page colour on Android', async () => {
      restorePlatform = jest.replaceProperty(Platform, 'OS', 'android').restore;
      await renderThemed(inScreen({ title: 'Approvals' }), { scheme });
      expect(screen.queryByTestId('mock-blur', { includeHiddenElements: true })).toBeNull();
      expect(flat(screen.getByTestId('nav-bar-glass', { includeHiddenElements: true }).props.style).backgroundColor).toBe(colors.bg);
    });

    it('still fades (it does not travel) under Reduce Motion', async () => {
      setSystemReduceMotion(true);
      await renderThemed(inScreen({ title: 'Approvals', largeTitle: true }), { scheme, reduceMotion: true });
      await scrollTo(100);
      expect(edge()).toHaveAnimatedStyle({ opacity: 1 });
    });

    it('takes its own threshold', async () => {
      await renderThemed(inScreen({ title: 'Home', largeTitle: true, threshold: 150 }), { scheme });
      await scrollTo(100);
      expect(edge()).toHaveAnimatedStyle({ opacity: 0 });
      await scrollTo(151);
      expect(edge()).toHaveAnimatedStyle({ opacity: 1 });
    });
  });

  describe('the header a screen reader reaches', () => {
    const headers = () => screen.getAllByRole('header');

    it('moves to the bar copy once a large title has scrolled past the threshold, and back at the top', async () => {
      await renderThemed(inScreen({ title: 'Approvals', largeTitle: true }), { scheme });
      expect(headers()).toHaveLength(1);
      expect(flat(screen.getByRole('header', { name: 'Approvals' }).props.style).fontSize).toBe(34);

      await scrollTo(120);
      expect(headers()).toHaveLength(1);
      const inline = screen.getByRole('header', { name: 'Approvals' });
      expect(flat(inline.props.style).fontSize).toBe(17);
      expect(inlineTitle().props.accessibilityElementsHidden).toBe(false);
      expect(largeTitle().props.accessibilityElementsHidden).toBe(true);
      expect(largeTitle().props.importantForAccessibility).toBe('no-hide-descendants');

      await scrollTo(0);
      expect(headers()).toHaveLength(1);
      expect(flat(screen.getByRole('header', { name: 'Approvals' }).props.style).fontSize).toBe(34);
    });

    it('stays on the bar copy of a standard bar whatever the scroll', async () => {
      await renderThemed(inScreen({ title: 'Home' }), { scheme });
      await scrollTo(120);
      expect(headers()).toHaveLength(1);
      expect(flat(screen.getByRole('header', { name: 'Home' }).props.style).fontSize).toBe(17);
    });
  });

  describe('touches on the bar', () => {
    const shield = () => screen.getByTestId('nav-bar-shield', { includeHiddenElements: true });

    it('go through to the content at the top, so a pull can start on the large title', async () => {
      await renderThemed(inScreen({ title: 'Approvals', largeTitle: true }), { scheme });
      expect(shield().props.pointerEvents).toBe('none');
      expect(flat(shield().props.style)).toMatchObject({ position: 'absolute', top: 0, height: 59 + NAV_BAR_HEIGHT });
    });

    it('are taken by the bar once the glass shows, and its buttons still work', async () => {
      const onPress = jest.fn();
      await renderThemed(inScreen({ title: 'Approvals', largeTitle: true, leading: { icon: 'chev-l', label: 'Back', onPress } }), { scheme });
      await scrollTo(120);
      expect(shield().props.pointerEvents).toBe('auto');
      await fireEvent.press(screen.getByRole('button', { name: 'Back' }));
      expect(onPress).toHaveBeenCalledTimes(1);
      await scrollTo(0);
      expect(shield().props.pointerEvents).toBe('none');
    });
  });

  describe('the collapse', () => {
    it('shows the bar title at once when the title is not large', async () => {
      await renderThemed(inScreen({ title: 'Home' }), { scheme });
      expect(inlineTitle()).toHaveAnimatedStyle({ opacity: 1 });
    });

    it('brings the bar title in after the threshold when the title is large', async () => {
      await renderThemed(inScreen({ title: 'Approvals', largeTitle: true }), { scheme });
      await settle();
      expect(inlineTitle()).toHaveAnimatedStyle({ opacity: 0 });
      await scrollTo(61);
      expect(inlineTitle()).toHaveAnimatedStyle({ opacity: 1 });
      await scrollTo(0);
      expect(inlineTitle()).toHaveAnimatedStyle({ opacity: 0 });
    });

    it('moves the large title with the content and fades it out over 44 pt', async () => {
      await renderThemed(inScreen({ title: 'Approvals', largeTitle: true }), { scheme });
      expect(largeTitle()).toHaveAnimatedStyle({ opacity: 1, transform: [{ translateY: -0 }] });
      await scrollTo(22);
      expect(largeTitle()).toHaveAnimatedStyle({ opacity: 0.5, transform: [{ translateY: -22 }] });
      await scrollTo(100);
      expect(largeTitle()).toHaveAnimatedStyle({ opacity: 0, transform: [{ translateY: -100 }] });
      await scrollTo(-30);
      expect(largeTitle()).toHaveAnimatedStyle({ opacity: 1, transform: [{ translateY: 30 }] });
    });

    it('lets touches through the large title to the content under it', async () => {
      await renderThemed(inScreen({ title: 'Approvals', largeTitle: true }), { scheme });
      expect(largeTitle().props.pointerEvents).toBe('none');
      expect(screen.getByTestId('nav-bar').props.pointerEvents).toBe('box-none');
    });
  });

  describe('the layout', () => {
    it('floats over the content in a Screen: pinned to the top and above it', async () => {
      await renderThemed(inScreen({ title: 'Home' }), { scheme });
      expect(flat(screen.getByTestId('nav-bar').props.style)).toMatchObject({ position: 'absolute', top: 0, left: 0, right: 0, zIndex: 20, paddingTop: 59 + 46 });
    });

    it('puts the 46 pt bar under the status bar with 12 pt at the sides', async () => {
      await renderThemed(inScreen({ title: 'Home' }), { scheme });
      expect(flat(screen.getByTestId('nav-bar-row').props.style)).toMatchObject({
        position: 'absolute',
        top: 59,
        height: 46,
        paddingHorizontal: 12,
        flexDirection: 'row',
        alignItems: 'center',
      });
    });

    it('is a plain bar in the layout outside a Screen, with no glass', async () => {
      await renderThemed(
        <SafeAreaProvider initialMetrics={PHONE}>
          <NavBar title="Detail" leading={{ icon: 'chev-l', label: 'Back', onPress: () => {} }} />
        </SafeAreaProvider>,
        { scheme },
      );
      const style = flat(screen.getByTestId('nav-bar').props.style);
      expect(style.position).toBeUndefined();
      expect(style.paddingTop).toBe(105);
      expect(screen.queryByTestId('nav-bar-edge', { includeHiddenElements: true })).toBeNull();
      expect(screen.getByRole('header', { name: 'Detail' })).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Back' })).toBeTruthy();
    });

    it('shows a large title in the layout outside a Screen, and it does not move', async () => {
      await renderThemed(<NavBar title="Detail" largeTitle />, { scheme });
      expect(screen.getByRole('header', { name: 'Detail' })).toBeTruthy();
      expect(screen.getByTestId('nav-bar').props.onLayout).toBeUndefined();
    });

    it('keeps the bar title clear of a wide trailing end', async () => {
      await renderThemed(inScreen({ title: 'Approvals', trailing: [{ icon: 'bell', label: 'Bell', onPress: () => {} }, { icon: 'search', label: 'Search', onPress: () => {} }] }), { scheme });
      expect(flat(inlineTitle().props.style)).toMatchObject({ left: 76, right: 76 });
      await fireEvent(screen.getByTestId('nav-bar-trailing'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 96, height: 44 } } });
      // 12 of side padding, 96 of buttons and an 8 pt gap.
      expect(flat(inlineTitle().props.style)).toMatchObject({ left: 116, right: 116 });
    });
  });

  describe('its actions', () => {
    it('are glass buttons from an icon, a label and onPress, 44 pt and round', async () => {
      const onPress = jest.fn();
      await renderThemed(inScreen({ title: 'Detail', leading: { icon: 'chev-l', label: 'Back to Home', onPress } }), { scheme });
      const button = screen.getByRole('button', { name: 'Back to Home' });
      await fireEvent.press(button);
      expect(onPress).toHaveBeenCalledTimes(1);
      expect(iconInk('chev-l')).toBe(colors.lagoon.toUpperCase());
      expect(screen.getByTestId('icon-chev-l', { includeHiddenElements: true }).props).toMatchObject({ width: 24, height: 24 });
      const glass = screen.getAllByTestId('glass', { includeHiddenElements: true })[0];
      expect(flat(glass.props.style)).toMatchObject({ minWidth: 44, height: 44, borderRadius: 22 });
    });

    it('can be several at the trailing end', async () => {
      const bell = jest.fn();
      const search = jest.fn();
      await renderThemed(
        inScreen({
          title: 'Inbox',
          trailing: [
            { icon: 'bell', label: 'Notifications', onPress: bell },
            { icon: 'search', label: 'Search', onPress: search },
          ],
        }),
        { scheme },
      );
      await fireEvent.press(screen.getByRole('button', { name: 'Search' }));
      await fireEvent.press(screen.getByRole('button', { name: 'Notifications' }));
      expect(search).toHaveBeenCalledTimes(1);
      expect(bell).toHaveBeenCalledTimes(1);
    });

    it('show a coral count on the corner, which the label should mention', async () => {
      await renderThemed(inScreen({ title: 'Home', trailing: { icon: 'bell', label: 'Notifications, 3 unread', badge: 3, onPress: () => {} } }), { scheme });
      expect(screen.getByRole('button', { name: 'Notifications, 3 unread' })).toBeTruthy();
      const badge = screen.getByTestId('badge', { includeHiddenElements: true });
      expect(flat(badge.props.style).backgroundColor).toBe('#F3955F');
      expect(screen.getByText('3', { includeHiddenElements: true })).toBeTruthy();
      // The count is read as part of the button's label, so the badge itself is hidden.
      expect(screen.queryByTestId('badge')).toBeNull();
    });

    it('show no count for zero', async () => {
      await renderThemed(inScreen({ title: 'Home', trailing: { icon: 'bell', label: 'Notifications', badge: 0, onPress: () => {} } }), { scheme });
      expect(screen.queryByTestId('badge', { includeHiddenElements: true })).toBeNull();
    });

    it('can be words instead of an icon, in sky ink', async () => {
      const onPress = jest.fn();
      await renderThemed(inScreen({ title: 'Inbox', trailing: { label: 'Mark all read', onPress } }), { scheme });
      expect(flat(screen.getByText('Mark all read').props.style)).toMatchObject({ color: colors.skyInk, fontSize: 15 });
      await fireEvent.press(screen.getByRole('button', { name: 'Mark all read' }));
      expect(onPress).toHaveBeenCalledTimes(1);
    });

    it('dim and ignore presses when disabled', async () => {
      const onPress = jest.fn();
      await renderThemed(inScreen({ title: 'Inbox', leading: { icon: 'chev-l', label: 'Back', onPress, disabled: true }, trailing: { label: 'Mark all read', onPress, disabled: true } }), { scheme });
      const back = screen.getByRole('button', { name: 'Back' });
      expect(back.props.accessibilityState).toMatchObject({ disabled: true });
      expect(iconInk('chev-l')).toBe(colors.muted.toUpperCase());
      expect(flat(screen.getByText('Mark all read').props.style).color).toBe(colors.muted);
      await fireEvent.press(back);
      expect(onPress).not.toHaveBeenCalled();
    });

    it('can be your own element', async () => {
      await renderThemed(
        inScreen({
          title: 'Detail',
          leading: <View testID="mine-leading" />,
          trailing: <Text>Edit</Text>,
        }),
        { scheme },
      );
      expect(screen.getByTestId('mine-leading')).toBeTruthy();
      expect(screen.getByText('Edit')).toBeTruthy();
    });

    it('can be left out', async () => {
      await renderThemed(inScreen({ title: 'Home', leading: null, trailing: false }), { scheme });
      expect(screen.queryByRole('button')).toBeNull();
    });
  });

  it('reports a bar height that includes the large title block, close to the real one before it is measured', async () => {
    await renderThemed(
      <SafeAreaProvider initialMetrics={PHONE}>
        <Screen navBar={<NavBar title="Approvals" subtitle="Today" largeTitle />} />
      </SafeAreaProvider>,
      { scheme },
    );
    // 59 + 46, then 6 + 39 + 4 + 20 + 16 for the title block with a subtitle.
    expect(flat(screen.getByTestId('screen-scroll').props.contentContainerStyle).paddingTop).toBe(59 + 46 + 85);
  });
});
