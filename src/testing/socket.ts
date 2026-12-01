/**
 * A fake relay socket for tests of realtime behaviour. The app's realtime manager talks to `pusher-js/react-native`;
 * a test swaps that package for the fake client of `src/lib/realtime/testing/fakes.ts` with one line at the top of the
 * test file (Jest hoists it above the imports):
 *
 *   jest.mock('pusher-js/react-native', () => jest.requireActual('@/testing/socket').pusherModule);
 *
 * Then `fakeSocket(userId)` plays the relay: `connect()` brings the transport up (the manager subscribes the user's
 * private channel through `POST /broadcasting/auth` on the fake server), `emit(...)` delivers a `change` event.
 * Nothing here calls Jest at import time.
 */
import type { ChangeNotice } from '@/lib/modules';
import { FakePusher } from '@/lib/realtime/testing/fakes';

import { noticeEvent, type NoticeEventOptions } from './notices';

/** What the mocked package exports: pusher-js has a default export, the client class. */
export const pusherModule = { __esModule: true, default: FakePusher };

export interface FakeSocket {
  /** True once the app has made a socket client (it does, once somebody is signed in and `realtime.socket` is on). */
  readonly exists: boolean;
  /** The client the app made. Throws when it has not made one yet. */
  readonly pusher: FakePusher;
  /** True when the app's channel is subscribed: the manager then counts the socket as live and stops polling. */
  readonly live: boolean;
  /** The handshake finished: the library subscribes the registered channel. Await a tick after it. */
  connect(): void;
  /** The connection was lost. */
  drop(): void;
  /** Delivers one `change` event on the person's channel (plan 7). */
  emit(notices: readonly ChangeNotice[], options?: NoticeEventOptions): void;
  /** Forgets every client made so far. */
  reset(): void;
}

/** The relay as seen from one person's phone. `userId` is `users.id`: the channel is `private-user.<userId>`. */
export function fakeSocket(userId: number | string): FakeSocket {
  const channelName = `private-user.${userId}`;
  return {
    get exists() {
      return FakePusher.instances.length > 0;
    },
    get pusher() {
      return FakePusher.last;
    },
    get live() {
      const instance = FakePusher.instances[FakePusher.instances.length - 1];
      return instance?.channels.get(channelName)?.subscribed === true;
    },
    connect() {
      FakePusher.last.simulateConnected();
    },
    drop() {
      FakePusher.last.simulateDrop();
    },
    emit(notices, options) {
      FakePusher.last.channel(channelName).receive('change', noticeEvent(notices, options));
    },
    reset() {
      FakePusher.reset();
    },
  };
}
