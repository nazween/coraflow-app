/**
 * The swipe row on its own: what a pull does (left, right, too short, a direction with no action), the strip's label at the
 * point of commit (review H6), the accessible actions, Reduce Motion, and the type icons.
 */
import React from 'react';
import { Text as NativeText } from 'react-native';
import { act, fireEvent, screen } from '@testing-library/react-native';
import * as Haptics from 'expo-haptics';
import { getByGestureTestId } from 'react-native-gesture-handler/jest-utils';
import { getAnimatedStyle } from 'react-native-reanimated';

import { flat, renderThemed, setSystemReduceMotion } from '@/ui/primitives/testing';

import { ACTION_WIDTH, COMMIT_DISTANCE, MAX_TRAVEL, SwipeRow, travelFor, type SwipeAction } from '../components/SwipeRow';

beforeEach(() => jest.useFakeTimers());
afterEach(() => {
  setSystemReduceMotion(false);
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const hidden = { includeHiddenElements: true } as const;

const read = (onCommit: () => void): SwipeAction => ({ name: 'markRead', label: 'Read', accessibilityLabel: 'Mark read', icon: 'envopen', tone: 'sky', onCommit });
const open = (onCommit: () => void): SwipeAction => ({ name: 'open', label: 'Open', accessibilityLabel: 'Open', icon: 'arrow-r', tone: 'teal', onCommit });

type Handlers = { onUpdate: (event: object) => void; onFinalize: (event: object, success: boolean) => void };
const handlers = () => (getByGestureTestId('notification-swipe-1') as unknown as { handlers: Handlers }).handlers;

/** Moves the finger to `x` points from where it landed (negative is left). */
const drag = (x: number) =>
  act(async () => {
    handlers().onUpdate({ translationX: x });
    jest.advanceTimersByTime(0);
  });
/** Lifts the finger at `x`. `success` false is a touch the system took away. */
const lift = (x: number, success = true) =>
  act(async () => {
    handlers().onFinalize({ translationX: x }, success);
    jest.advanceTimersByTime(0);
  });

const travel = () => {
  const style = getAnimatedStyle(screen.getByTestId('swipe-row-content', hidden)) as { transform: { translateX?: number }[]; opacity: number };
  return { x: style.transform.find((entry) => 'translateX' in entry)?.translateX, opacity: style.opacity };
};

interface Props {
  left?: SwipeAction;
  right?: SwipeAction;
  onPress?: () => void;
  reduceMotion?: boolean;
}

async function render({ left, right, onPress = jest.fn(), reduceMotion = false }: Props) {
  await renderThemed(
    <SwipeRow id="1" onSwipeLeft={left} onSwipeRight={right} onPress={onPress} accessibilityLabel="Test row, 5 min ago, Unread">
      <NativeText>Row body</NativeText>
    </SwipeRow>,
    { reduceMotion },
  );
  return onPress;
}

describe('travel', () => {
  it('follows the finger one to one up to the commit point, then with resistance, and stops at the maximum', () => {
    expect(travelFor(30)).toBe(30);
    expect(travelFor(COMMIT_DISTANCE)).toBe(COMMIT_DISTANCE);
    expect(travelFor(COMMIT_DISTANCE + 20)).toBeGreaterThan(COMMIT_DISTANCE);
    expect(travelFor(COMMIT_DISTANCE + 20)).toBeLessThan(COMMIT_DISTANCE + 20);
    expect(travelFor(1000)).toBe(MAX_TRAVEL);
  });

  it('moves the row with the finger, to the left and to the right', async () => {
    await render({ left: read(jest.fn()), right: open(jest.fn()) });

    await drag(-40);
    expect(travel().x).toBe(-40);
    await drag(60);
    expect(travel().x).toBe(60);
  });

  it('does not move the row in a direction that has no action', async () => {
    await render({ right: open(jest.fn()) });

    await drag(-70);
    expect(travel().x).toBe(0);
    await drag(70);
    expect(travel().x).toBe(70);
  });
});

describe('committing', () => {
  it('a full swipe left marks read with a light haptic, and the row springs back', async () => {
    const onRead = jest.fn();
    const onOpen = jest.fn();
    await render({ left: read(onRead), right: open(onOpen) });

    await drag(-60);
    await drag(-COMMIT_DISTANCE - 6);
    await lift(-COMMIT_DISTANCE - 6);

    expect(onRead).toHaveBeenCalledTimes(1);
    expect(onOpen).not.toHaveBeenCalled();
    expect(Haptics.impactAsync).toHaveBeenCalledWith(Haptics.ImpactFeedbackStyle.Light);
    await act(async () => {
      jest.advanceTimersByTime(500);
    });
    expect(travel().x).toBe(0);
  });

  it('a full swipe right opens', async () => {
    const onRead = jest.fn();
    const onOpen = jest.fn();
    await render({ left: read(onRead), right: open(onOpen) });

    await drag(COMMIT_DISTANCE + 10);
    await lift(COMMIT_DISTANCE + 10);

    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onRead).not.toHaveBeenCalled();
  });

  it('a short pull springs back and does nothing', async () => {
    const onRead = jest.fn();
    await render({ left: read(onRead), right: open(jest.fn()) });

    await drag(-COMMIT_DISTANCE + 10);
    await lift(-COMMIT_DISTANCE + 10);

    expect(onRead).not.toHaveBeenCalled();
    expect(Haptics.impactAsync).not.toHaveBeenCalled();
  });

  it('a touch the system took away does nothing', async () => {
    const onRead = jest.fn();
    await render({ left: read(onRead) });

    await drag(-COMMIT_DISTANCE - 20);
    await lift(-COMMIT_DISTANCE - 20, false);

    expect(onRead).not.toHaveBeenCalled();
  });

  it('a pull in a direction with no action commits nothing', async () => {
    const onOpen = jest.fn();
    await render({ right: open(onOpen) });

    await drag(-COMMIT_DISTANCE - 20);
    await lift(-COMMIT_DISTANCE - 20);

    expect(onOpen).not.toHaveBeenCalled();
  });

  it('a tap runs onPress', async () => {
    const onPress = await render({ left: read(jest.fn()), right: open(jest.fn()) });

    await fireEvent.press(screen.getByRole('button'));

    expect(onPress).toHaveBeenCalledTimes(1);
  });
});

describe('the label at the point of commit (review H6)', () => {
  it('the block of icon and word is as wide as the strip revealed at the commit point', () => {
    expect(ACTION_WIDTH).toBeLessThanOrEqual(COMMIT_DISTANCE);
  });

  it('puts each block at the outer edge of a full-width strip, with the icon above the word and a fixed width', async () => {
    await render({ left: read(jest.fn()), right: open(jest.fn()) });

    const readBlock = flat(screen.getByTestId('swipe-action-markRead', hidden).props.style);
    const openBlock = flat(screen.getByTestId('swipe-action-open', hidden).props.style);
    expect(readBlock).toMatchObject({ width: ACTION_WIDTH, alignItems: 'center', justifyContent: 'center' });
    expect(openBlock).toMatchObject({ width: ACTION_WIDTH });

    // The strip of "Read" is pinned to the right edge and the strip of "Open" to the left.
    const strips = screen.getByTestId('swipe-action-markRead', hidden).parent!;
    expect(flat(strips.props.style)).toMatchObject({ justifyContent: 'flex-end', flexDirection: 'row' });
    expect(flat(screen.getByTestId('swipe-action-open', hidden).parent!.props.style)).toMatchObject({ justifyContent: 'flex-start' });

    // The words are whole: one line, no ellipsis.
    expect(screen.getByText('Read', hidden).props.numberOfLines).toBe(1);
    expect(screen.getByText('Open', hidden).props.numberOfLines).toBe(1);
  });

  it('shows only the strip of the side the row is pulled to', async () => {
    await render({ left: read(jest.fn()), right: open(jest.fn()) });
    const strip = (name: string) => (getAnimatedStyle(screen.getByTestId(`swipe-action-${name}`, hidden).parent!) as { opacity: number }).opacity;

    await drag(-50);
    expect([strip('markRead'), strip('open')]).toEqual([1, 0]);
    await drag(50);
    expect([strip('markRead'), strip('open')]).toEqual([0, 1]);
  });
});

describe('accessible actions', () => {
  it('offers Mark read and Open as custom actions of the one accessible row', async () => {
    await render({ left: read(jest.fn()), right: open(jest.fn()) });

    const row = screen.getByRole('button');
    expect(row.props.accessibilityLabel).toBe('Test row, 5 min ago, Unread');
    expect(row.props.accessibilityActions).toEqual([
      { name: 'markRead', label: 'Mark read' },
      { name: 'open', label: 'Open' },
    ]);
  });

  it('runs the action that was chosen', async () => {
    const onRead = jest.fn();
    const onOpen = jest.fn();
    await render({ left: read(onRead), right: open(onOpen) });
    const row = screen.getByRole('button');

    await fireEvent(row, 'accessibilityAction', { nativeEvent: { actionName: 'markRead' } });
    expect([onRead.mock.calls.length, onOpen.mock.calls.length]).toEqual([1, 0]);

    await fireEvent(row, 'accessibilityAction', { nativeEvent: { actionName: 'open' } });
    expect([onRead.mock.calls.length, onOpen.mock.calls.length]).toEqual([1, 1]);

    await fireEvent(row, 'accessibilityAction', { nativeEvent: { actionName: 'somethingElse' } });
    expect([onRead.mock.calls.length, onOpen.mock.calls.length]).toEqual([1, 1]);
  });

  it('a row with only the open action offers only that', async () => {
    await render({ right: open(jest.fn()) });

    expect(screen.getByRole('button').props.accessibilityActions).toEqual([{ name: 'open', label: 'Open' }]);
  });

  it('hides the strips from a screen reader: the actions are on the row', async () => {
    await render({ left: read(jest.fn()), right: open(jest.fn()) });

    expect(screen.queryByText('Read')).toBeNull();
    expect(screen.queryByText('Open')).toBeNull();
    expect(screen.getByText('Read', hidden)).toBeTruthy();
  });
});

describe('Reduce Motion', () => {
  it('does not move the row; it dims as it is pulled, and still commits', async () => {
    const onRead = jest.fn();
    await render({ left: read(onRead), reduceMotion: true });

    await drag(-COMMIT_DISTANCE / 2);
    expect(travel().x).toBe(0);
    expect(travel().opacity).toBeLessThan(1);
    expect(travel().opacity).toBeGreaterThan(0.5);

    await drag(-COMMIT_DISTANCE - 5);
    await lift(-COMMIT_DISTANCE - 5);
    expect(onRead).toHaveBeenCalledTimes(1);
  });

  it('keeps the accessible actions', async () => {
    await render({ left: read(jest.fn()), right: open(jest.fn()), reduceMotion: true });

    expect(screen.getByRole('button').props.accessibilityActions).toHaveLength(2);
  });
});

describe('the highlight', () => {
  it('is drawn behind the words of the row only while it is asked for', async () => {
    const { rerender } = await renderThemed(
      <SwipeRow id="1" onPress={jest.fn()} accessibilityLabel="Row" highlighted>
        <NativeText>Row body</NativeText>
      </SwipeRow>,
    );
    expect(screen.getByTestId('swipe-row-highlight', hidden)).toBeTruthy();
    expect(screen.getByText('Row body')).toBeTruthy();

    await rerender(
      <SwipeRow id="1" onPress={jest.fn()} accessibilityLabel="Row">
        <NativeText>Row body</NativeText>
      </SwipeRow>,
    );
    // It fades out, so it leaves the tree a moment later.
    await act(async () => {
      jest.advanceTimersByTime(600);
    });
    expect(screen.queryByTestId('swipe-row-highlight', hidden)).toBeNull();
  });
});
