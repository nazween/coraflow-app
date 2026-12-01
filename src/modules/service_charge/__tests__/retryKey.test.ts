/**
 * The Idempotency-Key of the two writes of the module. They have no outbox: a person sends a write again by pressing again. After a
 * lost answer the next press within the window is that same try again (the server replays its first answer, so nobody is told twice
 * about an amount); a write that went through, or that the server refused for good, forgets its key.
 */
import { ApiError } from '@/lib/api';

import { REUSE_WINDOW_MS, createRetryKeys, isFinalAnswer } from '../retryKey';

const error = (status: number, code = 'server_error') => new ApiError({ status, code, message: 'A sentence.' });

describe('isFinalAnswer', () => {
  it('is true for the answers the server stores against the key and would replay', () => {
    for (const status of [400, 403, 404, 409, 413, 422]) expect(isFinalAnswer(error(status))).toBe(true);
    expect(isFinalAnswer(error(409, 'conflict'))).toBe(true);
    expect(isFinalAnswer(error(409, 'stale'))).toBe(true);
  });

  it('is false when the write may have gone through and only its answer was lost', () => {
    expect(isFinalAnswer(error(409, 'idempotency_in_progress'))).toBe(false);
    expect(isFinalAnswer(error(408))).toBe(false);
    expect(isFinalAnswer(error(429, 'rate_limited'))).toBe(false);
    expect(isFinalAnswer(error(500))).toBe(false);
    expect(isFinalAnswer(error(503, 'busy'))).toBe(false);
    expect(isFinalAnswer(error(0, 'network'))).toBe(false);
    expect(isFinalAnswer(error(0, 'timeout'))).toBe(false);
  });

  it('is false for anything that is not the server own answer', () => {
    expect(isFinalAnswer(new TypeError('unreadable'))).toBe(false);
    expect(isFinalAnswer(null)).toBe(false);
    expect(isFinalAnswer(undefined)).toBe(false);
  });
});

describe('the keys of a screen', () => {
  it('gives every write its own key', () => {
    const keys = createRetryKeys();
    const first = keys.keyFor('save:2026-11', 0);
    expect(first).not.toBe('');
    expect(keys.keyFor('save:2026-12', 0)).not.toBe(first);
    expect(keys.keyFor('delete:100', 0)).not.toBe(first);
  });

  it('gives the same write the same key again inside the window, so a press after a lost answer is that try again', () => {
    const keys = createRetryKeys();
    const first = keys.keyFor('save:2026-11', 0);
    keys.settle('save:2026-11', error(0, 'network'));
    expect(keys.keyFor('save:2026-11', 1000)).toBe(first);
    keys.settle('save:2026-11', error(503, 'busy'));
    expect(keys.keyFor('save:2026-11', REUSE_WINDOW_MS)).toBe(first);
  });

  it('forgets the key when the write went through, so the next press is a new write', () => {
    const keys = createRetryKeys();
    const first = keys.keyFor('delete:100', 0);
    keys.settle('delete:100');
    expect(keys.keyFor('delete:100', 10)).not.toBe(first);
  });

  it('forgets every held key when any write went through: the month may have changed since those tries', () => {
    const keys = createRetryKeys();
    // A save of X whose answer was lost (the server may have applied it), then a save of Y that went through.
    const lostX = keys.keyFor('save:X', 0);
    keys.settle('save:X', error(0, 'network'));
    const lostDelete = keys.keyFor('delete:100', 0);
    keys.settle('delete:100', error(0, 'timeout'));
    keys.keyFor('save:Y', 1000);
    keys.settle('save:Y');

    // X again is a new write, not a replay of the first answer, which would leave the month at Y.
    expect(keys.keyFor('save:X', 2000)).not.toBe(lostX);
    expect(keys.keyFor('delete:100', 2000)).not.toBe(lostDelete);
  });

  it('forgets the key when the server refused the write for good', () => {
    const keys = createRetryKeys();
    for (const refused of [error(422, 'validation_failed'), error(403, 'forbidden'), error(404, 'not_found'), error(400, 'bad_request')]) {
      const first = keys.keyFor('save:2026-11', 0);
      keys.settle('save:2026-11', refused);
      expect(keys.keyFor('save:2026-11', 10)).not.toBe(first);
    }
  });

  it('gives a new key once the window has passed: the stored answer describes a moment that is long gone', () => {
    const keys = createRetryKeys();
    const first = keys.keyFor('save:2026-11', 0);
    keys.settle('save:2026-11', error(0, 'network'));
    expect(keys.keyFor('save:2026-11', REUSE_WINDOW_MS + 1)).not.toBe(first);
  });

  it('counts each try from its own moment, so a row of retries stays one row of tries', () => {
    const keys = createRetryKeys();
    const first = keys.keyFor('save:2026-11', 0);
    keys.settle('save:2026-11', error(0, 'network'));
    expect(keys.keyFor('save:2026-11', REUSE_WINDOW_MS - 1000)).toBe(first);
    keys.settle('save:2026-11', error(0, 'network'));
    expect(keys.keyFor('save:2026-11', 2 * REUSE_WINDOW_MS - 1500)).toBe(first);
  });
});
