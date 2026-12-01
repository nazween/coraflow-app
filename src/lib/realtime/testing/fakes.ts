/**
 * Test doubles for the realtime manager: a fake of the pusher-js client, and fake AppState and NetInfo objects.
 * Only tests import this file. A test that uses the fake Pusher mocks the library with
 *
 *   jest.mock('pusher-js/react-native', () => ({
 *     __esModule: true,
 *     default: jest.requireActual('../testing/fakes').FakePusher,
 *   }));
 */

type Listener = (...args: any[]) => void;

class Emitter {
  private readonly handlers = new Map<string, Listener[]>();

  bind(event: string, callback: Listener): this {
    const list = this.handlers.get(event) ?? [];
    list.push(callback);
    this.handlers.set(event, list);
    return this;
  }

  unbind(event?: string, callback?: Listener): this {
    if (!event) {
      this.handlers.clear();
    } else if (!callback) {
      this.handlers.delete(event);
    } else {
      this.handlers.set(
        event,
        (this.handlers.get(event) ?? []).filter((h) => h !== callback),
      );
    }
    return this;
  }

  emit(event: string, data?: unknown): void {
    for (const handler of [...(this.handlers.get(event) ?? [])]) handler(data);
  }

  listenerCount(event: string): number {
    return this.handlers.get(event)?.length ?? 0;
  }
}

export type AuthCallback = (error: Error | null, data: { auth: string; channel_data?: string } | null) => void;
export type AuthHandler = (params: { socketId: string; channelName: string }, callback: AuthCallback) => void;

export interface FakePusherOptions {
  wsHost?: string;
  wssPort?: number;
  forceTLS?: boolean;
  enabledTransports?: string[];
  cluster?: string;
  activityTimeout?: number;
  pongTimeout?: number;
  channelAuthorization?: { customHandler: AuthHandler };
}

export class FakeChannel extends Emitter {
  subscribed = false;
  constructor(
    readonly name: string,
    private readonly pusher: FakePusher,
  ) {
    super();
  }

  /** What the real library does once the connection is up: ask for a signature, then send pusher:subscribe. */
  subscribe(): void {
    if (this.subscribed) return;
    const handler = this.pusher.options.channelAuthorization?.customHandler;
    if (!handler) throw new Error('no customHandler');
    handler({ socketId: this.pusher.connection.socket_id, channelName: this.name }, (error, data) => {
      if (error) {
        this.emit('pusher:subscription_error', { type: 'AuthError', error: error.message });
        return;
      }
      this.pusher.sentSubscribes.push({ channel: this.name, auth: data?.auth });
      if (this.pusher.autoAcknowledge) this.acknowledge();
    });
  }

  /** The server answering a subscribe. */
  acknowledge(): void {
    this.subscribed = true;
    this.emit('pusher:subscription_succeeded', {});
  }

  /** A server event arriving on the channel. */
  receive(event: string, data: unknown): void {
    this.emit(event, data);
  }
}

class FakeConnection extends Emitter {
  state = 'initialized';
  socket_id = '';
}

/**
 * A stand-in for the pusher-js client: records what the manager does to it and lets a test play the network.
 * The state machine is the library's own (connect() announces "connecting", the test decides what follows).
 */
export class FakePusher {
  static instances: FakePusher[] = [];
  static reset(): void {
    FakePusher.instances = [];
  }
  static get last(): FakePusher {
    const last = FakePusher.instances[FakePusher.instances.length - 1];
    if (!last) throw new Error('no FakePusher was constructed');
    return last;
  }

  readonly connection = new FakeConnection();
  readonly channels = new Map<string, FakeChannel>();
  readonly subscribeCalls: string[] = [];
  readonly unsubscribeCalls: string[] = [];
  readonly sentSubscribes: { channel: string; auth: string | undefined }[] = [];
  connectCalls = 0;
  disconnectCalls = 0;
  /** When true the server answers every subscribe at once (the normal case). */
  autoAcknowledge = true;
  /** Set to make the next construction throw, like the library does for a bad key. */
  static throwOnConstruct: Error | null = null;

  constructor(
    readonly key: string,
    readonly options: FakePusherOptions,
  ) {
    if (FakePusher.throwOnConstruct) {
      const error = FakePusher.throwOnConstruct;
      FakePusher.throwOnConstruct = null;
      throw error;
    }
    FakePusher.instances.push(this);
  }

  connect(): void {
    this.connectCalls += 1;
    if (this.connection.state === 'connecting' || this.connection.state === 'connected') return;
    this.setState('connecting');
  }

  disconnect(): void {
    this.disconnectCalls += 1;
    for (const channel of this.channels.values()) channel.subscribed = false;
    if (this.connection.state !== 'disconnected') this.setState('disconnected');
  }

  subscribe(name: string): FakeChannel {
    this.subscribeCalls.push(name);
    let channel = this.channels.get(name);
    if (!channel) {
      channel = new FakeChannel(name, this);
      this.channels.set(name, channel);
    }
    if (this.connection.state === 'connected') channel.subscribe();
    return channel;
  }

  unsubscribe(name: string): void {
    this.unsubscribeCalls.push(name);
    this.channels.delete(name);
  }

  // ---- test controls -------------------------------------------------------------------------------

  setState(next: string): void {
    const previous = this.connection.state;
    if (previous === next) return;
    this.connection.state = next;
    this.connection.emit('state_change', { previous, current: next });
    this.connection.emit(next);
  }

  /** The handshake finished: the library subscribes every registered channel. */
  simulateConnected(socketId = '1234.5678'): void {
    this.connection.socket_id = socketId;
    this.setState('connected');
    for (const channel of [...this.channels.values()]) channel.subscribe();
  }

  /** The connection was lost; the library starts retrying by itself ("connecting"). */
  simulateDrop(): void {
    this.setState('connecting');
  }

  /** The connection could not be made within the library's unavailable timeout. */
  simulateUnavailable(): void {
    this.setState('unavailable');
  }

  channel(name = 'private-user.42'): FakeChannel {
    const channel = this.channels.get(name);
    if (!channel) throw new Error(`channel ${name} is not registered`);
    return channel;
  }
}

export function createFakeAppState(initial = 'active') {
  let current = initial;
  const listeners = new Set<(state: string) => void>();
  return {
    get currentState() {
      return current;
    },
    addEventListener: jest.fn((_type: 'change', listener: (state: string) => void) => {
      listeners.add(listener);
      return { remove: () => void listeners.delete(listener) };
    }),
    /** Changes the state and tells the listeners, like the system does. */
    set(state: string) {
      current = state;
      for (const listener of [...listeners]) listener(state);
    },
    get listenerCount() {
      return listeners.size;
    },
  };
}

export function createFakeNetInfo() {
  const listeners = new Set<(state: { isConnected: boolean | null }) => void>();
  return {
    addEventListener: jest.fn((listener: (state: { isConnected: boolean | null }) => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    }),
    set(isConnected: boolean | null) {
      for (const listener of [...listeners]) listener({ isConnected });
    },
    get listenerCount() {
      return listeners.size;
    },
  };
}
