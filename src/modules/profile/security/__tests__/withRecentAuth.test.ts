/**
 * `withRecentAuth` without a screen: it runs the call without a password first and goes to the password asker only for the one
 * 403 that asks for it.
 */
import { ApiError } from '@/lib/api';

import { RecentAuthCancelled, isRecentAuthCancelled, needsRecentAuth, withRecentAuth, type PasswordAsker } from '../withRecentAuth';

const asks = (reason: string | null = 'recent_auth_required', status = 403) =>
  new ApiError({ status, code: status === 403 ? 'forbidden' : 'validation_failed', message: 'Enter your password to continue.', reason });

/** An asker that answers like the sheet does after the person typed `password`. */
const typed = (password: string): jest.MockedFunction<PasswordAsker> =>
  jest.fn(async (retry) => retry(password)) as unknown as jest.MockedFunction<PasswordAsker>;

describe('needsRecentAuth', () => {
  it('is true only for a 403 with the reason recent_auth_required', () => {
    expect(needsRecentAuth(asks())).toBe(true);
    expect(needsRecentAuth(asks('something_else'))).toBe(false);
    expect(needsRecentAuth(asks(null))).toBe(false);
    expect(needsRecentAuth(asks('recent_auth_required', 422))).toBe(false);
    expect(needsRecentAuth(new Error('plain'))).toBe(false);
    expect(needsRecentAuth(null)).toBe(false);
  });
});

describe('withRecentAuth', () => {
  it('returns the answer and never asks when the call works the first time', async () => {
    const call = jest.fn(async () => 'done');
    const ask = typed('secret');

    await expect(withRecentAuth(call, ask)).resolves.toBe('done');

    expect(call).toHaveBeenCalledTimes(1);
    expect(call).toHaveBeenCalledWith();
    expect(ask).not.toHaveBeenCalled();
  });

  it('asks once and repeats the same call with the typed password when the server wants it', async () => {
    const call = jest.fn(async (password?: string) => {
      if (password === undefined) throw asks();
      return `ok ${password}`;
    });
    const ask = typed('typed-by-person');

    await expect(withRecentAuth(call, ask)).resolves.toBe('ok typed-by-person');

    expect(ask).toHaveBeenCalledTimes(1);
    expect(call.mock.calls).toEqual([[], ['typed-by-person']]);
  });

  it('hands every other error to the caller without asking', async () => {
    const refusal = new ApiError({ status: 422, code: 'validation_failed', message: 'That PIN is too easy to guess.', fields: { pin: ['x'] } });
    const call = jest.fn(async () => {
      throw refusal;
    });
    const ask = typed('x');

    await expect(withRecentAuth(call, ask)).rejects.toBe(refusal);
    expect(ask).not.toHaveBeenCalled();
    expect(call).toHaveBeenCalledTimes(1);
  });

  it('hands the error of the retry to the caller, and does not ask again', async () => {
    const second = new ApiError({ status: 422, code: 'validation_failed', message: 'That PIN is too easy to guess.' });
    const call = jest.fn(async (password?: string) => {
      throw password === undefined ? asks() : second;
    });
    const ask = typed('pw');

    await expect(withRecentAuth(call, ask)).rejects.toBe(second);
    expect(ask).toHaveBeenCalledTimes(1);
    expect(call).toHaveBeenCalledTimes(2);
  });

  it('passes a cancelled sheet on as RecentAuthCancelled, and the call is not repeated', async () => {
    const call = jest.fn(async () => {
      throw asks();
    });
    const ask: PasswordAsker = () => Promise.reject(new RecentAuthCancelled());

    const outcome = withRecentAuth(call, ask);

    await expect(outcome).rejects.toBeInstanceOf(RecentAuthCancelled);
    await outcome.catch((error) => expect(isRecentAuthCancelled(error)).toBe(true));
    expect(call).toHaveBeenCalledTimes(1);
  });
});
