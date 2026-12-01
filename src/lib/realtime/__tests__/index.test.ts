import NetInfo from '@react-native-community/netinfo';
import { AppState } from 'react-native';

import * as realtime from '..';
import type { AppStateLike, ChangeNotice, NetInfoLike, RealtimeConfig } from '..';
import { createRealtime } from '..';
import { FakePusher } from '../testing/fakes';

// Hoisted above the imports by babel-plugin-jest-hoist.
jest.mock('pusher-js/react-native', () => ({
  __esModule: true,
  default: jest.requireActual('../testing/fakes').FakePusher,
}));

describe('public surface', () => {
  it('exports createRealtime', () => {
    expect(Object.keys(realtime)).toEqual(['createRealtime']);
    expect(typeof createRealtime).toBe('function');
  });

  it('takes the real AppState and NetInfo objects as they are (checked by the type checker)', () => {
    const appState: AppStateLike = AppState;
    const netInfo: NetInfoLike = NetInfo;
    expect(appState).toBe(AppState);
    expect(netInfo).toBe(NetInfo);
  });

  it('works with the real AppState and the mocked NetInfo of jest.setup, and with the default timers and random', () => {
    FakePusher.reset();
    const config: RealtimeConfig = {
      versions: true,
      socket: true,
      scheme: 'https',
      host: 'relay.example.test',
      port: 443,
      key: 'test-app-key',
      pollSeconds: 30,
    };
    const notices: ChangeNotice[][] = [];
    const manager = createRealtime({
      config,
      userId: 1,
      authorize: async () => ({ auth: 'k:s' }),
      fetchPulse: async () => ({ versions: {}, wide: [] }),
      onNotices: (list) => notices.push(list),
      appState: AppState,
      netInfo: NetInfo,
    });
    expect(manager.status()).toBe('off');
    manager.start();
    // Jest's AppState is "active" unless a test says otherwise.
    expect(['connecting', 'off']).toContain(manager.status());
    manager.stop();
    expect(manager.status()).toBe('off');
  });
});
