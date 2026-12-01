import { ApiError } from '../errors';
import { apiEvents, type ApiEventPayload } from '../events';

function payload(code = 'unauthenticated'): ApiEventPayload {
  const error = new ApiError({ status: 401, code, message: 'Please sign in again.' });
  return { code, status: 401, message: error.message, reason: null, error };
}

describe('apiEvents', () => {
  afterEach(() => apiEvents.clear());

  it('calls every listener of that event with the payload', () => {
    const a = jest.fn();
    const b = jest.fn();
    const other = jest.fn();
    apiEvents.on('auth:expired', a);
    apiEvents.on('auth:expired', b);
    apiEvents.on('app:upgrade', other);
    const sent = payload('token_idle');
    apiEvents.emit('auth:expired', sent);
    expect(a).toHaveBeenCalledTimes(1);
    expect(a).toHaveBeenCalledWith(sent);
    expect(b).toHaveBeenCalledWith(sent);
    expect(other).not.toHaveBeenCalled();
  });

  it('on() returns an unsubscribe that is safe to call twice', () => {
    const listener = jest.fn();
    const off = apiEvents.on('auth:forced', listener);
    off();
    off();
    apiEvents.emit('auth:forced', payload('first_login'));
    expect(listener).not.toHaveBeenCalled();
  });

  it('keeps two subscriptions of the same function apart', () => {
    const listener = jest.fn();
    const first = apiEvents.on('auth:forbidden', listener);
    apiEvents.on('auth:forbidden', listener);
    first();
    apiEvents.emit('auth:forbidden', payload('forbidden'));
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('a listener that throws neither stops the others nor reaches the caller', () => {
    const bad = jest.fn(() => {
      throw new Error('listener bug');
    });
    const good = jest.fn();
    apiEvents.on('app:upgrade', bad);
    apiEvents.on('app:upgrade', good);
    expect(() => apiEvents.emit('app:upgrade', payload('upgrade_required'))).not.toThrow();
    expect(good).toHaveBeenCalledTimes(1);
  });

  it('a listener may unsubscribe itself while the event is being delivered', () => {
    const calls: string[] = [];
    const off = apiEvents.on('auth:expired', () => {
      calls.push('first');
      off();
    });
    apiEvents.on('auth:expired', () => calls.push('second'));
    apiEvents.emit('auth:expired', payload());
    apiEvents.emit('auth:expired', payload());
    expect(calls).toEqual(['first', 'second', 'second']);
  });

  it('clear() removes every listener', () => {
    const listener = jest.fn();
    apiEvents.on('auth:expired', listener);
    apiEvents.clear();
    apiEvents.emit('auth:expired', payload());
    expect(listener).not.toHaveBeenCalled();
  });
});
