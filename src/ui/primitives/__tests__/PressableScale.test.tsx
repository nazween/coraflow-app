import React, { createRef } from 'react';
import { Text, View } from 'react-native';
import { act, fireEvent, screen, userEvent } from '@testing-library/react-native';
import * as Haptics from 'expo-haptics';

import { duration, setHapticsEnabled } from '@/ui/theme';

import { PRESS_SCALE, PressableScale } from '../PressableScale';
import { SCHEMES, flat, renderThemed, setSystemReduceMotion, themed } from '../testing';

beforeEach(() => {
  jest.useFakeTimers();
  setHapticsEnabled(true);
});

afterEach(() => {
  setSystemReduceMotion(false);
  jest.useRealTimers();
});

const settle = (ms: number) =>
  act(async () => {
    jest.advanceTimersByTime(ms);
  });

async function layout(node: ReturnType<typeof screen.getByTestId>, width: number, height: number) {
  await fireEvent(node, 'layout', { nativeEvent: { layout: { x: 0, y: 0, width, height } } });
}

describe.each(SCHEMES)('PressableScale in %s', (scheme) => {
  it('renders its children as a button with the label it is given', async () => {
    await renderThemed(
      <PressableScale accessibilityLabel="Open" testID="box">
        <Text>Inside</Text>
      </PressableScale>,
      { scheme },
    );
    expect(screen.getByText('Inside')).toBeTruthy();
    const box = screen.getByRole('button', { name: 'Open' });
    expect(box.props.accessibilityState?.disabled).toBeFalsy();
  });

  it('calls onPress when pressed', async () => {
    const onPress = jest.fn();
    await renderThemed(<PressableScale accessibilityLabel="Go" onPress={onPress} />, { scheme });
    await fireEvent.press(screen.getByRole('button'));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('works with userEvent: press in, hold, release', async () => {
    jest.useRealTimers();
    const onPress = jest.fn();
    const user = userEvent.setup();
    await renderThemed(<PressableScale accessibilityLabel="Go" onPress={onPress} />, { scheme });
    await user.press(screen.getByRole('button'));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('does nothing when disabled, and says so to screen readers', async () => {
    const onPress = jest.fn();
    await renderThemed(<PressableScale accessibilityLabel="Go" disabled onPress={onPress} />, { scheme });
    const button = screen.getByRole('button');
    await fireEvent.press(button);
    expect(onPress).not.toHaveBeenCalled();
    expect(button.props.accessibilityState).toMatchObject({ disabled: true });
  });

  it('inert ignores presses but is not announced as disabled', async () => {
    const onPress = jest.fn();
    await renderThemed(<PressableScale accessibilityLabel="Busy" inert onPress={onPress} />, { scheme });
    const button = screen.getByRole('button');
    await fireEvent.press(button);
    expect(onPress).not.toHaveBeenCalled();
    expect(button.props.accessibilityState).not.toMatchObject({ disabled: true });
  });

  it('keeps the accessibility state it is given and a role it is given', async () => {
    await renderThemed(
      <PressableScale accessibilityLabel="Tab" accessibilityRole="tab" accessibilityState={{ selected: true }} />,
      { scheme },
    );
    const tab = screen.getByRole('tab');
    expect(tab.props.accessibilityState).toMatchObject({ selected: true });
  });

  it('scales to 0.97 in 140 ms while pressed, and back on release', async () => {
    await renderThemed(<PressableScale accessibilityLabel="Go" testID="box" />, { scheme });
    const box = screen.getByTestId('box');
    expect(PRESS_SCALE).toBe(0.97);
    expect(duration.press).toBe(140);
    expect(box).toHaveAnimatedStyle({ transform: [{ scale: 1 }], opacity: 1 });

    await fireEvent(box, 'pressIn');
    await settle(duration.press + 20);
    expect(box).toHaveAnimatedStyle({ transform: [{ scale: 0.97 }], opacity: 1 });

    await fireEvent(box, 'pressOut');
    await settle(duration.press + 20);
    expect(box).toHaveAnimatedStyle({ transform: [{ scale: 1 }], opacity: 1 });
  });

  it('takes its own scale', async () => {
    await renderThemed(<PressableScale accessibilityLabel="Go" testID="box" scaleTo={0.92} />, { scheme });
    const box = screen.getByTestId('box');
    await fireEvent(box, 'pressIn');
    await settle(duration.press + 20);
    expect(box).toHaveAnimatedStyle({ transform: [{ scale: 0.92 }] });
  });

  it('under Reduce Motion nothing moves: it fades instead', async () => {
    await renderThemed(<PressableScale accessibilityLabel="Go" testID="box" />, { scheme, reduceMotion: true });
    const box = screen.getByTestId('box');
    await fireEvent(box, 'pressIn');
    await settle(duration.press + 20);
    expect(box).toHaveAnimatedStyle({ transform: [{ scale: 1 }], opacity: 0.7 });
    await fireEvent(box, 'pressOut');
    await settle(duration.press + 20);
    expect(box).toHaveAnimatedStyle({ transform: [{ scale: 1 }], opacity: 1 });
  });

  it('runs the fade over 140 ms when the phone has Reduce Motion on, instead of snapping to it', async () => {
    setSystemReduceMotion(true);
    await renderThemed(<PressableScale accessibilityLabel="Go" testID="box" />, { scheme, reduceMotion: true });
    const box = screen.getByTestId('box');
    await fireEvent(box, 'pressIn');
    await settle(duration.press / 2);
    expect(box).not.toHaveAnimatedStyle({ opacity: 0.7 });
    expect(box).not.toHaveAnimatedStyle({ opacity: 1 });
    await settle(duration.press);
    expect(box).toHaveAnimatedStyle({ transform: [{ scale: 1 }], opacity: 0.7 });
  });

  it('can fade in normal motion too, with its own level', async () => {
    await renderThemed(<PressableScale accessibilityLabel="Link" testID="box" scaleTo={1} pressedOpacity={0.55} />, { scheme });
    const box = screen.getByTestId('box');
    await fireEvent(box, 'pressIn');
    await settle(duration.press + 20);
    expect(box).toHaveAnimatedStyle({ transform: [{ scale: 1 }], opacity: 0.55 });
  });

  it('shows no press feedback while inert', async () => {
    await renderThemed(<PressableScale accessibilityLabel="Busy" testID="box" inert />, { scheme });
    const box = screen.getByTestId('box');
    await fireEvent(box, 'pressIn');
    await settle(duration.press + 20);
    expect(box).toHaveAnimatedStyle({ transform: [{ scale: 1 }], opacity: 1 });
  });

  it('plays its haptic when the press completes, before onPress', async () => {
    const order: string[] = [];
    (Haptics.impactAsync as jest.Mock).mockImplementation(async () => {
      order.push('haptic');
    });
    await renderThemed(
      <PressableScale accessibilityLabel="Go" haptic="light" onPress={() => order.push('press')} />,
      { scheme },
    );
    await fireEvent.press(screen.getByRole('button'));
    expect(Haptics.impactAsync).toHaveBeenCalledWith('light');
    expect(order).toEqual(['haptic', 'press']);
  });

  it('plays no haptic unless asked, when disabled, when inert, or when the user turned haptics off', async () => {
    await renderThemed(<PressableScale accessibilityLabel="Plain" onPress={() => {}} />, { scheme });
    await fireEvent.press(screen.getByRole('button'));
    await screen.unmount();
    await renderThemed(<PressableScale accessibilityLabel="Off" haptic="medium" disabled />, { scheme });
    await fireEvent.press(screen.getByRole('button'));
    await screen.unmount();
    await renderThemed(<PressableScale accessibilityLabel="Busy" haptic="medium" inert />, { scheme });
    await fireEvent.press(screen.getByRole('button'));
    await screen.unmount();
    setHapticsEnabled(false);
    await renderThemed(<PressableScale accessibilityLabel="Muted" haptic="medium" />, { scheme });
    await fireEvent.press(screen.getByRole('button'));
    expect(Haptics.impactAsync).not.toHaveBeenCalled();
  });

  it('gives a control smaller than 44 pt a 44 pt hit area, without changing its size', async () => {
    await renderThemed(<PressableScale accessibilityLabel="Small" testID="box" />, { scheme });
    const box = screen.getByTestId('box');
    expect(box.props.hitSlop).toBeUndefined();
    await layout(box, 28, 20);
    expect(screen.getByTestId('box').props.hitSlop).toEqual({ top: 12, bottom: 12, left: 8, right: 8 });
    await layout(box, 44, 30);
    expect(screen.getByTestId('box').props.hitSlop).toEqual({ top: 7, bottom: 7, left: 0, right: 0 });
  });

  it('adds nothing to a control that is already 44 pt or more, and drops the slop when it grows', async () => {
    await renderThemed(<PressableScale accessibilityLabel="Big" testID="box" />, { scheme });
    const box = screen.getByTestId('box');
    await layout(box, 54, 54);
    expect(screen.getByTestId('box').props.hitSlop).toBeUndefined();
    await layout(box, 30, 30);
    expect(screen.getByTestId('box').props.hitSlop).toEqual({ top: 7, bottom: 7, left: 7, right: 7 });
    await layout(box, 60, 60);
    expect(screen.getByTestId('box').props.hitSlop).toBeUndefined();
  });

  it('keeps a hitSlop the caller gives, and still reports its layout', async () => {
    const onLayout = jest.fn();
    await renderThemed(
      <PressableScale accessibilityLabel="Own" testID="box" hitSlop={4} onLayout={onLayout} />,
      { scheme },
    );
    const box = screen.getByTestId('box');
    await layout(box, 20, 20);
    expect(screen.getByTestId('box').props.hitSlop).toBe(4);
    expect(onLayout).toHaveBeenCalledTimes(1);
  });

  it('hands the pressed state to a style function and to a children function', async () => {
    await renderThemed(
      <PressableScale
        accessibilityLabel="State"
        testID="box"
        style={({ pressed }) => ({ backgroundColor: pressed ? '#111111' : '#EEEEEE' })}
      >
        {({ pressed }) => <Text>{pressed ? 'down' : 'up'}</Text>}
      </PressableScale>,
      { scheme },
    );
    const box = screen.getByTestId('box');
    expect(screen.getByText('up')).toBeTruthy();
    await fireEvent(box, 'pressIn');
    expect(screen.getByText('down')).toBeTruthy();
    await fireEvent(box, 'pressOut');
    expect(screen.getByText('up')).toBeTruthy();
  });

  it('keeps the opacity and transform of its own style, and adds the press to them', async () => {
    await renderThemed(
      <PressableScale
        accessibilityLabel="Chip"
        testID="box"
        pressedOpacity={0.5}
        style={{ opacity: 0.4, transform: [{ rotate: '45deg' }], backgroundColor: '#123456' }}
      />,
      { scheme },
    );
    const box = screen.getByTestId('box');
    expect(flat(box.props.style)).toMatchObject({ backgroundColor: '#123456' });
    expect(box).toHaveAnimatedStyle({ opacity: 0.4, transform: [{ rotate: '45deg' }, { scale: 1 }] });
    await fireEvent(box, 'pressIn');
    await settle(duration.press + 20);
    expect(box).toHaveAnimatedStyle({ opacity: 0.2, transform: [{ rotate: '45deg' }, { scale: 0.97 }] });
  });

  it('inert shows no pressed state and calls none of the caller\'s press handlers', async () => {
    // userEvent goes through Pressable's own responder, as a finger does. (fireEvent would find the handlers on the
    // PressableScale element itself and call them whatever the component does with them.)
    jest.useRealTimers();
    const user = userEvent.setup();
    const onPress = jest.fn();
    const onPressIn = jest.fn();
    const onPressOut = jest.fn();
    const onLongPress = jest.fn();
    const props = {
      accessibilityLabel: 'Busy',
      testID: 'box',
      onPress,
      onPressIn,
      onPressOut,
      onLongPress,
      style: ({ pressed }: { pressed: boolean }) => ({ backgroundColor: pressed ? '#111111' : '#EEEEEE' }),
    };
    const view = await renderThemed(<PressableScale {...props} inert />, { scheme });
    await fireEvent(screen.getByTestId('box'), 'pressIn');
    expect(flat(screen.getByTestId('box').props.style).backgroundColor).toBe('#EEEEEE');
    await fireEvent(screen.getByTestId('box'), 'pressOut');
    await user.longPress(screen.getByTestId('box'));
    await user.press(screen.getByTestId('box'));
    expect(onPressIn).not.toHaveBeenCalled();
    expect(onPressOut).not.toHaveBeenCalled();
    expect(onLongPress).not.toHaveBeenCalled();
    expect(onPress).not.toHaveBeenCalled();

    // The same control, not inert, does all of it.
    await view.rerender(themed(<PressableScale {...props} />, { scheme }));
    await user.longPress(screen.getByTestId('box'));
    expect(onPressIn).toHaveBeenCalledTimes(1);
    expect(onLongPress).toHaveBeenCalledTimes(1);
    expect(onPressOut).toHaveBeenCalledTimes(1);
    await fireEvent(screen.getByTestId('box'), 'pressIn');
    expect(flat(screen.getByTestId('box').props.style).backgroundColor).toBe('#111111');
  });

  it('forwards its ref and calls the caller\'s press handlers', async () => {
    const ref = createRef<View>();
    const onPressIn = jest.fn();
    const onPressOut = jest.fn();
    await renderThemed(
      <PressableScale ref={ref} accessibilityLabel="Go" testID="box" onPressIn={onPressIn} onPressOut={onPressOut} />,
      { scheme },
    );
    expect(ref.current).toBeTruthy();
    await fireEvent(screen.getByTestId('box'), 'pressIn');
    await fireEvent(screen.getByTestId('box'), 'pressOut');
    expect(onPressIn).toHaveBeenCalledTimes(1);
    expect(onPressOut).toHaveBeenCalledTimes(1);
  });

  it('puts a control back at rest when it turns inert while a finger is on it', async () => {
    const view = await renderThemed(<PressableScale accessibilityLabel="Go" testID="box" />, { scheme });
    const box = screen.getByTestId('box');
    await fireEvent(box, 'pressIn');
    await settle(duration.press + 20);
    expect(box).toHaveAnimatedStyle({ transform: [{ scale: 0.97 }] });
    await view.rerender(themed(<PressableScale accessibilityLabel="Go" testID="box" inert />, { scheme }));
    await settle(duration.press + 20);
    expect(screen.getByTestId('box')).toHaveAnimatedStyle({ transform: [{ scale: 1 }] });
  });
});
