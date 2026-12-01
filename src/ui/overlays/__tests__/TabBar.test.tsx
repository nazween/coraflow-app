import React, { createRef } from 'react';
import { Dimensions } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { getAnimatedStyle } from 'react-native-reanimated';
import type { BottomTabBarProps } from 'expo-router/tabs';

import { ThemeProvider, duration } from '@/ui/theme';
import { SCHEMES, flat, renderThemed, themed } from '@/ui/primitives/testing';

import { TAB_BAR_HEIGHT, TAB_BAR_SIDE, tabBarBottom, tabBarClearance } from '../metrics';
import { TabBar, TabBarView, activeIconFor, labelsFit, tabSpokenLabel, type TabBarProps, type TabBarTab } from '../TabBar';
import { emitScrollToTop, onScrollToTop, useScrollToTopOnTabPress } from '../tabBarEvents';

const TABS: TabBarTab[] = [
  { key: 'home', label: 'Home', icon: 'home' },
  { key: 'feed', label: 'Feed', icon: 'feed' },
  { key: 'apps', label: 'Apps', icon: 'apps' },
  { key: 'inbox', label: 'Inbox', icon: 'inbox', badge: 4 },
  { key: 'me', label: 'Me', icon: 'me' },
];

beforeEach(() => jest.useFakeTimers());
afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

const settle = (ms: number) =>
  act(async () => {
    jest.advanceTimersByTime(ms);
  });

/** Gives the bar the width of a 393 pt phone less its 14 pt side margins. */
async function layoutBar(width = 365) {
  await fireEvent(screen.getByTestId('tab-bar'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width, height: 66 } } });
}

const lensX = () => (getAnimatedStyle(screen.getByTestId('tab-bar-lens', { includeHiddenElements: true })).transform as { translateX: number }[])[0].translateX;

/** Makes useWindowDimensions report a phone of this width and text scale. */
function phone(width: number, fontScale: number) {
  jest.spyOn(Dimensions, 'get').mockReturnValue({ width, height: 852, scale: 3, fontScale });
}

describe('pure helpers', () => {
  it('uses the filled icon for the current tab where the icon set has one, and the same icon where it has not', () => {
    expect(activeIconFor('home')).toBe('home-f');
    expect(activeIconFor('inbox')).toBe('inbox-f');
    expect(activeIconFor('bell')).toBe('bell');
  });

  it('says the label, and the count when there is one, for a screen reader', () => {
    expect(tabSpokenLabel({ label: 'Inbox' })).toBe('Inbox');
    expect(tabSpokenLabel({ label: 'Inbox', badge: 4 })).toBe('Inbox, 4 new');
    expect(tabSpokenLabel({ label: 'Inbox', badge: 0 })).toBe('Inbox');
    expect(tabSpokenLabel({ label: 'Inbox', badge: 250 })).toBe('Inbox, more than 99 new');
    expect(tabSpokenLabel({ label: 'Me', accessibilityLabel: 'Your profile' })).toBe('Your profile');
  });

  it('says whether the longest label fits its tab at the text size, capped at 1.6 times', () => {
    // Inbox at 13 pt: 5 glyphs of about 7.8 pt = 39 pt.
    expect(labelsFit(['Home', 'Inbox'], 71, 1, 13)).toBe(true);
    expect(labelsFit(['Home', 'Inbox'], 40, 1, 13)).toBe(false);
    // The text size stops counting at 1.6: 5 x 20.8 x 0.6 = 62.4 pt.
    expect(labelsFit(['Inbox'], 71, 3.1, 13)).toBe(true);
    expect(labelsFit(['Inbox'], 71, 1.6, 13)).toBe(true);
    expect(labelsFit(['Inbox'], 60, 3.1, 13)).toBe(false);
    // Before the bar has a width, or with no labels, nothing is hidden.
    expect(labelsFit(['Inbox'], 0, 3, 13)).toBe(true);
    expect(labelsFit([], 50, 3, 13)).toBe(true);
  });

  it('keeps the bar clear of the home indicator, and tells screens how far to pad', () => {
    expect(tabBarBottom(0)).toBe(22);
    expect(tabBarBottom(34)).toBe(22);
    expect(tabBarBottom(48)).toBe(36);
    expect(tabBarClearance(34)).toBe(22 + 66 + 16);
  });
});

