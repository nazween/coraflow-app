import React from 'react';
import { Text } from 'react-native';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { getAnimatedStyle } from 'react-native-reanimated';

import { iconElement } from '@/ui/display/testing';
import { SCHEMES, flat, renderThemed, setSystemReduceMotion } from '@/ui/primitives/testing';
import { duration } from '@/ui/theme';

import { FOOTER_ROOM, MODAL_DETAIL_SCREEN_OPTIONS, ModalDetail } from '../ModalDetail';

beforeEach(() => jest.useFakeTimers());
afterEach(() => {
  setSystemReduceMotion(false);
  jest.useRealTimers();
});

const advance = (ms: number) =>
  act(async () => {
    jest.advanceTimersByTime(ms);
  });

const root = () => getAnimatedStyle(screen.getByTestId('modal-detail'));
const scale = () => (root().transform as { scale: number }[])[0].scale;

describe.each(SCHEMES)('ModalDetail in %s', (scheme, colors) => {
  it('has a solid bar with the title in the middle and a Close button that is an x, not a chevron', async () => {
    const onClose = jest.fn();
    await renderThemed(
      <ModalDetail title="Exit pass" onClose={onClose} animateIn={false} closeLabel="Close exit pass">
        <Text>Detail</Text>
      </ModalDetail>,
      { scheme },
    );

    expect(screen.getByRole('header', { name: 'Exit pass' })).toBeTruthy();
    expect(flat(screen.getByTestId('modal-detail-bar').props.style).backgroundColor).toBe(colors.bg);
    expect(iconElement('x')).toBeTruthy();
    expect(screen.queryByTestId('icon-chev-l', { includeHiddenElements: true })).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Close exit pass' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('is a page-coloured screen with its content in a scroll area', async () => {
    await renderThemed(
      <ModalDetail title="Exit pass" onClose={jest.fn()} animateIn={false}>
        <Text>Detail</Text>
      </ModalDetail>,
      { scheme },
    );
    expect(flat(screen.getByTestId('modal-detail').props.style).backgroundColor).toBe(colors.bg);
    expect(screen.getByTestId('modal-detail-scroll')).toBeTruthy();
    expect(screen.getByText('Detail')).toBeTruthy();
  });

  it('leaves 140 pt under the content for a floating footer, and draws the footer', async () => {
    await renderThemed(
      <ModalDetail title="Exit pass" onClose={jest.fn()} animateIn={false} footer={<Text>The footer</Text>}>
        <Text>Detail</Text>
      </ModalDetail>,
      { scheme },
    );
    expect(screen.getByText('The footer')).toBeTruthy();
    expect(FOOTER_ROOM).toBe(140);
    expect(flat(screen.getByTestId('modal-detail-scroll').props.contentContainerStyle).paddingBottom).toBe(140);
  });

  it('takes the footer room from the caller when it is given', async () => {
    await renderThemed(
      <ModalDetail title="Exit pass" onClose={jest.fn()} animateIn={false} footer={<Text>F</Text>} footerRoom={96}>
        <Text>Detail</Text>
      </ModalDetail>,
      { scheme },
    );
    expect(flat(screen.getByTestId('modal-detail-scroll').props.contentContainerStyle).paddingBottom).toBe(96);
  });

  it('pads by the bottom safe area, not 140, when there is no footer', async () => {
    await renderThemed(
      <ModalDetail title="Exit pass" onClose={jest.fn()} animateIn={false}>
        <Text>Detail</Text>
      </ModalDetail>,
      { scheme },
    );
    expect(flat(screen.getByTestId('modal-detail-scroll').props.contentContainerStyle).paddingBottom).not.toBe(140);
  });

  it('has pull to refresh only when it is given a refresh function', async () => {
    await renderThemed(
      <ModalDetail title="Exit pass" onClose={jest.fn()} animateIn={false}>
        <Text>Detail</Text>
      </ModalDetail>,
      { scheme },
    );
    expect(screen.getByTestId('modal-detail-scroll').props.refreshControl).toBeUndefined();
    await screen.unmount();

    const refresh = jest.fn(async () => undefined);
    await renderThemed(
      <ModalDetail title="Exit pass" onClose={jest.fn()} animateIn={false} onRefresh={refresh}>
        <Text>Detail</Text>
      </ModalDetail>,
      { scheme },
    );
    await act(async () => {
      screen.getByTestId('modal-detail-scroll').props.refreshControl.props.onRefresh();
    });
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('zooms in from 0.97 to full size in 340 ms while it fades in', async () => {
    await renderThemed(
      <ModalDetail title="Exit pass" onClose={jest.fn()}>
        <Text>Detail</Text>
      </ModalDetail>,
      { scheme },
    );
    expect(scale()).toBeCloseTo(0.97, 2);
    expect(root().opacity).toBe(0);

    await advance(120);
    expect(scale()).toBeGreaterThan(0.97);
    expect(scale()).toBeLessThan(1);

    await advance(duration.standard);
    expect(duration.standard).toBe(340);
    expect(scale()).toBe(1);
    expect(root().opacity).toBe(1);
  });

  it('only fades under Reduce Motion: no scale at any time', async () => {
    setSystemReduceMotion(true);
    await renderThemed(
      <ModalDetail title="Exit pass" onClose={jest.fn()}>
        <Text>Detail</Text>
      </ModalDetail>,
      { scheme, reduceMotion: true },
    );
    expect(scale()).toBe(1);
    expect(root().opacity as number).toBeLessThan(1);
    await advance(100);
    expect(scale()).toBe(1);
    await advance(duration.fade);
    expect(root().opacity).toBe(1);
  });
});

describe('the route options', () => {
  it('make a full-screen modal with no navigator header, faded in by the router', () => {
    expect(MODAL_DETAIL_SCREEN_OPTIONS).toEqual({ headerShown: false, presentation: 'fullScreenModal', animation: 'fade' });
  });
});
