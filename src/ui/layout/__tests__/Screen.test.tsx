import React from 'react';
import { Text } from 'react-native';
import { act, fireEvent, screen } from '@testing-library/react-native';
import Animated from 'react-native-reanimated';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { SCHEMES, flat, renderThemed } from '@/ui/primitives/testing';

import { NavBar } from '../NavBar';
import { Screen, TAB_BAR_CLEARANCE, useScreenScroll, type ScreenScroll } from '../Screen';

const PHONE = { frame: { x: 0, y: 0, width: 393, height: 852 }, insets: { top: 59, bottom: 34, left: 0, right: 0 } };
const LANDSCAPE = { frame: { x: 0, y: 0, width: 852, height: 393 }, insets: { top: 0, bottom: 21, left: 59, right: 59 } };

function onPhone(ui: React.ReactElement, metrics = PHONE) {
  return <SafeAreaProvider initialMetrics={metrics}>{ui}</SafeAreaProvider>;
}

const scrollView = () => screen.getByTestId('screen-scroll');
const contentStyle = () => flat(scrollView().props.contentContainerStyle);

describe.each(SCHEMES)('Screen in %s', (scheme, colors) => {
  it('is the grouped-list background and fills its parent', async () => {
    await renderThemed(
      <Screen>
        <Text>Content</Text>
      </Screen>,
      { scheme },
    );
    expect(flat(screen.getByTestId('screen').props.style)).toMatchObject({ flex: 1, backgroundColor: colors.bg });
    expect(screen.getByText('Content')).toBeTruthy();
  });

  it('takes a style, for a different background', async () => {
    await renderThemed(<Screen style={{ backgroundColor: colors.card }} />, { scheme });
    expect(flat(screen.getByTestId('screen').props.style).backgroundColor).toBe(colors.card);
  });

  describe('safe areas', () => {
    it('pads the content by all four insets when there is no bar', async () => {
      await renderThemed(onPhone(<Screen />), { scheme });
      expect(contentStyle()).toMatchObject({ paddingTop: 59, paddingBottom: 34, paddingLeft: 0, paddingRight: 0 });
    });

    it('pads the sides in landscape', async () => {
      await renderThemed(onPhone(<Screen />, LANDSCAPE), { scheme });
      expect(contentStyle()).toMatchObject({ paddingLeft: 59, paddingRight: 59, paddingBottom: 21 });
    });

    it('leaves out the edges it is not given', async () => {
      await renderThemed(onPhone(<Screen edges={['bottom']} />), { scheme });
      expect(contentStyle()).toMatchObject({ paddingTop: 0, paddingBottom: 34 });
    });

    it('adds extra room under the content for the tab bar', async () => {
      expect(TAB_BAR_CLEARANCE).toBe(124);
      await renderThemed(onPhone(<Screen bottomInset={TAB_BAR_CLEARANCE} />), { scheme });
      expect(contentStyle().paddingBottom).toBe(34 + 124);
    });

    it('adds the padding of the content container style to its own, and keeps the rest of it', async () => {
      await renderThemed(onPhone(<Screen contentContainerStyle={{ paddingBottom: 5, gap: 9 }} />), { scheme });
      expect(contentStyle()).toMatchObject({ paddingBottom: 34 + 5, gap: 9, paddingTop: 59, paddingLeft: 0, paddingRight: 0 });
    });

    it('honours paddingHorizontal at the sides, in portrait and next to the landscape notch', async () => {
      await renderThemed(onPhone(<Screen contentContainerStyle={{ paddingHorizontal: 16 }} />), { scheme });
      expect(contentStyle()).toMatchObject({ paddingLeft: 16, paddingRight: 16, paddingTop: 59, paddingBottom: 34 });
      expect(contentStyle().paddingHorizontal).toBeUndefined();
      await screen.rerender(onPhone(<Screen contentContainerStyle={{ paddingHorizontal: 16 }} />, LANDSCAPE));
      expect(contentStyle()).toMatchObject({ paddingLeft: 59 + 16, paddingRight: 59 + 16, paddingTop: 0, paddingBottom: 21 });
    });

    it('honours padding on all four edges, in portrait and in landscape', async () => {
      await renderThemed(onPhone(<Screen contentContainerStyle={{ padding: 16 }} />), { scheme });
      expect(contentStyle()).toMatchObject({ paddingTop: 59 + 16, paddingBottom: 34 + 16, paddingLeft: 16, paddingRight: 16 });
      expect(contentStyle().padding).toBeUndefined();
      await screen.rerender(onPhone(<Screen contentContainerStyle={{ padding: 16 }} />, LANDSCAPE));
      expect(contentStyle()).toMatchObject({ paddingTop: 16, paddingBottom: 21 + 16, paddingLeft: 59 + 16, paddingRight: 59 + 16 });
    });

    it('lets a specific edge win over the axis and padding, as React Native does', async () => {
      await renderThemed(
        onPhone(<Screen contentContainerStyle={[{ padding: 4 }, { paddingVertical: 8, paddingLeft: 20 }]} />, LANDSCAPE),
        { scheme },
      );
      expect(contentStyle()).toMatchObject({ paddingTop: 8, paddingBottom: 21 + 8, paddingLeft: 59 + 20, paddingRight: 59 + 4 });
    });

    it('keeps a percentage padding as it is, since an inset cannot be added to it', async () => {
      await renderThemed(onPhone(<Screen contentContainerStyle={{ paddingHorizontal: '5%' }} />), { scheme });
      expect(contentStyle()).toMatchObject({ paddingLeft: '5%', paddingRight: '5%' });
    });

    it('adds the padding of a fixed layout the same way', async () => {
      await renderThemed(onPhone(<Screen scroll={false} contentContainerStyle={{ paddingHorizontal: 16 }} />, LANDSCAPE), { scheme });
      expect(flat(screen.getByTestId('screen-body').props.style)).toMatchObject({ paddingLeft: 75, paddingRight: 75, paddingBottom: 21 });
    });

    it('does not pad the top itself when there is a NavBar, which takes the top inset', async () => {
      await renderThemed(onPhone(<Screen navBar={<NavBar title="Home" />} />), { scheme });
      // 59 for the status bar plus the 46 pt bar.
      expect(contentStyle().paddingTop).toBe(105);
    });
  });

  describe('scrolling', () => {
    it('scrolls its content by default, without a scroll indicator', async () => {
      await renderThemed(
        <Screen>
          <Text>Content</Text>
        </Screen>,
        { scheme },
      );
      expect(scrollView().props.showsVerticalScrollIndicator).toBe(false);
      expect(scrollView().props.keyboardShouldPersistTaps).toBe('handled');
      expect(screen.queryByTestId('screen-body')).toBeNull();
    });

    it('lays the content out in a fixed box when scroll is off', async () => {
      await renderThemed(
        onPhone(
          <Screen scroll={false}>
            <Text>Fixed</Text>
          </Screen>,
        ),
        { scheme },
      );
      expect(screen.queryByTestId('screen-scroll')).toBeNull();
      expect(flat(screen.getByTestId('screen-body').props.style)).toMatchObject({ flex: 1, paddingTop: 59, paddingBottom: 34 });
      expect(screen.getByText('Fixed')).toBeTruthy();
    });

    it('has no pull to refresh without onRefresh', async () => {
      await renderThemed(<Screen />, { scheme });
      expect(scrollView().props.refreshControl).toBeUndefined();
    });
  });

  describe('pull to refresh', () => {
    const control = () => screen.getByTestId('screen-scroll').props.refreshControl as React.ReactElement<{
      refreshing: boolean;
      onRefresh: () => void;
      tintColor: string;
      colors: string[];
      progressBackgroundColor: string;
      progressViewOffset: number;
    }>;

    it('has a refresh control in the theme colours when it has onRefresh', async () => {
      await renderThemed(<Screen onRefresh={() => {}} />, { scheme });
      expect(control().props).toMatchObject({
        refreshing: false,
        tintColor: colors.muted,
        colors: [colors.skyInk],
        progressBackgroundColor: colors.card,
      });
    });

    it('calls onRefresh on a pull', async () => {
      const onRefresh = jest.fn();
      await renderThemed(<Screen onRefresh={onRefresh} />, { scheme });
      await act(async () => control().props.onRefresh());
      expect(onRefresh).toHaveBeenCalledTimes(1);
    });

    it('shows the spinner until the promise from onRefresh settles', async () => {
      let finish: () => void = () => {};
      const onRefresh = jest.fn(
        () =>
          new Promise<void>((resolve) => {
            finish = resolve;
          }),
      );
      await renderThemed(<Screen onRefresh={onRefresh} />, { scheme });
      await act(async () => control().props.onRefresh());
      expect(control().props.refreshing).toBe(true);
      await act(async () => finish());
      expect(control().props.refreshing).toBe(false);
    });

    it('stops the spinner when the promise is rejected', async () => {
      let fail: (reason: Error) => void = () => {};
      const onRefresh = () =>
        new Promise<void>((_resolve, reject) => {
          fail = reject;
        });
      await renderThemed(<Screen onRefresh={onRefresh} />, { scheme });
      await act(async () => control().props.onRefresh());
      expect(control().props.refreshing).toBe(true);
      await act(async () => fail(new Error('offline')));
      expect(control().props.refreshing).toBe(false);
    });

    it('does not touch the spinner after it is gone', async () => {
      let finish: () => void = () => {};
      const error = jest.spyOn(console, 'error').mockImplementation(() => {});
      await renderThemed(
        <Screen
          onRefresh={() =>
            new Promise<void>((resolve) => {
              finish = resolve;
            })
          }
        />,
        { scheme },
      );
      await act(async () => control().props.onRefresh());
      await screen.unmount();
      await act(async () => finish());
      expect(error).not.toHaveBeenCalled();
      error.mockRestore();
    });

    it('follows `refreshing` when the caller controls it', async () => {
      const onRefresh = jest.fn(() => Promise.resolve());
      await renderThemed(<Screen onRefresh={onRefresh} refreshing />, { scheme });
      expect(control().props.refreshing).toBe(true);
      await act(async () => control().props.onRefresh());
      await act(async () => {});
      // The caller's value wins: the promise does not turn it off.
      expect(control().props.refreshing).toBe(true);
      await screen.rerender(<Screen onRefresh={onRefresh} refreshing={false} />);
      expect(control().props.refreshing).toBe(false);
    });

    it('gives the refresh control the bar height as its offset, so Android starts the spinner below the bar', async () => {
      await renderThemed(onPhone(<Screen onRefresh={() => {}} navBar={<NavBar title="Home" />} />), { scheme });
      expect(control().props.progressViewOffset).toBe(105);
    });
  });

  describe('the NavBar slot', () => {
    it('draws the bar before the content, so a screen reader reads it first', async () => {
      await renderThemed(
        <Screen navBar={<NavBar title="Home" testID="bar" />}>
          <Text>Content</Text>
        </Screen>,
        { scheme },
      );
      const children = screen.getByTestId('screen').children as { props: { testID?: string } }[];
      expect(children[0].props.testID).toBe('bar');
      expect(children[1].props.testID).toBe('screen-scroll');
    });

    it('pads the content by the height the bar reports, and follows when the bar is measured', async () => {
      await renderThemed(onPhone(<Screen navBar={<NavBar title="Approvals" largeTitle />} />), { scheme });
      // Estimate before measuring: 59 + 46 + the title block (6 + 39 + 16).
      expect(contentStyle().paddingTop).toBe(59 + 46 + 61);
      await fireEvent(screen.getByTestId('nav-bar'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 393, height: 188 } } });
      expect(contentStyle().paddingTop).toBe(188);
    });

    it('goes back to the safe-area padding when the bar is removed', async () => {
      await renderThemed(onPhone(<Screen navBar={<NavBar title="Home" />} />), { scheme });
      expect(contentStyle().paddingTop).toBe(105);
      await screen.rerender(onPhone(<Screen />));
      expect(contentStyle().paddingTop).toBe(59);
    });
  });

  describe('a list that scrolls by itself (scroll="list")', () => {
    const ROWS = ['One', 'Two', 'Three'];
    let seen: ScreenScroll | null = null;
    function List() {
      const scroll = useScreenScroll()!;
      seen = scroll;
      return (
        <Animated.FlatList
          testID="list"
          data={ROWS}
          keyExtractor={(item) => item}
          renderItem={({ item }) => <Text>{item}</Text>}
          onScroll={scroll.scrollHandler}
          scrollEventThrottle={16}
          contentContainerStyle={{ paddingTop: scroll.contentInset.top, paddingBottom: scroll.contentInset.bottom }}
        />
      );
    }
    beforeEach(() => {
      seen = null;
    });

    it('pads only the sides of the body, so the list runs under the bar and the tab bar', async () => {
      await renderThemed(
        onPhone(
          <Screen scroll="list" navBar={<NavBar title="Inbox" />} bottomInset={TAB_BAR_CLEARANCE}>
            <List />
          </Screen>,
          LANDSCAPE,
        ),
        { scheme },
      );
      expect(screen.queryByTestId('screen-scroll')).toBeNull();
      expect(flat(screen.getByTestId('screen-body').props.style)).toMatchObject({
        flex: 1,
        paddingTop: 0,
        paddingBottom: 0,
        paddingLeft: 59,
        paddingRight: 59,
      });
      expect(screen.getByText('Three')).toBeTruthy();
    });

    it('gives the list the bar height and the bottom room to pad its own content by', async () => {
      await renderThemed(
        onPhone(
          <Screen scroll="list" navBar={<NavBar title="Inbox" />} bottomInset={TAB_BAR_CLEARANCE}>
            <List />
          </Screen>,
        ),
        { scheme },
      );
      expect(flat(screen.getByTestId('screen-body').props.style)).toMatchObject({ paddingTop: 0, paddingBottom: 0 });
      expect(seen!.navHeight).toBe(105);
      expect(seen!.contentInset).toEqual({ top: 105, bottom: 34 + 124 });
      expect(flat(screen.getByTestId('list').props.contentContainerStyle)).toMatchObject({ paddingTop: 105, paddingBottom: 158 });
    });

    it('gives the top safe area as the top room without a bar, and follows the edges', async () => {
      await renderThemed(
        onPhone(
          <Screen scroll="list" edges={['top']}>
            <List />
          </Screen>,
        ),
        { scheme },
      );
      expect(seen!.navHeight).toBe(0);
      expect(seen!.contentInset).toEqual({ top: 59, bottom: 0 });
    });

    it('lets the NavBar follow the list as it scrolls', async () => {
      await renderThemed(
        onPhone(
          <Screen scroll="list" navBar={<NavBar title="Inbox" />}>
            <List />
          </Screen>,
        ),
        { scheme },
      );
      await fireEvent.scroll(screen.getByTestId('list'), { nativeEvent: { contentOffset: { y: 90 } } });
      expect(seen!.scrollY.value).toBe(90);
    });
  });

  describe('useScreenScroll', () => {
    it('gives the scroll position, the handler, the bar height and the room the Screen has already padded', async () => {
      let seen: ScreenScroll | null = null;
      function Probe() {
        seen = useScreenScroll();
        return <Text>Probe</Text>;
      }
      await renderThemed(onPhone(<Screen scroll={false} navBar={<NavBar title="Home" />}><Probe /></Screen>), { scheme });
      expect(seen).not.toBeNull();
      expect(seen!.scrollY.value).toBe(0);
      expect(seen!.navHeight).toBe(105);
      expect(seen!.contentInset).toEqual({ top: 105, bottom: 34 });
      expect(seen!.scrollHandler).toBeDefined();
      // A fixed layout is padded by the Screen itself.
      expect(flat(screen.getByTestId('screen-body').props.style)).toMatchObject({ paddingTop: 105, paddingBottom: 34 });
    });

    it('is null outside a Screen', async () => {
      let seen: ScreenScroll | null | undefined;
      function Probe() {
        seen = useScreenScroll();
        return null;
      }
      await renderThemed(<Probe />, { scheme });
      expect(seen).toBeNull();
    });

    it('moves scrollY when the content scrolls', async () => {
      let seen: ScreenScroll | null = null;
      function Probe() {
        seen = useScreenScroll();
        return null;
      }
      await renderThemed(
        <Screen>
          <Probe />
        </Screen>,
        { scheme },
      );
      await fireEvent.scroll(scrollView(), { nativeEvent: { contentOffset: { y: 120 } } });
      expect(seen!.scrollY.value).toBe(120);
    });
  });
});
