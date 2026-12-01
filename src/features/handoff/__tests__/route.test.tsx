import { act, fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';

import HandoffRoute from '@/app/handoff';
import { env } from '@/env';
import { api } from '@/lib/api';
import { resetAuthForTests } from '@/lib/auth/session';
import { resetSharedForTests } from '@/lib/auth/shared';
import { kv, stored } from '@/lib/storage';

import { resetBridgeForTests } from '../bridge';
import { resetHandoffForTests } from '../useHandoff';

const mockReplace = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ replace: mockReplace }),
}));

jest.mock('@/lib/api', () => ({
  ...jest.requireActual('@/lib/api'),
  api: { get: jest.fn(), post: jest.fn(), request: jest.fn() },
}));

jest.mock('@/lib/device', () => ({
  getDeviceId: jest.fn(async () => 'dev-1'),
  getDeviceInfo: jest.fn(async () => ({ id: 'dev-1', name: 'Test Phone', platform: 'ios', app_version: '3.0.0', os_version: '18.0' })),
}));

const mockApi = api as unknown as { get: jest.Mock; post: jest.Mock; request: jest.Mock };
const view = () => screen.queryByTestId('handoff-webview', { includeHiddenElements: true });

beforeEach(async () => {
  resetAuthForTests();
  resetSharedForTests();
  resetBridgeForTests();
  resetHandoffForTests();
  mockReplace.mockReset();
  mockApi.get.mockReset();
  mockApi.request.mockReset();
  await kv.set('deviceId', 'dev-1');
});

describe('the /handoff route', () => {
  it('shows only a spinner and the hidden web view, then goes back to "/" when the hand-off ends', async () => {
    await render(<HandoffRoute />);

    for (let i = 0; i < 30 && !view(); i += 1) {
      await act(async () => {
        await Promise.resolve();
      });
    }
    expect(view()).toBeTruthy();
    expect(screen.getByLabelText('Checking for a saved sign-in')).toBeTruthy();
    expect(mockReplace).not.toHaveBeenCalled();

    await fireEvent(view()!, 'message', { nativeEvent: { data: '{"code":null}', url: `${env.webBase}/auth/app/migrate` } });
    await act(async () => {
      await Promise.resolve();
    });

    expect(mockReplace).toHaveBeenCalledWith('/');
    expect(view()).toBeNull();
    expect(await stored.handoffDone.get()).toBe(true);
  });

  it('goes straight back to "/" when the hand-off already ran', async () => {
    await stored.handoffDone.set(true);

    await render(<HandoffRoute />);
    await act(async () => {
      for (let i = 0; i < 10; i += 1) await Promise.resolve();
    });

    expect(view()).toBeNull();
    expect(mockReplace).toHaveBeenCalledWith('/');
  });
});