describe.each(SCHEMES)('TabBarView in %s', (scheme, colors) => {
  it('is a 66 pt glass pill, 14 pt in from the sides, with five tabs in a tab list', async () => {
    await renderThemed(<TabBarView tabs={TABS} activeKey="home" onTabPress={jest.fn()} />, { scheme });
    const bar = screen.getByTestId('tab-bar');
    expect(bar.props.accessibilityRole).toBe('tablist');
    expect(flat(bar.props.style)).toMatchObject({
      position: 'absolute',
      left: TAB_BAR_SIDE,
      right: TAB_BAR_SIDE,
      height: TAB_BAR_HEIGHT,
      bottom: 22,
      borderRadius: 33,
    });
    expect(screen.getAllByRole('tab')).toHaveLength(5);
  });

  it('marks the current tab as selected and draws its filled icon in lagoon, the others in muted', async () => {
    await renderThemed(<TabBarView tabs={TABS} activeKey="feed" onTabPress={jest.fn()} />, { scheme });
    const tabs = screen.getAllByRole('tab');
    expect(tabs.map((tab) => tab.props.accessibilityState.selected)).toEqual([false, true, false, false, false]);
    expect(screen.getByTestId('icon-feed-f', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getByTestId('icon-home', { includeHiddenElements: true })).toBeTruthy();
    expect(flat(screen.getByText('Feed').props.style).color).toBe(colors.lagoon);
    expect(flat(screen.getByText('Home').props.style).color).toBe(colors.muted);
  });

  it('shows a badge on the Inbox corner only, and says the count to a screen reader', async () => {
    await renderThemed(<TabBarView tabs={TABS} activeKey="home" onTabPress={jest.fn()} />, { scheme });
    expect(screen.getAllByTestId(/-badge$/)).toHaveLength(1);
    expect(screen.getByText('4')).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Inbox, 4 new' })).toBeTruthy();
    expect(flat(screen.getByTestId('tab-inbox-badge').props.style)).toMatchObject({ position: 'absolute', top: 2 });
  });

  it('shows no badge at 0', async () => {
    await renderThemed(
      <TabBarView tabs={TABS.map((tab) => (tab.key === 'inbox' ? { ...tab, badge: 0 } : tab))} activeKey="home" onTabPress={jest.fn()} />,
      { scheme },
    );
    expect(screen.queryAllByTestId(/-badge$/)).toHaveLength(0);
    expect(screen.getByRole('tab', { name: 'Inbox' })).toBeTruthy();
  });

  it('presses another tab: onTabPress with its key, and nothing else', async () => {
    const onTabPress = jest.fn();
    const onActiveTabPress = jest.fn();
    const scroll = jest.fn();
    const stop = onScrollToTop('apps', scroll);
    await renderThemed(<TabBarView tabs={TABS} activeKey="home" onTabPress={onTabPress} onActiveTabPress={onActiveTabPress} />, { scheme });
    await fireEvent.press(screen.getByRole('tab', { name: 'Apps' }));
    expect(onTabPress).toHaveBeenCalledWith('apps');
    expect(onActiveTabPress).not.toHaveBeenCalled();
    expect(scroll).not.toHaveBeenCalled();
    stop();
  });

  it('presses the current tab again: sends "scroll to top" for that tab and onActiveTabPress, but does not change tab', async () => {
    const onTabPress = jest.fn();
    const onActiveTabPress = jest.fn();
    const homeScroll = jest.fn();
    const feedScroll = jest.fn();
    const stops = [onScrollToTop('home', homeScroll), onScrollToTop('feed', feedScroll)];
    await renderThemed(<TabBarView tabs={TABS} activeKey="home" onTabPress={onTabPress} onActiveTabPress={onActiveTabPress} />, { scheme });
    await fireEvent.press(screen.getByRole('tab', { name: 'Home' }));
    expect(homeScroll).toHaveBeenCalledTimes(1);
    expect(feedScroll).not.toHaveBeenCalled();
    expect(onActiveTabPress).toHaveBeenCalledWith('home');
    expect(onTabPress).not.toHaveBeenCalled();
    stops.forEach((stop) => stop());
  });

  it('reports a long press', async () => {
    const onTabLongPress = jest.fn();
    await renderThemed(<TabBarView tabs={TABS} activeKey="home" onTabPress={jest.fn()} onTabLongPress={onTabLongPress} />, { scheme });
    await fireEvent(screen.getByRole('tab', { name: 'Me' }), 'longPress');
    expect(onTabLongPress).toHaveBeenCalledWith('me');
  });

  it('hands out a 44 pt tap target for every tab', async () => {
    await renderThemed(<TabBarView tabs={TABS} activeKey="home" onTabPress={jest.fn()} />, { scheme });
    for (const tab of screen.getAllByRole('tab')) expect(flat(tab.props.style).minHeight).toBe(44);
  });

  it('floats higher by the bottom inset, or where it is told to', async () => {
    await renderThemed(<TabBarView tabs={TABS} activeKey="home" onTabPress={jest.fn()} bottom={50} />, { scheme });
    expect(flat(screen.getByTestId('tab-bar').props.style).bottom).toBe(50);
  });

  it('draws a lens under the current tab: a lagoon wash at 8 percent, 28 pt radius, one tab wide', async () => {
    await renderThemed(<TabBarView tabs={TABS} activeKey="home" onTabPress={jest.fn()} />, { scheme });
    await layoutBar(365);
    const lens = flat(screen.getByTestId('tab-bar-lens', { includeHiddenElements: true }).props.style);
    expect(lens).toMatchObject({ width: 71, borderRadius: 28, top: 5, bottom: 5, left: 5 });
    expect(lens.backgroundColor).toMatch(/^rgba\(\d+,\d+,\d+,0\.08\)$/);
  });
});

describe('the lens follows the current tab', () => {
  const tree = (activeKey: string, reduceMotion = false) => (
    <ThemeProvider scheme="light" reduceMotion={reduceMotion} reduceTransparency={false}>
      <TabBarView tabs={TABS} activeKey={activeKey} onTabPress={jest.fn()} />
    </ThemeProvider>
  );

  it('starts under the current tab without sliding, then slides to the next in 340 ms', async () => {
    const view = await render(tree('home'));
    await layoutBar(365);
    await settle(10);
    expect(lensX()).toBe(0);
    await view.rerender(tree('inbox'));
    await settle(duration.standard / 2);
    const midway = lensX();
    expect(midway).toBeGreaterThan(0);
    expect(midway).toBeLessThan(3 * 71);
    await settle(duration.standard);
    expect(lensX()).toBeCloseTo(3 * 71, 3);
    await view.rerender(tree('feed'));
    await settle(duration.standard + 50);
    expect(lensX()).toBeCloseTo(71, 3);
  });

  it('opens on a tab other than the first without sliding in', async () => {
    await render(tree('me'));
    await layoutBar(365);
    await settle(10);
    expect(lensX()).toBeCloseTo(4 * 71, 3);
  });

  it('jumps under Reduce Motion', async () => {
    const view = await render(tree('home', true));
    await layoutBar(365);
    await settle(10);
    await view.rerender(tree('apps', true));
    await settle(1);
    expect(lensX()).toBeCloseTo(2 * 71, 3);
  });

  it('blooms behind a pressed tab, and not under Reduce Motion', async () => {
    await render(tree('home'));
    const bloom = () => getAnimatedStyle(screen.getByTestId('tab-feed-bloom', { includeHiddenElements: true })) as { opacity: number };
    expect(bloom().opacity).toBe(0);
    await fireEvent.press(screen.getByRole('tab', { name: 'Feed' }));
    await settle(duration.morph / 3);
    expect(bloom().opacity).toBeGreaterThan(0);
    await settle(duration.morph);
    expect(bloom().opacity).toBeCloseTo(0, 3);
  });

  it('does not bloom under Reduce Motion', async () => {
    await render(tree('home', true));
    await fireEvent.press(screen.getByRole('tab', { name: 'Feed' }));
    await settle(duration.morph / 3);
    expect(getAnimatedStyle(screen.getByTestId('tab-feed-bloom', { includeHiddenElements: true })).opacity).toBe(0);
  });
});

describe('labels at large text sizes', () => {
  it('shows the labels on a normal phone at the largest supported text size', async () => {
    phone(393, 3.1);
    await renderThemed(<TabBarView tabs={TABS} activeKey="home" onTabPress={jest.fn()} />);
    await layoutBar(365);
    for (const tab of TABS) expect(screen.getByText(tab.label)).toBeTruthy();
  });

  it('hides every label together on a narrow phone at a large text size, and the icons and accessibility labels stay', async () => {
    phone(320, 2);
    await renderThemed(<TabBarView tabs={TABS} activeKey="home" onTabPress={jest.fn()} />);
    await layoutBar(292);
    for (const tab of TABS) expect(screen.queryByText(tab.label)).toBeNull();
    expect(screen.getAllByRole('tab')).toHaveLength(5);
    expect(screen.getByRole('tab', { name: 'Inbox, 4 new' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Home' })).toBeTruthy();
    expect(screen.getByTestId('icon-home-f', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getByTestId('icon-me', { includeHiddenElements: true })).toBeTruthy();
  });

  it('shows them again at the normal text size on the same narrow phone', async () => {
    phone(320, 1);
    await renderThemed(<TabBarView tabs={TABS} activeKey="home" onTabPress={jest.fn()} />);
    await layoutBar(292);
    expect(screen.getByText('Inbox')).toBeTruthy();
  });

  it('never clips a label to a fixed height', async () => {
    phone(393, 1);
    await renderThemed(<TabBarView tabs={TABS} activeKey="home" onTabPress={jest.fn()} />);
    await layoutBar(365);
    const label = screen.getByText('Home');
    expect(label.props.maxFontSizeMultiplier).toBe(1.6);
    expect(flat(label.props.style).height).toBeUndefined();
  });
});

// ------------------------------------------------------------------------------------------------ expo-router

function routerProps(index: number, overrides: Partial<Record<string, Record<string, unknown>>> = {}) {
  const names = ['home', 'feed', 'apps', 'inbox', 'me'];
  const routes = names.map((name) => ({ key: `${name}-key`, name, params: name === 'apps' ? { q: '1' } : undefined }));
  const descriptors = Object.fromEntries(
    routes.map((route) => [
      route.key,
      {
        options: {
          title: route.name.charAt(0).toUpperCase() + route.name.slice(1),
          ...(overrides[route.name] ?? {}),
        },
      },
    ]),
  );
  const navigation = {
    emit: jest.fn((_event: unknown) => ({ defaultPrevented: false })),
    navigate: jest.fn(),
  };
  const props: TabBarProps = { state: { index, routes }, descriptors, navigation };
  return { props, navigation };
}

describe('TabBar for expo-router', () => {
  it('fits what the navigator passes as `tabBar` (a type check, and a render)', async () => {
    // BottomTabBarProps is React Navigation's own type; this fails to compile if TabBar stops accepting it.
    const render = (navigatorProps: BottomTabBarProps) => <TabBar {...navigatorProps} />;
    expect(typeof render).toBe('function');
  });

  it('draws a tab for each route, labelled from the options', async () => {
    const { props } = routerProps(0, { inbox: { tabBarBadge: 3 }, me: { tabBarLabel: 'You', tabBarAccessibilityLabel: 'Your profile' } });
    await renderThemed(<TabBar {...props} />);
    expect(screen.getAllByRole('tab')).toHaveLength(5);
    expect(screen.getByText('Home')).toBeTruthy();
    expect(screen.getByText('You')).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Your profile' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Inbox, 3 new' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Home' }).props.accessibilityState.selected).toBe(true);
  });

  it('reads a badge given as a string, and ignores one that is not a number', async () => {
    const { props } = routerProps(0, { inbox: { tabBarBadge: '12' }, feed: { tabBarBadge: 'new' } });
    await renderThemed(<TabBar {...props} />);
    expect(screen.getByRole('tab', { name: 'Inbox, 12 new' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Feed' })).toBeTruthy();
  });

  it('navigates to a tab that is pressed, after sending tabPress', async () => {
    const { props, navigation } = routerProps(0);
    await renderThemed(<TabBar {...props} />);
    await fireEvent.press(screen.getByRole('tab', { name: 'Apps' }));
    expect(navigation.emit).toHaveBeenCalledWith({ type: 'tabPress', target: 'apps-key', canPreventDefault: true });
    expect(navigation.navigate).toHaveBeenCalledWith('apps', { q: '1' });
  });

  it('does not navigate when a screen cancels tabPress', async () => {
    const { props, navigation } = routerProps(0);
    navigation.emit.mockReturnValue({ defaultPrevented: true });
    await renderThemed(<TabBar {...props} />);
    await fireEvent.press(screen.getByRole('tab', { name: 'Feed' }));
    expect(navigation.navigate).not.toHaveBeenCalled();
  });

  it('re-tapping the current tab does not navigate, sends tabPress for the navigator and emits "scroll to top"', async () => {
    const { props, navigation } = routerProps(3);
    const scroll = jest.fn();
    const stop = onScrollToTop('inbox', scroll);
    await renderThemed(<TabBar {...props} />);
    await fireEvent.press(screen.getByRole('tab', { name: 'Inbox' }));
    expect(navigation.navigate).not.toHaveBeenCalled();
    expect(navigation.emit).toHaveBeenCalledWith({ type: 'tabPress', target: 'inbox-key', canPreventDefault: true });
    expect(scroll).toHaveBeenCalledTimes(1);
    stop();
  });

  it('sends tabLongPress', async () => {
    const { props, navigation } = routerProps(0);
    await renderThemed(<TabBar {...props} />);
    await fireEvent(screen.getByRole('tab', { name: 'Me' }), 'longPress');
    expect(navigation.emit).toHaveBeenCalledWith({ type: 'tabLongPress', target: 'me-key' });
  });

  it('draws a dashed circle for a route it has no icon for, and survives an empty route list', async () => {
    const { props } = routerProps(0);
    const odd: TabBarProps = {
      ...props,
      state: { index: 0, routes: [{ key: 'x-key', name: 'extra' }] },
      descriptors: { 'x-key': { options: {} } },
    };
    await renderThemed(<TabBar {...odd} />);
    expect(screen.getByText('extra')).toBeTruthy();
    expect(screen.getByTestId('icon-circle-dash', { includeHiddenElements: true })).toBeTruthy();
    await screen.unmount();
    await renderThemed(<TabBar {...props} state={{ index: 0, routes: [] }} />);
    expect(screen.queryAllByRole('tab')).toHaveLength(0);
  });
});

describe('scroll to top', () => {
  it('delivers to listeners of that tab only, and stops after unsubscribing', () => {
    const home = jest.fn();
    const feed = jest.fn();
    const stopHome = onScrollToTop('home', home);
    const stopFeed = onScrollToTop('feed', feed);
    emitScrollToTop('home');
    expect(home).toHaveBeenCalledTimes(1);
    expect(feed).not.toHaveBeenCalled();
    stopHome();
    emitScrollToTop('home');
    expect(home).toHaveBeenCalledTimes(1);
    stopFeed();
    emitScrollToTop('nothing-listens');
  });

  it('lets two screens listen to one tab, and a listener may stop another', () => {
    const a = jest.fn();
    const b = jest.fn();
    const stopB = onScrollToTop('home', b);
    onScrollToTop('home', () => {
      a();
      stopB();
    });
    emitScrollToTop('home');
    expect(a).toHaveBeenCalledTimes(1);
    onScrollToTop('home', jest.fn())();
  });

  function Scrolling({ scroller, tab = 'home' }: { scroller: object; tab?: string }) {
    const ref = createRef<never>();
    (ref as { current: unknown }).current = scroller;
    useScrollToTopOnTabPress(tab, ref);
    return null;
  }

  it('sends a ScrollView to y 0 with an animation, a FlatList to offset 0, and a FlashList to its top', async () => {
    const scrollView = { scrollTo: jest.fn() };
    const list = { scrollToOffset: jest.fn() };
    const flash = { scrollToTop: jest.fn() };
    await renderThemed(
      <>
        <Scrolling scroller={scrollView} tab="home" />
        <Scrolling scroller={list} tab="feed" />
        <Scrolling scroller={flash} tab="me" />
      </>,
    );
    emitScrollToTop('home');
    emitScrollToTop('feed');
    emitScrollToTop('me');
    expect(scrollView.scrollTo).toHaveBeenCalledWith({ x: 0, y: 0, animated: true });
    expect(list.scrollToOffset).toHaveBeenCalledWith({ offset: 0, animated: true });
    expect(flash.scrollToTop).toHaveBeenCalledTimes(1);
  });

  it('scrolls without an animation under Reduce Motion, and stops listening when its screen goes', async () => {
    const scrollView = { scrollTo: jest.fn() };
    const view = await render(themed(<Scrolling scroller={scrollView} />, { reduceMotion: true }));
    emitScrollToTop('home');
    expect(scrollView.scrollTo).toHaveBeenCalledWith({ x: 0, y: 0, animated: false });
    await view.unmount();
    emitScrollToTop('home');
    expect(scrollView.scrollTo).toHaveBeenCalledTimes(1);
  });
});
