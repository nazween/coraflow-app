/**
 * How My rooms feels (acceptance 12): the haptics of the mockup (light on Room in, success on Room out and Done, selection on an outcome
 * chip) and Reduce Motion, which removes the card travel.
 */
import React from 'react';
import { AccessibilityInfo } from 'react-native';
import * as Haptics from 'expo-haptics';
import { configure, fireEvent, screen, waitFor } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';

import { MyRoomsScreen } from '../rooms/MyRoomsScreen';
import { openHk, quietNativeBits, resetHkState } from '../rooms/testing/open';
import { rawVisit } from '../rooms/testing/portal';

configure({ asyncUtilTimeout: 6000 });

const impact = Haptics.impactAsync as unknown as jest.Mock;
const notification = Haptics.notificationAsync as unknown as jest.Mock;
const selection = Haptics.selectionAsync as unknown as jest.Mock;

beforeEach(() => {
  resetNetMonitor();
  resetHkState();
  quietNativeBits();
});
afterEach(() => {
  jest.restoreAllMocks();
});

const openCard = async (roomNo: string) => {
  await fireEvent.press(await screen.findByTestId(`hk-room-${roomNo}-head`));
  await screen.findByTestId(`hk-room-${roomNo}-body`);
};

describe('haptics', () => {
  it('plays a light impact on Room in', async () => {
    await openHk(<MyRoomsScreen />);
    await openCard('101');
    impact.mockClear();
    notification.mockClear();
    await fireEvent.press(screen.getByTestId('hk-io-in'));
    await waitFor(() => expect(impact).toHaveBeenCalledWith('light'));
    expect(notification).not.toHaveBeenCalled();
  });

  it('plays success on Room out and on Done', async () => {
    await openHk(<MyRoomsScreen />, { portal: { visits: { '101:morning': rawVisit({ id: 1, room_no: '101' }) } } });
    await openCard('101');
    notification.mockClear();
    await fireEvent.press(screen.getByTestId('hk-io-out'));
    await waitFor(() => expect(notification).toHaveBeenCalledTimes(1));
    expect(notification).toHaveBeenLastCalledWith('success');
    await fireEvent.press(await screen.findByTestId('hk-done'));
    await waitFor(() => expect(notification).toHaveBeenCalledTimes(2));
    expect(notification).toHaveBeenLastCalledWith('success');
  });

  it('plays a selection haptic on an outcome chip', async () => {
    await openHk(<MyRoomsScreen />, { portal: { visits: { '101:morning': rawVisit({ id: 1, room_no: '101' }) } } });
    await openCard('101');
    selection.mockClear();
    await fireEvent.press(screen.getByRole('radio', { name: 'Refused' }));
    await waitFor(() => expect(selection).toHaveBeenCalled());
    expect(impact).not.toHaveBeenCalledWith('light');
  });
});

describe('Reduce Motion', () => {
  it('lets the card travel (a layout transition) in normal motion', async () => {
    await openHk(<MyRoomsScreen />);
    await screen.findByTestId('hk-list');
    expect(screen.getByTestId('hk-room-101').props.layout).toBeDefined();
  });

  it('removes the card travel: no layout transition, and the card still opens', async () => {
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
    await openHk(<MyRoomsScreen />);
    await screen.findByTestId('hk-list');
    await waitFor(() => expect(screen.getByTestId('hk-room-101').props.layout).toBeUndefined());
    await openCard('101');
    expect(screen.getByTestId('hk-room-101-body')).toBeTruthy();
    expect(screen.getByTestId('hk-room-101-head').props.accessibilityState).toMatchObject({ expanded: true });
  });
});
