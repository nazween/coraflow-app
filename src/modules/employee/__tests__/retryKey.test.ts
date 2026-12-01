import { act, renderHook } from '@testing-library/react-native';

import { ApiError } from '@/lib/api';

import { isFinalAnswer, useRetryKey } from '../retryKey';

const error = (status: number, code: string) => new ApiError({ status, code, message: 'Test message.' });

describe('isFinalAnswer', () => {
  it.each([
    [400, 'bad_request'],
    [403, 'forbidden'],
    [404, 'not_found'],
    [409, 'conflict'],
    [409, 'in_use'],
    [422, 'validation_failed'],
  ])('treats %i %s as the server having decided', (status, code) => {
    expect(isFinalAnswer(error(status, code))).toBe(true);
  });

  it.each([
    [0, 'network'],
    [0, 'timeout'],
    [0, 'aborted'],
    [408, 'timeout'],
    [409, 'idempotency_in_progress'],
    [429, 'too_many_requests'],
    [500, 'server_error'],
    [503, 'unavailable'],
  ])('keeps the key after %i %s: the answer may still come', (status, code) => {
    expect(isFinalAnswer(error(status, code))).toBe(false);
  });

  it('keeps the key for something that is not an API error', () => {
    expect(isFinalAnswer(new Error('boom'))).toBe(false);
    expect(isFinalAnswer(undefined)).toBe(false);
  });
});

describe('useRetryKey', () => {
  it('keeps the key for the same body after a lost answer and forgets it after a final refusal', async () => {
    const { result } = await renderHook(() => useRetryKey());
    const body = { name: 'Test Person' };
    const first = result.current.keyFor(body);
    await act(async () => result.current.settle(error(0, 'network')));
    expect(result.current.keyFor(body)).toBe(first);

    await act(async () => result.current.settle(error(422, 'validation_failed')));
    const second = result.current.keyFor(body);
    expect(second).not.toBe(first);

    await act(async () => result.current.done());
    expect(result.current.keyFor(body)).not.toBe(second);
  });
});
